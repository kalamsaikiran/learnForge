import { useEffect, useRef, useCallback } from 'react'

/**
 * Generic polling hook.
 * Calls `fn` every `interval` ms while `active` is true.
 * Stops automatically when component unmounts.
 */
export function usePolling(fn, interval = 3000, active = true) {
  const savedFn = useRef(fn)
  useEffect(() => { savedFn.current = fn }, [fn])

  useEffect(() => {
    if (!active) return
    const id = setInterval(() => savedFn.current(), interval)
    return () => clearInterval(id)
  }, [active, interval])
}

/**
 * Poll upload status until done/error.
 * Returns { status, progress, done, error }
 */
export function useUploadStatus(docId, fetchFn) {
  const done = useRef(false)

  const poll = useCallback(async () => {
    if (!docId || done.current) return
    try {
      const res = await fetchFn(docId)
      if (res.status === 'done' || res.status === 'error') {
        done.current = true
      }
      return res
    } catch {
      return null
    }
  }, [docId, fetchFn])

  return poll
}
