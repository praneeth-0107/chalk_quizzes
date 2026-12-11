// Quiz domain logic: validation, grading and analytics. Plain deterministic code, no AI.
import { getDb, id, slugify, save, logActivity } from './store.js';

export const QUESTION_TYPES = ['multiple_choice', 'true_false', 'short_answer'];
const PALETTE = ['#2F6B4F', '#C2553D', '#3B5BA5', '#B7862A', '#7A4E9C', '#1F7A8C'];

const clean = (s, max = 2000) => String(s ?? '').trim().slice(0, max);
const normText = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Accepts a loosely-shaped question (from Claude or the editor) and returns the canonical form.
 * Throws an Error with a helpful message if it can't be made valid.
 */
export function normalizeQuestion(q, index = 0) {
  const where = `Question ${index + 1}`;
  if (!q || typeof q !== 'object') throw new Error(`${where}: must be an object`);
  let type = q.type || (Array.isArray(q.options) && q.options.length ? 'multiple_choice' : 'short_answer');
  if (!QUESTION_TYPES.includes(type)) throw new Error(`${where}: type must be one of ${QUESTION_TYPES.join(', ')}`);
  const prompt = clean(q.prompt ?? q.question, 1000);
  if (!prompt) throw new Error(`${where}: prompt is required`);

  const out = {
    id: q.id || id('q_'),
    type,
    prompt,
    explanation: clean(q.explanation, 1500),
    points: Math.max(1, Math.min(100, Number.parseInt(q.points, 10) || 1)),
  };

  if (type === 'multiple_choice') {
    const options = (q.options || []).map((o) => clean(o, 300)).filter(Boolean);
    if (options.length < 2) throw new Error(`${where}: multiple_choice needs at least 2 options`);
    if (options.length > 8) throw new Error(`${where}: at most 8 options`);
    let correct = q.correct_option_index ?? q.correct;
    if (typeof correct === 'string' && !/^\d+$/.test(correct)) correct = options.indexOf(clean(correct, 300));
    correct = Number(correct);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
      throw new Error(`${where}: correct_option_index must be 0..${options.length - 1}`);
    }
    out.options = options;
    out.correct = correct;
  } else if (type === 'true_false') {
    let c = q.correct_boolean ?? q.correct;
    if (typeof c === 'string') c = c.toLowerCase() === 'true';
    if (typeof c !== 'boolean') throw new Error(`${where}: true_false needs correct_boolean (true/false)`);
    out.options = ['True', 'False'];
    out.correct = c;
  } else {
    let acc = q.accepted_answers ?? q.correct;
    if (typeof acc === 'string') acc = [acc];
    acc = (acc || []).map((a) => clean(a, 200)).filter(Boolean);
    if (!acc.length) throw new Error(`${where}: short_answer needs at least one accepted_answers entry`);
    out.correct = acc;
  }
  return out;
}

export function createQuiz(ownerId, input, actor = 'claude') {
  const db = getDb();
  const title = clean(input.title, 140);
  if (!title) throw new Error('title is required');
  const questions = (input.questions || []).map(normalizeQuestion);
  const now = new Date().toISOString();
  const quiz = {
    id: id('qz_'),
    slug: slugify(title),
    ownerId,
    title,
    description: clean(input.description, 1000),
    subject: clean(input.subject, 60),
    audience: clean(input.audience, 80),
    emoji: clean(input.emoji, 8) || '📝',
    color: PALETTE[db.quizzes.length % PALETTE.length],
    timeLimitMin: Math.max(0, Math.min(240, Number(input.time_limit_minutes ?? input.timeLimitMin) || 0)),
    passPercent: Math.max(0, Math.min(100, Number(input.pass_percent ?? input.passPercent) || 70)),
    status: input.publish || input.status === 'live' ? 'live' : 'draft',
    source: actor,
    questions,
    createdAt: now,
    updatedAt: now,
    updatedBy: actor,
  };
  db.quizzes.push(quiz);
  logActivity(quiz.id, ownerId, actor, `created “${title}” with ${questions.length} question${questions.length === 1 ? '' : 's'}`);
  save();
  return quiz;
}

