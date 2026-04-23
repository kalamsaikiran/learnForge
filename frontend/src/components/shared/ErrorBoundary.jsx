import React from 'react'

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, info) {
    console.error('LearnForge error:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '3rem 2rem',
          textAlign: 'center',
          maxWidth: 480,
          margin: '4rem auto',
          border: '0.5px solid #E24B4A',
          borderRadius: 14,
          background: '#FCEBEB',
        }}>
          <div style={{ fontSize: 32, marginBottom: '1rem' }}>⚠️</div>
          <div style={{
            fontFamily: 'Syne, sans-serif', fontSize: 16, fontWeight: 700,
            color: '#A32D2D', marginBottom: 8,
          }}>
            Something went wrong
          </div>
          <div style={{ fontSize: 12, color: '#791F1F', marginBottom: '1.5rem', lineHeight: 1.6 }}>
            {this.state.error?.message || 'An unexpected error occurred.'}
          </div>
          <button
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              padding: '8px 20px', borderRadius: 8, border: '0.5px solid #E24B4A',
              background: '#fff', color: '#A32D2D', fontFamily: 'Syne, sans-serif',
              fontSize: 13, fontWeight: 600, cursor: 'pointer',
            }}
          >
            Try Again
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
