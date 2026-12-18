/* ALM Lab HQ — the screens: Board, Reports, Leads, Clients, Ads, Money, Growth. */
import {
  AREAS, LEAD_STAGES, OPEN_STAGES, SERVICES, newId, addDays, weekDays, monthOf, addMonths, daysBetween,
  tasksOn, taskDoneOn, habitStreak, monthMoney, monthlyRetainers, sumAds,
} from './shared/core.js';
import { invoicesSection, proposalsSection } from './docs.js';
import { S, esc, today, money, count, hours, dShort, dLong, dWeekday, monthName, stamp, change, commit, render, on, toast, openSheet, api, $ } from './lib.js';

const areaOf = id => AREAS.find(a => a.id === id) || AREAS[AREAS.length - 1];
const clientOf = id => S.data.clients.find(c => c.id === id);
const stageOf = id => LEAD_STAGES.find(s => s.id === id) || LEAD_STAGES[0];
const tile = (v, l, d) => `<div class="tile"><div class="v">${v}</div><div class="l">${l}</div>${d ? `<div class="d">${d}</div>` : ''}</div>`;
const REPEAT = { none: '', daily: 'Daily', weekdays: 'Weekdays', weekly: 'Weekly' };
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const HABIT_COLORS = [['#f5b83d', 'Amber'], ['#35e15d', 'Green'], ['#5aa9ff', 'Blue'], ['#ff7ab8', 'Pink'], ['#b48cff', 'Purple'], ['#9aa3ad', 'Grey']];

/* =====================================================================  BOARD  */
function taskRow(t, date) {
  const done = taskDoneOn(t, date), a = areaOf(t.area), c = clientOf(t.clientId);
  const meta = [t.time, REPEAT[t.repeat || 'none'] && '↻ ' + REPEAT[t.repeat], t.est ? 'Est. ' + hours(t.est) : '', c ? esc(c.name) : '', a.label].filter(Boolean).join(' · ');
  return `<div class="task ${done ? 'done' : ''}" style="--c:${a.color}">
    <button class="checkbtn" data-act="task-toggle" data-id="${t.id}" data-date="${date}" aria-label="${done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}"><span class="check ${done ? 'on' : ''}">${done ? '✓' : ''}</span></button>
    <button class="task-body" data-act="task-edit" data-id="${t.id}">
      <div class="task-title"><span class="prio p${t.priority}" title="Priority ${t.priority}">${t.priority}</span>${esc(t.title)}</div>
      <div class="task-meta">${meta}</div>${t.notes ? `<div class="task-note">${esc(t.notes.slice(0, 120))}</div>` : ''}
    </button></div>`;
}

function boardView() {
  const st = S.data, t = today(), days = weekDays(S.week), thisWeek = days.includes(t);
  const pass = task => S.filter === 'all' || task.area === S.filter;
  let planned = 0, open = 0;
  const perDay = days.map(d => { const list = tasksOn(st, d).filter(pass); list.forEach(x => { planned += x.est || 0; if (!taskDoneOn(x, d)) open++; }); return list; });
  const overdue = thisWeek ? st.tasks.filter(x => (x.repeat || 'none') === 'none' && x.date && x.date < days[0] && !x.done && pass(x)).sort((a, b) => a.date.localeCompare(b.date)) : [];

  const habits = st.habits.map(h => `<div class="habit">
      <button class="habit-head" data-act="habit-edit" data-id="${h.id}"><span class="habit-bar" style="background:${esc(h.color)}"></span><span class="habit-name">${esc(h.name)}</span><span class="habit-streak">Streak: ${habitStreak(h, t)} day${habitStreak(h, t) === 1 ? '' : 's'}</span></button>
      <div class="days">${days.map((d, i) => { const onn = !!(h.log && h.log[d]); return `<div class="day-col"><span class="lt ${d === t ? 'today' : ''}">${LETTERS[i]}</span>
        <button class="ringbtn" data-act="habit-toggle" data-id="${h.id}" data-date="${d}" aria-pressed="${onn}" aria-label="${esc(h.name)}, ${dLong(d)}"><span class="ring ${onn ? 'on' : d <= t ? 'live' : ''}" style="--c:${esc(h.color)}">${onn ? '✓' : ''}</span></button></div>`; }).join('')}</div>
    </div>`).join('');

  return `
    <section class="hero"><div><div class="eyebrow">This week's focus</div><h2>${esc(st.settings.focus) || 'Set one thing to win this week'}</h2></div><button class="btn" data-act="focus-edit">Edit</button></section>
    <div class="weeknav"><button class="navbtn" data-act="week" data-d="-7" aria-label="Previous week">‹</button><div class="mid">${dShort(days[0])} – ${dShort(days[6])}</div><button class="navbtn" data-act="week" data-d="7" aria-label="Next week">›</button><button class="btn primary" data-act="week" data-d="0">Today</button></div>
    <p class="muted" style="margin:-4px 2px">Planned this week: ${hours(planned)} · Open tasks this week: ${open}</p>
    <div class="chips" role="group" aria-label="Filter by area"><button class="chip" data-act="filter" data-f="all" aria-pressed="${S.filter === 'all'}">All</button>${AREAS.map(a => `<button class="chip" data-act="filter" data-f="${a.id}" aria-pressed="${S.filter === a.id}"><span class="dot" style="background:${a.color}"></span>${a.label}</button>`).join('')}</div>
    <section class="card"><div class="card-head"><h2>Habits</h2><button class="plus" data-act="habit-add" aria-label="Add a habit">+</button></div>${habits || '<p class="empty">No habits yet. Add the two or three things you want to do every day.</p>'}</section>
    ${overdue.length ? `<section class="card"><div class="card-head"><div><div class="dayname">Carried over</div><div class="small muted">${overdue.length} unfinished from earlier</div></div></div>${overdue.slice(0, 12).map(x => taskRow(x, x.date)).join('')}</section>` : ''}
    ${days.map((d, i) => `<section class="card daycard ${d === t ? 'today' : ''}" ${d === t ? 'id="today-card"' : ''}>
        <div class="card-head"><div><div class="dayname">${dWeekday(d)}${d === t ? ' · Today' : ''}</div><div class="small muted">${dShort(d)}${perDay[i].length ? ' · Planned: ' + hours(perDay[i].reduce((s, x) => s + (x.est || 0), 0)) : ''}</div></div><button class="plus" data-act="task-add" data-date="${d}" aria-label="Add a task on ${dLong(d)}">+</button></div>
        ${perDay[i].map(x => taskRow(x, d)).join('') || '<p class="empty">Nothing planned.</p>'}</section>`).join('')}`;
}

