import { loadStoredSession } from './session'

const path = window.location.pathname.replace(/\/+$/, '') || '/'
const isHome = path === '/' || path === '/index.html'

if (path === '/welcome' || (isHome && !loadStoredSession())) {
  void import('./welcome/main')
} else {
  void import('./admin')
}
