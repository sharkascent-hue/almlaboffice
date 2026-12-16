/* Sign-in for ALM Lab HQ: one owner, one password, a signed 30-day cookie. */
import crypto from 'node:crypto';
import { readDoc, writeDoc, updateDoc } from './store.js';

const COOKIE = 'hq_s';
const DAYS = 30;
const MAX_FAILS = 6;
const LOCK_MS = 15 * 60 * 1000;

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');
const sign = (secret, payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

export async function loadAuth() { const d = await readDoc('auth'); return d ? d.data : null; }

/** True when the owner may (re)create the password: none yet, or the setup code on the server was changed since. */
export function setupOpen(auth) {
  const code = process.env.HQ_SETUP_CODE || '';
  if (!code) return false;
  return !auth || auth.codeHash !== sha(code);
}

export async function doSetup(code, password) {
  const want = process.env.HQ_SETUP_CODE || '';
  if (!want) return { error: 'Setup is switched off on the server.' };
  const auth = await loadAuth();
  if (!setupOpen(auth)) return { error: 'A password is already set. Sign in instead.' };
  const given = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!safeEq(given, want.toUpperCase())) return { error: 'That setup code is not right.' };
  if (String(password || '').length < 8) return { error: 'Use at least 8 characters.' };
  const salt = crypto.randomBytes(16).toString('hex');
  const next = { salt, hash: hashPw(password, salt), secret: crypto.randomBytes(32).toString('hex'), codeHash: sha(want), fails: 0, lockUntil: 0, createdAt: new Date().toISOString() };
  await writeDoc('auth', next);
  return { auth: next };
}

export async function doLogin(password) {
  const cur = await loadAuth();
  if (!cur) return { error: 'No password has been set up yet.' };
  if (cur.lockUntil && Date.now() < cur.lockUntil) return { error: 'Too many wrong tries. Wait 15 minutes and try again.' };
  const ok = safeEq(hashPw(password || '', cur.salt), cur.hash);
  if (!ok) {
    await updateDoc('auth', () => cur, a => { a.fails = (a.fails || 0) + 1; if (a.fails >= MAX_FAILS) { a.lockUntil = Date.now() + LOCK_MS; a.fails = 0; } });
    return { error: 'Wrong password.' };
  }
  if (cur.fails) await updateDoc('auth', () => cur, a => { a.fails = 0; a.lockUntil = 0; });
  return { auth: cur };
}

export function sessionCookie(auth, secure) {
  const exp = String(Date.now() + DAYS * 86400000);
  const val = exp + '.' + sign(auth.secret, exp);
  return `${COOKIE}=${val}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}
export function clearCookie(secure) { return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`; }

export function isSignedIn(req, auth) {
  if (!auth) return false;
  const m = /(?:^|;\s*)hq_s=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return safeEq(sig, sign(auth.secret, exp));
}

export function ingestAllowed(req) {
  const want = process.env.HQ_INGEST_TOKEN || '';
  const got = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  return !!(want && got && safeEq(got[1].trim(), want));
}
