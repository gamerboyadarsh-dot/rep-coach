import { useEffect, useState, useRef } from 'react';

export type VoiceCommand =
  | 'start_squats'
  | 'start_pushups'
  | 'start_plank'
  | 'start_jumping_jacks'
  | 'finish_workout'
  | null;

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  start(): void;
  stop(): void;
}

export function useVoiceCommand(active: boolean) {
  const [command, setCommand] = useState<VoiceCommand>(null);
  const [isListening, setIsListening] = useState(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    let disposed = false;
    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      if (!disposed) setIsListening(true);
    };

    recognition.onerror = () => {
      if (!disposed) setIsListening(false);
    };

    recognition.onend = () => {
      if (!disposed) {
        setIsListening(false);
        if (activeRef.current) {
          try {
            recognition.start();
          } catch {
            // Browser may block rapid restarts
          }
        }
      }
    };

    recognition.onresult = (event) => {
      const idx = event.resultIndex;
      const transcript = event.results[idx]?.[0]?.transcript?.toLowerCase() || '';

      if (transcript.includes('start squat')) setCommand('start_squats');
      else if (transcript.includes('start push up') || transcript.includes('start pushup')) setCommand('start_pushups');
      else if (transcript.includes('start plank')) setCommand('start_plank');
      else if (transcript.includes('start jumping jack') || transcript.includes('start jack')) setCommand('start_jumping_jacks');
      else if (transcript.includes('finish') || transcript.includes('stop workout') || transcript.includes('end workout')) {
        setCommand('finish_workout');
      }
    };

    try {
      recognition.start();
    } catch {
      // Ignore if permission denied or already running
    }

    return () => {
      disposed = true;
      recognition.onend = null;
      recognition.onresult = null;
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
      setIsListening(false);
    };
  }, [active]);

  useEffect(() => {
    if (!command) return;
    const t = setTimeout(() => setCommand(null), 900);
    return () => clearTimeout(t);
  }, [command]);

  return { command, isListening };
}
