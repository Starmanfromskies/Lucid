# Driftcall v1

Send JSON POST `/api/<action>` with `Authorization: Bearer <token>` after login. Returns JSON, {} by default, or {error:string} for HTTP errors. On authenticated routes HTTP 401 means the session expired. A failed login also returns 401. A wrong current password returns 403 so clients keep their session. IDs are positive numbers and timestamps are Unix milliseconds.

Deploy this server before distributing the 1.0.7 client. Older clients keep working against it. The 1.0.7 client relies on the actions marked 1.0.7 below.

```ts
type Look = Partial<Record<'displayName'|'status'|'bio'|'pronouns'|'avatar'|'banner'|'background'|'accent'|'color'|'nameStyle'|'decoration'|'effect'|'scene',string>>
type RoleBadge = {id:string, name:string, badgeStyle:string, badgeEmoji:string, badgeText:string, badgePlacement:'hidden'|'profile'|'everywhere', badgeSize:'compact'|'standard'|'prominent'}
type FeatureState = 'enabled'|'locked'|'disabled'|'hidden'
type User = Look & {id:number, username:string, displayName:string, status:string, vip:boolean, role?:RoleBadge|null, joined?:number, online:boolean, voiceId:number|null, streaming:boolean, muted:boolean, deafened:boolean}
type Role = 'owner'|'admin'|'member'
type StreamQuality = {height:720|1080|1440|2160, fps:30|60, mbps:2|4|6|8|12|16|24|32|48|64, priority:'motion'|'detail'}
type Quality = {audioBitrate:number, stream:StreamQuality|null}
type Channel = {id:number, name:string, type:'text'|'voice'|'dm', topic?:string, audioBitrate?:number, usesServerBitrate?:boolean}
type Server = {id:number,protected?:boolean,name:string,invite:string,quality:Quality,channels:Channel[],members:{userId:number,role:Role,look?:Look}[],boosts:number[]}
type Message = {id:number,channelId:number,userId:number,text:string,createdAt:number,editedAt:number|null,pinned:boolean,replyTo:number|null,reactions:{emoji:string,userIds:number[]}[],file:{name:string,size:number}|null}
type State = {me:number,ownerId:number,canShare:boolean,features?:Record<string,FeatureState>,passes:{userId:number,expires:number}[],passUntil?:number,users:User[],servers:Server[],dms:{userId:number,channelId:number,readOnly?:boolean}[],friends:number[],incoming:number[],outgoing:number[],blocked:number[]}
```

`blocked` lists the users you blocked, in ascending ID order. Servers older than 1.0.7 omit it, so a client should treat a missing list as no blocking support.

