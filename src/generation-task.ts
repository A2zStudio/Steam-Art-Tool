import { useEffect, useRef, useState } from 'react'

export function checkCanceled(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('任务已取消。')
}

export function useGenerationTask() {
  const current = useRef<AbortController | undefined>(undefined)
  const [active, setActive] = useState(false)
  const [canceling, setCanceling] = useState(false)
  useEffect(() => () => current.current?.abort(), [])
  return {
    canceling, active,
    cancel() { if (current.current) { setCanceling(true); current.current.abort() } },
    async run<T>(action: (signal: AbortSignal, progress: (value: number) => void) => Promise<T>, progress: (value: number) => void): Promise<T> {
      if (current.current) throw new Error('已有任务正在执行。')
      const controller = new AbortController()
      current.current = controller; setActive(true); setCanceling(false)
      try {
        const result = await action(controller.signal, value => { checkCanceled(controller.signal); progress(value) })
        checkCanceled(controller.signal)
        return result
      } catch (error) { checkCanceled(controller.signal); throw error }
      finally { current.current = undefined; setActive(false); setCanceling(false) }
    },
  }
}
