// The music parts of a call without a LiveKit room, for tests/ui/addons.mjs.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { RoomPlayer } from '../../src/model'
import { FeatureProvider } from '../../src/FeatureGate'
import RoomMusic from '../../src/RoomMusic'
import '../../src/voice.css'

const harness = (window as any).__harness
function Call() {
  const [player, setPlayer] = useState<RoomPlayer>()
  const [features, setFeatures] = useState<Record<string, string>>({})
  const [volume, onVolume] = useState(60)
  const [open, show] = useState(true)
  const [me, setMe] = useState(1)
  Object.assign(harness, { setPlayer, setFeatures, setMe, showMusic: show })
  const { users, servers } = harness.state
  return (
    <FeatureProvider features={features as never}>
      <div className="vc-call" style={{ position: 'fixed', inset: 0, zIndex: 9999 }}>
        <div style={{ flex: 1 }} />
        <RoomMusic
          server={servers[0]}
          channelId={11}
          player={player}
          me={me}
          users={users}
          clientId={'a'.repeat(32)}
          output={{ deafened: false, output: '', outputVolume: 100 }}
          volume={volume}
          onVolume={onVolume}
          open={open}
          show={() => show(true)}
          close={() => show(false)}
        />
        <div className="vc-actions">
          <button title="Leave voice" className="end">
            Leave
          </button>
        </div>
      </div>
    </FeatureProvider>
  )
}
const node = document.createElement('div')
document.body.append(node)
createRoot(node).render(<Call />)
