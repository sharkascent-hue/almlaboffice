/* ALM Lab HQ — the one server endpoint behind the app.
   /api/hq?a=status|setup|login|logout|state|ops|chat|history|clearchat|ingest|lead */
import crypto from 'node:crypto';
import { emptyState, normalise, applyOps, newId, isYmd, ymd, sumAds, addMonths } from '../shared/core.js';
import { AGENT_IDS } from '../shared/agents.js';
import { storageReady, readDoc, writeDoc, updateDoc, deleteDoc } from './_lib/store.js';
import { loadAuth, setupOpen, doSetup, doLogin, sessionCookie, clearCookie, isSignedIn, ingestAllowed } from './_lib/auth.js';
import { runChat, loadChat, aiClient } from './_lib/agents.js';
import { loadMeta } from './_lib/meta.js';
import { syncAds } from './_lib/adsync.js';

export const config = { maxDuration: 300 };

const send = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(JSON.stringify(body));
};

async function readBody(req, limit) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return null; } }
    if (Buffer.isBuffer(req.body)) { try { return JSON.parse(req.body.toString('utf8')); } catch { return null; } }
    return req.body;
  }
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) return null; chunks.push(c); }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

const isSecure = req => (req.headers['x-forwarded-proto'] || '').split(',')[0] === 'https';
/* Browsers always send Origin on cross-site POSTs; a mismatch means another site is trying to act as the owner. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === (req.headers['x-forwarded-host'] || req.headers.host); } catch { return false; }
}

/* Enquiry copies come from our own pages only, and no more than a trickle per server instance. */
const leadHits = [];
const LEAD_ORIGINS = (process.env.HQ_LEAD_ORIGINS || 'https://almlabmarketing.com,https://www.almlabmarketing.com').split(',').map(s => s.trim()).filter(Boolean);
function leadAllowed(req) {
  const origin = req.headers.origin;
  if (!origin || !(sameOrigin(req) || LEAD_ORIGINS.includes(origin))) return false;
  const now = Date.now();
  while (leadHits.length && now - leadHits[0] > 600_000) leadHits.shift();
  if (leadHits.length >= 30) return false;
  leadHits.push(now);
  return true;
}

