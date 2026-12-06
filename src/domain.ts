import { createCetSessions } from './cet'

/** 未指定时区的考试使用设备本地时区，区间为 [start, end)。 */
export interface ExamSession {
  id: string
  subject: string
  date: string
  start: string
  end: string
  timeZone?: 'Asia/Shanghai'
}

export interface ExamMode {
  id: string
  name: string
  kind: 'postgrad' | 'english' | 'civil' | 'qualification' | 'custom'
  sessions: ExamSession[]
  demo: boolean
  cetAuto?: boolean
}

export interface Settings {
  theme: 'dark' | 'light'
  sound: boolean
  visual: boolean
  timeFormat: '24' | '12'
}

export interface ManualTimer {
  durationMs: number
  remainingMs: number
  deadline: number | null
}

export interface AppData {
  version: 1
  modes: ExamMode[]
  selectedModeId: string
  settings: Settings
  timerMode: 'auto' | 'manual'
  manual: ManualTimer
}

export interface ReminderEvent {
  key: string
  message: string
  at: number
}

const demoSession = (id: string, subject: string, date: string, start: string, end: string, timeZone?: ExamSession['timeZone']): ExamSession => ({ id, subject, date, start, end, ...(timeZone ? { timeZone } : {}) })

export function createDefaults(): AppData {
  return {
    version: 1,
    modes: [
      { id: 'postgrad', name: '考研模式', kind: 'postgrad', demo: true, sessions: [
        demoSession('postgrad-1', '思想政治理论', '2026-12-19', '08:30', '11:30', 'Asia/Shanghai'),
        demoSession('postgrad-2', '外国语', '2026-12-19', '14:00', '17:00', 'Asia/Shanghai'),
        demoSession('postgrad-3', '业务课一', '2026-12-20', '08:30', '11:30', 'Asia/Shanghai'),
        demoSession('postgrad-4', '业务课二', '2026-12-20', '14:00', '17:00', 'Asia/Shanghai'),
      ] },
      { id: 'english', name: '英语四六级模式', kind: 'english', demo: true, sessions: createCetSessions(Date.now()) },
      { id: 'civil', name: '公务员考试模式', kind: 'civil', demo: true, sessions: [
        demoSession('civil-1', '行政职业能力测验', '2026-12-20', '09:00', '11:00'),
        demoSession('civil-2', '申论', '2026-12-20', '14:00', '17:00'),
      ] },
      { id: 'qualification', name: '资格考试模式', kind: 'qualification', demo: true, sessions: [
        demoSession('qualification-1', '考试科目', '2026-12-20', '09:00', '11:00'),
      ] },
    ],
    selectedModeId: 'postgrad',
    settings: { theme: 'dark', sound: false, visual: true, timeFormat: '24' },
    timerMode: 'auto',
    manual: { durationMs: 60 * 60 * 1000, remainingMs: 60 * 60 * 1000, deadline: null },
  }
}

/** 严格解析本地日历日期，避免 Date 自动修正非法日期。 */
function localTimestamp(date: string, time: string, timeZone?: ExamSession['timeZone']): number {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time)
  if (!dateMatch || !timeMatch) return NaN
  const [, y, m, d] = dateMatch.map(Number)
  const [, hour, minute] = timeMatch.map(Number)
  if (hour > 23 || minute > 59 || y < 100) return NaN
  if (timeZone === 'Asia/Shanghai') {
    const calendar = new Date(Date.UTC(y, m - 1, d, hour, minute))
    if (calendar.getUTCFullYear() !== y || calendar.getUTCMonth() !== m - 1 || calendar.getUTCDate() !== d) return NaN
    return calendar.getTime() - 8 * 60 * 60 * 1000
  }
  const value = new Date(y, m - 1, d, hour, minute)
  if (value.getFullYear() !== y || value.getMonth() !== m - 1 || value.getDate() !== d || value.getHours() !== hour || value.getMinutes() !== minute) return NaN
  return value.getTime()
}

export function getSessionBounds(session: ExamSession): { start: number; end: number } {
  return { start: localTimestamp(session.date, session.start, session.timeZone), end: localTimestamp(session.date, session.end, session.timeZone) }
}

