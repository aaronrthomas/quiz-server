import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';

export interface Question {
  questionText: string;
  options: [string, string, string, string];
  correctAnswerIndex: 0 | 1 | 2 | 3;
  timeLimit: number;
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

const SYSTEM_INSTRUCTION = `You are a quiz question generator for a real-time trivia game.
Your output MUST be a JSON array of quiz questions. Each question object must strictly follow this schema:
- questionText: string (the question)
- options: array of exactly 4 strings (the answer choices)
- correctAnswerIndex: integer 0-3 (index of the correct option in the options array)
- timeLimit: integer (seconds, default 20)

Rules:
- Generate between 5 and 10 questions depending on the topic richness
- Questions must be appropriate for the specified difficulty level
- Options must be plausible (no obviously wrong distractors)
- Do NOT include explanations or extra text — return ONLY the JSON array
- Ensure correctAnswerIndex always points to a factually correct answer`;

const responseSchema = {
  type: SchemaType.ARRAY,
  items: {
    type: SchemaType.OBJECT,
    properties: {
      questionText: { type: SchemaType.STRING },
      options: {
        type: SchemaType.ARRAY,
        items: { type: SchemaType.STRING },
        minItems: 4,
        maxItems: 4,
      },
      correctAnswerIndex: { type: SchemaType.INTEGER },
      timeLimit: { type: SchemaType.INTEGER },
    },
    required: ['questionText', 'options', 'correctAnswerIndex', 'timeLimit'],
  },
};

export async function generateQuestions(
  topic: string,
  difficulty: 'easy' | 'medium' | 'hard',
  count: number = 7
): Promise<Question[]> {
  const model = genAI.getGenerativeModel({
    model: 'gemini-2.5-flash',
    systemInstruction: SYSTEM_INSTRUCTION,
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: responseSchema as any,
    },
  });

  const prompt = `Generate ${count} trivia questions about: "${topic}". Difficulty: ${difficulty.toUpperCase()}.`;

  const result = await model.generateContent(prompt);
  const text = result.response.text();

  let questions: Question[];
  try {
    questions = JSON.parse(text);
  } catch {
    throw new Error('Gemini returned invalid JSON: ' + text.slice(0, 200));
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('Gemini returned no questions');
  }

  // Validate and sanitize
  return questions.map((q, i) => {
    if (!q.questionText || !Array.isArray(q.options) || q.options.length !== 4) {
      throw new Error(`Question ${i} has invalid structure`);
    }
    return {
      questionText: String(q.questionText),
      options: q.options.map(String) as [string, string, string, string],
      correctAnswerIndex: Math.min(3, Math.max(0, Number(q.correctAnswerIndex))) as 0 | 1 | 2 | 3,
      timeLimit: Number(q.timeLimit) || 20,
    };
  });
}
