import { useCallback, useRef, useState } from 'react'

export function useFitWidth(initial: boolean) {
  const [fitWidth, setFitWidthState] = useState(initial)
  const fitWidthRef = useRef(initial)
  const setFitWidth = useCallback((value: boolean) => {
    fitWidthRef.current = value
    setFitWidthState(value)
  }, [])
  const disableFitWidth = useCallback(() => setFitWidth(false), [setFitWidth])
  return { fitWidth, fitWidthRef, setFitWidth, disableFitWidth }
}
