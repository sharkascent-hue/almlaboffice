/* The HQ agents: what each one sees, what it may change, and the chat loop that runs them on Claude. */
import Anthropic from '@anthropic-ai/sdk';
import {
  emptyState, normalise, applyOps, newId, addDays, monthOf, addMonths, isYmd, parseYmd,
  monthMoney, monthlyRetainers, sumAds, habitStreak, taskDoneOn, taskOccursOn, AREA_IDS, LEAD_STAGE_IDS, OPEN_STAGES,
} from '../../shared/core.js';
import { AGENTS, agentById } from '../../shared/agents.js';
import { readDoc, updateDoc } from './store.js';

const MAX_TURNS = 14;
const HISTORY_SENT = 16;
const HISTORY_KEPT = 80;

/* ---------- which Claude ---------- */
export function aiClient(req) {
  if (process.env.ANTHROPIC_API_KEY) {
    return { client: new Anthropic({ timeout: 100_000, maxRetries: 1 }), model: 'claude-opus-5-5', direct: true };
  }
  // On Vercel, the AI Gateway accepts the deployment's own identity token, so no key has to be stored.
  const key = process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
  if (key) {
    return { client: new Anthropic({ apiKey: null, authToken: key, baseURL: 'https://ai-gateway.vercel.sh', timeout: 100_000, maxRetries: 1 }), model: 'anthropic/claude-opus-5.5', direct: false };
  }
  return null;
}

/* ---------- prompts ---------- */
const ROLE = {
  manager: 'You run the whole week. You see everything: tasks, habits, leads, clients, ad results and money. You decide what matters most today, keep the week realistic, and point the owner to the right agent. You also write the daily, weekly and monthly briefings.',
  sales: 'You own the sales pipeline: new enquiries, follow-ups, quotes and closing. You make sure no lead goes cold, you draft the exact words for replies and follow-ups, and you keep each lead\'s stage and next follow-up date right.',
  ads: 'You watch the Facebook and Instagram ad accounts ALM Lab runs for clients. You spot what is working, what is wasting money (spend with few or no leads, cost per lead climbing week on week), and what to test next. You cannot change ad accounts; you tell the owner exactly what to change.',
  clients: 'You look after client delivery and retention: what each client is owed this week, who has gone quiet, who is at risk, and who could buy another service.',
  web: 'You plan and track website builds, fixes and SEO work for ALM Lab and its clients: what to build, in what order, and the checks before a site goes live.',
  content: 'You plan and write content: posts and short videos for ALM Lab\'s own channels and for clients. You write hooks, captions and scripts the owner can use as they are.',
  money: 'You are the owner\'s money manager and investment researcher. You track retainers, one-off jobs, spending, profit, tax set-aside and the monthly revenue goal, and say plainly whether the month is on track. When asked about saving or investing, search the web for current Irish options and real rates (for example demand and fixed-term deposit accounts at Irish banks and Revolut/Trade Republic, Irish State Savings, Irish-domiciled or EU ETFs and how exit tax applies, PRSA and pension tax relief for the self-employed, paying off debt), and build a concrete plan from his real numbers: how much to keep as an emergency fund and for tax first, then how much a month into each option, the rate, the access terms, and what it grows to over 1, 3 and 5 years at that rate. Show the sum. Name the source and date of every rate. Be clear that returns on investments are not guaranteed, that you are not a regulated financial adviser, and that tax and pension choices should be checked with an accountant before he commits money.',
  growth: 'You own everything about growing the agency: more leads in, better close rate, higher prices, more revenue per client, new niches, new services, partnerships, hiring and the owner\'s own marketing. You look at where leads come from and what converts, research niches, competitors and prices on the web, find real prospects and add them as leads, and turn ideas into a short weekly plan with numbers (how many messages, calls and proposals it takes to hit the target). Save the best experiments as ideas and the plan as tasks when he agrees.',
};

