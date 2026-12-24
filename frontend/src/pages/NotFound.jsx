import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <section className="mx-auto max-w-2xl px-4 py-20 text-center sm:px-6">
      <p className="text-sm font-bold uppercase tracking-[0.16em] text-blue-700">
        Page not found
      </p>
      <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-950">
        This page is outside the boundary
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        The link may be outdated, or the page may have moved.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        Return home
      </Link>
    </section>
  )
}
