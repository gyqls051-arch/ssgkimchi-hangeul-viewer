import { Component, type ErrorInfo, type ReactNode } from 'react'
import { createLogger } from '../lib/logger'
import { DocError, parseProblem } from './DocStatus'

const log = createLogger('viewer')

interface Props {
  children: ReactNode
}
interface State {
  error: Error | null
}

/**
 * 뷰어 렌더 중 발생한 예외를 잡아 앱 전체가 죽지 않게 한다.
 * (손상된 문서·파서 버그 등) — 디버깅 게이트 요건.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    log.error('뷰어 렌더 실패:', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error) {
      return <DocError problem={parseProblem('이', this.state.error)} />
    }
    return this.props.children
  }
}
