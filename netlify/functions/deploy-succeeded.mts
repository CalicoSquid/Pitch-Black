import { getStore } from '@netlify/blobs'

/**
 * IndexNow: after each production deploy, tell Bing (and the other IndexNow
 * engines: Yandex, Seznam, Naver...) which pages changed, so they're recrawled
 * in days rather than weeks. Netlify runs this by its name, deploy-succeeded.
 *
 * "Changed" means the page's <lastmod> in the sitemap moved since the last
 * submission (kept in Netlify Blobs store 'indexnow'), so an ordinary deploy
 * sends nothing. Bump a page's lastmod in public/sitemap.xml when its content
 * changes. For one-off submissions (old URLs that now redirect): npm run indexnow.
 */

const SITE = 'https://thisquiet.world'
export const INDEXNOW_KEY = 'b213eac214ea0be9366e088faaf7a7b4'

const reply = (text: string) => new Response(text, { headers: { 'content-type': 'text/plain' } })

export default async (request: Request) => {
  let deploy: { context?: string; deploy_ssl_url?: string } = {}
  try {
    deploy = ((await request.json()) as { payload?: typeof deploy }).payload ?? {}
  } catch {
    // No payload: treat as production.
  }
  if (deploy.context && deploy.context !== 'production') return reply('not production')

  // This deploy's own sitemap, in case the live site hasn't switched over yet.
  const base = deploy.deploy_ssl_url || SITE
  const sitemap = await fetch(`${base}/sitemap.xml`, { cache: 'no-store' })
  if (!sitemap.ok) return reply(`sitemap ${sitemap.status}`)
  const xml = await sitemap.text()
  const pages = [...xml.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => [m[1], m[2]] as const)

  const store = getStore('indexnow')
  const sent = ((await store.get('lastmods', { type: 'json' })) ?? {}) as Record<string, string>
  const changed = pages.filter(([url, lastmod]) => sent[url] !== lastmod).map(([url]) => url)
  if (changed.length === 0) return reply('nothing changed')

  const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'thisquiet.world', key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: changed }),
  })
  console.log(`indexnow: ${changed.length} page(s), ${response.status}`)
  if (response.ok) await store.setJSON('lastmods', Object.fromEntries(pages))
  return reply(`indexnow ${response.status}: ${changed.join(' ')}`)
}
