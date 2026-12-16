import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'vant/lib/index.css'
import '@vant/touch-emulator'
import 'virtual:svg-icons-register'
import '@numina/shared/liquid-tabbar/liquid-tabbar.css'
import './assets/clay.css'
// SW registration — PWA service worker
import './register-sw'
// Bundle Iconify icons at build time (CSP blocks the runtime API in prod)
import './icons/register-icons'
import App from './App.vue'
import router from './router'
import i18n from './i18n'
import http from './api/index'
import { configureAuthHttp } from '@numina/auth'
import '@/utils/locale' // initialize locale from localStorage before first render

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)
app.use(i18n)

// Wire up shared auth package with this app's HTTP client
configureAuthHttp(http)

app.mount('#app')
