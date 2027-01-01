const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

function readAsarHeader(asarPath) {
  const buf = fs.readFileSync(asarPath)
  const headerSize = buf.readUInt32LE(12)
  return JSON.parse(buf.subarray(16, 16 + headerSize).toString('utf8'))
}

function hasPath(tree, relPath) {
  let node = tree
  for (const part of relPath.split('/')) {
    if (!node || !node.files || !Object.hasOwn(node.files, part)) return false
    node = node.files[part]
  }
  return true
}

function verifyPackaged(unpackedDir = path.resolve(__dirname, '../release/admin/win-unpacked')) {
  const asarPath = path.join(unpackedDir, 'resources', 'app.asar')
  const exePath = path.join(unpackedDir, 'Lucid Admin.exe')
  if (!fs.existsSync(asarPath)) throw Error('Missing packaged archive: ' + asarPath)
  if (!fs.existsSync(exePath)) throw Error('Missing packaged executable: ' + exePath)
  const header = readAsarHeader(asarPath)
  const required = [
    'main.cjs',
    'preload.cjs',
    'remote.cjs',
    'core-version.cjs',
    'publish.cjs',
    'hello.cjs',
    'auth-store.cjs',
    'dist/index.html',
    'desktop/network.cjs',
    'desktop/passwordKey.cjs',
    'desktop/update.cjs',
    'desktop/linux-update.cjs',
    'node_modules/ssh2/package.json',
    'node_modules/asn1/package.json',
    'node_modules/bcrypt-pbkdf/package.json',
    'node_modules/safer-buffer/package.json',
    'node_modules/tweetnacl/package.json',
    'server/index.mjs',
    'server/admin.mjs',
    'server/fleet.mjs',
    'server/node.mjs',
    'server/relay.mjs',
    'server/livekit.mjs',
    'server/store.mjs',
    'server/subscriptions.mts',
    'server/addons.mts',
    'server/callGuard.mts',
    'server/limits.mts',
    'server/customization.mjs',
    'server/diagnostics.mjs',
    'server/encryption.mts',
    'server/features.mjs',
    'server/entitlements.mts',
    'server/mail.mts',
    'server/mailPage.mts',
    'server/pictureLimits.mts',
    'server/pictures.mts',
    'server/portal.mjs',
    'server/traffic.mjs',
    'server/updateSync.mjs',
    'server/version.mjs',
    'server/package.json',
    'server/package-lock.json',
  ]
  const missing = required.filter((entry) => !hasPath(header, entry))
  if (missing.length) throw Error('Packaged Lucid Admin app.asar is missing: ' + missing.join(', '))
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lucid-admin-smoke-'))
  try {
    execFileSync(exePath, ['--smoke-test', '--user-data-dir=' + profile], {
      timeout: 20000,
      stdio: 'pipe',
    })
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
  console.log('Verified packaged Lucid Admin app.asar dependencies and startup smoke test.')
}

if (require.main === module) verifyPackaged()
module.exports = { verifyPackaged, readAsarHeader, hasPath }
