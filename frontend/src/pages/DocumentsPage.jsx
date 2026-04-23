import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Trash2, RefreshCw, BookOpen, HelpCircle, CreditCard, GitBranch, Network, AlertCircle } from 'lucide-react'
import { getDocuments, deleteDocument } from '../utils/api'
import { Badge, Btn, EmptyState, ProgressBar, StatCard, Spinner } from '../components/shared/UI'

const STATUS_COLOR = {
  done:'green', pending:'gray', extracting:'amber', chunking:'amber',
  summarizing:'amber', generating_questions:'amber', generating_flashcards:'amber',
  generating_mindmap:'amber', building_concept_graph:'amber', error:'red',
}
const STATUS_LABEL = {
  done:'Ready', pending:'Queued', extracting:'Extracting', chunking:'Chunking',
  summarizing:'Summarizing', generating_questions:'Questions', generating_flashcards:'Flashcards',
  generating_mindmap:'Mindmap', building_concept_graph:'Concepts', error:'Error',
}
const STATUS_PROG = {
  pending:5, extracting:15, chunking:30, summarizing:50,
  generating_questions:65, generating_flashcards:75,
  generating_mindmap:85, building_concept_graph:93, done:100,
}
const TYPE_ICON = { pdf:'📄', docx:'📝', doc:'📝', pptx:'📊', ppt:'📊', txt:'📃', md:'📃', video:'🎬' }
const TYPE_BG   = { pdf:'#FCEBEB', docx:'#E6F1FB', doc:'#E6F1FB', pptx:'#FAEEDA', ppt:'#FAEEDA', txt:'#EAF3DE', md:'#EAF3DE', video:'#EEEDFE' }

const FEATURES = [
  { label:'Summary',    icon:BookOpen,   path:'summary' },
  { label:'Questions',  icon:HelpCircle, path:'questions' },
  { label:'Flashcards', icon:CreditCard, path:'flashcards' },
  { label:'Mindmap',    icon:GitBranch,  path:'mindmap' },
  { label:'Concepts',   icon:Network,    path:'concepts' },
]

