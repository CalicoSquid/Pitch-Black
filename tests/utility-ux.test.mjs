import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

async function text(path) { return readFile(new URL(path, import.meta.url), 'utf8') }

test('More is reduced to Sleep, Wake and Utilities while immediate controls stay in the dock', async () => {
  const app = await text('../src/App.tsx')
  assert.match(app, /<div className="utility-section-title">Sleep<\/div>/)
  assert.match(app, /<strong>Sleep timer<\/strong>/)
  assert.match(app, /<div className="utility-section-title">Wake<\/div>/)
  assert.match(app, /<strong>Sunrise alarm<\/strong>/)
  assert.match(app, /<div className="utility-section-title">Utilities<\/div>/)
  assert.match(app, /<strong>Volume<\/strong>/)
  assert.match(app, /<strong>Keep screen on<\/strong>/)
  assert.match(app, /href="\/about\/"/)
  assert.doesNotMatch(app, /Share this world/)
  assert.doesNotMatch(app, /Reset world/)

  const dockStart = app.indexOf('<nav className={`control-dock')
  assert.ok(dockStart >= 0)
  const dock = app.slice(dockStart)
  assert.match(dock, /className=\{`sky-chip/)
  assert.match(dock, /Mute nighttime sound|Enable nighttime sound/)
  // Clock and fullscreen moved into More.
  const more = app.slice(app.indexOf('id="pitchblack-utilities"'), dockStart)
  assert.match(more, /aria-label="Toggle clock"/)
  assert.match(more, /Enter fullscreen|Exit fullscreen/)
})

test('sleep timer uses a dedicated alarm-style dialog with explicit start, status and cancel actions', async () => {
  const [dialog, app, css] = await Promise.all([
    text('../src/ui/SleepTimerDialog.tsx'),
    text('../src/App.tsx'),
    text('../src/App.css'),
  ])
  assert.match(dialog, /className="sunrise-dialog sleep-timer-dialog"/)
  assert.match(dialog, /A QUIET END/)
  assert.match(dialog, /Sleep timer/)
  assert.match(dialog, /Start timer/)
  assert.match(dialog, /Update timer/)
  assert.match(dialog, /Cancel timer/)
  assert.match(dialog, /final minute/)
  assert.match(dialog, /sunrise alarm has its own wake sound/i)
  assert.match(app, /<SleepTimerDialog/)
  assert.match(css, /\.sleep-timer-dialog-body/)
  assert.match(css, /\.utility-menu-copy strong \{[\s\S]*font-size: 14px/)
  assert.match(css, /\.control-dock:has\(:focus-visible\)/)
  assert.doesNotMatch(css, /\.control-dock:focus-within/)
})

test('About owns the lightweight share action and remains independent of the app engine', async () => {
  // The cookieless analytics beacon is the one script allowed; it boots nothing.
  const about = (await text('../about/index.html')).replace('<script src="/cf-analytics.js" defer></script>', '')
  assert.match(about, /Share This Quiet World/)
  assert.match(about, /navigator\.share/)
  assert.doesNotMatch(about, /type=["']module["']/i)
  assert.doesNotMatch(about, /src=["'][^"']*\.js/i)
})


test('live sunrise alarm takes over the bedside dock and snooze returns to the normal world UI', async () => {
  const [app, wake, css] = await Promise.all([
    text('../src/App.tsx'),
    text('../src/sunrise/SunriseDialog.tsx'),
    text('../src/App.css'),
  ])
  assert.match(app, /className=\{`control-dock sunrise-alarm-dock visible/)
  assert.match(app, /Good morning/)
  assert.match(app, /Snooze · 9 min/)
  assert.match(app, /sunrise-dock-finish/)
  assert.match(app, /Waking again at/)
  assert.match(app, /setSnoozeConfirmationVisible\(false\), 1800/)
  assert.match(app, /sunrise\.runtime\.lifecycle !== 'holding' && !snoozeConfirmationVisible/)
  assert.doesNotMatch(wake, /phase === 'holding'/)
  assert.doesNotMatch(wake, /sunrise-snoozed-status/)
  assert.match(css, /\.sunrise-alarm-dock/)
  assert.match(css, /\.sunrise-dock-snooze/)
  assert.match(css, /\.sunrise-snooze-confirmation/)
})
