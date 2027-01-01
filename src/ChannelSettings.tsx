import { BellOff, ChevronRight, Mic, Trash2 } from 'lucide-react'
import type { Channel, Server } from './model'
import { voiceRates } from './ServerSettings'
import { FeatureNotice, optionLabel, useFeature } from './FeatureGate'

export function ChannelSettings({
  edited,
  server,
  me,
  manager,
  busy,
  confirming,
  confirmDelete,
  remove,
  audioSettings,
}: {
  edited: Channel
  server: Server
  me: number
  manager: boolean
  busy: boolean
  confirming: boolean
  confirmDelete: (value: boolean) => void
  remove: () => void
  audioSettings: () => void
}) {
  const lastText = edited.type === 'text' && server.channels.filter((c) => c.type === 'text').length < 2
  const highVoiceState = useFeature('audio.highBitrate')
  const currentRate = edited.usesServerBitrate ? 0 : edited.audioBitrate || 64
  return (
    <>
      {confirming && (
        <>
          <div className="pu-body">
            <p>
              {edited.type === 'voice'
                ? 'Anyone in it is disconnected.'
                : 'Its messages, pins and files are deleted for everyone.'}{' '}
              This can’t be undone.
            </p>
          </div>
          <footer>
            <span />
            <button type="button" className="secondary" autoFocus onClick={() => confirmDelete(false)}>
              Cancel
            </button>
            <button type="button" className="primary danger-fill" onClick={remove}>
              <Trash2 />
              {busy ? 'Deleting…' : 'Delete channel'}
            </button>
          </footer>
        </>
      )}

      <div hidden={confirming}>
        <div className="pu-body">
          <label>
            Channel name
            <input
              autoFocus={manager}
              name="name"
              required
              maxLength={48}
              defaultValue={edited.name}
              readOnly={!manager}
            />
          </label>
          <label>
            Topic
            <input
              name="topic"
              maxLength={240}
              placeholder={manager ? 'What is this channel for?' : 'No topic'}
              defaultValue={edited.topic}
              readOnly={!manager}
            />
          </label>
          {edited.type === 'voice' ? (
            <>
              <label>
                Voice bitrate
                <select name="audioBitrate" disabled={!manager} defaultValue={currentRate}>
                  <option value={0}>Server default · {server.quality?.audioBitrate ?? 64} kbps</option>
                  {voiceRates(server).map((rate) => {
                    const st = rate > 96 ? highVoiceState : 'enabled'
                    if (st === 'hidden' && rate !== currentRate) return null
                    return (
                      <option key={rate} value={rate} disabled={st !== 'enabled' && rate !== currentRate}>
                        {optionLabel(rate + ' kbps', st)}
                      </option>
                    )
                  })}
                </select>
              </label>
              {highVoiceState !== 'enabled' && highVoiceState !== 'hidden' && (
                <FeatureNotice state={highVoiceState} label="High voice bitrate (128–256 kbps)" />
              )}
              <p className="pu-note">Higher bitrates use more data for clearer voice.</p>
              <button type="button" className="pu-row" onClick={audioSettings}>
                <Mic />
                <span>Microphone and speakers</span>
                <ChevronRight />
              </button>
            </>
          ) : (
            <label className="pu-row">
              <BellOff />
              <span>Mute desktop alerts for this channel</span>
              <input
                name="silentChannel"
                type="checkbox"
                defaultChecked={localStorage.getItem('silent:' + me + ':' + edited.id) === 'true'}
              />
            </label>
          )}
          {manager && lastText && <p className="pu-note">A server needs at least one text channel.</p>}
        </div>
        <footer>
          {manager && (
            <button
              type="button"
              className="pu-delete"
              disabled={lastText}
              onClick={() => confirmDelete(true)}
            >
              <Trash2 />
              Delete channel
            </button>
          )}
          <span />
          <button className="primary">{manager || edited.type === 'text' ? 'Save changes' : 'Done'}</button>
        </footer>
      </div>
    </>
  )
}
