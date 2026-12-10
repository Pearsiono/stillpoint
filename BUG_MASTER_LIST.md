# STILLPOINT — master bug list

Compiled 2026-12-09 from eight parallel read-only reviews (one per system) plus the initial project review. Duplicates between reviewers are merged. Nothing in the game was changed.

## How to read this

**Area** says what a fix would touch. Under your rule, rows marked **Gameplay**, **Input** (controls feel) or **Visual** belong to the separate gameplay/art agent unless you give specific permission. Everything else (Save, UI, Platform, Audio, CI, Docs, Review) is outside that rule. The tagging is my judgment; a few rows sit on the line and say so.

**Check** says how far each item has been confirmed:

- **Verified** — I read the code (or ran the game) myself and agree.
- **Reviewer** — a reviewer traced it through the code; I have not re-checked it.
- **Unconfirmed** — depends on Apple/Google/iOS behaviour or on an estimate that nobody could test here.

Counts: 2 critical, 7 high, 31 medium, 38 low.

## Status as of 2026-12-09

Fixed in the working tree, not committed:

| ID | What was done | How it was checked |
|---|---|---|
| C2 | Release workflow now runs on `macos-26` and fails early if Xcode is older than 26. | Not runnable here — needs a workflow run (use `upload_to_testflight: false` for a dry run). |
| H1 | The catch-up submission posts the overall best to the overall board only. | Simulated Game Center sign-in in the browser with Ash Flats selected: only the overall and Iron Runway boards received scores. |
| H2 | The confirming tap on Reset is ignored for 700 ms after arming. | Double-tap left the save intact; a deliberate second tap still wiped it. |
| H3 | Item, module and skin ids are checked against each table's own keys. | A crafted save with `constructor` / `toString` ids had those entries dropped; a normal save round-trips unchanged. |
| H4 | Item uids must match a safe pattern, special tags are re-derived on load, unknown item fields are dropped, and tags are escaped when rendered. | Imported a crafted backup code through the Restore screen: no script ran, the menu rendered, and the stored save was clean. |

Checked, needs you:

- **H7** — all four GitHub Pages URLs in the release guide (privacy, support, news, changelog) return 404. Pages is not serving for the repository; enabling it is step 1 of `APPSTORE_RELEASE.md`.

Everything else below was still open at that point.

## Review of the full fix pass (2026-12-09, later the same day)

Every item below now has a change in the working tree (nothing committed). `npm run build` passes and the 13 new tests pass. **H7 is resolved:** all four GitHub Pages URLs return 200 (they serve the committed pages, not the uncommitted edits to `docs/`).

Checked by running the game: M14 (Resume at 526–576 px, Quit at 584–626 px in a 375×667 window), H6 (301 coatings: locker opens in about 10 ms, a tile tap takes about 20 ms, only visible tiles are baked), M25 labels, and a short run. Checked by the test suite: H3, H4, M15, M18, L11, L22, L29. Everything else was checked by reading the diff. The Swift changes and both workflows could not be compiled or run here.

Problems found in the fixes:

| # | Fix it belongs to | Problem | Where | How it was checked |
|---|---|---|---|---|
| R1 | H3 (boot fallback) | If the first menu draw throws for any reason, the save is reset, stored, and synced to iCloud with a higher reset number, which then wipes the player's other devices too. | `src/main.ts:185`; `src/data/meta.ts` `resetMetaSave` | Read, not run |
| R2 | M16 | The merge takes Shards, keys and crates from one device only (the one that has saved more often). A 4,000-Shard ship bought on the other device arrives for free; 9,000 Shards earned on the other device are dropped. | `src/data/meta.ts` `mergeSaves` | Measured in the browser |
| R3 | M17 | An imported best score is still submitted to the overall leaderboard at the end of the next run; only the launch catch-up is skipped. | `src/engine/game.ts:5633`; `src/bridge.ts:201` | Read |
| R4 | M16 | Only the last 250 scrapped or traded item ids are remembered. Scrapping 260 items brought 10 of them back from a device that had not synced. | `src/data/meta.ts` `recordDeletedUids` | Measured in the browser |
| R5 | C1 | The frame loop catches every error and logs nothing, so a repeating error freezes the game with no trace. | `src/engine/game.ts:306` | Read |
| R6 | M8 with L9 and L12 | At 200 bullets each new shot replaces an old one, so the bullet count stops changing: Echo Matrix stops counting shots and new shots miss the +1 pierce. Gameplay. | `src/engine/weapons.ts:75`, `:619`, `:651` | Read |
| R7 | M2 | The ship no longer blinks after a bullet hit (the renderer still reads the old timer), and a bullet hit no longer blocks a ramming hit for the next 0.22 s. Visual / gameplay. | `src/engine/renderer.ts:1759`; `src/engine/game.ts:5392` | Read |
| R8 | L29 | If the device date was ever ahead of the real date, ad boosts stay used up until that date arrives. | `src/data/meta.ts:66` | Read (the test uses 2099) |
| R9 | L31 | An iCloud account switch is ignored when it happens, but the other account's save is still read and merged at the next launch. Above 920 KB the save silently stops syncing. | `ios/Stillpoint/GameViewController.swift:474`, `:507`, `:607`, `:671` | Read, not run |
| R10 | M13 | The background save writes the best score and time mid-run, so a run that ends without scoring again does not show "new best". | `src/engine/game.ts:5526`, `:5603` | Read |
| R11 | M25 | The README still says "Trade-Up Contracts"; internal ids and one code comment keep the Counter-Strike names (not shown to players, but the repository is public). | `README.md:16`; `src/engine/renderer.ts:1757` | Read |

