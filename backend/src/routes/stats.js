const express = require('express');
const { pool } = require('../config/db');

const router = express.Router();

// GET /api/stats/public
router.get('/public', async (req, res, next) => {
  try {
    const [[mealsRow]] = await pool.execute(
      `SELECT COALESCE(SUM(estimated_meals), 0) AS meals_rescued,
              COUNT(*) AS total_donations,
              SUM(CASE WHEN status IN ('available','requested') AND expiry_time > NOW() THEN 1 ELSE 0 END) AS active_listings
       FROM Food_Donations`
    );
    const [[ngoRow]] = await pool.execute(
      `SELECT COUNT(*) AS verified_ngos FROM NGOs WHERE verification_status = 'verified'`
    );
    const [[volRow]] = await pool.execute(
      `SELECT COUNT(*) AS active_volunteers FROM Volunteers`
    );
    const [[donorRow]] = await pool.execute(
      `SELECT COUNT(*) AS total_donors FROM Donors`
    );

    return res.json({
      meals_rescued: Number(mealsRow.meals_rescued) || 0,
      total_donations: Number(mealsRow.total_donations) || 0,
      active_listings: Number(mealsRow.active_listings) || 0,
      verified_ngos: Number(ngoRow.verified_ngos) || 0,
      active_volunteers: Number(volRow.active_volunteers) || 0,
      total_donors: Number(donorRow.total_donors) || 0,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
