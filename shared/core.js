/* ALM Lab HQ — data rules shared by the browser app and the server.
   Every change to the board is an "op" applied by applyOp(), so the phone,
   the laptop and the agents all change data the same way. */

export const COLLECTIONS = ['habits', 'tasks', 'clients', 'leads', 'money', 'ideas', 'notes', 'reports', 'results', 'requests', 'sheets', 'invoices', 'proposals'];
const LIMITS = { habits: 40, tasks: 4000, clients: 400, leads: 4000, money: 8000, ideas: 500, notes: 500, reports: 400, results: 6000, requests: 500, sheets: 300, invoices: 3000, proposals: 1000 };

export const AREAS = [
  { id: 'clients', label: 'Client work', color: '#35e15d' },
  { id: 'leads',   label: 'Leads',       color: '#f5b83d' },
  { id: 'ads',     label: 'Ads',         color: '#5aa9ff' },
  { id: 'web',     label: 'Web & SEO',   color: '#b48cff' },
  { id: 'content', label: 'Content',     color: '#ff7ab8' },
  { id: 'money',   label: 'Money',       color: '#3fd9c4' },
  { id: 'growth',  label: 'Growth',      color: '#ff8a4c' },
  { id: 'admin',   label: 'Admin',       color: '#9aa3ad' },
];
export const AREA_IDS = AREAS.map(a => a.id);

export const LEAD_STAGES = [
  { id: 'new',       label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'quoted',    label: 'Quoted' },
  { id: 'won',       label: 'Won' },
  { id: 'lost',      label: 'Lost' },
];
export const LEAD_STAGE_IDS = LEAD_STAGES.map(s => s.id);
export const OPEN_STAGES = ['new', 'contacted', 'quoted'];

export const SERVICES = ['Facebook ads', 'Google ads', 'SEO', 'Website', 'Social media', 'Lead management'];

export function emptyState() {
  return {
    v: 1, rev: 0, updatedAt: null,
    settings: { ownerName: '', focus: '', currency: 'EUR', goals: {}, outreachTarget: 10, brain: '', business: {} },
    habits: [], tasks: [], clients: [], leads: [], money: [], ideas: [], notes: [], reports: [], results: [], requests: [], sheets: [], invoices: [], proposals: [],
    outreach: {},
  };
}

/* ---------- dates (plain YYYY-MM-DD strings, no time zones) ---------- */
const pad = n => String(n).padStart(2, '0');
export const isYmd = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isYm = s => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);
export function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export function weekStart(s) { const d = parseYmd(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return ymd(d); }
export function weekDays(s) { const st = weekStart(s); return [0, 1, 2, 3, 4, 5, 6].map(i => addDays(st, i)); }
export function weekdayIndex(s) { return (parseYmd(s).getDay() + 6) % 7; } // Mon=0
export function monthOf(s) { return s.slice(0, 7); }
export function addMonths(ym, n) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1, 12); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
export function daysBetween(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }

/* ---------- tasks ---------- */
export function taskOccursOn(task, date) {
  if (!task.date) return false;
  const rep = task.repeat || 'none';
  if (rep === 'none') return task.date === date;
  if (date < task.date) return false;
  if (task.until && date > task.until) return false;
  if (rep === 'daily') return true;
  if (rep === 'weekdays') return weekdayIndex(date) < 5;
  if (rep === 'weekly') return weekdayIndex(date) === weekdayIndex(task.date);
  return false;
}
export function taskDoneOn(task, date) {
  if ((task.repeat || 'none') === 'none') return !!task.done;
  return !!(task.doneDates && task.doneDates[date]);
}
export function tasksOn(state, date) {
  return state.tasks.filter(t => taskOccursOn(t, date)).sort((a, b) =>
    (a.time || '99:99').localeCompare(b.time || '99:99') || (a.priority || 3) - (b.priority || 3) || a.title.localeCompare(b.title));
}
export function habitStreak(habit, today) {
  let n = 0, d = today;
  if (!(habit.log && habit.log[d])) d = addDays(d, -1); // today not ticked yet doesn't break the streak
  while (habit.log && habit.log[d]) { n++; d = addDays(d, -1); }
  return n;
}

