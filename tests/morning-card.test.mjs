import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { linkWorldClock } from './support/link-world-clock.mjs'
import { linkMeteorShowers } from './support/link-meteor-showers.mjs'

// morningCard.ts imports worldPlan.ts: load both, pointing the import at the loaded copy.
async function loadModule(path, replace = (text) => text) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  })
  return `data:text/javascript;base64,${Buffer.from(linkMeteorShowers(replace(outputText))).toString('base64')}`
}
const planUrl = await loadModule('../src/world/worldPlan.ts')
const { createWorldPlan, isNotable } = await import(planUrl)
const { summarizeNight, joinPhrases, cardSentences } = await import(await loadModule('../src/world/morningCard.ts', (text) => text.replace(/from '\.\/worldPlan'/, `from '${planUrl}'`)))
const { parseNight, nightValue, nightLink, HOUSE_EPOCH } = await import(await loadModule('../src/world/worldSeed.ts', (text) => linkWorldClock(text).replace(/from '\.\/worldPlan'/, `from '${planUrl}'`)))

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const EPOCH = Date.UTC(2026, 11, 12, 21)
const time = (t) => `${Math.round((t - EPOCH) / MINUTE)}m`
const rare = (id, kind, at) => ({ id, type: 'rare', rare: kind, at, endsAt: at + 10_000 })
const life = (id, kind, at) => ({ id, type: 'life', life: { kind, startedAt: at }, at, endsAt: at + 60_000 })

test('one sighting gets its time; repeats get counted; told in time order', () => {
  const events = [
    rare(1, 'owl', EPOCH + 30 * MINUTE),
    life(2, 'train', EPOCH + 76 * MINUTE),
    rare(3, 'owl', EPOCH + 200 * MINUTE),
    rare(4, 'aurora', EPOCH + 280 * MINUTE),
  ]
  const card = summarizeNight(events, new Set([1, 2, 3, 4]), EPOCH, EPOCH + 8 * HOUR, time)
  assert.deepEqual(card.seen.map((p) => p.text), ['2 owls', 'the night train at 76m', 'the aurora at 280m'])
  assert.deepEqual(card.seen.map((p) => p.veryRare), [false, false, true])
  assert.equal(card.keptGoing.length, 0)
  assert.equal(joinPhrases(card.seen.map((p) => p.text)), '2 owls, the night train at 76m and the aurora at 280m')
})

test("what didn't play on this screen goes in the 'kept going' line, without times", () => {
  const events = [rare(1, 'owl', EPOCH + MINUTE), life(2, 'lantern', EPOCH + 2 * HOUR), life(3, 'lantern', EPOCH + 3 * HOUR)]
  const card = summarizeNight(events, new Set([1]), EPOCH, EPOCH + 8 * HOUR, time)
  assert.deepEqual(card.seen.map((p) => p.text), ['an owl at 1m'])
  assert.deepEqual(card.keptGoing.map((p) => p.text), ['2 lanterns passing'])
})

test('fog, airplanes and small sky moments never make the card; events outside the night neither', () => {
  const events = [
    rare(1, 'ground-fog', EPOCH + MINUTE),
    life(2, 'airplane', EPOCH + 2 * MINUTE),
    { id: 3, type: 'sky', sky: { kind: 'shooting-star' }, at: EPOCH + 3 * MINUTE, endsAt: EPOCH + 4 * MINUTE },
    rare(4, 'owl', EPOCH - MINUTE),
    rare(5, 'owl', EPOCH + 9 * HOUR),
  ]
  const card = summarizeNight(events, new Set([1, 2, 3, 4, 5]), EPOCH, EPOCH + 8 * HOUR, time)
  assert.equal(card.seen.length + card.keptGoing.length, 0)
})

