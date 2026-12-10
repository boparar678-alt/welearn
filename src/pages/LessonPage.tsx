import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, Lock } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { VideoPlayer } from '../components/VideoPlayer';
import {
  saveVideoProgress,
  subscribeCourses,
  subscribeUserQuizAttempts,
  subscribeUserVideoProgress,
  subscribeVideoQuizzes,
  subscribeVideos,
} from '../lib/dbService';
import type { Course, CourseVideo, QuizAttempt, VideoProgress, VideoQuiz } from '../lib/types';

export const LessonPage: React.FC = () => {
  const { courseId = '', videoId = '' } = useParams();
  const { user } = useAuth();

  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeCourses(setCourses, true),
      subscribeVideos(setVideos, true),
      subscribeVideoQuizzes(setQuizzes, true),
      subscribeUserVideoProgress(user.uid, setProgressMap),
      subscribeUserQuizAttempts(user.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const course = courses.find((c) => c.id === courseId);
  const courseVideos = useMemo(
    () =>
      videos
        .filter((v) => v.courseId === courseId)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    [videos, courseId]
  );

  const currentIdx = courseVideos.findIndex((v) => v.id === videoId);
  const video = currentIdx >= 0 ? courseVideos[currentIdx] : videos.find((v) => v.id === videoId);
  const prevVideo = currentIdx > 0 ? courseVideos[currentIdx - 1] : undefined;
  const nextVideo =
    currentIdx >= 0 && currentIdx < courseVideos.length - 1
      ? courseVideos[currentIdx + 1]
      : undefined;

  const progress = video ? progressMap[video.id] : undefined;
  const isCompleted = Boolean(progress?.completed);
  const linkedQuiz = video?.quizId ? quizzes.find((q) => q.id === video.quizId) : undefined;
  const attempt = linkedQuiz ? attemptMap[linkedQuiz.id] : undefined;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [videoId]);

  if (!video) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Lesson not found</h1>
          <p className="text-sm text-slate-600">
            This lesson may still be loading or has been unpublished.
          </p>
          <Link
            to="/courses"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2e3890] text-white text-sm font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Courses
          </Link>
        </div>
      </div>
    );
  }

  const courseTitleNorm = (course?.title || '').trim().toLowerCase();
  const videoTitleDiffers =
    Boolean(video.title.trim()) && video.title.trim().toLowerCase() !== courseTitleNorm;
  const quizTitleDiffers =
    Boolean(linkedQuiz?.title.trim()) &&
    linkedQuiz!.title.trim().toLowerCase() !== courseTitleNorm;

  return (
    <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-4 sm:py-8 space-y-3.5 sm:space-y-5">
      <h1 className="sr-only">{course ? `${course.title} — ${video.title}` : video.title}</h1>

      <div className="flex items-center justify-between gap-2">
        <Link
          to="/courses"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-[#2e3890] transition-colors min-h-[40px] min-w-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span className="truncate">{course ? course.title : 'Back to Courses'}</span>
        </Link>
        {video.durationLabel && (
          <span className="text-xs font-semibold text-slate-500 shrink-0 tabular-nums">
            {video.durationLabel}
          </span>
        )}
      </div>

      {videoTitleDiffers && (
        <div className="text-sm font-bold text-slate-800 px-0.5">
          {video.title}
        </div>
      )}

      {/* Hero Video Player */}
      <VideoPlayer
        key={video.id}
        videoUrl={video.videoUrl}
        title={video.title}
        initialWatchedSeconds={progress?.watchedSeconds ?? 0}
        initialCompleted={isCompleted}
        onProgress={(payload) => {
          if (!user) return;
          void saveVideoProgress({
            uid: user.uid,
            courseId: video.courseId,
            videoId: video.id,
            ...payload,
          });
        }}
      />

      {/* Post-Video Assessment Card shifted directly below the video status bar */}
      {linkedQuiz && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 shadow-xs">
          <div className="space-y-1">
            {quizTitleDiffers ? (
              <>
                <div className="text-xs font-semibold text-[#2e3890]">
                  Post-Video Assessment
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {linkedQuiz.title}
                </h2>
              </>
            ) : (
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                Post-Video Assessment
              </h2>
            )}
            <p className="text-xs sm:text-sm text-slate-600 tabular-nums">
              {linkedQuiz.questions.length} questions ·{' '}
              {(() => {
                const sec =
                  (linkedQuiz.secondsPerQuestion && linkedQuiz.secondsPerQuestion > 0
                    ? linkedQuiz.secondsPerQuestion
                    : 30) * linkedQuiz.questions.length;
                const m = Math.floor(sec / 60);
                const s = sec % 60;
                return `${m}m ${String(s).padStart(2, '0')}s timer`;
              })()}{' '}
              · {linkedQuiz.pointsPerQuestion} pts/question · Pass {linkedQuiz.passPercent}%
            </p>
          </div>

          {attempt ? (
            <Link
              to={`/quiz/take/${linkedQuiz.id}`}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors shrink-0 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Completed ({attempt.score}/{attempt.maxScore} pts) · Review
            </Link>
          ) : isCompleted ? (
            <Link
              to={`/quiz/take/${linkedQuiz.id}`}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] rounded-xl text-sm font-semibold bg-[#e71d2e] text-white hover:bg-[#c81625] transition-colors shrink-0 whitespace-nowrap shadow-xs"
            >
              <ClipboardCheck className="w-4 h-4" />
              Start Post-Video Quiz
            </Link>
          ) : (
            <div className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-medium bg-slate-100 text-slate-600 border border-slate-200 shrink-0 whitespace-nowrap">
              <Lock className="w-4 h-4" />
              Watch 90% of video to unlock
            </div>
          )}
        </div>
      )}

      {video.description && (
        <p className="text-slate-600 text-xs sm:text-sm leading-relaxed px-1">
          {video.description}
        </p>
      )}

      {(prevVideo || nextVideo) && (
        <div className="flex items-center justify-between gap-4 pt-1">
          {prevVideo ? (
            <Link
              to={`/courses/${courseId}/lessons/${prevVideo.id}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Previous: {prevVideo.title}
            </Link>
          ) : (
            <div />
          )}

          {nextVideo && (
            <Link
              to={`/courses/${courseId}/lessons/${nextVideo.id}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Next: {nextVideo.title}
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
};
