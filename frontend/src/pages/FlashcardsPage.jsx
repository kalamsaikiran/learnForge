import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Grid, CreditCard } from 'lucide-react'
import { getFlashcards, generateFlashcards as genCards } from '../utils/api'
import { Card, CardBody, Btn, Spinner, EmptyState, DocSelector, Badge, SegmentedControl } from '../components/shared/UI'
import { useDocuments } from '../hooks/useDocuments'

const CAT_COLOR = { definition:'teal', concept:'purple', process:'blue', comparison:'amber', recall:'gray', fact:'green', principle:'coral' }

function FlipCard({ card, flipped, onClick }) {
  return (
    <div className="fc-scene" style={{ width:'100%', height:210, cursor:'pointer' }} onClick={onClick}>
      <div className={`fc-card ${flipped ? 'flipped' : ''}`} style={{ width:'100%', height:'100%' }}>
        {/* Front */}
        <div className="fc-face" style={{
          background:'#fff', border:'0.5px solid var(--border)',
          display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center',
          padding:'1.5rem', textAlign:'center',
        }}>
          <div style={{ fontSize:10, fontFamily:'Syne', fontWeight:700, textTransform:'uppercase', letterSpacing:1.2, color:'var(--text3)', marginBottom:12 }}>
            {card.category || 'Concept'}
          </div>
          <div style={{ fontSize:19, fontFamily:'Syne', fontWeight:700, lineHeight:1.35 }}>{card.front}</div>
          <div style={{ marginTop:14, fontSize:11, color:'var(--text3)' }}>Tap to reveal →</div>
        </div>
        {/* Back */}
        <div className="fc-face fc-back" style={{
          background:'var(--accent-light)', border:'0.5px solid var(--accent)',
          display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center',
          padding:'1.5rem', textAlign:'center',
        }}>
          <div style={{ fontSize:10, fontFamily:'Syne', fontWeight:700, textTransform:'uppercase', letterSpacing:1.2, color:'var(--accent)', marginBottom:12 }}>
            Answer
          </div>
          <div style={{ fontSize:13, fontFamily:'Inter', lineHeight:1.8, color:'var(--accent-dark)', maxWidth:380 }}>
            {card.back}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function FlashcardsPage() {
  const { docId }  = useParams()
  const navigate   = useNavigate()
  const { docs }   = useDocuments()
  const doneDocs   = docs.filter(d => d.status === 'done')

  const [selDoc,  setSelDoc]  = useState(docId || '')
  const [cards,   setCards]   = useState([])
  const [idx,     setIdx]     = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [loading, setLoading] = useState(false)
  const [view,    setView]    = useState('card')
  const [catFilter, setCatFilter] = useState('all')
  const [score, setScore]     = useState({ know:0, review:0 })

  useEffect(() => { if (docId) setSelDoc(docId) }, [docId])
  useEffect(() => { if (selDoc) load() }, [selDoc])

  const load = useCallback(async (regen = false) => {
    if (!selDoc) return
    setLoading(true)
    try {
      let c = regen ? [] : await getFlashcards(Number(selDoc))
      if (!c.length) c = await genCards(Number(selDoc), null, 20)
      setCards(c); setIdx(0); setFlipped(false)
    } catch (e) { toast.error(e.message) }
    finally { setLoading(false) }
  }, [selDoc])

  const categories = ['all', ...new Set(cards.map(c => c.category).filter(Boolean))]
  const filtered   = catFilter === 'all' ? cards : cards.filter(c => c.category === catFilter)
  const card       = filtered[idx]

  const next = () => { setFlipped(false); setTimeout(() => setIdx(i => (i+1) % filtered.length), 50) }
  const prev = () => { setFlipped(false); setTimeout(() => setIdx(i => (i-1+filtered.length) % filtered.length), 50) }

  const markKnow   = () => { setScore(s => ({...s, know: s.know+1})); next() }
  const markReview = () => { setScore(s => ({...s, review: s.review+1})); next() }

  return (
    <div>
      <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:'1rem' }}>
        <DocSelector docs={doneDocs} value={selDoc} onChange={v => { setSelDoc(v); navigate(`/flashcards/${v}`); setCards([]) }} />
        <SegmentedControl
          options={[{value:'card',label:'Card'},{value:'grid',label:'Grid'}]}
          value={view} onChange={setView}
        />
        {categories.length > 1 && (
          <select value={catFilter} onChange={e => { setCatFilter(e.target.value); setIdx(0) }}
            style={{ padding:'4px 9px', borderRadius:7, border:'0.5px solid var(--border2)', fontSize:11, fontFamily:'Syne', background:'#fff', color:'var(--text)' }}>
            {categories.map(c => <option key={c} value={c}>{c === 'all' ? 'All categories' : c}</option>)}
          </select>
        )}
        <Btn size="sm" onClick={() => load(true)} disabled={loading || !selDoc} style={{ marginLeft:'auto' }}>
          <RefreshCw size={11} /> Regenerate
        </Btn>
      </div>

      {!selDoc && <EmptyState icon="🃏" title="Select a document" />}
      {loading && <div style={{ display:'flex', justifyContent:'center', padding:'3rem' }}><Spinner size={24} /></div>}

      {!loading && selDoc && filtered.length === 0 && (
        <EmptyState title="No flashcards" action={<Btn variant="primary" onClick={() => load(true)}>Generate</Btn>} />
      )}

      {/* Card view */}
      {!loading && filtered.length > 0 && view === 'card' && (
        <div style={{ maxWidth:520, margin:'0 auto' }}>
          {/* Score */}
          {(score.know + score.review) > 0 && (
            <div style={{ display:'flex', gap:8, marginBottom:'0.75rem' }}>
              <div style={{ flex:1, padding:'5px 10px', borderRadius:7, background:'#EAF3DE', border:'0.5px solid #639922', fontSize:11, fontFamily:'Syne', color:'#3B6D11', textAlign:'center' }}>
                ✓ Know: {score.know}
              </div>
              <div style={{ flex:1, padding:'5px 10px', borderRadius:7, background:'#FAEEDA', border:'0.5px solid var(--amber)', fontSize:11, fontFamily:'Syne', color:'var(--amber-dark)', textAlign:'center' }}>
                ↺ Review: {score.review}
              </div>
            </div>
          )}

          {/* Progress */}
          <div style={{ display:'flex', justifyContent:'space-between', marginBottom:6 }}>
            <span style={{ fontSize:11, color:'var(--text3)', fontFamily:'Syne' }}>{idx+1} / {filtered.length}</span>
            <button onClick={() => { setIdx(0); setFlipped(false); setScore({know:0,review:0}) }}
              style={{ fontSize:11, color:'var(--text3)', background:'none', border:'none', cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}>
              <RotateCcw size={10} /> Reset
            </button>
          </div>

          {/* Dots */}
          <div style={{ display:'grid', gridTemplateColumns:`repeat(${filtered.length}, 1fr)`, gap:3, marginBottom:'0.875rem' }}>
            {filtered.map((_, i) => (
              <div key={i} onClick={() => { setFlipped(false); setIdx(i) }}
                style={{
                  height:3, borderRadius:2, cursor:'pointer',
                  background: i===idx ? 'var(--accent)' : i<idx ? 'var(--accent-mid)' : 'var(--border2)',
                  transition:'background 0.2s',
                }} />
            ))}
          </div>

          {card && <FlipCard card={card} flipped={flipped} onClick={() => setFlipped(f => !f)} />}

          {/* Nav */}
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:'1rem', marginTop:'1rem' }}>
            <Btn onClick={prev} disabled={filtered.length < 2}><ChevronLeft size={13} /> Prev</Btn>
            {flipped ? (
              <>
                <Btn variant="primary" onClick={markKnow} size="sm">✓ Know it</Btn>
                <Btn variant="amber" onClick={markReview} size="sm">↺ Review</Btn>
              </>
            ) : (
              <div style={{ fontSize:11, color:'var(--text3)', minWidth:80, textAlign:'center' }}>
                {card?.front ? 'Tap card' : ''}
              </div>
            )}
            <Btn onClick={next} disabled={filtered.length < 2}>Next <ChevronRight size={13} /></Btn>
          </div>
        </div>
      )}

      {/* Grid view */}
      {!loading && filtered.length > 0 && view === 'grid' && (
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(220px, 1fr))', gap:10 }}>
          {filtered.map((c, i) => (
            <div key={c.id || i}
              onClick={() => { setIdx(i); setFlipped(false); setView('card') }}
              style={{
                border: i===idx ? '0.5px solid var(--accent)' : '0.5px solid var(--border)',
                borderRadius:10, padding:'0.875rem',
                background: i===idx ? 'var(--accent-light)' : '#fff',
                cursor:'pointer', transition:'all 0.13s',
              }}
            >
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:6 }}>
                <Badge color={CAT_COLOR[c.category] || 'gray'}>{c.category || 'concept'}</Badge>
              </div>
              <div style={{ fontSize:13, fontFamily:'Syne', fontWeight:600, marginBottom:5, color: i===idx ? 'var(--accent-dark)' : 'var(--text)' }}>
                {c.front}
              </div>
              <div style={{
                fontSize:11, color:'var(--text3)', lineHeight:1.6,
                display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden',
              }}>
                {c.back}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
