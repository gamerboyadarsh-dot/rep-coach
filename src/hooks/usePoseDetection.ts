import { useEffect, useRef, useState, useCallback } from 'react';
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import { angleBetween, getLandmarkConfidence, getPoint } from '../lib/angles';
import { getCameraDeviceId, setCameraDeviceId } from '../lib/settings';
import type { PoseLandmarkData } from '../lib/movement/types';

export type PoseLandmark = {
  x: number;
  y: number;
  z: number;
  visibility: number;
  presence: number;
};

export interface PoseFramePayload {
  landmarks: PoseLandmark[] | null;
  timestampMs: number;
  videoWidth: number;
  videoHeight: number;
  brightnessEstimate: number | null;
}

export interface UsePoseDetectionOptions {
  onFrame?: (frame: PoseFramePayload) => void;
  drawSkeleton?: boolean;
  emitReactLandmarks?: boolean; // Set false during high-perf workouts to avoid 25fps full-app rerenders
}

export interface UsePoseDetectionReturn {
  isLoaded: boolean;
  isModelLoading: boolean;
  landmarks: PoseLandmark[] | null;
  poseConfidence: number;
  cameraCount: number;
  cameras: MediaDeviceInfo[];
  videoRef: React.RefObject<HTMLVideoElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  startCamera: (overrideDeviceId?: string | null) => Promise<void>;
  stopCamera: () => void;
  toggleCamera: () => Promise<void>;
  captureCompositeFrame: (includeSkeleton?: boolean, maxWidth?: number) => string | null;
  isFrontFacing: boolean;
  error: string | null;
}

// Keep aligned with @mediapipe/tasks-vision installed in package.json
const MEDIAPIPE_VERSION = '0.10.35';

function humanizeError(err: unknown): string {
  if (!(err instanceof Error)) return 'Unknown camera error.';
  if (err.name === 'NotAllowedError') return 'Camera access denied. Please allow camera permission and try again.';
  if (err.name === 'NotFoundError') return 'No camera found on this device.';
  if (err.name === 'OverconstrainedError') return 'The selected camera could not be started. Try switching cameras.';
  if (err.name === 'NotReadableError') return 'Camera is already in use by another app.';
  return `Camera error: ${err.message}`;
}

function labelIsFrontFacing(label: string): boolean {
  const lower = label.toLowerCase();
  return lower.includes('front') || lower.includes('user') || lower.includes('facetime');
}

