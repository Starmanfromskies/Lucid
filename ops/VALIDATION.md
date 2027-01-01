# Lucid 1.0.57: Portal frames on the motion clock (December 29, 2026)

Client only. The core stays at 1.0.52. Released for Windows only.

The installed 1.0.56 knew that another program was in front and its Status Line rested, but it still took 17 to 21% of one core in the renderer and 31 to 36% in the graphics process. Minimized it took 0.7% and 0%. Pictures of the window showed what still moved: one GIF and the frame of the owner, twice.

All ten Portal frames are SVG files with CSS animations inside, shown by an `<img>`. Chromium redraws such a picture at its own pace. Neither the motion clock nor `animation-play-state` reaches it. [MovingDrawing.tsx](../src/cosmetics/MovingDrawing.tsx) now draws the same file on a canvas, at the rate of the clock and only while the styles let it run.

Percent of one core, renderer and graphics process, with the real frames on a 300 Hz display:

| Case | 1.0.56 | 1.0.57 |
| --- | --- | --- |
| One frame in two places, focused | 13 + 29 | 10 + 8 |
| One frame in two places, another program in front | 10 + 23 | 0.1 + 0 |
| Chat with 16 frames on screen, focused | 36 + 119 | 29 + 18 |
| The same chat, another program in front | 30 + 108 | 1.3 + 0.1 |

- The same chat without any moving frame takes 7 + 6. Canvases on the graphics card cost three times as much there as canvases in plain memory, so the drawings use `willReadFrequently`.
- The first version drew a picture that never moved: Chromium moves an SVG picture on only while the page shows it. The new check in [motion.mjs](../tests/ui/motion.mjs) found that before the release. One invisible pixel of each file now stays in the page while somebody draws it. The table was measured again with 22 different drawings a second, and one drawing at rest.
- With the animations of the files held at one moment, old and new pictures show the same shapes, colors and glow. A small frame moved by about half a pixel and is now centered on the face.
- Portal frames in chat rows keep moving without the pointer, as before. The built-in frames rest there.
- Installed on the owner's PC, same window, same chat and same GIF on screen, another program in front: 17 + 31 with 1.0.56 and 1.4 + 7 with 1.0.57. The dock with the frame did not change in 12 pictures. Minimized: 0.2 + 0. Not measured there: Lucid in front, and a call.
- An animated GIF or WebP as a profile picture still moves in the background. It took about 5 + 6 in the same test. No style can pause it either.

# Lucid 1.0.56: the real focus of the window (December 29, 2026)

Client only. The core stays at 1.0.52. Released for Windows only.

The installed 1.0.55 still took 18 to 25% of one core in the renderer and 31 to 59% in the graphics process with another program in front. Its Status Line kept pulsing. Windows had refused the foreground to the restarted program, so the window was active for its own thread only: `GetActiveWindow` was Lucid and `GetForegroundWindow` was not. `win.isFocused()` and `document.hasFocus()` both answer yes in that state, and no blur follows. It lasts until the first click.

- Decorations kept moving, and a new message in the open channel made no sound and no notification.
- [focus.cjs](../desktop/focus.cjs) reads the difference from the window messages: Windows asks for an active title bar only when the window is really in front.
- [focus-smoke.cjs](../tests/focus-smoke.cjs) compares it with `GetForegroundWindow`. On a separate Windows desktop, where no window can be in front, Electron said focused and the module did not. The [install check](../.github/workflows/windows-install.yml) runs it with real clicks.
- That check found a mistake before the release: a click on a refused window sends no new activation, only an active title bar. The first version would have rested for good. A title that stays active for 1.5 seconds now counts. The blinking taskbar button changes it about twice a second, seven times, and ends inactive.
- Installed 1.0.55, minimized: 2% in the renderer and 0% in the graphics process.

# Lucid 1.0.55: lighter animations and GIFs (December 29, 2026)

Client only. The core stays at 1.0.52. Released for Windows only.

Members reported that the PC gets slow while Lucid is open. Two causes were measured on a 300 Hz display with an RX 6700 XT:

- Chromium redraws endless CSS animations at the refresh rate of the display. [motionClock.ts](../src/motionClock.ts) now holds them paused and moves all of them together 30 times a second, and those with a cycle under a second 60 times. CSS still decides what may run.
- Every GIF clip that was loaded once kept playing, also off screen, minimized and in the tray. The window never counts as hidden for Chromium, because calls need that. [loopingVideo.ts](../src/loopingVideo.ts) plays a clip only while it is on screen.

Processor time in percent of one core, renderer plus graphics process, measured with the pages of the UI tests in an Electron window on a second virtual desktop. The minimized row was measured before that, with a window on the main desktop:

| | 1.0.54 | 1.0.55 |
| --- | --- | --- |
| One frame and one animated name, focused | 82 + 67 | 8 + 12 |
| 24 clips in the conversation, focused | 111 + 52 | 18 + 20 |
| 24 clips, not focused | 56 + 16 | 7 + 10 |
| 24 clips, minimized | 48 + 1 | 0 + 0 |

- The installed 1.0.54 with a real account, in a call and not focused, took 46 to 55 + 85 to 90 and 17% of the video decoder. The installed 1.0.55 has not been measured yet.
- `npm.cmd test`: 263 passed, 0 failed, 1 skipped. All seven UI suites passed.
- [motion.mjs](../tests/ui/motion.mjs) now checks the step rate, that losing the focus does not flash, that no state of the Status Line stands still, and that a spinner keeps turning without the focus. A first version of the clock used a playback rate of 0. Chromium then draws one frame of the start of an animation when CSS pauses it.
- Pictures of the old and the new version with 49 animations held at the same moment differ in 979 of 1,041,150 pixels. Two pictures of the old version differ in 1,169.
- The graphics process goes from 35 to 134 threads with the first clip and stays there with 24. That is the AMD driver and no leak. Unloading clips far from the reader freed no threads and no graphics memory, so clips are only paused.
- DeepFilterNet takes about 30% of one core while the microphone is open. That is its normal cost. RNNoise is lighter.

