import { defineEventHandler, getHeader, setHeader } from 'h3'

function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw)
    return []
  return raw
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
}

export default defineEventHandler((event) => {
  const path = event.path || ''
  if (!path.startsWith('/api/'))
    return

  const origin = getHeader(event, 'origin')
  const allowedOrigins = parseAllowedOrigins(process.env.NUXT_CORS_ALLOWED_ORIGINS)

  let allowOrigin = ''
  if (allowedOrigins.includes('*')) {
    allowOrigin = '*'
  }
  else if (origin && allowedOrigins.includes(origin)) {
    allowOrigin = origin
  }
  else if (origin && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) {
    // Allow local development frontends by default
    allowOrigin = origin
  }

  if (allowOrigin) {
    setHeader(event, 'Access-Control-Allow-Origin', allowOrigin)
    setHeader(event, 'Vary', 'Origin')
    setHeader(event, 'Access-Control-Allow-Methods', 'GET, OPTIONS')
    setHeader(event, 'Access-Control-Allow-Headers', 'Content-Type, Authorization')
    setHeader(event, 'Access-Control-Max-Age', '86400')
  }

  if (event.method === 'OPTIONS') {
    event.node.res.statusCode = 204
    return ''
  }
})
