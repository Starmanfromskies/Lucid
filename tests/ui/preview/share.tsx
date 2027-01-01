// Local preview only: the Share your screen window, without a call. It opens again after it is closed.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SharePicker } from '../../../src/SharePicker'
import { getPreferences } from '../../../src/preferences'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/rubik/index.css'
import '../../../src/app.css'

function Preview() {
  const [round, setRound] = useState(0)
  const again = () => setRound(round + 1)
  return (
    <SharePicker
      key={round}
      values={getPreferences()}
      serverStream={{ height: 1080, fps: 60, mbps: 12, priority: 'motion' }}
      close={again}
      share={() => new Promise((done) => setTimeout(() => (again(), done()), 1200))}
    />
  )
}
createRoot(document.getElementById('root')!).render(<Preview />)
