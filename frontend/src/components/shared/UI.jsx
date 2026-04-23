import React from 'react'

/* ── Card ─────────────────────────────────────────────────────────── */
export function Card({ children, style }) {
  return (
    <div style={{
      background:'#fff', border:'0.5px solid var(--border)',
      borderRadius:12, overflow:'hidden', ...style,
    }}>
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, action }) {
  return (
    <div style={{
      padding:'0.75rem 1.125rem',
      borderBottom:'0.5px solid var(--border)',
      background:'var(--bg2)',
      display:'flex', alignItems:'center', justifyContent:'space-between', gap:12,
    }}>
      <div>
        <div style={{ fontFamily:'Syne', fontSize:13, fontWeight:600 }}>{title}</div>
        {subtitle && <div style={{ fontSize:11, color:'var(--text3)', marginTop:1 }}>{subtitle}</div>}
      </div>
      {action && <div style={{ flexShrink:0 }}>{action}</div>}
    </div>
  )
}

export function CardBody({ children, style }) {
  return <div style={{ padding:'1.125rem', ...style }}>{children}</div>
}

/* ── Button ───────────────────────────────────────────────────────── */
export function Btn({ children, onClick, variant='default', size='md', disabled, style, type='button' }) {
  const sizes = { sm:{padding:'4px 11px',fontSize:11}, md:{padding:'7px 15px',fontSize:13}, lg:{padding:'10px 20px',fontSize:14} }
  const variants = {
    default: { background:'#fff', borderColor:'var(--border2)', color:'var(--text)' },
    primary: { background:'var(--accent)', borderColor:'var(--accent-dark)', color:'#fff' },
    ghost:   { background:'transparent', borderColor:'transparent', color:'var(--text2)' },
    danger:  { background:'#FCEBEB', borderColor:'#E24B4A', color:'#A32D2D' },
    amber:   { background:'var(--amber-light)', borderColor:'var(--amber)', color:'var(--amber-dark)' },
  }
  return (
    <button
      type={type} onClick={onClick} disabled={disabled}
      style={{
        fontFamily:'Syne', fontWeight:500, cursor: disabled ? 'not-allowed':'pointer',
        border:'0.5px solid', borderRadius:8, transition:'all 0.13s',
        display:'inline-flex', alignItems:'center', justifyContent:'center', gap:6,
        opacity: disabled ? 0.5 : 1,
        ...sizes[size], ...variants[variant], ...style,
      }}
    >
      {children}
    </button>
  )
}

/* ── Badge ────────────────────────────────────────────────────────── */
export function Badge({ children, color='gray' }) {
  const colors = {
    gray:   { bg:'var(--bg3)',        text:'var(--text2)' },
    green:  { bg:'#EAF3DE',          text:'#3B6D11' },
    amber:  { bg:'#FAEEDA',          text:'#854F0B' },
    red:    { bg:'#FCEBEB',          text:'#A32D2D' },
    blue:   { bg:'#E6F1FB',          text:'#0C447C' },
    purple: { bg:'#EEEDFE',          text:'#3C3489' },
    teal:   { bg:'#E1F5EE',          text:'#085041' },
    coral:  { bg:'#FAECE7',          text:'#4A1B0C' },
  }
  const c = colors[color] || colors.gray
  return (
    <span style={{
      padding:'2px 8px', borderRadius:5, fontSize:10,
      fontFamily:'Syne', fontWeight:600,
      background:c.bg, color:c.text, display:'inline-block',
    }}>
      {children}
    </span>
  )
}

/* ── Spinner ──────────────────────────────────────────────────────── */
export function Spinner({ size=16 }) {
  return (
    <div style={{
      width:size, height:size,
      border:`2px solid var(--border2)`,
      borderTopColor:'var(--accent)',
      borderRadius:'50%',
      animation:'spin 0.7s linear infinite',
      display:'inline-block', flexShrink:0,
    }} />
  )
}