export function sortSessions(sessions: ExamSession[]): ExamSession[] {
  return [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
}

export function validateMode(mode: ExamMode): { errors: string[]; overlaps: boolean } {
  const errors: string[] = []
  if (!mode.name.trim()) errors.push('考试模式名称不能为空。')
  for (const [index, session] of mode.sessions.entries()) {
    const prefix = `第 ${index + 1} 场`
    if (!session.subject.trim()) errors.push(`${prefix}：科目名称不能为空。`)
    if (!session.date) errors.push(`${prefix}：考试日期不能为空。`)
    const { start, end } = getSessionBounds(session)
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      errors.push(`${prefix}：请填写有效的日期和时间。`)
    } else if (start >= end) {
      errors.push(`${prefix}：开始时间必须早于结束时间。`)
    }
  }
  const valid = mode.sessions.map(getSessionBounds).filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start < end).sort((a, b) => a.start - b.start)
  let overlaps = false
  let latestEnd = -Infinity
  for (const { start, end } of valid) {
    if (start < latestEnd) overlaps = true
    latestEnd = Math.max(latestEnd, end)
  }
  return { errors, overlaps }
}

export function getExamState(sessions: ExamSession[], now: number): { status: 'empty' | 'upcoming' | 'active' | 'finished'; session: ExamSession | null; remainingMs: number } {
  const sorted = sortSessions(sessions).map(session => ({ session, ...getSessionBounds(session) })).filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start < end)
  if (!sorted.length) return { status: 'empty', session: null, remainingMs: 0 }
  const active = sorted.find(({ start, end }) => start <= now && now < end)
  if (active) return { status: 'active', session: active.session, remainingMs: active.end - now }
  const upcoming = sorted.find(({ start }) => start > now)
  if (upcoming) return { status: 'upcoming', session: upcoming.session, remainingMs: upcoming.start - now }
  return { status: 'finished', session: null, remainingMs: 0 }
}

export function getManualRemaining(manual: ManualTimer, now: number): number {
  return Math.max(0, manual.deadline === null ? manual.remainingMs : manual.deadline - now)
}

export function toggleManualTimer(timer: ManualTimer, now: number): ManualTimer | null {
  if (timer.deadline !== null && timer.deadline > now) {
    return { ...timer, remainingMs: timer.deadline - now, deadline: null }
  }
  const remainingMs = timer.deadline !== null || timer.remainingMs <= 0 ? timer.durationMs : timer.remainingMs
  return remainingMs > 0 ? { ...timer, remainingMs, deadline: now + remainingMs } : null
}

export function splitRemaining(ms: number): { days: number; hours: number; minutes: number; seconds: number } {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return { days: Math.floor(seconds / 86400), hours: Math.floor(seconds / 3600) % 24, minutes: Math.floor(seconds / 60) % 60, seconds: seconds % 60 }
}

export function reminderEvents(sessions: ExamSession[], previous: number, now: number): ReminderEvent[] {
  if (now <= previous) return []
  return sessions.flatMap(session => {
    const { start, end } = getSessionBounds(session)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return []
    const base = `${session.id}|${session.date}|${session.start}|${session.end}`
    const candidates = [
      { key: `${base}|start`, message: `${session.subject}考试开始`, at: start },
      { key: `${base}|5min`, message: `${session.subject}考试还剩 5 分钟`, at: end - 5 * 60_000 },
      { key: `${base}|1min`, message: `${session.subject}考试还剩 1 分钟`, at: end - 60_000 },
      { key: `${base}|end`, message: `${session.subject}考试结束`, at: end },
    ]
    return candidates.filter(event => event.at >= start && event.at > previous && event.at <= now)
  }).sort((a, b) => a.at - b.at || a.key.localeCompare(b.key))
}

/** 后台恢复时展示最新时刻的所有事件，避免相接场次遗漏。 */
export function latestReminderMessage(events: ReminderEvent[]): string {
  if (!events.length) return ''
  const latest = Math.max(...events.map(event => event.at))
  return events.filter(event => event.at === latest).map(event => event.message).join('；')
}