Still to verify: the installed version on the owner's PC and on a slower PC, and with a game running.

# Lucid 1.0.54: profile cards in voice and fixed places (December 28, 2026)

Client only. The core stays at 1.0.52. Released for Windows only.

- `npm.cmd test`: 263 passed, 0 failed, 1 skipped. All seven UI suites passed. The packaged audio smoke test passed all 40 cases on the third run. In the first two its audio clock did not move, and a plain page had a moving clock right after. The audio code is the same as in 1.0.53.
- New suite `node tests/ui/panes.mjs`: opening and closing the conversation and the call moves neither place, cards stay inside their tile in windows of 1280 and 1000 pixels and in focus, and every button of the message box is visible in the smallest window.
- Pictures left their bubble in a narrow chat, because the column could not get narrower than the picture. The new suite fails without the fix.
- The software renderer of the test browser leaves a few see-through pixels at a corner of the call. With the graphics card they were absent in all 15 variants.
- The small update is 747,008 bytes and covers 45 versions back to 1.0.6.

Still to verify: the cards in a real call with several people, animated banners and a game running.

# Lucid 1.0.53: easier Spotify setup (December 28, 2026)

Client only. The core stays at 1.0.52. Released on December 28, 2026 for Windows.

- First release without the full installer: the core rebuilt it from 1.0.52 and the 28.5 MB update, and its SHA-256 equals the local build. GitHub did the same. The update covers 44 versions back to 1.0.6.
- 1.0.52 was installed and updated on a fresh Windows machine at GitHub.
- Microsoft Defender found nothing in the small update or the full installer.

- The new test covers the setup: the page opens once, other clipboard texts go nowhere, a value Spotify does not know is refused, and a lost connection is retried. `node tests/ui/addons.mjs` walks through the button, a wrong value, cancelling and the sign-in that follows by itself.
- Spotify's live token service answered a made-up Client ID with `invalid_client`, which is what the check relies on.

Still to verify: the setup with a real Spotify app, from the button to the connected account.

# Lucid 1.0.52: server add-ons, Music bot and Spotify (December 28, 2026)

Measured on Windows:

- Server and desktop tests: 257 passed, 1 skipped (Linux only). They cover add-on permissions, upload limits, the queue against a simulated clock, the PKCE sign-in with a stand-in for Spotify, refresh, rate limits and the timing rules.
- `node tests/ui/addons.mjs`: installing, the four feature states, the owner's setup, live songs, and real playback of a generated song. The song stayed within 0.6 seconds of the shared clock after a start, a jump, a pause and at its end.
- The Spotify bridge in Electron opened the sign-in address, took the loopback answer and reported the real refusal of Spotify's token service for an unknown Client ID.

Released on December 28, 2026 for Windows, with Lucid Admin 1.0.14 and core 1.0.52. The live database kept its 7 users, 6 servers and 147 messages through the upgrade. The backup is /var/backups/lucid-upgrade-dcp1DWhU.

The new release flow was measured with this version:

- With the new packaging, a small code change made an update of 0.47 MB. It was 29 MB before.
- GitHub built the full installer from 1.0.50 and the small update in 39 seconds. Its SHA-256 equals the local build.
- On a fresh Windows machine at GitHub, 1.0.50 was installed and updated with the small update in the new packaging. All 83 files matched the build and Lucid started.
- The live 1.0.52 update was made with the old builder and starts from 1.0.48 to 1.0.50. Older versions download the full installer once more. The next update covers every version since 1.0.6.

Still to verify:

- A sign-in with a real Client ID, live songs and listening together with two Premium accounts.
- The Music bot in a real call with two PCs, including the distance between them, and on a slow connection.
- The Linux packages with a person in front of them, see [LINUX-PENDING.md](LINUX-PENDING.md).

# Core 1.0.51 and Admin 1.0.13: locks and stream limits on a real LiveKit server

A local core from the checkout, LiveKit 1.14.0 in WSL and two Chrome pages with livekit-client, on 24 December 2026. The core checked the calls every 2 seconds instead of 8.

- A lock on screen sharing ended a running share for the viewer after 0.2 to 0.4 seconds. The call and the microphone went on, and LiveKit refused a client that shared again. An activation code entered during the call allowed sharing after 0.2 seconds without rejoining. Ending the subscription ended the share after 0.2 seconds.
- **Core 1.0.50 has a defect in the size limit.** It read the announced size. A 1080p share announced as 720p was left alone, and a 1440p monitor sent as 720p was stopped. Nobody was affected, because no resolution is locked. The cause is that `listParticipants` returns a stored copy, see [callGuard.mts](../server/callGuard.mts).
- After the fix a false announcement was stopped with VP8, H.264, VP9 and AV1, and the scaled 1440p monitor was left alone with all four. A share that hides its large layer behind a second announced one and a 1080p second codec were stopped as well.
- A 720p share and one of 8 Mbps at their own limits were left alone. 1080p with a 720p limit and 20 Mbps with an 8 Mbps limit were stopped. The member got the notice, could not share for a minute and could share 720p afterwards.
- 238 Node tests passed with one platform skip, and all browser suites passed in the headless shell of Playwright. They no longer open the installed Chrome: about 20 launches during these call tests had counted as failed Windows sign-ins and locked the account of the owner for ten minutes.
- Not tested: a call through a media gateway in production, and the limits in the packaged client against a real server. The camera size, every bitrate and the frame rate are still not measured.

# Lucid 1.0.50 and Admin 1.0.12

