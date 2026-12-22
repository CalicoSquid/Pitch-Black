// The nights: /nights/ and /nights/N/, one page per twelve-hour video. npm run nights
//
// To add a night: put its thumbnail in public/nights/, add an entry
// below (newest first; the chapters are the recording's .chapters.txt), run
// this, then add /nights/N/ to vite.config.ts and public/sitemap.xml
// (tests/discovery-pages.test.mjs checks both). The generated index.html files
// are committed. To change a picture, give the file a new name: the service
// worker keeps pictures by name, so a returning visitor would see the old one.
// The pages are plain files, so the build stays a plain Vite build.

import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = 'https://thisquiet.world'
const LENGTH = 43_190 // 11:59:50

export const VIDEO_NIGHTS = [
  {
    n: 10,
    image: 'night-10-snow.jpg',
    video: 'YER7sSAiqR4',
    uploaded: '2026-12-22',
    name: 'Christmas Eve, snow and a sleigh',
    videoTitle: '12 Hours Black Screen for Sleep · Christmas Eve Snow Sounds · Santa\'s sleigh & midnight bells',
    title: 'Christmas Eve Black Screen, 12 Hours of Snow · Night No. 10 | This Quiet World',
    description: 'Twelve hours of Christmas Eve on a dark screen: soft snow and wind, sleigh bells passing over, and far-off church bells at midnight. No mid-roll ads.',
    h1: 'Christmas Eve: 12 hours of snow',
    lead: 'A dark screen for the night before Christmas, where little things happen if you wait.',
    alt: 'A full moon over snowdrifts at night, a small lit Christmas tree, and a sleigh crossing the sky',
    blurb: 'Snow all night, a sleigh that keeps coming back, and bells at midnight.',
    body: [
      ['One snowy night', 'It snows softly all night. There’s a small lit tree across the water, someone passes with a lantern, and a night train runs along the far shore. An owl has a strange encounter. A sleigh crosses the sky eleven times, bells and all, and near morning, once, a supernova lights up the mountains.'],
      ['Midnight at midnight', 'Press play at 10 pm and the far-off church bells ring at midnight: they come exactly two hours in. The sleigh first passes over at 50 minutes.'],
    ],
    live: 'World No. 10 is still going, with its own weather, whenever you open it.',
    chapters: `0:00 Nightfall
5:35 Someone passing with a lantern
23:23 Someone passing with a lantern
50:07 A sleigh in the sky
1:10:09 A storm far away
1:42:08 A sleigh in the sky
1:45:38 A sleigh in the sky
1:55:01 A sleigh in the sky
2:00:00 Midnight bells
2:51:36 An owl taken by a UFO
2:58:43 Someone passing with a lantern
4:01:24 The night train
4:23:40 An owl
5:40:18 A great meteor
5:49:42 A sleigh in the sky
6:04:34 The night train
6:57:34 The night train
7:24:51 A sleigh in the sky
7:46:49 Someone passing with a lantern
8:27:47 A sleigh in the sky
8:47:38 An owl
9:22:58 A sleigh in the sky
10:06:26 A supernova
10:09:22 A sleigh in the sky
10:14:13 A sleigh in the sky
10:45:16 A sleigh in the sky
11:49:32 Someone passing with a lantern`,
  },
  {
    n: 18,
    image: 'night-18.jpg',
    video: 'Zro2Isol1ko',
    uploaded: '2026-12-20',
    name: 'Rain, snow and a supernova',
    videoTitle: '12 Hours Black Screen for Sleep · Rain, Snow & Night Sounds · a UFO, a supernova & a night train',
    title: 'Rain & Snow Black Screen, 12 Hours · Night No. 18 | This Quiet World',
    description: 'Twelve hours of one night on a dark screen: rain, a distant thunderstorm, snow, an owl, a night train and, once, a supernova. Never looped.',
    h1: 'Rain, snow and a supernova: 12 hours',
    lead: 'A whole night of changing weather on a dark screen, recorded on the night of the Geminids.',
    alt: 'A supernova briefly lights hidden mountains, a lone tree and a lake under a crescent moon',
    blurb: 'Rain, a storm in the distance, snow, and one star that explodes.',
    body: [
      ['One changing night', 'It rains, a thunderstorm passes in the distance, and snow turns to sleet. An owl watches from the dark, a night train runs along the far shore and someone passes with a lantern. Around three hours in, a star explodes.'],
      ['Never looped', 'Every minute is drawn by the world itself, so nothing repeats: twelve hours of video are twelve hours of its night.'],
    ],
    live: 'World No. 18 is still going, whenever you open it.',
    chapters: `0:00 Nightfall
5:48 An owl
14:24 The impossible star
38:02 Snow begins
45:45 Sleet
1:04:34 The night train
1:08:15 A great meteor
1:59:09 A storm far away
2:03:34 Rain rolls in
2:52:03 The impossible star
3:00:54 A supernova
3:17:26 Someone passing with a lantern
3:23:46 The night train
3:33:18 An owl
3:36:51 Rain rolls in
3:54:40 Thunderstorm
4:39:40 A storm far away
4:49:55 A storm far away
4:57:59 An owl
5:54:31 Someone passing with a lantern
6:11:01 The night train
6:21:38 The impossible star
7:15:09 An owl
7:19:04 An owl taken by a UFO
7:20:08 Snow begins
8:26:54 The night train
8:47:17 A storm far away
8:56:34 Snow begins
10:33:46 An owl
11:11:30 A great meteor
11:14:19 Someone passing with a lantern
11:47:47 Rain rolls in`,
  },
]

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const seconds = (time) => time.split(':').map(Number).reduce((total, part) => total * 60 + part, 0)
const watchUrl = (night) => `https://www.youtube.com/watch?v=${night.video}`
const imageUrl = (night) => `${SITE}/nights/${night.image}`

