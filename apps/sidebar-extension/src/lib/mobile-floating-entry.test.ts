import { describe, expect, it } from 'vitest';
import { getMobileBookmarkPanelGeometry, getMobileFloatingEntryGeometry } from './mobile-floating-entry';

describe('mobile floating entry placement', () => {
  it('keeps a 48px touch target visible when a page has no mobile viewport declaration', () => {
    const viewport = { offsetLeft: 0, offsetTop: 0, width: 980, height: 1600, scale: 0.4 };
    const result = getMobileFloatingEntryGeometry(viewport, 0.5);

    expect(result.size * viewport.scale).toBe(48);
    expect((viewport.width - result.left - result.size) * viewport.scale).toBeCloseTo(8);
    expect(result.top).toBeGreaterThanOrEqual(viewport.offsetTop);
  });

  it('follows the visible viewport when the user pans a zoomed page', () => {
    const viewport = { offsetLeft: 210, offsetTop: 80, width: 320, height: 520, scale: 2 };
    const result = getMobileFloatingEntryGeometry(viewport, 1);

    expect(result.size * viewport.scale).toBe(48);
    expect(result.left).toBeGreaterThanOrEqual(viewport.offsetLeft);
    expect(result.left + result.size).toBeLessThanOrEqual(viewport.offsetLeft + viewport.width);
    expect(result.top + result.size).toBeLessThanOrEqual(viewport.offsetTop + viewport.height);
  });
});

describe('mobile bookmark drawer placement', () => {
  it('fills the portrait viewport with an 8px gap on each side', () => {
    const viewport = { offsetLeft: 0, offsetTop: 0, width: 360, height: 720, scale: 1 };
    expect(getMobileBookmarkPanelGeometry(viewport)).toMatchObject({ left: 8, top: 8, width: 344, height: 704 });
  });

  it('anchors the width-limited drawer to the right in landscape', () => {
    const viewport = { offsetLeft: 0, offsetTop: 0, width: 740, height: 360, scale: 1 };
    const panel = getMobileBookmarkPanelGeometry(viewport);
    expect(panel).toMatchObject({ left: 272, top: 8, width: 460, height: 344 });
  });

  it('stays inside a panned and zoomed visual viewport', () => {
    const viewport = { offsetLeft: 210, offsetTop: 80, width: 320, height: 340, scale: 2 };
    const panel = getMobileBookmarkPanelGeometry(viewport);
    expect(panel.width * viewport.scale).toBe(460);
    expect(panel.left + panel.width).toBe(viewport.offsetLeft + viewport.width - 4);
    expect(panel.top).toBe(84);
    expect(panel.top + panel.height).toBe(416);
  });

  it('preserves physical spacing and readable content without a mobile viewport tag', () => {
    const viewport = { offsetLeft: 0, offsetTop: 0, width: 980, height: 1600, scale: 0.4 };
    const panel = getMobileBookmarkPanelGeometry(viewport);
    expect(panel.left * viewport.scale).toBe(8);
    expect((viewport.width - panel.left - panel.width) * viewport.scale).toBe(8);
    expect(panel.top * viewport.scale).toBe(8);
    expect(panel.contentWidth).toBe(376);
    expect(panel.contentScale).toBe(2.5);
  });

  it('leaves the keyboard outside the drawer by following the reduced visual viewport', () => {
    const viewport = { offsetLeft: 0, offsetTop: 0, width: 360, height: 230, scale: 1 };
    const panel = getMobileBookmarkPanelGeometry(viewport);
    expect(panel.top).toBe(8);
    expect(panel.top + panel.height).toBe(222);
    expect(panel.contentHeight).toBe(214);
  });

  it('handles extremely small visible regions without negative dimensions', () => {
    const panel = getMobileBookmarkPanelGeometry({ offsetLeft: 0, offsetTop: 0, width: 4, height: 4, scale: 1 });
    expect(panel.width).toBeGreaterThan(0);
    expect(panel.height).toBeGreaterThan(0);
    expect(panel.left + panel.width).toBeLessThanOrEqual(4);
    expect(panel.top + panel.height).toBeLessThanOrEqual(4);
  });
});
