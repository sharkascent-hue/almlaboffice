/* Facebook Page + Instagram: sign-in with Facebook, and posting through Meta's Graph API. */
import crypto from 'node:crypto';
import { readDoc, writeDoc } from './store.js';

export const GRAPH = 'https://graph.facebook.com/' + (process.env.META_GRAPH_VERSION || 'v23.0');
export const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'business_management', 'instagram_basic', 'instagram_content_publish', 'ads_read'];
export const metaReady = () => !!(process.env.META_APP_ID && process.env.META_APP_SECRET);

export async function graph(path, params = {}, method = 'GET') {
  const url = new URL(GRAPH + path);
  const opts = { method };
  if (method === 'GET') for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  else { opts.headers = { 'content-type': 'application/x-www-form-urlencoded' }; opts.body = new URLSearchParams(params).toString(); }
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new Error((j.error && j.error.message) || ('Meta returned ' + r.status)); e.meta = j.error; throw e; }
  return j;
}

/* short signed values (state for sign-in, links Meta uses to fetch a video) */
export const sign = (secret, value) => crypto.createHmac('sha256', secret).update(String(value)).digest('base64url');
export const signedOk = (secret, value, sig) => { const a = Buffer.from(sign(secret, value)), b = Buffer.from(String(sig || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); };

export async function loadMeta() { const d = await readDoc('meta'); return d ? d.data : null; }

/** Turns the code from Facebook's sign-in into lasting Page tokens and finds each Page's Instagram account. */
export async function finishConnect(code, redirectUri) {
  const short = await graph('/oauth/access_token', { client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, redirect_uri: redirectUri, code });
  const long = await graph('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, fb_exchange_token: short.access_token });
  const me = await graph('/me', { fields: 'id,name', access_token: long.access_token });
  const pages = await graph('/me/accounts', { fields: 'id,name,access_token,instagram_business_account{id,username,profile_picture_url}', limit: '100', access_token: long.access_token });
  const list = (pages.data || []).map(p => ({ id: p.id, name: p.name, token: p.access_token, ig: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username || '' } : null }));
  const doc = { user: me.name, connectedAt: new Date().toISOString(), userToken: long.access_token, tokenExpires: long.expires_in ? Date.now() + Number(long.expires_in) * 1000 : 0, pages: list, defaultPage: (list.find(p => p.ig) || list[0] || {}).id || '' };
  await writeDoc('meta', doc);
  return doc;
}

/** What the browser may see: no tokens. */
export const publicMeta = m => m ? { user: m.user, connectedAt: m.connectedAt, tokenExpires: m.tokenExpires || 0, adsAccess: !!m.userToken, defaultPage: m.defaultPage, pages: m.pages.map(p => ({ id: p.id, name: p.name, ig: p.ig })) } : null;
