// Connects the key exchange of src/callKeys.ts with the encryption of LiveKit.
import { BaseKeyProvider, KeyProviderEvent, type Room } from 'livekit-client'
import CryptoWorker from './callCrypto.worker.ts?worker'
import { KEY_SLOTS } from './callKeys'

class CallKeyProvider extends BaseKeyProvider {
  constructor() {
    super({
      sharedKey: false,
      keySize: 256,
      keyringSize: KEY_SLOTS,
      // A leaked key must not lead to the next one, so every new key is random.
      ratchetWindowSize: 0,
      // A few damaged packets must not silence somebody for the rest of the call.
      failureTolerance: -1,
    })
  }
  async put(identity: string, slot: number, raw: Uint8Array, current: boolean) {
    const key = await crypto.subtle.importKey('raw', raw.slice(), 'HKDF', false, ['deriveBits', 'deriveKey'])
    if (current) this.onSetEncryptionKey(key, identity, slot)
    else this.emit(KeyProviderEvent.SetKey, { key, participantIdentity: identity, keyIndex: slot }, false)
  }
}

/** One per call. The room ends the worker when it is disposed. */
export function createCallEncryption() {
  const keyProvider = new CallKeyProvider()
  return {
    options: { keyProvider, worker: new CryptoWorker() },
    setKey: (userId: number, slot: number, raw: Uint8Array) =>
      keyProvider.put(String(userId), slot, raw, true),
    /** Puts a random key that nobody has in the place of an old one. */
    retireKey: (userId: number, slot: number) =>
      keyProvider.put(String(userId), slot, crypto.getRandomValues(new Uint8Array(32)), false),
  }
}

/** Resolves once the worker has confirmed that everything this room sends is encrypted. */
export async function encryptEverything(room: Room) {
  await room.setE2EEEnabled(true)
  const late = Date.now() + 10000
  while (!room.isE2EEEnabled) {
    if (Date.now() > late) throw Error('The encryption of this call could not start.')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}
