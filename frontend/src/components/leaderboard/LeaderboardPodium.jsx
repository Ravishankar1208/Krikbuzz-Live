const medalStyles = {
  1: {
    medal: 'bg-amber-100 text-amber-800',
    card: 'border-amber-300 bg-gradient-to-br from-amber-50 to-white shadow-amber-100',
    order: 'sm:order-2',
    label: 'Gold',
  },
  2: {
    medal: 'bg-slate-200 text-slate-700',
    card: 'border-slate-300 bg-gradient-to-br from-slate-50 to-white',
    order: 'sm:order-1 sm:mt-8',
    label: 'Silver',
  },
  3: {
    medal: 'bg-orange-100 text-orange-800',
    card: 'border-orange-300 bg-gradient-to-br from-orange-50 to-white',
    order: 'sm:order-3 sm:mt-8',
    label: 'Bronze',
  },
}

export default function LeaderboardPodium({ entries = [] }) {
  const topEntries = entries.slice(0, 3)
  if (topEntries.length === 0) return null

  return (
    <section aria-labelledby="leaderboard-podium-heading" className="mb-7">
      <div className="mb-4">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
          The podium
        </p>
        <h2 id="leaderboard-podium-heading" className="mt-1 text-xl font-black text-slate-950">
          Top players
        </h2>
      </div>
      <div className={`grid grid-cols-1 gap-3 ${topEntries.length === 1 ? 'sm:mx-auto sm:max-w-sm' : 'sm:grid-cols-3'}`}>
        {topEntries.map((entry) => {
          const style = medalStyles[entry.rank]
          return (
            <article
              key={entry.userId}
              className={`rounded-2xl border p-5 shadow-sm ${style.card} ${style.order}`}
            >
              <div className="flex items-start justify-between gap-3">
                <span className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-sm font-black ${style.medal}`}>
                  #{entry.rank}
                </span>
                <span className="rounded-full bg-white/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-600">
                  {style.label}
                </span>
              </div>
              <p className="mt-5 truncate text-lg font-extrabold text-slate-950">
                {entry.username || 'Player'}
              </p>
              <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Rank {entry.rank}
              </p>
              <p className="mt-4 text-3xl font-black tabular-nums text-[#0B1B3A]">
                {entry.totalPoints}
                <span className="ml-2 text-sm font-bold text-slate-500">points</span>
              </p>
            </article>
          )
        })}
      </div>
    </section>
  )
}
