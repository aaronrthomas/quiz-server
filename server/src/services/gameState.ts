import type { Question } from './gemini';

// ─── Types ───────────────────────────────────────────────────────────────────
export interface Player {
  socketId: string;
  nickname: string;
  score: number;
  answeredCurrentQuestion: boolean;
}

export interface PlayerAnswer {
  socketId: string;
  answerIndex: number;
  responseTime: number; // ms
  isCorrect: boolean;
  pointsEarned: number;
}

export type GamePhase =
  | 'lobby'
  | 'question'
  | 'breakdown'
  | 'leaderboard'
  | 'final';

export interface GameRoom {
  pin: string;
  hostSocketId: string;
  players: Map<string, Player>;
  questions: Question[];
  currentQuestionIndex: number;
  phase: GamePhase;
  questionStartTime: number; // Date.now() when current question started
  answers: Map<string, PlayerAnswer>; // socketId → answer
  quizId?: string;
}

// ─── In-memory store ─────────────────────────────────────────────────────────
const rooms = new Map<string, GameRoom>();

// ─── PIN generation ──────────────────────────────────────────────────────────
function generatePin(): string {
  let pin: string;
  do {
    pin = Math.floor(100000 + Math.random() * 900000).toString();
  } while (rooms.has(pin));
  return pin;
}

// ─── Scoring formula ─────────────────────────────────────────────────────────
export function calculatePoints(responseTimeMs: number, timeLimitSec: number): number {
  const timeLimitMs = timeLimitSec * 1000;
  const raw = 1000 * (1 - responseTimeMs / timeLimitMs / 2);
  return Math.max(0, Math.round(raw));
}

// ─── Room operations ─────────────────────────────────────────────────────────
export function createRoom(hostSocketId: string, questions: Question[]): GameRoom {
  const pin = generatePin();
  const room: GameRoom = {
    pin,
    hostSocketId,
    players: new Map(),
    questions,
    currentQuestionIndex: -1,
    phase: 'lobby',
    questionStartTime: 0,
    answers: new Map(),
  };
  rooms.set(pin, room);
  return room;
}

export function getRoom(pin: string): GameRoom | undefined {
  return rooms.get(pin);
}

export function getRoomBySocket(socketId: string): GameRoom | undefined {
  for (const room of rooms.values()) {
    if (room.hostSocketId === socketId || room.players.has(socketId)) {
      return room;
    }
  }
  return undefined;
}

export function deleteRoom(pin: string): void {
  rooms.delete(pin);
}

export function addPlayer(pin: string, socketId: string, nickname: string): Player | null {
  const room = rooms.get(pin);
  if (!room) return null;

  const player: Player = {
    socketId,
    nickname,
    score: 0,
    answeredCurrentQuestion: false,
  };
  room.players.set(socketId, player);
  return player;
}

export function removePlayer(pin: string, socketId: string): void {
  const room = rooms.get(pin);
  if (!room) return;
  room.players.delete(socketId);
  room.answers.delete(socketId);
}

export function getPlayerList(room: GameRoom): Pick<Player, 'socketId' | 'nickname' | 'score'>[] {
  return Array.from(room.players.values()).map(({ socketId, nickname, score }) => ({
    socketId,
    nickname,
    score,
  }));
}

export function submitAnswer(
  room: GameRoom,
  socketId: string,
  answerIndex: number
): PlayerAnswer | null {
  const player = room.players.get(socketId);
  if (!player || player.answeredCurrentQuestion) return null;

  const currentQ = room.questions[room.currentQuestionIndex];
  if (!currentQ) return null;

  const responseTime = Date.now() - room.questionStartTime;
  const isCorrect = answerIndex === currentQ.correctAnswerIndex;
  const pointsEarned = isCorrect
    ? calculatePoints(responseTime, currentQ.timeLimit)
    : 0;

  const answer: PlayerAnswer = {
    socketId,
    answerIndex,
    responseTime,
    isCorrect,
    pointsEarned,
  };

  player.answeredCurrentQuestion = true;
  player.score += pointsEarned;
  room.answers.set(socketId, answer);

  return answer;
}

export function getAnswerBreakdown(room: GameRoom): number[] {
  // Returns count of answers per option index [0,1,2,3]
  const counts = [0, 0, 0, 0];
  for (const answer of room.answers.values()) {
    if (answer.answerIndex >= 0 && answer.answerIndex <= 3) {
      counts[answer.answerIndex]++;
    }
  }
  return counts;
}

export function getLeaderboard(room: GameRoom, top: number = 5) {
  return Array.from(room.players.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
    .map((p, idx) => ({ rank: idx + 1, nickname: p.nickname, score: p.score }));
}

export function advanceQuestion(room: GameRoom): Question | null {
  room.currentQuestionIndex++;
  if (room.currentQuestionIndex >= room.questions.length) return null;

  // Reset per-question state
  room.answers.clear();
  for (const player of room.players.values()) {
    player.answeredCurrentQuestion = false;
  }

  room.phase = 'question';
  room.questionStartTime = Date.now();
  return room.questions[room.currentQuestionIndex];
}

export function allPlayersAnswered(room: GameRoom): boolean {
  if (room.players.size === 0) return false;
  return Array.from(room.players.values()).every((p) => p.answeredCurrentQuestion);
}

// ─── Admin helpers ────────────────────────────────────────────────────────────
export function getAllRooms(): GameRoom[] {
  return Array.from(rooms.values());
}
