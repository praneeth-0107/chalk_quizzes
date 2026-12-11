// Chalk teacher dashboard: a tiny hash-routed SPA, no framework.
const root = document.getElementById('root');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || res.statusText); e.status = res.status; throw e; }
  return data;
}

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.innerHTML = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = 0; setTimeout(() => t.remove(), 300); }, 3800);
}

function ago(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
const actorIcon = (a) => (a === 'claude' ? '✨' : a === 'you' ? '✏️' : '📌');
const actorName = (a) => (a === 'claude' ? 'Claude' : a === 'you' ? 'You' : 'Chalk');
const fmtDur = (s) => (s == null ? '–' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);

async function copy(text, label = 'Copied') {
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast('📋 ' + label);
}

// ---------- state ----------
const state = { me: null, mcpUrl: '', lastActivity: new Date().toISOString(), view: null };

// ---------- shell ----------
function shell(active, inner) {
  const initial = (state.me?.name || '?')[0].toUpperCase();
  root.innerHTML = `
    <div class="topbar"><div class="in">
      <a class="logo" href="#/"><span class="logo-mark">C</span>Chalk</a>
      <nav>
        <a href="#/" class="${active === 'quizzes' ? 'on' : ''}">Quizzes</a>
        <a href="#/connect" class="${active === 'connect' ? 'on' : ''}">🔌 Connect Claude</a>
      </nav>
      <span class="live-dot" title="This page updates live when Claude makes changes">Listening for Claude</span>
      <div class="user"><span class="avatar">${esc(initial)}</span><span>${esc(state.me?.name)}</span>
        <button class="btn ghost sm" id="logout">Log out</button></div>
    </div></div>
    <main>${inner}</main>`;
  $('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/'; };
}

// ---------- auth ----------
function authView(mode) {
  const signup = mode === 'signup';
  root.innerHTML = `
    <div class="auth">
      <div class="board side">
        <a class="logo" href="/" style="color:var(--chalk)"><span class="logo-mark" style="background:var(--chalk);color:var(--board)">C</span>Chalk</a>
        <div>
          <h2>Claude writes it.<br/>Chalk runs it.<br/>You teach.</h2>
          <p style="opacity:.8;max-width:26em">Connect your own Claude and turn one sentence into a live, auto-graded quiz your whole class can take from a link.</p>
        </div>
        <span style="opacity:.6;font-size:.85rem">No AI inside · No AI fees · Your Claude does the thinking</span>
      </div>
      <div class="form">
        <form id="f">
          <div><h1>${signup ? 'Create your classroom' : 'Welcome back'}</h1>
          <span class="muted">${signup ? 'Free forever for your first 3 quizzes.' : 'Log in to see your quizzes and results.'}</span></div>
          ${signup ? '<label class="field"><span>Your name</span><input class="input" name="name" placeholder="Ms. Rivera" autocomplete="name"></label>' : ''}
          <label class="field"><span>Email</span><input class="input" name="email" type="email" required autocomplete="email"></label>
          <label class="field"><span>Password</span><input class="input" name="password" type="password" required minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
          <div class="err" id="err"></div>
          <button class="btn" type="submit">${signup ? 'Create account →' : 'Log in →'}</button>
          <div class="divider">or</div>
          <button class="btn ghost" type="button" id="demo">👀 Explore the demo classroom</button>
          <span class="muted" style="text-align:center;font-size:.9rem">${signup ? 'Already have an account? <a href="#/login">Log in</a>' : 'New here? <a href="#/signup">Create an account</a>'}</span>
        </form>
      </div>
    </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      await api(signup ? '/api/auth/signup' : '/api/auth/login', { method: 'POST', body });
      await boot(signup ? '#/connect' : '#/');
    } catch (err) { $('#err').textContent = err.message; }
  };
  $('#demo').onclick = async () => { await api('/api/auth/demo', { method: 'POST' }); await boot('#/'); };
}

// ---------- quiz list ----------
let knownQuizIds = null;
async function listView() {
  state.view = 'list';
  const [{ quizzes }, { activity }] = await Promise.all([api('/api/quizzes'), api('/api/activity')]);
  const fresh = knownQuizIds ? quizzes.filter((q) => !knownQuizIds.has(q.id)).map((q) => q.id) : [];
  knownQuizIds = new Set(quizzes.map((q) => q.id));
  const firstName = esc(state.me.name || 'there');

  shell('quizzes', `
    <div class="page-head">
      <div><h1>Your quizzes</h1><span class="muted">Hi ${firstName}! Ask Claude for a quiz and it will pop up here.</span></div>
      <div style="display:flex;gap:10px"><button class="btn ghost" id="blank">+ Blank quiz</button><a class="btn coral" href="#/connect">✨ Make one with Claude</a></div>
    </div>
    <div class="grid">
      ${quizzes.length ? quizzes.map((q) => `
        <a class="qcard ${fresh.includes(q.id) ? 'fresh' : ''}" href="#/quiz/${q.id}">
          <span class="stripe" style="background:${esc(q.color)}"></span>
          <div class="top"><span class="emoji">${esc(q.emoji)}</span>
            <span style="display:flex;gap:6px">${q.source === 'claude' ? '<span class="pill claude">✨ by Claude</span>' : ''}<span class="pill ${q.status}">${q.status === 'live' ? 'Live' : 'Draft'}</span></span></div>
          <div><h3>${esc(q.title)}</h3><span class="muted" style="font-size:.88rem">${esc([q.subject, q.audience].filter(Boolean).join(' · ') || 'Quiz')}</span></div>
          <div class="meta"><span><b>${q.questionCount}</b> questions</span><span><b>${q.attempts}</b> attempts</span><span>${q.averagePercent == null ? 'No scores yet' : `avg <b>${q.averagePercent}%</b>`}</span></div>
        </a>`).join('') : ''}
      ${!quizzes.length ? `
        <div class="board waiting">
          <h2>Waiting for Claude<span class="dots"><span>.</span><span>.</span><span>.</span></span></h2>
          <p>Connect Chalk to Claude, then ask: <em>“Make a 10-question quiz on fractions for Grade 4 in Chalk.”</em> It will appear right here, live.</p>
          <a class="btn yellow" href="#/connect">Get my connector link →</a>
        </div>` : ''}
    </div>
    ${activity.length ? `<div class="feed"><h3>Recent activity</h3><ul>
      ${activity.slice(0, 8).map((a) => `<li><span>${actorIcon(a.actor)}</span><span><b>${actorName(a.actor)}</b> ${esc(a.message)}</span><time>${ago(a.at)}</time></li>`).join('')}
    </ul></div>` : ''}`);

  $('#blank').onclick = async () => { const { quiz } = await api('/api/quizzes', { method: 'POST', body: {} }); location.hash = `#/quiz/${quiz.id}`; };
}

// ---------- editor ----------
let ed = null; // { quiz, dirty, timer, saving }
const blankQuestion = () => ({ id: 'q_' + Math.random().toString(36).slice(2, 10), type: 'multiple_choice', prompt: '', options: ['', ''], correct: 0, explanation: '', points: 1 });

async function editorView(id) {
  state.view = 'editor:' + id;
  let data;
  try { data = await api(`/api/quizzes/${id}`); } catch { location.hash = '#/'; return; }
  ed = { quiz: data.quiz, shareUrl: data.shareUrl, activity: data.activity, dirty: false, timer: null };
  renderEditor();
}

function renderEditor(flashIds = []) {
  const q = ed.quiz;
  shell('quizzes', `
    <a class="crumb" href="#/">← All quizzes</a>
    <div class="editor">
      <div class="sheet">
        <div class="title-row">
          <input class="emoji-input" data-f="emoji" value="${esc(q.emoji)}" maxlength="4" aria-label="Emoji">
          <input class="title-input" data-f="title" value="${esc(q.title)}" placeholder="Quiz title" aria-label="Title">
        </div>
        <textarea class="desc-input" data-f="description" rows="2" placeholder="A short intro students see before they start…">${esc(q.description)}</textarea>
        <div class="row3">
          <label class="field"><span>Subject</span><input class="input" data-f="subject" value="${esc(q.subject)}" placeholder="Science"></label>
          <label class="field"><span>Audience</span><input class="input" data-f="audience" value="${esc(q.audience)}" placeholder="Grade 6"></label>
          <label class="field"><span>Time limit (min)</span><input class="input" data-f="timeLimitMin" type="number" min="0" max="240" value="${q.timeLimitMin || ''}" placeholder="None"></label>
          <label class="field"><span>Pass mark %</span><input class="input" data-f="passPercent" type="number" min="0" max="100" value="${q.passPercent}"></label>
        </div>
        <div class="questions" id="qs">${q.questions.map((qq, i) => questionHtml(qq, i, flashIds.includes(qq.id))).join('')}</div>
        <button class="add-q" id="addq">+ Add a question</button>
      </div>

      <aside class="side-panel">
        <div class="panel">
          <h4>Status</h4>
          <div class="status-toggle">
            <button class="draft ${q.status === 'draft' ? 'on' : ''}" data-status="draft">Draft</button>
            <button class="live ${q.status === 'live' ? 'on' : ''}" data-status="live">● Live</button>
          </div>
          <div class="share"><input class="input" readonly value="${esc(ed.shareUrl)}"><button class="btn sm" id="copyShare">Copy</button></div>
          <div style="display:flex;gap:8px;margin-top:10px">
            <a class="btn ghost sm" style="flex:1" href="${esc(ed.shareUrl)}" target="_blank">${q.status === 'live' ? 'Open as student ↗' : 'Preview ↗'}</a>
            <a class="btn ghost sm" style="flex:1" href="#/quiz/${q.id}/results">📊 Results</a>
          </div>
          <p class="muted" style="font-size:.8rem;margin:10px 0 0">${q.status === 'live' ? 'Students can take this quiz now.' : 'Only you can open the link until you publish.'}</p>
        </div>
        <div class="panel">
          <h4>Saving</h4>
          <div class="savestate" id="save">✓ All changes saved</div>
        </div>
        <div class="panel">
          <h4>History</h4>
          <ul class="timeline">${ed.activity.map((a) => `<li><span>${actorIcon(a.actor)}</span><div><span class="who">${actorName(a.actor)}</span> ${esc(a.message)}<time>${ago(a.at)}</time></div></li>`).join('') || '<li class="muted">No history yet</li>'}</ul>
        </div>
        <button class="btn danger" id="del">Delete quiz</button>
      </aside>
    </div>`);
  bindEditor();
}

function questionHtml(q, i, flash) {
  let body = '';
  if (q.type === 'multiple_choice') {
    body = `<div class="opts">${q.options.map((o, oi) => `
      <div class="opt ${q.correct === oi ? 'right' : ''}">
        <input type="radio" name="c_${q.id}" data-act="correct" data-oi="${oi}" ${q.correct === oi ? 'checked' : ''} title="Mark as correct answer">
        <input type="text" data-act="opt" data-oi="${oi}" value="${esc(o)}" placeholder="Option ${String.fromCharCode(65 + oi)}">
        ${q.correct === oi ? '<span class="tag">Correct</span>' : ''}
        ${q.options.length > 2 ? `<button class="icon-btn" data-act="delopt" data-oi="${oi}" title="Remove option">✕</button>` : ''}
      </div>`).join('')}</div>
      ${q.options.length < 8 ? '<button class="add-opt" data-act="addopt">+ Add option</button>' : ''}`;
  } else if (q.type === 'true_false') {
    body = `<div class="tf"><button data-act="tf" data-v="true" class="${q.correct === true ? 'right' : ''}">${q.correct === true ? '✓ ' : ''}True</button>
      <button data-act="tf" data-v="false" class="${q.correct === false ? 'right' : ''}">${q.correct === false ? '✓ ' : ''}False</button></div>`;
  } else {
    body = `<div class="chips">${q.correct.map((a, ai) => `<span class="chip">${esc(a)}<button data-act="delchip" data-ai="${ai}" title="Remove">✕</button></span>`).join('')}
      <input data-act="chip" placeholder="${q.correct.length ? 'Add another accepted answer + Enter' : 'Type an accepted answer + Enter'}"></div>
      <div class="muted" style="font-size:.78rem;margin-top:-4px;margin-bottom:8px">Matching ignores capitals, spaces and punctuation.</div>`;
  }
  return `
    <div class="q ${flash ? 'flash' : ''}" data-qi="${i}">
      <div class="q-head">
        <span class="q-num">${i + 1}</span>
        <select class="input" data-act="type">
          <option value="multiple_choice" ${q.type === 'multiple_choice' ? 'selected' : ''}>Multiple choice</option>
          <option value="true_false" ${q.type === 'true_false' ? 'selected' : ''}>True / False</option>
          <option value="short_answer" ${q.type === 'short_answer' ? 'selected' : ''}>Short answer</option>
        </select>
        <input class="input pts" type="number" min="1" max="100" data-act="points" value="${q.points}" title="Points">
        <span class="muted" style="font-size:.8rem">pts</span>
        <span class="grow"></span>
      </div>
      <div class="q-tools">
        <button class="icon-btn" data-act="up" title="Move up">↑</button>
        <button class="icon-btn" data-act="down" title="Move down">↓</button>
        <button class="icon-btn" data-act="dup" title="Duplicate">⧉</button>
        <button class="icon-btn" data-act="delq" title="Delete question">🗑</button>
      </div>
      <textarea class="q-prompt" data-act="prompt" rows="1" placeholder="Type the question…">${esc(q.prompt)}</textarea>
      ${body}
      <div class="expl"><span>💡</span><textarea data-act="expl" rows="1" placeholder="Explanation shown after submitting (why is this the answer?)">${esc(q.explanation)}</textarea></div>
    </div>`;
}

function autoGrow(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }

function markDirty() {
  ed.dirty = true;
  const s = $('#save'); if (s) { s.className = 'savestate'; s.textContent = '… Saving'; }
  clearTimeout(ed.timer);
  ed.timer = setTimeout(saveQuiz, 650);
}

async function saveQuiz() {
  const q = ed.quiz;
  try {
    const { quiz } = await api(`/api/quizzes/${q.id}`, { method: 'PUT', body: {
      title: q.title, description: q.description, subject: q.subject, audience: q.audience, emoji: q.emoji,
      timeLimitMin: q.timeLimitMin, passPercent: q.passPercent, questions: q.questions,
    } });
    ed.dirty = false;
    ed.quiz.updatedAt = quiz.updatedAt;
    const s = $('#save'); if (s) { s.className = 'savestate'; s.textContent = '✓ All changes saved'; }
  } catch (e) {
    const s = $('#save'); if (s) { s.className = 'savestate err'; s.textContent = '⚠ ' + e.message; }
  }
}

function bindEditor() {
  const q = ed.quiz;
  $$('textarea').forEach(autoGrow);

  $$('[data-f]').forEach((el) => el.addEventListener('input', () => {
    const f = el.dataset.f;
    q[f] = el.type === 'number' ? Number(el.value) || 0 : el.value;
    if (el.tagName === 'TEXTAREA') autoGrow(el);
    markDirty();
  }));

  $$('[data-status]').forEach((b) => b.onclick = async () => {
    const status = b.dataset.status;
    if (status === q.status) return;
    if (ed.dirty) await saveQuiz();
    await api(`/api/quizzes/${q.id}`, { method: 'PUT', body: { status } });
    toast(status === 'live' ? '🟢 Published! Share the link with your class.' : 'Moved back to draft');
    editorView(q.id);
  });
  $('#copyShare').onclick = () => copy(ed.shareUrl, 'Share link copied');
  $('#del').onclick = async () => {
    if (!confirm(`Delete “${q.title}” and all its results? This can’t be undone.`)) return;
    await api(`/api/quizzes/${q.id}`, { method: 'DELETE' });
    toast('Quiz deleted'); location.hash = '#/';
  };
  $('#addq').onclick = () => {
    const nq = blankQuestion(); q.questions.push(nq); markDirty(); renderEditor([nq.id]);
    const last = $$('.q').pop(); last?.scrollIntoView({ behavior: 'smooth', block: 'center' }); $('.q-prompt', last)?.focus();
  };

  const qs = $('#qs');
  const qOf = (el) => { const card = el.closest('.q'); return [q.questions[Number(card.dataset.qi)], Number(card.dataset.qi)]; };

  qs.addEventListener('input', (e) => {
    const el = e.target; const act = el.dataset.act; if (!act) return;
    const [qq] = qOf(el);
    if (act === 'prompt') { qq.prompt = el.value; autoGrow(el); }
    else if (act === 'expl') { qq.explanation = el.value; autoGrow(el); }
    else if (act === 'opt') qq.options[Number(el.dataset.oi)] = el.value;
    else if (act === 'points') qq.points = Math.max(1, Number(el.value) || 1);
    else return;
    markDirty();
  });

  qs.addEventListener('change', (e) => {
    const el = e.target; const act = el.dataset.act;
    const [qq] = qOf(el);
    if (act === 'type') {
      const t = el.value;
      if (t === 'multiple_choice') { qq.options = qq.type === 'true_false' ? ['True', 'False'] : ['', '']; qq.correct = 0; }
      if (t === 'true_false') { qq.options = ['True', 'False']; qq.correct = true; }
      if (t === 'short_answer') { qq.correct = qq.type === 'multiple_choice' && qq.options?.[qq.correct] ? [qq.options[qq.correct]] : ['answer']; delete qq.options; }
      qq.type = t; markDirty(); renderEditor([qq.id]);
    } else if (act === 'correct') {
      qq.correct = Number(el.dataset.oi); markDirty(); renderEditor();
    }
  });

  qs.addEventListener('keydown', (e) => {
    const el = e.target;
    if (el.dataset.act === 'chip' && e.key === 'Enter') {
      e.preventDefault();
      const v = el.value.trim(); if (!v) return;
      const [qq, i] = qOf(el); qq.correct.push(v); markDirty(); renderEditor();
      $(`.q[data-qi="${i}"] [data-act="chip"]`)?.focus();
    }
  });

  qs.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act; const [qq, i] = qOf(el); const list = q.questions;
    const done = (flash = []) => { markDirty(); renderEditor(flash); };
    if (act === 'addopt') { qq.options.push(''); done(); $$(`.q[data-qi="${i}"] [data-act="opt"]`).pop()?.focus(); }
    else if (act === 'delopt') { const oi = Number(el.dataset.oi); qq.options.splice(oi, 1); if (qq.correct >= qq.options.length || qq.correct === oi) qq.correct = 0; else if (qq.correct > oi) qq.correct--; done(); }
    else if (act === 'tf') { qq.correct = el.dataset.v === 'true'; done(); }
    else if (act === 'delchip') { if (qq.correct.length === 1) return toast('A short-answer question needs at least one accepted answer'); qq.correct.splice(Number(el.dataset.ai), 1); done(); }
    else if (act === 'up' && i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; done([qq.id]); }
    else if (act === 'down' && i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; done([qq.id]); }
    else if (act === 'dup') { const c = JSON.parse(JSON.stringify(qq)); c.id = blankQuestion().id; list.splice(i + 1, 0, c); done([c.id]); }
    else if (act === 'delq') {
      if (list.length === 1) return toast('A quiz needs at least one question');
      const removed = list.splice(i, 1)[0]; done();
      toast(`Question deleted · <a href="#" id="undo" style="color:var(--yellow)">Undo</a>`);
      setTimeout(() => { const u = $('#undo'); if (u) u.onclick = (ev) => { ev.preventDefault(); list.splice(i, 0, removed); done([removed.id]); }; });
    }
  });
}

