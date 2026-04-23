import React, { useState, useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Upload, FileText, BookOpen, HelpCircle, CreditCard, GitBranch, Network, Youtube, Layers, FolderOpen } from 'lucide-react'

const NAV = [
  { to: '/upload',    icon: Upload,      label: 'Upload' },
  { to: '/documents', icon: FileText,    label: 'Documents' },
  { to: '/sessions',  icon: FolderOpen,  label: 'Sessions' },
  { to: '/video',     icon: Youtube,     label: 'Video URL' },
  { to: '/summary',   icon: BookOpen,    label: 'Summaries' },
  { to: '/questions', icon: HelpCircle,  label: 'Questions' },
  { to: '/flashcards',icon: CreditCard,  label: 'Flashcards' },
  { to: '/mindmap',   icon: GitBranch,   label: 'Mindmap' },
  { to: '/concepts',  icon: Network,     label: 'Concept Graph' },
]

function OllamaStatus() {
  const [status, setStatus] = useState(null)

  useEffect(() => {
    const check = async () => {
      try {
        const r = await fetch('/api/ollama/status', { signal: AbortSignal.timeout(4000) })
        const d = await r.json()
        setStatus(d.available ? (d.model || 'llama3') : false)
      } catch {
        setStatus(false)
      }
    }
    check()
    const t = setInterval(check, 30000)
    return () => clearInterval(t)
  }, [])

  const dot = status === null ? '#EF9F27' : status ? '#1D9E75' : '#E24B4A'
  const label = status === null ? 'Checking…' : status ? `Llama 3 ready` : 'Llama 3 offline'

  return (
    <div style={{ padding:'0.75rem 1.125rem', borderTop:'0.5px solid var(--border)' }}>
      <div style={{ fontSize:10, color:'var(--text3)', fontFamily:'DM Mono', marginBottom:4 }}>
        AI Engine
      </div>
      <div style={{ display:'flex', alignItems:'center', gap:6 }}>
        <div style={{ width:7, height:7, borderRadius:'50%', background:dot, flexShrink:0 }} />
        <span style={{ fontSize:10, fontFamily:'DM Mono', color:'var(--text2)' }}>{label}</span>
      </div>
      {status === false && (
        <div style={{ fontSize:9, color:'#A32D2D', marginTop:3, fontFamily:'DM Mono', lineHeight:1.4 }}>
          ollama pull llama3<br/>Using BART fallback
        </div>
      )}
      <div style={{ fontSize:9, color:'var(--text3)', marginTop:4, fontFamily:'DM Mono' }}>
        Embeddings: MiniLM · Whisper
      </div>
    </div>
  )
}

export default function Layout({ children }) {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const cur = NAV.find(n => location.pathname.startsWith(n.to))?.label || 'LearnForge'

  return (
    <div style={{ display:'flex', height:'100vh', overflow:'hidden' }}>
      {open && (
        <div onClick={() => setOpen(false)} style={{
          position:'fixed', inset:0, background:'rgba(0,0,0,0.35)', zIndex:40,
        }} />
      )}

      {/* Sidebar */}
      <aside style={{
        width: 210, flexShrink: 0,
        background: 'var(--bg2)',
        borderRight: '0.5px solid var(--border)',
        display: 'flex', flexDirection: 'column',
        position: 'fixed', top:0, left:0, bottom:0,
        zIndex: 50,
        transition: 'transform 0.2s',
      }}>
        {/* Logo */}
        <div style={{
          padding: '1.125rem 1.25rem',
          borderBottom: '0.5px solid var(--border)',
          display:'flex', alignItems:'center', gap:10,
        }}>
          <div style={{
            width:32, height:32, background:'var(--accent)', borderRadius:8,
            display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
          }}>
            <Layers size={17} color="white" />
          </div>
          <div>
            <div style={{ fontFamily:'Syne', fontWeight:700, fontSize:15, letterSpacing:-0.3 }}>LearnForge</div>
            <div style={{ fontSize:9, color:'var(--text3)', textTransform:'uppercase', letterSpacing:0.8 }}>AI Learning Assistant</div>
          </div>
        </div>

        {/* Nav links */}
        <nav style={{ padding:'0.625rem', flex:1, overflowY:'auto' }}>
          {NAV.map(({ to, icon: Icon, label }) => (
            <NavLink key={to} to={to} style={({ isActive }) => ({
              display:'flex', alignItems:'center', gap:9,
              padding:'7px 11px', borderRadius:7, marginBottom:2,
              fontSize:13, fontFamily:'Syne', fontWeight:500, textDecoration:'none',
              transition:'all 0.13s',
              background: isActive ? 'var(--accent-light)' : 'transparent',
              color: isActive ? 'var(--accent-dark)' : 'var(--text2)',
              border: isActive ? '0.5px solid var(--accent-mid)' : '0.5px solid transparent',
            })}>
              <Icon size={14} />
              {label}
            </NavLink>
          ))}
        </nav>

        <OllamaStatus />
      </aside>

      {/* Main */}
      <div style={{ marginLeft:210, flex:1, display:'flex', flexDirection:'column', overflow:'hidden', minWidth:0 }}>
        <header style={{
          height:50, borderBottom:'0.5px solid var(--border)',
          display:'flex', alignItems:'center', padding:'0 1.5rem',
          background:'var(--bg)', flexShrink:0, gap:12,
        }}>
          <h1 style={{ fontFamily:'Syne', fontSize:14, fontWeight:600, margin:0 }}>{cur}</h1>
        </header>
        <main style={{ flex:1, overflowY:'auto', padding:'1.375rem 1.5rem' }}>
          {children}
        </main>
      </div>

      <style>{`
        @media (max-width: 768px) {
          aside { transform: translateX(-100%); }
          div[style*="marginLeft:210"] { margin-left: 0 !important; }
        }
      `}</style>
    </div>
  )
}
