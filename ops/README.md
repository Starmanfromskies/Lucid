# Lucid operations (project name driftcall)

## Lucid Admin and call servers

The authoritative service remains the original chat host. A media node runs its own LiveKit and TLS gateway and reports to the core over an outbound authenticated WebSocket. The panel can also point both update feeds to an enabled node. Changing that setting leaves SQLite, attachments and identity on the original core. Preserve the core certificate and database in a real migration.

### Relay rollout

Use an x64 Ubuntu or Debian deployment with synchronized clocks and the existing IPv4 core on HTTPS 443 and LiveKit UDP 7882. Keep the core certificate and all node credentials. For the Admin build run `bash admin/build-turn.sh` on Linux with Go 1.24 or newer before packaging on Windows. The script tests the restricted listener and produces admin/lucid-turn.gz and admin/turn-notices.txt. Copy both files into the matching checkout if building on different hosts. Then use the Admin build commands below.

1. Drain important calls. In Admin 1.0.2 use **Servers → Upgrade core** with a verified host key. It checks the existing lockfile and certificate, saves the server and data under /var/backups/lucid-upgrade-*, checks a database snapshot and restarts chat. Verify the signed directory using `node ops/mirror-routes.cjs release/routes-test.json`. Check for the verified gateway count. The GitHub workflow mirrors only signed public entries on the lucid-routes branch. Trigger it manually after major changes if needed. The schedule requests refreshes every 15 minutes. Runners may start later. If GitHub cannot reach the core, retain a working bundled or cached gateway and restore mirror reachability. First use requires access to the core, at least one current seed or the signed mirror. A core outage affects all paths.
2. Select **Upgrade relay** on each existing Admin-managed gateway individually. This checks /opt/lucid-media, the stored endpoint and core certificate, and backs up the old gateway under /var/backups/lucid-relay-*. The restart affects traffic using this gateway. It leaves the LiveKit daemon running. Older installations with a different layout need a fresh Admin-managed gateway on a separate host. **Add server → Install** provisions relay service automatically. Registration alone does not install software.
3. Preserve the existing ports and allow both TCP and UDP to the additional TURN port printed by Admin. The port is also in /opt/lucid-media/service.env as TURN_PORT. Allow outbound TCP 443 and UDP 7882 to the core with return traffic. Do not expose local signaling. No firewall rules are changed. Verify lucid-turn and lucid-gateway with systemctl, the gateway health fields relay and turn, and the dashboard link count. A successful health check cannot prove inbound media access from a particular network.
4. Sign in with an isolated account from a network that cannot reach the core directly. Check the forwarding indicator on sign-in and in the workspace. Test messages, attachment integrity and reconnect. Join one room with a direct participant, publish audio and a moving screen both ways, and confirm the gateway in the call header. Test a second gateway and a network change. Do not repeat a send automatically after an ambiguous interruption. The service does not replicate the chat database. Gateways see network addresses, traffic volume and timing. Account and chat TLS terminates at the core.
5. Roll back a gateway by draining its calls, disabling the node, stopping lucid-turn and lucid-gateway and restoring the matching server directory, service.env, relay files and unit from its private snapshot. For a first relay upgrade disable the new lucid-turn service and remove only the newly installed unit and relay files. Run systemctl daemon-reload, restore the previous service states and check health before enabling the node. Revert the core last using the server snapshot and the existing recovery procedure. No new database migration is needed. A failed upgrade attempts to restore the previous code automatically.

For a local media test, run `tests/relay-smoke.cjs` with Linux Electron under Xvfb, a disposable LiveKit 1.14.0 process on loopback 17880 with UDP 7882 and a test key named lucidtest. Use an ephemeral LK_SECRET. Set CORE and TURN_IP to the same test interface IPv4, choose a free TURN_PORT in 18000–29999 and derive TURN_KEY using admin/turn.sh in a private staging directory. Start the decompressed test relay. Run once normally and once with `--tcp`. Expect received audio and video bytes on both clients and a selected relay candidate. Stop both isolated processes after the test. See [validation](VALIDATION.md) for measured results.

### Build and deploy