function taskSheet(task, date) {
  const isNew = !task;
  const t = task || { title: '', date: date || today(), time: '', area: S.filter !== 'all' ? S.filter : 'clients', priority: 2, est: '', repeat: 'none', clientId: '', notes: '' };
  openSheet({
    title: isNew ? 'New task' : 'Edit task',
    fields: [
      { name: 'title', label: 'What needs doing', value: t.title, required: true, placeholder: 'e.g. Send proposal to Sam' },
      [{ name: 'date', label: 'Day', type: 'date', value: t.date, required: true }, { name: 'time', label: 'Time (optional)', type: 'time', value: t.time }],
      { name: 'area', label: 'Area', type: 'select', value: t.area, options: AREAS.map(a => [a.id, a.label]) },
      { name: 'priority', label: 'Priority', type: 'seg', value: t.priority, options: [[1, '1 · Must'], [2, '2 · Should'], [3, '3 · Nice']] },
      [{ name: 'est', label: 'Hours it will take', type: 'number', step: '0.25', value: t.est || '' }, { name: 'repeat', label: 'Repeats', type: 'select', value: t.repeat || 'none', options: [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekly', 'Every week']] }],
      { name: 'clientId', label: 'Client (optional)', type: 'select', value: t.clientId || '', options: [['', 'No client'], ...S.data.clients.map(c => [c.id, c.name])] },
      { name: 'notes', label: 'Notes', type: 'textarea', value: t.notes },
    ],
    onSubmit(v) { commit({ t: 'upsert', c: 'tasks', item: { id: isNew ? newId('t') : t.id, ...v, priority: Number(v.priority) || 2, est: Number(v.est) || 0, ...(isNew ? { by: 'you', createdAt: new Date().toISOString() } : {}) } }); },
    onDelete: isNew ? null : () => { commit({ t: 'del', c: 'tasks', id: t.id }); toast('Task deleted'); },
  });
}
on('task-add', el => taskSheet(null, el.dataset.date));
on('task-edit', el => { const t = S.data.tasks.find(x => x.id === el.dataset.id); if (t) taskSheet(t); });
on('task-toggle', el => { const t = S.data.tasks.find(x => x.id === el.dataset.id); if (t) commit({ t: 'taskDone', id: t.id, date: el.dataset.date, on: !taskDoneOn(t, el.dataset.date) }); });
on('week', el => { const d = Number(el.dataset.d); S.week = d ? addDays(S.week, d) : today(); render(); });
on('filter', el => { S.filter = el.dataset.f; render(); });
on('focus-edit', () => openSheet({ title: "This week's focus", intro: 'One line. The thing that makes this week a win.', fields: [{ name: 'focus', label: 'Focus', value: S.data.settings.focus, placeholder: 'e.g. Sign two new roofing clients' }], onSubmit(v) { commit({ t: 'set', k: 'focus', v: v.focus }); } }));
function habitSheet(h) {
  openSheet({
    title: h ? 'Edit habit' : 'New habit',
    fields: [{ name: 'name', label: 'Habit', value: h ? h.name : '', required: true, placeholder: 'e.g. Reply to every new lead' }, { name: 'color', label: 'Colour', type: 'seg', value: h ? h.color : '#35e15d', options: HABIT_COLORS }],
    onSubmit(v) { commit({ t: 'upsert', c: 'habits', item: { id: h ? h.id : newId('h'), name: v.name, color: v.color || '#35e15d' } }); },
    onDelete: h ? () => commit({ t: 'del', c: 'habits', id: h.id }) : null,
  });
}
on('habit-add', () => habitSheet(null));
on('habit-edit', el => habitSheet(S.data.habits.find(h => h.id === el.dataset.id)));
on('habit-toggle', el => { const h = S.data.habits.find(x => x.id === el.dataset.id); if (h) commit({ t: 'habit', id: h.id, date: el.dataset.date, on: !(h.log && h.log[el.dataset.date]) }); });

/* =====================================================================  shared numbers  */
function adsTotals(win) {
  const o = { spend: 0, results: 0, clicks: 0, impressions: 0, accounts: 0 };
  if (!S.ads || !win) return o;
  for (const a of S.ads.accounts) { if (a.status !== 'ok') continue; const v = sumAds(a, win.since, win.until); if (v.spend > 0) o.accounts++; o.spend += v.spend; o.results += v.results; o.clicks += v.clicks; o.impressions += v.impressions; }
  o.cpr = o.results ? o.spend / o.results : null;
  return o;
}
/** Best display name for an ad account: your client's name if linked, else the fuller of Meta's two names. */
const acctName = a => { const c = S.data.clients.find(x => x.adAccountId === a.id); if (c) return c.name; const b = a.business || '', n = a.name || ''; return b.length >= n.length ? b : n; };
/** Ad accounts that look like they need attention, worst first. */
function adAlerts() {
  if (!S.ads || !S.ads.windows) return [];
  const w = S.ads.windows, out = [];
  for (const a of S.ads.accounts) {
    if (a.status !== 'ok') continue;
    const now = sumAds(a, w.d7.since, w.d7.until), before = sumAds(a, w.prev7.since, w.prev7.until);
    if (now.spend >= 40 && now.results === 0) out.push({ weight: now.spend * 2, title: `Check ${acctName(a)}'s ads`, why: `${money(now.spend)} spent in the last 7 days with no leads.` });
    else if (now.cpr && before.cpr && before.results >= 3 && now.cpr > before.cpr * 1.4) out.push({ weight: now.spend, title: `Look at ${acctName(a)}'s cost per lead`, why: `It went from ${money(before.cpr)} to ${money(now.cpr)} week on week.` });
    else if (before.spend > 20 && now.spend === 0) out.push({ weight: before.spend / 2, title: `${acctName(a)}'s ads have stopped`, why: `${money(before.spend)} spent the week before, nothing in the last 7 days.` });
  }
  return out.sort((x, y) => y.weight - x.weight);
}
function leadFacts() {
  const t = today(), L = S.data.leads;
  const open = L.filter(l => OPEN_STAGES.includes(l.stage));
  return {
    open, fresh: open.filter(l => l.stage === 'new'),
    due: open.filter(l => l.followUp && l.followUp <= t && l.stage !== 'new'),
    pipeline: open.reduce((s, l) => s + (l.value || 0), 0),
  };
}
/** The rule-based "do these first" list, built only from what is really in the HQ. */
function doFirst() {
  const t = today(), st = S.data, f = leadFacts(), acts = [];
  if (f.fresh.length) acts.push({ title: f.fresh.length === 1 ? `Reply to ${f.fresh[0].name}` : `Reply to ${f.fresh.length} new leads`, why: f.fresh.slice(0, 3).map(l => `${l.name}${l.business ? ' (' + l.business + ')' : ''} · ${l.source}`).join(', ') + (f.fresh.length > 3 ? ' and more' : '') + '. Not contacted yet.', tab: 'leads' });
  for (const l of f.due.sort((a, b) => a.followUp.localeCompare(b.followUp)).slice(0, 3)) acts.push({ title: `Follow up ${l.name}`, why: l.followUp === t ? 'Follow-up is due today.' : `Follow-up was due ${dShort(l.followUp)}.`, tab: 'leads' });
  for (const x of tasksOn(st, t).filter(x => x.priority === 1 && !taskDoneOn(x, t)).slice(0, 3)) acts.push({ title: x.title, why: 'Priority 1 on today\'s board.', tab: 'board' });
  for (const al of adAlerts().slice(0, 2)) acts.push({ ...al, tab: 'ads' });
  const ym = monthOf(t), goal = st.settings.goals[ym];
  if (goal) {
    const inc = monthMoney(st, ym).income, day = Number(t.slice(8)), dim = new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)), 0).getDate();
    const pace = goal * day / dim;
    if (inc < pace * 0.9) acts.push({ title: `Close the gap on ${monthName(ym)}'s goal`, why: `${money(inc)} logged so far. On pace would be ${money(pace)} by today.`, tab: 'money' });
  }
  const sent = st.outreach[t] || 0, target = st.settings.outreachTarget || 0;
  if (target && sent < target) acts.push({ title: `Send ${target - sent} more outreach message${target - sent === 1 ? '' : 's'}`, why: `${sent} of ${target} sent today.`, tab: 'growth' });
  return acts;
}

/* =====================================================================  REPORTS  */
function reportsView() {
  const tabs = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['research', 'Research']];
  const body = { daily: dailyReport, weekly: weeklyReport, monthly: monthlyReport, research: researchList }[S.reportTab]();
  return `<div class="chips" role="group" aria-label="Report">${tabs.map(([id, l]) => `<button class="chip" data-act="report-tab" data-r="${id}" aria-pressed="${S.reportTab === id}">${l}</button>`).join('')}</div>${body}`;
}
on('report-tab', el => { S.reportTab = el.dataset.r; render(); });
on('go', el => { S.tab = el.dataset.tab; if (el.dataset.agent) S.openAgent = el.dataset.agent; if (el.dataset.ask) S.askAgent = el.dataset.ask; render(); scrollTo(0, 0); });

const savedReport = (kind, date) => S.data.reports.filter(r => r.kind === kind && r.date === date).pop();
function writtenBlock(r) {
  return r ? `<p class="small muted" style="margin-top:10px">${esc(r.summary)}</p><p class="small dim" style="margin-top:6px">Written by the Manager agent, ${stamp(r.createdAt)}.</p>` : '';
}
function actionsBlock(list) {
  if (!list.length) return '<p class="empty">Nothing urgent right now.</p>';
  return `<div class="numlist">${list.map(a => `<div class="it"><span class="n"></span><div><div class="li-title">${esc(a.title)}</div><div class="li-sub">${esc(a.why)}</div>${a.tab ? `<button class="linkbtn" data-act="go" data-tab="${a.tab}">Open ${a.tab[0].toUpperCase() + a.tab.slice(1)}</button>` : ''}</div></div>`).join('')}</div>`;
}
const askManager = (label, q) => `<button class="btn" data-act="go" data-tab="studio" data-agent="manager" data-ask="${esc(q)}">${label}</button>`;

function dailyReport() {
  const t = today(), st = S.data, f = leadFacts(), acts = doFirst(), rep = savedReport('daily', t);
  const todays = tasksOn(st, t), doneToday = todays.filter(x => taskDoneOn(x, t)).length;
  const ym = monthOf(t), inc = monthMoney(st, ym).income, goal = st.settings.goals[ym];
  let adDay = null;
  if (S.ads && S.ads.windows) { const d = S.ads.windows.d7.until; adDay = { d, ...adsTotals({ since: d, until: d }) }; }
  const headline = rep ? rep.headline
    : f.fresh.length ? `${f.fresh.length} new lead${f.fresh.length === 1 ? ' is' : 's are'} waiting for a first reply`
    : f.due.length ? `${f.due.length} follow-up${f.due.length === 1 ? ' is' : 's are'} due`
    : acts.length ? acts[0].title + '. ' + acts[0].why
    : todays.length ? `Nothing urgent. ${todays.length - doneToday} task${todays.length - doneToday === 1 ? '' : 's'} left on today's board`
    : 'Nothing urgent and nothing planned today';
  return `<section class="card">
      <div class="eyebrow">Daily report · ${dLong(t)}</div>
      <h2 style="font-size:26px;line-height:1.2;margin-top:8px">${esc(headline)}</h2>${writtenBlock(rep)}
      <div class="tiles" style="margin-top:16px">
        ${tile(`${doneToday}/${todays.length}`, 'Tasks done today')}
        ${tile(count(f.fresh.length), 'New leads not replied to yet')}
        ${tile(count(f.due.length), 'Follow-ups due today or overdue')}
        ${tile(money(inc), `Income logged in ${monthName(ym)}`, goal ? `Goal: <b>${money(goal)}</b>` : 'No goal set')}
        ${adDay ? tile(money(adDay.spend), `Client ad spend on ${dShort(adDay.d)}`, `${adDay.accounts} account${adDay.accounts === 1 ? '' : 's'} running`) + tile(count(adDay.results), `Leads from client ads on ${dShort(adDay.d)}`, adDay.cpr ? `Cost per lead: <b>${money(adDay.cpr)}</b>` : '') : ''}
      </div></section>
    <section class="card" style="border-left:4px solid var(--green)"><h3>Do these first</h3>${actionsBlock(rep && rep.actions.length ? rep.actions : acts)}</section>
    <div class="row wrap">${S.ai ? askManager(rep ? 'Rewrite today\'s briefing' : 'Ask the Manager to write today\'s briefing', 'Write today\'s daily report and save it.') : ''}</div>`;
}

