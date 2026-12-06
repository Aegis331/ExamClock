import { useState, type FormEvent } from 'react'
import { sortSessions, validateMode, type ExamMode, type ExamSession } from './domain'
import { getCetLevels, setCetLevels } from './cet'
import './mode-pages.css'

type ModeLibraryProps = {
  modes: ExamMode[]
  selectedId: string
  onSelect: (id: string) => void
  onEdit: (id: string) => void
  onCreate: () => void
  onBack: () => void
}

type ModeEditorProps = {
  mode: ExamMode
  onSave: (mode: ExamMode) => void
  onCancel: () => void
}

const modeCopy: Record<ExamMode['kind'], { label: string; description: string; number: string }> = {
  postgrad: { label: 'POSTGRADUATE', description: '为两天四场考试，留一份从容。', number: '01' },
  english: { label: 'CET 4 / 6', description: '专注每一场语言考试。', number: '02' },
  civil: { label: 'CIVIL SERVICE', description: '为重要的每一步做好准备。', number: '03' },
  qualification: { label: 'QUALIFICATION', description: '按照自己的节奏迎接考核。', number: '04' },
  custom: { label: 'YOUR EXAM', description: '为你的考试创建专属日程。', number: '05' },
}

function Arrow({ back = false }: { back?: boolean }) {
  return <span aria-hidden="true" className="modes-arrow">{back ? '←' : '↗'}</span>
}

export function ModeLibrary({ modes, selectedId, onSelect, onEdit, onCreate, onBack }: ModeLibraryProps) {
  return (
    <main className="modes-page">
      <button className="modes-back" type="button" onClick={onBack}><Arrow back /> 返回计时</button>
      <header className="modes-heading">
        <div><p className="modes-eyebrow">EXAM MODES <span>/ 考试模式</span></p><h1>选择你的考试</h1><p className="modes-intro">每一场考试，都是向目标靠近的一步。</p></div>
        <button className="modes-create" type="button" onClick={onCreate}><span aria-hidden="true">＋</span> 创建自定义模式</button>
      </header>
      <div className="modes-grid">
        {modes.map((mode) => {
          const copy = modeCopy[mode.kind]
          const selected = mode.id === selectedId
          return (
            <article className={`modes-card${selected ? ' is-selected' : ''}`} key={mode.id}>
              <button className="modes-card-main" type="button" onClick={() => onSelect(mode.id)} aria-pressed={selected} aria-label={`${mode.name}${selected ? '，当前选中' : '，点击选择'}`}>
                <div className="modes-card-top"><span>{copy.number} / {copy.label}</span>{selected ? <span className="modes-selected"><span aria-hidden="true">✓</span> 已选择</span> : <Arrow />}</div>
                <div className="modes-card-body"><span className="modes-mark" aria-hidden="true">{mode.kind === 'custom' ? '✳' : '✦'}</span><h2>{mode.name}</h2><p>{copy.description}</p></div>
                <div className="modes-card-foot"><span>{mode.sessions.length} 场考试</span>{mode.demo && <span>演示日程 · 可编辑</span>}</div>
              </button>
              <button className="modes-card-edit" type="button" onClick={() => onEdit(mode.id)} aria-label={`编辑${mode.name}考试安排`}>编辑安排 <span aria-hidden="true">→</span></button>
            </article>
          )
        })}
        <button className="modes-add-card" type="button" onClick={onCreate}>
          <span className="modes-add-icon" aria-hidden="true">＋</span><strong>创建自定义模式</strong><span>按你的考试安排，自由设定</span>
        </button>
      </div>
      <p className="modes-note"><span aria-hidden="true">ⓘ</span> 预设日程为演示数据，请以实际考试安排为准。</p>
    </main>
  )
}

function newSession(timeZone?: ExamSession['timeZone']): ExamSession {
  const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return { id, subject: '', date: '', start: '08:30', end: '11:30', ...(timeZone ? { timeZone } : {}) }
}