/* ── ProgressBar ──────────────────────────────────────────────────── */
export function ProgressBar({ value, max=100, color='var(--accent)' }) {
  const pct = Math.min(100, Math.max(0, (value/max)*100))
  return (
    <div style={{ height:4, background:'var(--bg3)', borderRadius:2, overflow:'hidden' }}>
      <div style={{ height:'100%', width:`${pct}%`, background:color, borderRadius:2, transition:'width 0.4s ease' }} />
    </div>
  )
}

/* ── EmptyState ───────────────────────────────────────────────────── */
export function EmptyState({ icon, title, subtitle, action }) {
  return (
    <div style={{ textAlign:'center', padding:'3rem 2rem', color:'var(--text3)' }}>
      {icon && <div style={{ fontSize:34, marginBottom:12 }}>{icon}</div>}
      <div style={{ fontFamily:'Syne', fontSize:15, fontWeight:600, color:'var(--text2)', marginBottom:5 }}>{title}</div>
      {subtitle && <div style={{ fontSize:12, lineHeight:1.65, maxWidth:320, margin:'0 auto' }}>{subtitle}</div>}
      {action && <div style={{ marginTop:'1.125rem' }}>{action}</div>}
    </div>
  )
}

/* ── Input / Select ───────────────────────────────────────────────── */
export function Input({ value, onChange, placeholder, style, onKeyDown, type='text' }) {
  return (
    <input
      type={type} value={value} onChange={e => onChange(e.target.value)}
      placeholder={placeholder} onKeyDown={onKeyDown}
      style={{
        padding:'7px 11px', borderRadius:8,
        border:'0.5px solid var(--border2)',
        background:'#fff', color:'var(--text)', fontSize:13,
        fontFamily:'Inter', outline:'none', width:'100%',
        transition:'border-color 0.13s', ...style,
      }}
    />
  )
}

export function Select({ value, onChange, options, style }) {
  return (
    <select
      value={value} onChange={e => onChange(e.target.value)}
      style={{
        padding:'7px 11px', borderRadius:8,
        border:'0.5px solid var(--border2)',
        background:'#fff', color:'var(--text)', fontSize:13,
        fontFamily:'Inter', outline:'none', cursor:'pointer', ...style,
      }}
    >
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

/* ── DocSelector ──────────────────────────────────────────────────── */
export function DocSelector({ docs, value, onChange }) {
  if (!docs.length) return (
    <div style={{ fontSize:12, color:'var(--text3)', padding:'7px 11px', background:'var(--bg2)', borderRadius:8, border:'0.5px solid var(--border)' }}>
      No processed documents
    </div>
  )
  return (
    <Select
      value={value || ''}
      onChange={onChange}
      options={[
        { value:'', label:'Select document…' },
        ...docs.map(d => ({ value:String(d.id), label:d.original_name }))
      ]}
      style={{ minWidth:200 }}
    />
  )
}

/* ── StatCard ─────────────────────────────────────────────────────── */
export function StatCard({ label, value, color='var(--text)' }) {
  return (
    <div style={{ background:'var(--bg2)', borderRadius:10, padding:'0.75rem 1rem', textAlign:'center' }}>
      <div style={{ fontSize:22, fontWeight:500, fontFamily:'Syne', color }}>{value}</div>
      <div style={{ fontSize:10, color:'var(--text3)', textTransform:'uppercase', letterSpacing:0.5, marginTop:2 }}>{label}</div>
    </div>
  )
}

/* ── SegmentedControl ─────────────────────────────────────────────── */
export function SegmentedControl({ options, value, onChange }) {
  return (
    <div style={{
      display:'flex', gap:3, background:'var(--bg2)',
      padding:3, borderRadius:8, border:'0.5px solid var(--border)',
    }}>
      {options.map(o => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          style={{
            padding:'4px 13px', borderRadius:6, fontSize:11,
            fontFamily:'Syne', fontWeight:500, cursor:'pointer', border:'none',
            background: value === o.value ? '#fff' : 'transparent',
            color: value === o.value ? 'var(--text)' : 'var(--text3)',
            boxShadow: value === o.value ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
            transition:'all 0.13s',
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