## Review of the R1–R11 fixes (2026-12-09, third pass)

`npm run build` passes and all 16 tests pass. R1–R8, R10 and R11 are fixed. R2, R4 and R8 were re-measured in the browser (15,000 Shards on both devices where 15,000 was expected; 300 scrapped items, none came back; a 2099 day key unlocks the next day). The rest were read. R9 changed Swift and could not be compiled or run here.

Still open after this pass:

| # | From fix | Problem | Where | How it was checked |
|---|---|---|---|---|
| S1 | R9 | iCloud save sync now only runs when `FileManager.ubiquityIdentityToken` is present. Apple documents that token as the iCloud Drive identity, and the app has only the key-value entitlement. If it is nil there, sync is silently off for every player; it is nil at least for players with iCloud Drive turned off. | `ios/Stillpoint/GameViewController.swift:474`, `:483`; `ios/Stillpoint/Stillpoint.entitlements` | Unconfirmed — needs a device test |
| S2 | R9 | After an Apple ID switch, sync stays off with no message until the player resets or restores a backup. | `ios/Stillpoint/GameViewController.swift:504` | Read, not run |
| S3 | R2 | The first sync after the update takes the higher of the two devices' balances once (10,000 and 6,000 gave 10,000). | `src/data/meta.ts:971`, `:1043` | Measured |
| S4 | R2 | Only 24 device entries are kept. A save with more loses the rest (3,000 Shards became 2,300). Each install creates one entry. | `src/data/meta.ts:774`, `:1038` | Measured |
| S5 | R6 | Daggers planted by a graze now also get the Heavy Ordnance / Prism hull +1 pierce and size bonus. Gameplay. | `src/engine/game.ts:4609`; `src/engine/weapons.ts:660` | Read |

**Fourth pass, same day:** S1, S2, S4 and S5 are fixed (build passes, 17 tests pass; the Swift is still uncompiled). The identity-token check was removed, so the account-switch half of L31 is back to where it was: the switch notice is ignored, but the other Apple ID's save is still read and merged at the next launch. S3 is unchanged.

**Fifth pass, same day — account mix-up closed:** every save now carries a random id (`saveLineageId`). "Higher reset count wins outright" only applies between copies of the same save; saves with different ids are always blended, so another Apple ID's save can no longer replace anyone's inventory. Covered by six new tests (23 in total), four of which fail with the rule switched off. Limits: a Reset on one device does not remove items held by a device that has never synced with it; and two accounts that have already been blended on a shared device count as one save from then on.

Accepted limits, not defects: two devices that each spend the same Shards while offline both keep what they bought and the balance settles at 0; after any backup restore, the overall leaderboard only ever receives scores from runs played afterwards.

---

## Critical

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| C1 | Visual (crash) | On iOS 15, the game freezes permanently the first time a Dust Squall banner draws in Ash Flats. The banner uses `ctx.roundRect`, which older WebKit lacks; the error escapes the frame loop, which has no try/catch, so the loop never restarts. Ash Flats is unlocked from first launch and the app's minimum target is iOS 15. | `src/engine/renderer.ts:779`, `ios/project.yml:5`, `src/engine/game.ts:267` | Verified in code. That `roundRect` needs iOS 16+ is from memory, not tested on a device. | Add a small `roundRect` fallback (or raise the minimum to iOS 16), and wrap the frame loop in a try/catch so one bad draw cannot kill the game. |
| C2 | CI | The signed App Store workflow never selects an Xcode version. Apple has required Xcode 26 or later for uploads since 28 April 2026, and the last known default on the `macos-15` runner was Xcode 16.4, so the upload is likely to be rejected. | `.github/workflows/release-appstore.yml:21` | Apple's requirement confirmed from Apple's page. The runner's current default is not confirmed. | Select Xcode 26+ explicitly (or use a `macos-26` runner) and print `xcodebuild -version` in the log. |

