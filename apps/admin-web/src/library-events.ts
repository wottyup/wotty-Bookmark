export const LIBRARY_UPDATED_EVENT = 'wotty:library-updated'

export function notifyLibraryUpdated() {
  window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT))
}
