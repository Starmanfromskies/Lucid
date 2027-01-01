// Messages and attachments as the chat uses them. Everything leaves this PC encrypted, and everything
// that arrives is opened here, so the rest of the app works with readable messages.
import { api, downloadBytes } from '../api.ts'
import { INLINE_GIF_LIMIT } from '../gifMedia.ts'
import { sendLarge } from '../transfers.ts'
import { openMessages, withEncrypted, type Payload, type Sealed } from './conversation.ts'
import { decryptFile, encryptedSize, encryptFile, fromBase64, toBase64, randomBytes } from './crypto.ts'
import { pictureTooLarge } from './pictureLimit.ts'

export type MessageFile = {
  name: string
  size: number
  // The key of an encrypted attachment.
  key?: string
}
export type Message = {
  id: number
  userId: number
  text: string
  createdAt: number
  editedAt: number | null
  replyTo: number | null
  pinned: boolean
  file: MessageFile | null
  reactions: { emoji: string; userIds: number[] }[]
  // True when it came end-to-end encrypted. Messages from before Lucid 1.0.61 did not.
  encrypted?: boolean
  // Encrypted, but it cannot be shown.
  sealed?: Sealed
}
type Row = Message & { enc?: string }
type Page = { channelId: number; before?: number; after?: number; search?: string; pinned?: boolean }

const PAGE = 100
const sealedText: Record<Sealed, string> = {
  waiting: 'Encrypted message. It opens as soon as another member of this conversation is online.',
  closed: 'Encrypted message from before you could read this conversation.',
  broken: 'This message could not be verified, so Lucid does not show it.',
}

function opened(row: Row, content: Payload | Sealed | undefined): Message {
  const { enc: _, ...message } = row
  if (content === undefined) return message
  if (typeof content === 'string')
    return { ...message, encrypted: true, sealed: content, text: sealedText[content], file: null }
  const { t, f, o } = content
  return {
    ...message,
    encrypted: true,
    text: String(t),
    file: f ? { name: String(f.n), size: Number(f.s), key: String(f.k) } : o ? message.file : null,
  }
}
async function open(channelId: number, rows: Row[]) {
  const contents = await openMessages(channelId, rows)
  return rows.map((row, i) => opened(row, contents[i]))
}

async function fetchPage({ channelId, before, after, pinned }: Page) {
  const { messages } = await api<{ messages: Row[] }>('messages', { channelId, before, after, pinned })
  return open(channelId, messages)
}

/** One page of a conversation, oldest first. A full page has 100 messages. */
export function loadMessages(page: Page): Promise<Message[]> {
  return page.search ? searchPage(page as Page & { search: string }) : fetchPage(page)
}

// The server cannot read the messages, so the search happens here. It walks back through the
// conversation once and keeps what it has read until something in there changes.
const scans = new Map<number, { items: Message[]; complete: boolean; newer: boolean }>()
const SCAN_PAGES = 400
export function forgetSearches(channelId?: number) {
  if (channelId === undefined) scans.clear()
  else scans.delete(channelId)
}
if (typeof window !== 'undefined')
  window.addEventListener?.('drift-event', (ev) => {
    const { type, action, channelId } = (ev as CustomEvent).detail ?? {}
    if (type === 'keys' || type === 'ready') return forgetSearches()
    if (type !== 'messages') return
    const scan = scans.get(channelId)
    if (scan && action === 'send') scan.newer = true
    else if (action !== 'react') scans.delete(channelId)
  })

async function searchPage({ channelId, before = Infinity, search, pinned }: Page & { search: string }) {
  // Another conversation is in front now. One scan at a time keeps the memory small.
  for (const id of scans.keys()) if (id !== channelId) scans.delete(id)
  const scan = scans.get(channelId) ?? { items: [], complete: false, newer: false }
  scans.set(channelId, scan)
  const needle = search.toLowerCase()
  const fits = (m: Message) =>
    !m.sealed &&
    m.id < before &&
    (!pinned || m.pinned) &&
    (m.text.toLowerCase().includes(needle) || !!m.file?.name.toLowerCase().includes(needle))
  while (scan.newer && scan.items.length) {
    const added = await fetchPage({ channelId, after: scan.items.at(-1)!.id })
    scan.items.push(...added)
    scan.newer = added.length === PAGE
  }
  let found = scan.items.filter(fits)
  for (let n = 0; found.length < PAGE && !scan.complete && n < SCAN_PAGES; n++) {
    const older = await fetchPage({ channelId, before: scan.items[0]?.id })
    scan.items.unshift(...older)
    scan.complete = older.length < PAGE
    found = older.filter(fits).concat(found)
  }
  return found.slice(-PAGE)
}

type Draft = { channelId: number; text: string; replyTo?: number | null; file?: File; expression?: boolean }
/** Encrypts and sends a message. `progress` gets the percentage of a large attachment. */
export async function sendMessage(draft: Draft, progress: (percent: number) => void): Promise<Message> {
  const { channelId, text, replyTo = null, file, expression } = draft
  const key = file && randomBytes(32)
  const body = file && (await encryptFile(file, key!))
  const payload = {
    t: text,
    r: replyTo,
    f: file ? { n: file.name, s: file.size, k: toBase64(key!) } : null,
  }
  const row = await withEncrypted(channelId, payload, async (enc) => {
    const message = { channelId, enc, replyTo, expression }
    if (body && body.size > INLINE_GIF_LIMIT)
      return (await sendLarge(new File([body], 'encrypted.bin'), message, progress)).message as Row
    return (
      await api<{ message: Row }>('send', {
        ...message,
        file: body && { name: 'encrypted.bin', data: await blobToBase64(body) },
      })
    ).message
  })
  return opened(row, { u: '', d: 0, ...payload })
}

export async function editMessage(channelId: number, message: Message, text: string) {
  const { file, replyTo } = message
  const f = file?.key ? { n: file.name, s: file.size, k: file.key } : null
  await withEncrypted(channelId, { t: text, r: replyTo, f, ...(file && !f && { o: 1 as const }) }, (enc) =>
    api('edit', { messageId: message.id, enc }),
  )
}

/** Attachments above 8 MiB have their own way to and from the server. */
export const isLarge = ({ size, key }: MessageFile) => (key ? encryptedSize(size) : size) > INLINE_GIF_LIMIT

/** The readable bytes of an attachment. Nobody but the receiving app can check what is inside. */
export async function attachmentBytes(
  messageId: number,
  file: MessageFile,
  progress: (received: number) => void = () => {},
): Promise<Uint8Array<ArrayBuffer>> {
  const stored = isLarge(file)
    ? await downloadBytes(messageId, progress)
    : // The server sends base64, which is a third longer than the file.
      fromBase64(
        (await api<{ data: string }>('file', { messageId }, (n) => progress(Math.min(file.size, n * 0.75))))
          .data,
      )
  if (!file.key) return stored as Uint8Array<ArrayBuffer>
  let plain
  try {
    plain = await decryptFile(stored, fromBase64(file.key))
  } catch {
    throw Error('This file was damaged or changed on the way.')
  }
  if (plain.length !== file.size) throw Error('This file was damaged or changed on the way.')
  return plain as Uint8Array<ArrayBuffer>
}
/** Refuses pictures that announce more pixels than a PC can open safely. */
export function checkPicture(name: string, bytes: Uint8Array) {
  if (pictureTooLarge(name, bytes))
    throw Error('This picture has too many pixels to open safely. Save it to open it in another app.')
}

export function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Could not read this file.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(blob)
  })
}
