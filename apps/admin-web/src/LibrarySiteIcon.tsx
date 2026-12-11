import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { forgetLibraryFavicon, getCachedLibraryFavicon, getLibraryFaviconCandidates, isLocalLibraryFavicon, rememberLibraryFavicon, subscribeLibraryFavicon } from './library-favicon'
import { LibraryFaviconAccount, loadLocalLibraryFavicon } from './local-library-favicon'

function getLibraryHost(value: string) {
  try { return new URL(value).hostname.replace(/^www\./, '') } catch { return value }
}

export function LibrarySiteIcon({ title, url, source = null, discover = true }: { title: string; url: string; source?: string | null; discover?: boolean }) {
  const account = useContext(LibraryFaviconAccount)
  const host = getLibraryHost(url)
  const initial = (host || title || '?').trim().charAt(0).toUpperCase()
  const candidates = useMemo(() => discover ? getLibraryFaviconCandidates(url) : [], [url, discover])
  const [candidateIndex, setCandidateIndex] = useState(0)
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const cachedFallback = useSyncExternalStore(
    useCallback(listener => subscribeLibraryFavicon(url, listener, account), [url, account]),
    useCallback(() => getCachedLibraryFavicon(url, account), [url, account]),
  )
  const [resolvedSource, setResolvedSource] = useState<string | null>(() => source?.startsWith('data:') ? source : null)
  const identity = isLocalLibraryFavicon(url) ? `${account}\n${url}` : url
  const [resolvedUrl, setResolvedUrl] = useState(identity)
  const preferredSource = source && failedSource !== source
    ? source
    : cachedFallback && cachedFallback !== failedSource
      ? cachedFallback
      : candidates[candidateIndex] ?? null
  const visibleSource = resolvedUrl === identity ? resolvedSource : null

  useEffect(() => {
    if (!account || !isLocalLibraryFavicon(url)) return
    void loadLocalLibraryFavicon(account, url)
    if (cachedFallback?.startsWith('data:image/')) return
    const retry = window.setInterval(() => { if (document.visibilityState !== 'hidden') void loadLocalLibraryFavicon(account, url) }, 10_000)
    return () => window.clearInterval(retry)
  }, [account, url, cachedFallback])

  useEffect(() => {
    setCandidateIndex(0)
    setFailedSource(null)
    setResolvedSource(source?.startsWith('data:') ? source : null)
    setResolvedUrl(identity)
  }, [identity])

  useEffect(() => {
    if (!preferredSource || preferredSource === visibleSource) return
    let active = true
    let settled = false
    const image = new Image()
    const timeout = window.setTimeout(() => finish(false), 3500)
    const finish = (loaded: boolean) => {
      if (!active || settled) return
      settled = true
      window.clearTimeout(timeout)
      if (loaded) {
        // A request started before a manual refresh cannot replace its newer icon.
        if (getCachedLibraryFavicon(url, account) !== cachedFallback) return
        setResolvedSource(preferredSource)
        setResolvedUrl(identity)
        if (preferredSource !== source) {
          rememberLibraryFavicon(url, preferredSource, account)
        }
        return
      }
      if (preferredSource === source) {
        setFailedSource(preferredSource)
        setResolvedSource(null)
      } else if (preferredSource === cachedFallback) {
        forgetLibraryFavicon(url, preferredSource, account)
        setResolvedSource(null)
        setCandidateIndex(0)
      } else {
        setCandidateIndex((index) => index + 1)
      }
    }
    image.onload = () => finish(true)
    image.onerror = () => finish(false)
    image.src = preferredSource
    return () => {
      active = false
      window.clearTimeout(timeout)
      image.onload = null
      image.onerror = null
    }
  }, [account, cachedFallback, identity, preferredSource, source, url, visibleSource])

  return <span className={'library-site-icon ' + (!visibleSource ? 'is-fallback' : '')} title={host || '网站图标'}>{visibleSource ? <img alt="" decoding="async" height={20} loading="eager" referrerPolicy="no-referrer" src={visibleSource} width={20} /> : <span aria-hidden="true">{initial}</span>}</span>
}
