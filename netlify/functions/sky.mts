import { getStore } from '@netlify/blobs'

/**
 * The shared sky: who else has the page open right now, and who has just
 * sent up a lantern. Each open page posts a heartbeat about once a minute with
 * a random id made fresh for that page load. Nothing else is kept: no IPs, no
 * names, no cookies. Keys carry their own minute, and old ones are swept away
 * as the sky is read.
 *
 *   here/<minute>/<id>          a page that was open in that minute
 *   rel/<minute>/<ms>-<id>      a lantern sent up at that moment
 */

const MINUTE = 60_000
const RELEASE_WINDOW = 90_000
const RELEASE_COOLDOWN = 120_000
const ID = /^[a-z0-9]{8,32}$/

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
})

export default async (request: Request) => {
  if (request.method !== 'POST') return reply({ error: 'method' }, 405)
  let body: { id?: unknown; release?: unknown }
  try {
    const text = await request.text()
    if (text.length > 200) return reply({ error: 'size' }, 413)
    body = JSON.parse(text)
  } catch {
    return reply({ error: 'body' }, 400)
  }
  const id = typeof body.id === 'string' ? body.id : ''
  if (!ID.test(id)) return reply({ error: 'id' }, 400)

  const now = Date.now()
  const minute = Math.floor(now / MINUTE)
  const store = getStore('sky')
  const stale: string[] = []

  await store.set(`here/${minute}/${id}`, '')

  const others = new Set<string>()
  const here = await store.list({ prefix: 'here/' })
  for (const { key } of here.blobs) {
    const [, m, who] = key.split('/')
    const age = minute - Number(m)
    if (!Number.isFinite(age) || age > 3) stale.push(key)
    else if (age <= 2 && who !== id) others.add(who)
  }

  const releases: number[] = []
  let releasedLately = false
  const sent = await store.list({ prefix: 'rel/' })
  for (const { key } of sent.blobs) {
    const [at, who] = (key.split('/')[2] ?? '').split('-')
    const age = now - Number(at)
    if (!Number.isFinite(age) || age > RELEASE_COOLDOWN * 2) stale.push(key)
    else if (who === id) releasedLately ||= age < RELEASE_COOLDOWN
    else if (age < RELEASE_WINDOW) releases.push(Number(at))
  }

  let released = false
  if (body.release === true && !releasedLately) {
    await store.set(`rel/${minute}/${now}-${id}`, '')
    released = true
  }

  await Promise.all(stale.slice(0, 40).map((key) => store.delete(key)))

  // Visitor numbers for the Netlify function log: a count, nothing more.
  console.log(`sky: ${others.size + 1} here now${released ? ', a lantern went up' : ''}`)

  return reply({ others: others.size, releases, released, now })
}

export const config = { path: '/api/sky' }
