import { useEffect, useRef } from 'react'

const LINES = 104
// From this line on the color is lighter.
const LIGHT = 78
// The space the curves are drawn in. It stretches with the panel.
const WIDTH = 640
const HEIGHT = 440
const THICKNESS = 1.2
// Straight pieces in each half of a line.
const PIECES = 48
// The flow comes up from the resting shape over this many milliseconds.
const RISE = 2600

/** One slow swing. The periods in seconds have no common beat, so the movement never visibly repeats. */
const swing = (seconds: number, period: number, phase: number) =>
  Math.sin((seconds / period) * 2 * Math.PI + phase)

/** The heights of the six points that shape each line. Every line swings a little later than the last. */
function shape(heights: Float32Array, elapsed: number) {
  const s = elapsed / 1000
  const rise = Math.min(1, elapsed / RISE)
  const k = rise * rise * (3 - 2 * rise)
  for (let n = 0; n < LINES; n++) {
    const t = n / (LINES - 1)
    heights.set(
      [
        240 + t * 170 + k * 16 * swing(s, 9.1, t * 1.5),
        260 - t * 298 + k * 44 * swing(s, 7.3, 1 + t * 1.9),
        65 + t * 446 + k * 48 * swing(s, 8.3, 2.4 + t * 1.7),
        155 + t * 151 + k * 17 * swing(s, 6.7, 3.3 + t * 1.4),
        92 - t * 215 + k * 42 * swing(s, 7.9, 4.2 + t * 1.8),
        220 + t * 138 + k * 20 * swing(s, 10.3, 5.1 + t * 1.3),
      ],
      n * 6,
    )
  }
}

type Painter = (heights: Float32Array, accent: string) => void

// Drawing a hundred long curves with the 2D canvas kept almost a whole CPU core busy. As triangles they
// cost next to nothing.
const VERTEX = `#version 300 es
layout(location = 0) in vec3 first;
layout(location = 1) in vec3 second;
uniform vec2 size;
uniform vec3 accent;
out float away;
out float half_;
out vec4 tint;
void main() {
  int corner = gl_VertexID;
  float at = float(corner / 2) / float(${PIECES});
  bool left = at <= 1.0;
  float u = left ? at : at - 1.0;
  // The mirrored handle keeps the line smooth where its halves meet.
  vec2 a = left ? vec2(-12.0, first.x) : vec2(318.0, second.x);
  vec2 b = left ? vec2(112.0, first.y) : vec2(487.0, 2.0 * second.x - first.z);
  vec2 c = left ? vec2(149.0, first.z) : vec2(496.0, second.y);
  vec2 d = left ? vec2(318.0, second.x) : vec2(670.0, second.z);
  float v = 1.0 - u;
  vec2 point = v * v * v * a + 3.0 * v * v * u * b + 3.0 * v * u * u * c + u * u * u * d;
  vec2 along = v * v * (b - a) + 2.0 * v * u * (c - b) + u * u * (d - c);
  vec2 scale = size / vec2(${WIDTH}.0, ${HEIGHT}.0);
  vec2 way = along * scale;
  half_ = ${THICKNESS / 2} * scale.x * scale.y * length(along) / length(way);
  float side = (corner & 1) == 0 ? -1.0 : 1.0;
  away = side * (half_ + 1.0);
  vec2 pixel = point * scale + normalize(vec2(-way.y, way.x)) * away;
  gl_Position = vec4(pixel.x / size.x * 2.0 - 1.0, 1.0 - pixel.y / size.y * 2.0, 0.0, 1.0);
  float t = float(gl_InstanceID) / ${LINES - 1}.0;
  tint = vec4(gl_InstanceID < ${LIGHT} ? accent : mix(accent, vec3(1.0), 0.5), 0.32 + t * 0.61);
}`
const FRAGMENT = `#version 300 es
precision highp float;
in float away;
in float half_;
in vec4 tint;
out vec4 color;
void main() {
  // How much of this pixel the line covers.
  float d = abs(away);
  float covered = clamp(half_ + 0.5 - d, 0.0, 1.0) - clamp(0.5 - half_ - d, 0.0, 1.0);
  color = vec4(tint.rgb, 1.0) * tint.a * covered;
}`

/** Any CSS color as red, green and blue from 0 to 1. */
function channels(color: string) {
  const dot = document.createElement('canvas')
  dot.width = dot.height = 1
  const context = dot.getContext('2d', { willReadFrequently: true })!
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n / 255)
}

function graphicsCard(canvas: HTMLCanvasElement): Painter | undefined {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' })
  if (!gl) return
  const program = gl.createProgram()
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('Sign-in wave:', gl.getProgramInfoLog(program))
    return
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  for (const place of [0, 1]) {
    gl.enableVertexAttribArray(place)
    gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 24, place * 12)
    gl.vertexAttribDivisor(place, 1)
  }
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const size = gl.getUniformLocation(program, 'size')
  const color = gl.getUniformLocation(program, 'accent')
  let painted = ''
  return (heights, accent) => {
    if (accent !== painted) gl.uniform3fv(color, channels((painted = accent)))
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(size, canvas.width, canvas.height)
    gl.bufferData(gl.ARRAY_BUFFER, heights, gl.STREAM_DRAW)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (PIECES * 2 + 1) * 2, LINES)
  }
}

/** The wave on the sign-in page. Its lines swing one after another, like cloth. */
export function SignInWave() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const style = getComputedStyle(canvas)
    const heights = new Float32Array(LINES * 6)
    let paint = graphicsCard(canvas)
    let elapsed = 0
    let last = 0
    let frame = 0
    let timer: number | undefined
    const draw = () => {
      if (!canvas.width) return
      shape(heights, elapsed)
      paint?.(heights, style.color)
    }
    const step = (now: number) => {
      if (style.animationPlayState !== 'running') {
        // After a rest the wave goes on from where it stood.
        last = 0
        timer = window.setTimeout(() => (frame = requestAnimationFrame(step)), 250)
        return
      }
      frame = requestAnimationFrame(step)
      // At most about 60 times a second, also on a faster display.
      if (last && now - last < 15) return
      elapsed += last ? Math.min(now - last, 100) : 0
      last = now
      draw()
    }
    frame = requestAnimationFrame(step)
    const sizes = new ResizeObserver(([entry]) => {
      const [box] = entry.devicePixelContentBoxSize
      canvas.width = box.inlineSize
      canvas.height = box.blockSize
      draw()
    })
    sizes.observe(canvas, { box: 'device-pixel-content-box' })
    // A driver restart takes the drawing away and gives it back.
    const lost = (e: Event) => e.preventDefault()
    const restored = () => {
      paint = graphicsCard(canvas)
      draw()
    }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      sizes.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    }
  }, [])
  return <canvas ref={ref} className="ribbon" aria-hidden />
}
