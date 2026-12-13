import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { linkMeteorShowers, meteorShowersUrl } from './support/link-meteor-showers.mjs'

const { SHOWERS, SHOWER_BY_ID, showerAt, nextPeak, radiantAt } = await import(meteorShowersUrl)
const planSource = await readFile(new URL('../src/world/worldPlan.ts', import.meta.url), 'utf8')
const planJs = ts.transpileModule(planSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
}).outputText
const { createWorldPlan, skyFitsPhase } = await import(`data:text/javascript;base64,${Buffer.from(linkMeteorShowers(planJs)).toString('base64')}#plan-showers`)

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

test('each shower peaks when the IMO says it does', () => {
  // Published maxima (UT): IMO meteor shower calendars.
  const published = [
    ['geminids', '2025-12-14T08:00Z'],
    ['perseids', '2025-08-12T20:00Z'],
    ['quadrantids', '2025-01-03T15:00Z'],
    ['lyrids', '2025-04-22T13:00Z'],
  ]
  for (const [id, when] of published) {
    const expected = Date.parse(when)
    const found = nextPeak(SHOWER_BY_ID[id], expected - 20 * DAY)
    const off = Math.abs(found - expected) / HOUR
    assert.ok(off < 3, `${id}: ${new Date(found).toISOString()}, ${off.toFixed(1)} h off`)
  }
})

test('showers fall only around their nights, strongest at the peak', () => {
  assert.equal(showerAt(Date.parse('2026-03-10T23:00Z')), null)
  assert.equal(showerAt(Date.parse('2026-10-01T23:00Z')), null)
  assert.equal(showerAt(Date.parse('2026-12-17T23:00Z')), null)

  const geminidPeak = nextPeak(SHOWER_BY_ID.geminids, Date.parse('2026-12-01'))
  const peak = showerAt(geminidPeak)
  assert.equal(peak.shower.id, 'geminids')
  assert.ok(Math.abs(peak.strength - 1) < 0.01)
  // Geminids climb for days and drop away fast.
  const before = showerAt(geminidPeak - 2 * DAY)
  const after = showerAt(geminidPeak + 2 * DAY)
  assert.ok(before.perHour > 3 * (after?.perHour ?? 0), 'slow rise, fast fall')

  // The Quadrantids are over within a day.
  const quadrantids = nextPeak(SHOWER_BY_ID.quadrantids, Date.parse('2026-12-20'))
  assert.equal(showerAt(quadrantids)?.shower.id, 'quadrantids')
  assert.equal(showerAt(quadrantids + DAY), null)

  for (const shower of SHOWERS) assert.ok(showerAt(nextPeak(shower, Date.parse('2027-01-01'))).perHour > 5, shower.id)
})

test('a peak night is full of meteors; an ordinary night has none', () => {
  const peak = nextPeak(SHOWER_BY_ID.geminids, Date.parse('2026-12-01'))
  const plan = createWorldPlan({ seed: 9, epoch: peak - 10 * DAY })
  const meteors = plan.eventsBetween(peak - 4 * HOUR, peak + 4 * HOUR).filter((e) => e.type === 'meteor')
  // About 60 an hour on screen, less the time behind cloud.
  assert.ok(meteors.length > 8 * 30 && meteors.length < 8 * 70, `${meteors.length} in 8 hours`)
  assert.ok(meteors.every((e) => e.meteor.shower === 'geminids'))
  assert.ok(meteors.some((e) => e.meteor.fireball), 'a fireball or two')

  const quiet = createWorldPlan({ seed: 9, epoch: Date.parse('2026-03-01') })
  assert.equal(quiet.eventsBetween(Date.parse('2026-03-10'), Date.parse('2026-03-11')).filter((e) => e.type === 'meteor').length, 0)
})

test('every meteor streams away from the radiant, from open sky, and never in rain', () => {
  const peak = nextPeak(SHOWER_BY_ID.perseids, Date.parse('2026-08-01'))
  const plan = createWorldPlan({ seed: 21, epoch: peak - 10 * DAY })
  const meteors = plan.eventsBetween(peak - 3 * HOUR, peak + 3 * HOUR).filter((e) => e.type === 'meteor')
  assert.ok(meteors.length > 50)
  for (const { at, meteor } of meteors) {
    const radiant = radiantAt(SHOWER_BY_ID.perseids, at)
    const out = { x: meteor.startX - radiant.x, y: meteor.startY - radiant.y }
    // Travel points along the line out of the radiant (in the plan's own units).
    const cross = out.x * meteor.travelY - out.y * meteor.travelX
    const dot = out.x * meteor.travelX + out.y * meteor.travelY
    assert.ok(dot > 0, 'moving away from the radiant')
    assert.ok(Math.abs(cross) / (Math.hypot(out.x, out.y) * Math.hypot(meteor.travelX, meteor.travelY)) < 1e-6, 'on a line through it')
    assert.ok(meteor.startY >= 3 && meteor.startY <= 52 && meteor.startX >= 3 && meteor.startX <= 97)
    assert.ok(skyFitsPhase('shooting-star', plan.weatherAt(at).phase), 'only under clear sky')
  }
})

test('a shower night answers the same however it is asked, with no id clashes', () => {
  const peak = nextPeak(SHOWER_BY_ID.geminids, Date.parse('2026-12-01'))
  const epoch = peak - 2 * DAY
  const plan = createWorldPlan({ seed: 77, epoch })
  const rest = plan.eventsBetween(epoch, epoch + 4 * DAY).filter((e) => e.type !== 'meteor')
  // The same world, asked about in pieces: identical, meteors and all.
  const again = createWorldPlan({ seed: 77, epoch })
  const pieces = []
  for (let t = epoch; t < epoch + 4 * DAY; t += 7 * HOUR) pieces.push(...again.eventsBetween(t, Math.min(epoch + 4 * DAY, t + 7 * HOUR)))
  assert.equal(JSON.stringify(pieces.filter((e) => e.type !== 'meteor')), JSON.stringify(rest))
  assert.equal(JSON.stringify(pieces), JSON.stringify(plan.eventsBetween(epoch, epoch + 4 * DAY)))
  // Ids never collide with the world's other events.
  const ids = pieces.map((e) => e.id)
  assert.equal(new Set(ids).size, ids.length)
})
