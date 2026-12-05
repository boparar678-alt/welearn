import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Maximize2, ShieldAlert } from 'lucide-react';

export type ExamShieldReason = 'focus' | 'screenshot' | 'fullscreen' | null;

interface UseExamGuardOptions {
  active: boolean;
  lockNavigation?: boolean;
  maxViolations?: number;
  sessionViolationKey?: string;
  onMaxViolations?: () => void;
  broadcastNavLock?: boolean;
}

export function supportsFullscreenApi(): boolean {
  if (typeof document === 'undefined') return false;
  return typeof document.documentElement?.requestFullscreen === 'function';
}

export function exitFullscreenSafely(): void {
  if (typeof document === 'undefined') return;
  if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
    void document.exitFullscreen().catch(() => {});
  }
}

export function useExamGuard({
  active,
  lockNavigation = active,
  maxViolations,
  sessionViolationKey,
  onMaxViolations,
  broadcastNavLock = false,
}: UseExamGuardOptions) {
  const [shieldReason, setShieldReason] = useState<ExamShieldReason>(null);
  const [navWarning, setNavWarning] = useState<string | null>(null);
  const [violations, setViolations] = useState<number>(() => {
    if (!sessionViolationKey) return 0;
    try {
      const saved = Number(localStorage.getItem(sessionViolationKey) || 0);
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  });

  const violationsRef = useRef(violations);
  const ignoreBlurUntilRef = useRef(0);
  const lastViolationAtRef = useRef(0);
  const fullscreenEnteredRef = useRef(false);
  const maxViolationsFiredRef = useRef(false);
  const onMaxViolationsRef = useRef(onMaxViolations);

  useEffect(() => {
    onMaxViolationsRef.current = onMaxViolations;
  }, [onMaxViolations]);

  useEffect(() => {
    violationsRef.current = violations;
    if (sessionViolationKey && active) {
      try {
        localStorage.setItem(sessionViolationKey, String(violations));
      } catch {
        // ignore storage errors
      }
    }
  }, [violations, sessionViolationKey, active]);

  // Reset state when deactivated
  useEffect(() => {
    if (!active) {
      setShieldReason(null);
      setNavWarning(null);
      maxViolationsFiredRef.current = false;
      fullscreenEnteredRef.current = false;
      if (sessionViolationKey) {
        try {
          localStorage.removeItem(sessionViolationKey);
        } catch {
          // ignore
        }
      }
    }
  }, [active, sessionViolationKey]);

  const enterFullscreen = useCallback(async () => {
    if (!supportsFullscreenApi()) return;
    ignoreBlurUntilRef.current = Date.now() + 900;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      fullscreenEnteredRef.current = true;
      setShieldReason((prev) => (prev === 'fullscreen' ? null : prev));
    } catch {
      // Browser declined programmatic fullscreen (e.g. missing gesture or mobile restriction)
    }
  }, []);

  const recordViolation = useCallback(
    (reason: 'focus' | 'screenshot') => {
      const now = Date.now();
      if (now < ignoreBlurUntilRef.current) return;
      if (now - lastViolationAtRef.current < 700) {
        setShieldReason(reason);
        return;
      }
      lastViolationAtRef.current = now;
      const next = violationsRef.current + 1;
      violationsRef.current = next;
      setViolations(next);
      setShieldReason(reason);

      if (
        typeof maxViolations === 'number' &&
        maxViolations > 0 &&
        next >= maxViolations &&
        !maxViolationsFiredRef.current
      ) {
        maxViolationsFiredRef.current = true;
        onMaxViolationsRef.current?.();
      }
    },
    [maxViolations]
  );

  // Broadcast lock state to Navbar when requested
  useEffect(() => {
    if (!broadcastNavLock) return;
    window.dispatchEvent(
      new CustomEvent('welearn:exam-lock', { detail: { locked: lockNavigation } })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent('welearn:exam-lock', { detail: { locked: false } })
      );
    };
  }, [broadcastNavLock, lockNavigation]);

  // Block Browser Back button & Tab Close / Reload while locked
  useEffect(() => {
    if (!lockNavigation) return;

    try {
      window.history.pushState({ welearnExamLock: true }, '', window.location.href);
    } catch {
      // ignore history errors
    }

    const handlePopState = () => {
      try {
        window.history.pushState({ welearnExamLock: true }, '', window.location.href);
      } catch {
        // ignore history errors
      }
      setNavWarning('Going back is disabled until you complete the quiz.');
      window.setTimeout(() => {
        setNavWarning((cur) =>
          cur === 'Going back is disabled until you complete the quiz.' ? null : cur
        );
      }, 3500);
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [lockNavigation]);

  // Anti-minimize, anti-tab-switch, fullscreen-exit & anti-screenshot listeners
  useEffect(() => {
    if (!active) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation('focus');
      }
    };

    const handleWindowBlur = () => {
      recordViolation('focus');
    };

    const handleFullscreenChange = () => {
      if (document.fullscreenElement) {
        fullscreenEnteredRef.current = true;
        setShieldReason((prev) => (prev === 'fullscreen' ? null : prev));
      } else if (fullscreenEnteredRef.current) {
        setShieldReason((prev) => prev ?? 'fullscreen');
      }
    };

    const isBlockedShortcut = (e: KeyboardEvent): 'screenshot' | 'blocked' | null => {
      const k = (e.key || '').toLowerCase();
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') return 'screenshot';
      if (e.metaKey && e.shiftKey && ['3', '4', '5'].includes(k)) return 'screenshot';
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === 's') return 'screenshot';
      if ((e.ctrlKey || e.metaKey) && k === 'p') return 'screenshot';
      if (e.key === 'F12') return 'blocked';
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(k)) {
        return 'blocked';
      }
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'u', 's'].includes(k)) {
        return 'blocked';
      }
      return null;
    };

    const handleKey = (e: KeyboardEvent) => {
      const verdict = isBlockedShortcut(e);
      if (!verdict) return;
      e.preventDefault();
      e.stopPropagation();
      if (verdict === 'screenshot') {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
        recordViolation('screenshot');
      }
    };

    const blockClipboardOrContext = (e: Event) => {
      e.preventDefault();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('keyup', handleKey, true);
    document.addEventListener('contextmenu', blockClipboardOrContext, true);
    document.addEventListener('copy', blockClipboardOrContext, true);
    document.addEventListener('cut', blockClipboardOrContext, true);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('keyup', handleKey, true);
      document.removeEventListener('contextmenu', blockClipboardOrContext, true);
      document.removeEventListener('copy', blockClipboardOrContext, true);
      document.removeEventListener('cut', blockClipboardOrContext, true);
    };
  }, [active, recordViolation]);

  const resumeExam = useCallback(async () => {
    ignoreBlurUntilRef.current = Date.now() + 900;
    setShieldReason(null);
    if (fullscreenEnteredRef.current && supportsFullscreenApi() && !document.fullscreenElement) {
      await enterFullscreen();
    }
  }, [enterFullscreen]);

  return {
    shieldReason,
    violations,
    navWarning,
    enterFullscreen,
    resumeExam,
  };
}

