/**
 * Audio: CC0 sample-based SFX + a two-layer soundtrack ("Out in Space", menu + game themes
 * written to be played in sync and cross-faded). Everything runs through one AudioContext so
 * iOS only needs a single unlock inside a user gesture.
 */
const SFX = [
  'launch', 'dust', 'crash', 'lost', 'portal', 'fanfare', 'star', 'tick',
  'move', 'select', 'aim', 'nearmiss', 'reset', 'start', 'ready',
] as const
export type SfxName = (typeof SFX)[number]

export const sound = { sfx: true, music: true }

let ctx: AudioContext | null = null
let sfxBus: GainNode | null = null
let musicBus: GainNode | null = null
let menuGain: GainNode | null = null
let gameGain: GainNode | null = null
const buffers = new Map<string, AudioBuffer>()
let loading: Promise<void> | null = null
let musicStarted = false
let musicMode: 'menu' | 'game' = 'menu'
let ducked = false

const base = import.meta.env.BASE_URL

async function fetchBuffer(name: string) {
  if (!ctx) return
  const res = await fetch(`${base}audio/${name}.mp3`)
  const data = await res.arrayBuffer()
  buffers.set(name, await ctx.decodeAudioData(data))
}

function ensureContext() {
  if (ctx) return ctx
  const nav = navigator as Navigator & { audioSession?: { type: string } }
  // Mix with other apps and follow the iPhone ring/silent switch, like most mobile games.
  if (nav.audioSession) nav.audioSession.type = 'ambient'
  ctx = new AudioContext({ latencyHint: 'interactive' })
  const master = ctx.createGain()
  master.gain.value = 0.9
  master.connect(ctx.destination)
  sfxBus = ctx.createGain()
  sfxBus.gain.value = sound.sfx ? 0.8 : 0
  sfxBus.connect(master)
  musicBus = ctx.createGain()
  musicBus.gain.value = sound.music ? 0.42 : 0
  musicBus.connect(master)
  menuGain = ctx.createGain()
  gameGain = ctx.createGain()
  menuGain.gain.value = musicMode === 'menu' ? 1 : 0
  gameGain.gain.value = musicMode === 'game' ? 1 : 0
  menuGain.connect(musicBus)
  gameGain.connect(musicBus)
  loading = Promise.all([
    ...SFX.map(fetchBuffer),
    fetchBuffer('music-menu'),
    fetchBuffer('music-game'),
  ]).then(() => startMusic()).catch(() => { /* offline without cache: stay silent */ })
  return ctx
}

function startMusic() {
  if (!ctx || musicStarted || ctx.state !== 'running') return
  const menu = buffers.get('music-menu')
  const game = buffers.get('music-game')
  if (!menu || !game || !menuGain || !gameGain) return
  musicStarted = true
  const t = ctx.currentTime + 0.05
  // Menu theme is exactly a quarter of the game theme, so the layers stay in lockstep.
  for (const [buf, gain, len] of [[menu, menuGain, 36], [game, gameGain, 144]] as const) {
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    src.loopStart = 0
    src.loopEnd = Math.min(len, buf.duration)
    src.connect(gain)
    src.start(t)
  }
}

/** Call from inside a user gesture (pointerdown / click / keydown). */
export function unlockAudio() {
  const c = ensureContext()
  if (c.state !== 'running') {
    void c.resume().then(() => startMusic())
  } else startMusic()
}

export function preloadAudio() {
  // Decoding works on a suspended context, so warm everything up before the first tap.
  ensureContext()
  return loading
}

export function setMusicMode(mode: 'menu' | 'game') {
  musicMode = mode
  if (!ctx || !menuGain || !gameGain) return
  const t = ctx.currentTime
  menuGain.gain.cancelScheduledValues(t)
  gameGain.gain.cancelScheduledValues(t)
  menuGain.gain.setTargetAtTime(mode === 'menu' ? 1 : 0, t, 0.4)
  gameGain.gain.setTargetAtTime(mode === 'game' ? 1 : 0, t, 0.4)
}

/** Dip the music under results / fanfares. */
export function duck(on: boolean) {
  if (!ctx || !musicBus || ducked === on) return
  ducked = on
  musicBus.gain.setTargetAtTime(sound.music ? (on ? 0.16 : 0.42) : 0, ctx.currentTime, 0.15)
}

export function applySoundSettings() {
  if (!ctx || !sfxBus || !musicBus) return
  sfxBus.gain.setTargetAtTime(sound.sfx ? 0.8 : 0, ctx.currentTime, 0.05)
  musicBus.gain.setTargetAtTime(sound.music ? (ducked ? 0.16 : 0.42) : 0, ctx.currentTime, 0.2)
}

export function play(name: SfxName, opts: { rate?: number; volume?: number; delay?: number } = {}) {
  if (!ctx || !sfxBus || !sound.sfx || ctx.state !== 'running') return
  const buf = buffers.get(name)
  if (!buf) return
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = opts.rate ?? 1
  const g = ctx.createGain()
  g.gain.value = opts.volume ?? 1
  src.connect(g).connect(sfxBus)
  src.start(ctx.currentTime + (opts.delay ?? 0))
}

export function buzz(pattern: number | number[]) {
  if (sound.sfx && 'vibrate' in navigator) navigator.vibrate(pattern)
}
