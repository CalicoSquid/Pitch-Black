# Production audio sources / rights checklist

## Verified CC0

- Train source: TRP — `180721 Distant train horn birds summer ambience STRATFORD.mp3`, Freesound sound 571073. Creative Commons 0. The shipped train bed and horn are edited derivatives of this source.
- Distant thunder: LukaCafuka — `Thunder 12`, Freesound sound 795412. Creative Commons 0. The shipped `thunder-distant.mp3` is an edited derivative.
- Heavy/close thunder: Littlebrojay — `long thunder edited.wav`, Freesound sound 195436. Creative Commons 0. The shipped `thunder-close.mp3` is an edited derivative.
- Licences for both thunder sources were re-checked on their Freesound pages on 2026-12-06.

## Night crickets — v2 sound pass (2026-12-09)

- Source: samwd — `Kingston NY late summer midnight crickets - some mic and freeway noise from middle.wav`, Freesound sound 402734. Creative Commons 0 (licence re-checked on its Freesound page on 2026-12-09). https://freesound.org/people/samwd/sounds/402734/
- Master: `C:/DevAssets/audio/402734__samwd__kingston-ny-late-summer-midnight-crickets-some-mic-and-freeway-noise-from-middle.wav` (44.1 kHz, 16-bit, stereo, 0:40). Crickets in an upstate New York forest in late September.
- First derivative: `night-ambience-crickets-v3.mp3` (120 s seamless loop, 44.1 kHz stereo, 96 kbps, −22 LUFS, matching the previous bed). The freeway and mic-noise moments named in the title (around 13 s and 36–39 s) are left out, and only 0.3–12.8 s and 14.3–35.3 s are used. Those are high-passed at 250 Hz (4-pole) to remove freeway rumble, cut into 4 s pieces every 3 s, and reassembled in shuffled order (seed 7, no overlapping pieces adjacent) with 1.5 s equal-power crossfades and a circular crossfade. Script: `C:/DevAssets/audio/elevenlabs-2026-12-06-tqw/shuffle.py`.
- Shipped derivative since 2026-12-23: `public/audio/night-ambience-crickets-v4.mp3` (120 s seamless loop, −22 LUFS). The recording's right channel is nearly silent (over 30 dB down), so v3 played the crickets in one ear only. v4 is the same edit made from the left channel alone, played in both ears, the second reading the loop 61.5 s later with some of each in the other. Script: `C:/DevAssets/audio/crickets-balanced-2026-12-23/balance.py`.
- Replaces `night-ambience-crickets-v2.mp3`, credited to ES335 Freesound 440574. On 2026-12-06 that page returned 404 and no Wayback Machine copy existed, so its licence could no longer be checked.

## Rain — v2 sound pass (2026-12-09)

- Steady rain source: vincefred — `Rain_03 (wav-24bit-96khz)`, Freesound sound 515839. Creative Commons 0 (re-checked 2026-12-09). https://freesound.org/people/vincefred/sounds/515839/. Rain out of a Berlin window, recorded on a Zoom H2n. The description mentions thunder, but none stands out in the recording (no second rises more than 3.5 dB below 150 Hz).
  - Master: `C:/DevAssets/audio/515839__vincefred__rain_03-wav-24bit-96khz.wav` (96 kHz, 24-bit, stereo, 1:55).
  - Shipped derivative: `public/audio/rain-steady-v2.mp3` (108 s seamless loop from 0.5–114.5 s with a 6 s circular crossfade, high-passed at 40 Hz, 44.1 kHz stereo, 96 kbps, −25.6 LUFS, matching the previous steady bed).
- Heavy rain source: inuetc — `Heavy Rain Sound - Inu Etc.mp3`, Freesound sound 507902. Creative Commons 0 (re-checked 2026-12-09). https://freesound.org/people/inuetc/sounds/507902/
  - Master: `C:/DevAssets/audio/507902__inuetc__heavy-rain-sound-inu-etc.mp3` (48 kHz stereo MP3, 0:54). The source has 28 decoded samples at full scale, so it is reduced by 6 dB before processing.
  - Shipped derivative: `public/audio/rain-heavy-v2.mp3` (48.5 s seamless loop from 0.3–53.8 s with a 5 s circular crossfade, high-passed at 40 Hz, 44.1 kHz stereo, 96 kbps, −29.7 LUFS, matching the previous heavy bed).
- Alternative steady rain held in reserve (not shipped): supersnd — `Rain balcony window perspective`, Freesound sound 592345, Creative Commons 0 (re-checked 2026-12-09). Master in `C:/DevAssets/audio/`.
- These replace `rain-steady-loop.mp3` and `rain-heavy-loop.mp3`, whose masters (`rain.wav`, `heavy rain.wav`) could not be traced.
- Unused ElevenLabs rain takes are logged in `C:/DevAssets/audio/elevenlabs-2026-12-06-tqw/GENERATION-LOG.md`.

All shipped audio now has a recorded source. The files are renamed rather than replaced in place, because the app fetches audio with `cache: 'force-cache'`. A browser would otherwise keep playing the old recording under the old name.

## UFO (owl abduction) — ElevenLabs (2026-12-14)

