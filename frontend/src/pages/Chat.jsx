import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import LiveChat from '../components/chat/LiveChat.jsx'
import api from '../services/api.js'
import useSocket from '../hooks/useSocket.js'

const CHAT_SOCKET_CHANNELS = ['chat']

export default function Chat() {
  const { id } = useParams()
  const [match, setMatch] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const chatHandlersRef = useRef(null)

  useEffect(() => {
    let active = true
    setMatch(null)
    setLoading(true)
    setError('')

    api.get(`/matches/${encodeURIComponent(id)}`)
      .then(({ data }) => {
        if (active) setMatch(data.match)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.message ||
            'This match chat could not be loaded.'
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [id])

  const registerChatSocketHandlers = useCallback((handlers) => {
    chatHandlersRef.current = handlers
    return () => {
      if (chatHandlersRef.current === handlers) chatHandlersRef.current = null
    }
  }, [])

  const handleChatMessage = useCallback((message) => {
    chatHandlersRef.current?.onMessage?.(message)
  }, [])

  const handleSocketOpen = useCallback(() => {
    chatHandlersRef.current?.onOpen?.()
  }, [])

  const connectionStatus = useSocket({
    matchId: id,
    since: 0,
    onChatMessage: handleChatMessage,
    onOpen: handleSocketOpen,
    channels: CHAT_SOCKET_CHANNELS,
    enabled: Boolean(match) && match.matchId === id && !loading,
  })

  return (
    <div className="min-h-full bg-[#F8FAFC]">
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#2563EB]">Fan Chat</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">
              {match?.teams?.map((team) => team.name).join(' vs ') || 'Match conversation'}
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Follow the match and talk cricket with other fans.
            </p>
          </div>
          {match && (
            <Link
              to={`/matches/${encodeURIComponent(id)}`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
            >
              Match centre
            </Link>
          )}
        </header>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600" role="status">
            Loading match chat…
          </div>
        ) : error ? (
          <section className="rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
            <h2 className="text-lg font-bold text-slate-900">Unable to load chat</h2>
            <p className="mt-2 text-sm text-rose-700">{error}</p>
            <Link
              to="/matches/demo"
              className="mt-4 inline-flex rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Open live match
            </Link>
          </section>
        ) : match ? (
          <LiveChat
            key={id}
            matchId={id}
            matchName={match.teams?.map((team) => team.name).join(' vs ') || 'Live match'}
            connectionStatus={connectionStatus}
            registerSocketHandlers={registerChatSocketHandlers}
          />
        ) : null}
      </div>
    </div>
  )
}
