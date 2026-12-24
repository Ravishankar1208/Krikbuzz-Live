export default function AIAnswer({ answer, answerSource, loading, error }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Answer</p>
      {loading ? (
        <p className="mt-3 text-sm text-slate-600" role="status">Analyzing verified match data…</p>
      ) : error ? (
        <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>
      ) : answer ? (
        <>
          <p className="mt-2 text-xs font-semibold text-slate-500">
            {answerSource === 'ai'
              ? 'AI answer · grounded in verified match data'
              : answerSource === 'fallback'
                ? 'Data-only fallback · AI provider unavailable'
                : 'Verified-data answer'}
          </p>
          <p className="mt-3 text-base leading-7 text-slate-800">{answer}</p>
        </>
      ) : (
        <p className="mt-3 text-sm leading-6 text-slate-500">
          Ask a match question to see an answer based only on stored cricket data.
        </p>
      )}
    </section>
  )
}