- 236 Node tests passed with one platform skip, and both browser suites passed, including the subscription card, the notice after a stopped stream and the Admin code screens. The packaged audio check passed on Windows.
- The 1.0.47 modules created a database. The new modules opened it with the same state and messages. After a rollback the messages were intact and the buyer was a normal User. After a second upgrade the subscription was back.
- The still picture of an animated GIF, PNG and WebP was checked with ffmpeg: one frame with the pixels of the original's first frame.
- The Windows update rebuilt the full installer from 1.0.49, and the Admin update from 1.0.9 to 1.0.11. Older clients download the full installer.
- Not tested at the release: ending a share or changing the allowed sources in a call on a real LiveKit server. The section above has the later result. The tests use a stand-in that records the requests. With the default features no account has a limit, and voice tokens are the same as before.
- The server cannot see the frame rate of a stream. The bitrate and the camera size are what the client announces.

# Lucid 1.0.49

- The Windows client ran against a disposable local core with two accounts. Photos sent by one account opened in the other's conversation without a download step. The full-window viewer opened, and a mouse click on its button switched to full screen. Windows reported its buttons as ordinary clickable area although they lie over the title bar.
- The same run used the live Tenor website. Trending GIFs, a search for `خنده`, more results while scrolling and sending worked, and the sent MP4 played muted in the conversation. Only one application window existed throughout. A request from the Tenor session to another host was blocked.
- The first screen of the picker took 5 to 17 seconds on this connection, which delivered about 130 to 600 KB/s from Tenor. After a reload the same screen came from the PC in 0.1 to 0.2 seconds.
- 45 server tests and 187 client tests passed. The browser suites cover inline photos, the viewer, saved copies after a restart, deletion, sign-out, preloading, the Tenor picker online and offline, all 21 themes on 32 screens and the mobile web layout.
- Loading a photo while the conversation scrolled could leave the newest message out of view. It appeared once in several test runs under load. After the fix six runs in groups of three passed.
- On a slower CI machine a photo that loaded in the same frame as a scroll event moved the messages by 6 pixels. An eightfold CPU slowdown reproduced it, and a direct check moved them by 120 pixels before the fix. Afterwards the conversation stayed within 1 pixel at normal speed and with six and eight times slower CPUs.
- Not tested: a very large real photo on a slow PC, touch zoom on a physical phone and Tenor from other networks.

# Lucid 1.0.48

- A GNOME desktop with automatic login left its keyring locked for 1.5 minutes, 71 minutes and 5.5 hours after three starts. Its journal shows the PAM unlock failure, then Lucid 1.0.43 answering nothing until the keyring opened. The same call was still in 1.0.47.
- [tests/keyring-smoke.sh](../tests/keyring-smoke.sh) reproduces this on Ubuntu 24.04 with a real GNOME keyring and its password prompt. With 1.0.47 the main process stopped for 21.8 seconds, the time the prompt stayed open. With 1.0.48 the longest pause was 0.1 seconds. Entering the password opened the account. Dismissing the prompt opened the sign-in form and kept the saved session.
- Sessions saved by 1.0.47 open in 1.0.48 and the other way round, so a rollback keeps members signed in.
- The same test ends the page process three times. Lucid reloads the first two by itself. After the third, 1.0.47 stayed empty when Lucid was opened again and 1.0.48 came back. On a busy Windows PC Electron reported a dead page up to three seconds late, so an attempt within that time can need a second try.
- 226 Node tests passed with one platform skip. The browser suite, including the new keyring screen, all 21 themes on 32 screens and the motion test passed. The motion test fails on a loaded PC because it measures single frames. Run it alone.
- Not tested: KWallet, which keeps the earlier storage calls and can still wait for a locked wallet, and the graphics failure that ended the page process on that desktop on December 19.

# Lucid 1.0.22

- Windows and Ubuntu 24.04 under WSL each passed 80 Node tests with one platform skip. The browser suite passed including the Linux in-call install prompt. Packaged audio smoke checks passed 40 rows on each platform. Linux packaged launch and update prompt passed. Windows reconstructed the installer from 1.0.19 through 1.0.21.
- Both Linux artifacts passed SHA-256 and Ed25519 validation. A temporary AppImage was replaced with the signed release. The Debian path matched the package listing. The system authorization, dpkg invocation and restart were simulated. Test actual upgrades on a graphical Linux desktop with the next release.
- The Electron route test kept an existing direct WebSocket open while establishing another through the gateway using the configured HTTPS proxy. The gateway's direct TLS connection still reset on this network. STUN responded over TCP and UDP. The temporary second listener was removed. Local bridge tests kept three simultaneous streams alive across a backend change. Multi-party calls, live screen sharing and physical link loss remain field checks.

# Lucid 1.0.21 and Admin 1.0.2

- Windows and Ubuntu 24.04 under WSL2 each passed 77 Node tests with one platform skip. Admin passed three tests including SSH setup script checks. Both browser suites passed. An isolated core and gateway handled login, session state, messages both ways, authenticated WebSocket events and LiveKit signaling inside a pinned TLS tunnel. A modified or expired mirror failed verification.
- The restricted Pion TURN tests passed UDP and TCP and rejected a different destination port. Linux Electron and LiveKit 1.14.0 exchanged synthetic audio and a moving canvas through a direct participant and a forced relay participant on the same host. WebRTC confirmed relay over UDP and then TCP. The first run measured 22,063 and 23,465 received audio bytes and 2,088 and 2,474 received video bytes. The forced TCP run measured 22,063 and 23,465 audio bytes and 2,094 and 2,498 video bytes. Teardown logged data channel closure after disconnect.
- Built both Linux formats and both Windows installers. The Linux packaged smoke test reached the core health endpoint. Windows differential verification covered Lucid 1.0.18–1.0.20 and Admin 1.0.0–1.0.1. Cross-country, VPN, physical device, public TURN firewall and live service failover checks require production deployment and real networks.

