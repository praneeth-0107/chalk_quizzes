// Student view: one question at a time, graded by the server, instant feedback.
const board = document.getElementById('board');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = location.pathname.split('/q/')[1];
const KEYS = 'ABCDEFGH';

let quiz, name = '', idx = 0, answers = {}, startedAt, timerId, deadline;

async function load() {
  const res = await fetch(`/api/public/quiz/${encodeURIComponent(slug)}`);
  const data = await res.json();
  if (!res.ok) return message('🔒', data.error || 'Quiz not found');
  quiz = data.quiz;
  document.title = `${quiz.title} · Chalk`;
  if (data.preview) document.getElementById('banner').innerHTML = '<div class="preview-banner">👀 Preview: this quiz is a draft. Students can’t open it until you publish.</div>';
  name = localStorage.getItem('chalk_name') || '';
  intro();
}

function message(icon, text) {
  board.innerHTML = `<div class="msg fade"><div style="font-size:3rem">${icon}</div><div class="chalk-text" style="font-size:2.2rem">${esc(text)}</div></div>`;
}

function intro() {
  const n = quiz.questions.length;
  board.innerHTML = `
    <div class="intro fade">
      <div class="bar"><span>${esc([quiz.subject, quiz.audience].filter(Boolean).join(' · '))}</span><span>${esc(quiz.emoji)}</span></div>
      <h1 class="title">${esc(quiz.title)}</h1>
      ${quiz.description ? `<p>${esc(quiz.description)}</p>` : ''}
      <div class="facts">
        <span>📝 ${n} question${n === 1 ? '' : 's'}</span>
        <span>⏱ ${quiz.timeLimitMin ? `${quiz.timeLimitMin} min limit` : 'No time limit'}</span>
        <span>🎯 Pass at ${quiz.passPercent}%</span>
      </div>
      <form class="name" id="nf">
        <input id="nm" placeholder="Your name" value="${esc(name)}" maxlength="60" required autocomplete="name">
        <button class="btn yellow" type="submit">Start quiz →</button>
      </form>
    </div>`;
  const input = document.getElementById('nm');
  input.focus();
  document.getElementById('nf').onsubmit = (e) => {
    e.preventDefault();
    name = input.value.trim(); if (!name) return;
    localStorage.setItem('chalk_name', name);
    startedAt = new Date().toISOString();
    if (quiz.timeLimitMin) { deadline = Date.now() + quiz.timeLimitMin * 60e3; timerId = setInterval(tick, 500); }
    idx = 0; question();
  };
}

function tick() {
  const el = document.getElementById('timer');
  const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
  if (el) { el.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; el.classList.toggle('low', left <= 30); }
  if (left <= 0) { clearInterval(timerId); submit(true); }
}

function question() {
  const q = quiz.questions[idx];
  const n = quiz.questions.length;
  const a = answers[q.id];
  let body = '';
  if (q.type === 'short_answer') {
    body = `<input class="short" id="short" placeholder="Write your answer…" value="${esc(a ?? '')}" autocomplete="off">`;
  } else {
    const opts = q.type === 'true_false' ? ['True', 'False'] : q.options;
    body = `<div class="choices ${q.type === 'true_false' ? 'tfrow' : ''}">${opts.map((o, i) => {
      const val = q.type === 'true_false' ? i === 0 : i;
      return `<button class="choice ${a === val ? 'sel' : ''}" data-i="${i}"><span class="key">${q.type === 'true_false' ? (i ? 'F' : 'T') : KEYS[i]}</span><span>${esc(o)}</span></button>`;
    }).join('')}</div>`;
  }
  board.innerHTML = `
    <div class="bar"><span>${esc(quiz.emoji)} ${esc(quiz.title)}</span><span style="display:flex;gap:10px;align-items:center">${quiz.timeLimitMin ? '<span class="timer" id="timer"></span>' : ''}<span>${idx + 1} / ${n}</span></span></div>
    <div class="progress"><i style="width:${(idx / n) * 100}%"></i></div>
    <div class="fade" style="display:flex;flex-direction:column;flex:1">
      <div class="qnum">Question ${idx + 1}${q.points > 1 ? ` · ${q.points} pts` : ''}</div>
      <div class="prompt">${esc(q.prompt)}</div>
      ${body}
      <div class="nav">
        <button class="btn ghost" id="back" style="color:var(--chalk);border-color:rgba(244,239,227,.4)" ${idx === 0 ? 'disabled' : ''}>← Back</button>
        <span class="hint">${q.type === 'short_answer' ? 'Press Enter to continue' : q.type === 'true_false' ? 'Keys: T / F, Enter' : `Keys: A–${KEYS[q.options.length - 1]}, Enter`}</span>
        <button class="btn yellow" id="next">${idx === n - 1 ? 'Submit ✓' : 'Next →'}</button>
      </div>
    </div>`;
  if (timerId) tick();
  requestAnimationFrame(() => { const p = board.querySelector('.progress i'); if (p) p.style.width = `${((idx + (answers[q.id] !== undefined ? 1 : 0)) / n) * 100}%`; });

  const pick = (i) => {
    answers[q.id] = q.type === 'true_false' ? i === 0 : i;
    board.querySelectorAll('.choice').forEach((c) => c.classList.toggle('sel', Number(c.dataset.i) === i));
    board.querySelector('.progress i').style.width = `${((idx + 1) / n) * 100}%`;
  };
  board.querySelectorAll('.choice').forEach((c) => c.onclick = () => pick(Number(c.dataset.i)));
  const short = document.getElementById('short');
  if (short) { short.focus(); short.oninput = () => { answers[q.id] = short.value; }; }
  document.getElementById('back').onclick = () => { idx--; question(); };
  document.getElementById('next').onclick = next;

  document.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); return next(); }
    if (q.type === 'short_answer') return;
    const k = e.key.toUpperCase();
    if (q.type === 'true_false' && (k === 'T' || k === 'F')) return pick(k === 'T' ? 0 : 1);
    const i = KEYS.indexOf(k); if (q.type === 'multiple_choice' && i >= 0 && i < q.options.length) return pick(i);
    const d = Number(e.key); if (d >= 1 && d <= (q.options?.length || 2)) pick(d - 1);
  };
}

