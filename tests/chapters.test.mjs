import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

async function load(relative) {
  const bundle = await rolldown({ input: fileURLToPath(new URL(relative, import.meta.url)), platform: 'node', logLevel: 'silent' })
  const { output } = await bundle.generate({ format: 'esm' })
  return import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString('base64')}`)
}

// chapters.ts pulls in the plan, the card and the showers: bundle it whole.
const { chaptersFor, chapterText, timestamp } = await load('../src/world/chapters.ts')
const { createWorldPlan, isNotable } = await load('../src/world/worldPlan.ts')

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const EPOCH = Date.UTC(2026, 0, 1)
const FROM = Date.UTC(2026, 10, 14, 22) // an ordinary night, no meteor shower

test('timestamps read the way YouTube wants them', () => {
  assert.equal(timestamp(0), '0:00')
  assert.equal(timestamp(14 * MINUTE + 32_400), '14:32')
  assert.equal(timestamp(HOUR + 16 * MINUTE + 4_000), '1:16:04')
  assert.equal(timestamp(11 * HOUR + 59 * MINUTE + 59_999), '11:59:59')
})

test('a 12-hour night: starts at 0:00, every notable moment and change of weather, ten seconds apart', () => {
  const plan = createWorldPlan({ seed: 1, epoch: EPOCH })
  const to = FROM + 12 * HOUR
  const chapters = chaptersFor(plan, FROM, to)
  assert.equal(chapters[0].at, FROM)
  assert.equal(chapters[0].title, 'Nightfall')
  assert.ok(chapters.length >= 3)
  for (let i = 1; i < chapters.length; i += 1) assert.ok(chapters[i].at - chapters[i - 1].at >= 10_000)
  assert.ok(to - chapters[chapters.length - 1].at >= 10_000)

  const notable = plan.eventsBetween(FROM, to).filter(isNotable)
  for (const event of notable) {
    assert.ok(chapters.some((c) => Math.abs(c.at - event.at) < 10_000), `notable moment at ${timestamp(event.at - FROM)} has a chapter`)
  }
  const text = chapterText(chapters, FROM)
  assert.match(text, /^0:00 Nightfall\n/)
  for (const line of text.split('\n')) assert.match(line, /^(\d+:)?\d{1,2}:\d{2} [A-Z]/)

  // Same seed, same chapters.
  assert.deepEqual(chaptersFor(createWorldPlan({ seed: 1, epoch: EPOCH }), FROM, to), chapters)
})

test('too few chapters for YouTube: no chapter list at all', () => {
  assert.equal(chapterText([{ at: FROM, title: 'Nightfall' }], FROM), '')
})
