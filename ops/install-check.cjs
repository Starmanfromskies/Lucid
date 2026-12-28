// Runs on a disposable GitHub machine after npm run build. Installs the previous public version, applies
// the small update with the real updater and compares every installed file with the build.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const { version } = require('../package.json')
const { buildUpdate } = require('./delta.cjs')
const bases = require('./bases.cjs')

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const run = (file, args) => {
  const { status, error } = spawnSync(file, args, { timeout: 240000, stdio: 'inherit' })
  if (error || status !== 0) throw error || Error(path.basename(file) + ' ended with ' + status)
}

async function main() {
  if (!process.env.GITHUB_ACTIONS) throw Error('This installs and starts Lucid. It only runs on GitHub.')
  const published = await bases.lucid()
  const previous = published
    .map((b) => b.version)
    .filter((v) => v.localeCompare(version, 'en', { numeric: true }) < 0)
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucid-install-'))
  const name = 'Lucid-Setup-' + previous + '.exe'
  execFileSync('gh', ['release', 'download', 'v' + previous, '--pattern', name, '--dir', dir], {
    stdio: 'inherit',
  })
  run(path.join(dir, name), ['/S'])
  const cached = path.join(process.env.LOCALAPPDATA, 'driftcall-updater', 'installer.exe')
  if (sha256(cached) !== sha256(path.join(dir, name)))
    throw Error('The installer was not kept for the next update')
  console.log('Installed', previous)

  const update = path.join(dir, 'update.exe')
  if (!buildUpdate('release', version, update, undefined, false, published)) throw Error('No small update')
  run(update, ['--auto'])
  if (sha256(cached) !== sha256(path.join('release', 'Driftcall-Setup-' + version + '.exe')))
    throw Error('The updated installer was not kept')
  const installed = path.join(process.env.LOCALAPPDATA, 'Programs', 'driftcall')
  const built = path.resolve('release/win-unpacked')
  let files = 0
  for (const entry of fs.readdirSync(built, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.join(entry.parentPath, entry.name)
    const place = path.join(installed, path.relative(built, file))
    if (!fs.existsSync(place) || sha256(place) !== sha256(file))
      throw Error('Different after the update: ' + place)
    files++
  }
  const running = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Lucid.exe', '/NH'], { encoding: 'utf8' })
  if (!running.includes('Lucid.exe')) throw Error('Lucid did not start after the update')
  console.log(
    'Updated',
    previous,
    'to',
    version + ':',
    files,
    'files match and Lucid runs. Update size',
    fs.statSync(update).size,
  )
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  },
)
