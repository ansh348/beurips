// A thin client for the BeurIPS API. Every response is JSON whose keys are the SQL column names.

export type Row = Record<string, any>

const TOKEN_KEY = 'beurips.token'

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))

async function request<T>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  let body: BodyInit | undefined
  if (init.form) body = init.form
  else if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(init.body)
  }
  const res = await fetch('/api' + path, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body })
  if (res.status === 401 && token) {
    setToken(null)
    window.dispatchEvent(new Event('beurips:logout'))
  }
  const type = res.headers.get('content-type') ?? ''
  const data = type.includes('json') ? await res.json() : await res.text()
  if (!res.ok) throw new ApiError(res.status, (data && (data as Row).error) || `Request failed (${res.status})`)
  return data as T
}

export const api = {
  get: <T = any>(path: string) => request<T>(path),
  post: <T = any>(path: string, body: unknown = {}) => request<T>(path, { method: 'POST', body }),
  put: <T = any>(path: string, body: unknown = {}) => request<T>(path, { method: 'PUT', body }),
  del: <T = any>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: <T = any>(path: string, form: FormData) => request<T>(path, { method: 'POST', form }),
}

/** Opens a paper version in a new tab (the download needs the bearer token, so it goes through a blob). */
export async function openPdf(paperId: number, versionNo: number) {
  const win = window.open('', '_blank')
  const res = await fetch(`/api/papers/${paperId}/versions/${versionNo}/file`, {
    headers: { Authorization: `Bearer ${getToken() ?? ''}` },
  })
  if (!res.ok) {
    win?.close()
    const data = await res.json().catch(() => ({}))
    throw new ApiError(res.status, data.error ?? 'Could not open the PDF.')
  }
  const url = URL.createObjectURL(await res.blob())
  if (win) win.location.href = url
  else window.location.href = url
}

/** Builds a query string from the non-empty values. */
export function qs(params: Record<string, unknown>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}
