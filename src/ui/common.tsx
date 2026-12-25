import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, Terminal, X } from 'lucide-react'
import { dayKey, localDate, shift, repeats, type Repeat } from '../core/model'
import { useStore } from './state'
import { android } from './bridge'

export type Close = () => void
export const ctrl = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
export function readable(value: string) {
  const d = localDate(value)
  return (
    (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + ' 年 ' : '') +
    (d.getMonth() + 1) +
    ' 月 ' +
    d.getDate() +
    ' 日'
  )
}
export function relative(day: string) {
  const today = dayKey()
  return day === today
    ? '今天'
    : day === shift(today, 1)
      ? '明天'
      : day === shift(today, -1)
        ? '昨天'
        : readable(day)
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: Close
  children: ReactNode
  wide?: boolean
}) {
  const el = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = el.current!
    node.showModal()
    node.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={el}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === el.current) close()
      }}
    >
      <div className="modal">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Calendar({
  selected,
  select,
  marked,
}: {
  selected: string
  select: (d: string) => void
  marked: Set<string>
}) {
  const [month, setMonth] = useState(selected.slice(0, 7))
  useEffect(() => setMonth(selected.slice(0, 7)), [selected])
  const start = month + '-01',
    d = localDate(start)
  const gap = (d.getDay() + 6) % 7
  const y = d.getFullYear(),
    m = d.getMonth()
  const count = Math.ceil((new Date(y, m + 1, 0).getDate() + gap) / 7) * 7
  const move = (n: number) => setMonth(dayKey(new Date(y, m + n, 1)).slice(0, 7))
  return (
    <section className="calendar" aria-label="日历">
      <div className="month">
        <button
          title="回到今天"
          onClick={() => {
            setMonth(dayKey().slice(0, 7))
            select(dayKey())
          }}
        >
          {y} 年 {m + 1} 月
        </button>
        <button className="icon" aria-label="上个月" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        <button className="icon" aria-label="下个月" onClick={() => move(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="days">
        {[...'一二三四五六日'].map((v) => (
          <span key={v}>{v}</span>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const dt = shift(start, i - gap)
          return (
            <button
              key={dt}
              title={dt}
              aria-label={dt}
              onClick={() => select(dt)}
              className={[
                dt === dayKey() ? 'today' : '',
                dt === selected ? 'picked' : '',
                dt.startsWith(month) ? '' : 'other',
                marked.has(dt) ? 'marked' : '',
              ].join(' ')}
            >
              {localDate(dt).getDate()}
            </button>
          )
        })}
      </div>
    </section>
  )
}
export type Schedule = { due: string | null; repeat: Repeat }
export function DateFields({ value, set }: { value: Schedule; set: (s: Schedule) => void }) {
  const choose = (due: string | null) => set({ due, repeat: due ? value.repeat : 'none' })
  return (
    <>
      <div className="pair">
        <label>
          目标日期
          <input
            type="date"
            min="1000-01-01"
            max="9999-12-31"
            value={value.due ?? ''}
            onChange={(e) => choose(e.target.value || null)}
          />
        </label>
        <label>
          重复周期
          <select
            aria-label="重复周期"
            value={value.repeat}
            onChange={(e) => set({ due: value.due || dayKey(), repeat: e.target.value as Repeat })}
          >
            {Object.entries(repeats).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="quick">
        {[
          ['今天', dayKey()],
          ['明天', shift(dayKey(), 1)],
          ['一周后', shift(dayKey(), 7)],
          ['无日期', ''],
        ].map(([name, key]) => (
          <button
            type="button"
            key={name}
            className={key === (value.due || '') ? 'active' : ''}
            onClick={() => choose(key || null)}
          >
            {name}
          </button>
        ))}
      </div>
    </>
  )
}
export function Checkbox({ checked, onChange, title }: { checked: boolean; onChange: Close; title: string }) {
  return (
    <button
      role="checkbox"
      type="button"
      aria-label={title}
      aria-checked={checked}
      className={'check' + (checked ? ' checked' : '')}
      onClick={onChange}
    >
      <Check />
    </button>
  )
}
function stamp(value: string) {
  const d = new Date(value)
  return (
    relative(dayKey(d)) +
    ' ' +
    d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  )
}
export function QuotaBar({ open }: { open: Close }) {
  const { settings, quota } = useStore()
  if (!settings.showQuota) return null
  return (
    <footer>
      <button
        className="quota"
        onClick={open}
        title={quota ? '上次记录于 ' + stamp(quota.capturedAt) : '设置 Codex 额度'}
      >
        <span className="quota-name">
          <Terminal />
          Codex{quota?.plan && <b>{quota.plan}</b>}
        </span>
        {!quota && <span>{android ? '暂无同步的额度记录' : '暂无本地额度记录'}</span>}
        {quota?.windows.map((w, i) => {
          const stale = w.resetsAt && Date.parse(w.resetsAt) <= Date.now()
          return (
            <span key={i} className={'window' + (stale ? ' stale' : '')}>
              <span>{w.name}</span>
              <span className="meter">
                <i style={{ width: w.usedPercent + '%' }} />
              </span>
              <strong>已用 {w.usedPercent}%</strong>
              {w.resetsAt && <span>{stale ? '已到重置时间，待更新' : stamp(w.resetsAt) + ' 重置'}</span>}
            </span>
          )
        })}
        {quota?.credits && <span>积分 {quota.credits}</span>}
      </button>
    </footer>
  )
}
