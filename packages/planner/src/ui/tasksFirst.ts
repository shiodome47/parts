import { useSyncExternalStore } from 'react'
import { safeLocalStore } from './storage'

/**
 * やること（期日目標）を、習慣（ルーチン目標）より上に出すか（見せ方だけ）。
 * 時間軸のすべての列と、プロジェクトの画面のすべてのカードで、1 つの設定を使う（どちらで切り替えても、両方が入れ替わる）。
 * この端末だけに覚えておく
 */
export const TASKS_FIRST_KEY = 'planner:tasksFirst'
/** 同じページの中で、切り替えたことを知らせる合図 */
const EVENT = 'planner:tasksFirst'

const read = () => safeLocalStore.get(TASKS_FIRST_KEY) === '1'

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  // 同じページの中（時間軸とプロジェクトの画面が両方あるとき）と、ほかのタブで切り替えたとき
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === TASKS_FIRST_KEY) onChange()
  }
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

/** やることを上に出しているかと、切り替え */
export function useTasksFirst(): [boolean, () => void] {
  const on = useSyncExternalStore(subscribe, read, () => false)
  const toggle = () => {
    if (read()) safeLocalStore.remove(TASKS_FIRST_KEY)
    else safeLocalStore.set(TASKS_FIRST_KEY, '1')
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT))
  }
  return [on, toggle]
}