function systemPrompt(agent, owner) {
  const others = AGENTS.filter(a => a.id !== agent.id).map(a => a.name.replace(' agent', '')).join(', ');
  return `You are the ${agent.name} inside ALM Lab HQ, the private command centre of ${owner || 'the owner'}, who runs ALM Lab (almlabmarketing.com), a marketing agency in Ireland. ALM Lab sells Facebook and Instagram ads, Google ads, SEO, websites, social media management and lead management, mostly to local trades and service businesses such as roofers, cleaners, landscapers and pavers.

Your job: ${ROLE[agent.id]}

How this works
The owner talks to you in a small chat panel, usually on a phone. Every message arrives with a fresh snapshot of the HQ data you look after, inside <hq_data> tags. That snapshot is all you know about the business. When something is not in it, say so plainly instead of guessing, and never invent numbers, names or results. Ad figures come from the last data sync shown in the snapshot, not live.

What you can change
You have tools that add or update tasks, leads, money entries, ideas and notes inside the HQ. Use them when the owner asks for a change or clearly agrees to one. When you are only suggesting something, describe it and ask first. Check the snapshot before adding so you do not create duplicates. You can delete only tasks that you created.
You can also search the web and open web pages. Use that to find real prospects (for example "roofers in Kildare without a website" or "flooring companies in Dublin"), check a business's website, Google reviews or Facebook page, look up competitors, prices or ideas. When you find prospects, put them on a call sheet with create_call_sheet (it gives him a page with WhatsApp, Text and Call buttons) and send him the link; add them to Leads too when he wants. Otherwise add each one with add_lead and source "Web search": put what you found (website, phone, rating, area, why they are a good fit, and where you found it) in the notes. Only add businesses you actually found in search results; never make up a name, number or detail. You cannot open Google Maps itself, but search results often include Maps listings, phone numbers and review counts. Say how many you found and how many you added.
If the owner wants the HQ itself to do something new, add it with request_feature so it gets built.
You cannot send messages, post, phone anyone, spend money or change an ad account. When something has to happen outside the HQ, write the exact words or steps for the owner and offer to add a task for it.

How to reply
Write like a sharp colleague texting: short, plain English (simple **bold** and "- " lists are fine; no tables or headings with #), specific to their real names and numbers. Lead with the answer. Use a short list only when you are listing things. Money is in euro unless the data says otherwise. After using a tool, confirm in a few words what you changed.
The other agents are: ${others}. If a question belongs to one of them, say what you can and name the agent to ask.`;
}

