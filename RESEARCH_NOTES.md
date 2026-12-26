# RepCoach Research & Technical Differentiation Notes

> **Important Disclaimer:** These notes document preliminary engineering hypotheses and evaluation plans. They do **not** constitute legal advice, a formal patentability opinion, or a freedom-to-operate determination.

## Proposed Technical Focus

**Confidence-Calibrated Personal Movement Modelling with Repetition-Level Evidence and Verified Coaching Response**

The system integrates five connected engineering layers inside RepCoach:
1. **Personal Movement Passport** (`src/lib/movement/passport.ts`): stores user-specific baseline distributions (ROM, tempo, bottom angle, left–right difference, stability, confidence, camera view, aspect ratio) without claiming universal or medical norms.
2. **Repetition-Level Forensics Engine** (`src/lib/movement/engine.ts`): segments each repetition into explicit phases (`setup`, `descent`/`concentric`/`open`, `bottom`/`peak`, `ascent`/`eccentric`/`close`, `completion`) with timestamps, measurements, confidence scores, and auditable `whyAssessed` justifications.
3. **Confidence-Aware Assessment** (`src/lib/movement/confidence.ts`): combines landmark visibility, presence, coverage, framing bounds, and temporal jump stability into `GOOD_TRACKING`, `LIMITED_TRACKING`, and `NOT_ASSESSED` tiers. Low-confidence observations are never penalized as poor form.
4. **Verified Adaptive Coaching Loop** (`src/lib/movement/coaching.ts`): links presented cues to pre-cue vs post-cue feature distributions and classifies outcomes as `improved`, `no_meaningful_change`, `unexpected_direction`, `insufficient_evidence`, or `tracking_changed` — avoiding causal overclaims.
5. **Longitudinal Movement Analytics** (`src/lib/movement/analytics.ts`): computes a transparent Exercise Consistency Index (CV-based) and guards comparisons when exercise, camera view, or tracking confidence differ.

## Research Questions to Investigate Empirically

1. Do user-specific movement baselines improve within-subject assessment consistency relative to fixed population thresholds?
2. How much does confidence-gated assessment (`NOT_ASSESSED` / `LIMITED_TRACKING`) reduce false-positive form alerts under partial occlusion or poor lighting?
3. Do phase-level forensic explanations improve user comprehension compared to binary good/bad rep labels?
4. Does ranking coaching cues by observed historical pre/post response improve feature consistency across sessions?
5. How strongly do camera azimuth (`front` vs `angled` vs `side`) and aspect ratio affect joint-angle error?

## Real-World Validation Protocol (Not Yet Run)

Mock pose sequences in `tests/` verify deterministic logic **only** — they do **not** validate real-world biomechanical accuracy. A proper empirical study should include:
- Consenting participants performing standardized sets across multiple lighting and camera-angle setups.
- Dual-annotated ground truth (video review) for rep boundaries, phase timestamps, and observed deviations.
- Metrics: rep-count MAE / exact accuracy, false-positive rate, missed-rep rate, phase boundary IoU, Cohen's kappa against human reviewers, ECE/calibration curve for confidence tiers, and end-to-end latency on mid-range mobile devices.
- Explicit documentation of dataset demographics, clothing/occlusion effects, and camera hardware limitations.

## Preliminary Prior-Art Landscape to Review

Before pursuing any IP filings, conduct a thorough search across:
- Consumer camera-based fitness coaching apps (pose estimation + real-time cues).
- Patents/papers on vision-based repetition counting, temporal phase segmentation, and kinematic uncertainty estimation.
- Adaptive intelligent tutoring / motor-learning feedback loops tracking pre/post execution metrics.
