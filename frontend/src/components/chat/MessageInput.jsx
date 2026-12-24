const MAX_MESSAGE_LENGTH = 500

export default function MessageInput({
  value,
  onChange,
  onSubmit,
  isSending,
}) {
  const trimmedValue = value.trim()

  return (
    <form onSubmit={onSubmit} className="border-t border-slate-100 p-4 sm:px-6">
      <label htmlFor="chat-message-input" className="sr-only">
        Write a chat message
      </label>
      <div className="flex items-end gap-2 sm:gap-3">
        <textarea
          id="chat-message-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={MAX_MESSAGE_LENGTH}
          rows={2}
          placeholder="Share your thoughts about the match…"
          className="max-h-32 min-h-12 flex-1 resize-y rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm leading-5 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50"
          disabled={isSending}
        />
        <button
          type="submit"
          disabled={isSending || !trimmedValue}
          className="min-h-12 shrink-0 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700"
        >
          {isSending ? 'Sending…' : 'Send'}
        </button>
      </div>
      <p className="mt-2 text-right text-xs text-slate-500" aria-live="polite">
        {value.length}/{MAX_MESSAGE_LENGTH}
      </p>
    </form>
  )
}
