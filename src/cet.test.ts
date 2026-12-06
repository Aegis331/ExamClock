import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createCetSessions, isCetSelectionOnly, refreshCetSessions, secondSaturday, setCetLevels } from './cet'
import { ModeEditor } from './ModePages'

const beijing = (date: string, time: string) => Date.parse(`${date}T${time}:00+08:00`)

describe('四六级预设日期', () => {
  it.each([
    [2026, 6, '2026-06-13'], [2026, 12, '2026-12-12'],
    [2027, 6, '2027-06-12'], [2027, 12, '2027-12-11'],
    [2028, 6, '2028-06-10'], [2028, 12, '2028-12-09'],
  ])('计算 %i 年 %i 月第二个星期六', (year, month, expected) => {
    expect(secondSaturday(year, month)).toBe(expected)
  })

  it('生成两场考试，正确切换上下半年并跨年', () => {
    expect(createCetSessions(beijing('2026-06-13', '09:30'))).toEqual([
      { id: 'english-1', subject: '大学英语四级（CET-4）', date: '2026-06-13', start: '09:00', end: '11:20', timeZone: 'Asia/Shanghai' },
      { id: 'english-2', subject: '大学英语六级（CET-6）', date: '2026-06-13', start: '15:00', end: '17:25', timeZone: 'Asia/Shanghai' },
    ])
    expect(createCetSessions(beijing('2026-06-13', '17:25'))[0].date).toBe('2026-12-12')
    expect(createCetSessions(beijing('2026-12-12', '17:25'))[0].date).toBe('2027-06-12')
  })

  it('考试进行中或两场之间保持当次安排', () => {
    for (const time of ['09:00', '11:19', '11:20', '14:59', '15:00', '17:24']) {
      expect(createCetSessions(beijing('2026-12-12', time))[0].date).toBe('2026-12-12')
    }
  })

  it('根据所选级别判断结束时刻', () => {
    expect(createCetSessions(beijing('2026-06-13', '11:19'), [4])[0].date).toBe('2026-06-13')
    expect(createCetSessions(beijing('2026-06-13', '11:20'), [4])[0].date).toBe('2026-12-12')
    expect(createCetSessions(beijing('2026-06-13', '12:00'), [6])[0].subject).toBe('大学英语六级（CET-6）')
  })

  it('默认日程在最后一场结束后滚动，保留选择的级别', () => {
    const both = createCetSessions(beijing('2026-06-13', '09:00'))
    expect(refreshCetSessions(both, beijing('2026-06-13', '15:30'))).toBe(both)
    expect(refreshCetSessions(both, beijing('2026-06-13', '17:25')).map(x => x.date)).toEqual(['2026-12-12', '2026-12-12'])
    const onlyFour = [both[0]]
    expect(refreshCetSessions(onlyFour, beijing('2026-06-13', '11:19'))).toBe(onlyFour)
    expect(refreshCetSessions(onlyFour, beijing('2026-06-13', '11:20')).map(x => [x.id, x.date])).toEqual([['english-1', '2026-12-12']])
    const onlySix = [both[1]]
    expect(refreshCetSessions(onlySix, beijing('2026-06-13', '17:25')).map(x => [x.id, x.date])).toEqual([['english-2', '2026-12-12']])
  })

  it('自定义时间、日期、科目、标识或场次不自动改写', () => {
    const both = createCetSessions(beijing('2026-06-13', '09:00'))
    const changed = [
      [{ ...both[0], date: '2026-06-14' }],
      [{ ...both[0], subject: '自定义' }],
      [{ ...both[0], start: '09:05' }],
      [{ ...both[0], end: '11:21' }],
      [{ ...both[0], id: 'custom' }],
      [both[0], both[0]],
      [],
    ]
    for (const sessions of changed) {
      expect(refreshCetSessions(sessions, beijing('2026-12-13', '00:00'))).toBe(sessions)
    }
  })

  it('仅同一周期的完整模板增减场次视为选择级别', () => {
    const both = createCetSessions(beijing('2026-06-13', '09:00'))
    expect(isCetSelectionOnly(both, [both[0]])).toBe(true)
    expect(isCetSelectionOnly(both, [both[1]])).toBe(true)
    expect(isCetSelectionOnly(both, both)).toBe(true)
    expect(isCetSelectionOnly(both, [])).toBe(false)
    expect(isCetSelectionOnly(both, [{ ...both[0], date: '2026-12-12' }])).toBe(false)
    expect(isCetSelectionOnly(both, [{ ...both[0], end: '11:21' }])).toBe(false)
    expect(isCetSelectionOnly(both, [both[0], both[0]])).toBe(false)
    expect(isCetSelectionOnly([both[0]], both)).toBe(true)
    expect(isCetSelectionOnly([both[0]], [both[1]])).toBe(true)
    expect(isCetSelectionOnly([both[0]], [{ ...both[1], end: '17:30' }])).toBe(false)
    expect(isCetSelectionOnly([{ ...both[0], start: '09:05' }], both)).toBe(false)
  })

  it('恢复级别时保留周期及北京时间，拒绝覆盖自定义场次', () => {
    const both = createCetSessions(beijing('2026-06-13', '09:00'))
    expect(setCetLevels([both[0]], [4, 6])).toEqual(both)
    expect(setCetLevels([both[0]], [6])).toEqual([both[1]])
    const custom = [{ ...both[0], start: '09:05' }]
    expect(setCetLevels(custom, [4, 6])).toBe(custom)
    expect(setCetLevels([both[0]], [])).toEqual([both[0]])
  })

  it('默认四六级编辑页提供级别选择，自定义日程不提供覆盖操作', () => {
    const sessions = createCetSessions(beijing('2026-06-13', '09:00'), [4])
    const mode = { id: 'english', name: '英语四六级模式', kind: 'english' as const, demo: true, sessions }
    const render = (value: typeof mode) => renderToStaticMarkup(createElement(ModeEditor, { mode: value, onSave: () => {}, onCancel: () => {} }))
    expect(render(mode)).toContain('选择考试级别')
    expect(render(mode)).toContain('CET-6')
    expect(render({ ...mode, sessions: [{ ...sessions[0], start: '09:05' }] })).not.toContain('选择考试级别')
  })
})
