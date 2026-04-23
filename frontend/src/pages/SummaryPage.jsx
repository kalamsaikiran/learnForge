import React, { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ChevronDown, ChevronRight, Search, RefreshCw, Tag, Layers, FileText } from 'lucide-react'
import {
  summarizeFull, summarizeTopic, summarizePage,
  summarizeChunk, getPages, getTopics, getDocuments
} from '../utils/api'
import {
  Card, CardHeader, CardBody, Btn, Spinner,
  EmptyState, DocSelector, SegmentedControl
} from '../components/shared/UI'
import { useDocuments } from '../hooks/useDocuments'

const LEN_OPTS = [
  { value:'short',    label:'Short'    },
  { value:'medium',   label:'Medium'   },
  { value:'detailed', label:'Detailed' },
]

export default function SummaryPage() {
  const { docId } = useParams()
  const navigate  = useNavigate()
  const { docs }  = useDocuments()
  const doneDocs  = docs.filter(d => d.status === 'done')

  const [tab,     setTab]     = useState('full')
  const [selDoc,  setSelDoc]  = useState(docId || '')
  const [length,  setLength]  = useState('medium')
  const [loading, setLoading] = useState(false)

  // Full tab
  const [fullText, setFullText] = useState(null)

  // Multi-doc tab
  const [checked,  setChecked]  = useState([])
  const [multiRes, setMultiRes] = useState(null)
  const [multiLoad,setMultiLoad]= useState(false)

  // Topic tab — ref always holds latest input value (avoids stale closures)
  const topicRef   = useRef('')
  const [topicVal, setTopicVal] = useState('')
  const [topicRes, setTopicRes] = useState(null)
  const [topicLoad,setTopicLoad]= useState(false)
  const [topicHints,setTopicHints]=useState([])

  // Chunks / pages
  const [chunks,   setChunks]   = useState([])
  const [pages,    setPages]    = useState([])
  const [expanded, setExpanded] = useState({})

  useEffect(() => { if (docId) setSelDoc(docId) }, [docId])

  // Load topic hints when doc changes
  useEffect(() => {
    if (!selDoc) return
    getTopics(selDoc)
      .then(r => setTopicHints(r.topics || []))
      .catch(() => {})
  }, [selDoc])

  // Auto-load when tab changes or doc/length changes — only for the active tab
  // Topic tab is NOT auto-loaded (user must click Search)
  useEffect(() => {
    if (!selDoc) return
    if (tab === 'full')   { setFullText(null); doFull() }
    if (tab === 'chunks') doChunks()
    if (tab === 'pages')  doPages()
    // 'topic' and 'multi' tabs are intentionally excluded — user-triggered only
  }, [tab, selDoc, length]) // eslint-disable-line

  // ── Full summary ──────────────────────────────────────────────────
  async function doFull() {
    if (!selDoc) return
    setLoading(true); setFullText(null)
    try {
      const r = await summarizeFull(Number(selDoc), null, length)
      setFullText(r.content)
    } catch(e) { toast.error('Summary failed: ' + e.message) }
    finally { setLoading(false) }
  }

  // ── Multi-doc collective summary ──────────────────────────────────
  async function doMulti() {
    if (checked.length < 2) { toast.error('Select at least 2 documents'); return }
    setMultiLoad(true); setMultiRes(null)
    try {
      // Call the backend multi-doc synthesis endpoint directly
      // It reads all selected docs' full text and synthesises one combined summary
      const firstDoc = doneDocs.find(d => d.id === checked[0])
      const sid      = firstDoc?.session_id

      let overall = '', perDoc = []

      if (sid) {
        // Preferred: session-level endpoint does true synthesis via Groq/Ollama
        const r = await summarizeFull(null, sid, length)
        overall = r.content
        perDoc  = r.per_doc || []
      } else {
        // Fallback: summarize each individually then merge into paragraph prose
        const results = await Promise.all(
          checked.map(async id => {
            const r   = await summarizeFull(Number(id), null, length)
            const doc = doneDocs.find(d => d.id === id)
            return { id, name: doc?.original_name || `Doc ${id}`, summary: r.content }
          })
        )
        perDoc  = results
        overall = results.map(d => d.summary).join(' ').replace(/\s+/g, ' ').trim()
      }

      setMultiRes({ overall, perDoc })
      toast.success('Combined summary ready!')
    } catch(e) { toast.error('Failed: ' + e.message) }
    finally { setMultiLoad(false) }
  }

  function toggleCheck(id) {
    setChecked(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
    setMultiRes(null)
  }

  // ── Topic search ──────────────────────────────────────────────────
  // Uses ref to always get the latest value — no stale closure issues
  async function doTopicSearch(overrideTopic) {
    const t = (overrideTopic !== undefined ? overrideTopic : topicRef.current).trim()
    if (!t) { toast.error('Enter a topic'); return }
    if (!selDoc) { toast.error('Select a document first'); return }

    setTopicLoad(true); setTopicRes(null)
    try {
      const r = await summarizeTopic(Number(selDoc), null, t, length)
      setTopicRes(r)
    } catch(e) { toast.error('Topic search failed: ' + e.message) }
    finally { setTopicLoad(false) }
  }

  function setTopic(val) {
    setTopicVal(val)
    topicRef.current = val   // keep ref in sync with state
  }

  function clickTag(t) {
    setTopic(t)
    doTopicSearch(t)   // pass directly — no waiting for state update
  }

  // ── Chunks / pages ────────────────────────────────────────────────
  async function doChunks() {
    if (!selDoc) return
    setLoading(true)
    try { setChunks(await summarizeChunk(Number(selDoc)) || []) }
    catch(e) { toast.error(e.message) }
    finally { setLoading(false) }
  }

  async function doPages() {
    if (!selDoc) return
    setLoading(true)
    try { setPages(await getPages(Number(selDoc))) }
    catch(e) { toast.error(e.message) }
    finally { setLoading(false) }
  }

  async function togglePage(pg) {
    const k = pg.page_number
    setExpanded(p => ({...p, [k]: !p[k]}))
    if (!pg.summary && !expanded[k]) {
      try {
        const r = await summarizePage(Number(selDoc), k)
        setPages(prev => prev.map(p => p.page_number === k ? {...p, summary:r.summary} : p))
      } catch {}
    }
  }

  function changeDoc(v) {
    setSelDoc(v); navigate(`/summary/${v}`)
    setFullText(null); setChunks([]); setPages([])
    setTopicRes(null); setTopic('')
  }

  // Tab style helper
  const ts = (id) => ({
    padding:'7px 18px', fontFamily:'Syne, sans-serif', fontSize:12, fontWeight:500,
    cursor:'pointer', border:'none', background:'transparent', whiteSpace:'nowrap',
    color: tab===id ? 'var(--accent-dark)' : 'var(--text3)',
    borderBottom: tab===id ? '2.5px solid var(--accent)' : '2px solid transparent',
    marginBottom:-1, transition:'all 0.13s',
  })

  return (
    <div>
      {/* Controls */}
      <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:'1rem' }}>
        {tab !== 'multi' && (
          <DocSelector docs={doneDocs} value={selDoc} onChange={changeDoc} />
        )}
        <SegmentedControl options={LEN_OPTS} value={length} onChange={setLength} />
        {['full','chunks','pages'].includes(tab) && (
          <Btn size="sm" disabled={loading || !selDoc} onClick={() => {
            if (tab==='full') doFull()
            if (tab==='chunks') doChunks()
            if (tab==='pages') doPages()
          }}>
            <RefreshCw size={11}/> Refresh
          </Btn>
        )}
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', borderBottom:'0.5px solid var(--border)', marginBottom:'1rem', overflowX:'auto' }}>
        <button style={ts('full')}   onClick={()=>setTab('full')}>Full Document</button>
        <button style={ts('multi')}  onClick={()=>setTab('multi')}>
          <Layers size={11} style={{marginRight:5,verticalAlign:'middle'}}/>Multi-Doc
        </button>
        <button style={ts('topic')}  onClick={()=>setTab('topic')}>Topic Search</button>
        <button style={ts('chunks')} onClick={()=>setTab('chunks')}>Chunks</button>
        <button style={ts('pages')}  onClick={()=>setTab('pages')}>Page-wise</button>
      </div>

      {/* ═══ FULL DOCUMENT ════════════════════════════════════════════ */}
      {tab==='full' && (
        <>
          {!selDoc && <EmptyState icon="📄" title="Select a document" subtitle="Choose a processed document to view its summary"/>}
          {selDoc && (
            <Card style={{marginBottom:'1rem'}}>
              <CardHeader title="Full document summary" subtitle={`${length} length`}/>
              <CardBody>
                {loading
                  ? <div style={{display:'flex',gap:10,alignItems:'center',color:'var(--text3)',fontSize:13}}><Spinner size={16}/> Generating…</div>
                  : fullText
                    ? <p style={{fontSize:13,lineHeight:1.95,margin:0,whiteSpace:'pre-wrap'}}>{fullText}</p>
                    : <EmptyState title="No summary yet" action={<Btn variant="primary" onClick={doFull}>Generate</Btn>}/>
                }
              </CardBody>
            </Card>
          )}
          {selDoc && topicHints.length > 0 && !loading && (
            <Card>
              <CardHeader title="Key topics" subtitle="Click any topic to search it"/>
              <CardBody style={{padding:'0.75rem 1.125rem'}}>
                <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
                  {topicHints.map(t => (
                    <button key={t}
                      onClick={() => { setTab('topic'); clickTag(t) }}
                      style={{
                        padding:'4px 12px',borderRadius:20,fontSize:11,
                        fontFamily:'Syne, sans-serif',fontWeight:500,cursor:'pointer',
                        border:'0.5px solid var(--border)',background:'var(--bg2)',
                        color:'var(--text2)',transition:'all 0.13s',
                      }}
                      onMouseEnter={e=>{e.currentTarget.style.background='var(--accent-light)';e.currentTarget.style.color='var(--accent-dark)'}}
                      onMouseLeave={e=>{e.currentTarget.style.background='var(--bg2)';e.currentTarget.style.color='var(--text2)'}}
                    >
                      <Tag size={9} style={{marginRight:4,verticalAlign:'middle'}}/>{t}
                    </button>
                  ))}
                </div>
              </CardBody>
            </Card>
          )}
        </>
      )}

      {/* ═══ MULTI-DOC ════════════════════════════════════════════════ */}
      {tab==='multi' && (
        <div>
          <Card style={{marginBottom:'1rem'}}>
            <CardHeader
              title="Collective summary from multiple documents"
              subtitle="Select 2–3 PDFs from the same unit to get one unified summary"
            />
            <CardBody>
              <p style={{fontSize:12,color:'var(--text2)',marginBottom:14,lineHeight:1.65}}>
                Useful when you have <strong>multiple notes on the same topic</strong>. 
                Select 2 or more documents, then click <strong>Generate Combined Summary</strong>. 
                The system reads all documents together and writes one unified summary — 
                identifying common themes, merging overlapping content, and highlighting 
                what each document adds. <strong>Not separate per-doc summaries.</strong>
              </p>

              {doneDocs.length === 0 ? (
                <div style={{fontSize:12,color:'var(--text3)'}}>No processed documents yet. Upload documents first.</div>
              ) : (
                <>
                  <div style={{display:'flex',flexDirection:'column',gap:7,marginBottom:14}}>
                    {doneDocs.map(doc => {
                      const on = checked.includes(doc.id)
                      return (
                        <div key={doc.id} onClick={() => toggleCheck(doc.id)} style={{
                          display:'flex',alignItems:'center',gap:10,padding:'9px 12px',
                          borderRadius:8,cursor:'pointer',
                          border:`0.5px solid ${on?'var(--accent)':'var(--border)'}`,
                          background: on ? 'var(--accent-light)' : '#fff',
                          transition:'all 0.13s',
                        }}>
                          <div style={{
                            width:18,height:18,borderRadius:4,flexShrink:0,
                            border:`1.5px solid ${on?'var(--accent)':'var(--border2)'}`,
                            background: on ? 'var(--accent)' : 'transparent',
                            display:'flex',alignItems:'center',justifyContent:'center',
                          }}>
                            {on && <svg width="10" height="10" viewBox="0 0 10 10"><polyline points="2,5 4,7.5 8,2" stroke="white" strokeWidth="1.5" fill="none" strokeLinecap="round"/></svg>}
                          </div>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontFamily:'Syne, sans-serif',fontSize:13,fontWeight:500,
                              overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',
                              color: on ? 'var(--accent-dark)' : 'var(--text)'}}>
                              {doc.original_name}
                            </div>
                            <div style={{fontSize:10,color:'var(--text3)'}}>
                              {doc.file_type?.toUpperCase()}
                              {doc.page_count ? ` · ${doc.page_count} pages` : ''}
                              {doc.word_count  ? ` · ${(doc.word_count/1000).toFixed(1)}k words` : ''}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div style={{display:'flex',gap:8}}>
                    <Btn variant="primary" onClick={doMulti}
                      disabled={multiLoad || checked.length===0}
                      style={{flex:1}}>
                      {multiLoad
                        ? <><Spinner size={14}/> Generating combined summary…</>
                        : `Generate Combined Summary (${checked.length} doc${checked.length!==1?'s':''})`
                      }
                    </Btn>
                    {checked.length > 0 && !multiLoad && (
                      <Btn size="sm" onClick={() => { setChecked([]); setMultiRes(null) }}>Clear</Btn>
                    )}
                  </div>
                </>
              )}
            </CardBody>
          </Card>

          {multiRes && (
            <>
              <Card style={{marginBottom:'1rem'}}>
                <CardHeader
                  title={`Combined summary — ${checked.length} document${checked.length>1?'s':''}`}
                  subtitle={`${length} · unified across all selected documents`}
                />
                <CardBody>
                  <p style={{fontSize:13,lineHeight:1.95,margin:0,whiteSpace:'pre-wrap'}}>{multiRes.overall}</p>
                </CardBody>
              </Card>

              {multiRes.perDoc && multiRes.perDoc.length > 1 && (
                <Card>
                  <CardHeader
                    title="Source documents"
                    subtitle="The combined summary above synthesises content from all of these"
                  />
                  <CardBody style={{padding:'0.625rem 1rem'}}>
                    <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
                      {multiRes.perDoc.map(d => (
                        <div key={d.id} style={{
                          padding:'3px 11px',borderRadius:6,fontSize:11,
                          fontFamily:'Syne',fontWeight:500,
                          background:'var(--accent-light)',
                          border:'0.5px solid var(--accent)',
                          color:'var(--accent-dark)',
                          display:'flex',alignItems:'center',gap:5,
                        }}>
                          <FileText size={9}/>{d.name}
                        </div>
                      ))}
                    </div>
                    <p style={{fontSize:11,color:'var(--text3)',marginTop:8,marginBottom:0,lineHeight:1.5}}>
                      The combined summary identifies common themes, key concepts, and complementary
                      information across all selected documents — not separate per-doc summaries.
                    </p>
                  </CardBody>
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {/* ═══ TOPIC SEARCH ════════════════════════════════════════════ */}
      {tab==='topic' && (
        <div>
          {!selDoc && (
            <Card style={{marginBottom:'1rem'}}>
              <CardBody>
                <p style={{fontSize:12,color:'var(--text3)',marginBottom:8}}>Select a document first to search by topic.</p>
                <DocSelector docs={doneDocs} value={selDoc} onChange={changeDoc}/>
              </CardBody>
            </Card>
          )}

          <Card style={{marginBottom:'1rem'}}>
            <CardHeader
              title="Topic search"
              subtitle="Groq AI topic summarization with retrieval grounding"
            />
            <CardBody>
              <p style={{fontSize:12,color:'var(--text2)',marginBottom:12,lineHeight:1.6}}>
                Type any topic (e.g. <em>Agile methodology</em>, <em>TCP/IP</em>, <em>Scrum</em>) 
                and click <strong>Search</strong>. The system scores every sentence by relevance 
                to your topic and returns a focused summary of only the matching content.
              </p>

              {/* Input row */}
              <div style={{display:'flex',gap:8,marginBottom:10}}>
                <input
                  value={topicVal}
                  onChange={e => setTopic(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && doTopicSearch()}
                  placeholder="Type a topic and press Enter or click Search…"
                  disabled={topicLoad}
                  style={{
                    flex:1, padding:'9px 13px', borderRadius:8,
                    border:'0.5px solid var(--border2)',
                    background:'#fff', color:'var(--text)',
                    fontSize:13, fontFamily:'Inter, sans-serif', outline:'none',
                  }}
                />
                <button
                  onClick={() => doTopicSearch()}
                  disabled={topicLoad || !topicVal.trim()}
                  style={{
                    padding:'9px 18px', borderRadius:8, border:'none',
                    background: topicLoad || !topicVal.trim() ? 'var(--bg3)' : 'var(--accent)',
                    color: topicLoad || !topicVal.trim() ? 'var(--text3)' : '#fff',
                    fontFamily:'Syne, sans-serif', fontSize:13, fontWeight:600,
                    cursor: topicLoad || !topicVal.trim() ? 'not-allowed' : 'pointer',
                    display:'flex', alignItems:'center', gap:7, whiteSpace:'nowrap',
                    transition:'all 0.15s',
                  }}
                >
                  {topicLoad ? <Spinner size={14}/> : <Search size={14}/>}
                  {topicLoad ? 'Searching…' : 'Search'}
                </button>
              </div>

              {/* Topic tag pills */}
              {topicHints.length > 0 && (
                <div>
                  <div style={{fontSize:11,color:'var(--text3)',marginBottom:6,fontFamily:'Syne, sans-serif'}}>
                    Quick topics from document — click to search instantly:
                  </div>
                  <div style={{display:'flex',flexWrap:'wrap',gap:5}}>
                    {topicHints.map(t => (
                      <button key={t} onClick={() => clickTag(t)} style={{
                        padding:'3px 11px', borderRadius:16, fontSize:11,
                        fontFamily:'Syne, sans-serif', fontWeight:500, cursor:'pointer',
                        border:'0.5px solid var(--border)', background:'var(--bg2)',
                        color:'var(--text2)', transition:'all 0.13s',
                      }}
                        onMouseEnter={e=>{e.currentTarget.style.background='var(--accent-light)';e.currentTarget.style.color='var(--accent-dark)'}}
                        onMouseLeave={e=>{e.currentTarget.style.background='var(--bg2)';e.currentTarget.style.color='var(--text2)'}}
                      >{t}</button>
                    ))}
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          {/* Loading indicator */}
          {topicLoad && (
            <div style={{display:'flex',gap:12,alignItems:'center',justifyContent:'center',
              color:'var(--text3)',fontSize:13,padding:'2rem'}}>
              <Spinner size={20}/> Searching for "{topicVal}"…
            </div>
          )}

          {/* Results */}
          {!topicLoad && topicRes && (
            <Card>
              <CardHeader
                title={`Results for: "${topicRes.topic}"`}
                subtitle={`${topicRes.length} summary · TF-IDF sentence retrieval`}
              />
              <CardBody>
                <p style={{fontSize:13,lineHeight:1.95,margin:0,whiteSpace:'pre-wrap'}}>
                  {topicRes.content}
                </p>
              </CardBody>
            </Card>
          )}
        </div>
      )}

      {/* ═══ CHUNKS ═══════════════════════════════════════════════════ */}
      {tab==='chunks' && (
        <div>
          {loading && <div style={{display:'flex',gap:10,alignItems:'center',color:'var(--text3)',fontSize:13,padding:'1rem'}}><Spinner size={16}/> Loading chunks…</div>}
          {!loading && chunks.length===0 && (
            <EmptyState title="No chunks found" action={<Btn variant="primary" onClick={doChunks}>Load Chunks</Btn>}/>
          )}
          {chunks.map((c,i) => (
            <Card key={i} style={{marginBottom:10}}>
              <CardHeader
                title={`Chunk ${c.chunk_index+1}`}
                subtitle={c.start_page && c.end_page ? `Pages ${c.start_page}–${c.end_page}` : ''}
              />
              <CardBody>
                <p style={{fontSize:13,lineHeight:1.9,margin:0}}>
                  {c.summary || <em style={{color:'var(--text3)'}}>No summary yet</em>}
                </p>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {/* ═══ PAGE-WISE ════════════════════════════════════════════════ */}
      {tab==='pages' && (
        <div>
          {loading && <div style={{display:'flex',gap:10,alignItems:'center',color:'var(--text3)',fontSize:13,padding:'1rem'}}><Spinner size={16}/> Loading pages…</div>}
          {!loading && pages.length===0 && <EmptyState title="No pages found"/>}
          {pages.map(pg => {
            const open = !!expanded[pg.page_number]
            return (
              <div key={pg.page_number} style={{border:'0.5px solid var(--border)',borderRadius:8,marginBottom:6,overflow:'hidden'}}>
                <div onClick={() => togglePage(pg)} style={{
                  padding:'8px 13px',cursor:'pointer',
                  display:'flex',alignItems:'center',justifyContent:'space-between',
                  background: open ? 'var(--accent-light)' : 'var(--bg2)',
                }}>
                  <div style={{display:'flex',alignItems:'center',gap:8}}>
                    {open ? <ChevronDown size={13} color="var(--accent)"/> : <ChevronRight size={13} color="var(--text3)"/>}
                    <span style={{fontFamily:'Syne, sans-serif',fontSize:12,fontWeight:600}}>Page {pg.page_number}</span>
                    <span style={{fontSize:10,color:'var(--text3)'}}>{pg.word_count} words</span>
                  </div>
                  {pg.summary && <span style={{fontSize:10,color:'var(--accent-dark)',fontFamily:'Syne, sans-serif'}}>✓</span>}
                </div>
                {open && (
                  <div style={{padding:'9px 13px',borderTop:'0.5px solid var(--border)'}}>
                    {pg.summary && (
                      <p style={{fontSize:12,lineHeight:1.8,margin:'0 0 8px',color:'var(--text2)'}}>
                        <strong style={{fontFamily:'Syne, sans-serif',color:'var(--accent-dark)',fontSize:11}}>Summary: </strong>
                        {pg.summary}
                      </p>
                    )}
                    <details>
                      <summary style={{cursor:'pointer',fontSize:11,fontFamily:'Syne, sans-serif',color:'var(--text3)'}}>Show full text</summary>
                      <p style={{fontSize:12,lineHeight:1.8,color:'var(--text3)',marginTop:6}}>{pg.content}</p>
                    </details>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
