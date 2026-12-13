import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

// morningCard.ts imports worldPlan.ts: load both, pointing the import at the loaded copy.
async function loadModule(path, replace = (text) => text) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  })
  return `data:text/javascript;base64,${Buffer.from(replace(outputText)).toString('base64')}`
}
const planUrl = await loadModule('../src/world/worldPlan.ts')
const { createWorldPlan, isNotable } = await import(planUrl)
const { summarizeNight, joinPhrases } = await import(await loadModule('../src/world/morningCard.ts', (text) => text.replace(/from '\.\/worldPlan'/, `from '${planUrl}'`)))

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
  const kinds = new Set(events.filter(isNotable).map((e) => e.type === 'rare' ? e.rare : e.life.kind))
  assert.equal(card.keptGoing.length + card.keptGoingMore, kinds.size)
  const veryRareKinds = [...kinds].filter((k) => k === 'aurora' || k === 'supernova' || k === 'owl-ufo')
  for (const kind of veryRareKinds) assert.ok(card.keptGoing.some((p) => p.kind === kind), `${kind} kept`)
  if (card.keptGoingMore > 0) assert.match(joinPhrases(card.keptGoing.map((p) => p.text), card.keptGoingMore), / and more$/)
})
