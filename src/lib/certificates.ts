import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type {
  Course,
  CourseVideo,
  QuizAttempt,
  UserPrivate,
  VideoProgress,
  VideoQuiz,
} from './types';

export interface CourseCertificateInfo {
  course: Course;
  totalVideos: number;
  completedVideos: number;
  totalQuizzes: number;
  completedQuizzes: number;
  passedQuizzes: number;
  totalCorrect: number;
  totalQuestions: number;
  totalPoints: number;
  maxPoints: number;
  accuracyPercent: number;
  allPassed: boolean;
  eligible: boolean;
  completedAtMs: number;
  certificateCode: string;
}

function toMs(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v > 1e12 ? v : v * 1000;
  }
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
    const parsed = Date.parse(v);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (v && typeof v === 'object') {
    const obj = v as { seconds?: number; _seconds?: number };
    const secs = obj.seconds ?? obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) return secs * 1000;
  }
  return 0;
}

function stableHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  const part2 = (h2 >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  return `${part1}${part2}`;
}

function safePdfText(raw: string): string {
  return String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    // Keep standard printable ASCII + Latin-1 characters supported by jsPDF built-in fonts
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatIssuedDate(ms: number): string {
  const d = new Date(ms > 0 ? ms : Date.now());
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function slugifyFilePart(raw: string): string {
  return safePdfText(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'certificate';
}

export function computeCourseCertificate(
  course: Course,
  videos: CourseVideo[],
  quizzes: VideoQuiz[],
  progressMap: Record<string, VideoProgress>,
  attemptMap: Record<string, QuizAttempt>,
  uid: string
): CourseCertificateInfo {
  const courseVideos = videos.filter((v) => v.courseId === course.id && v.published !== false);
  const videoIdSet = new Set(courseVideos.map((v) => v.id));

  const courseQuizzes = quizzes.filter(
    (q) =>
      q.published !== false &&
      (videoIdSet.has(q.videoId) || (q.courseId === course.id && Boolean(q.videoId)))
  );

  let completedVideos = 0;
  let latestMs = 0;

  for (const v of courseVideos) {
    const prog = progressMap[v.id];
    if (prog?.completed) {
      completedVideos += 1;
      latestMs = Math.max(latestMs, toMs(prog.updatedAt));
    }
  }

  let completedQuizzes = 0;
  let passedQuizzes = 0;
  let totalCorrect = 0;
  let totalQuestions = 0;
  let totalPoints = 0;
  let maxPoints = 0;

  for (const q of courseQuizzes) {
    const att = attemptMap[q.id];
    if (att) {
      completedQuizzes += 1;
      const threshold = q.passPercent && q.passPercent > 0 ? q.passPercent : 60;
      const attPct = att.maxScore > 0 ? Math.round((att.score / att.maxScore) * 100) : 0;
      if (att.passed && attPct >= threshold) {
        passedQuizzes += 1;
      }
      totalCorrect += Number(att.correctCount || 0);
      totalQuestions += Number(att.totalQuestions || q.questions.length || 0);
      totalPoints += Number(att.score || 0);
      maxPoints += Number(att.maxScore || 0);
      latestMs = Math.max(latestMs, toMs(att.submittedAt));
    }
  }

  const allPassed = courseQuizzes.length === 0 || passedQuizzes === courseQuizzes.length;

  const eligible =
    courseVideos.length > 0 &&
    completedVideos === courseVideos.length &&
    completedQuizzes === courseQuizzes.length &&
    allPassed;

  const accuracyPercent =
    maxPoints > 0
      ? Math.round((totalPoints / maxPoints) * 100)
      : totalQuestions > 0
        ? Math.round((totalCorrect / totalQuestions) * 100)
        : 100;

  const completedAtMs = latestMs > 0 ? latestMs : Date.now();
  const year = new Date(completedAtMs).getFullYear();
  const certificateCode = `WL-${year}-${stableHashHex(`${uid}|${course.id}`)}`;

  return {
    course,
    totalVideos: courseVideos.length,
    completedVideos,
    totalQuizzes: courseQuizzes.length,
    completedQuizzes,
    passedQuizzes,
    totalCorrect,
    totalQuestions,
    totalPoints,
    maxPoints,
    accuracyPercent,
    allPassed,
    eligible,
    completedAtMs,
    certificateCode,
  };
}

let cachedLogoDataUrl: string | null = null;

async function loadLogoPngDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const res = await fetch('/assets/aistudio/welearn-logo-wide_2104f581.svg');
    if (!res.ok) return null;
    const svgText = await res.text();
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('SVG logo decode failed'));
        image.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 768;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      cachedLogoDataUrl = canvas.toDataURL('image/png');
      return cachedLogoDataUrl;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

interface CertificateRenderPayload {
  recipientName: string;
  recipientDepartment: string;
  recipientEmail: string;
  headlineTitle: string;
  subtitleStatement: string;
  subjectHighlight: string;
  lessonsLabel: string;
  scoreLabel: string;
  standingLabel: string;
  issuedDateStr: string;
  certificateCode: string;
  fileName: string;
}

async function renderCertificatePdf(payload: CertificateRenderPayload): Promise<string> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const W = 297;
  const H = 210;
  const CX = W / 2;

  const INDIGO: [number, number, number] = [46, 56, 144];
  const RED: [number, number, number] = [231, 29, 46];
  const GOLD: [number, number, number] = [197, 155, 39];
  const DARK: [number, number, number] = [15, 23, 42];
  const SLATE: [number, number, number] = [71, 85, 105];
  const MUTED: [number, number, number] = [100, 116, 139];
  const SOFT_BG: [number, number, number] = [248, 250, 252];
  const BORDER_LIGHT: [number, number, number] = [226, 232, 240];

  // Crisp ivory background
  doc.setFillColor(253, 253, 255);
  doc.rect(0, 0, W, H, 'F');

  // Subtle decorative corner triangles (Brand Indigo & Red)
  doc.setFillColor(...INDIGO);
  doc.triangle(0, 0, 32, 0, 0, 32, 'F');
  doc.triangle(W, H, W - 32, H, W, H - 32, 'F');

  doc.setFillColor(...RED);
  doc.triangle(W, 0, W - 22, 0, W, 22, 'F');
  doc.triangle(0, H, 22, H, 0, H - 22, 'F');

  // Double ceremonial borders
  doc.setDrawColor(...INDIGO);
  doc.setLineWidth(1.15);
  doc.rect(9, 9, W - 18, H - 18);

  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.45);
  doc.rect(12.5, 12.5, W - 25, H - 25);

  // Inner subtle frame corners
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.3);
  doc.rect(15, 15, W - 30, H - 30);

  // Header: Brand Logo on top-left
  const logoDataUrl = await loadLogoPngDataUrl();
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', 22, 19.5, 48, 15);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(...INDIGO);
    doc.text('WeLearn by ASPIRA', 22, 29);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text('CORPORATE TRAINING & ASSESSMENT PORTAL', 22, 38.5);

  // Top-right Official Seal
  const sealX = W - 35;
  const sealY = 30.5;
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.8);
  doc.circle(sealX, sealY, 11.5, 'FD');

  doc.setDrawColor(...INDIGO);
  doc.setLineWidth(0.35);
  doc.circle(sealX, sealY, 9.2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...INDIGO);
  doc.text('OFFICIAL', sealX, sealY - 2, { align: 'center' });
  doc.setTextColor(...RED);
  doc.setFontSize(7);
  doc.text('VERIFIED', sealX, sealY + 1.8, { align: 'center' });
  doc.setTextColor(...GOLD);
  doc.setFontSize(5.5);
  doc.text('ASPIRA L&D', sealX, sealY + 5, { align: 'center' });

  // Main Title
  doc.setFont('times', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(...INDIGO);
  doc.text(safePdfText(payload.headlineTitle), CX, 54, { align: 'center' });

  // Two-tone divider rule beneath title
  doc.setFillColor(...INDIGO);
  doc.rect(CX - 46, 58, 64, 1.1, 'F');
  doc.setFillColor(...RED);
  doc.rect(CX + 18, 58, 28, 1.1, 'F');

  // Presentation lead-in
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED);
  doc.text('THIS CERTIFICATE IS PROUDLY PRESENTED TO', CX, 68.5, { align: 'center' });

  // Recipient Name (auto-fit font size so long names never clip)
  const cleanName = safePdfText(payload.recipientName) || 'Aspira Team Member';
  let nameSize = 29;
  doc.setFont('times', 'bold');
  doc.setFontSize(nameSize);
  while (doc.getTextWidth(cleanName) > 220 && nameSize > 18) {
    nameSize -= 1.5;
    doc.setFontSize(nameSize);
  }
  doc.setTextColor(...DARK);
  doc.text(cleanName, CX, 83, { align: 'center' });

  // Subtle underline below recipient name
  const nameLineHalf = Math.min(95, Math.max(52, doc.getTextWidth(cleanName) / 2 + 12));
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.5);
  doc.line(CX - nameLineHalf, 86.5, CX + nameLineHalf, 86.5);

  // Department / Email caption
  const subParts = [
    payload.recipientDepartment ? `Department: ${safePdfText(payload.recipientDepartment)}` : '',
    payload.recipientEmail ? safePdfText(payload.recipientEmail) : '',
  ].filter(Boolean);
  if (subParts.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE);
    doc.text(subParts.join('   |   '), CX, 92.5, { align: 'center' });
  }

  // Achievement statement
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...SLATE);
  doc.text(safePdfText(payload.subtitleStatement), CX, 103.5, { align: 'center' });

  // Highlighted Course or Master Curriculum Title
  const cleanSubject = safePdfText(payload.subjectHighlight);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16.5);
  doc.setTextColor(...INDIGO);
  const subjectLines = doc.splitTextToSize(cleanSubject, 225) as string[];
  const clampedLines = subjectLines.slice(0, 2);
  if (subjectLines.length > 2 && clampedLines[1]) {
    clampedLines[1] = `${clampedLines[1].slice(0, -3)}...`;
  }
  doc.text(clampedLines, CX, 114, { align: 'center', lineHeightFactor: 1.25 });

  // 3-Column Metrics Strip
  const boxTop = 132;
  const boxH = 21;
  const boxGap = 6;
  const boxW = 76;
  const startX = CX - (boxW * 3 + boxGap * 2) / 2;

  const metrics = [
    { label: 'TRAINING COMPLETED', value: safePdfText(payload.lessonsLabel) },
    { label: 'ASSESSMENT PERFORMANCE', value: safePdfText(payload.scoreLabel) },
    { label: 'COMPLETION STANDING', value: safePdfText(payload.standingLabel) },
  ];

  metrics.forEach((m, idx) => {
    const x = startX + idx * (boxW + boxGap);
    doc.setFillColor(...SOFT_BG);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.4);
    doc.roundedRect(x, boxTop, boxW, boxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(m.label, x + boxW / 2, boxTop + 7.2, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...DARK);
    const valLines = doc.splitTextToSize(m.value, boxW - 8) as string[];
    doc.text(valLines.slice(0, 2), x + boxW / 2, boxTop + 13.8, {
      align: 'center',
      lineHeightFactor: 1.18,
    });
  });

  // Footer Row: Left (Issued Date & Certificate ID), Center (Verification QR), Right (Authorized Signatory)
  const footerY = 177;

  // Left: Issued Date & ID
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('ISSUED ON', 26, footerY - 8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK);
  doc.text(safePdfText(payload.issuedDateStr), 26, footerY - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text('CERTIFICATE ID', 26, footerY + 5);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...INDIGO);
  doc.text(safePdfText(payload.certificateCode), 26, footerY + 10);

  // Center: Verification QR Code
  try {
    const qrPayload = [
      'WeLearn by Aspira Diagnostics',
      `Certificate ID: ${payload.certificateCode}`,
      `Recipient: ${cleanName}`,
      `Achievement: ${cleanSubject}`,
      `Performance: ${payload.scoreLabel}`,
      `Issued: ${payload.issuedDateStr}`,
    ].join('\n');
    const qrUrl = await QRCode.toDataURL(qrPayload, {
      width: 220,
      margin: 1,
      color: { dark: '#1e293b', light: '#ffffff' },
    });
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.35);
    doc.roundedRect(CX - 11.5, footerY - 13, 23, 23, 1.5, 1.5, 'FD');
    doc.addImage(qrUrl, 'PNG', CX - 10, footerY - 11.5, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text('VERIFICATION QR', CX, footerY + 13.8, { align: 'center' });
  } catch {
    // skip QR if canvas unavailable
  }

  // Right: Authorized Signature Block
  const sigCenterX = W - 62;
  doc.setFont('times', 'italic');
  doc.setFontSize(15);
  doc.setTextColor(...INDIGO);
  doc.text('Aspira Training & L&D', sigCenterX, footerY - 3.5, { align: 'center' });

  doc.setDrawColor(...SLATE);
  doc.setLineWidth(0.45);
  doc.line(sigCenterX - 34, footerY, sigCenterX + 34, footerY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...DARK);
  doc.text('Authorized Training Administration', sigCenterX, footerY + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Aspira Diagnostics Pvt. Ltd.', sigCenterX, footerY + 9.8, { align: 'center' });

  doc.save(payload.fileName);
  return payload.fileName;
}

