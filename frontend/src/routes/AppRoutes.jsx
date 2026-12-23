import { Navigate, Route, Routes } from 'react-router-dom'
import AdminDashboard from '../pages/AdminDashboard.jsx'
import AskMatch from '../pages/AskMatch.jsx'
import Chat from '../pages/Chat.jsx'
import Home from '../pages/Home.jsx'
import Leaderboard from '../pages/Leaderboard.jsx'
import Login from '../pages/Login.jsx'
import MatchPage from '../pages/MatchPage.jsx'
import NotFound from '../pages/NotFound.jsx'
import Predictions from '../pages/Predictions.jsx'
import PredictionOverview from '../pages/PredictionOverview.jsx'
import Signup from '../pages/Signup.jsx'

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/matches/overview" element={<Navigate to="/matches/demo" replace />} />
      <Route path="/matches/:id" element={<MatchPage />} />
      <Route path="/predictions/overview" element={<PredictionOverview />} />
      <Route path="/predictions/:id" element={<Predictions />} />
      <Route path="/leaderboard/:id" element={<Leaderboard />} />
      <Route path="/chat/general" element={<Navigate to="/chat/demo" replace />} />
      <Route path="/chat/:id" element={<Chat />} />
      <Route path="/ask/:id" element={<AskMatch />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/admin" element={<AdminDashboard />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
