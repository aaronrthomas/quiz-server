import type { Server, Socket } from 'socket.io';
import * as gs from '../services/gameState';
import type { Question } from '../services/gemini';

// Timers per room
const questionTimers = new Map<string, NodeJS.Timeout>();

function clearQuestionTimer(pin: string) {
  const t = questionTimers.get(pin);
  if (t) {
    clearTimeout(t);
    questionTimers.delete(pin);
  }
}

function startQuestionTimer(io: Server, room: gs.GameRoom, question: Question) {
  clearQuestionTimer(room.pin);

  const timer = setTimeout(() => {
    endRound(io, room);
  }, question.timeLimit * 1000);

  questionTimers.set(room.pin, timer);
}

function endRound(io: Server, room: gs.GameRoom) {
  clearQuestionTimer(room.pin);
  room.phase = 'breakdown';

  const currentQ = room.questions[room.currentQuestionIndex];
  const breakdown = gs.getAnswerBreakdown(room);
  const leaderboard = gs.getLeaderboard(room, 5);

  // Build per-player score deltas
  const playerScores: Record<string, { score: number; pointsEarned: number; isCorrect: boolean }> = {};
  for (const [sid, player] of room.players.entries()) {
    const answer = room.answers.get(sid);
    playerScores[sid] = {
      score: player.score,
      pointsEarned: answer?.pointsEarned ?? 0,
      isCorrect: answer?.isCorrect ?? false,
    };
  }

  // Broadcast round end to all in room
  io.to(room.pin).emit('game:roundEnd', {
    correctAnswerIndex: currentQ.correctAnswerIndex,
    breakdown,
    playerScores,
  });

  // Send leaderboard after short delay
  setTimeout(() => {
    room.phase = 'leaderboard';
    io.to(room.pin).emit('game:leaderboard', { leaderboard });
  }, 4000);
}

export function registerGameHandlers(io: Server, socket: Socket) {
  // ─── HOST: Create room ───────────────────────────────────────────────────
  socket.on('host:create', (data: { questions: Question[] }) => {
    if (!data.questions || !Array.isArray(data.questions)) {
      socket.emit('error:general', { message: 'Invalid questions payload' });
      return;
    }

    const room = gs.createRoom(socket.id, data.questions);
    socket.join(room.pin);
    socket.emit('room:created', { pin: room.pin, questionCount: room.questions.length });
    console.log(`[Game] Room created: PIN ${room.pin} by ${socket.id}`);
  });

  // ─── PLAYER: Join room ───────────────────────────────────────────────────
  socket.on('player:join', (data: { pin: string; nickname: string }) => {
    const { pin, nickname } = data;
    const room = gs.getRoom(pin);

    if (!room) {
      socket.emit('error:roomNotFound', { message: `No game found with PIN ${pin}` });
      return;
    }

    if (room.phase !== 'lobby') {
      socket.emit('error:gameStarted', { message: 'Game has already started' });
      return;
    }

    if (!nickname?.trim()) {
      socket.emit('error:general', { message: 'Nickname is required' });
      return;
    }

    // Check duplicate nickname
    const existingNicknames = Array.from(room.players.values()).map((p) =>
      p.nickname.toLowerCase()
    );
    if (existingNicknames.includes(nickname.trim().toLowerCase())) {
      socket.emit('error:general', { message: 'Nickname already taken' });
      return;
    }

    const player = gs.addPlayer(pin, socket.id, nickname.trim());
    if (!player) return;

    socket.join(pin);
    socket.emit('player:joined', { nickname: player.nickname, pin });

    const playerList = gs.getPlayerList(room);
    io.to(pin).emit('room:playerList', { players: playerList });

    console.log(`[Game] ${nickname} joined PIN ${pin}`);
  });

  // ─── HOST: Start game ────────────────────────────────────────────────────
  socket.on('host:startGame', (data: { pin: string }) => {
    const room = gs.getRoom(data.pin);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.players.size === 0) {
      socket.emit('error:general', { message: 'No players in the room' });
      return;
    }

    sendNextQuestion(io, socket, room);
  });

  // ─── HOST: Next question ─────────────────────────────────────────────────
  socket.on('host:nextQuestion', (data: { pin: string }) => {
    const room = gs.getRoom(data.pin);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== 'leaderboard') return;

    sendNextQuestion(io, socket, room);
  });

  // ─── PLAYER: Submit answer ───────────────────────────────────────────────
  socket.on('player:submitAnswer', (data: { pin: string; answerIndex: number }) => {
    const { pin, answerIndex } = data;
    const room = gs.getRoom(pin);
    if (!room || room.phase !== 'question') return;

    const answer = gs.submitAnswer(room, socket.id, answerIndex);
    if (!answer) return;

    // Acknowledge to player
    socket.emit('player:answerAck', { received: true });

    // Broadcast live count to host
    const answered = room.answers.size;
    const total = room.players.size;
    io.to(room.pin).emit('game:answerCount', { answered, total });

    console.log(`[Game] PIN ${pin}: ${answered}/${total} answered`);

    // Auto-end round if everyone has answered
    if (gs.allPlayersAnswered(room)) {
      endRound(io, room);
    }
  });

  // ─── Disconnect handling ─────────────────────────────────────────────────
  socket.on('disconnect', () => {
    const room = gs.getRoomBySocket(socket.id);
    if (!room) return;

    if (room.hostSocketId === socket.id) {
      // Host disconnected — notify players and clean up
      io.to(room.pin).emit('error:hostDisconnected', {
        message: 'The host has disconnected. Game over.',
      });
      clearQuestionTimer(room.pin);
      gs.deleteRoom(room.pin);
      console.log(`[Game] Host disconnected, room ${room.pin} deleted`);
    } else {
      // Player disconnected
      const player = room.players.get(socket.id);
      gs.removePlayer(room.pin, socket.id);

      if (player) {
        const playerList = gs.getPlayerList(room);
        io.to(room.pin).emit('room:playerList', { players: playerList });
        io.to(room.pin).emit('game:answerCount', {
          answered: room.answers.size,
          total: room.players.size,
        });
        console.log(`[Game] ${player.nickname} left PIN ${room.pin}`);

        // Check if all remaining players have answered
        if (room.phase === 'question' && gs.allPlayersAnswered(room)) {
          endRound(io, room);
        }
      }
    }
  });
}

function sendNextQuestion(io: Server, socket: Socket, room: gs.GameRoom) {
  const question = gs.advanceQuestion(room);

  if (!question) {
    // No more questions — game over
    room.phase = 'final';
    const finalLeaderboard = gs.getLeaderboard(room, room.players.size);
    io.to(room.pin).emit('game:end', { leaderboard: finalLeaderboard });
    clearQuestionTimer(room.pin);
    console.log(`[Game] PIN ${room.pin} game ended`);
    return;
  }

  const questionIndex = room.currentQuestionIndex;
  const totalQuestions = room.questions.length;

  // Send full question data to host
  io.to(room.hostSocketId).emit('game:questionStart', {
    question,
    questionIndex,
    totalQuestions,
  });

  // Send only timer + index to players (no question text)
  socket.to(room.pin).emit('game:questionStart', {
    question: null, // players don't see question text
    questionIndex,
    totalQuestions,
    timeLimit: question.timeLimit,
  });

  // Also send time limit to host (for countdown)
  io.to(room.hostSocketId).emit('game:timerStart', { timeLimit: question.timeLimit });

  startQuestionTimer(io, room, question);
}
