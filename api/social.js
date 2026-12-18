/* Posting to Instagram and Facebook from ALM Lab HQ.
   /api/social?a=upload|media|state|post|check|caption|disconnect|page */
import { handleUpload } from '@vercel/blob/client';
import { get, del } from '@vercel/blob';
import Anthropic from '@anthropic-ai/sdk';
import { storageReady, readDoc, updateDoc, deleteDoc } from './_lib/store.js';
import { loadAuth, isSignedIn } from './_lib/auth.js';
import { graph, loadMeta, publicMeta, metaReady, sign, signedOk } from './_lib/meta.js';
import { aiClient } from './_lib/agents.js';
import { normalise, newId } from '../shared/core.js';

export const config = { maxDuration: 300 };

const send = (res, status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
async function readBody(req, limit) {
  if (req.body !== undefined && req.body !== null) { if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return null; } } return req.body; }
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) return null; chunks.push(c); }
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { return null; }
}
const sameOrigin = req => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === (req.headers['x-forwarded-host'] || req.headers.host); } catch { return false; } };
const host = req => 'https://' + (req.headers['x-forwarded-host'] || req.headers.host);
const MEDIA_TTL = 24 * 3600 * 1000;
const mediaUrl = (req, secret, pathname) => { const e = Date.now() + MEDIA_TTL; return `${host(req)}/api/social?a=media&p=${encodeURIComponent(pathname)}&e=${e}&s=${sign(secret, pathname + '|' + e)}`; };
const loadPosts = async () => ((await readDoc('posts'))?.data?.items) || [];
const savePost = (post) => updateDoc('posts', () => ({ items: [] }), d => { d.items = Array.isArray(d.items) ? d.items : []; const i = d.items.findIndex(x => x.id === post.id); if (i >= 0) d.items[i] = post; else d.items.push(post); d.items = d.items.slice(-200); });

/** Sends a saved post to Facebook and/or Instagram now. */
export async function publish(req, auth, page, post) {
  const link = mediaUrl(req, auth.secret, post.pathname), caption = post.caption, kind = post.kind;
  post.status = 'sent'; post.publishedAt = new Date().toISOString();
  if (post.want.fb) {
    try {
      const r = kind === 'video'
        ? await graph(`/${page.id}/videos`, { file_url: link, description: caption, access_token: page.token }, 'POST')
        : await graph(`/${page.id}/photos`, { url: link, caption, access_token: page.token }, 'POST');
      post.fb = { status: 'posted', id: r.post_id || r.id };
    } catch (e) { post.fb = { status: 'error', error: e.message }; }
  }
  if (post.want.ig) {
    if (!page.ig) post.ig = { status: 'error', error: 'This Page has no Instagram business account linked.' };
    else try {
      const r = await graph(`/${page.ig.id}/media`, kind === 'video'
        ? { media_type: 'REELS', video_url: link, caption, share_to_feed: 'true', access_token: page.token }
        : { image_url: link, caption, access_token: page.token }, 'POST');
      post.ig = { status: 'processing', container: r.id, account: page.ig.username };
    } catch (e) { post.ig = { status: 'error', error: e.message }; }
  }
  await savePost(post);
  return post;
}

