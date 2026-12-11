// Storage. No AI, no external AI services: just durable data.
//
// Two modes, same in-memory shape ({ users, sessions, quizzes, attempts, activity }):
//  - file:  a local JSON file (npm start, Render, Docker). Loaded once, saved with a debounce.
//  - redis: Upstash Redis over its REST API (Vercel). Serverless functions have no lasting disk,
//           so each request loads the data, runs, and writes back only the records it changed
//           (one Redis hash per collection, one field per record) before the response is sent.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PREFIX = process.env.REDIS_PREFIX || 'chalk:';
export const mode = REDIS_URL && REDIS_TOKEN ? 'redis' : 'file';

// On Vercel without Redis only /tmp is writable (and it is wiped often): fine for a smoke test, not for real use.
const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/chalk' : path.join(process.cwd(), 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');

// collection -> the field that identifies a record
const COLLECTIONS = { users: 'id', sessions: 'sid', quizzes: 'id', attempts: 'id', activity: 'id' };
const ORDER = { users: 'createdAt', quizzes: 'createdAt', attempts: 'submittedAt', activity: 'at', sessions: 'expires' };
const empty = () => ({ users: [], sessions: [], quizzes: [], attempts: [], activity: [] });

let fileDb = empty();
let saveTimer = null;
const requestScope = new AsyncLocalStorage();

/** The data for the current request (redis mode) or the process (file mode). */
export const getDb = () => requestScope.getStore()?.db ?? fileDb;

// ---------- file mode ----------
export function load() {
  if (mode !== 'file') return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      fileDb = { ...empty(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
    } catch (e) {
      console.error('Could not parse db.json, starting fresh (old file kept as .bak)', e);
      fs.copyFileSync(DB_FILE, DB_FILE + '.bak');
      fileDb = empty();
    }
  }
}

export function save() {
  if (mode !== 'file') return; // redis mode writes once at the end of the request
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 150);
}

export function flush() {
  if (mode !== 'file') return;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(fileDb, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

// ---------- redis mode ----------
async function redis(commands) {
  const res = await fetch(`${REDIS_URL.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}: ${await res.text()}`);
  const out = await res.json();
  for (const r of out) if (r.error) throw new Error(`Redis: ${r.error}`);
  return out.map((r) => r.result);
}

async function loadFromRedis() {
  const names = Object.keys(COLLECTIONS);
  const results = await redis(names.map((n) => ['HGETALL', PREFIX + n]));
  const db = empty();
  const snapshot = {};
  names.forEach((name, i) => {
    const flat = results[i] || []; // [field, value, field, value, ...]
    snapshot[name] = new Map();
    for (let j = 0; j < flat.length; j += 2) {
      snapshot[name].set(flat[j], flat[j + 1]);
      db[name].push(JSON.parse(flat[j + 1]));
    }
    const k = ORDER[name];
    db[name].sort((a, b) => String(a[k]).localeCompare(String(b[k])));
  });
  return { db, snapshot };
}

async function persistToRedis({ db, snapshot }) {
  const commands = [];
  for (const [name, key] of Object.entries(COLLECTIONS)) {
    const seen = new Set();
    const changed = [];
    for (const record of db[name]) {
      const field = record[key];
      const json = JSON.stringify(record);
      seen.add(field);
      if (snapshot[name].get(field) !== json) { changed.push(field, json); snapshot[name].set(field, json); }
    }
    if (changed.length) commands.push(['HSET', PREFIX + name, ...changed]);
    const removed = [...snapshot[name].keys()].filter((f) => !seen.has(f));
    if (removed.length) { commands.push(['HDEL', PREFIX + name, ...removed]); removed.forEach((f) => snapshot[name].delete(f)); }
  }
  if (commands.length) await redis(commands);
}

/**
 * Express middleware. In redis mode: load data for this request, run the handlers with it,
 * and save changed records before the response is actually sent.
 */
export function storageMiddleware(req, res, next) {
  if (mode !== 'redis') return next();
  loadFromRedis().then((scope) => {
    const end = res.end.bind(res);
    let ending = false;
    res.end = (...args) => {
      if (ending) return end(...args);
      ending = true;
      persistToRedis(scope)
        .catch((e) => console.error('Saving to Redis failed', e))
        .finally(() => end(...args));
      return res;
    };
    requestScope.run(scope, next);
  }).catch((e) => {
    console.error('Loading from Redis failed', e);
    res.status(503).json({ error: 'Storage is unavailable, please try again.' });
  });
}

// ---------- helpers ----------
export const id = (prefix = '') => prefix + crypto.randomBytes(6).toString('base64url');
export const token = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

export function slugify(text) {
  const base = String(text || 'quiz')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '') || 'quiz';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

export function logActivity(quizId, ownerId, actor, message) {
  const db = getDb();
  // Autosave fires often: fold repeated identical edits by a person into one entry.
  const last = db.activity.at(-1);
  if (actor === 'you' && last && last.quizId === quizId && last.actor === actor && last.message === message
      && Date.now() - new Date(last.at) < 5 * 60e3) {
    last.at = new Date().toISOString();
    return save();
  }
  db.activity.push({ id: id('a_'), quizId, ownerId, actor, message, at: new Date().toISOString() });
  if (db.activity.length > 5000) db.activity.splice(0, db.activity.length - 5000);
  save();
}
