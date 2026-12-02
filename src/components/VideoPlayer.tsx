import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Lock, Play } from 'lucide-react';

interface VideoPlayerProps {
  videoUrl: string;
  title: string;
  initialWatchedSeconds: number;
  initialCompleted: boolean;
  onProgress: (payload: {
    watchedSeconds: number;
    durationSeconds: number;
    percentWatched: number;
    completed: boolean;
  }) => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (e: { data: number; target: YTPlayer }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState?: { ENDED: number; PLAYING: number; PAUSED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  getCurrentTime: () => number;
  getDuration: () => number;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  destroy: () => void;
}

export function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace(/^\//, '').split('/')[0] || null;
    }
    if (u.hostname.includes('youtube.com') || u.hostname.includes('youtube-nocookie.com')) {
      if (u.pathname.startsWith('/embed/')) return u.pathname.split('/embed/')[1]?.split('/')[0] || null;
      if (u.pathname.startsWith('/shorts/')) return u.pathname.split('/shorts/')[1]?.split('/')[0] || null;
      return u.searchParams.get('v');
    }
  } catch {
    return null;
  }
  return null;
}

function loadYouTubeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();

  return new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve();
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  });
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  videoUrl,
  title,
  initialWatchedSeconds,
  initialCompleted,
  onProgress,
}) => {
  const ytId = extractYouTubeId(videoUrl);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const htmlVideoRef = useRef<HTMLVideoElement | null>(null);

  const maxWatchedRef = useRef(initialWatchedSeconds || 0);
  const completedRef = useRef(initialCompleted);
  const lastSavedAtRef = useRef(0);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const [percent, setPercent] = useState(initialCompleted ? 100 : 0);
  const [completed, setCompleted] = useState(initialCompleted);
  const [seekWarning, setSeekWarning] = useState(false);

  useEffect(() => {
    maxWatchedRef.current = Math.max(maxWatchedRef.current, initialWatchedSeconds || 0);
    if (initialCompleted) {
      completedRef.current = true;
      setCompleted(true);
      setPercent(100);
    }
  }, [initialWatchedSeconds, initialCompleted]);

  function handleTick(currentTime: number, duration: number, ended = false) {
    if (!Number.isFinite(duration) || duration <= 0) return;

    if (!completedRef.current && currentTime > maxWatchedRef.current + 3.5) {
      setSeekWarning(true);
      window.setTimeout(() => setSeekWarning(false), 2600);
      return 'rewind';
    }

    if (currentTime > maxWatchedRef.current) {
      maxWatchedRef.current = currentTime;
    }

    const pct = ended ? 100 : Math.min(100, Math.round((maxWatchedRef.current / duration) * 100));
    const isNowDone = ended || pct >= 90 || completedRef.current;

    setPercent(pct);
    if (isNowDone && !completedRef.current) {
      completedRef.current = true;
      setCompleted(true);
    }

    const now = Date.now();
    if (isNowDone || now - lastSavedAtRef.current > 6000) {
      lastSavedAtRef.current = now;
      onProgressRef.current({
        watchedSeconds: maxWatchedRef.current,
        durationSeconds: duration,
        percentWatched: pct,
        completed: isNowDone,
      });
    }
    return 'ok';
  }

  useEffect(() => {
    if (!ytId || !ytContainerRef.current) return;
    let player: YTPlayer | null = null;
    let pollId: number | null = null;
    let cancelled = false;

    void loadYouTubeApi().then(() => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;
      player = new window.YT.Player(ytContainerRef.current, {
        videoId: ytId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onStateChange: (e) => {
            if (e.data === 0) {
              const dur = e.target.getDuration() || maxWatchedRef.current || 1;
              handleTick(dur, dur, true);
            }
          },
        },
      });

      pollId = window.setInterval(() => {
        if (!player || typeof player.getCurrentTime !== 'function') return;
        const cur = player.getCurrentTime();
        const dur = player.getDuration();
        const status = handleTick(cur, dur, false);
        if (status === 'rewind') {
          player.seekTo(maxWatchedRef.current, true);
        }
      }, 1000);
    });

    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      if (player && typeof player.destroy === 'function') {
        try {
          player.destroy();
        } catch {
          // ignore
        }
      }
    };
  }, [ytId]);

  return (
    <div className="space-y-3">
      <div className="relative w-full aspect-video bg-slate-950 rounded-xl overflow-hidden border border-slate-200">
        {ytId ? (
          <div ref={ytContainerRef} className="w-full h-full" title={title} />
        ) : (
          <video
            ref={htmlVideoRef}
            src={videoUrl}
            controls
            playsInline
            className="w-full h-full object-contain"
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              const status = handleTick(v.currentTime, v.duration, false);
              if (status === 'rewind') {
                v.currentTime = maxWatchedRef.current;
              }
            }}
            onSeeking={(e) => {
              const v = e.currentTarget;
              if (!completedRef.current && v.currentTime > maxWatchedRef.current + 3.5) {
                v.currentTime = maxWatchedRef.current;
                setSeekWarning(true);
                window.setTimeout(() => setSeekWarning(false), 2600);
              }
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              handleTick(v.duration || maxWatchedRef.current, v.duration || 1, true);
            }}
          />
        )}
      </div>

      {seekWarning && (
        <div className="px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm font-medium">
          Skipping ahead is disabled on your first watch. Watch at least 90% of the video to unlock the quiz.
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs sm:text-sm">
          {completed ? (
            <>
              <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600 shrink-0" />
              <span className="font-semibold text-emerald-800">
                Video completed — Quiz unlocked
              </span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#2e3890] shrink-0" />
              <span className="text-slate-700 font-medium tabular-nums">
                <strong>{percent}%</strong> watched · 90% to unlock quiz
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-44">
          <div className="flex-1 h-1.5 sm:h-2 bg-slate-200 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                completed ? 'bg-emerald-600' : 'bg-[#2e3890]'
              }`}
              style={{ width: `${completed ? 100 : percent}%` }}
            />
          </div>
          {!completed && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
        </div>
      </div>
    </div>
  );
};
