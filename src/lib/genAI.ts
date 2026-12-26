// RepCoach AI Service Abstraction
// Provider credentials NEVER exist in browser-side code.
// All remote LLM requests route through authenticated server-side endpoints (/api/coach, /api/vision-coach).
// When offline, unauthenticated, or missing server credentials, local deterministic coaching responds gracefully.

import { auth } from './firebase';

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  tag?: 'measured' | 'interpretation' | 'guidance' | 'safety';
  source?: 'server_gemini' | 'local_deterministic' | 'safety_guardrail';
  attachment?: {
    data: string; // base64 without data URL prefix
    mimeType: string;
    fileName?: string;
  };
}

export interface CoachContextSummary {
  totalWorkouts: number;
  totalReps: number;
  currentDailyStreak: number;
  recentSessions: Array<{
    exercise: string;
    date: string;
    reps: number;
    holdSeconds?: number;
    formScore: number;
    confidenceTier?: string;
    topObservations?: string[];
  }>;
  baselines: Array<{
    exercise: string;
    sampleCount: number;
    avgRomDeg?: number;
    avgTempoMs?: number;
    symmetryDiffDeg?: number;
    confidenceAvg?: number;
  }>;
  recentCoachingOutcomes: Array<{
    exercise: string;
    cueLabel: string;
    outcome: string;
  }>;
  goals?: string[];
}

export interface CoachReplyResult {
  text: string;
  source: 'server_gemini' | 'local_deterministic' | 'safety_guardrail';
  tag: 'measured' | 'interpretation' | 'guidance' | 'safety';
}

const API_BASE = (import.meta.env.VITE_AI_API_BASE as string | undefined)?.replace(/\/$/, '') || '';
const MEDICAL_RISK_RE =
  /\b(sharp pain|chest pain|dizzy|faint|numbness|tingling|fracture|torn|rupture|dislocat|diagnos|injury|rehab|physical therapy|doctor|surgery|swelling|popped|concussion|breathless|heart attack)\b/i;

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function getIdToken(): Promise<string | null> {
  const user = auth?.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function getVisionCoachingAdvice(
  base64Image: string,
  exerciseName: string,
  options?: { consentGranted?: boolean; observations?: string[]; trackingStatus?: string }
): Promise<string | null> {
  // Never upload camera frames without explicit user consent.
  if (!options?.consentGranted) return null;

  const token = await getIdToken();
  if (!token) return null;

  try {
    const resp = await fetch(`${API_BASE}/api/vision-coach`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        base64Image,
        exerciseName,
        consentGranted: true,
        observations: options.observations ?? [],
        trackingStatus: options.trackingStatus ?? 'unknown',
      }),
    });

    if (!resp.ok) return null;
    const data = (await resp.json()) as { advice?: string };
    return data.advice?.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Generates an honest, strictly grounded local response when the cloud AI endpoint
 * is unavailable, unauthenticated (guest mode), or lacks server-side configuration.
 */
