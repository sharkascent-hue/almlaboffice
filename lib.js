/* ALM Lab HQ — shared plumbing for the browser app: data store, saving, forms, small helpers. */
import { emptyState, normalise, applyOps, ymd, parseYmd } from './shared/core.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const today = () => ymd(new Date());

/* ---------- formatting ---------- */
const eur0 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eur2 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 0 });
export const money = (n, exact) => (n == null || !Number.isFinite(n)) ? '–' : (exact || (Math.abs(n) < 100 && n % 1 !== 0) ? eur2 : eur0).format(n);
export const count = n => (n == null || !Number.isFinite(n)) ? '–' : int.format(n);
export const hours = n => (Math.round(n * 10) / 10) + ' h';
export const dShort = s => parseYmd(s).toLocaleDateString('en-IE', { month: 'short', day: 'numeric' });
export const dLong = s => parseYmd(s).toLocaleDateString('en-IE', { weekday: 'short', month: 'short', day: 'numeric' });
export const dWeekday = s => parseYmd(s).toLocaleDateString('en-IE', { weekday: 'short' });
export const monthName = ym => parseYmd(ym + '-01').toLocaleDateString('en-IE', { month: 'short', year: 'numeric' });
export const stamp = iso => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-IE', { month: 'short', day: 'numeric' }) + ' at ' + d.toLocaleTimeString('en-IE', { hour: 'numeric', minute: '2-digit' }); };
/** "+12.5%" style change, or '' when there is nothing to compare with. */
export function change(now, before) {
  if (!before || !Number.isFinite(now) || !Number.isFinite(before)) return '';
  const p = ((now - before) / Math.abs(before)) * 100;
  return (p >= 0 ? '+' : '') + (Math.abs(p) >= 100 ? Math.round(p) : p.toFixed(1)) + '%';
}

/* ---------- app state ---------- */
export const S = {
  data: emptyState(), ads: null, ai: false,
  tab: 'board', week: today(), filter: 'all', reportTab: 'daily', leadStage: 'open', adsRange: 'd7', month: today().slice(0, 7),
  queue: [], saving: false, offline: false,
};
let renderFn = () => {};
export const setRender = fn => { renderFn = fn; };
export const render = () => renderFn();

const CACHE = 'almlab_hq_v1';
function persist() { try { localStorage.setItem(CACHE, JSON.stringify({ data: S.data, ads: S.ads, queue: S.queue })); } catch { /* storage full or blocked: the server copy is still the truth */ } }
export function loadCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (!c) return false;
    S.data = normalise(c.data); S.ads = c.ads || null; S.queue = Array.isArray(c.queue) ? c.queue : [];
    return true;
  } catch { return false; }
}
export function clearCache() { try { localStorage.removeItem(CACHE); } catch { /* nothing to clear */ } }

/* ---------- server ---------- */
export class AuthError extends Error {}
export async function api(action, body, query) {
  const res = await fetch('/api/hq?a=' + action + (query || ''), {
    method: body ? 'POST' : 'GET', credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON: handled below */ }
  if (res.status === 401 && json && json.code === 'auth') throw new AuthError('Signed out');
  if (!res.ok) { const e = new Error((json && json.error) || 'The server did not answer properly (' + res.status + ').'); e.code = json && json.code; e.status = res.status; throw e; }
  return json;
}

let onAuthLost = () => {};
export const setAuthLost = fn => { onAuthLost = fn; };

function showSync() {
  const el = $('#sync'); if (!el) return;
  el.className = 'sync' + (S.offline ? ' warn' : '');
  el.textContent = S.offline ? 'Offline · will save' : S.saving || S.queue.length ? 'Saving…' : '';
}

/** Make a change: shows at once, then saves to the server in the background. */
export function commit(ops, quiet) {
  ops = Array.isArray(ops) ? ops : [ops];
  applyOps(S.data, ops);
  S.queue.push(...ops);
  persist();
  if (!quiet) render();
  showSync();
  scheduleFlush(350);
}
let flushTimer = 0;
function scheduleFlush(ms) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms); }
export async function flush() {
  if (S.saving || !S.queue.length) return;
  S.saving = true; showSync();
  const batch = S.queue.slice();
  try {
    const r = await api('ops', { ops: batch });
    S.queue = S.queue.slice(batch.length);
    S.data = normalise(r.state);
    if (S.queue.length) applyOps(S.data, S.queue); // changes made while saving
    S.offline = false; persist();
  } catch (e) {
    if (e instanceof AuthError) { S.saving = false; onAuthLost(); return; }
    S.offline = true; scheduleFlush(6000);
  }
  S.saving = false; showSync();
  if (S.queue.length && !S.offline) scheduleFlush(100);
}

/** Pull the latest from the server (other device, website leads, agents). */
export async function refresh() {
  if (S.queue.length || S.saving) return;
  try {
    const r = await api('state');
    if (S.queue.length || S.saving) return;
    const before = S.data.rev, adsBefore = S.ads && S.ads.syncedAt;
    S.data = normalise(r.state); S.ads = r.ads; S.ai = !!r.ai; S.offline = false; persist();
    if (S.data.rev !== before || (S.ads && S.ads.syncedAt) !== adsBefore) render();
  } catch (e) {
    if (e instanceof AuthError) return onAuthLost();
    S.offline = true;
  }
  showSync();
}
export function adopt(state) { S.data = normalise(state); if (S.queue.length) applyOps(S.data, S.queue); persist(); }

