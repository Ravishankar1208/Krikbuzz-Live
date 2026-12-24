import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import api from '../../services/api.js'

const navigationLinks = [
  { label: 'Home', to: '/', section: '/' },
  { label: 'Matches', to: '/matches', section: '/matches' },
  { label: 'Predictions', to: '/predictions/overview', section: '/predictions/' },
  { label: 'Leaderboard', to: '/leaderboard/overall', section: '/leaderboard/' },
  { label: 'Fan Chat', to: '/chat/demo', section: '/chat/' },
  { label: 'Ask AI', to: '/ask/demo', section: '/ask/' },
  { label: 'Admin', to: '/admin', section: '/admin' },
  { label: 'Login', to: '/login', section: '/login', isButton: true },
]

export default function Navbar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [preferredMatchId, setPreferredMatchId] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const { pathname } = useLocation()
  const { user, isLoading, logout } = useAuth()

  useEffect(() => {
    let active = true
    api.get('/matches', { params: { limit: 1, page: 1 } })
      .then(({ data }) => {
        if (!active) return
        const firstMatch = Array.isArray(data.matches) ? data.matches[0] : null
        setPreferredMatchId(firstMatch?.matchId || null)
      })
      .catch(() => {
        if (active) setPreferredMatchId(null)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const term = searchTerm.trim()
    if (term.length < 2) {
      setSearchResults([])
      setSearchLoading(false)
      return undefined
    }

    let active = true
    setSearchLoading(true)
    const timer = window.setTimeout(() => {
      api.get('/matches', { params: { search: term, limit: 5, page: 1 } })
        .then(({ data }) => {
          if (active) setSearchResults(Array.isArray(data.matches) ? data.matches : [])
        })
        .catch(() => {
          if (active) setSearchResults([])
        })
        .finally(() => {
          if (active) setSearchLoading(false)
        })
    }, 300)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [searchTerm])

  const dynamicNavigationLinks = preferredMatchId
    ? navigationLinks.map((link) => {
        if (link.label === 'Predictions') return { ...link, to: `/predictions/${preferredMatchId}` }
        if (link.label === 'Leaderboard') return { ...link, to: `/leaderboard/${preferredMatchId}` }
        if (link.label === 'Fan Chat') return { ...link, to: `/chat/${preferredMatchId}` }
        if (link.label === 'Ask AI') return { ...link, to: `/ask/${preferredMatchId}` }
        return link
      })
    : navigationLinks.map((link) => (
        ['Predictions', 'Leaderboard', 'Fan Chat', 'Ask AI'].includes(link.label)
          ? { ...link, to: '/' }
          : link
      ))

  function isLinkActive(link) {
    if (link.section === '/') {
      return pathname === '/'
    }

    return link.section.endsWith('/')
      ? pathname.startsWith(link.section)
      : pathname === link.section
  }

  function getLinkClass(link) {
    const isActive = isLinkActive(link)

    if (link.isButton) {
      return `inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition ${
        isActive
          ? 'bg-blue-500 text-white'
          : 'bg-blue-600 text-white hover:bg-blue-500'
      }`
    }

    return `block rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? 'bg-white/10 text-white'
        : 'text-slate-300 hover:bg-white/5 hover:text-white'
    }`
  }

  function closeMenu() {
    setIsMenuOpen(false)
  }

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout()
      closeMenu()
    } catch (error) {
      setLogoutError(
        error.response?.data?.message || 'Unable to log out. Please try again.'
      )
    }
  }

  return (
    <header className="relative z-20 border-b border-white/10 bg-slate-950 text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link
          to="/"
          onClick={closeMenu}
          className="flex items-center gap-2 text-lg font-bold tracking-tight"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-400 text-sm font-black text-slate-950">
            K
          </span>
          <span>
            Krikbuzz <span className="text-emerald-400">Live</span>
          </span>
        </Link>

        <div className="relative order-3 w-full md:order-none md:w-72">
          <label htmlFor="navbar-match-search" className="sr-only">Search matches</label>
          <input
            id="navbar-match-search"
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search teams or series"
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-400 focus:border-emerald-300"
          />
          {searchTerm.trim().length >= 2 && (
            <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              {searchLoading ? (
                <p className="px-4 py-3 text-sm text-slate-500" role="status">Searching…</p>
              ) : searchResults.length > 0 ? (
                <ul>
                  {searchResults.map((match) => (
                    <li key={match.matchId}>
                      <Link
                        to={`/matches/${encodeURIComponent(match.matchId)}`}
                        onClick={() => {
                          setSearchTerm('')
                          setSearchResults([])
                          closeMenu()
                        }}
                        className="block px-4 py-3 text-slate-900 hover:bg-slate-50"
                      >
                        <span className="block text-sm font-semibold">
                          {(match.teams || []).map((team) => team.name).filter(Boolean).join(' vs ') || 'Match'}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          {[match.tournament || match.seriesName, match.status].filter(Boolean).join(' · ')}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-3 text-sm text-slate-500">No matching matches</p>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className="rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-white/5 md:hidden"
          aria-expanded={isMenuOpen}
          aria-controls="primary-navigation"
          onClick={() => setIsMenuOpen(!isMenuOpen)}
        >
          {isMenuOpen ? 'Close' : 'Menu'}
        </button>

        <nav
          id="primary-navigation"
          aria-label="Main navigation"
          className={`${isMenuOpen ? 'block' : 'hidden'} absolute inset-x-0 top-full border-b border-white/10 bg-slate-950 px-4 pb-4 md:static md:block md:border-0 md:bg-transparent md:p-0`}
        >
          <ul className="flex flex-col gap-1 md:flex-row md:items-center">
            {dynamicNavigationLinks
              .filter((link) => link.label !== 'Admin' || user?.role === 'admin')
              .map((link) => (
              <li key={link.label}>
                {link.label === 'Login' && isLoading ? (
                  <span className="block px-3 py-2 text-sm text-slate-400" role="status">
                    Checking session…
                  </span>
                ) : link.label === 'Login' && user ? (
                  <div className="flex items-center gap-2 px-3 py-2 md:px-0 md:py-0">
                    <span className="max-w-32 truncate text-sm text-slate-300" title={user.name}>
                      Hi, {user.name}
                    </span>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="inline-flex items-center justify-center rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
                    >
                      Log out
                    </button>
                  </div>
                ) : (
                  <Link
                    to={link.to}
                    onClick={closeMenu}
                    className={getLinkClass(link)}
                    aria-current={isLinkActive(link) ? 'page' : undefined}
                  >
                    {link.label}
                  </Link>
                )}
              </li>
              ))}
          </ul>
          {logoutError && (
            <p className="mt-2 text-sm text-red-300" role="alert">
              {logoutError}
            </p>
          )}
        </nav>
      </div>
    </header>
  )
}
