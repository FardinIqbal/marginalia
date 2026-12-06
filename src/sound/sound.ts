export type Cue = "click" | "slide" | "drop" | "scratch" | "thunk" | "stamp"

let context: AudioContext | null = null
let noise: AudioBuffer | null = null
let muted = false

function audio() {
  if (muted || typeof AudioContext === "undefined") return null
  context ??= new AudioContext()
  if (context.state === "suspended") void context.resume()
  if (!noise) {
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
  }
  return context
}

function burst(ctx: AudioContext, { at = 0, length, filter, frequency, q = 1, gain, sweepTo }: {
  at?: number
  length: number
  filter: BiquadFilterType
  frequency: number
  q?: number
  gain: number
  sweepTo?: number
}) {
  const start = ctx.currentTime + at
  const source = ctx.createBufferSource()
  source.buffer = noise
  const band = ctx.createBiquadFilter()
  band.type = filter
  band.frequency.setValueAtTime(frequency, start)
  if (sweepTo) band.frequency.exponentialRampToValueAtTime(sweepTo, start + length)
  band.Q.value = q
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(0.0001, start)
  amp.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.012, length / 4))
  amp.gain.exponentialRampToValueAtTime(0.0001, start + length)
  source.connect(band).connect(amp).connect(ctx.destination)
  source.start(start, Math.random() * 0.5, length + 0.05)
}

function tone(ctx: AudioContext, { at = 0, frequency, length, gain, type = "triangle" }: {
  at?: number
  frequency: number
  length: number
  gain: number
  type?: OscillatorType
}) {
  const start = ctx.currentTime + at
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(frequency, start)
  osc.frequency.exponentialRampToValueAtTime(frequency * 0.6, start + length)
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(gain, start)
  amp.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(amp).connect(ctx.destination)
  osc.start(start)
  osc.stop(start + length + 0.02)
}

const cues: Record<Cue, (ctx: AudioContext) => void> = {
  click: (ctx) => {
    burst(ctx, { length: 0.025, filter: "highpass", frequency: 2400, gain: 0.35 })
    tone(ctx, { frequency: 1900, length: 0.03, gain: 0.08, type: "square" })
    burst(ctx, { at: 0.055, length: 0.02, filter: "highpass", frequency: 3200, gain: 0.18 })
  },
  slide: (ctx) => burst(ctx, { length: 0.22, filter: "bandpass", frequency: 1400, sweepTo: 2600, q: 0.7, gain: 0.12 }),
  drop: (ctx) => {
    burst(ctx, { length: 0.16, filter: "bandpass", frequency: 2200, sweepTo: 900, q: 0.8, gain: 0.14 })
    tone(ctx, { at: 0.12, frequency: 180, length: 0.08, gain: 0.12, type: "sine" })
  },
  scratch: (ctx) => {
    for (let i = 0; i < 4; i += 1) burst(ctx, { at: i * 0.055, length: 0.05, filter: "bandpass", frequency: 3400 + i * 300, q: 3, gain: 0.08 })
  },
  thunk: (ctx) => {
    tone(ctx, { frequency: 140, length: 0.14, gain: 0.25, type: "sine" })
    burst(ctx, { length: 0.05, filter: "lowpass", frequency: 900, gain: 0.25 })
  },
  stamp: (ctx) => {
    burst(ctx, { length: 0.06, filter: "lowpass", frequency: 700, gain: 0.4 })
    tone(ctx, { frequency: 96, length: 0.18, gain: 0.3, type: "sine" })
    burst(ctx, { at: 0.04, length: 0.25, filter: "bandpass", frequency: 1800, sweepTo: 3000, q: 0.6, gain: 0.08 })
  },
}

export function play(cue: Cue) {
  const ctx = audio()
  if (ctx) cues[cue](ctx)
}

export function setMuted(next: boolean) {
  muted = next
}

export function cueFor(reason: string): Cue | null {
  const table: Record<string, Cue> = {
    "add-card": "drop",
    drag: "slide",
    "move-key": "slide",
    "connect-key": "scratch",
    "connect-drag": "scratch",
    connect: "scratch",
    relabel: "scratch",
    tag: "click",
    "remove-card": "thunk",
    "remove-edge": "thunk",
    group: "slide",
    ungroup: "slide",
    undo: "thunk",
    redo: "thunk",
  }
  return table[reason] ?? null
}