### Relay rollout checks

- A separate, isolated Electron fixture used an unreachable direct port and an available gateway for registration, login, account state and authenticated chat WSS. No production account was used.
- After the core upgrade, the public route mirror job succeeded and the client verified the mirrored signature. On the first upgraded production gateway the inner TLS request, signed directory and WebSocket ping/pong passed. The packaged Linux interface displayed the forwarding notice and received a core health response through that gateway. An external STUN binding test received TCP responses but no UDP responses on the tested connection. Readiness on the gateway alone does not verify the public UDP path. No production voice call was made.
- The public AppImage, Debian package and Windows setup matched their tested builds byte for byte. Both live signed update manifests and payloads and both full fallback hashes passed without running an installation.

# Lucid 1.0.20

- Built the Linux x64 desktop client on Ubuntu 24.04 under WSL2 with Node 24, Electron 45.7.0 and the lockfile. Mounted the AppImage and ran the unpacked Debian payload as an ordinary user in isolated Xvfb sessions. Both produced a 1260 × 824 window with WM_CLASS `lucid` and both second launches exited successfully. The desktop entries match that class. Both application archives matched the tested linux-unpacked ASAR byte for byte.
- The packaged Linux smoke test exercised launch handoff, the sign-in form, a simulated GitHub release, temporary XDG startup files, the game observer, and refusing to persist a session with the basic storage backend. The optional live health check from the renderer returned HTTP 200. A Chromium background request to an unrelated gvt1.com host was denied by the existing host policy.
- All 40 packaged audio cases passed on Linux and Windows with zero observed sample gaps in the measured windows. Each OS passed 75 of 76 Node tests with one platform-specific skip, covered on the other OS. TypeScript, formatting and the browser suite passed, including a Linux download action while in a simulated call. The Windows builder verified ten embedded icons and reconstructed the installer from 1.0.17, 1.0.18 and 1.0.19.
- Hardware and desktop checks still outstanding include native Wayland portal sharing, real devices and calls, keyring persistence across login sessions, tray integrations and an actual system-wide Debian install. Linux screen sharing sends video only. The Linux client opens GitHub releases for updates. Only Windows uses the signed executable feed.

# Lucid 1.0.19

- Formatting, TypeScript, all 71 Node tests, the browser suite and the Windows x64 build passed. The differential installer reconstructed the full installer from 1.0.16, 1.0.17 and 1.0.18. The icon check verified all ten images.
- The virtual Chromium microphone reproduced a resolved applyConstraints call with unchanged noiseSuppression. After reacquiring with explicit settings, Before and After switched System suppression off and on. A 3.1 kHz test tone at 0.2 peak stayed within 0.003 of the input in the dry preview. Clarity raised the playback preview above 0.24 while the mic preview stayed unchanged. Switching listening settings neither created nor replaced a LiveKit microphone processor. Call echo cancellation and auto gain remained enabled.
- The packaged offline Electron fixture passed 40 signal checks. It fed Off, RNNoise, GTCRN and DeepFilterNet 3 at 8, 16, 22.05, 24, 32, 44.1, 48, 88.2, 96 and 192 kHz through a 48 kHz audio context. Each signal combined voiced harmonics with a sweep up to the lower of 20 kHz and 45% of input rate. The 16,384-sample windows were finite, below clipping and had no zero runs. The models deliberately attenuate tones.
- A separate local virtual microphone run fed System suppression WAV inputs at the same ten rates. Chromium negotiated 48 kHz in every case and the measured windows had no clipping or zero runs. In a separate synthetic speech check, raw, RNNoise, GTCRN and DeepFilterNet 3 averaged about -22 dBFS and System about -23 dBFS. These are signal checks. Physical microphones, Bluetooth profiles, overloaded CPUs, listening quality and an end-to-end remote call still need hardware validation.

# Lucid 1.0.18

- 71 tests passed, including visibility, server permissions, invitation throttling, stale move rejection, last seen, executable catalog matching and shortcut isolation. Formatting, type checking and the local browser suite passed. The fixture accepted a voice invitation, moved rooms, kept the member list visible, exercised the 200% sliders, toggled game activity, compared live monitor modes with one synthetic capture and checked a LiveKit 2.0 gain with the direct media element muted.
- The Electron audio fixture loaded the packaged ASAR with external network access blocked. All 12 combinations produced finite, nonzero output on synthetic input. This measures signal flow, not speech quality or the capture device's system noise filter. Real microphones, speakers, simultaneous peer moves and mixed-DPI displays remain hardware checks.
- On the development PC the installed and development Start shortcuts shared the installed ID. After separating the development shortcut, Get-StartApps resolved the installed ID to Lucid and the dev ID to Electron. Existing Task Manager and Explorer windows can cache older grouping. A local game observer recognized a controlled mapping and stopped. The catalog depends on local manifests and process visibility.
- The production core upgrade saved the server and data before deploying the two modules. Both installed modules matched the staged bytes. Both services reported active, and HTTPS health and routes returned 200 using the bundled certificate. The additive activity table is compatible with the earlier core. Roll back the two modules from the matched server snapshot if required.

# Lucid 1.0.17

The reported Electron fallback was intermittent. The installed 1.0.16 executable, active window icons and native class icons already showed Lucid when sampled. Both windows now set explicit Windows relaunch details. Development uses a separate taskbar ID. An isolated off-screen sign-in fixture with test taskbar buttons hidden still completed the splash handoff. The icon release check accepted the ten Lucid icon images and rejected the unmodified Electron executable.

All 67 tests, type checking, formatting and the browser UI suite passed. The fixture toggled manual mute and deafen before joining a call. A hidden Electron fixture built a native context menu with images on all nine non-separator rows for a connected screen share. The 16 px idle, muted, speaker and status assets were inspected. Live microphone, physical speaker output, mixed DPI monitors and Windows Explorer icon caching still require hardware checks.

