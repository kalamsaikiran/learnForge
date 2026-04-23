import axios from 'axios'

// Base API instance - 30s timeout for normal calls
const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

// Response interceptor - extract data or throw clean error
api.interceptors.response.use(
  r => r.data,
  e => {
    if (e.code === 'ECONNABORTED') {
      return Promise.reject(new Error('Request timed out. The server may be busy.'))
    }
    if (!e.response) {
      return Promise.reject(new Error('Cannot connect to server. Is the backend running?'))
    }
    const msg = e.response?.data?.detail || e.response?.data?.message || e.message || 'Request failed'
    return Promise.reject(new Error(msg))
  }
)

// ── Upload (separate axios instance with long timeout for large files) ──
export const uploadFiles = (formData, onProgress) =>
  axios.post('/api/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000,   // 2 min for file transfer only (not processing)
    onUploadProgress: onProgress,
  }).then(r => r.data).catch(e => {
    if (e.code === 'ECONNABORTED') throw new Error('Upload timed out. Try a smaller file.')
    const msg = e.response?.data?.detail || e.message || 'Upload failed'
    throw new Error(msg)
  })

// ── Upload status (fast poll) ──
export const getUploadStatus = (id) =>
  api.get(`/upload/status/${id}`)

// ── Sessions ──
export const getSessions = () => api.get('/sessions')
export const getSession  = (sid) => api.get(`/sessions/${sid}`)

// ── Documents ──
export const getDocuments   = () => api.get('/documents')
export const getDocument    = (id) => api.get(`/documents/${id}`)
export const deleteDocument = (id) => api.delete(`/documents/${id}`)
export const getPages       = (id) => api.get(`/pages/${id}`)
export const getChunks      = (id) => api.get(`/chunks/${id}`)

// ── Summaries (longer timeout - runs ML model) ──
const mlApi = axios.create({ baseURL: '/api', timeout: 120000 })
mlApi.interceptors.response.use(r => r.data, e => {
  if (e.code === 'ECONNABORTED') return Promise.reject(new Error('Summarization timed out. Try a shorter document.'))
  return Promise.reject(new Error(e.response?.data?.detail || e.message || 'Request failed'))
})

export const summarizeFull  = (docId, sessionId, length = 'medium') =>
  mlApi.post('/summarize/full', { document_id: docId || undefined, session_id: sessionId || undefined, length })
export const summarizeTopic = (docId, sessionId, topic, length = 'medium') =>
  mlApi.post('/summarize/topic', { document_id: docId || undefined, session_id: sessionId || undefined, topic, length })
export const summarizePage  = (docId, pageNumber) =>
  mlApi.post('/summarize/page', { document_id: docId, page_number: pageNumber })
export const summarizeChunk = (docId) =>
  mlApi.post('/summarize/chunk', { document_id: docId })
export const getSummaries   = (id) => api.get(`/summaries/${id}`)
export const getTopics      = (id) => api.get(`/topics/${id}`)

// ── Questions ──
export const generateQuestions = (docId, sessionId, qType = 'mixed', num = 10, difficulty = 'mixed') =>
  mlApi.post('/questions', {
    document_id: docId || undefined,
    session_id: sessionId || undefined,
    question_type: qType, num_questions: num, difficulty,
  })
export const getQuestions = (id, type) =>
  api.get(`/questions/${id}${type ? `?question_type=${type}` : ''}`)

// ── Flashcards ──
export const generateFlashcards = (docId, sessionId, num = 20) =>
  mlApi.post('/flashcards', { document_id: docId || undefined, session_id: sessionId || undefined, num_cards: num })
export const getFlashcards = (id) => api.get(`/flashcards/${id}`)

// ── Mindmap ──
export const generateMindmap = (docId, sessionId) =>
  mlApi.post('/mindmap', { document_id: docId || undefined, session_id: sessionId || undefined })
export const getMindmap = (id) => api.get(`/mindmap/${id}`)

// ── Concepts ──
export const generateConceptLinks = (docIds, sessionId, threshold = 0.65) =>
  mlApi.post('/concept-links', {
    document_ids: docIds || undefined,
    session_id: sessionId || undefined,
    threshold,
  })
export const getConceptLinks = (id) => api.get(`/concept-links/${id}`)

// ── Video ──
export const processVideoUrl = (url, sessionId) =>
  api.post('/video', { url, session_id: sessionId || undefined })
export const getVideoStatus  = (id) => api.get(`/video/status/${id}`)
export const getVideoSummary = (id, length = 'medium') =>
  mlApi.get(`/video/${id}/summary?length=${length}`)
export const getVideos = () => api.get('/videos')

// ── Ollama / Models ──
export const getOllamaStatus  = () => api.get('/ollama/status')
export const getModelsStatus  = () => api.get('/models/status')
