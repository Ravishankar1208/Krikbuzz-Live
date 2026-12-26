import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import AdminDashboard from '../pages/AdminDashboard.jsx'
import AskMatch from '../pages/AskMatch.jsx'
import Chat from '../pages/Chat.jsx'
import Home from '../pages/Home.jsx'
import Leaderboard from '../pages/Leaderboard.jsx'
import Login from '../pages/Login.jsx'
import MatchPage from '../pages/MatchPage.jsx'
import Matches from '../pages/Matches.jsx'
import NotFound from '../pages/NotFound.jsx'
import Predictions from '../pages/Predictions.jsx'
import PredictionOverview from '../pages/PredictionOverview.jsx'
import Signup from '../pages/Signup.jsx'

function AdminRoute({ children }) {
  const { user, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <p className="px-4 py-12 text-center text-sm text-slate-600" role="status">
        Checking administrator access…
      </p>
    )
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  }
  if (user.role !== 'admin') {
    return <Navigate to="/" replace />
  }
  return children
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/matches" element={<Matches />} />
      <Route path="/matches/overview" element={<Navigate to="/" replace />} />
      <Route path="/matches/:id" element={<MatchPage />} />
      <Route path="/predictions" element={<Navigate to="/predictions/demo" replace />} />
      <Route path="/leaderboard" element={<Navigate to="/leaderboard/overall" replace />} />
      <Route path="/predictions/overview" element={<PredictionOverview />} />
      <Route path="/predictions/:id" element={<Predictions />} />
      <Route path="/leaderboard/:id" element={<Leaderboard />} />
      <Route path="/fan-chat" element={<Navigate to="/chat/demo" replace />} />
      <Route path="/chat" element={<Navigate to="/chat/demo" replace />} />
      <Route path="/chat/general" element={<Navigate to="/" replace />} />
      <Route path="/chat/:id" element={<Chat />} />
      <Route path="/ask" element={<Navigate to="/ask/demo" replace />} />
      <Route path="/ask/match" element={<Navigate to="/" replace />} />
      <Route path="/ask/:id" element={<AskMatch />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route
        path="/admin"
        element={(
          <AdminRoute>
            <AdminDashboard />
          </AdminRoute>
        )}
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
