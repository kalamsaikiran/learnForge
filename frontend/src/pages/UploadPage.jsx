import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Upload, X, CheckCircle, AlertCircle, FileText, Film, File } from 'lucide-react'
import { uploadFiles, getUploadStatus } from '../utils/api'
import { Card, CardBody, Btn, ProgressBar, Spinner } from '../components/shared/UI'

const ACCEPT  = '.pdf,.docx,.doc,.txt,.md,.pptx,.ppt,.mp4,.mkv,.avi,.mov,.webm'
const MAX_MB  = 200

const EXT_ICON = { pdf:'📄', docx:'📝', doc:'📝', pptx:'📊', ppt:'📊', txt:'📃', md:'📃', mp4:'🎬', mkv:'🎬', avi:'🎬', mov:'🎬', webm:'🎬' }
const EXT_BG   = { pdf:'#FCEBEB', docx:'#E6F1FB', doc:'#E6F1FB', pptx:'#FAEEDA', ppt:'#FAEEDA', txt:'#EAF3DE', md:'#EAF3DE', mp4:'#EEEDFE', mkv:'#EEEDFE', avi:'#EEEDFE', mov:'#EEEDFE', webm:'#EEEDFE' }

const STATUS_LABEL = {
  pending:'Queued', extracting:'Extracting text', chunking:'Chunking pages',
  summarizing:'Summarizing content', generating_questions:'Generating questions',
  generating_flashcards:'Creating flashcards', generating_mindmap:'Building mindmap',
  building_concept_graph:'Concept graph', done:'Complete ✓', error:'Failed',
}
const STATUS_PROG = {
  pending:5, extracting:15, chunking:30, summarizing:50,
  generating_questions:65, generating_flashcards:75,
  generating_mindmap:85, building_concept_graph:93, done:100,
}

function ext(name) { return (name || '').split('.').pop().toLowerCase() }

