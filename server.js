// Chalk: Claude writes the quiz, Chalk runs the classroom.
// This server contains NO AI and NO AI keys. It stores, serves, grades and measures.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { load, getDb, flush, mode, storageMiddleware } from './src/store.js';
import { seed, DEMO_EMAIL, DEMO_PASSWORD } from './src/seed.js';
import { createUser, login, startSession, endSession, requireUser, userByMcpKey, rotateMcpKey, publicUser, currentUser } from './src/auth.js';
import { createQuiz, findQuiz, updateQuiz, deleteQuiz, publicQuiz, gradeAttempt, quizResults, quizSummary, describeCorrect } from './src/quiz.js';
import { buildMcpServer } from './src/mcp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

load();
if (mode === 'file') seed();

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// In redis mode (Vercel) data is loaded per request; make sure the demo classroom exists.
const DATA_ROUTES = /^\/(api|mcp)(\/|$)/;
app.use((req, res, next) => (DATA_ROUTES.test(req.path) ? storageMiddleware(req, res, next) : next()));
app.use((req, res, next) => { if (mode === 'redis' && DATA_ROUTES.test(req.path)) seed(); next(); });

const baseUrl = (req) => process.env.PUBLIC_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
const wrap = (fn) => (req, res) => {
  try { fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); }
};

// ---------- MCP endpoint (what Claude connects to) ----------
async function handleMcp(req, res) {
  const key = req.params.key || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = userByMcpKey(key);
  if (!user) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unknown Chalk connector key. Copy your link from the Connect page.' }, id: null });
  const server = buildMcpServer(user, baseUrl(req));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('MCP error', e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
}
const mcpNotAllowed = (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
app.post('/mcp/:key', handleMcp);
app.post('/mcp', handleMcp);
app.get(['/mcp', '/mcp/:key'], mcpNotAllowed);
app.delete(['/mcp', '/mcp/:key'], mcpNotAllowed);

// ---------- Auth ----------
app.post('/api/auth/signup', wrap((req, res) => {
  const user = createUser(req.body || {});
  startSession(res, user);
  res.json({ user: publicUser(user) });
}));
app.post('/api/auth/login', wrap((req, res) => {
  const user = login(req.body?.email, req.body?.password);
  startSession(res, user);
  res.json({ user: publicUser(user) });
}));
app.post('/api/auth/demo', wrap((req, res) => {
  const user = login(DEMO_EMAIL, DEMO_PASSWORD);
  startSession(res, user);
  res.json({ user: publicUser(user) });
}));
app.post('/api/auth/logout', (req, res) => { endSession(req, res); res.json({ ok: true }); });
app.get('/api/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not logged in' });
  res.json({ user: publicUser(user), mcpUrl: `${baseUrl(req)}/mcp/${user.mcpKey}` });
});
app.post('/api/me/rotate-key', requireUser, (req, res) => {
  const key = rotateMcpKey(req.user);
  res.json({ mcpUrl: `${baseUrl(req)}/mcp/${key}` });
});

// ---------- Teacher dashboard API ----------
app.get('/api/quizzes', requireUser, (req, res) => {
  const quizzes = getDb().quizzes.filter((q) => q.ownerId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(quizSummary);
  res.json({ quizzes });
});
app.post('/api/quizzes', requireUser, wrap((req, res) => {
  const quiz = createQuiz(req.user.id, {
    title: req.body?.title || 'Untitled quiz',
    questions: [{ type: 'multiple_choice', prompt: 'Your first question', options: ['Option A', 'Option B'], correct_option_index: 0 }],
  }, 'you');
  res.json({ quiz });
}));
app.get('/api/quizzes/:id', requireUser, (req, res) => {
  const quiz = findQuiz(req.user.id, req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
  const activity = getDb().activity.filter((a) => a.quizId === quiz.id).slice(-30).reverse();
  res.json({ quiz, activity, shareUrl: `${baseUrl(req)}/q/${quiz.slug}` });
});
app.put('/api/quizzes/:id', requireUser, wrap((req, res) => {
  const quiz = findQuiz(req.user.id, req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
  updateQuiz(quiz, req.body || {}, 'you');
  res.json({ quiz });
}));
app.delete('/api/quizzes/:id', requireUser, (req, res) => {
  const quiz = findQuiz(req.user.id, req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
  deleteQuiz(quiz);
  res.json({ ok: true });
});
app.get('/api/quizzes/:id/results', requireUser, (req, res) => {
  const quiz = findQuiz(req.user.id, req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
  res.json({ quiz: quizSummary(quiz), passPercent: quiz.passPercent, results: quizResults(quiz), shareUrl: `${baseUrl(req)}/q/${quiz.slug}` });
});
app.get('/api/activity', requireUser, (req, res) => {
  const since = String(req.query.since || '');
  const items = getDb().activity.filter((a) => a.ownerId === req.user.id && (!since || a.at > since)).slice(-50).reverse();
  res.json({ activity: items });
});

// ---------- Public (students) ----------
app.get('/api/public/quiz/:slug', (req, res) => {
  const quiz = getDb().quizzes.find((q) => q.slug === req.params.slug);
  if (!quiz) return res.status(404).json({ error: 'This quiz does not exist.' });
  const viewer = currentUser(req);
  const isOwner = viewer && viewer.id === quiz.ownerId;
  if (quiz.status !== 'live' && !isOwner) return res.status(403).json({ error: 'This quiz is not open yet. Ask your teacher to publish it.' });
  res.json({ quiz: publicQuiz(quiz), preview: quiz.status !== 'live' });
});
app.post('/api/public/quiz/:slug/attempt', wrap((req, res) => {
  const quiz = getDb().quizzes.find((q) => q.slug === req.params.slug);
  if (!quiz) return res.status(404).json({ error: 'This quiz does not exist.' });
  const viewer = currentUser(req);
  const isOwner = viewer && viewer.id === quiz.ownerId;
  if (quiz.status !== 'live' && !isOwner) return res.status(403).json({ error: 'This quiz is closed.' });
  const attempt = gradeAttempt(quiz, req.body || {});
  res.json({
    score: attempt.score,
    maxScore: attempt.maxScore,
    percent: attempt.percent,
    passed: attempt.percent >= quiz.passPercent,
    passPercent: quiz.passPercent,
    review: quiz.questions.map((q, i) => ({
      id: q.id,
      correct: attempt.results[i].correct,
      correctAnswer: describeCorrect(q),
      correctIndex: q.type === 'multiple_choice' ? q.correct : q.type === 'true_false' ? (q.correct ? 0 : 1) : null,
      explanation: q.explanation,
    })),
  });
}));

app.get('/healthz', (req, res) => res.json({ ok: true, storage: mode, ai_inside: false }));

// ---------- Pages ----------
// On Vercel, public/** is served by the CDN; these routes cover the page URLs everywhere else.
const pub = path.join(__dirname, 'public');
const page = (file) => {
  const html = fs.readFileSync(path.join(__dirname, 'public', file), 'utf8');
  return (req, res) => res.type('html').send(html);
};
app.get('/app', page('app.html'));
app.get('/q/:slug', page('take.html'));
app.use(express.static(pub, { extensions: ['html'] }));

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`Chalk running on http://localhost:${PORT}  (storage: ${mode}, MCP: /mcp/<key>)`));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { flush(); } catch {} process.exit(0); });
}

export default app;
