import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Layers, ChevronRight, BookOpen, HelpCircle, Network } from 'lucide-react'
import { getSessions, summarizeFull, generateQuestions, generateConceptLinks } from '../utils/api'
import { Card, CardHeader, CardBody, Btn, Spinner, EmptyState, Badge, SegmentedControl } from '../components/shared/UI'

const LENGTH_OPTS = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'detailed', label: 'Detailed' },
]

export default function SessionsPage() {
  const [sessions, setSessions]   = useState([])
  const [loading,  setLoading]    = useState(true)
  const [selSess,  setSelSess]    = useState(null)
  const [summary,  setSummary]    = useState(null)
  const [sumLoading, setSumLoad]  = useState(false)
  const [length,   setLength]     = useState('medium')
  const navigate = useNavigate()

  const fetchSessions = useCallback(async () => {
    try {
      const data = await getSessions()
      setSessions(data)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchSessions() }, [fetchSessions])

  const loadSessionSummary = useCallback(async (sid) => {
    setSumLoad(true)
    setSummary(null)
    try {
      const res = await summarizeFull(null, sid, length)
      setSummary(res)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setSumLoad(false)
    }
  }, [length])

  useEffect(() => {
    if (selSess) loadSessionSummary(selSess)
  }, [selSess, length])

  const parseDocIds = (raw) => {
    try { return JSON.parse(raw) } catch { return [] }
  }

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
      <Spinner size={24} />
    </div>
  )

  return (
    <div>
      <div style={{ fontFamily: 'Syne', fontSize: 13, color: 'var(--text3)', marginBottom: '1rem' }}>
        Sessions group multiple uploaded documents together for cross-document analysis.
      </div>

      {sessions.length === 0 && (
        <EmptyState
          icon="📁"
          title="No sessions yet"
          subtitle="Upload documents to automatically create a session"
          action={<Btn variant="primary" onClick={() => navigate('/upload')}>Upload Files</Btn>}
        />
      )}

      <div style={{ display: 'grid', gridTemplateColumns: selSess ? '1fr 1.5fr' : '1fr', gap: '1rem' }}>
        {/* Sessions list */}
        <div>
          {sessions.map(sess => {
            const docIds = parseDocIds(sess.doc_ids)
            const isSelected = selSess === sess.id
            return (
              <div
                key={sess.id}
                onClick={() => setSelSess(isSelected ? null : sess.id)}
                style={{
                  border: `0.5px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
                  borderRadius: 10, padding: '0.875rem 1rem',
                  background: isSelected ? 'var(--accent-light)' : '#fff',
                  cursor: 'pointer', marginBottom: 8,
                  transition: 'all 0.13s',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: 9,
                    background: isSelected ? 'var(--accent)' : 'var(--bg2)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    flexShrink: 0,
                  }}>
                    <Layers size={16} color={isSelected ? 'white' : 'var(--text3)'} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontFamily: 'Syne', fontSize: 13, fontWeight: 600,
                      color: isSelected ? 'var(--accent-dark)' : 'var(--text)',
                    }}>
                      {sess.name || `Session ${sess.id.slice(0, 8)}`}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>
                      {docIds.length} document{docIds.length !== 1 ? 's' : ''} ·{' '}
                      {new Date(sess.created_at).toLocaleDateString()}
                    </div>
                  </div>
                  <ChevronRight size={14} color="var(--text3)" />
                </div>
              </div>
            )
          })}
        </div>

        {/* Session detail */}
        {selSess && (
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: '0.875rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontFamily: 'Syne', fontSize: 13, fontWeight: 600, flex: 1 }}>
                Cross-document summary
              </span>
              <SegmentedControl options={LENGTH_OPTS} value={length} onChange={setLength} />
            </div>

            {sumLoading && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', color: 'var(--text3)', fontSize: 13, padding: '2rem', justifyContent: 'center' }}>
                <Spinner size={20} /> Generating combined summary…
              </div>
            )}

            {!sumLoading && summary && (
              <>
                <Card style={{ marginBottom: '1rem' }}>
                  <CardHeader title="Overall summary" subtitle="Combined from all session documents" />
                  <CardBody>
                    <p style={{ fontSize: 13, lineHeight: 1.9, margin: 0, whiteSpace: 'pre-wrap' }}>
                      {summary.content}
                    </p>
                  </CardBody>
                </Card>

                {summary.per_doc && summary.per_doc.length > 0 && (
                  <Card style={{ marginBottom: '1rem' }}>
                    <CardHeader title="Per-document summaries" />
                    <CardBody style={{ padding: 0 }}>
                      {summary.per_doc.map((doc, i) => (
                        <div key={doc.id} style={{
                          padding: '0.875rem 1.125rem',
                          borderBottom: i < summary.per_doc.length - 1 ? '0.5px solid var(--border)' : 'none',
                        }}>
                          <div style={{
                            fontFamily: 'Syne', fontSize: 12, fontWeight: 600,
                            color: 'var(--accent-dark)', marginBottom: 5,
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          }}>
                            {doc.name}
                          </div>
                          <p style={{ fontSize: 12, lineHeight: 1.8, margin: 0, color: 'var(--text2)' }}>
                            {doc.summary}
                          </p>
                        </div>
                      ))}
                    </CardBody>
                  </Card>
                )}

                {/* Quick actions */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {[
                    { label: 'Questions', icon: HelpCircle, path: '/questions', color: 'var(--purple-light)', border: 'var(--purple)', text: 'var(--purple-dark)' },
                    { label: 'Summaries', icon: BookOpen,   path: '/summary',   color: 'var(--accent-light)', border: 'var(--accent)', text: 'var(--accent-dark)' },
                    { label: 'Concepts',  icon: Network,    path: '/concepts',  color: 'var(--amber-light)',  border: 'var(--amber)',  text: 'var(--amber-dark)' },
                  ].map(({ label, icon: Icon, path, color, border, text }) => (
                    <button
                      key={label}
                      onClick={() => navigate(path)}
                      style={{
                        padding: '0.875rem', borderRadius: 10,
                        border: `0.5px solid ${border}`,
                        background: color, color: text,
                        cursor: 'pointer', fontFamily: 'Syne', fontSize: 12, fontWeight: 600,
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                        transition: 'all 0.13s',
                      }}
                    >
                      <Icon size={16} />
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
