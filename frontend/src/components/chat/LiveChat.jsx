import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import api from '../../services/api.js'
import ChatHeader from './ChatHeader.jsx'
import MessageInput from './MessageInput.jsx'
import MessageList from './MessageList.jsx'

const PAGE_SIZE = 30

function compareMessages(left, right) {
  const timeDifference = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
  return timeDifference || String(left._id).localeCompare(String(right._id))
}

function mergeMessages(current, incoming) {
  const messagesById = new Map(current.map((message) => [message._id, message]))
  for (const message of incoming) {
    if (message && typeof message._id === 'string') {
      messagesById.set(message._id, { ...messagesById.get(message._id), ...message })
    }
  }
  return Array.from(messagesById.values()).sort(compareMessages)
}

export default function LiveChat({
  matchId,
  matchName,
  connectionStatus,
  registerSocketHandlers,
}) {
  const { user, isLoading: authLoading } = useAuth()
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasOlder, setHasOlder] = useState(false)
  const [olderCursor, setOlderCursor] = useState(null)
  const [draft, setDraft] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const latestMessageRef = useRef(null)
  const loadingOlderRef = useRef(false)
  const sendingRef = useRef(false)
  const syncingRef = useRef(false)
  const historyLoadedRef = useRef(false)
  const connectionStatusRef = useRef(connectionStatus)
  const pendingMessageRef = useRef({ key: null, text: null })

  useEffect(() => {
    connectionStatusRef.current = connectionStatus
  }, [connectionStatus])

  const updateLatestCursor = useCallback((incoming) => {
    if (!incoming.length) return
    const newest = [...incoming].sort(compareMessages).at(-1)
    if (
      newest?._id &&
      (!latestMessageRef.current || compareMessages(newest, latestMessageRef.current) > 0)
    ) {
      latestMessageRef.current = newest
    }
  }, [])

  const handleRealtimeMessage = useCallback((message) => {
    if (message.matchId !== matchId || !message._id) return
    if (!user && message.moderationStatus === 'flagged') return
    setMessages((current) => mergeMessages(current, [message]))
    updateLatestCursor([message])
  }, [matchId, updateLatestCursor, user])

  const syncAfterReconnect = useCallback(async () => {
    if (!user || !historyLoadedRef.current || syncingRef.current) return
    syncingRef.current = true
    setError('')
    try {
      let cursor = latestMessageRef.current?._id || null
      let hasNewerMessages = true

      while (hasNewerMessages) {
        const params = { limit: PAGE_SIZE }
        if (cursor) params.after = cursor
        const { data } = await api.get(
          `/chat/${encodeURIComponent(matchId)}/messages`,
          { params }
        )
        const incoming = data.messages || []
        setMessages((current) => mergeMessages(current, incoming))
        updateLatestCursor(incoming)

        if (!cursor) {
          hasNewerMessages = false
        } else {
          hasNewerMessages = Boolean(data.hasMore)
          if (data.nextCursor) cursor = data.nextCursor
          else if (incoming.length) cursor = incoming[incoming.length - 1]._id
          else hasNewerMessages = false
        }
      }
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'Chat could not be synchronized. Reconnecting will retry.'
      )
    } finally {
      syncingRef.current = false
    }
  }, [matchId, updateLatestCursor, user])

  useEffect(() => {
    if (typeof registerSocketHandlers !== 'function') return undefined
    return registerSocketHandlers({
      onMessage: handleRealtimeMessage,
      onOpen: syncAfterReconnect,
    })
  }, [handleRealtimeMessage, registerSocketHandlers, syncAfterReconnect])

  useEffect(() => {
    let active = true
    setMessages([])
    setHasOlder(false)
    setOlderCursor(null)
    latestMessageRef.current = null
    syncingRef.current = false
    historyLoadedRef.current = false

    if (authLoading) return () => { active = false }
    if (!user) {
      setLoading(false)
      return () => { active = false }
    }

    async function loadLatest() {
      setLoading(true)
      setError('')
      try {
        const { data } = await api.get(
          `/chat/${encodeURIComponent(matchId)}/messages`,
          { params: { limit: PAGE_SIZE } }
        )
        if (!active) return
        const initialMessages = data.messages || []
        setMessages((current) => mergeMessages(current, initialMessages))
        setHasOlder(Boolean(data.hasMore))
        setOlderCursor(data.nextCursor || null)
        updateLatestCursor(initialMessages)
        historyLoadedRef.current = true
        if (connectionStatusRef.current === 'connected') {
          void syncAfterReconnect()
        }
      } catch (requestError) {
        if (active) {
          setError(
            requestError.response?.data?.message ||
            'Chat history could not be loaded.'
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadLatest()
    return () => { active = false }
  }, [authLoading, matchId, user])

  async function loadOlderMessages() {
    if (!user || !olderCursor || loadingOlderRef.current) return
    loadingOlderRef.current = true
    setLoadingOlder(true)
    setError('')
    try {
      const { data } = await api.get(
        `/chat/${encodeURIComponent(matchId)}/messages`,
        { params: { limit: PAGE_SIZE, before: olderCursor } }
      )
      const olderMessages = data.messages || []
      setMessages((current) => mergeMessages(current, olderMessages))
      setHasOlder(Boolean(data.hasMore))
      setOlderCursor(data.nextCursor || null)
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'Older messages could not be loaded.'
      )
    } finally {
      loadingOlderRef.current = false
      setLoadingOlder(false)
    }
  }

  function updateDraft(value) {
    setDraft(value)
    if (pendingMessageRef.current.text !== value.trim()) {
      pendingMessageRef.current = { key: null, text: null }
    }
  }

  async function submitMessage(event) {
    event.preventDefault()
    if (!user || sendingRef.current) return
    const message = draft.trim()
    if (!message) {
      setError('Enter a message before sending.')
      return
    }

    sendingRef.current = true
    setIsSending(true)
    setError('')
    setNotice('')
    try {
      if (pendingMessageRef.current.text !== message) {
        pendingMessageRef.current = {
          key: globalThis.crypto?.randomUUID?.() || null,
          text: message,
        }
      }
      const clientMessageId = pendingMessageRef.current.key
      if (!clientMessageId) {
        throw new Error('Secure message submission is unavailable in this browser.')
      }
      const { data } = await api.post(
        `/chat/${encodeURIComponent(matchId)}/messages`,
        { message },
        { headers: { 'Idempotency-Key': clientMessageId } }
      )
      if (!data.success || !data.message?._id) {
        throw new Error('The server returned an invalid chat response.')
      }
      setMessages((current) => mergeMessages(current, [data.message]))
      updateLatestCursor([data.message])
      setDraft('')
      pendingMessageRef.current = { key: null, text: null }
      setNotice(data.message.moderationStatus === 'flagged'
        ? 'Your message was held for moderator review.'
        : 'Message sent.')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        requestError.message ||
        'Your message could not be sent.'
      )
    } finally {
      sendingRef.current = false
      setIsSending(false)
    }
  }

  async function removeMessage(messageId) {
    if (!user || deletingId) return
    setDeletingId(messageId)
    setError('')
    setNotice('')
    try {
      const { data } = await api.delete(`/chat/messages/${encodeURIComponent(messageId)}`)
      setMessages((current) => mergeMessages(current, [data.message]))
      setNotice('Message removed.')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'The message could not be removed.'
      )
    } finally {
      setDeletingId('')
    }
  }

  return (
    <section
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      aria-labelledby="live-chat-heading"
    >
      <ChatHeader matchName={matchName} connectionStatus={connectionStatus} />
      {error && (
        <p className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:mx-6" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mx-4 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 sm:mx-6" role="status">
          {notice}
        </p>
      )}
      <MessageList
        messages={messages}
        currentUserId={user?.id}
        isAdmin={user?.role === 'admin'}
        loading={loading || authLoading}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        deletingId={deletingId}
        onLoadOlder={loadOlderMessages}
        onDelete={removeMessage}
      />
      {authLoading ? (
        <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-500" role="status">
          Checking your sign-in…
        </p>
      ) : user ? (
        <MessageInput
          value={draft}
          onChange={updateDraft}
          onSubmit={submitMessage}
          isSending={isSending}
        />
      ) : (
        <div className="border-t border-slate-100 px-5 py-4 sm:px-6">
          <p className="text-sm text-slate-600">
            Sign in to join the conversation.
          </p>
          <Link
            to="/login"
            className="mt-3 inline-flex rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
          >
            Sign in to chat
          </Link>
        </div>
      )}
    </section>
  )
}
