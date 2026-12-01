import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

if (new URLSearchParams(location.hash.slice(1)).has('paper')) {
  import('./PrintPaper.vue').then(({ default: PrintPaper }) => createApp(PrintPaper).mount('#app'))
} else createApp(App).mount('#app')
