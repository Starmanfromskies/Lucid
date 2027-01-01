// Worker: turns a username and a password into the proof that the core checks, like
// desktop/passwordKey.cjs of the app. The password stays in this worker.
// Browsers have PBKDF2 and SHA-256, but no scrypt, so its mixing step is here.
const N = 2 ** 17
const R = 8
const WORDS = 32 * R

const encode = (text) => new TextEncoder().encode(text)

async function pbkdf2(password, salt, bytes) {
  // An empty or very long key is fine here: the browser hashes it as the standard says.
  const key = await crypto.subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1 }, key, bytes * 8)
}

const x = new Int32Array(16)
/** BlockMix with Salsa20/8: reads `from`, writes `to`. */
function mix(from, to) {
  for (let i = 0; i < 16; i++) x[i] = from[WORDS - 16 + i]
  for (let block = 0; block < 2 * R; block++) {
    const at = block * 16
    let a = (x[0] ^= from[at])
    let b = (x[1] ^= from[at + 1])
    let c = (x[2] ^= from[at + 2])
    let d = (x[3] ^= from[at + 3])
    let e = (x[4] ^= from[at + 4])
    let f = (x[5] ^= from[at + 5])
    let g = (x[6] ^= from[at + 6])
    let h = (x[7] ^= from[at + 7])
    let i = (x[8] ^= from[at + 8])
    let j = (x[9] ^= from[at + 9])
    let k = (x[10] ^= from[at + 10])
    let l = (x[11] ^= from[at + 11])
    let m = (x[12] ^= from[at + 12])
    let n = (x[13] ^= from[at + 13])
    let o = (x[14] ^= from[at + 14])
    let p = (x[15] ^= from[at + 15])
    let t
    for (let round = 0; round < 4; round++) {
      e ^= ((t = (a + m) | 0) << 7) | (t >>> 25)
      i ^= ((t = (e + a) | 0) << 9) | (t >>> 23)
      m ^= ((t = (i + e) | 0) << 13) | (t >>> 19)
      a ^= ((t = (m + i) | 0) << 18) | (t >>> 14)
      j ^= ((t = (f + b) | 0) << 7) | (t >>> 25)
      n ^= ((t = (j + f) | 0) << 9) | (t >>> 23)
      b ^= ((t = (n + j) | 0) << 13) | (t >>> 19)
      f ^= ((t = (b + n) | 0) << 18) | (t >>> 14)
      o ^= ((t = (k + g) | 0) << 7) | (t >>> 25)
      c ^= ((t = (o + k) | 0) << 9) | (t >>> 23)
      g ^= ((t = (c + o) | 0) << 13) | (t >>> 19)
      k ^= ((t = (g + c) | 0) << 18) | (t >>> 14)
      d ^= ((t = (p + l) | 0) << 7) | (t >>> 25)
      h ^= ((t = (d + p) | 0) << 9) | (t >>> 23)
      l ^= ((t = (h + d) | 0) << 13) | (t >>> 19)
      p ^= ((t = (l + h) | 0) << 18) | (t >>> 14)
      b ^= ((t = (a + d) | 0) << 7) | (t >>> 25)
      c ^= ((t = (b + a) | 0) << 9) | (t >>> 23)
      d ^= ((t = (c + b) | 0) << 13) | (t >>> 19)
      a ^= ((t = (d + c) | 0) << 18) | (t >>> 14)
      g ^= ((t = (f + e) | 0) << 7) | (t >>> 25)
      h ^= ((t = (g + f) | 0) << 9) | (t >>> 23)
      e ^= ((t = (h + g) | 0) << 13) | (t >>> 19)
      f ^= ((t = (e + h) | 0) << 18) | (t >>> 14)
      l ^= ((t = (k + j) | 0) << 7) | (t >>> 25)
      i ^= ((t = (l + k) | 0) << 9) | (t >>> 23)
      j ^= ((t = (i + l) | 0) << 13) | (t >>> 19)
      k ^= ((t = (j + i) | 0) << 18) | (t >>> 14)
      m ^= ((t = (p + o) | 0) << 7) | (t >>> 25)
      n ^= ((t = (m + p) | 0) << 9) | (t >>> 23)
      o ^= ((t = (n + m) | 0) << 13) | (t >>> 19)
      p ^= ((t = (o + n) | 0) << 18) | (t >>> 14)
    }
    // Even blocks go to the first half, odd ones to the second.
    const out = ((block & 1) * R + (block >> 1)) * 16
    to[out] = x[0] = (x[0] + a) | 0
    to[out + 1] = x[1] = (x[1] + b) | 0
    to[out + 2] = x[2] = (x[2] + c) | 0
    to[out + 3] = x[3] = (x[3] + d) | 0
    to[out + 4] = x[4] = (x[4] + e) | 0
    to[out + 5] = x[5] = (x[5] + f) | 0
    to[out + 6] = x[6] = (x[6] + g) | 0
    to[out + 7] = x[7] = (x[7] + h) | 0
    to[out + 8] = x[8] = (x[8] + i) | 0
    to[out + 9] = x[9] = (x[9] + j) | 0
    to[out + 10] = x[10] = (x[10] + k) | 0
    to[out + 11] = x[11] = (x[11] + l) | 0
    to[out + 12] = x[12] = (x[12] + m) | 0
    to[out + 13] = x[13] = (x[13] + n) | 0
    to[out + 14] = x[14] = (x[14] + o) | 0
    to[out + 15] = x[15] = (x[15] + p) | 0
  }
}

async function proofOf(username, password) {
  const salt = await crypto.subtle.digest(
    'SHA-256',
    encode('lucid-password-v1\n' + username.trim().toLowerCase()),
  )
  const secret = encode(password.normalize('NFC'))
  const block = await pbkdf2(secret, salt, WORDS * 4)
  // Int32Array has the byte order of the device. Every device with a browser is little-endian, as scrypt is.
  let one = new Int32Array(block.slice(0))
  let two = new Int32Array(WORDS)
  const table = new Int32Array(N * WORDS)
  for (let i = 0; i < N; i++) {
    table.set(one, i * WORDS)
    mix(one, two)
    ;[one, two] = [two, one]
  }
  for (let i = 0; i < N; i++) {
    const row = (one[WORDS - 16] & (N - 1)) * WORDS
    for (let w = 0; w < WORDS; w++) one[w] ^= table[row + w]
    mix(one, two)
    ;[one, two] = [two, one]
  }
  // The app also makes 32 bytes that open the chats. They are never made here.
  const proof = new Uint8Array(await pbkdf2(secret, one, 32))
  return btoa(String.fromCharCode(...proof))
}

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ proof: await proofOf(data.username, data.password) })
  } catch {
    self.postMessage({ failed: true })
  }
}
