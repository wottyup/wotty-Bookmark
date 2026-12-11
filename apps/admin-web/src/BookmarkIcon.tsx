import type { BaseIconProps } from 'pulsoicon-react'
import { Bookmark } from 'pulsoicon-react/icons/bookmark'

/** Use the same bookmark shape as the sidebar without animating dense lists. */
export function BookmarkIcon(props: BaseIconProps) {
  return <Bookmark {...props} animated={false} />
}
