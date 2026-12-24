export default function LeaderboardTable({ entries = [], currentUserId }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-left">
        <thead className="bg-slate-50">
          <tr>
            <th scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-500 sm:px-6">
              Rank
            </th>
            <th scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-500 sm:px-6">
              Player name
            </th>
            <th scope="col" className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wide text-slate-500 sm:px-6">
              Total points
            </th>
            <th scope="col" className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wide text-slate-500 sm:px-6">
              Correct predictions
            </th>
            <th scope="col" className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wide text-slate-500 sm:px-6">
              Total predictions
            </th>
            <th scope="col" className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wide text-slate-500 sm:px-6">
              Accuracy
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {entries.map((entry) => {
            const isCurrentUser = entry.userId === currentUserId
            return (
              <tr
                key={entry.userId}
                className={isCurrentUser ? 'bg-emerald-50/70' : 'hover:bg-slate-50'}
              >
                <td className="whitespace-nowrap px-4 py-4 text-sm font-bold text-slate-900 sm:px-6">
                  <span className="inline-flex min-w-8 items-center justify-center rounded-full bg-slate-100 px-2 py-1">
                    {entry.rank}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-sm font-semibold text-slate-900 sm:px-6">
                  {entry.username || 'Unnamed user'}
                  {isCurrentUser && (
                    <span className="ml-2 rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                      You
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-right text-sm font-bold text-[#0B1B3A] sm:px-6">
                  {entry.totalPoints}
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-right text-sm text-slate-700 sm:px-6">
                  {entry.correctPredictions}
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-right text-sm text-slate-700 sm:px-6">
                  {entry.totalPredictions}
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-right text-sm font-semibold text-slate-700 sm:px-6">
                  {entry.accuracyPercentage}%
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
