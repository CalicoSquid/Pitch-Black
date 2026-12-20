// Submit URLs to IndexNow by hand: npm run indexnow [-- --old] [url ...]
// With no URLs, every page in public/sitemap.xml. --old adds the pages the
// 2026-12 restructure retired (they now 301), so engines recrawl and follow
// them. Normal deploys are covered by netlify/functions/deploy-succeeded.mts.
import { readFile } from 'node:fs/promises'

const SITE = 'https://thisquiet.world'
const fn = await readFile(new URL('../netlify/functions/deploy-succeeded.mts', import.meta.url), 'utf8')
const KEY = fn.match(/INDEXNOW_KEY = '([0-9a-f]{32})'/)[1]
const RETIRED = ['/rain-sounds/', '/black-screen/', '/black-screen-for-sleep/', '/sleep-tools/', '/sleep-timer/', '/bedside-clock/']

const args = process.argv.slice(2)
let urls = args.filter((a) => a.startsWith('http'))
if (urls.length === 0) {
  const xml = await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
}
if (args.includes('--old')) urls.push(...RETIRED.map((p) => SITE + p))

const check = await fetch(`${SITE}/${KEY}.txt`)
if (!check.ok || (await check.text()).trim() !== KEY) throw new Error(`key file not live at ${SITE}/${KEY}.txt: deploy first`)

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'thisquiet.world', key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls }),
})
console.log(`IndexNow ${response.status} ${response.statusText}: ${urls.length} URL(s)`)
for (const url of urls) console.log(`  ${url}`)
if (!response.ok) process.exitCode = 1
