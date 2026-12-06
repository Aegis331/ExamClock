import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaults } from './domain'
import App from './App'

// Render the real focus page directly; the DOM and storage are browser boundaries.
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => react.useState(initial === 'home' ? 'focus' : initial) }
})

afterEach(() => vi.unstubAllGlobals())

describe('专注模式', () => {
  it('手动计时时不展示选中考试场次的科目和时间', () => {
    const data = createDefaults()
    data.timerMode = 'manual'
    data.modes[0].sessions = [{ id: 'one', subject: '测试科目', date: '2099-12-20', start: '08:30', end: '11:30' }]
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'exam-clock-v1' ? JSON.stringify(data) : null })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', { visibilityState: 'visible' })

    const page = renderToStaticMarkup(<App />)
    expect(page).toContain('手动计时')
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
    expect(page).toContain('测试科目')
    expect(page).toContain('2099年12月20日')
    expect(page).toContain('第 1 场')
  })
})