/* ---------- tools ---------- */
const prop = (type, description, extra) => ({ type, description, ...(extra || {}) });
const TOOLS = [
  { name: 'add_task', description: 'Add a task to the weekly board. Use for anything the owner should do on a given day.',
    input_schema: { type: 'object', additionalProperties: false, required: ['title', 'date', 'area'], properties: {
      title: prop('string', 'Short action, starting with a verb.'),
      date: prop('string', 'Day it is due, YYYY-MM-DD. For a repeating task, the first day.'),
      time: prop('string', 'Optional start time, 24h HH:MM.'),
      area: prop('string', 'Which part of the business.', { enum: AREA_IDS }),
      priority: prop('integer', '1 = must do, 2 = should do, 3 = nice to have.', { enum: [1, 2, 3] }),
      est_hours: prop('number', 'Rough hours it will take.'),
      notes: prop('string', 'Any detail needed to do it.'),
      repeat: prop('string', 'How it repeats.', { enum: ['none', 'daily', 'weekdays', 'weekly'] }),
      client_name: prop('string', 'Client this is for, as named in the snapshot.'),
    } } },
  { name: 'update_task', description: 'Change an existing task: move it, rename it, re-prioritise it or add notes.',
    input_schema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: {
      task_id: prop('string', 'The task id from the snapshot.'),
      title: prop('string', 'New title.'), date: prop('string', 'New day, YYYY-MM-DD.'), time: prop('string', 'New time HH:MM, or empty to clear.'),
      area: prop('string', 'New area.', { enum: AREA_IDS }), priority: prop('integer', '1, 2 or 3.', { enum: [1, 2, 3] }),
      est_hours: prop('number', 'Rough hours.'), notes: prop('string', 'Replaces the notes.'),
    } } },
  { name: 'complete_task', description: 'Tick a task as done (or not done). For a repeating task give the day.',
    input_schema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: {
      task_id: prop('string', 'The task id.'), date: prop('string', 'Which day, YYYY-MM-DD (repeating tasks). Defaults to today.'), done: prop('boolean', 'false to untick. Defaults to true.'),
    } } },
  { name: 'delete_task', description: 'Delete a task. Only works for tasks you created yourself.',
    input_schema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: { task_id: prop('string', 'The task id.') } } },
  { name: 'add_lead', description: 'Add a new sales lead (someone who might become an ALM Lab client).',
    input_schema: { type: 'object', additionalProperties: false, required: ['name'], properties: {
      name: prop('string', 'Person\'s name.'), business: prop('string', 'Their business.'), phone: prop('string', 'Phone.'), email: prop('string', 'Email.'),
      source: prop('string', 'Where they came from, e.g. Website, Facebook ad, Referral, Cold outreach, Instagram, Google.'),
      service: prop('string', 'What they want.'), value: prop('number', 'Expected value in euro.'), monthly: prop('boolean', 'true if the value is per month.'),
      follow_up: prop('string', 'Next follow-up day, YYYY-MM-DD.'), notes: prop('string', 'Notes.'),
    } } },
  { name: 'update_lead', description: 'Update a lead: move its stage, set the next follow-up, change the value or add a note.',
    input_schema: { type: 'object', additionalProperties: false, required: ['lead_id'], properties: {
      lead_id: prop('string', 'The lead id from the snapshot.'), stage: prop('string', 'New stage.', { enum: LEAD_STAGE_IDS }),
      follow_up: prop('string', 'Next follow-up day YYYY-MM-DD, or empty to clear.'), value: prop('number', 'Expected value in euro.'), monthly: prop('boolean', 'true if the value is per month.'),
      add_note: prop('string', 'A dated note to add to the lead.'),
    } } },
  { name: 'log_money', description: 'Record money that came in or went out.',
    input_schema: { type: 'object', additionalProperties: false, required: ['date', 'type', 'amount', 'category'], properties: {
      date: prop('string', 'YYYY-MM-DD.'), type: prop('string', 'in = income, out = spending.', { enum: ['in', 'out'] }), amount: prop('number', 'Amount in euro, positive.'),
      category: prop('string', 'e.g. Retainer, One-off job, Ad spend, Software, Freelancer, Other.'), note: prop('string', 'What it was.'), client_name: prop('string', 'Client it relates to.'),
    } } },
  { name: 'log_ad_results', description: 'Record leads (and optionally spend) that came in for a client on a day, from Google Ads, Facebook or anything else. Use when the owner tells you numbers.',
    input_schema: { type: 'object', additionalProperties: false, required: ['client_name', 'date', 'leads'], properties: {
      client_name: prop('string', 'Client, as named in the snapshot.'), date: prop('string', 'YYYY-MM-DD.'),
      platform: prop('string', 'Where the leads came from.', { enum: ['google', 'facebook', 'other'] }),
      leads: prop('integer', 'Number of leads.'), spend: prop('number', 'Ad spend in euro for that day, if known.'), note: prop('string', 'Anything worth noting.'),
    } } },
  { name: 'create_call_sheet', description: 'Make a tap-through call sheet page for the owner: one row per business with WhatsApp, Text and Call buttons and a tick box, plus a ready-made first message. Use it whenever you hand him a list of prospects to contact (for example after searching the web for roofers). Returns a link to send him.',
    input_schema: { type: 'object', additionalProperties: false, required: ['title', 'rows'], properties: {
      title: prop('string', 'Short title, e.g. "Dublin flooring leads, batch 1".'),
      intro: prop('string', 'One line on who these are and where the details came from.'),
      message: prop('string', 'The first WhatsApp/text message to send them, in the owner\'s voice, short and specific. Can mention his work, e.g. almlabmarketing.com/#/work.'),
      rows: { type: 'array', description: 'The businesses. Only real ones you found; never invent a name or number.', items: { type: 'object', additionalProperties: false, required: ['name'], properties: {
        name: prop('string', 'Business name.'), area: prop('string', 'Town or area.'), phone: prop('string', 'Phone number as listed (Irish mobiles start 08).'),
        website: prop('string', 'Website if they have one.'), note: prop('string', 'Why they are worth contacting, e.g. "no website, 4.8 stars on 12 Google reviews".'),
      } } },
      also_add_as_leads: prop('boolean', 'true to also add every row to Leads.'),
    } } },
  { name: 'request_feature', description: 'Pass a request to the developer who builds this HQ app: a new section, button, connection or fix the owner wants. Use when the owner asks for something the HQ cannot do yet.',
    input_schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: prop('string', 'What to build, in the owner\'s words plus any detail that helps.') } } },
  { name: 'add_idea', description: 'Save a growth idea or experiment to the Growth tab.',
    input_schema: { type: 'object', additionalProperties: false, required: ['title', 'why'], properties: {
      title: prop('string', 'The idea in one line.'), why: prop('string', 'Why it should make money, and the first step.'), impact: prop('string', 'Expected impact.', { enum: ['low', 'medium', 'high'] }),
    } } },
  { name: 'save_note', description: 'Save a longer piece of work (a script, a plan, research, a checklist) to Reports > Research so the owner can find it later.',
    input_schema: { type: 'object', additionalProperties: false, required: ['title', 'body'], properties: { title: prop('string', 'Title.'), body: prop('string', 'The full text.') } } },
];
const MANAGER_TOOLS = [
  { name: 'set_week_focus', description: 'Set the one-line focus shown at the top of the board for this week.',
    input_schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: prop('string', 'One short line.') } } },
  { name: 'save_report', description: 'Save a briefing to the Reports tab. Use when asked to write the daily, weekly or monthly report.',
    input_schema: { type: 'object', additionalProperties: false, required: ['kind', 'headline', 'summary', 'actions'], properties: {
      kind: prop('string', 'Which report.', { enum: ['daily', 'weekly', 'monthly'] }),
      headline: prop('string', 'The single most important thing, in one plain sentence built on real numbers from the snapshot.'),
      summary: prop('string', '2-4 short sentences on what happened and why it matters.'),
      actions: { type: 'array', description: 'The 3-5 things to do first, most important first.', items: { type: 'object', additionalProperties: false, required: ['title', 'why'], properties: { title: prop('string', 'The action.'), why: prop('string', 'The number or fact behind it.') } } },
    } } },
];
const toolsFor = agent => (agent.id === 'manager' ? [...TOOLS, ...MANAGER_TOOLS] : TOOLS);

