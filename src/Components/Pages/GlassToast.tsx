import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import '../../Styles/GlassToast.css';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'primary';
}

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  isFollowUpPopup: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  success: (message: string, durationMs?: number) => void;
  error: (message: string, durationMs?: number) => void;
  warning: (message: string, durationMs?: number) => void;
  info: (message: string, durationMs?: number) => void;
  confirm: (options: ConfirmOptions | string) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const MAX_VISIBLE_TOASTS = 3;

const VARIANT_ICONS: Record<ToastVariant, string> = {
  success: '✓',
  error: '✕',
  warning: '⚠',
  info: 'ℹ',
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const nextIdRef = useRef<number>(1);
  const popupCounterRef = useRef<number>(0);
  const timersRef = useRef(new Map<number, number>());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts(prev => prev.filter(item => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info', durationMs?: number) => {
      const trimmed = String(message ?? '').trim();
      if (!trimmed) return;

      const id = nextIdRef.current++;
      popupCounterRef.current += 1;
      const isFollowUpPopup = popupCounterRef.current >= 2;
      const defaultDuration = variant === 'error' ? 5000 : isFollowUpPopup ? 4200 : 3500;
      const timeout = durationMs ?? defaultDuration;

      setToasts(prev => [
        ...prev.slice(-(MAX_VISIBLE_TOASTS - 1)),
        { id, message: trimmed, variant, isFollowUpPopup },
      ]);

      if (timeout > 0) {
        const timerId = window.setTimeout(() => {
          dismissToast(id);
        }, timeout);
        timersRef.current.set(id, timerId);
      }
    },
    [dismissToast]
  );

  const success = useCallback(
    (msg: string, durationMs?: number) => showToast(msg, 'success', durationMs),
    [showToast]
  );
  const error = useCallback(
    (msg: string, durationMs?: number) => showToast(msg, 'error', durationMs),
    [showToast]
  );
  const warning = useCallback(
    (msg: string, durationMs?: number) => showToast(msg, 'warning', durationMs),
    [showToast]
  );
  const info = useCallback(
    (msg: string, durationMs?: number) => showToast(msg, 'info', durationMs),
    [showToast]
  );

  const confirm = useCallback((options: ConfirmOptions | string): Promise<boolean> => {
    const normalized: ConfirmOptions =
      typeof options === 'string' ? { message: options } : options;

    return new Promise<boolean>(resolve => {
      setPendingConfirm(prev => {
        if (prev) prev.resolve(false);
        return {
          title: normalized.title ?? 'Please Confirm',
          message: normalized.message,
          confirmText: normalized.confirmText ?? 'Confirm',
          cancelText: normalized.cancelText ?? 'Cancel',
          variant: normalized.variant ?? 'primary',
          resolve,
        };
      });
    });
  }, []);

  const handleConfirmChoice = useCallback((confirmed: boolean) => {
    setPendingConfirm(prev => {
      if (prev) prev.resolve(confirmed);
      return null;
    });
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, success, error, warning, info, confirm }}>
      {children}

      <div className="ai-toast-container" role="region" aria-live="polite" aria-label="Notifications">
        {toasts.map(item => (
          <div
            key={item.id}
            className={`ai-toast ai-toast--${item.variant} ${item.isFollowUpPopup ? 'ai-toast--spotlight' : ''}`}
            role="status"
          >
            <div className="ai-toast__content">
              <span className="ai-toast__icon" aria-hidden="true">
                {VARIANT_ICONS[item.variant]}
              </span>
              <div className="ai-toast__text-group">
                <span className="ai-toast__message">{item.message}</span>
              </div>
            </div>
            <button
              type="button"
              className="ai-toast__close"
              onClick={() => dismissToast(item.id)}
              aria-label="Close notification"
            >
              &times;
            </button>
          </div>
        ))}
      </div>

      {pendingConfirm && (
        <div
          className="ai-confirm-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-confirm-title"
          onClick={() => handleConfirmChoice(false)}
        >
          <div className="ai-confirm-modal" onClick={e => e.stopPropagation()}>
            <h4 id="ai-confirm-title" className="ai-confirm-title">
              {pendingConfirm.title}
            </h4>
            <p className="ai-confirm-message">{pendingConfirm.message}</p>
            <div className="ai-confirm-actions">
              <button
                type="button"
                className="ai-confirm-btn ai-confirm-btn--cancel"
                onClick={() => handleConfirmChoice(false)}
              >
                {pendingConfirm.cancelText}
              </button>
              <button
                type="button"
                className={`ai-confirm-btn ai-confirm-btn--${pendingConfirm.variant}`}
                onClick={() => handleConfirmChoice(true)}
              >
                {pendingConfirm.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
};