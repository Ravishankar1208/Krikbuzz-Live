import { Fragment } from 'react'

function getInningsLabel(innings) {
  const ordinal = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }[innings]
  return ordinal ? `${ordinal} Innings` : `Innings ${innings ?? '—'}`
}

function getDeliveryLabel(event) {
  if (event.wicket?.isWicket || event.isWicket) return 'Wicket'
  if (event.deliveryType === 'wide') return 'Wide'
  if (event.deliveryType === 'no-ball') return 'No-ball'
  if (event.deliveryType === 'bye') return 'Bye'
  if (event.deliveryType === 'leg-bye') return 'Leg-bye'
  if (event.totalRuns === 6) return 'Six'
  if (event.totalRuns === 4) return 'Four'
  if (event.totalRuns === 0) return 'Dot ball'
  return `${event.totalRuns ?? event.batterRuns ?? 0} run${event.totalRuns === 1 ? '' : 's'}`
}

function getExtrasLabel(extras = {}) {
  if (typeof extras === 'string' || typeof extras === 'number') return extras

  return [
    extras.wides > 0 && `Wd ${extras.wides}`,
    extras.noBalls > 0 && `Nb ${extras.noBalls}`,
    extras.byes > 0 && `B ${extras.byes}`,
    extras.legByes > 0 && `Lb ${extras.legByes}`,
    extras.penalty > 0 && `P ${extras.penalty}`,
  ].filter(Boolean).join(' · ')
}

export default function BallByBall({ events = [] }) {
  const orderedEvents = [...events].sort((left, right) => left.seq - right.seq)
  const latestSeq = orderedEvents.length > 0
    ? orderedEvents[orderedEvents.length - 1].seq
    : null

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white shadow-sm"
      aria-labelledby="ball-by-ball-heading"
    >
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#2563EB]">
          Delivery timeline
        </p>
        <h2
          id="ball-by-ball-heading"
          className="mt-1 text-lg font-bold text-slate-900"
        >
          Ball by ball
        </h2>
      </div>

      {orderedEvents.length > 0 ? (
        <ol className="divide-y divide-slate-100" aria-label="Ball-by-ball events">
          {orderedEvents.map((event, index) => {
            const isWicket = Boolean(event.wicket?.isWicket || event.isWicket)
            const extrasLabel = getExtrasLabel(event.extras)
            const overNumber = event.overNumber ?? (
              event.overIndex == null ? null : event.overIndex + 1
            )
            const ballNumber = event.legalBallNumber ?? event.ballNumber
            const deliveryLabel = getDeliveryLabel(event)
            const deliveryStyle = isWicket
              ? 'bg-rose-100 text-rose-700'
              : event.deliveryType === 'wide'
                ? 'bg-amber-100 text-amber-800'
                : event.deliveryType === 'no-ball'
                  ? 'bg-orange-100 text-orange-800'
                  : event.totalRuns === 4
                    ? 'bg-[#2563EB] text-white'
                    : event.totalRuns === 6
                      ? 'bg-[#0B1B3A] text-white'
                      : 'bg-[#F8FAFC] text-[#172033]'

            return (
              <Fragment key={event.seq}>
                {(index === 0 || orderedEvents[index - 1].innings !== event.innings) && (
                  <li className="bg-slate-50 px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-600 sm:px-6">
                    {getInningsLabel(event.innings)}
                  </li>
                )}
                <li
                  className={`flex gap-3 px-5 py-4 sm:gap-4 sm:px-6 ${
                    event.seq === latestSeq ? 'bg-[#F8FAFC]' : ''
                  }`}
                >
                  <div className="flex w-20 shrink-0 flex-col items-center text-center">
                    <span className="text-xs font-semibold text-slate-500">
                      Over {overNumber ?? '—'}
                    </span>
                    <span className="mt-1 text-xs text-slate-600">
                      Ball {ballNumber ?? '—'}
                    </span>
                    <span className="mt-1 text-[10px] text-slate-600">
                      Seq {event.seq}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${deliveryStyle}`}>
                        {deliveryLabel}
                      </span>
                      {event.seq === latestSeq && (
                        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#2563EB]">
                          Latest
                        </span>
                      )}
                      {isWicket && (
                        <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-bold uppercase text-rose-700">
                          Wicket
                        </span>
                      )}
                      {extrasLabel && (
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                          Extras: {extrasLabel}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-sm text-slate-600">
                      Runs scored:{' '}
                      <span className="font-semibold text-[#172033]">
                        {event.totalRuns ?? event.runs ?? 'Not available'}
                      </span>
                    </p>
                    {isWicket && (event.wicket?.playerOut || event.wicket?.kind) && (
                      <p className="mt-1 text-xs font-medium text-rose-700">
                        {event.wicket.playerOut || event.batter || 'Batter'} out
                        {event.wicket.kind ? ` · ${event.wicket.kind}` : ''}
                      </p>
                    )}
                    {event.batter && event.bowler && (
                      <p className="mt-1 text-xs text-slate-500">
                        {event.batter} · {event.bowler}
                      </p>
                    )}
                  </div>
                </li>
              </Fragment>
            )
          })}
        </ol>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-slate-500 sm:px-6">
          Detailed ball-by-ball delivery data is unavailable from the provider for this fixture.
        </p>
      )}
    </section>
  )
}