/* ---------- money ---------- */
export function monthMoney(state, ym) {
  let income = 0, spend = 0; const byCat = {};
  for (const m of state.money) {
    if (monthOf(m.date) !== ym) continue;
    if (m.type === 'out') spend += m.amount; else income += m.amount;
    const k = (m.type === 'out' ? 'out:' : 'in:') + (m.category || 'Other');
    byCat[k] = (byCat[k] || 0) + m.amount;
  }
  return { income, spend, profit: income - spend, byCat };
}
export function monthlyRetainers(state) {
  return state.clients.filter(c => c.status === 'active').reduce((s, c) => s + (Number(c.retainer) || 0), 0);
}

/* ---------- ads ---------- */
export function sumAds(account, since, until) {
  const o = { spend: 0, impressions: 0, clicks: 0, leads: 0, messages: 0 };
  for (const d of account.daily || []) {
    if (d.date < since || d.date > until) continue;
    o.spend += d.spend || 0; o.impressions += d.impressions || 0; o.clicks += d.clicks || 0;
    o.leads += d.leads || 0; o.messages += d.messages || 0;
  }
  o.results = o.leads + o.messages;
  o.cpr = o.results ? o.spend / o.results : null;
  o.ctr = o.impressions ? (o.clicks / o.impressions) * 100 : null;
  return o;
}

/* ---------- applying changes ---------- */
const str = (v, max) => (v == null ? '' : String(v)).slice(0, max);
const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0; };
const idOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(v);
export function newId(prefix) {
  const r = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  return (prefix || 'x') + '_' + r;
}

