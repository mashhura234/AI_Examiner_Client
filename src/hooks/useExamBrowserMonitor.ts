import { useEffect, useRef, useCallback } from 'react';
import axios from '../interceptor';

export interface BrowserEventPayload {
  eventType: string;
  questionId?: number | null;
  details?: string | null;
  occurredAtUtc: string;
}

export function useExamBrowserMonitor(
  participantId: number | null | undefined,
  currentQuestionId: number | null | undefined,
  enabled: boolean
) {
  const queueRef = useRef<BrowserEventPayload[]>([]);
  const questionIdRef = useRef<number | null | undefined>(currentQuestionId);

  useEffect(() => {
    questionIdRef.current = currentQuestionId;
  }, [currentQuestionId]);

  const flushLogs = useCallback(async () => {
    if (!participantId || queueRef.current.length === 0) return;

    const batch = [...queueRef.current];
    queueRef.current = [];

    try {
      await axios.post(`/Participants/${participantId}/browser-logs`, { logs: batch });
    } catch {
      queueRef.current = [...batch, ...queueRef.current];
    }
  }, [participantId]);

  useEffect(() => {
    if (!enabled || !participantId) return;

    const recordEvent = (eventType: string, details?: string, immediateFlush = false) => {
      queueRef.current.push({
        eventType,
        questionId: questionIdRef.current ?? null,
        details: details ?? null,
        occurredAtUtc: new Date().toISOString(),
      });

      if (immediateFlush) {
        void flushLogs();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordEvent('TAB_HIDDEN', 'Browser tab hidden or minimized', true);
      } else {
        recordEvent('TAB_VISIBLE', 'Browser tab regained visibility', false);
      }
    };

    const handleWindowBlur = () => {
      recordEvent('WINDOW_BLUR', 'Exam window lost focus', false);
    };

    const handleWindowFocus = () => {
      recordEvent('WINDOW_FOCUS', 'Exam window regained focus', false);
    };

    const handleCopy = () => recordEvent('CLIPBOARD_COPY', 'Copy action detected', false);
    const handleCut = () => recordEvent('CLIPBOARD_CUT', 'Cut action detected', false);
    const handlePaste = () => recordEvent('CLIPBOARD_PASTE', 'Paste action detected', true);

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        recordEvent('FULLSCREEN_EXIT', 'Exited fullscreen mode', true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCut);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    const intervalId = window.setInterval(() => {
      void flushLogs();
    }, 15000);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCut);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      void flushLogs();
    };
  }, [enabled, participantId, flushLogs]);

  return { flushLogs };
}