import { BookmarkIcon as Bookmark } from './BookmarkIcon';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { BackendConnection } from '../lib/backend';
import { getCachedSiteFavicon, loadSiteFavicon, restoreCachedSiteFavicon, type SiteFaviconAsset } from '../lib/site-favicon';

const FaviconContext = createContext<{ connection: BackendConnection | null; revision: number }>({ connection: null, revision: 0 });

export function FaviconProvider({ connection, revision, children }: { connection: BackendConnection | null; revision: number; children: ReactNode }) {
  const value = useMemo(() => ({ connection, revision }), [connection, revision]);
  return <FaviconContext.Provider value={value}>{children}</FaviconContext.Provider>;
}

export function Favicon({ url, enabled }: { url: string; enabled: boolean }) {
  const { connection, revision } = useContext(FaviconContext);
  const scope = JSON.stringify([connection?.serverUrl, connection?.loginIdentifier, connection?.token]);
  const [loaded, setLoaded] = useState<{ url: string; scope: string; asset: SiteFaviconAsset | null }>(() => ({ url, scope, asset: getCachedSiteFavicon(url) }));
  const asset = loaded.url === url && loaded.scope === scope ? loaded.asset : getCachedSiteFavicon(url);
  useEffect(() => {
    let active = true;
    void restoreCachedSiteFavicon(url).then(cached => {
      if (!active || !cached) return;
      setLoaded(current => current.url === url && current.scope === scope && current.asset
        ? current
        : { url, scope, asset: cached });
    });
    return () => { active = false; };
  }, [url, scope]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadSiteFavicon(url, { connection, revision }).then(next => {
      if (active && next) setLoaded(current => current.url === url && current.scope === scope && current.asset?.kind === next.kind && current.asset.source === next.source ? current : { url, scope, asset: next });
    }).catch(() => { /* Keep the last successful icon if a lookup fails. */ });
    return () => { active = false; };
  }, [url, enabled, connection, revision, scope]);
  if (asset?.kind === 'image') return <img alt="" className="site-favicon" height={16} onError={() => setLoaded({ url, scope, asset: null })} src={asset.source} width={16} />;
  if (asset?.kind === 'svg') return <span aria-hidden="true" className="site-favicon-svg" dangerouslySetInnerHTML={{ __html: asset.source }} />;
  return <Bookmark size={15} />;
}
