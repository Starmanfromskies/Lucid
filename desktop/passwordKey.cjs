// Turns a password into two values that say nothing about each other. The server gets `proof` to check a
// sign-in. `wrap` never leaves the PC and opens the locked copy of the chat key on the server. Every
// guess costs 128 MB and a good part of a second, also for somebody who has the whole database.
const { createHash, scrypt } = require('node:crypto')

module.exports = function passwordKey(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string' || !password || password.length > 256)
    return Promise.reject(Error('Enter your username and password.'))
  const salt = createHash('sha256')
    .update('lucid-password-v1\n' + username.trim().toLowerCase())
    .digest()
  const cost = { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFC'), salt, 64, cost, (error, bytes) =>
      error
        ? reject(error)
        : resolve({
            proof: bytes.subarray(0, 32).toString('base64'),
            wrap: bytes.subarray(32).toString('base64'),
          }),
    ),
  )
}
