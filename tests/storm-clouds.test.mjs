import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

// Only the noise is needed, so the landscape's own imports are left out.
async function noise() {
  const source = await readFile(new URL('../src/world/distantLandscape.ts', import.meta.url), 'utf8')
  const clean = source.replace(/^import .*$/gm, '')
  const { outputText } = ts.transpileModule(clean, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } })
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}#storm-noise`)
}

test('the remembered noise gives exactly the numbers the clouds were designed with', async () => {
  const { fbm2D, landNoise } = await noise()
  for (const seed of [27.4 + 41.3, 83.2 + 171.2]) {
    const quick = landNoise(seed)
    for (let i = 0; i < 4_000; i++) {
      const x = (i % 97) * 0.151
      const y = (i % 61) * 0.263
      assert.equal(quick(x, y), fbm2D(x, y, seed))
    }
    assert.equal(quick(-3.2, 400.7), fbm2D(-3.2, 400.7, seed))
  }
})
