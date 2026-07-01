import { Router } from 'express';
import { generateQuestions } from '../services/gemini';
import { Quiz } from '../db/mongoose';

const router = Router();

// POST /api/quiz/generate
router.post('/generate', async (req, res) => {
  const { topic, difficulty = 'medium', count = 7 } = req.body;

  if (!topic || typeof topic !== 'string') {
    res.status(400).json({ error: 'topic is required' });
    return;
  }

  const validDifficulties = ['easy', 'medium', 'hard'];
  if (!validDifficulties.includes(difficulty)) {
    res.status(400).json({ error: 'difficulty must be easy, medium, or hard' });
    return;
  }

  try {
    const questions = await generateQuestions(topic.trim(), difficulty, count);

    // Try to persist — don't fail if MongoDB is unavailable
    let quizId: string | undefined;
    try {
      const quiz = await Quiz.create({ topic: topic.trim(), difficulty, questions });
      quizId = quiz._id.toString();
    } catch {
      console.warn('Could not save quiz to MongoDB');
    }

    res.json({ quizId, topic, difficulty, questions });
  } catch (err: any) {
    console.error('[Gemini Error]', err.message);
    res.status(500).json({ error: 'Failed to generate questions', details: err.message });
  }
});

// GET /api/quiz/:id
router.get('/:id', async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id);
    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found' });
      return;
    }
    res.json(quiz);
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
