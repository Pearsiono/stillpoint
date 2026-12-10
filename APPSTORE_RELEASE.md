# Flak.io — App Store 1.0 Release Guide

Everything in the codebase is wired for both **Sideloadly playtesting** (automatic on push to `main`) and **signed App Store / TestFlight releases** (one-click manual GitHub Actions workflow — **no Mac required**).

---

## 1. Enable GitHub Pages (Privacy, Support & Live Patch Notes)
1. Open GitHub repo **Settings -> Pages**.
2. Set **Source** to **Deploy from a branch**, branch **`main`**, folder **`/docs`**, and **Save**.
3. Confirm these URLs load cleanly in your browser:
   - Privacy Policy URL: `https://pearsiono.github.io/stillpoint/privacy.html`
   - Support URL: `https://pearsiono.github.io/stillpoint/support.html`
   - Live Patch Notes feed: `https://pearsiono.github.io/stillpoint/news.json`
   - Public Changelog: `https://pearsiono.github.io/stillpoint/changelog.html`

> **Posting live patch notes later (no app update needed):** Add new entries **at the top** of the `entries` array in `docs/news.json` on `main` and push! Every installed copy fetches it in the background and compares the first entry's `id` to light up the Dispatch dot.

---

## 2. Google AdMob Setup (Optional Rewarded Ads)
1. In [Google AdMob](https://admob.google.com/), add a new **iOS** app for **Flak.io** (select *"Not yet listed on a supported app store"* until Apple approves 1.0).
2. Create **1 Rewarded** ad unit (serves all three optional rewarded offers: Scanner Boost, Free Salvage Key, and Double Shards).
3. Copy your two live IDs:
   - `ADMOB_IOS_APP_ID` (`ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY`)
   - `ADMOB_REWARDED_UNIT_ID` (`ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY`)
4. In AdMob -> **Privacy & messaging**, create and publish a **European regulations (GDPR)** message for your iOS app so the UMP SDK already wired into `GameViewController.swift` serves consent cleanly in EEA/UK/CH.
5. *(Right after App Store approval)* Link your live App Store listing inside AdMob so live ads fill reliably, and optionally publish your `app-ads.txt` line at your developer domain root (e.g., `https://pearsiono.github.io/app-ads.txt` via a `Pearsiono.github.io` repo).

---

## 3. Apple Developer Portal & Windows No-Mac Signing
1. **Register App ID:** In [Apple Developer Portal](https://developer.apple.com/account/) -> **Identifiers** -> `+` -> **App IDs** -> **App**:
   - Bundle ID (Explicit): **`com.pearsiono.stillpoint`**
   - Capabilities: enable **Game Center** and **iCloud** (check **Key-Value Storage**).
2. **Generate CSR on Windows:** Run in PowerShell from the repo root:
   ```powershell
   .\scripts\apple-signing-setup.ps1 -Step csr
   ```
   This creates `signing_local\stillpoint_ios.csr` (automatically gitignored).
3. **Create Distribution Certificate:** In Apple Developer Portal -> **Certificates** -> `+` -> **Apple Distribution**, upload `signing_local\stillpoint_ios.csr`, and download `distribution.cer` into `signing_local\`.
4. **Create App Store Provisioning Profile:** In **Profiles** -> `+` -> **App Store Connect**, pick **`com.pearsiono.stillpoint`** and your **Apple Distribution** certificate, download the `.mobileprovision` file into `signing_local\`.
5. **Package `.p12` + Base64 Secrets on Windows:** Run:
   ```powershell
   .\scripts\apple-signing-setup.ps1 -Step bundle
   ```
   This builds a macOS-compatible `.p12` and opens `signing_local\GITHUB_SECRETS.txt` with your first 4 secrets ready to paste.
6. **Create App Store Connect API Key:** In [App Store Connect](https://appstoreconnect.apple.com/) -> **Users and Access -> Integrations -> App Store Connect API** -> `+`, Role: **App Manager**, download `AuthKey_XXXXXXXXXX.p8` and note your **Key ID** and **Issuer ID**.

### Add the 9 GitHub Actions Secrets
In GitHub Repo **Settings -> Secrets and variables -> Actions -> New repository secret**, add:
- `APPLE_CERTIFICATE_BASE64` *(from `signing_local\GITHUB_SECRETS.txt`)*
- `APPLE_CERTIFICATE_PASSWORD` *(from `signing_local\GITHUB_SECRETS.txt`)*
- `APPLE_PROVISIONING_PROFILE_BASE64` *(from `signing_local\GITHUB_SECRETS.txt`)*
- `KEYCHAIN_PASSWORD` *(from `signing_local\GITHUB_SECRETS.txt`)*
- `APP_STORE_CONNECT_API_KEY_ID` *(10-character Key ID)*
- `APP_STORE_CONNECT_ISSUER_ID` *(Issuer UUID)*
- `APP_STORE_CONNECT_PRIVATE_KEY` *(full text contents of `AuthKey_XXXXXX.p8`)*
- `ADMOB_IOS_APP_ID` *(live `ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY`)*
- `ADMOB_REWARDED_UNIT_ID` *(live `ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY`)*

> **Guard rail:** `Release to TestFlight / App Store` blocks uploads if either AdMob secret is missing or still uses Google's test ID (`ca-app-pub-3940256099942544`). For internal TestFlight-only smoke tests before AdMob is ready, check `allow_test_ads` when dispatching the workflow.

---

## 4. App Store Connect Copy-Paste Listing

Create the app in **App Store Connect -> My Apps -> `+` -> New App**:
- **Platform:** iOS *(iPhone-only via `TARGETED_DEVICE_FAMILY=1` — no iPad screenshots needed)*
- **Bundle ID:** `com.pearsiono.stillpoint`
- **SKU:** `stillpoint-ios-01`
- **Primary Category:** Games -> **Action** *(Secondary: **Arcade**)*
- **Price:** Free *(no In-App Purchases)*
- **Privacy Policy URL:** `https://pearsiono.github.io/stillpoint/privacy.html`
- **Support URL:** `https://pearsiono.github.io/stillpoint/support.html`

### Name & Subtitle
- **Name (7/30):** `Flak.io`
- **Subtitle (28/30):** `One-Thumb Bullet-Hell Action`

### Promotional Text (162/170)
```
Hold to weave, lift your thumb to freeze time. Master 5 sectors, 16 evolving weapons, and twin-mounted Ship Equipment — 100% free, offline-ready, zero forced ads.
```

### Keywords (99/100)
```
roguelike,shmup,arcade,shooter,offline,slow motion,sci fi,survivor,spaceship,dodge,waves,boss,retro
```

### Description
```
Flak.io is a tactile, hand-painted bullet-hell roguelike built from the ground up for one-thumb portrait play on iPhone.

HOLD TO WEAVE. LIFT TO SLOW TIME.
Your weapons fire automatically so every ounce of attention stays on threading bullet curtains. Drag anywhere to dodge and graze incoming fire for Focus, then lift your thumb to enter Focus slow-motion and trigger your ship's Core. Manage your gauge carefully — drain Focus to zero and your reactor stalls, locking out slow-motion until it vents.

FIVE DISTINCT WASTELAND SECTORS
Each sector brings its own original synth soundtrack and movement-driven hazard:
• 01 Iron Runway — Open tarmac, pure bullet-hell precision
• 02 Ash Flats — Telegraphed Dust Squalls that curve enemy fire and push tailwinds
• 03 Sunken Metro — Destructible Subway Pillars for cover & high-voltage Third-Rail surges
• 04 Slag Foundry — Cycling Smelter Grates that roast kited foes and vaporize shots
• 05 The Monolith — Gravity Wells and golden Chrono Rifts that warp trajectories & double charge

DEEP BUILDCRAFTING — ZERO PAYWALLS
• 12 Ships, 16 Dual-State Weapons (+ Lv5 Catalyst Evolutions), and 9 Swappable Cores — mix freely in the Hangar
• 6 Ship Equipment (AUX) Drop-Pod Systems — mount and upgrade CIWS Phalanx, Target Painter, ECM Jammer, Aegis Buckler, Holo-Decoy, or Welder Drone mid-run, or double down with Twin AUX hardpoints
• 24 Pick-10 Loadout Modules (with risk-reward negative-cost traits) saved across 3 presets, plus 20 Wildcard Relics, 8 Pacts, and 5 Stackable Difficulty Modifiers
• 21 Ship Coating Families, 8 Thruster Trails, and 8 Focus Auras earned purely through gameplay — featuring deterministic Pattern Seeds, Float Wear, exact "1 IN N" rarity odds, and 5-to-1 Armory Forging

BUILT FOR IPHONE
• Choice of Floating Stick or Direct 1:1 Drag controls
• Full offline play, iCloud save sync, Game Center leaderboards & trials, and tactile haptic feedback
• Ambient game audio mixing (play alongside your Spotify or Apple Music)
• 100% Free — zero forced ads, zero banners, zero in-app purchases (optional rewarded offers only: Scanner Boost, daily Free Salvage Key, and post-run Double Shards)
```

### App Privacy Questionnaire (App Store Connect -> App Privacy)
- **Do you or your third-party partners collect data from this app?** -> **Yes** *(from Google AdMob SDK for optional rewarded ads)*
- Cross-check Google's latest [Apple App Privacy disclosures for Google Mobile Ads](https://developers.google.com/admob/ios/privacy/data-disclosure) before finalizing, and select these types under **Data Not Linked to You**:
  1. **Location -> Coarse Location** *(Third-Party Advertising, Analytics, Fraud Prevention — derived from IP by AdMob)* — **Used for Tracking: Yes**
  2. **Usage Data -> Advertising Data** *(Third-Party Advertising, Analytics, Fraud Prevention)* — **Used for Tracking: Yes**
  3. **Usage Data -> Product Interaction** *(Third-Party Advertising, Analytics)* — **Used for Tracking: Yes**
  4. **Identifiers -> Device ID** *(Third-Party Advertising, Fraud Prevention)* — **Used for Tracking: Yes**
  5. **Diagnostics -> Crash Data / Performance Data / Other Diagnostic Data** *(Analytics, App Functionality)* — **Used for Tracking: No**
- *Already baked into the binary:* `PrivacyInfo.xcprivacy`, `NSUserTrackingUsageDescription`, 42 `SKAdNetworkItems`, `maxAdContentRating = .teen`, and `ITSAppUsesNonExemptEncryption = NO`.

### Age Rating Questionnaire
- Select **Frequent/Intense** (or **Infrequent/Mild**) for *Cartoon or Fantasy Violence* (arcade spaceship combat) so the listing lands cleanly at **12+**, matching `maxAdContentRating = .teen`.
- Carefully review Apple's current questions regarding **loot boxes / randomized virtual items** and **simulated gambling**: Flak.io has **zero** real-money purchases, **zero** IAP, and **zero** gambling — Armory crates and keys are earned and opened exclusively with free in-game currency, and exact `1 IN N` cosmetic odds are shown upfront. Answer according to Apple's exact wording for free gameplay-only cosmetic crates. Target rating: **12+**.

### App Review Information -> Notes
```
No login or account is required. All gameplay works fully offline and there are no in-app purchases.

On first launch, the app checks regional consent (Google UMP where required) and then presents Apple's App Tracking Transparency (ATT) prompt roughly 1 second after launch. Optional rewarded video ads (via Google AdMob) are strictly opt-in and only accessible from three explicit buttons:
1. Armory -> Crates -> Scanner Boost ("Watch ad", up to 3/day)
2. Armory -> Crates -> Salvage Crate -> "Watch ad · open 1 crate" (shown when holding a Salvage crate with 0 keys, 1/day)
3. Run Results (Victory / Hull Destroyed) -> "Watch ad · +N Shards" (shown when a run earns at least 50 Shards, capped at +400 Shards, up to 3/day)
No ads play automatically, and players can decline tracking and still play the full game and earn all rewards.
```

### Screenshots (Capture 4–6 Portrait Shots on Your iPhone — 6.9" / 6.5" Class)
1. Mid-combat Focus slow-motion with bullet grazing & Core trigger
2. Boss fight with weapon evolutions & twin AUX firing
3. Level-up Evolution or Supply Drop Pod draft cards
4. Hangar & Pick-10 Loadout buildcrafting screen
5. Armory Crate / `"1 IN N"` Coating reveal showcase

---

## 5. Game Center IDs (App Store Connect -> Services -> Game Center)
> **Important:** After creating the 6 leaderboards and 22 achievements below, you **must attach them to the 1.0 iOS version** under **App Store -> 1.0 Prepare for Submission -> Game Center** before submitting for review. Unattached Game Center components stay unpublished in production!

### Leaderboards (6 — Classic/Single, Integer, High-to-Low)
| Leaderboard ID | Display Name |
| --- | --- |
| `stillpoint_lb_overall` | Overall High Score |
| `stillpoint_lb_proving` | Iron Runway High Score |
| `stillpoint_lb_drift` | Ash Flats High Score |
| `stillpoint_lb_helix` | Sunken Metro High Score |
| `stillpoint_lb_furnace` | Slag Foundry High Score |
| `stillpoint_lb_singularity` | The Monolith High Score |

### Achievements (22 — mapped to Trials in `src/data/meta.ts`)
| Achievement ID | Trial Name | Unlock Requirement |
| --- | --- | --- |
| `stillpoint_ach_first_blood` | Initiate | 50 kills |
| `stillpoint_ach_slayer_500` | Reaper | 500 kills |
| `stillpoint_ach_slayer_2000` | Wasteland Scourge | 2,000 kills |
| `stillpoint_ach_parry_25` | Close Call | 60 grazes |
| `stillpoint_ach_graze_200` | Razor Edge | 200 grazes |
| `stillpoint_ach_parry_150` | Tempest | 350 grazes |
| `stillpoint_ach_parry_burst_8` | Graze Streak | 12× graze combo |
| `stillpoint_ach_graze_20` | Untouchable | 20× graze combo |
| `stillpoint_ach_evo_1` | Catalyst | 1 evolution |
| `stillpoint_ach_evo_5` | Alchemist | 5 evolutions |
| `stillpoint_ach_boss_1` | Weaver Fall | 1 boss cleared |
| `stillpoint_ach_boss_2` | Seraph Fall | 2 bosses cleared |
| `stillpoint_ach_boss_3` | Archon Fall | 3 bosses cleared |
| `stillpoint_ach_no_hit_boss` | Untouched | No-hit boss clear |
| `stillpoint_ach_sector_proving` | Runway Clear | Clear Iron Runway |
| `stillpoint_ach_sector_drift` | Ash Clear | Clear Ash Flats |
| `stillpoint_ach_sector_helix` | Metro Clear | Clear Sunken Metro |
| `stillpoint_ach_sector_furnace` | Foundry Clear | Clear Slag Foundry |
| `stillpoint_ach_sector_singularity` | Monolith Clear | Clear The Monolith |
| `stillpoint_ach_heat_clear_2` | Pressure Test | Clear with 2+ Modifiers |
| `stillpoint_ach_score_50k` | High Signal | 50,000 score |
| `stillpoint_ach_trophies_8` | Ascendant | 12 trials complete |

---

## 6. Build, TestFlight Smoke Test & Submit
1. **Register your test iPhone in AdMob first** (*AdMob -> Settings -> Test devices*, using your device's IDFA) — or run an internal TestFlight smoke build with `allow_test_ads: true` — so you **never** watch or tap live production ads on your own developer device (which AdMob treats as invalid traffic).
2. Open GitHub **Actions -> Release to TestFlight / App Store -> Run workflow** (`marketing_version: 1.0.0`, `upload_to_testflight: true`, `allow_test_ads: false` for the final submission build).
3. Wait ~10 minutes for the build to finish processing in App Store Connect -> **TestFlight**, then install it on your iPhone via the TestFlight app.
4. Verify the 4 App Store-only services on-device:
   - App Icon appears cleanly on the iPhone home screen.
   - Game Center signs in and opens Leaderboards cleanly.
   - ATT prompt appears cleanly ~1s after first launch without clashing with Game Center or audio.
   - iCloud sync restores your save after deleting & reinstalling, and Armory -> **Watch ad** serves a test ad cleanly.
5. Back in App Store Connect -> **App Store -> 1.0 Prepare for Submission**:
   - Confirm **Game Center** is enabled and all **6 Leaderboards + 22 Achievements** are attached to version 1.0.
   - Select your verified production TestFlight build (`allow_test_ads: false`) -> **Add for Review -> Submit to App Review**!
