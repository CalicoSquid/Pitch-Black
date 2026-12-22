// The doorway pages: /rain/, /storm/, /snow/, /fire/. npm run doorways
//
// Each is a plain, readable page about one kind of night, with the live world
// in a window (an <iframe> of /?embed=1&entry=...) that is itself a link into
// the world, held in that weather. The copy lives here; the generated
// index.html files are committed, so the build stays a plain Vite build.
//
// Keep the copy true to what the world does with that weather held (see
// rareFitsPhase / lifeFitsPhase in src/world/worldPlan.ts): no owls in rain,
// no lantern walker while fire is held, and so on.

import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = 'https://thisquiet.world'

export const NIGHTS = [
  {
    slug: 'rain',
    name: 'Rain',
    accent: '150,180,220',
    title: 'Rain Sounds for Sleep · A Rainy Night World | This Quiet World',
    description: 'Rain sounds for sleep in a little night world: steady rain on a dark screen, the moon behind cloud, mist when it clears. Free, no ads, no music.',
    h1: 'Rain sounds for sleep',
    lead: 'A rainy night in a little world that keeps going while you sleep.',
    sections: [
      ['What you’ll hear', 'Steady rain, recorded outdoors, sometimes heavier and sometimes easing off. Now and then a flicker of lightning far away, too distant for thunder. No music, no voices, no ads.'],
      ['What you’ll see', 'Rain falling through the dark, and not much else. The moon slips behind cloud. Puddles gather on the ground, and the rain bubbles in them.'],
      ['The rest of the night carries on', 'Holding the rain doesn’t stop the world. The night train still runs along the far shore, someone may pass by with a lantern, and in the morning a card tells you what happened while you slept.'],
      ['Rain, or something else?', 'Want thunder with it? Try the <a href="/storm/">storm night</a>. Rather the weather came and went on its own? <a href="/">Open the world as it is</a>, and rain will come round in its own time.'],
    ],
    video: 18,
    videoText: 'A 12-hour night with rain and snow',
  },
  {
    slug: 'storm',
    name: 'Storm',
    accent: '190,200,230',
    title: 'Thunderstorm Sounds for Sleep · Rain & Distant Thunder | This Quiet World',
    description: 'Thunderstorm sounds for sleep: heavy rain, lightning over the hills and thunder rolling in a few seconds after each flash. A dark screen, free, no ads.',
    h1: 'Thunderstorm sounds for sleep',
    lead: 'Rain, and thunder rolling in from the hills, in a little world that keeps going while you sleep.',
    sections: [
      ['What you’ll hear', 'Heavy rain, and thunder that arrives a few seconds after its flash, the way a real storm does: the further away the strike, the longer the wait and the softer the roll. Recorded thunder, kept low enough to sleep through. No music, no voices.'],
      ['What you’ll see', 'Mostly black. Each flash lights the hills and the lake for an instant, then the dark comes back. Someone out with a lantern might crouch when a strike lands close.'],
      ['The rest of the night carries on', 'The storm stays as long as you keep it. Underneath, the world goes on with its own night. Someone may still be out with a lantern, and in the morning a card tells you what the world got up to while you slept.'],
      ['Too much thunder?', 'The <a href="/rain/">rain night</a> is the same rain without the storm. Or <a href="/">open the world as it is</a>, and storms will come and go on their own.'],
    ],
    video: null,
  },
  {
    slug: 'snow',
    name: 'Snow',
    accent: '210,225,240',
    title: 'Snowy Night Ambience for Sleep · Soft Wind & Falling Snow | This Quiet World',
    description: 'A snowy night to fall asleep to: soft wind, falling snow and drifts building on moonlit hills. A dark screen, free, no ads, no music.',
    h1: 'A snowy night to fall asleep to',
    lead: 'Soft wind and falling snow, in a little world that keeps going while you sleep.',
    sections: [
      ['What you’ll hear', 'A soft, airy wind and the hush that comes with snow. No music, no voices, nothing sudden.'],
      ['What you’ll see', 'Snow drifting down through the dark. Over the night it settles in drifts on the moonlit slopes, deep in some places and thin in others, and anyone who walks by with a lantern leaves footprints.'],
      ['The rest of the night carries on', 'Owls don’t mind the snow: one may watch from the oak. The night train still runs along the far shore. In the morning, a card tells you what happened while you slept.'],
      ['Snow, or something else?', 'In the world’s own nights, snow sometimes turns to sleet, or thunder rumbles in it. <a href="/">Open the world as it is</a> to let the weather do what it likes, or try the <a href="/fire/">fire night</a> for something warmer.'],
    ],
    video: 10,
    videoText: 'Christmas Eve: 12 hours of snow',
  },
  {
    slug: 'fire',
    name: 'Fire',
    accent: '255,190,120',
    title: 'Crackling Fire Sounds for Sleep · Embers in the Dark | This Quiet World',
    description: 'Crackling fire sounds for sleep: a fireball falls, and the ground burns low and warm through the night. Embers on a dark screen, free, no ads, no music.',
    h1: 'Fire sounds for sleep',
    lead: 'A fireball falls somewhere out in the dark, and the ground burns low and warm.',
    sections: [
      ['What you’ll hear', 'Soft crackle and the shift of settling coals, close but never loud. No music, no voices, no ads.'],
      ['What you’ll see', 'Almost nothing, which is the point. Patchy flames along the far ground, embers rising, then a bed of coals glowing through the night. Everything else stays black.'],
      ['A whole world, not a loop', 'Fire is one of the world’s three elements, with rain and snow. While it burns, an owl might watch from the oak, and a night train might pass along the far shore. In the morning, a card tells you what you missed.'],
      ['Fire, or something else?', 'In the world’s own nights, the fire burns out by itself, or rain arrives and puts it out with a hiss. <a href="/">Open the world as it is</a> to see what yours does tonight.'],
    ],
    video: null,
  },
]

