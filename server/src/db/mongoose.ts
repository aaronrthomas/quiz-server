import mongoose, { Schema, Document, model } from 'mongoose';

// ─── Question schema ────────────────────────────────────────────────────────
interface IQuestion {
  questionText: string;
  options: string[];
  correctAnswerIndex: number;
  timeLimit: number;
}

// ─── Quiz model ─────────────────────────────────────────────────────────────
interface IQuiz extends Document {
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  questions: IQuestion[];
  createdAt: Date;
}

const QuestionSchema = new Schema<IQuestion>({
  questionText: { type: String, required: true },
  options: { type: [String], required: true },
  correctAnswerIndex: { type: Number, required: true },
  timeLimit: { type: Number, default: 20 },
});

const QuizSchema = new Schema<IQuiz>({
  topic: { type: String, required: true },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
  questions: { type: [QuestionSchema], required: true },
  createdAt: { type: Date, default: Date.now },
});

export const Quiz = model<IQuiz>('Quiz', QuizSchema);

// ─── PlayerStat model ────────────────────────────────────────────────────────
interface IPlayerStat extends Document {
  nickname: string;
  gamesPlayed: number;
  totalScore: number;
  createdAt: Date;
}

const PlayerStatSchema = new Schema<IPlayerStat>({
  nickname: { type: String, required: true },
  gamesPlayed: { type: Number, default: 1 },
  totalScore: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

export const PlayerStat = model<IPlayerStat>('PlayerStat', PlayerStatSchema);

// ─── Connection ──────────────────────────────────────────────────────────────
export async function connectDB() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/kahoot';
  try {
    await mongoose.connect(uri);
    console.log('✅ MongoDB connected');
  } catch (err) {
    console.warn('⚠️  MongoDB connection failed — running without persistence:', err);
  }
}