## High

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| H1 | Platform | On every launch, the player's overall best score is submitted to the leaderboard of whichever sector is currently selected. Game Center keeps the highest score, so sector boards are permanently polluted. | `src/main.ts:134` | Verified | Remove that call; the per-sector loop right below it already submits correct values plus the overall board. |
| H2 | UI / Save | Double-tapping Reset in Settings wipes the save. The first tap arms the button and redraws it in the same place; the second tap lands on it and wipes immediately, then pushes the empty save to iCloud. | `src/ui/menus.ts:2370` | Verified | Ignore the confirming tap for about 600 ms after arming, or confirm in a separate dialog. |
| H3 | Save | A backup code (or iCloud save) containing an item whose id is a built-in property name such as `constructor` passes validation, then crashes the menu on every launch. The bad save is already stored locally and in iCloud, so reinstalling does not help. Normal play cannot cause this. | `src/data/meta.ts:376`, `:400`; crash at `src/ui/menus.ts:511`; boot order `src/main.ts:163` | Verified | Validate ids with `Object.hasOwn` (or a Set of known ids), and make the boot-time menu render fail safe. |
| H4 | Save / Security | Item `uid` and `specialTag` from a backup code or iCloud save are written into menu HTML unescaped. A crafted code runs script in the WebView on every launch, can call the native bridge (scores, storage), and spreads to the player's other devices through iCloud. | `src/ui/menus.ts:565`, `:1058`, `:1271`, `:1343`; `src/data/meta.ts:375`, `:397` | Verified | Restrict `uid` to letters, digits and underscore; recompute `specialTag` on load; escape both when rendering. |
| H5 | Gameplay | If a level-up, chest or pod draft opens, or the game pauses, while the player is in Stillpoint, the hold is cancelled without its exit effects. Lost: Swarm Missile salvo, Nova Pulse blast, Void Mortar detonation, Rail Collapse beam, Siphon blast, Pyre ring, Collapse Wake, Cold-Start charge. XP gems fly in during Stillpoint, so this happens often. A short slow-motion tail also remains after the draft closes. | `src/engine/game.ts:4606`, `:444`; skipped effects at `src/engine/weapons.ts:436` | Verified | Run the normal Stillpoint exit sequence before (or right after) a forced cancel, and reset the slow-motion blend. |
| H6 | UI / Visual (performance) | Opening the Armory locker bakes a coated ship image for every owned coating, synchronously, on every redraw. The cache holds 180 entries, so above about 180 coatings every tap re-bakes everything; the reviewer estimates 0.7–1 s of freeze per tap at 250 coatings. There is no inventory cap. | `src/engine/sprites.ts:274`; `src/ui/menus.ts:1058`, `:1876` | Reviewer (code path). Timing is an estimate. | Bake only visible tiles, spread over frames, with a thumbnail cache sized to the inventory (or paginate). |
| H7 | Platform / Docs | The live news feed on GitHub Pages failed to load from the browser both times I ran the game. The privacy and support URLs required for the App Store listing live on the same site. | `src/data/news.ts:13`; `APPSTORE_RELEASE.md:9` | Unconfirmed — I saw the failed request, but did not check the site directly. | Confirm GitHub Pages is enabled and the four URLs in the release guide load. |

## Medium

