export default function AskMatchBox({
  question,
  onQuestionChange,
  onSubmit,
  isLoading,
  examples = [],
  onExampleSelect,
}) {
  return (
    <form onSubmit={onSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <label htmlFor="match-question" className="text-sm font-semibold text-slate-900">
        Ask a question
      </label>
      <textarea
        id="match-question"
        required
        aria-required="true"
        aria-describedby="match-question-hint"
        value={question}
        onChange={(event) => onQuestionChange(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        maxLength={500}
        rows={3}
        placeholder="Who is the top scorer?"
        className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
      <p id="match-question-hint" className="mt-2 text-xs text-slate-500">
        Ask about a stored score, player, over, or match result. Maximum 500 characters.
      </p>
      {examples.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {examples.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => onExampleSelect(example)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
            >
              {example}
            </button>
          ))}
        </div>
      )}
      <button
        type="submit"
        disabled={isLoading || !question.trim()}
        className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isLoading ? 'Checking stored match data…' : 'Ask Match'}
      </button>
    </form>
  )
}