export function findQuiz(ownerId, ref) {
  return getDb().quizzes.find((q) => q.ownerId === ownerId && (q.id === ref || q.slug === ref)) || null;
}

const EDITABLE = {
  title: (v) => clean(v, 140),
  description: (v) => clean(v, 1000),
  subject: (v) => clean(v, 60),
  audience: (v) => clean(v, 80),
  emoji: (v) => clean(v, 8) || '📝',
  timeLimitMin: (v) => Math.max(0, Math.min(240, Number(v) || 0)),
  passPercent: (v) => Math.max(0, Math.min(100, Number(v) || 0)),
  status: (v) => (v === 'live' ? 'live' : 'draft'),
};
const ALIASES = { time_limit_minutes: 'timeLimitMin', pass_percent: 'passPercent' };

export function updateQuiz(quiz, patch, actor) {
  const changed = [];
  const beforeCount = quiz.questions.length;
  for (const [rawKey, value] of Object.entries(patch || {})) {
    const key = ALIASES[rawKey] || rawKey;
    if (value === undefined || value === null) continue;
    if (EDITABLE[key]) {
      const v = EDITABLE[key](value);
      if (key === 'title' && !v) throw new Error('title cannot be empty');
      if (quiz[key] !== v) { quiz[key] = v; changed.push(key); }
    } else if (key === 'questions') {
      quiz.questions = value.map(normalizeQuestion);
      changed.push('questions');
    }
  }
  if (changed.length) {
    quiz.updatedAt = new Date().toISOString();
    quiz.updatedBy = actor;
    const diff = quiz.questions.length - beforeCount;
    const plural = (n) => `${n} question${n === 1 ? '' : 's'}`;
    const what = changed.includes('status') && changed.length === 1
      ? (quiz.status === 'live' ? 'published the quiz' : 'moved the quiz back to draft')
      : changed.length === 1 && changed[0] === 'questions' && diff !== 0
        ? (diff > 0 ? `added ${plural(diff)}` : `removed ${plural(-diff)}`)
        : `edited ${changed.map((c) => (c === 'timeLimitMin' ? 'time limit' : c === 'passPercent' ? 'pass mark' : c)).join(', ')}`;
    logActivity(quiz.id, quiz.ownerId, actor, what);
    save();
  }
  return quiz;
}

export function deleteQuiz(quiz) {
  const db = getDb();
  db.quizzes = db.quizzes.filter((q) => q.id !== quiz.id);
  db.attempts = db.attempts.filter((a) => a.quizId !== quiz.id);
  db.activity = db.activity.filter((a) => a.quizId !== quiz.id);
  save();
}

/** What a student sees: no answers. */
export function publicQuiz(quiz) {
  return {
    slug: quiz.slug,
    title: quiz.title,
    description: quiz.description,
    subject: quiz.subject,
    audience: quiz.audience,
    emoji: quiz.emoji,
    color: quiz.color,
    timeLimitMin: quiz.timeLimitMin,
    passPercent: quiz.passPercent,
    totalPoints: quiz.questions.reduce((s, q) => s + q.points, 0),
    questions: quiz.questions.map((q) => ({ id: q.id, type: q.type, prompt: q.prompt, options: q.options, points: q.points })),
  };
}

function isCorrect(q, answer) {
  if (answer === undefined || answer === null || answer === '') return false;
  if (q.type === 'multiple_choice') return Number(answer) === q.correct;
  if (q.type === 'true_false') return (answer === true || answer === 'true') === q.correct;
  const given = normText(answer);
  return q.correct.some((a) => normText(a) === given);
}

