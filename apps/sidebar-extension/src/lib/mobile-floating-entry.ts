export interface MobileVisualViewport {
  offsetLeft: number;
  offsetTop: number;
  width: number;
  height: number;
  scale: number;
}

export function getMobileFloatingEntryGeometry(viewport: MobileVisualViewport, preferredPosition: number) {
  const scale = Number.isFinite(viewport.scale) && viewport.scale > 0 ? viewport.scale : 1;
  const inset = Math.min(8 / scale, viewport.width / 4, viewport.height / 4);
  const size = Math.max(1, Math.min(48 / scale, viewport.width - inset * 2, viewport.height - inset * 2));
  const minTop = viewport.offsetTop + inset;
  const maxTop = viewport.offsetTop + viewport.height - inset - size;
  const centerY = viewport.offsetTop + viewport.height * Math.min(1, Math.max(0, preferredPosition));

  return {
    left: viewport.offsetLeft + viewport.width - inset - size,
    top: Math.min(maxTop, Math.max(minTop, centerY - size / 2)),
    size,
    scale,
  };
}

/** Right drawer stays in the visual viewport, including keyboard and page zoom. */
export function getMobileBookmarkPanelGeometry(viewport: MobileVisualViewport) {
  const scale = Number.isFinite(viewport.scale) && viewport.scale > 0 ? viewport.scale : 1;
  const inset = Math.min(8 / scale, viewport.width / 8, viewport.height / 8);
  const width = Math.max(1, Math.min(viewport.width - inset * 2, 460 / scale));
  const height = Math.max(1, viewport.height - inset * 2);
  return {
    left: viewport.offsetLeft + viewport.width - inset - width,
    top: viewport.offsetTop + inset,
    width,
    height,
    scale,
    contentWidth: width * scale,
    contentHeight: height * scale,
    contentScale: 1 / scale,
  };
}
