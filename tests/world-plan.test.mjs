import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { linkMeteorShowers, seasonsUrl } from './support/link-meteor-showers.mjs'

async function loadWorldPlan() {
  const source = await readFile(new URL('../src/world/worldPlan.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  })
  return import(`data:text/javascript;base64,${Buffer.from(linkMeteorShowers(outputText)).toString('base64')}#world-plan`)
}

const { createWorldPlan, rareFitsPhase, lifeFitsPhase, skyFitsPhase, isHeroKind, isNotable, isVeryRare } = await loadWorldPlan()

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

test('an old world skips ahead to the same answers as one that lived every hour', () => {
  // A plan that built every cycle for 40 days, against one asked cold at day 40.
  const lived = createWorldPlan({ seed: 31, epoch: EPOCH })
  for (let t = EPOCH; t < EPOCH + 40 * DAY; t += 6 * HOUR) lived.eventsBetween(t, t + 6 * HOUR)
  const cold = createWorldPlan({ seed: 31, epoch: EPOCH })
  const from = EPOCH + 39 * DAY
  assert.equal(strip(cold.eventsBetween(from, from + DAY)), strip(lived.eventsBetween(from, from + DAY)))
  assert.equal(strip(cold.weatherAt(from + 5 * HOUR)), strip(lived.weatherAt(from + 5 * HOUR)))
  assert.equal(strip(cold.tideAt(from + 7 * HOUR)), strip(lived.tideAt(from + 7 * HOUR)))

  // Then asked about a week earlier than the history it keeps: rebuilt, same answers.
  const earlier = EPOCH + 30 * DAY
  assert.equal(strip(cold.eventsBetween(earlier, earlier + 4 * HOUR)), strip(createWorldPlan({ seed: 31, epoch: EPOCH }).eventsBetween(earlier, earlier + 4 * HOUR)))

  // A house world started long ago still answers quickly.
  const house = createWorldPlan({ seed: 1, epoch: EPOCH - 5 * 365 * DAY })
  const started = performance.now()
  house.worldAt(EPOCH)
  assert.ok(performance.now() - started < 400, 'five years of cycles are stepped over, not built')
})

test('weather covers every moment with no gaps, following the phase chain', () => {
  const plan = createWorldPlan({ seed: 99, epoch: EPOCH })
  let segment = plan.weatherAt(EPOCH)
  assert.equal(segment.phase, 'calm')
  assert.ok(segment.endsAt - segment.startsAt <= 10 * MINUTE, 'a new world shows weather quickly')
  const phases = new Set()
  while (segment.endsAt < EPOCH + 3 * DAY) {
    const next = plan.weatherAt(segment.endsAt)
    assert.equal(next.startsAt, segment.endsAt)
    assert.equal(next.phase, segment.nextPhase)
    assert.ok(next.index > segment.index)
    assert.equal(next.previousPhase, segment.phase)
    phases.add(next.phase)
    segment = next
  }
  for (const phase of ['calm', 'clearing', 'cold-front', 'rain', 'rain-front', 'snow', 'storm']) assert.ok(phases.has(phase), phase)
  for (const phase of phases) assert.ok(['calm', 'clearing', 'cold-front', 'rain', 'rain-front', 'sleet', 'snow', 'storm', 'thundersnow', 'ember'].includes(phase), phase)
  assert.equal(plan.weatherAt(EPOCH - HOUR).index, 0, 'times before the world began read as its first moment')
})

test('weather sometimes turns, thunders in the snow, or strikes ahead of the rain', () => {
  let tides = 0
  let turned = 0
  let thundersnow = 0
  let strikes = 0
  for (const seed of [3, 17, 404, 9001]) {
    const plan = createWorldPlan({ seed, epoch: EPOCH })
    let segment = plan.weatherAt(EPOCH)
    let sawSleet = false
    while (segment.endsAt < EPOCH + 30 * DAY) {
      if (segment.phase === 'rain-front' || segment.phase === 'cold-front') tides += 1
      if (segment.phase === 'sleet') {
        turned += 1
        sawSleet = true
        // Sleet always sits between rain and snow.
        assert.ok(['rain', 'snow'].includes(segment.previousPhase), `sleet after ${segment.previousPhase}`)
        assert.ok(['rain', 'snow'].includes(segment.nextPhase) && segment.nextPhase !== segment.previousPhase, `sleet before ${segment.nextPhase}`)
      }
      if (segment.phase === 'thundersnow') {
        thundersnow += 1
        assert.equal(segment.previousPhase, 'snow')
        assert.equal(segment.nextPhase, 'snow')
      }
      if (segment.strike) {
        strikes += 1
        assert.equal(segment.phase, 'rain-front', 'lightning lands before the rain')
        assert.ok(segment.strike.at > segment.startsAt && segment.strike.at < segment.endsAt)
        assert.ok(segment.endsAt - segment.startsAt >= 3.5 * MINUTE, 'a dry front gives the fire time to take')
        const event = plan.eventsBetween(segment.strike.at - 1, segment.strike.at + 1).find((e) => e.type === 'sky' && e.sky.kind === 'dry-strike')
        assert.ok(event, 'the strike is a planned moment')
      }
      segment = plan.weatherAt(segment.endsAt)
    }
    assert.ok(sawSleet, `seed ${seed}: a month holds some sleet`)
  }
  // About a fifth of weather turns; thundersnow and dry fronts are rarer.
  assert.ok(turned / tides > 0.1 && turned / tides < 0.3, `turned ${turned}/${tides}`)
  assert.ok(thundersnow > 0 && thundersnow / tides < 0.1, `thundersnow ${thundersnow}/${tides}`)
  assert.ok(strikes / tides > 0.08 && strikes / tides < 0.25, `dry fronts ${strikes}/${tides}`)
})

test('a fireball lights embers once or twice a night, and they burn out or are rained out', () => {
  const perNight = []
  let spells = 0
  let doused = 0
  for (const seed of [3, 17, 404, 9001, 2026]) {
    const plan = createWorldPlan({ seed, epoch: EPOCH })
    let segment = plan.weatherAt(EPOCH)
    let night = 0
    let nightEnds = EPOCH + 12 * HOUR
    while (segment.endsAt < EPOCH + 30 * DAY) {
      if (segment.startsAt >= nightEnds) {
        perNight.push(night)
        night = 0
        nightEnds += 12 * HOUR
      }
      if (segment.phase === 'ember') {
        spells += 1
        night += 1
        assert.equal(segment.previousPhase, 'calm', 'embers start under a calm sky')
        assert.ok(['clearing', 'rain'].includes(segment.nextPhase), `embers then ${segment.nextPhase}`)
        assert.ok(segment.endsAt - segment.startsAt >= 10 * MINUTE, 'long enough to watch it burn')
        if (segment.nextPhase === 'rain') {
          doused += 1
          assert.equal(plan.weatherAt(segment.endsAt).nextPhase, 'clearing')
        }
        // The scar has faded before the next cycle starts (the recorder cuts there).
        let still = plan.tideAt(segment.startsAt)
        while (still.tide !== 'still') still = plan.tideAt(still.endsAt)
        assert.ok(still.endsAt - segment.endsAt >= 35 * MINUTE, 'time for the scar to fade within the cycle')
        // No fireflies or second fireball during the fire.
        for (const event of plan.eventsBetween(segment.startsAt, segment.endsAt)) {
          assert.notEqual(event.type, 'fireflies')
          if (event.type === 'sky') assert.notEqual(event.sky.kind, 'meteor-impact')
        }
      }
      segment = plan.weatherAt(segment.endsAt)
    }
  }
  const mean = perNight.reduce((a, b) => a + b, 0) / perNight.length
  const none = perNight.filter((n) => n === 0).length / perNight.length
  assert.ok(mean > 1.2 && mean < 1.8, `embers per 12-hour night ${mean.toFixed(2)}`)
  assert.ok(none < 0.08, `nights without embers ${(none * 100).toFixed(0)}%`)
  assert.ok(doused / spells > 0.2 && doused / spells < 0.55, `rained out ${doused}/${spells}`)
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
          assert.ok(event.at >= lastRareMicroEnd, `rare sightings come one at a time (${event.rare})`)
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

test('worldAt reports the weather and everything under way', () => {
  const plan = createWorldPlan({ seed: 5, epoch: EPOCH })
  const train = plan.eventsBetween(EPOCH, EPOCH + 5 * DAY).find((e) => e.type === 'life' && e.life.kind === 'train')
  assert.ok(train)
  const midway = train.at + (train.endsAt - train.at) / 2
  const world = plan.worldAt(midway)
  assert.equal(world.weather.phase, plan.weatherAt(midway).phase)
  assert.ok(world.active.some((e) => e.id === train.id), 'the train is mid-crossing')
  assert.ok(!plan.worldAt(train.endsAt + 1).active.some((e) => e.id === train.id))
})

test('tides cover every moment, in their order, about 80-100 minutes a cycle', () => {
  const plan = createWorldPlan({ seed: 21, epoch: EPOCH })
  let tide = plan.tideAt(EPOCH)
  assert.equal(tide.tide, 'lively')
  const cycleStarts = []
  const next = { lively: ['weather', 'deep'], weather: ['deep'], deep: ['still'], still: ['lively'] }
  while (tide.endsAt < EPOCH + 5 * DAY) {
    const following = plan.tideAt(tide.endsAt)
    assert.equal(following.startsAt, tide.endsAt)
    assert.ok(next[tide.tide].includes(following.tide), `${tide.tide} then ${following.tide}`)
    if (following.tide === 'lively') cycleStarts.push(following.startsAt)
    // Weather only falls in the weather tide.
    for (let t = tide.startsAt; t < tide.endsAt; t += MINUTE) {
      const phase = plan.weatherAt(t).phase
      if (tide.tide !== 'weather') assert.equal(phase, 'calm', `${phase} during ${tide.tide}`)
    }
    tide = following
  }
  const lengths = cycleStarts.slice(1).map((start, i) => start - cycleStarts[i])
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length
  assert.ok(mean > 70 * MINUTE && mean < 105 * MINUTE, `mean cycle ${(mean / MINUTE).toFixed(0)} min`)
  assert.ok(Math.min(...lengths) >= 50 * MINUTE)
})

test('a night is full of small notable moments, and every long night holds one of the rarest', () => {
  const nights = []
  let veryRare = 0
  let longNightsWithout = 0
  for (let seed = 100; seed < 400; seed += 1) {
    const plan = createWorldPlan({ seed, epoch: EPOCH })
    // Skip the opening hours of a new world and look at an ordinary night.
    const from = EPOCH + DAY
    const events = plan.eventsBetween(from, from + 8 * HOUR)
    nights.push(events.filter(isNotable).length)
    for (const event of events.filter((e) => e.type === 'rare' && ['aurora', 'supernova', 'owl-army', 'owl-ufo'].includes(e.rare))) {
      veryRare += 1
      const tide = plan.tideAt(event.at).tide
      if (event.rare === 'aurora' || event.rare === 'supernova') assert.equal(tide, 'deep', `${event.rare} outside the deep tide`)
      else assert.ok(tide === 'lively' || tide === 'still', `${event.rare} in the ${tide} tide`)
    }
    const long = plan.eventsBetween(from, from + 12 * HOUR)
    if (!long.some((e) => e.type === 'rare' && ['aurora', 'supernova', 'owl-army', 'owl-ufo'].includes(e.rare))) longNightsWithout += 1
  }
  const mean = nights.reduce((a, b) => a + b, 0) / nights.length
  assert.ok(mean >= 8 && mean <= 14, `mean notable per 8 h ${mean.toFixed(2)}`)
  assert.ok(Math.max(...nights) <= 22, `busiest night ${Math.max(...nights)}`)
  const perNight = veryRare / nights.length
  assert.ok(perNight > 0.6 && perNight < 1.4, `rarest per 8 h ${perNight.toFixed(2)}`)
  assert.ok(longNightsWithout <= 6, `${longNightsWithout} of 300 twelve-hour nights without a rare sight`)
})

test('the deep tide is quiet; the lively tide is where small moments gather', () => {
  const plan = createWorldPlan({ seed: 77, epoch: EPOCH })
  const time = { lively: 0, deep: 0 }
  const count = { lively: 0, deep: 0 }
  for (let t = EPOCH; t < EPOCH + 5 * DAY; t += MINUTE) {
    const tide = plan.tideAt(t).tide
    if (tide in time) time[tide] += MINUTE
  }
  for (const event of plan.eventsBetween(EPOCH, EPOCH + 5 * DAY)) {
    if (event.type !== 'sky' && event.type !== 'halo' && event.type !== 'fireflies') continue
    const tide = plan.tideAt(event.at).tide
    if (tide in count) count[tide] += 1
    if (event.type === 'fireflies') assert.equal(tide === 'lively' || tide === 'weather', true, `fireflies in ${tide}`)
  }
  const livelyRate = count.lively / time.lively
  const deepRate = count.deep / time.deep
  assert.ok(livelyRate > deepRate * 2.5, `lively ${(livelyRate * HOUR).toFixed(0)}/h vs deep ${(deepRate * HOUR).toFixed(0)}/h`)
})

test('a new world opens with weather soon and an owl or a lantern in its first minutes', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const plan = createWorldPlan({ seed, epoch: EPOCH })
    const opening = plan.eventsBetween(EPOCH, EPOCH + 12 * MINUTE).filter(isNotable)
    assert.ok(opening.some((e) => (e.type === 'rare' && e.rare === 'owl') || (e.type === 'life' && e.life.kind === 'lantern')), `seed ${seed}`)
    const weather = plan.weatherAt(plan.tideAt(EPOCH).endsAt + 2 * MINUTE).phase
    assert.notEqual(weather, 'calm', `seed ${seed} has weather after its opening`)
  }
})

test('a world opened a year after it began is still quick to answer', () => {
  const plan = createWorldPlan({ seed: 31, epoch: EPOCH })
  const started = performance.now()
  const yearLater = EPOCH + 365 * DAY
  const world = plan.worldAt(yearLater)
  const tonight = plan.eventsBetween(yearLater, yearLater + 8 * HOUR)
  const elapsed = performance.now() - started
  assert.ok(world.weather.startsAt <= yearLater && yearLater < world.weather.endsAt)
  assert.ok(tonight.length > 50)
  assert.ok(elapsed < 1_500, `took ${elapsed.toFixed(0)} ms`)
  // And it agrees with a world that was asked about every day along the way.
  const steady = createWorldPlan({ seed: 31, epoch: EPOCH })
  for (let t = EPOCH; t < yearLater; t += DAY) steady.weatherAt(t)
  assert.equal(strip(steady.eventsBetween(yearLater, yearLater + 8 * HOUR)), strip(tonight))
})

// --- The calendar's visitors (seasons.ts) ----------------------------------------

const seasonal = (events) => events.filter((e) => e.type === 'rare' && (e.rare === 'sleigh' || e.rare === 'fireworks'))
const everythingElse = (events) => events.filter((e) => !(e.type === 'rare' && (e.rare === 'sleigh' || e.rare === 'fireworks')))

test('the sleigh comes through its season, most of all on Christmas Eve, and never outside it', () => {
  const epoch = Date.UTC(2026, 10, 1)
  let season = 0
  let eve = 0
  let outside = 0
  for (let seed = 1; seed <= 30; seed += 1) {
    const plan = createWorldPlan({ seed, epoch })
    // A week of ordinary season nights (18-23 Dec), the night of the 24th, and the week before.
    season += seasonal(plan.eventsBetween(Date.UTC(2026, 11, 18), Date.UTC(2026, 11, 24))).length
    eve += seasonal(plan.eventsBetween(Date.UTC(2026, 11, 24, 15), Date.UTC(2026, 11, 25, 9))).length
    outside += seasonal(plan.eventsBetween(Date.UTC(2026, 11, 9), Date.UTC(2026, 11, 16, 23))).length
  }
  assert.equal(outside, 0)
  const perNight = season / 30 / 6 / 3 // per 8 hours
  const perEve = eve / 30
  assert.ok(perNight > 0.6 && perNight < 2, `about one a night in the season: ${perNight.toFixed(2)}`)
  assert.ok(perEve > 6, `several on Christmas Eve: ${perEve.toFixed(1)}`)
})

test('fireworks go off for a day around New Year, as midnight goes round the world', () => {
  const plan = createWorldPlan({ seed: 9, epoch: Date.UTC(2026, 10, 1) })
  const shows = plan.eventsBetween(Date.UTC(2026, 11, 30), Date.UTC(2027, 0, 3)).filter((e) => e.type === 'rare' && e.rare === 'fireworks')
  assert.ok(shows.length > 12, `${shows.length} displays`)
  for (const show of shows) {
    assert.ok(show.at >= Date.UTC(2026, 11, 31, 10) && show.at < Date.UTC(2027, 0, 1, 12))
    assert.equal(show.endsAt - show.at, 84_000)
  }
})

test('seasonal visitors keep to free moments, keep out of storms, and move nothing else', async () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const plan = createWorldPlan({ seed, epoch: Date.UTC(2026, 10, 1) })
    const from = Date.UTC(2026, 11, 24, 12)
    const events = plan.eventsBetween(from, from + DAY)
    const visitors = seasonal(events)
    const notable = everythingElse(events).filter((e) => isNotable(e))
    for (const visitor of visitors) {
      assert.notEqual(plan.weatherAt(visitor.at).phase, 'storm')
      assert.notEqual(plan.weatherAt(visitor.at).phase, 'thundersnow')
      for (const other of notable) assert.ok(visitor.endsAt <= other.at || visitor.at >= other.endsAt, `seed ${seed}: sleigh overlaps ${other.rare ?? other.life?.kind}`)
    }
    assert.ok(visitors.every((v) => isNotable(v) && !isVeryRare(v)))
    // The same world's own moments, with or without the season around them.
    const later = Date.UTC(2027, 1, 24, 12)
    assert.equal(seasonal(plan.eventsBetween(later, later + DAY)).length, 0)
  }
  // Switch every season off: everything else in the world is exactly as it was.
  const { SEASONS } = await import(seasonsUrl)
  const from = Date.UTC(2026, 11, 20)
  const withSeasons = everythingElse(createWorldPlan({ seed: 18, epoch: Date.UTC(2026, 10, 1) }).eventsBetween(from, from + 14 * DAY))
  for (const season of SEASONS) season.enabled = false
  try {
    const plain = createWorldPlan({ seed: 18, epoch: Date.UTC(2026, 10, 1) }).eventsBetween(from, from + 14 * DAY)
    assert.equal(seasonal(plain).length, 0)
    assert.equal(strip(plain), strip(withSeasons))
  } finally {
    for (const season of SEASONS) season.enabled = true
  }
  // Ids stay unique when a season shares the night with everything else.
  const plan = createWorldPlan({ seed: 5, epoch: Date.UTC(2026, 10, 1) })
  const all = plan.eventsBetween(Date.UTC(2026, 11, 24), Date.UTC(2026, 11, 26))
  assert.equal(new Set(all.map((e) => e.id)).size, all.length)
})