// ---------- results ----------
async function resultsView(id) {
  state.view = 'results:' + id;
  let data;
  try { data = await api(`/api/quizzes/${id}/results`); } catch { location.hash = '#/'; return; }
  const { quiz, results: r, passPercent, shareUrl } = data;
  const color = (p) => (p == null ? 'var(--line)' : p >= 80 ? '#3e9d6a' : p >= 50 ? 'var(--yellow)' : 'var(--coral)');
  const askText = `Look at my Chalk results for "${quiz.title}". Which ideas did the class struggle with, and can you add a 5-question follow-up quiz in Chalk that re-teaches them?`;
  const hardest = r.questions.filter((x) => x.percentCorrect != null).sort((a, b) => a.percentCorrect - b.percentCorrect)[0];

  shell('quizzes', `
    <a class="crumb" href="#/quiz/${quiz.id}">← Back to editor</a>
    <div class="page-head">
      <div><h1>${esc(quiz.emoji)} ${esc(quiz.title)}</h1><span class="muted">Results · pass mark ${passPercent}% · <span class="pill ${quiz.status}">${quiz.status === 'live' ? 'Live' : 'Draft'}</span></span></div>
      <div style="display:flex;gap:10px"><button class="btn ghost" id="csv" ${r.attempts ? '' : 'disabled'}>⬇ Export CSV</button><button class="btn" id="copyShare">Copy share link</button></div>
    </div>
    <div class="stats">
      <div class="stat"><b>${r.attempts}</b><span>attempts</span></div>
      <div class="stat"><b>${r.averagePercent ?? '–'}${r.averagePercent != null ? '%' : ''}</b><span>average score</span></div>
      <div class="stat"><b>${r.passRate ?? '–'}${r.passRate != null ? '%' : ''}</b><span>passed (≥ ${passPercent}%)</span></div>
      <div class="stat"><b>${fmtDur(r.medianDurationSec)}</b><span>median time</span></div>
    </div>
    ${r.attempts ? `<div class="board ask"><div><p><small>${hardest ? `Hardest: Q${hardest.number} (${hardest.percentCorrect}% correct). Close the loop, ask your Claude:` : 'Ask your Claude:'}</small>“${esc(askText)}”</p></div><button class="btn yellow" id="copyAsk">Copy prompt</button></div>` : ''}
    <div class="two">
      <div class="panel">
        <h4>Question by question</h4>
        ${r.questions.map((x) => `
          <div class="qbar">
            <div class="lbl"><span><b>${x.number}</b>${esc(x.prompt)}</span><strong>${x.percentCorrect == null ? '–' : x.percentCorrect + '%'}</strong></div>
            <div class="track"><i style="background:${color(x.percentCorrect)}" data-w="${x.percentCorrect || 0}"></i></div>
            ${x.commonWrongAnswers.length ? `<div class="wrong">Common wrong answers: ${x.commonWrongAnswers.map((w) => `<em>${esc(w.answer)}</em> ×${w.count}`).join(' ')} · correct: <b>${esc(x.correctAnswer)}</b></div>` : ''}
          </div>`).join('')}
      </div>
      <div class="panel">
        <h4>Students</h4>
        ${r.recent.length ? `<table class="att"><thead><tr><th>Name</th><th>Score</th><th>Answers</th><th>When</th></tr></thead><tbody>
          ${r.recent.map((a) => `<tr><td><b>${esc(a.name)}</b></td>
            <td><span style="color:${a.passed ? 'var(--green)' : 'var(--red)'};font-weight:700">${a.percent}%</span></td>
            <td><div class="marks">${a.results.map((ok) => `<i class="${ok ? 'y' : ''}"></i>`).join('')}</div></td>
            <td class="muted" style="font-size:.8rem">${ago(a.submittedAt)}</td></tr>`).join('')}
        </tbody></table>` : `<p class="muted">No attempts yet. ${quiz.status === 'live' ? 'Share the link with your class!' : 'Publish the quiz, then share the link.'}</p>`}
      </div>
    </div>`);

  requestAnimationFrame(() => setTimeout(() => $$('.track i').forEach((i) => (i.style.width = i.dataset.w + '%')), 50));
  $('#copyShare').onclick = () => copy(shareUrl, 'Share link copied');
  const ask = $('#copyAsk'); if (ask) ask.onclick = () => copy(askText, 'Prompt copied, paste it into Claude');
  const csv = $('#csv'); if (csv) csv.onclick = () => {
    const head = ['Name', 'Score', 'Max', 'Percent', 'Passed', 'Seconds', 'Submitted', ...r.questions.map((x) => `Q${x.number}`)];
    const rows = r.recent.map((a) => [a.name, a.score, a.maxScore, a.percent, a.passed ? 'yes' : 'no', a.durationSec, a.submittedAt, ...a.results.map((ok) => (ok ? 1 : 0))]);
    const text = [head, ...rows].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    link.download = `${quiz.title.replace(/[^\w]+/g, '-')}-results.csv`; link.click();
  };
}

