// routes/market.js
const express = require('express');
const { getMarketProfile, getMarketHistory } = require('../../controllers/marketProfileController');
const requireInternalJwt = require('../../middlewares/requireInternalJwt');

const router = express.Router();

router.get('/profile', requireInternalJwt, getMarketProfile);
router.get('/history', requireInternalJwt, getMarketHistory);

module.exports = router;
