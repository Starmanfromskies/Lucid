// A mail service for tests and the local preview. It accepts every mail and keeps it in `mails`.
import { once } from 'node:events'
import { createServer } from 'node:tls'

/** The plain text and the page of a mail. */
function read(lines) {
  const found = {}
  for (const one of lines.join('\n').split(/^--[\w-]+$/m)) {
    const [head, ...rest] = one.trim().split('\n\n')
    const type = /^Content-Type: (text\/plain|text\/html)/m.exec(head)?.[1]
    if (type) found[type] = Buffer.from(rest.join(''), 'base64')
  }
  return { text: String(found['text/plain']), html: String(found['text/html']) }
}

export async function startFakeMail(key, cert, answers = {}) {
  const mails = []
  const server = createServer({ key, cert }, (socket) => {
    let data = null
    let text = ''
    let commands = []
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.write('220 test\r\n')
    socket.on('data', (part) => {
      text += part
      for (let end = text.indexOf('\r\n'); end >= 0; end = text.indexOf('\r\n')) {
        const line = text.slice(0, end)
        text = text.slice(end + 2)
        if (data && line !== '.') {
          data.push(line)
          continue
        }
        const verb = data ? '.' : line.split(/[ :]/)[0]
        if (data) {
          const gap = data.indexOf('')
          const body = read(data.slice(gap + 1))
          mails.push({ commands, head: data.slice(0, gap), ...body, code: /^\d{6}$/m.exec(body.text)?.[0] })
          commands = []
          data = null
        } else commands.push(line)
        if (verb === 'DATA') data = []
        const usual = { AUTH: '235 ok', DATA: '354 go', QUIT: '221 bye', EHLO: '250-test\r\n250 AUTH PLAIN' }
        socket.write((answers[verb] ?? usual[verb] ?? '250 ok') + '\r\n')
      }
    })
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, mails, answers, port: server.address().port }
}
