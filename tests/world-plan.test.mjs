import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

async function loadWorldPlan() {
  const source = await readFile(new URL('../src/world/worldPlan.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  })
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}#world-plan`)
}

const { createWorldPlan, rareFitsPhase, lifeFitsPhase, skyFitsPhase, isHeroKind } = await loadWorldPlan()

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const EPOCH = Date.UTC(2026, 11, 12, 21, 0, 0)

const strip = (events) => JSON.stringify(events)

test('the same seed gives the same world; another seed gives another', () => {
  const a = createWorldPlan({ seed: 412, epoch: EPOCH }).eventsBetween(EPOCH, EPOCH + 12 * HOUR)
  const b = createWorldPlan({ seed: 412, epoch: EPOCH }).eventsBetween(EPOCH, EPOCH + 12 * HOUR)
  const c = createWorldPlan({ seed: 413, epoch: EPOCH }).eventsBetween(EPOCH, EPOCH + 12 * HOUR)
  assert.equal(strip(a), strip(b))
  assert.notEqual(strip(a), strip(c))
})

test('answers do not depend on the order questions are asked in', () => {
  const forward = createWorldPlan({ seed: 7, epoch: EPOCH })
  const pieces = []
  for (let t = EPOCH; t < EPOCH + DAY; t += 17 * MINUTE) pieces.push(...forward.eventsBetween(t, Math.min(EPOCH + DAY, t + 17 * MINUTE)))

  const jumpy = createWorldPlan({ seed: 7, epoch: EPOCH })
  jumpy.weatherAt(EPOCH + 20 * HOUR) // look far ahead first
  jumpy.eventsBetween(EPOCH + 9 * HOUR, EPOCH + 10 * HOUR)
  const whole = jumpy.eventsBetween(EPOCH, EPOCH + DAY)
  assert.equal(strip(pieces), strip(whole))
})

test('weather covers every moment with no gaps, following the phase chain', () => {
  const plan = createWorldPlan({ seed: 99, epoch: EPOCH })
  let segment = plan.weatherAt(EPOCH)
  assert.equal(segment.phase, 'calm')
  assert.ok(segment.endsAt - segment.startsAt <= 3 * MINUTE, 'a new world shows weather quickly')
  const phases = new Set()
  while (segment.endsAt < EPOCH + 3 * DAY) {
    const next = plan.weatherAt(segment.endsAt)
    assert.equal(next.startsAt, segment.endsAt)
    assert.equal(next.phase, segment.nextPhase)
    assert.equal(next.index, segment.index + 1)
    phases.add(next.phase)
    segment = next
  }
  assert.deepEqual([...phases].sort(), ['calm', 'clearing', 'cold-front', 'rain', 'rain-front', 'snow', 'storm'])
  assert.equal(plan.weatherAt(EPOCH - HOUR).index, 0, 'times before the world began read as its first moment')
})

test('every event happens in weather that suits it, and nothing overlaps that should not', () => {
  for (const seed of [1, 2, 3, 2026, 0xffffffff]) {
    const plan = createWorldPlan({ seed, epoch: EPOCH })
    const events = plan.eventsBetween(EPOCH, EPOCH + 3 * DAY)
    const ids = new Set()
    let lastRareMicroEnd = -Infinity
    let lastLifeEnd = -Infinity
    const heroes = events.filter((e) => e.type === 'rare' && isHeroKind(e.rare))
    const heroAt = (t) => heroes.some((h) => h.at <= t && t < h.endsAt)
    for (const event of events) {
      assert.ok(!ids.has(event.id), `duplicate id ${event.id}`)
      ids.add(event.id)
      assert.ok(event.endsAt >= event.at)
      const phase = plan.weatherAt(event.at).phase
      if (event.type === 'rare') {
        assert.ok(rareFitsPhase(event.rare, phase), `${event.rare} in ${phase}`)
        if (!isHeroKind(event.rare)) {
          assert.ok(event.at >= lastRareMicroEnd, 'rare sightings come one at a time')
          assert.ok(!heroAt(event.at), 'no rare sighting starts during a hero event')
          lastRareMicroEnd = event.endsAt
        }
      } else if (event.type === 'life') {
        assert.ok(lifeFitsPhase(event.life.kind, phase), `${event.life.kind} in ${phase}`)
        assert.ok(event.at >= lastLifeEnd, 'one crossing at a time')
        assert.equal(event.life.startedAt, event.at)
        lastLifeEnd = event.endsAt
      } else if (event.type === 'sky') {
        assert.ok(skyFitsPhase(event.sky.kind, phase) || event.id % 16 === 13, `${event.sky.kind} in ${phase}`)
      }
    }
  }
})

test('event rates stay close to the original world', () => {
  const counts = {}
  const days = 20
  for (const seed of [11, 12, 13]) {
    const events = createWorldPlan({ seed, epoch: EPOCH }).eventsBetween(EPOCH, EPOCH + days * DAY)
    for (const event of events) {
      const key = event.type === 'rare' ? event.rare : event.type === 'life' ? event.life.kind : event.type
      counts[key] = (counts[key] ?? 0) + 1
    }
  }
  const perDay = (key) => (counts[key] ?? 0) / (3 * days)
  const owls = perDay('owl') + perDay('owl-army') + perDay('owl-ufo')
  // Owls try every 45-90 min but only in clear weather: several a night, not dozens.
  assert.ok(owls > 4 && owls < 24, `owls per day ${owls}`)
  assert.ok(perDay('aurora') > 1.5 && perDay('aurora') < 4.5, `auroras per day ${perDay('aurora')}`)
  assert.ok(perDay('great-meteor') > 3 && perDay('great-meteor') < 8, `great meteors per day ${perDay('great-meteor')}`)
  assert.ok(perDay('train') > 4 && perDay('train') < 12, `trains per day ${perDay('train')}`)
  assert.ok(perDay('airplane') > 3, `airplanes per day ${perDay('airplane')}`)
  assert.ok(perDay('lantern') > 2, `lanterns per day ${perDay('lantern')}`)
  assert.ok(perDay('ground-fog') > 0.5, `fogs per day ${perDay('ground-fog')}`)
  assert.ok(perDay('sky') > 300, `small sky moments per day ${perDay('sky')}`)
})

test('a hero arriving cuts short a rare sighting and clears crossings', () => {
  let cutRare = false
  let clearedLife = false
  for (let seed = 1; seed < 40 && !(cutRare && clearedLife); seed += 1) {
    const plan = createWorldPlan({ seed, epoch: EPOCH })
    for (const event of plan.eventsBetween(EPOCH, EPOCH + 10 * DAY)) {
      if (event.type === 'life' && event.life.cancelledAt !== undefined) {
        clearedLife = true
        assert.equal(event.endsAt, event.life.cancelledAt + 1_600)
      }
      if (event.type === 'rare' && !isHeroKind(event.rare)) {
        const natural = { aurora: 94_000, 'great-meteor': 15_500, supernova: 9_000, 'distant-storm': 72_000, 'ground-fog': 86_000, 'impossible-star': 32_000, owl: 9_600, 'owl-army': 7_650, 'owl-ufo': 15_600 }[event.rare]
        if (event.endsAt - event.at < natural) cutRare = true
      }
    }
  }
  assert.ok(cutRare, 'some rare sighting was cut short by a hero')
  assert.ok(clearedLife, 'some crossing was cleared by an aurora or great meteor')
})

test('worldAt reports the weather and everything under way', () => {
  const plan = createWorldPlan({ seed: 5, epoch: EPOCH })
  const train = plan.eventsBetween(EPOCH, EPOCH + 2 * DAY).find((e) => e.type === 'life' && e.life.kind === 'train')
  assert.ok(train)
  const midway = train.at + (train.endsAt - train.at) / 2
  const world = plan.worldAt(midway)
  assert.equal(world.weather.phase, plan.weatherAt(midway).phase)
  assert.ok(world.active.some((e) => e.id === train.id), 'the train is mid-crossing')
  assert.ok(!plan.worldAt(train.endsAt + 1).active.some((e) => e.id === train.id))
})

test('a world opened a year after it began is still quick to answer', () => {
  const plan = createWorldPlan({ seed: 31, epoch: EPOCH })
  const started = performance.now()
  const yearLater = EPOCH + 365 * DAY
  const world = plan.worldAt(yearLater)
  const tonight = plan.eventsBetween(yearLater, yearLater + 8 * HOUR)
  const elapsed = performance.now() - started
  assert.ok(world.weather.startsAt <= yearLater && yearLater < world.weather.endsAt)
  assert.ok(tonight.length > 100)
  assert.ok(elapsed < 1_500, `took ${elapsed.toFixed(0)} ms`)
  // And it agrees with a world that was asked about every day along the way.
  const steady = createWorldPlan({ seed: 31, epoch: EPOCH })
  for (let t = EPOCH; t < yearLater; t += DAY) steady.weatherAt(t)
  assert.equal(strip(steady.eventsBetween(yearLater, yearLater + 8 * HOUR)), strip(tonight))
})
