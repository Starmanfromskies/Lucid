# Lucid project map (project name driftcall)

This directory is the complete, independent Driftcall Git checkout. Opening the folder containing this file gives a chat the Windows client, server, media assets, tests and packaging tools. The desktop shortcut launches the installed client. It runs separately from the source here.

## Every release ships Windows and Linux (owner's decision, January 1, 2027)

The hold on Linux releases is over. From now on every version goes out for Windows and Linux together, with the same number. The last published Linux version is 1.0.50 until the next release is out. Before that first release read [ops/LINUX-PENDING.md](ops/LINUX-PENDING.md). Its notes have to cover everything since 1.0.50.

1. Raise the version, write `release/notes-<version>.md` and the patch notes, run the tests, commit.
2. Build both at the same time: `npm.cmd run release:windows` here and `bash ops/build-linux.sh` for Linux. Go on only if both end without an error.
3. `npm.cmd run sign:linux`, then `node ops/verify-linux-update.cjs --local`.
4. Push `main` and the tag `v<version>`. Check that the tag is on GitHub.
5. `npm.cmd run ship:windows`.
6. Attach the four Linux files to the same GitHub release, then publish the Linux feed: `gh release upload v<version> release/Lucid-<version>-linux-*` and `npm.cmd run publish:linux -- --core`.
7. `node ops/verify-update.cjs` and `node ops/verify-linux-update.cjs`.

Write new Linux-only differences and what a person still has to check into LINUX-PENDING.md.

## Linux builds: always on the owner's Linux PC, as fast as possible (owner's decision, January 1, 2027)

Run these from Git Bash in this checkout:

- **While editing:** `bash ops/build-linux.sh --quick`. It sends the files as they are, also uncommitted ones, and starts the app on a virtual display. About 15 seconds. It runs no unit tests and makes no packages, so never publish from it.
- **For a release:** `bash ops/build-linux.sh [tag or commit]`. All tests, both packages and every start check, 50 to 75 seconds with the copy into `release/`. Exit code 3 means that a start check failed: do not publish.

Rules for that PC:

- It keeps the source, `node_modules`, Node.js and Electron in `~/lucid-build`. **Reuse them for every build. Never clone, fetch or pull from GitHub there**, and do not delete that folder. npm runs again only when `package-lock.json` has changed.
- Somebody works there. Keep the low priority and the memory limit of the script, open windows only on the virtual display, use no root, and change nothing outside `~/lucid-build`.
- The SSH name is private. It is in the local Git setting `lucid.linuxHost` and never in this public repository.
- Keep it fast. Independent steps run side by side and each one reports its time. Nothing that a release needs may be skipped or taken from an earlier build.

## Portal Update: how the Windows part of a version is published (owner's decision, December 28, 2026)

The owner calls this method **Portal Update** (Persian: «آپدیت پورتال»). Use it for every Windows release of Lucid, without asking first. Only the small update leaves this PC, and the core and GitHub build the full installer themselves.

1. Raise the version, write `release/notes-<version>.md` and the patch notes, run the tests.
2. `npm.cmd run release:windows`
3. Commit, push `main`, push the tag `v<version>`. Check that the tag is on GitHub before the next step.
4. `npm.cmd run ship:windows`, then `node ops/verify-update.cjs`.

The Linux part of the same version follows the order at the top of this file.