1. Use the root Windows toolchain. Run `npm.cmd ci` and `npm.cmd --prefix admin ci --omit=optional --ignore-scripts`. Run the root checks plus `npm.cmd --prefix admin test` and `npm.cmd --prefix admin run test:ui`. Use `npm.cmd --prefix admin run build` for the one-click setup. Use `npm.cmd --prefix admin run release` to build and sign using the existing release key. The panel has a separate version, Windows identity, profile and update cache filename. Keep private keys outside the checkout.
2. Install the full LucidAdmin setup under release/admin. Sign in with the first community owner's credentials. A pre-panel core offers an upgrade over SSH after checking ownership. Check the SSH fingerprint against a trusted console. Use root or a sudo user with the optional sudo password. This path expects the reference layout with a matching TLS certificate, production lockfile, service.env, DB under /var/lib/driftcall, Node 24, curl, OpenSSL and systemd. Schedule a maintenance window. Allow space for both the data folder and an extra verified database snapshot. The script stops chat, copies the service and data under /var/backups/lucid-upgrade-*, checks a SQLite snapshot, installs the server modules and checks /routes on restart. A failed upgrade attempts to restart the previous service. Sign in again after success. On custom layouts use the manual upgrade procedure below and include admin.mjs and fleet.mjs with the existing four server modules. Do not start node.mjs on the core.
3. For an additional server, choose an x86-64 Ubuntu or Debian machine with systemd 249 or newer, outbound HTTPS to the core, Node, GitHub and npm, and a public IPv4 address. A DNS A record must resolve directly to that address. In Servers → Add server enter the location, SSH host and port, public endpoint if different and either root or a user with sudo privileges. Confirm the fingerprint against the provider console. The panel stores accepted fingerprints in ssh-hosts.json. Investigate changes before editing the file. If root login fails, open the SSH key guide. Create an encrypted Ed25519 file on Windows and append the public key using the generated command in the provider console as the intended Linux user. Select that user in the form and provide the sudo password if needed. The encrypted private key stays on Windows. The same dialog accepts existing keys and shows progress without raw SSH output.

   The panel uses admin/prepare-node.sh. Missing system tools require working package mirrors and an apt plan with no removals or upgrades. The installer checks pinned runtime archives, creates private credentials, installs under /opt/lucid-media and runs two isolated systemd services. Occupied ports and the SSH port are excluded. TCP 443 (HTTPS), loopback 7880 (signaling), TCP 7881 and UDP 7882 (media) are preferred. Alternatives are in 18000–29999. The installer checks local sockets and tests binding without changing existing listeners. A startup failure after staging removes newly created units and moves the installation to a private failed directory for investigation. Existing media installations are preserved. Use Register a prepared node after a registration failure.

   The installer leaves firewall rules alone. Allow the public TCP and UDP ports shown in the log in both host and provider firewalls. Keep signaling private. Read /opt/lucid-media/ports for the four numbers in HTTPS, signaling, media TCP, media UDP order. Clients 1.0.11 and Admin 1.0.1 read the gateway port from the matching HTTPS URI in the node certificate returned by /routes. Older builds assume 443. Keep the original core available for them.
4. Confirm the node reports Online, then check Server settings → Call server in the upgraded client. Test a direct call with two devices and a group room. Compare HTTPS probe latency with actual call latency. Test microphone, camera, screen share, kick and blocked DMs. A successful HTTPS probe alone cannot establish that the UDP path works. The panel shows host-wide traffic counters since boot, including other services. Load is the one-minute OS load average. Memory and disk display used and total bytes.
5. Under Servers → Publish update, select the signed manifest in the matching updates directory. Repeat for both feeds on the target. The SSH account needs write permission in /opt/lucid-media/updates on new nodes or /opt/driftcall/updates on the core and older nodes. The panel verifies payload size, digest and signature and stages the payload before replacing the manifest. Admin uses admin-latest.json, LucidAdmin-Setup-<version>.exe and a separate signature context. Both applications use signed differential updates when a compatible previous build exists. Preserve the full NSIS installers and block maps under release/admin and release. A fallback called LucidAdmin-Full-<version>.exe travels with the admin delta. Admin reconstructs from %LOCALAPPDATA%/lucid-admin-updater/installer.exe and verifies the full digest before starting setup. An incompatible cache prompts before a full download. The optional reconstructed installer's full fallback still uses the host embedded at build time. For a permanent host move, publish a full client update or rebuild with the new core configuration before retiring that host.
6. Select Use for updates after publishing. Each upgraded app refreshes the directory at update check and can reuse its cached choice during an outage. A missing download falls back to the original host. Old clients and new installations still need the bootstrap host until they discover the new endpoint. Keep the original feed available through transition.

### Server add-ons, Music bot and Spotify

Needs core 1.0.52, Lucid 1.0.52 and Lucid Admin 1.0.14. Gateways need no upgrade for this.

1. Only Founder and Co-Founder have the add-ons at first. Open them for other roles or single members under **Roles & Feature Matrix**, group Server Add-ons. A role whose settings were saved earlier gets the same defaults.
2. An owner or admin of a server installs add-ons under Server settings, Add-ons.
3. For Spotify, the Lucid owner presses **Open Spotify** in the Spotify card once. Lucid copies the Redirect URI `http://127.0.0.1:43817/callback` and opens the page that creates an app. The owner pastes the address, ticks Web API, saves and copies the Client ID. While the card waits, Lucid reads the clipboard, checks a possible ID at Spotify so that the secret is never saved, stores it and opens the owner's own sign-in. Spotify has no way to create the app automatically. No client secret is needed. Everybody else only presses **Connect Spotify**. The owner of the app needs Spotify Premium.
4. In development mode Spotify answers only the owner of the app and up to five accounts added under User Management. Everybody else signs in but is refused, and Lucid shows that reason. A larger number needs an approval from Spotify.
5. Do not sell access to `addons.spotify`. Spotify's developer policy forbids it.

