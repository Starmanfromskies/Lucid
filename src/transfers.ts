import { currentSession, host, responseError } from './api'
export function sendLarge(
  file: File,
  payload: { enc: string; channelId: number; replyTo?: number | null; expression?: boolean },
  progress: (n: number) => void,
): Promise<{ message: any }> {
  return upload('upload', file, { ...payload, name: file.name }, 'message', progress)
}
/** Adds a song to the Music bot of a server. */
export function sendSong(
  file: File,
  song: { serverId: number; title: string; artist: string; duration: number },
  progress: (n: number) => void,
): Promise<{ trackId: number }> {
  return upload('musicUpload', file, song, 'trackId', progress)
}
// `answer` names the field that a complete response has.
function upload(
  action: string,
  file: File,
  payload: unknown,
  answer: string,
  progress: (n: number) => void,
): Promise<any> {
  const session = currentSession()
  const xhr = new XMLHttpRequest()
  xhr.open('POST', host + '/api/' + action)
  xhr.setRequestHeader('Authorization', 'Bearer ' + session)
  xhr.setRequestHeader('Content-Type', 'application/octet-stream')
  const meta = JSON.stringify(payload)
  xhr.setRequestHeader('X-Drift-Meta', btoa(String.fromCharCode(...new TextEncoder().encode(meta))))
  xhr.responseType = 'json'
  return new Promise((resolve, reject) => {
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.floor((100 * e.loaded) / e.total))
    }
    // A non-JSON body (such as a proxy error page) arrives as null.
    xhr.onload = () =>
      xhr.status === 200 && xhr.response?.[answer]
        ? resolve(xhr.response)
        : reject(
            xhr.status === 200
              ? Error('Upload failed.')
              : responseError(xhr.status, xhr.response ?? undefined, session),
          )
    xhr.onerror = xhr.onabort = () => reject(Error('Transfer interrupted. Please try again.'))
    xhr.send(file)
  })
}
export async function saveLarge(
  messageId: number,
  name: string,
  progress: (n: number) => void,
  // The key of an encrypted attachment. It is opened piece by piece while it is written.
  key?: string,
): Promise<void> {
  const stop = window.drift.transferProgress((id, n) => {
    if (id === messageId) progress(n)
  })
  try {
    await window.drift.download(messageId, name, currentSession(), key)
  } finally {
    stop()
  }
}
