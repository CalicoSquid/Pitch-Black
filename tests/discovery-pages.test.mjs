import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { VIDEO_NIGHTS } from '../scripts/nights.mjs'

async function text(path) { return readFile(new URL(path, import.meta.url), 'utf8') }

const DOORWAYS = ['rain', 'storm', 'snow', 'fire']
const NIGHT_PAGES = ['nights', ...VIDEO_NIGHTS.map((night) => `nights/${night.n}`)]
const OLD_PAGES = ['/rain-sounds', '/black-screen', '/black-screen-for-sleep', '/sleep-tools', '/sleep-timer', '/bedside-clock']

test('the doorway pages are static, canonical, distinct, and open the live world in their weather', async () => {
  await assert.rejects(access(new URL('../public/about/index.html', import.meta.url)))
  const titles = new Set()
  const descriptions = new Set()
  for (const slug of [...DOORWAYS, ...NIGHT_PAGES]) {
    const html = await text(`../${slug}/index.html`)
    assert.match(html, new RegExp(`<link rel="canonical" href="https://thisquiet\\.world/${slug}/"`))
    assert.match(html, /<h1>[^<]+<\/h1>/)
    // The cookieless analytics beacon is the one script allowed; the world comes in through an iframe.
    assert.doesNotMatch(html.replace('<script src="/cf-analytics.js" defer></script>', ''), /<script[^>]+(?:src=|type=["']module["'])/i, 'informational pages must not boot the app themselves')
    assert.match(html, /type="application\/ld\+json"/)
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1]
    const description = html.match(/<meta name="description" content="([^"]+)"/i)?.[1]
    assert.ok(title && description)
    titles.add(title); descriptions.add(description)
    if (NIGHT_PAGES.includes(slug)) continue
    assert.ok(html.includes(`<iframe src="/?embed=1&amp;entry=${slug}"`), `${slug} shows its live world`)
    assert.ok(html.includes(`href="/?entry=${slug}"`), `${slug} links into its world`)
    for (const other of DOORWAYS.filter((o) => o !== slug)) assert.ok(html.includes(`href="/${other}/"`), `${slug} links to ${other}`)
    // Enough real words to be worth indexing.
    const words = html.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length
    assert.ok(words > 250, `${slug}: ${words} words`)
  }
  assert.equal(titles.size, DOORWAYS.length + NIGHT_PAGES.length)
  assert.equal(descriptions.size, DOORWAYS.length + NIGHT_PAGES.length)
})

test('the homepage tells the story of the world in plain HTML, below the world', async () => {
  const home = await text('../index.html')
  assert.match(home, /<html lang="en" class="with-story">/)
  assert.match(home, /<main class="tqw-story" id="story">/)
  assert.match(home, /<h1>A little world to fall asleep to<\/h1>/)
  for (const slug of DOORWAYS) assert.ok(home.includes(`href="/${slug}/"`))
  assert.match(home, /scroll-snap-type:y mandatory/)
  assert.match(home, /contain:layout paint/)
  // Embedded and recorded views hide the story and stay out of search.
  assert.match(home, /html\[data-embedded\] \.tqw-story/)
  assert.match(home, /\(\?:test\|embed\|record\)=/)
})

test('sitemap, Vite entries, redirects, About and the app agree on the new routes', async () => {
  const [about, sitemap, vite, netlify, app, entry] = await Promise.all([
    text('../about/index.html'), text('../public/sitemap.xml'), text('../vite.config.ts'), text('../netlify.toml'), text('../src/App.tsx'), text('../src/entryIntent.ts'),
  ])
  for (const route of ['/', ...DOORWAYS.map((s) => `/${s}/`), ...NIGHT_PAGES.map((s) => `/${s}/`), '/about/']) assert.ok(sitemap.includes(`<loc>https://thisquiet.world${route}</loc>`), route)
  for (const old of OLD_PAGES) {
    assert.ok(!sitemap.includes(old), `sitemap drops ${old}`)
    assert.ok(!about.includes(`href="${old}`), `About drops ${old}`)
    for (const variant of [old, `${old}/`, `${old}/index.html`]) assert.ok(netlify.includes(`from = "${variant}"`), `redirect for ${variant}`)
    await assert.rejects(access(new URL(`..${old}/index.html`, import.meta.url)), `${old} is gone`)
  }
  assert.match(netlify, /from = "\/rain-sounds\/"\r?\n  to = "\/rain\/"\r?\n  status = 301/)
  assert.match(netlify, /from = "\/sleep-timer\/"\r?\n  to = "\/\?entry=sleep-timer"/)
  assert.match(netlify, /from = "\/bedside-clock\/"\r?\n  to = "\/\?entry=clock"/)
  for (const slug of DOORWAYS) {
    assert.ok(vite.includes(`'${slug}/index.html'`))
    assert.ok(about.includes(`href="/${slug}/"`))
    assert.ok(netlify.includes(`from = "/${slug}"`))
  }
  for (const page of NIGHT_PAGES) {
    assert.ok(vite.includes(`'${page}/index.html'`), page)
    assert.ok(netlify.includes(`from = "/${page}"`), page)
  }
  for (const night of VIDEO_NIGHTS) await access(new URL(`../public/nights/night-${night.n}.jpg`, import.meta.url))
  assert.match(netlify, /from = "\/videos\/\*"\r?\n  to = "\/nights\/:splat"\r?\n  status = 301/)
  assert.ok(app.includes('href="/#story"'))
  assert.ok(!app.includes('href="/sleep-tools/"'))
  assert.ok(app.includes("entryMode === 'sleep-timer'"))
  assert.match(entry, /'rain', 'storm', 'snow', 'fire'/)
})

test('service worker gives every static page its own cache key and never falls back to home for those routes', async () => {
  const sw = await text('../public/sw.js')
  for (const route of ['/about/', ...DOORWAYS.map((s) => `/${s}/`), ...NIGHT_PAGES.map((s) => `/${s}/`)]) {
    assert.ok(sw.includes(`['${route}', '${route}']`))
  }
  for (const old of OLD_PAGES) assert.ok(!sw.includes(`'${old}/'`), `worker forgets ${old}`)
  assert.match(sw, /if \(staticCacheKey\)[\s\S]*status: 503/)
  assert.match(sw, /return caches\.match\('\/index\.html'\)/)
  // Redirects pass straight through to the browser.
  assert.match(sw, /response\.type === 'opaqueredirect'\) return response/)
})

