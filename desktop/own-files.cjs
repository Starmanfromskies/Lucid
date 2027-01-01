const path = require('node:path')
const { fileURLToPath } = require('node:url')

const roots = ['dist', 'desktop'].map((name) => path.join(__dirname, '..', name) + path.sep)

// Windows paths ignore case, and the unpacked files of the installed app have their own folder.
const normal = (file) => {
  const clean = path.normalize(file).replace('app.asar.unpacked', 'app.asar')
  return process.platform === 'win32' ? clean.toLowerCase() : clean
}

function ownFile(url) {
  try {
    const file = normal(fileURLToPath(url))
    return roots.some((root) => file.startsWith(normal(root)))
  } catch {
    return false
  }
}

module.exports = { ownFile }
