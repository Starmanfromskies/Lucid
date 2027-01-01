// The website opens lucid://signin?code=… after a sign-up. The code works once and for 15 minutes, and
// the page asks before it signs anybody in. Never log a link: until it is used it opens the account.
const scheme = 'lucid'
const shape = /^lucid:\/\/signin\/?\?code=([A-Za-z0-9_-]{43})$/
const LIFETIME_MS = 15 * 60000

/** The code of the last sign-in link on a command line, or ''. */
function signInCode(argv) {
  for (const word of [...argv].reverse()) {
    const code = typeof word === 'string' && shape.exec(word)?.[1]
    if (code) return code
  }
  return ''
}

/** Keeps the code until the sign-in page takes it. Signing in or out drops it. */
function createSignInLink(now = Date.now) {
  let code = ''
  let until = 0
  return {
    offer(argv) {
      const found = signInCode(argv)
      if (!found) return false
      code = found
      until = now() + LIFETIME_MS
      return true
    },
    take() {
      const taken = now() < until ? code : ''
      code = ''
      return taken
    },
    drop() {
      code = ''
    },
  }
}
module.exports = { scheme, signInCode, createSignInLink }
