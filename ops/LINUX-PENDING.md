# Linux releases on hold

The owner decided on December 28, 2026 not to publish Linux for now. Only Windows and Lucid Admin are released until the owner asks for Linux. Read this file before any release, and before any work on Linux.

| | Version |
| --- | --- |
| Last published Linux version | 1.0.50 |
| Newest Windows version when this was written | 1.0.60 |
| Core | 1.0.55 |

## While the hold lasts

- Do not attach Linux files to a GitHub release, do not run `npm run sign:linux` or `npm run publish:linux`, and leave `linux-latest.json` on the core at the last published Linux version.
- Pushing a version tag still starts the [Linux workflow](../.github/workflows/linux-release.yml). It builds and tests, and publishes nothing. Its packages are kept as a run artifact for a limited time. A failure there is worth a line below.
- Linux 1.0.50 keeps working with the newer core. The Linux client skips a GitHub release without `Lucid-<version>-linux-update.json`, and the website keeps offering the newest release that has Linux packages.
- **After every Windows release, add a section under "Missing on Linux".** Write what is new, what has to be checked on Linux, and every place where the code treats Linux differently.

## Known problem on Ubuntu 26.04

Found on January 1, 2027 with a build of 1.0.58 (gnome-keyring 50, gcr 3.41.2). After Escape in the system prompt for a locked keyring, Lucid stays on **Unlock your keyring** for at least 50 seconds instead of showing the sign-in page. The button **Sign in with password** is on that screen. The `dismiss` phase of `tests/keyring-smoke.sh` fails there every time and passes on Ubuntu 24.04 in the GitHub workflow. The cause is not known. Look at it before the next Linux release.

## Missing on Linux

### 1.0.60 (January 1, 2027)

A Support button after ten seconds of loading, with the Telegram account of the support. The loading window takes clicks only where its card is. The button is shared code, but the click area is **Windows only**: `shape` in [main.cjs](../desktop/main.cjs) does nothing on Linux, so the transparent part around the card still catches clicks there. Check:

- Whether `setShape` works for the transparent window under X11 and Wayland without a visible edge, and then turn it on. [launch-smoke.cjs](../tests/launch-smoke.cjs) measures this on Windows.
- **Open Telegram** opens the system browser from both packages while the launch screen is still there.

### 1.0.59 (January 1, 2027)

Limits for drawings and sounds in calls, honest links, pictures cleared on sign-out, Electron 45.8.3, and only Lucid's own files open in the app. [linux-update.cjs](../desktop/linux-update.cjs) now tries every server before GitHub. Check:

- The packaged app starts, because [own-files.cjs](../desktop/own-files.cjs) decides which `file:` addresses load. Try the AppImage and the deb, and the camera background and noise filter, which load unpacked files.
- An update from a server that sends wrong bytes continues on the next one. Only the Windows updater has a test for it.

### 1.0.58 (January 1, 2027)

The Lucid Diagnostic card is hidden in Settings. Linux 1.0.50 still shows it. No separate Linux part and nothing to check.

### 1.0.57 (December 29, 2026)

Animated Portal frames are drawn on a canvas by the motion clock. No separate Linux part. Check:

- The processor time of a chat with several Portal frames, and that the frames are sharp with a display scale of 125% and 150%.

### 1.0.56 (December 29, 2026)

The real focus of the window. [focus.cjs](../desktop/focus.cjs) does this on Windows only and keeps the answer of Electron on Linux. Check:

- Start Lucid at sign-in or after an update while another program is in front. If the Status Line keeps pulsing or a message in the open channel comes without a notification, Linux needs its own answer.

### 1.0.55 (December 29, 2026)

Decorations share one clock of 30 steps a second, and GIFs play only while they are on screen. No separate Linux part. Check:

- The processor time with frames, animated names and GIFs on a PC without video acceleration. Linux gains the most there.
- Losing and regaining the focus under Wayland. The decorations have to rest and continue.

### 1.0.54 (December 28, 2026)

Profile cards for the members of a call, fixed places for the call and the conversation, a column for the member list, and pictures that stay in their bubble. No separate Linux part. Check:

- The animated banners of several members during a call on a PC without video acceleration. They must not take processor time from the voice.

### 1.0.53 (December 28, 2026)

The Spotify setup starts with one button, and the Spotify icon is shown. No separate Linux part. Check:

- The setup reads the clipboard while Lucid is in the background. Wayland may refuse that to a window without focus. If it does, the copied Client ID has to be noticed when Lucid gets the focus back, and **I already have a Client ID** has to work.
- After the sign-in Lucid brings its window to the front. Wayland may only mark it.

### 1.0.52 (December 28, 2026)

New for members: server add-ons, the Music bot, Spotify with listening together, and the live song in profiles and member lists. A member on Linux 1.0.50 has no Add-ons section, does not hear the Music bot and sees no live songs.

The code is shared and has no separate Linux part, so nothing is known to be missing in the source. None of this has been tried in a Linux app with a person in front of it. Check:

- The keyring. The Spotify connection is saved in `spotify.bin` through the same [session store](../desktop/session-store.cjs) as the Lucid session. With a locked GNOME keyring the start must not freeze, and the connection must return after unlocking.
- The Spotify sign-in from both packages. The system browser has to open, and `http://127.0.0.1:43817/callback` has to reach Lucid.
- Playback of MP3, M4A, OGG, Opus, FLAC, WAV and WebM on the chosen output with PipeWire and with PulseAudio, and the distance to a Windows member in the same room.
- Closing the window during a song, with and without a tray.

Older differences, not new in 1.0.52: Linux shares no system audio with a screen share, see `setDisplayMediaRequestHandler` and the picker in [desktop/main.cjs](../desktop/main.cjs).

## When the owner asks for the Linux release

1. Compare with the last published Linux version: `git log --oneline v1.0.50..HEAD` and `git diff --stat v1.0.50..HEAD -- desktop src package.json`. Read every section above. The list may be incomplete, so trust the diff.
2. Find what lacks a Linux part, starting with `git grep -n -i "linux\|win32" -- desktop src`. Build the missing parts and add tests.
3. Run the checks from [Linux packaging](../README.md#build-and-test-on-linux), including the smoke tests for the packaged app, the audio and the locked keyring.
4. Build Linux from the same version as the newest Windows release if its code is unchanged since the tag. Otherwise raise the version for both. A Linux member on 1.0.50 updates directly to it, so its notes have to cover every version in between.
5. Copy the packages into `release/`, run `npm run sign:linux`, verify both signatures and digests, attach all four Linux files to the matching GitHub release and run `npm run publish:linux -- --core`.
6. Check with `node ops/verify-linux-update.cjs`, then change this file and the notice in [AGENTS.md](../AGENTS.md) to say that the hold is over.
