import { useState, useSyncExternalStore } from 'react'
import type { PlanState } from './plan.js'
import { jstDay } from './plan.js'

export interface LinkPanelProps {
  subject: string
  appName: string
  privateItems?: string
  synced?: boolean
  disabled?: boolean
  ask(message: string, label: string): boolean | Promise<boolean>
  notify(message: string): void
  api: {
    listenResults(fn: () => void): () => void
    getResultsState(): PlanState
    connectResults(code?: string): Promise<boolean>
    retryResults(): unknown
    detachResults(): Promise<unknown>
    resultsInvite(anotherDevice?: boolean): Promise<string>
  }
}

export function ResultsPanel({
  synced,
  disabled,
  api,
  subject,
  appName,
  privateItems = '練習の内訳やメモ、画像',
  ask,
  notify,
}: LinkPanelProps) {
  const { listenResults, getResultsState, connectResults, retryResults, detachResults, resultsInvite } = api
  const info = useSyncExternalStore(listenResults, getResultsState)
  const [code, edit] = useState(''),
    [fallback, manual] = useState('')
  const [pending, setPending] = useState(false)
  const locked = disabled || info.busy || pending
  async function perform(action: () => Promise<void>) {
    if (locked) return
    setPending(true)
    try {
      await action()
    } catch {
      notify('連携状態を確認してください')
    } finally {
      setPending(false)
    }
  }
  const copy = async (device = false) => {
    manual('')
    let text
    try {
      text = await resultsInvite(device)
      await navigator.clipboard.writeText(text)
      notify(device ? '送信端末用コードをコピーしました' : '連携URLをコピーしました')
    } catch {
      if (text) manual(text)
      else notify('連携状態を確認してください')
    }
  }
  const start = async (value = '') => {
    if (
      !(await ask(
        `過去の分を含む${subject}のコマ実績と、今日の目標・予定コマ数を送ります。記録の追加と取り消しも自動で反映します。`,
        '送信を始める',
      ))
    )
      return
    if (await connectResults(value)) {
      edit('')
      notify(value ? '送信端末に追加しました' : '親アプリ用のURLをコピーしてください')
    }
  }
  const stop = async () => {
    if (
      await ask(
        `このブラウザからの送信を停止します。${subject}の記録と送信済みの実績は残ります。`,
        `送信を停止`,
      )
    ) {
      manual('')
      await detachResults()
    }
  }
  return (
    <section className="resultLink" aria-label="まほうのランプ２">
      <h3>まほうのランプ２</h3>
      <div className="syncrow">
        <b>{subject}のコマ</b>
        <div>
          {info.active ? (
            <>
              <strong>{info.busy ? '送信中…' : info.at ? info.count + 'コマを送信済み' : '送信待ち'}</strong>
              {!!info.at && (
                <>
                  　
                  {new Date(info.at).toLocaleString('ja-JP', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </>
              )}
              <br />
              <span className="planStatus">
                {info.planError
                  ? '今日の予定は再送待ちです。'
                  : info.plan?.day !== jstDay()
                    ? '今日の予定を確認中…'
                    : info.plan.planned != null
                      ? '今日の予定 ' + info.plan.planned + 'コマを共有中'
                      : '計画期間外です。'}
              </span>
            </>
          ) : (
            <>実施日・専用IDと今日の目標・予定コマ数を共有します。{privateItems}は送りません。</>
          )}
        </div>
        <button disabled={locked} onClick={() => perform(() => (info.active ? copy() : start()))}>
          {info.active ? '連携URLをコピー' : subject + 'の実績を連携'}
        </button>
      </div>
      {info.error && <p role="status">{info.error}</p>}
      {info.active ? (
        <>
          <small>
            初回は親アプリで連携URLを開いてください。URLは実績と予定を読み書きできる合鍵です。自分だけで使ってください。
          </small>
          <details
            onToggle={(e) => {
              if (!e.currentTarget.open) manual('')
            }}
          >
            <summary>送信の管理</summary>
            <div className="resultActions">
              <button disabled={locked} onClick={() => retryResults()}>
                いま送信する
              </button>
              <button disabled={locked} onClick={() => perform(stop)}>
                送信を外す
              </button>
            </div>
            {info.paired && synced && (
              <>
                <p>
                  別の端末からも送るには、同じ{appName}
                  に同期した後、その端末の「送信端末に追加」に貼り付けてください。
                </p>
                <button disabled={locked} onClick={() => perform(() => copy(true))}>
                  送信端末用コードをコピー
                </button>
              </>
            )}
          </details>
          {fallback && (
            <textarea
              readOnly
              aria-label="連携用の文字列"
              value={fallback}
              onFocus={(e) => e.target.select()}
            />
          )}
        </>
      ) : (
        synced && (
          <details>
            <summary>送信端末に追加</summary>
            <p>最初の端末の「送信の管理」で発行したコードを使います。</p>
            <input
              type="password"
              autoComplete="off"
              aria-label="送信端末用コード"
              placeholder="送信端末用コード"
              value={code}
              onChange={(e) => edit(e.target.value)}
            />
            <button disabled={locked || !code.trim()} onClick={() => perform(() => start(code.trim()))}>
              この端末も追加
            </button>
          </details>
        )
      )}
    </section>
  )
}