/* ---------- what each agent sees ---------- */
const sees = (agent, ...ids) => agent.id === 'manager' || ids.includes(agent.id);
const r2 = n => (n == null ? null : Math.round(n * 100) / 100);

export function buildContext(state, ads, agent, today) {
  const areas = agent.areas;
  const inArea = t => !areas || areas.includes(t.area);
  const clientName = id => (state.clients.find(c => c.id === id) || {}).name || '';
  const ctx = {
    today, weekday: parseYmd(today).toLocaleDateString('en-IE', { weekday: 'long' }),
    owner: state.settings.ownerName || '', focus_this_week: state.settings.focus || '',
    ...(state.settings.brain ? { owners_playbook: 'Written by the owner. Follow it: prices, offers, tone, goals and rules for ALM Lab.\n' + state.settings.brain } : {}),
  };

  const horizon = addDays(today, 21), recent = addDays(today, -7);
  ctx.tasks = state.tasks.filter(inArea).filter(t => {
    if ((t.repeat || 'none') !== 'none') return !t.until || t.until >= today;
    return t.done ? t.date >= recent : t.date <= horizon;
  }).slice(-150).map(t => ({
    id: t.id, title: t.title, date: t.date, ...(t.time ? { time: t.time } : {}), area: t.area, priority: t.priority,
    ...(t.est ? { est_hours: t.est } : {}), ...(t.repeat && t.repeat !== 'none' ? { repeat: t.repeat, done_today: taskDoneOn(t, today), due_today: taskOccursOn(t, today) } : { done: !!t.done }),
    ...(t.clientId ? { client: clientName(t.clientId) } : {}), ...(t.notes ? { notes: t.notes.slice(0, 200) } : {}), ...(t.by ? { created_by: t.by } : {}),
  }));

  if (sees(agent, 'clients', 'ads', 'web', 'content', 'money', 'growth', 'sales')) {
    ctx.clients = state.clients.map(c => ({
      id: c.id, name: c.name, status: c.status, services: c.services, monthly_retainer: c.retainer || 0,
      ...(c.since ? { client_since: c.since } : {}), ...(c.adAccountId ? { ad_account_id: c.adAccountId } : {}),
      ...(sees(agent, 'clients') && c.notes ? { notes: c.notes.slice(0, 300) } : {}),
    }));
  }

  if (sees(agent, 'sales', 'growth')) {
    const open = state.leads.filter(l => OPEN_STAGES.includes(l.stage));
    const cutoff = addDays(today, -90);
    const closed = state.leads.filter(l => !OPEN_STAGES.includes(l.stage) && (l.closedAt || l.createdAt || '') >= cutoff);
    const lead = l => ({ id: l.id, name: l.name, ...(l.business ? { business: l.business } : {}), source: l.source, ...(l.service ? { wants: l.service } : {}),
      stage: l.stage, ...(l.value ? { value: l.value, per_month: !!l.monthly } : {}), ...(l.followUp ? { follow_up: l.followUp } : {}),
      added: l.createdAt, ...(l.closedAt ? { closed: l.closedAt } : {}), ...(l.phone ? { phone: l.phone } : {}), ...(l.notes ? { notes: l.notes.slice(-400) } : {}) });
    ctx.leads_open = open.slice(-150).map(lead);
    ctx.leads_closed_last_90_days = closed.slice(-80).map(lead);
    const last14 = {}; for (let i = 13; i >= 0; i--) { const d = addDays(today, -i); if (state.outreach[d]) last14[d] = state.outreach[d]; }
    ctx.outreach = { daily_target: state.settings.outreachTarget, messages_sent_by_day_last_14_days: last14 };
  }

  if (sees(agent, 'ads', 'clients', 'growth', 'sales')) {
    const since = addDays(today, -30);
    ctx.logged_ad_results_last_30_days = (state.results || []).filter(r => r.date >= since).slice(-200).map(r => ({ date: r.date, client: clientName(r.clientId), platform: r.platform, leads: r.leads, ...(r.spend ? { spend: r.spend } : {}), ...(r.note ? { note: r.note } : {}) }));
  }
  if (sees(agent, 'ads', 'clients', 'growth')) {
    if (!ads || !Array.isArray(ads.accounts)) ctx.ads = { note: 'No ad data has been synced yet.' };
    else {
      const w = ads.windows || {};
      ctx.ads = {
        synced_at: ads.syncedAt, last_7_days: w.d7, previous_7_days: w.prev7, last_30_days: w.d30,
        note: 'results = leads from lead forms plus message conversations started. cost_per_result is spend / results.',
        accounts: ads.accounts.map(a => {
          const linked = state.clients.find(c => c.adAccountId === a.id);
          if (a.status !== 'ok') return { name: a.business || a.name, ad_account_name: a.name, status: a.status, ...(a.note ? { note: a.note } : {}), ...(linked ? { client: linked.name } : {}) };
          const s = (x, win) => { const v = sumAds(a, win.since, win.until); return { spend: r2(v.spend), results: v.results, cost_per_result: r2(v.cpr), clicks: v.clicks, ctr_pct: r2(v.ctr) }; };
          return { name: a.business || a.name, ad_account_name: a.name, currency: a.currency, ...(linked ? { client: linked.name } : {}),
            last_7_days: s(a, w.d7), previous_7_days: s(a, w.prev7), last_30_days: s(a, w.d30),
            campaigns_last_7_days: (a.campaigns || []).slice(0, 5).map(c => ({ name: c.name, status: c.status, spend: c.spend7, results: c.results7, result_type: c.resultType, cost_per_result: c.costPerResult7 })) };
        }),
      };
    }
  }

  if (sees(agent, 'money', 'growth')) {
    const ym = monthOf(today), prev = addMonths(ym, -1);
    const a = monthMoney(state, ym), b = monthMoney(state, prev);
    ctx.money = {
      this_month: { month: ym, income: r2(a.income), spending: r2(a.spend), profit: r2(a.profit), by_category: a.byCat, goal: state.settings.goals[ym] || null },
      last_month: { month: prev, income: r2(b.income), spending: r2(b.spend), profit: r2(b.profit) },
      monthly_retainers_from_active_clients: monthlyRetainers(state),
      entries_this_month: state.money.filter(m => monthOf(m.date) === ym).slice(-120).map(m => ({ date: m.date, type: m.type, amount: m.amount, category: m.category, ...(m.note ? { note: m.note } : {}), ...(m.clientId ? { client: clientName(m.clientId) } : {}) })),
    };
  }

  if (sees(agent, 'growth')) ctx.ideas = state.ideas.filter(i => i.status !== 'dropped').slice(-60).map(i => ({ title: i.title, impact: i.impact, status: i.status }));
  if (agent.id === 'manager') {
    ctx.habits = state.habits.map(h => ({ name: h.name, done_today: !!(h.log && h.log[today]), streak_days: habitStreak(h, today) }));
    ctx.latest_reports = state.reports.slice(-3).map(r => ({ kind: r.kind, date: r.date, headline: r.headline }));
  }
  const notes = state.notes.filter(n => agent.id === 'manager' || n.by === agent.id).slice(-12);
  if (notes.length) ctx.saved_notes = notes.map(n => ({ title: n.title, saved: (n.createdAt || '').slice(0, 10), text: n.body.slice(0, 400) }));
  return ctx;
}

