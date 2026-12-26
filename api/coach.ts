import {
  applyCors,
  callGemini,
  checkRateLimit,
  getHeader,
  hasMedicalRiskSignal,
  SAFETY_SYSTEM_PROMPT,
  verifyFirebaseIdToken,
  type ApiRequest,
  type ApiResponse,
} from './_shared.js';

const MAX_MESSAGE_CHARS = 2500;
const MAX_HISTORY_ITEMS = 16;
const MAX_ATTACHMENT_BYTES = 2_500_000; // ~2.5MB base64 payload limit
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

interface IncomingChatMessage {
  role: 'user' | 'model';
  text: string;
  attachment?: { data: string; mimeType: string };
}

interface CoachRequestBody {
  history?: IncomingChatMessage[];
  message?: string;
  consentGranted?: boolean;
  attachment?: { data: string; mimeType: string };
  contextSummary?: Record<string, unknown>;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required to use the cloud AI coach.' });
    return;
  }

  const rateKey = `coach:${user.uid}:${getHeader(req, 'x-forwarded-for')}`;
  const rate = checkRateLimit(rateKey);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and try again.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as CoachRequestBody;
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!message && !body.attachment) {
    res.status(400).json({ error: 'A message or attachment is required.' });
    return;
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    res.status(400).json({ error: `Message exceeds ${MAX_MESSAGE_CHARS} characters.` });
    return;
  }

  if (body.attachment) {
    if (!body.consentGranted) {
      res.status(400).json({ error: 'Explicit user consent is required before uploading images or documents.' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(body.attachment.mimeType)) {
      res.status(400).json({ error: 'Unsupported attachment type. Only JPEG, PNG, and PDF are allowed.' });
      return;
    }
    if (typeof body.attachment.data !== 'string' || body.attachment.data.length > MAX_ATTACHMENT_BYTES) {
      res.status(400).json({ error: 'Attachment exceeds the allowed size limit (2.5 MB encoded).' });
      return;
    }
  }

  if (hasMedicalRiskSignal(message)) {
    res.status(200).json({
      reply:
        'Safety Note: RepCoach is an observational fitness coaching tool and cannot evaluate pain, injuries, or medical symptoms. If you are experiencing pain, dizziness, chest discomfort, or signs of injury, please stop exercising and consult a qualified healthcare professional.',
      safetyTriggered: true,
      source: 'safety_guardrail',
    });
    return;
  }

  const safeHistory = Array.isArray(body.history)
    ? body.history.slice(-MAX_HISTORY_ITEMS).filter(m => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
    : [];

  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

  for (const item of safeHistory) {
    contents.push({
      role: item.role,
      parts: [{ text: item.text.slice(0, MAX_MESSAGE_CHARS) }],
    });
  }

  // Ensure Gemini conversation starts with a user turn.
  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift();
  }

  const contextJson = body.contextSummary ? JSON.stringify(body.contextSummary).slice(0, 6000) : '';
  const userParts: Array<Record<string, unknown>> = [
    {
      text: contextJson
        ? `Structured User Context (Measured Facts Only — do not fabricate missing values):\n${contextJson}\n\nUser Question:\n${message || 'Please review the attached file.'}`
        : message || 'Please review the attached file.',
    },
  ];

  if (body.attachment) {
    userParts.push({
      inline_data: {
        mime_type: body.attachment.mimeType,
        data: body.attachment.data,
      },
    });
  }

  contents.push({ role: 'user', parts: userParts });

  try {
    const reply = await callGemini(SAFETY_SYSTEM_PROMPT, contents, 750);
    res.status(200).json({
      reply,
      safetyTriggered: false,
      source: 'server_gemini',
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'UNKNOWN';
    if (code === 'GEMINI_NOT_CONFIGURED') {
      res.status(503).json({
        error: 'Cloud AI coach is not configured on the server (GEMINI_API_KEY missing). Local deterministic coaching remains available.',
      });
      return;
    }
    res.status(502).json({
      error: 'The AI coach service is temporarily unavailable. Please try again shortly.',
    });
  }
}
