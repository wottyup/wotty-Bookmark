import { describe, expect, it } from 'vitest'
import { translate, translateInterfaceText } from './i18n'

describe('admin interface translations', () => {
  it('provides Chinese and English labels for the language setting', () => {
    expect(translate('zh-CN', 'language')).toBe('界面语言')
    expect(translate('en', 'language')).toBe('Display language')
    expect(translate('en', 'navPreferences')).toBe('Preferences')
  })

  it('translates shared feature-page text and dynamic interface messages to English', () => {
    expect(translateInterfaceText('服务器书签库回收站', 'en')).toBe('Server bookmark library trash')
    expect(translateInterfaceText('已选择 3 个', 'en')).toBe('Selected 3')
    expect(translateInterfaceText('已将 2 个书签移入服务器书签库回收站', 'en')).toBe('Moved 2 bookmarks to the server library trash')
    expect(translateInterfaceText('服务器书签库回收站', 'zh-CN')).toBe('服务器书签库回收站')
    expect(translateInterfaceText('导入完成，书签已显示在“分类管理”', 'en')).toBe('Import complete. Bookmarks are now in “Category management”.')
    expect(translateInterfaceText('仅看根目录书签', 'en')).toBe('Show only root bookmarks')
    expect(translateInterfaceText('刷新选中 2 个书签的网站图标', 'en')).toBe('Refresh icons for 2 selected bookmarks')
    expect(translateInterfaceText('正在刷新网站图标：8/19', 'en')).toBe('Refreshing website icons: 8/19')
    expect(translateInterfaceText('网站图标刷新完成：成功 8 个，失败 1 个。', 'en')).toBe('Website icons refreshed: 8 succeeded, 1 failed.')
  })
})
