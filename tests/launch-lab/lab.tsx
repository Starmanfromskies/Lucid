// Simulates what Electron tells the launch screen. Launch.tsx and launch.css are the files of the app.
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/rubik/index.css'
import '../../src/app.css'
import { Launch } from '../../src/Launch'
import './lab.css'

type Scenario = 'fast' | 'slow' | 'update'
const names: [Scenario, string][] = [
  ['fast', 'لانچ عادی'],
  ['slow', 'لود طولانی'],
  ['update', 'هنگام آپدیت'],
]
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

// The lab stays offline, like a launch without a network.
window.fetch = () => Promise.reject(new TypeError('Offline'))

// Only the ten second timer of the launch screen is shortened by the skip button.
const realTimeout = window.setTimeout.bind(window)
let offer: { id: number; run: () => void } | undefined
window.setTimeout = ((run: () => void, ms?: number, ...args: unknown[]) => {
  const id = realTimeout(run, ms, ...args)
  if (ms === 10_000) offer = { id, run }
  return id
}) as typeof window.setTimeout

let say = (_: string) => {}
let finishLoading = () => {}
function connect(scenario: Scenario) {
  let health = (_: LaunchHealthStatus) => {}
  let update = (_: unknown) => {}
  const timers = [0]
  const later = (ms: number, run: () => void) => timers.push(realTimeout(run, ms))
  const loaded = new Promise<void>((done) => (finishLoading = done))
  window.drift = {
    waitForScreen: () => loaded,
    expand: () => wait(620),
    chrome: () => say('دکمه‌های پنجره در شبیه‌سازی کاری نمی‌کنند.'),
    recover: async () => say('این دکمه از قبل در برنامه بوده است.'),
    openSupport: async () => say('در برنامه‌ی واقعی، اینجا تلگرام روی @lucid_support باز می‌شود.'),
    onHealthStatus: (cb: typeof health) => {
      health = cb
      return () => {}
    },
    onUpdateStatus: (cb: typeof update) => {
      update = cb
      return () => {}
    },
  } as unknown as typeof window.drift
  if (scenario === 'fast') later(2500, finishLoading)
  if (scenario === 'slow')
    later(10_000, () => health({ state: 'slow', message: 'Still connecting to Lucid…' }))
  if (scenario === 'update')
    for (let n = 0; n <= 90; n++)
      later(1200 + n * 450, () => update({ stage: 'downloading', version: '1.0.61', percent: n }))
  return () => timers.forEach((id) => clearTimeout(id))
}

function Lab() {
  const [run, setRun] = useState<{ scenario: Scenario; id: number }>({ scenario: 'slow', id: 0 })
  const [seconds, setSeconds] = useState(0)
  const [note, setNote] = useState('')
  const [waiting, setWaiting] = useState(true)
  say = setNote
  useEffect(() => {
    const started = performance.now()
    const timer = setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 200)
    return () => clearInterval(timer)
  }, [run])
  const start = (scenario: Scenario) => {
    disconnect()
    offer = undefined
    setNote('')
    setSeconds(0)
    setWaiting(true)
    disconnect = connect(scenario)
    setRun((old) => ({ scenario, id: old.id + 1 }))
  }
  return (
    <>
      <Launch key={run.id}>
        <div className="lab-app">پنجره‌ی اصلی لوسید اینجا باز می‌شود</div>
      </Launch>
      {/* The launch screen makes #root inert, so the controls live outside it. */}
      {createPortal(
        <aside className="lab" dir="rtl">
          {names.map(([id, name]) => (
            <button key={id} aria-pressed={run.scenario === id} onClick={() => start(id)}>
              {name}
            </button>
          ))}
          <i />
          <button
            disabled={run.scenario === 'fast' || !waiting || seconds >= 10}
            onClick={() => {
              if (!offer) return
              clearTimeout(offer.id)
              offer.run()
              setWaiting(false)
            }}
          >
            رد کردن ۱۰ ثانیه
          </button>
          <button disabled={run.scenario !== 'slow'} onClick={() => finishLoading()}>
            پایان لود
          </button>
          <output>{note || `${seconds.toLocaleString('fa')} ثانیه`}</output>
        </aside>,
        document.body,
      )}
    </>
  )
}

let disconnect = connect('slow')
createRoot(document.getElementById('root')!).render(<Lab />)