export function usePoseDetection(options?: UsePoseDetectionOptions): UsePoseDetectionReturn {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isModelLoading, setIsModelLoading] = useState(true);
  const [landmarks, setLandmarks] = useState<PoseLandmark[] | null>(null);
  const [poseConfidence, setPoseConfidence] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isFrontFacing, setIsFrontFacing] = useState(true);
  const [cameraCount, setCameraCount] = useState(0);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const lastResultTimeRef = useRef<number>(0);
  const lastUiEmitRef = useRef<number>(0);
  const lastBrightnessSampleRef = useRef<number>(0);
  const brightnessRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const cameraListRef = useRef<MediaDeviceInfo[]>([]);
  const currentDeviceIdRef = useRef<string | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const onFrameRef = useRef(options?.onFrame);
  onFrameRef.current = options?.onFrame;
  const drawSkeletonRef = useRef(options?.drawSkeleton ?? true);
  drawSkeletonRef.current = options?.drawSkeleton ?? true;
  const emitReactRef = useRef(options?.emitReactLandmarks ?? false);
  emitReactRef.current = options?.emitReactLandmarks ?? false;

  const refreshCameraList = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter(d => d.kind === 'videoinput');
      cameraListRef.current = videoDevices;
      setCameras(videoDevices);
      setCameraCount(videoDevices.length);

      const savedId = getCameraDeviceId();
      if (savedId && videoDevices.find(c => c.deviceId === savedId)) {
        currentDeviceIdRef.current = savedId;
      } else if (videoDevices.length > 0) {
        const front = videoDevices.find(c => labelIsFrontFacing(c.label));
        currentDeviceIdRef.current = front ? front.deviceId : videoDevices[0].deviceId;
      }
    } catch {
      // enumerateDevices can fail silently before permissions
    }
  }, []);

  const stopCamera = useCallback(() => {
    runningRef.current = false;
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setLandmarks(null);
    setPoseConfidence(0);
  }, []);

  const startStream = useCallback(async (deviceId?: string | null) => {
    setError(null);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }

      const constraints: MediaStreamConstraints = {
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        // Fallback if saved deviceId no longer exists
        if (deviceId && err instanceof Error && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } else {
          throw err;
        }
      }

      streamRef.current = stream;

      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter(d => d.kind === 'videoinput');
      cameraListRef.current = videoDevices;
      setCameras(videoDevices);
      setCameraCount(videoDevices.length);

      const track = stream.getVideoTracks()[0];
      const settings = track.getSettings();
      let front = true;
      if (settings.facingMode) front = settings.facingMode === 'user';
      else if (track.label) front = labelIsFrontFacing(track.label);
      setIsFrontFacing(front);

      const activeDeviceId = settings.deviceId ?? deviceId;
      if (activeDeviceId) {
        currentDeviceIdRef.current = activeDeviceId;
        setCameraDeviceId(activeDeviceId);
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      setError(humanizeError(err));
      throw err;
    }
  }, []);

  const sampleBrightness = useCallback((video: HTMLVideoElement): number | null => {
    const now = performance.now();
    if (now - lastBrightnessSampleRef.current < 1500) return brightnessRef.current;
    lastBrightnessSampleRef.current = now;

    try {
      if (!sampleCanvasRef.current) {
        sampleCanvasRef.current = document.createElement('canvas');
        sampleCanvasRef.current.width = 32;
        sampleCanvasRef.current.height = 18;
      }
      const sctx = sampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
      if (!sctx) return brightnessRef.current;
      sctx.drawImage(video, 0, 0, 32, 18);
      const pixels = sctx.getImageData(0, 0, 32, 18).data;
      let total = 0;
      const count = pixels.length / 4;
      for (let i = 0; i < pixels.length; i += 4) {
        total += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      }
      brightnessRef.current = Math.round(total / count);
    } catch {
      // ignore read errors
    }
    return brightnessRef.current;
  }, []);

  const predictWebcam = useCallback(() => {
    if (!runningRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const landmarker = poseLandmarkerRef.current;

    if (!video || !canvas || !landmarker || video.videoWidth === 0 || video.videoHeight === 0 || video.readyState < 2) {
      animationFrameRef.current = requestAnimationFrame(predictWebcam);
      return;
    }

    // Throttle inference to ~24 fps to preserve responsiveness on ordinary laptops/phones
    const now = performance.now();
    if (now - lastResultTimeRef.current < 42) {
      animationFrameRef.current = requestAnimationFrame(predictWebcam);
      return;
    }
    lastResultTimeRef.current = now;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      animationFrameRef.current = requestAnimationFrame(predictWebcam);
      return;
    }

    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    let result: PoseLandmarkerResult | null = null;
    try {
      result = landmarker.detectForVideo(video, now);
    } catch {
      animationFrameRef.current = requestAnimationFrame(predictWebcam);
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const brightnessEstimate = sampleBrightness(video);
    let points: PoseLandmark[] | null = null;
    let avgConf = 0;

    if (result?.landmarks && result.landmarks.length > 0) {
      const raw = result.landmarks[0];
      points = raw.map(l => ({
        x: l.x,
        y: l.y,
        z: l.z ?? 0,
        visibility: l.visibility ?? 1,
        presence: (l as { presence?: number }).presence ?? 1,
      }));

      const keyJoints = [11, 12, 13, 14, 23, 24, 25, 26];
      avgConf = Math.round(
        (keyJoints.reduce((sum, i) => sum + getLandmarkConfidence(points![i]), 0) / keyJoints.length) * 100
      );

      if (drawSkeletonRef.current) {
        drawConnections(ctx, points, canvas.width, canvas.height);
        drawLandmarks(ctx, points, canvas.width, canvas.height);
      }
    }

    // Deliver high-frequency frame directly via callback (zero parent React rerender!)
    onFrameRef.current?.({
      landmarks: points,
      timestampMs: now,
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      brightnessEstimate,
    });

    // Throttle React state updates to ~5 Hz unless caller opted into full-rate landmarks
    if (now - lastUiEmitRef.current > 200) {
      lastUiEmitRef.current = now;
      setPoseConfidence(avgConf);
      if (emitReactRef.current) {
        setLandmarks(points);
      }
    }

    animationFrameRef.current = requestAnimationFrame(predictWebcam);
  }, [sampleBrightness]);

  const startCameraAndDetect = useCallback(
    async (overrideDeviceId?: string | null) => {
      await refreshCameraList();
      const chosenId = overrideDeviceId !== undefined ? overrideDeviceId : currentDeviceIdRef.current;
      await startStream(chosenId);
      runningRef.current = true;
      lastResultTimeRef.current = 0;
      if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = requestAnimationFrame(predictWebcam);
    },
    [refreshCameraList, startStream, predictWebcam]
  );

  const toggleCamera = useCallback(async () => {
    const list = cameraListRef.current;
    if (list.length <= 1) return;
    const currentIndex = list.findIndex(c => c.deviceId === currentDeviceIdRef.current);
    const nextCamera = list[(currentIndex + 1) % list.length];
    const wasRunning = runningRef.current;
    stopCamera();
    try {
      await startStream(nextCamera.deviceId);
      if (wasRunning) {
        runningRef.current = true;
        animationFrameRef.current = requestAnimationFrame(predictWebcam);
      }
    } catch {
      // Error already humanized and stored
    }
  }, [startStream, stopCamera, predictWebcam]);

  /**
   * Captures the REAL camera video frame composited with the optional skeleton overlay canvas.
   * Fixes the earlier bug that only captured the transparent skeleton canvas.
   */
  const captureCompositeFrame = useCallback((includeSkeleton = true, maxWidth = 480): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;

    const scale = Math.min(1, maxWidth / video.videoWidth);
    const targetW = Math.round(video.videoWidth * scale);
    const targetH = Math.round(video.videoHeight * scale);

    const offscreen = document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, targetW, targetH);
    if (includeSkeleton && canvasRef.current && canvasRef.current.width > 0) {
      ctx.drawImage(canvasRef.current, 0, 0, targetW, targetH);
    }

    try {
      return offscreen.toDataURL('image/jpeg', 0.6);
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const initPose = async () => {
      setIsModelLoading(true);
      try {
        const fileset = await FilesetResolver.forVisionTasks(
          `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`
        );

        let poseLandmarker: PoseLandmarker;
        try {
          poseLandmarker = await PoseLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        } catch {
          poseLandmarker = await PoseLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        }

        if (cancelled) {
          poseLandmarker.close();
          return;
        }
        poseLandmarkerRef.current = poseLandmarker;
        setIsLoaded(true);
        await refreshCameraList();
      } catch (err) {
        if (!cancelled) {
          setError(`Failed to load pose detection model: ${err instanceof Error ? err.message : 'Unknown error'}`);
        }
      } finally {
        if (!cancelled) setIsModelLoading(false);
      }
    };

    initPose();

    return () => {
      cancelled = true;
      stopCamera();
      poseLandmarkerRef.current?.close();
      poseLandmarkerRef.current = null;
    };
  }, [stopCamera, refreshCameraList]);

  return {
    isLoaded,
    isModelLoading,
    landmarks,
    poseConfidence,
    cameraCount,
    cameras,
    videoRef,
    canvasRef,
    startCamera: startCameraAndDetect,
    stopCamera,
    toggleCamera,
    captureCompositeFrame,
    isFrontFacing,
    error,
  };
}

