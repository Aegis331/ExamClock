import type { AppData, ExamSession } from './domain'

// 初版内置日程的完整快照。仅精确匹配时迁移，避免改写用户的安排。
const legacySessions: Record<string, ExamSession[]> = {
  postgrad: [
    { id: 'postgrad-1', subject: '思想政治理论', date: '2026-12-20', start: '08:30', end: '11:30' },
    { id: 'postgrad-2', subject: '外国语', date: '2026-12-20', start: '14:00', end: '17:00' },
    { id: 'postgrad-3', subject: '业务课一', date: '2026-12-21', start: '08:30', end: '11:30' },
    { id: 'postgrad-4', subject: '业务课二', date: '2026-12-21', start: '14:00', end: '17:00' },
  ],
  english: [
    { id: 'english-1', subject: '英语考试', date: '2026-12-19', start: '09:00', end: '11:20' },
  ],
}

function matchesLegacy(actual: ExamSession[], expected: ExamSession[]): boolean {
  if (actual.length !== expected.length) return false
  return expected.every(session => {
    const found = actual.find(item => item.id === session.id)
    if (!found) return false
    const keys = Object.keys(session) as (keyof ExamSession)[]
    return Object.keys(found).length === keys.length && keys.every(key => found[key] === session[key])
  })
}

export function migrateLegacyDefaults(data: AppData, defaults: AppData): AppData {
  return {
    ...data,
    modes: data.modes.map(mode => {
      const legacy = legacySessions[mode.id]
      const replacement = defaults.modes.find(candidate => candidate.id === mode.id && candidate.kind === mode.kind)
      if (!legacy || mode.id !== mode.kind || !mode.demo || !replacement || !matchesLegacy(mode.sessions, legacy)) return mode
      return { ...mode, sessions: replacement.sessions }
    }),
  }
}
