import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaults } from './domain'
import App from './App'

// Render the real focus page directly; the DOM and storage are browser boundaries.
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => react.useState(initial === 'home' ? 'focus' : initial) }
})

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('专注模式', () => {
  it('手动计时时不展示选中考试场次的科目和时间', () => {
    const data = createDefaults()
    data.timerMode = 'manual'
    data.modes[0].sessions = [{ id: 'one', subject: '测试科目', date: '2099-12-20', start: '08:30', end: '11:30' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })

    const page = renderToStaticMarkup(<App />)
    expect(page.match(/手动计时/g)).toHaveLength(1)
    expect(page).not.toContain('测试科目')
    expect(page).not.toContain('2099年12月20日')
    expect(page).not.toContain('第 1 场')
  })

  it('自动计时专注页仍展示选中考试的科目和时间', () => {
    const data = createDefaults()
    data.modes[0].sessions = [{ id: 'one', subject: '测试科目', date: '2099-12-20', start: '08:30', end: '11:30' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })

    const page = renderToStaticMarkup(<App />)
    expect(page).toContain('考研模式')
    expect(page).toContain('测试科目')
    expect(page).toContain('2099年12月20日')
    expect(page).toContain('第 1 场')
  })

  it('模式名称与科目相同时只显示一次，保留场次和时间', () => {
    const data = createDefaults()
    data.modes[0].name = '自选考试'
    data.modes[0].sessions = [{ id: 'one', subject: '自选考试', date: '2099-12-20', start: '08:30', end: '11:30' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })

    const page = renderToStaticMarkup(<App />)
    expect(page.match(/自选考试/g)).toHaveLength(1)
    expect(page).toContain('第 1 场')
    expect(page).toContain('2099年12月20日')
  })

  it('考试结束时状态文字只显示一次', () => {
    const data = createDefaults()
    data.modes[0].sessions = [{ id: 'one', subject: '测试科目', date: '2000-01-01', start: '08:30', end: '11:30' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })

    const page = renderToStaticMarkup(<App />)
    expect(page.match(/考试安排已结束/g)).toHaveLength(1)
    expect(page).toContain('考研模式')
  })
})


describe('本地存储加载', () => {
  it('加载时迁移旧的四六级默认安排并展示最近场次', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T00:00:00Z'))
    const data = createDefaults()
    data.selectedModeId = 'english'
    data.modes[1].sessions = [{ id: 'english-1', subject: '英语考试', date: '2026-12-19', start: '09:00', end: '11:20' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })
    const page = renderToStaticMarkup(<App />)
    expect(page).toContain('大学英语四级（CET-4）')
    expect(page).toContain('2026年12月12日')
  })

  it('加载时保留自定义的旧日程', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T00:00:00Z'))
    const data = createDefaults()
    data.selectedModeId = 'english'
    data.modes[1].sessions = [{ id: 'english-1', subject: '我的英语考试', date: '2026-12-19', start: '09:00', end: '11:20' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })
    const page = renderToStaticMarkup(<App />)
    expect(page).toContain('我的英语考试')
    expect(page).toContain('2026年12月19日')
  })
})
