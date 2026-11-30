import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Plus,
  Radio,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/apiClient';
import {
  allowVideoQuizRetake,
  createCourse,
  createOrUpdateLiveQuiz,
  createVideo,
  deleteCourse,
  deleteLiveQuiz,
  deleteVideo,
  exportServerBackup,
  fetchUsersForAdmin,
  importServerBackup,
  resetUserPasswordByAdmin,
  saveVideoQuiz,
  subscribeCourses,
  subscribeLiveQuizzes,
  subscribePublicProfiles,
  subscribeScoreEntries,
  subscribeVideoQuizzes,
  subscribeVideos,
  updateCourse,
  updateLiveQuizSession,
  updateUserRoleAndStatus,
  updateVideo,
} from '../lib/dbService';
import { parseFile, parseText } from '../lib/parseQuestions';
import {
  type Course,
  type CourseVideo,
  type LiveQuiz,
  type PublicProfile,
  type QuizQuestion,
  type ScoreEntry,
  type UserRole,
  type VideoQuiz,
} from '../lib/types';

type AdminTab = 'live' | 'courses' | 'results' | 'users';

const BLANK_QUESTION = (): QuizQuestion => ({
  q: '',
  options: ['', '', '', ''],
  answer: 0,
  explanation: '',
});

export const AdminPage: React.FC = () => {
  const { user, isAdmin, isHost } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialTab = (searchParams.get('tab') as AdminTab) || 'live';
  const [tab, setTab] = useState<AdminTab>(
    !isAdmin && initialTab !== 'live' ? 'live' : initialTab
  );

  useEffect(() => {
    if (!isAdmin && tab !== 'live') setTab('live');
  }, [isAdmin, tab]);

  function changeTab(next: AdminTab) {
    setTab(next);
    setSearchParams({ tab: next });
  }

  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [videoQuizzes, setVideoQuizzes] = useState<VideoQuiz[]>([]);
  const [liveQuizzes, setLiveQuizzes] = useState<LiveQuiz[]>([]);
  const [scoreEntries, setScoreEntries] = useState<ScoreEntry[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<PublicProfile[]>([]);
  const [emailMap, setEmailMap] = useState<Record<string, string>>({});
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!isHost) return;
    const unsubs = [
      subscribeLiveQuizzes(setLiveQuizzes),
      subscribeCourses(setCourses, false),
      subscribeVideos(setVideos, false),
      subscribeVideoQuizzes(setVideoQuizzes, false),
      subscribeScoreEntries(setScoreEntries),
      subscribePublicProfiles(setPublicProfiles),
    ];
    if (isAdmin) {
      fetchUsersForAdmin()
        .then((list) => {
          const map: Record<string, string> = {};
          for (const u of list) map[u.uid] = u.email;
          setEmailMap(map);
        })
        .catch(() => {
          // Fallback to publicProfiles without email
        });
    }
    return () => unsubs.forEach((u) => u());
  }, [isHost, isAdmin]);

  /* ---------------- Live Quiz Builder State ---------------- */
  const [editingLiveId, setEditingLiveId] = useState<string | undefined>(undefined);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveDefaultTime, setLiveDefaultTime] = useState(20);
  const [liveRevealTime, setLiveRevealTime] = useState(6);
  const [liveSpeedBonus, setLiveSpeedBonus] = useState(true);
  const [liveShuffle, setLiveShuffle] = useState(false);
  const [liveLeaderboard, setLiveLeaderboard] = useState(true);
  const [liveOpenOnTab, setLiveOpenOnTab] = useState(true);
  const [liveQuestions, setLiveQuestions] = useState<QuizQuestion[]>([BLANK_QUESTION()]);
  const [livePasteText, setLivePasteText] = useState('');
  const [liveSaving, setLiveSaving] = useState(false);

  /* ---------------- Course / Video / VideoQuiz State ---------------- */
  const [editingCourseId, setEditingCourseId] = useState<string | undefined>(undefined);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseCat, setCourseCat] = useState('Diagnostics');
  const [coursePublished, setCoursePublished] = useState(true);
  const [courseOrder, setCourseOrder] = useState(1);

  const [editingVideoId, setEditingVideoId] = useState<string | undefined>(undefined);
  const [videoCourseId, setVideoCourseId] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState('5 min');
  const [videoOrder, setVideoOrder] = useState(1);
  const [videoPublished, setVideoPublished] = useState(true);

  const [quizTargetVideoId, setQuizTargetVideoId] = useState('');
  const [vqTitle, setVqTitle] = useState('');
  const [vqPoints, setVqPoints] = useState(100);
  const [vqPassPct, setVqPassPct] = useState(60);
  const [vqPublished, setVqPublished] = useState(true);
  const [vqQuestions, setVqQuestions] = useState<QuizQuestion[]>([BLANK_QUESTION()]);

  /* ---------------- Results & Retake State ---------------- */
  const [resultsFilter, setResultsFilter] = useState<'all' | 'video_quiz' | 'live_quiz'>('all');
  const [confirmRetakeId, setConfirmRetakeId] = useState<string | null>(null);
  const [confirmDeleteCourseId, setConfirmDeleteCourseId] = useState<string | null>(null);
  const [confirmDeleteLiveId, setConfirmDeleteLiveId] = useState<string | null>(null);
  const [resetPwdUid, setResetPwdUid] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');

  useEffect(() => {
    if (!videoCourseId && courses.length > 0) setVideoCourseId(courses[0].id);
  }, [courses, videoCourseId]);

  useEffect(() => {
    if (!quizTargetVideoId && videos.length > 0) setQuizTargetVideoId(videos[0].id);
  }, [videos, quizTargetVideoId]);

  function notify(msg: string) {
    setErrorBanner(null);
    setStatusBanner(msg);
  }

  function fail(err: unknown) {
    setStatusBanner(null);
    setErrorBanner(err instanceof Error ? err.message : String(err));
  }

  /* ---------------- Live Quiz Handlers ---------------- */
  async function handleLiveFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await parseFile(file);
      if (res.errors.length > 0) {
        fail(res.errors.slice(0, 3).join(' | '));
        return;
      }
      if (res.questions.length === 0) {
        fail('No valid questions found in file.');
        return;
      }
      setLiveQuestions(
        res.questions.map((q) => ({
          q: q.q,
          options: q.options,
          answer: q.answer,
          time: q.time || null,
          image: q.image || '',
          explanation: q.explanation || '',
        }))
      );
      notify(`Imported ${res.questions.length} questions from ${file.name}.`);
    } catch (err) {
      fail(err);
    } finally {
      e.target.value = '';
    }
  }

  function handleLivePasteImport() {
    const res = parseText(livePasteText);
    if (res.errors.length > 0) {
      fail(res.errors.slice(0, 3).join(' | '));
      return;
    }
    if (res.questions.length === 0) {
      fail('No questions detected in pasted CSV/TSV text.');
      return;
    }
    setLiveQuestions(
      res.questions.map((q) => ({
        q: q.q,
        options: q.options,
        answer: q.answer,
        time: q.time || null,
        image: q.image || '',
        explanation: q.explanation || '',
      }))
    );
    setLivePasteText('');
    notify(`Imported ${res.questions.length} questions from text.`);
  }

  function validateQuestions(list: QuizQuestion[]): QuizQuestion[] {
    const cleaned = list
      .map((item) => ({
        ...item,
        q: item.q.trim(),
        options: item.options.map((o) => o.trim()).filter(Boolean),
      }))
      .filter((item) => item.q.length > 0);
    if (cleaned.length === 0) throw new Error('Add at least one complete question.');
    for (let i = 0; i < cleaned.length; i++) {
      if (cleaned[i].options.length < 2) {
        throw new Error(`Question ${i + 1} needs at least 2 options.`);
      }
      if (cleaned[i].answer < 0 || cleaned[i].answer >= cleaned[i].options.length) {
        throw new Error(`Question ${i + 1} has an invalid correct answer index.`);
      }
    }
    return cleaned;
  }

  async function handleSaveLiveQuiz(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setLiveSaving(true);
    try {
      const qs = validateQuestions(liveQuestions);
      if (!liveTitle.trim()) throw new Error('Enter a live quiz title.');
      await createOrUpdateLiveQuiz(user.uid, {
        id: editingLiveId,
        title: liveTitle,
        defaultTime: liveDefaultTime,
        revealTime: liveRevealTime,
        speedBonus: liveSpeedBonus,
        shuffleQuestions: liveShuffle,
        countsTowardLeaderboard: liveLeaderboard,
        openOnQuizTab: liveOpenOnTab,
        questions: qs,
      });
      setEditingLiveId(undefined);
      setLiveTitle('');
      setLiveQuestions([BLANK_QUESTION()]);
      notify('Live quiz saved.');
    } catch (err) {
      fail(err);
    } finally {
      setLiveSaving(false);
    }
  }

  async function handleLaunchLiveQuiz(lq: LiveQuiz) {
    try {
      const data = await apiFetch<{ id?: string; code?: string; hostKey?: string }>(
        '/api/quizzes',
        {
          method: 'POST',
          body: JSON.stringify({
            liveQuizId: lq.id,
            title: lq.title,
            defaultTime: lq.defaultTime,
            revealTime: lq.revealTime,
            speedBonus: lq.speedBonus,
            shuffleQuestions: lq.shuffleQuestions,
            countsTowardLeaderboard: lq.countsTowardLeaderboard,
            questions: lq.questions,
          }),
        }
      );
      if (!data.id || !data.code || !data.hostKey) {
        throw new Error('Failed to start live session.');
      }
      sessionStorage.setItem(`welearn_host_key_${data.id}`, data.hostKey);
      await updateLiveQuizSession(lq.id, {
        activeCode: data.code,
        activeServerId: data.id,
        status: 'lobby',
      });
      navigate(`/host/${data.id}#key=${data.hostKey}`);
    } catch (err) {
      fail(err);
    }
  }

  /* ---------------- Course / Video / VideoQuiz Handlers ---------------- */
  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    try {
      if (!courseTitle.trim()) throw new Error('Course title is required.');
      if (editingCourseId) {
        await updateCourse(editingCourseId, {
          title: courseTitle,
          description: courseDesc,
          category: courseCat,
          published: coursePublished,
          orderIndex: courseOrder,
        });
        notify('Course updated.');
      } else {
        const newId = await createCourse(user.uid, {
          title: courseTitle,
          description: courseDesc,
          category: courseCat,
          published: coursePublished,
          orderIndex: courseOrder,
        });
        setVideoCourseId(newId);
        notify('Course created.');
      }
      setEditingCourseId(undefined);
      setCourseTitle('');
      setCourseDesc('');
    } catch (err) {
      fail(err);
    }
  }

  async function handleSaveVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    try {
      if (!videoCourseId) throw new Error('Select a course first.');
      if (!videoTitle.trim() || !videoUrl.trim()) throw new Error('Video title and URL are required.');
      if (editingVideoId) {
        await updateVideo(editingVideoId, {
          courseId: videoCourseId,
          title: videoTitle,
          description: videoDesc,
          videoUrl,
          durationLabel: videoDuration,
          orderIndex: videoOrder,
          published: videoPublished,
        });
        notify('Video lesson updated.');
      } else {
        const newVid = await createVideo(user.uid, {
          courseId: videoCourseId,
          title: videoTitle,
          description: videoDesc,
          videoUrl,
          durationLabel: videoDuration,
          orderIndex: videoOrder,
          published: videoPublished,
        });
        setQuizTargetVideoId(newVid);
        notify('Video lesson added.');
      }
      setEditingVideoId(undefined);
      setVideoTitle('');
      setVideoDesc('');
      setVideoUrl('');
    } catch (err) {
      fail(err);
    }
  }

  async function handleVqFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await parseFile(file);
      if (res.errors.length > 0) {
        fail(res.errors.slice(0, 3).join(' | '));
        return;
      }
      setVqQuestions(
        res.questions.map((q) => ({
          q: q.q,
          options: q.options,
          answer: q.answer,
          explanation: q.explanation || '',
        }))
      );
      notify(`Imported ${res.questions.length} post-video quiz questions.`);
    } catch (err) {
      fail(err);
    } finally {
      e.target.value = '';
    }
  }

  async function handleSaveVideoQuiz(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    try {
      const targetVideo = videos.find((v) => v.id === quizTargetVideoId);
      if (!targetVideo) throw new Error('Select a target video lesson.');
      const qs = validateQuestions(vqQuestions);
      await saveVideoQuiz(user.uid, {
        existingQuizId: targetVideo.quizId || undefined,
        courseId: targetVideo.courseId,
        videoId: targetVideo.id,
        title: vqTitle.trim() || `${targetVideo.title} — Quiz`,
        pointsPerQuestion: vqPoints,
        passPercent: vqPassPct,
        published: vqPublished,
        questions: qs,
      });
      notify('Post-video quiz saved and linked.');
    } catch (err) {
      fail(err);
    }
  }

  async function handleSeedDemoCourse() {
    if (!user) return;
    try {
      const cid = await createCourse(user.uid, {
        title: 'Aspira Diagnostic Lab Essentials',
        description: 'Core sample handling, pre-analytical quality checks, and rapid turnaround workflow.',
        category: 'Diagnostics',
        published: true,
        orderIndex: courses.length + 1,
      });
      const vid = await createVideo(user.uid, {
        courseId: cid,
        title: 'Pre-Analytical Sample Collection Standards',
        description: 'Watch this short walkthrough on barcode verification, tube inversion, and cold-chain handling.',
        videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        durationLabel: '0:15',
        orderIndex: 1,
        published: true,
      });
      await saveVideoQuiz(user.uid, {
        courseId: cid,
        videoId: vid,
        title: 'Pre-Analytical Standards Check',
        pointsPerQuestion: 100,
        passPercent: 60,
        published: true,
        questions: [
          {
            q: 'When should sample barcode labels be verified against the requisition form?',
            options: [
              'Immediately at collection before sealing',
              'Only at end of day batch audit',
              'After centrifugation',
              'Verification is optional',
            ],
            answer: 0,
            explanation: 'Barcode verification at the point of collection prevents downstream misidentification.',
          },
          {
            q: 'How should EDTA tubes be mixed right after blood draw?',
            options: [
              'Shaken vigorously',
              'Gently inverted 8–10 times',
              'Left untouched upright',
              'Heated gently',
            ],
            answer: 1,
            explanation: 'Gentle inversion mixes anticoagulant evenly without hemolysis.',
          },
        ],
      });
      notify('Sample training course, video lesson, and post-video quiz published!');
    } catch (err) {
      fail(err);
    }
  }

  async function handleExportBackup() {
    try {
      const jsonText = await exportServerBackup();
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `welearn-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Backup exported.');
    } catch (err) {
      fail(err);
    }
  }

  async function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      await importServerBackup(parsed);
      notify('Backup restored cleanly.');
    } catch (err) {
      fail(err);
    } finally {
      e.target.value = '';
    }
  }

  /* ---------------- Results CSV Export ---------------- */
  function handleExportResultsCsv() {
    const rows = filteredScores.map((s) => ({
      Learner: s.displayName,
      Type: s.sourceType === 'video_quiz' ? 'Post-Video Quiz' : 'Live Quiz',
      Title: s.sourceTitle,
      Points: s.points,
      Correct: s.correctCount,
      TotalQuestions: s.totalQuestions,
      Quarter: s.quarterKey,
      FinancialYear: s.fyKey,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'WeLearn Results');
    XLSX.writeFile(wb, 'welearn_results.csv');
  }

  const filteredScores = useMemo(() => {
    if (resultsFilter === 'all') return scoreEntries;
    return scoreEntries.filter((s) => s.sourceType === resultsFilter);
  }, [scoreEntries, resultsFilter]);

  if (!isHost) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <h1 className="font-display text-xl font-bold text-slate-900">Access Restricted</h1>
          <p className="text-sm text-slate-600">
            Host or Admin permissions are required to view this console.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Admin &amp; Host Console
          </h1>
          <p className="text-sm text-slate-600">
            Manage live quiz sessions, training courses, video quizzes, retakes, and team roles.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleSeedDemoCourse()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#e71d2e]" />
              Seed Sample Course &amp; Quiz
            </button>
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#2e3890]" />
              Export Backup
            </button>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer">
              <Upload className="w-4 h-4 text-slate-700" />
              Restore Backup
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportBackup(e)}
                className="sr-only"
              />
            </label>
          </div>
        )}
      </div>

      {statusBanner && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium">
          {statusBanner}
        </div>
      )}
      {errorBanner && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm font-medium">
          {errorBanner}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => changeTab('live')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            tab === 'live'
              ? 'bg-[#2e3890] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Radio className="w-4 h-4" /> Live Quizzes
        </button>

        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => changeTab('courses')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                tab === 'courses'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <BookOpen className="w-4 h-4" /> Courses &amp; Video Quizzes
            </button>
            <button
              type="button"
              onClick={() => changeTab('results')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                tab === 'results'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" /> Results &amp; Retakes
            </button>
            <button
              type="button"
              onClick={() => changeTab('users')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                tab === 'users'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Users className="w-4 h-4" /> Users &amp; Roles
            </button>
          </>
        )}
      </div>

      {/* ---------------- TAB 1: LIVE QUIZZES ---------------- */}
      {tab === 'live' && (
        <div className="space-y-8">
          {/* Existing Live Quizzes */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900">Saved Live Quizzes</h2>
            {liveQuizzes.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-500">
                No live quizzes created yet. Use the builder below to create one or upload CSV/Excel questions.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {liveQuizzes.map((lq) => {
                  const canManage = isAdmin || lq.createdBy === user?.uid;
                  return (
                    <div
                      key={lq.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="font-display text-lg font-bold text-slate-900">{lq.title}</div>
                        <div className="text-xs text-slate-600">
                          {lq.questions.length} questions · {lq.defaultTime}s/Q ·{' '}
                          {lq.countsTowardLeaderboard ? 'Counts toward Leaderboard' : 'Practice'}
                          {lq.activeCode ? ` · Last code: ${lq.activeCode}` : ''}
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => void handleLaunchLiveQuiz(lq)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-xs font-semibold cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Launch Live Host
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingLiveId(lq.id);
                              setLiveTitle(lq.title);
                              setLiveDefaultTime(lq.defaultTime);
                              setLiveRevealTime(lq.revealTime);
                              setLiveSpeedBonus(lq.speedBonus);
                              setLiveShuffle(lq.shuffleQuestions);
                              setLiveLeaderboard(lq.countsTowardLeaderboard);
                              setLiveOpenOnTab(lq.openOnQuizTab);
                              setLiveQuestions(lq.questions.length ? lq.questions : [BLANK_QUESTION()]);
                            }}
                            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            Edit
                          </button>

                          {confirmDeleteLiveId === lq.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  void deleteLiveQuiz(lq.id);
                                  setConfirmDeleteLiveId(null);
                                  notify('Live quiz deleted.');
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLiveId(null)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLiveId(lq.id)}
                              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer ml-auto"
                              aria-label="Delete live quiz"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Create / Edit Live Quiz Form */}
          <form
            onSubmit={handleSaveLiveQuiz}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingLiveId ? 'Edit Live Quiz' : 'Create New Live Quiz'}
              </h2>
              <a
                href="/sample-questions.csv"
                download
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2e3890] hover:underline"
              >
                <Download className="w-3.5 h-3.5" /> Download Sample CSV
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="block space-y-1 sm:col-span-1">
                <span className="text-xs font-semibold text-slate-700">Quiz Title</span>
                <input
                  type="text"
                  required
                  value={liveTitle}
                  onChange={(e) => setLiveTitle(e.target.value)}
                  placeholder="e.g. Q3 Lab Quality Sprint"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Seconds / Question</span>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={liveDefaultTime}
                  onChange={(e) => setLiveDefaultTime(Number(e.target.value) || 20)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Reveal Seconds</span>
                <input
                  type="number"
                  min={3}
                  max={120}
                  value={liveRevealTime}
                  onChange={(e) => setLiveRevealTime(Number(e.target.value) || 6)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={liveSpeedBonus}
                  onChange={(e) => setLiveSpeedBonus(e.target.checked)}
                />
                Speed Bonus Points
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={liveShuffle}
                  onChange={(e) => setLiveShuffle(e.target.checked)}
                />
                Shuffle Questions
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={liveLeaderboard}
                  onChange={(e) => setLiveLeaderboard(e.target.checked)}
                />
                Counts Toward Leaderboard
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={liveOpenOnTab}
                  onChange={(e) => setLiveOpenOnTab(e.target.checked)}
                />
                List Open Session in Quiz Tab
              </label>
            </div>

            {/* Bulk Import */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Bulk Import Questions (CSV / Excel)
                </span>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,.xlsx,.xls"
                  onChange={(e) => void handleLiveFileImport(e)}
                  className="text-xs text-slate-600"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={2}
                  value={livePasteText}
                  onChange={(e) => setLivePasteText(e.target.value)}
                  placeholder="Or paste CSV/tab-separated rows (Question, A, B, C, D, Answer)..."
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleLivePasteImport}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 shrink-0 cursor-pointer"
                >
                  Parse Pasted Text
                </button>
              </div>
            </div>

            <QuestionEditorList questions={liveQuestions} onChange={setLiveQuestions} />

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={liveSaving}
                className="px-5 py-2.5 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {liveSaving ? 'Saving...' : editingLiveId ? 'Update Live Quiz' : 'Save Live Quiz'}
              </button>
              {editingLiveId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLiveId(undefined);
                    setLiveTitle('');
                    setLiveQuestions([BLANK_QUESTION()]);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* ---------------- TAB 2: COURSES & VIDEO QUIZZES ---------------- */}
      {tab === 'courses' && isAdmin && (
        <div className="space-y-8">
          {/* Course Form + List */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveCourse} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingCourseId ? 'Edit Course' : 'Create Course'}
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Course Title</span>
                <input
                  type="text"
                  required
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Description</span>
                <textarea
                  rows={2}
                  value={courseDesc}
                  onChange={(e) => setCourseDesc(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Category</span>
                  <input
                    type="text"
                    value={courseCat}
                    onChange={(e) => setCourseCat(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Order</span>
                  <input
                    type="number"
                    min={0}
                    value={courseOrder}
                    onChange={(e) => setCourseOrder(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={coursePublished}
                  onChange={(e) => setCoursePublished(e.target.checked)}
                />
                Published (visible to learners)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#2e3890] text-white text-sm font-semibold cursor-pointer"
                >
                  {editingCourseId ? 'Update Course' : 'Add Course'}
                </button>
                {editingCourseId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCourseId(undefined);
                      setCourseTitle('');
                      setCourseDesc('');
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            {/* Video Lesson Form */}
            <form onSubmit={handleSaveVideo} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <Video className="w-5 h-5 text-[#2e3890]" />
                {editingVideoId ? 'Edit Video Lesson' : 'Add Video Lesson'}
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Parent Course</span>
                <select
                  value={videoCourseId}
                  onChange={(e) => setVideoCourseId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">-- Select Course --</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Lesson Title</span>
                <input
                  type="text"
                  required
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Video URL (YouTube or MP4)</span>
                <input
                  type="url"
                  required
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://.../video.mp4"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Duration Label</span>
                  <input
                    type="text"
                    value={videoDuration}
                    onChange={(e) => setVideoDuration(e.target.value)}
                    placeholder="5 min"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Order</span>
                  <input
                    type="number"
                    min={0}
                    value={videoOrder}
                    onChange={(e) => setVideoOrder(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={videoPublished}
                  onChange={(e) => setVideoPublished(e.target.checked)}
                />
                Published
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#2e3890] text-white text-sm font-semibold cursor-pointer"
              >
                {editingVideoId ? 'Update Video' : 'Add Video'}
              </button>
            </form>
          </div>

          {/* Courses & Videos Directory */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900">Existing Courses &amp; Videos</h2>
            {courses.length === 0 ? (
              <p className="text-sm text-slate-500">No courses created yet.</p>
            ) : (
              <div className="space-y-4">
                {courses.map((c) => {
                  const vids = videos.filter((v) => v.courseId === c.id);
                  return (
                    <div key={c.id} className="border border-slate-200 rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-display font-bold text-slate-900">{c.title}</span>{' '}
                          <span className="text-xs text-slate-500">
                            ({c.category} · {c.published ? 'Published' : 'Draft'})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCourseId(c.id);
                              setCourseTitle(c.title);
                              setCourseDesc(c.description);
                              setCourseCat(c.category);
                              setCoursePublished(c.published);
                              setCourseOrder(c.orderIndex);
                            }}
                            className="text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          {confirmDeleteCourseId === c.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  void deleteCourse(c.id);
                                  setConfirmDeleteCourseId(null);
                                  notify('Course deleted.');
                                }}
                                className="text-xs font-semibold text-rose-600 cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCourseId(null)}
                                className="text-xs text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCourseId(c.id)}
                              className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>

                      {vids.length > 0 && (
                        <div className="space-y-1.5 pl-3 border-l-2 border-slate-200">
                          {vids.map((v) => {
                            const linkedQ = videoQuizzes.find((q) => q.id === v.quizId);
                            return (
                              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="text-slate-700 font-medium">
                                  #{v.orderIndex} {v.title}{' '}
                                  <span className="text-slate-400">
                                    {linkedQ ? `· Quiz: ${linkedQ.questions.length} Qs` : '· No quiz'}
                                  </span>
                                </span>
                                <div className="flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setQuizTargetVideoId(v.id);
                                      if (linkedQ) {
                                        setVqTitle(linkedQ.title);
                                        setVqPoints(linkedQ.pointsPerQuestion);
                                        setVqPassPct(linkedQ.passPercent);
                                        setVqPublished(linkedQ.published);
                                        setVqQuestions(linkedQ.questions);
                                      } else {
                                        setVqTitle(`${v.title} — Quiz`);
                                        setVqQuestions([BLANK_QUESTION()]);
                                      }
                                    }}
                                    className="text-[#2e3890] font-semibold hover:underline cursor-pointer"
                                  >
                                    {linkedQ ? 'Edit Quiz' : 'Attach Quiz'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void deleteVideo(v.id);
                                      notify('Video deleted.');
                                    }}
                                    className="text-rose-600 hover:underline cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Post-Video Quiz Builder */}
          <form onSubmit={handleSaveVideoQuiz} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Attach / Edit Post-Video Quiz
              </h2>
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls"
                onChange={(e) => void handleVqFileImport(e)}
                className="text-xs text-slate-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700">Target Video Lesson</span>
                <select
                  value={quizTargetVideoId}
                  onChange={(e) => setQuizTargetVideoId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">-- Select Video --</option>
                  {videos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Points / Question</span>
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={vqPoints}
                  onChange={(e) => setVqPoints(Number(e.target.value) || 100)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Pass %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={vqPassPct}
                  onChange={(e) => setVqPassPct(Number(e.target.value) || 60)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Quiz Title</span>
                <input
                  type="text"
                  value={vqTitle}
                  onChange={(e) => setVqTitle(e.target.value)}
                  placeholder="Post-Video Assessment"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 pt-5">
                <input
                  type="checkbox"
                  checked={vqPublished}
                  onChange={(e) => setVqPublished(e.target.checked)}
                />
                Published
              </label>
            </div>

            <QuestionEditorList questions={vqQuestions} onChange={setVqQuestions} />

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#e71d2e] hover:bg-[#c81625] text-white text-sm font-semibold cursor-pointer"
            >
              Save Post-Video Quiz
            </button>
          </form>
        </div>
      )}

      {/* ---------------- TAB 3: RESULTS & RETAKES ---------------- */}
      {tab === 'results' && isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(['all', 'video_quiz', 'live_quiz'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setResultsFilter(f)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    resultsFilter === f
                      ? 'bg-[#2e3890] text-white'
                      : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {f === 'all' ? 'All Results' : f === 'video_quiz' ? 'Video Quizzes' : 'Live Quizzes'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportResultsCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Learner</th>
                    <th className="py-3 px-4">Quiz</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4 text-right">Points</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredScores.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {s.avatar} {s.displayName}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{s.sourceTitle}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {s.sourceType === 'video_quiz' ? 'Video Quiz' : 'Live Quiz'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">{s.quarterKey}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#2e3890] tabular-nums">
                        {s.points}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {s.sourceType === 'video_quiz' && (
                          confirmRetakeId === s.id ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  void allowVideoQuizRetake(s.userId, s.sourceId);
                                  setConfirmRetakeId(null);
                                  notify(`Retake enabled for ${s.displayName}.`);
                                }}
                                className="text-xs font-semibold text-rose-600 cursor-pointer"
                              >
                                Confirm Retake
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRetakeId(null)}
                                className="text-xs text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRetakeId(s.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Allow Retake
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredScores.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No quiz scores recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: USERS & ROLES ---------------- */}
      {tab === 'users' && isAdmin && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {publicProfiles.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {u.avatar} {u.displayName}
                      </div>
                      {emailMap[u.uid] && (
                        <div className="text-xs text-slate-500">{emailMap[u.uid]}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{u.department || '—'}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        disabled={u.uid === user?.uid}
                        onChange={(e) => {
                          if (!user) return;
                          const nextRole = e.target.value as UserRole;
                          void updateUserRoleAndStatus(user.uid, u.uid, nextRole, u.disabled)
                            .then(() => notify(`Updated ${u.displayName} role to ${nextRole}.`))
                            .catch(fail);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                      >
                        <option value="employee">Employee</option>
                        <option value="host">Host</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={u.uid === user?.uid}
                        onClick={() => {
                          if (!user) return;
                          void updateUserRoleAndStatus(user.uid, u.uid, u.role, !u.disabled)
                            .then(() =>
                              notify(`${u.displayName} ${!u.disabled ? 'disabled' : 're-enabled'}.`)
                            )
                            .catch(fail);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-40 ${
                          u.disabled
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {u.disabled ? 'Disabled' : 'Active'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {resetPwdUid === u.uid ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="password"
                            minLength={6}
                            maxLength={128}
                            value={resetPwdValue}
                            onChange={(e) => setResetPwdValue(e.target.value)}
                            placeholder="Temp password"
                            className="w-32 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              void resetUserPasswordByAdmin(u.uid, resetPwdValue)
                                .then(() => {
                                  setResetPwdUid(null);
                                  setResetPwdValue('');
                                  notify(`Password reset for ${u.displayName}.`);
                                })
                                .catch(fail);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#2e3890] text-white text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetPwdUid(null);
                              setResetPwdValue('');
                            }}
                            className="px-2 py-1 text-xs text-slate-500 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setResetPwdUid(u.uid);
                            setResetPwdValue('');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" /> Reset Password
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------- Shared Question List Editor ---------- */
const QuestionEditorList: React.FC<{
  questions: QuizQuestion[];
  onChange: (next: QuizQuestion[]) => void;
}> = ({ questions, onChange }) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
          Questions ({questions.length})
        </span>
        <button
          type="button"
          onClick={() => onChange([...questions, BLANK_QUESTION()])}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Add Question
        </button>
      </div>

      {questions.map((q, qi) => (
        <div key={qi} className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#2e3890]">Question {qi + 1}</span>
            {questions.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(questions.filter((_, idx) => idx !== qi))}
                className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                Remove
              </button>
            )}
          </div>

          <input
            type="text"
            value={q.q}
            onChange={(e) => {
              const next = [...questions];
              next[qi] = { ...q, q: e.target.value };
              onChange(next);
            }}
            placeholder="Enter question text..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {q.options.map((opt, oi) => (
              <div key={oi} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`ans_${qi}`}
                  checked={q.answer === oi}
                  onChange={() => {
                    const next = [...questions];
                    next[qi] = { ...q, answer: oi };
                    onChange(next);
                  }}
                  title="Mark as correct option"
                />
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const next = [...questions];
                    const opts = [...q.options];
                    opts[oi] = e.target.value;
                    next[qi] = { ...q, options: opts };
                    onChange(next);
                  }}
                  placeholder={`Option ${'ABCDEF'[oi]}`}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>
            ))}
          </div>

          <input
            type="text"
            value={q.explanation || ''}
            onChange={(e) => {
              const next = [...questions];
              next[qi] = { ...q, explanation: e.target.value };
              onChange(next);
            }}
            placeholder="Optional explanation shown after answer reveal..."
            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
          />
        </div>
      ))}
    </div>
  );
};
