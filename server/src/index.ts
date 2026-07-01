import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { connectDB } from './db/mongoose';
import quizRouter from './routes/quiz';
import adminRouter from './routes/admin';
import { registerGameHandlers } from './socket/gameHandler';

const app = express();
const httpServer = createServer(app);

// Support multiple origins via comma-separated CLIENT_URL
// e.g. CLIENT_URL=https://quizblitz.vercel.app,https://quizblitz-git-main.vercel.app
const rawOrigins = process.env.CLIENT_URL || 'http://localhost:5173';
const allowedOrigins = rawOrigins.split(',').map((o) => o.trim());

const corsOptions = {
  origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    // Allow requests with no origin (e.g. mobile apps, Postman) or matched origins
    if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
      cb(null, true);
    } else {
      cb(new Error(`CORS: origin ${origin} not allowed`));
    }
  },
  methods: ['GET', 'POST', 'DELETE'],
};

const io = new Server(httpServer, {
  cors: corsOptions,
});

app.use(cors(corsOptions));
app.use(express.json());

// REST routes
app.use('/api/quiz', quizRouter);
app.use('/api/admin', adminRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Socket.io
io.on('connection', (socket) => {
  console.log(`[Socket] Client connected: ${socket.id}`);
  registerGameHandlers(io, socket);

  socket.on('disconnect', () => {
    console.log(`[Socket] Client disconnected: ${socket.id}`);
  });
});

const PORT = parseInt(process.env.PORT || '3001', 10);

async function bootstrap() {
  await connectDB();
  httpServer.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
  });

  // Keep-alive ping for Render free tier (prevents 15-min spin-down during active games)
  // Pings every 10 minutes. Only runs in production.
  if (process.env.NODE_ENV === 'production' && process.env.RENDER_EXTERNAL_URL) {
    const keepAliveUrl = `${process.env.RENDER_EXTERNAL_URL}/health`;
    setInterval(async () => {
      try {
        await fetch(keepAliveUrl);
        console.log('[Keep-alive] Pinged', keepAliveUrl);
      } catch {
        // Silently ignore — the server is still running
      }
    }, 10 * 60 * 1000); // every 10 minutes
  }
}

bootstrap().catch(console.error);
