import axios from 'axios'

const api = axios.create({ baseURL: '/api' })

export const getPrompts = (params) => api.get('/prompts', { params })
export const createPrompt = (data) => api.post('/prompts', data)
export const updatePrompt = (id, data) => api.put(`/prompts/${id}`, data)
export const deletePrompt = (id) => api.delete(`/prompts/${id}`)
export const getStats = () => api.get('/stats')

export const importReddit = (url) => api.post('/import/reddit', { url })
export const importInstagramJson = (file) => {
  const form = new FormData()
  form.append('file', file)
  return api.post('/import/instagram-json', form)
}
export const extractFromImage = (file, source_url) => {
  const form = new FormData()
  form.append('file', file)
  if (source_url) form.append('source_url', source_url)
  return api.post('/import/image-extract', form)
}
export const extractFromText = (text, source, source_url) =>
  api.post('/import/text-extract', { text, source, source_url })

export const getJobs = () => api.get('/import/jobs')
export const getJob = (id) => api.get(`/import/jobs/${id}`)
export const startInstagramAuto = (session_cookie) =>
  api.post('/import/instagram-auto', { session_cookie })
export const stopJob = (id) => api.post(`/import/jobs/${id}/stop`)

export default api
