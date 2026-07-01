import { Router, Request, Response, NextFunction } from 'express';
import { Quiz } from '../db/mongoose';
import { getAllRooms } from '../services/gameState';

const router = Router();

// ─── Auth middleware ──────────────────────────────────────────────────────────
// Simple token-based auth: client sends Authorization: Bearer <password>
function adminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const password = process.env.ADMIN_PASSWORD || 'admin';

  if (!token || token !== password) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}

// POST /api/admin/login — validate password, return token (same password as token for simplicity)
router.post('/login', (req: Request, res: Response): void => {
  const { password } = req.body;
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin';

  if (password === adminPassword) {
    res.json({ token: password, success: true });
  } else {
    res.status(401).json({ error: 'Invalid password' });
  }
});

// GET /api/admin/stats — overall stats
router.get('/stats', adminAuth, async (_req: Request, res: Response): Promise<void> => {
  try {
    const totalQuizzes = await Quiz.countDocuments();
    const recentQuizzes = await Quiz.find().sort({ createdAt: -1 }).limit(5).select('topic difficulty createdAt');

    // Topic frequency from all quizzes
    const topicAgg = await Quiz.aggregate([
      { $group: { _id: '$topic', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 8 },
    ]);

    // Difficulty breakdown
    const difficultyAgg = await Quiz.aggregate([
      { $group: { _id: '$difficulty', count: { $sum: 1 } } },
    ]);

    // Avg questions per quiz
    const avgQuestionsAgg = await Quiz.aggregate([
      { $project: { questionCount: { $size: '$questions' } } },
      { $group: { _id: null, avg: { $avg: '$questionCount' } } },
    ]);

    res.json({
      totalQuizzes,
      recentQuizzes,
      popularTopics: topicAgg.map((t) => ({ topic: t._id, count: t.count })),
      difficultyBreakdown: difficultyAgg.reduce((acc: Record<string, number>, d) => {
        acc[d._id] = d.count;
        return acc;
      }, {}),
      avgQuestionsPerQuiz: avgQuestionsAgg[0]?.avg?.toFixed(1) ?? 0,
    });
  } catch (err) {
    res.status(500).json({ error: 'Stats unavailable (MongoDB may be offline)', details: String(err) });
  }
});

// GET /api/admin/rooms — all active live rooms
router.get('/rooms', adminAuth, (_req: Request, res: Response): void => {
  const rooms = getAllRooms();

  const summary = rooms.map((room) => ({
    pin: room.pin,
    phase: room.phase,
    playerCount: room.players.size,
    questionCount: room.questions.length,
    currentQuestion: room.currentQuestionIndex + 1,
    players: Array.from(room.players.values()).map((p) => ({
      nickname: p.nickname,
      score: p.score,
    })),
  }));

  res.json({ activeRooms: summary, totalActive: summary.length });
});

// GET /api/admin/quizzes — all saved quizzes
router.get('/quizzes', adminAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const page = parseInt(String(req.query.page || '1'));
    const limit = 20;
    const skip = (page - 1) * limit;
    const search = String(req.query.search || '');

    const filter = search ? { topic: { $regex: search, $options: 'i' } } : {};

    const [quizzes, total] = await Promise.all([
      Quiz.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('topic difficulty createdAt questions'),
      Quiz.countDocuments(filter),
    ]);

    res.json({
      quizzes: quizzes.map((q) => ({
        id: q._id,
        topic: q.topic,
        difficulty: q.difficulty,
        questionCount: q.questions.length,
        createdAt: q.createdAt,
      })),
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch {
    res.status(500).json({ error: 'Quiz library unavailable (MongoDB may be offline)' });
  }
});

// GET /api/admin/quizzes/:id — quiz detail with all questions
router.get('/quizzes/:id', adminAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) { res.status(404).json({ error: 'Quiz not found' }); return; }
    res.json(quiz);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/admin/quizzes/:id — delete a saved quiz
router.delete('/quizzes/:id', adminAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    await Quiz.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Delete failed' });
  }
});

export default router;
