import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'

const navigationLinks = [
  { label: 'Home', to: '/', section: '/' },
  { label: 'Matches', to: '/matches/demo', section: '/matches/' },
  { label: 'Predictions', to: '/predictions/overview', section: '/predictions/' },
  { label: 'Leaderboard', to: '/leaderboard/overall', section: '/leaderboard/' },
  { label: 'Fan Chat', to: '/chat/general', section: '/chat/' },
  { label: 'Ask AI', to: '/ask/match', section: '/ask/' },
  { label: 'Login', to: '/login', section: '/login', isButton: true },
]

export default function Navbar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const { pathname } = useLocation()
  const { user, isLoading, logout } = useAuth()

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
            {navigationLinks.map((link) => (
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