export default function UploadPage() {
  const [files,      setFiles]      = useState([])
  const [dragging,   setDragging]   = useState(false)
  const [uploading,  setUploading]  = useState(false)
  const [uploadPct,  setUploadPct]  = useState(0)
  const [docStatus,  setDocStatus]  = useState({})   // { docId: statusObj }
  const [submitted,  setSubmitted]  = useState(false)
  const [error,      setError]      = useState('')
  const fileRef   = useRef()
  const pollsRef  = useRef({})     // { docId: intervalId }
  const mountedRef= useRef(true)
  const navigate  = useNavigate()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      Object.values(pollsRef.current).forEach(clearInterval)
    }
  }, [])

  // ── File management ────────────────────────────────────────────────
  const addFiles = useCallback((newFiles) => {
    const list = Array.from(newFiles)
    const tooBig = list.filter(f => f.size > MAX_MB * 1024 * 1024)
    if (tooBig.length) {
      toast.error(`${tooBig.map(f => f.name).join(', ')} exceeds ${MAX_MB} MB limit`)
      return
    }
    setFiles(prev => {
      const existing = new Set(prev.map(f => f.name))
      return [...prev, ...list.filter(f => !existing.has(f.name))]
    })
    setSubmitted(false)
    setError('')
  }, [])

  const removeFile = (name) => setFiles(prev => prev.filter(f => f.name !== name))

  // ── Poll a single doc until done/error ───────────────────────────
  const pollDoc = useCallback((docId, originalName) => {
    if (pollsRef.current[docId]) return
    pollsRef.current[docId] = setInterval(async () => {
      if (!mountedRef.current) return
      try {
        const res = await getUploadStatus(docId)
        if (!mountedRef.current) return
        setDocStatus(prev => ({
          ...prev,
          [docId]: { ...res, original_name: res.original_name || originalName },
        }))
        if (res.status === 'done' || res.status === 'error') {
          clearInterval(pollsRef.current[docId])
          delete pollsRef.current[docId]
        }
      } catch {
        // transient error — keep polling
      }
    }, 2500)
  }, [])

  // ── Upload handler ────────────────────────────────────────────────
  const doUpload = async () => {
    if (!files.length || uploading) return
    setUploading(true)
    setUploadPct(0)
    setDocStatus({})
    setError('')

    const fd = new FormData()
    files.forEach(f => fd.append('files', f))

    try {
      const res = await uploadFiles(fd, (e) => {
        if (e.total) setUploadPct(Math.round((e.loaded / e.total) * 100))
      })

      setSubmitted(true)
      setUploadPct(100)
      toast.success(`${res.count} file${res.count > 1 ? 's' : ''} uploaded! Processing started.`)

      // Initialise status map and start polling each doc
      const init = {}
      ;(res.document_ids || []).forEach((id, i) => {
        const name = files[i]?.name || `Document ${id}`
        init[id] = { id, status: 'pending', progress: 5, original_name: name }
        pollDoc(id, name)
      })
      setDocStatus(init)

    } catch (e) {
      const msg = e.message || 'Upload failed'
      setError(msg)
      toast.error(msg)
    } finally {
      setUploading(false)
    }
  }

  const allDone  = Object.keys(docStatus).length > 0 &&
                   Object.values(docStatus).every(d => d.status === 'done' || d.status === 'error')
  const anyError = Object.values(docStatus).some(d => d.status === 'error')

  return (
    <div style={{ maxWidth: 620, margin: '0 auto' }}>

      {/* Drop zone */}
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files) }}
        onClick={() => !uploading && fileRef.current?.click()}
        style={{
          border: `1.5px dashed ${dragging ? '#1D9E75' : 'rgba(0,0,0,0.13)'}`,
          borderRadius: 14, padding: '2rem', textAlign: 'center',
          cursor: uploading ? 'default' : 'pointer',
          background: dragging ? '#E1F5EE' : '#F1EFE9',
          transition: 'all 0.18s', marginBottom: '1rem',
        }}
      >
        <input ref={fileRef} type="file" accept={ACCEPT} multiple
          style={{ display: 'none' }} onChange={e => addFiles(e.target.files)} />
        <div style={{
          width: 48, height: 48, background: '#E1F5EE', borderRadius: 12,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 0.75rem',
        }}>
          <Upload size={22} color="#1D9E75" />
        </div>
        <div style={{ fontFamily: 'Syne, sans-serif', fontSize: 15, fontWeight: 700, marginBottom: 4, color: '#18180F' }}>
          {files.length > 0 ? `${files.length} file${files.length > 1 ? 's' : ''} selected` : 'Drop files here'}
        </div>
        <div style={{ fontSize: 12, color: '#55554E' }}>
          PDF · DOCX · PPTX · TXT · MP4/MKV — max {MAX_MB} MB each
        </div>
      </div>

      {/* File list */}
      {files.length > 0 && !submitted && (
        <Card style={{ marginBottom: '0.875rem' }}>
          <CardBody style={{ padding: '0.625rem' }}>
            {files.map(f => {
              const e = ext(f.name)
              return (
                <div key={f.name} style={{
                  display: 'flex', alignItems: 'center', gap: 9,
                  padding: '6px 8px', borderRadius: 8,
                  border: '0.5px solid rgba(0,0,0,0.07)',
                  background: '#fff', marginBottom: 5,
                }}>
                  <div style={{
                    width: 30, height: 30, borderRadius: 7, flexShrink: 0,
                    background: EXT_BG[e] || '#F1EFE8',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14,
                  }}>
                    {EXT_ICON[e] || '📎'}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontFamily: 'Syne, sans-serif', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.name}
                    </div>
                    <div style={{ fontSize: 10, color: '#99998F' }}>
                      {(f.size / 1024 / 1024).toFixed(2)} MB
                    </div>
                  </div>
                  {!uploading && (
                    <button onClick={() => removeFile(f.name)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#99998F', padding: 4 }}>
                      <X size={13} />
                    </button>
                  )}
                </div>
              )
            })}
          </CardBody>
        </Card>
      )}

      {/* Error */}
      {error && (
        <div style={{
          padding: '10px 14px', borderRadius: 9, marginBottom: '0.875rem',
          background: '#FCEBEB', border: '0.5px solid #E24B4A',
          display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: '#A32D2D',
        }}>
          <AlertCircle size={15} />
          {error}
        </div>
      )}

      {/* Upload button */}
      {files.length > 0 && !submitted && (
        <div style={{ display: 'flex', gap: 8, marginBottom: '0.875rem' }}>
          <button
            onClick={doUpload}
            disabled={uploading}
            style={{
              flex: 1, padding: '10px 20px', borderRadius: 9,
              background: uploading ? '#9FE1CB' : '#1D9E75',
              border: '0.5px solid #085041', color: '#fff',
              fontFamily: 'Syne, sans-serif', fontSize: 13, fontWeight: 600,
              cursor: uploading ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              transition: 'background 0.15s',
            }}
          >
            {uploading ? <><Spinner size={15} /> Uploading… {uploadPct}%</> : `Upload ${files.length} File${files.length > 1 ? 's' : ''}`}
          </button>
          {!uploading && (
            <Btn onClick={() => { setFiles([]); setError('') }}>Clear</Btn>
          )}
        </div>
      )}

      {/* File transfer progress */}
      {uploading && (
        <Card style={{ marginBottom: '0.875rem' }}>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 12, fontFamily: 'Syne, sans-serif' }}>
              <span>Uploading files…</span>
              <span style={{ color: '#55554E' }}>{uploadPct}%</span>
            </div>
            <ProgressBar value={uploadPct} />
          </CardBody>
        </Card>
      )}

      {/* Per-document processing status */}
      {Object.keys(docStatus).length > 0 && (
        <div style={{ marginBottom: '1rem' }}>
          <div style={{ fontFamily: 'Syne, sans-serif', fontSize: 13, fontWeight: 600, marginBottom: 8, color: '#18180F' }}>
            Processing status
          </div>

          {Object.values(docStatus).map(doc => {
            const isDone  = doc.status === 'done'
            const isError = doc.status === 'error'
            const prog    = STATUS_PROG[doc.status] ?? 5
            const label   = STATUS_LABEL[doc.status] || 'Processing…'

            return (
              <div key={doc.id} style={{
                border: `0.5px solid ${isDone ? '#1D9E75' : isError ? '#E24B4A' : 'rgba(0,0,0,0.07)'}`,
                borderRadius: 10, padding: '0.875rem', marginBottom: 8,
                background: isDone ? '#E1F5EE' : isError ? '#FCEBEB' : '#fff',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: isDone || isError ? 0 : 8 }}>
                  <div style={{ flexShrink: 0 }}>
                    {isDone  ? <CheckCircle size={18} color="#1D9E75" /> :
                     isError ? <AlertCircle size={18} color="#E24B4A" /> :
                               <Spinner size={16} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontFamily: 'Syne, sans-serif', fontSize: 12, fontWeight: 600,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      color: isDone ? '#085041' : isError ? '#A32D2D' : '#18180F',
                    }}>
                      {doc.original_name || `Document ${doc.id}`}
                    </div>
                    <div style={{ fontSize: 11, color: isError ? '#A32D2D' : isDone ? '#085041' : '#55554E', marginTop: 1 }}>
                      {isError ? (doc.error_message || 'Processing failed') : label}
                      {isDone && doc.page_count ? ` · ${doc.page_count} pages` : ''}
                    </div>
                  </div>
                  {!isDone && !isError && (
                    <span style={{ fontSize: 11, fontFamily: 'Syne, sans-serif', fontWeight: 600, color: '#55554E', flexShrink: 0 }}>
                      {prog}%
                    </span>
                  )}
                </div>

                {!isDone && !isError && (
                  <ProgressBar value={prog} />
                )}
              </div>
            )
          })}

          {/* Navigate when done */}
          {allDone && (
            <div style={{ display: 'flex', gap: 8, marginTop: '0.5rem' }}>
              <Btn variant="primary" onClick={() => navigate('/documents')} style={{ flex: 1 }}>
                View Documents →
              </Btn>
              <Btn onClick={() => { setFiles([]); setSubmitted(false); setDocStatus({}) }}>
                Upload More
              </Btn>
            </div>
          )}
        </div>
      )}

      {/* Info panel */}
      {!submitted && (
        <Card>
          <CardBody>
            <div style={{ fontFamily: 'Syne, sans-serif', fontSize: 13, fontWeight: 600, marginBottom: 10, color: '#18180F' }}>
              What happens after upload
            </div>
            {[
              ['Instant',   'File saved immediately — appears in Documents right away'],
              ['Extract',   'Text extracted from PDF, DOCX, PPTX, TXT (tables included)'],
              ['Chunk',     'Pages grouped adaptively based on document length'],
              ['Summarize', 'Hierarchical summary: chunks → full (via Llama 3 or BART)'],
              ['Questions', 'MCQ + descriptive questions generated by Llama 3'],
              ['Flashcards','Term/definition pairs with deduplication'],
              ['Mindmap',   '3-level topic hierarchy with specific nodes'],
              ['Concepts',  'Semantic concept graph via sentence-transformers'],
            ].map(([t, d]) => (
              <div key={t} style={{ display: 'flex', gap: 10, marginBottom: 6 }}>
                <div style={{
                  width: 18, height: 18, borderRadius: '50%', flexShrink: 0, marginTop: 2,
                  background: '#E1F5EE', border: '0.5px solid #1D9E75',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <svg width="8" height="8" viewBox="0 0 8 8">
                    <polyline points="1,4 3,6.5 7,1.5" stroke="#1D9E75" strokeWidth="1.5" fill="none" strokeLinecap="round"/>
                  </svg>
                </div>
                <div>
                  <span style={{ fontSize: 12, fontFamily: 'Syne, sans-serif', fontWeight: 600, color: '#18180F' }}>{t}: </span>
                  <span style={{ fontSize: 11, color: '#55554E' }}>{d}</span>
                </div>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
    </div>
  )
}
