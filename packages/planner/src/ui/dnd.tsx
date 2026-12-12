import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DraggableSyntheticListeners,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, type SortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useDragSensors } from 'linkshelf'
import { createContext, useContext, type CSSProperties, type ReactNode } from 'react'

/** ほかの欄からドラッグしてきた行が、入る位置（その行のすぐ上か、すぐ下か） */
export interface DropHint {
  id: string
  after: boolean
}

/** 入る位置（時間軸で、ほかの欄の行に重ねているとき。行は動かないので、線で見せる） */
export const DropHintContext = createContext<DropHint | null>(null)

/**
 * ドラッグでの並べ替え。
 * - マウス: 5px 動かすとドラッグ（ただのクリックはそのまま押せる）
 * - スマホ: 長押し（0.25 秒）でドラッグ（ふつうに指を動かせばスクロール）
 * - キーボード: 行にフォーカスしてスペース → 矢印 → スペース
 */
export function SortableList({
  ids,
  strategy,
  onMove,
  onDragging,
  children,
}: {
  ids: string[]
  strategy: SortingStrategy
  /** overId は、落とした先の行（並べ替え）か、行のほかに置いた落とし先（useDroppable）の id */
  onMove: (activeId: string, overId: string) => void
  /** ドラッグを始めた・終えた（ドラッグの間だけ出す落とし先のため） */
  onDragging?: (dragging: boolean) => void
  children: ReactNode
}) {
  const sensors = useLampSensors()
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    onDragging?.(false)
    if (over && active.id !== over.id) onMove(String(active.id), String(over.id))
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => onDragging?.(true)}
      onDragCancel={() => onDragging?.(false)}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={ids} strategy={strategy}>
        {children}
      </SortableContext>
    </DndContext>
  )
}

/** 並べ替えられる行に付けるもの（ref・見た目の動き・ドラッグの合図） */
export function useSortableRow(id: string, disabled: boolean | { draggable: boolean; droppable: boolean } = false, data?: Record<string, unknown>) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled, ...(data ? { data } : {}) })
  const hint = useContext(DropHintContext)
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    ...(isDragging ? { position: 'relative', zIndex: 5 } : {}),
  }
  return {
    ref: setNodeRef,
    activatorRef: setActivatorNodeRef,
    style,
    isDragging,
    /** ほかの欄から来た行が入る位置の線（行の className に足す） */
    hintClass: hint?.id === id ? (hint.after ? ' pl-drop-after' : ' pl-drop-before') : '',
    // 行そのものをつかめるように（li の役割は list item のままにする）。
    // 並べ替えを止めているときも、行の中のチェックなどは押せるので aria-disabled は付けない
    handleProps: { ...attributes, ...rowListeners(listeners), role: undefined, 'aria-disabled': undefined },
  }
}

/** 入力欄（名前の書き換え・くり返しの選択など）の中か */
function inField(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
}

/**
 * 行に付けるドラッグの合図を、次のときだけ通す。
 * - キーボード（スペース・Enter で持ち上げる）は、行そのものにフォーカスがあるときだけ。
 *   行の中のボタン（チェック・…）や、名前を書き換える欄、… のメニュー（行の外に出すが、React では行の中）で
 *   スペース・Enter を押したときに、行を持ち上げてしまわないように（持ち上げたままになると、マウスでも動かせなくなる）
 * - マウス・指は、入力欄の中から始めたときは通さない（文字を選ぶ・カーソルを動かすため）
 */
function rowListeners(listeners: DraggableSyntheticListeners): Record<string, (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => void> {
  if (!listeners) return {}
  return Object.fromEntries(
    Object.entries(listeners).map(([name, fn]) => [
      name,
      name === 'onKeyDown'
        ? (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
            if (e.target === e.currentTarget) fn(e)
          }
        : (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
            if (!inField(e.target)) fn(e)
          },
    ]),
  )
}

/**
 * まほうのランプのドラッグの合図。マウス 5px・長押し 0.25 秒は linkshelf の棚と同じ（useDragSensors）。
 * それに、キーボード（スペース → 矢印 → スペース）を足す
 */
export function useLampSensors(coordinateGetter: KeyboardCoordinateGetter = sortableKeyboardCoordinates) {
  return useSensors(...useDragSensors(), useSensor(KeyboardSensor, { coordinateGetter }))
}
