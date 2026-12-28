// Runs on GitHub for a draft release. Builds the full Windows installer from the previous release and
// the small update, so the publishing PC never sends it, then makes the release public.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { readDelta, rebuild } = require('./receive-release.cjs')

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

function assemble(tag, dir, run = gh) {
  const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1]
  if (!version) throw Error('Expected a tag like v1.0.53')
  const load = (from, name) => {
    run('release', 'download', from, '--pattern', name, '--dir', dir, '--clobber')
    return path.join(dir, name)
  }
  const update = fs.readFileSync(load(tag, 'Lucid-Update-' + version + '.exe'))
  const delta = readDelta(update)
  if (delta.version !== version || !/^\d+\.\d+\.\d+$/.test(delta.base))
    throw Error('This update is for another version')
  const base = load('v' + delta.base, 'Lucid-Setup-' + delta.base + '.exe')
  if (crypto.createHash('sha256').update(fs.readFileSync(base)).digest('hex') !== delta.baseSha256)
    throw Error('The public installer of ' + delta.base + ' is not the one this update was built from')
  const setup = path.join(dir, 'Lucid-Setup-' + version + '.exe')
  fs.rmSync(setup, { force: true })
  const { sha256, size } = rebuild(update, base, setup)
  run('release', 'upload', tag, setup, '--clobber')
  run('release', 'edit', tag, '--draft=false', '--latest')
  return { sha256, size }
}

module.exports = { assemble }
if (require.main === module) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lucid-release-'))
  const { sha256, size } = assemble(process.env.TAG ?? '', dir)
  console.log('Published', process.env.TAG, size, sha256)
}
