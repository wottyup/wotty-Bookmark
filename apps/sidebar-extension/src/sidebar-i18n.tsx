import { createElement, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { SidebarLocale } from './lib/preferences';

const englishText: Record<string, string> = {
  '书签库': 'Bookmark library',
  '目录': 'Folders',
  '搜索结果': 'Search results',
  '搜索书签或网址': 'Search bookmarks or URLs',
  '清除搜索': 'Clear search',
  '快捷键设置': 'Keyboard shortcuts',
  '搜索快捷键': 'Search shortcuts',
  '关闭快捷键设置': 'Close shortcut settings',
  '搜索后，按住组合键，再按 1–9 打开对应书签。': 'After searching, hold the modifier keys and press 1–9 to open a bookmark.',
  '组合键': 'Modifier keys',
  '快捷键预览': 'Shortcut preview',
  '仅在搜索框内生效，对应前 9 项结果。浏览器或系统占用的组合键可能无法触发。': 'Works in the search field for the first 9 results. Browser or system shortcuts may take precedence.',
  '请至少选择 Ctrl、Alt 或 ⌘ / Win 中的一个': 'Select at least Ctrl, Alt, or ⌘ / Win.',
  '该组合通常用于切换浏览器标签页，请再选择 Alt 或 Shift': 'This combination switches browser tabs. Also select Alt or Shift.',
  '快捷键保存失败，请重试': 'Could not save shortcuts; try again',
  '快捷键设置读取失败，请重新展开侧栏': 'Could not load shortcuts; close and reopen the sidebar',
  '保存快捷键': 'Save shortcut',
  '正在保存…': 'Saving…',
  '恢复默认': 'Restore defaults',
  '打开前 9 项': 'Open results 1–9',
  '打开第一项': 'Open first result',
  '调整菜单高度': 'Resize folder menu',
  '恢复默认菜单高度': 'Reset menu height',
  '拖动或使用上下方向键调整高度；双击恢复默认': 'Drag or use the up and down arrows to resize; double-click to reset',
  '无法打开书签，请重试': 'Could not open bookmark; try again',
  '收藏当前页': 'Save this page',
  '选择文件夹并收藏当前页': 'Choose a folder and save this page',
  '选择文件夹后立即收藏当前页': 'Choose a folder to save this page immediately',
  '正在收藏…': 'Saving…',
  '收藏失败，请重试': 'Could not save bookmark; try again',
  '更多操作': 'More actions',
  '书签操作': 'Bookmark actions',
  '文件夹右键菜单': 'Folder context menu',
  '书签右键菜单': 'Bookmark context menu',
  '打开全部': 'Open all',
  '正在打开所有书签…': 'Opening all bookmarks…',
  '无法批量打开书签，请重试': 'Could not open all bookmarks; try again',
  '新增子文件夹': 'New subfolder',
  '重命名': 'Rename',
  '重命名文件夹': 'Rename folder',
  '保存': 'Save',
  '剪切': 'Cut',
  '粘贴': 'Paste',
  '正在粘贴…': 'Pasting…',
  '已粘贴': 'Pasted',
  '已剪切，请在目标文件夹中粘贴': 'Cut; paste into the destination folder',
  '粘贴失败，请重试': 'Could not paste; try again',
  '书签或目标文件夹已变化，请刷新后重新剪切': 'The item or destination has changed. Refresh and cut again.',
  '删除': 'Delete',
  '上移': 'Move up',
  '下移': 'Move down',
  '可按住拖动排序，也可在更多操作中上移或下移': 'Drag to reorder, or use Move up and Move down in More actions',
  '可按住拖动排序，拖到目录可移动': 'Drag to reorder, or drop on a folder to move',
  '按住右侧拖动柄调整顺序，书签拖到文件夹中央可移入': 'Use the drag handle on the right to reorder; drop a bookmark in the center of a folder to move it inside',
  '拖动排序': 'Drag to reorder',
  '拖到同级条目前后调整文件夹顺序': 'Drop before or after a sibling to reorder the folder',
  '松手移入目录，按 Escape 取消': 'Release to move into the folder; press Escape to cancel',
  '拖到书签前后排序，或拖到目录移动': 'Drop before or after a bookmark to reorder, or on a folder to move',
  '正在移动书签…': 'Moving bookmark…',
  '移动未确认，请刷新后重试': 'Move not confirmed; refresh and try again',
  '书签已移动': 'Bookmark moved',
  '书签移动失败，请重试': 'Could not move bookmark; try again',
  '松手保存顺序，按 Escape 取消': 'Release to save the order; press Escape to cancel',
  '松手保存顺序': 'Release to save the order',
  '拖到同目录的书签前后': 'Drag before or after a bookmark in this folder',
  '正在保存顺序…': 'Saving order…',
  '顺序已保存': 'Order saved',
  '排序未完成，请刷新后重试': 'Order incomplete; refresh and try again',
  '排序未确认，请刷新后重试': 'Order not confirmed; refresh and try again',
  '排序保存失败，请刷新后重试': 'Could not save order; refresh and try again',
  '书签顺序已变化，请刷新后重试': 'Bookmark order has changed; refresh and try again',
  '书签或文件夹顺序已变化，请刷新后重试': 'Bookmark or folder order has changed; refresh and try again',
  '本地缓存': 'Local cache',
  '当前显示上次保存的云端书签；刷新成功后可编辑': 'Showing saved cloud bookmarks; editing is available after a successful refresh',
  '本地': 'Local',
  '云端': 'Cloud',
  '切换到本地书签': 'Switch to local bookmarks',
  '切换到云端书签': 'Switch to cloud bookmarks',
  '云端书签设置': 'Cloud bookmark settings',
  '主题设置': 'Theme settings',
  '关闭书签页': 'Close bookmark page',
  '主题与背景': 'Themes & backgrounds',
  '只保存在当前设备': 'Saved on this device only',
  '关闭主题设置': 'Close theme settings',
  '界面主题': 'Interface theme',
  '白色': 'Light',
  '简洁明亮': 'Clean and bright',
  '黑色': 'Dark',
  '低光阅读': 'Easy on the eyes',
  '暖色': 'Warm',
  '柔和纸感': 'Soft paper',
  '自定义': 'Custom',
  '自己的背景': 'Your own background',
  '已设置背景': 'Background set',
  '背景图片': 'Background image',
  '上传后自动压缩，最大 20 MB': 'Automatically compressed after upload, up to 20 MB',
  '上传': 'Upload',
  '替换': 'Replace',
  '正在处理…': 'Processing…',
  '移除背景图片': 'Remove background image',
  '背景透明度': 'Background opacity',
  '文字颜色': 'Text color',
  '请选择图片文件': 'Choose an image file',
  '背景图片不能超过 20 MB': 'The background image cannot exceed 20 MB',
  '图片尺寸无效': 'The image dimensions are invalid',
  '图片尺寸过大，请使用分辨率较低的图片': 'The image dimensions are too large. Please use a lower resolution image.',
  '主题设置保存失败': 'Could not save theme settings',
  '浏览器不支持图片处理': 'This browser cannot process images',
  '图片无法压缩到可保存的大小': 'The image could not be compressed small enough to save',
  '图片读取失败': 'The image could not be read',
  '已连接': 'Connected',
  '服务器已连接': 'Server connected',
  '连接服务器': 'Connect server',
  '收起工具区': 'Collapse tools',
  '展开工具区': 'Expand tools',
  '搜索服务器书签': 'Search server bookmarks',
  '搜索服务器书签或网址': 'Search server bookmarks or URLs',
  '收藏当前页 · SERVER': 'SAVE CURRENT PAGE · SERVER',
  '当前页面不可收藏': 'The current page cannot be saved',
  '请在普通网页中打开侧边栏': 'Open the sidebar on a normal web page',
  '保存到文件夹': 'Save to folder',
  '收藏到文件夹': 'Save to folder',
  '收藏夹栏': 'Favorites bar',
  '已收藏': 'Saved',
  '收藏': 'Save',
  '文件夹': 'Folder',
  '新增': 'New',
  '服务器书签': 'Server bookmarks',
  '我的本地书签': 'My local bookmarks',
  '侧边栏每 10 秒自动同步一次，重新聚焦时会立即同步': 'The sidebar refreshes every 10 seconds and immediately when focused',
  '个书签': 'bookmarks',
  '个文件夹': 'folders',
  '尚未同步': 'Not synced yet',
  '刚刚同步': 'Synced just now',
  '刷新': 'Refresh',
  '展开全部': 'Expand all',
  '收起全部': 'Collapse all',
  '正在读取服务器书签库…': 'Loading server bookmarks…',
  '连接你的服务器书签库': 'Connect your server bookmark library',
  '连接后，这里只显示服务器中的书签，不会访问浏览器原生书签。': 'After connecting, this sidebar shows only server bookmarks and never accesses browser-native bookmarks.',
  '书签库暂时不可用': 'Bookmark library is temporarily unavailable',
  '重新连接': 'Reconnect',
  '书签库还是空的': 'Your bookmark library is empty',
  '在当前页点击“收藏”，或手动添加第一条服务器书签。': 'Save the current page or add your first server bookmark manually.',
  '新增书签': 'Add bookmark',
  '没有匹配的服务器书签': 'No matching server bookmarks',
  '换一个关键词试试。': 'Try another search term.',
  '服务器书签库已启用': 'Server bookmark library is enabled',
  '服务器地址': 'Server address',
  '连接地址无效': 'Invalid connection address',
  '账号': 'Account',
  '当前显示本地缓存；云端刷新成功后才能确认服务器中的书签。': 'Showing local cache. A successful cloud refresh is needed to confirm which bookmarks are on the server.',
  '侧边栏收藏会直接保存到这台服务器。请在对应后台登录同一账号管理书签。': 'Sidebar saves go to this server. Sign in to its admin console with the same account to manage them.',
  '打开对应后台的书签库': 'Open this server’s bookmark library',
  '无法打开管理后台，请检查浏览器权限': 'Could not open the admin console. Check browser permissions.',
  '侧边栏收藏会直接保存到服务器；不会读取或写入浏览器原生书签。': 'Sidebar saves go directly to the server; browser-native bookmarks are never read or written.',
  '关闭': 'Close',
  '断开连接': 'Disconnect',
  '用管理后台生成的一次性设备码连接；无需 WebDAV 密码。': 'Connect with a one-time device code from the admin console. No WebDAV password needed.',
  'API 地址': 'API address',
  '一次性设备码': 'One-time device code',
  '取消': 'Cancel',
  '连接中…': 'Connecting…',
  '编辑服务器书签': 'Edit server bookmark',
  '新建文件夹': 'New folder',
  '新建服务器书签': 'New server bookmark',
  '名称': 'Name',
  '网址': 'URL',
  '保存到': 'Save to',
  '保存中…': 'Saving…',
  '保存到服务器': 'Save to server',
  '移动服务器书签': 'Move server bookmark',
  '目标文件夹': 'Destination folder',
  '移动中…': 'Moving…',
  '移动': 'Move',
  '删除书签？': 'Delete bookmark?',
  '删除文件夹？': 'Delete folder?',
  '将': 'Move',
  '移入服务器书签库回收站。': 'to the server bookmark library trash.',
  '文件夹中的内容也会一并移入。': 'Its contents move with the folder.',
  '删除中…': 'Deleting…',
  '移入回收站': 'Move to trash',
  '未命名': 'Untitled',
  '编辑': 'Edit',
  '回到顶部': 'Back to top',
  '无法读取服务器书签库': 'Could not load the server bookmark library',
  '操作失败，请重试': 'The action failed. Please try again.',
  '正在完成另一项操作，请稍后再试': 'Another action is in progress. Please try again shortly.',
  '正在读取最新书签，随后提交…': 'Loading the latest bookmarks before submitting…',
  '该书签或文件夹已不存在，请关闭弹窗并刷新列表': 'This bookmark or folder no longer exists. Close this dialog and refresh the list.',
  '已保存': 'Saved',
  '已删除': 'Deleted',
  '连接失败': 'Connection failed',
  '语言偏好读取失败': 'Could not load language preference',
  '服务器返回了不支持的界面语言': 'The server returned an unsupported interface language',
  '服务器是唯一数据源': 'The server is the only data source',
  '搜索文件夹…': 'Search folders…',
  '搜索文件夹': 'Search folders',
  '无匹配文件夹': 'No matching folders',
  '选择文件夹': 'Select folder',
};

const englishPatterns: Array<[RegExp, string]> = [
  [/^已打开 (\d+) 个书签，(\d+) 个打开失败$/, 'Opened $1 bookmarks; $2 failed'],
  [/^已打开 (\d+) 个书签$/, 'Opened $1 bookmarks'],
  [/^(\d+) 个书签$/, '$1 bookmarks'],
  [/^(\d+) 个文件夹$/, '$1 folders'],
  [/^同步于 (.+)$/, 'Synced at $1'],
  [/^语言偏好读取失败（(\d+)）$/, 'Could not load language preference ($1)'],
];

function translate(value: string, locale: SidebarLocale): string {
  if (locale === 'zh-CN') return value;
  if (englishText[value]) return englishText[value];
  for (const [pattern, replacement] of englishPatterns) {
    if (pattern.test(value)) return value.replace(pattern, replacement);
  }
  return value;
}

const originalText = new WeakMap<Text, string>();
const originalAttributes = new WeakMap<Element, Map<string, string>>();
let hasOriginalTranslations = false;
const attributes = ['aria-label', 'title', 'placeholder'];

export function shouldApplyLocalization(locale: SidebarLocale, hasSavedOriginals: boolean): boolean {
  return locale !== 'zh-CN' || hasSavedOriginals;
}

function skipsText(element: Element | null): boolean {
  return Boolean(element?.closest('[data-i18n-skip], textarea, code, img, svg, .site-favicon, .site-favicon-svg, option:not([data-i18n-force]), .bookmark-title, .bookmark-url, .result-copy, .quick-save-copy strong, .quick-save-heading strong, .connection-status-card span, .delete-content strong'));
}

function skipsAttribute(element: Element): boolean {
  // Inputs carry user data in their value, not in the localizable attributes
  // below. Keep placeholders and accessible names translatable.
  return Boolean(element.closest('[data-i18n-skip], code, img, svg, .site-favicon, .site-favicon-svg, .bookmark-title, .bookmark-url, .result-copy, .quick-save-copy strong, .quick-save-heading strong, .connection-status-card span, .delete-content strong'));
}

function localizeText(node: Text, locale: SidebarLocale) {
  if (skipsText(node.parentElement)) return;
  const current = node.data;
  const saved = originalText.get(node);
  if (locale === 'zh-CN') {
    if (saved && current === translate(saved, 'en')) node.data = saved;
    return;
  }
  const source = saved && current === translate(saved, 'en') ? saved : current;
  originalText.set(node, source);
  hasOriginalTranslations = true;
  const localized = translate(source, locale);
  if (localized !== current) node.data = localized;
}

function localizeAttribute(element: Element, attribute: string, locale: SidebarLocale) {
  if (skipsAttribute(element)) return;
  const current = element.getAttribute(attribute);
  if (current === null) return;
  const values = originalAttributes.get(element) ?? new Map<string, string>();
  const saved = values.get(attribute);
  if (locale === 'zh-CN') {
    if (saved && current === translate(saved, 'en')) element.setAttribute(attribute, saved);
    return;
  }
  const source = saved && current === translate(saved, 'en') ? saved : current;
  values.set(attribute, source);
  originalAttributes.set(element, values);
  hasOriginalTranslations = true;
  const localized = translate(source, locale);
  if (localized !== current) element.setAttribute(attribute, localized);
}

function applyLocalization(root: HTMLElement, locale: SidebarLocale) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    localizeText(node as Text, locale);
    node = walker.nextNode();
  }
  root.querySelectorAll('*').forEach((element) => attributes.forEach((attribute) => localizeAttribute(element, attribute, locale)));
}

export function SidebarUiLocalization({ children, locale }: { children: ReactNode; locale: SidebarLocale }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    let scheduled: number | null = null;
    const apply = () => {
      if (!shouldApplyLocalization(locale, hasOriginalTranslations)) return;
      applyLocalization(element, locale);
    };
    apply();
    const observer = new MutationObserver(() => {
      if (scheduled !== null) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = null;
        apply();
      });
    });
    observer.observe(element, { attributes: true, attributeFilter: attributes, characterData: true, childList: true, subtree: true });
    return () => {
      if (scheduled !== null) cancelAnimationFrame(scheduled);
      observer.disconnect();
    };
  }, [locale]);
  return createElement('div', { 'data-i18n-root': '', ref: root, style: { display: 'contents' } }, children);
}
