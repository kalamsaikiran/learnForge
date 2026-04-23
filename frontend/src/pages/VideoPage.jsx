import React, { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { Youtube, Link, RefreshCw, Clock, Lightbulb, Key, ExternalLink, CheckCircle } from 'lucide-react'
import { processVideoUrl, getVideoSummary, getVideos } from '../utils/api'
import { Card, CardHeader, CardBody, Btn, Spinner, EmptyState, SegmentedControl, Badge } from '../components/shared/UI'

const LENGTH_OPTS = [
  { value:'short',    label:'Short'    },
  { value:'medium',   label:'Medium'   },
  { value:'detailed', label:'Detailed' },
]

function VideoCard({ video, onSelect, selected }) {
  const statusColor = { done:'green', processing:'amber', error:'red', pending:'gray' }
  return (
    <div
      onClick={() => video.status === 'done' && onSelect(video.id)}
      style={{
        border:      `0.5px solid ${video.status==='error' ? '#F7C1C1' : selected ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 10, padding: '0.75rem 1rem',
        background:   video.status==='error' ? '#FCEBEB' : selected ? 'var(--accent-light)' : '#fff',
        cursor:       video.status === 'done' ? 'pointer' : 'default',
        transition:   'all 0.13s', marginBottom: 8,
      }}
    >
      <div style={{ display:'flex', alignItems:'flex-start', gap:10 }}>
        <div style={{
          width:36, height:36, borderRadius:8, background:'#FCEBEB',
          display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
        }}>
          <Youtube size={18} color="#A32D2D" />
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{
            fontFamily:'Syne', fontSize:13, fontWeight:600,
            overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
            color: video.status==='error' ? '#A32D2D' : selected ? 'var(--accent-dark)' : 'var(--text)',
          }}>
            {video.title || (video.status === 'processing' ? 'Processing…' : 'Video')}
          </div>
          <div style={{ fontSize:11, color:'var(--text3)', marginTop:2 }}>
            {video.url.length > 52 ? video.url.slice(0,50)+'…' : video.url}
            {video.duration ? ` · ${Math.floor(video.duration/60)}m ${video.duration%60}s` : ''}
          </div>
          {video.status === 'error' && video.error_message && (
            <div style={{ fontSize:10, color:'#A32D2D', marginTop:4, lineHeight:1.4 }}>
              ⚠ {video.error_message.length > 120 ? video.error_message.slice(0,118)+'…' : video.error_message}
            </div>
          )}
          {video.status === 'error' && !video.error_message && (
            <div style={{ fontSize:10, color:'#A32D2D', marginTop:4 }}>
              Transcription failed. Set GROQ_API_KEY in backend/.env for reliable results.
            </div>
          )}
        </div>
        <Badge color={statusColor[video.status] || 'gray'}>
          {video.status === 'processing' ? <><Spinner size={9} /> Processing</> : video.status}
        </Badge>
      </div>
    </div>
  )
}

export default function VideoPage() {
  const [url,       setUrl]       = useState('')
  const [videos,    setVideos]    = useState([]); 
  const [selVid,    setSelVid]    = useState(null)
  const [summary,   setSummary]   = useState(null)
  const [loading,   setLoading]   = useState(false)
  const [submitting,setSubmitting]= useState(false)
  const [length,    setLength]    = useState('medium')
  const [tab,       setTab]       = useState('summary')
  const [showSetup, setShowSetup] = useState(false)

  const fetchVideos = useCallback(async () => {
    try { setVideos(await getVideos()) } catch {}
  }, [])

  useEffect(() => { fetchVideos() }, [fetchVideos])

  // Auto-refresh while any video is still processing
  useEffect(() => {
    const anyProcessing = videos.some(v => v.status === 'processing')
    if (!anyProcessing) return
    const t = setInterval(fetchVideos, 4000)
    return () => clearInterval(t)
  }, [videos, fetchVideos])

  const handleSubmit = async () => {
    if (!url.trim())               { toast.error('Enter a video URL'); return }
    if (!url.startsWith('http'))   { toast.error('URL must start with http(s)://'); return }
    setSubmitting(true)
    try {
      await processVideoUrl(url.trim(), null)
      toast.success('Video submitted! Transcription started…')
      setUrl('')
      await fetchVideos()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  const loadSummary = useCallback(async (vidId) => {
    setLoading(true)
    try {
      const s = await getVideoSummary(vidId, length)
      setSummary(s)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [length])

  useEffect(() => {
    if (selVid) loadSummary(selVid)
  }, [selVid, length, loadSummary])

  const selectVideo = (id) => { setSelVid(id); setSummary(null) }

  const ts = (id) => ({
    padding:'6px 14px', fontFamily:'Syne', fontSize:12, fontWeight:500,
    cursor:'pointer', border:'none', background:'transparent',
    color: tab===id ? 'var(--accent-dark)' : 'var(--text3)',
    borderBottom: tab===id ? '2px solid var(--accent)' : '2px solid transparent',
    marginBottom:-1, transition:'all 0.13s',
  })

  return (
    <div>
      {/* ── Groq setup banner ─────────────────────────────────────── */}
      <div style={{
        marginBottom:'1rem', padding:'10px 14px', borderRadius:10,
        background:'linear-gradient(135deg,#E1F5EE,#F0FBF7)',
        border:'0.5px solid #1D9E75',
        display:'flex', alignItems:'center', gap:10,
      }}>
        <Key size={15} color="#1D9E75" style={{ flexShrink:0 }} />
        <div style={{ flex:1 }}>
          <span style={{ fontFamily:'Syne', fontSize:12, fontWeight:700, color:'#085041' }}>
            Free Groq Whisper API recommended
          </span>
          <span style={{ fontSize:11, color:'#55554E', marginLeft:6 }}>
            28,800 seconds/day free — much faster than local models
          </span>
        </div>
        <button
          onClick={() => setShowSetup(s => !s)}
          style={{
            padding:'4px 10px', borderRadius:6, fontSize:11, fontFamily:'Syne', fontWeight:600,
            background: showSetup ? '#1D9E75' : 'transparent',
            color: showSetup ? '#fff' : '#1D9E75',
            border:'0.5px solid #1D9E75', cursor:'pointer', whiteSpace:'nowrap',
          }}
        >
          {showSetup ? 'Hide setup' : 'Setup guide'}
        </button>
      </div>

      {/* ── Setup instructions ────────────────────────────────────── */}
      {showSetup && (
        <Card style={{ marginBottom:'1rem', border:'0.5px solid #1D9E75' }}>
          <CardHeader title="Setting up Groq Whisper (free)" subtitle="2-minute setup, no credit card required" />
          <CardBody>
            {[
              {
                step: '1',
                title: 'Get a free Groq API key',
                desc: 'Visit console.groq.com → Sign up free → API Keys → Create Key',
                link: 'https://console.groq.com',
                linkLabel: 'Open console.groq.com →',
              },
              {
                step: '2',
                title: 'Add the key to your backend',
                desc: 'Open backend/.env (create if it doesn\'t exist) and add:',
                code: 'GROQ_API_KEY=gsk_your_key_here',
              },
              {
                step: '3',
                title: 'Restart the backend',
                desc: 'Run: cd backend && python main.py',
                code: 'python main.py',
              },
            ].map(({ step, title, desc, link, linkLabel, code }) => (
              <div key={step} style={{
                display:'flex', gap:12, marginBottom:14,
                paddingBottom:14, borderBottom:'0.5px solid var(--border)',
              }}>
                <div style={{
                  width:24, height:24, borderRadius:'50%', flexShrink:0,
                  background:'var(--accent)', display:'flex', alignItems:'center',
                  justifyContent:'center', fontFamily:'Syne', fontSize:11, fontWeight:700, color:'#fff',
                }}>{step}</div>
                <div>
                  <div style={{ fontFamily:'Syne', fontSize:12, fontWeight:700, marginBottom:3 }}>{title}</div>
                  <div style={{ fontSize:11, color:'var(--text2)', lineHeight:1.6, marginBottom: code||link ? 6 : 0 }}>{desc}</div>
                  {code && (
                    <code style={{
                      display:'block', padding:'5px 9px', borderRadius:5, fontSize:11,
                      background:'#18180F', color:'#1D9E75', fontFamily:'DM Mono, monospace',
                    }}>{code}</code>
                  )}
                  {link && (
                    <a href={link} target="_blank" rel="noreferrer" style={{
                      fontSize:11, color:'var(--accent)', fontFamily:'Syne', fontWeight:600,
                      display:'inline-flex', alignItems:'center', gap:4, textDecoration:'none',
                    }}>
                      {linkLabel} <ExternalLink size={10} />
                    </a>
                  )}
                </div>
              </div>
            ))}
            <div style={{
              fontSize:11, color:'#55554E', padding:'8px 10px', borderRadius:7,
              background:'var(--bg2)', border:'0.5px solid var(--border)',
            }}>
              <strong>Without Groq:</strong> The system tries auto-captions (works for most YouTube videos), 
              then AssemblyAI (if ASSEMBLYAI_API_KEY is set), then a local HuggingFace model as last resort.
            </div>
          </CardBody>
        </Card>
      )}

      {/* ── URL input ─────────────────────────────────────────────── */}
      <Card style={{ marginBottom:'1rem' }}>
        <CardHeader
          title="Process video URL"
          subtitle="YouTube, Vimeo, Dailymotion, Twitter/X, direct MP4 links"
        />
        <CardBody>
          <div style={{ display:'flex', gap:8 }}>
            <div style={{ position:'relative', flex:1 }}>
              <Link size={13} style={{
                position:'absolute', left:10, top:'50%',
                transform:'translateY(-50%)', color:'var(--text3)',
              }} />
              <input
                value={url}
                onChange={e => setUrl(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSubmit()}
                placeholder="https://youtube.com/watch?v=…"
                disabled={submitting}
                style={{
                  width:'100%', boxSizing:'border-box',
                  paddingLeft:30, padding:'9px 12px 9px 30px',
                  borderRadius:8, border:'0.5px solid var(--border2)',
                  background:'#fff', color:'var(--text)',
                  fontSize:13, fontFamily:'Inter, sans-serif', outline:'none',
                }}
              />
            </div>
            <Btn variant="primary" onClick={handleSubmit} disabled={submitting || !url.trim()}>
              {submitting ? <Spinner size={13} /> : <Youtube size={13} />}
              {submitting ? 'Submitting…' : 'Process'}
            </Btn>
          </div>
          <div style={{ marginTop:8, fontSize:11, color:'var(--text3)', lineHeight:1.65 }}>
            Auto-captions used when available (instant). Otherwise audio is downloaded and 
            transcribed via Groq Whisper API (free). Large videos may take a few minutes.
          </div>
        </CardBody>
      </Card>

      {/* ── Supported platforms ───────────────────────────────────── */}
      <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:'1rem' }}>
        {['YouTube','Vimeo','Dailymotion','Twitter/X','Direct MP4'].map(p => (
          <span key={p} style={{
            padding:'2px 9px', borderRadius:5, fontSize:10,
            fontFamily:'Syne', fontWeight:600,
            background:'var(--bg2)', color:'var(--text3)',
            border:'0.5px solid var(--border)',
          }}>{p}</span>
        ))}
      </div>

      {/* ── Main layout: video list + summary panel ───────────────── */}
      <div style={{ display:'grid', gridTemplateColumns: selVid ? '1fr 1.5fr' : '1fr', gap:'1rem' }}>

        {/* Video list */}
        <div>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'0.75rem' }}>
            <div style={{ fontFamily:'Syne', fontSize:13, fontWeight:600 }}>
              {videos.length} video{videos.length !== 1 ? 's' : ''}
            </div>
            <Btn size="sm" onClick={fetchVideos}><RefreshCw size={11} /></Btn>
          </div>

          {videos.length === 0 && (
            <EmptyState icon="🎬" title="No videos yet" subtitle="Submit a video URL above to get started" />
          )}

          {videos.map(v => (
            <VideoCard key={v.id} video={v} onSelect={selectVideo} selected={selVid === v.id} />
          ))}
        </div>

        {/* Summary panel */}
        {selVid && (
          <div>
            {/* Tabs + length control */}
            <div style={{ display:'flex', gap:8, marginBottom:'0.75rem', alignItems:'center' }}>
              <div style={{ display:'flex', borderBottom:'0.5px solid var(--border)', flex:1 }}>
                <button style={ts('summary')}  onClick={() => setTab('summary')}>Summary</button>
                <button style={ts('topics')}   onClick={() => setTab('topics')}>Topics</button>
                <button style={ts('insights')} onClick={() => setTab('insights')}>Insights</button>
              </div>
              <SegmentedControl options={LENGTH_OPTS} value={length} onChange={setLength} />
            </div>

            {loading && (
              <div style={{
                display:'flex', gap:10, alignItems:'center',
                justifyContent:'center', color:'var(--text3)', fontSize:13, padding:'2rem',
              }}>
                <Spinner size={20} /> Generating…
              </div>
            )}

            {!loading && summary && (
              <>
                {/* Video meta strip */}
                <Card style={{ marginBottom:'0.75rem' }}>
                  <CardBody style={{ padding:'0.75rem 1rem' }}>
                    <div style={{ display:'flex', gap:10, alignItems:'center' }}>
                      <Youtube size={16} color="#A32D2D" />
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{
                          fontFamily:'Syne', fontSize:13, fontWeight:600,
                          overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
                        }}>
                          {summary.title}
                        </div>
                        {summary.duration > 0 && (
                          <div style={{ fontSize:11, color:'var(--text3)', display:'flex', alignItems:'center', gap:4 }}>
                            <Clock size={10} />
                            {Math.floor(summary.duration/60)}m {summary.duration%60}s
                            {summary.method && (
                              <span style={{ marginLeft:6, color:'var(--accent-dark)', fontWeight:600 }}>
                                · via {summary.method === 'subtitles' ? 'auto-captions' : summary.method.replace('_',' ')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </CardBody>
                </Card>

                {/* Summary tab */}
                {tab === 'summary' && (
                  <Card>
                    <CardHeader title={`${length} summary`} />
                    <CardBody>
                      <p style={{ fontSize:13, lineHeight:1.9, margin:0, whiteSpace:'pre-wrap' }}>
                        {summary.summary}
                      </p>
                    </CardBody>
                  </Card>
                )}

                {/* Topics tab */}
                {tab === 'topics' && (
                  <Card>
                    <CardHeader title="Key topics" subtitle="Auto-extracted from transcript" />
                    <CardBody>
                      {(summary.key_topics || []).length === 0
                        ? <div style={{ color:'var(--text3)', fontSize:13 }}>No topics extracted</div>
                        : (
                          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                            {(summary.key_topics || []).map((t, i) => (
                              <div key={i} style={{
                                display:'flex', alignItems:'center', gap:10,
                                padding:'7px 11px', borderRadius:8,
                                background:'var(--bg2)', border:'0.5px solid var(--border)',
                              }}>
                                <div style={{
                                  width:22, height:22, borderRadius:6,
                                  background:'var(--accent-light)', border:'0.5px solid var(--accent)',
                                  display:'flex', alignItems:'center', justifyContent:'center',
                                  fontFamily:'Syne', fontSize:10, fontWeight:700,
                                  color:'var(--accent-dark)', flexShrink:0,
                                }}>{i+1}</div>
                                <span style={{ fontSize:13, fontFamily:'Syne', fontWeight:500 }}>{t}</span>
                              </div>
                            ))}
                          </div>
                        )
                      }
                    </CardBody>
                  </Card>
                )}

                {/* Insights tab */}
                {tab === 'insights' && (
                  <Card>
                    <CardHeader title="Key insights" subtitle="Most significant statements from the video" />
                    <CardBody>
                      {(summary.insights || []).length === 0
                        ? <div style={{ color:'var(--text3)', fontSize:13 }}>No insights extracted</div>
                        : (
                          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                            {(summary.insights || []).map((ins, i) => (
                              <div key={i} style={{
                                padding:'9px 12px', borderRadius:8,
                                background:'var(--bg2)', border:'0.5px solid var(--border)',
                                borderLeft:'3px solid var(--accent)',
                              }}>
                                <div style={{ display:'flex', gap:8, alignItems:'flex-start' }}>
                                  <Lightbulb size={13} color="var(--accent)" style={{ flexShrink:0, marginTop:2 }} />
                                  <span style={{ fontSize:12, lineHeight:1.75, color:'var(--text2)' }}>{ins}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )
                      }
                    </CardBody>
                  </Card>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