### Gameplay and input (separate-agent rule applies)

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| M1 | Gameplay | Enemy lasers and Sunken Metro third-rail surges roll for a graze every frame, with no once-per-laser limit. Grazes double at 120 Hz and halve at 30 fps. In Stillpoint one sniper beam gives roughly 18 grazes instead of 3, refilling far more Focus than Stillpoint drains. Grazes also keep coming after the laser has already hit the player. This inflates Focus, combo, score and Shard payout. | `src/engine/game.ts:3651`, `:3334` | Verified (lasers); Reviewer (third rail) | Give each laser and rail sweep a `grazed` flag like bullets have, and skip the graze once it has hit. |
| M2 | Gameplay | After a bullet hit, the 0.22 s invulnerability counts down in real time while bullets crawl in Stillpoint, so one overlapping cluster hits two or three times. Contact damage was already fixed for this case; bullet hits were not. | `src/engine/game.ts:1389` | Verified | Count the post-hit timer down the same way the contact timer does. |
| M3 | Gameplay | Slag Foundry grates burn the player every 0.65 s of real time while the eruption lasts in slowed world time, so sitting on a grate in Stillpoint takes about six times the burns. Enemies on the same grate are slowed. | `src/engine/game.ts:3376`, `:3424` | Verified | Tick the burn cooldown in world time (or the blended rate used for contact damage). |
| M4 | Gameplay | Evolved Void Mortar singularities detonate on every Stillpoint exit with no cooldown and are not removed, so rapidly tapping the screen multiplies their damage. Cryo Ring and Nova Pulse already block this pattern. | `src/engine/weapons.ts:400`, `:437` | Verified | Add a minimum hold and a per-singularity cooldown. |
| M5 | Gameplay | Detonator Coil is applied twice to the Void Mortar exit blast (about ×3 at level 5 instead of +75%). The same blast also detonates the Core's own mortar singularities and credits them to Void Mortars. | `src/engine/weapons.ts:441`; `src/engine/game.ts:3737`, `:3741` | Verified (core singularities); Reviewer (double multiplier) | Drop the second multiplier and filter the exit blast by source. |
| M6 | Gameplay | Cryo Ring's Stillpoint shatter chains through a pack or not depending on where the chilled enemy sits in the enemy list, so damage varies with spawn order. | `src/engine/weapons.ts:1277` | Reviewer | Collect the chilled enemies first, then shatter only those. |
| M7 | Gameplay | Swarm Missiles cannot paint locks at the start of a Stillpoint hold until the leftover normal-fire cooldown runs out at half speed — up to about 1.8 s at level 1, so short holds often launch nothing. Pulse Lance already has a fix for this. | `src/engine/weapons.ts:1361` | Reviewer | Clamp the cooldown when Stillpoint begins. |
| M8 | Gameplay / Performance | The 180 player-bullet cap only gates secondary effects; primary fire ignores it. Late builds exceed it, at which point splits, sub-munitions, graze missiles and similar effects silently stop, and collision cost grows with bullets × enemies. | `src/engine/weapons.ts` (all `playerBullets.push`); guards at `src/engine/game.ts:3958` and others | Reviewer | Enforce a cap on primary fire and reserve headroom for secondary effects. |
| M9 | Gameplay | The Swarm modifier (+40% enemies) and Colossus pact (+25%) stop adding anything once the hard caps are reached — from about 3.5 to 5.5 minutes in, and for all of Endless. The player still pays the XP penalty and still collects the Shard bonus. | `src/engine/enemies.ts:318` | Verified | Scale the caps by the multiplier instead of clamping after it. |
| M10 | Gameplay | A single Holo-Decoy Pod deploys every 13–15 s, not the 7.8–11.5 s its card states, because the cooldown is frozen while a decoy is out. | `src/engine/game.ts:2755`; `src/data/equipment.ts:72` | Verified | Always tick the cooldown and gate only the spawn (or reword the card). |
| M11 | Gameplay / UI | The level-up draft accepts taps the instant it appears. A touch meant for steering can pick an unread card; double-tapping a card picks blind in the next draft; double-tapping Reroll spends two. | `src/ui/menus.ts:2858`; `src/engine/game.ts:618`, `:642` | Reviewer | Ignore card and reroll taps for about 350 ms after each draft renders. |
| M12 | Input | On desktop, clicking the canvas while playing with the keyboard switches to touch mode; releasing the mouse then reads as a "lift" and starts a Stillpoint that drains Focus until a key is pressed. | `src/engine/input.ts:144`, `:344` | Verified | Do not treat a mouse release as a lift when the last input was the keyboard. |

