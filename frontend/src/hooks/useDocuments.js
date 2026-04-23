import { useState, useEffect, useCallback, useRef } from 'react'
import { getDocuments } from '../utils/api'

export function useDocuments() {
  const [docs,    setDocs]    = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState(null)

  const mountedRef  = useRef(true)
  const pollRef     = useRef(null)
  const fetchingRef = useRef(false)   // guard: prevent concurrent fetches

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    }
  }, [])

  const fetch = useCallback(async () => {
    if (fetchingRef.current) return   // already in-flight
    fetchingRef.current = true
    try {
      const data = await getDocuments()
      if (!mountedRef.current) return
      setDocs(data)
      setError(null)

      const hasProcessing = data.some(d => !['done', 'error'].includes(d.status))

      if (hasProcessing && !pollRef.current) {
        pollRef.current = setInterval(async () => {
          if (!mountedRef.current) return
          try {
            const fresh = await getDocuments()
            if (!mountedRef.current) return
            setDocs(fresh)
            const stillProcessing = fresh.some(d => !['done', 'error'].includes(d.status))
            if (!stillProcessing && pollRef.current) {
              clearInterval(pollRef.current)
              pollRef.current = null
            }
          } catch { /* ignore transient errors */ }
        }, 2500)
      } else if (!hasProcessing && pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    } catch (e) {
      if (mountedRef.current) setError(e.message)
    } finally {
      if (mountedRef.current) setLoading(false)
      fetchingRef.current = false
    }
  }, [])

  // Initial fetch
  useEffect(() => { fetch() }, [fetch])

  // Re-fetch whenever the browser tab / window regains focus
  // This makes navigating between sections always show fresh data
  useEffect(() => {
    const onFocus = () => {
      if (mountedRef.current) fetch()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [fetch])

  // Re-fetch on page visibility change (switching tabs, returning to app)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && mountedRef.current) {
        fetch()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [fetch])

  return { docs, loading, error, refetch: fetch }
}
