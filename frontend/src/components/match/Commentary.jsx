import { useEffect, useRef, useState } from 'react'

function getInningsLabel(innings) {
  const ordinal = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }[innings]
  return ordinal ? `${ordinal} Innings` : 'Innings unavailable'
}

export default function Commentary({ entries = [], error = '' }) {
  const orderedEntries = [...entries].sort((left, right) => left.seq - right.seq)
  const latestEntry = orderedEntries.at(-1)
  const previousEntryRef = useRef(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState('')

  useEffect(() => {
    if (!latestEntry) return
    const key = `${latestEntry.seq}:${latestEntry.status}`
    if (previousEntryRef.current === null) {
      previousEntryRef.current = key
      return
    }
    if (previousEntryRef.current === key) return
    previousEntryRef.current = key
    if (latestEntry.status === 'ready') {
      setLiveAnnouncement(`New commentary: ${latestEntry.text || 'Commentary text unavailable.'}`)
    } else if (latestEntry.status === 'failed') {
      setLiveAnnouncement('Commentary is unavailable for the latest delivery.')
    }
  }, [latestEntry])

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white shadow-sm"
      aria-labelledby="commentary-heading"
    >
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
          Match updates
        </p>
        <h2
          id="commentary-heading"
          className="mt-1 text-lg font-bold text-slate-900"
        >
          Commentary
        </h2>
      </div>

      {error && (
        <p className="px-5 pt-4 text-sm text-rose-700 sm:px-6" role="status">
          {error}
        </p>
      )}
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </p>

      {orderedEntries.length > 0 ? (
        <ol className="divide-y divide-slate-100">
          {orderedEntries.map((entry) => {
            const overBall = entry.overNumber && entry.ballNumber
              ? `Over ${entry.overNumber}, ball ${entry.ballNumber}`
              : 'Delivery position unavailable'

            return (
              <li key={`${entry.matchId || 'match'}-${entry.seq}`} className="px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">
                    {getInningsLabel(entry.innings)} · {overBall}
                  </span>
                  {entry.status === 'pending' && (
                    <span className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">
                      Generating
                    </span>
                  )}
                  {entry.status === 'failed' && (
                    <span className="rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700">
                      Unavailable
                    </span>
                  )}
                  {entry.source === 'ai' && (
                    <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">
                      AI
                    </span>
                  )}
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-700">
                  {entry.status === 'pending'
                    ? 'Commentary is being generated for this delivery.'
                    : entry.status === 'failed'
                      ? 'Commentary is unavailable for this delivery.'
                      : entry.text || 'Commentary text unavailable.'}
                </p>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-slate-500 sm:px-6">
          Commentary will appear here when match updates are available.
        </p>
      )}
    </section>
  )
}
