import React from 'react';
import { CheckCircle2, Play, Trash2 } from 'lucide-react';
import type { Course, CourseVideo, VideoProgress } from '../lib/types';

interface CourseCardProps {
  course: Course;
  videos: CourseVideo[];
  progressMap: Record<string, VideoProgress>;
  isActive: boolean;
  isAdmin: boolean;
  confirmingRemove: boolean;
  removing: boolean;
  onSelectCourse: (courseId: string) => void;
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
  isActive,
  isAdmin,
  confirmingRemove,
  removing,
  onSelectCourse,
  onRequestRemove,
  onConfirmRemove,
  onCancelRemove,
}) => {
  const { totalVideos, completedVideos, completionPercent } = calculateCourseCompletion(
    videos,
    progressMap
  );
  const isCourseCompleted = totalVideos > 0 && completedVideos === totalVideos;

  return (
    <article
      className={`bg-white border rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
        isActive
          ? 'border-[#2e3890] ring-1 ring-[#2e3890]/20'
          : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
          <span className="truncate">
            <span className="font-semibold text-[#2e3890]">{course.category || 'Training'}</span>
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">
              {totalVideos} {totalVideos === 1 ? 'lesson' : 'lessons'}
            </span>
          </span>
          {isActive && (
            <span className="text-[11px] font-bold text-[#2e3890] shrink-0">
              Active
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectCourse(course.id)}
          disabled={totalVideos === 0}
          className="text-left block w-full cursor-pointer disabled:cursor-default group"
        >
          <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 group-hover:text-[#2e3890] transition-colors line-clamp-2">
            {course.title}
          </h3>
        </button>

        {course.description && (
          <p className="text-xs sm:text-sm text-slate-600 line-clamp-2 leading-relaxed">
            {course.description}
          </p>
        )}
      </div>

      <div className="space-y-3">
        {/* Course Completion Visual Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                isCourseCompleted ? 'text-emerald-700' : 'text-slate-700'
              }`}
            >
              {isCourseCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
              {isCourseCompleted ? 'Completed' : 'Course Progress'}
            </span>
            <span className="tabular-nums">
              <strong
                className={isCourseCompleted ? 'text-emerald-700' : 'text-[#2e3890]'}
              >
                {completionPercent}%
              </strong>
              <span className="text-slate-500">
                {' '}({completedVideos}/{totalVideos})
              </span>
            </span>
          </div>

          <div
            role="progressbar"
            aria-label={`${course.title} completion`}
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

        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
          {totalVideos === 0 ? (
            <span className="text-xs text-slate-500">No videos added yet</span>
          ) : (
            <button
              type="button"
              onClick={() => onSelectCourse(course.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#2e3890]/10 text-[#2e3890]'
                  : 'bg-[#2e3890] hover:bg-[#232b73] text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {isActive
                ? 'Playing Above'
                : completedVideos > 0 && !isCourseCompleted
                ? 'Resume Course'
                : isCourseCompleted
                ? 'Review Course'
                : 'Start Course'}
            </button>
          )}

          {isAdmin &&
            (confirmingRemove ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => onConfirmRemove(course.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {removing ? 'Removing...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={onCancelRemove}
                  className="px-2 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onRequestRemove(course.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            ))}
        </div>
      </div>
    </article>
  );
};
