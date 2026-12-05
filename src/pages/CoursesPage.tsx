import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Settings } from 'lucide-react';
import { CourseCard } from '../components/CourseCard';
import { useAuth } from '../contexts/AuthContext';
import {
  deleteCourse,
  subscribeCourses,
  subscribeUserVideoProgress,
  subscribeVideos,
} from '../lib/dbService';
import type { Course, CourseVideo, VideoProgress } from '../lib/types';

export const CoursesPage: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [loading, setLoading] = useState(true);
  const [confirmRemoveCourseId, setConfirmRemoveCourseId] = useState<string | null>(null);
  const [removingCourseId, setRemovingCourseId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeCourses((data) => {
        const toMs = (v: unknown): number => {
          if (typeof v === 'number' && Number.isFinite(v)) return v;
          if (typeof v === 'string') return Number(v) || Date.parse(v) || 0;
          return 0;
        };
        const sorted = [...data].sort(
          (a, b) => toMs(b.createdAt) - toMs(a.createdAt) || (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
        );
        setCourses(sorted);
        setLoading(false);
      }, true),
      subscribeVideos(setVideos, true),
      subscribeUserVideoProgress(user.uid, setProgressMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const videosByCourse = useMemo(() => {
    const map: Record<string, CourseVideo[]> = {};
    for (const v of videos) {
      if (!map[v.courseId]) map[v.courseId] = [];
      map[v.courseId].push(v);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    }
    return map;
  }, [videos]);

  async function handleAdminRemoveCourse(courseId: string) {
    setRemovingCourseId(courseId);
    setRemoveError(null);
    try {
      await deleteCourse(courseId);
      setConfirmRemoveCourseId(null);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Failed to remove course.');
    } finally {
      setRemovingCourseId(null);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
      <div className="border-b border-slate-200 pb-3">
        <h1 className="font-display text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Video Courses
        </h1>
      </div>

      {removeError && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm font-medium">
          {removeError}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
          Loading courses...
        </div>
      ) : courses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">
              No published courses yet
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Video courses published by your training administrator will appear here.
            </p>
          </div>
          {isAdmin && (
            <Link
              to="/admin?tab=courses"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4" />
              Add Your First Video Course
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
          {courses.map((course) => (
            <CourseCard
              key={course.id}
              course={course}
              videos={videosByCourse[course.id] || []}
              progressMap={progressMap}
              isAdmin={isAdmin}
              confirmingRemove={confirmRemoveCourseId === course.id}
              removing={removingCourseId === course.id}
              onRequestRemove={(cid) => setConfirmRemoveCourseId(cid)}
              onConfirmRemove={(cid) => void handleAdminRemoveCourse(cid)}
              onCancelRemove={() => setConfirmRemoveCourseId(null)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
