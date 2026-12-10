# Flak.io

A hand-painted industrial bullet-hell roguelike built for iPhone (portrait one-thumb auto-fire + Lift-to-Focus time-dilation).

## Features
- **Lift-to-Focus & 9 Swappable Cores**: Hold and drag anywhere (Floating Stick or Direct 1:1 Drag) to weave and graze enemy fire for Focus; lift your thumb (or hold **Space** on desktop) to enter pinpoint Focus slow-motion and trigger your equipped Core — while managing your gauge so you don't trigger a **Reactor Stall** lockout.
- **12 Ships, 16 Dual-State Weapons, 16 Passives & 16 Evolutions**: Pair any Ship, Starting Weapon, and Core independently in the Hangar. Every weapon shifts behavior between Normal Time and Focus Slow-Mo and evolves at LV 5 with its catalyst passive.
- **6 Ship Equipment (AUX) Drop-Pod Systems (Twin-Mountable)**: Collect mid-run Supply Drop Pods to mount and upgrade up to 2 tactical utility systems — **CIWS Phalanx**, **Target Painter**, **ECM Jammer**, **Aegis Buckler**, **Holo-Decoy Pod**, and **Welder Drone** — or double down with **Twin AUX** hardpoints.
- **5 Distinct Sectors & Original Synth Soundtracks**:
  - **01 Iron Runway** — Open tarmac, pure bullet-hell arena.
  - **02 Ash Flats** — Telegraphed **Dust Squalls** that push tailwinds and bend enemy trajectories.
  - **03 Sunken Metro** — Destructible **Subway Pillars** (block enemy fire only) & **Third-Rail** surges.
  - **04 Slag Foundry** — Cycling **Smelter Grates** that roast kited foes and vaporize bullets.
  - **05 The Monolith** — **Gravity Wells** & golden **Chrono Rifts** that warp shots and double Focus charge.
- **24 Pick-10 Loadout Modules, 20 Wildcard Relics, 8 Risk Pacts & 5 Stackable Modifiers**: Buildcraft across three saved presets (`A`, `B`, `C`) and crank difficulty for bonus Shards and Endless Overdrive.
- **Armory Crates, Exact `1 IN N` Odds & Armory Forging**: Earn **Salvage** and **Classified Crates** from runs, Bosses, Relic Haulers, and Trials; open them with Shard-bought Salvage/Classified Keys for **21 Ship Coating Families** (Pattern Seeds `#000–#999`, Float Wear `0.0000–0.9999`, rare Striker rolls), **8 Trails**, and **8 Focus Auras**, with exact `1 IN N` rarity display and **5→1 Armory Forging**.
- **iOS Native Ready**: `WKWebView` bundle, tactile haptic feedback, ambient game audio mixing (play alongside Spotify/Apple Music), iCloud KVS save sync, Game Center leaderboards & achievements, and optional rewarded AdMob offers (Scanner Boost, Free Salvage Key, Double Shards — zero forced ads, zero IAP).

## Release & Testing
- **App Store / TestFlight Guide**: See [APPSTORE_RELEASE.md](./APPSTORE_RELEASE.md) for the complete submission checklist, copy-paste store listing metadata, Game Center IDs, and no-Mac signing setup.
- **Sideloadly Playtesting**: Every push to `main` builds `Flak.io-unsigned.ipa` on the GitHub **Releases** page.
- **Local Browser Dev**:
```bash
npm install
npm run dev
```
