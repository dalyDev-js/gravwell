<script setup vapor lang="ts">
import { ref, nextTick } from 'vue'
import MenuScreen from './components/MenuScreen.vue'
import GameScreen from './components/GameScreen.vue'
import { viewTransition } from './transition'

export type Mode = { kind: 'campaign'; n: number } | { kind: 'daily' }

const mode = ref<Mode | null>(null)

function go(next: Mode | null) {
  viewTransition(async () => {
    mode.value = next
    await nextTick()
  })
}
</script>

<template>
  <main class="shell">
    <MenuScreen v-if="!mode" @play="go" />
    <GameScreen v-else :mode="mode" @exit="go(null)" @play="go" />
    <footer class="sig">
      built by <a href="https://eldaly.me" target="_blank" rel="noopener">eldaly.me</a>
    </footer>
  </main>
</template>
