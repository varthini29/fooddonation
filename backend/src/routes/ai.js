const express = require('express');
const { authenticate } = require('../middleware/auth');
const { uploadImage } = require('../middleware/upload');
const { analyzeFoodImage, CATEGORY_META } = require('../services/aiRecognitionService');
const { storeFoodImage } = require('../services/storageService');

const router = express.Router();

// GET /api/ai/categories
router.get('/categories', (req, res) => {
  const categories = Object.entries(CATEGORY_META).map(([key, meta]) => ({
    value: key,
    label_en: meta.label_en,
    label_ta: meta.label_ta,
    default_shelf_life_hours: meta.shelf_life_hours,
  }));
  res.json({ categories });
});

// POST /api/ai/recognize
router.post('/recognize', authenticate, uploadImage.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload a food image to analyze.' });
    }
    const hint = req.body?.hint || '';
    const prediction = await analyzeFoodImage(req.file, hint);
    const stored = await storeFoodImage(req.file);

    return res.json({
      prediction,
      image_url: stored ? stored.url : null,
      storage_provider: stored ? stored.provider : 'none',
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
