<script setup vapor lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { Engine, SCORE, type FlightStats } from '../game/engine'
import type { Level } from '../game/physics'
import { LEVEL_COUNT } from '../game/generator'
import { campaignLevel, dailyLevel, prefetch } from '../levels'
import { record } from '../store'
import { play, duck } from '../game/audio'
import type { Mode } from '../App.vue'

const props = defineProps<{ mode: Mode }>()
const emit = defineEmits<{ exit: []; play: [Mode] }>()

interface Row { label: string; value: number; shown: boolean }

const canvas = ref<HTMLCanvasElement>()
const level = ref<Level | null>(null)
const shots = ref(0)
const dust = ref(0)
const flightScore = ref(0)
const result = ref<null | { stars: number; total: number; shown: number; rows: Row[]; best: boolean; starsShown: number }>(null)
const loading = ref(true)
const dailyNo = ref(0)
let engine: Engine | null = null
let timers: number[] = []

const title = computed(() => props.mode.kind === 'daily' ? `DAILY #${dailyNo.value}` : `SECTOR ${String(props.mode.n).padStart(2, '0')}`)
const levelId = computed(() => level.value?.id ?? '')
const score6 = computed(() => String(flightScore.value).padStart(6, '0'))

function clearTimers() { timers.forEach(clearTimeout); timers = [] }
function later(ms: number, fn: () => void) { timers.push(window.setTimeout(fn, ms)) }

async function loadLevel() {
  clearTimers()
  duck(false)
  loading.value = true
  result.value = null
  shots.value = 0
  dust.value = 0
  flightScore.value = 0
  let p: Promise<Level>
  if (props.mode.kind === 'daily') {
    const d = dailyLevel()
    dailyNo.value = d.number
    p = d.level
  } else {
    p = campaignLevel(props.mode.n)
    if (props.mode.n < LEVEL_COUNT) prefetch(props.mode.n + 1)
  }
  const l = await p
  level.value = l
  engine?.load(l)
  loading.value = false
}

function showResult(stats: FlightStats) {
  const bonus = SCORE.shotBonus[shots.value] ?? 0
  const rows: Row[] = [
    { label: 'WORMHOLE', value: SCORE.base, shown: false },
    { label: `STARDUST ×${stats.dust}`, value: SCORE.dust.slice(0, stats.dust).reduce((a, b) => a + b, 0), shown: false },
    { label: `CLOSE CALLS ×${stats.nearMisses}`, value: stats.nearMisses * SCORE.nearMiss, shown: false },
    { label: `SLINGSHOTS ×${stats.slingshots}`, value: stats.slingshots * SCORE.slingshot, shown: false },
    { label: shots.value === 1 ? 'HOLE IN ONE!' : `SHOTS ×${shots.value}`, value: bonus, shown: false },
  ]
  const total = rows.reduce((a, r) => a + r.value, 0)
  const best = record(levelId.value, stats.dust, shots.value, total)
  result.value = { stars: stats.dust, total, shown: 0, rows, best, starsShown: 0 }
  duck(true)
  play('fanfare', { delay: 0.1 })
  // arcade tally: rows tick in, total counts up, stars stamp
  rows.forEach((r, i) => later(500 + i * 260, () => {
    const res = result.value
    if (!res) return
    // mutate through the reactive proxy so the row re-renders
    res.rows[i].shown = true
    res.shown += r.value
    play('tick', { rate: 1 + i * 0.08 })
  }))
  const tEnd = 500 + rows.length * 260
  for (let s = 1; s <= stats.dust; s++) {
    later(tEnd + s * 260, () => {
      if (result.value) result.value.starsShown = s
      play('star', { rate: 1 + s * 0.12 })
    })
  }
  if (best) later(tEnd + 1100, () => play('ready', { volume: 0.8 }))
}

onMounted(() => {
  engine = new Engine(canvas.value!, {
    onShot: (n) => (shots.value = n),
    onDust: (n) => (dust.value = n),
    onScore: (s) => (flightScore.value = s),
    onEnd: (r, stats) => {
      if (r === 'win') later(450, () => showResult(stats))
    },
  })
  void loadLevel()
  window.addEventListener('keydown', onKey)
})

onBeforeUnmount(() => {
  clearTimers()
  duck(false)
  engine?.destroy()
  window.removeEventListener('keydown', onKey)
})