function drawConnections(
  ctx: CanvasRenderingContext2D,
  landmarks: PoseLandmarkData[],
  width: number,
  height: number
) {
  const connections = [
    [11, 12], [11, 23], [12, 24], [23, 24],
    [12, 14], [14, 16],
    [11, 13], [13, 15],
    [24, 26], [26, 28],
    [23, 25], [25, 27],
  ];

  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const [i, j] of connections) {
    const a = landmarks[i];
    const b = landmarks[j];
    const cA = getLandmarkConfidence(a);
    const cB = getLandmarkConfidence(b);
    if (a && b && cA > 0.35 && cB > 0.35) {
      const strong = Math.min(cA, cB) >= 0.6;
      ctx.strokeStyle = strong ? 'rgba(132, 204, 22, 0.85)' : 'rgba(245, 158, 11, 0.65)';
      ctx.beginPath();
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(b.x * width, b.y * height);
      ctx.stroke();
    }
  }
}

function drawLandmarks(
  ctx: CanvasRenderingContext2D,
  landmarks: PoseLandmarkData[],
  width: number,
  height: number
) {
  const indices = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

  for (const i of indices) {
    const lm = landmarks[i];
    const conf = getLandmarkConfidence(lm);
    if (lm && conf > 0.35) {
      const strong = conf >= 0.6;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lm.x * width, lm.y * height, 4, 0, 2 * Math.PI);
      ctx.fill();

      ctx.strokeStyle = strong ? 'rgba(132, 204, 22, 0.9)' : 'rgba(245, 158, 11, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lm.x * width, lm.y * height, 7, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }

  ctx.font = "600 12px 'JetBrains Mono', monospace";

  // Aspect-ratio-corrected joint angle labels
  const drawAngleText = (aIdx: number, bIdx: number, cIdx: number) => {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    const c = landmarks[cIdx];
    if (!a || !b || !c) return;
    if (Math.min(getLandmarkConfidence(a), getLandmarkConfidence(b), getLandmarkConfidence(c)) < 0.5) return;

    const angle = Math.round(
      angleBetween(getPoint(a, width, height), getPoint(b, width, height), getPoint(c, width, height))
    );
    const tx = b.x * width + 12;
    const ty = b.y * height - 10;
    ctx.fillStyle = 'rgba(11, 15, 25, 0.72)';
    ctx.beginPath();
    ctx.roundRect(tx - 5, ty - 12, 38, 18, 5);
    ctx.fill();
    ctx.fillStyle = '#d9f99d';
    ctx.fillText(`${angle}°`, tx, ty + 1);
  };

  drawAngleText(11, 13, 15);
  drawAngleText(12, 14, 16);
  drawAngleText(23, 25, 27);
  drawAngleText(24, 26, 28);
}