| Action | Body | Result |
|---|---|---|
| register | {username,proof,invite?,email?,emailCode?,lang?,handoff?} | {token:string} `email` comes from the sign-up on lucidapp.ir. It needs the `emailCode` from the mail, otherwise 403, and the core never returns the address. A welcome mail goes to it (1.0.59), in English with `lang: "en"`. With `handoff` true the answer is {code:string} and no session is opened. `proof` is made from the password, see [Password](#end-to-end-encryption-1056). Older clients send `password` instead. |
| emailCode | {username?,email,lang?,purpose?,proof?} | {} 1.0.58. Mails a code of six digits that works for 10 minutes and five tries. 409 when the username is taken, 429 within a minute of the last mail or after five in an hour, 502 when the mail was not accepted, 503 without the `MAIL_` settings. With `purpose: "reset"` (1.0.59) the code is for a forgotten password and no username is needed. The answer is {} also when no account has the address, and then no mail is sent. With `purpose: "email"` and the `proof` it is for a new address of an existing account: 401 for a wrong password, 428 for an account that has not moved to a proof yet. One address gets at most ten mails a day. |
| emailSet | {username,proof,email,emailCode} | {} 1.0.59. Stores the address of an existing account, also in place of an earlier one. Same errors as above, and 403 for a wrong code. No session is needed. |
| resetAccounts | {email,emailCode} | {usernames:string[]} 1.0.59. The accounts of the address, for the code from the mail. The code stays usable. 403 for a wrong one. |
| passwordReset | {username,email,emailCode,proof} | {} 1.0.59. Sets the password with the code from the mail, 403 for a wrong one. Ends every session of the account. The vault of the old password no longer counts, so the recovery key or a PC that has the chats open brings the encrypted chats back. |
| login | {username,proof,password?} or {code} | {token:string} `code` comes from a sign-up with `handoff`. It works once within 15 minutes, otherwise 401, and the answer also has `username`. The app asks with that name before it keeps the session. 428 means that the account still has its old password hash: send `password` together with `proof` once. 409 means that the account has moved and the client is too old. After ten failed attempts for one username from one address within 15 minutes, further attempts from that address return 429 until the window ends. Other addresses can still sign in (1.0.53). A successful sign-in clears the count. Unknown usernames are counted the same way. |
| logout | {} | |
| logoutAll | {} | 1.0.7. Ends every session of this account, including the current one, and closes their sockets. |
| password | {proof,current?,nextProof,keyId,vault} | `current` only for an account that has not moved yet. Older clients send {current,next}, which a moved account answers with 409. A wrong current password returns 403 `Incorrect current password.` and counts toward its own limit of ten in 15 minutes. next 8–256 characters. Ends every other session of this account and closes their sockets. The current session stays signed in. |
| state | {} | State |
| profile | Look plus optional scope, serverId, reset | Global by default. Set scope to server with a serverId for a member-specific override. reset true removes that override. scene names a built-in animated banner, 0–24 characters, global or per server like effect. |
| uploadPicture | {data} | {id} for an image data URL up to 8 MiB decoded. Use the ID in avatar, banner or background. Images not used by any of your profiles are unsaved. Unsaved images older than 10 minutes are deleted on your next upload. 12 unsaved images return 429. 413 if your stored images would exceed 64 MiB decoded in total. |
| picture | {id} | {data} for an accessible profile picture. |
| vip | {userId,vip} | The current owner of the first server grants or removes permanent VIP. |
| pass | {userId,revoke?} | Permanent VIPs can lend up to three friends a 14-day VIP pass each. |
| boost | {serverId,remove?} | Apply or remove one of two boosts. Server.boosts lists one user ID per boost. |
| createServer | {name} | {serverId} |
| editServer | {serverId,name?,picture?,bio?,audioBitrate?,stream?,applyToAll?} | Server owner or admin. Saves changes together and broadcasts a state refresh. Omitted fields keep their saved values. |
| join | {invite} | {serverId} |
| createChannel | {serverId,name,type} | {channelId} |
| editChannel | {channelId,name,topic,audioBitrate?} | Server owner or admin. Topic up to 240 characters. Send a voice rate in kbps, 0 to follow the server, or omit to preserve the existing choice. Broadcasts a state refresh. |
| deleteChannel | {channelId} | 1.0.7. Server owner or admin. 400 for a direct message or the server's last text channel. Deletes its messages, reactions, settings and large attachment files, and ends its call. |
| deleteServer | {serverId} | 1.0.7. Owner only. The first server has `protected: true` and returns 403 even if renamed. Deletes its channels, messages, attachments, members, server profiles, boosts and quality, and ends its calls. |
| transfer | {serverId,userId} | 1.0.7. Owner only. The target must be a member. The target becomes owner and the previous owner becomes admin. Transferring The Hangout also moves `ownerId`, which controls permanent VIP. |
| leave | {serverId} | 1.0.7. A member or admin leaves. Their membership, server profile and boosts there are removed, and any call in that server ends for them. The owner gets 403 `Transfer ownership or delete the server first.` |
| role | {serverId,userId,role} | owner changes admin or member |
| kick | {serverId,userId} | admin can kick members, owner can kick admins. Rotates the invite |
| friend | {username} | sends or accepts request |
| unfriend | {userId} | declines, cancels or removes |
| block | {userId,block:boolean} | 1.0.7. true blocks and removes any friendship or pending request between you. From 1.0.54 this needs someone you share a server, DM, request or block with. false unblocks. Blocked users stay in `users`. While either person has blocked the other, `send` and `upload` to their DM, creating a DM, friend requests, a DM `voice` token and DM call signaling return 403. A call already in progress between them ends. An existing DM has `readOnly: true` for both parties. History and attachments stay readable. Edits, pins and reactions return 403. Authors can still delete their own messages via the API. |
| dm | {userId} | {channelId} for friend or shared server member |
| messages | {channelId,before?,after?,search?,pinned?} | {messages:Message[]} 100 ascending, before or after an exclusive message ID. Returns newest by default, oldest matching when after is given. Search lowercases text and terms with JavaScript Unicode rules and matches text or filename. |
| send | {channelId,text,replyTo?,file?:{name,data}} | {message:Message} data raw base64, max 8 MiB decoded |
| file | {messageId} | {name,data} raw base64 |
| upload | Binary body | Stream files over 8 MiB up to 1,000,000,000 bytes. Use Content-Length and X-Drift-Meta containing base64 UTF-8 JSON {channelId,name,text,replyTo?}. Returns {message}. Limits are checked from Content-Length before anything is stored: 413 if the sender's large files would exceed USER_QUOTA_BYTES, 507 if free space would drop below MIN_FREE_BYTES. See [Storage limits](#storage-limits). |
| download | {messageId} | Binary stream of a large attachment. Requires current channel access. |
| edit | {messageId,text} | |
| delete | {messageId} | own messages or an administrator in that server |
| pin | {messageId} | toggle by any participant |
| react | {messageId,emoji} | Toggle up to 32 UTF-16 code units. An exclamation mark prefix selects a super reaction. A message holds at most 20 different emoji strings, and a super reaction counts separately. Adding a 21st returns 400. Adding or removing an emoji already on the message still works. |
| voice | {channelId,encrypted:true} | {token:string} LiveKit, use same wss host root, identity = String(user.id) |

## Server add-ons, Music bot and Spotify (1.0.52)

| Action | Body | Returns |
|---|---|---|
| addonInstall | {serverId,addon,installed} | addon is `music` or `spotify`. Installing needs an owner or admin with `addons.musicBot` or `addons.spotify`. Removing needs an owner or admin only. Removing `music` deletes the songs of that server. |
| musicUpload | Binary body | {trackId}. X-Drift-Meta holds base64 UTF-8 JSON {serverId,title,artist?,duration} with the duration in milliseconds. Up to 64 MB and three hours per song, 300 songs per server. The content must be MP3, M4A, OGG, Opus, FLAC, WAV or WebM. |
| musicLibrary | {serverId} | {tracks,used,quota} |
| musicTrack | {trackId} | Binary stream for every member of that server |
| musicDelete | {trackId} | The person who added the song, or an owner or admin |
| player | {channelId,op,...} | See below. The caller must be in that voice room. |
| spotifyApp | {clientId} | Lucid owner only. 32 letters and digits, or empty to remove it. There is no field for a client secret. |

- `player` operations of the Music bot: `add {trackId}`, `pause`, `resume`, `seek {position}`, `skip {itemId?}`, `remove {itemId}`, `repeat {on}` and `stop`. They need `addons.musicBot`. Listening does not. `spotify {track,position,playing}` announces what the caller's own Spotify plays and makes them the leader. The leader, an owner or an admin ends it with `stop`. A room has one player, so Spotify never plays over the Music bot.
- State adds `servers[].addons` ({id,installedBy,installedAt}), `channels[].player`, `users[].listening` and, with access to the add-on, `spotifyClientId`. A missing `addons` field means an older server.
- `startedAt` is the core's time at position 0 of the song, or null while paused at `position`. Clients measure their distance to that clock with WebSocket `{type:"clock",sent}`, answered by `{type:"clock",sent,now}`. Each client downloads the song once and plays it at that position. No bot joins the LiveKit room and gateways carry no extra audio.
- WebSocket `{type:"listening",track}` announces the current Spotify song {id,kind,title,artist,album,cover,duration,position}, or null. It lives in memory with the connection. It needs `addons.spotify` and is not shown between blocked members.
- Players live in memory. A restart of the service, an empty room or a leader who is away for about half a minute ends them.
- Spotify forbids playing one account to several listeners and mixing its audio with other content. Keep it that way: pass on only the song and its position, never sound. Spotify tokens never reach this server. Spotify also forbids selling access to such an integration, so do not make `addons.spotify` part of a paid role.
- MUSIC_QUOTA_BYTES in service.env limits the songs of each server and defaults to 2,000,000,000. MIN_FREE_BYTES applies as for attachments. Songs are in the `music` folder beside the database.

## Subscriptions, activation codes and call limits (1.0.50)

| Action | Body | Returns |
|---|---|---|
| redeem | {code} | {role,days,subscriptions}. 400 for an unknown or cancelled code, 409 for a used one or a role that the permanent role already covers, 429 after 10 wrong codes in 15 minutes. |

- State adds `subscriptions`, for the signed-in account only: `[{role,starts,expires}]` in Unix milliseconds. The first one runs now. A role with a higher priority runs first and the time left on the others continues after it. More time for the same role extends it. The field is missing on older servers.
- Voice tokens carry `canPublishSources` when the role may not use the camera, screen sharing or system audio. Signaling with a token that allows more than the role does is refused with 403. A change of role or the end of a subscription reaches calls in progress.
- `{type:"streamStopped",channelId,height,mbps}` tells a member that the server ended their screen share because it stayed above the limit of the role at two checks, eight seconds apart by default. The size is the one in the video and not the announced one. With a size limit a share of several layers is stopped too, because Lucid sends one. 0 means no limit. Sharing is paused for 60 seconds. Set CALL_CHECK_MS in service.env to change the interval.
- `profile` may return a picture ID ending in `.still`. `picture` serves the first frame of the animated original for it. Sending that ID back keeps the original.
- A friend can receive one VIP pass every 90 days. A pass taken back within an hour does not count.
- `POST /api/admin` adds `codesList`, `codesCreate {roleId,days,count?,note?}`, `codeRevoke {codeId}`, `subscriptionGrant {userId,roleId,days}` and `subscriptionEnd {userId,roleId}`. The dashboard has `subscriptions: true`, and each user has `subscriptions` and `permanentRoleId`. Founder and User cannot be sold. Days are 1 to 3660, and one request makes up to 200 codes.
- Gateways receive the limits with each access answer and a `refresh` message after a change, and report `streamStopped`. A gateway before 1.0.50 keeps working and ignores both.

## Owner administration and regional calls (1.0.10)

- POST `/api/adminLogin` with username and password. Only the current owner of the first community receives an eight-hour administrative session. POST `/api/admin` with that bearer and `{"op":"dashboard"}` for account, community, machine and audit data. Regular sessions get 403, including the owner's chat session. The server checks ownership on each command and clears panel grants on an ownership change. Mutations are enumerated in [admin.mjs](admin.mjs). No SSH password or key travels through this API.
- State adds `nodes` with id, name, optional host and online status. Server.nodeId is -1 for automatic, 0 for core or a registered positive ID. Pass nodeId to editServer to change the preferred host. GET `/routes` returns the enabled public endpoints, certificates and update selection. No node credentials appear in state, routes or dashboard.
- Since 1.0.21, the directory includes issued (UTC day start in milliseconds) and a base64 SHA-256 signature with the existing core TLS key over UTF-8 `lucid-routes-v1`, LF and the exact JSON serialization of {issued,nodes}. The optional mirror is accepted for seven days. The desktop validates authority again inside the tunnel. Older direct endpoints can continue returning just nodes.
- An enabled and authenticated node reports relay=1 and a ready TURN listener port through /node. The core confirms support in its ack. An HTTPS upgrade at /relay on a gateway carries inner TLS only to the configured core through authenticated /ingress. The gateway supplies the original peer IP on this restricted connection. Ordinary forwarding headers have no effect. Removing the control link tears down its forwarding sockets. The core handles every ordinary route, token check and chat WebSocket.
- Modern voice joins include smart=true and optionally alternate=true with avoid identifying the previous relay. The core derives the preferred gateway from the authenticated ingress. For relayed core rooms the reply also contains turn with host, port, username and credential. The username includes an expiry, user, channel and nonce. Keep the credential in memory. TURN restricts media to the core IPv4 address and UDP port 7882. A moveCall event may move an inaccessible old assignment to the shared core, with all members notified. Older clients retain intersection-based routing.
- A signed-in socket can send `{"type":"pings","pings":{"0":90,"1":35}}`. The desktop probes every 30 seconds and before joining. Missing keys mean unavailable. Peer reports expire after 90 seconds. Voice accepts channelId and pings and returns token, nodeId and optional host. The server keeps an in-memory room assignment with a 30-second join reservation and live socket presence. A direct call can receive moveCall if the other participant loses access to its host. The disconnected event tells a removed participant to leave.
- Each media gateway connects to the core at `/node` over WSS, authenticates with its own secret, reports resource counters and checks authorization for signaling upgrades. Kick and room closure travel over the same connection. Health reports require a reachable local LiveKit TCP listener on the gateway. This check does not exercise UDP.

## Server quality

The initial server quality is `{"audioBitrate":64,"stream":null}`. All voice channels without an explicit rate follow the server, including new channels. The state returns the effective rate for each voice channel and `usesServerBitrate` to distinguish inheritance from a channel override. Existing overrides stay in place unless `editServer` receives `applyToAll: true`, which clears voice overrides on that server and preserves channel names and topics.

Server defaults and channel overrides support 32, 48, 64, 96 and 128 kbps. One boost adds 192 kbps. Two boosts add 256 kbps. State reports rates capped at the current boost level. When saving an unrelated change, omit the rate so any higher saved setting returns when boosts are restored.

For screen sharing, send the complete `StreamQuality` object to set a starting selection for future shares. Send `null` to use each PC's own preferences. The person sharing can change the selection before capture. The resolution, frame rate and bitrate are requested targets. The connection and hardware determine the actual result.

## Storage limits

Large attachments are the files sent with `upload`. They are stored in the `attachments` directory beside the database.

| Setting | Default | Effect |
|---|---|---|
| USER_QUOTA_BYTES | 10000000000 (10 GB) | Total size of one member's attachments of any size, including uploads in progress. Deleting a message frees its share. |
| MIN_FREE_BYTES | 2000000000 (2 GB) | Free space that must remain after an upload of any size, also for profile images. A large upload checks this again every 32 MB while it arrives. |

Set either value in service.env as a whole number of bytes. A missing, empty or invalid value uses the default. Restart driftcall.service after a change. The server discards the body of a refused upload without writing it to disk. Attachments of 8 MiB or less stay in SQLite and count toward USER_QUOTA_BYTES from 1.0.53. Profile images have their own limit of 64 MiB.

### Limits against flooding (1.0.53)

[limits.mts](limits.mts) holds every number. A refused request returns 429 and changes nothing. One member can send 30 messages in 10 seconds, own 20 servers and create 10 servers per hour. A server can have 200 channels. One address can try 120 sign-ins per minute and create 60 accounts per hour. Mobile carriers put many members behind one address, so keep those two high. A chat socket that sends more than 200 frames in 10 seconds is closed with 1008.

The `state` event goes only to members who can see the change. The pause between two events grows with the number of clients that must reload, up to 3 seconds. `state` answers are compressed when the client accepts gzip.

### Abuse protection (1.0.54)

- **Calls.** The core and its gateways never pass the original signaling URL to LiveKit, because LiveKit reads some characters differently and a second token could hide there. Suspension, sign-out, a changed password and **Disconnect** in Lucid Admin ask LiveKit for the open rooms and remove the member there, whatever their app reports. A clear no of the core ends a call at the next check, eight seconds apart by default. A gateway needs its own upgrade for this. While it is linked to a fallback core it never ends a call by itself.
- **Pictures.** [pictures.mts](pictures.mts) reads the announced size from the content. Stills above 40 megapixels are refused with 413. Photos up to 120 megapixels pass when the file has at least one byte for 16 pixels. Animations may have 9 megapixels and profile pictures 25. Only names that Lucid opens as a picture are checked.
- **Names and text.** Signs that turn the reading direction (U+202A to U+202E and U+2066 to U+2069) are removed from every text. The zero width non-joiner stays.
- **Transfers.** One member can send four large files and receive eight file answers at the same time. The next answers wait. A transfer that moves less than 16 KB in a minute ends. Request bodies still arriving may use 40 MiB per member and 384 MiB in total. Only a Lucid Admin session may send an `admin` body above 64 KiB.
- **Sockets.** One member has up to 12 chat sockets and the oldest is closed with 4000. The frame limit counts all sockets of a member together.

### Calls and mirrors (1.0.55)

- **Call tokens.** The `metadata` of a call token names the sign-in it was made for, as a hash that opens nothing. LiveKit renews tokens during a call and keeps it. Connecting to a call fails with 403 after that sign-in ended through sign-out, `logoutAll`, a changed password or a suspension. Gateways before 1.0.55 do not send it to the core, so there the old rule applies until their upgrade.
- **TURN ports.** One member can hold 64 of the 4096 relay ports of a gateway. The [TURN service](turn/main.go) takes the member from the signed username.
- **Mirrors.** The manifest signs the small update, and that file names the hash and the size of the full installer. A mirror stores a full installer only when both match. It remembers for 15 seconds that the origin does not have a file.
- **Site downloads.** `/download/<file>?anything` redirects to the address without the query, so the CDN keeps one copy.

## End-to-end encryption (1.0.56)

The core stores public keys, signed member lists and sealed keys. It can open none of them. The client side is in [src/secure](../src/secure), the server side in [encryption.mts](encryption.mts).

**Account keys.** One random secret of about 150 bits per account is the recovery key, 30 letters and digits without separators. HKDF-SHA-256 derives an Ed25519 signing key and an X-Wing key (X25519 with ML-KEM-768) from it. The public halves form `Bundle = {v:1,sign,kem,sig}`. `keyId` is the SHA-256 of the user ID and both public keys.

**Password.** [passwordKey.cjs](../desktop/passwordKey.cjs) turns the username and the password into 64 bytes with scrypt (N=2^17, r=8, p=1). The first half is `proof`, which signs in and which the core hashes again with a salt of its own. The second half never leaves the PC and locks the account secret. The locked copy is the `vault` on the core, so a normal sign-in on a new PC opens the chats. An account from before 1.0.56 sends its password one last time when it moves over. A vault belongs to one password: after an administrator resets a password it no longer counts, and the recovery key or a PC that still has the secret makes a new one.

**Epochs.** A conversation has a random 256-bit key for exactly its current members. The record of an epoch lists `members` with their key IDs and `waiting` members without keys, is signed by its author and names the previous epoch. The key is sealed for each member. Any change of the members or their keys needs a new epoch before the next message. New members cannot read earlier epochs, and former members cannot read later ones. A member who had no keys yet gets the key of the epoch from somebody who has it.

**Messages.** `enc` is JSON `{v:1,e,k,c,s}`: epoch, key ID of the author, AES-256-GCM content and Ed25519 signature. The content holds the text, the answered message and the name, size and key of the file, padded to steps of 128 bytes. Files are encrypted in pieces of 1 MiB with a key of their own.

| Action | Body | Result |
|---|---|---|
| identitySet | {bundle,replace?,proof?} | Publishes the keys of this account. Replacing existing ones needs `replace: true` and the proof, otherwise 409. |
| vault | {} | {legacy:boolean,vault:{keyId,vault}\|null} The locked secret for the current password. `legacy` means that the account has not moved yet. |
| vaultSet | {proof,password?,keyId,vault} | Stores the locked secret. `password` only while the account is `legacy`. |
| identities | {userIds?,keyIds?} | {keys:{userId,keyId,current,bundle}[]} At most 500. People you have nothing in common with are left out. |
| channelKeys | {channelId,epochIds?} | {epochs:{id,record,signature,shares}[],members?} The newest epoch and the members with their current key IDs, or the named epochs. `shares` are your own. |
| epochCreate | {channelId,record,signature,shares} | 409 when the members, their keys or the newest epoch changed meanwhile. |
| epochPending | {} | {pending:{epochId,userId,channelId}[]} Keys you have and somebody else waits for. |
| epochShare | {channelId,epochId,shares} | Hands a key to waiting members. |
| epochUnreadable | {channelId,epochId} | Returns a share that does not open, so that somebody sends it again. |

- `send`, `edit` and the upload metadata take `enc` instead of text. An account with keys gets 409 for an unencrypted message. An account without keys can still write openly until it updates.
- `voice` needs `encrypted: true`, otherwise 409. Media keys go from member to member in `callKey` frames over `/ws`, sealed and signed, and the core only forwards them.
- `{type:"keys"}` on `/ws` means that keys or shares changed. `messages` events of encrypted messages have `encrypted: true` and no preview.
- Search runs in the client, because the core sees no text.
- **The core still sees** who writes to whom and when, the approximate size, reactions, pins, names of servers and channels, profiles and who is in a call. Messages from before 1.0.56 stay as they were.
- Somebody with a copy of the database can try passwords against a vault, at the cost of one scrypt run each. A long password makes this useless, a short one does not. Clients ask for at least 10 characters. A core that lies could also call an account `legacy` on a new PC to get its password.
- The signatures are classical. A chat has no forward secrecy towards somebody who gets the recovery key or the password. Call keys are never stored.

## Update downloads

GET and HEAD under `/updates/` serve the signed manifest and installer files. Installer GET requests accept a single bytes range. A valid range returns 206 and Content-Range. An impossible offset returns 416. Full downloads and manifest requests return 200. Clients must verify the assembled bytes against the signed digest.

## Accounts and events

Username 2–32 ASCII letters/digits or dot, dash, underscore. Password 8–256 characters. Text and search max 4000 characters. File-only messages may use an empty text string. Names max 48, status 100. Registration is open without an invite code; an optional valid server invite code joins that server during sign-up. First registration owns The Hangout. Subsequent startups load its current invite from SQLite. New servers have #general and Lounge. The state includes all users known to you (friends, requests, DMs, shared server members and users you blocked). From 1.0.54 people you only blocked, or who have not accepted your request, come with a name and a picture and always appear offline. Register and login share a limit of 30 requests per minute per address, in addition to the per-username limit on failed sign-ins.

WebSocket /ws sends JSON strings. Authenticate by sending {type:"auth",token} first. Server responds {type:"ready"}, then {type:"state"} to refetch state, {type:"messages",channelId,userId,messageId,action} to refetch messages on send / edit / delete / pin / react, or {type:"typing",channelId,userId}. Typing is echoed to the sender. Reconnect and refetch after a disconnect. 4001 means invalid auth. The first state change after a quiet period sends {type:"state"} at once. Further changes within the next 50 ms share one more event at the end of that interval, so the state fetched after the last event includes them all. Typing and voice events in a DM where either person blocked the other are ignored. {type:"entrance",userId,serverId,channelId,soundId} follows a member who enters a voice room of a community server and has an entrance sound. Coming online, joining a server and returning to the same room within 20 seconds send nothing. {type:"portal",revision} asks clients to refetch /portal/manifest after a change and when a scheduled announcement starts or ends.

Client sends {type:"typing",channelId} per typing burst or {type:"voice",channelId:number|null,muted:boolean,streaming:boolean,deafened:boolean} on voice connection, change, reconnect and departure (null).

## Desktop 1.0.18

An authenticated WebSocket with `voiceActions: true` in its auth frame can receive targeted voice requests. POST inviteVoice with userId and channelId to invite another online member of the same server. POST moveVoice with the additional source channel ID in from. The target must still be in that source on the same server. Both operations require a voice destination, enforce blocks and are rate limited. The owner can move admins and members. Admins can move members. The move event goes only to the matching active source session. A recipient checks the source again before requesting a fresh voice token. No token is sent to the requester. Invitations require an explicit join.

A game frame contains type game, a title in name and previous elapsed seconds in total. Send an empty name to clear. Presence is scoped to the socket and the normal visible user list. Blocked peers receive no game or lastSeen. The game fields are client-reported. A disconnect removes activity. The additive SQLite user_activity table stores lastSeen in Unix milliseconds. No archive or process list is stored on the server.

## Application roles, badges and feature flags (APP control)

The canonical feature catalog, 7 default roles (`founder`, `co-founder`, `vip`, `pro`, `plus`, `beta-tester`, `user`), and 20 animated badge styles live in [features.mjs](features.mjs) and are persisted by [entitlements.mts](entitlements.mts) in `app_roles`, `user_roles`, and `user_feature_overrides`.

- Newly registered accounts without an assigned role resolve to the default `user` role. The first community owner defaults to `founder`, and legacy permanent VIP accounts resolve to `vip`.
- Each feature resolves to one of four states: `enabled`, `locked`, `disabled`, or `hidden`.
- `POST /api/state` returns `features` for the current user and public `role` badge display metadata on each user in `users`.
- `POST /api/admin` adds APP operations: `roleCreate`, `roleUpdate`, `roleDelete` (reassigns affected accounts back to `user`), `roleRestoreDefaults`, `userRole`, `userFeatureOverride`, and `userFeatureReset`. All changes log to `admin_log` and broadcast a live WebSocket `state` refresh.
- Any API call attempting a `locked`, `disabled`, or `hidden` feature returns HTTP 403 (`"This feature is currently unavailable."` when `disabled`, or `"<Feature> is locked for your role."` when `locked` or `hidden`).

## Seen count

- `markRead` `{channelId, messageId}`: the newest message this member has had on screen. It only moves forward.
- `seen` `{messageId}`: `{count}`, the members other than the author who have read that far. Needs the `chat.seen` feature.

### Server picture and bio

- Each server in the state has `picture` (an ID for the `picture` action, or an empty string) and `bio`. Cores without this feature leave both out, and the app then hides the fields.
- `editServer` takes `picture` (an ID from `uploadPicture` by the same member, or an empty string to remove it) and `bio` (up to 320 characters). Adding or changing one needs the `app.serverPage` feature. A moving picture also needs `profile.animatedMedia`. Removing is always allowed.
- Every member of the server can load its picture.
- Neither announces a change to other clients. Apps from before this change report nothing, so they are not counted.
