// Publishes a built Windows version: npm run ship:windows
// This PC sends only the small update. The update host and GitHub make the full installer themselves.
// Before it: npm run release:windows, commit, tag, push, and write release/notes-<version>.md.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { promisify } = require('node:util')
const { setTimeout: wait } = require('node:timers/promises')
const execFile = promisify(require('node:child_process').execFile)
const publisher = require('./publisher.cjs')
const { version } = require('../package.json')

const tag = 'v' + version
const gh = async (...args) => (await execFile('gh', args, { maxBuffer: 1e8 })).stdout.trim()
const view = async (fields, query) =>
  JSON.parse(await gh('release', 'view', tag, '--json', fields, '--jq', query))

async function github() {
  const built = path.resolve('release', 'Driftcall-Setup-' + version + '.exe')
  const update = path.resolve('release/updates', path.basename(built))
  const full = crypto.createHash('sha256').update(fs.readFileSync(built)).digest('hex')
  const small = !fs.readFileSync(update).equals(fs.readFileSync(built))
  const notes = path.resolve('release', 'notes-' + version + '.md')
  const dir = path.resolve('release/github')
  fs.mkdirSync(dir, { recursive: true })
  const asset = (source, name) => {
    const target = path.join(dir, name)
    fs.copyFileSync(source, target)
    return target
  }
  const setup = 'Lucid-Setup-' + version + '.exe'
  const files = [
    asset(built + '.blockmap', setup + '.blockmap'),
    small ? asset(update, 'Lucid-Update-' + version + '.exe') : asset(built, setup),
  ]
  const exists = await gh('release', 'view', tag, '--json', 'isDraft').then(
    () => true,
    () => false,
  )
  if (exists) await gh('release', 'upload', tag, ...files, '--clobber')
  else
    await gh(
      'release',
      'create',
      tag,
      ...files,
      '--draft',
      '--verify-tag',
      '--title',
      'Lucid ' + version,
      '--notes-file',
      notes,
    )
  if (small) await gh('workflow', 'run', 'windows-release.yml', '-f', 'tag=' + tag)
  else await gh('release', 'edit', tag, '--draft=false', '--latest')

  for (let left = 60; ; left--) {
    const state = await view('isDraft,assets', '{draft: .isDraft, assets: [.assets[] | {name, digest}]}')
    const found = state.assets.find((a) => a.name === setup)
    if (found?.digest && !state.draft) {
      if (found.digest !== 'sha256:' + full) throw Error('GitHub has a different installer')
      break
    }
    if (!left) throw Error('GitHub did not finish. See the "Publish Windows release" workflow.')
    await wait(10000)
  }
  console.log('GitHub has', setup, 'with the SHA-256 of the local build')
}

async function main() {
  const notes = 'release/notes-' + version + '.md'
  if (!fs.existsSync(notes)) throw Error('Write ' + notes + ' first')
  const results = await Promise.allSettled([
    publisher.publish('client', undefined, { forceCore: true }),
    github(),
  ])
  for (const { reason } of results) if (reason) console.error(reason.stderr || reason.message)
  if (results.some((r) => r.reason)) process.exitCode = 1
  else console.log('Published Lucid', version)
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