const CLEAN = {
  habits(i) {
    const log = {};
    if (i.log && typeof i.log === 'object') for (const k of Object.keys(i.log).slice(-800)) if (isYmd(k) && i.log[k]) log[k] = 1;
    return { name: str(i.name, 80), color: str(i.color, 9) || '#35e15d', log };
  },
  tasks(i) {
    const doneDates = {};
    if (i.doneDates && typeof i.doneDates === 'object') for (const k of Object.keys(i.doneDates).slice(-800)) if (isYmd(k) && i.doneDates[k]) doneDates[k] = 1;
    return {
      title: str(i.title, 160), date: isYmd(i.date) ? i.date : '', time: /^\d{2}:\d{2}$/.test(i.time || '') ? i.time : '',
      area: AREA_IDS.includes(i.area) ? i.area : 'admin', clientId: idOk(i.clientId) ? i.clientId : '',
      priority: [1, 2, 3].includes(Number(i.priority)) ? Number(i.priority) : 2, est: num(i.est, 0, 24),
      notes: str(i.notes, 1000), repeat: ['none', 'daily', 'weekdays', 'weekly'].includes(i.repeat) ? i.repeat : 'none',
      until: isYmd(i.until) ? i.until : '', done: !!i.done, doneDates, by: str(i.by, 20), createdAt: str(i.createdAt, 30),
    };
  },
  clients(i) {
    return {
      name: str(i.name, 100), status: ['active', 'paused', 'ended'].includes(i.status) ? i.status : 'active',
      services: Array.isArray(i.services) ? i.services.map(s => str(s, 40)).filter(Boolean).slice(0, 10) : [],
      retainer: num(i.retainer, 0, 1e7), site: str(i.site, 200), adAccountId: str(i.adAccountId, 30).replace(/[^0-9]/g, ''),
      contact: str(i.contact, 120), phone: str(i.phone, 40), since: isYmd(i.since) ? i.since : '', notes: str(i.notes, 2000),
    };
  },
  leads(i) {
    return {
      name: str(i.name, 100), business: str(i.business, 120), phone: str(i.phone, 40), email: str(i.email, 120),
      source: str(i.source, 40) || 'Other', service: str(i.service, 80),
      stage: LEAD_STAGE_IDS.includes(i.stage) ? i.stage : 'new', value: num(i.value, 0, 1e7),
      monthly: !!i.monthly, followUp: isYmd(i.followUp) ? i.followUp : '', notes: str(i.notes, 2000),
      createdAt: isYmd(i.createdAt) ? i.createdAt : '', closedAt: isYmd(i.closedAt) ? i.closedAt : '', by: str(i.by, 20),
    };
  },
  money(i) {
    return {
      date: isYmd(i.date) ? i.date : '', type: i.type === 'out' ? 'out' : 'in', category: str(i.category, 40) || 'Other',
      clientId: idOk(i.clientId) ? i.clientId : '', amount: Math.round(num(i.amount, 0, 1e8) * 100) / 100, note: str(i.note, 200), by: str(i.by, 20),
    };
  },
  ideas(i) {
    return {
      title: str(i.title, 160), why: str(i.why, 800), impact: ['low', 'medium', 'high'].includes(i.impact) ? i.impact : 'medium',
      status: ['idea', 'doing', 'done', 'dropped'].includes(i.status) ? i.status : 'idea', by: str(i.by, 20), createdAt: str(i.createdAt, 30),
    };
  },
  notes(i) {
    return { title: str(i.title, 160), body: str(i.body, 6000), by: str(i.by, 20), createdAt: str(i.createdAt, 30) };
  },
  invoices(i) {
    const items = Array.isArray(i.items) ? i.items.slice(0, 30).map(x => ({ desc: str(x && x.desc, 200), amount: Math.round(num(x && x.amount, 0, 1e7) * 100) / 100 })).filter(x => x.desc || x.amount) : [];
    return {
      number: str(i.number, 30), clientId: idOk(i.clientId) ? i.clientId : '', billTo: str(i.billTo, 300), items,
      issued: isYmd(i.issued) ? i.issued : '', due: isYmd(i.due) ? i.due : '', status: ['draft', 'sent', 'paid'].includes(i.status) ? i.status : 'draft',
      paidOn: isYmd(i.paidOn) ? i.paidOn : '', note: str(i.note, 600), moneyId: idOk(i.moneyId) ? i.moneyId : '',
    };
  },
  proposals(i) {
    const items = Array.isArray(i.items) ? i.items.slice(0, 20).map(x => ({ name: str(x && x.name, 120), detail: str(x && x.detail, 400), price: Math.round(num(x && x.price, 0, 1e7) * 100) / 100, monthly: !!(x && x.monthly) })).filter(x => x.name) : [];
    return {
      title: str(i.title, 160), to: str(i.to, 160), leadId: idOk(i.leadId) ? i.leadId : '', intro: str(i.intro, 2000), items,
      status: ['draft', 'sent', 'accepted', 'declined'].includes(i.status) ? i.status : 'draft', sentOn: isYmd(i.sentOn) ? i.sentOn : '',
      decidedOn: isYmd(i.decidedOn) ? i.decidedOn : '', followUp: isYmd(i.followUp) ? i.followUp : '', validUntil: isYmd(i.validUntil) ? i.validUntil : '', createdAt: str(i.createdAt, 30), by: str(i.by, 20),
    };
  },
  sheets(i) {
    const rows = Array.isArray(i.rows) ? i.rows.slice(0, 200).map(r => ({
      name: str(r && r.name, 120), area: str(r && r.area, 80), phone: str(r && r.phone, 40), website: str(r && r.website, 200),
      note: str(r && r.note, 300), done: !!(r && r.done),
    })).filter(r => r.name) : [];
    return { title: str(i.title, 120), intro: str(i.intro, 400), message: str(i.message, 1500), rows, by: str(i.by, 20), createdAt: str(i.createdAt, 30) };
  },
  requests(i) {
    return { text: str(i.text, 2000), status: ['new', 'doing', 'done'].includes(i.status) ? i.status : 'new', by: str(i.by, 20), createdAt: str(i.createdAt, 30) };
  },
  results(i) {
    return {
      date: isYmd(i.date) ? i.date : '', clientId: idOk(i.clientId) ? i.clientId : '', platform: ['google', 'facebook', 'other'].includes(i.platform) ? i.platform : 'google',
      leads: Math.round(num(i.leads, 0, 100000)), spend: Math.round(num(i.spend, 0, 1e7) * 100) / 100, note: str(i.note, 300), by: str(i.by, 20),
    };
  },
  reports(i) {
    return {
      kind: ['daily', 'weekly', 'monthly'].includes(i.kind) ? i.kind : 'daily', date: isYmd(i.date) ? i.date : '',
      headline: str(i.headline, 240), summary: str(i.summary, 1500),
      actions: Array.isArray(i.actions) ? i.actions.slice(0, 8).map(a => ({ title: str(a && a.title, 200), why: str(a && a.why, 300) })) : [],
      by: str(i.by, 20), createdAt: str(i.createdAt, 30),
    };
  },
};

