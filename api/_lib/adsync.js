/* Pulls client ad results straight from Meta (Marketing API) into the HQ, in the same shape the Ads tab reads. */
import { graph } from './meta.js';
import { writeDoc } from './store.js';

const ymd = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const STATUS = { 1: 'ok', 2: 'unavailable', 3: 'unavailable', 7: 'unavailable', 8: 'unavailable', 9: 'unavailable', 100: 'unavailable', 101: 'unavailable', 201: 'unavailable', 202: 'unavailable' };
const REASON = { 2: 'Disabled by Meta', 3: 'Account has an unpaid balance (unsettled)', 7: 'Pending risk review by Meta', 8: 'Pending settlement', 9: 'In grace period', 100: 'Pending closure', 101: 'Closed', 201: 'Any active', 202: 'Any closed' };
const pick = (actions, types) => { let n = 0; for (const a of actions || []) if (types.includes(a.action_type)) n = Math.max(n, Number(a.value) || 0); return n; };
const LEAD = ['lead', 'onsite_conversion.lead_grouped', 'leadgen_grouped', 'offsite_conversion.fb_pixel_lead'];
const MSG = ['onsite_conversion.messaging_conversation_started_7d'];

async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

export async function syncAds(token) {
  const until = addDays(ymd(new Date()), -1), since = addDays(until, -29), w7 = addDays(until, -6);
  const windows = { d7: { since: w7, until }, prev7: { since: addDays(w7, -7), until: addDays(w7, -1) }, d30: { since, until } };
  const accts = [];
  let next = '/me/adaccounts', params = { fields: 'account_id,name,account_status,currency,business{name}', limit: '100', access_token: token };
  while (next && accts.length < 300) { const r = await graph(next, params); accts.push(...(r.data || [])); next = r.paging && r.paging.next ? r.paging.next.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+/, '') : ''; params = {}; if (next) { const u = new URL('https://x' + next); next = u.pathname; params = Object.fromEntries(u.searchParams); } }
  const accounts = await pool(accts, 6, async a => {
    const base = { id: a.account_id, name: a.name, business: (a.business && a.business.name) || '', currency: a.currency, daily: [], campaigns: [] };
    if (STATUS[a.account_status] !== 'ok') return { ...base, status: 'unavailable', note: REASON[a.account_status] || 'Not active' };
    try {
      const ins = await graph(`/act_${a.account_id}/insights`, { level: 'account', time_increment: '1', time_range: JSON.stringify({ since, until }), fields: 'spend,impressions,clicks,actions', limit: '100', access_token: token });
      base.daily = (ins.data || []).map(d => ({ date: d.date_start, spend: Math.round(Number(d.spend || 0) * 100) / 100, impressions: Number(d.impressions || 0), clicks: Number(d.clicks || 0), leads: pick(d.actions, LEAD), messages: pick(d.actions, MSG) })).filter(d => d.spend || d.impressions);
      if (!base.daily.length) return { ...base, status: 'no_spend', note: '' };
      const camps = await graph(`/act_${a.account_id}/insights`, { level: 'campaign', time_range: JSON.stringify(windows.d7), fields: 'campaign_id,campaign_name,objective,spend,actions', limit: '50', access_token: token });
      const ids = (camps.data || []).map(c => c.campaign_id);
      const st = ids.length ? await graph('/', { ids: ids.join(','), fields: 'effective_status', access_token: token }) : {};
      base.campaigns = (camps.data || []).map(c => { const res = pick(c.actions, LEAD) + pick(c.actions, MSG), sp = Math.round(Number(c.spend || 0) * 100) / 100; return { id: c.campaign_id, name: c.campaign_name, status: (st[c.campaign_id] || {}).effective_status || '', objective: c.objective || '', spend7: sp, results7: res, resultType: 'lead', costPerResult7: res ? Math.round(sp / res * 100) / 100 : null }; }).filter(c => c.spend7 > 0).sort((x, y) => y.spend7 - x.spend7).slice(0, 8);
      return { ...base, status: 'ok', note: '' };
    } catch (e) { return { ...base, status: 'error', note: String(e.message).slice(0, 160) }; }
  });
  const doc = { syncedAt: new Date().toISOString(), source: 'meta-api', windows, accounts };
  await writeDoc('ads', doc);
  return { accounts: accounts.length, withSpend: accounts.filter(a => a.status === 'ok').length };
}
