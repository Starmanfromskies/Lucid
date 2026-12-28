// Run from the repository root after building a new version.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { version } = require('../package.json')
const { buildUpdate, refused } = require('./delta.cjs')
const bases = require('./bases.cjs')

async function main() {
  require('./verify-icons.cjs')()
  const folder = path.resolve('release', 'updates')
  fs.mkdirSync(folder, { recursive: true })
  const name = 'Driftcall-Setup-' + version + '.exe'
  const source = path.join(folder, name)
  const full = path.join(folder, 'Driftcall-Full-' + version + '.exe')
  const compact = buildUpdate('release', version, source, undefined, false, await bases.lucid(), refused)
  if (compact) fs.copyFileSync(path.join('release', name), full)
  else fs.rmSync(full, { force: true })
  const size = fs.statSync(source).size
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex')
  const key = fs.readFileSync(
    process.env.DRIFTCALL_RELEASE_KEY ||
      path.join(require('node:os').homedir(), '.ssh', 'driftcall_release_ed25519.pem'),
  )
  const signature = crypto.sign(null, Buffer.from([version, sha256, size].join('\n')), key).toString('base64')
  const manifest = { version, sha256, size, signature }
  require('../desktop/update.cjs').verify(manifest, '0.0.0')
  fs.writeFileSync(path.join(folder, 'latest.json'), JSON.stringify(manifest, null, 2))
  console.log(compact ? 'Differential' : 'Full', source, size, sha256)
}

main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
