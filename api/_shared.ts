// Shared helpers for RepCoach serverless AI endpoints.
// All API keys remain strictly server-side via process.env.

export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): void;
  json(data: unknown): void;
  end(): void;
}

const RATE_WINDOW_MS = 60_000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const MEDICAL_SYMPTOM_PATTERN =
  /\b(sharp pain|chest pain|dizzy|faint|numbness|tingling|fracture|torn|rupture|dislocat|diagnos|injury|rehab|physical therapy|doctor|surgery|swelling|popped|concussion|breathless|heart attack)\b/i;

export function hasMedicalRiskSignal(text: string): boolean {
  return MEDICAL_SYMPTOM_PATTERN.test(text);
}

export function getHeader(req: ApiRequest, name: string): string {
  const lower = name.toLowerCase();
  const raw = req.headers[name] ?? req.headers[lower];
  if (Array.isArray(raw)) return raw[0] ?? '';
  return raw ?? '';
}

export function applyCors(req: ApiRequest, res: ApiResponse): boolean {
  const allowedRaw = process.env.ALLOWED_ORIGINS || 'https://rep-coach-two.vercel.app,http://localhost:5173,http://localhost:4173';
  const allowed = allowedRaw.split(',').map(s => s.trim()).filter(Boolean);
  const origin = getHeader(req, 'origin');
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const maxPerMin = Math.max(1, Number(process.env.AI_RATE_LIMIT_PER_MIN || 20));
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= maxPerMin) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

interface VerifiedUser {
  uid: string;
}

/**
 * Verifies a Firebase Auth ID token using Firebase's official Identity Toolkit lookup endpoint.
 * Does not require shipping a service account private key into serverless environments.
 */
export async function verifyFirebaseIdToken(req: ApiRequest): Promise<VerifiedUser | null> {
  const authHeader = getHeader(req, 'authorization');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  const firebaseWebApiKey = process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY;
  if (!firebaseWebApiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
    const uid = data.users?.[0]?.localId;
    if (!uid) return null;
    return { uid };
  } catch {
    return null;
  }
}

export function getGeminiConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return {
    apiKey,
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  };
}

export async function callGemini(
  systemInstruction: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }>,
  maxOutputTokens = 700
): Promise<string> {
  const cfg = getGeminiConfig();
  if (!cfg) {
    throw new Error('GEMINI_NOT_CONFIGURED');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens,
      },
    }),
  });

  if (!resp.ok) {
    throw new Error(`GEMINI_HTTP_${resp.status}`);
  }

  const json = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts
    ?.map(p => (typeof p.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  if (!text) throw new Error('GEMINI_EMPTY_RESPONSE');
  return text;
}

export const SAFETY_SYSTEM_PROMPT = `You are RepCoach AI — an observational fitness coaching assistant.
Strict rules:
1. RepCoach is NOT a medical device. Never diagnose injuries, prescribe rehabilitation, or claim guaranteed outcomes.
2. If the user mentions pain, dizziness, chest discomfort, swelling, numbness, or medical conditions, advise stopping the exercise and consulting a qualified healthcare professional.
3. Never invent workout counts, angles, records, or baselines that are not explicitly provided in the structured context.
4. Clearly distinguish:
   - Measured Facts (values directly from the provided context)
   - Interpretation (observational patterns derived from those facts)
   - General Guidance (non-medical educational suggestions)
5. Never make causal overclaims like "this cue permanently fixed your technique." Use observational phrasing like "your descent duration became more consistent after this cue."
6. Keep responses clear, concise, motivating, and grounded.`;
