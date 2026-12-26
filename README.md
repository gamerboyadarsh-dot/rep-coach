# RepCoach — Personal Movement Intelligence

**Live Deployment:** [https://rep-coach-two.vercel.app](https://rep-coach-two.vercel.app)

RepCoach is a privacy-first, camera-based fitness coaching platform powered by on-device MediaPipe Pose Landmarker, deterministic movement analysis, personalized baselines, repetition-level forensics, confidence-aware assessment, and adaptive coaching.

> **Disclaimer:** RepCoach is an observational fitness coaching platform, not a medical diagnostic device. Stop exercising and consult a qualified healthcare professional if you experience pain, dizziness, chest discomfort, or signs of injury.

## Core Capabilities

- **Personal Movement Passport** (`src/lib/movement/passport.ts`, `MovementPassportView.tsx`): builds user-specific baselines (ROM, tempo, bottom angle, left–right difference, stability, confidence, camera view) and detects when recalibration is recommended.
- **Repetition-Level Forensics** (`src/lib/movement/engine.ts`, `RepForensicsModal.tsx`): segments each rep into explicit phases with timestamps, confidence scores, observations, and auditable `whyAssessed` justifications.
- **Confidence-Aware Computer Vision** (`src/lib/movement/confidence.ts`): classifies tracking into `GOOD_TRACKING`, `LIMITED_TRACKING`, and `NOT_ASSESSED`. Low-confidence tracking is never penalized as bad form.
- **Verified Adaptive Coaching Loop** (`src/lib/movement/coaching.ts`): evaluates observable pre-cue vs post-cue changes (`improved`, `no_meaningful_change`, `unexpected_direction`, `insufficient_evidence`, `tracking_changed`) without causal overclaims.
- **Isometric Hold Tracking**: separates plank hold duration strictly from repetition counts, partitioning time into acceptable alignment, deviation observed, and insufficient confidence.
- **Universal Exercise Library**: `squat`, `pushup`, `lunge`, `bicep_curl`, `shoulder_press`, `jumping_jack`, and `plank` with camera framing instructions and warm-up suggestions.
- **Authoritative Session Controller** (`src/lib/movement/sessionController.ts`): unified active/pause duration accounting across manual completion, auto-goal completion, pause/resume, and interruption, with duplicate-submission guards.
- **Longitudinal Analytics & Reports** (`src/components/AnalyticsView.tsx`): Exercise Consistency Index (transparent CV-based score), fair session comparison, personal records beyond rep count, and Markdown/JSON export.
- **Workout Planner & Smart Rest Timer** (`src/components/WorkoutPlannerView.tsx`): build, save, and launch routines with configurable targets and rest timers.
- **Local-First Privacy & Server-Side AI** (`api/coach.ts`, `api/vision-coach.ts`, `src/lib/genAI.ts`): no API secrets in frontend bundles. All AI requests route through authenticated, rate-limited, consent-gated serverless endpoints with grounded local deterministic fallbacks.

## Environment Variables

Copy `.env.example` to `.env` for local development (never commit `.env`).

### Client-Side (Vite)
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_AI_API_BASE` *(optional — defaults to same-origin `/api/*`)*

### Server-Side Only (Vercel / Backend — NEVER prefix with `VITE_`)
- `GEMINI_API_KEY`
- `GEMINI_MODEL` *(default: `gemini-2.5-flash`)*
- `FIREBASE_WEB_API_KEY` *(for server-side Firebase ID token verification)*
- `ALLOWED_ORIGINS` *(comma-separated CORS allowlist)*
- `AI_RATE_LIMIT_PER_MIN` *(default: `20`)*

## Commands

```bash
npm install
npm run dev       # Local development server
npm test          # Vitest deterministic engine & logic tests
npm run build     # TypeScript check + production Vite build
npm run lint      # oxlint check
```

## Firestore Schema & Rules

Deploy `firestore.rules` and `firestore.indexes.json`:
```bash
firebase deploy --only firestore:rules,firestore:indexes
```

Collections under `users/{uid}`:
- `users/{uid}` — lean profile, settings, and summary totals
- `users/{uid}/workoutSessions/{sessionId}` — full session & rep forensics records
- `users/{uid}/movementProfiles/{exerciseId}` — Personal Movement Passport baselines
- `users/{uid}/coachingEvents/{eventId}` — cue presentation & pre/post observations
- `users/{uid}/workoutPlans/{planId}` — saved workout routines
- `users/{uid}/dailyActivity/{YYYY-MM-DD}` — daily activity index

See [`RESEARCH_NOTES.md`](./RESEARCH_NOTES.md) for research hypotheses, prior-art notes, and the real-world validation protocol.
