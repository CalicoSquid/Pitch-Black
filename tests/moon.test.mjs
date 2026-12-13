import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/world/moon.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
const { moonAt, isSouthern } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)

const MINUTE = 60_000
const DAY = 86_400_000
const near = (actual, expected, what) => {
  const off = Math.abs(actual - expected) / MINUTE
  assert.ok(off < 15, `${what}: off by ${off.toFixed(1)} minutes (${new Date(actual).toISOString()})`)
}

// Published times (UTC), several of them eclipses.
const NEW_MOONS = ['2000-01-06T18:14Z', '2017-08-21T18:30Z', '2024-04-08T18:21Z']
const FULL_MOONS = ['2023-08-31T01:36Z', '2024-04-23T23:49Z', '2025-03-14T06:55Z']

test('new and full moons land within minutes of the published times', () => {
  for (const iso of NEW_MOONS) {
    const t = Date.parse(iso)
    near(moonAt(t + 3 * DAY).previousNew, t, `new moon ${iso}`)
  }
  for (const iso of FULL_MOONS) {
    const t = Date.parse(iso)
    near(moonAt(t - 3 * DAY).full, t, `full moon ${iso}`)
  }
})

test('phase, light and names follow the month', () => {
  const full = Date.parse('2024-04-23T23:49Z')
  const atFull = moonAt(full)
  assert.ok(atFull.illumination > 0.999)
  assert.equal(atFull.name, 'full moon')

  const newMoon = Date.parse('2024-04-08T18:21Z')
  assert.equal(moonAt(newMoon + 6 * 60 * MINUTE).name, 'new moon')
  assert.equal(moonAt(newMoon + 3 * DAY).name, 'waxing crescent')
  assert.ok(moonAt(newMoon + 3 * DAY).waxing)
  assert.equal(moonAt(full + 4 * DAY).name, 'waning gibbous')

  // The first quarter of that month: 15 Apr 2024, 19:13 UTC, half lit.
  const quarter = moonAt(Date.parse('2024-04-15T19:13Z'))
  assert.equal(quarter.name, 'first quarter')
  assert.ok(Math.abs(quarter.illumination - 0.5) < 0.01, `quarter ${quarter.illumination}`)
  // Last quarter, 1 May 2024, 11:27 UTC.
  const last = moonAt(Date.parse('2024-05-01T11:27Z'))
  assert.equal(last.name, 'last quarter')
  assert.ok(Math.abs(last.illumination - 0.5) < 0.01, `last quarter ${last.illumination}`)

  // Phase always moves forward through a month, with no jumps.
  let previous = moonAt(newMoon + 10 * MINUTE).phase
  for (let t = newMoon + 6 * 60 * MINUTE; t < newMoon + 29 * DAY; t += 6 * 60 * MINUTE) {
    const { phase } = moonAt(t)
    assert.ok(phase > previous && phase < 1, `phase moves on at ${new Date(t).toISOString()}`)
    previous = phase
  }
})

test('the southern hemisphere is told apart by timezone', () => {
  for (const zone of ['Australia/Sydney', 'Pacific/Auckland', 'America/Argentina/Buenos_Aires', 'America/Sao_Paulo', 'Africa/Johannesburg']) {
    assert.equal(isSouthern(zone), true, zone)
  }
  for (const zone of ['Europe/London', 'Europe/Berlin', 'America/New_York', 'Asia/Tokyo', 'Africa/Lagos', '']) {
    assert.equal(isSouthern(zone), false, zone)
  }
})
