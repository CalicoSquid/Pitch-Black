# Production audio sources / rights checklist

## Verified CC0

- Train source: TRP — `180721 Distant train horn birds summer ambience STRATFORD.mp3`, Freesound sound 571073. Creative Commons 0. The shipped train bed and horn are edited derivatives of this source.
- Distant thunder: LukaCafuka — `Thunder 12`, Freesound sound 795412. Creative Commons 0. The shipped `thunder-distant.mp3` is an edited derivative.
- Heavy/close thunder: Littlebrojay — `long thunder edited.wav`, Freesound sound 195436. Creative Commons 0. The shipped `thunder-close.mp3` is an edited derivative.
- Licences for both thunder sources were re-checked on their Freesound pages on 2026-12-06.

## Night crickets — v2 sound pass (2026-12-09)

- Source: samwd — `Kingston NY late summer midnight crickets - some mic and freeway noise from middle.wav`, Freesound sound 402734. Creative Commons 0 (licence re-checked on its Freesound page on 2026-12-09). https://freesound.org/people/samwd/sounds/402734/
- Master: `C:/DevAssets/audio/402734__samwd__kingston-ny-late-summer-midnight-crickets-some-mic-and-freeway-noise-from-middle.wav` (44.1 kHz, 16-bit, stereo, 0:40). Crickets in an upstate New York forest in late September.
- Shipped derivative: `public/audio/night-ambience-crickets-v3.mp3` (120 s seamless loop, 44.1 kHz stereo, 96 kbps, −22 LUFS, matching the previous bed). The freeway and mic-noise moments named in the title (around 13 s and 36–39 s) are left out, and only 0.3–12.8 s and 14.3–35.3 s are used. Those are high-passed at 250 Hz (4-pole) to remove freeway rumble, cut into 4 s pieces every 3 s, and reassembled in shuffled order (seed 7, no overlapping pieces adjacent) with 1.5 s equal-power crossfades and a circular crossfade. Script: `C:/DevAssets/audio/elevenlabs-2026-12-06-tqw/shuffle.py`.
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

## Owl — v2 sound pass (2026-12-06)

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
