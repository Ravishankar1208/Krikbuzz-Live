import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import AIAnswer from '../components/ai/AIAnswer.jsx'
import AskMatchBox from '../components/ai/AskMatchBox.jsx'
import api from '../services/api.js'

const examples = [
  'Who is the top scorer?',
  'What is the current score?',
  'What is the current run rate?',
  'How many wickets have fallen?',
  'How many runs were scored in the previous over?',
  'What happened on the last ball?',
]

export default function AskMatch() {
  const { id: routeId } = useParams()
  const id = routeId || 'demo'
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [answerSource, setAnswerSource] = useState('')
  const [matchName, setMatchName] = useState('')
  const [matchLoading, setMatchLoading] = useState(true)
  const [matchFound, setMatchFound] = useState(false)

  useEffect(() => {
    let active = true
    setMatchLoading(true)
    setMatchName('')
    setMatchFound(false)
    setError('')
    setAnswer('')
    setAnswerSource('')
    api.get(`/matches/${encodeURIComponent(id)}`)
      .then(({ data }) => {
        if (!active) return
        const match = data.match
        setMatchFound(Boolean(match))
        setMatchName(
          (match?.teams || []).map((team) => team.name).filter(Boolean).join(' vs ') ||
          'Selected match'
        )
      })
      .catch((requestError) => {
        if (!active) return
        setMatchName('')
          setMatchFound(false)
        setError(
          requestError.response?.data?.message ||
          `Selected match "${id}" could not be found.`
        )
      })
      .finally(() => {
        if (active) setMatchLoading(false)
      })
    return () => {
      active = false
    }
  }, [id])

  async function handleSubmit(event) {
    event.preventDefault()
    if (!matchFound && !matchLoading) {
      setError(`Selected match "${id}" could not be found.`)
      return
    }
    const trimmed = question.trim()
    if (!trimmed) {
      setError('Enter a question before asking Match AI.')
      return
    }
    setLoading(true)
    setError('')
    setAnswer('')
    setAnswerSource('')
    try {
      const { data } = await api.post(
        `/matches/${encodeURIComponent(id)}/ask`,
        { question: trimmed }
      )
      setAnswer(data.answer || '')
      setAnswerSource(data.source || 'verified-data')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'The match question could not be answered.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-full bg-slate-50">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <header>
          <p className="text-sm font-semibold text-blue-700">
            Match AI · {matchLoading ? 'Loading selected match…' : (matchName || id)}
          </p>
          <p className="mt-1 text-xs font-medium text-slate-500">
            Match ID: {id}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
            Ask the Match
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
            Match AI explains verified facts from stored match and ball data. If AI is unavailable,
            a clearly labelled data-only answer is provided.
          </p>
        </header>
        <div className="mt-7 space-y-5">
          <AskMatchBox
            question={question}
            onQuestionChange={setQuestion}
            onSubmit={handleSubmit}
            isLoading={loading}
            examples={examples}
            onExampleSelect={setQuestion}
          />
          <AIAnswer
            answer={answer}
            answerSource={answerSource}
            loading={loading}
            error={error}
          />
        </div>
      </div>
    </div>
  )
}