/** Publishes every scheduled post whose time has come. Used by the HQ while open and by the daily job. */
export async function publishDue(req, auth) {
  const m = await loadMeta(); if (!m) return 0;
  const due = (await loadPosts()).filter(p => p.status === 'scheduled' && Date.parse(p.scheduledAt) <= Date.now());
  for (const p of due) { const page = m.pages.find(x => x.id === p.page.id); if (!page) { p.status = 'sent'; p.fb = p.want.fb ? { status: 'error', error: 'Page no longer connected' } : null; await savePost(p); continue; } await publish(req, auth, page, p); }
  return due.length;
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const a = url.searchParams.get('a') || 'state';
  try {
    if (!storageReady()) return send(res, 503, { error: 'Storage is not connected.' });
    const auth = await loadAuth();

    /* Meta fetches the video from here: a signed, expiring link, no sign-in needed */
    if (a === 'media') {
      const p = url.searchParams.get('p') || '', e = Number(url.searchParams.get('e')), s = url.searchParams.get('s');
      if (!auth || !p.startsWith('media/') || !(e > Date.now()) || !signedOk(auth.secret, p + '|' + e, s)) { res.statusCode = 403; return res.end('Link expired'); }
      const r = await get(p, { access: 'private' });
      if (!r || r.statusCode !== 200) { res.statusCode = 404; return res.end('Not found'); }
      res.statusCode = 200; res.setHeader('Content-Type', r.blob.contentType || 'application/octet-stream'); if (r.blob.size) res.setHeader('Content-Length', r.blob.size);
      const reader = r.stream.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; res.write(Buffer.from(value)); }
      return res.end();
    }

    if (!isSignedIn(req, auth)) return send(res, 401, { error: 'Sign in first.', code: 'auth' });
    if (req.method === 'POST' && !sameOrigin(req)) return send(res, 403, { error: 'Wrong origin' });

    if (a === 'upload') {
      const body = await readBody(req, 100_000);
      const out = await handleUpload({
        body, request: req,
        onBeforeGenerateToken: async (pathname) => {
          if (!/^media\/[\w.\- ]+$/.test(pathname)) throw new Error('Bad file name');
          return { allowedContentTypes: ['video/mp4', 'video/quicktime', 'image/jpeg', 'image/png'], maximumSizeInBytes: 1024 * 1024 * 1024, addRandomSuffix: true };
        },
      });
      return send(res, 200, out);
    }

    if (a === 'state') {
      const m = await loadMeta();
      return send(res, 200, { ready: metaReady(), meta: publicMeta(m), posts: (await loadPosts()).slice().reverse().slice(0, 40) });
    }
    if (a === 'due') { const n = await publishDue(req, auth); return send(res, 200, { published: n }); }
    if (a === 'unschedule') { const b = await readBody(req, 2000) || {}; const p = (await loadPosts()).find(x => x.id === b.id); if (p && p.status === 'scheduled') { await updateDoc('posts', () => ({ items: [] }), d => { d.items = d.items.filter(x => x.id !== p.id); }); try { await del(p.pathname); } catch { /* gone */ } } return send(res, 200, { ok: true }); }
    if (a === 'disconnect') { await deleteDoc('meta'); return send(res, 200, { ok: true }); }
    if (a === 'page') {
      const b = await readBody(req, 2000) || {};
      await updateDoc('meta', () => null, d => { if (!d || !d.pages.some(p => p.id === b.page)) return false; d.defaultPage = b.page; });
      return send(res, 200, { ok: true });
    }

    if (a === 'caption') {
      const b = await readBody(req, 10_000) || {};
      const ai = aiClient(req);
      if (!ai) return send(res, 503, { error: 'The AI is not switched on.' });
      const state = normalise((await readDoc('state'))?.data);
      const r = await ai.client.messages.create({
        model: ai.model, max_tokens: 1500, output_config: { effort: 'low' },
        system: 'You write Instagram and Facebook captions for ALM Lab, a marketing agency in Ireland that gets local trades (roofers, cleaners, landscapers) more calls with Google Ads, Facebook ads and websites. Write one caption ready to paste: a strong first line, 2-4 short lines, a clear call to action (DM or WhatsApp), and 5-10 relevant hashtags at the end. Plain text, no quotes around it, nothing else.' + (state.settings.brain ? '\n\nThe owner\'s playbook:\n' + state.settings.brain.slice(0, 6000) : ''),
        messages: [{ role: 'user', content: 'The post is about: ' + String(b.about || 'our work').slice(0, 2000) + (b.platform ? '\nMainly for: ' + b.platform : '') }],
      });
      return send(res, 200, { caption: r.content.filter(x => x.type === 'text').map(x => x.text).join('').trim() });
    }

    if (a === 'post') {
      const b = await readBody(req, 50_000) || {};
      const m = await loadMeta();
      if (!m) return send(res, 400, { error: 'Connect Facebook & Instagram first.' });
      const page = m.pages.find(p => p.id === (b.page || m.defaultPage));
      if (!page) return send(res, 400, { error: 'Choose a Facebook Page.' });
      if (!String(b.pathname || '').startsWith('media/')) return send(res, 400, { error: 'Upload a video or photo first.' });
      const kind = b.kind === 'image' ? 'image' : 'video', caption = String(b.caption || '').slice(0, 2200);
      const post = { id: newId('p'), createdAt: new Date().toISOString(), kind, caption, pathname: b.pathname, page: { id: page.id, name: page.name }, want: { fb: !!b.fb, ig: !!b.ig }, fb: null, ig: null };
      const when = Date.parse(b.scheduledAt || '');
      if (when && when > Date.now() + 60_000) { post.scheduledAt = new Date(when).toISOString(); post.status = 'scheduled'; await savePost(post); return send(res, 200, { post }); }
      await publish(req, auth, page, post);
      await savePost(post);
      return send(res, 200, { post });
    }

    if (a === 'check') {
      const b = await readBody(req, 2000) || {};
      const post = (await loadPosts()).find(p => p.id === b.id);
      if (!post) return send(res, 404, { error: 'No such post.' });
      if (post.ig && post.ig.status === 'processing') {
        const m = await loadMeta(); const page = m && m.pages.find(p => p.id === post.page.id);
        if (!page) return send(res, 400, { error: 'Facebook is no longer connected.' });
        try {
          const st = await graph(`/${post.ig.container}`, { fields: 'status_code,status', access_token: page.token });
          if (st.status_code === 'FINISHED') {
            const pub = await graph(`/${page.ig.id}/media_publish`, { creation_id: post.ig.container, access_token: page.token }, 'POST');
            let permalink = ''; try { permalink = (await graph(`/${pub.id}`, { fields: 'permalink', access_token: page.token })).permalink || ''; } catch { /* the post is live either way */ }
            post.ig = { ...post.ig, status: 'posted', id: pub.id, permalink };
          } else if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') post.ig = { ...post.ig, status: 'error', error: st.status || 'Instagram could not process the video.' };
        } catch (e) { post.ig = { ...post.ig, status: 'error', error: e.message }; }
        await savePost(post);
      }
      if ((!post.ig || post.ig.status !== 'processing') && post.pathname && !post.kept && (post.ig || post.fb)) {
        const fbDone = !post.fb || post.fb.status !== 'processing';
        if (fbDone && Date.now() - Date.parse(post.createdAt) > 6 * 3600 * 1000) { try { await del(post.pathname); } catch { /* already gone */ } post.kept = true; await savePost(post); }
      }
      return send(res, 200, { post });
    }
    return send(res, 404, { error: 'Unknown action' });
  } catch (e) {
    console.error('social error', a, e.message, e.meta || '');
    if (e instanceof Anthropic.APIError) return send(res, 502, { error: 'The AI could not write that just now.' });
    return send(res, 500, { error: String(e.message || 'Something went wrong.').slice(0, 300) });
  }
}
