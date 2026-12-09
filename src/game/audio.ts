let ctx: AudioContext | null = null
let master: GainNode | null = null
export const sound = { enabled: true }

/** Must be called from inside a user gesture (iOS Safari only unlocks audio there). */
export function unlockAudio() {
  if (!sound.enabled) return
  if (!ctx) {
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    // Game SFX: respect the iOS ring/silent switch like other games do.
    if (nav.audioSession) nav.audioSession.type = 'ambient'
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0.5
    master.connect(ctx.destination)
  }
  if (ctx.state !== 'running') void ctx.resume()
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number) {
  if (!ctx || !master || !sound.enabled || ctx.state !== 'running') return
  const t = ctx.currentTime + delay
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + dur + 0.05)
}

function noise(dur: number, vol: number, from: number, to: number) {
  if (!ctx || !master || !sound.enabled || ctx.state !== 'running') return
  const t = ctx.currentTime
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buf
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  f.Q.value = 1.2
  f.frequency.setValueAtTime(from, t)
  f.frequency.exponentialRampToValueAtTime(to, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(master)
  src.start(t)
}

export const sfx = {
  launch: () => { noise(0.45, 0.5, 300, 2400); tone(220, 0.3, 'sine', 0.15, 0, 660) },
  dust: (i: number) => { const base = [660, 784, 988][i % 3]; tone(base, 0.25, 'triangle', 0.25); tone(base * 2, 0.2, 'sine', 0.08, 0.04) },
  crash: () => { noise(0.6, 0.7, 1200, 80); tone(120, 0.4, 'sawtooth', 0.12, 0, 40) },
  lost: () => tone(440, 0.5, 'sine', 0.15, 0, 110),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.6, 'triangle', 0.2, i * 0.09)),
  tick: () => tone(1200, 0.04, 'sine', 0.05),
}

export function buzz(pattern: number | number[]) {
  if (sound.enabled && 'vibrate' in navigator) navigator.vibrate(pattern)
}