Never upload the full installer by hand. Details are in [Release a Windows version](ops/README.md#release-a-windows-version). A Portal Update is a new app version. **Lucid Portal** below is something else: live content that needs no version at all, and it still comes first whenever it can deliver the change.

## Starting points

- [README](README.md) covers the English interface, features and Windows build. [package.json](package.json) defines the client version, scripts and installer contents. `git status -sb`, `git log -1 --oneline` and `git describe --tags --abbrev=0` show the current checkout and latest reachable release tag.
- [API](server/API.md) describes the client/server contract. [Operations](ops/README.md) covers deployment and recovery. [Release validation](ops/VALIDATION.md) records measured results and remaining hardware checks.
- [GitHub](https://github.com/Starmanfromskies/Lucid) holds source and history. [Releases](https://github.com/Starmanfromskies/Lucid/releases) contains downloadable installers. The in-app updater reads a separate signed manifest from the application host.

## Source map

| Area | Entry points |
| --- | --- |
| Sign-in, title bar and navigation | [src/main.tsx](src/main.tsx), [src/SignIn.tsx](src/SignIn.tsx) (accounts are made on the website), [src/Workspace.tsx](src/Workspace.tsx), [src/app.css](src/app.css) |
| Launch animation and initial readiness | [desktop/launch.cjs](desktop/launch.cjs), [src/Launch.tsx](src/Launch.tsx), [src/launch.css](src/launch.css), [src/launchPhrases.ts](src/launchPhrases.ts), [tests/launch.test.mjs](tests/launch.test.mjs) |
| Settings and local state | [src/Settings.tsx](src/Settings.tsx), [src/VoiceSettings.tsx](src/VoiceSettings.tsx), [src/preferences.ts](src/preferences.ts), [src/callState.ts](src/callState.ts), [src/updates.ts](src/updates.ts), [desktop/settings.cjs](desktop/settings.cjs) |
| State and network protocol | [src/model.ts](src/model.ts), [src/api.ts](src/api.ts), [server/index.mjs](server/index.mjs), [server/store.mjs](server/store.mjs) |
| Server and channel quality | [src/ServerSettings.tsx](src/ServerSettings.tsx), [src/ChannelSettings.tsx](src/ChannelSettings.tsx), [src/StreamQualityFields.tsx](src/StreamQualityFields.tsx), [server/customization.mjs](server/customization.mjs) |
| Voice, video and screen sharing | [src/Voice.tsx](src/Voice.tsx), [src/streamQuality.ts](src/streamQuality.ts), [src/microphone.ts](src/microphone.ts), [src/voicePing.ts](src/voicePing.ts), [src/DeviceTests.tsx](src/DeviceTests.tsx), [server/livekit.mjs](server/livekit.mjs) |
| Call and conversation places, voice profile cards | [src/PaneHome.tsx](src/PaneHome.tsx), `Tile` in [src/Voice.tsx](src/Voice.tsx), [src/voice.css](src/voice.css), [src/dock.css](src/dock.css), [tests/ui/panes.mjs](tests/ui/panes.mjs) |
| Camera and sounds | [src/cameraBackground.ts](src/cameraBackground.ts), [public/camera](public/camera), [src/Soundboard.tsx](src/Soundboard.tsx) |
| Local event sounds | [src/cues.ts](src/cues.ts), [src/sounds.ts](src/sounds.ts), [tests/cues.test.mjs](tests/cues.test.mjs), [tests/ui/sounds.ts](tests/ui/sounds.ts) |
| Profiles, frames and member menus | [src/Profile.tsx](src/Profile.tsx), [src/ProfileGallery.tsx](src/ProfileGallery.tsx), [src/ProfileArt.tsx](src/ProfileArt.tsx), [cosmetics](src/cosmetics), [picture cache](src/pictures.ts), [src/AvatarFrame.tsx](src/AvatarFrame.tsx), [src/MemberMenu.tsx](src/MemberMenu.tsx), [src/Appearance.tsx](src/Appearance.tsx) |
| Endless animations and looping clips | [src/motionClock.ts](src/motionClock.ts) (one clock of 30 steps a second for every endless CSS animation, CSS decides what may run), [src/cosmetics/MovingDrawing.tsx](src/cosmetics/MovingDrawing.tsx) (animated SVG files, never in an `<img>`), [src/loopingVideo.ts](src/loopingVideo.ts) (`ref={playInView}` in place of `autoPlay`), [tests/ui/motion.mjs](tests/ui/motion.mjs) |
| Messages and expressions | [src/Chat.tsx](src/Chat.tsx), [src/chat.css](src/chat.css), [src/useMessageHistory.ts](src/useMessageHistory.ts), [src/transfers.ts](src/transfers.ts), [src/Expressions.tsx](src/Expressions.tsx), [src/expressions](src/expressions) |
| End-to-end encryption | [src/secure](src/secure) (keys, conversations, messages), [src/callKeys.ts](src/callKeys.ts) and [src/callEncryption.ts](src/callEncryption.ts) (calls), [src/Encryption.tsx](src/Encryption.tsx), [server/encryption.mts](server/encryption.mts), [protocol](server/API.md#end-to-end-encryption-1056), [tests/encryption.test.mjs](tests/encryption.test.mjs), [tests/callKeys.test.mjs](tests/callKeys.test.mjs), [tests/ui/encryption.mjs](tests/ui/encryption.mjs), [tests/ui/callMedia.mjs](tests/ui/callMedia.mjs) |
| Photos and GIFs in the chat | [src/Attachment.tsx](src/Attachment.tsx), [src/attachments.ts](src/attachments.ts), [src/MediaViewer.tsx](src/MediaViewer.tsx), [src/gifMedia.ts](src/gifMedia.ts), [src/mediaCache.ts](src/mediaCache.ts), [tests/ui/chat.mjs](tests/ui/chat.mjs) |
| Tenor GIFs | [src/Tenor.tsx](src/Tenor.tsx), [src/tenorCache.ts](src/tenorCache.ts), [desktop/tenor.cjs](desktop/tenor.cjs), [desktop/tenor-media.cjs](desktop/tenor-media.cjs), [tests/tenor.test.mjs](tests/tenor.test.mjs), [tests/ui/gifs.mjs](tests/ui/gifs.mjs) |
| Electron, tray and capture sources | [desktop/main.cjs](desktop/main.cjs), [desktop/tray.cjs](desktop/tray.cjs), [desktop/preload.cjs](desktop/preload.cjs), [src/env.d.ts](src/env.d.ts) |
| Status Line, dock motion and entrance sounds | [src/StatusLine.tsx](src/StatusLine.tsx), [src/status-line.css](src/status-line.css), [src/Slot.tsx](src/Slot.tsx), [src/dock.css](src/dock.css), [src/entrances.ts](src/entrances.ts), [tests/entrances.test.mjs](tests/entrances.test.mjs), [tests/ui/motion.mjs](tests/ui/motion.mjs) |
| Color themes | [src/themes.ts](src/themes.ts), [src/Appearance.tsx](src/Appearance.tsx), [src/appearance.css](src/appearance.css), [tests/themes.test.mjs](tests/themes.test.mjs), [tests/ui/themes.mjs](tests/ui/themes.mjs) |
| Clearwave and speaking indicators | [src/Clearwave.tsx](src/Clearwave.tsx), [src/wave.ts](src/wave.ts), [src/Appearance.tsx](src/Appearance.tsx), [tests/tray.test.mjs](tests/tray.test.mjs) |
| Owner panel and call routing | [admin](admin/package.json), [APP control](admin/ui/AppControl.tsx), [owner commands](server/admin.mjs), [feature registry](server/features.mjs), [entitlements](server/entitlements.mts), [role badges](src/RoleBadge.tsx), [feature gates](src/FeatureGate.tsx), [routing](server/fleet.mjs), [media gateway](server/node.mjs), [node discovery](desktop/network.cjs), [operations](ops/README.md#lucid-admin-and-call-servers) |
| Subscriptions, activation codes and call limits | [subscriptions](server/subscriptions.mts), [call guard](server/callGuard.mts), [still pictures](server/pictures.mts), [subscription card](src/Subscription.tsx), [Admin screens](admin/ui/Subscriptions.tsx), [API](server/API.md#subscriptions-activation-codes-and-call-limits-1050), [tests](server/subscriptions.test.mjs) |
| Server add-ons, Music bot and Spotify | [add-ons](server/addons.mts), [settings section](src/Addons.tsx), [call panel](src/RoomMusic.tsx), [playback](src/musicEngine.ts), [timing](src/roomPlayer.ts), [core clock](src/serverClock.ts), [Spotify client](desktop/spotify-client.cjs), [page side](src/spotify.ts), [owner setup](src/SpotifySetup.tsx), [live song](src/SongLine.tsx), [API](server/API.md#server-add-ons-music-bot-and-spotify-1052), [server tests](server/addons.test.mjs), [timing tests](tests/roomPlayer.test.mjs), [Spotify tests](tests/spotify.test.mjs), [UI test](tests/ui/addons.mjs) |
| Lucid Portal (live zero-update content) | [src/portal.ts](src/portal.ts), [src/portalModel.ts](src/portalModel.ts), [src/cosmetics/portalRenderers.tsx](src/cosmetics/portalRenderers.tsx), [src/cosmetics/portal.css](src/cosmetics/portal.css), [src/launchPhrases.ts](src/launchPhrases.ts), [tests/portal.test.mjs](tests/portal.test.mjs) |
| Installer and in-app updates | [desktop/update.cjs](desktop/update.cjs), [build/installer.nsh](build/installer.nsh), [ops/delta.cjs](ops/delta.cjs), [ops/bases.cjs](ops/bases.cjs), [ops/Update.cs](ops/Update.cs), [ops/receive-release.cjs](ops/receive-release.cjs), [ops/ship.cjs](ops/ship.cjs), [ops/assemble.cjs](ops/assemble.cjs), [ops/install-check.cjs](ops/install-check.cjs), [ops/release.cjs](ops/release.cjs), [ops/publish.cjs](ops/publish.cjs), [ops/verify-update.cjs](ops/verify-update.cjs) |
| Website lucidapp.ir | [page](ops/lucidapp-site/index.html), [script](ops/lucidapp-site/assets/site.js), [server](ops/lucidapp-site/serve.mjs), [site test](tests/site.test.mjs), [operations](ops/README.md#website) |

## Mandatory Lucid Portal-First Delivery Rule

Lucid includes **Lucid Portal** (`GET /portal/manifest` & `/portal/asset/<id>` on Core, live WebSocket `portal` push events, and the **Lucid Admin Portal tab** / `/api/admin` `portal*` operations) so content, cosmetics, and UX polish reach every user **instantly with zero binary update** and an automatic **`NEW` badge** (`isNew: true`).

### Portal-managed content areas

1. **Launch phrases, ordering & weights** (`launch.mode`: `'random'` weighted shuffle or `'sequential'` order, `launch.intervalMs`, and `launch.phrases`) — synced pre-login and cached in `localStorage['lucid:portal']`.
2. **Avatar frames** (`frames`) — animated SVG templates (`orbit-ring`, `prism-halo`, `pulse-crown`, `cyber-hex`, `ember-sparks`, `starlight`, `neon-double`, `crystal-shards`, `flame-aura`, `aurora-wave`) or uploaded transparent PNG/GIF/WebP overlays.
3. **Animated banner scenes** (`scenes`) — animated SVG templates (`aurora-ribbons`, `cyber-grid`, `starfield-warp`, `neon-horizon`, `ember-drift`, `ocean-waves`, `prism-mesh`, `floating-orbs`) or uploaded artwork.
4. **Animated display name styles** (`nameStyles`) — single-text-node CSS variable presets (`flow`, `shimmer`, `pulse`, `rainbow`, `neon-flicker`, `wave-glow`, `glitch-tint`, `static`) preserving Persian/Arabic ligatures.
5. **Banner/profile effects** (`effects`) — SVG particle overlays (`sparks`, `snow`, `petals`, `rain`, `orbs`, `stars`, `scanlines`, `embers`, `bubbles`) or uploaded transparent overlays.
6. **Profile & App color themes** (`profileThemes`, `appThemes`) — appended dynamically without reindexing built-in palettes.
7. **Patch notes & live announcements** (`patchNotes`, `announcements`) — prepended into Settings → About Patch notes and displayed as dismissible Workspace banners.
8. **Camera virtual backgrounds** (`cameraBackgrounds`) — curated 1-click backgrounds fetched through Blob object URLs.
9. **Stickers, GIFs & animated emojis** (`expressions`) — merged into the chat expression picker and sent via standard attachments.
10. **Recognized game titles** (`games`) — merged dynamically into `trackGames` alongside built-in and user custom games on Windows and Linux.

### Explicit directive for all future agents and chats

> **Whenever a requested change can be delivered through Lucid Portal, DO NOT rebuild or release new desktop client binaries — publish or update the content via Lucid Portal (Admin Portal tab or `/api/admin` `portal*` ops) with `isNew: true` so every client updates live with a `NEW` badge and zero binary update.**
>
> Only bump the app version and release new desktop binaries when changing client code, native Electron features, security/network transport, or adding new Portal renderer templates/capabilities.

## Mandatory Lucid Admin Synchronization (APP Feature Registry)

Every coding agent and developer adding, renaming, or changing **any** user-facing, paid, or configurable feature in Lucid (desktop, web, or server) **MUST** keep it synchronized with **Lucid Admin's APP section** (`admin/ui/AppControl.tsx`):

1. **Register the feature in the single source of truth**: Add its canonical key, group, label, description, and default state for normal `User` accounts in [server/features.mjs](server/features.mjs) and update its TypeScript union in [server/features.d.mts](server/features.d.mts). Do not hardcode ad-hoc `if (user.vip)` feature checks.
2. **Enforce server-side**: Guard every new server action, upload, WebSocket frame, or option with `entitlements.enforce(userId, '<feature.key>')` or `entitlements.allowed(userId, '<feature.key>')` in [server/entitlements.mts](server/entitlements.mts), [server/store.mjs](server/store.mjs), [server/customization.mjs](server/customization.mjs), or [server/index.mjs](server/index.mjs).
3. **Gate client UI for all 4 states**: Use `useFeature('<feature.key>')`, `<FeatureGuard>`, `<FeatureNotice>`, and `optionLabel` from [src/FeatureGate.tsx](src/FeatureGate.tsx) so the feature honors every Lucid Admin state:
   - `enabled`: visible and fully usable.
   - `locked`: visible with a lock icon (`LockKeyhole`) and blocked from use.
   - `disabled`: shows `"This feature is currently unavailable."` and blocks use.
   - `hidden`: completely omitted from the UI.
   Also clamp saved local preferences at runtime so previously cached values cannot bypass a newly revoked feature.
4. **Keep Lucid Admin packaging and upgrades synchronized**:
   - Lucid Admin's APP tab reads `FEATURES`, `FEATURE_GROUPS`, `BADGE_STYLES` (20 animated role badges), and `DEFAULT_ROLES` (`Founder`, `Co-Founder`, `VIP`, `Pro`, `Plus`, `Beta-Tester`, `User`) directly from [server/features.mjs](server/features.mjs).
   - If you add any new `server/*.mjs` or `server/*.mts` module, add it to `CORE_FILES` in [server/version.mjs](server/version.mjs), to `BUNDLED_CORE_FILES` in [admin/main.cjs](admin/main.cjs), to the SSH deploy list in [admin/remote.cjs](admin/remote.cjs) and to [admin/verify-build.cjs](admin/verify-build.cjs) so **Upgrade core** and packaged Lucid Admin builds stay complete.
   - Always run `npm.cmd --prefix admin run typecheck`, `npm.cmd --prefix admin test`, `npm.cmd --prefix admin run test:ui`, and `node admin/verify-build.cjs` (after building Admin) so missing runtime dependencies (such as `ssh2` transitive deps `asn1`, `bcrypt-pbkdf`, `safer-buffer`, `tweetnacl`) can never prevent `Lucid Admin.exe` from opening.
5. **Verify sync via tests**: Run `npm.cmd test` (includes [tests/features.test.mjs](tests/features.test.mjs) and [server/api.test.mjs](server/api.test.mjs)) and `npm.cmd run test:ui` before considering any feature complete.

## Language policy

- New server modules: TypeScript (`.mts`), erasable syntax only (no `enum`). Node 24 runs them without a build. Add each one to the deploy lists named above and give it tests. `npm.cmd run typecheck` covers them through [server/tsconfig.json](server/tsconfig.json).
- `node --check` accepts broken `.mts` files. The upgrade scripts check them with `stripTypeScriptTypes` instead.
- Existing `.mjs` modules: small fixes stay in place. Convert on a major change, in a separate commit with no behavior change.
- Client UI: TypeScript/React. Electron shell: CommonJS. Relay: Go.
- Rust: only for a native module with a measured performance need and the owner's approval.
- Paid features: decided and enforced on the server, in any language. A lock in the client is a courtesy to the member, never the protection.
- Never rewrite a working part only to change its language.

## Working from this folder

### Standing release preference

For completed client changes, the owner authorizes publishing the next tested version to GitHub Releases and the signed in-app update channel by default. Do not ask the owner to choose the release destination again. Unless the owner gives different instructions, increment the patch version, validate and build on Windows and on the Linux PC, push the reviewed changes and version tag, publish the GitHub assets and the signed host updates for both systems, and verify the downloads as described in [operations](ops/README.md#desktop-updates). Leave installation and restart on the owner's PC to the owner. If a server login is needed, let the owner enter credentials directly in the SSH prompt. Never request credentials in chat.

On Windows x64 the toolchain is Node.js 24, npm and Git for Windows. The root lockfile includes the dependencies used by the local server tests. The production server has its own [package lock](server/package-lock.json).

| Command in PowerShell | Effect |
| --- | --- |
| `npm.cmd ci` | Installs dependencies from the lockfile on a fresh checkout. |
| `npm.cmd run typecheck` | Checks the TypeScript client. |
| `npm.cmd test` | Runs [server integration tests](server/api.test.mjs) with a disposable local database and the [desktop tests](tests). The optional 1 GB transfer is off by default. |
| `npm.cmd run test:ui` | Runs all screen tests, three at a time. `node tests/ui/all.mjs chat encryption` runs only the named ones. Tests the local [browser fixture](tests/ui) with Playwright's headless shell and blocks external requests. [browser.mjs](tests/ui/browser.mjs) never picks the installed Chrome or Edge, because each launch counts as a failed Windows sign-in and ten lock the owner's account. Set `DRIFTCALL_SCREENSHOTS` to an existing folder for review sheets. |
| `npm.cmd run dev` | Builds the renderer and starts Electron against the configured application host. |
| `npm.cmd run build` | Produces the Windows x64 installer locally in `release/`. |
| `node ops/verify-update.cjs` | Checks the live signed manifest against the checkout version without starting the installer. |

`src/`, `desktop/`, `public/` and `build/` supply the client source and assets. Vite generates `dist/`. Packaging generates `release/`, which also holds local previews and earlier installers on the development PC. The installed application, user profiles, update signing key and live chat database have separate storage. They are unnecessary for local type checking and standard tests.

## No web version

The owner retired the Lucid web version after 1.0.48. Lucid runs on Windows and Linux only. Do not build, package or publish a web client, and do not add browser branches to `src/`. The website lucidapp.ir stays. It offers the desktop downloads and follows `main` by itself, so a pushed change to its [page or script](ops/lucidapp-site) is live within minutes. The last web code is in the tag `v1.0.49`.

## Relay routing

- Lucid 1.0.21 and Admin 1.0.2 add pre-login relay selection in [desktop/network.cjs](desktop/network.cjs), [the TLS transport](desktop/transport.cjs), [the ingress handler](server/relay.mjs) and [the restricted TURN service](server/turn/main.go). Read [rollout and tests](ops/README.md#relay-rollout) first. Preserve the core TLS pin and the new signature over the public directory. The mirror workflow writes only public host information to the separate lucid-routes branch.
- Before building Admin, run `bash admin/build-turn.sh` from the root on a Linux host with Go 1.24+ and the pinned module files. Keep the two generated Admin inputs local. Deploy the core first. Existing Admin-managed gateways need one explicit upgrade. New installations include relay support. Avoid starting simultaneous upgrades.

For every desktop version include both Linux x64 packages, their SHA256SUMS file and the matching signed Linux update JSON on GitHub. Run `npm run sign:linux` after copying the built packages into release/ on the signing workstation. Verify both signatures and digests before publishing. See [Linux updates](desktop/linux-update.cjs) and [Linux packaging](README.md#build-and-test-on-linux).

## End-to-end encryption (owner's decision, January 1, 2027)

Messages, files, voice, cameras and screen shares can be opened only on the PCs of the people in the conversation. Nobody at Lucid can read them, including the owner, and the website says so. Read the [protocol](server/API.md#end-to-end-encryption-1056) before you change any of this.

- **No way around it.** Never add a second key, a key copy on a server, a log of contents or a switch that turns encryption off, in the Portal and Lucid Admin too. For this reason encryption has no feature key in [server/features.mjs](server/features.mjs).
- **Never fall back to plain data.** When keys are missing or not trusted, sending fails with a clear message, and a track without encryption is not played.
- New content inside a message belongs into the encrypted part. Never send its text, file name or preview to the core for search, notifications or moderation.
- **The password stays on the PC.** The client sends only `proof` from [desktop/passwordKey.cjs](desktop/passwordKey.cjs), and the password itself once for an account from before 1.0.56. The second half of the derived key never goes to the core. Lucid Admin signs in the same way, so ship it with every change here.
- The recovery key never goes into logs, diagnostics, crash reports or an API call. Members need it only after a forgotten password without a PC that still opens their chats. The main process keeps it in `encryption-<user>.bin` through `safeStorage`.
- [tests/real/call.mjs](tests/real/call.mjs) runs two real clients against the real core and a real LiveKit server (`LIVEKIT_SERVER=<path>`): messages, voice, camera, screen sharing and keys after rejoining. Run it after every change to calls or keys.
- A change of the format needs a new version number in it, and old messages have to stay readable. Deploy the core before the clients.
- AV1 and repeated audio packets (RED) stay off in calls, because LiveKit cannot encrypt them.
- **Say only what is true.** The core still sees who writes to whom and when, sizes, reactions, names and profiles. Songs of the Music bot and messages from before 1.0.56 are not encrypted.

## Behavior worth preserving

- The Music bot sends no audio through LiveKit. The core announces a song and its start on its own clock, and each client plays the downloaded file at that position. Keep the timing rules in [src/roomPlayer.ts](src/roomPlayer.ts), which has no imports and is tested alone.
- Spotify forbids playing one account to several listeners, mixing its audio with other content and selling an integration. Never capture, relay or upload Spotify audio, never let it play over the Music bot, and never put `addons.spotify` behind a paid role. Only the song and its position are shared, and each person hears it from their own account after pressing the button themselves.
- Spotify tokens stay in the main process and in `spotify.bin`. Neither the page nor the core gets them. A failed refresh ends the connection only for `invalid_grant`. The Redirect URI is in [desktop/spotify-client.cjs](desktop/spotify-client.cjs) and [src/spotifyRedirect.ts](src/spotifyRedirect.ts), and changing it breaks the app registered at Spotify.
- A role comes from the permanent assignment or from a running subscription, whichever has the higher priority. Ask `entitlements` for the result and never read `user_roles` directly. The end date is checked on every read, so nothing has to run when a subscription ends. The heartbeat only announces it.
- Activation codes are stored as SHA-256 digests. The answer to `codesCreate` is the only place that shows them. Keep them out of logs and the dashboard.
- [server/callGuard.mts](server/callGuard.mts) puts the allowed sources into every voice token and follows changes during a call. For a screen share LiveKit replaces the announced picture size with the one in the video, but only in the live call: `listParticipants` and `getParticipant` return a stored copy with the announced size, so read tracks from the answer of an `updateParticipant` without values. The bitrate and the camera size are what the client announces, and the frame rate is not visible to the server. Test a change here on a real LiveKit server, because the stand-in in the tests only knows what we told it. A gateway enforces this only after its own upgrade. The size limit works from core 1.0.51. That release changed no client code, so the client stayed at 1.0.50. Give the next release 1.0.52 or later in both [package.json](package.json) and [server/package.json](server/package.json).
- A locked look is hidden when others read the profile and stays saved. It returns with the access. Clients send the whole profile, so `update()` keeps every value the member did not change.
- Lucid 1.0.22 sets a single core-only PAC proxy on startup. Change the destination of new CONNECT sockets without flushing active chat or LiveKit sessions. Scheduled probes require three consecutive misses to abandon a verified path. A failed dial can reroute before delivering any client bytes. A configured HTTPS_PROXY can carry gateway TLS after a direct handshake failure. Preserve both certificate checks and NO_PROXY.

- Linux x64 is built with `bash ops/build-linux.sh`, see the top of this file. [Linux packaging and validation](README.md#linux-x64) covers the AppImage, Debian package, SHA-256 file and Xvfb tests. Publish these to the same GitHub release as Windows. Keep Linux out of the signed Windows executable feed. `desktop/linux.cjs` handles GitHub checks, XDG startup and keyring selection. `desktop/linux-games.cjs` reads same-user executable links and Steam manifests. Keep the Linux desktop entry and WM_CLASS lowercase `lucid`.

- Version 1.0.18 uses server/index.mjs and server/store.mjs for last seen, transient game presence and voice actions. Deploy both before publishing the desktop update. desktop/games.cjs matches Windows games locally. Never forward process paths or window titles. src/activity.tsx holds the per-account local history and privacy switch.
- src/ChannelMenu.tsx owns channel actions and the per-account mix. Use Web Audio gain for playback above unity and leave LiveKit attached media elements muted to avoid duplicate audio.
- Version 1.0.19 keeps src/audioEngine.ts on the outgoing microphone and its local preview only. Listening EQ in src/enhance.ts runs on remote microphones and the separate local playback preview. Both use a 48 kHz context. src/micMonitor.ts disables echo cancellation and auto gain for the monitor only. Chromium can resolve applyConstraints without changing suppression. Check getSettings and reacquire across System mode changes. DeepFilterNet 3 uses a local worker and a worklet linked by a MessagePort. After building, run node_modules/electron/dist/electron.exe tests/audio-smoke.cjs --packaged and inspect release/audio-smoke.json. Test System suppression separately with the virtual Chromium input in npm run test:ui.
- Keep the installed Windows app ID separate from development. If Task Manager groups Lucid as Electron, compare Get-StartApps and the Start menu shortcut IDs. desktop/identity.cjs reassigns only a stale development link with the matching legacy ID and project path.

- The website opens `lucid://signin?code=…` after a sign-up ([desktop/sign-in-link.cjs](desktop/sign-in-link.cjs), [src/SignIn.tsx](src/SignIn.tsx)). The code works once. Keep the question with the account name before the sign-in, because any web page can open such a link, and never log the link.
- The saved session goes through [desktop/session-store.cjs](desktop/session-store.cjs) only. After an automatic login the GNOME keyring stays locked for minutes or hours, and one synchronous `safeStorage` call then freezes every window, the tray and the launch watchdog. Use the asynchronous calls with `gnome_libsecret`, never await the keyring without a limit during startup or sign-in, and keep KWallet and Windows on the synchronous calls that read their existing sessions. `init()` reports `locked` and `savedSession()` waits. [tests/keyring-smoke.sh](tests/keyring-smoke.sh) checks this with a real locked keyring on Linux.

- Lucid 1.0.8 keeps the Driftcall package name, Windows AppUserModelID, profile, updater cache and host filenames. These identifiers preserve upgrades. The installed executable is Lucid.exe. The tray follows the local LiveKit speaker only. Member rows follow the current call's active speakers.

- Deploy the [1.0.7 server modules](ops/README.md#upgrade-to-107) before the clients. Preserve the SQLite ID counters across upgrades. Cached drafts, mutes and voice tokens refer to channel IDs. [Database backups](ops/backup.mjs) exclude the separate attachments folder.
- App themes are saved by ID from Lucid 1.0.47. Keep the IDs in [src/themes.ts](src/themes.ts) stable, never reuse one, and keep `retiredThemes` for the numbers saved by earlier versions. In style sheets use the `--sf-0` to `--sf-6` surfaces and `var(--green)` instead of a fixed gray or lime. `node tests/ui/themes.mjs` paints every theme on every main screen and names each part that does not follow it.
- Keep saved cosmetic IDs and palette indexes stable. Uploaded banners take priority over scenes. A blocked DM retains readable history. The server enforces the block.
- The voice bitrate follows the active call's server. A missing channel rate or stored zero selects the server default. Dedicated channel overrides stay separate. Screen-share defaults are captured when the picker opens. Device choices and system audio stay local.
- Both loading and main windows use desktop/identity.cjs. Keep resources/lucid.ico outside ASAR and preserve the installed app ID. The release step checks the packed icon and every executable icon image against build/icon.ico.
- Electron throttles background work outside calls. Keep the hidden window motion signal independent of document visibility during calls. Chat row cosmetics animate on hover or keyboard focus.
- Manual microphone mute and speaker deafen live in Workspace for the signed-in session and carry into subsequent calls. Keep manual mute distinct from temporary push-to-talk inactivity. Tray menu status uses the chat socket and call connection. Rasterize the tray wave for the primary display scale and refresh after DPI changes.
- The tray keeps calls and streams running when the window closes. Installing an update restarts the client.
- Lucid 1.0.16 uses a temporary transparent frameless loading window with a restricted splash preload. The main window remains hidden until the centered CSS expansion ends. Check the actual alpha channel outside the 420 by 310 card, not only native region bounds. Since 1.0.60 `setShape` limits that window to the card, because Windows gives a transparent window every click inside its bounds. The card sizes are in `cards` in desktop/launch.cjs and in src/launch.css, and they must match. After ten seconds of loading the card offers Support ([src/LaunchSupport.tsx](src/LaunchSupport.tsx)), whose files all ship with the app. Open support details hold the launch until they are closed. Run `electron tests/launch-smoke.cjs` after a change, and look at the states with `node tests/launch-lab/serve.mjs`. Count five seconds from the first committed sign-in screen, workspace without a channel, initial message history or recoverable error. Hidden login and tray restore skip the intro. Keep the renderer mounted across expansion.
- The call and the conversation always keep their places. A closed one shows [src/PaneHome.tsx](src/PaneHome.tsx) with suggestions, and the other one must not move or grow. Friends is the exception by the owner's decision (January 1, 2027): [src/Friends.tsx](src/Friends.tsx) fills the place alone, and a conversation or call opens on its right. The conversation is never narrower than 354 px, so every button of the message box fits in the smallest window.
- An entrance sound belongs to a voice entry only. The server announces it from the WebSocket `voice` event, never when a member comes online or joins a server, and stays silent when the same member returns to the same room within 20 seconds. The `entrance` event always carries `channelId`. The client ignores one without it, because servers before 1.0.47 send those for members who come online.
- The Status Line, the dock and the strips above the conversation share `--sl-time` and `--sl-ease` from [src/status-line.css](src/status-line.css). Change a state through these properties and wrap parts that appear or leave in [src/Slot.tsx](src/Slot.tsx), with spacing as a margin on the content. `node tests/ui/motion.mjs` measures each frame and fails on a jump or on unequal durations.
- Local event sounds use Web Audio on the saved output. LiveKit membership and screen publications drive voice cues. DM presence drives incoming calls. Keep these cues separate from shared soundboard clips, manual mute separate from push-to-talk edges, and native Windows notification audio silent.
- Publishing sends the small update only, see [Release a Windows version](ops/README.md#release-a-windows-version). Use `npm.cmd run ship:windows` and never upload the full installer by hand. The update host and GitHub build it from the previous one, and members on any version since 1.0.6 update with a small download. Do not reuse a version number with different bytes, and keep `store-asar` and `asarUnpack` in package.json. GitHub uses the full setup. The signed in-app payload in `release/updates/` may have the same filename but different bytes.
- Tenor has no window. [desktop/tenor.cjs](desktop/tenor.cjs) requests its pages and media from a separate Electron session that reaches only Tenor's hosts, and [desktop/tenor-media.cjs](desktop/tenor-media.cjs) reads the `store-cache` JSON in the page, with the page markup as a fallback. If the picker finds nothing, compare a saved page with that parser first. Never use the API key embedded in the site. A click uploads the chosen GIF as a chat attachment. MP4s keep the `gif-` prefix, because every version of Lucid recognizes a looping GIF by it. The local library works independently.
- [src/mediaCache.ts](src/mediaCache.ts) keeps profile pictures, chat attachments and Tenor media in one IndexedDB each. Attachments use the message ID as the key, leave with a deleted message and are cleared on sign-out. Keep `clearAttachments` in every path that ends a session.
- The conversation has `overflow-anchor: none`. [src/useMessageHistory.ts](src/useMessageHistory.ts) follows the newest message or holds the one being read while media changes size. Only scrolling up may leave the end. Content that grows must not.
- Lucid Admin has its own NSIS identity, signed differential feed and installer cache. Preserve release/admin block maps. Prefer [the restricted Windows publisher](ops/README.md#restricted-publisher-on-windows) on enrolled PCs. Use `npm.cmd run publish:admin` for the built Admin feed. The first community owner signs in through adminLogin. Keep media node secrets private in SQLite and its backups. The public route directory carries certificates and hostnames only. Media gateways have no chat database. [Node setup](admin/prepare-node.sh) and [port selection](admin/ports.py) belong to the standalone admin installer. The core installer has a separate layout. Keep the optional HTTPS URI in the node certificate intact. Lucid 1.0.11 reads it in desktop/network.cjs for media, latency and downloads. Legacy certificates default to port 443. The selected update origin is independent of the authoritative chat host.
- The Linux chat service handles HTTPS, WebSockets and SQLite. A separate LiveKit service carries media. The Windows build uses the public host certificate and verification key in `desktop/`. Server configuration and release signing are described in [operations](ops/README.md) and the [build notes](README.md#build-and-operate).

## Lucid Diagnostic, Multi-GPU Encoding & Iran Network Policy

- **Lucid Diagnostic naming & 3-way attribution:** Always refer to the diagnostic subsystem as **Lucid Diagnostic** (`app.diagnostics` feature key stays unchanged for compatibility). Every finding carries a `category` (`app`, `network`, or `hardware`) and every report carries an `attribution` (`healthy`, `app`, `network`, `hardware`, or `mixed`). Keep UI filters and badges synchronized in [src/Settings.tsx](src/Settings.tsx) and [admin/ui/app.tsx](admin/ui/app.tsx).
- **Startup self-healing watchdog & crash/freeze telemetry:** [desktop/launch-health.cjs](desktop/launch-health.cjs) persists a lightweight `launch-health.json` sentinel (no secrets) across launches so unclean launcher exits, 20-second startup stalls, `render-process-gone`, `unresponsive`, `did-fail-load`, `child-process-gone` (GPU crashes), and `ErrorBoundary` / uncaught renderer errors are automatically captured and uploaded to **Lucid Diagnostic** (`app.launch_stall`, `app.launch_abandoned`, `app.renderer_crash`, `app.gpu_process_crash`, `app.unresponsive`, `app.render_error`, `app.load_failed`) as soon as the user is authenticated — even outside voice calls. Keep `useLaunchReady` in [src/Workspace.tsx](src/Workspace.tsx) synchronized with every layout state (including `chatOpen === false`).
- **Iran ISP / viewer network policy (read carefully):** Many Lucid users connect from Iran with strict ISP throttling, UDP shaping, high RTT, packet loss, and weak viewer downlinks.
  - Keep network telemetry (`transport.*`, `viewer.*`, `stream.bwe_bottleneck`, `stream.pli_storm`, `stream.sfu_paused`) **accurate and clearly labeled `Network / ISP`**.
  - **Do NOT treat pure `network` findings as Lucid app bugs or crashes.** Prioritize fixing `app` issues first (`stream.recovery_trapped`, `stream.keyframe_burst`, `stream.adaptation_thrashing`, `stream.software_encoder` when `gpu.videoEncode === 'enabled'`, `stream.capture_mismatch`, `call.instability` with errors).
  - Preserve `network` telemetry specifically so future **low-bandwidth stream optimizer** work can tune adaptive bitrates, start rates, and viewer recovery for users on weak Iranian connections.
- **Multi-GPU hardware encoding (AMD, NVIDIA, Intel):**
  - [desktop/main.cjs](desktop/main.cjs) enables `AcceleratedVideoEncoder,PlatformH264CbpEncoding,MediaFoundationH264CbpEncoding` on Windows and `AcceleratedVideoEncoder,VaapiVideoEncoder,VaapiVideoDecoder,VaapiOnNvidiaGPUs,VaapiIgnoreDriverChecks,PlatformH264CbpEncoding` on Linux.
  - [src/streamQuality.ts](src/streamQuality.ts) `chooseScreenCodec` probes `H.264`, `VP9`, and `AV1` in parallel via `MediaCapabilities.encodingInfo` in [src/Voice.tsx](src/Voice.tsx) and prefers HW H.264 → HW VP9 → VP9 SW fallback (`>=1080p`, avoiding CPU OpenH264 collapse) → H.264/VP8.
  - `window.drift.gpuInfo()` reports detected GPU vendor/model/driver and Chromium `video_encode`/`video_decode` status to Lucid Diagnostic (`env.gpu`). Keep [desktop/main.cjs](desktop/main.cjs), [desktop/preload.cjs](desktop/preload.cjs) and [src/env.d.ts](src/env.d.ts) in sync.
- **Restricted read-only SSH diagnostic CLI:** Never request root SSH passwords in chat. Use `node ops/diag-fetch.cjs setup` to generate `release/register-diag-reader.sh` (DPAPI-protected key under `%LOCALAPPDATA%\LucidDiagnosticReader`, exact SSH host fingerprint from `%APPDATA%\Lucid Admin\ssh-hosts.json`, forced read-only command `/opt/driftcall/read-diagnostics.mjs`). Once the owner registers it once, future chats can inspect live server reports via `node ops/diag-fetch.cjs list [--category app|network|hardware]`, `summary`, and `get <id>`.