export const ExamWatermark: React.FC<{ label: string }> = ({ label }) => {
  const tiles = useMemo(() => Array.from({ length: 12 }, (_, i) => i), []);
  if (!label.trim()) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 z-10 overflow-hidden grid grid-cols-2 sm:grid-cols-3 gap-12 p-8 opacity-[0.045]"
    >
      {tiles.map((idx) => (
        <div
          key={idx}
          className="flex items-center justify-center -rotate-24 font-mono text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap"
        >
          {label}
        </div>
      ))}
    </div>
  );
};

interface ExamShieldOverlayProps {
  reason: ExamShieldReason;
  violations: number;
  maxViolations?: number;
  onResume: () => void;
}

export const ExamShieldOverlay: React.FC<ExamShieldOverlayProps> = ({
  reason,
  violations,
  maxViolations,
  onResume,
}) => {
  if (!reason) return null;

  const title =
    reason === 'screenshot'
      ? 'Screenshots & Printing Blocked'
      : reason === 'fullscreen'
        ? 'Fullscreen Mode Required'
        : 'Quiz Screen Locked — Focus Lost';

  const description =
    reason === 'screenshot'
      ? 'Screenshot, screen-capture, and print shortcuts are disabled during an active quiz.'
      : reason === 'fullscreen'
        ? 'Please stay in fullscreen mode until you finish the quiz.'
        : 'Do not minimize the browser, switch tabs, or leave this window during the quiz.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-2xl">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center mx-auto">
          {reason === 'fullscreen' ? (
            <Maximize2 className="w-7 h-7" />
          ) : (
            <ShieldAlert className="w-7 h-7" />
          )}
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-xl font-extrabold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
        </div>

        {violations > 0 && (
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Warning {violations}
              {maxViolations ? ` of ${maxViolations} (auto-submits at limit)` : ' logged'}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onResume}
          className="w-full py-3 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          {reason === 'fullscreen' ? 'Re-enter Fullscreen & Resume' : 'Return to Quiz'}
        </button>
      </div>
    </div>
  );
};
