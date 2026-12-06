import { describe, expect, it } from 'vitest'
import { createDefaults, type ExamSession } from './domain'
import { migrateLegacyDefaults } from './migration'

const oldPostgrad: ExamSession[] = [
  { id: 'postgrad-1', subject: '思想政治理论', date: '2026-12-20', start: '08:30', end: '11:30' },
  { id: 'postgrad-2', subject: '外国语', date: '2026-12-20', start: '14:00', end: '17:00' },
  { id: 'postgrad-3', subject: '业务课一', date: '2026-12-21', start: '08:30', end: '11:30' },
  { id: 'postgrad-4', subject: '业务课二', date: '2026-12-21', start: '14:00', end: '17:00' },
]
const oldEnglish: ExamSession[] = [
  { id: 'english-1', subject: '英语考试', date: '2026-12-19', start: '09:00', end: '11:20' },
]

function fixture() {
  const defaults = createDefaults()
  defaults.modes.find(mode => mode.id === 'postgrad')!.sessions = [
    { ...oldPostgrad[0], date: '2026-12-19' },
    { ...oldPostgrad[1], date: '2026-12-19' },
    { ...oldPostgrad[2], date: '2026-12-20' },
    { ...oldPostgrad[3], date: '2026-12-20' },
  ]
  defaults.modes.find(mode => mode.id === 'english')!.sessions = [
    { id: 'english-4', subject: '大学英语四级（CET-4）', date: '2026-12-12', start: '09:00', end: '11:20' },
    { id: 'english-6', subject: '大学英语六级（CET-6）', date: '2026-12-12', start: '15:00', end: '17:25' },
  ]
  const saved = structuredClone(defaults)
  saved.modes.find(mode => mode.id === 'postgrad')!.sessions = structuredClone(oldPostgrad)
  saved.modes.find(mode => mode.id === 'english')!.sessions = structuredClone(oldEnglish)
  return { saved, defaults }
}

describe('旧版预设迁移', () => {
  it('只更新未修改的旧版预设安排，保留名称、设置和自定义模式', () => {
    const { saved, defaults } = fixture()
    saved.modes[0].name = '我的考研'
    saved.settings.theme = 'light'
    saved.selectedModeId = 'custom'
    saved.modes.push({ id: 'custom', name: '自定义', kind: 'custom', demo: false, sessions: [{ id: 'x', subject: '自选', date: '2030-05-01', start: '09:00', end: '10:00' }] })
    const migrated = migrateLegacyDefaults(saved, defaults)
    expect(migrated.modes[0].sessions).toEqual(defaults.modes[0].sessions)
    expect(migrated.modes[1].sessions).toEqual(defaults.modes[1].sessions)
    expect(migrated.modes[0].name).toBe('我的考研')
    expect(migrated.settings.theme).toBe('light')
    expect(migrated.selectedModeId).toBe('custom')
    expect(migrated.modes[4]).toEqual(saved.modes[4])
  })

  it('保留自定义的日期、时间、科目和场次数量', () => {
    for (const change of [
      (sessions: ExamSession[]) => { sessions[0].date = '2026-12-22' },
      (sessions: ExamSession[]) => { sessions[0].start = '09:00' },
      (sessions: ExamSession[]) => { sessions[0].subject = '自定义科目' },
      (sessions: ExamSession[]) => { sessions.pop() },
    ]) {
      const { saved, defaults } = fixture()
      change(saved.modes[0].sessions)
      const before = structuredClone(saved.modes[0].sessions)
      expect(migrateLegacyDefaults(saved, defaults).modes[0].sessions).toEqual(before)
    }
  })

  it('保留修改过的旧版英语场次', () => {
    const { saved, defaults } = fixture()
    saved.modes[1].sessions[0].date = '2026-12-26'
    const before = structuredClone(saved.modes[1])
    expect(migrateLegacyDefaults(saved, defaults).modes[1]).toEqual(before)
  })

  it('不因顺序调整遗漏旧版默认安排', () => {
    const { saved, defaults } = fixture()
    saved.modes[0].sessions.reverse()
    expect(migrateLegacyDefaults(saved, defaults).modes[0].sessions).toEqual(defaults.modes[0].sessions)
  })
})