- Source: four sounds generated through the ElevenLabs API (`/v1/sound-generation`, the owner's paid plan, commercial use allowed), one take each. The prompts are in `C:/DevAssets/audio/elevenlabs-2026-12-14-tqw/GENERATION-LOG.md`, and the masters are in the same folder.
- Shipped derivative: `public/audio/ufo-el-v2.mp3` (11.6 s, 44.1 kHz mono, 128 kbps), a sprite. Offsets live in `UFO_SOUNDS` in `src/layers/RareEventLayers.tsx`: the hover hum 0 s (6.0 s, generated to loop, raised 28 dB and limited), the beam 6.4 s, zip away 9.25 s, and zip back in 10.65 s. The zip back in is the zip away reversed: the generated `ufo-zip-in.mp3` ended in a coin-like ping and is not used.

## Owl — v3, ElevenLabs (2026-12-14)

- Source: six sounds generated by the owner with ElevenLabs Sound Effects (paid plan, commercial use allowed), from prompts written for the site. They replace the CC0 field recording below and the synthesised abduction call.
- Shipped derivative: `public/audio/owl-el-v2.mp3` (12.3 s, 44.1 kHz mono, 128 kbps), a sprite. The hoot and the army chorus are band-limited to 320 Hz–2.6 kHz, noise-reduced (ffmpeg afftdn) and gently gated between notes, because their background hiss was jarring once raised to level. Offsets live in `OWL_SOUNDS` in `src/layers/RareEventLayers.tsx`: the sighting hoot 0 s (5.0 s), the startled "kee-wick" 5.4 s, the owl pulled up the beam 6.42 s, the dazed "hoo?" 7.77 s, wings landing 8.8 s, the owl army answering 9.88 s. Each was trimmed of silence, levelled and given short fades; the gaps between them are 0.4 s of silence.
- Original downloads: `A_single_tawny_owl_c_#3`, `A_tawny_owl's_sharp__#3`, `An_owl_hoot_that_ben_#1`, `One_short,_confused__#2`, `Soft_owl_wings_flutt_#1`, `Many_owls_in_a_dark__#4` (ElevenLabs file names, in the owner's Downloads on 2026-12-14).

## Owl — v2 sound pass (2026-12-06) (retired 2026-12-14, replaced by v3)

- Source: bruno.auzet — `owl and fox in large`, Freesound sound 850410. Creative Commons 0. https://freesound.org/people/bruno.auzet/sounds/850410/
- Master: `C:/DevAssets/audio/850410__brunoauzet__owl-and-fox-in-large.wav` (48 kHz, 24-bit, stereo, 5:44). A tawny owl, a fox and a faraway dog on a spring night in an open field in Brittany.
- Shipped derivative: `public/audio/owl-field-v2.mp3` (36.7 s, 44.1 kHz stereo, 96 kbps). It holds six complete tawny owl phrases taken from 0.9, 32.45, 125.4, 198.6, 253.0 and 279.45 s in the master. In each phrase the natural pause between the first hoot and the long quavering hoot is shortened to about 1 s. Each phrase is band-limited to 380 Hz–2.6 kHz and gently gated (about −12 dB between hoots) to reduce insect background. The level matches the previous owl calls. The fox is not used here.
- Replaces `owl-field.mp3`, whose master (`owl.wav`) could not be traced. The new file has a new name, so cache-first clients cannot pair the new slice offsets with the old recording.

## Ember fire bed — v2 sound pass (2026-12-06)

- Sources, both Creative Commons 0:
  - Davor — `Fire crackling in fireplace`, Freesound sound 382616. https://freesound.org/people/Davor/sounds/382616/ (48 kHz, 24-bit, stereo, 1:20)
  - RyanKingArt — `Fireplace Fire Crackling`, Freesound sound 717579. https://freesound.org/people/RyanKingArt/sounds/717579/ (44.1 kHz mono AAC, 1:01)
- Masters: `C:/DevAssets/audio/382616__davor__fire-crackling-in-fireplace.wav` and `C:/DevAssets/audio/717579__ryankingart__fireplace-fire-crackling.m4a`.
- Shipped derivative: `public/audio/ember-fire-loop.mp3` (132.6 s seamless loop, 44.1 kHz stereo, 96 kbps, about −30 LUFS). Both sources are high-passed at 70 Hz to remove rumble. RyanKingArt is EQ-matched to Davor's tone. Both are levelled and joined with 4 s equal-power crossfades and a circular crossfade. The level is calibrated so the Ember scene's existing heat → level mapping matches the previous procedural fire bed, which remains as the fallback if the file fails to load.
- Processing scripts: `C:/DevAssets/audio/elevenlabs-2026-12-06-tqw/build.py`.

## Snow wind bed — v2 sound pass (2026-12-06, wired in 2026-12-09)

- Source: generated with ElevenLabs sound effects (`eleven_text_to_sound_v2`) on the owner's paid ElevenLabs subscription, 2026-12-06. The API key used is restricted and cannot read the plan tier, so the tier is on the owner's word and was not checked via the API. Re-check ElevenLabs' current commercial-use terms before monetised YouTube use.
- Takes, prompts and settings: `C:/DevAssets/audio/elevenlabs-2026-12-06-tqw/GENERATION-LOG.md` (takes wind-airy-1, snow-wind-test, wind-airy-3, snow-wind-1).
- Shipped derivative: `public/audio/snow-wind-loop.mp3` (100 s seamless loop, 44.1 kHz stereo, 80 kbps). The takes are EQ-matched to the two airy takes, levelled (swells capped at +5 dB over each take's median level) and joined with 5 s equal-power crossfades. Loudness is calibrated so the Snow scene's existing 0.11 × density mapping, through its new 2.5 kHz lowpass, matches the previous procedural wind (−29.7 LUFS), which remains the fallback if the file fails to load.

## Sunrise wake-up — v1.66.2

- Natural dawn birds: zidzid — `Summer Dawn Birds, Phoenix Arizona`, Freesound sound 395322. Creative Commons 0 (CC0 1.0). Source: https://freesound.org/people/zidzid/sounds/395322/
- Supplied master: `395322__zidzid__summer-dawn-birds-phoenix-arizona.wav` (44.1 kHz, 16-bit, stereo, 1:43). Recorded at summer dawn in a central Phoenix courtyard with natural birds and faint distant city/air-conditioning ambience.
- Shipped derivative: `public/audio/summer-dawn-birds-phoenix-arizona.mp3`. The source is raised 5 dB, given a 6-second equal-power circular crossfade for a quiet repeat, resampled to 32 kHz stereo and encoded at 96 kbps. No synthetic bird calls are added.
- Runtime use: the compressed file is primed when an audible sunrise is armed, but decoded PCM is deferred until the latter part of dawn. It fades in with sunrise progress and is released when the alarm lifecycle ends. The procedural chime remains the clearer wake-time cue.

## Weather meetings — steam hiss and muffled thunder (2026-12-15)

- Steam hiss (rain or snow on a fire): procedural, generated in the browser by `EmberScene` (white noise with a slow random sputter envelope through a 5.2 kHz band-pass). No recording or third-party source is involved.
- Thundersnow: reuses the existing `thunder-distant.mp3` / `thunder-close.mp3` derivatives listed above, played duller in snow (low-pass at 0.42× the usual cutoff, 0.78× level, 0.965× speed). No new source.

## Seasonal visitors — sleigh bells and distant fireworks (2026-12-20)

- Sleigh bells (the Christmas sleigh, `src/layers/seasonal.ts`): generated through the ElevenLabs API (`/v1/sound-generation`, the owner's paid plan, commercial use allowed); take 2 of 2, chosen by the user. The prompt is in `C:/DevAssets/audio/elevenlabs-2026-12-20-tqw/GENERATION-LOG.md`, with the masters. Shipped derivative: `public/audio/sleigh-bells-el-v1.mp3` (20 s, 44.1 kHz mono, 128 kbps): high-passed at 250 Hz, normalised to −20 LUFS, faded in 0.4 s and out 1.2 s. In the page it swells and pans across as the sleigh passes, peaking about 6 dB over the night bed. Fallback if the file fails to load: small bells synthesised in the browser (inharmonic sine partials in a seeded gallop rhythm), no third-party source.
- Distant fireworks (the New Year's Eve displays, same file): procedural. A thump of filtered white noise with a low rumble tail, plus a crackle of short noise pops for crackle and willow shells, low-passed (420 Hz / 1.4–2.4 kHz) and delayed 2.4 s after each flash for distance. No recording or third-party source is involved.

## Christmas midnight — far-off church bells (2026-12-20)

- Church bells (at the listener's local midnight going into 25 December, `src/audio/christmasBells.ts`, rung by `src/alive/ChristmasBells.tsx`): procedural, synthesised in the browser. Each bell is seven decaying sine partials at church-bell ratios (hum, prime, tierce, quint, nominal, superquint, octave nominal), each paired with a slightly detuned twin for the beating, plus a 30 ms noise strike. Twelve strokes of a low hour bell, then six bells ringing rounds, twelve rows of plain hunt and rounds again (about 80 s). Low-passed at 1.7 kHz for distance, with a 3.6 s procedural noise echo for the hills, panned slightly left. In a recording the strokes sit about 2–3 dB and the peal about 6 dB over a quiet night bed. No recording or third-party source is involved.

## The fox in the snow (2026-12-22)

- Paws, landing, shake and sneeze (`src/layers/snowFoxSound.ts`): generated through the ElevenLabs API (`/v1/sound-generation`, the owner's paid plan), one take each of three prompts. Prompts and masters: `C:/DevAssets/audio/elevenlabs-2026-12-22-tqw/` (`generate.py`, `GENERATION-LOG.md`).
- Shipped derivative: `public/audio/fox-el-v1.mp3` (6.9 s, 44.1 kHz mono, 96 kbps), a sprite: paws 0-3.2 s, landing 3.6-4.7 s, shake 5.1-5.72 s, sneeze 6.15-6.7 s. Each slice is high-passed at 70 Hz, low-passed (2.2-4.5 kHz), levelled and faded. Rename the file if the offsets change. If it fails to load the fox is silent.
