// worldPlan.ts and morningCard.ts import meteorShowers.ts (pure, no imports of
// its own). Point that import at a data: URL copy, as link-world-clock does.
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../../src/world/meteorShowers.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
export const meteorShowersUrl = `data:text/javascript;base64,${Buffer.from(js).toString('base64')}#meteor-showers`

// seasons.ts (pure, no imports) is linked the same way: worldPlan.ts uses it.
const seasonsSource = await readFile(new URL('../../src/world/seasons.ts', import.meta.url), 'utf8')
const seasonsJs = ts.transpileModule(seasonsSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
export const seasonsUrl = `data:text/javascript;base64,${Buffer.from(seasonsJs).toString('base64')}#seasons`

export function linkMeteorShowers(outputText) {
  return outputText
    .replace(/from\s+(['"])\.\/meteorShowers\1/g, `from '${meteorShowersUrl}'`)
    .replace(/from\s+(['"])\.\/seasons\1/g, `from '${seasonsUrl}'`)
}
