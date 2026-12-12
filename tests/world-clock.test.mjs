import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

async function loadWorldClock() {
  const source = await readFile(new URL('../src/world/worldClock.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  })
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}#world-clock`)
}

const { createWorldClock } = await loadWorldClock()

const manualClock = (wallStart = Date.UTC(2026, 11, 13, 22, 0, 0)) =>
  createWorldClock({ mode: 'manual', wallStart, realNow: () => 5_000, realWallNow: () => 0 })

test('manual time stands still until stepped, and both clocks move together', () => {
  const clock = manualClock()
  assert.equal(clock.now(), 5_000)
  assert.equal(clock.wallNow(), Date.UTC(2026, 11, 13, 22, 0, 0))
  clock.step(1_500)
  assert.equal(clock.now(), 6_500)
  assert.equal(clock.wallNow(), Date.UTC(2026, 11, 13, 22, 0, 1, 500))
  assert.equal(clock.wallDate().toISOString(), '2026-12-13T22:00:01.500Z')
})

test('timers fire in time order, each at its own moment inside a long step', () => {
  const clock = manualClock()
  const seen = []
  clock.setTimeout(() => seen.push(['b', clock.now()]), 300)
  clock.setTimeout(() => seen.push(['a', clock.now()]), 100)
  clock.setTimeout(() => seen.push(['late', clock.now()]), 10_000)
  clock.step(1_000)
  assert.deepEqual(seen, [['a', 5_100], ['b', 5_300]])
  assert.equal(clock.pendingTimers(), 1)
})

test('a timer set from inside a timer can fire in the same step', () => {
  const clock = manualClock()
  const seen = []
  clock.setTimeout(() => {
    seen.push('first')
    clock.setTimeout(() => seen.push('chained'), 50)
  }, 100)
  clock.step(200)
  assert.deepEqual(seen, ['first', 'chained'])
})

test('intervals repeat and stop when cleared', () => {
  const clock = manualClock()
  let ticks = 0
  const id = clock.setInterval(() => { ticks += 1 }, 250)
  clock.step(1_000)
  assert.equal(ticks, 4)
  clock.clearInterval(id)
  clock.step(1_000)
  assert.equal(ticks, 4)
})

test('cleared timeouts never fire, and equal times keep creation order', () => {
  const clock = manualClock()
  const seen = []
  const cancelled = clock.setTimeout(() => seen.push('cancelled'), 100)
  clock.setTimeout(() => seen.push('one'), 100)
  clock.setTimeout(() => seen.push('two'), 100)
  clock.clearTimeout(cancelled)
  clock.step(100)
  assert.deepEqual(seen, ['one', 'two'])
})

test('each step draws one frame at the new time, after the timers', () => {
  const clock = manualClock()
  const frames = []
  let timerRan = false
  clock.setTimeout(() => { timerRan = true }, 20)
  clock.onManualFrame((time) => frames.push([time, timerRan]))
  clock.step(1000 / 30)
  clock.step(1000 / 30)
  assert.equal(frames.length, 2)
  assert.deepEqual(frames[0], [5_000 + 1000 / 30, true])
  assert.ok(Math.abs(frames[1][0] - (5_000 + 2000 / 30)) < 1e-9)
})

test('a 12-hour night steps through without drifting', () => {
  const clock = manualClock()
  let owls = 0
  clock.setInterval(() => { owls += 1 }, 60 * 60 * 1000)
  for (let i = 0; i < 12 * 60 * 60; i += 1) clock.step(1000) // one step per second keeps the test quick
  assert.equal(owls, 12)
  assert.equal(clock.wallNow() - Date.UTC(2026, 11, 13, 22, 0, 0), 12 * 60 * 60 * 1000)
})

test('runaway zero-delay timer chains are stopped instead of hanging the page', () => {
  const clock = manualClock()
  const loop = () => clock.setTimeout(loop, 0)
  loop()
  assert.throws(() => clock.step(1), /runaway timers/)
})

test('step is refused in real mode and for bad durations', () => {
  const real = createWorldClock({ mode: 'real', realNow: () => 1, realWallNow: () => 2 })
  assert.equal(real.now(), 1)
  assert.equal(real.wallNow(), 2)
  assert.throws(() => real.step(10), /time=manual/)
  assert.throws(() => manualClock().step(-1), />= 0/)
  assert.throws(() => manualClock().step(Number.NaN), />= 0/)
})