### Save, UI and platform

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| M13 | Save | A run's Shards, kills and run count are only saved when the run ends. If iOS kills the app (or its web process) while it is backgrounded mid-run, all of it is lost; quitting from the pause menu does save it. | `src/engine/game.ts:251`; `ios/Stillpoint/GameViewController.swift:662` | Reviewer. How often iOS does this is unmeasured. | Save the uncommitted run totals when the app backgrounds (the delta tracking already supports it). |
| M14 | UI | On a small iPhone the pause menu's Resume and Quit buttons are below the visible area. At 375×667 I measured Resume at 736–786 px while the box ends at 643 px. The box does scroll, but nothing hints at it. | `src/ui/menus.ts:3004` | Verified by running the game | Put Resume and Quit above the build card or in a fixed footer. |
| M15 | Save | Wiping the save, or restoring an older backup, is undone by the next save from any other iCloud device, because that device's progress scores higher. | `src/data/meta.ts:760`; `src/ui/menus.ts:2385` | Verified | Store a reset counter in the save and prefer the higher counter before comparing progress. |
| M16 | Save | iCloud sync keeps one whole save and discards the other, so purchases and crate openings on the losing device vanish. Ties are settled by device clocks, and a device that adopts a future-dated save then ignores newer real ones. | `src/data/meta.ts:760`; `src/main.ts:52` | Verified | Merge inventories and currencies field by field, or at least use a revision counter instead of clocks. |
| M17 | Save | A backup code can set any best score. `bestScore` is not range-checked against anything, and `bestScoreBySector` is copied without validation — a key named `overall` is submitted to the overall leaderboard on every launch, and a non-numeric value freezes a sector's best forever. | `src/data/meta.ts:573`, `:615`; `src/main.ts:136` | Verified | Keep only known sector keys, coerce values to non-negative integers, and decide whether imported scores should reach leaderboards at all. |
| M18 | Save / UI | The displayed "1 IN N" makes items look 4–45% more common than they are, and is always computed against the Salvage crate table even for Classified-crate and trade-up items. Two hard-coded seed counts are wrong (112 should be 107; 78 should be 75). The store listing promises exact odds. | `src/data/finishes.ts:1040`, `:1142`, `:1167` | Reviewer (simulated 4 million rolls); Salvage-only basis Verified | Compute pattern fractions from the tag function at load, apply the non-Striker factor, and exclude the separately tagged float ranges. |
| M19 | Platform | If the consent form fails to load on first launch in the EEA or UK, ads stay disabled for the whole session and the tracking prompt is skipped; nothing retries until the app is killed. | `ios/Stillpoint/GameViewController.swift:239`, `:256` | Reviewer | Reset the boot flag whenever the flow ends without starting the ads SDK. |
| M20 | Platform | Every launch re-reports all claimed achievements with the completion banner enabled — up to 22 calls, and possibly a stack of banners each launch. | `src/main.ts:128`; `ios/Stillpoint/GameViewController.swift:589` | Reviewer. Whether Game Center re-shows banners is Unconfirmed. | Report only achievements Game Center does not already have, or disable the banner on resync. |

### Audio and rendering

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| M21 | Audio | Chain Catalyst kill chains play many identical core-burst sounds in the same frame with no rate limit and no limiter on the output, so about five at once clip harshly. | `src/audio.ts:668`; `src/engine/game.ts:4989` | Reviewer | Rate-limit the sound and add a compressor before the output. |
| M22 | Audio | If an audio interruption (call, alarm, Siri) arrives during Stillpoint, the muffling filter can stay stuck after audio resumes, leaving menu or run music muffled until the next Stillpoint. | `src/audio.ts:307` | Reviewer (likely) | Re-apply the current blend when audio resumes. |
| M23 | Visual (performance) | Smoke particles and several bullet types create a new gradient per object per frame — hundreds per frame in dense scenes, which is expensive in the iOS WebView. | `src/engine/renderer.ts:2736`, `:2440`, `:2470`, `:2587`, `:2632` | Reviewer. Frame-time cost is an estimate. | Pre-bake those shapes once per colour and draw them as sprites. |
| M24 | Visual | Several coating patterns and the wear scratches use fixed pixel sizes, so the same seed looks different in the crate reel (66 px), locker (96 px), in game (192 px) and inspect view (240 px). A rolled item does not look like what the player gets. | `src/engine/patternBaker.ts:462`, `:393`, `:318`, `:614` | Reviewer | Render every pattern at one reference size and scale it. |