/* ---------- clicks ---------- */
const ACTIONS = {};
export const on = (name, fn) => { ACTIONS[name] = fn; };
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});

/* A mouse wheel moves sideways along rows that scroll sideways (tabs, filter chips) when they overflow. */
document.addEventListener('wheel', e => {
  const row = e.target.closest && e.target.closest('.tabs,.chips,.quick');
  if (!row || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || row.scrollWidth <= row.clientWidth + 2) return;
  const max = row.scrollWidth - row.clientWidth;
  if ((e.deltaY < 0 && row.scrollLeft <= 0) || (e.deltaY > 0 && row.scrollLeft >= max - 1)) return;
  row.scrollLeft += e.deltaY; e.preventDefault();
}, { passive: false });

/* ---------- toast ---------- */
let toastTimer = 0;
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- bottom-sheet forms ---------- */
function fieldHtml(f) {
  const v = f.value ?? '';
  const attrs = `name="${esc(f.name)}" ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}`;
  let input;
  if (f.type === 'select') input = `<select ${attrs}>${f.options.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea ${attrs} rows="3">${esc(v)}</textarea>`;
  else if (f.type === 'seg') return `<fieldset class="field" style="border:0;padding:0;margin:0 0 14px"><span>${esc(f.label)}</span><div class="seg">${f.options.map(o => `<label><input type="radio" name="${esc(f.name)}" value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'checked' : ''}><span>${esc(o[1])}</span></label>`).join('')}</div></fieldset>`;
  else if (f.type === 'checks') return `<fieldset class="field" style="border:0;padding:0;margin:0 0 14px"><span>${esc(f.label)}</span><div class="seg">${f.options.map(o => `<label><input type="checkbox" name="${esc(f.name)}" value="${esc(o)}" ${(v || []).includes(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div></fieldset>`;
  else input = `<input type="${f.type || 'text'}" ${attrs} value="${esc(v)}" ${f.type === 'number' ? `inputmode="decimal" step="${f.step || 'any'}" min="0"` : ''} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''} ${f.list ? `list="${esc(f.list.id)}"` : ''}>` +
    (f.list ? `<datalist id="${esc(f.list.id)}">${f.list.options.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : '');
  return `<label class="field"><span>${esc(f.label)}</span>${input}</label>`;
}

export function closeSheet() { $('#sheet-root').innerHTML = ''; document.body.style.overflow = ''; }

/** Opens a form. `fields` items are a field or an array of two fields shown side by side. */
export function openSheet({ title, intro, fields = [], submit = 'Save', onSubmit, onDelete, deleteLabel = 'Delete', html }) {
  const body = fields.map(f => Array.isArray(f) ? `<div class="field2">${f.map(fieldHtml).join('')}</div>` : fieldHtml(f)).join('');
  $('#sheet-root').innerHTML = `<div class="sheet-back" data-sheet-back><form class="sheet" novalidate role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <h2>${esc(title)}</h2>${intro ? `<p class="muted" style="margin:-8px 0 14px">${esc(intro)}</p>` : ''}${html || ''}${body}
    <p class="form-err" hidden></p>
    <div class="sheet-actions">
      ${onDelete ? `<button type="button" class="btn danger" data-sheet-del>${esc(deleteLabel)}</button>` : ''}
      <button type="button" class="btn" data-sheet-cancel>${onSubmit ? 'Cancel' : 'Close'}</button>
      ${onSubmit ? `<button type="submit" class="btn primary">${esc(submit)}</button>` : ''}
    </div></form></div>`;
  document.body.style.overflow = 'hidden';
  const back = $('[data-sheet-back]'), form = $('form', back), err = $('.form-err', form);
  back.addEventListener('mousedown', e => { if (e.target === back) closeSheet(); });
  $('[data-sheet-cancel]', form).onclick = closeSheet;
  if (onDelete) {
    const del = $('[data-sheet-del]', form);
    del.onclick = () => { if (del.dataset.sure) { closeSheet(); onDelete(); } else { del.dataset.sure = '1'; del.textContent = 'Tap again to delete'; } };
  }
  form.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!onSubmit) return;
    const fd = new FormData(form), vals = {};
    for (const f of fields.flat()) vals[f.name] = f.type === 'checks' ? fd.getAll(f.name) : String(fd.get(f.name) ?? '').trim();
    const missing = fields.flat().find(f => f.required && !vals[f.name]);
    let problem = missing ? `Fill in "${missing.label}".` : null;
    const btn = $('button[type=submit]', form);
    if (!problem) { btn.disabled = true; try { problem = await onSubmit(vals); } catch (ex) { problem = ex.message || 'That did not work.'; } btn.disabled = false; }
    if (problem) { err.textContent = problem; err.hidden = false; } else closeSheet();
  });
  const first = $('input:not([type=radio]):not([type=checkbox]),textarea,select', form);
  if (first && !first.value && matchMedia('(min-width:700px)').matches) first.focus();
}