function weeklyReport() {
  const st = S.data, t = today(), days = weekDays(t), rep = S.data.reports.filter(r => r.kind === 'weekly' && r.date >= days[0] && r.date <= days[6]).pop();
  let total = 0, done = 0, hrs = 0; const byArea = {};
  for (const d of days) for (const x of tasksOn(st, d)) { total++; hrs += x.est || 0; const k = byArea[x.area] = byArea[x.area] || { n: 0, done: 0 }; k.n++; if (taskDoneOn(x, d)) { done++; k.done++; } }
  const inWeek = s => s && s >= days[0] && s <= days[6];
  const added = st.leads.filter(l => inWeek(l.createdAt)), won = st.leads.filter(l => l.stage === 'won' && inWeek(l.closedAt));
  const income = st.money.filter(m => m.type === 'in' && inWeek(m.date)).reduce((s, m) => s + m.amount, 0);
  const w = S.ads && S.ads.windows, a7 = adsTotals(w && w.d7), ap = adsTotals(w && w.prev7);
  return `<section class="card"><div class="eyebrow">Weekly report · ${dShort(days[0])} – ${dShort(days[6])}</div>
      ${rep ? `<h2 style="font-size:24px;line-height:1.2;margin-top:8px">${esc(rep.headline)}</h2>${writtenBlock(rep)}` : ''}
      <div class="tiles" style="margin-top:14px">
        ${tile(`${done}/${total}`, 'Tasks done this week', `Planned: <b>${hours(hrs)}</b>`)}
        ${tile(count(added.length), 'Leads added this week')}
        ${tile(count(won.length), 'Deals won this week', won.length ? `Worth <b>${money(won.reduce((s, l) => s + (l.value || 0), 0))}</b>` : '')}
        ${tile(money(income), 'Income logged this week')}
        ${w ? tile(money(a7.spend), `Client ad spend, ${dShort(w.d7.since)} – ${dShort(w.d7.until)}`, ap.spend ? `Week before: <b>${money(ap.spend)}</b> · ${change(a7.spend, ap.spend)}` : '')
          + tile(count(a7.results), 'Leads from client ads, same 7 days', ap.results ? `Week before: <b>${count(ap.results)}</b> · ${change(a7.results, ap.results)}` : '')
          + tile(a7.cpr ? money(a7.cpr) : '–', 'Cost per lead across client ads', ap.cpr ? `Week before: <b>${money(ap.cpr)}</b>` : '') : ''}
      </div></section>
    ${rep && rep.actions.length ? `<section class="card" style="border-left:4px solid var(--green)"><h3>Do these first</h3>${actionsBlock(rep.actions)}</section>` : ''}
    <section class="card"><h3>Tasks by area this week</h3>${Object.keys(byArea).length ? `<table class="tbl" style="margin-top:6px"><tr><th>Area</th><th>Done</th><th>Planned</th></tr>${AREAS.filter(a => byArea[a.id]).map(a => `<tr><td>${a.label}</td><td>${byArea[a.id].done}</td><td>${byArea[a.id].n}</td></tr>`).join('')}</table>` : '<p class="empty">No tasks on the board this week.</p>'}</section>
    <section class="card"><h3>Habits this week</h3>${st.habits.length ? `<table class="tbl" style="margin-top:6px"><tr><th>Habit</th><th>Days done</th><th>Streak</th></tr>${st.habits.map(h => `<tr><td>${esc(h.name)}</td><td>${days.filter(d => h.log && h.log[d]).length}/7</td><td>${habitStreak(h, t)}</td></tr>`).join('')}</table>` : '<p class="empty">No habits yet.</p>'}</section>
    <div class="row wrap">${S.ai ? askManager('Ask the Manager to write the weekly report', 'Write this week\'s weekly report and save it.') : ''}</div>`;
}

function leadSources(sinceDate) {
  const by = {};
  for (const l of S.data.leads) { if ((l.createdAt || '') < sinceDate) continue; const k = by[l.source || 'Other'] = by[l.source || 'Other'] || { n: 0, won: 0, lost: 0, value: 0 }; k.n++; if (l.stage === 'won') { k.won++; k.value += l.value || 0; } if (l.stage === 'lost') k.lost++; }
  return Object.entries(by).sort((a, b) => b[1].n - a[1].n);
}
const sourcesTable = rows => rows.length ? `<div class="scroll-x"><table class="tbl" style="margin-top:6px"><tr><th>Source</th><th>Leads</th><th>Won</th><th>Close rate</th></tr>${rows.map(([s, k]) => `<tr><td>${esc(s)}</td><td>${k.n}</td><td>${k.won}</td><td>${k.won + k.lost ? Math.round(k.won / (k.won + k.lost) * 100) + '%' : '–'}</td></tr>`).join('')}</table></div>` : '<p class="empty">No leads logged in this period yet.</p>';

function monthlyReport() {
  const st = S.data, ym = monthOf(today()), prev = addMonths(ym, -1), a = monthMoney(st, ym), b = monthMoney(st, prev), goal = st.settings.goals[ym];
  const inMonth = s => s && monthOf(s) === ym;
  const added = st.leads.filter(l => inMonth(l.createdAt)), won = st.leads.filter(l => l.stage === 'won' && inMonth(l.closedAt)), lost = st.leads.filter(l => l.stage === 'lost' && inMonth(l.closedAt));
  const rep = st.reports.filter(r => r.kind === 'monthly' && monthOf(r.date) === ym).pop();
  const w = S.ads && S.ads.windows, a30 = adsTotals(w && w.d30);
  return `<section class="card"><div class="eyebrow">Monthly report · ${monthName(ym)} so far</div>
      ${rep ? `<h2 style="font-size:24px;line-height:1.2;margin-top:8px">${esc(rep.headline)}</h2>${writtenBlock(rep)}` : ''}
      <div class="tiles" style="margin-top:14px">
        ${tile(money(a.income), `Income logged in ${monthName(ym)}`, `${monthName(prev)}: <b>${money(b.income)}</b>${b.income ? ' · ' + change(a.income, b.income) : ''}`)}
        ${tile(money(a.profit), 'Profit (income minus spending)', `Spending: <b>${money(a.spend)}</b>`)}
        ${tile(goal ? Math.round(a.income / goal * 100) + '%' : '–', goal ? `Of the ${money(goal)} goal` : 'No monthly goal set')}
        ${tile(money(monthlyRetainers(st)), 'Monthly retainers from active clients')}
        ${tile(count(added.length), 'Leads added this month')}
        ${tile(count(won.length), 'Deals won this month', won.length + lost.length ? `Close rate: <b>${Math.round(won.length / (won.length + lost.length) * 100)}%</b>` : '')}
        ${w ? tile(money(a30.spend), `Client ad spend, ${dShort(w.d30.since)} – ${dShort(w.d30.until)}`) + tile(count(a30.results), 'Leads from client ads, same 30 days', a30.cpr ? `Cost per lead: <b>${money(a30.cpr)}</b>` : '') : ''}
      </div></section>
    ${rep && rep.actions.length ? `<section class="card" style="border-left:4px solid var(--green)"><h3>Do these first</h3>${actionsBlock(rep.actions)}</section>` : ''}
    <section class="card"><h3>Where this month's leads came from</h3>${sourcesTable(leadSources(ym + '-01'))}</section>
    <div class="row wrap">${S.ai ? askManager('Ask the Manager to write the monthly report', 'Write this month\'s monthly report and save it.') : ''}</div>`;
}

const AGENT_LABEL = { you: 'You', manager: 'Manager', sales: 'Leads agent', ads: 'Ads agent', clients: 'Clients agent', web: 'Web & SEO agent', content: 'Content agent', money: 'Money agent', growth: 'Growth agent', website: 'Website' };
function researchList() {
  const notes = S.data.notes.slice().reverse();
  return `<section class="card"><div class="card-head"><div><h2>Research & notes</h2><p class="small muted">Scripts, plans and write-ups your agents save, plus your own.</p></div><button class="plus" data-act="note-add" aria-label="Add a note">+</button></div>
    ${notes.map(n => `<button class="list-item" data-act="note-open" data-id="${n.id}"><div class="li-title">${esc(n.title)}</div><div class="li-sub">${AGENT_LABEL[n.by] || 'You'} · ${stamp(n.createdAt)}</div><div class="li-sub">${esc(n.body.slice(0, 140))}${n.body.length > 140 ? '…' : ''}</div></button>`).join('') || '<p class="empty">Nothing saved yet. Ask any agent in the Studio to write something and save it.</p>'}</section>`;
}
function noteSheet(n) {
  openSheet({
    title: n ? 'Note' : 'New note',
    fields: [{ name: 'title', label: 'Title', value: n ? n.title : '', required: true }, { name: 'body', label: 'Text', type: 'textarea', value: n ? n.body : '', required: true }],
    onSubmit(v) { commit({ t: 'upsert', c: 'notes', item: { id: n ? n.id : newId('n'), ...v, ...(n ? {} : { by: 'you', createdAt: new Date().toISOString() }) } }); },
    onDelete: n ? () => commit({ t: 'del', c: 'notes', id: n.id }) : null,
  });
  const ta = $('#sheet-root textarea'); if (ta && n) ta.style.minHeight = '46dvh';
}
on('note-add', () => noteSheet(null));
on('note-open', el => noteSheet(S.data.notes.find(n => n.id === el.dataset.id)));

/* =====================================================================  LEADS  */
const SOURCES = ['Website', 'Facebook ad', 'Instagram', 'Google', 'Referral', 'Cold outreach', 'Other'];
const waLink = p => { let d = String(p).replace(/[^0-9+]/g, ''); if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '353' + d.slice(1); return 'https://wa.me/' + d; };

