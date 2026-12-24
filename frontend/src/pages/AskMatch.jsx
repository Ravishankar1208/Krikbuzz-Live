import { useState } from 'react'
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
  const id = routeId === 'match' ? 'demo' : routeId
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [answerSource, setAnswerSource] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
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
          <p className="text-sm font-semibold text-blue-700">Match AI · {id}</p>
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
