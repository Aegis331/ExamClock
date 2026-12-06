import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { splitRemaining, type ManualTimer } from './domain'
import './clock.css'

type FlipClockProps = { milliseconds: number; large?: boolean; syncKey?: string }

type DigitState = { value: string; from: string | null }

/** Each half crops the same full-sized, identically positioned numeral. */
function DigitHalf({ value, className, onAnimationEnd }: { value: string; className: string; onAnimationEnd?: () => void }) {
  return <span className={`flip-half ${className}`} onAnimationEnd={onAnimationEnd}><span className="flip-digit-face">{value}</span></span>
}

function FlipDigit({ value, animate, sync }: { value: string; animate: boolean; sync: boolean }) {
  const [display, setDisplay] = useState<DigitState>({ value, from: null })

  useLayoutEffect(() => {
    setDisplay(current => {
      if (current.value === value) {
        return sync && current.from !== null ? { value, from: null } : current
      }
      // An interrupted transition is discarded, never queued or replayed.
      if (!animate || current.from !== null) return { value, from: null }
      return { value, from: current.value }
    })
  }, [value, animate, sync])

  return (
    <span className="flip-digit">
      <DigitHalf className="flip-static-top" value={display.value} />
      <DigitHalf className="flip-static-bottom" value={display.from ?? display.value} />
      {display.from !== null && <>
        <DigitHalf className="flip-flipping-top" value={display.from} />
        <DigitHalf className="flip-flipping-bottom" value={display.value} onAnimationEnd={() => setDisplay(current => current.from === null ? current : { value: current.value, from: null })} />
      </>}
    </span>
  )
}

function ClockGroup({ value, label, english, animate, sync }: { value: number; label: string; english: string; animate: boolean; sync: boolean }) {
  const digits = String(value).padStart(2, '0').slice(-2).split('')
  return (
    <div className="flip-group" aria-hidden="true">
      <div className="flip-digits">
        {digits.map((digit, index) => (
          <FlipDigit value={digit} animate={animate} sync={sync} key={index} />
        ))}
      </div>
      <span className="flip-label">{english}<span className="flip-label-zh"> / {label}</span></span>
    </div>
  )
}

export function FlipClock({ milliseconds, large = false, syncKey }: FlipClockProps) {
  const { days, hours, minutes, seconds } = splitRemaining(milliseconds)
  const totalSeconds = Math.ceil(Math.max(0, milliseconds) / 1000)
  const previousSeconds = useRef(totalSeconds)
  const previousSyncKey = useRef(syncKey)
  const skipAfterVisibilityChange = useRef(false)
  const [visibility, setVisibility] = useState(() => ({ visible: document.visibilityState === 'visible' }))
  const visible = visibility.visible
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const sourceChanged = previousSyncKey.current !== syncKey
  const animate = visible && !reducedMotion && !sourceChanged && !skipAfterVisibilityChange.current && previousSeconds.current - totalSeconds === 1
  const sync = !visible || reducedMotion || sourceChanged || skipAfterVisibilityChange.current || (previousSeconds.current !== totalSeconds && !animate)

  useEffect(() => {
    const onVisibilityChange = () => {
      skipAfterVisibilityChange.current = true
      // Always commit a visibility transition, even if the value is unchanged.
      setVisibility({ visible: document.visibilityState === 'visible' })
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onMotionChange = () => setReducedMotion(media.matches)
    document.addEventListener('visibilitychange', onVisibilityChange)
    media.addEventListener('change', onMotionChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      media.removeEventListener('change', onMotionChange)
    }
  }, [])

  useLayoutEffect(() => {
    if (visible) skipAfterVisibilityChange.current = false
    previousSeconds.current = totalSeconds
    previousSyncKey.current = syncKey
  })

  return (
    <div className={`flip-clock${large ? ' flip-clock-large' : ''}`} role="timer" aria-label={`剩余 ${days} 天 ${hours} 小时 ${minutes} 分 ${seconds} 秒`}>
      <ClockGroup value={hours} label="时" english="HOURS" animate={animate} sync={sync} />
      <span className="flip-separator" aria-hidden="true">:</span>
      <ClockGroup value={minutes} label="分" english="MINUTES" animate={animate} sync={sync} />
      <span className="flip-separator" aria-hidden="true">:</span>
      <ClockGroup value={seconds} label="秒" english="SECONDS" animate={animate} sync={sync} />
    </div>
  )
}

type ManualControlsProps = { timer: ManualTimer; now: number; onChange: (timer: ManualTimer) => void }

function asWhole(value: string, max: number) {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? Math.max(0, Math.min(max, parsed)) : 0
}

export function ManualControls({ timer, now, onChange }: ManualControlsProps) {
  const [hours, setHours] = useState(String(Math.floor(timer.durationMs / 3_600_000)))
  const [minutes, setMinutes] = useState(String(Math.floor(timer.durationMs / 60_000) % 60))
  const [error, setError] = useState('')
  const running = timer.deadline !== null && timer.deadline > now
  const remaining = timer.deadline === null ? timer.remainingMs : Math.max(0, timer.deadline - now)
  const paused = !running && remaining > 0 && remaining < timer.durationMs

  const editDuration = (nextHours: string, nextMinutes: string) => {
    const durationMs = (asWhole(nextHours, 999) * 60 + asWhole(nextMinutes, 59)) * 60_000
    setError('')
    onChange({ durationMs, remainingMs: durationMs, deadline: null })
  }

  const startOrPause = () => {
    const currentTime = Date.now()
    if (timer.deadline !== null && timer.deadline > currentTime) {
      onChange({ ...timer, remainingMs: timer.deadline - currentTime, deadline: null })
      return
    }
    const nextRemaining = timer.deadline !== null || timer.remainingMs <= 0 ? timer.durationMs : timer.remainingMs
    if (nextRemaining <= 0) {
      setError('请先设置大于零的计时时长。')
      return
    }
    setError('')
    onChange({ ...timer, remainingMs: nextRemaining, deadline: currentTime + nextRemaining })
  }

  return (
    <div className="manual-panel">
      <div className="manual-fields" aria-label="手动计时时长">
        <label className="manual-field">
          <span>小时</span>
          <input type="number" min="0" max="999" inputMode="numeric" value={hours} disabled={running} onChange={(event) => { setHours(event.target.value); editDuration(event.target.value, minutes) }} onBlur={() => setHours(String(asWhole(hours, 999)))} />
        </label>
        <span className="manual-field-separator" aria-hidden="true">:</span>
        <label className="manual-field">
          <span>分钟</span>
          <input type="number" min="0" max="59" inputMode="numeric" value={minutes} disabled={running} onChange={(event) => { setMinutes(event.target.value); editDuration(hours, event.target.value) }} onBlur={() => setMinutes(String(asWhole(minutes, 59)))} />
        </label>
      </div>
      <div className="manual-actions">
        <button type="button" className="manual-primary" onClick={startOrPause}>{running ? '暂停' : paused ? '继续' : '开始'}</button>
        <button type="button" className="manual-reset" onClick={() => { setError(''); onChange({ ...timer, remainingMs: timer.durationMs, deadline: null }) }}>重置</button>
      </div>
      {error && <p className="manual-error" role="alert">{error}</p>}
    </div>
  )
}