function leadsView() {
  const t = today(), st = S.data, f = leadFacts(), ym = monthOf(t);
  const wonMonth = st.leads.filter(l => l.stage === 'won' && l.closedAt && monthOf(l.closedAt) === ym);
  const counts = { open: f.open.length }; for (const s of LEAD_STAGES) counts[s.id] = st.leads.filter(l => l.stage === s.id).length;
  const shown = st.leads.filter(l => S.leadStage === 'open' ? OPEN_STAGES.includes(l.stage) : l.stage === S.leadStage).sort((a, b) => {
    const ka = a.stage === 'new' ? '0' : a.followUp ? '1' + a.followUp : '9', kb = b.stage === 'new' ? '0' : b.followUp ? '1' + b.followUp : '9';
    return ka.localeCompare(kb) || (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  const card = l => {
    const s = stageOf(l.stage), overdue = l.followUp && l.followUp < t, dueToday = l.followUp === t, idx = OPEN_STAGES.indexOf(l.stage);
    const next = idx >= 0 ? (idx < 2 ? LEAD_STAGES[idx + 1] : null) : null;
    return `<article class="entity">
      <button class="entity-main" data-act="lead-edit" data-id="${l.id}">
        <div class="spread"><h3>${esc(l.name)}</h3><span class="pill ${l.stage === 'won' ? 'good' : l.stage === 'lost' ? 'bad' : l.stage === 'new' ? 'warn' : ''}">${s.label}</span></div>
        <div class="li-sub">${[l.business, l.service, l.source].filter(Boolean).map(esc).join(' · ')}</div>
        <div class="row wrap" style="margin-top:8px;gap:6px">
          ${l.value ? `<span class="pill">${money(l.value)}${l.monthly ? ' / month' : ''}</span>` : ''}
          ${OPEN_STAGES.includes(l.stage) ? (l.followUp ? `<span class="pill ${overdue ? 'bad' : dueToday ? 'warn' : ''}">${overdue ? 'Follow-up overdue · ' + dShort(l.followUp) : dueToday ? 'Follow up today' : 'Follow up ' + dShort(l.followUp)}</span>` : l.stage === 'new' ? '<span class="pill warn">Needs a first reply</span>' : '<span class="pill">No follow-up set</span>') : ''}
          <span class="pill">Added ${l.createdAt ? dShort(l.createdAt) : '–'}</span>
        </div>
        ${l.notes ? `<div class="li-sub" style="margin-top:8px;white-space:pre-wrap">${esc(l.notes.slice(-160))}</div>` : ''}
      </button>
      <div class="entity-actions">
        ${l.phone ? `<a class="btn sm" href="tel:${esc(l.phone.replace(/[^0-9+]/g, ''))}">Call</a><a class="btn sm" href="${esc(waLink(l.phone))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${l.email ? `<a class="btn sm" href="mailto:${esc(l.email)}">Email</a>` : ''}
        ${next ? `<button class="btn sm primary" data-act="lead-stage" data-id="${l.id}" data-s="${next.id}">Mark ${next.label.toLowerCase()}</button>` : ''}
        ${l.stage === 'quoted' ? `<button class="btn sm primary" data-act="lead-stage" data-id="${l.id}" data-s="won">Won</button><button class="btn sm" data-act="lead-stage" data-id="${l.id}" data-s="lost">Lost</button>` : ''}
      </div></article>`;
  };
  return `<div class="tiles">
      ${tile(count(f.open.length), 'Open leads')}
      ${tile(count(f.fresh.length + f.due.length), 'Need a reply or follow-up today')}
      ${tile(money(f.pipeline), 'Value of open leads')}
      ${tile(count(wonMonth.length), `Won in ${monthName(ym)}`, wonMonth.length ? `Worth <b>${money(wonMonth.reduce((s, l) => s + (l.value || 0), 0))}</b>` : '')}
    </div>
    <div class="row"><button class="btn primary" data-act="lead-add">+ Add lead</button><button class="btn" data-act="prop-add">+ Proposal</button></div>
    ${(st.sheets || []).length ? `<section class="card"><h3>Call sheets</h3>${st.sheets.slice().reverse().slice(0, 10).map(sh => { const n = sh.rows.filter(r => r.done).length; return `<a class="list-item" href="/sheet.html?id=${sh.id}" style="color:inherit;text-decoration:none;display:block"><div class="spread"><div class="li-title">${esc(sh.title)}</div><span class="pill ${n === sh.rows.length ? 'good' : ''}">${n}/${sh.rows.length}</span></div><div class="li-sub">${AGENT_LABEL[sh.by] || 'You'} · ${stamp(sh.createdAt)}</div></a>`; }).join('')}</section>` : ''}
    <div class="chips" role="group" aria-label="Stage">${[['open', 'All open'], ...LEAD_STAGES.map(s => [s.id, s.label])].map(([id, l]) => `<button class="chip" data-act="lead-filter" data-s="${id}" aria-pressed="${S.leadStage === id}">${l} <span class="count">${counts[id]}</span></button>`).join('')}</div>
    ${shown.map(card).join('') || `<section class="card"><p class="empty">${st.leads.length ? 'No leads at this stage.' : 'No leads yet. Add one, or wait for the next enquiry from your website: it will land here by itself.'}</p></section>`}
    ${proposalsSection()}`;
}
function leadSheet(l) {
  const isNew = !l; const t = today();
  l = l || { name: '', business: '', phone: '', email: '', source: 'Referral', service: '', stage: 'new', value: '', monthly: true, followUp: '', notes: '' };
  openSheet({
    title: isNew ? 'New lead' : 'Edit lead',
    fields: [
      [{ name: 'name', label: 'Name', value: l.name, required: true, autocomplete: 'off' }, { name: 'business', label: 'Business', value: l.business }],
      [{ name: 'phone', label: 'Phone', type: 'tel', value: l.phone }, { name: 'email', label: 'Email', type: 'email', value: l.email }],
      [{ name: 'source', label: 'Came from', value: l.source, list: { id: 'srcs', options: SOURCES } }, { name: 'service', label: 'Wants', value: l.service, list: { id: 'svcs', options: SERVICES } }],
      { name: 'stage', label: 'Stage', type: 'seg', value: l.stage, options: LEAD_STAGES.map(s => [s.id, s.label]) },
      [{ name: 'value', label: 'Worth (€)', type: 'number', value: l.value || '' }, { name: 'monthly', label: 'That is', type: 'select', value: l.monthly ? '1' : '', options: [['1', 'Per month'], ['', 'One-off']] }],
      { name: 'followUp', label: 'Next follow-up', type: 'date', value: l.followUp },
      { name: 'notes', label: 'Notes', type: 'textarea', value: l.notes },
    ],
    onSubmit(v) {
      const closing = !OPEN_STAGES.includes(v.stage);
      commit({ t: 'upsert', c: 'leads', item: { id: isNew ? newId('l') : l.id, ...v, value: Number(v.value) || 0, monthly: !!v.monthly, closedAt: closing ? (l.closedAt || t) : '', ...(isNew ? { createdAt: t, by: 'you' } : {}) } });
    },
    onDelete: isNew ? null : () => commit({ t: 'del', c: 'leads', id: l.id }),
  });
}
on('lead-add', () => leadSheet(null));
on('lead-edit', el => leadSheet(S.data.leads.find(l => l.id === el.dataset.id)));
on('lead-filter', el => { S.leadStage = el.dataset.s; render(); });
on('lead-stage', el => {
  const l = S.data.leads.find(x => x.id === el.dataset.id); if (!l) return;
  const s = el.dataset.s, t = today(), closing = !OPEN_STAGES.includes(s);
  commit({ t: 'upsert', c: 'leads', item: { id: l.id, stage: s, closedAt: closing ? t : '', followUp: closing ? '' : (l.followUp && l.followUp > t ? l.followUp : addDays(t, 2)) } });
  toast(closing ? (s === 'won' ? 'Won. Nice one.' : 'Marked lost') : `Marked ${stageOf(s).label.toLowerCase()} · follow-up set for ${dShort(addDays(t, 2))}`);
});

/* =====================================================================  CLIENTS  */
function clientsView() {
  const st = S.data, active = st.clients.filter(c => c.status === 'active'), mrr = monthlyRetainers(st), w = S.ads && S.ads.windows;
  const order = { active: 0, paused: 1, ended: 2 };
  const card = c => {
    const acct = c.adAccountId && S.ads ? S.ads.accounts.find(a => a.id === c.adAccountId) : null;
    const v = acct && acct.status === 'ok' && w ? sumAds(acct, w.d7.since, w.d7.until) : null;
    const openTasks = st.tasks.filter(x => x.clientId === c.id && (x.repeat || 'none') === 'none' && !x.done).length;
    return `<article class="entity"><button class="entity-main" data-act="client-edit" data-id="${c.id}">
        <div class="spread"><h3>${esc(c.name)}</h3><span class="pill ${c.status === 'active' ? 'good' : c.status === 'paused' ? 'warn' : ''}">${c.status[0].toUpperCase() + c.status.slice(1)}</span></div>
        <div class="row wrap" style="gap:6px;margin-top:8px">${c.services.map(s => `<span class="pill">${esc(s)}</span>`).join('') || '<span class="pill">No services set</span>'}</div>
        <div class="kv"><div><b>${c.retainer ? money(c.retainer) : '–'}</b><span>Per month</span></div><div><b>${openTasks}</b><span>Open tasks</span></div><div><b>${v ? money(v.spend) : '–'}</b><span>Ad spend, last 7 days</span></div></div>
        ${logged(addDays(today(), -6), today(), c.id).leads ? `<div class="li-sub" style="margin-top:8px;color:var(--green-soft)">${logged(addDays(today(), -6), today(), c.id).leads} leads logged in the last 7 days</div>` : ''}
        ${v ? `<div class="li-sub" style="margin-top:8px">${v.results} lead${v.results === 1 ? '' : 's'} from ads in the last 7 days${v.cpr ? ' · ' + money(v.cpr) + ' each' : ''}</div>` : acct ? `<div class="li-sub" style="margin-top:8px">Ad account: ${acct.status === 'no_spend' ? 'no spend in the last 30 days' : esc(acct.note || 'cannot be read')}</div>` : ''}
      </button>
      <div class="entity-actions">${c.status === 'active' ? `<button class="btn sm" data-act="report-send" data-id="${c.id}">Send monthly report</button><button class="btn sm" data-act="inv-add-client" data-id="${c.id}">Invoice</button>` : ''}</div></article>`;
  };
  return `<div class="tiles">
      ${tile(count(active.length), 'Active clients')}
      ${tile(money(mrr), 'Monthly retainers from active clients')}
      ${tile(active.length ? money(mrr / active.length) : '–', 'Average retainer per active client')}
      ${tile(money(mrr * 12), 'Retainers over 12 months at this rate')}
    </div>
    <div class="row"><button class="btn primary" data-act="client-add">+ Add client</button></div>
    ${st.clients.slice().sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)).map(card).join('') || `<section class="card"><p class="empty">No clients added yet. Add them here with their monthly retainer, or go to Ads and tap "Add as client" on an ad account.</p></section>`}`;
}
function clientSheet(c, preset) {
  const isNew = !c;
  c = c || { name: '', status: 'active', services: [], retainer: '', site: '', adAccountId: '', contact: '', phone: '', since: '', notes: '', ...(preset || {}) };
  const accts = S.ads ? S.ads.accounts.slice().sort((a, b) => acctName(a).localeCompare(acctName(b))).map(a => [a.id, acctName(a) + (a.business && a.name !== a.business ? ' (' + a.name + ')' : '')]) : [];
  openSheet({
    title: isNew ? 'New client' : 'Edit client',
    fields: [
      { name: 'name', label: 'Client name', value: c.name, required: true },
      { name: 'status', label: 'Status', type: 'seg', value: c.status, options: [['active', 'Active'], ['paused', 'Paused'], ['ended', 'Ended']] },
      { name: 'services', label: 'What you do for them', type: 'checks', value: c.services, options: SERVICES },
      [{ name: 'retainer', label: 'Retainer (€ per month)', type: 'number', value: c.retainer || '' }, { name: 'since', label: 'Client since', type: 'date', value: c.since }],
      { name: 'adAccountId', label: 'Facebook ad account', type: 'select', value: c.adAccountId || '', options: [['', 'Not linked'], ...accts] },
      [{ name: 'contact', label: 'Contact name', value: c.contact }, { name: 'phone', label: 'Phone', type: 'tel', value: c.phone }],
      { name: 'site', label: 'Website', value: c.site, placeholder: 'example.ie' },
      { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes },
    ],
    onSubmit(v) { commit({ t: 'upsert', c: 'clients', item: { id: isNew ? newId('c') : c.id, ...v, retainer: Number(v.retainer) || 0 } }); },
    onDelete: isNew ? null : () => commit({ t: 'del', c: 'clients', id: c.id }),
  });
}
on('client-add', el => clientSheet(null, el.dataset.acct ? { name: el.dataset.name, adAccountId: el.dataset.acct, services: ['Facebook ads'] } : null));
on('client-edit', el => clientSheet(S.data.clients.find(c => c.id === el.dataset.id)));

/* =====================================================================  ADS  */
function barChart(points, fmt, what) {
  const W = 600, H = 170, L = 6, R = 6, T = 10, B = 24, n = points.length, max = Math.max(1, ...points.map(p => p.v));
  const slot = (W - L - R) / n, bw = Math.min(24, Math.max(4, slot - 3)), ph = H - T - B;
  const y = v => T + ph - (v / max) * ph;
  const bars = points.map((p, i) => {
    const x = L + i * slot + (slot - bw) / 2, h = (p.v / max) * ph, r = Math.min(4, h / 2);
    return p.v > 0 ? `<path class="bar" data-i="${i}" d="M${x},${T + ph} v${-(h - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${h - r} z"/>` : '';
  }).join('');
  const lab = i => `<text class="axis" x="${L + i * slot + slot / 2}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${dShort(points[i].date)}</text>`;
  return `<div class="chart" data-chart='${esc(JSON.stringify(points.map(p => [dLong(p.date), fmt(p.v)])))}' data-what="${esc(what)}" data-slot="${slot / W}" data-left="${L / W}">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(what)} per day. Highest day: ${fmt(max)}.">
      <line class="grid" x1="${L}" x2="${W - R}" y1="${y(max)}" y2="${y(max)}"/><line class="grid" x1="${L}" x2="${W - R}" y1="${y(max / 2)}" y2="${y(max / 2)}"/><line class="grid" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>
      <text class="axis" x="${L}" y="${y(max) - 3}">${fmt(max)}</text>${bars}${lab(0)}${lab(Math.floor(n / 2))}${lab(n - 1)}
    </svg><div class="tip" hidden></div></div>`;
}
function chartHover(e) {
  const ch = e.target.closest && e.target.closest('.chart'); if (!ch) return;
  const pts = JSON.parse(ch.dataset.chart), box = ch.getBoundingClientRect(), fx = (e.clientX - box.left) / box.width;
  const i = Math.max(0, Math.min(pts.length - 1, Math.floor((fx - Number(ch.dataset.left)) / Number(ch.dataset.slot))));
  const tip = $('.tip', ch); tip.hidden = false; tip.innerHTML = `${esc(pts[i][0])}<b>${esc(pts[i][1])}</b>`;
  tip.style.left = Math.max(60, Math.min(box.width - 60, (Number(ch.dataset.left) + (i + 0.5) * Number(ch.dataset.slot)) * box.width)) + 'px';
  ch.querySelectorAll('.bar').forEach(b => b.classList.toggle('hl', Number(b.dataset.i) === i));
}
document.addEventListener('pointermove', chartHover);
document.addEventListener('pointerdown', chartHover);
document.addEventListener('pointerleave', e => { const ch = e.target.closest && e.target.closest('.chart'); if (ch) { $('.tip', ch).hidden = true; ch.querySelectorAll('.bar.hl').forEach(b => b.classList.remove('hl')); } }, true);

const PLAT = { google: 'Google Ads', facebook: 'Facebook', other: 'Other' };
/** Leads logged by hand (or by an agent) for a client between two dates. */
function logged(since, until, clientId) {
  const o = { leads: 0, spend: 0, google: 0, facebook: 0, other: 0 };
  for (const r of S.data.results || []) { if (r.date < since || r.date > until || (clientId && r.clientId !== clientId)) continue; o.leads += r.leads; o.spend += r.spend || 0; o[r.platform] += r.leads; }
  return o;
}
function liveSection() {
  const t = today(), wk = addDays(t, -6), st = S.data;
  const lt = logged(t, t), l7 = logged(wk, t), lp = logged(addDays(t, -13), addDays(t, -7));
  const metaRunning = [];
  if (S.ads) for (const a of S.ads.accounts) for (const k of a.campaigns || []) if (k.status === 'ACTIVE') metaRunning.push({ a, k });
  const active = st.clients.filter(c => c.status === 'active');
  const meta7 = S.ads && S.ads.windows ? adsTotals(S.ads.windows.d7) : null;
  const recent = (st.results || []).slice().sort((x, y) => y.date.localeCompare(x.date)).slice(0, 12);
  return `<section class="card"><div class="card-head"><div><h2>Live now</h2><p class="small muted">Leads coming in for your clients. Type in Google Ads (or any) numbers yourself; Facebook comes from the sync.</p></div></div>
      <div class="tiles">
        ${tile(count(lt.leads), 'Leads logged today')}
        ${tile(count(l7.leads), 'Leads logged, last 7 days', lp.leads ? `Week before: <b>${count(lp.leads)}</b> · ${change(l7.leads, lp.leads)}` : '')}
        ${tile(count(metaRunning.length), 'Facebook campaigns switched on', S.ads ? 'As of the last sync' : 'No sync yet')}
        ${tile(meta7 ? count(meta7.results) : '–', 'Facebook leads, last synced 7 days')}
      </div>
      <div class="row wrap" style="margin-top:14px"><button class="btn primary" data-act="result-add">+ Log leads</button></div></section>
    <section class="card"><h3>Leads per client, last 7 days</h3>
      ${active.map(c => { const v = logged(wk, t, c.id), tv = logged(t, t, c.id); return `<div class="live-row">${v.leads ? '<span class="live-dot"></span>' : '<span style="width:10px"></span>'}<div style="flex:1;min-width:0"><div class="li-title">${esc(c.name)}</div><div class="li-sub">${v.leads ? `${v.leads} lead${v.leads === 1 ? '' : 's'} this week${v.google ? ' · ' + v.google + ' Google' : ''}${v.facebook ? ' · ' + v.facebook + ' Facebook' : ''}${tv.leads ? ' · ' + tv.leads + ' today' : ''}` : 'Nothing logged this week'}</div></div><button class="btn sm" data-act="result-add" data-client="${c.id}">+ Log</button></div>`; }).join('') || '<p class="empty">Add your clients first (Clients tab).</p>'}
    </section>
    ${metaRunning.length ? `<section class="card"><h3>Facebook campaigns running</h3>${metaRunning.map(({ a, k }) => `<div class="live-row"><span class="live-dot"></span><div style="flex:1;min-width:0"><div class="li-title">${esc(k.name)}</div><div class="li-sub">${esc(acctName(a))} · last 7 days: ${money(k.spend7)} spent, ${count(k.results7)} lead${k.results7 === 1 ? '' : 's'}${k.costPerResult7 ? ' · ' + money(k.costPerResult7) + ' each' : ''}</div></div></div>`).join('')}</section>` : ''}
    ${recent.length ? `<section class="card"><h3>Recently logged</h3>${recent.map(r => { const c = clientOf(r.clientId); return `<button class="list-item" data-act="result-edit" data-id="${r.id}"><div class="spread"><div><div class="li-title">${esc(c ? c.name : 'Unknown client')}</div><div class="li-sub">${dShort(r.date)} · ${PLAT[r.platform]}${r.spend ? ' · ' + money(r.spend) + ' spend' : ''}${r.note ? ' · ' + esc(r.note) : ''}</div></div><b class="num" style="white-space:nowrap">${r.leads} lead${r.leads === 1 ? '' : 's'}</b></div></button>`; }).join('')}</section>` : ''}`;
}
function resultSheet(r, clientId) {
  const isNew = !r; r = r || { date: today(), clientId: clientId || '', platform: 'google', leads: '', spend: '', note: '' };
  openSheet({
    title: isNew ? 'Log leads' : 'Edit entry',
    fields: [
      { name: 'clientId', label: 'Client', type: 'select', value: r.clientId, options: [['', 'Choose a client'], ...S.data.clients.filter(c => c.status !== 'ended').map(c => [c.id, c.name])], required: true },
      { name: 'platform', label: 'From', type: 'seg', value: r.platform, options: [['google', 'Google Ads'], ['facebook', 'Facebook'], ['other', 'Other']] },
      [{ name: 'leads', label: 'Number of leads', type: 'number', step: '1', value: r.leads, required: true }, { name: 'date', label: 'Day', type: 'date', value: r.date, required: true }],
      { name: 'spend', label: 'Ad spend that day, € (optional)', type: 'number', step: '0.01', value: r.spend || '' },
      { name: 'note', label: 'Note (optional)', value: r.note, placeholder: 'e.g. 2 were for full re-roofs' },
    ],
    onSubmit(v) { if (!(Number(v.leads) >= 0)) return 'Enter a number of leads.'; commit({ t: 'upsert', c: 'results', item: { id: isNew ? newId('r') : r.id, ...v, leads: Number(v.leads) || 0, spend: Number(v.spend) || 0, ...(isNew ? { by: 'you' } : {}) } }); if (isNew) toast('Logged'); },
    onDelete: isNew ? null : () => commit({ t: 'del', c: 'results', id: r.id }),
  });
}
on('result-add', el => resultSheet(null, el.dataset.client));
on('result-edit', el => resultSheet((S.data.results || []).find(x => x.id === el.dataset.id)));

function adsView() { return liveSection() + syncedAdsView(); }
function syncedAdsView() {
  const ads = S.ads;
  if (!ads || !ads.windows) return `<section class="card"><h2>Facebook & Instagram</h2><p class="empty">No ad numbers have been synced yet.</p></section>`;
  const w = ads.windows, win = w[S.adsRange], isWeek = S.adsRange === 'd7', tot = adsTotals(win), before = isWeek ? adsTotals(w.prev7) : null;
  const ranges = [['d7', 'Last 7 days'], ['prev7', 'Week before'], ['d30', 'Last 30 days']];
  const days = []; for (let d = w.d30.since; d <= w.d30.until; d = addDays(d, 1)) days.push(d);
  const perDay = days.map(d => { const x = adsTotals({ since: d, until: d }); return { date: d, spend: x.spend, results: x.results }; });
  const rows = ads.accounts.filter(a => a.status === 'ok').map(a => ({ a, v: sumAds(a, win.since, win.until), p: sumAds(a, w.prev7.since, w.prev7.until) })).sort((x, y) => y.v.spend - x.v.spend);
  const live = rows.filter(r => r.v.spend > 0), quiet = [...rows.filter(r => r.v.spend === 0).map(r => r.a), ...ads.accounts.filter(a => a.status === 'no_spend')];
  const blocked = ads.accounts.filter(a => a.status === 'unavailable' || a.status === 'error');
  const linked = a => S.data.clients.find(c => c.adAccountId === a.id);
  const acctCard = ({ a, v, p }) => {
    const c = linked(a);
    return `<article class="entity">
      <div class="spread"><h3>${esc(acctName(a))}</h3>${c ? `<span class="pill good">Client</span>` : `<button class="btn sm" data-act="client-add" data-acct="${a.id}" data-name="${esc(acctName(a))}">Add as client</button>`}</div>
      <div class="li-sub">Ad account "${esc(a.name)}"${a.business ? ' · ' + esc(a.business) : ''} · ${esc(a.currency)}</div>
      <div class="kv"><div><b>${money(v.spend)}</b><span>Spend</span></div><div><b>${count(v.results)}</b><span>Leads</span></div><div><b>${v.cpr ? money(v.cpr) : '–'}</b><span>Cost per lead</span></div></div>
      <div class="li-sub" style="margin-top:8px">${count(v.clicks)} clicks · ${v.ctr ? v.ctr.toFixed(2) + '% of people who saw it clicked' : 'no impressions'}${isWeek && p.spend ? ` · week before: ${money(p.spend)}, ${p.results} lead${p.results === 1 ? '' : 's'}` : ''}</div>
      ${isWeek && a.campaigns && a.campaigns.length ? `<div class="scroll-x"><table class="tbl" style="margin-top:10px"><tr><th>Campaign, last 7 days</th><th>Spend</th><th>Leads</th><th>Each</th></tr>${a.campaigns.map(k => `<tr><td style="font-weight:600">${esc(k.name)} <span class="pill ${k.status === 'ACTIVE' ? 'good' : ''}">${k.status === 'ACTIVE' ? 'On' : 'Off'}</span></td><td>${money(k.spend7)}</td><td>${count(k.results7)}</td><td>${k.costPerResult7 ? money(k.costPerResult7) : '–'}</td></tr>`).join('')}</table></div>` : ''}
    </article>`;
  };
  return `<div class="chips" role="group" aria-label="Period">${ranges.map(([id, l]) => `<button class="chip" data-act="ads-range" data-r="${id}" aria-pressed="${S.adsRange === id}">${l}</button>`).join('')}</div>
    <section class="card"><h2>Client ads on Facebook & Instagram</h2>
      <div class="row wrap" style="margin-top:8px"><button class="btn sm" data-act="ads-refresh">↻ Refresh from Meta now</button><span class="small dim">Also refreshes by itself every morning.</span></div>
      <p class="small muted" style="margin-top:4px">${dShort(win.since)} – ${dShort(win.until)} · Real numbers from Meta, synced ${stamp(ads.syncedAt)}. "Leads" are lead-form leads plus message conversations started.</p>
      <div class="tiles" style="margin-top:14px">
        ${tile(money(tot.spend), 'Spend across all client accounts', before && before.spend ? `Week before: <b>${money(before.spend)}</b> · ${change(tot.spend, before.spend)}` : '')}
        ${tile(count(tot.results), 'Leads across all client accounts', before && before.results ? `Week before: <b>${count(before.results)}</b> · ${change(tot.results, before.results)}` : '')}
        ${tile(tot.cpr ? money(tot.cpr) : '–', 'Cost per lead, all accounts', before && before.cpr ? `Week before: <b>${money(before.cpr)}</b>` : '')}
        ${tile(count(tot.accounts), 'Accounts that spent in this period', `${ads.accounts.length} accounts connected`)}
      </div></section>
    <section class="card"><h3>Spend per day, all client accounts, last 30 days</h3>${barChart(perDay.map(p => ({ date: p.date, v: p.spend })), v => money(v), 'Ad spend')}
      <h3 style="margin-top:18px">Leads per day, all client accounts, last 30 days</h3>${barChart(perDay.map(p => ({ date: p.date, v: p.results })), v => count(v), 'Leads')}
      <details style="margin-top:12px"><summary class="linkbtn" style="cursor:pointer">Show these numbers as a table</summary><div class="scroll-x"><table class="tbl" style="margin-top:8px"><tr><th>Day</th><th>Spend</th><th>Leads</th></tr>${perDay.slice().reverse().map(p => `<tr><td style="font-weight:500">${dLong(p.date)}</td><td>${money(p.spend, true)}</td><td>${p.results}</td></tr>`).join('')}</table></div></details></section>
    ${live.map(acctCard).join('') || '<section class="card"><p class="empty">No account spent anything in this period.</p></section>'}
    ${quiet.length ? `<details class="fold"><summary>No spend in this period (${quiet.length})</summary><div style="padding-bottom:12px">${quiet.map(a => `<div class="list-item"><div class="spread"><div><div class="li-title">${esc(acctName(a))}</div><div class="li-sub">Ad account "${esc(a.name)}"</div></div>${linked(a) ? '<span class="pill good">Client</span>' : `<button class="btn sm" data-act="client-add" data-acct="${a.id}" data-name="${esc(acctName(a))}">Add as client</button>`}</div></div>`).join('')}</div></details>` : ''}
    ${blocked.length ? `<details class="fold"><summary>Can't be read right now (${blocked.length})</summary><div style="padding-bottom:12px">${blocked.map(a => `<div class="list-item"><div class="li-title">${esc(acctName(a))}</div><div class="li-sub">${esc(a.note || 'Could not be read.')}</div></div>`).join('')}</div></details>` : ''}`;
}
on('ads-range', el => { S.adsRange = el.dataset.r; render(); });
on('ads-refresh', async el => {
  el.disabled = true; el.textContent = 'Refreshing… (up to a minute)';
  try { const r = await api('adsync', {}); S.ads = r.ads; render(); toast(`Updated ${r.accounts} ad accounts`); }
  catch (e) { toast(e.message); el.disabled = false; el.textContent = '↻ Refresh from Meta now'; }
});

/* =====================================================================  MONEY  */
const IN_CATS = ['Retainer', 'One-off job', 'Website build', 'Ad management fee', 'Other'];
const OUT_CATS = ['Software', 'Freelancer', 'Ad spend', 'Wages', 'Tax', 'Other'];
function moneyView() {
  const st = S.data, ym = S.month, prev = addMonths(ym, -1), a = monthMoney(st, ym), b = monthMoney(st, prev), goal = st.settings.goals[ym], isNow = ym === monthOf(today());
  const mrr = monthlyRetainers(st), retLogged = st.money.filter(m => monthOf(m.date) === ym && m.type === 'in' && m.category === 'Retainer').reduce((s, m) => s + m.amount, 0);
  const due = st.clients.filter(c => c.status === 'active' && c.retainer > 0 && !st.money.some(m => monthOf(m.date) === ym && m.type === 'in' && m.category === 'Retainer' && m.clientId === c.id));
  const chg = (x, y, goodUp) => { const c = change(x, y); return c ? `<span class="${(c[0] === '+') === goodUp ? 'up' : 'down'}">${c}</span>` : '–'; };
  const entries = st.money.filter(m => monthOf(m.date) === ym).sort((x, y) => y.date.localeCompare(x.date));
  const cats = Object.entries(a.byCat).sort((x, y) => y[1] - x[1]);
  return `<div class="weeknav"><button class="navbtn" data-act="month" data-d="-1" aria-label="Previous month">‹</button><div class="mid">${monthName(ym)}</div><button class="navbtn" data-act="month" data-d="1" aria-label="Next month">›</button><button class="btn primary" data-act="month" data-d="0">This month</button></div>
    <div class="row wrap"><button class="btn primary" data-act="money-add">+ Log money</button><button class="btn" data-act="goal-edit">${goal ? 'Change goal' : 'Set goal'}</button>${due.length && isNow ? `<button class="btn" data-act="retainers-log">Log ${due.length} retainer${due.length === 1 ? '' : 's'}</button>` : ''}</div>
    <section class="hero" style="display:block"><div class="eyebrow">Monthly goal · ${monthName(ym)}</div>
      ${goal ? `<h2>${money(a.income)} of ${money(goal)}</h2><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(a.income / goal * 100))}" aria-label="Progress to goal"><i style="width:${Math.min(100, a.income / goal * 100)}%"></i></div><p style="margin-top:8px;font-weight:600">${a.income >= goal ? 'Goal hit.' : money(goal - a.income) + ' to go.'}</p>` : `<h2>No monthly goal set yet</h2><button class="btn" data-act="goal-edit" style="margin-top:12px">Set goal</button>`}</section>
    <section class="card"><h2>ALM Lab</h2><div class="scroll-x"><table class="tbl" style="margin-top:8px">
      <tr><th></th><th>${monthName(ym)}${isNow ? '<br>(so far)' : ''}</th><th>${monthName(prev)}</th><th>Change</th></tr>
      <tr><td>Income</td><td>${money(a.income, true)}</td><td>${money(b.income, true)}</td><td>${chg(a.income, b.income, true)}</td></tr>
      <tr><td>Spending</td><td>${money(a.spend, true)}</td><td>${money(b.spend, true)}</td><td>${chg(a.spend, b.spend, false)}</td></tr>
      <tr><td>Profit</td><td>${money(a.profit, true)}</td><td>${money(b.profit, true)}</td><td>${chg(a.profit, b.profit, true)}</td></tr>
      <tr><td>Retainers logged</td><td>${money(retLogged, true)}</td><td colspan="2" style="color:var(--grey)">${money(mrr)} expected from active clients</td></tr>
    </table></div></section>
    ${cats.length ? `<section class="card"><h3>Where it came from and went</h3><table class="tbl" style="margin-top:6px">${cats.map(([k, v]) => `<tr><td>${esc(k.split(':')[1])} <span class="pill ${k.startsWith('in') ? 'good' : ''}">${k.startsWith('in') ? 'In' : 'Out'}</span></td><td>${money(v, true)}</td></tr>`).join('')}</table></section>` : ''}
    ${invoicesSection()}
    <section class="card"><h3>Everything logged in ${monthName(ym)}</h3>${entries.map(m => { const c = clientOf(m.clientId); return `<button class="list-item" data-act="money-edit" data-id="${m.id}"><div class="spread"><div><div class="li-title">${esc(m.note || m.category)}</div><div class="li-sub">${dShort(m.date)} · ${esc(m.category)}${c ? ' · ' + esc(c.name) : ''}</div></div><b class="num ${m.type === 'in' ? 'up' : ''}" style="white-space:nowrap">${m.type === 'in' ? '+' : '−'}${money(m.amount, true)}</b></div></button>`; }).join('') || '<p class="empty">Nothing logged for this month yet.</p>'}</section>`;
}
function moneySheet(m) {
  const isNew = !m; m = m || { date: S.month === monthOf(today()) ? today() : S.month + '-01', type: 'in', amount: '', category: 'Retainer', clientId: '', note: '' };
  openSheet({
    title: isNew ? 'Log money' : 'Edit entry',
    fields: [
      { name: 'type', label: 'Money', type: 'seg', value: m.type, options: [['in', 'Came in'], ['out', 'Went out']] },
      [{ name: 'amount', label: 'Amount (€)', type: 'number', step: '0.01', value: m.amount, required: true }, { name: 'date', label: 'Date', type: 'date', value: m.date, required: true }],
      { name: 'category', label: 'Category', value: m.category, list: { id: 'cats', options: [...new Set([...IN_CATS, ...OUT_CATS])] } },
      { name: 'clientId', label: 'Client (optional)', type: 'select', value: m.clientId || '', options: [['', 'No client'], ...S.data.clients.map(c => [c.id, c.name])] },
      { name: 'note', label: 'What it was', value: m.note },
    ],
    onSubmit(v) { if (!(Number(v.amount) > 0)) return 'Enter an amount above zero.'; commit({ t: 'upsert', c: 'money', item: { id: isNew ? newId('m') : m.id, ...v, amount: Number(v.amount), ...(isNew ? { by: 'you' } : {}) } }); },
    onDelete: isNew ? null : () => commit({ t: 'del', c: 'money', id: m.id }),
  });
}
on('money-add', () => moneySheet(null));
on('money-edit', el => moneySheet(S.data.money.find(m => m.id === el.dataset.id)));
on('month', el => { const d = Number(el.dataset.d); S.month = d ? addMonths(S.month, d) : monthOf(today()); render(); });
on('goal-edit', () => openSheet({ title: `Goal for ${monthName(S.month)}`, intro: 'How much income you want to bring in this month.', fields: [{ name: 'goal', label: 'Goal (€)', type: 'number', value: S.data.settings.goals[S.month] || '' }], onSubmit(v) { commit({ t: 'goal', month: S.month, v: Number(v.goal) || 0 }); } }));
on('retainers-log', () => {
  const ym = S.month, st = S.data;
  const due = st.clients.filter(c => c.status === 'active' && c.retainer > 0 && !st.money.some(m => monthOf(m.date) === ym && m.type === 'in' && m.category === 'Retainer' && m.clientId === c.id));
  openSheet({
    title: 'Log this month\'s retainers', intro: 'Adds one income entry per client, dated today. Only do this for retainers that have actually been paid.',
    html: `<table class="tbl" style="margin-bottom:14px">${due.map(c => `<tr><td>${esc(c.name)}</td><td>${money(c.retainer, true)}</td></tr>`).join('')}</table>`,
    submit: `Log ${due.length}`,
    onSubmit() { commit(due.map(c => ({ t: 'upsert', c: 'money', item: { id: newId('m'), date: today(), type: 'in', amount: c.retainer, category: 'Retainer', clientId: c.id, note: c.name + ' retainer', by: 'you' } }))); toast('Retainers logged'); },
  });
});

/* =====================================================================  GROWTH  */
/** Ways to make more money that follow from what is really in the HQ. */
function opportunities() {
  const st = S.data, t = today(), out = [];
  const active = st.clients.filter(c => c.status === 'active');
  for (const c of active) {
    const missing = ['SEO', 'Website', 'Google ads', 'Facebook ads'].filter(s => !c.services.includes(s));
    if (c.services.length && c.services.length <= 2 && missing.length && out.length < 4) out.push({ title: `Offer ${missing[0]} to ${c.name}`, why: `They only have ${c.services.join(' and ')} with you.`, area: 'clients', clientId: c.id });
  }
  const avg = active.length ? monthlyRetainers(st) / active.length : 0;
  for (const c of active) if (avg && c.retainer > 0 && c.retainer < avg * 0.6) out.push({ title: `Review pricing for ${c.name}`, why: `${money(c.retainer)} a month against your average of ${money(avg)}.`, area: 'money', clientId: c.id });
  const stale = st.leads.filter(l => OPEN_STAGES.includes(l.stage) && l.stage !== 'new' && (!l.followUp || daysBetween(l.followUp, t) > 7));
  if (stale.length) out.push({ title: `Restart ${stale.length} quiet lead${stale.length === 1 ? '' : 's'}`, why: stale.slice(0, 3).map(l => l.name).join(', ') + (stale.length > 3 ? ' and more' : '') + ' have no follow-up planned.', area: 'leads' });
  const lost = st.leads.filter(l => l.stage === 'lost' && l.closedAt && daysBetween(l.closedAt, t) >= 30);
  if (lost.length) out.push({ title: `Send a win-back message to ${lost.length} lost lead${lost.length === 1 ? '' : 's'}`, why: 'They said no at least a month ago. Things change.', area: 'leads' });
  const refer = active.filter(c => c.since && daysBetween(c.since, t) >= 60).slice(0, 3);
  for (const c of refer) out.push({ title: `Ask ${c.name} for a referral`, why: `A client since ${dShort(c.since)}. Happy clients know other business owners.`, area: 'growth', clientId: c.id });
  if (S.ads) {
    const w = S.ads.windows;
    const unlinked = S.ads.accounts.filter(a => a.status === 'ok' && sumAds(a, w.d30.since, w.d30.until).spend > 0 && !st.clients.some(c => c.adAccountId === a.id));
    if (unlinked.length) out.push({ title: `Add ${unlinked.length} spending ad account${unlinked.length === 1 ? '' : 's'} as clients`, why: unlinked.slice(0, 3).map(acctName).join(', ') + ' ran ads in the last 30 days but ' + (unlinked.length === 1 ? 'is' : 'are') + ' not in Clients, so no retainer is tracked.', tab: 'ads' });
  }
  return out;
}

function growthView() {
  const st = S.data, t = today(), ym = monthOf(t), since90 = addDays(t, -90);
  const added = st.leads.filter(l => l.createdAt && monthOf(l.createdAt) === ym).length;
  const closed = st.leads.filter(l => !OPEN_STAGES.includes(l.stage) && (l.closedAt || '') >= since90), won = closed.filter(l => l.stage === 'won');
  const active = st.clients.filter(c => c.status === 'active'), mrr = monthlyRetainers(st);
  const sent = st.outreach[t] || 0, target = st.settings.outreachTarget || 0;
  const d14 = []; for (let i = 13; i >= 0; i--) { const d = addDays(t, -i); d14.push({ date: d, v: st.outreach[d] || 0 }); }
  let streak = 0; for (let d = sent >= target ? t : addDays(t, -1); target && (st.outreach[d] || 0) >= target; d = addDays(d, -1)) streak++;
  const opps = opportunities();
  const ideas = st.ideas.slice().sort((a, b) => ({ doing: 0, idea: 1, done: 2, dropped: 3 }[a.status] - { doing: 0, idea: 1, done: 2, dropped: 3 }[b.status]));
  return `<div class="tiles">
      ${tile(count(added), `Leads added in ${monthName(ym)}`)}
      ${tile(closed.length ? Math.round(won.length / closed.length * 100) + '%' : '–', 'Close rate, last 90 days', closed.length ? `${won.length} won of ${closed.length} decided` : 'No decided leads yet')}
      ${tile(won.length ? money(won.reduce((s, l) => s + (l.value || 0), 0) / won.length) : '–', 'Average value of a won deal')}
      ${tile(active.length ? money(mrr / active.length) : '–', 'Retainer per active client')}
    </div>
    <section class="card"><div class="card-head"><div><h2>Lead engine</h2><p class="small muted">New conversations you start each day: DMs, calls, emails, walk-ins.</p></div><button class="btn sm" data-act="target-edit">Target: ${target}</button></div>
      <div class="hero" style="padding:16px"><div><div class="eyebrow">Outreach today</div><h2 class="num">${sent} of ${target}</h2><p style="font-weight:600;margin-top:2px">${streak ? `${streak}-day streak of hitting the target` : sent >= target && target ? 'Target hit' : 'Not hit yet today'}</p></div></div>
      <div class="row wrap" style="margin-top:12px"><button class="btn primary" data-act="outreach" data-n="1">+1</button><button class="btn primary" data-act="outreach" data-n="5">+5</button><button class="btn primary" data-act="outreach" data-n="10">+10</button><button class="btn" data-act="outreach" data-n="-1" ${sent ? '' : 'disabled'}>−1</button></div>
      <h3 style="margin-top:16px">Outreach per day, last 14 days</h3>${barChart(d14, v => count(v), 'Outreach messages')}
    </section>
    <section class="card"><h2>Where your leads come from</h2><p class="small muted">Last 90 days. Put more time into the sources that close.</p>${sourcesTable(leadSources(since90))}</section>
    <section class="card"><h2>Money on the table</h2><p class="small muted">Worked out from your own clients, leads and ad accounts.</p>
      ${opps.map((o, i) => `<div class="list-item"><div class="li-title">${esc(o.title)}</div><div class="li-sub">${esc(o.why)}</div><div class="row" style="margin-top:8px">${o.tab ? `<button class="btn sm" data-act="go" data-tab="${o.tab}">Open ${o.tab[0].toUpperCase() + o.tab.slice(1)}</button>` : `<button class="btn sm" data-act="opp-task" data-i="${i}">Add as a task</button>`}</div></div>`).join('') || '<p class="empty">Nothing spotted yet. This fills in as you add clients (with their services and retainers) and leads.</p>'}
    </section>
    <section class="card"><div class="card-head"><div><h2>Ideas & experiments</h2><p class="small muted">Yours and the ones your agents suggest.</p></div><button class="plus" data-act="idea-add" aria-label="Add an idea">+</button></div>
      ${ideas.map(i => `<button class="list-item" data-act="idea-edit" data-id="${i.id}"><div class="spread"><div class="li-title">${esc(i.title)}</div><span class="pill ${i.status === 'doing' ? 'warn' : i.status === 'done' ? 'good' : ''}">${{ idea: 'Idea', doing: 'Doing', done: 'Done', dropped: 'Dropped' }[i.status]}</span></div><div class="li-sub">${esc(i.why.slice(0, 180))}</div><div class="li-sub">${i.impact[0].toUpperCase() + i.impact.slice(1)} impact · ${AGENT_LABEL[i.by] || 'You'}</div></button>`).join('') || '<p class="empty">No ideas saved yet.</p>'}
      ${S.ai ? `<div class="row" style="margin-top:12px"><button class="btn" data-act="go" data-tab="studio" data-agent="growth" data-ask="Look at my numbers and give me the 3 moves most likely to bring in more money this month. Save the ones worth doing as ideas.">Ask the Growth agent for ideas</button></div>` : ''}
    </section>`;
}
on('outreach', el => { const t = today(); commit({ t: 'outreach', date: t, n: Math.max(0, (S.data.outreach[t] || 0) + Number(el.dataset.n)) }); });
on('target-edit', () => openSheet({ title: 'Daily outreach target', intro: 'How many new conversations you want to start each day.', fields: [{ name: 'n', label: 'Messages per day', type: 'number', step: '1', value: S.data.settings.outreachTarget }], onSubmit(v) { commit({ t: 'set', k: 'outreachTarget', v: Number(v.n) || 0 }); } }));
on('opp-task', el => { const o = opportunities()[Number(el.dataset.i)]; if (!o) return; commit({ t: 'upsert', c: 'tasks', item: { id: newId('t'), title: o.title, date: today(), area: o.area || 'growth', priority: 2, notes: o.why, clientId: o.clientId || '', by: 'you', createdAt: new Date().toISOString() } }); toast('Added to today\'s board'); });
function ideaSheet(i) {
  openSheet({
    title: i ? 'Edit idea' : 'New idea',
    fields: [{ name: 'title', label: 'Idea', value: i ? i.title : '', required: true }, { name: 'why', label: 'Why it should make money, and the first step', type: 'textarea', value: i ? i.why : '' },
      { name: 'impact', label: 'Impact', type: 'seg', value: i ? i.impact : 'medium', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
      { name: 'status', label: 'Status', type: 'seg', value: i ? i.status : 'idea', options: [['idea', 'Idea'], ['doing', 'Doing'], ['done', 'Done'], ['dropped', 'Dropped']] }],
    onSubmit(v) { commit({ t: 'upsert', c: 'ideas', item: { id: i ? i.id : newId('i'), ...v, ...(i ? {} : { by: 'you', createdAt: new Date().toISOString() }) } }); },
    onDelete: i ? () => commit({ t: 'del', c: 'ideas', id: i.id }) : null,
  });
}
on('idea-add', () => ideaSheet(null));
on('idea-edit', el => ideaSheet(S.data.ideas.find(i => i.id === el.dataset.id)));

/* =====================================================================  BRAIN  */
function brainView() {
  const st = S.data, reqs = (st.requests || []).slice().sort((a, b) => ({ new: 0, doing: 1, done: 2 }[a.status] - { new: 0, doing: 1, done: 2 }[b.status]) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  return `<section class="card"><h2>Brain</h2><p class="small muted" style="margin:4px 0 12px">Everything your agents should know about ALM Lab. They read this before every answer.</p>
      <textarea id="brain-text" class="brain" placeholder="${esc(BRAIN_HINT)}">${esc(st.settings.brain || '')}</textarea>
      <div class="row" style="margin-top:10px"><button class="btn primary" data-act="brain-save">Save</button><span class="small dim" id="brain-count">${(st.settings.brain || '').length} / 20,000</span></div></section>
    <section class="card"><div class="card-head"><div><h2>Build requests</h2><p class="small muted">Tell me what to add to the HQ. Agents can add here too.</p></div><button class="plus" data-act="req-add" aria-label="Add a request">+</button></div>
      ${reqs.map(r => `<button class="list-item" data-act="req-edit" data-id="${r.id}"><div class="spread"><div class="li-title">${esc(r.text.slice(0, 160))}</div><span class="pill ${r.status === 'done' ? 'good' : r.status === 'doing' ? 'warn' : ''}">${{ new: 'New', doing: 'Building', done: 'Done' }[r.status]}</span></div><div class="li-sub">${AGENT_LABEL[r.by] || 'You'} · ${stamp(r.createdAt)}</div></button>`).join('') || '<p class="empty">Nothing yet. Tap + and describe what you want, like "an invoices tab" or "post videos to Instagram".</p>'}
    </section>`;
}
const BRAIN_HINT = `For example:
Prices: Google Ads management €800/month, websites from €800, ad spend paid by the client.
Best niche: roofers in winter. Also good: landscapers, cleaners, pavers.
Pitch: "Your site's live. I run Google Ads for 12 roofers and they get calls every week..."
Goals: €15k in January, €20k/month by summer, hire a web designer.
Rules: always reply to new leads within 1 hour.`;
on('brain-save', () => { const v = $('#brain-text').value; commit({ t: 'set', k: 'brain', v }, true); toast('Saved. Agents will use this.'); });
document.addEventListener('input', e => { if (e.target.id === 'brain-text') { const c = $('#brain-count'); if (c) c.textContent = e.target.value.length + ' / 20,000'; } });
function reqSheet(r) {
  openSheet({
    title: r ? 'Build request' : 'New build request',
    fields: [{ name: 'text', label: 'What should the HQ do?', type: 'textarea', value: r ? r.text : '', required: true }, ...(r ? [{ name: 'status', label: 'Status', type: 'seg', value: r.status, options: [['new', 'New'], ['doing', 'Building'], ['done', 'Done']] }] : [])],
    onSubmit(v) { commit({ t: 'upsert', c: 'requests', item: { id: r ? r.id : newId('q'), ...v, ...(r ? {} : { status: 'new', by: 'you', createdAt: new Date().toISOString() }) } }); },
    onDelete: r ? () => commit({ t: 'del', c: 'requests', id: r.id }) : null,
  });
}
on('req-add', () => reqSheet(null));
on('req-edit', el => reqSheet((S.data.requests || []).find(x => x.id === el.dataset.id)));

export const VIEWS = { brain: brainView, board: boardView, reports: reportsView, leads: leadsView, clients: clientsView, ads: adsView, money: moneyView, growth: growthView };
