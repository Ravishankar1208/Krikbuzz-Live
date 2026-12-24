const express = require('express')
const { askMatch } = require('../controllers/aiController')

const router = express.Router()
router.post('/matches/:id/ask', askMatch)

module.exports = router
