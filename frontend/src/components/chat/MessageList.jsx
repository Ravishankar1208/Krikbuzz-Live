import { useLayoutEffect, useRef } from 'react'
import ChatMessage from './ChatMessage.jsx'

export default function MessageList({
  messages,
  currentUserId,
  isAdmin,
  loading,
  hasOlder,
  loadingOlder,
  deletingId,
  onLoadOlder,
  onDelete,
}) {
  const listRef = useRef(null)
  const nearBottomRef = useRef(true)
  const preserveScrollRef = useRef(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return

    if (preserveScrollRef.current) {
      const { scrollHeight, scrollTop } = preserveScrollRef.current
      list.scrollTop = scrollTop + list.scrollHeight - scrollHeight
      preserveScrollRef.current = null
    } else if (nearBottomRef.current) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages])

  async function loadOlder() {
    const list = listRef.current
    if (!list || loadingOlder) return
    preserveScrollRef.current = {
      scrollHeight: list.scrollHeight,
      scrollTop: list.scrollTop,
    }
    await onLoadOlder()
  }

  function updateScrollPosition(event) {
    const list = event.currentTarget
    nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 72
  }

  return (
    <div
      ref={listRef}
      onScroll={updateScrollPosition}
      className="flex h-80 min-h-56 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-4 sm:h-96 sm:px-6"
      role="region"
      aria-label="Match chat messages"
    >
      {hasOlder && (
        <button
          type="button"
          className="mx-auto rounded-lg px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
          onClick={loadOlder}
          disabled={loadingOlder}
        >
          {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
        </button>
      )}
      {loading ? (
        <p className="m-auto flex items-center gap-2 text-sm text-slate-500" role="status">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-600" />
          Loading chat…
        </p>
      ) : messages.length === 0 ? (
        <p className="m-auto max-w-sm text-center text-sm leading-6 text-slate-500">
          No messages yet. Start the conversation with other fans.
        </p>
      ) : (
        <ol
          className="mt-auto flex flex-col gap-3"
          role="log"
          aria-label="Live chat messages"
          aria-live="polite"
          aria-relevant="additions"
          aria-atomic="false"
        >
          {messages.map((message) => (
            <ChatMessage
              key={message._id}
              message={message}
              isOwn={message.userId === String(currentUserId)}
              isAdmin={isAdmin}
              deleting={deletingId === message._id}
              onDelete={onDelete}
            />
          ))}
        </ol>
      )}
    </div>
  )
}
