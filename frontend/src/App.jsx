import React from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import Layout        from './components/shared/Layout'
import ErrorBoundary from './components/shared/ErrorBoundary'
import UploadPage    from './pages/UploadPage'
import DocumentsPage from './pages/DocumentsPage'
import SummaryPage   from './pages/SummaryPage'
import QuestionsPage from './pages/QuestionsPage'
import FlashcardsPage from './pages/FlashcardsPage'
import MindmapPage   from './pages/MindmapPage'
import ConceptsPage  from './pages/ConceptsPage'
import VideoPage     from './pages/VideoPage'
import SessionsPage  from './pages/SessionsPage'
import NotFoundPage  from './pages/NotFoundPage'

export default function App() {
  return (
    <ErrorBoundary>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            fontFamily: "'DM Mono', monospace",
            fontSize: '12px',
            background: '#18180F',
            color: '#F8F7F4',
            border: '0.5px solid rgba(255,255,255,0.1)',
            borderRadius: '8px',
          },
          success: { iconTheme: { primary: '#1D9E75', secondary: '#F8F7F4' } },
          error:   { iconTheme: { primary: '#E24B4A', secondary: '#F8F7F4' } },
        }}
      />
      <Layout>
        <ErrorBoundary>
          <Routes>
            <Route path="/"                    element={<Navigate to="/upload" replace />} />
            <Route path="/upload"              element={<UploadPage />} />
            <Route path="/documents"           element={<DocumentsPage />} />
            <Route path="/sessions"            element={<SessionsPage />} />
            <Route path="/video"               element={<VideoPage />} />
            <Route path="/summary/:docId?"     element={<SummaryPage />} />
            <Route path="/questions/:docId?"   element={<QuestionsPage />} />
            <Route path="/flashcards/:docId?"  element={<FlashcardsPage />} />
            <Route path="/mindmap/:docId?"     element={<MindmapPage />} />
            <Route path="/concepts"            element={<ConceptsPage />} />
            <Route path="*"                    element={<NotFoundPage />} />
          </Routes>
        </ErrorBoundary>
      </Layout>
    </ErrorBoundary>
  )
}
