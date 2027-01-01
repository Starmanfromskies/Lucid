# Lucid Beta (project name driftcall)

> **Status: Open Beta** — Lucid is currently in **Beta** with open registration (no invite code required to create an account).

An English desktop app for Windows and Linux x64. Version 1.0.26 Beta includes servers, friend requests, direct messages, group voice with a live microphone threshold equalizer, customizable server entrance sounds, video and live screen sharing.

[Download Lucid for Linux or Windows](https://github.com/Starmanfromskies/Lucid/releases/latest). Existing Driftcall users can update in place. The account, settings and local storage stay in the same Windows profile.

On a visible launch, Lucid opens in a small window with the Clearwave logo and a shuffled selection of 53 phrases. Once the sign-in screen or your first conversation is ready, the progress bar fills for five seconds. The transparent splash expands from the center and reveals the prepared main window. Windows reduced motion skips the animated resize. Starting hidden at login and reopening from the tray skip the intro.

The four Clearwave bars beside a member's name move when you hear them speaking in your call. Red dots indicate a muted microphone. The Windows tray icon follows your own microphone, including when you hide the window. It returns to your selected icon after you leave. Reduced motion keeps the bars still.

## Linux x64

Choose one package from [GitHub Releases](https://github.com/Starmanfromskies/Lucid/releases/tag/v1.0.26). The desktop client connects to the same servers as Windows.

- **Debian or Ubuntu**. From your downloads folder run `sudo apt install ./Lucid-1.0.26-linux-amd64.deb` and open Lucid from Applications. The package name is `lucid-desktop`.
- **AppImage**. Save the file in a stable location, run `chmod +x Lucid-1.0.26-linux-x86_64.AppImage`, then `./Lucid-1.0.26-linux-x86_64.AppImage` as your normal user. Use a graphical session with FUSE 2 and Chromium sandbox support. On Ubuntu, choose the Debian package if the desktop cannot mount or sandbox an AppImage.
- **Updates**. Install 1.0.22 manually once if upgrading from an earlier Linux version. For subsequent releases choose **Install and restart** in the title bar or **Settings → About**. Lucid checks the publisher signature, package size and SHA-256 digest. Keep AppImages on a writable filesystem with hard links. Debian installations require pkexec, a desktop authorization agent and dpkg. Installing ends active calls.
- **Desktop**. Close to tray is off by default. Enable it under **Settings → Linux** if your desktop shows tray icons. Launching the app a second time restores its window. Login startup uses XDG autostart. Without a supported unlocked desktop keyring, sign in again after quitting.
- **Media and games**. Screen sharing sends video only. Use the desktop capture portal with PipeWire on Wayland. Native and manually added games are matched by executable. Steam titles can also come from the local library. Compatibility layers can hide the game executable.

### Build and test on Linux

Every version is released for Windows and Linux. The last published Linux version is 1.0.50, and the next release brings Linux up to date. See [what is new since then](ops/LINUX-PENDING.md).

The owner's builds run with `bash ops/build-linux.sh` on a Linux PC that keeps its source and dependencies. `--quick` makes an app that starts from uncommitted changes. See [AGENTS.md](AGENTS.md). To build by hand:

Use Node.js 24 and npm on a Linux x64 build host with GTK 3, NSS, ALSA and the Electron runtime libraries. Install dependencies in that checkout using `npm ci`. Keep Windows and Linux dependency directories separate. Run `npm test` and `npm run build:linux`. AppImage and Debian packages are written to `release/`. From the repository root, run the following with Xvfb and xauth installed.

```sh
xvfb-run -a node_modules/electron/dist/electron tests/linux-smoke.cjs --packaged
xvfb-run -a node_modules/electron/dist/electron tests/audio-smoke.cjs --packaged
bash tests/keyring-smoke.sh --packaged
(cd release && sha256sum Lucid-1.0.26-linux-*.AppImage Lucid-1.0.26-linux-*.deb > Lucid-1.0.26-linux-SHA256SUMS.txt)
```

The last test also needs dbus, gnome-keyring, gcr, openbox and xdotool. It starts Lucid with a private GNOME keyring that is locked, answers the password prompt and fails if the main process pauses for three seconds. It also crashes the window and opens Lucid again. The [Linux workflow](.github/workflows/linux-release.yml) runs it on every version tag.

Copy both packages and checksums to the signing workstation's release/ directory. Run `npm run sign:linux` with the release key outside the checkout. Upload all four Linux files including Lucid-1.0.26-linux-update.json to the matching GitHub version tag. Future versions must substitute their own version in every filename. Without a matching manifest the client skips that release. For rollback, quit Lucid and reinstall a previously verified package or restore the earlier AppImage. The Linux profile lives in `$XDG_CONFIG_HOME/lucid` or `~/.config/lucid`. Keep a backup before downgrading.

## Call routing

Under **Server settings → Call server**, owners and admins can prefer a location or choose Automatic. The listed milliseconds measure HTTPS reachability from this PC. During a call, the dock measures the actual media connection. Lucid tests the direct path and registered gateways before sign-in. It prefers a responsive low-latency path and keeps the current one through small changes. This works with VPNs without collecting location or detecting VPN software. When relaying, the title bar identifies the gateway and the Iran core. The voice header identifies relayed media separately.

Automatic calls use a shared core room. Participants can use different relays for voice, video and streams. A reachable manually selected call server can still host the room.

## Join a group

1. Follow the Linux instructions above or install the Windows setup file from the owner. The per-user installer adds a desktop shortcut. The build has no Windows publisher certificate.
2. Select **Sign up**. Your browser opens lucidapp.ir/signup, where you make the account. Then sign in here. On a fresh host, the first registration owns The Hangout.
3. Choose **Invite friends** to copy a reusable server code. An existing user can press **+** and **Join with an invite code** to enter a friend's server.
4. Join **Lounge** for voice. **Share screen** lists individual windows and full displays. Windows system audio is optional and can include other apps and the call itself.
5. The title bar checks for updates on launch. Click the version to check again. Linux opens GitHub Releases. On Windows choose **Install & restart** when a newer release is offered. Finish calls before updating. A compact update reuses the previous Windows installer when possible. If the cached copy is missing or incompatible, you can approve a full download. New installations use the full setup file from GitHub.

## Settings in 1.0.7

Open the gear beside your account to manage your account, profile, privacy, appearance, voice and video, notifications, keybinds, Windows behavior and updates. Press **Esc** to close the page.

- **My account** changes your password and ends other sessions. **Sign out everywhere** also signs out this PC. Choose **Privacy & safety** to unblock someone. A block removes the friendship and stops direct messages and calls in both directions. Existing history remains readable. Shared server conversations are separate.
- **Voice & video** previews local devices. Apply changes to update an active call. Under **Keybinds**, select a replacement for Right Ctrl. Push to talk works while Lucid has focus.
- **Notifications → Sounds** previews 18 local sounds. **Sound volume** starts at 65% of your selected output volume. Set it to zero to silence these sounds. Direct calls have separate incoming and outgoing rings lasting up to 30 seconds. When you are already in voice, another incoming call plays a single chime. Muting a DM silences its incoming calls and messages. The soundboard and entrance clips keep their own controls.
- **Notifications** can mute individual text channels and DMs or all desktop alerts. **Windows** or **Linux** controls close to tray, startup at sign-in and starting hidden. **About** shares the update state with the title bar. Installing ends an active call and requires confirmation.
- Owners can transfer ownership and become admins. Members and admins can leave. Deleting a server requires its name. The first server is protected and its owner manages VIP grants. Owners and admins can delete channels except the last text channel. Deletion removes the affected messages and attachments for everyone.
- For interrupted updates received by 1.0.7 and later, retry from the title bar or **About**. Compatible servers resume the download. Lucid verifies the complete payload before starting the installer.

## Stream quality

The share picker offers **Sharp HD** for text and desktop apps (1080p, 60 FPS, 16 Mbps), **Smooth** for movement (1080p, 60 FPS, 12 Mbps), **Data saver** and **High detail**. Sharp HD replaces the old personal default of 720p, 60 FPS, 6 Mbps and Detail. Older profiles with that exact combination also move to Sharp HD. You can select the previous values again. Other personal combinations and saved server defaults stay in place.

The overlay shows the encoded or received dimensions, FPS and video bitrate. The sender also sees CPU or network limits reported by WebRTC. Detail favors resolution even if frames arrive more slowly. Motion can reduce resolution in steps when the sender is under sustained pressure and increase it after recovery. Lucid stops scaling down at 720p for HD sources. Small windows, hardware and network conditions can still limit delivered quality.

## Server settings

Select the gear beside the server name, next to the boost and invite icons. Everyone can view the settings. Owners and admins can rename the server and save changes for members. The ping in the header appears during a voice call on this server.

- **Voice quality** sets the microphone bitrate ceiling for new channels and channels following the server default. Changes reach connected microphones without rejoining. Custom channel bitrates stay in place unless you select **Apply to all voice channels**. To return one channel to the shared rate, right-click the channel, open **Channel settings** and choose **Server default**. The baseline is 64 kbps. Boosts enable higher rates up to 256 kbps.
- **Screen sharing** starts on **Personal** to preserve each member's preferences. Choose **Data saver** for 720p at 30 FPS, **Smooth** for 1080p at 60 FPS or **High detail** for 1440p at 60 FPS. Change individual values for a custom default up to 2160p at 60 FPS and 64 Mbps. Motion prioritizes frame rate. Detail prioritizes resolution.
- Click **Save changes**. The next share dialog in this server starts with these values. The person sharing can change them for that share or choose **Use my settings**. Active shares, open pickers, direct calls and other servers keep their settings. The network and hardware determine the delivered quality.

## Channel controls and activity

Drag the divider beside the channel list to resize it. Double-click to reset. The member list is available in text and voice. Press Shift+F10 or right-click a channel to open its menu.

- Channel volume and individual member volume are local to your account on this PC. Both range from 0 to 200%. Their combined voice gain is capped at 200% before output volume. A 200% setting doubles amplitude, not perceived loudness.
- Invite an online server member to a voice channel. They can accept or dismiss. Owners and admins can move eligible members who are already in another voice channel on that server. A move joins a different room and ends screen sharing and camera publication. The microphone mute choice carries over.
- **Privacy & safety → Game activity** is on by default. Windows checks open game windows about every 12 seconds. Local Steam, Epic, GOG and Xbox libraries, built-in executable mappings and manually added games provide titles. The archive starts on this device when detection starts. Only the current title and its elapsed and accumulated playtime are shared with visible contacts. Disable this setting to stop detection and sharing on this PC. Last online is available after a recorded session.
- **Voice & video → Microphone threshold** adds an adjustable noise-gate slider with a live multi-band audio equalizer directly underneath so you can place the boundary precisely above your ambient room noise.
- **Voice & video → Noise cancellation** filters the local microphone before LiveKit publishes it. Choose Off, System, RNNoise, GTCRN or DeepFilterNet 3. RNNoise stays the default unless suppression was disabled. The optional [DeepFilterNet 3](https://github.com/Rikorose/DeepFilterNet) model runs on this PC and takes more CPU and buffering. Incoming voices and screen audio never pass through these filters.
- **Listening enhancement** applies only to other people's voices on this PC. Clarity uses speech EQ. Studio adds nonlinear processing at 4× oversampling and compression. The effects do not recover lost source audio. Choosing Off leaves incoming voices unchanged.

## Calls and settings

- **Close to tray** defaults to on for Windows and off for Linux. The window's **X** hides Lucid while this option is enabled. Your microphone, camera and screen share keep their current state. Click the tray icon to reopen Lucid or right-click for call controls, settings and **Quit Lucid**.
- A green ring around each speaking participant's avatar follows live voice activity in the current call. It remains visible in the sidebar while you browse messages.
- Click the sliders next to your profile to choose your microphone and speakers. Wear headphones at low volume. **Test mic** plays your voice live on the selected output. Pick **Mic** to compare outgoing noise filters or **Playback** to preview listening effects on your own voice. Switch between **Before** and **After**. Echo cancellation and automatic gain stay off for monitoring. Calls keep both enabled. Monitoring creates no recording and does not change call mute. **Test speakers** plays two tones. **Apply changes** saves your choices on this PC.
- Right-click a text or voice channel to open **Channel settings**. Owners and admins can edit its name, topic and voice bitrate. The bitrate sets the microphone encoder's upper limit for updated clients. Anyone can mute desktop alerts for a text channel on this PC.

## Profiles and expressions

- Click your avatar at the lower left and choose **Edit profile**. Choose **Global profile** or the current server at the top. Set your display name, status, bio and pronouns in **Details**. **Artwork** accepts a separate avatar, banner and background, including animated GIFs up to 8 MiB each. A server profile can be reset to the global profile.
- **Artwork** includes 30 animated banners and 21 profile palettes. An uploaded banner takes priority. Removing it reveals your saved scene or the default Horizon. **Frames** previews 50 designs at profile and voice-list sizes. **Effects** offers 34 overlays plus None, and 36 display-name styles including Classic. **Entrance** lets you choose a global or per-server entrance sound that plays for other members when you enter a voice room. Coming online or joining a server stays silent. Choose a collection, preview your selections, then **Save changes**. Animations respect reduced motion and pause offscreen.
- Right-click a member in the voice list, call, roster or chat to see their avatar, banner, background, status and actions. Use **Shift+F10** on a focused member for keyboard access. Open their profile, message them, manage a friendship or copy their ID. In the same call, **Mute for me** and **User volume** change only your playback. Authorized moderators can also open a removal confirmation.
- Click a member in the roster or a name in chat to open their profile. The current owner of the first server can use **Grant VIP** and **Remove VIP** there. Royal, Eclipse and Prism are special looks for VIPs. Permanent VIPs can lend three friends 14-day passes from their profiles. No payment is required.
- Open **GIFs → Tenor** for trending GIFs or enter a search in any language. Click a GIF to send it. Your draft stays in the composer. The star keeps a copy in **My GIFs → Favorites** on this PC, and **Recent** lists the ones you sent. Lucid draws the picker itself. It reads the results from the Tenor website in a separate session without cookies and never opens a page, not even a hidden one. Only a GIF you send goes to the chat server, as an attachment of up to 8 MiB. Results and GIFs you have seen stay on this PC (up to 192 MiB), so the picker opens at once and works without a connection for them. If you use the picker, Lucid prepares it in the background after it starts. Availability of new results depends on access to Tenor and its page format. [Google retired the Tenor API](https://support.google.com/tenor/answer/10455265?hl=en) on June 30, 2026.
- **My GIFs** also has 40 original reactions available without Tenor. The other tabs include 320 stickers and 16 animated emoji. Star favorites, revisit recent items or choose **Add** to import artwork. Selecting a local tile sends it immediately. Use **Add reaction** on a message for animated super reactions.
- **Settings → Appearance** offers 21 app themes (Lucid and 20 more), accent and background tint controls and six window and tray icons. The desktop shortcut retains the installer icon.
- Use the gem beside the server name to assign or take back either of your two boosts. One boost adds 192 kbps to the voice channel settings. Two add 256 kbps. Reducing the boost count lowers the active ceiling until the boosts return.
- Open **Soundboard** in a call (or **Edit profile → Entrance**) to preview and play 71 synthesized sounds across Spooky, Violent, Rock, Heavy Metal, Rap, Hip Hop, Car Engine (V12, V8, V10, Turbo, Flat-6), Aircraft Jet Pass Over, Urban and Classic genres, or import up to five seconds of a custom clip. Camera blur and image backgrounds run on this device using the bundled segmentation model.

## Features and limits

- Persistent channels and DMs, messages up to 4,000 characters, typing, live unread badges, message search, pins, replies, edits, deletion, emoji reactions, files up to 1 GB and desktop notifications. Photos up to 50 MiB and GIFs up to 8 MiB open in the conversation. Photos above 8 MiB wait for a click. Larger files use a streamed transfer.
- Click a photo or GIF to open it over the whole window. Click, scroll, pinch or use **+** and **-** to zoom, drag to move, and use the arrow keys for the next one. **F** switches to full screen, **Esc** closes. Photos and GIFs you have seen are kept on the device (up to 512 MiB, oldest first out) and removed when you sign out or when the message is deleted.
- Member profiles, custom status, friend requests, server membership, owner and admin roles, channel creation and member removal with invite rotation.
- Group and direct calls, mute, deafen, per-person volume, camera, device selection, noise suppression, focused-window push-to-talk with a configurable key, stream focus and full screen.
- Live voice-server ping appears beside the call name. It refreshes every two seconds, even while muted or in text chat. A dash means no current reading.
- Select 720p, 1080p, 1440p or 2160p, 30 or 60 FPS and a 2–64 Mbps ceiling. Motion favors frame rate. Detail favors resolution. The overlay measures encoded or received video. Hardware and network conditions determine delivered quality.
- Designed for small groups. No third-party bot platform, mobile apps, paid features, public discovery, federated accounts or full Discord compatibility. There is no email recovery service. An administrator can reset a password, and the recovery key then brings the encrypted chats back.
- Messages, files, voice, cameras and screen shares are end-to-end encrypted from 1.0.61 on. The host administrator can still see who writes to whom and when, sizes, reactions and profiles. Messages from before and songs of the Music bot are not encrypted. See the [protocol and its limits](server/API.md#end-to-end-encryption-1056).

## Build and operate

Use Node 24, npm, Git for Windows and a Windows x64 build host. Run `npm ci`, `npm test`, `npm run typecheck`, `npm run format:check`, `npm run test:ui` and `npm run build`. The UI suite starts a local Vite fixture with a simulated desktop bridge and chat service. It uses Playwright's headless shell (`npx playwright-core install chromium-headless-shell`), or the executable selected by `DRIFTCALL_BROWSER`. Do not select the installed Chrome or Edge on your own PC: each launch counts as a failed Windows sign-in, and ten within ten minutes lock the account. The output is under `release/`. The frontend runs from local files with an isolated Electron preload bridge. The host, TLS certificate pin and update verification key are in `desktop/`. Only the public certificate and public verification key are in Git.

The server uses Node 24 with SQLite, WebSockets and a private LiveKit signaling endpoint. See [the API](server/API.md) and [deployment notes](ops/README.md). The voice and text data stores are independent of any other application on the host.

[Upgrade the chat service](ops/README.md#upgrade-to-107) before distributing 1.0.7. On the owner PC, run `npm run publish:windows -- <version>` with the next version number to build and publish a desktop update. Keep previous installers and their block maps in `release/` for [differential updates](ops/README.md#desktop-updates). The publisher signs a manifest with the local Ed25519 key, then uses OpenSSH to transfer the release files to the configured host. The server exposes the new manifest after the installer checksums match. Use `npm run publish:windows -- --upload-only` to retry the same transfer. GitHub source and release publication are separate from in-app updates.

The update signing key is outside the repository. It defaults to `~/.ssh/driftcall_release_ed25519.pem`. Set `DRIFTCALL_RELEASE_KEY` to use another path. Preserve the private key offline. Losing it or changing the pinned TLS identity requires redistributing a client that trusts the new identity.

See [release verification and test results](ops/VALIDATION.md) for measured frame rates, test conditions and untested hardware.