export function ModeEditor({ mode, onSave, onCancel }: ModeEditorProps) {
  const [draft, setDraft] = useState<ExamMode>(() => ({ ...mode, sessions: mode.sessions.map((session) => ({ ...session })) }))
  const [errors, setErrors] = useState<string[]>([])
  const [confirmOverlap, setConfirmOverlap] = useState(false)
  const cetLevels = draft.kind === 'english' && draft.id === 'english' && draft.cetAuto !== false ? getCetLevels(draft.sessions) : null

  function updateSession(id: string, field: keyof Omit<ExamSession, 'id'>, value: string) {
    setDraft((current) => ({ ...current, sessions: current.sessions.map((session) => session.id === id ? { ...session, [field]: value } : session) }))
    setConfirmOverlap(false)
    setErrors([])
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalized = { ...draft, name: draft.name.trim(), sessions: draft.sessions.map((session) => ({ ...session, subject: session.subject.trim() })) }
    const validation = validateMode(normalized)
    const allErrors = validation.errors
    if (allErrors.length) {
      setErrors(allErrors)
      setConfirmOverlap(false)
      return
    }
    if (validation.overlaps && !confirmOverlap) {
      setErrors([])
      setConfirmOverlap(true)
      return
    }
    onSave({ ...normalized, sessions: sortSessions(normalized.sessions) })
  }

  return (
    <main className="editor-page">
      <button className="modes-back" type="button" onClick={onCancel}><Arrow back /> 返回考试模式</button>
      <div className="editor-heading"><div><p className="modes-eyebrow">EXAM SCHEDULE <span>/ 考试安排</span></p><h1>安排你的考试</h1><p className="modes-intro">设定每场考试的时间，剩下的交给考时。</p></div><span className="editor-heading-tag">本地保存</span></div>
      <form onSubmit={save} noValidate>
        <section className="editor-section editor-name-section" aria-labelledby="editor-name-heading">
          <div className="editor-section-title"><div><span className="editor-step">01</span><h2 id="editor-name-heading">基本信息</h2></div><p>为这份考试安排命名</p></div>
          <label className="editor-label editor-mode-label">考试模式名称<input type="text" value={draft.name} maxLength={80} placeholder="例如：我的考研日程" onChange={(event) => { setDraft({ ...draft, name: event.target.value }); setErrors([]); setConfirmOverlap(false) }} /></label>
          {draft.demo && <p className="editor-demo-note">当前日期和时间为演示数据，请根据实际考试安排修改。</p>}
        </section>
        <section className="editor-section" aria-labelledby="editor-sessions-heading">
          <div className="editor-section-title"><div><span className="editor-step">02</span><h2 id="editor-sessions-heading">考试场次</h2><span className="editor-count">{draft.sessions.length} 场</span></div><p>保存后将按考试时间自动排序</p></div>
          {cetLevels && <fieldset><legend>选择考试级别</legend>{([4, 6] as const).map(level => <label key={level}><input type="checkbox" checked={cetLevels.includes(level)} disabled={cetLevels.length === 1 && cetLevels.includes(level)} onChange={(event) => { const levels = event.target.checked ? [...cetLevels, level].sort() : cetLevels.filter(item => item !== level); setDraft(current => ({ ...current, sessions: setCetLevels(current.sessions, levels) })); setConfirmOverlap(false); setErrors([]) }} /> 大学英语{level === 4 ? '四级' : '六级'}（CET-{level}） </label>)}</fieldset>}
          <div className="editor-sessions">
            {draft.sessions.length === 0 && <div className="editor-empty">还没有考试场次，添加第一场吧。</div>}
            {draft.sessions.map((session, index) => (
              <div className="editor-session" key={session.id}>
                <div className="editor-session-header"><span>SESSION {String(index + 1).padStart(2, '0')}</span><button type="button" className="editor-remove" onClick={() => { setDraft((current) => ({ ...current, sessions: current.sessions.filter((item) => item.id !== session.id) })); setConfirmOverlap(false); setErrors([]) }} aria-label={`删除第 ${index + 1} 场考试`}>删除场次</button></div>
                <div className="editor-fields">
                  <label className="editor-label editor-subject">考试科目<input type="text" value={session.subject} maxLength={100} placeholder="输入科目名称" onChange={(event) => updateSession(session.id, 'subject', event.target.value)} /></label>
                  <label className="editor-label">考试日期<input type="date" value={session.date} onChange={(event) => updateSession(session.id, 'date', event.target.value)} /></label>
                  <label className="editor-label">开始时间<input type="time" value={session.start} onChange={(event) => updateSession(session.id, 'start', event.target.value)} /></label>
                  <label className="editor-label">结束时间<input type="time" value={session.end} onChange={(event) => updateSession(session.id, 'end', event.target.value)} /></label>
                </div>
              </div>
            ))}
          </div>
          <button className="editor-add" type="button" onClick={() => { setDraft((current) => ({ ...current, sessions: [...current.sessions, newSession(current.sessions[0]?.timeZone)] })); setConfirmOverlap(false); setErrors([]) }}><span aria-hidden="true">＋</span> 添加考试场次</button>
        </section>
        {errors.length > 0 && <div className="editor-alert" role="alert"><strong>请检查考试安排</strong><ul>{errors.map((error, index) => <li key={`${error}-${index}`}>{error}</li>)}</ul></div>}
        {confirmOverlap && <div className="editor-alert editor-overlap" role="alert"><strong>考试时间存在重叠</strong><p>重叠时将优先显示最早开始且尚未结束的场次。如确认无误，请再次点击保存。</p></div>}
        <div className="editor-actions"><span>所有更改将保存在此设备上</span><div><button className="editor-cancel" type="button" onClick={onCancel}>取消</button><button className="editor-save" type="submit">{confirmOverlap ? '确认并保存' : '保存考试安排'} <span aria-hidden="true">→</span></button></div></div>
      </form>
    </main>
  )
}