# Lucid 1.0.16

The 1.0.15 Windows region check missed a visible gray frame outside the logo card. The new temporary splash uses a transparent background, no native frame or shadow, and a dedicated preload. Two isolated off-screen Electron sign-in runs used a fresh test directory separate from the installed profile. Both captured 130,064 nonzero-alpha pixels on the 1260 by 824 surface during the hold, consistent with a rounded 420 by 310 card. Corner alpha was zero and center alpha 255. Both runs ended with the main window visible and the splash destroyed. The browser fixture checked the compact and final dimensions, centering during expansion and a 5,061 ms hold. All 63 tests, type checking and formatting passed. Actual desktop composition on the user's display and multi-monitor dragging remain unverified.

# Lucid 1.0.15

All 63 tests, formatting, type checking and the local UI suite passed. The fixture measured 5,089 ms after initial history. An isolated off-screen Electron window on Windows had a rectangular native region at (420, 257) through (840, 567) and no region after clearing. Running expandWindow on a stationary 1260 by 824 surface produced zero resize events and restored resizing and maximizing. Automated geometry checks cover the midpoint throughout expansion. Visual smoothness on the original monitor and dragging between mixed DPI monitors remain unverified.

# Lucid 1.0.14

All 62 tests, formatting, type checking and the local UI suite passed. The fixture checks that a Prism name pauses and resumes for both inactive and hidden flags. A headless Chromium comparison rendered 30 untouched chat rows with Prism names and sampled the change in Performance.TaskDuration over two seconds twice per stylesheet. The 1.0.13 CSS kept 30 animations running and recorded 486 and 452 ms of renderer task time. The new CSS kept zero running and recorded 1 and 0 ms rounded. This isolated test measures neither total client CPU nor pointer latency. Hardware checks remain for live calls and screen sharing while minimized, restoring from tray and actual system CPU under the owner's workload.

# Lucid 1.0.13

The 1.0.12 opening animation dropped the logo as expansion started. The corrected transition keeps the mark visible and fades the whole overlay after expansion. A fresh isolated Electron recording measured an opaque logo throughout the resize. The local browser fixture now pauses expansion to assert visibility and measured 5,087 ms from releasing initial history to the expansion request. The server integration suite hit its one-minute timeout during the first concurrent build and recording. All 62 standard tests passed on rerun without changing the timeout.

The 14,307,840-byte signed update reconstructed the 135,273,178-byte installer from 1.0.10, 1.0.11 and 1.0.12. Full SHA-256 is `dc6664c3c270170cce6ffdc01b858c1154109e359d7016f1c70ef6af602b5cc9`.

# Lucid 1.0.12

On 14 December 2026 Windows x64 passed type checking, formatting, 62 standard tests and the local Chromium suite. The UI fixture held the first message request open, checked that the splash stayed in its loading phase and measured 5,118 ms from releasing the response to the resize request. It also checked the rotating line and input lock.

An isolated Electron launch used the built renderer, a fresh profile and no live account. One window changed from 420 × 310 to 1260 × 824 with 36 resize events, keeping the same center on a 2560 × 1392 work area. The minimum size returned to 1000 × 660. A second run with `--hidden` stayed invisible with zero resize events. Small and negative-origin work areas and reduced motion were tested in code. Physical multi-monitor setups were not tested.

The 14,860,288-byte signed update reconstructed the 135,273,238-byte full installer from 1.0.9, 1.0.10 and 1.0.11. The installer SHA-256 is `75a1eb92d18d5daab5b6baadfe928386da24632b3520ec0ce178872df99abe3d`.

# Lucid Admin 1.0.1 and Lucid 1.0.11

Windows x64 passed both TypeScript checks, all 59 client/server and publishing tests, three admin tests and both local UI fixtures. An HTTPS fixture tested a real certificate with a custom URI port, legacy fallback and rejection of an invalid port or hostname. Loopback SSH tested host validation, denied password login, encrypted Ed25519 login and a distinct sudo prompt. The panel fixture tested the guide and a retry. The packaged scripts and port helper matched source. The client update reconstructed the full installer from 1.0.8, 1.0.9 and 1.0.10.

The signed 832,512-byte admin update rebuilt the 121,965,545-byte full installer using the installed 1.0.0 Windows cache in verification mode. The receiver fixture verified both feeds, rejected modified headers, corrupted payloads, incomplete transfers and downgrades, and preserved the prior manifest on failure.

Under Ubuntu 24.04 on WSL, `python3 -B admin/test_ports.py` selected ports 18002 to 18005 with occupied sockets and exclusions. A pre-existing TCP connection still exchanged data. systemd-analyze verified all four generated unit files with temporary executables. Deployment on the reported host, actual crash recovery there, firewall reachability and a two-network media call still require validation. These checks do not determine the reason for the earlier generic preflight error.

A temporary Ubuntu user service with the same restart and timer policy restarted after process exit. After a manual stop it came back on the next timer tick, measured at 32 seconds. This check used a persistent unit definition for the duration of the test. A transient service created with --collect was unloaded on stop and could not be restarted by name. All temporary units were cleaned up.

The Windows publisher uploaded both signed feeds with the restricted key. Both live manifests, the two full installers, both compact payloads and all three GitHub v1.0.11 assets were downloaded and verified. The Admin fallback executable also passed --verify-full. The installed Admin version reached 1.0.1 and the new local installer cache matched the full SHA-256. GitHub CI passed on retry after an intermittent Vite WebSocket connection error. Disabling the Vite socket server passed two local runs, but a further CI run still saw the injected development client attempt a handshake. The fixture now also mocks that specific loopback handshake in Playwright. External connections remain blocked.