/** Applies one change. Returns true when something changed. Unknown or malformed ops are ignored. */
export function applyOp(state, op) {
  if (!op || typeof op !== 'object') return false;
  switch (op.t) {
    case 'upsert': {
      if (!COLLECTIONS.includes(op.c) || !op.item || !idOk(op.item.id)) return false;
      const list = state[op.c];
      const idx = list.findIndex(x => x.id === op.item.id);
      if (idx >= 0) { list[idx] = { id: op.item.id, ...CLEAN[op.c]({ ...list[idx], ...op.item }) }; return true; }
      if (list.length >= LIMITS[op.c]) return false;
      list.push({ id: op.item.id, ...CLEAN[op.c](op.item) });
      return true;
    }
    case 'del': {
      if (!COLLECTIONS.includes(op.c) || !idOk(op.id)) return false;
      const before = state[op.c].length;
      state[op.c] = state[op.c].filter(x => x.id !== op.id);
      return state[op.c].length !== before;
    }
    case 'set': {
      if (op.k === 'ownerName') state.settings.ownerName = str(op.v, 40);
      else if (op.k === 'focus') state.settings.focus = str(op.v, 200);
      else if (op.k === 'business') { const v = op.v && typeof op.v === 'object' ? op.v : {}; state.settings.business = { name: str(v.name, 120), address: str(v.address, 300), email: str(v.email, 120), phone: str(v.phone, 40), iban: str(v.iban, 40), bic: str(v.bic, 20), vat: str(v.vat, 30), terms: Math.round(num(v.terms, 0, 120)) || 14 }; }
      else if (op.k === 'brain') state.settings.brain = str(op.v, 20000);
      else if (op.k === 'outreachTarget') state.settings.outreachTarget = Math.round(num(op.v, 0, 500));
      else return false;
      return true;
    }
    case 'goal': {
      if (!isYm(op.month)) return false;
      const v = num(op.v, 0, 1e8);
      if (v > 0) state.settings.goals[op.month] = v; else delete state.settings.goals[op.month];
      return true;
    }
    case 'habit': {
      const h = state.habits.find(x => x.id === op.id);
      if (!h || !isYmd(op.date)) return false;
      h.log = h.log || {};
      if (op.on) h.log[op.date] = 1; else delete h.log[op.date];
      return true;
    }
    case 'taskDone': {
      const t = state.tasks.find(x => x.id === op.id);
      if (!t) return false;
      if ((t.repeat || 'none') === 'none') { t.done = !!op.on; return true; }
      if (!isYmd(op.date)) return false;
      t.doneDates = t.doneDates || {};
      if (op.on) t.doneDates[op.date] = 1; else delete t.doneDates[op.date];
      return true;
    }
    case 'outreach': {
      if (!isYmd(op.date)) return false;
      const n = Math.round(num(op.n, 0, 5000));
      if (n > 0) state.outreach[op.date] = n; else delete state.outreach[op.date];
      return true;
    }
    default: return false;
  }
}

export function applyOps(state, ops) {
  let changed = 0;
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, 500)) if (applyOp(state, op)) changed++;
  return changed;
}

/** Fills in anything missing so older saved data keeps working. */
export function normalise(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  s.rev = Number(raw.rev) || 0; s.updatedAt = raw.updatedAt || null;
  Object.assign(s.settings, raw.settings || {});
  s.settings.goals = (raw.settings && raw.settings.goals) || {};
  s.settings.business = (raw.settings && raw.settings.business) || {};
  for (const c of COLLECTIONS) if (Array.isArray(raw[c])) s[c] = raw[c];
  if (raw.outreach && typeof raw.outreach === 'object') s.outreach = raw.outreach;
  return s;
}
