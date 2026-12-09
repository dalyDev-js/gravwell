<script setup vapor lang="ts">
import { ref, nextTick, onMounted } from 'vue'
import MenuScreen from './components/MenuScreen.vue'
import GameScreen from './components/GameScreen.vue'
import { viewTransition } from './transition'
import { preloadAudio, playTrack, trackForLevel, unlockAudio } from './game/audio'

export type Mode = { kind: 'campaign'; n: number } | { kind: 'daily' }

const mode = ref<Mode | null>(null)

function go(next: Mode | null) {
  playTrack(!next ? 'menu' : next.kind === 'daily' ? 'celestial' : trackForLevel(next.n))
  viewTransition(async () => {
    mode.value = next
    await nextTick()
  })
}

onMounted(() => {
  void preloadAudio()
  // Any first interaction unlocks audio, so the title music starts as soon as the player touches anything.
  const first = () => { unlockAudio(); window.removeEventListener('pointerdown', first); window.removeEventListener('keydown', first) }
  window.addEventListener('pointerdown', first)
  window.addEventListener('keydown', first)
})
</script>

<template>
  <main class="shell">
    <MenuScreen v-if="!mode" @play="go" />
    <GameScreen v-else :mode="mode" @exit="go(null)" @play="go" />
    <div class="crt" aria-hidden="true"></div>
    <footer class="sig">
      built by <a href="https://eldaly.me" target="_blank" rel="noopener">eldaly.me</a>
    </footer>
  </main>
</template>
