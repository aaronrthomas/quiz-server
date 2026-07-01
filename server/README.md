# QuizBlitz Server

Real-time quiz game backend — Express + Socket.io + Gemini AI.

## Tech Stack
- Node.js + TypeScript
- Express
- Socket.io
- MongoDB (Mongoose)
- Google Gemini AI

## Local Development

```bash
cp .env.example .env
# Fill in your GEMINI_API_KEY and MONGODB_URI in .env
npm install
npm run dev
```

Server runs on http://localhost:3001

## Production (Render)

Set these environment variables in the Render dashboard:

| Variable | Description |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` | MongoDB Atlas connection string |
| `GEMINI_API_KEY` | Google AI Studio API key |
| `CLIENT_URL` | Vercel frontend URL (comma-separated for multiple) |
| `ADMIN_PASSWORD` | Password for the admin portal |

Build: `npm install && npm run build`  
Start: `npm start`

## API Endpoints

- `GET  /health` — Health check
- `POST /api/quiz/generate` — Generate questions via Gemini AI
- `GET  /api/quiz/:id` — Fetch saved quiz
- `POST /api/admin/login` — Admin auth
- `GET  /api/admin/stats` — Quiz statistics
- `GET  /api/admin/rooms` — Active game rooms
- `GET  /api/admin/quizzes` — Quiz library
- `DELETE /api/admin/quizzes/:id` — Delete quiz

## Socket.io Events

See `src/socket/gameHandler.ts` for the full event contract.