test('a long time away stays a few lines, very rare sightings always kept', () => {
  const plan = createWorldPlan({ seed: 3, epoch: EPOCH })
  const events = plan.eventsBetween(EPOCH, EPOCH + 3 * 24 * HOUR)
  const card = summarizeNight(events, new Set(), EPOCH, EPOCH + 3 * 24 * HOUR, time)
  assert.ok(card.keptGoing.length <= 5)
  const kinds = new Set(events.filter((e) => isNotable(e) || e.type === 'meteor').map((e) => e.type === 'rare' ? e.rare : e.type === 'meteor' ? e.meteor.shower : e.life.kind))
  assert.equal(card.keptGoing.length + card.keptGoingMore, kinds.size)
  const veryRareKinds = [...kinds].filter((k) => k === 'aurora' || k === 'supernova' || k === 'owl-ufo')
  for (const kind of veryRareKinds) assert.ok(card.keptGoing.some((p) => p.kind === kind), `${kind} kept`)
  if (card.keptGoingMore > 0) assert.match(joinPhrases(card.keptGoing.map((p) => p.text), card.keptGoingMore), / and more$/)
})

test('a night link opens exactly the world it came from', () => {
  const own = { seed: 2847561923, epoch: Date.UTC(2026, 11, 12, 22, 14, 3, 517) }
  assert.match(nightValue(own), /^2847561923-[0-9a-z]+$/)
  assert.deepEqual(parseNight(nightValue(own)), own)
  assert.equal(nightLink(own), `https://thisquiet.world/?night=${nightValue(own)}`)

  // House worlds are just a number, and all began at the same moment.
  assert.deepEqual(parseNight('1'), { seed: 1, epoch: HOUSE_EPOCH })
  assert.equal(nightValue({ seed: 412, epoch: HOUSE_EPOCH }), '412')
  assert.deepEqual(parseNight(' 412 '), { seed: 412, epoch: HOUSE_EPOCH })

  for (const bad of ['', 'abc', '-1', '4294967296', '12-', '12-!!', '1.5', '412-zzzzzzzzzzz', '412-1']) {
    assert.equal(parseNight(bad), null, `${JSON.stringify(bad)} is not a night`)
  }
})

test('the card reads as plain sentences for sharing', () => {
  const events = [rare(1, 'owl', EPOCH + 30 * MINUTE), rare(2, 'supernova', EPOCH + 3 * HOUR), life(3, 'train', EPOCH + 5 * HOUR)]
  const card = summarizeNight(events, new Set([1, 2]), EPOCH, EPOCH + 8 * HOUR, time)
  assert.deepEqual(cardSentences(card), {
    seen: 'An owl at 30m and a supernova at 180m.',
    keptGoing: 'Your world kept going while you were away: the night train.',
    still: null,
  })
  assert.equal(card.seen[1].event.id, 2, 'each phrase carries its event, for a replay')
  assert.deepEqual(cardSentences(summarizeNight([], new Set(), EPOCH, EPOCH + HOUR, time)), { seen: null, keptGoing: null, still: 'A still night. Nothing stirred.' })
})

test('a shower night names its meteors: "14 Geminids"', () => {
  const peak = Date.UTC(2026, 11, 14, 2)
  const plan = createWorldPlan({ seed: 5, epoch: peak - 2 * HOUR })
  const events = plan.eventsBetween(peak - 2 * HOUR, peak + 4 * HOUR)
  const meteors = events.filter((e) => e.type === 'meteor')
  assert.ok(meteors.length > 50)
  const played = new Set(meteors.slice(0, 14).map((e) => e.id))
  const card = summarizeNight(events, played, peak - 2 * HOUR, peak + 4 * HOUR, time)
  assert.ok(card.seen.some((p) => p.text === '14 Geminids'), JSON.stringify(card.seen.map((p) => p.text)))
  assert.ok(card.keptGoing.some((p) => p.text === `${meteors.length - 14} Geminids`))

  const one = summarizeNight(events, new Set([meteors[0].id]), peak - 2 * HOUR, peak + 4 * HOUR, time)
  assert.ok(one.seen.some((p) => p.text === `a Geminid at ${time(meteors[0].at)}`))
})