test('service worker bypasses sitemap and crawler text files instead of feeding them to the SPA fallback', async () => {
  const sw = await text('../public/sw.js')
  for (const route of ['/sitemap.xml', '/robots.txt', '/llms.txt']) {
    assert.ok(sw.includes(`'${route}'`))
  }
  assert.match(sw, /NETWORK_ONLY_STATIC_PATHS\.has\(url\.pathname\)\) return/)

  const handlers = new Map()
  const context = {
    URL,
    Set,
    Map,
    Promise,
    Response,
    self: {
      location: { origin: 'https://thisquiet.world' },
      addEventListener(type, handler) { handlers.set(type, handler) },
      skipWaiting() { return Promise.resolve() },
      clients: { claim() { return Promise.resolve() } },
    },
    caches: {
      keys: async () => [],
      delete: async () => true,
      match: async () => undefined,
      open: async () => ({ addAll: async () => {}, put: async () => {} }),
    },
    fetch: async () => { throw new Error('worker must not fetch bypassed static endpoints') },
  }
  vm.runInNewContext(sw, context)
  const fetchHandler = handlers.get('fetch')

  for (const route of ['/sitemap.xml', '/robots.txt', '/llms.txt']) {
    let responded = false
    let waited = false
    fetchHandler({
      request: { method: 'GET', mode: 'navigate', url: `https://thisquiet.world${route}` },
      respondWith() { responded = true },
      waitUntil() { waited = true },
    })
    assert.equal(responded, false, `${route} must bypass service-worker response handling`)
    assert.equal(waited, false, `${route} must not be cached by the service worker`)
  }
})

test('slashless static navigations cache under their canonical page key, never /index.html', async () => {
  const sw = await text('../public/sw.js')
  const handlers = new Map()
  const writes = []
  const context = {
    URL,
    Map,
    Promise,
    Response,
    self: {
      location: { origin: 'https://thisquiet.world' },
      addEventListener(type, handler) { handlers.set(type, handler) },
      skipWaiting() { return Promise.resolve() },
      clients: { claim() { return Promise.resolve() } },
    },
    caches: {
      keys: async () => [],
      delete: async () => true,
      match: async () => undefined,
      open: async () => ({
        addAll: async () => {},
        put: async (key) => { writes.push(key) },
      }),
    },
    fetch: async () => new Response('<!doctype html><title>static</title>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }),
  }
  vm.runInNewContext(sw, context)
  const fetchHandler = handlers.get('fetch')
  assert.equal(typeof fetchHandler, 'function')

  for (const route of ['/about', '/rain', '/storm', '/snow', '/fire', ...NIGHT_PAGES.map((s) => `/${s}`)]) {
    writes.length = 0
    const waits = []
    let responsePromise
    fetchHandler({
      request: { method: 'GET', mode: 'navigate', url: `https://thisquiet.world${route}` },
      respondWith(value) { responsePromise = value },
      waitUntil(value) { waits.push(value) },
    })
    const response = await responsePromise
    await Promise.all(waits)
    assert.equal(response.status, 200)
    assert.deepEqual(writes, [`${route}/`])
    assert.equal(writes.includes('/index.html'), false)
  }
})

test('control dock keeps keyboard-only focus pinning and sunrise exits stay mounted through fade state', async () => {
  const [css, hook] = await Promise.all([text('../src/App.css'), text('../src/sunrise/useSunriseAlarm.ts')])
  assert.match(css, /\.control-dock:has\(:focus-visible\)/)
  assert.doesNotMatch(css, /\.control-dock:focus-within/)
  assert.match(hook, /type PreviewExit/)
  assert.match(hook, /setPreviewExit\(\{ startedAt: now, fromFraction: 1 \}\)/)
  assert.match(hook, /setRuntime\(makeFinishingRuntime\(current, nowMs, 'cancelled', SUNRISE_CANCEL_FADE_MS\)\)/)
})
