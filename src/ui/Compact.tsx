import { useEffect, useState } from 'react'
import { ArrowUpRight, Star, X } from 'lucide-react'
import { Checkbox, relative } from './common'
import { dayKey, type Task } from '../core/model'

type Row = Pick<Task, 'id' | 'title' | 'due' | 'starred'>
type Snapshot = { total: number; tasks: Row[] }
export function Compact() {
  const [snapshot, update] = useState<Snapshot>({ total: 0, tasks: [] })
  const [error, setError] = useState(false)
  const invoke = window.dayleaf!.invoke
  async function refresh(item?: Row) {
    try {
      const next = await invoke(item ? 'complete' : 'snapshot', item ? { id: item.id, due: item.due } : {})
      update(next as Snapshot)
      setError(false)
    } catch {
      setError(true)
    }
  }
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 3000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="compact">
      <div className="compact-head">
        <img src="./leaf.svg" alt="" />
        待办 <small>{snapshot.total}</small>
        <div className="spacer" />
        <button className="icon" title="打开页间" onClick={() => void invoke('showMain', {})}>
          <ArrowUpRight />
        </button>
        <button className="icon" title="关闭小窗" onClick={() => void invoke('closeCompact', {})}>
          <X />
        </button>
      </div>
      {error ? (
        <p>读取失败，正在重试</p>
      ) : !snapshot.total ? (
        <p>没有待办，享受闲暇时光。</p>
      ) : (
        snapshot.tasks.map((t) => (
          <div className="compact-row" key={t.id}>
            <Checkbox checked={false} title={t.title} onChange={() => void refresh(t)} />
            <span title={t.title}>{t.title}</span>
            {t.starred && <Star />}
            {t.due && <small className={t.due < dayKey() ? 'danger' : ''}>{relative(t.due)}</small>}
          </div>
        ))
      )}
    </div>
  )
}