The tables `server_addons` and `music_tracks` are part of the regular backup. The songs are not. Copy `/var/lib/driftcall/music` together with `attachments`. Without the files the library still lists the songs, and playing them fails. An older core ignores both tables after a rollback.

### Subscriptions and activation codes

Needs core 1.0.50 and Lucid Admin 1.0.12. All of this is in the APP section.

1. Decide what is paid. Under **Roles & Feature Matrix** set those features to Locked for User and Enabled for the paid roles. Until then every feature stays free, and a subscription only adds a badge and the VIP looks. Locking a look also hides the ones members already saved. They return with the access.
2. Under **Subscriptions & Codes** choose a role, the days and the number of codes, then copy them. They are shown once. Unused codes can be cancelled.
3. The member enters the code in Lucid under Settings, My account. To add time without a code use **Per-User Access & Overrides**.
4. Upgrade each gateway with **Upgrade relay** as well. Until then it follows the sources in the voice token but does not check the stream quality or apply changes to a running call.

Lock 4K, 1440p or 1080p only when the core and every gateway run 1.0.51 or later. Version 1.0.50 trusts the size a client announces and can stop a member whose monitor is larger than the picture they send. See [validation](VALIDATION.md).

A role with active subscriptions or unused codes cannot be deleted. The tables are `subscriptions`, `activation_codes` and `pass_history` in the chat database, so the regular backup includes them. An older core ignores them after a rollback, and members fall back to their permanent role until the core is upgraded again.

### Recovery

Switch updates back to Core before disabling a selected server. Let active rooms drain. Disable or remove a node to stop assigning it. Removing it from the directory preserves the remote installation. On nodes provisioned by Admin 1.0.1 both services start on boot and restart five seconds after an exit. The lucid-recover.timer unit requests startup every minute, including after an explicit stop. For intentional maintenance run `sudo systemctl disable --now lucid-recover.timer lucid-gateway.service lucid-livekit.service` on that node. Restore with `sudo systemctl enable --now lucid-livekit.service lucid-gateway.service lucid-recover.timer`. Inspect the journal for both services and verify the ports before enabling the location again. For legacy media nodes check their original driftcall and drift-media unit files before stopping them. To recover chat, stop driftcall, restore the previous server directory from the matching private snapshot and start driftcall. Restore the entire paired data directory only after reviewing intervening writes. An old binary cannot enforce new suspensions, and rollback may require restricting access until corrected. Treat database backups as secrets because they contain node credentials. For a release rollback restore the previous matching manifest and payloads, then use a higher version for the next update.

## Current core address

Since December 23, 2026 the core runs on 91.240.95.70 with HTTPS and WebSockets on TCP 18443. Media uses TCP 7881 and UDP 7882. Ports 80 and 443 on that host belong to other services. Leave them alone.

