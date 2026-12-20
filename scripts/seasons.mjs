// The world's calendar for a year: npm run seasons [-- 2027]
// Lists each seasonal visitor (src/world/seasons.ts): when it's on, how often
// it comes, its note line, and whether it's switched on.
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/world/seasons.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const { SEASONS } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

const year = Number(process.argv[2]) || new Date().getUTCFullYear()
const HOUR = 3_600_000
const when = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

console.log(`This Quiet World calendar, ${year}\n`)
for (const season of SEASONS) {
  const [from, to] = season.window(year)
  // Sample the rate hourly to show its range and expected count.
  let expected = 0
  let low = Infinity
  let high = 0
  const notes = new Set()
  for (let t = from; t < to; t += HOUR) {
    const rate = season.perHour(t, year)
    expected += rate
    low = Math.min(low, rate)
    high = Math.max(high, rate)
    notes.add(season.note(t, year))
  }
  console.log(`${season.enabled ? '●' : '○'} ${season.id} (${season.kind})${season.enabled ? '' : '  [switched off]'}`)
  console.log(`    ${when(from)}  →  ${when(to)}  (${((to - from) / HOUR / 24).toFixed(1)} days)`)
  console.log(`    ${low === high ? `${low}` : `${low}-${high}`} an hour, about ${Math.round(expected)} in all (fewer in storms and busy moments)`)
  for (const note of notes) console.log(`    note: "${note}"`)
  console.log(`    preview: ?test=${season.kind}   or open the date: ?timeStart=${new Date(from + 12 * HOUR).toISOString().slice(0, 16)}Z\n`)
}