The previous 1.0.10 core was upgraded successfully, with healthy /health and /routes. Both previous signed feeds and public 1.0.10 assets were downloaded and verified. The 1.0.11 client uses that same core contract.

# Lucid Admin 1.0.0 and Lucid 1.0.10 local validation

On 14 December 2026 the Windows x64 builds passed both TypeScript checks, 57 root tests, two SSH tests and both local Chromium fixtures. A temporary HTTPS core, media gateway and simulated LiveKit signaling peer verified shared route selection, remote authorization, revocation after blocking and removal of the preferred host. The owner tests covered ordinary-session denial, non-owner denial, password replacement, suspension, role changes and loss of panel privileges after ownership transfer. The SSH fixture checked rejection before password authentication and byte delivery over a loopback connection. Generated Bash passed syntax checks. The simulated installer upload used a test manifest. The final signed artifacts were verified separately.

The panel setup contains 121,957,974 bytes with SHA-256 `88310795a5128145f4d07ce6a77d26d51573cb70fc0fbb2718139467f96d81f1`. Its signed update uses the same full file. The 135,271,166-byte client setup has SHA-256 `39477330db5b68404e23631a778494e012db38e68977d2ebe03bade64fc175c6`. The 16,105,472-byte differential update reconstructed that client from versions 1.0.7, 1.0.8 and 1.0.9. Both update manifests passed Ed25519 verification and rejected cross-product substitution and altered sizes. The Windows binaries have no Authenticode signature.

Pending checks include installation and restart in a separate Windows profile, an Ubuntu 24.04 deployment, production migration and rollback, publishing to a live update origin, hardware media, and a real two-network call. HTTPS latency is a connectivity estimate, not proof of an open media path. No production service or public release was changed during these checks.

# Lucid Windows release 1.0.9 validation

On 14 December 2026 the Windows x64 build passed TypeScript, formatting and 54 standard tests. The local browser fixture used real Web Audio nodes and simulated signaling to check the sound picker, volume, muted direct messages, incoming dismissal, outgoing answer, streams, mic toggles and leaving voice. Tests checked 18 distinct waveforms, peak levels and silent ends. The cues last 0.31 to 1.42 seconds before any ringing interval. Physical headsets, live two-person calls and system audio capture remain unverified for this change.

The 16,657,920-byte signed update reconstructed the 135,268,485-byte setup from 1.0.6, 1.0.7 and 1.0.8. The full installer SHA-256 is `c062bd478083c32abd139dbe69638f477d793d3bcb0b8c5d1cb5a15512167be3`.

# Lucid Windows release 1.0.8 validation

On 14 December 2026, Windows x64 with Node 24.20.0 passed type checking, formatting, all 51 standard tests and the local Chromium suite. The 1000 × 660 fixture showed the four-bar mark, muted dots, simulated speaking animation and reduced motion. A separate hidden Electron window drove the native Windows tray through idle, speaking, muted and disconnected states using generated frames. The tray displayed 24 speaking frames in 1.1 seconds. These checks simulated state changes. They did not measure microphone detection in a live call.

The full setup is 135,266,674 bytes with SHA-256 `4b65515338dc7de7ef6f50940d991ecd7db9994c487b729fdf1fcf6da668e40a`. The 16,655,872-byte signed update reconstructed it from 1.0.5, 1.0.6 and 1.0.7. Windows publisher signing remains disabled. The in-app update uses the existing Ed25519 verification key.

# Windows release 1.0.7 validation

Checked on Windows x64 on 14 December 2026 using Node 24.20.0. TypeScript, unused-symbol checks, Prettier, the local browser suite and the installer build passed. PowerShell `$env:DRIFTCALL_LARGE_TEST='1'` followed by `npm.cmd test` passed 50 checks, including the 1 GB round trip. The HTTPS and WebSocket tests use disposable SQLite, certificates and a simulated media service.

- The integration suite covers password changes, session revocation, per-account throttling, blocked DM history and writes, scoped profile scenes, image and upload quotas, Unicode search, reaction batching, state events, server transfers, deletion, leaving and stale room IDs.
- `npm.cmd run test:ui` used an isolated Chromium window at 1000 × 660 and a local Vite fixture. It exercised nine settings sections, password validation, voice apply and revert, key recording, notification preferences, simulated Windows options, the in-call update warning, incremental history with a 115-message burst and an earlier edit, blocked DMs and destructive-action confirmations. The test also covered profile drafts, saved selections, uploaded artwork priority, VIP locks and reduced motion. Reviewed rendered sheets of all 30 scenes, 50 frames and 34 overlays. The gallery also includes 36 name styles and 36 palettes.
- `npm.cmd run release:windows` built the 135,327,393-byte installer and 15,040,512-byte signed payload. Reconstruction from 1.0.4, 1.0.5 and 1.0.6 matched the full SHA-256 `defbdbc1d2e174b56bd67692f8e75b58a184e7a63d070e46c4b1e83492fb9ef3`. Tests covered valid and invalid ranges, retry against an older host, a damaged prefix and interrupted full fallback. Fuse inspection confirmed embedded archive checking and ASAR-only loading, with RunAsNode, Node options and CLI inspection disabled.
- A second run on the Windows CI runner with Node 24.23.0 rejected a negative SQLite backup rate that Node 24.20.0 had accepted. The backup now reads the page count inside an explicit read transaction and uses a positive rate.
- Before server replacement, the old code, manifest, SQLite data and attachment directory were copied to a private rollback folder. The copy passed integrity and foreign-key checks. All four deployed module hashes matched local source. The chat and media services were active, HTTPS health returned true and an installer range returned 206. The new timer was enabled and the initial SQLite snapshot passed the same checks. Future timer runs and disaster recovery remain to be observed.
- No changes were made to the user's installed client or actual sign-in preferences. Real logon, tray and uninstaller behavior, two-PC calls, physical audio and camera quality, sustained streaming and live Tenor were not retested for this release. The previous hardware and Internet results below apply to their stated versions.

