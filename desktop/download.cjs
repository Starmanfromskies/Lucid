const { createWriteStream, promises: fs } = require('node:fs')
const { request } = require('node:https')
const tls = require('node:tls')
const { createDecipheriv, randomUUID } = require('node:crypto')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const PIECE = 1024 * 1024
const TAG = 16
// Opens an encrypted attachment while it arrives. The format is described in src/secure/crypto.ts.
// A piece that was changed, moved or left out ends the download, and no file stays behind.
function decrypter(key) {
  const secret = Buffer.from(key, 'base64')
  if (secret.length !== 32) throw Error('Invalid attachment key.')
  let parts = []
  let held = 0
  let index = 0
  const open = (piece, last) => {
    if (piece.length < TAG) throw Error('The attachment was damaged or changed on the way.')
    const iv = Buffer.alloc(12)
    iv.writeUInt32BE(index++, 7)
    iv[11] = last ? 1 : 0
    const decipher = createDecipheriv('aes-256-gcm', secret, iv)
    decipher.setAuthTag(piece.subarray(-TAG))
    try {
      return Buffer.concat([decipher.update(piece.subarray(0, -TAG)), decipher.final()])
    } catch {
      throw Error('The attachment was damaged or changed on the way.')
    }
  }
  return new Transform({
    transform(chunk, _encoding, done) {
      parts.push(chunk)
      held += chunk.length
      // A full piece waits for one more byte, because only then it is not the last one.
      if (held <= PIECE + TAG) return done()
      try {
        let data = Buffer.concat(parts)
        while (data.length > PIECE + TAG) {
          this.push(open(data.subarray(0, PIECE + TAG), false))
          data = data.subarray(PIECE + TAG)
        }
        parts = [data]
        held = data.length
        done()
      } catch (error) {
        done(error)
      }
    },
    flush(done) {
      try {
        done(null, open(Buffer.concat(parts), true))
      } catch (error) {
        done(error)
      }
    },
  })
}

// Only the desktop process handles the chosen path. Keep file bytes out of IPC.
module.exports = async function download(messageId, destination, token, progress, key) {
  const network = require('./network.cjs')
  const target = network.routed()
  const tmp = destination + '.' + randomUUID() + '.part'
  const stream = await new Promise((resolve, reject) => {
    const opts = {
      hostname: target.host,
      port: target.port || 443,
      agent: target.agent ?? false,
      ca: target.ca,
      path: '/api/download',
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      timeout: 60000,
    }
    if (target.pin && !target.agent) {
      opts.checkServerIdentity = (servername, cert) => {
        const err = tls.checkServerIdentity(servername, cert)
        if (err) return err
        return cert.fingerprint256 === target.pin ? undefined : Error('Certificate pin mismatch')
      }
    }
    const req = request(opts, (res) => {
      if (target.pin && res.socket?.getPeerCertificate) {
        const peer = res.socket.getPeerCertificate()
        if (peer?.fingerprint256 && peer.fingerprint256 !== target.pin) {
          res.destroy()
          return reject(Error('Certificate pin mismatch'))
        }
      }
      resolve(res)
    })
    req.on('timeout', () => req.destroy(Error('Download timed out.')))
    req.on('error', reject)
    req.end(JSON.stringify({ messageId }))
  })
  if (stream.statusCode !== 200) {
    stream.resume()
    throw Error('Could not download the attachment.')
  }
  const size = Number(stream.headers['content-length'])
  if (!Number.isSafeInteger(size) || size <= 0) {
    stream.resume()
    throw Error('Invalid attachment size.')
  }
  let count = 0,
    last = -1
  try {
    stream.on('data', (chunk) => {
      count += chunk.length
      if (count > size) return stream.destroy(Error('Unexpected download size.'))
      const n = Math.floor((100 * count) / size)
      if (n !== last) {
        last = n
        progress(n)
      }
    })
    await pipeline([stream, ...(key ? [decrypter(key)] : []), createWriteStream(tmp, { flags: 'wx' })])
    if (count !== size) throw Error('Download incomplete.')
    if (process.platform === 'win32')
      await fs.writeFile(tmp + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {})
    await fs.rename(tmp, destination)
  } catch (e) {
    await fs.unlink(tmp).catch(() => {})
    throw e
  }
}
module.exports.decrypter = decrypter
