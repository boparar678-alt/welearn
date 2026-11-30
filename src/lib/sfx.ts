const MUTE_KEY = 'welearn_sfx_muted';

let ctx: AudioContext | null = null;
let muted = typeof window !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

export function unlockAudio() {
  if (typeof window === 'undefined') return;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function tone(
  c: AudioContext,
  freq: number,
  startOffset: number,
  dur: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.16,
  endFreq?: number
) {
  const now = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

export function playTap() {
  const c = getCtx();
  if (!c) return;
  tone(c, 520, 0, 0.07, 'sine', 0.09, 680);
}

export function playCorrect() {
  const c = getCtx();
  if (!c) return;
  tone(c, 523.25, 0.0, 0.14, 'triangle', 0.18);
  tone(c, 659.25, 0.08, 0.14, 'triangle', 0.18);
  tone(c, 783.99, 0.16, 0.16, 'triangle', 0.19);
  tone(c, 1046.5, 0.25, 0.34, 'sine', 0.22);
}

export function playWrong() {
  const c = getCtx();
  if (!c) return;
  tone(c, 220, 0.0, 0.18, 'sawtooth', 0.11, 175);
  tone(c, 165, 0.16, 0.28, 'sawtooth', 0.12, 115);
  tone(c, 165, 0.16, 0.28, 'triangle', 0.12, 115);
}

export function playLeaderboardChange() {
  const c = getCtx();
  if (!c) return;
  tone(c, 880, 0.0, 0.09, 'sine', 0.11);
  tone(c, 1174.66, 0.07, 0.16, 'sine', 0.12);
}

export function playFanfare() {
  const c = getCtx();
  if (!c) return;
  tone(c, 523.25, 0.0, 0.14, 'triangle', 0.18);
  tone(c, 659.25, 0.11, 0.14, 'triangle', 0.18);
  tone(c, 783.99, 0.22, 0.14, 'triangle', 0.19);
  tone(c, 1046.5, 0.34, 0.22, 'triangle', 0.22);
  tone(c, 783.99, 0.52, 0.14, 'triangle', 0.17);
  tone(c, 1046.5, 0.65, 0.65, 'triangle', 0.24);
  tone(c, 523.25, 0.65, 0.65, 'sine', 0.14);
}

export function isSfxMuted(): boolean {
  return muted;
}

export function setSfxMuted(next: boolean): boolean {
  muted = !!next;
  if (typeof window !== 'undefined') {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  }
  if (!muted) unlockAudio();
  return muted;
}

export function launchCelebration() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('welearn-confetti');
  if (existing) existing.remove();

  const canvas = document.createElement('canvas');
  canvas.id = 'welearn-confetti';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999;';
  document.body.appendChild(canvas);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = (canvas.width = window.innerWidth * dpr);
  const h = (canvas.height = window.innerHeight * dpr);
  const context = canvas.getContext('2d');
  if (!context) {
    canvas.remove();
    return;
  }

  const palette = ['#e71d2e', '#2e3890', '#ffffff', '#ffcc33', '#29c76f', '#c9cdea'];
  const pieces = Array.from({ length: 130 }, (_, i) => {
    const fromLeft = i % 2 === 0;
    const angle = fromLeft
      ? -Math.PI / 3 + (Math.random() - 0.5) * 0.8
      : (-2 * Math.PI) / 3 + (Math.random() - 0.5) * 0.8;
    const speed = (10 + Math.random() * 14) * dpr;
    return {
      x: fromLeft ? w * 0.15 : w * 0.85,
      y: h * 0.72,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 4 * dpr,
      size: (5 + Math.random() * 6) * dpr,
      color: palette[i % palette.length],
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.25,
      alpha: 1,
    };
  });

  const start = performance.now();
  function frame(now: number) {
    if (!context) return;
    const elapsed = now - start;
    context.clearRect(0, 0, w, h);
    let alive = 0;

    for (const p of pieces) {
      p.vy += 0.34 * dpr;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      if (elapsed > 2400) {
        p.alpha = Math.max(0, 1 - (elapsed - 2400) / 1200);
      }
      if (p.alpha > 0 && p.y < h + 40 * dpr) {
        alive++;
        context.save();
        context.globalAlpha = p.alpha;
        context.translate(p.x, p.y);
        context.rotate(p.rot);
        context.fillStyle = p.color;
        context.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
        context.restore();
      }
    }

    if (alive > 0 && elapsed < 3800) {
      window.requestAnimationFrame(frame);
    } else {
      canvas.remove();
    }
  }
  window.requestAnimationFrame(frame);
}

export interface WhatsAppRow {
  rank: number;
  name: string;
  avatar?: string;
  score: number;
  correct?: number;
  answered?: number;
}

export function formatWhatsAppLeaderboard(title: string, list: WhatsAppRow[]): string {
  const medals: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };
  const lines = [
    '🏆 *WeLearn Quiz Results*',
    title ? `*${title}*` : '',
    list.length > 0 ? `_Participants attempted: ${list.length}_` : '',
    '',
  ];
  if (list.length === 0) {
    lines.push('_No attempted players recorded yet._');
  } else {
    list.forEach((row) => {
      const prefix = medals[row.rank] || `${row.rank}.`;
      const avatar = row.avatar ? `${row.avatar} ` : '';
      const scoreStr = Number(row.score || 0).toLocaleString();
      const extra =
        typeof row.correct === 'number'
          ? typeof row.answered === 'number'
            ? ` (${row.correct}/${row.answered} correct)`
            : ` (${row.correct} correct)`
          : '';
      lines.push(`${prefix} ${avatar}*${row.name}* — ${scoreStr} pts${extra}`);
    });
  }
  lines.push('', '_Shared from WeLearn by ASPIRA_');
  return lines.filter((l, idx) => !(l === '' && lines[idx - 1] === '')).join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
