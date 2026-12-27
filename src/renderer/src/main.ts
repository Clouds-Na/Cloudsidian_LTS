import './assets/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import { bootstrapCore } from './core/bootstrapCore'

bootstrapCore()

createApp(App).mount('#app')