## Windows release 1.0.6 validation

Checked on Windows on 14 December 2026. All 25 standard tests, TypeScript and the x64 installer build passed. The optional 1 GB transfer remained off.

### Internet screen share

Two isolated Electron profiles on one PC joined a temporary chat database and separate room on the Iran host. Windows captured a real 1920 × 1080 test window with fine text and moving shapes. The clients used synthetic microphones and no system audio. The selected receiver ICE path went to the deployed media host over UDP in all 120 samples. The encoder was OpenH264. These runs used the same PC and Internet connection for both clients.

| Final run | Receiver size samples | Average decoded FPS | Video Mbps | Median RTT | Receiver freezes |
| --- | --- | ---: | ---: | ---: | --- |
| Smooth, 12 Mbps ceiling | 46 at 1080p, 13 at 720p, 1 starting | 54.3 | 2.99 | 32 ms | 3 totaling 1.12 s |
| Sharp HD, 16 Mbps ceiling | 60 at 1080p | 41.6 | 1.45 | 34 ms | 0 |

Rates use the change in received bytes and decoded frames between the first and last inbound RTP timestamps (60.72 and 59.69 seconds). Smooth stepped down to 720p at sample 6 and recovered to 1080p at sample 19. Sharp HD preserved resolution while WebRTC reported CPU pressure. The previous Motion policy reached 320 × 180 during a bandwidth drop in an earlier run. The same test with a 120 ms buffer target still had pauses, so that override was omitted.

Conditions varied across runs. An earlier minute of Sharp HD averaged 37.0 FPS and a short cold start delivered single-digit FPS. No sustained 60 FPS guarantee follows from these samples. For repetition, stream the same moving window at both presets and record receiver inbound RTP stats once per second. Repeat on independent PCs and networks for hardware validation. Games, full-monitor capture, system audio and 4K were not measured in these runs.

The initial test room was stopped after the last sample, before the final video removal assertion finished. A separate Internet retest confirmed that stopping each share removed the remote video and enabled the next share. The picker also fit at 1000 × 660.

### Differential update

The 14,391,296-byte signed payload was 89.36% smaller than the 135,273,235-byte full setup. Verification mode reconstructed the full installer from the 1.0.3, 1.0.4 and 1.0.5 releases and the installed PC's cached 1.0.5 setup. Each produced SHA-256 `ad5b600c46c9e5471bd486e1b3c4ae93d4c401f2a1898e3b8f6ca6cf8c61784c`. Tests covered reordered blocks, missing and corrupt caches, local pinned HTTPS fallback and rejection of altered fallback bytes. Verification did not run NSIS or restart the user's installed client.

## Windows release 1.0.5 validation

Checked on Windows on 13 December 2026. All 20 standard tests and TypeScript passed. The optional 1 GB check remained off. Server tests cover owner and admin saves, access control, atomic updates, isolation, inherited and explicit rates, changing boosts and persistence after a restart.

- Two separate Electron profiles connected to temporary accounts and a private test room on the Iran host. With generated audio, both microphone senders changed from a 48 kbps channel override to the server's 128 kbps limit and then 96 kbps without rejoining. The regular member could view the saved values. The owner could change them.
- **Smooth** opened the member's picker at 1080p, 60 FPS, 12 Mbps and Motion. Switching between personal and shared values worked. The synthetic moving test pattern requested 1920 × 1080 at 60 FPS. The actual sender had 12,000,000 bps and 60 FPS ceilings. Receiver samples ranged from 640 × 360 at startup to 1920 × 1080 across runs. Sustained frame rate and physical capture on two PCs were not measured.
- Changing the server preset during sharing left the active stream running. The next picker used the new preset. A later change with that picker open preserved the pending selection. The PC retained its original preferences. The member also received custom 2160p, 60 FPS and 48 Mbps defaults. This verified synchronization only for 4K.
- The gear and dialog fit at 1000 × 660. To repeat, open the server gear in an owner profile during a call, change the bitrate and preset, save, then open the gear and share picker as a second member. Compare both microphone senders and the next picker with the selected values.

## Windows release 1.0.4 validation

Checked on Windows on 13 December 2026. All 18 standard `npm test` checks and the TypeScript check passed. This release changes the desktop client only. The optional 1 GB transfer test was left off.

- Two isolated Electron profiles used temporary accounts on the Iran host with a separate database and voice rooms. The client opened live Tenor web results for `dancing cat` and `خنده`. Selecting a GIF opened a preview. Saving added it to **My GIFs → Favorites**, sending displayed it on the other client and the chat draft stayed intact. Switching tabs and pressing Escape removed the embedded view. The picker also switched from **Stickers** to **My GIFs** correctly.
- The second user saved an animated avatar, banner, background and Phoenix frame. The first client saw the frame in the voice sidebar and the artwork in the right-click card. With generated audio, a local playback change to 62%, mute and unmute produced volume values of 0.62, 0 and 0.62. **View profile** and **Message** opened their destinations.
- Separate UI fixtures exercised frame selection and removal, VIP access, reduced motion, narrow windows, keyboard navigation, friendship actions and moderation confirmation. The gallery has 20 designs. Check the speaking ring at both voice-list and full-call sizes when changing frame artwork.
- Live search depends on the Tenor website and network reachability. To repeat the check, search in **GIFs → Tenor**, select an animated result, save it and send it to a second account. Verify animation in chat, the original draft and the saved favorite. Use **My GIFs** when Tenor is unavailable. These checks used one PC and synthetic audio. Physical audio quality and access from other networks remain unverified.

## Windows release 1.0.3 validation

