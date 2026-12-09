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
- **Management tab (v0.2.0):** the sud-ai idea rebuilt for Bein216 — agents,
  players, orders, finance, offers, price catalog, support, tracking,
  contact links, operations, counters, search, rules, files. All data is
  local JSON in `~/workspace/bein216/beinstudio/mgmt/` (agents are seeded
  with the 4 real Nabeul agents); no server, no auto-send, no invented
  numbers — commercial figures stay "من عند HYDRA" until he supplies them.
  The jackpot card reads live from bein216.com on demand and is never stored.

Free and local: no account, no subscription, nothing uploaded.

## Build

See [BUILD.md](BUILD.md) — **Mac install first**: free GitHub Actions
`.dmg` (`.github/workflows/build-macos.yml`, no dev tools needed) or the
one-command build on your Mac, plus Gatekeeper notes for the unsigned build.
Linux dev run is documented as local proof only.

## First launch on your Mac — Gatekeeper (unsigned build)

BeinStudio is **not signed** (no Apple Developer certificate), so macOS
Gatekeeper blocks the first launch. This is normal for an unsigned app —
the app itself is safe, it just has no Apple stamp. Pick one fix:

**Option 1 — no terminal (easiest):**
1. In Finder, **right-click** (Control-click) `BeinStudio.app` → **Open**.
2. macOS shows "BeinStudio is from an unidentified developer" → click **Open**.
3. From then on it launches normally with a double-click.

**Option 2 — terminal (if macOS says the app is "damaged"):**
```sh
xattr -cr /Applications/BeinStudio.app
```
This clears the quarantine flags. Then open the app normally. (The older
variant `xattr -dr com.apple.quarantine /Applications/BeinStudio.app`
does the same for the quarantine flag only.)

If macOS still refuses after both, check the app really is in
`/Applications` (not still inside the `.dmg`) and that
`Voicebox.app` + `Concat.app` are installed there too — BeinStudio's
pre-flight list on launch tells you exactly what is missing.

A signed + notarized build (no Gatekeeper prompt at all) needs an Apple
Developer Program membership ($99/yr) — see BUILD.md "Signed + notarized
build" if you ever want it.

## Layout

```
src-tauri/          Rust backend (Tauri v2) + tauri.conf.json + icons
src-tauri/src/mgmt.rs   Management modules (agents/players/orders/finance/…)
src/                Frontend: index.html, styles.css, main.js (plain JS, no framework)
output/             Generated voices + exported videos land here
mgmt/               Management data (local JSON: agents/players/orders/finance/tracking)
BUILD.md            How to run / build (Linux + macOS)
```

## Management tab (v0.2.0) — sud-ai modules, Bein216 version

New tab **📋 الإدارة** next to the studio tab, same purple/gold theme,
Darja UI, side module list + counter cards on top:

| Module | What it does | Data |
|---|---|---|
| الوكلاء | Agent registry + add/freeze | 4 real Nabeul agents seeded (AdminCapBon, LionShop, BirLShop, DjappaShop); pay 8%/2%/+2%, Sundays |
| اللاعبون | Player → nearest agent by governorate | Starts empty; deposit via agent only |
| الطلبات | New account order | Shop 450 / Admin 400 / Super Admin 350 TND, min deposits 1,000/3,000/5,000; Partner/VIP special terms |
| المالية | Manual deposit/withdrawal/cashback log + totals | Cashback 10% rule shown; jackpot read live from bein216.com on demand, never stored |
| العروض | Cashback 10% + jackpot | Static rules, real terms |
| الأسعار | Full price list | Shop/Admin/Super Admin/Partner/Owner VIP |
| الدعم | HYDRA 12:00–05:00, reply < 1h | WhatsApp +1 (332) 232-9469, Telegram @DRHYDR4 — links only, never auto-send |
| التتبع | Publish slots + poster checks + channel status | Starts empty |
| التواصل | Agent/support contact links | Links only, never auto-send |
| العمليات | Publish schedule (trial slots) + daily tasks | Static reference |
| العدادات | Followers + targets + commercial figures | Page 26, IG 4, Threads 2, group 16; targets 10–30k FB / 5–20k IG / 5,000 TND/day; commercial numbers stay "من عند HYDRA" |
| بحث | Search agents/players/orders | Local filter |
| القواعد | 18+, odds from bein216.com only, no invented numbers | Static |
| الملفات | Open posters/reports folders | Links to the VM paths |

Rust commands (in `src-tauri/src/mgmt.rs`): `agents_list/add`,
`agent_set_status`, `players_list/add`, `orders_list/add`,
`finance_list/add`, `finance_summary`, `counters`, `tracking_list/add`,
`jackpot_live`, `mgmt_info`. A missing JSON file starts empty; a corrupt
one is kept as `.bak` and reported in the UI — never a crash.