export function chaptersOf(night) {
  return night.chapters.trim().split('\n').map((line) => {
    const space = line.indexOf(' ')
    return { time: line.slice(0, space), at: seconds(line.slice(0, space)), name: line.slice(space + 1).trim() }
  })
}

const STYLE = `:root{color-scheme:dark}*{box-sizing:border-box}html,body{margin:0;background:#000;color:#fff;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{width:min(860px,calc(100% - 36px));margin:0 auto;padding:clamp(54px,9vh,100px) 0 88px;color:rgba(255,255,255,.72);line-height:1.7}.back{display:inline-block;margin-bottom:32px;color:rgba(255,255,255,.5);font-size:12px;letter-spacing:.11em;text-decoration:none;text-transform:uppercase}h1{margin:0 0 12px;font-size:clamp(34px,7vw,58px);font-weight:350;line-height:1.06;letter-spacing:-.025em}.lead{max-width:640px;margin:0 0 32px;color:rgba(255,255,255,.6);font-size:18px}h2{margin:40px 0 8px;color:rgba(255,255,255,.82);font-size:20px;font-weight:500}p{margin:0 0 15px;color:rgba(255,255,255,.58)}a{color:rgba(255,255,255,.75)}a:focus-visible{outline:1px solid rgba(255,255,255,.72);outline-offset:3px}footer{margin-top:56px;color:rgba(255,255,255,.5);font-size:14px}`
const NIGHT_STYLE = `.player{position:relative;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#000;border:1px solid rgba(255,255,255,.08)}.player button{all:unset;position:absolute;inset:0;cursor:pointer;display:block}.player img{width:100%;height:100%;object-fit:cover;display:block}.player .play{position:absolute;left:50%;top:50%;width:72px;height:72px;margin:-36px 0 0 -36px;border-radius:50%;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.3)}.player .play::after{content:"";position:absolute;left:29px;top:22px;border-style:solid;border-width:14px 0 14px 22px;border-color:transparent transparent transparent rgba(255,255,255,.85)}.player button:hover .play{background:rgba(0,0,0,.75)}.player button:focus-visible{outline:1px solid rgba(255,255,255,.72);outline-offset:-4px}.player iframe{position:absolute;inset:0;width:100%;height:100%;border:0}.note{margin:10px 0 0;color:rgba(255,255,255,.5);font-size:13px}.actions{display:flex;flex-wrap:wrap;gap:10px;margin:22px 0}.button{border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(255,255,255,.08);color:rgba(255,255,255,.88);padding:11px 17px;text-decoration:none}.button.secondary{background:transparent;color:rgba(255,255,255,.65)}.button:hover{background:rgba(255,255,255,.13)}ol.chapters{list-style:none;padding:0;margin:14px 0 0;columns:2 300px;column-gap:32px}ol.chapters li{break-inside:avoid;padding:3px 0;font-size:15px}ol.chapters a{text-decoration:none;color:rgba(255,255,255,.66)}ol.chapters time{display:inline-block;min-width:68px;color:rgba(255,255,255,.5);font-variant-numeric:tabular-nums}ol.chapters a:hover{color:#fff}`
const LIST_STYLE = `.nights{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:28px 24px;margin:0 0 20px}.nights a{text-decoration:none;display:block}.nights img{width:100%;height:auto;aspect-ratio:16/9;border-radius:12px;border:1px solid rgba(255,255,255,.08);display:block}.nights a:hover img{border-color:rgba(255,255,255,.28)}.nights h2{margin:12px 0 2px}.nights p{margin:0}`

