import React from 'react'
import { Layers } from 'lucide-react'

export default function LoadingScreen({ message = 'Loading…' }) {
  return (
    <div style={{
      position: 'fixed', inset: 0,
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      background: 'var(--bg)', zIndex: 999,
      gap: 16,
    }}>
      <div style={{
        width: 48, height: 48, background: 'var(--accent)',
        borderRadius: 12, display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        animation: 'pulse 1.8s ease-in-out infinite',
      }}>
        <Layers size={24} color="white" />
      </div>
      <div style={{
        fontFamily: 'Syne, sans-serif', fontSize: 14,
        fontWeight: 600, color: 'var(--text2)',
      }}>
        {message}
      </div>
      <style>{`@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:0.7;transform:scale(0.95)}}`}</style>
    </div>
  )
}
