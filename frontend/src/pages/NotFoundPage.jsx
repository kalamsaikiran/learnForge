import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Btn } from '../components/shared/UI'

export default function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <div style={{ textAlign: 'center', padding: '4rem 2rem' }}>
      <div style={{ fontSize: 56, marginBottom: '1rem' }}>🔍</div>
      <div style={{ fontFamily: 'Syne', fontSize: 22, fontWeight: 700, marginBottom: 8 }}>
        Page not found
      </div>
      <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: '2rem' }}>
        The page you're looking for doesn't exist.
      </div>
      <Btn variant="primary" onClick={() => navigate('/upload')}>Go to Upload</Btn>
    </div>
  )
}
