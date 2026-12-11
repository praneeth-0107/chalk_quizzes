// Tiny JSON-file database. No AI, no external services: just durable storage.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const empty = () => ({ users: [], sessions: [], quizzes: [], attempts: [], activity: [] });

let db = empty();
let saveTimer = null;

export function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      db = { ...empty(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
    } catch (e) {
      console.error('Could not parse db.json, starting fresh (old file kept as .bak)', e);
      fs.copyFileSync(DB_FILE, DB_FILE + '.bak');
      db = empty();
    }
  }
  return db;
}

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 150);
}

export function flush() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

export const getDb = () => db;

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
