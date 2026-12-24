import { useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../services/api.js'

export default function AdminDashboard() {
  const [isSimulating, setIsSimulating] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function simulateDelivery() {
    setIsSimulating(true)
    setMessage('')
    setError('')
    try {
      const { data } = await api.post('/matches/demo/simulate')
      setMessage(data.message || 'Demo delivery simulated.')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'The demo delivery could not be simulated.'
      )
    } finally {
      setIsSimulating(false)
    }
  }

  return (
    <div className="min-h-full bg-slate-50">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <header>
          <p className="text-sm font-semibold text-blue-700">Administrator tools</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
            Demo match controls
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            The synthetic demo simulator runs automatically. Use this control to add one
            delivery on demand during a project demonstration.
          </p>
        </header>

        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-bold text-slate-950">Harbour Hawks vs Metro Strikers</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            This action is restricted by server-side administrator authorization.
          </p>
          {error && (
            <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
              {message}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={simulateDelivery}
              disabled={isSimulating}
              className="rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-wait disabled:opacity-60"
            >
              {isSimulating ? 'Simulating…' : 'Simulate one delivery'}
            </button>
            <Link
              to="/matches/demo"
              className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
            >
              Open match centre
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
