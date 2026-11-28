const express = require('express');

const requireInternalJwt = require('../../middlewares/requireInternalJwt');
const { createGoal, deleteGoal, getGoal, listGoals, updateGoal } = require('../../services/goals.service');
const { internalErrorBody } = require('../../utils/internalErrorBody');

const router = express.Router();

function getDb(req, res) {
  const db = req.app?.locals?.db;
  if (!db) {
    res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    return null;
  }
  return db;
}

function normalizeEmail(req) {
  const email = req.auth?.email || req.auth?.sub;
  return email ? String(email).trim().toLowerCase() : null;
}

function getGoalContext(req, res) {
  const emailNorm = normalizeEmail(req);
  if (!emailNorm) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }

  const db = getDb(req, res);
  if (!db) return null;
  return { db, emailNorm };
}

function handleGoalsError(res, error) {
  const statusCode = error?.statusCode || 500;
  if (statusCode < 500) {
    return res.status(statusCode).json({ error: error.message || 'Invalid goal request.' });
  }

  return res.status(500).json(internalErrorBody('goals API Error', error));
}

router.get('/', requireInternalJwt, async (req, res) => {
  const context = getGoalContext(req, res);
  if (!context) return null;

  try {
    const payload = await listGoals(context);
    return res.json(payload);
  } catch (error) {
    return handleGoalsError(res, error);
  }
});

router.post('/', requireInternalJwt, async (req, res) => {
  const context = getGoalContext(req, res);
  if (!context) return null;

  try {
    const goal = await createGoal({ ...context, input: req.body || {} });
    return res.status(201).json(goal);
  } catch (error) {
    return handleGoalsError(res, error);
  }
});

router.get('/:goalId', requireInternalJwt, async (req, res) => {
  const context = getGoalContext(req, res);
  if (!context) return null;

  try {
    const goal = await getGoal({ ...context, goalId: req.params.goalId });
    if (!goal) return res.status(404).json({ error: 'Goal not found.' });
    return res.json(goal);
  } catch (error) {
    return handleGoalsError(res, error);
  }
});

router.patch('/:goalId', requireInternalJwt, async (req, res) => {
  const context = getGoalContext(req, res);
  if (!context) return null;

  try {
    const goal = await updateGoal({
      ...context,
      goalId: req.params.goalId,
      input: req.body || {},
    });
    if (!goal) return res.status(404).json({ error: 'Goal not found.' });
    return res.json(goal);
  } catch (error) {
    return handleGoalsError(res, error);
  }
});

router.delete('/:goalId', requireInternalJwt, async (req, res) => {
  const context = getGoalContext(req, res);
  if (!context) return null;

  try {
    const deleted = await deleteGoal({ ...context, goalId: req.params.goalId });
    if (!deleted) return res.status(404).json({ error: 'Goal not found.' });
    return res.status(204).send();
  } catch (error) {
    return handleGoalsError(res, error);
  }
});

module.exports = router;