// ---------- connect ----------
function connectView() {
  state.view = 'connect';
  const url = state.mcpUrl;
  const prompts = [
    'Make a 10-question quiz in Chalk on the causes of World War I for Grade 9. Mix multiple choice, true/false and short answer, and explain every answer.',
    'Here is my lesson on photosynthesis (pasted below). Turn it into a 6-question check-in quiz in Chalk and publish it.',
    'Create an onboarding quiz in Chalk for new support hires about our refund policy: 8 questions, pass mark 80%.',
    'How did my class do on my latest Chalk quiz? Write a follow-up quiz on the questions they got wrong most.',
  ];
  const guides = {
    claude: `<ol class="howto">
      <li>Open <b>claude.ai</b> → <b>Settings</b> → <b>Connectors</b>.</li>
      <li>Click <b>Add custom connector</b>. Name it <b>Chalk</b> and paste your link above as the URL.</li>
      <li>Click <b>Add</b>. In a new chat, open the tools menu (＋ / sliders icon) and make sure <b>Chalk</b> is switched on.</li>
      <li>Ask for a quiz. Keep this tab open and watch it appear. ✨</li></ol>`,
    desktop: `<ol class="howto">
      <li>Open Claude Desktop → <b>Settings</b> → <b>Connectors</b> → <b>Add custom connector</b>.</li>
      <li>Paste your link as the URL and save. (Same account as claude.ai? It’s already there.)</li></ol>`,
    code: `<p>Run this in your terminal:</p><pre class="code">claude mcp add --transport http chalk ${esc(url)}</pre>`,
    other: `<p>Any MCP client that supports <b>Streamable HTTP</b> can connect. Point it at your link above. No OAuth needed: the secret key in the link identifies your classroom.</p>
      <pre class="code">{ "mcpServers": { "chalk": { "type": "http", "url": "${esc(url)}" } } }</pre>`,
  };
  shell('connect', `
    <div class="page-head"><div><h1>Connect Chalk to Claude</h1><span class="muted">One link. Two minutes. Then Claude can create, edit and analyse quizzes in your classroom.</span></div></div>
    <div class="connect">
      <div class="panel" style="padding:24px">
        <h4>Your private connector link</h4>
        <div class="urlbox"><input class="input" id="url" readonly value="${esc(url)}"><button class="btn" id="copyUrl">Copy</button></div>
        <span class="muted" style="font-size:.82rem">🔒 Treat it like a password: anyone with this link can add quizzes to your account. <a href="#" id="rotate">Generate a new link</a></span>
        <div class="tabs">
          <button data-g="claude" class="on">claude.ai</button><button data-g="desktop">Claude Desktop</button><button data-g="code">Claude Code</button><button data-g="other">Other MCP clients</button>
        </div>
        <div id="guide">${guides.claude}</div>
      </div>
      <div class="panel" style="padding:24px">
        <h4>Things to try in Claude</h4>
        <div class="prompts">${prompts.map((p, i) => `<div class="prompt-card" data-p="${i}"><span>“${esc(p)}”</span><span style="flex:none" class="muted">📋</span></div>`).join('')}</div>
        <h4 style="margin-top:22px">What Claude can do in Chalk</h4>
        <ul style="margin:0;padding-left:1.1em;color:var(--ink-2);font-size:.92rem;display:grid;gap:4px">
          <li><b>create_quiz</b>: write a new quiz into your dashboard</li>
          <li><b>update_quiz / add_questions</b>: revise questions</li>
          <li><b>set_quiz_status</b>: publish or close a quiz</li>
          <li><b>list_quizzes / get_quiz</b>: see what’s there, including your edits</li>
          <li><b>get_quiz_results</b>: read real student results to plan what’s next</li>
        </ul>
      </div>
    </div>`);
  $('#copyUrl').onclick = () => copy(url, 'Connector link copied');
  $$('[data-g]').forEach((b) => b.onclick = () => { $$('[data-g]').forEach((x) => x.classList.toggle('on', x === b)); $('#guide').innerHTML = guides[b.dataset.g]; });
  $$('[data-p]').forEach((c) => c.onclick = () => copy(prompts[Number(c.dataset.p)], 'Prompt copied, paste it into Claude'));
  $('#rotate').onclick = async (e) => {
    e.preventDefault();
    if (!confirm('Generate a new link? The old one stops working, so you will need to update it in Claude.')) return;
    const { mcpUrl } = await api('/api/me/rotate-key', { method: 'POST' });
    state.mcpUrl = mcpUrl; connectView(); toast('New link ready. Update it in Claude.');
  };
}