export function gradeAttempt(quiz, { name, answers = {}, startedAt }) {
  const results = quiz.questions.map((q) => {
    const answer = answers[q.id];
    const correct = isCorrect(q, answer);
    return { questionId: q.id, answer: answer ?? null, correct, points: correct ? q.points : 0 };
  });
  const score = results.reduce((s, r) => s + r.points, 0);
  const maxScore = quiz.questions.reduce((s, q) => s + q.points, 0);
  const submittedAt = new Date();
  const started = startedAt ? new Date(startedAt) : submittedAt;
  const attempt = {
    id: id('at_'),
    quizId: quiz.id,
    name: clean(name, 60) || 'Anonymous',
    results,
    score,
    maxScore,
    percent: maxScore ? Math.round((score / maxScore) * 100) : 0,
    durationSec: Math.max(0, Math.min(86400, Math.round((submittedAt - started) / 1000))) || 0,
    submittedAt: submittedAt.toISOString(),
  };
  getDb().attempts.push(attempt);
  save();
  return attempt;
}

export function describeAnswer(q, answer) {
  if (answer === null || answer === undefined || answer === '') return '(no answer)';
  if (q.type === 'multiple_choice') return q.options[Number(answer)] ?? String(answer);
  if (q.type === 'true_false') return answer === true || answer === 'true' ? 'True' : 'False';
  return String(answer);
}
export function describeCorrect(q) {
  if (q.type === 'multiple_choice') return q.options[q.correct];
  if (q.type === 'true_false') return q.correct ? 'True' : 'False';
  return q.correct.join(' / ');
}

/** Analytics for the dashboard and for Claude to reason over. */
export function quizResults(quiz) {
  const attempts = getDb().attempts.filter((a) => a.quizId === quiz.id).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  const n = attempts.length;
  const avg = n ? Math.round(attempts.reduce((s, a) => s + a.percent, 0) / n) : null;
  const passed = attempts.filter((a) => a.percent >= quiz.passPercent).length;
  const durations = attempts.map((a) => a.durationSec).sort((a, b) => a - b);
  const medianSec = n ? durations[Math.floor(n / 2)] : null;

  const questions = quiz.questions.map((q, i) => {
    const rs = attempts.map((a) => a.results.find((r) => r.questionId === q.id)).filter(Boolean);
    const right = rs.filter((r) => r.correct).length;
    const wrongCounts = {};
    for (const r of rs) {
      if (!r.correct) {
        const label = describeAnswer(q, r.answer);
        wrongCounts[label] = (wrongCounts[label] || 0) + 1;
      }
    }
    const commonWrong = Object.entries(wrongCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([answer, count]) => ({ answer, count }));
    return {
      number: i + 1,
      id: q.id,
      prompt: q.prompt,
      type: q.type,
      correctAnswer: describeCorrect(q),
      answered: rs.length,
      percentCorrect: rs.length ? Math.round((right / rs.length) * 100) : null,
      commonWrongAnswers: commonWrong,
    };
  });

  return {
    attempts: n,
    averagePercent: avg,
    passRate: n ? Math.round((passed / n) * 100) : null,
    medianDurationSec: medianSec,
    questions,
    recent: attempts.slice(0, 200).map((a) => ({
      id: a.id, name: a.name, score: a.score, maxScore: a.maxScore, percent: a.percent,
      durationSec: a.durationSec, submittedAt: a.submittedAt,
      passed: a.percent >= quiz.passPercent,
      results: a.results.map((r) => r.correct),
    })),
  };
}

export function quizSummary(quiz) {
  const attempts = getDb().attempts.filter((a) => a.quizId === quiz.id);
  const avg = attempts.length ? Math.round(attempts.reduce((s, a) => s + a.percent, 0) / attempts.length) : null;
  return {
    id: quiz.id, slug: quiz.slug, title: quiz.title, emoji: quiz.emoji, color: quiz.color,
    subject: quiz.subject, audience: quiz.audience, status: quiz.status, source: quiz.source,
    questionCount: quiz.questions.length, attempts: attempts.length, averagePercent: avg,
    createdAt: quiz.createdAt, updatedAt: quiz.updatedAt, updatedBy: quiz.updatedBy,
  };
}
