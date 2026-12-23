function getConnectionLabel(status) {
  if (status === 'connected') return 'Connected'
  if (status === 'connecting') return 'Connecting'
  if (status === 'reconnecting') return 'Reconnecting'
  return 'Offline'
}

export default function ChatHeader({ matchName, connectionStatus }) {
  const connected = connectionStatus === 'connected'
  const reconnecting = connectionStatus === 'reconnecting' || connectionStatus === 'connecting'

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">
          Fan interaction
        </p>
        <h2 id="live-chat-heading" className="mt-1 text-lg font-bold text-slate-900">
          Live Chat
        </h2>
        <p className="mt-1 max-w-xl truncate text-sm text-slate-500">{matchName}</p>
      </div>
      <span
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
          connected
            ? 'bg-emerald-50 text-emerald-800'
            : reconnecting
              ? 'bg-amber-50 text-amber-800'
              : 'bg-slate-100 text-slate-600'
        }`}
        role="status"
        aria-live="polite"
      >
        <span className={`h-2 w-2 rounded-full ${
          connected ? 'bg-emerald-500' : reconnecting ? 'bg-amber-500' : 'bg-slate-400'
        }`} />
        {getConnectionLabel(connectionStatus)}
      </span>
    </div>
  )
}
