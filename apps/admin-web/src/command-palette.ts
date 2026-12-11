import type { LibraryBookmark, LibraryFolder } from './api'

export type FlatFolderOption = LibraryFolder & {
  depth: number
  parentId: string | null
  folderPath: string
}

export function flattenLibraryFolders(
  folders: LibraryFolder[],
  depth = 0,
  parentId: string | null = null,
  parentPath = '',
): FlatFolderOption[] {
  return folders.flatMap((folder) => {
    const folderPath = parentPath ? `${parentPath} / ${folder.title}` : folder.title
    const current: FlatFolderOption = { ...folder, depth, parentId, folderPath }
    return [current, ...flattenLibraryFolders(folder.children, depth + 1, folder.id, folderPath)]
  })
}

export type CommandPageEntry = {
  id: string
  label: string
  group?: string
  keywords?: string
  searchOnly?: boolean
}

export type CommandItem =
  | {
      key: string
      group: 'actions'
      title: string
      subtitle: string
      actionId: 'create-bookmark' | 'create-folder' | 'cycle-theme' | 'toggle-language'
    }
  | {
      key: string
      group: 'pages'
      title: string
      subtitle: string
      sectionId: string
    }
  | {
      key: string
      group: 'folders'
      title: string
      subtitle: string
      folderId: string
      bookmarkCount: number
    }
  | {
      key: string
      group: 'bookmarks'
      title: string
      subtitle: string
      bookmark: LibraryBookmark
    }

export function buildCommandItems(options: {
  query: string
  pages: CommandPageEntry[]
  folders: FlatFolderOption[]
  bookmarks: LibraryBookmark[]
  actionItems: Array<{
    actionId: 'create-bookmark' | 'create-folder' | 'cycle-theme' | 'toggle-language'
    title: string
    subtitle: string
    keywords: string
  }>
}): CommandItem[] {
  const q = options.query.trim().toLowerCase()
  const items: CommandItem[] = []

  const actions = options.actionItems
    .filter((item) => !q || `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase().includes(q))
    .map<CommandItem>((item) => ({
      key: `action-${item.actionId}`,
      group: 'actions',
      title: item.title,
      subtitle: item.subtitle,
      actionId: item.actionId,
    }))

  const pages = options.pages
    .filter((page) => q ? `${page.label} ${page.group ?? ''} ${page.keywords ?? ''} ${page.id}`.toLowerCase().includes(q) : !page.searchOnly)
    .slice(0, q ? 8 : 6)
    .map<CommandItem>((page) => ({
      key: `page-${page.id}`,
      group: 'pages',
      title: page.label,
      subtitle: page.group ?? '',
      sectionId: page.id,
    }))

  const folders = options.folders
    .filter((folder) => !q || `${folder.title} ${folder.folderPath}`.toLowerCase().includes(q))
    .slice(0, q ? 8 : 4)
    .map<CommandItem>((folder) => ({
      key: `folder-${folder.id}`,
      group: 'folders',
      title: folder.title,
      subtitle: folder.folderPath,
      folderId: folder.id,
      bookmarkCount: folder.bookmarkCount,
    }))

  const bookmarks = options.bookmarks
    .filter((bookmark) => !q || `${bookmark.title} ${bookmark.url} ${bookmark.folderPath}`.toLowerCase().includes(q))
    .slice(0, q ? 20 : 8)
    .map<CommandItem>((bookmark) => ({
      key: `bookmark-${bookmark.id}`,
      group: 'bookmarks',
      title: bookmark.title || bookmark.url,
      subtitle: bookmark.url,
      bookmark,
    }))

  if (q) {
    items.push(...bookmarks, ...folders, ...pages, ...actions)
  } else {
    items.push(...actions, ...pages, ...bookmarks)
  }

  return items
}
