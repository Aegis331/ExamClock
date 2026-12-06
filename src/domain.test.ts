import { describe, expect, it } from 'vitest'
import { createDefaults, getExamState, getSessionBounds, getManualRemaining, reminderEvents, sortSessions, splitRemaining, toggleManualTimer, validateMode } from './domain'
import type { ExamMode, ExamSession } from './domain'

const session = (id: string, date: string, start: string, end: string): ExamSession => ({ id, subject: id, date, start, end })
const at = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime()
const first = session('政治', '2026-12-19', '08:30', '11:30')
const second = session('英语', '2026-12-19', '14:00', '17:00')
const third = session('专业课', '2026-12-20', '08:30', '11:30')
const mode = (sessions: ExamSession[]): ExamMode => ({ id: 'test', name: '考试', kind: 'custom', sessions, demo: false })

describe('考试状态', () => {
  it('在开始瞬间进入考试，结束瞬间切到下一场', () => {
    expect(getExamState([second, first], at(first.date, '08:29')).status).toBe('upcoming')
    expect(getExamState([second, first], at(first.date, '08:30')).status).toBe('active')
    expect(getExamState([second, first], at(first.date, '11:30')).session?.id).toBe('英语')
    expect(getExamState([first], at(first.date, '11:30')).status).toBe('finished')
  })
  it('跨天找到下一场，空日程给出空状态', () => {
    const result = getExamState([third, first], at(first.date, '23:00'))
    expect(result.session?.id).toBe('专业课')
    expect(result.remainingMs).toBe(at(third.date, '08:30') - at(first.date, '23:00'))
    expect(getExamState([], Date.now()).status).toBe('empty')
  })
  it('重叠时优先最早开始且尚未结束的考试', () => {
    const overlap = session('重叠', first.date, '09:00', '12:00')
    expect(getExamState([overlap, first], at(first.date, '10:00')).session?.id).toBe('政治')
    expect(getExamState([overlap, first], at(first.date, '11:45')).session?.id).toBe('重叠')
  })
})

describe('日程与倒计时', () => {
  it('手动计时依次开始、暂停、继续，并在到期后重新开始', () => {
    const initial = { durationMs: 10000, remainingMs: 10000, deadline: null }
    const started = toggleManualTimer(initial, 1000)!
    expect(started).toEqual({ durationMs: 10000, remainingMs: 10000, deadline: 11000 })
    const paused = toggleManualTimer(started, 4000)!
    expect(paused).toEqual({ durationMs: 10000, remainingMs: 7000, deadline: null })
    const resumed = toggleManualTimer(paused, 5000)!
    expect(resumed).toEqual({ durationMs: 10000, remainingMs: 7000, deadline: 12000 })
    expect(toggleManualTimer(resumed, 12000)).toEqual({ durationMs: 10000, remainingMs: 10000, deadline: 22000 })
  })
  it('零时长的手动计时不能启动', () => {
    expect(toggleManualTimer({ durationMs: 0, remainingMs: 0, deadline: null }, 1000)).toBeNull()
  })
  it('排序不会改变原数组', () => {
    const input = [second, first]
    expect(sortSessions(input).map(x => x.id)).toEqual(['政治', '英语'])
    expect(input[0].id).toBe('英语')
  })
  it('拦截空科目、无效日期及无效时间，报告时间重叠', () => {
    expect(validateMode(mode([{ ...first, subject: ' ' }, { ...second, date: '' }])).errors.length).toBeGreaterThan(0)
    expect(validateMode(mode([{ ...first, date: '2026-02-30' }])).errors.length).toBeGreaterThan(0)
    expect(validateMode(mode([{ ...first, start: '12:00', end: '11:00' }])).errors.length).toBeGreaterThan(0)
    expect(validateMode(mode([first, session('重叠', first.date, '11:00', '12:00')])).overlaps).toBe(true)
    expect(validateMode(mode([first, session('相接', first.date, '11:30', '12:00')])).overlaps).toBe(false)
  })
  it('以截止时间计算手动剩余时间，并在暂停时使用保存的剩余值', () => {
    expect(getManualRemaining({ durationMs: 10000, remainingMs: 8000, deadline: 15000 }, 11000)).toBe(4000)
    expect(getManualRemaining({ durationMs: 10000, remainingMs: 8000, deadline: null }, 11000)).toBe(8000)
    expect(getManualRemaining({ durationMs: 10000, remainingMs: 8000, deadline: 15000 }, 16000)).toBe(0)
  })
  it('向上取整秒并分离天数', () => {
    expect(splitRemaining(86_400_001)).toEqual({ days: 1, hours: 0, minutes: 0, seconds: 1 })
    expect(splitRemaining(-1)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 })
  })
  it('考研四场示例的日期和时间均可编辑', () => {
    const exam = createDefaults().modes.find(x => x.kind === 'postgrad')!
    expect(exam.demo).toBe(true)
    expect(getSessionBounds(exam.sessions[0]).start).toBe(Date.parse('2026-12-19T00:30:00Z'))
    expect(getSessionBounds(exam.sessions[3]).end).toBe(Date.parse('2026-12-20T09:00:00Z'))
    expect(exam.sessions.map(x => [x.date, x.start, x.end])).toEqual([
      ['2026-12-19', '08:30', '11:30'], ['2026-12-19', '14:00', '17:00'],
      ['2026-12-20', '08:30', '11:30'], ['2026-12-20', '14:00', '17:00'],
    ])
  })
})

describe('提醒事件', () => {
  it('跨过开始、剩余 5 分钟、剩余 1 分钟及结束时产生不同稳定事件', () => {
    const start = at(first.date, first.start)
    const end = at(first.date, first.end)
    const events = reminderEvents([first], start - 1, end)
    expect(events).toHaveLength(4)
    expect(new Set(events.map(e => e.key)).size).toBe(4)
    expect(events.map(e => e.at)).toEqual([start, end - 300000, end - 60000, end])
    expect(reminderEvents([first], end, end + 1000)).toEqual([])
  })
  it('短考试不产生开始之前的剩余时间提醒', () => {
    const short = session('短', first.date, '08:30', '08:32')
    const events = reminderEvents([short], at(first.date, '08:00'), at(first.date, '09:00'))
    expect(events).toHaveLength(3)
  })
})

it('同一时刻的考试结束和下一场开始都出现在提醒中', async () => {
  const { latestReminderMessage } = await import('./domain')
  const next = session('下一场', first.date, '11:30', '12:00')
  const end = at(first.date, '11:30')
  expect(latestReminderMessage(reminderEvents([first, next], end - 1, end))).toContain('政治考试结束')
  expect(latestReminderMessage(reminderEvents([first, next], end - 1, end))).toContain('下一场考试开始')
})
