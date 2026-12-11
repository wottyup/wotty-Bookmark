// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SaveBookmarkIcon } from './BookmarkIcon';

const { play } = vi.hoisted(() => ({ play: vi.fn(async () => undefined) }));
vi.mock('pulsoicon-react/icons/bookmark-check', async () => {
  const { createElement, forwardRef, useImperativeHandle } = await import('react');
  return { BookmarkCheck: forwardRef((_props, ref) => {
    useImperativeHandle(ref, () => ({ startAnimation: play, stopAnimation: async () => undefined }));
    return createElement('svg', { 'data-saved-icon': '' });
  }) };
});

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  play.mockClear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (saved: boolean, saving: boolean, successSequence: number) => {
  await act(async () => root.render(<SaveBookmarkIcon saved={saved} saving={saving} successSequence={successSequence} />));
};

it('plays once for each successful save, without replaying on sync or tab changes', async () => {
  await render(false, false, 0);
  await render(true, false, 1);
  expect(play).toHaveBeenCalledTimes(1);
  await render(true, false, 1);
  await render(false, false, 1);
  await render(true, false, 1);
  expect(play).toHaveBeenCalledTimes(1);
  await render(true, false, 2);
  expect(play).toHaveBeenCalledTimes(2);
});

it('keeps existing bookmarks and pending or failed saves free of success animation', async () => {
  await render(true, false, 0);
  expect(host.querySelector('[data-saved-icon]')).not.toBeNull();
  await render(false, true, 0);
  expect(host.querySelector('.spin')).not.toBeNull();
  expect(host.querySelector('[data-saved-icon]')).toBeNull();
  await render(false, false, 0);
  expect(play).not.toHaveBeenCalled();
});
