import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../services/api.js'

const footerLinks = [
  { label: 'Home', to: '/' },
  { label: 'Matches', to: '/matches' },
  { label: 'Predictions', to: '/predictions/overview' },
  { label: 'Leaderboard', to: '/leaderboard/overall' },
  { label: 'Fan Chat', to: '/chat/demo' },
  { label: 'Ask AI', to: '/ask/demo' },
]

export default function Footer() {
  const [preferredMatchId, setPreferredMatchId] = useState(null)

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

  const dynamicFooterLinks = preferredMatchId
    ? footerLinks.map((link) => {
        if (link.label === 'Predictions') return { ...link, to: `/predictions/${preferredMatchId}` }
        if (link.label === 'Leaderboard') return { ...link, to: `/leaderboard/${preferredMatchId}` }
        if (link.label === 'Fan Chat') return { ...link, to: `/chat/${preferredMatchId}` }
        if (link.label === 'Ask AI') return { ...link, to: `/ask/${preferredMatchId}` }
        return link
      })
    : footerLinks.map((link) => (
        ['Predictions', 'Leaderboard', 'Fan Chat', 'Ask AI'].includes(link.label)
          ? { ...link, to: '/' }
          : link
      ))

  return (
    <footer className="bg-slate-950 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 lg:px-8">
        <div>
          <Link to="/" className="text-lg font-bold text-white">
            Krikbuzz <span className="text-emerald-400">Live</span>
          </Link>
          <p className="mt-3 max-w-md text-sm leading-6 text-slate-400">
            A home for cricket fans to follow the game and connect with the community.
          </p>
        </div>

        <nav aria-label="Footer navigation">
          <h2 className="text-sm font-semibold text-white">Explore</h2>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {dynamicFooterLinks.map((link) => (
              <li key={link.label}>
                <Link
                  to={link.to}
                  className="text-sm text-slate-400 transition hover:text-emerald-300"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-white/10">
        <p className="mx-auto max-w-7xl px-4 py-4 text-xs text-slate-400 sm:px-6 lg:px-8">
          © {new Date().getFullYear()} Krikbuzz Live. All rights reserved.
        </p>
      </div>
    </footer>
  )
}