// ---------- live updates: Claude's changes appear without refreshing ----------
async function poll() {
  if (!state.me || document.hidden) return;
  try {
    const { activity } = await api('/api/activity?since=' + encodeURIComponent(state.lastActivity));
    if (!activity.length) return;
    state.lastActivity = activity[0].at;
    const fromClaude = activity.filter((a) => a.actor === 'claude');
    for (const a of fromClaude.slice(0, 3)) toast(`✨ <b>Claude</b> ${esc(a.message)}`, 'claude');
    if (!fromClaude.length) return;
    if (state.view === 'list') listView();
    else if (state.view?.startsWith('editor:')) {
      const id = state.view.slice(7);
      if (fromClaude.some((a) => a.quizId === id) && !ed?.dirty) {
        const before = new Map(ed.quiz.questions.map((x) => [x.id, JSON.stringify(x)]));
        const data = await api(`/api/quizzes/${id}`);
        ed = { ...ed, quiz: data.quiz, activity: data.activity, dirty: false };
        renderEditor(data.quiz.questions.filter((x) => before.get(x.id) !== JSON.stringify(x)).map((x) => x.id));
      }
    } else if (state.view?.startsWith('results:')) resultsView(state.view.slice(8));
  } catch (e) { if (e.status === 401) location.hash = '#/login'; }
}
setInterval(poll, 2500);

// ---------- router ----------
async function route() {
  const h = location.hash || '#/';
  if (ed?.dirty) { clearTimeout(ed.timer); await saveQuiz(); }
  if (!state.me && !['#/login', '#/signup'].includes(h)) return authView('login');
  if (h === '#/login' || h === '#/signup') return state.me ? (location.hash = '#/') : authView(h.slice(2));
  let m;
  if ((m = h.match(/^#\/quiz\/([\w-]+)\/results$/))) return resultsView(m[1]);
  if ((m = h.match(/^#\/quiz\/([\w-]+)$/))) return editorView(m[1]);
  if (h === '#/connect') return connectView();
  return listView();
}

async function boot(next) {
  try { const me = await api('/api/me'); state.me = me.user; state.mcpUrl = me.mcpUrl; } catch { state.me = null; }
  if (next && location.hash !== next) location.hash = next; else route();
}
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => { if (ed?.dirty) { saveQuiz(); e.preventDefault(); } });
boot();
