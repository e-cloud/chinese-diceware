/** 说明内容分为三个类别；Desktop 使用 Tab，Mobile 使用折叠面板。 */
export const INFO_CATEGORIES = [
  { id: 'usage', label: '使用与记忆' },
  { id: 'security', label: '安全说明' },
  { id: 'about', label: '关于及署名' },
] as const

export type InfoCategoryId = (typeof INFO_CATEGORIES)[number]['id']
