import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, Check, ChevronRight, Expand, Focus, Menu, Moon, Settings as SettingsIcon, Sun, Volume2, VolumeX, X } from 'lucide-react';
import { createDefaults, getExamState, getManualRemaining, latestReminderMessage, reminderEvents, sortSessions, splitRemaining, toggleManualTimer } from './domain';
import type { AppData, ExamMode, ExamSession, Settings } from './domain';
import { FlipClock, ManualControls } from './Clock';
import { ModeEditor, ModeLibrary } from './ModePages';
import { isCetSelectionOnly, refreshCetSessions } from './cet';
import { migrateLegacyDefaults } from './migration';

const STORAGE_KEY = 'exam-clock-v1';
const REMINDERS_KEY = 'exam-clock-reminders-v1';
type Page = 'home' | 'modes' | 'editor' | 'settings' | 'focus';

function loadData(): AppData {
  const fallback = createDefaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as AppData;
    if (saved.version !== 1 || !Array.isArray(saved.modes) || !saved.modes.length ||
      !saved.modes.every(m => typeof m.id === 'string' && typeof m.name === 'string' && Array.isArray(m.sessions) && m.sessions.every(s => typeof s.id === 'string' && typeof s.subject === 'string' && typeof s.date === 'string' && typeof s.start === 'string' && typeof s.end === 'string')) ||
      !saved.settings || !saved.manual) return fallback;
    const merged = { ...fallback, ...saved, selectedModeId: saved.modes.some(m => m.id === saved.selectedModeId) ? saved.selectedModeId : saved.modes[0].id,
      settings: { ...fallback.settings, ...saved.settings }, manual: { ...fallback.manual, ...saved.manual } };
    return refreshCetDefaults(migrateLegacyDefaults(merged, fallback), Date.now());
  } catch { return fallback; }
}
function refreshCetDefaults(data: AppData, now: number): AppData {
  let changed = false;
  const modes = data.modes.map(mode => {
    if (mode.id !== 'english' || mode.kind !== 'english' || mode.cetAuto === false) return mode;
    const sessions = refreshCetSessions(mode.sessions, now);
    if (sessions === mode.sessions) return mode;
    changed = true;
    return { ...mode, sessions };
  });
  return changed ? { ...data, modes } : data;
}
function displayTime(time: string, format: Settings['timeFormat']) {
  if (format === '24') return time;
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours < 12 ? '上午' : '下午'} ${hours % 12 || 12}:${String(minutes).padStart(2, '0')}`;
}
function displayDate(date: string) {
  const [y, m, d] = date.split('-');
  return `${y}年${Number(m)}月${Number(d)}日`;
}
function uid() { return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
function isInteractive(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('button, input, select, textarea, a[href], [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="textbox"], [tabindex]:not([tabindex="-1"])');
}

function App() {
  const [data, setData] = useState<AppData>(loadData);
  const [page, setPage] = useState<Page>('home');
  const [editMode, setEditMode] = useState<ExamMode | null>(null);
  const [now, setNow] = useState(Date.now());
  const [storageError, setStorageError] = useState(false);
  const [notice, setNotice] = useState('');
  const audioRef = useRef<AudioContext | null>(null);
  const previous = useRef({ time: Date.now(), modeId: data.selectedModeId });
  const fired = useRef<Set<string> | null>(null);
  if (fired.current === null) {
    try { const saved = JSON.parse(localStorage.getItem(REMINDERS_KEY) ?? '[]'); fired.current = new Set(Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : []); }
    catch { fired.current = new Set(); }
  }
  const focusRef = useRef(false);
  const homeScroll = useRef<{ x: number; y: number } | null>(null);
  const mode = data.modes.find(m => m.id === data.selectedModeId) ?? data.modes[0];
  const exam = getExamState(mode.sessions, now);
  const remaining = data.timerMode === 'auto' ? exam.remainingMs : getManualRemaining(data.manual, now);
  const timeParts = splitRemaining(remaining);
  const session = exam.session;
  const clockSyncKey = JSON.stringify([data.timerMode, mode.id, exam.status, session?.id,
    mode.sessions.map(({ id, date, start, end }) => [id, date, start, end]),
    data.timerMode === 'manual' ? data.manual : null]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [data]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    const refresh = () => setNow(Date.now());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  useEffect(() => {
    const unlock = () => {
      if (!audioRef.current) {
        try { audioRef.current = new AudioContext(); } catch { return; }
      }
      if (audioRef.current.state === 'suspended') void audioRef.current.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  useEffect(() => {
    const prior = previous.current;
    previous.current = { time: now, modeId: mode.id };
    if (prior.modeId !== mode.id || now < prior.time) return;
    const seen = fired.current!;
    const events = reminderEvents(mode.sessions, prior.time, now).filter(event => !seen.has(event.key));
    if (!events.length) return;
    events.forEach(event => seen.add(event.key));
    while (seen.size > 1000) seen.delete(seen.values().next().value!);
    try { localStorage.setItem(REMINDERS_KEY, JSON.stringify([...seen])); } catch { setStorageError(true); }
    if (data.settings.visual) setNotice(latestReminderMessage(events));
    if (data.settings.sound && audioRef.current?.state === 'running') {
      const context = audioRef.current;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = 660;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.15, context.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.65);
      oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.66);
    }
  }, [now, mode, data.settings.sound, data.settings.visual]);
  useEffect(() => {
    if (page !== 'editor') setData(old => refreshCetDefaults(old, now));
  }, [now, page]);
  useEffect(() => { if (!notice) return; const timeout = window.setTimeout(() => setNotice(''), 8000); return () => clearTimeout(timeout); }, [notice]);
  const leaveFocus = useCallback(() => {
    if (!focusRef.current) return;
    focusRef.current = false;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {}).finally(() => setPage('home'));
    } else setPage('home');
  }, []);
  useLayoutEffect(() => {
    if (page === 'focus') window.scrollTo(0, 0);
    else if (page === 'home' && homeScroll.current) {
      window.scrollTo(homeScroll.current.x, homeScroll.current.y);
      homeScroll.current = null;
    }
  }, [page]);
  const toggleFocusTimer = useCallback(() => {
    const currentTime = Date.now();
    setNow(currentTime);
    setData(old => {
      if (old.timerMode !== 'manual') return old;
      const manual = toggleManualTimer(old.manual, currentTime);
      return manual ? { ...old, manual } : old;
    });
  }, []);
  useEffect(() => {
    const onFullscreen = () => { if (!document.fullscreenElement && focusRef.current) { focusRef.current = false; setPage('home'); } };
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, []);
  useEffect(() => {
    if (page !== 'focus') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { if (!event.repeat) leaveFocus(); return; }
      if (data.timerMode !== 'manual' || (event.key !== ' ' && event.key !== 'Enter') || isInteractive(event.target)) return;
      if (event.key === ' ') event.preventDefault();
      if (!event.repeat) toggleFocusTimer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page, data.timerMode, leaveFocus, toggleFocusTimer]);
  const enterFocus = async () => {
    homeScroll.current = { x: window.scrollX, y: window.scrollY };
    focusRef.current = true; setPage('focus');
    try {
      await document.documentElement.requestFullscreen?.();
      if (!focusRef.current && document.fullscreenElement === document.documentElement) await document.exitFullscreen();
    } catch { /* The in-page focus view remains available. */ }
  };
  const updateSettings = (patch: Partial<Settings>) => {
    if (patch.visual === false) setNotice('');
    setData(old => ({ ...old, settings: { ...old.settings, ...patch } }));
  };
  const edit = (id: string) => { const found = data.modes.find(m => m.id === id); if (found) { setEditMode(found); setPage('editor'); } };
  const create = () => { setEditMode({ id: uid(), name: '我的考试', kind: 'custom', sessions: [], demo: false }); setPage('editor'); };
  const save = (updated: ExamMode) => {
    setData(old => {
      const previous = old.modes.find(m => m.id === updated.id);
      const saved = previous?.id === 'english' && previous.kind === 'english' && !isCetSelectionOnly(previous.sessions, updated.sessions)
        ? { ...updated, cetAuto: false } : updated;
      return { ...old, selectedModeId: saved.id, modes: previous ? old.modes.map(m => m.id === saved.id ? saved : m) : [...old.modes, saved] };
    });
    setEditMode(null); setPage('home');
  };
  const statusLabel = data.timerMode === 'manual' ? '手动计时' : exam.status === 'active' ? '考试进行中 · 距离结束' : exam.status === 'upcoming' ? '距离下一场考试' : exam.status === 'finished' ? '考试安排已结束' : '尚未添加考试场次';
  const sorted = sortSessions(mode.sessions);
  const focusTitle = data.timerMode === 'manual' ? '专注当下，掌握节奏' : session?.subject ?? (exam.status === 'finished' ? '考试安排已结束' : '暂无考试场次');
  const focusModeName = data.timerMode === 'auto' && mode.name !== statusLabel && mode.name !== focusTitle ? mode.name : '';
  const focusModeLabel = [focusModeName, data.timerMode === 'auto' && session ? `第 ${sorted.findIndex(item => item.id === session.id) + 1} 场` : ''].filter(Boolean).join(' / ');
  const groups = sorted.reduce<{ date: string; sessions: ExamSession[] }[]>((acc, item) => { const last = acc[acc.length - 1]; if (last?.date === item.date) last.sessions.push(item); else acc.push({ date: item.date, sessions: [item] }); return acc; }, []);

  return <div data-theme={data.settings.theme} className={`app theme-${data.settings.theme} ${page === 'focus' ? 'is-focus' : ''}`}>
    {page !== 'focus' && <header className="topbar"><button className="brand" onClick={() => setPage('home')} aria-label="考时首页"><span className="brand-symbol"><span /></span><span className="brand-name">考时<small>EXAM CLOCK</small></span></button><nav className="nav-actions" aria-label="主导航"><button className="nav-mode" aria-label="考试模式" onClick={() => setPage('modes')}><Menu size={17} /> <span>考试模式</span></button><span className="nav-divider" /><button className="icon-button" aria-label={data.settings.sound ? '关闭声音提醒' : '开启声音提醒'} title={data.settings.sound ? '关闭声音提醒' : '开启声音提醒'} onClick={() => updateSettings({ sound: !data.settings.sound })}>{data.settings.sound ? <Volume2 size={19} /> : <VolumeX size={19} />}</button><button className="icon-button" aria-label={data.settings.theme === 'dark' ? '切换浅色模式' : '切换深色模式'} title="切换主题" onClick={() => updateSettings({ theme: data.settings.theme === 'dark' ? 'light' : 'dark' })}>{data.settings.theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</button><button className="icon-button" aria-label="设置" title="设置" onClick={() => setPage('settings')}><SettingsIcon size={19} /></button></nav></header>}
    {storageError && <div className="storage-warning" role="alert">无法保存到浏览器存储，请检查浏览器隐私设置或可用空间。</div>}
    {notice && <div className="notice" role="alert"><span className="notice-dot" />{notice}<button aria-label="关闭提醒" onClick={() => setNotice('')}><X size={16} /></button></div>}
    {page === 'home' && <main className="home"><section className="hero"><div className="hero-eyebrow"><span className="eyebrow-line" />为每一场重要的考试，留一份从容<span className="eyebrow-line" /></div><button className="mode-pill" onClick={() => setPage('modes')}><span className="status-dot" />{mode.name}<ChevronRight size={14} /></button><div className="countdown-label">{statusLabel}{timeParts.days > 0 && <span className="days-value">还有 <strong>{timeParts.days}</strong> 天</span>}</div><FlipClock milliseconds={remaining} syncKey={clockSyncKey} /><div className="hero-context"><h1>{data.timerMode === 'manual' ? '专注当下，掌握节奏' : session?.subject ?? (exam.status === 'finished' ? '所有场次已结束' : '添加你的考试安排')}</h1><p>{data.timerMode === 'manual' ? 'MANUAL TIMER · 按自己的节奏开始' : session ? `${displayDate(session.date)}  ·  ${displayTime(session.start, data.settings.timeFormat)} — ${displayTime(session.end, data.settings.timeFormat)}` : '每一分专注，都有意义'}</p></div><div className="hero-actions"><div className="segmented" aria-label="计时方式"><button className={data.timerMode === 'auto' ? 'active' : ''} onClick={() => setData(old => ({ ...old, timerMode: 'auto' }))}>自动计时</button><button className={data.timerMode === 'manual' ? 'active' : ''} onClick={() => setData(old => ({ ...old, timerMode: 'manual' }))}>手动计时</button></div><button className="focus-button" onClick={enterFocus}><Expand size={16} /> 全屏专注</button></div>{data.timerMode === 'manual' && <ManualControls timer={data.manual} now={now} onChange={manual => setData(old => ({ ...old, manual }))} />}<div className="scroll-cue"><ArrowDown size={14} /><span>向下查看考试安排</span></div></section><section className="schedule" id="schedule"><div className="section-heading"><div><span className="section-kicker">YOUR EXAM SCHEDULE</span><h2>考试日程 <span> / SCHEDULE</span></h2><p>清晰安排每一场，安心奔赴每一程。</p></div><button className="outline-button" onClick={() => edit(mode.id)}>编辑考试安排 <ChevronRight size={16} /></button></div>{mode.demo && <div className="demo-note">预设日程可编辑，实际考试时间以官方通知为准</div>}{groups.length === 0 ? <div className="empty-schedule">还没有考试场次，添加你的第一场考试。<button onClick={() => edit(mode.id)}>添加场次 <ChevronRight size={15} /></button></div> : <div className="day-grid">{groups.map((group, index) => <article className="day-card" key={group.date}><div className="day-card-head"><div><span className="day-number">DAY {String(index + 1).padStart(2, '0')}</span><h3>{displayDate(group.date)}</h3></div><span className="day-count">{group.sessions.length} 场考试</span></div><div className="session-list">{group.sessions.map((item, i) => <div className="session-row" key={item.id}><span className="session-index">{String(i + 1).padStart(2, '0')}</span><div className="session-main"><strong>{item.subject}</strong><span>{displayDate(item.date)}</span></div><div className="session-time">{displayTime(item.start, data.settings.timeFormat)} <span>—</span> {displayTime(item.end, data.settings.timeFormat)}</div></div>)}</div></article>)}</div>}</section><footer><span>考时 <b>EXAM CLOCK</b></span><span>KEEP YOUR FOCUS. TRUST YOUR TIME.</span></footer></main>}
    {page === 'modes' && <ModeLibrary modes={data.modes} selectedId={mode.id} onSelect={id => { setData(old => ({ ...old, selectedModeId: id })); setPage('home'); }} onEdit={edit} onCreate={create} onBack={() => setPage('home')} />}
    {page === 'editor' && editMode && <ModeEditor key={editMode.id} mode={editMode} onSave={save} onCancel={() => { setEditMode(null); setPage('modes'); }} />}
    {page === 'settings' && <main className="subpage settings-page"><button className="back-link" onClick={() => setPage('home')}><ArrowLeft size={16} /> 返回首页</button><div className="subpage-heading"><span className="section-kicker">PREFERENCES</span><h1>系统设置</h1><p>按照你的习惯，调整专注空间。</p></div><div className="settings-group"><div className="settings-heading"><span>01</span><div><h2>外观设置</h2><p>选择你喜欢的视觉模式</p></div></div><div className="settings-row"><div><strong>主题外观</strong><p>在深色与浅色之间切换</p></div><div className="setting-options"><button className={data.settings.theme === 'dark' ? 'selected' : ''} onClick={() => updateSettings({ theme: 'dark' })}><Moon size={15} /> 深色</button><button className={data.settings.theme === 'light' ? 'selected' : ''} onClick={() => updateSettings({ theme: 'light' })}><Sun size={15} /> 浅色</button></div></div></div><div className="settings-group"><div className="settings-heading"><span>02</span><div><h2>提醒设置</h2><p>让重要时刻不被错过</p></div></div><SettingToggle title="声音提醒" detail="考试开始、结束及最后 5 分钟和 1 分钟" enabled={data.settings.sound} onChange={() => updateSettings({ sound: !data.settings.sound })} /><SettingToggle title="视觉提醒" detail="在页面中显示考试状态提示" enabled={data.settings.visual} onChange={() => updateSettings({ visual: !data.settings.visual })} /><p className="settings-hint">提醒需要网页保持打开；浏览器限制可能影响后台声音。</p></div><div className="settings-group"><div className="settings-heading"><span>03</span><div><h2>显示设置</h2><p>选择习惯的时间格式</p></div></div><div className="settings-row"><div><strong>时间格式</strong><p>用于考试日程中的时间显示</p></div><div className="setting-options"><button className={data.settings.timeFormat === '24' ? 'selected' : ''} onClick={() => updateSettings({ timeFormat: '24' })}>24 小时</button><button className={data.settings.timeFormat === '12' ? 'selected' : ''} onClick={() => updateSettings({ timeFormat: '12' })}>12 小时</button></div></div></div><p className="settings-saved"><Check size={15} /> 设置自动保存在此浏览器</p></main>}
    {page === 'focus' && <main className="focus-view" onClick={event => { if (data.timerMode === 'manual' && !isInteractive(event.target)) toggleFocusTimer(); }}><button className="focus-exit" onClick={leaveFocus}><X size={18} /> 退出专注 <span>ESC</span></button><div className="focus-inner"><div className="focus-brand"><Focus size={16} /> EXAM CLOCK · 专注时刻</div>{focusModeLabel && <div className="focus-mode">{focusModeLabel}</div>}<div className="countdown-label">{statusLabel}{timeParts.days > 0 && <span className="days-value">还有 <strong>{timeParts.days}</strong> 天</span>}</div><FlipClock milliseconds={remaining} syncKey={clockSyncKey} large />{focusTitle !== statusLabel && <h1>{focusTitle}</h1>}<p>{data.timerMode === 'manual' ? '按自己的节奏开始' : session ? `${displayDate(session.date)} · ${displayTime(session.start, data.settings.timeFormat)} — ${displayTime(session.end, data.settings.timeFormat)}` : '把时间留给此刻'}</p><div className="focus-bottom">STAY FOCUSED · ONE MOMENT AT A TIME</div></div>{data.timerMode === 'manual' && <div className="focus-hint">点击空白处 / 空格 / 回车：开始 · 暂停</div>}</main>}
  </div>;
}
function SettingToggle({title, detail, enabled, onChange}: {title:string; detail:string; enabled:boolean; onChange:()=>void}) {
  return <div className="settings-row"><div><strong>{title}</strong><p>{detail}</p></div><button className={`toggle ${enabled ? 'on' : ''}`} role="switch" aria-checked={enabled} aria-label={title} onClick={onChange}><span /></button></div>;
}
export default App;
