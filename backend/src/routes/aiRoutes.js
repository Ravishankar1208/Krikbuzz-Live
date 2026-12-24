const express = require('express')
const { askMatch } = require('../controllers/aiController')
const { getAIConnectionStatus } = require('../services/aiService')

const router = express.Router()
router.get('/ai/status', async (_req, res) => {
  return res.status(200).json({
    success: true,
    ai: await getAIConnectionStatus(),
  })
})
router.post('/matches/:id/ask', askMatch)

module.exports = router