test('the fox keeps to deep snow and free moments, and moves nothing else', () => {
  const from = Date.UTC(2026, 11, 23)
  const isFox = (e) => e.type === 'rare' && e.rare === 'snow-fox'
  let foxes = 0
  let snowfalls = 0
  for (let seed = 11; seed <= 40; seed += 1) {
    const plan = createWorldPlan({ seed, epoch: Date.UTC(2026, 10, 1) })
    // A day at a time: one long question only answers for the history the plan keeps.
    const days = (start, count) => Array.from({ length: count }, (_, day) => plan.eventsBetween(start + day * DAY, start + (day + 1) * DAY)).flat()
    assert.equal(days(Date.UTC(2026, 11, 1), 22).filter(isFox).length, 0, 'none before he arrived')
    const events = days(from, 20)
    for (let w = plan.weatherAt(from); w.startsAt < from + 20 * DAY; w = plan.weatherAt(w.endsAt)) if (w.phase === 'snow' && w.previousPhase !== 'thundersnow') snowfalls += 1
    assert.equal(new Set(events.map((e) => e.id)).size, events.length)
    for (const fox of events.filter(isFox)) {
      foxes += 1
      assert.equal(plan.weatherAt(fox.at).phase, 'snow')
      assert.equal(plan.weatherAt(fox.endsAt).phase, 'snow')
      for (const back of [3, 5, 6.9]) assert.ok(['snow', 'thundersnow'].includes(plan.weatherAt(fox.at - back * MINUTE).phase), 'snow has had time to lie')
      for (const other of events.filter((e) => e !== fox && isNotable(e))) assert.ok(fox.endsAt <= other.at || fox.at >= other.endsAt)
    }
  }
  const share = foxes / snowfalls
  assert.ok(share > 0.4 && share < 0.6, `every other snowfall: ${share.toFixed(2)}`)
})

test('the Christmas video\'s world has no fox until that night is over', () => {
  const plan = createWorldPlan({ seed: 10, epoch: Date.UTC(2026, 0, 1) })
  const foxes = []
  for (let day = Date.UTC(2026, 11, 20); day < Date.UTC(2027, 0, 20); day += DAY) foxes.push(...plan.eventsBetween(day, day + DAY).filter((e) => e.rare === 'snow-fox'))
  assert.ok(foxes.length > 0)
  assert.ok(foxes.every((e) => e.at >= Date.UTC(2026, 11, 26)))
})
