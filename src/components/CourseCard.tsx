import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Play, Trash2 } from 'lucide-react';
import { extractYouTubeId } from './VideoPlayer';
import type { Course, CourseVideo, VideoProgress } from '../lib/types';

interface CourseCardProps {
  course: Course;
  videos: CourseVideo[];
  progressMap: Record<string, VideoProgress>;
  isAdmin: boolean;
  confirmingRemove: boolean;
  removing: boolean;
  onRequestRemove: (courseId: string) => void;
  onConfirmRemove: (courseId: string) => void;
  onCancelRemove: () => void;
}

export function calculateCourseCompletion(
  videos: CourseVideo[],
  progressMap: Record<string, VideoProgress>
): {
  totalVideos: number;
  completedVideos: number;
  completionPercent: number;
} {
  const totalVideos = videos.length;
  if (totalVideos === 0) {
    return { totalVideos: 0, completedVideos: 0, completionPercent: 0 };
  }

  let completedVideos = 0;
  let totalPercentSum = 0;

  for (const video of videos) {
    const prog = progressMap[video.id];
    if (prog?.completed) {
      completedVideos += 1;
      totalPercentSum += 100;
    } else {
      const pct = Math.max(0, Math.min(99, Number(prog?.percentWatched ?? 0)));
      totalPercentSum += pct;
    }
  }

  const completionPercent = Math.min(
    100,
    Math.max(0, Math.round(totalPercentSum / totalVideos))
  );

  return { totalVideos, completedVideos, completionPercent };
}

export const CourseCard: React.FC<CourseCardProps> = ({
  course,
  videos,
  progressMap,
  isAdmin,
  confirmingRemove,
  removing,
  onRequestRemove,
  onConfirmRemove,
  onCancelRemove,
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);

  const { totalVideos, completedVideos, completionPercent } = calculateCourseCompletion(
    videos,
    progressMap
  );
  const isCourseCompleted = totalVideos > 0 && completedVideos === totalVideos;

  const targetVideo =
    videos.find((v) => !progressMap[v.id]?.completed) || videos[0];
  const ytId = targetVideo ? extractYouTubeId(targetVideo.videoUrl) : null;
  const thumbUrl = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null;
  const lessonHref = targetVideo
    ? `/courses/${course.id}/lessons/${targetVideo.id}`
    : null;

  const videoBox = (
    <div className="relative aspect-video w-full bg-slate-900 rounded-xl overflow-hidden border border-slate-200 group">
      {targetVideo ? (
        <>
          {thumbUrl && !thumbFailed ? (
            <img
              src={thumbUrl}
              alt={course.title}
              referrerPolicy="no-referrer"
              onError={() => setThumbFailed(true)}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          ) : !ytId ? (
            <video
              src={`${targetVideo.videoUrl}#t=0.5`}
              preload="metadata"
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#2e3890] to-slate-900" />
          )}

          <div className="absolute inset-0 bg-black/20 group-hover:bg-black/30 transition-colors" />

          <span className="absolute inset-0 flex items-center justify-center">
            <span className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/95 text-[#2e3890] flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
              <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
            </span>
          </span>
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
          No video yet
        </div>
      )}
    </div>
  );

  return (
    <article className="flex flex-col gap-2">
      {lessonHref ? (
        <Link to={lessonHref} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3890] rounded-xl">
          {videoBox}
        </Link>
      ) : (
        videoBox
      )}

      {/* Course Progress Bar Box directly below the Video Box */}
      <div className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          {lessonHref ? (
            <Link
              to={lessonHref}
              className="font-display text-xs sm:text-sm font-bold text-slate-900 hover:text-[#2e3890] truncate"
            >
              {course.title}
            </Link>
          ) : (
            <span className="font-display text-xs sm:text-sm font-bold text-slate-900 truncate">
              {course.title}
            </span>
          )}

          {isAdmin &&
            (confirmingRemove ? (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => onConfirmRemove(course.id)}
                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {removing ? '...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={onCancelRemove}
                  className="px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Remove ${course.title}`}
                onClick={() => onRequestRemove(course.id)}
                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ))}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs">
          <span
            className={`inline-flex items-center gap-1 font-semibold ${
              isCourseCompleted ? 'text-emerald-700' : 'text-slate-600'
            }`}
          >
            {isCourseCompleted && (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            )}
            Course Progress
          </span>
          <span
            className={`font-bold tabular-nums ${
              isCourseCompleted ? 'text-emerald-700' : 'text-[#2e3890]'
            }`}
          >
            {completionPercent}%
          </span>
        </div>

        <div
          role="progressbar"
          aria-label={`${course.title} progress`}
          aria-valuenow={completionPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full bg-slate-100 rounded-full overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isCourseCompleted ? 'bg-emerald-600' : 'bg-[#2e3890]'
            }`}
            style={{ width: `${completionPercent}%` }}
          />
        </div>
      </div>
    </article>
  );
};
