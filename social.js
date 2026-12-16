/* ALM Lab HQ — Social: connect Facebook & Instagram, upload a video or photo, write a caption, post. */
import { S, $, esc, on, toast, stamp, render } from './lib.js';

const SOC = { loaded: false, loading: false, data: null, file: null, uploaded: null, progress: 0, busy: false, err: '', caption: '', about: '', fb: true, ig: true };
async function call(a, body) {
  const r = await fetch('/api/social?a=' + a, { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
  return j;
}
async function load() {
  if (SOC.loading) return; SOC.loading = true;
  try { SOC.data = await call('state'); SOC.err = ''; } catch (e) { SOC.err = e.message; }
  SOC.loaded = true; SOC.loading = false;
  if (S.tab === 'social') render();
  for (const p of (SOC.data && SOC.data.posts) || []) if (p.ig && p.ig.status === 'processing') { setTimeout(() => check(p.id), 4000); break; }
}
async function check(id) {
  try {
    const { post } = await call('check', { id });
    const list = SOC.data.posts; const i = list.findIndex(x => x.id === id); if (i >= 0) list[i] = post;
    if (S.tab === 'social') render();
    if (post.ig && post.ig.status === 'processing') setTimeout(() => check(id), 6000);
    else if (post.ig && post.ig.status === 'posted') toast('Live on Instagram');
  } catch { setTimeout(() => check(id), 10000); }
}

const pill = (x, label) => !x ? '' : `<span class="pill ${x.status === 'posted' ? 'good' : x.status === 'error' ? 'bad' : 'warn'}">${label}: ${x.status === 'posted' ? 'live' : x.status === 'error' ? 'failed' : 'processing…'}</span>`;

export function socialView() {
  if (!SOC.loaded) { load(); return '<section class="card"><p class="empty">Loading…</p></section>'; }
  const d = SOC.data || {}, m = d.meta;
  const msg = new URLSearchParams((location.hash.split('?')[1]) || '').get('m');
  if (!d.ready && !m) return `${msg ? `<p class="note">${esc(msg)}</p>` : ''}<section class="card"><h2>Social</h2><p class="muted" style="margin-top:6px">Almost there. Add <b>META_APP_ID</b> and <b>META_APP_SECRET</b> from your Meta app (App settings, Basic) to the almlaboffice project in Vercel (Settings, Environment Variables), then ask Claude to redeploy.</p></section>`;
  if (!m) return `${msg ? `<p class="note">${esc(msg)}</p>` : ''}<section class="card"><h2>Connect Facebook & Instagram</h2><p class="muted" style="margin:6px 0 14px">Log in with the Facebook account that manages your ALM Lab Page. Your Instagram must be a Business or Creator account linked to that Page. No password is stored here.</p><a class="btn primary" href="/api/meta?start=1">Connect with Facebook</a></section>`;
  const page = m.pages.find(p => p.id === m.defaultPage) || m.pages[0];
  const posts = d.posts || [];
  const fileInfo = SOC.uploaded ? `<p class="small" style="color:var(--green-soft)">✓ ${esc(SOC.uploaded.name)} uploaded</p>` : SOC.file ? `<p class="small muted">Uploading ${esc(SOC.file.name)}… ${SOC.progress}%</p><div class="meter dark"><i style="width:${SOC.progress}%"></i></div>` : '';
  return `${msg ? `<p class="note">${esc(msg)}</p>` : ''}
    <section class="card"><div class="spread"><div><h2>New post</h2><p class="small muted">${esc(page ? page.name : '')}${page && page.ig ? ' · @' + esc(page.ig.username) : ' · no Instagram linked to this Page'}</p></div>
      ${m.pages.length > 1 ? `<select id="soc-page" class="btn sm">${m.pages.map(p => `<option value="${p.id}" ${p.id === page.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}</div>
      <label class="field" style="margin-top:14px"><span>Video or photo (MP4, MOV, JPG or PNG)</span><input type="file" id="soc-file" accept="video/mp4,video/quicktime,image/jpeg,image/png"></label>${fileInfo}
      <label class="field" style="margin-top:12px"><span>What's it about? (for the AI caption)</span><input id="soc-about" value="${esc(SOC.about)}" placeholder="e.g. roof repair in Tallaght, before and after"></label>
      <div class="row"><button class="btn sm" data-act="soc-caption" ${SOC.busy ? 'disabled' : ''}>✨ Write caption</button></div>
      <label class="field" style="margin-top:12px"><span>Caption</span><textarea id="soc-caption" rows="6">${esc(SOC.caption)}</textarea></label>
      <div class="seg" style="margin-bottom:14px"><label><input type="checkbox" id="soc-ig" ${SOC.ig ? 'checked' : ''} ${page && page.ig ? '' : 'disabled'}><span>Instagram</span></label><label><input type="checkbox" id="soc-fb" ${SOC.fb ? 'checked' : ''}><span>Facebook</span></label></div>
      <button class="btn primary" data-act="soc-post" ${SOC.busy || !SOC.uploaded ? 'disabled' : ''} style="width:100%">${SOC.busy ? 'Working…' : 'Post now'}</button>
    </section>
    <section class="card"><h3>Posts</h3>${posts.map(p => `<div class="list-item"><div class="spread"><div class="li-title">${esc((p.caption || '(no caption)').split('\n')[0].slice(0, 80))}</div><span class="small dim">${stamp(p.createdAt)}</span></div>
      <div class="row wrap" style="gap:6px;margin-top:6px">${pill(p.ig, 'Instagram')}${pill(p.fb, 'Facebook')}${p.ig && p.ig.permalink ? `<a class="linkbtn" href="${esc(p.ig.permalink)}" target="_blank" rel="noopener">Open</a>` : ''}</div>
      ${[p.ig, p.fb].filter(x => x && x.status === 'error').map(x => `<div class="li-sub" style="color:var(--bad)">${esc(x.error)}</div>`).join('')}</div>`).join('') || '<p class="empty">Nothing posted from here yet.</p>'}</section>
    <section class="card"><div class="spread"><p class="small muted">Connected as ${esc(m.user)} · ${stamp(m.connectedAt)}</p><div class="row"><a class="btn sm" href="/api/meta?start=1">Reconnect</a><button class="btn sm danger" data-act="soc-disconnect">Disconnect</button></div></div></section>`;
}

const keep = () => { const c = $('#soc-caption'), a = $('#soc-about'), ig = $('#soc-ig'), fb = $('#soc-fb'); if (c) SOC.caption = c.value; if (a) SOC.about = a.value; if (ig) SOC.ig = ig.checked; if (fb) SOC.fb = fb.checked; };
document.addEventListener('change', async e => {
  if (e.target.id === 'soc-page') { await call('page', { page: e.target.value }).catch(() => {}); SOC.loaded = false; render(); return; }
  if (e.target.id !== 'soc-file') return;
  const f = e.target.files && e.target.files[0]; if (!f) return;
  keep(); SOC.file = f; SOC.uploaded = null; SOC.progress = 0; render();
  try {
    const { upload } = await import('https://esm.sh/@vercel/blob@2.9.0/client');
    const safe = f.name.replace(/[^\w.\- ]+/g, '_').slice(-80) || 'upload';
    const blob = await upload('media/' + safe, f, { access: 'private', handleUploadUrl: '/api/social?a=upload', multipart: f.size > 50 * 1024 * 1024, onUploadProgress: p => { SOC.progress = Math.round(p.percentage); const bar = document.querySelector('.meter.dark i'); if (bar) bar.style.width = SOC.progress + '%'; } });
    SOC.uploaded = { name: f.name, pathname: blob.pathname, kind: f.type.startsWith('image/') ? 'image' : 'video' };
  } catch (err) { toast('Upload failed: ' + (err.message || err)); }
  SOC.file = null; keep(); render();
});
on('soc-caption', async () => {
  keep(); if (!SOC.about && !SOC.uploaded) return toast('Say what the post is about first');
  SOC.busy = true; render();
  try { const r = await call('caption', { about: SOC.about || (SOC.uploaded && SOC.uploaded.name) }); SOC.caption = r.caption; } catch (e) { toast(e.message); }
  SOC.busy = false; render();
});
on('soc-post', async () => {
  keep(); if (!SOC.uploaded) return; if (!SOC.ig && !SOC.fb) return toast('Pick Instagram, Facebook or both');
  SOC.busy = true; render();
  try {
    const { post } = await call('post', { pathname: SOC.uploaded.pathname, kind: SOC.uploaded.kind, caption: SOC.caption, ig: SOC.ig, fb: SOC.fb, page: SOC.data.meta.defaultPage });
    SOC.data.posts.unshift(post); SOC.uploaded = null; SOC.caption = ''; SOC.about = '';
    toast(post.ig && post.ig.status === 'processing' ? 'Sent. Instagram is processing the video…' : 'Done');
    if (post.ig && post.ig.status === 'processing') setTimeout(() => check(post.id), 5000);
  } catch (e) { toast(e.message); }
  SOC.busy = false; render();
});
on('soc-disconnect', async () => { if (!confirm('Disconnect Facebook & Instagram from the HQ?')) return; await call('disconnect', {}).catch(() => {}); SOC.loaded = false; render(); });
