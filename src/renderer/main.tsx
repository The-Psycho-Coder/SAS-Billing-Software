import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f3f6fb', padding: 24, fontFamily: '"Segoe UI", sans-serif' }}>
          <div style={{ maxWidth: 460, width: '100%', background: '#fff', border: '1px solid #dbe4f0', borderRadius: 12, padding: 28, boxShadow: '0 10px 30px rgba(20, 39, 67, .1)' }}>
            <h2 style={{ margin: '0 0 8px', color: '#142743', fontSize: 19 }}>Something interrupted the screen</h2>
            <p style={{ margin: '0 0 16px', color: '#475569', fontSize: 13.5, lineHeight: 1.5 }}>
              Your local database is completely safe. Reload the window to continue working in Koshadhyaksha.
            </p>
            <div style={{ fontSize: 12, color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 10px', marginBottom: 16 }}>
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ border: 0, background: '#225ec2', color: '#fff', fontWeight: 700, fontSize: 13, padding: '10px 18px', borderRadius: 7, cursor: 'pointer' }}
            >
              Reload Koshadhyaksha
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
