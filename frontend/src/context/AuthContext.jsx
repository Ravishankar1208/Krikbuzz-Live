import { createContext, useContext, useEffect, useState } from 'react'
import api from '../services/api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let isMounted = true

    async function loadCurrentUser() {
      try {
        const { data } = await api.get('/auth/me')
        if (isMounted) setUser(data.user)
      } catch (error) {
        if (isMounted && error.response?.status !== 401) {
          setAuthError(
            error.response?.data?.message || 'Unable to check your sign-in status.'
          )
        }
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    loadCurrentUser()
    return () => {
      isMounted = false
    }
  }, [])

  async function login(credentials) {
    const { data } = await api.post('/auth/login', credentials)
    setUser(data.user)
    setAuthError('')
    return data.user
  }

  async function signup(details) {
    const { data } = await api.post('/auth/signup', details)
    if (data?.user) {
      setUser(data.user)
    }
    setAuthError('')
    return data
  }

  async function verifySignupOtp(details) {
    const { data } = await api.post('/auth/verify-signup-otp', details)
    setUser(data.user)
    setAuthError('')
    return data.user
  }

  async function resendSignupOtp(details) {
    const { data } = await api.post('/auth/resend-signup-otp', details)
    return data
  }

  async function logout() {
    try {
      await api.post('/auth/logout')
    } finally {
      setUser(null)
      setAuthError('')
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        authError,
        login,
        signup,
        verifySignupOtp,
        resendSignupOtp,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
