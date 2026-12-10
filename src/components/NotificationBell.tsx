import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BookOpen, CheckCheck, Clock, X } from 'lucide-react';
import { markNotificationsRead, subscribeNotifications } from '../lib/dbService';
import type { AppNotification, NotificationsFeed } from '../lib/types';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export const NotificationBell: React.FC<{ userUid: string }> = ({ userUid }) => {
  const navigate = useNavigate();
  const [feed, setFeed] = useState<NotificationsFeed>({
    items: [],
    lastReadAt: 0,
    unreadCount: 0,
  });
  const [open, setOpen] = useState(false);
  const [liveToast, setLiveToast] = useState<AppNotification | null>(null);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  const panelRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    hydratedRef.current = false;
    seenIdsRef.current = new Set();
    const unsub = subscribeNotifications((next) => {
      setFeed(next);
      if (!hydratedRef.current) {
        hydratedRef.current = true;
        for (const item of next.items) {
          seenIdsRef.current.add(item.id);
        }
        return;
      }
      const newestUnread = next.items.find(
        (item) => item.unread && !seenIdsRef.current.has(item.id)
      );
      for (const item of next.items) {
        seenIdsRef.current.add(item.id);
      }
      if (newestUnread) {
        setLiveToast(newestUnread);
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          window.Notification.permission === 'granted'
        ) {
          try {
            const browserNotif = new window.Notification(newestUnread.title, {
              body: newestUnread.message,
            });
            browserNotif.onclick = () => {
              window.focus();
              navigate(newestUnread.link || '/courses');
              browserNotif.close();
            };
          } catch {
            // ignore browser notification restriction errors
          }
        }
      }
    });
    return () => unsub();
  }, [userUid, navigate]);

  useEffect(() => {
    if (!liveToast) return;
    const t = window.setTimeout(() => setLiveToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [liveToast]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  async function handleEnableBrowserAlerts() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await window.Notification.requestPermission();
      setBrowserPerm(perm);
    } catch {
      // ignore
    }
  }

  function handleOpenNotification(item: AppNotification) {
    setOpen(false);
    setLiveToast(null);
    if (item.unread) {
      void markNotificationsRead({ markAll: true });
    }
    navigate(item.link || '/courses');
  }

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications (${feed.unreadCount} unread)`}
        aria-expanded={open}
        className="relative flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {feed.unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#e71d2e] text-white text-[10px] font-bold leading-none tabular-nums shadow-xs">
            {feed.unreadCount > 99 ? '99+' : feed.unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
            <div className="font-display text-sm font-bold text-slate-900">
              Notifications
            </div>
            <div className="flex items-center gap-2">
              {feed.unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markNotificationsRead({ markAll: true })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          {browserPerm === 'default' && (
            <div className="px-4 py-2.5 bg-indigo-50/70 border-b border-indigo-100 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-indigo-950">
                Get desktop alerts for new courses &amp; reminders
              </span>
              <button
                type="button"
                onClick={() => void handleEnableBrowserAlerts()}
                className="px-2.5 py-1 rounded-md bg-[#2e3890] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
              >
                Enable
              </button>
            </div>
          )}

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {feed.items.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-500">
                No notifications yet. You will be alerted here when new courses or reminders arrive.
              </div>
            ) : (
              feed.items.map((item) => {
                const isCourse = item.type === 'new_course';
                return (
                  <div
                    key={item.id}
                    className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                      item.unread ? 'bg-indigo-50/40' : 'bg-white'
                    } hover:bg-slate-50`}
                  >
                    <div
                      className={`mt-0.5 h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isCourse
                          ? 'bg-[#2e3890]/10 text-[#2e3890]'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {isCourse ? <BookOpen className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenNotification(item)}
                      className="flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{item.title}</span>
                        {item.unread && (
                          <span className="h-2 w-2 rounded-full bg-[#e71d2e] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                        {item.message}
                      </p>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {formatRelativeTime(item.createdAt)}
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss notification"
                      onClick={() => void markNotificationsRead({ dismissId: item.id })}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Live Push Toast when a new notification arrives in real time */}
      {liveToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 right-4 z-50 w-80 sm:w-96 rounded-2xl border-2 border-[#2e3890]/25 bg-white p-4 shadow-xl animate-winner-pop"
        >
          <div className="flex items-start gap-3">
            <div
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                liveToast.type === 'new_course'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-amber-500 text-white'
              }`}
            >
              {liveToast.type === 'new_course' ? (
                <BookOpen className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#2e3890]">
                {liveToast.title}
              </div>
              <p className="text-xs text-slate-700 mt-0.5 leading-snug">
                {liveToast.message}
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenNotification(liveToast)}
                  className="px-3 py-1 rounded-lg bg-[#2e3890] text-white text-xs font-semibold cursor-pointer"
                >
                  Open Now
                </button>
                <button
                  type="button"
                  onClick={() => setLiveToast(null)}
                  className="px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close alert"
              onClick={() => setLiveToast(null)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