function head({ url, title, description, image, video, style, ld }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="dark" />
  <meta name="theme-color" content="#000000" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
  <link rel="canonical" href="${url}" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="description" content="${esc(description)}" />
  <meta property="og:type" content="${video ? 'video.other' : 'website'}" />
  <meta property="og:site_name" content="This Quiet World" />
  <meta property="og:url" content="${url}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${image}" />
${video ? `  <meta property="og:video" content="${video}" />\n` : ''}  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${image}" />
  <title>${esc(title)}</title>
  <style>${STYLE}${style}</style>
  <script type="application/ld+json">
${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }).replace(/</g, '\\u003c')}
  </script>
  <script src="/cf-analytics.js" defer></script>
</head>
`
}

const crumbs = (...rest) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [['This Quiet World', '/'], ['Nights', '/nights/'], ...rest].map(([name, to], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + to })),
})
const FOOTER = '<footer><a href="/">This Quiet World</a> · <a href="/nights/">All nights</a> · <a href="/about/">About</a> · <a href="https://www.youtube.com/@thisquietworld">YouTube</a></footer>'

function nightPage(night) {
  const url = `${SITE}/nights/${night.n}/`
  const chapters = chaptersOf(night)
  const others = VIDEO_NIGHTS.filter((other) => other !== night)
  const ld = [
    {
      '@type': 'VideoObject', '@id': `${url}#video`, name: night.videoTitle, description: night.description,
      thumbnailUrl: [imageUrl(night)], uploadDate: night.uploaded, duration: 'PT11H59M50S',
      embedUrl: `https://www.youtube-nocookie.com/embed/${night.video}`, contentUrl: watchUrl(night),
      publisher: { '@id': `${SITE}/#org` }, inLanguage: 'en', isFamilyFriendly: true,
      hasPart: chapters.map((chapter, i) => ({ '@type': 'Clip', name: chapter.name, startOffset: chapter.at, endOffset: chapters[i + 1]?.at ?? LENGTH, url: `${watchUrl(night)}&t=${chapter.at}` })),
    },
    { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: night.title, isPartOf: { '@id': `${SITE}/#website` }, mainEntity: { '@id': `${url}#video` }, inLanguage: 'en' },
    crumbs([`Night No. ${night.n}`, `/nights/${night.n}/`]),
  ]
  return `${head({ url, title: night.title, description: night.description, image: imageUrl(night), video: watchUrl(night), style: NIGHT_STYLE, ld })}<body>
  <main>
    <a class="back" href="/nights/">← all nights</a>
    <h1>${esc(night.h1)}</h1>
    <p class="lead">${night.lead}</p>
    <div class="player" id="player">
      <button type="button" aria-label="Play Night No. ${night.n} (12 hours) from YouTube">
        <img src="/nights/${night.image}" width="1280" height="720" alt="${esc(night.alt)}" />
        <span class="play" aria-hidden="true"></span>
      </button>
    </div>
    <p class="note">The video loads from YouTube when you press play. <a href="${watchUrl(night)}">Watch on YouTube</a></p>
${night.body.map(([heading, text]) => `    <h2>${heading}</h2>\n    <p>${text}</p>`).join('\n')}
    <h2>Or open the world itself</h2>
    <p>The video is for a TV, a projector or a speaker that can’t open a web page. The website is the same world, live. ${night.live}</p>
    <div class="actions">
      <a class="button" href="/?night=${night.n}">Open world No. ${night.n}</a>
      <a class="button secondary" href="/">Start your own night</a>
    </div>
    <h2>What happens, and when</h2>
    <ol class="chapters">
${chapters.map((chapter) => `      <li><a href="${watchUrl(night)}&amp;t=${chapter.at}"><time>${chapter.time}</time>${esc(chapter.name)}</a></li>`).join('\n')}
    </ol>
    <h2>Other nights</h2>
    <p>${others.map((other) => `<a href="/nights/${other.n}/">No. ${other.n}: ${esc(other.name)}</a>`).join(' · ')}</p>
    ${FOOTER}
  </main>
  <script>
    (() => {
      const player = document.getElementById('player');
      player.querySelector('button').addEventListener('click', () => {
        const frame = document.createElement('iframe');
        frame.src = 'https://www.youtube-nocookie.com/embed/${night.video}?autoplay=1&rel=0';
        frame.title = 'Night No. ${night.n}: 12 hours, black screen for sleep';
        frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
        frame.allowFullscreen = true;
        player.replaceChildren(frame);
      }, { once: true });
    })();
  </script>
</body>
</html>
`
}

