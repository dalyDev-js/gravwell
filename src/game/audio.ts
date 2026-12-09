/**
 * Audio: CC0 sample-based SFX through Web Audio buffers, plus a streamed orchestral soundtrack.
 * Music plays from <audio> elements routed into the same AudioContext (MediaElementSource):
 * stereo, long tracks without decoding ~40 MB of PCM into memory on phones. Tracks cross-fade.
 */
const SFX = [
  'launch', 'dust', 'crash', 'lost', 'portal', 'fanfare', 'star', 'tick',
  'move', 'select', 'aim', 'nearmiss', 'reset', 'start', 'ready',
] as const
export type SfxName = (typeof SFX)[number]

export const TRACKS = {
  menu: { file: 'music-menu', title: 'Moonlit Lullaby for the Lost' },
  celestial: { file: 'music-celestial', title: 'Celestial Harmony' },
  winged: { file: 'music-winged', title: 'The Winged Forest' },
  forest: { file: 'music-forest', title: 'Beautiful Forest' },
} as const
export type TrackName = keyof typeof TRACKS
const LEVEL_TRACKS: TrackName[] = ['celestial', 'winged', 'forest']
export const trackForLevel = (n: number): TrackName => LEVEL_TRACKS[(n - 1) % LEVEL_TRACKS.length]

export const sound = { sfx: true, music: true }

const MUSIC_LEVEL = 0.55
let ctx: AudioContext | null = null
let sfxBus: GainNode | null = null
let musicBus: GainNode | null = null
const buffers = new Map<string, AudioBuffer>()
let loading: Promise<void> | null = null
let current: TrackName = 'menu'
let ducked = false
const players = new Map<TrackName, { el: HTMLAudioElement; gain: GainNode; stopTimer: number }>()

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
  sfxBus.gain.value = sound.sfx ? 0.75 : 0
  sfxBus.connect(master)
  musicBus = ctx.createGain()
  musicBus.gain.value = sound.music ? MUSIC_LEVEL : 0
  musicBus.connect(master)
  loading = Promise.all(SFX.map(fetchBuffer)).then(() => undefined).catch(() => { /* offline: stay silent */ })
  return ctx
}

function player(name: TrackName) {
  let p = players.get(name)
  if (p || !ctx || !musicBus) return p
  const el = new Audio(`${base}audio/${TRACKS[name].file}.mp3`)
  el.loop = true
  el.preload = name === current ? 'auto' : 'metadata'
  el.setAttribute('playsinline', '')
  const src = ctx.createMediaElementSource(el)
  const gain = ctx.createGain()
  gain.gain.value = 0
  src.connect(gain).connect(musicBus)
  p = { el, gain, stopTimer: 0 }
  players.set(name, p)
  return p
}

/** Cross-fade to a track. Call from a click/tap handler so iOS lets the element start. */
export function playTrack(name: TrackName) {
  current = name
  if (!ctx || ctx.state !== 'running' || !sound.music) return
  const t = ctx.currentTime
  for (const [n, p] of players) {
    if (n === name) continue
    p.gain.gain.cancelScheduledValues(t)
    p.gain.gain.setTargetAtTime(0, t, 0.5)
    clearTimeout(p.stopTimer)
    p.stopTimer = window.setTimeout(() => p.el.pause(), 2500)
  }
  const p = player(name)
  if (!p) return
  clearTimeout(p.stopTimer)
  p.gain.gain.cancelScheduledValues(t)
  p.gain.gain.setTargetAtTime(1, t, 0.6)
  if (p.el.paused) void p.el.play().catch(() => { /* blocked until next gesture */ })
}

/** Call from inside a user gesture (pointerdown / click / keydown). */
export function unlockAudio() {
  const c = ensureContext()
  if (c.state !== 'running') void c.resume().then(() => playTrack(current))
  else if (sound.music && (players.get(current)?.el.paused ?? true)) playTrack(current)
}

export function preloadAudio() {
  // Decoding works on a suspended context, so warm the SFX up before the first tap.
  ensureContext()
  return loading
}

/** Dip the music under results / fanfares. */
export function duck(on: boolean) {
  if (!ctx || !musicBus || ducked === on) return
  ducked = on
  musicBus.gain.setTargetAtTime(sound.music ? (on ? MUSIC_LEVEL * 0.35 : MUSIC_LEVEL) : 0, ctx.currentTime, 0.25)
}

export function applySoundSettings() {
  if (!ctx || !sfxBus || !musicBus) return
  sfxBus.gain.setTargetAtTime(sound.sfx ? 0.75 : 0, ctx.currentTime, 0.05)
  musicBus.gain.setTargetAtTime(sound.music ? (ducked ? MUSIC_LEVEL * 0.35 : MUSIC_LEVEL) : 0, ctx.currentTime, 0.2)
  if (sound.music) playTrack(current)
  else for (const p of players.values()) p.el.pause()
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

/** Small status hook for debugging audio on devices (read-only). */
;(globalThis as unknown as { __gravwellAudio: () => unknown }).__gravwellAudio = () => ({
  context: ctx?.state ?? 'none',
  current,
  playing: [...players].filter(([, p]) => !p.el.paused).map(([n, p]) => ({ track: n, t: Math.round(p.el.currentTime * 10) / 10, gain: Math.round(p.gain.gain.value * 100) / 100 })),
})
