// Unit tests load single source files as data: URL modules, which cannot
// follow relative imports. Most files only import the world clock, so inline
// a fresh copy of it (fresh, so each load sees that test's stubbed window).
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const clockSource = await readFile(new URL('../../src/world/worldClock.ts', import.meta.url), 'utf8')
const clockJs = ts.transpileModule(clockSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
let generation = 0

export function linkWorldClock(outputText) {
  const url = `data:text/javascript;base64,${Buffer.from(clockJs).toString('base64')}#clock-${++generation}`
  return outputText.replace(/from\s+(['"])(?:\.\.?\/)+(?:world\/)?worldClock\1/g, `from '${url}'`)
}