function listPage() {
  const url = `${SITE}/nights/`
  const title = '12-Hour Black Screen Sleep Videos | This Quiet World'
  const description = 'Whole nights of This Quiet World as 12-hour black screen sleep videos: rain, snow and night sounds, with rare things happening if you wait. Never looped.'
  const ld = [
    { '@type': 'CollectionPage', '@id': `${url}#webpage`, url, name: title, isPartOf: { '@id': `${SITE}/#website` }, inLanguage: 'en', mainEntity: { '@type': 'ItemList', itemListElement: VIDEO_NIGHTS.map((night, i) => ({ '@type': 'ListItem', position: i + 1, url: `${url}${night.n}/`, name: night.name })) } },
    crumbs(),
  ]
  return `${head({ url, title, description, image: imageUrl(VIDEO_NIGHTS[0]), style: LIST_STYLE, ld })}<body>
  <main>
    <a class="back" href="/">← this quiet world</a>
    <h1>12-hour black screen sleep videos</h1>
    <p class="lead">Whole nights of This Quiet World, recorded for your TV or a tablet by the bed: a dark screen with rain, snow and night sounds, where little things happen if you wait.</p>
    <div class="nights">
${VIDEO_NIGHTS.map((night) => `      <a href="/nights/${night.n}/"><img src="/nights/${night.image}" width="1280" height="720" alt="${esc(night.alt)}" /><h2>No. ${night.n}: ${esc(night.name)}</h2><p>${night.blurb}</p></a>`).join('\n')}
    </div>
    <h2>Why a video, and why the website?</h2>
    <p>The video is for a TV, a projector or a speaker that can’t open a web page. <a href="/">The website</a> is the same world live: it keeps going while the tab is closed, always gives you your own night, and in the morning tells you what you missed. Both stay mostly black.</p>
    <p>New nights appear here and on <a href="https://www.youtube.com/@thisquietworld">the channel</a>.</p>
    ${FOOTER}
  </main>
</body>
</html>
`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const write = async (dir, html) => {
    await mkdir(path.join(ROOT, dir), { recursive: true })
    await writeFile(path.join(ROOT, dir, 'index.html'), html)
    console.log(`${dir}/index.html`)
  }
  await write('nights', listPage())
  for (const night of VIDEO_NIGHTS) await write(`nights/${night.n}`, nightPage(night))
}
