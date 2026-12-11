// Accounts, sessions and per-workspace MCP keys.
import crypto from 'node:crypto';
import { getDb, id, token, save } from './store.js';

const COOKIE = 'chalk_session';
const SESSION_DAYS = 30;

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(user, password) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.hash, 'hex'));
}

export function createUser({ email, password, name }) {
  const db = getDb();
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Please enter a valid email');
  if (String(password || '').length < 6) throw new Error('Password must be at least 6 characters');
  if (db.users.some((u) => u.email === email)) throw new Error('An account with that email already exists');
  const { salt, hash } = hashPassword(password);
  const user = {
    id: id('u_'),
    email,
    name: String(name || '').trim().slice(0, 60) || email.split('@')[0],
    salt,
    hash,
    mcpKey: 'ck_' + token(18),
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  save();
  return user;
}

export function login(email, password) {
  const user = getDb().users.find((u) => u.email === String(email || '').trim().toLowerCase());
  if (!user || !verifyPassword(user, password)) throw new Error('Wrong email or password');
  return user;
}

export function startSession(res, user) {
  const db = getDb();
  const sid = token(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  db.sessions.push({ sid, userId: user.id, expires: expires.toISOString() });
  db.sessions = db.sessions.filter((s) => new Date(s.expires) > new Date());
  save();
  res.cookie(COOKIE, sid, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires });
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function endSession(req, res) {
  const sid = readCookie(req, COOKIE);
  const db = getDb();
  db.sessions = db.sessions.filter((s) => s.sid !== sid);
  save();
  res.clearCookie(COOKIE);
}

export function currentUser(req) {
  const sid = readCookie(req, COOKIE);
  if (!sid) return null;
  const db = getDb();
  const s = db.sessions.find((x) => x.sid === sid && new Date(x.expires) > new Date());
  return s ? db.users.find((u) => u.id === s.userId) || null : null;
}

export function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please log in' });
  req.user = user;
  next();
}

export function userByMcpKey(key) {
  if (!key) return null;
  return getDb().users.find((u) => u.mcpKey === key) || null;
}

export function rotateMcpKey(user) {
  user.mcpKey = 'ck_' + token(18);
  save();
  return user.mcpKey;
}

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, mcpKey: u.mcpKey });
