import type { ExamSession } from './domain'

/** 六月或十二月的第二个周六，以日历日期而非设备时区计算。 */
export function secondSaturday(year: number, month: number): string {
  const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const day = 1 + (6 - firstDay + 7) % 7 + 7
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

type CetLevel = 4 | 6

export function setCetLevels(sessions: ExamSession[], levels: CetLevel[]): ExamSession[] {
  if (!getCetLevels(sessions) || !levels.length || new Set(levels).size !== levels.length) return sessions
  return sessionsOn(sessions[0].date, levels)
}

export function isCetSelectionOnly(previous: ExamSession[], next: ExamSession[]): boolean {
  return !!getCetLevels(previous) && !!getCetLevels(next) && previous[0].date === next[0].date
}

function sessionsOn(date: string, levels: CetLevel[]): ExamSession[] {
  return levels.map(level => level === 4
    ? { id: 'english-1', subject: '大学英语四级（CET-4）', date, start: '09:00', end: '11:20', timeZone: 'Asia/Shanghai' }
    : { id: 'english-2', subject: '大学英语六级（CET-6）', date, start: '15:00', end: '17:25', timeZone: 'Asia/Shanghai' })
}

/** 按北京时间选择尚未结束的最近一次考试。 */
export function createCetSessions(now: number = Date.now(), levels: CetLevel[] = [4, 6]): ExamSession[] {
  if (!levels.length) return []
  const year = new Date(now + 8 * 60 * 60 * 1000).getUTCFullYear()
  for (const [candidateYear, month] of [[year, 6], [year, 12], [year + 1, 6]]) {
    const sessions = sessionsOn(secondSaturday(candidateYear, month), levels)
    if (sessions.some(session => Date.parse(`${session.date}T${session.end}:00+08:00`) > now)) return sessions
  }
  return []
}

/** 仅滚动完整匹配默认模板的日程，保留用户手动修改的数据。 */
export function getCetLevels(sessions: ExamSession[]): CetLevel[] | null {
  if (!sessions.length || sessions.length > 2) return null
  const date = sessions[0].date
  const match = /^(\d{4})-(06|12)-\d{2}$/.exec(date)
  if (!match || secondSaturday(Number(match[1]), Number(match[2])) !== date) return null
  const levels: CetLevel[] = []
  for (const session of sessions) {
    const level = session.id === 'english-1' ? 4 : session.id === 'english-2' ? 6 : null
    if (level === null || levels.includes(level)) return null
    const template = sessionsOn(date, [level])[0]
    if (session.subject !== template.subject || session.date !== template.date || session.start !== template.start || session.end !== template.end || session.timeZone !== template.timeZone) return null
    levels.push(level)
  }
  return levels
}

export function refreshCetSessions(sessions: ExamSession[], now: number): ExamSession[] {
  const levels = getCetLevels(sessions)
  if (!levels) return sessions
  const latestEnd = Math.max(...sessions.map(session => Date.parse(`${session.date}T${session.end}:00+08:00`)))
  return now >= latestEnd ? createCetSessions(now, levels) : sessions
}
