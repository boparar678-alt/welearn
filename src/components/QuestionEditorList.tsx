import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { QuizQuestion } from '../lib/types';

export const BLANK_QUESTION = (): QuizQuestion => ({
  q: '',
  options: ['', '', '', ''],
  answer: 0,
  time: null,
  image: '',
  explanation: '',
});

const LETTERS = 'ABCDEF';

export const QuestionEditorList: React.FC<{
  questions: QuizQuestion[];
  onChange: (next: QuizQuestion[]) => void;
  showLiveFields?: boolean;
}> = ({ questions, onChange, showLiveFields = true }) => {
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
            <div className="flex items-center gap-3">
              {q.options.length < 6 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = [...questions];
                    next[qi] = { ...q, options: [...q.options, ''] };
                    onChange(next);
                  }}
                  className="text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                >
                  + Option {LETTERS[q.options.length]}
                </button>
              )}
              {questions.length > 1 && (
                <button
                  type="button"
                  onClick={() => onChange(questions.filter((_, idx) => idx !== qi))}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              )}
            </div>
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
                  name={`ans_${qi}_${questions.length}`}
                  checked={q.answer === oi}
                  onChange={() => {
                    const next = [...questions];
                    next[qi] = { ...q, answer: oi };
                    onChange(next);
                  }}
                  title="Mark as correct option"
                  className="cursor-pointer"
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
                  placeholder={`Option ${LETTERS[oi]}`}
                  className={`flex-1 px-3 py-1.5 rounded-lg border text-xs ${
                    q.answer === oi
                      ? 'border-emerald-400 bg-emerald-50/60 font-medium'
                      : 'border-slate-300 bg-white'
                  }`}
                />
                {q.options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...questions];
                      const opts = q.options.filter((_, idx) => idx !== oi);
                      const nextAns =
                        q.answer === oi ? 0 : q.answer > oi ? q.answer - 1 : q.answer;
                      next[qi] = {
                        ...q,
                        options: opts,
                        answer: Math.max(0, Math.min(opts.length - 1, nextAns)),
                      };
                      onChange(next);
                    }}
                    className="text-slate-400 hover:text-rose-600 text-xs px-1 cursor-pointer"
                    title="Remove option"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          {showLiveFields && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="number"
                min={5}
                max={600}
                value={q.time ?? ''}
                onChange={(e) => {
                  const val = e.target.value ? Number(e.target.value) : null;
                  const next = [...questions];
                  next[qi] = { ...q, time: val };
                  onChange(next);
                }}
                placeholder="Time override (sec, optional)"
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
              <input
                type="url"
                value={q.image || ''}
                onChange={(e) => {
                  const next = [...questions];
                  next[qi] = { ...q, image: e.target.value };
                  onChange(next);
                }}
                placeholder="Optional image URL (https://...)"
                className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>
          )}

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
