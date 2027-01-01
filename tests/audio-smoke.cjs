// Run with electron tests/audio-smoke.cjs after vite build. No hardware or network required.
const { app, BrowserWindow, session, ipcMain } = require('electron')
const { join, resolve } = require('node:path')
const fs = require('node:fs')
app.setAppUserModelId('app.driftcall.audio.fixture')
app.setPath('userData', fs.mkdtempSync(join(app.getPath('temp'), 'lucid-audio-')))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
const report = resolve('release/audio-smoke.json')
const root = process.argv.includes('--packaged')
  ? resolve('release', process.platform === 'linux' ? 'linux-unpacked' : 'win-unpacked', 'resources/app.asar')
  : process.cwd()
async function exercise(url) {
  const { voiceChain } = await import(url)
  const audio = new AudioContext({ sampleRate: 48000 })
  await audio.resume()
  const results = []
  // Chromium applies System suppression at capture, covered by the virtual
  // microphone in test:ui. Buffer sources exercise the resampler and DSP.
  for (const noiseMode of ['off', 'rnnoise', 'gtcrn', 'dfn3']) {
    const bus = audio.createGain()
    const graph = await voiceChain(audio, bus, { noiseMode })
    const analyser = audio.createAnalyser()
    analyser.fftSize = 16384
    graph.output.connect(analyser).connect(audio.createMediaStreamDestination())
    for (const rate of [8000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000, 192000]) {
      const source = audio.createBufferSource()
      const buffer = audio.createBuffer(1, rate, rate)
      const values = buffer.getChannelData(0)
      // Continuous voiced harmonics plus a repeating sweep from 100 Hz up
      // to 20 kHz or below the input Nyquist limit, whichever is lower.
      const ceiling = Math.min(20000, rate * 0.45)
      for (let i = 0; i < values.length; i++) {
        const t = i / rate,
          phase = 2 * Math.PI * (125 * t + 14 * t * t),
          u = t % 0.125
        values[i] =
          0.11 *
            (1 + 0.5 * Math.sin(30 * t)) *
            (Math.sin(phase) + 0.6 * Math.sin(4 * phase) + 0.2 * Math.sin(13 * phase)) +
          0.016 * Math.sin(2 * Math.PI * (100 * u + 4 * (ceiling - 100) * u * u))
      }
      source.buffer = buffer
      source.loop = true
      source.connect(bus)
      source.start()
      const end = audio.currentTime + 0.55
      while (audio.currentTime < end) await new Promise((resolve) => setTimeout(resolve, 50))
      const data = new Float32Array(analyser.fftSize)
      analyser.getFloatTimeDomainData(data)
      let peak = 0,
        gap = 0,
        maxGap = 0,
        power = 0
      for (const x of data) {
        power += x * x
        peak = Math.max(peak, Math.abs(x))
        gap = x === 0 ? gap + 1 : 0
        maxGap = Math.max(maxGap, gap)
      }
      results.push({ noiseMode, rate, ceiling, peak, rms: Math.sqrt(power / data.length), maxGap })
      source.stop()
      source.disconnect()
    }
    analyser.disconnect()
    graph.close()
  }
  await audio.close()
  return results
}
app
  .whenReady()
  .then(async () => {
    session.defaultSession.webRequest.onBeforeRequest((d, cb) =>
      cb({ cancel: /^https?:|^wss?:/.test(d.url) }),
    )
    ipcMain.handle('intro-ready', () => new Promise(() => {}))
    ipcMain.handle('intro-card', () => {})
    const win = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      webPreferences: { backgroundThrottling: false, preload: join(root, 'desktop/splash.cjs') },
    })
    const errors = []
    win.webContents.on('console-message', (e) => {
      if (e.level === 'error' && !e.message.includes('intro-ready')) errors.push(e.message.slice(0, 200))
    })
    const chunk = fs.readdirSync(join(root, 'dist/assets')).find((name) => name.startsWith('audioEngine-'))
    await win.loadFile(join(root, 'dist/index.html'))
    const rows = await win.webContents.executeJavaScript(
      '(' + exercise.toString() + ')("./assets/' + chunk + '")',
    )
    fs.writeFileSync(report, JSON.stringify({ rows, errors }))
    app.exit(
      rows.length === 40 &&
        rows.every((r) => r.peak > 0 && r.peak < 1 && Number.isFinite(r.rms) && r.maxGap < 128) &&
        !errors.length
        ? 0
        : 1,
    )
  })
  .catch((e) => {
    fs.writeFileSync(report, e.stack)
    app.exit(1)
  })
