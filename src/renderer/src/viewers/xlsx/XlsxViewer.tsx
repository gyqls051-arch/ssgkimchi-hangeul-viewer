import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import type { ViewerProps } from '../types'
import { createLogger } from '../../lib/logger'
import { DocActionsContext, DocError, DocLoading, parseProblem, technicalDetail, type DocProblem } from '../../shell/DocStatus'
import DocBar from '../../shell/DocBar'
import Icon from '../../shell/Icon'
import './xlsx.css'

const log = createLogger('xlsx')

/** 시간 초과는 파일 손상과 원인이 다르므로 따로 안내한다. */
function timeoutProblem(detail: string): DocProblem {
  return {
    title: 'Excel 문서를 여는 시간이 너무 오래 걸렸습니다',
    cause: '시트나 셀이 많은 큰 문서일 수 있습니다. 앱이 멈추지 않도록 작업을 중단했습니다.',
    fix: '다시 시도하거나, 필요한 시트만 따로 저장한 파일을 열어 보세요.',
    detail
  }
}

const ROW_WINDOW = 100
const COLUMN_WINDOW = 32
const PARSE_TIMEOUT_MS = 15_000
const SHEET_TIMEOUT_MS = 10_000

interface CellView {
  text: string
  numeric: boolean
  truncated: boolean
}

interface RowView {
  number: number
  cells: CellView[]
}

interface SheetView {
  name: string
  totalRows: number
  totalColumns: number
  firstRow: number
  firstColumn: number
  rowStart: number
  columnStart: number
  columns: string[]
  rows: RowView[]
  truncatedCells: number
}

type WorkerResponse =
  | { type: 'ready'; generation: number; sheetNames: string[]; hiddenSheets: number }
  | ({ type: 'sheet'; generation: number; requestId: number } & SheetView)
  | { type: 'error'; generation: number; requestId?: number; message: string }