function next() {
  const q = quiz.questions[idx];
  const unanswered = answers[q.id] === undefined || answers[q.id] === '';
  if (unanswered) {
    const btn = document.getElementById('next');
    btn.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 250 });
    if (!btn.dataset.warned) { btn.dataset.warned = '1'; btn.textContent = idx === quiz.questions.length - 1 ? 'Submit anyway' : 'Skip →'; return; }
  }
  if (idx < quiz.questions.length - 1) { idx++; question(); } else submit(false);
}

async function submit(timeUp) {
  clearInterval(timerId);
  document.onkeydown = null;
  message('✏️', timeUp ? 'Time’s up! Grading…' : 'Grading…');
  const res = await fetch(`/api/public/quiz/${encodeURIComponent(slug)}/attempt`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, answers, startedAt }),
  });
  const r = await res.json();
  if (!res.ok) return message('⚠️', r.error || 'Could not submit');
  result(r);
}

function result(r) {
  const C = 2 * Math.PI * 80;
  const color = r.passed ? '#7cc69b' : r.percent >= 40 ? '#f2c14e' : '#e2643f';
  const verdict = r.percent === 100 ? 'Perfect score! 🌟' : r.passed ? 'Nice work, you passed! 🎉' : 'Good effort, review below 💪';
  board.innerHTML = `
    <div class="result fade">
      <div class="bar"><span>${esc(quiz.emoji)} ${esc(quiz.title)}</span><span>${esc(name)}</span></div>
      <div class="ring">
        <svg width="190" height="190"><circle cx="95" cy="95" r="80" stroke="rgba(244,239,227,.12)" stroke-width="14" fill="none"/>
          <circle id="arc" cx="95" cy="95" r="80" stroke="${color}" stroke-width="14" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" style="transition:stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)"/></svg>
        <div class="pct" id="pct">0%</div>
      </div>
      <div class="verdict">${verdict}</div>
      <div style="color:rgba(244,239,227,.75)">${r.score} of ${r.maxScore} points · pass mark ${r.passPercent}%</div>
      <div class="review">${quiz.questions.map((q, i) => {
        const rv = r.review[i];
        const given = answers[q.id];
        const givenText = given === undefined || given === '' ? 'No answer' : q.type === 'multiple_choice' ? q.options[given] : q.type === 'true_false' ? (given ? 'True' : 'False') : given;
        return `<div class="rv ${rv.correct ? 'ok' : ''}">
          <div class="p">${rv.correct ? '✓' : '✗'} ${i + 1}. ${esc(q.prompt)}</div>
          <div class="a">${rv.correct ? `Your answer: <b>${esc(givenText)}</b>` : `Your answer: <s>${esc(givenText)}</s> · Correct: <b>${esc(rv.correctAnswer)}</b>`}</div>
          ${rv.explanation ? `<div class="e">💡 ${esc(rv.explanation)}</div>` : ''}
        </div>`;
      }).join('')}</div>
      <div style="margin-top:26px"><button class="btn ghost" style="color:var(--chalk);border-color:rgba(244,239,227,.4)" id="again">Try again</button></div>
    </div>`;
  requestAnimationFrame(() => setTimeout(() => {
    document.getElementById('arc').style.strokeDashoffset = C * (1 - r.percent / 100);
    const pct = document.getElementById('pct'); const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 1200); pct.textContent = Math.round(r.percent * (1 - Math.pow(1 - k, 3))) + '%'; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }, 60));
  document.getElementById('again').onclick = () => { answers = {}; idx = 0; intro(); };
  if (r.passed) confetti();
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.getElementById('confetti'); const ctx = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = ['#f2c14e', '#e2643f', '#7cc69b', '#f4efe3', '#8fb3ff'];
  const parts = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2 + (Math.random() - .5) * 200, y: innerHeight * .35, vx: (Math.random() - .5) * 14, vy: Math.random() * -14 - 4,
    s: Math.random() * 7 + 4, r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: colors[(Math.random() * colors.length) | 0],
  }));
  let frames = 0;
  (function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) { p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
    if (++frames < 220) requestAnimationFrame(draw); else ctx.clearRect(0, 0, cv.width, cv.height);
  })();
}

load();