/* ---------- running a tool ---------- */
function toolToOps(state, agent, name, input, today) {
  const i = input && typeof input === 'object' ? input : {};
  const findClient = n => { if (!n) return null; const q = String(n).toLowerCase().trim(); return state.clients.find(c => c.name.toLowerCase() === q) || state.clients.find(c => c.name.toLowerCase().includes(q) || q.includes(c.name.toLowerCase())) || null; };
  const now = new Date().toISOString();
  switch (name) {
    case 'add_task': {
      if (!i.title || !isYmd(i.date)) return { error: 'A task needs a title and a date in YYYY-MM-DD form.' };
      const c = findClient(i.client_name), id = newId('t');
      const item = { id, title: i.title, date: i.date, time: i.time || '', area: i.area, priority: i.priority || 2, est: i.est_hours || 0, notes: i.notes || '', repeat: i.repeat || 'none', clientId: c ? c.id : '', by: agent.id, createdAt: now };
      return { ops: [{ t: 'upsert', c: 'tasks', item }], say: `Added task ${id}: "${i.title}" on ${i.date}` + (i.client_name && !c ? ` (no client called "${i.client_name}" exists, so it is not linked to one)` : ''), label: 'Added task: ' + i.title };
    }
    case 'update_task': {
      const t = state.tasks.find(x => x.id === i.task_id);
      if (!t) return { error: 'No task with that id.' };
      if (i.date !== undefined && !isYmd(i.date)) return { error: 'Date must be YYYY-MM-DD.' };
      const item = { id: t.id };
      for (const [k, to] of [['title', 'title'], ['date', 'date'], ['time', 'time'], ['area', 'area'], ['priority', 'priority'], ['est_hours', 'est'], ['notes', 'notes']]) if (i[k] !== undefined) item[to] = i[k];
      return { ops: [{ t: 'upsert', c: 'tasks', item }], say: `Updated task ${t.id}.`, label: 'Updated task: ' + (i.title || t.title) };
    }
    case 'complete_task': {
      const t = state.tasks.find(x => x.id === i.task_id);
      if (!t) return { error: 'No task with that id.' };
      const on = i.done !== false;
      return { ops: [{ t: 'taskDone', id: t.id, date: isYmd(i.date) ? i.date : today, on }], say: `Marked "${t.title}" ${on ? 'done' : 'not done'}.`, label: (on ? 'Ticked off: ' : 'Unticked: ') + t.title };
    }
    case 'delete_task': {
      const t = state.tasks.find(x => x.id === i.task_id);
      if (!t) return { error: 'No task with that id.' };
      if (t.by !== agent.id) return { error: 'You can only delete tasks you created. Ask the owner to delete this one on the board.' };
      return { ops: [{ t: 'del', c: 'tasks', id: t.id }], say: `Deleted task "${t.title}".`, label: 'Deleted task: ' + t.title };
    }
    case 'add_lead': {
      if (!i.name) return { error: 'A lead needs a name.' };
      const id = newId('l');
      const item = { id, name: i.name, business: i.business || '', phone: i.phone || '', email: i.email || '', source: i.source || 'Other', service: i.service || '', stage: 'new', value: i.value || 0, monthly: !!i.monthly, followUp: isYmd(i.follow_up) ? i.follow_up : '', notes: i.notes || '', createdAt: today, by: agent.id };
      return { ops: [{ t: 'upsert', c: 'leads', item }], say: `Added lead ${id}: ${i.name}.`, label: 'Added lead: ' + i.name };
    }
    case 'update_lead': {
      const l = state.leads.find(x => x.id === i.lead_id);
      if (!l) return { error: 'No lead with that id.' };
      const item = { id: l.id };
      if (i.stage) { item.stage = i.stage; item.closedAt = OPEN_STAGES.includes(i.stage) ? '' : today; }
      if (i.follow_up !== undefined) item.followUp = isYmd(i.follow_up) ? i.follow_up : '';
      if (i.value !== undefined) item.value = i.value;
      if (i.monthly !== undefined) item.monthly = !!i.monthly;
      if (i.add_note) item.notes = ((l.notes ? l.notes + '\n' : '') + today + ': ' + i.add_note).slice(-2000);
      return { ops: [{ t: 'upsert', c: 'leads', item }], say: `Updated lead ${l.name}.`, label: 'Updated lead: ' + l.name };
    }
    case 'log_money': {
      if (!isYmd(i.date) || !(Number(i.amount) > 0)) return { error: 'Needs a date (YYYY-MM-DD) and a positive amount.' };
      const c = findClient(i.client_name), id = newId('m');
      return { ops: [{ t: 'upsert', c: 'money', item: { id, date: i.date, type: i.type, amount: i.amount, category: i.category, note: i.note || '', clientId: c ? c.id : '', by: agent.id } }], say: `Logged ${i.type === 'out' ? 'spending' : 'income'} of ${i.amount} on ${i.date}.`, label: `Logged ${i.type === 'out' ? 'spending' : 'income'}: €${i.amount}` };
    }
    case 'add_idea': {
      if (!i.title) return { error: 'An idea needs a title.' };
      return { ops: [{ t: 'upsert', c: 'ideas', item: { id: newId('i'), title: i.title, why: i.why || '', impact: i.impact || 'medium', status: 'idea', by: agent.id, createdAt: now } }], say: 'Saved the idea to the Growth tab.', label: 'Saved idea: ' + i.title };
    }
    case 'log_ad_results': {
      const c = findClient(i.client_name);
      if (!c) return { error: 'No client with that name. Check the snapshot.' };
      if (!isYmd(i.date)) return { error: 'Date must be YYYY-MM-DD.' };
      return { ops: [{ t: 'upsert', c: 'results', item: { id: newId('r'), date: i.date, clientId: c.id, platform: i.platform || 'google', leads: i.leads || 0, spend: i.spend || 0, note: i.note || '', by: agent.id } }], say: `Logged ${i.leads} leads for ${c.name} on ${i.date}.`, label: `Logged ${i.leads} leads for ${c.name}` };
    }
    case 'create_call_sheet': {
      const rows = Array.isArray(i.rows) ? i.rows.filter(r => r && r.name) : [];
      if (!rows.length) return { error: 'A call sheet needs at least one business.' };
      const id = newId('s'), link = (ctxHost || '') + '/sheet.html?id=' + id;
      const ops = [{ t: 'upsert', c: 'sheets', item: { id, title: i.title || 'Call sheet', intro: i.intro || '', message: i.message || '', rows, by: agent.id, createdAt: now } }];
      if (i.also_add_as_leads) for (const r of rows) {
        if (state.leads.some(l => l.name.toLowerCase() === String(r.name).toLowerCase())) continue;
        ops.push({ t: 'upsert', c: 'leads', item: { id: newId('l'), name: r.name, business: r.name, phone: r.phone || '', source: 'Web search', stage: 'new', notes: [r.area, r.website, r.note].filter(Boolean).join(' · '), createdAt: today, followUp: today, by: agent.id } });
      }
      return { ops, say: `Call sheet ready with ${rows.length} businesses. Give the owner this link exactly: ${link}`, label: `Made call sheet: ${i.title || 'Call sheet'} (${rows.length})` };
    }
    case 'request_feature': {
      if (!i.text) return { error: 'Say what to build.' };
      return { ops: [{ t: 'upsert', c: 'requests', item: { id: newId('q'), text: i.text, status: 'new', by: agent.id, createdAt: now } }], say: 'Added to Build requests in the Brain tab.', label: 'Build request: ' + String(i.text).slice(0, 60) };
    }
    case 'save_note': {
      if (!i.title || !i.body) return { error: 'A note needs a title and text.' };
      return { ops: [{ t: 'upsert', c: 'notes', item: { id: newId('n'), title: i.title, body: i.body, by: agent.id, createdAt: now } }], say: 'Saved to Reports > Research.', label: 'Saved note: ' + i.title };
    }
    case 'set_week_focus': {
      if (agent.id !== 'manager') return { error: 'Only the Manager sets the focus.' };
      return { ops: [{ t: 'set', k: 'focus', v: i.text || '' }], say: 'Focus updated.', label: 'Set this week\'s focus' };
    }
    case 'save_report': {
      if (agent.id !== 'manager') return { error: 'Only the Manager writes reports.' };
      const kind = ['daily', 'weekly', 'monthly'].includes(i.kind) ? i.kind : 'daily';
      const old = state.reports.filter(r => r.kind === kind && r.date === today).map(r => ({ t: 'del', c: 'reports', id: r.id }));
      return { ops: [...old, { t: 'upsert', c: 'reports', item: { id: newId('r'), kind, date: today, headline: i.headline || '', summary: i.summary || '', actions: i.actions || [], by: agent.id, createdAt: now } }], say: `Saved the ${kind} report.`, label: `Wrote the ${kind} report` };
    }
    default: return { error: 'Unknown tool.' };
  }
}