export default function XlsxViewer({ doc }: ViewerProps) {
  const { retry } = useContext(DocActionsContext)
  const workerRef = useRef<Worker | null>(null)
  const generationRef = useRef(0)
  const requestRef = useRef(0)
  const timeoutRef = useRef<number | undefined>(undefined)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [hiddenSheets, setHiddenSheets] = useState(0)
  const [active, setActive] = useState(0)
  const [sheet, setSheet] = useState<SheetView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [timedOut, setTimedOut] = useState(false)
  // 워커가 보낸 원문. 안내 문구에 섞지 않고 접힌 기술 정보에만 보인다.
  const [errorDetail, setErrorDetail] = useState('')

  const clearWorkerTimeout = useCallback(() => {
    if (timeoutRef.current !== undefined) window.clearTimeout(timeoutRef.current)
    timeoutRef.current = undefined
  }, [])

  const requestSheet = useCallback(
    (sheetIndex: number, rowStart: number, columnStart: number): void => {
      const worker = workerRef.current
      if (!worker) {
        setError('Excel 문서 처리 작업을 사용할 수 없습니다.')
        setLoading(false)
        return
      }
      const generation = generationRef.current
      const requestId = ++requestRef.current
      clearWorkerTimeout()
      setLoading(true)
      setError(null)
      setTimedOut(false)
      setErrorDetail('')
      worker.postMessage({
        type: 'sheet',
        generation,
        requestId,
        sheetIndex,
        rowStart,
        columnStart
      })
      timeoutRef.current = window.setTimeout(() => {
        if (generation !== generationRef.current || requestId !== requestRef.current) return
        worker.terminate()
        if (workerRef.current === worker) workerRef.current = null
        setTimedOut(true)
        setError('Excel 시트 표시 시간이 안전 한도를 초과해 작업을 멈췄습니다.')
        setLoading(false)
      }, SHEET_TIMEOUT_MS)
    },
    [clearWorkerTimeout]
  )

  useEffect(() => {
    const generation = ++generationRef.current
    requestRef.current = 0
    setSheetNames([])
    setHiddenSheets(0)
    setSheet(null)
    setActive(0)
    setError(null)
    setTimedOut(false)
    setErrorDetail('')
    setLoading(true)

    const worker = new Worker(new URL('./xlsx.worker.ts', import.meta.url), {
      type: 'module',
      name: 'xlsx-parser'
    })
    workerRef.current = worker

    worker.onmessage = (event: MessageEvent<WorkerResponse>): void => {
      const message = event.data
      if (message.generation !== generation || generation !== generationRef.current) return
      if (message.type === 'ready') {
        clearWorkerTimeout()
        setSheetNames(message.sheetNames)
        setHiddenSheets(message.hiddenSheets)
        if (message.sheetNames.length === 0) {
          setError('표시할 시트가 없습니다.')
          setLoading(false)
        } else {
          requestSheet(0, 0, 0)
        }
        return
      }
      if (message.type === 'error') {
        if (message.requestId !== undefined && message.requestId !== requestRef.current) return
        clearWorkerTimeout()
        log.error('XLSX worker 실패', message.message)
        setError('이 시트를 표시하지 못했습니다. 다른 시트를 고르거나 문서를 다시 열어 주세요.')
        setErrorDetail(technicalDetail(message.message))
        setLoading(false)
        return
      }
      if (message.requestId !== requestRef.current) return
      clearWorkerTimeout()
      setSheet(message)
      setLoading(false)
    }

    worker.onerror = (event): void => {
      if (generation !== generationRef.current) return
      clearWorkerTimeout()
      log.error('XLSX worker 오류', event.message)
      setError('Excel 문서 처리 작업이 중단되었습니다.')
      setLoading(false)
      worker.terminate()
      if (workerRef.current === worker) workerRef.current = null
    }

    const transferable = doc.bytes.slice(0)
    worker.postMessage({ type: 'parse', generation, bytes: transferable }, [transferable])
    timeoutRef.current = window.setTimeout(() => {
      if (generation !== generationRef.current) return
      worker.terminate()
      if (workerRef.current === worker) workerRef.current = null
      setTimedOut(true)
      setError('Excel 문서 분석 시간이 안전 한도를 초과했습니다.')
      setLoading(false)
    }, PARSE_TIMEOUT_MS)

    return () => {
      clearWorkerTimeout()
      worker.terminate()
      if (workerRef.current === worker) workerRef.current = null
    }
  }, [clearWorkerTimeout, doc, requestSheet])

  const selectSheet = useCallback(
    (index: number) => {
      if (index < 0 || index >= sheetNames.length || index === active) return
      setActive(index)
      setSheet(null)
      requestSheet(index, 0, 0)
    },
    [active, requestSheet, sheetNames.length]
  )

  const onTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
      if (sheetNames.length === 0) return
      let next = index
      if (event.key === 'ArrowRight') next = (index + 1) % sheetNames.length
      else if (event.key === 'ArrowLeft') next = (index - 1 + sheetNames.length) % sheetNames.length
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = sheetNames.length - 1
      else return

      event.preventDefault()
      if (next !== index) selectSheet(next)
      window.requestAnimationFrame(() => tabRefs.current[next]?.focus())
    },
    [selectSheet, sheetNames.length]
  )

  const moveRows = useCallback(
    (delta: number) => {
      if (!sheet) return
      requestSheet(active, sheet.rowStart + delta, sheet.columnStart)
    },
    [active, requestSheet, sheet]
  )

  const moveColumns = useCallback(
    (delta: number) => {
      if (!sheet) return
      requestSheet(active, sheet.rowStart, sheet.columnStart + delta)
    },
    [active, requestSheet, sheet]
  )

  const moves = sheet
    ? [
        {
          label: '이전 행',
          disabled: sheet.rowStart <= sheet.firstRow || loading,
          run: () => moveRows(-ROW_WINDOW)
        },
        {
          label: '다음 행',
          disabled: sheet.rowStart + sheet.rows.length >= sheet.firstRow + sheet.totalRows || loading,
          run: () => moveRows(ROW_WINDOW)
        },
        {
          label: '이전 열',
          disabled: sheet.columnStart <= sheet.firstColumn || loading,
          run: () => moveColumns(-COLUMN_WINDOW)
        },
        {
          label: '다음 열',
          disabled:
            sheet.columnStart + sheet.columns.length >= sheet.firstColumn + sheet.totalColumns ||
            loading,
          run: () => moveColumns(COLUMN_WINDOW)
        }
      ]
    : []

  return (
    <div className="xlsx">
      <DocBar name={doc.name} ext={doc.ext} format="Excel" toolsLabel="Excel 문서 보기 도구">
        {sheet && (
          <>
            <div
              className="xlsx-windowbar__status"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <span>
                행 {sheet.rows.length ? sheet.rows[0].number : 0}–
                {sheet.rows.at(-1)?.number ?? 0} / {sheet.totalRows.toLocaleString()}, 열{' '}
                {sheet.columns[0] ?? '-'}–{sheet.columns.at(-1) ?? '-'} /{' '}
                {sheet.totalColumns.toLocaleString()}
                {loading ? ' (불러오는 중)' : ''}
              </span>
              <span>값만 표시합니다. 병합과 열 너비는 원본과 다를 수 있습니다.</span>
              {hiddenSheets > 0 && <span>숨긴 시트 {hiddenSheets}개는 표시하지 않았습니다.</span>}
              {sheet.truncatedCells > 0 && (
                <span>긴 셀 {sheet.truncatedCells}개는 4,096자로 제한했습니다.</span>
              )}
            </div>
            <div className="docbar__group" role="group" aria-label="표시 범위 이동">
              {moves.map(({ label, disabled, run }) => (
                <button key={label} type="button" className="textbtn" disabled={disabled} onClick={run}>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </DocBar>
      {error && sheet && (
        <div
          className="xlsx-status xlsx-status--error xlsx-status--inline"
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
        >
          <Icon name="alert" />
          <span>{error}</span>
          {errorDetail && (
            <details className="doc-status__detail">
              <summary>기술 정보</summary>
              <pre>{errorDetail}</pre>
            </details>
          )}
          <button type="button" className="textbtn" onClick={retry}>
            문서 다시 열기
          </button>
        </div>
      )}

      <div
        id="xlsx-sheet-panel"
        className={`xlsx-host${sheet ? '' : ' xlsx-host--empty'}`}
        role="tabpanel"
        aria-labelledby={sheetNames.length > 0 ? `xlsx-sheet-tab-${active}` : undefined}
        aria-label={sheetNames.length === 0 ? 'Excel 문서' : undefined}
        aria-busy={loading}
        tabIndex={0}
      >
        {error && !sheet && (
          <DocError
            className="xlsx-status--error"
            problem={timedOut ? timeoutProblem(error) : parseProblem('Excel', errorDetail || error)}
          />
        )}
        {loading && !sheet && !error && (
          <DocLoading text="Excel 문서를 분석하는 중…" />
        )}
        {sheet && (
          <table className="xlsx-grid">
            <thead>
              <tr>
                <th className="xlsx-corner" aria-label="행 번호" />
                {sheet.columns.map((column) => (
                  <th key={column} className="xlsx-colhead" scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row) => (
                <tr key={row.number}>
                  <th className="xlsx-rowhead" scope="row">
                    {row.number}
                  </th>
                  {row.cells.map((cell, index) => (
                    <td
                      key={`${row.number}-${sheet.columns[index]}`}
                      className={cell.numeric ? 'xlsx-num' : undefined}
                      title={cell.truncated ? '긴 셀 내용이 안전 한도로 잘렸습니다.' : undefined}
                    >
                      {cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="xlsx-tabs" role="tablist" aria-label="Excel 시트">
        {sheetNames.map((name, index) => (
          <button
            key={`${name}-${index}`}
            id={`xlsx-sheet-tab-${index}`}
            ref={(element) => {
              tabRefs.current[index] = element
            }}
            type="button"
            role="tab"
            aria-controls="xlsx-sheet-panel"
            aria-selected={index === active}
            tabIndex={index === active ? 0 : -1}
            className={`xlsx-tab${index === active ? ' xlsx-tab--active' : ''}`}
            onClick={() => selectSheet(index)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
            title={name}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
