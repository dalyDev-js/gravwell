<script setup vapor lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { Engine } from '../game/engine'
import type { Level } from '../game/physics'
import { LEVEL_COUNT } from '../game/generator'
import { campaignLevel, dailyLevel, prefetch } from '../levels'
import { record, progress } from '../store'
import type { Mode } from '../App.vue'

const props = defineProps<{ mode: Mode }>()
const emit = defineEmits<{ exit: []; play: [Mode] }>()

const canvas = ref<HTMLCanvasElement>()
const level = ref<Level | null>(null)
const shots = ref(0)
const dust = ref(0)
const result = ref<null | { stars: number; shots: number; best: boolean }>(null)
const toast = ref('')
const loading = ref(true)
let engine: Engine | null = null
const dailyNo = ref(0)
let toastTimer = 0

const title = computed(() => props.mode.kind === 'daily' ? `Daily Orbit #${dailyNo.value}` : `Sector ${props.mode.n}`)
const levelId = computed(() => level.value?.id ?? '')

function flash(msg: string) {
  toast.value = msg
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = ''), 1100)
}

async function loadLevel() {
  loading.value = true
  result.value = null
  shots.value = 0
  dust.value = 0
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

onMounted(() => {
  engine = new Engine(canvas.value!, {
    onShot: (n) => (shots.value = n),
    onDust: (n) => (dust.value = n),
    onEnd: (r, d) => {
      if (r === 'win') {
        const id = levelId.value
        const before = progress.stars[id]
        record(id, d, shots.value)
        result.value = { stars: d, shots: shots.value, best: before === undefined || d > before }
      } else flash(r === 'crash' ? 'Impact!' : 'Lost in the void')
    },
  })
  void loadLevel()
  window.addEventListener('keydown', onKey)
})

onBeforeUnmount(() => {
  engine?.destroy()
  window.removeEventListener('keydown', onKey)
})

watch(() => props.mode, () => void loadLevel())

function onKey(e: KeyboardEvent) {
  if (!engine || result.value) {
    if (result.value && e.key === 'Enter') next()
    return
  }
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
  result.value = null
  if (level.value) engine?.load(level.value)
  shots.value = 0
}

const hasNext = computed(() => props.mode.kind === 'campaign' && props.mode.n < LEVEL_COUNT)
function next() {
  if (props.mode.kind === 'campaign' && hasNext.value) emit('play', { kind: 'campaign', n: props.mode.n + 1 })
  else emit('exit')
}

async function share() {
  const r = result.value
  if (!r) return
  const starLine = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars)
  const text = `☄️ Gravwell ${title.value}\n${starLine} in ${r.shots} shot${r.shots === 1 ? '' : 's'}\n${location.origin}`
  try {
    if (navigator.share) await navigator.share({ text })
    else {
      await navigator.clipboard.writeText(text)
      flash('Copied to clipboard')
    }
  } catch { /* user cancelled */ }
}
</script>

<template>
  <section class="game">
    <canvas ref="canvas" class="stage" aria-label="Game board: drag back from anywhere to aim and release to launch"></canvas>

    <header class="hud">
      <button class="icon" aria-label="Back to menu" @click="emit('exit')">‹</button>
      <div class="title">
        <strong>{{ title }}</strong>
        <span>{{ level?.name ?? 'Charting the sky…' }}</span>
      </div>
      <div class="stats">
        <span class="dust" :aria-label="`${dust} of 3 stardust`">
          <i v-for="i in 3" :key="i" :class="{ on: dust >= i }">✦</i>
        </span>
        <span class="shots">{{ shots }} <small>{{ shots === 1 ? 'shot' : 'shots' }}</small></span>
        <button class="icon" aria-label="Reset comet" @click="engine?.reset()">↺</button>
      </div>
    </header>

    <div v-if="loading" class="loading">Charting the sky…</div>
    <div v-if="toast" class="toast" role="status">{{ toast }}</div>

    <div v-if="result" class="result" role="dialog" aria-modal="true" aria-labelledby="res-title">
      <div class="card">
        <p class="kicker">{{ title }} · {{ level?.name }}</p>
        <h2 id="res-title">Through the well!</h2>
        <p class="stars" :aria-label="`${result.stars} of 3 stars`">
          <span v-for="i in 3" :key="i" :class="{ on: result.stars >= i }" :style="{ animationDelay: `${i * 0.15}s` }">★</span>
        </p>
        <p class="meta">{{ result.shots }} shot{{ result.shots === 1 ? '' : 's' }}<template v-if="result.best"> · new best</template></p>
        <div class="row">
          <button class="btn" @click="retry">Retry</button>
          <button class="btn" @click="share">Share</button>
          <button class="btn primary" @click="next">{{ hasNext ? 'Next sector' : 'Menu' }}</button>
        </div>
      </div>
    </div>
  </section>
</template>