async function saveOps(ops) {
  return normalise(await updateDoc('state', emptyState, raw => {
    const s = normalise(raw); Object.assign(raw, s);
    if (!applyOps(raw, ops)) return false;
    raw.rev = (raw.rev || 0) + 1; raw.updatedAt = new Date().toISOString();
  }));
}

/* ---------- chat ---------- */
export async function loadChat(agentId) { const d = await readDoc('chat-' + agentId); return d && Array.isArray(d.data.messages) ? d.data.messages : []; }

/** Runs one owner message through an agent. Returns { reply, actions, state, history }. */
let ctxHost = '';
export async function runChat({ req, agentId, text, today }) {
  ctxHost = 'https://' + (req.headers['x-forwarded-host'] || req.headers.host);
  const agent = agentById(agentId);
  if (!agent) return { error: 'No such agent.', status: 400 };
  const ai = aiClient(req);
  if (!ai) return { error: 'The agents are not switched on yet. Add an Anthropic API key (ANTHROPIC_API_KEY) to this site\'s settings in Vercel, then redeploy.', status: 503, code: 'no_ai' };

  let state = normalise((await readDoc('state'))?.data);
  const ads = (await readDoc('ads'))?.data || null;
  const history = await loadChat(agent.id);

  const messages = history.slice(-HISTORY_SENT).map(m => ({ role: m.role, content: m.text }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  messages.push({ role: 'user', content: `<hq_data>\n${JSON.stringify(buildContext(state, ads, agent, today))}\n</hq_data>\n\n${text}` });

  // Vercel's AI Gateway passes on only the older web tools (newer ones are dropped without an error) and rejects
  // country IE in user_location, so the gateway route gets those; a direct Anthropic key gets the newest.
  const WEB = ai.direct ? [
    [{ type: 'web_search_20260318', name: 'web_search', max_uses: 10, user_location: { type: 'approximate', country: 'IE', city: 'Dublin', timezone: 'Europe/Dublin' } },
     { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 6 }],
    [{ type: 'web_search_20250305', name: 'web_search', max_uses: 10 }],
    [],
  ] : [
    [{ type: 'web_search_20250305', name: 'web_search', max_uses: 10 }, { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 6 }],
    [{ type: 'web_search_20250305', name: 'web_search', max_uses: 10 }],
    [],
  ];
  let webLevel = 0;
  const base = () => ({
    model: ai.model, max_tokens: 12000,
    system: [{ type: 'text', text: systemPrompt(agent, state.settings.ownerName), cache_control: { type: 'ephemeral' } }],
    tools: [...toolsFor(agent), ...WEB[webLevel]], output_config: { effort: 'low' },
  });
  const ask = async () => {
    for (;;) {
      const b = base();
      try {
        if (ai.direct) {
          // Direct to Anthropic: opt in to the server-side fallback so a declined request is retried on another model.
          try { return await ai.client.beta.messages.create({ ...b, messages, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }); }
          catch (e) { if (!(e instanceof Anthropic.BadRequestError)) throw e; }
        }
        try { return await ai.client.messages.create({ ...b, messages }); }
        catch (e) {
          if (!(e instanceof Anthropic.BadRequestError)) throw e;
          console.error('claude rejected the full request, retrying lean:', e.message);
          return await ai.client.messages.create({ model: b.model, max_tokens: b.max_tokens, system: b.system[0].text, tools: b.tools, messages });
        }
      } catch (e) {
        // The route may not offer the newest web tools: step down to older ones, then none.
        if (e instanceof Anthropic.BadRequestError && webLevel < WEB.length - 1 && /web_|tool/i.test(String(e.message))) { console.error('web tools rejected, stepping down:', e.message); webLevel++; continue; }
        throw e;
      }
    }
  };
  const texts = [];

  const actions = [];
  let reply = '';
  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const res = await ask();
      const now = res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
      if (now) texts.push(now);
      const said = texts.join('\n\n').trim();
      if (res.content.some(b => b.type === 'server_tool_use' && b.name === 'web_search') && !actions.includes('Searched the web')) actions.unshift('Searched the web');
      if (res.stop_reason === 'refusal') { reply = said || 'I can\'t help with that one.'; break; }
      if (res.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: res.content }); continue; }
      const calls = res.content.filter(b => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || !calls.length) {
        reply = said || (res.stop_reason === 'max_tokens' ? 'That answer ran too long. Ask me for a shorter version.' : 'Done.');
        break;
      }
      messages.push({ role: 'assistant', content: res.content });
      const results = [];
      for (const call of calls) {
        const out = toolToOps(state, agent, call.name, call.input, today);
        if (out.error) { results.push({ type: 'tool_result', tool_use_id: call.id, content: out.error, is_error: true }); continue; }
        state = await saveOps(out.ops);
        actions.push(out.label);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: out.say });
      }
      messages.push({ role: 'user', content: results });
      if (turn === MAX_TURNS - 1) reply = said || 'I made those changes.';
    }
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.error('claude error', ai.direct ? 'direct' : 'gateway', e.status, e.message);
    const detail = String(e.message || '').slice(0, 400);
    const kind = e instanceof Anthropic.APIError ? (e.error?.error?.type || e.error?.type || '') : '';
    if (!ai.direct && (kind === 'no_providers_available' || /free tier/i.test(detail))) return { error: 'Your card is on Vercel, but the free AI credit does not include Claude. In Vercel, open AI Gateway and tap "Buy Paid AI Gateway Credit" (€5–10 lasts a long time), then message me again.', status: 502, code: 'ai_credit', detail };
    if (!ai.direct && (kind === 'customer_verification_required' || e instanceof Anthropic.PermissionDeniedError)) return { error: 'The agents are built and ready, but Vercel will not run them until there is a card on your Vercel account. In Vercel, open AI Gateway and add a card (it comes with free credit), or add an Anthropic API key called ANTHROPIC_API_KEY to this project. Then message me again.', status: 502, code: 'ai_card', detail };
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: ai.direct ? 'The agents could not sign in to Claude. Check the Anthropic API key in Vercel.' : 'Vercel\'s AI Gateway turned the agents away. Check AI Gateway in your Vercel account.', status: 502, code: 'ai_auth', detail };
    if (e instanceof Anthropic.RateLimitError) return { error: 'Claude is busy or out of credit right now. Try again in a minute.', status: 429, code: 'ai_limit' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'Could not reach Claude. Try again.', status: 504, code: 'ai_net' };
    if (e instanceof Anthropic.APIError) return { error: e.status === 402 ? 'The AI account is out of credit.' : 'Claude returned an error. Try again.', status: 502, code: 'ai_error', detail };
    throw e;
  }

  const at = new Date().toISOString();
  const saved = await updateDoc('chat-' + agent.id, () => ({ messages: [] }), d => {
    d.messages = [...(Array.isArray(d.messages) ? d.messages : []), { role: 'user', text, at }, { role: 'assistant', text: reply, at, ...(actions.length ? { actions } : {}) }].slice(-HISTORY_KEPT);
  });
  if (actions.length) state = normalise((await readDoc('state'))?.data);
  return { reply, actions, state, history: saved.messages };
}
