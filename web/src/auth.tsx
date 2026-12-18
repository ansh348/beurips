import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, setToken, getToken } from './api'

export type User = {
  user_id: number
  email: string
  first_name: string
  last_name: string
  user_type: 'admin' | 'researcher'
}

type AuthState = {
  user: User | null
  login: (email: string, password: string) => Promise<User>
  register: (data: Record<string, unknown>) => Promise<User>
  logout: () => void
}

const USER_KEY = 'beurips.user'
const AuthContext = createContext<AuthState>(null!)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    if (!getToken()) return null
    try { return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') } catch { return null }
  })

  useEffect(() => {
    const onLogout = () => { localStorage.removeItem(USER_KEY); setUser(null) }
    window.addEventListener('beurips:logout', onLogout)
    return () => window.removeEventListener('beurips:logout', onLogout)
  }, [])

  const accept = (r: { token: string; user: User }) => {
    setToken(r.token)
    localStorage.setItem(USER_KEY, JSON.stringify(r.user))
    setUser(r.user)
    return r.user
  }

  const value: AuthState = {
    user,
    login: async (email, password) => accept(await api.post('/auth/login', { email, password })),
    register: async data => accept(await api.post('/auth/register', data)),
    logout: () => {
      setToken(null)
      localStorage.removeItem(USER_KEY)
      setUser(null)
    },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