watch(() => props.mode, () => void loadLevel())

function onKey(e: KeyboardEvent) {
  if (result.value) {
    if (e.key === 'Enter') next()
    if (e.key === 'r' || e.key === 'R') retry()
    return
  }
  if (!engine) return
  const fine = e.shiftKey ? 0.25 : 1
  switch (e.key) {
    case 'ArrowLeft': engine.nudge(-0.035 * fine, 0); break
    case 'ArrowRight': engine.nudge(0.035 * fine, 0); break
    case 'ArrowUp': engine.nudge(0, 0.02 * fine); break
    case 'ArrowDown': engine.nudge(0, -0.02 * fine); break
    case ' ': engine.fireKeyboard(); break
    case 'r': case 'R': engine.reset(); break
    case 'Escape': emit('exit'); return
    default: return
  }
  e.preventDefault()
}

function retry() {
  clearTimers()
  duck(false)
  play('select', { volume: 0.6 })
  result.value = null
  shots.value = 0
  if (level.value) engine?.load(level.value)
}

const hasNext = computed(() => props.mode.kind === 'campaign' && props.mode.n < LEVEL_COUNT)
function next() {
  play('select', { volume: 0.6 })
  if (props.mode.kind === 'campaign' && hasNext.value) emit('play', { kind: 'campaign', n: props.mode.n + 1 })
  else emit('exit')
}

const toast = ref('')
async function share() {
  const r = result.value
  if (!r) return
  play('select', { volume: 0.6 })
  const stars = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars)
  const text = `☄ GRAVWELL ${title.value}\n${stars}  ${r.total} pts in ${shots.value} shot${shots.value === 1 ? '' : 's'}\n${location.origin}`
  try {
    if (navigator.share) await navigator.share({ text })
    else {
      await navigator.clipboard.writeText(text)
      toast.value = 'COPIED!'
      later(1200, () => (toast.value = ''))
    }
  } catch { /* cancelled */ }
}
</script>

<template>
  <section class="game">
    <canvas ref="canvas" class="stage" aria-label="Game board. Drag back from anywhere to aim and release to launch."></canvas>

    <header class="hud">
      <button class="icon" aria-label="Back to menu" @click="emit('exit')">◂</button>
      <div class="hud-title">
        <strong>{{ title }}</strong>
        <span>{{ level?.name.toUpperCase() ?? 'SCANNING…' }}</span>
      </div>
      <div class="hud-right">
        <div class="hud-score">
          <span class="lbl">SCORE</span>
          <b>{{ score6 }}</b>
        </div>
        <div class="hud-meta">
          <span class="dust" :aria-label="`${dust} of 3 stardust`"><i v-for="i in 3" :key="i" :class="{ on: dust >= i }">◆</i></span>
          <span class="shots">SHOT {{ shots }}</span>
        </div>
        <button class="icon" aria-label="Reset comet" @click="engine?.reset()">↺</button>
      </div>
    </header>

    <div v-if="loading" class="loading">SCANNING SECTOR…</div>

    <div v-if="result" class="result" role="dialog" aria-modal="true" aria-labelledby="res-title">
      <div class="card">
        <p class="kicker">{{ title }} · {{ level?.name.toUpperCase() }}</p>
        <h2 id="res-title" data-text="SECTOR CLEAR">SECTOR CLEAR</h2>
        <p class="stars" :aria-label="`${result.stars} of 3 stars`">
          <span v-for="i in 3" :key="i" :class="{ on: result.starsShown >= i }">★</span>
        </p>
        <ul class="tally">
          <li v-for="r in result.rows" :key="r.label" :class="{ shown: r.shown, zero: r.value === 0 }">
            <span>{{ r.label }}</span><b>{{ r.value }}</b>
          </li>
        </ul>
        <p class="total">TOTAL <b>{{ String(result.shown).padStart(6, '0') }}</b></p>
        <p v-if="result.best" class="best">NEW BEST!</p>
        <div class="row">
          <button class="arc small" @click="retry">RETRY</button>
          <button class="arc small" @click="share">{{ toast || 'SHARE' }}</button>
          <button class="arc small primary" @click="next">{{ hasNext ? 'NEXT ▶' : 'MENU' }}</button>
        </div>
      </div>
    </div>
  </section>
</template>
