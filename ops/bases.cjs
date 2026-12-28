// Every published version a small update can start from, as its number, SHA-256 and block map. That is
// about 150 KB each, so the earlier installers themselves are not needed on the building PC.
// Lucid: from the public GitHub releases, kept in release/bases. Lucid Admin has no public release, so
// its maps are in the repository, in ops/bases.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const releases = 'https://api.github.com/repos/Starmanfromskies/Lucid/releases?per_page=100&page='
const committed = path.join(__dirname, 'bases')
const cache = path.resolve(__dirname, '../release/bases')
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function read(dir) {
  const file = path.join(dir, 'index.json')
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
}
const write = (dir, index) =>
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n')
const list = (dir) =>
  Object.entries(read(dir)).map(([version, { installer, map }]) => {
    const bytes = fs.readFileSync(path.join(dir, version + '.blockmap'))
    if (sha256(bytes) !== map) throw Error('Changed block map ' + version)
    return { version, hash: Buffer.from(installer, 'hex'), map: bytes }
  })

async function lucid(get = fetch, dir = cache) {
  fs.mkdirSync(dir, { recursive: true })
  const index = read(dir)
  const wanted = []
  for (let page = 1; ; page++) {
    const res = await get(releases + page, { signal: AbortSignal.timeout(30000) })
    if (!res.ok)
      throw Error('GitHub returned ' + res.status + '. Earlier versions are needed for a small update.')
    const found = await res.json()
    for (const { tag_name: tag, draft, prerelease, assets } of found) {
      const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1]
      if (!version || draft || prerelease) continue
      const asset = (name) => assets.find((a) => a.name === name)
      const setup = asset('Lucid-Setup-' + version + '.exe') ?? asset('Driftcall-Setup-' + version + '.exe')
      const map = setup && asset(setup.name + '.blockmap')
      const digest = (a) => /^sha256:([a-f0-9]{64})$/.exec(a?.digest ?? '')?.[1]
      if (!digest(setup) || !digest(map)) continue
      const known = index[version]
      if (known?.installer === digest(setup) && known.map === digest(map)) continue
      wanted.push({ version, installer: digest(setup), map: digest(map), url: map.browser_download_url })
    }
    if (found.length < 100) break
  }
  for (let i = 0; i < wanted.length; i += 8)
    await Promise.all(
      wanted.slice(i, i + 8).map(async ({ version, installer, map, url }) => {
        const res = await get(url, { signal: AbortSignal.timeout(60000) })
        const bytes = Buffer.from(await res.arrayBuffer())
        if (!res.ok || sha256(bytes) !== map) throw Error('Could not load the block map of ' + version)
        fs.writeFileSync(path.join(dir, version + '.blockmap'), bytes)
        index[version] = { installer, map }
      }),
    )
  write(dir, index)
  return list(dir)
}

// Called for each Admin release. Commit the two changed files with it.
function rememberAdmin(version, setup, dir = committed) {
  fs.mkdirSync(dir, { recursive: true })
  const map = fs.readFileSync(setup + '.blockmap')
  const index = read(dir)
  fs.writeFileSync(path.join(dir, version + '.blockmap'), map)
  index[version] = { installer: sha256(fs.readFileSync(setup)), map: sha256(map) }
  write(dir, index)
}

module.exports = { lucid, admin: (dir = committed) => list(dir), rememberAdmin }