### App Review and release risks

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| M25 | Review | The Armory copies Counter-Strike's skin vocabulary: rarity tiers (Mil-Spec, Restricted, Classified, Covert), wear grades and thresholds (Factory New to Battle-Scarred), and finishes such as Case Hardened, Crimson Web, Doppler and Gamma Doppler with Ruby, Sapphire and Black Pearl. This is a copycat and IP risk on a public listing. Renaming is content, so it falls under your separate-agent rule. | `src/data/finishes.ts:28`, `:821`, `:828` | Verified | Rename tiers, grades and finishes to original terms. |
| M26 | Review | The release guide answers "None" to every age-rating question except cartoon violence, while the game has crates, keys and odds. That answer deserves a second look. | `APPSTORE_RELEASE.md:127` | Unconfirmed (Apple's current questionnaire not checked) | Re-read the questionnaire's loot-box and simulated-gambling questions before answering. |
| M27 | Docs | The release guide never says to attach the leaderboards and achievements to the 1.0 version in App Store Connect. Unattached components stay unpublished, and the app swallows the resulting errors, so production leaderboards would be silently empty. | `APPSTORE_RELEASE.md:146`, `:187` | Unconfirmed (App Store Connect behaviour from memory) | Add the step before "Submit for Review". |
| M28 | Review | No maximum ad content rating is set although the app targets 9+, so mature ads could be served. | `ios/Stillpoint/GameViewController.swift:317` | Unconfirmed (guideline and AdMob default from memory) | Set a maximum ad content rating in code or in the AdMob console. |
| M29 | Review | The privacy policy has no retention, deletion or consent-revocation details, gives only a public GitHub Issues contact, claims US state privacy coverage that the guide never sets up, and says ad choices can be changed in Settings when that button only appears in the EEA and UK. | `docs/privacy.html:28`; `src/ui/menus.ts:1699` | Verified for the page contents; the guideline wording is from memory | Add the missing sections and a contact email; fix or remove the two overstated claims. |
| M30 | Review | The App Privacy answers in the guide list four data types and probably omit ones AdMob collects, such as coarse location from IP address. | `APPSTORE_RELEASE.md:118` | Unconfirmed (Google's disclosure table from memory) | Re-derive the answers from Google's current disclosure page. |
| M31 | CI | There are no tests and no linter; the type-check is the only safety net for a 29,000-line codebase with two files over 3,000 lines. Not a bug, but it raises the risk of every fix below. | `package.json` | Verified | Decide whether to add a small test harness for save parsing and odds before fixing those. |

## Low

### Gameplay and input (separate-agent rule applies)

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| L1 | Gameplay | Field Repair and Tactical Overhaul damage bonuses carry into the next run after tapping Retry, until the first draft pick. | `src/engine/game.ts:806`, `:870` | Verified | Reset the bonus before stats are recomputed. |
| L2 | Gameplay | An XP gem's value is lost when the relic zap triggered by collecting it kills the boss. With the pickup cap merging XP into one gem, that gem can be worth several levels. | `src/engine/game.ts:4558`, `:4575`, `:4582` | Verified | Add the XP before running the relic effects. |
| L3 | Gameplay | Mines, echoes and exit-core loops keep dealing damage for the rest of the frame after game over, victory or a draft opens. Late kills miss lifetime totals, and a dead player can be healed. | `src/engine/game.ts:1423`, `:1860`, `:1920` | Reviewer | Add the missing phase checks. |
| L4 | Gameplay / Save | Kills and score that land after the final boss dies in a kill chain are not saved if the player returns to the menu from the victory screen. | `src/engine/game.ts:5205`, `:461` | Reviewer | Finalize again when leaving the victory screen. |
| L5 | Gameplay | A Relic Hauler alive when a boss arena closes is clamped inside, then flies out through the wall; its chest drops out of reach and expires. | `src/engine/enemies.ts:771`; `src/engine/game.ts:2992` | Reviewer (two reviewers) | Keep the Hauler inside the arena while it is active. |
| L6 | Gameplay | Bosses lunge across the arena at each phase change because the movement formula jumps; the Leviathan can reach about four times its normal speed with no warning. | `src/engine/enemies.ts:889`, `:836` | Reviewer | Accumulate the movement angle instead of recomputing it from total time. |
| L7 | Gameplay | The Void Leviathan's eight body segments have no collision: shots pass through and the player can fly through the body. Possibly intended. | `src/engine/enemies.ts:835`; `src/engine/game.ts:4452` | Reviewer | Test collisions against segments, or draw them as clearly intangible. |
| L8 | Gameplay | In The Monolith, the third meteor barrage starts one second before the Archon warning; its remaining waves are held through the fight and fall right afterwards with no banner. | `src/engine/game.ts:2375` | Reviewer | Cancel or finish pending waves when a boss warning starts. |
| L9 | Gameplay | Rail Pylon shots never receive the +1 pierce from Heavy Ordnance or the Prism hull. | `src/engine/weapons.ts:478`, `:482` | Verified | Capture the bullet index before the pylons fire. |
| L10 | Gameplay | Reroll can be spent when the pool is too small to produce different cards. | `src/engine/game.ts:642`; `src/data/equipment.ts:299` | Reviewer | Hide or disable Reroll when the pool is no larger than the draft. |
| L11 | Gameplay | Siphon Chassis silently disables Kinetic Barrier and EMP Bulkhead, wasting 2–4 loadout points with no warning. Kinetic Barrier is in default preset A. | `src/data/loadout.ts:344`; `src/engine/game.ts:1316` | Reviewer | Make them mutually exclusive or flag the conflict. |
| L12 | Gameplay | Echo Matrix's every-fourth-shot bonus is used up by weapon cycles that fire nothing. | `src/engine/weapons.ts:547` | Reviewer | Count only cycles that actually fired. |
| L13 | Gameplay | Chrono Scythes thrown during Stillpoint all pile up on the ship and only fan out on exit. Possibly intended. | `src/engine/weapons.ts:1006`; `src/engine/game.ts:3680` | Reviewer (likely) | Give new blades a short throw before they freeze. |
| L14 | Gameplay / Visual | Twin Welder Drones drift out of their "opposite sides" formation and can overlap. | `src/engine/game.ts:568`, `:2801` | Reviewer | Drive both from one shared orbit angle. |
| L15 | Input | Direct 1:1 drag throws away any finger movement beyond the ship's speed cap instead of carrying it over, so the ship covers well under the thumb's path. | `src/engine/game.ts:1275` | Verified | Return the unused remainder to the pending movement. |
| L16 | Input | A system-cancelled touch (for example an aborted home gesture) counts as a deliberate lift and starts a Stillpoint while the thumb is still down. | `src/engine/input.ts:84` | Reviewer. The iOS trigger is Unconfirmed. | Treat a cancelled touch like a lost-focus event. |
| L17 | Input | On desktop, losing window focus clears input but does not pause, so the run continues unattended. | `src/engine/input.ts:109`; `src/engine/game.ts:251` | Reviewer | Pause on window blur. |
| L18 | Input | Holding Escape toggles pause and resume on every key repeat. | `src/main.ts:166` | Verified | Ignore repeated keydown events. |
| L19 | Gameplay / Visual | The player trail is sampled per frame rather than per time, so Ghost Step's reach is about 15% shorter at 120 Hz and trail effects look denser. | `src/engine/game.ts:1338` | Reviewer (two reviewers) | Sample by elapsed time or distance. |

### Visual and audio

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| L20 | Visual | The thruster plume ignores the ship's transparency, so it stays solid while the ship blinks after a hit and pops instead of fading in the Armory preview. | `src/engine/effectRenderer.ts:281` and following | Reviewer | Multiply by the incoming alpha instead of overwriting it. |
| L21 | Visual / UI | In-canvas elements ignore the notch and the HUD: the squall banner overlaps the loadout rack, off-screen pips sit behind the HUD or in the home-indicator zone, and corner ticks fall under the rounded corners. | `src/engine/renderer.ts:770`, `:3334`, `:2869` | Reviewer (from CSS, not a device) | Pass the safe-area insets into the renderer. |
| L22 | Visual / UI | A very low or very high float tag replaces the gem or pattern tag, so a Black Pearl or Blue Gem can be labelled only "0.00× low float" while its art and odds still reflect the gem. | `src/data/finishes.ts:866`, `:719` | Reviewer | Show both tags. |
| L23 | UI | Sector hazards (third rail, grates, meteors) and some relic damage are shown under the equipped Core's name in the run-end damage breakdown. | `src/engine/game.ts:3346`, `:3438`, `:2901`; `src/ui/menus.ts:3095` | Reviewer | Record environment damage under its own label. |
| L24 | Audio | If iOS sends an audio interruption with no matching end, all audio stays silent until the app is backgrounded and reopened; taps cannot recover it. | `src/audio.ts:249` | Reviewer. The iOS trigger is Unconfirmed. | Let a tap clear the suspended state. |

### UI, save and platform

| ID | Area | What goes wrong | Where | Check | Fix sketch |
|---|---|---|---|---|---|
| L25 | UI | A double-tap on a purchase button carries through to whatever is drawn in the same spot afterwards: unlocking a sector then starts a run, buying a ship can hit Randomize, unlocking a module unequips it. | `src/ui/menus.ts:2711`, `:2742`, `:2828` | Reviewer | Ignore taps on the replacement control briefly after a purchase. |
| L26 | UI | An iCloud sync arriving while the player is pasting a backup code clears the text box. | `src/ui/menus.ts:236` | Reviewer | Skip that redraw while the import box is open. |
| L27 | UI | Several tap targets are under 44 pt, including the in-run pause button at 34×34. | `src/styles.css:417`, `:736`, `:919`, `:2368` | Reviewer | Enlarge the hit areas without changing the visuals. |
| L28 | Save | If saving to local storage fails, the native and iCloud copies are skipped too, and the error is swallowed. | `src/data/meta.ts:803` | Verified | Write the native copy regardless. |
| L29 | Save | The two-per-day ad boost limit resets whenever the device date changes in either direction. | `src/data/meta.ts:54` | Reviewer | Only roll over when the date moves forward. |
| L30 | Save | Very old test saves (before v1.0.13) re-roll their converted trails and auras on every launch until something saves. | `src/data/meta.ts:503` | Reviewer | Save once after a conversion runs. |
| L31 | Save / Platform | iCloud sync silently stops once the save passes about 1 MB (roughly 7,000 items; there is no inventory cap), and an iCloud account switch can feed another Apple ID's save into the merge. | `ios/Stillpoint/GameViewController.swift:481`, `:556` | Unconfirmed (limits from memory) | Check the change reason and keep the save under the limit. |
| L32 | Platform | A reward earned after the 240-second safety timeout is dropped — for example when the player follows an ad to the App Store, returns after four minutes and closes it. | `src/bridge.ts:83`, `:285` | Reviewer (two reviewers) | Honour a late rewarded result. |
| L33 | Platform | The Game Center sign-in sheet is dropped if another screen (such as the consent form) is showing, with no retry until a later foreground. | `ios/Stillpoint/GameViewController.swift:497` | Reviewer | Hold the sheet and present it when the other screen closes. |
| L34 | Review | The App Review notes imply the tracking prompt appears when tapping Watch ad; it actually appears about a second after first launch. A reviewer who cannot find it is a common rejection. | `APPSTORE_RELEASE.md:130` | Verified in code | Correct the note. |
| L35 | Review | The TestFlight checklist has the developer watch live ads on a production build with no test device registered, which AdMob treats as invalid traffic. | `APPSTORE_RELEASE.md:188` | Unconfirmed (AdMob policy from memory) | Register the phone as a test device or use a test-ads build. |
| L36 | Docs | Three claims the code does not support: "Core Haptics" (it uses the basic feedback generators), "never pauses your Spotify" (true for game audio, not for video ads), and the Dispatch dot lighting for any new entry (only the first entry is compared). | `APPSTORE_RELEASE.md:113`; `README.md:17`; `src/data/news.ts:71` | Verified (haptics, news); Unconfirmed (ad audio) | Reword the claims; document "add new entries at the top". |
| L37 | CI | The sideload workflow builds and publishes a public release with an IPA on every push to main, including docs-only pushes; re-runs fail on the existing tag. | `.github/workflows/build-ios-ipa.yml:3`, `:94` | Verified in the workflow | Skip docs-only pushes, tag the built commit, and use a separate tag prefix. |
| L38 | CI | The release workflow puts the version input straight into a shell command without validation, and re-running a job reuses the build number, which App Store Connect rejects. | `.github/workflows/release-appstore.yml:156` | Verified in the workflow | Pass the input through `env`, validate its format, and include the attempt number in the build number. |

---

## Checked and found sound

So you know what was covered and came back clean:

- **Run flow:** phase guards on start, pause, resume, quit and Endless; run rewards are committed as deltas, so nothing is banked twice across victory, Endless and death.
- **Drafts:** no duplicate cards, maxed items or evolutions without their prerequisites; slot limits hold; rerolls cannot go negative.
- **Stats:** every stat is rebuilt from base on each recompute, so nothing compounds. Card, relic, pact, module and ship texts were compared against the code numbers and match, apart from the items listed above.
- **Counts:** 12 ships, 16 weapons, 16 passives, 16 evolutions, 9 cores, 6 AUX systems, 24 modules, 20 relics, 8 pacts, 5 modifiers, 5 sectors and 4 bosses all match the README.
- **Enemies:** spawn distance, population caps, fire timers, status timers and boss phase thresholds; no divide-by-zero or NaN paths found.
- **Economy:** currencies never go negative; every purchase checks cost and ownership; opening and scrapping crates is strongly net-negative (about 73 Shards back on a 1,250 key), so there is no Shard loop; trade-up validation is correct.
- **Assets:** all 111 art files are referenced and every referenced file exists; fonts resolve in the built bundle.
- **Menus:** no listener build-up; the crate reel is saved before it animates and cancels cleanly; the news feed is escaped.
- **iOS:** all 6 leaderboard ids and all 22 achievement ids match across the bridge, the milestone table and the release guide; the scheme handler blocks path traversal; Info.plist, entitlements, privacy manifest and app icon are valid; the signing script and secrets handling are sound.

## Sources for C2

- [Apple — Upcoming Requirements](https://developer.apple.com/news/upcoming-requirements/)
- [9to5Mac — Apple to update minimum SDK requirements](https://9to5mac.com/2026/02/03/apple-to-update-minimum-sdk-requirements-for-all-app-store-submissions/)
- [GitHub — macOS 15 runner images announcement](https://github.blog/changelog/2025-04-10-github-actions-macos-15-and-windows-2025-images-are-now-generally-available)
