const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
require('./verify-build.cjs').verifyPackaged()
const { version } = require('./package.json')
const name = 'LucidAdmin-Setup-' + version + '.exe'
const dir = path.resolve(__dirname, '../release/admin')
const dest = path.join(dir, 'updates')
fs.mkdirSync(dest, { recursive: true })
const output = path.join(dest, name)
const full = path.join(dest, 'LucidAdmin-Full-' + version + '.exe')
const bases = require('../ops/bases.cjs')
const { buildUpdate, refused } = require('../ops/delta.cjs')
const compact = buildUpdate(dir, version, output, undefined, true, bases.admin(), refused)
if (compact) fs.copyFileSync(path.join(dir, name), full)
else fs.rmSync(full, { force: true })
const payload = fs.readFileSync(output)
const sha256 = crypto.createHash('sha256').update(payload).digest('hex')
const key = fs.readFileSync(
  process.env.DRIFTCALL_RELEASE_KEY ||
    path.join(require('node:os').homedir(), '.ssh', 'driftcall_release_ed25519.pem'),
)
const size = payload.length
const signature = crypto
  .sign(null, Buffer.from(['lucid-admin', version, sha256, size].join('\n')), key)
  .toString('base64')
const info = { version, sha256, size, signature }
require('../desktop/update.cjs').verify(info, '0.0.0', true)

fs.writeFileSync(path.join(dest, 'admin-latest.json'), JSON.stringify(info, null, 2))
bases.rememberAdmin(version, path.join(dir, name))
console.log(compact ? 'Differential' : 'Full', name, size, sha256)