export default function DocumentsPage() {
  const [docs,     setDocs]     = useState([])
  const [loading,  setLoading]  = useState(true)
  const [deleting, setDeleting] = useState(null)
  const navigate  = useNavigate()
  const pollRef   = useRef(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const fetchDocs = useCallback(async () => {
    try {
      const data = await getDocuments()
      if (mountedRef.current) {
        setDocs(data)
        setLoading(false)
      }
    } catch (e) {
      if (mountedRef.current) {
        setLoading(false)
        toast.error('Failed to load documents')
      }
    }
  }, [])

  // Initial load
  useEffect(() => { fetchDocs() }, [fetchDocs])

  // Re-fetch whenever user navigates back to this page (tab focus / visibility)
  useEffect(() => {
    const onFocus   = () => { if (mountedRef.current) fetchDocs() }
    const onVisible = () => { if (document.visibilityState === 'visible' && mountedRef.current) fetchDocs() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchDocs])

  // Auto-poll every 2.5s while any doc is still processing
  useEffect(() => {
    const hasProcessing = docs.some(d => !['done', 'error'].includes(d.status))

    if (hasProcessing) {
      if (!pollRef.current) {
        pollRef.current = setInterval(() => {
          if (mountedRef.current) fetchDocs()
        }, 2500)
      }
    } else {
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    }

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    }
  }, [docs, fetchDocs])

  const handleDelete = async (doc) => {
    if (!confirm(`Delete "${doc.original_name}"?`)) return
    setDeleting(doc.id)
    try {
      await deleteDocument(doc.id)
      toast.success('Deleted')
      setDocs(prev => prev.filter(d => d.id !== doc.id))
    } catch (e) {
      toast.error(e.message)
    } finally {
      setDeleting(null)
    }
  }

  const done  = docs.filter(d => d.status === 'done')
  const processing = docs.filter(d => !['done','error','pending'].includes(d.status))
  const totalPages = docs.reduce((a, d) => a + (d.page_count || 0), 0)

  if (loading) return (
    <div style={{ display:'flex', justifyContent:'center', alignItems:'center', padding:'4rem', gap:12 }}>
      <Spinner size={22} />
      <span style={{ color:'var(--text3)', fontSize:13 }}>Loading documents…</span>
    </div>
  )

  return (
    <div>
      {/* Stats row */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:10, marginBottom:'1.25rem' }}>
        <StatCard label="Total"      value={docs.length} />
        <StatCard label="Ready"      value={done.length}       color="var(--accent)" />
        <StatCard label="Processing" value={processing.length} color="var(--amber)" />
        <StatCard label="Pages"      value={totalPages} />
      </div>

      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'0.875rem' }}>
        <div style={{ fontFamily:'Syne', fontSize:13, fontWeight:600 }}>
          {docs.length} document{docs.length !== 1 ? 's' : ''}
          {processing.length > 0 && (
            <span style={{ fontSize:11, color:'var(--amber)', marginLeft:8 }}>
              · {processing.length} processing
            </span>
          )}
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <Btn size="sm" onClick={fetchDocs}><RefreshCw size={11} /> Refresh</Btn>
          <Btn size="sm" variant="primary" onClick={() => navigate('/upload')}>+ Upload</Btn>
        </div>
      </div>

      {docs.length === 0 && (
        <EmptyState
          icon="📂" title="No documents yet"
          subtitle="Upload your first document to get started"
          action={<Btn variant="primary" onClick={() => navigate('/upload')}>Upload Document</Btn>}
        />
      )}

      {docs.map(doc => {
        const isProcessing = !['done','error','pending'].includes(doc.status)
        const isDone  = doc.status === 'done'
        const isError = doc.status === 'error'
        const prog    = STATUS_PROG[doc.status] ?? 5

        return (
          <div key={doc.id} style={{
            border: `0.5px solid ${isDone ? 'var(--border)' : isError ? '#F7C1C1' : 'var(--border)'}`,
            borderRadius: 12, background: '#fff', marginBottom: 10, overflow: 'hidden',
            animation: 'fadeUp 0.25s ease',
          }}>
            <div style={{ padding:'0.875rem 1.125rem' }}>

              {/* Doc header */}
              <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom: (isProcessing || isError) ? 10 : isDone ? 10 : 0 }}>
                <div style={{
                  width:38, height:38, borderRadius:9, flexShrink:0,
                  background: TYPE_BG[doc.file_type] || 'var(--bg3)',
                  display:'flex', alignItems:'center', justifyContent:'center', fontSize:18,
                }}>
                  {TYPE_ICON[doc.file_type] || '📎'}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{
                    fontFamily:'Syne', fontSize:13, fontWeight:600,
                    overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
                  }}>
                    {doc.original_name}
                  </div>
                  <div style={{ fontSize:11, color:'var(--text3)' }}>
                    {doc.file_type?.toUpperCase()}
                    {doc.file_size ? ` · ${(doc.file_size/1024/1024).toFixed(1)} MB` : ''}
                    {doc.page_count ? ` · ${doc.page_count} pages` : ''}
                    {doc.word_count ? ` · ${(doc.word_count/1000).toFixed(1)}k words` : ''}
                  </div>
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
                  {isProcessing && <Spinner size={13} />}
                  <Badge color={STATUS_COLOR[doc.status] || 'gray'}>
                    {STATUS_LABEL[doc.status] || doc.status}
                  </Badge>
                  <button onClick={() => handleDelete(doc)} disabled={!!deleting}
                    style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text3)', padding:4, borderRadius:6 }}>
                    {deleting===doc.id ? <Spinner size={13} /> : <Trash2 size={13} />}
                  </button>
                </div>
              </div>

              {/* Processing progress bar */}
              {isProcessing && (
                <div style={{ marginBottom:10 }}>
                  <ProgressBar value={prog} />
                  <div style={{ fontSize:10, color:'var(--text3)', marginTop:3 }}>
                    {STATUS_LABEL[doc.status]}… {prog}%
                  </div>
                </div>
              )}

              {/* Error message */}
              {isError && (
                <div style={{
                  display:'flex', alignItems:'center', gap:8, marginBottom:8,
                  padding:'6px 10px', borderRadius:8, background:'#FCEBEB',
                  border:'0.5px solid #F7C1C1', fontSize:11, color:'#A32D2D',
                }}>
                  <AlertCircle size={13} />
                  {doc.error_message || 'Processing failed. Try re-uploading.'}
                </div>
              )}

              {/* Pending indicator */}
              {doc.status === 'pending' && (
                <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8, display:'flex', alignItems:'center', gap:6 }}>
                  <Spinner size={11} /> Queued for processing…
                </div>
              )}

              {/* Feature nav buttons (only when done) */}
              {isDone && (
                <div style={{ display:'grid', gridTemplateColumns:'repeat(5,1fr)', gap:5 }}>
                  {FEATURES.map(({ label, icon:Icon, path }) => (
                    <button key={label}
                      onClick={() => path === 'concepts' ? navigate('/concepts') : navigate(`/${path}/${doc.id}`)}
                      style={{
                        padding:'6px 0', borderRadius:7, fontSize:10, fontFamily:'Syne', fontWeight:500,
                        border:'0.5px solid var(--border)', background:'var(--bg2)',
                        cursor:'pointer', color:'var(--text2)',
                        display:'flex', flexDirection:'column', alignItems:'center', gap:4,
                        transition:'all 0.13s',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.background='var(--accent-light)'
                        e.currentTarget.style.borderColor='var(--accent)'
                        e.currentTarget.style.color='var(--accent-dark)'
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.background='var(--bg2)'
                        e.currentTarget.style.borderColor='var(--border)'
                        e.currentTarget.style.color='var(--text2)'
                      }}
                    >
                      <Icon size={12} />
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
