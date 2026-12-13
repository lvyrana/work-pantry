import { createContext, useContext } from 'react'

export type Language = 'zh' | 'en'
export const LanguageContext = createContext<Language>('zh')
const preference = 'work-pantry.language'

export function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(preference)
    if (saved === 'zh' || saved === 'en') return saved
  } catch { /* The switch also works in memory when browser storage is blocked. */ }
  return /^zh(?:-|$)/i.test(navigator.language) ? 'zh' : 'en'
}

export function rememberLanguage(lang: Language) {
  try { localStorage.setItem(preference, lang) } catch { /* Use the current tab only. */ }
}

const statuses = new Map([
  ['查询失败','Check failed'],
  ['技能说明与上游一致','Skill instructions match upstream'],
  ['技能说明有差异，需核对','Skill instructions differ from upstream'],
  ['缺少可核对的版本来源','No version source available'],
  ['与上游版本一致','Up to date'],
  ['本机版本领先','Local version is newer'],
  ['待检查','Not checked yet'],
])

export function useLocale() {
  const lang = useContext(LanguageContext)
  const en = lang === 'en'
  const t = (zh: string, english: string) => en ? english : zh
  const count = (n: number, unit: string, noun: string) =>
    n + ' ' + t(unit, noun + (n === 1 ? '' : 's'))
  const files = (n: number) => count(n, '份', 'file')
  const date = (value: string) => new Date(value).toLocaleString(t('zh-CN','en-US'), {
    dateStyle: 'medium', timeStyle: 'short'
  })
  const status = (value = '待检查') => {
    if (!en) return value
    if (value.startsWith('有新版 ')) return 'Update available · ' + value.slice('有新版 '.length)
    if (value.startsWith('上游版本不同 ')) return 'Different upstream version · ' + value.slice('上游版本不同 '.length)
    return statuses.get(value) ?? value
  }
  const usedBy = (names: string[]) => names.map(name =>
    name === '本机' ? t(name,'This Mac') : name).join(t('、',', '))
  return { lang, t, count, files, date, status, usedBy }
}