Checked on 13 December 2026 on Windows. The standard `npm test` suite has 15 checks. An additional local HTTPS streaming test ran with `DRIFTCALL_LARGE_TEST=1` and compared SHA-256 after a 1,000,000,000-byte round trip. All 16 checks passed after the delete handler was changed to await attachment removal. TypeScript and the x64 installer build passed.

- Two disposable Windows profiles used a temporary chat database and isolated voice rooms on the Iran host. The second account displayed the other user's uploaded GIF avatar, animated banner and background. A server profile changed the displayed name for both members. Granting VIP enabled the badge on the second account. A repeat on the final server code checked the scoped name, custom color change, GIF delivery and both microphone senders at the selected boosted ceiling of 192 kbps.
- A GIF search and favorite, inline GIF playback, a sticker, an animated emoji, opening a profile from chat and remote receipt of a soundboard cue passed. A streamed 8,420,262-byte attachment matched the original after download from a second profile. The 1 GB check used local HTTPS only.
- Isolated Electron tests checked server-profile reset, reduced motion, narrow windows, personal expression imports, super reactions, custom clips, entrance sounds, and background processing with synthetic camera input. The segmentation model also ran from a packaged archive. A simulated capture publisher received 3840 × 2160 at 60 FPS and a 48 Mbps ceiling.
- Physical mic, speaker and camera quality and sustained 4K performance across two independent PCs remain unverified. For a listening test, join a voice channel with two updated clients, play a short cue, choose an entrance sound, rejoin and verify both output routing and deafen. For a stream test, compare the receiver's measured resolution and FPS with the sender's requested settings.

## Windows release 1.0.2 validation

Checked on 13 December 2026 on Windows. Run `npm test` with Node 24 to repeat the twelve automated checks. The integration suite now checks channel permissions, persistence and updates to another member's view.

- Two disposable Electron profiles used an isolated chat database and a dedicated room on the deployed media host. The second profile received the new topic and channel name. Both microphone senders used the selected 96 kbps ceiling. The first sender was checked again after a live switch to 48 kbps and reflected the new limit.
- A generated tone triggered the speaking rings. Muting or silencing the source cleared the corresponding ring. Resuming the signal brought it back. The microphone meter responded, the speaker test completed with system playback suppressed and the saved levels persisted. The remote audio element followed live output volume changes.
- Exercised close-to-tray, mute, unmute, deafen, return to call and leave through the actual Electron menu handlers. A separate window fixture checked quit, second launch and simulated update and session end paths.
- For a hardware check, use a second Windows PC. Choose each device, confirm the two speaker tones play on the selected output and verify the input level and speech with your friend. Hide the window with **X**, try the tray controls with the mouse, then use **Quit Driftcall**. Physical playback, hardware switching and this two-PC check remain unverified.

## Windows release 1.0.1 validation

Checked on 13 December 2026 with a disposable Electron profile, synthetic microphone, temporary chat database and isolated voice room on the deployed Iran media server. The sidebar showed 98 ms in the call and 56 ms while muted in text chat. Both readings matched the selected WebRTC connection's [currentRoundTripTime](https://developer.mozilla.org/en-US/docs/Web/API/RTCIceCandidatePairStats/currentRoundTripTime) converted to milliseconds. The room name truncated at minimum width without moving the ping or leave control offscreen. Leaving removed the indicator.

Run `npm test` with Node 24 to repeat the eleven automated checks. The new tests cover candidate selection, millisecond conversion, missing measurements, subscriber fallback and disconnection. To verify the UI, join Lounge, mute, view a text channel, return to voice, then leave. The reading should remain visible while connected and disappear on leaving.

## Windows release 1.0.0 validation

Checked on 13 December 2026 using two isolated Electron profiles on one Windows PC, the deployed LiveKit instance and a separate temporary SQLite chat service on the Iran host. Test accounts, messages and the temporary service were removed. The main account database was kept separate throughout.

- Eight automated tests passed with Node 24.20.0. Run `npm test` to repeat the HTTPS, WebSocket, authorization, chat, file, persistence and simulated signaling checks. The integration suite uses a temporary certificate generated by OpenSSL.
- Two clients registered, exchanged messages, sent and accepted a friend request, joined a private call and joined Lounge. Both stayed connected while browsing text chat. A generated audio tone and camera canvas replaced physical input devices. The receiver played audio and displayed video.
- The Windows picker listed a full display. Only a separate moving test window was actually streamed. The remote client rendered the window and stopped receiving when sharing ended. At the 720p Detail setting, recorded one-second samples ranged from 21 to 61 FPS. At 1080p Detail, another test measured 3–10 FPS. Motion mode reached 60 FPS at reduced resolution. These measurements vary with available bandwidth and load. A steady 1080p60 or 1440p60 session, an actual full-monitor broadcast, system audio, physical input and independent PCs remain unverified.
- The one-click NSIS installer ran under the current Windows user. The installed archive hash matched the packaged archive. The installed app displayed owner onboarding and the pinned host returned a successful health response. The private GitHub release and the server both received the same 121,932,145-byte executable.
- Verify the live manifest against this checkout with `node ops/verify-update.cjs`. Include `--download` to download and hash the full installer without starting it. The check also exercises rejection of modified size and digest values.

For a real-device check, use a second Windows PC on a separate connection. Join the same voice channel, confirm two-way speech, share only a test window, then switch to an empty display. Compare receiving stats in Motion and Detail modes, test both mute and deafen, stop sharing and verify the remote window disappears.

## In-app upgrade

A disposable client reporting version 0.9.9 detected 1.0.0, downloaded the signed update and launched the setup program. The test driver timed out looking for the progress label as the client exited. Windows confirmed the setup process and the newly started installed Driftcall window. The downloaded installer matched the SHA-256 of the GitHub asset and server copy. The installed archive matched the packaged archive and the provisioned owner invitation remained available. This exercised reinstallation over the same packaged version on one PC.
