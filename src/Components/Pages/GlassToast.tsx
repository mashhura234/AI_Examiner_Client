import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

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

const VARIANT_META: Record<ToastVariant, { icon: string; badge: string }> = {
  success: { icon: '✓', badge: 'Success' },
  error: { icon: '✕', badge: 'Error' },
  warning: { icon: '⚠', badge: 'Notice' },
  info: { icon: 'ℹ', badge: 'Update' },
};

const GLASS_STYLES_ID = 'ai-examiner-glass-toast-styles';

const GLASS_THEME_CSS = `
  @keyframes aiGlassPopIn {
    0% {
      opacity: 0;
      transform: translateY(10px) scale(0.95);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes aiSpotlightPulse {
    0% {
      box-shadow:
        0 18px 44px rgba(28, 42, 26, 0.24),
        0 0 0 0 rgba(55, 85, 52, 0.34),
        inset 0 1px 0 rgba(255, 255, 255, 0.9);
    }
    70% {
      box-shadow:
        0 20px 48px rgba(28, 42, 26, 0.28),
        0 0 0 10px rgba(55, 85, 52, 0),
        inset 0 1px 0 rgba(255, 255, 255, 0.95);
    }
    100% {
      box-shadow:
        0 18px 44px rgba(28, 42, 26, 0.25),
        0 0 0 0 rgba(55, 85, 52, 0),
        inset 0 1px 0 rgba(255, 255, 255, 0.92);
    }
  }

  .ai-toast-container {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 10000;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    width: min(92vw, 460px);
    pointer-events: none;
  }

  .ai-toast {
    pointer-events: auto;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 15px 18px;
    border-radius: 16px;
    background: linear-gradient(
      135deg,
      rgba(255, 252, 245, 0.86) 0%,
      rgba(244, 239, 226, 0.78) 100%
    );
    backdrop-filter: blur(18px) saturate(145%);
    -webkit-backdrop-filter: blur(18px) saturate(145%);
    border: 1px solid rgba(255, 255, 255, 0.78);
    box-shadow:
      0 14px 34px rgba(34, 43, 30, 0.18),
      inset 0 1px 0 rgba(255, 255, 255, 0.85);
    color: #1f261d;
    animation: aiGlassPopIn 0.24s cubic-bezier(0.2, 0.9, 0.3, 1) both;
  }

  /* 2nd pop-up / follow-up status toast: extra visible & eye-catching while keeping the warm glass theme */
  .ai-toast--spotlight {
    padding: 17px 20px;
    border-radius: 18px;
    background: linear-gradient(
      135deg,
      rgba(255, 254, 250, 0.94) 0%,
      rgba(235, 244, 234, 0.9) 100%
    );
    border: 1.5px solid rgba(55, 85, 52, 0.42);
    animation:
      aiGlassPopIn 0.25s cubic-bezier(0.2, 0.9, 0.3, 1) both,
      aiSpotlightPulse 1.35s ease-out 1;
  }

  .ai-toast--success.ai-toast--spotlight {
    border-color: rgba(46, 125, 50, 0.55);
    background: linear-gradient(
      135deg,
      rgba(255, 254, 250, 0.95) 0%,
      rgba(225, 242, 226, 0.9) 100%
    );
  }

  .ai-toast--error.ai-toast--spotlight {
    border-color: rgba(201, 42, 42, 0.52);
    background: linear-gradient(
      135deg,
      rgba(255, 252, 251, 0.95) 0%,
      rgba(252, 228, 226, 0.9) 100%
    );
  }

  .ai-toast--warning.ai-toast--spotlight {
    border-color: rgba(217, 119, 6, 0.55);
    background: linear-gradient(
      135deg,
      rgba(255, 253, 248, 0.95) 0%,
      rgba(253, 238, 212, 0.9) 100%
    );
  }

  .ai-toast--info.ai-toast--spotlight {
    border-color: rgba(55, 85, 52, 0.5);
    background: linear-gradient(
      135deg,
      rgba(255, 254, 250, 0.95) 0%,
      rgba(236, 242, 234, 0.9) 100%
    );
  }

  .ai-toast__content {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .ai-toast__icon {
    width: 32px;
    height: 32px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.95rem;
    font-weight: 700;
    flex-shrink: 0;
    background: rgba(55, 85, 52, 0.14);
    color: #2c472a;
    border: 1px solid rgba(55, 85, 52, 0.22);
  }

  .ai-toast--success .ai-toast__icon {
    background: rgba(46, 125, 50, 0.18);
    color: #1f6324;
    border-color: rgba(46, 125, 50, 0.32);
  }

  .ai-toast--error .ai-toast__icon {
    background: rgba(201, 42, 42, 0.16);
    color: #b02222;
    border-color: rgba(201, 42, 42, 0.3);
  }

  .ai-toast--warning .ai-toast__icon {
    background: rgba(217, 119, 6, 0.18);
    color: #a85603;
    border-color: rgba(217, 119, 6, 0.32);
  }

  .ai-toast__text-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .ai-toast__tag {
    align-self: flex-start;
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 2px 8px;
    border-radius: 999px;
    background: #375534;
    color: #f7f9f4;
  }

  .ai-toast__message {
    font-size: 0.96rem;
    font-weight: 600;
    line-height: 1.4;
    color: #1e241c;
  }

  .ai-toast--spotlight .ai-toast__message {
    font-size: 1rem;
    font-weight: 700;
  }

  .ai-toast__close {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: 1px solid rgba(55, 85, 52, 0.18);
    background: rgba(255, 255, 255, 0.55);
    color: #2c3529;
    font-size: 1.15rem;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s ease, transform 0.15s ease;
  }

  .ai-toast__close:hover {
    background: rgba(55, 85, 52, 0.15);
    transform: scale(1.04);
  }

  /* Glassmorphism Confirmation Modal matching warm cream + forest green theme */
  .ai-confirm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 10001;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
    background: rgba(27, 34, 24, 0.28);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }

  .ai-confirm-modal {
    width: min(92vw, 430px);
    padding: 24px 26px;
    border-radius: 20px;
    background: linear-gradient(
      145deg,
      rgba(255, 252, 245, 0.88) 0%,
      rgba(243, 237, 223, 0.8) 100%
    );
    backdrop-filter: blur(20px) saturate(145%);
    -webkit-backdrop-filter: blur(20px) saturate(145%);
    border: 1px solid rgba(255, 255, 255, 0.82);
    box-shadow:
      0 22px 50px rgba(24, 32, 21, 0.24),
      inset 0 1px 0 rgba(255, 255, 255, 0.9);
    color: #1f261d;
    animation: aiGlassPopIn 0.22s cubic-bezier(0.2, 0.9, 0.3, 1) both;
  }

  .ai-confirm-title {
    margin: 0 0 8px;
    font-size: 1.15rem;
    font-weight: 700;
    color: #2f4b2d;
  }

  .ai-confirm-message {
    margin: 0 0 22px;
    font-size: 0.95rem;
    line-height: 1.5;
    color: #3b3831;
  }

  .ai-confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }

  .ai-confirm-btn {
    padding: 9px 18px;
    border-radius: 10px;
    font-size: 0.9rem;
    font-weight: 600;
    cursor: pointer;
    transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
  }

  .ai-confirm-btn:hover {
    transform: translateY(-1px);
  }

  .ai-confirm-btn--cancel {
    background: rgba(255, 255, 255, 0.65);
    color: #2c3329;
    border: 1px solid rgba(55, 85, 52, 0.24);
  }

  .ai-confirm-btn--cancel:hover {
    background: rgba(255, 255, 255, 0.88);
  }

  .ai-confirm-btn--primary {
    background: linear-gradient(135deg, #375534 0%, #2a4228 100%);
    color: #f7faf5;
    border: 1px solid rgba(255, 255, 255, 0.22);
    box-shadow: 0 6px 16px rgba(55, 85, 52, 0.28);
  }

  .ai-confirm-btn--danger {
    background: linear-gradient(135deg, #d64545 0%, #b52b2b 100%);
    color: #ffffff;
    border: 1px solid rgba(255, 255, 255, 0.25);
    box-shadow: 0 6px 16px rgba(196, 54, 54, 0.28);
  }
`;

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
      <style id={GLASS_STYLES_ID}>{GLASS_THEME_CSS}</style>
      {children}

      <div className="ai-toast-container" role="region" aria-live="polite" aria-label="Notifications">
        {toasts.map(item => {
          const meta = VARIANT_META[item.variant];
          return (
            <div
              key={item.id}
              className={`ai-toast ai-toast--${item.variant} ${item.isFollowUpPopup ? 'ai-toast--spotlight' : ''}`}
              role="status"
            >
              <div className="ai-toast__content">
                <span className="ai-toast__icon" aria-hidden="true">
                  {meta.icon}
                </span>
                <div className="ai-toast__text-group">
                  {item.isFollowUpPopup && (
                    <span className="ai-toast__tag">{meta.badge}</span>
                  )}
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
          );
        })}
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