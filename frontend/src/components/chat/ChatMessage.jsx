function formatTime(createdAt) {
  const date = new Date(createdAt)
  return Number.isNaN(date.getTime())
    ? 'Time unavailable'
    : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)
}

export default function ChatMessage({
  message,
  isOwn,
  isAdmin,
  deleting,
  onDelete,
}) {
  const removed = message.moderationStatus === 'removed'
  const flagged = message.moderationStatus === 'flagged'
  const canDelete = !removed && (isOwn || isAdmin)

  return (
    <li className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
      <article className={`max-w-[92%] min-w-0 rounded-2xl border px-3.5 py-3 sm:max-w-[82%] ${
        isOwn
          ? 'border-emerald-200 bg-emerald-50'
          : 'border-slate-200 bg-white'
      }`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="max-w-48 truncate text-sm font-bold text-slate-900">
            {message.username || 'Fan'}
          </span>
          <time className="text-xs text-slate-500" dateTime={message.createdAt}>
            {formatTime(message.createdAt)}
          </time>
          {flagged && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
              Held for review
            </span>
          )}
          {removed && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
              Removed
            </span>
          )}
        </div>
        <p className={`mt-2 break-words text-sm leading-6 [overflow-wrap:anywhere] ${
          removed ? 'italic text-slate-500' : 'whitespace-pre-wrap text-slate-700'
        }`}>
          {message.message}
        </p>
        {removed && message.moderatedBy && (
          <p className="mt-1 text-xs text-slate-500">Removed by a moderator.</p>
        )}
        {flagged && (
          <p className="mt-2 text-xs text-amber-800">
            This message is visible only to you and moderators while it is reviewed.
          </p>
        )}
        {canDelete && (
          <button
            type="button"
            className="mt-2 rounded px-1 py-1 text-xs font-semibold text-rose-700 underline decoration-rose-300 underline-offset-2 hover:text-rose-900 disabled:cursor-wait disabled:opacity-60"
            onClick={() => onDelete(message._id)}
            disabled={deleting}
          >
            {deleting ? 'Removing…' : isAdmin && !isOwn ? 'Remove message' : 'Delete'}
          </button>
        )}
      </article>
    </li>
  )
}
