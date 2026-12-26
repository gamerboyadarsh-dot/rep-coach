import {
  applyCors,
  callGemini,
  checkRateLimit,
  getHeader,
  SAFETY_SYSTEM_PROMPT,
  verifyFirebaseIdToken,
  type ApiRequest,
  type ApiResponse,
} from './_shared.js';

const MAX_IMAGE_CHARS = 1_800_000;

interface VisionRequestBody {
  base64Image?: string;
  exerciseName?: string;
  consentGranted?: boolean;
  observations?: string[];
  trackingStatus?: string;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required for external image analysis.' });
    return;
  }

  const rate = checkRateLimit(`vision:${user.uid}:${getHeader(req, 'x-forwarded-for')}`);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({ error: 'Rate limit exceeded. Please wait before requesting another image analysis.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as VisionRequestBody;
  if (!body.consentGranted) {
    res.status(400).json({ error: 'Explicit user consent is required before sending a camera frame for external analysis.' });
    return;
  }
  if (typeof body.base64Image !== 'string' || !body.base64Image) {
    res.status(400).json({ error: 'Image payload is required.' });
    return;
  }

  const rawData = body.base64Image.includes(',') ? body.base64Image.split(',')[1] : body.base64Image;
  if (!rawData || rawData.length > MAX_IMAGE_CHARS) {
    res.status(400).json({ error: 'Image payload exceeds maximum allowed size.' });
    return;
  }

  const exerciseName = typeof body.exerciseName === 'string' ? body.exerciseName.slice(0, 50) : 'exercise';
  const observations = Array.isArray(body.observations)
    ? body.observations.slice(0, 5).map(o => String(o).slice(0, 80)).join(', ')
    : 'none provided';
  const trackingStatus = typeof body.trackingStatus === 'string' ? body.trackingStatus.slice(0, 30) : 'unknown';

  const prompt = `The user explicitly consented to share one snapshot for observational form feedback on "${exerciseName}".
On-device tracking status: ${trackingStatus}.
On-device rule observations: ${observations}.
Provide ONE concise, actionable, non-medical coaching cue (under 22 words) focused on observable movement mechanics. If the image is unclear or occluded, say so rather than guessing.`;

  try {
    const advice = await callGemini(
      SAFETY_SYSTEM_PROMPT,
      [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inline_data: { mime_type: 'image/jpeg', data: rawData } },
          ],
        },
      ],
      120
    );
    res.status(200).json({ advice, source: 'server_gemini' });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'UNKNOWN';
    if (code === 'GEMINI_NOT_CONFIGURED') {
      res.status(503).json({ error: 'Server AI vision service is not configured.' });
      return;
    }
    res.status(502).json({ error: 'External image analysis is temporarily unavailable.' });
  }
}