async function loadState() { return normalise((await readDoc('state'))?.data); }

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const a = url.searchParams.get('a') || 'status';
  try {
    if (!storageReady()) return send(res, 503, { error: 'HQ storage is not connected on this deployment.', code: 'no_storage' });
    const post = req.method === 'POST';

    /* ---- public: a website enquiry lands in Leads ---- */
    if (a === 'lead') {
      if (LEAD_ORIGINS.includes(req.headers.origin)) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin'); }
      if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'POST'); res.setHeader('Access-Control-Allow-Headers', 'content-type'); res.statusCode = 204; return res.end(); }
      if (!post) return send(res, 405, { error: 'POST only' });
      if (!leadAllowed(req)) return send(res, 200, { ok: true });
      const b = await readBody(req, 20_000);
      if (!b || b.botcheck || b.hp) return send(res, 200, { ok: true });
      const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
      const name = clip(b.name, 100), phone = clip(b.phone, 40), email = clip(b.email, 120);
      if (!name || (!phone && !email)) return send(res, 200, { ok: true });
      const today = ymd(new Date());
      await updateDoc('state', emptyState, raw => {
        Object.assign(raw, normalise(raw));
        const fromSite = raw.leads.filter(l => l.by === 'website');
        if (fromSite.filter(l => l.createdAt === today).length >= 60) return false;               // flood guard
        if (fromSite.some(l => l.createdAt === today && l.phone === phone && l.email === email)) return false; // double submit
        const extra = [clip(b.business, 120) && 'Business: ' + clip(b.business, 120), clip(b.message, 800), clip(b.page, 120) && 'From page: ' + clip(b.page, 120)].filter(Boolean).join('\n');
        applyOps(raw, [{ t: 'upsert', c: 'leads', item: { id: newId('l'), name, business: clip(b.business, 120), phone, email, source: 'Website', service: clip(b.service, 80), stage: 'new', notes: extra, createdAt: today, followUp: today, by: 'website' } }]);
        raw.rev = (raw.rev || 0) + 1; raw.updatedAt = new Date().toISOString();
      });
      return send(res, 200, { ok: true });
    }

    /* ---- the data sync (ad numbers) signs in with its own token ---- */
    if (a === 'ingest') {
      if (!post) return send(res, 405, { error: 'POST only' });
      if (!ingestAllowed(req)) return send(res, 401, { error: 'Not allowed' });
      const b = await readBody(req, 4_000_000);
      if (!b) return send(res, 400, { error: 'Bad JSON' });
      const out = {};
      if (b.ads && Array.isArray(b.ads.accounts)) { await writeDoc('ads', b.ads); out.adsAccounts = b.ads.accounts.length; }
      if (Array.isArray(b.ops) && b.ops.length) {
        // The sync may also add or update records (for example a client list the owner dictated).
        const saved = await updateDoc('state', emptyState, raw => {
          Object.assign(raw, normalise(raw));
          out.applied = applyOps(raw, b.ops);
          if (!out.applied) return false;
          raw.rev = (raw.rev || 0) + 1; raw.updatedAt = new Date().toISOString();
        });
        out.clients = saved.clients.length; out.rev = saved.rev;
      }
      return send(res, 200, { ok: true, ...out });
    }

    /* ---- check which web tools the AI route accepts (owner's sync token only) ---- */
    if (a === 'diag') {
      if (!ingestAllowed(req)) return send(res, 401, { error: 'Not allowed' });
      const ai = aiClient(req); if (!ai) return send(res, 200, { ai: false });
      const variants = {
        search_new: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 1 }],
        fetch_new: [{ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 1 }],
        search_old: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1 }],
        fetch_old: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1 }, { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 1 }],
      };
      const out = { model: ai.model, direct: ai.direct };
      await Promise.all(Object.entries(variants).map(async ([k, tools]) => {
        try {
          const r = await ai.client.messages.create({ model: ai.model, max_tokens: 800, tools, messages: [{ role: 'user', content: 'Search the web for the population of Cork, Ireland and answer in one line.' }] });
          out[k] = { ok: true, stop: r.stop_reason, blocks: r.content.map(b => b.type), text: r.content.filter(b => b.type === 'text').map(b => b.text).join(' ').slice(0, 160) };
        } catch (e) { out[k] = { ok: false, status: e.status, error: String(e.message).slice(0, 300) }; }
      }));
      return send(res, 200, out);
    }

    const auth = await loadAuth();

    /* ---- pages you can send to clients: invoice, proposal, monthly report (signed links, no sign-in) ---- */
    const shareSig = (kind, id, m) => crypto.createHmac('sha256', auth.secret).update(kind + ':' + id + ':' + (m || '')).digest('base64url').slice(0, 24);
    const shareOk = (kind, id, m, sig) => { if (!auth || !sig) return false; const x = Buffer.from(shareSig(kind, id, m)), y = Buffer.from(String(sig)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
    if (a === 'public' || a === 'decide') {
      const kind = url.searchParams.get('kind'), id = url.searchParams.get('id') || '', m = url.searchParams.get('m') || '', sig = url.searchParams.get('s');
      if (!['invoice', 'proposal', 'report'].includes(kind) || !shareOk(kind, id, m, sig)) return send(res, 404, { error: 'This link is not valid.' });
      const state = await loadState(), biz = state.settings.business || {};
      const business = { name: biz.name || 'ALM Lab', address: biz.address || '', email: biz.email || '', phone: biz.phone || '', iban: biz.iban || '', bic: biz.bic || '', vat: biz.vat || '', site: 'almlabmarketing.com' };
      if (kind === 'invoice') {
        const inv = state.invoices.find(x => x.id === id); if (!inv) return send(res, 404, { error: 'Not found' });
        const c = state.clients.find(x => x.id === inv.clientId);
        return send(res, 200, { business, invoice: { ...inv, clientName: c ? c.name : '', total: inv.items.reduce((t, x) => t + x.amount, 0) } });
      }
      if (kind === 'proposal') {
        const pr = state.proposals.find(x => x.id === id); if (!pr) return send(res, 404, { error: 'Not found' });
        if (a === 'decide') {
          if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
          const b = await readBody(req, 2000) || {};
          if (!['accepted', 'declined'].includes(b.decision) || pr.status === 'accepted' || pr.status === 'declined') return send(res, 400, { error: 'Already decided.' });
          await updateDoc('state', emptyState, raw => { Object.assign(raw, normalise(raw)); applyOps(raw, [{ t: 'upsert', c: 'proposals', item: { id, status: b.decision, decidedOn: ymd(new Date()) } }]); raw.rev = (raw.rev || 0) + 1; raw.updatedAt = new Date().toISOString(); });
          return send(res, 200, { ok: true });
        }
        return send(res, 200, { business, proposal: pr });
      }
      // monthly results report for one client
      const c = state.clients.find(x => x.id === id); if (!c || !/^\d{4}-\d{2}$/.test(m)) return send(res, 404, { error: 'Not found' });
      const ads = (await readDoc('ads'))?.data;
      const range = ym => ({ since: ym + '-01', until: ym + '-31' });
      const calc = ym => {
        const r = range(ym), out = { google: 0, facebook: 0, other: 0, spendLogged: 0, metaSpend: 0, metaLeads: 0, metaClicks: 0, metaImpr: 0 };
        for (const x of state.results) if (x.clientId === c.id && x.date >= r.since && x.date <= r.until) { out[x.platform] += x.leads; out.spendLogged += x.spend || 0; }
        const acct = ads && c.adAccountId ? ads.accounts.find(a2 => a2.id === c.adAccountId) : null;
        if (acct) { const v = sumAds(acct, r.since, r.until); out.metaSpend = v.spend; out.metaLeads = v.results; out.metaClicks = v.clicks; out.metaImpr = v.impressions; }
        out.leads = out.google + out.other + Math.max(out.facebook, out.metaLeads); out.spend = out.spendLogged + out.metaSpend;
        return out;
      };
      const acct = ads && c.adAccountId ? ads.accounts.find(a2 => a2.id === c.adAccountId) : null;
      const daily = [];
      for (let d = 1; d <= 31; d++) { const day = m + '-' + String(d).padStart(2, '0'); if (Number.isNaN(Date.parse(day)) || new Date(day + 'T12:00:00Z').getUTCMonth() + 1 !== Number(m.slice(5))) continue;
        let n = 0; for (const x of state.results) if (x.clientId === c.id && x.date === day) n += x.leads;
        if (acct) { const v = sumAds(acct, day, day); n += Math.max(0, v.results - state.results.filter(x => x.clientId === c.id && x.date === day && x.platform === 'facebook').reduce((t, x) => t + x.leads, 0)); }
        daily.push([day, n]); }
      return send(res, 200, { business, client: { name: c.name, services: c.services }, month: m, now: calc(m), before: calc(addMonths(m, -1)), daily, campaigns: acct && acct.campaigns ? acct.campaigns.map(k => ({ name: k.name, status: k.status, spend: k.spend7, leads: k.results7 })) : [], syncedAt: ads && ads.syncedAt });
    }

    if (a === 'status') {
      return send(res, 200, { ok: true, hasPassword: !!auth && !setupOpen(auth), setupOpen: setupOpen(auth), signedIn: isSignedIn(req, auth) && !setupOpen(auth), ai: !!aiClient(req) });
    }
    if (!post && !['state', 'history'].includes(a)) return send(res, 405, { error: 'POST only' });
    if (post && !sameOrigin(req)) return send(res, 403, { error: 'Wrong origin' });

    if (a === 'setup') {
      const b = await readBody(req, 5000) || {};
      const r = await doSetup(b.code, b.password);
      if (r.error) return send(res, 400, { error: r.error });
      if (b.name) await updateDoc('state', emptyState, raw => { Object.assign(raw, normalise(raw)); applyOps(raw, [{ t: 'set', k: 'ownerName', v: b.name }]); raw.rev = (raw.rev || 0) + 1; });
      res.setHeader('Set-Cookie', sessionCookie(r.auth, isSecure(req)));
      return send(res, 200, { ok: true });
    }
    if (a === 'login') {
      const b = await readBody(req, 5000) || {};
      const r = await doLogin(b.password);
      if (r.error) return send(res, 401, { error: r.error });
      res.setHeader('Set-Cookie', sessionCookie(r.auth, isSecure(req)));
      return send(res, 200, { ok: true });
    }
    if (a === 'logout') { res.setHeader('Set-Cookie', clearCookie(isSecure(req))); return send(res, 200, { ok: true }); }

    /* ---- everything below needs the owner signed in ---- */
    if (!isSignedIn(req, auth) || setupOpen(auth)) return send(res, 401, { error: 'Sign in first.', code: 'auth' });

    if (a === 'state') {
      const [state, ads] = await Promise.all([loadState(), readDoc('ads')]);
      return send(res, 200, { state, ads: ads ? ads.data : null, ai: !!aiClient(req) });
    }
    if (a === 'ops') {
      const b = await readBody(req, 1_000_000);
      if (!b || !Array.isArray(b.ops)) return send(res, 400, { error: 'Bad request' });
      const saved = await updateDoc('state', emptyState, raw => {
        Object.assign(raw, normalise(raw));
        if (!applyOps(raw, b.ops)) return false;
        raw.rev = (raw.rev || 0) + 1; raw.updatedAt = new Date().toISOString();
      });
      return send(res, 200, { state: normalise(saved) });
    }
    if (a === 'adsync') {
      const m = await loadMeta();
      if (!m || !m.userToken) return send(res, 400, { error: 'Connect Facebook in the Social tab first (reconnect if you connected before today, to allow ad numbers).' });
      try { const r = await syncAds(m.userToken); const ads = (await readDoc('ads'))?.data; return send(res, 200, { ...r, ads }); }
      catch (e) { return send(res, 502, { error: 'Meta said: ' + String(e.message).slice(0, 200) }); }
    }
    if (a === 'share') {
      const b = await readBody(req, 2000) || {};
      if (!['invoice', 'proposal', 'report'].includes(b.kind) || !b.id) return send(res, 400, { error: 'Bad request' });
      const m = b.kind === 'report' ? String(b.m || '') : '';
      const host = 'https://' + (req.headers['x-forwarded-host'] || req.headers.host);
      return send(res, 200, { url: `${host}/${b.kind}.html?id=${encodeURIComponent(b.id)}${m ? '&m=' + m : ''}&s=${shareSig(b.kind, b.id, m)}` });
    }
    if (a === 'history') {
      const agent = url.searchParams.get('agent');
      if (!AGENT_IDS.includes(agent)) return send(res, 400, { error: 'No such agent' });
      return send(res, 200, { history: await loadChat(agent) });
    }
    if (a === 'clearchat') {
      const b = await readBody(req, 2000) || {};
      if (!AGENT_IDS.includes(b.agent)) return send(res, 400, { error: 'No such agent' });
      await deleteDoc('chat-' + b.agent);
      return send(res, 200, { ok: true });
    }
    if (a === 'chat') {
      const b = await readBody(req, 20_000) || {};
      const text = String(b.message || '').trim().slice(0, 4000);
      if (!text || !AGENT_IDS.includes(b.agent)) return send(res, 400, { error: 'Say something first.' });
      const today = isYmd(b.today) ? b.today : ymd(new Date());
      const r = await runChat({ req, agentId: b.agent, text, today });
      if (r.error) return send(res, r.status || 500, { error: r.error, code: r.code, detail: r.detail });
      return send(res, 200, r);
    }
    return send(res, 404, { error: 'Unknown action' });
  } catch (e) {
    console.error('hq error', a, e);
    return send(res, 500, { error: 'Something went wrong on the server. Try again.' });
  }
}
