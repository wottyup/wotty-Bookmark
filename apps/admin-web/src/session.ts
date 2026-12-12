import type { Session } from './api'

const SESSION_STORAGE_KEY = 'bookmark-vault.session'

export function loadStoredSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<Session>
    if (!value.token || !value.user?.id || !value.user.loginIdentifier) return null
    return value as Session
  } catch {
    persistSession(null)
    return null
  }
}

export function persistSession(session: Session | null) {
  try {
    if (session) localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    // Private browsing or a storage quota error should not prevent login.
  }
}