function buildDeterministicCoachReply(message: string, ctx?: CoachContextSummary): CoachReplyResult {
  if (MEDICAL_RISK_RE.test(message)) {
    return {
      source: 'safety_guardrail',
      tag: 'safety',
      text:
        'Safety Note: RepCoach is an observational fitness coaching tool, not a medical device. If you are feeling pain, dizziness, numbness, chest discomfort, or suspect an injury, please stop the exercise and consult a qualified healthcare professional.',
    };
  }

  const lower = message.toLowerCase();
  const hasHistory = Boolean(ctx && ctx.totalWorkouts > 0);

  if (lower.includes('progress') || lower.includes('summary') || lower.includes('history') || lower.includes('stats') || lower.includes('how am i doing')) {
    if (!hasHistory || !ctx) {
      return {
        source: 'local_deterministic',
        tag: 'measured',
        text:
          'Measured Facts: No completed workout sessions are recorded yet.\n\nGeneral Guidance: Complete a short calibration and one session (for example, 10 bodyweight squats or a 20-second plank hold) to establish your initial baseline and unlock rep-level trends.',
      };
    }
    const latest = ctx.recentSessions[0];
    const baselineNote = ctx.baselines.length > 0
      ? `Baselines established for: ${ctx.baselines.map(b => b.exercise.replace(/_/g, ' ')).join(', ')}.`
      : 'No exercise baselines established yet — visit Movement Passport to calibrate.';
    const outcomeNote = ctx.recentCoachingOutcomes.length > 0
      ? ctx.recentCoachingOutcomes.slice(0, 2).map(o => `${o.cueLabel} (${o.outcome.replace(/_/g, ' ')})`).join('; ')
      : 'No coaching cue follow-up observations recorded yet.';

    return {
      source: 'local_deterministic',
      tag: 'measured',
      text:
        `Measured Facts:\n• Total workouts: ${ctx.totalWorkouts}\n• Total logged reps: ${ctx.totalReps}\n• Daily streak: ${ctx.currentDailyStreak} day(s)\n` +
        (latest
          ? `• Latest session: ${latest.exercise.replace(/_/g, ' ')} (${latest.exercise === 'plank' ? `${latest.holdSeconds ?? latest.reps}s hold` : `${latest.reps} reps`}, ${latest.formScore}% assessed quality, tracking: ${latest.confidenceTier ?? 'standard'}).\n`
          : '') +
        `• ${baselineNote}\n• Recent coaching cues: ${outcomeNote}\n\n` +
        `Interpretation: Compare sessions only when camera conditions and tracking confidence are similar.\n\n` +
        `Note: Running in local deterministic mode (cloud AI requires sign-in and a server-configured GEMINI_API_KEY).`,
    };
  }

  if (lower.includes('compare')) {
    if (!ctx || ctx.recentSessions.length < 2) {
      return {
        source: 'local_deterministic',
        tag: 'measured',
        text:
          'Measured Facts: At least two saved sessions are needed for a comparison.\n\nGeneral Guidance: Once you have two sessions of the same exercise under similar camera framing, open Analytics → Session Compare for a side-by-side breakdown.',
      };
    }
    const [a, b] = ctx.recentSessions;
    return {
      source: 'local_deterministic',
      tag: 'interpretation',
      text:
        `Measured Facts:\n• Most recent: ${a.exercise.replace(/_/g, ' ')} — ${a.formScore}% assessed quality (${a.reps} reps/s)\n• Previous: ${b.exercise.replace(/_/g, ' ')} — ${b.formScore}% assessed quality (${b.reps} reps/s)\n\n` +
        `Interpretation: ${a.exercise === b.exercise ? 'Same exercise — compare details in Analytics → Session Compare to check confidence fairness.' : 'Different exercises recorded — avoid directly comparing raw scores across different movements.'}`,
    };
  }

  if (lower.includes('squat')) {
    return {
      source: 'local_deterministic',
      tag: 'guidance',
      text:
        'General Guidance (Squats):\n• Keep your full body (shoulders through ankles) inside the camera frame at a 30–45° angle or side view.\n• Lower with control to a comfortable depth where your torso stays balanced and knees track over your toes.\n• Pause briefly only if comfortable, then drive smoothly back up.\n\nTip: RepCoach separates setup, descent, bottom, ascent, and completion so you can inspect each rep in Rep Forensics.',
    };
  }

  if (lower.includes('plank')) {
    return {
      source: 'local_deterministic',
      tag: 'guidance',
      text:
        'General Guidance (Plank):\n• Use a side-on camera angle so shoulder, hip, and ankle stay visible.\n• RepCoach tracks plank hold duration separately from repetition counts — breaking time into acceptable alignment, observed deviation, and insufficient tracking confidence.\n• Take breaks whenever alignment slips rather than forcing hold time.',
    };
  }

  return {
    source: 'local_deterministic',
    tag: 'guidance',
    text:
      `Local Coach Mode: Cloud conversational AI is unavailable right now (either you are in Guest mode, offline, or GEMINI_API_KEY is not configured on the server).\n\n` +
      `You can still ask me about:\n• "How is my progress?" (summarizes your real recorded sessions)\n• "Compare my last two sessions"\n• "Squat form tips" or "Plank setup tips"\n\n` +
      `All pose detection, repetition tracking, Movement Passport baselines, and Rep Forensics run 100% locally on your device.`,
  };
}

export async function sendChatMessageToCoach(
  history: ChatMessage[],
  newText: string,
  options?: {
    attachment?: { data: string; mimeType: string };
    consentGranted?: boolean;
    contextSummary?: CoachContextSummary;
  }
): Promise<CoachReplyResult> {
  if (MEDICAL_RISK_RE.test(newText)) {
    return buildDeterministicCoachReply(newText, options?.contextSummary);
  }

  if (options?.attachment && !options.consentGranted) {
    return {
      source: 'safety_guardrail',
      tag: 'safety',
      text: 'Please confirm external upload consent before sending an image or PDF to the AI coach.',
    };
  }

  const token = await getIdToken();
  if (!token) {
    return buildDeterministicCoachReply(newText, options?.contextSummary);
  }

  try {
    const resp = await fetch(`${API_BASE}/api/coach`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        history: history.slice(-12).map(m => ({ role: m.role, text: m.text })),
        message: newText,
        consentGranted: Boolean(options?.consentGranted),
        attachment: options?.attachment,
        contextSummary: options?.contextSummary,
      }),
    });

    if (!resp.ok) {
      return buildDeterministicCoachReply(newText, options?.contextSummary);
    }

    const data = (await resp.json()) as { reply?: string; safetyTriggered?: boolean; source?: 'server_gemini' | 'safety_guardrail' };
    if (!data.reply) {
      return buildDeterministicCoachReply(newText, options?.contextSummary);
    }

    return {
      text: data.reply,
      source: data.source || 'server_gemini',
      tag: data.safetyTriggered ? 'safety' : 'interpretation',
    };
  } catch {
    return buildDeterministicCoachReply(newText, options?.contextSummary);
  }
}