const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

function page(night) {
  const url = `${SITE}/${night.slug}/`
  const others = NIGHTS.filter((other) => other !== night)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: night.title,
        description: night.description,
        inLanguage: 'en',
        isPartOf: { '@id': `${SITE}/#website` },
        about: { '@id': `${SITE}/#app` },
        primaryImageOfPage: { '@type': 'ImageObject', url: `${SITE}/social-preview.png`, width: 1200, height: 630 },
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'This Quiet World', item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: night.name, item: url },
        ],
      },
    ],
  }
  return `<!doctype html>
<html lang="en">
<head>
  <!-- Generated by scripts/doorways.mjs: edit the copy there, then npm run doorways. -->
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="color-scheme" content="dark" />
  <meta name="theme-color" content="#000000" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="canonical" href="${url}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <title>${escape(night.title)}</title>
  <meta name="description" content="${escape(night.description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="This Quiet World" />
  <meta property="og:url" content="${url}" />
  <meta property="og:title" content="${escape(night.title)}" />
  <meta property="og:description" content="${escape(night.description)}" />
  <meta property="og:image" content="${SITE}/social-preview.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escape(night.title)}" />
  <meta name="twitter:description" content="${escape(night.description)}" />
  <meta name="twitter:image" content="${SITE}/social-preview.png" />
  <script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2).replace(/^/gm, '    ')}
  </script>
  <style>
    *{box-sizing:border-box}
    html,body{margin:0;background:#000;color:rgba(255,255,255,.72);font:17px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif}
    main{max-width:880px;margin:0 auto;padding:clamp(36px,7vh,64px) 22px 96px}
    .kicker{font:13px/1 Georgia,serif;letter-spacing:.12em;color:rgba(255,255,255,.34);margin:0 0 18px}
    .kicker a{color:inherit;text-decoration:none}.kicker a:hover{color:rgba(255,255,255,.6)}
    h1{font:400 clamp(32px,5.4vw,54px)/1.06 Georgia,serif;color:rgba(255,255,255,.9);margin:0 0 14px;letter-spacing:-.01em}
    h2{font:400 21px/1.3 Georgia,serif;color:rgba(255,255,255,.84);margin:36px 0 6px}
    p{max-width:660px;margin:0 0 12px}
    .lead{font-size:19px;color:rgba(255,255,255,.6)}
    a{color:rgba(255,255,255,.84);text-underline-offset:3px}
    .window{position:relative;display:block;aspect-ratio:16/9;margin:28px 0 36px;border:1px solid rgba(255,255,255,.1);border-radius:18px;overflow:hidden;background:#000;text-decoration:none}
    .window iframe{position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none}
    .window .live{position:absolute;top:14px;left:16px;font-size:12px;letter-spacing:.1em;color:rgba(255,255,255,.45)}
    .window .live::before{content:"";display:inline-block;width:6px;height:6px;margin-right:8px;border-radius:50%;background:rgb(${night.accent});vertical-align:middle;animation:breathe 3.2s ease-in-out infinite}
    .window .enter{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);padding:11px 22px;border:1px solid rgba(${night.accent},.42);border-radius:999px;background:rgba(0,0,0,.5);color:rgba(255,255,255,.9);font-size:16px;white-space:nowrap;transition:background .2s}
    .window:hover .enter,.window:focus-visible .enter{background:rgba(${night.accent},.16)}
    @keyframes breathe{50%{opacity:.35}}
    .links{display:flex;flex-wrap:wrap;gap:12px;margin-top:30px}
    .links a{padding:10px 18px;border:1px solid rgba(255,255,255,.16);border-radius:999px;font-size:15px;text-decoration:none}
    .links a:first-child{background:rgba(${night.accent},.12);border-color:rgba(${night.accent},.36)}
    .others{margin-top:26px;font-size:15px;color:rgba(255,255,255,.4)}
    footer{margin-top:48px;font-size:14px;color:rgba(255,255,255,.36)}footer a{color:rgba(255,255,255,.5)}
    @media (max-width:560px){.window{aspect-ratio:4/5}}
  </style>
  <script src="/cf-analytics.js" defer></script>
</head>
<body>
  <main>
    <p class="kicker"><a href="/">this quiet world</a> · ${night.slug}</p>
    <h1>${night.h1}</h1>
    <p class="lead">${night.lead}</p>
    <a class="window" href="/?entry=${night.slug}" aria-label="Enter the world: the ${night.slug} night">
      <iframe src="/?embed=1&amp;entry=${night.slug}" title="This Quiet World, live: the ${night.slug} night" tabindex="-1" aria-hidden="true"></iframe>
      <span class="live">live · this world, tonight</span>
      <span class="enter">Enter the world →</span>
    </a>
${night.sections.map(([heading, body]) => `    <h2>${heading}</h2>\n    <p>${body}</p>`).join('\n')}
    <h2>Sleeping with it</h2>
    <p>Turn the sound on and set it lower than you think: it should sit just under the room’s own noise. The sleep timer in the More menu fades it out after 30 minutes, 1, 2 or 4 hours, or you can leave it running all night. The screen is dark enough for a phone by the bed, and on a TV it fills a dark room with almost nothing. It’s free, with no ads and no account.</p>
    <p class="links"><a href="/?entry=${night.slug}">Open the ${night.slug} night →</a>${night.video ? `<a href="/nights/${night.video}/">${night.videoText}</a>` : '<a href="/nights/">12-hour nights on YouTube</a>'}</p>
    <p class="others">Other nights: ${others.map((other) => `<a href="/${other.slug}/">${other.slug}</a>`).join(' · ')}</p>
    <footer><a href="/">This Quiet World</a> · <a href="/#story">What is this place?</a> · <a href="/about/">About</a></footer>
  </main>
</body>
</html>
`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const night of NIGHTS) {
    await mkdir(path.join(ROOT, night.slug), { recursive: true })
    await writeFile(path.join(ROOT, night.slug, 'index.html'), page(night))
    console.log(`${night.slug}/index.html`)
  }
}
