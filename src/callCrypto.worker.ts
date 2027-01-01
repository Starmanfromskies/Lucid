// The media encryption of LiveKit, made strict. On its own it plays a track without encryption when the
// call server says that the track has none, and sends without encryption when told to. Here neither
// exists: what is not encrypted for this call does not open, and nothing leaves in the clear.
import 'livekit-client/e2ee-worker'

type Order = { kind?: string; data?: { encrypted?: boolean; enabled?: boolean; local?: boolean } }

function strict(data: Order['data']) {
  if (!data) return
  if ('encrypted' in data || !('enabled' in data)) data.encrypted = true
  if (data.local) data.enabled = true
}
const handle = self.onmessage!
self.onmessage = function (event: MessageEvent<Order>) {
  const { kind, data } = event.data
  if (kind === 'decode' || kind === 'updateCodec' || kind === 'setEncrypted' || kind === 'enable')
    strict(data)
  return handle.call(self, event)
}
// Chromium does not take this way today. A later version of the library may.
const scope = self as unknown as { onrtctransform?: ((event: any) => unknown) | null }
const transform = scope.onrtctransform
if (transform)
  scope.onrtctransform = (event) => {
    strict(event.transformer?.options)
    return transform.call(self, event)
  }
