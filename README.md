# BeinStudio

One Mac desktop app that combines **Voicebox** (Tunisian voice generation) and
**Concat** (video editing) for Bein216 promo videos.

```
Darja text → Voicebox TTS → voiceover → Concat project → promo mp4
```

- **Step 1 — Voice:** write Darja, pick an engine/voice (live from Voicebox),
  generate, listen in-app.
- **Step 2 — Media:** pick a poster image or clip.
- **Step 3 — Export:** one click runs the Voicebox→Concat pipeline and gives
  back an mp4 with the voiceover.
- **Server bar:** start/stop the Voicebox server, live health status.
- **Open in Concat:** jump into the full editor for fine tuning.

Free and local: no account, no subscription, nothing uploaded.

## Build

See [BUILD.md](BUILD.md) — **Mac install first**: free GitHub Actions
`.dmg` (`.github/workflows/build-macos.yml`, no dev tools needed) or the
one-command build on your Mac, plus Gatekeeper notes for the unsigned build.
Linux dev run is documented as local proof only.

## Layout

```
src-tauri/          Rust backend (Tauri v2) + tauri.conf.json + icons
src/                Frontend: index.html, styles.css, main.js (plain JS, no framework)
output/             Generated voices + exported videos land here
BUILD.md            How to run / build (Linux + macOS)
```