- desktop/host.json carries the address, port and certificate pin. The certificate has a matching HTTPS URI. Clients, Admin and the compact updater all read the port from there.
- LiveKit is limited to the public card with `rtc.interfaces.includes` in /etc/driftcall/livekit.yaml. With the tunnel card included, it received UDP checks and never answered, so calls fell back to TCP.
- The previous host, 77.237.73.179, no longer runs the core. `lucid-forward.service` ends TLS there with the old pinned certificate and continues to the new core, which keeps versions up to 1.0.46 working. `driftcall.service` is masked on it because a second running core would split the chat database. Keep that host until every client has updated, then erase the old TLS key from it.
- UDP flows that the core opens towards Frankfurt are cut after about 15 packets. This was measured from both core hosts on December 23, 2026. Calls then connected through that relay without audio. `lucid-media-rule.service` loads [media-relay.nft](media-relay.nft) from /etc/driftcall, so LiveKit answers a Frankfurt relay port only after that port has sent something. With the rule, relayed test calls carried audio with no loss. Change the address in that file if the gateway moves. To remove the rule, run `systemctl disable --now lucid-media-rule`.
- From Iran, TLS connections to the Frankfurt gateway on port 18000 were reset, also from both core hosts. Connections from Frankfurt to the core work. Clients in Iran need the direct route or a gateway they can reach.
- The website also runs on the new host since December 23, 2026, as `lucid-site.service` on TCP 8080 behind ArvanCloud. See [Website](#website). The copy on the previous host keeps running until the ArvanCloud origin points to 91.240.95.70. To see which host answers, compare `fetched_at` in https://lucidapp.ir/releases.json with /opt/lucid-site/releases.json on each host.
- Lucid Admin 1.0.10 ships server modules 1.0.45 and offers them as an upgrade to any core with different files, including a newer one. On December 23, 2026 this put 1.0.45 over 1.0.47. Use Admin 1.0.11 or later. It leaves a newer core alone, and its upgrade scripts stop before the first change when the installed version is newer. To go back on purpose, restore the server folder from /var/backups/lucid-upgrade-*.
- Relays accept calls for one core address. After a core move, set `CORE` in service.env and turn.env and replace core.crt on every gateway.

## First installation

The reference server is Ubuntu 24.04 x64 with systemd. The client talks to the IP in desktop/host.json. It checks the public TLS certificate bundled in desktop/server.crt. A browser without that certificate will not automatically trust the service.

1. Fetch the [Node 24.20.0 x64 archive](https://nodejs.org/dist/v24.20.0/node-v24.20.0-linux-x64.tar.xz) as node.tar.xz and the [LiveKit 1.14.0 archive](https://github.com/livekit/livekit/releases/download/v1.14.0/livekit_1.14.0_linux_amd64.tar.gz) as lk.tgz into a private staging directory. The checked hashes are in prepare.sh.
2. On a new machine run `bash prepare.sh <public-ip> [--deploy-key <publisher-key.pub>] [--firewall]` as root from that directory. It creates a service account, the restricted `driftcall-deploy` [publishing account](#publishing-account), the backup folder /var/backups/driftcall, runtime, fresh TLS identity, media credentials and a first-use invitation. `--deploy-key` authorizes one OpenSSH public key for publishing. `--firewall` is described in step 4. Existing deployments retain /etc/driftcall and /var/lib/driftcall. Restore the original certificate and key for existing clients.
3. Place server/*.mjs, server/*.mts (without types.d.mts and features.d.mts) and server/package*.json in /opt/driftcall/server. Set `PATH=/opt/driftcall/runtime/bin:$PATH` and run `npm ci --omit=dev --ignore-scripts` in that directory. Install driftcall.service and drift-media.service into /etc/systemd/system. Run `systemctl daemon-reload` then `systemctl enable --now drift-media driftcall`. Then set up [database backups](#database-backups).
4. The Node service owns TCP 443. LiveKit signaling is on loopback TCP 7880. Media uses UDP 7882 with TCP 7881 fallback. See [LiveKit ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/). Keep unrelated services on their existing ports. prepare.sh changes no firewall rules unless you pass `--firewall`. With the flag it enables ufw, denies other incoming traffic and allows only SSH (TCP 22, or `SSH_PORT=<port>`), 443/tcp, 7881/tcp and 7882/udp. Leave the flag out on a host that runs other services, or open their ports first.
5. On a fresh deployment, copy the public certificate to desktop/server.crt, update the fingerprint and host in desktop/host.json and allowed connections in index.html. Supply a matching Ed25519 release verification key and protect the private key separately. Deliver the first invitation privately to the owner or place only its value in the owner profile at %APPDATA%/Driftcall/owner-invite. The app removes this file after successful sign-in.
6. Verify `curl --cacert desktop/server.crt https://<public-ip>/health` returns a true ok value. Test registration in an isolated database, then check text, audio and a moving test window with two clients. Read actual received FPS in the overlay. No live owner registration is needed for this test.

## Upgrade to 1.0.7

Upgrade the chat service first. The desktop client uses new account, blocking, channel management and profile actions. Existing 1.0.6 clients can use the updated service. Keep the current TLS identity, service.env, LiveKit service and media configuration. Do not rerun prepare.sh on an existing installation.

1. On the Windows build PC run `npm ci`, `npm run typecheck`, `npm test` and `npm run test:ui`. Stage the four server modules and both package files in a private folder on the host. Check the installed Node 24 runtime and available space for both the snapshot and release files.
2. As an administrator, keep the old server directory and update manifest in a private recovery directory. Stop driftcall briefly and copy the entire data directory, including SQLite sidecar files and attachments. Use the actual DB location from service.env. Confirm `PRAGMA integrity_check` returns `ok` and `PRAGMA foreign_key_check` returns no rows on the copied database.
3. Replace index.mjs, store.mjs, customization.mjs and livekit.mjs together. Use root ownership and mode 0644. The production package files are unchanged from 1.0.6. For a different baseline, stage dependencies using the production lockfile and the command in First installation. Start driftcall. Startup adds blocks and id_counters without rebuilding existing tables. The counters keep deleted IDs out of later server and channel allocations.
4. Check `systemctl is-active driftcall drift-media`, the pinned HTTPS health response and the new tables. An installer GET with `Range: bytes=0-3` should return HTTP 206 with four bytes. Set [upload limits](../server/API.md#storage-limits) in service.env if needed. Install and verify the [backup timer](#database-backups) separately.
5. Publish the Windows setup and block map in GitHub Releases. Label the smaller optional payload `Driftcall-Update-<version>.exe` there. Publish the signed in-app files using the distinct host filenames below. Verify the public download hashes and the live manifest.

If validation fails before rollout, stop driftcall, restore the previous server modules and dependencies, and start it again. The 1.0.6 server ignores the new tables and cannot enforce blocks or serve the new account actions. Withhold the client rollout or withdraw the manifest until the service is corrected. Restoring older data discards intervening changes. Restore a database and its matched attachments only when necessary.

## Desktop updates

### Release a Windows version

The owner calls this method **Portal Update** («آپدیت پورتال»). It is separate from Lucid Portal, which delivers live content without a new version.

The building PC sends the small update only. The update host and GitHub build the full installer from the previous one, so nobody uploads 150 MB.

1. Raise the version, write `release/notes-<version>.md` and run the tests.
2. `npm.cmd run release:windows` builds the installer, the small update and the signed manifest in about a minute.
3. Commit, push `main` and push the tag `v<version>`. The tag also starts the [install check](../.github/workflows/windows-install.yml), which updates the previous version on a fresh Windows machine and compares every installed file.
4. `npm.cmd run ship:windows` sends the update to the core and a draft to GitHub at the same time. The [workflow](../.github/workflows/windows-release.yml) adds `Lucid-Setup-<version>.exe` to the draft, makes it public and refreshes the website. The command ends after the installer on GitHub has the SHA-256 of the local build.
5. `node ops/verify-update.cjs` checks the live manifest.

Every version also ships for Linux. Build it with `bash ops/build-linux.sh` at the same time as step 2, and sign and publish it in the order of [AGENTS.md](../AGENTS.md). Measured on January 1, 2027 with 1.0.60: the steps of the earlier Linux build took about 155 seconds and the copy of both packages 31 more. The same work now takes 50 to 75 seconds in all, and a quick build of an edit 15 seconds. Most of the old time was the compression of the Debian package on one core and the keyring checks one after another.

Build on the PC and not on GitHub: the build takes about 40 seconds here, and a fresh GitHub machine needs more than three minutes. The signing key also stays on this PC.

Measured on December 28, 2026: a small code change made a 0.5 MB update. The first update to the new packaging is about 29 MB, because the files inside the installer are arranged differently once. A new Electron version changes most of Lucid.exe and is large as well.

Starting with 1.0.8 the installed application is Lucid. Publish the full setup and block map on GitHub as `Lucid-Setup-<version>.exe` and `Lucid-Setup-<version>.exe.blockmap`. The optional compact download is `Lucid-Update-<version>.exe`. Keep the original `Driftcall-Setup-` filenames in the local build archive and on the update host for compatibility with existing clients and delta builds. Rename downloaded GitHub pairs back to this prefix when restoring the archive. If the SSH host key is kept in a dedicated known_hosts file, set `DRIFTCALL_KNOWN_HOSTS` to its path before publishing.

On Windows x64, `npm run release:windows` builds the complete installer and block map in `release/`. Earlier installers are not needed on the building PC. [bases.cjs](bases.cjs) loads the block maps of all public versions from GitHub, about 150 KB each, into `release/bases`. The maps of Lucid Admin are in [ops/bases](bases/index.json). Commit that folder after each Admin release. The compact updater uses the .NET Framework compiler in `%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319` and the Windows .NET Framework runtime.

- [The delta builder](delta.cjs) covers every published version that shares at least a quarter of the installer, back to 1.0.6. The update contains the bytes the previous version lacks and, for each version, the list of parts to copy. A member on an older version fetches the few remaining parts from the full installer on the update host by range request. Installers of earlier versions in `release/` are used to test the result. With no suitable base the release uses the full installer.
- Keep `differentialPackage: "store-asar"` and `asarUnpack` in package.json. The first keeps app.asar uncompressed inside the installer, so a change does not alter everything behind it. The second keeps the large WebAssembly files and the stickers out of it, so the installer grows by 5 MB and not by 43 MB. Files in app.asar.unpacked are not covered by the integrity check of Electron.
- Distribute the **full** `release/Driftcall-Setup-<version>.exe` for fresh installations. The separate `release/updates/` directory contains the signed manifest and its payload under the filename understood by existing clients. A compact release also includes `Driftcall-Full-<version>.exe` for recovery. Publish all of these host files together with the manifest last. The restricted publisher does this and lets [the receiver](receive-release.cjs) build the full file from the previous one. If the host has an older receiver or lacks the previous release, the publisher sends the full file. Never replace the compact payload with the same-named GitHub installer.
- The client verifies the Ed25519 manifest, payload length and SHA-256. [The compact updater](Update.cs) checks the SHA-256 of `%LOCALAPPDATA%\driftcall-updater\installer.exe` cached by NSIS. It reconstructs the new setup in a temporary file. Missing parts come over certificate-pinned HTTPS. An unknown or damaged installer in the cache prompts for the full download. Both paths check the expected full size and SHA-256 embedded in the signed payload before launching NSIS.
- Both release scripts let Microsoft Defender scan the small update without removing it. If Defender refuses it, the complete installer is published instead. Defender's cloud can still change its mind later: the small update to Admin 1.0.14 was published on December 28, 2026 and refused as `Trojan:Win32/Wacatac.B!ml` a few hours later, while the complete installer was clean. The files have no Authenticode signature, which makes such guesses more likely. Members install the complete installer in that case. Never ask them to turn Defender off or to add an exclusion. A false alarm can be reported at https://www.microsoft.com/wdsi/filesubmission.
- Run `node ops/verify-update.cjs --download` to verify the published payload without installing. For **compact builds only**, the staged executable accepts `--verify <earlier full setup> [<new full setup>]` and `--verify-full`. Both check the final hash and exit without installing. The first takes missing parts from the second file, or else from the application host. The latter downloads the complete fallback from there. Exit 0 means success. A normal NSIS setup does not support these verification switches.
- Keep each previous manifest with all matching payloads for rollback. Restoring it stops the new rollout. Already updated clients require a higher version for corrections. No chat or media service restart is needed.
- The 1.0.7 client saves an interrupted download as a digest-specific .part file in the temporary folder. A retry requests the remaining bytes. A full HTTP 200 response restarts from zero. The compact updater can resume its own full fallback twice during a run. Both paths verify the entire file.
- From 1.0.7 the client starts the downloaded updater with a visible window, so the compact updater's prompts and the NSIS progress appear on screen. Earlier clients started it hidden.
- The Windows build sets Electron fuses through `build.electronFuses` in package.json. `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect` have no effect on the installed app, and Electron loads only the bundled app.asar after checking its embedded integrity hash. Check a build with `npx @electron/fuses read --app <win-unpacked>/Lucid.exe`. Debug with `npm run dev`, which uses the unmodified Electron from node_modules.

## Website

lucidapp.ir offers the Windows and Linux downloads. `lucid-site.service` runs [serve.mjs](lucidapp-site/serve.mjs) from /opt/lucid-site on Node 24, with `PORT=8080 HOST=0.0.0.0 SITE_CACHE=1`, behind ArvanCloud.

- `lucid-site-sync.timer` fetches `index.html`, `signup.html`, `assets/site.js`, `assets/signup.js`, `assets/password-proof.js`, `robots.txt`, `sitemap.xml`, `assets/og.png` (picture of shared links) and `assets/icon-180.png` from `main` and the release list from GitHub every five minutes. [deploy-lucidapp-site.sh](deploy-lucidapp-site.sh) installs it. A push to `main` therefore changes the live page. Raise the `?v=` number of `site.js` in `index.html` with every change to the script, because the CDN and browsers keep the old address for an hour. The sync keeps the old file when `index.html` has no `data-i18n=` or `site.js` has no repository name.
- `/download/windows` leads to the full installer of the published version in the update folder of the core on the same host (`DOWNLOADS`, by default /opt/driftcall/updates). It leads to GitHub when that file is missing. The page shows this direct download first, because GitHub may be out of reach in Iran. The Linux packages named in linux-latest.json are offered the same way. Nothing has to be copied for a release.
- Title, description and share texts are in the head of `index.html`, the English ones in `data-en`. `serve.mjs` puts those in place for `/?lang=en`. The questions in `#structured-data` must say the same as the page, and the site test checks that.
- https://lucidapp.ir/signup makes accounts and /login says that sign-in happens in the app. The browser turns the password into the proof of [passwordKey.cjs](../desktop/passwordKey.cjs) in a worker and sends username, email and proof to `/api/register`, after `/api/email-code` had the core mail a code to the address. `serve.mjs` passes only these two requests on to the core on the same host (`CORE_PORT`, by default 18443), compares its certificate with `core.crt` beside it, a copy of desktop/server.crt, and returns a code that works once within 15 minutes. The page opens `lucid://signin?code=…` with it, so the app signs in without the password. Each visitor may make 10 accounts an hour. The visitor address is the `ar-real-ip` header, used only for requests from the ArvanCloud ranges in `serve.mjs`. For the core all of them come from one address, so its own limit of 60 new accounts an hour holds for the whole website. A core without the `email` column ignores the address, so update the core first. Raise the version in `signup.js` and `signup.html` together.
- The core sends these mails over SMTP with TLS on port 465. Set `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS` and `MAIL_FROM` in /etc/driftcall/service.env. Without them nobody can sign up on the website. The DNS of lucidapp.ir needs the SPF and DKIM records of the mail service.
- The sync leaves `serve.mjs` and `core.crt` alone. Copy that file yourself after a change and restart the service.
- [tests/site.test.mjs](../tests/site.test.mjs) checks both files, the translations and the server.

### Retired web version

Versions 1.0.34 to 1.0.48 also ran in a browser at https://lucidapp.ir/app/. The owner retired it on December 24, 2026. From 1.0.49 releases carry no `Lucid-Web-*.zip`, and the source is only in the tag `v1.0.49` and earlier.

On a website host it consists of `lucid-web.service` on 127.0.0.1:4380, `lucid-web-sync.timer`, /opt/lucid-web and the proxy rules in the old `serve.mjs`. Look first, then take it offline:

```powershell
ssh root@<website host> "curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/retire-lucid-web.sh | bash -s -- --check"
ssh root@<website host> "curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/retire-lucid-web.sh | bash"
```

[retire-lucid-web.sh](retire-lucid-web.sh) copies the old server to /var/backups/lucid-web-retired-*, installs the current [serve.mjs](lucidapp-site/serve.mjs) from `main` and stops both web units. It restores the old server if the website does not answer. It erases nothing and prints the command that brings the web version back. Run it on every host that serves lucidapp.ir.

Expected afterwards: https://lucidapp.ir/ answers 200, https://lucidapp.ir/app/ answers 410 with a short notice, and https://lucidapp.ir/health answers 404. Installed copies remove their own service worker and cache from `/app/sw.js`. Signed-in web users keep their account and messages and continue in the desktop app.

Run on 91.240.95.70 on December 24, 2026, with no web user connected. The public addresses answered as above, the core stayed up, and the backup is in /var/backups/lucid-web-retired-20261223-222606 (UTC). In Chrome, a page with the 1.0.48 service worker installed lost the worker, its cache and the saved web session on the first visit. The previous host, 77.237.73.179, still runs its own copy on port 8080. No domain points to it.

## Publishing account

### Restricted publisher on Windows

Run `npm.cmd --prefix admin ci --omit=optional --ignore-scripts` first. The publisher uses the existing SSH fingerprint trusted through Lucid Admin on port 22. Run `node ops/publisher.cjs setup` from the repository root to generate a dedicated Ed25519 key protected with Windows DPAPI for the current user under %LOCALAPPDATA%/LucidPublisher. This writes release/register-publisher.sh with only public material and the signed release receiver. Review it, then use an interactive OpenSSH prompt with verified host identity to send that file once to `root@<core>` over stdin for `bash -s`. Verify the registration success message. The script checks the core certificate, enables write access to updates for driftcall-deploy and appends a restricted key with a forced command. It preserves unrelated SSH keys. The receiver only accepts signed releases and never provides an interactive shell.

Build both products first. Use `npm.cmd run publish:windows -- --upload-only` for Lucid and `npm.cmd run publish:admin` for Admin. Each upload needs the Windows user profile, the matching host fingerprint, a locally verified release and access to the release signing key. The server verifies both signatures and the checksums before replacing each feed. It builds the full installer from the previous one when it can. The core has had the receiver for this since December 28, 2026. Another host registered before that needs the new [receiver](receive-release.cjs) for that: run `node ops/publisher.cjs setup` and register again as above, or replace receive-release.cjs as root. Until then the publisher sends the full installer. Future uploads from this profile use the restricted key without prompting for root. To revoke, remove just the matching lucid-release-only line from the deploy account's authorized_keys and retire the matching local DPAPI profile. Never commit a profile or signing key.

### Legacy publisher

With no registered local profile or with an explicit override, `npm run publish:windows` connects as the account in `DRIFTCALL_DEPLOY_USER`. Without it, publishing uses `root` as in earlier releases. `driftcall-deploy` owns no service files. Through the `driftcall-deploy` group it can write /opt/driftcall/updates (mode 2775, owner root) and nothing else in the service tree. Server code updates and restores still need an administrator account.

To switch an existing host, run these commands as root. Replace the placeholder with the publisher's public key, for example the contents of `~/.ssh/id_ed25519.pub`. The `restrict` prefix turns off port forwarding, agent forwarding and terminals for that key.

```sh
useradd --create-home --user-group --shell /bin/bash driftcall-deploy
install -d -m 0700 -o driftcall-deploy -g driftcall-deploy /home/driftcall-deploy/.ssh
printf 'restrict %s\n' '<ssh-ed25519 AAAA... publisher>' > /home/driftcall-deploy/.ssh/authorized_keys
chown driftcall-deploy:driftcall-deploy /home/driftcall-deploy/.ssh/authorized_keys
chmod 0600 /home/driftcall-deploy/.ssh/authorized_keys
chgrp -R driftcall-deploy /opt/driftcall/updates
chmod 2775 /opt/driftcall/updates
```

Existing files in the folder keep mode 0644. The account replaces them by renaming new files over them, which needs write access to the folder only. On the publishing PC, select the account in PowerShell and confirm it can write the folder without changing it:

```powershell
[Environment]::SetEnvironmentVariable('DRIFTCALL_DEPLOY_USER', 'driftcall-deploy', 'User')
$env:DRIFTCALL_DEPLOY_USER = 'driftcall-deploy'
ssh driftcall-deploy@<public-ip> 'test -w /opt/driftcall/updates && echo writable'
```

The expected output is `writable`. The next `npm run publish:windows -- <version>` then uploads as driftcall-deploy. `npm run publish:windows -- --upload-only` re-sends the release already in `release/updates/` if you want an end-to-end check. To roll back, remove the variable with `[Environment]::SetEnvironmentVariable('DRIFTCALL_DEPLOY_USER', $null, 'User')` and open a new terminal. The server-side group permission can stay.

## Maintenance and recovery

Version 1.0.5 adds shared server quality. Install `server/store.mjs` and `server/customization.mjs` together over the 1.0.3 backend before distributing updated clients. Keep the prior files and a consistent private SQLite snapshot. Restart `driftcall.service` and check HTTPS health. The media service needs no restart. Verify the new `server_quality` table and the [two-profile checks](VALIDATION.md). Existing voices keep their explicit channel rates. Stream defaults remain personal until an owner or admin saves a preset.

For a server rollback to 1.0.3, stop the chat service, take a fresh snapshot and restore both prior modules. Convert any zero inheritance markers to positive channel rates before restarting the older code. The following statement materializes the saved server rate for those rows. The previous server applies its usual boost cap. Channels without a settings row return to the older 64 kbps default. Leave `server_quality` intact for a future upgrade.

```sql
UPDATE channel_settings
SET audioBitrate=coalesce((
  SELECT q.audioBitrate FROM channels c JOIN server_quality q ON q.serverId=c.serverId
  WHERE c.id=channel_settings.channelId
),64)
WHERE audioBitrate=0;
```

Version 1.0.3 adds `server/customization.mjs` alongside `index.mjs` and `store.mjs`. Install all three together. The server creates the additional SQLite tables on startup. Profile images and files up to 8 MiB stay in SQLite. Larger attachments use the `attachments` directory beside the configured database. The service creates that directory on demand. Include it with the database in a consistent snapshot. Track free disk space, especially on hosts with multiple large uploads. To roll back the server, restore the previous code files together and restart the chat service. Keep the new tables and attachments intact. Older servers cannot serve large files or profile artwork.

- Inspect `systemctl status drift-media driftcall` and service logs. Track space for both SQLite and the attachments directory. Use the [daily snapshots](#database-backups) or stop the service before copying the database and WAL files. Store database copies, TLS material and service.env outside Git.
- For a server update keep the previous server directory, package lock and consistent database snapshot. Install dependencies from the new lock, restart driftcall and check health. To roll back, restore the previous server directory and restart it. Restore data only after reviewing changes made since the snapshot.
- Publishing a desktop version does not restart the chat service. To withdraw an update, restore the previous signed latest.json with its matching installer. Already updated clients only accept a higher version, so ship the corrected code with a new version.
- Windows Authenticode and the in-app Ed25519 signature serve different purposes. This build verifies the in-app manifest and SHA-256 after download. It does not have a public Authenticode certificate.

## Database backups

[backup.mjs](backup.mjs) copies the chat database with the SQLite backup API in one read transaction, so the snapshot reflects one moment while the chat service keeps running. It converts the copy to a single self-contained file, runs `PRAGMA integrity_check` and only then renames it to `driftcall-<UTC time>.sqlite`. It keeps the newest 14 snapshots and deletes older files that match that name pattern only. A failed run leaves the previous snapshots in place and exits with status 1.

Install it once as root from a folder containing the three files from `ops/`:

```sh
install -m 0644 backup.mjs /opt/driftcall/backup.mjs
install -d -o driftcall -g driftcall -m 0700 /var/backups/driftcall
install -m 0644 driftcall-backup.service driftcall-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now driftcall-backup.timer
systemctl start driftcall-backup.service
journalctl -u driftcall-backup.service -n 5 --no-pager
```

The log should end with `Saved /var/backups/driftcall/driftcall-<time>.sqlite (<bytes> bytes). Kept 1, removed 0.` The timer runs daily at 03:30 server time with up to 20 minutes of random delay. It catches up after downtime. `systemctl list-timers driftcall-backup.timer` shows the next run. Change `KEEP`, `DB` or `BACKUP_DIR` in the service file, or run `node /opt/driftcall/backup.mjs --db <file> --dir <folder> --keep <count>` by hand as the driftcall user.

- **Attachments are separate.** Files over 8 MiB live in `/var/lib/driftcall/attachments`, outside the database. Copy that directory after each snapshot, for example with `rsync -a /var/lib/driftcall/attachments/ <backup-host>:driftcall/attachments/`. Leave out `--delete` so files referenced by older snapshots stay available. Do the same with `/var/lib/driftcall/music`, the songs of the Music bot.
- Snapshots stay on the same disk as the database. They protect against mistakes and damaged files, not disk loss. Copy them to another machine regularly. They contain every message, every attachment up to 8 MiB, profiles and session hashes, so keep them private.

To restore, run as root on the server:

```sh
systemctl stop driftcall
install -d -o driftcall -g driftcall -m 0700 /var/lib/driftcall/before-restore
mv /var/lib/driftcall/chat.sqlite* /var/lib/driftcall/before-restore/
install -o driftcall -g driftcall -m 0600 /var/backups/driftcall/driftcall-<time>.sqlite /var/lib/driftcall/chat.sqlite
rsync -a <attachment-copy>/ /var/lib/driftcall/attachments/
chown -R driftcall:driftcall /var/lib/driftcall/attachments
systemctl start driftcall
```

Move the `-wal` and `-shm` files aside together with the old database, as the `mv` above does. A leftover WAL file from the old database must never meet the restored file. Check `curl --cacert desktop/server.crt https://<public-ip>/health` and sign in with a test account. Messages, accounts and sign-ins created after the snapshot are gone. Clients signed in after the snapshot return to the sign-in screen. Attachments missing from the copied directory fail to download. Extra files are harmless. Delete `before-restore` only after reviewing the result. The media service needs no restart.
