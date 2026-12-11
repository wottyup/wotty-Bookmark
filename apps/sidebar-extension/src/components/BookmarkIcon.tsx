import { useEffect, useRef } from 'react';
import { Bookmark as PulsoBookmark } from 'pulsoicon-react/icons/bookmark';
import { BookmarkCheck } from 'pulsoicon-react/icons/bookmark-check';
import type { BaseIconProps, IconHandle } from 'pulsoicon-react';
import { LoaderCircle } from '../icons';

/** Keep the virtual bookmark list still; motion belongs to action feedback. */
export function BookmarkIcon(props: BaseIconProps) {
  return <PulsoBookmark {...props} animated={false} />;
}

export function SaveBookmarkIcon({ saved, saving, successSequence }: { saved: boolean; saving: boolean; successSequence: number }) {
  const icon = useRef<IconHandle>(null);
  const played = useRef(successSequence);
  useEffect(() => {
    if (played.current === successSequence) return;
    played.current = successSequence;
    if (saved && !saving) void icon.current?.startAnimation();
  }, [saved, saving, successSequence]);

  if (saving) return <LoaderCircle className="spin" size={16} />;
  return saved
    ? <BookmarkCheck autoAnimated={false} ref={icon} size={16} />
    : <BookmarkIcon size={16} />;
}
