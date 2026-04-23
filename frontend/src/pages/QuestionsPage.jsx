import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { RefreshCw, CheckCircle, XCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { getQuestions, generateQuestions } from '../utils/api'
import { Card, CardBody, Btn, Spinner, EmptyState, DocSelector, Select, Badge, SegmentedControl } from '../components/shared/UI'
import { useDocuments } from '../hooks/useDocuments'

const CAT_COLOR = {
  conceptual:'purple', application:'teal', analytical:'blue',
  evaluative:'amber', synthesis:'green', recall:'gray',
  'cause-effect':'coral', procedural:'blue', inferential:'purple',
}

function MCQCard({ q, index }) {
  const [sel, setSel]       = useState(null)
  const [revealed, setRev]  = useState(false)
  const [showExp, setShowExp] = useState(false)
  const opts = Array.isArray(q.options) ? q.options : []
  const LETTERS = ['A','B','C','D']

  const pick = (opt) => { if (revealed) return; setSel(opt); setRev(true) }

  return (
    <Card style={{ marginBottom:12 }}>
      <CardBody>
        <div style={{ display:'flex', gap:10, marginBottom:12 }}>
          <div style={{
            width:26, height:26, borderRadius:6,
            background:'var(--bg2)', border:'0.5px solid var(--border)',
            display:'flex', alignItems:'center', justifyContent:'center',
            fontFamily:'Syne', fontSize:11, fontWeight:700, flexShrink:0,
          }}>{index+1}</div>
          <p style={{ fontSize:13, fontFamily:'Syne', fontWeight:500, lineHeight:1.55, margin:0 }}>
            {q.question_text}
          </p>
        </div>

        <div style={{ display:'flex', flexDirection:'column', gap:6, marginBottom:10 }}>
          {opts.map((opt, oi) => {
            let bg = 'var(--bg2)', border = 'var(--border)', color = 'var(--text2)'
            if (revealed) {
              if (opt === q.correct_answer) { bg='#EAF3DE'; border='#639922'; color='#3B6D11' }
              else if (opt === sel)          { bg='#FCEBEB'; border='#E24B4A'; color='#A32D2D' }
            } else if (opt === sel)          { bg='var(--accent-light)'; border='var(--accent)'; color='var(--accent-dark)' }

            return (
              <div key={oi} onClick={() => pick(opt)} style={{
                padding:'8px 12px', borderRadius:8,
                border:`0.5px solid ${border}`, background:bg, color,
                cursor: revealed ? 'default' : 'pointer',
                display:'flex', alignItems:'center', gap:10, transition:'all 0.13s',
              }}>
                <span style={{
                  width:22, height:22, borderRadius:5, flexShrink:0,
                  background:'rgba(255,255,255,0.7)', border:`0.5px solid ${border}`,
                  display:'flex', alignItems:'center', justifyContent:'center',
                  fontSize:10, fontFamily:'Syne', fontWeight:700,
                }}>{LETTERS[oi]}</span>
                <span style={{ fontSize:12, flex:1 }}>{opt}</span>
                {revealed && opt === q.correct_answer && <CheckCircle size={13} color="#3B6D11" />}
                {revealed && opt === sel && opt !== q.correct_answer && <XCircle size={13} color="#A32D2D" />}
              </div>
            )
          })}
        </div>

        <div style={{ display:'flex', gap:6, alignItems:'center' }}>
          <Badge color={CAT_COLOR[q.category] || 'gray'}>{q.category || 'conceptual'}</Badge>
          <Badge color={q.difficulty === 'easy' ? 'green' : q.difficulty === 'hard' ? 'red' : 'amber'}>
            {q.difficulty || 'medium'}
          </Badge>
          {revealed && q.explanation && (
            <button onClick={() => setShowExp(s => !s)} style={{
              marginLeft:'auto', fontSize:11, fontFamily:'Syne', color:'var(--text3)',
              background:'none', border:'none', cursor:'pointer', display:'flex', alignItems:'center', gap:4,
            }}>
              Explanation {showExp ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            </button>
          )}
        </div>

        {showExp && revealed && q.explanation && (
          <div style={{
            marginTop:8, padding:'8px 12px', background:'var(--bg2)',
            borderRadius:8, border:'0.5px solid var(--border)',
            fontSize:11, color:'var(--text2)', lineHeight:1.75,
          }}>
            {q.explanation}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function DescCard({ q, index }) {
  const [ans, setAns]    = useState('')
  const [hint, setHint]  = useState(false)

  return (
    <Card style={{ marginBottom:12 }}>
      <CardBody>
        <div style={{ display:'flex', gap:10, marginBottom:12 }}>
          <div style={{
            width:26, height:26, borderRadius:6,
            background:'var(--purple-light)', border:'0.5px solid var(--purple)',
            display:'flex', alignItems:'center', justifyContent:'center',
            fontFamily:'Syne', fontSize:11, fontWeight:700, flexShrink:0, color:'var(--purple-dark)',
          }}>{index+1}</div>
          <p style={{ fontSize:13, fontFamily:'Syne', fontWeight:500, lineHeight:1.55, margin:0 }}>
            {q.question_text}
          </p>
        </div>

        <textarea
          value={ans} onChange={e => setAns(e.target.value)}
          placeholder="Write your answer here…"
          style={{
            width:'100%', minHeight:85, padding:'8px 11px',
            borderRadius:8, border:'0.5px solid var(--border2)',
            background:'var(--bg2)', color:'var(--text)',
            fontSize:12, fontFamily:'Inter', lineHeight:1.7,
            resize:'vertical', outline:'none',
          }}
        />

        <div style={{ marginTop:8, display:'flex', gap:6, alignItems:'center' }}>
          <Badge color={CAT_COLOR[q.category] || 'purple'}>{q.category || 'descriptive'}</Badge>
          {q.correct_answer && (
            <button onClick={() => setHint(h => !h)} style={{
              fontSize:11, fontFamily:'Syne', color:'var(--text3)',
              background:'none', border:'none', cursor:'pointer',
            }}>{hint ? 'Hide hint' : 'Show hint'}</button>
          )}
        </div>

        {hint && q.correct_answer && (
          <div style={{
            marginTop:8, padding:'7px 11px', background:'var(--amber-light)',
            borderRadius:8, border:'0.5px solid var(--amber)',
            fontSize:11, color:'var(--amber-dark)', lineHeight:1.7,
          }}>
            <strong style={{ fontFamily:'Syne' }}>Hint: </strong>{q.correct_answer}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

export default function QuestionsPage() {
  const { docId }  = useParams()
  const navigate   = useNavigate()
  const { docs }   = useDocuments()
  const doneDocs   = docs.filter(d => d.status === 'done')

  const [selDoc,   setSelDoc]   = useState(docId || '')
  const [qType,    setQType]    = useState('mixed')
  const [diff,     setDiff]     = useState('mixed')
  const [numQ,     setNumQ]     = useState(10)
  const [questions,setQuestions]= useState([])
  const [loading,  setLoading]  = useState(false)

  useEffect(() => { if (docId) setSelDoc(docId) }, [docId])
  useEffect(() => { if (selDoc) load() }, [selDoc])

  const load = useCallback(async (regen = false) => {
    if (!selDoc) return
    setLoading(true)
    try {
      if (selDoc === 'all') {
        const results = await Promise.all(doneDocs.map(async doc => {
          let qs = regen ? [] : await getQuestions(Number(doc.id))
          if (!qs.length) qs = await generateQuestions(Number(doc.id), null, 'mixed', numQ, diff)
          return qs.map(q => ({ ...q, _docName: doc.original_name }))
        }))
        setQuestions(results.flat())
      } else {
        let qs = regen ? [] : await getQuestions(Number(selDoc))
        if (!qs.length) qs = await generateQuestions(Number(selDoc), null, 'mixed', numQ, diff)
        const doc = doneDocs.find(d => d.id === Number(selDoc))
        setQuestions(qs.map(q => ({ ...q, _docName: doc?.original_name })))
      }
    } catch (e) { toast.error(e.message) }
    finally { setLoading(false) }
  }, [selDoc, numQ, diff, doneDocs])

  const mcqs  = questions.filter(q => q.question_type === 'mcq')
  const descs = questions.filter(q => q.question_type === 'descriptive')
  const shown = qType === 'mcq' ? mcqs : qType === 'descriptive' ? descs : questions

  return (
    <div>
      <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:'1rem' }}>
        <Select
          value={selDoc}
          onChange={v => { setSelDoc(v); if (v !== 'all') navigate(`/questions/${v}`); setQuestions([]) }}
          options={[
            { value: '', label: 'Select a document…' },
            ...(doneDocs.length > 1 ? [{ value: 'all', label: 'All Documents (Session)' }] : []),
            ...doneDocs.map(d => ({ value: String(d.id), label: d.original_name }))
          ]}
        />
        <SegmentedControl
          options={[{value:'mixed',label:'Mixed'},{value:'mcq',label:'MCQ'},{value:'descriptive',label:'Descriptive'}]}
          value={qType} onChange={setQType}
        />
        <Select value={diff} onChange={setDiff} options={[
          {value:'mixed',label:'Mixed difficulty'},
          {value:'easy',label:'Easy'},
          {value:'medium',label:'Medium'},
          {value:'hard',label:'Hard'},
        ]} />
        <Btn size="sm" onClick={() => load(true)} disabled={loading || !selDoc} style={{ marginLeft:'auto' }}>
          <RefreshCw size={11} /> Regenerate
        </Btn>
      </div>

      {selDoc && (
        <div style={{ fontSize:12, color:'var(--text3)', marginBottom:'0.875rem' }}>
          {shown.length} question{shown.length !== 1 ? 's' : ''} ·
          {mcqs.length} MCQ · {descs.length} descriptive
        </div>
      )}

      {!selDoc && <EmptyState icon="❓" title="Select a document" />}

      {loading && (
        <div style={{ display:'flex', gap:10, alignItems:'center', color:'var(--text3)', fontSize:13, padding:'2rem', justifyContent:'center' }}>
          <Spinner size={20} /> Generating questions…
        </div>
      )}

      {!loading && selDoc && shown.length === 0 && (
        <EmptyState title="No questions yet" action={<Btn variant="primary" onClick={() => load(true)}>Generate</Btn>} />
      )}

      {!loading && shown.map((q, i) => {
        const showDocHeader = selDoc === 'all' && (i === 0 || shown[i - 1]._docName !== q._docName);
        return (
          <React.Fragment key={q.id || i}>
            {showDocHeader && (
              <div style={{ margin: '20px 0 10px 0', padding: '4px 10px', background: 'var(--bg2)', borderRadius: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--text2)', border: '1px solid var(--border)' }}>
                {q._docName}
              </div>
            )}
            {q.question_type === 'mcq'
              ? <MCQCard q={q} index={i} />
              : <DescCard q={q} index={i} />}
          </React.Fragment>
        )
      })}
    </div>
  )
}
