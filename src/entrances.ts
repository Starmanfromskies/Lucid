// Entrance sounds follow a member into a voice room. People already in that room can hear about it
// twice: from the chat server and as a clip through the call. These helpers keep it to one sound.
type Seen = { sound: string; at: number }

const windowMs = 4500
const returnMs = 20000
const fromServer = new Map<string, Seen>()
const fromCall = new Map<string, Seen>()

function recent(map: Map<string, Seen>, user: string, now: number) {
  const seen = map.get(user)
  if (seen && now - seen.at >= windowMs) map.delete(user)
  else return seen
}

// A server announcement plays unless the same member was just announced or the call delivered the clip first.
export function claimServerEntrance(user: string, sound: string, now = performance.now()) {
  const repeated = !!recent(fromServer, user, now) || recent(fromCall, user, now)?.sound === sound
  if (!repeated) fromServer.set(user, { sound, at: now })
  return !repeated
}

// Only the copy of an announced entrance is dropped. Pressing soundboard clips quickly stays audible.
export function claimCallClip(user: string, sound: string, entrance: boolean, now = performance.now()) {
  if (recent(fromServer, user, now)?.sound === sound) {
    fromServer.delete(user)
    return false
  }
  if (entrance) fromCall.set(user, { sound, at: now })
  return true
}

// A reconnect or a move between call servers builds a new room for the same call.
let left: { room: string; at: number } | undefined
export function leaveRoom(room: string, now = performance.now()) {
  left = { room, at: now }
}
export function entersRoom(room: string, now = performance.now()) {
  return !left || left.room !== room || now - left.at >= returnMs
}