export async function downloadCourseCertificatePdf(
  info: CourseCertificateInfo,
  profile: Pick<UserPrivate, 'displayName' | 'department' | 'email'>
): Promise<string> {
  if (!info.eligible || !info.allPassed) {
    throw new Error('Pass threshold must be met before downloading a certificate.');
  }
  const issuedDateStr = formatIssuedDate(info.completedAtMs);
  const quizText =
    info.totalQuizzes > 0
      ? `${info.completedQuizzes}/${info.totalQuizzes} ${info.totalQuizzes === 1 ? 'Quiz' : 'Quizzes'}`
      : 'No Quiz Required';
  const scoreLabel =
    info.totalQuizzes > 0
      ? `${info.accuracyPercent}% (${info.totalCorrect}/${info.totalQuestions} Correct)`
      : '100% Video Watched';
  const standingLabel =
    info.totalQuizzes === 0
      ? 'Course Completed'
      : info.allPassed && info.accuracyPercent >= 85
        ? 'Passed with Distinction'
        : info.allPassed
          ? 'Assessment Passed'
          : 'Training Completed';

  const fileName = `WeLearn-Certificate-${slugifyFilePart(info.course.title)}-${slugifyFilePart(
    profile.displayName
  )}.pdf`;

  return renderCertificatePdf({
    recipientName: profile.displayName,
    recipientDepartment: profile.department,
    recipientEmail: profile.email,
    headlineTitle: 'CERTIFICATE OF COMPLETION',
    subtitleStatement:
      'for successfully completing all video lessons and post-video assessments for',
    subjectHighlight: info.course.title,
    lessonsLabel: `${info.completedVideos}/${info.totalVideos} ${
      info.totalVideos === 1 ? 'Video' : 'Videos'
    } · ${quizText}`,
    scoreLabel,
    standingLabel,
    issuedDateStr,
    certificateCode: info.certificateCode,
    fileName,
  });
}
