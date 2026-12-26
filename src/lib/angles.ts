export interface Point {
  x: number;
  y: number;
  z?: number;
}

export interface LandmarkLike {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

/**
 * Calculate the angle at vertex B formed by segments B-A and B-C (in degrees, 0–180).
 */
export function angleBetween(a: Point, b: Point, c: Point): number {
  const ba = { x: a.x - b.x, y: a.y - b.y };
  const bc = { x: c.x - b.x, y: c.y - b.y };

  const dot = ba.x * bc.x + ba.y * bc.y;
  const magA = Math.hypot(ba.x, ba.y);
  const magB = Math.hypot(bc.x, bc.y);

  if (magA === 0 || magB === 0) return 0;

  const cosAngle = Math.max(-1, Math.min(1, dot / (magA * magB)));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

/**
 * Angle of segment A-B relative to the vertical axis (0° = vertical, 90° = horizontal).
 */
export function angleToVertical(a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const mag = Math.hypot(dx, dy);
  if (mag === 0) return 0;

  const cosAngle = Math.max(-1, Math.min(1, Math.abs(dy) / mag));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

/**
 * Angle of segment A-B relative to the horizontal axis (0° = horizontal, 90° = vertical).
 */
export function angleToHorizontal(a: Point, b: Point): number {
  return 90 - angleToVertical(a, b);
}

/**
 * Distance between two points in the supplied coordinate space.
 */
export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Convert a normalized (0–1) landmark into aspect-ratio-corrected coordinates.
 * Defaults preserve compatibility while allowing videoWidth/videoHeight correction.
 */
export function getPoint(landmark: LandmarkLike, width = 1, height = 1): Point {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  return {
    x: landmark.x * safeW,
    y: landmark.y * safeH,
    z: landmark.z !== undefined ? landmark.z * safeW : undefined,
  };
}

/**
 * Compute midpoint between two landmarks in aspect-ratio-corrected space.
 */
export function midpoint(a: LandmarkLike, b: LandmarkLike, width = 1, height = 1): Point {
  const pa = getPoint(a, width, height);
  const pb = getPoint(b, width, height);
  return {
    x: (pa.x + pb.x) / 2,
    y: (pa.y + pb.y) / 2,
    z: pa.z !== undefined && pb.z !== undefined ? (pa.z + pb.z) / 2 : undefined,
  };
}

/**
 * Combine visibility and presence into a single conservative landmark confidence score (0–1).
 */
export function getLandmarkConfidence(landmark?: LandmarkLike | null): number {
  if (!landmark) return 0;
  const visibility = landmark.visibility ?? 1;
  const presence = landmark.presence ?? 1;
  return Math.max(0, Math.min(1, Math.min(visibility, presence)));
}

/**
 * Timestamp-aware exponential moving average.
 * Keeps filtering response consistent across variable camera frame rates.
 */
export function timeAwareEma(
  prev: number | null,
  next: number,
  deltaMs: number,
  timeConstantMs = 95
): number {
  if (prev === null || !Number.isFinite(prev)) return next;
  if (!Number.isFinite(next)) return prev;
  const clampedDt = Math.max(1, Math.min(250, deltaMs));
  const alpha = 1 - Math.exp(-clampedDt / Math.max(10, timeConstantMs));
  return prev + alpha * (next - prev);
}
