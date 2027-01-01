import './src/style.css'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createKoma, KomaBoard, type State } from './src/index.js'

const planner = createKoma({
  start: '2028-02-28',
  end: '2028-03-20',
  daily: 4,
  capacity: 5,
  reserveDays: 1,
  minutes: 20,
  subjects: [
    {
      id: 'line',
      title: '線の練習',
      total: 26,
      color: '#b45e38',
      steps: [
        [12, '直線と曲線を描く'],
        [14, '輪郭をとらえる'],
      ],
    },
    { id: 'color', title: '色づくり', total: 22, color: '#20817c', steps: [[22, '風景から3色を選ぶ']] },
    { id: 'sketch', title: 'スケッチ', total: 36, color: '#487ab0', steps: [[36, '目の前のものを1つ描く']] },
  ],
})
function Demo() {
  const [state, save] = useState<State>({ entries: [] })
  return (
    <KomaBoard
      title="春のスケッチ練習帳"
      today="2028-03-01"
      planner={planner}
      state={state}
      onChange={save}
      memoPlaceholder="何を描きましたか？"
    />
  )
}
createRoot(document.getElementById('root')!).render(<Demo />)
