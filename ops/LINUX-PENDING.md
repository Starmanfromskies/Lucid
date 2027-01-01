# What is new for Linux members

The owner ended the hold on Linux releases on January 1, 2027. Every release now ships for Windows and Linux, in the order of [AGENTS.md](../AGENTS.md). This file lists what the last published Linux version lacks and what is still unchecked.

| | Version |
| --- | --- |
| Last published Linux version | 1.0.62 |
| Newest Windows version when this was written | 1.0.62 |
| Core | 1.0.58 |

The first Linux release after 1.0.50 was 1.0.61. Publishing needs the packages from `bash ops/build-linux.sh` of the released commit.

## The keyring prompt on Ubuntu 26.04

After Escape in the system prompt for a locked keyring, Lucid stayed on **Unlock your keyring**. Cause, found on January 1, 2027: from gnome-keyring 50 the keyring also answers the secret portal of the desktop. Chromium asks both, so the system opens a second, equal prompt as soon as the first one is dismissed, and Lucid waits for that one. Lucid encrypts nothing with the portal key. The switch `DbusSecretPortal` in the `disable-features` list in [main.cjs](../desktop/main.cjs) turns that second question off. With it all five phases of `tests/keyring-smoke.sh` pass on Ubuntu 26.04 with the packaged app. Without it `dismiss` fails every time.

## Checked on January 1, 2027

On Ubuntu 26.04 with the code of 1.0.60, on a virtual X11 display and without a signed-in member:

- The installed files of the Debian package, the unpacked AppImage and the AppImage started directly all show the sign-in screen. The camera files load from the unpacked folder, and a file outside Lucid stays blocked (1.0.59). The Debian package was unpacked and not installed with dpkg.
- An update whose first server sends wrong bytes continues on the second one and installs the right file (1.0.59). GitHub was not asked.
- All noise filters of the packaged app give sound without gaps at ten sample rates.
- Closing the window without a tray ends Lucid (1.0.52, without a song).
- The start, the update prompt, XDG autostart and the locked keyring, in every release build.

## Still to check by a person

- **Launch window (1.0.60).** `setShape` works under X11: clicks beside the card reach the window behind it. Two things are open before it may be turned on for Linux. An empty list removes the whole window on X11 instead of the limit, so the end of the animation needs the full size as a region. And nobody has looked at it under Wayland, which Ubuntu uses. Until then the transparent part around the card still takes clicks on Linux.
- **The encryption key (1.0.61)** is kept through the keyring. After an update and after unlocking a locked keyring, old encrypted messages have to open without the recovery key and without a new sign-in.
- **Open Telegram** on the launch screen opens the system browser from both packages (1.0.60).
- The processor time and the sharpness of Portal frames, animated names, banners and GIFs on a PC without video acceleration, and at 125% and 150% scale (1.0.54, 1.0.55, 1.0.57).
- Losing and regaining the focus under Wayland: decorations rest and continue (1.0.55). [focus.cjs](../desktop/focus.cjs) works on Windows only. Start Lucid while another program is in front. If the Status Line keeps pulsing or a message in the open channel brings no notification, Linux needs its own answer (1.0.56).
- The Spotify setup under Wayland: reading the clipboard in the background, coming to the front after the sign-in, and the browser reaching `http://127.0.0.1:43817/callback` (1.0.52, 1.0.53). The connection is saved like the session and must return after unlocking the keyring.
- The Music bot with MP3, M4A, OGG, Opus, FLAC, WAV and WebM on PipeWire and PulseAudio, its distance to a Windows member in the same room, and closing the window during a song with and without a tray (1.0.52).
- **The sign-in link of the website (1.0.63).** Only the Debian package registers `lucid://` with the system. Sign up on lucidapp.ir with the installed package and check that the link opens Lucid, also while it is already running. With the AppImage the link may do nothing, and people sign in with their password.
- Updating an installed 1.0.50 to the new version with each package.

Linux shares no system audio with a screen share. That is an older difference, see `setDisplayMediaRequestHandler` and the picker in [main.cjs](../desktop/main.cjs).

## New since 1.0.50

- 1.0.52: server add-ons, the Music bot, Spotify with listening together, and the live song in profiles.
- 1.0.53: one button for the Spotify setup.
- 1.0.54: profile cards in calls and fixed places for the call and the conversation.
- 1.0.55 to 1.0.57: lighter animations, and GIFs that play only on screen.
- 1.0.58: the Lucid Diagnostic card is hidden in Settings.
- 1.0.59: limits for drawings and sounds in calls, honest links, Electron 45.8.3, and only Lucid's own files open in the app.
- 1.0.60: Support on a slow launch.
- 1.0.61: end-to-end encryption of messages, files and calls. Older versions cannot join calls anymore.
- 1.0.62: the new look, Friends as one page, server picture and bio, and the seen count. Nothing in it is special to Linux.
- 1.0.63: sign-up on the website, the sign-in link and the new sign-in page.
