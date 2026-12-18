/* ALM Lab HQ — start-up: sign in, tabs, and drawing the current screen. */
import { newId } from './shared/core.js';
import { S, $, esc, api, AuthError, loadCache, clearCache, refresh, flush, setRender, setAuthLost, commit, on, openSheet, closeSheet, toast } from './lib.js';
import { VIEWS } from './views.js';
import { socialView } from './social.js';
VIEWS.social = socialView;

const TABS = [['board', 'Board'], ['reports', 'Reports'], ['leads', 'Leads'], ['clients', 'Clients'], ['ads', 'Ads'], ['money', 'Money'], ['growth', 'Growth'], ['social', 'Social'], ['brain', 'Brain'], ['studio', 'Studio']];
let studio = null, studioMounted = false;

/* Remember where you are, so a refresh keeps you on the same tab, sub-tab and scroll position. */
const UI_KEYS = ['tab', 'week', 'filter', 'reportTab', 'leadStage', 'adsRange', 'month'];
function rememberUI() {
  try { sessionStorage.setItem('almlab_hq_ui', JSON.stringify(Object.fromEntries(UI_KEYS.map(k => [k, S[k]])))); } catch { /* private mode */ }
  const want = '#/' + S.tab;
  if (!location.hash.startsWith(want)) history.replaceState(null, '', want);
}
function restoreUI() {
  try { const u = JSON.parse(sessionStorage.getItem('almlab_hq_ui') || 'null'); if (u) for (const k of UI_KEYS) if (u[k] != null) S[k] = u[k]; } catch { /* nothing saved */ }
  const m = /^#\/?([a-z]+)/.exec(location.hash);
  if (m && TABS.some(t => t[0] === m[1])) S.tab = m[1];
}
addEventListener('beforeunload', () => { try { sessionStorage.setItem('almlab_hq_scroll', String(scrollY)); } catch { /* ignore */ } });
addEventListener('hashchange', () => { const m = /^#\/?([a-z]+)/.exec(location.hash); if (m && m[1] !== S.tab && TABS.some(t => t[0] === m[1])) { S.tab = m[1]; draw(); } });
function draw() {
  rememberUI();
  const name = S.data.settings.ownerName;
  $('#title').textContent = name ? name + (/s$/i.test(name) ? "' HQ" : "'s HQ") : 'ALM Lab HQ';
  $('#tabs').innerHTML = TABS.map(([id, label]) => `<button class="tab" role="tab" data-act="tab" data-tab="${id}" aria-selected="${S.tab === id}">${label}</button>`).join('');
  const sel = $('#tabs [aria-selected="true"]'); if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
  const view = $('#view');
  if (S.tab === 'studio') {
    const open = S.openAgent, ask = S.askAgent; S.openAgent = S.askAgent = null;
    if (studioMounted && !open) return; // keep the 3D scene and chat alive while data changes underneath
    if (studioMounted) studio.unmountStudio();
    view.innerHTML = '<div id="studio-root" style="display:flex;flex-direction:column;gap:14px"><p class="empty">Opening the office…</p></div>';
    studioMounted = true;
    import('./studio.js').then(m => { studio = m; if (S.tab === 'studio') m.mountStudio($('#studio-root'), open, ask); })
      .catch(() => { studioMounted = false; view.innerHTML = '<section class="card"><p class="empty">The Studio could not load. Check your connection and open the tab again.</p></section>'; });
    return;
  }
  if (studioMounted) { studio && studio.unmountStudio(); studioMounted = false; }
  view.innerHTML = VIEWS[S.tab]();
}
setRender(draw);
on('tab', el => { S.tab = el.dataset.tab; history.pushState(null, '', '#/' + S.tab); draw(); scrollTo(0, 0); });

/* ---------- sign in / first-time setup ---------- */
function gate(html) { $('#app').hidden = true; const g = $('#gate'); g.hidden = false; g.innerHTML = `<div class="gate-box"><img src="/img/logo.png" alt="ALM Lab">${html}</div>`; return g; }
function gateForm(g, action, build, after) {
  const form = $('form', g), err = $('.form-err', g), btn = $('button[type=submit]', g);
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true; btn.disabled = true;
    try { await api(action, build(new FormData(form))); await after(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
  });
}
function showLogin() {
  const g = gate(`<h1>ALM Lab HQ</h1><p>Private. Sign in to open your command centre.</p>
    <form><label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
    <p class="form-err" hidden></p><button type="submit" class="btn primary" style="width:100%">Sign in</button></form>`);
  gateForm(g, 'login', fd => ({ password: fd.get('password') }), start);
}
function showSetup() {
  const g = gate(`<h1>Set up your HQ</h1><p>One time only. Choose the password you will use to open this page.</p>
    <form><label class="field"><span>Setup code</span><input name="code" autocomplete="off" autocapitalize="characters" required placeholder="ALM-XXXX-XXXX"></label>
    <label class="field"><span>Your first name</span><input name="name" autocomplete="given-name" required></label>
    <label class="field"><span>New password (8 characters or more)</span><input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
    <p class="form-err" hidden></p><button type="submit" class="btn primary" style="width:100%">Create my HQ</button></form>`);
  gateForm(g, 'setup', fd => ({ code: fd.get('code'), name: String(fd.get('name')).trim(), password: fd.get('password') }), async () => { clearCache(); await start(true); });
}

async function start(firstTime) {
  $('#gate').hidden = true; $('#app').hidden = false;
  draw();
  try { const y = Number(sessionStorage.getItem('almlab_hq_scroll')); if (y) requestAnimationFrame(() => scrollTo(0, y)); } catch { /* ignore */ }
  await refresh();
  if (firstTime === true && !S.data.habits.length) {
    commit([['Reply to every new lead', '#f5b83d'], ['Send 10 outreach messages', '#35e15d'], ['Post 1 piece of content', '#ff7ab8']].map(([name, color]) => ({ t: 'upsert', c: 'habits', item: { id: newId('h'), name, color } })));
  }
  flush();
}
setAuthLost(() => { closeSheet(); showLogin(); });

on('menu', () => openSheet({
  title: 'Settings',
  fields: [{ name: 'name', label: 'Your first name', value: S.data.settings.ownerName }],
  html: `<p class="small muted" style="margin:-4px 0 14px">Tip: in your phone's browser menu choose "Add to Home Screen" to open the HQ like an app.</p><p style="margin-bottom:14px"><button type="button" class="btn danger" data-act="signout">Sign out</button></p>`,
  onSubmit(v) { commit({ t: 'set', k: 'ownerName', v: v.name }); },
}));
on('signout', async () => { try { await api('logout', {}); } catch { /* signing out locally anyway */ } clearCache(); closeSheet(); location.reload(); });

async function boot() {
  restoreUI();
  const cached = loadCache();
  try {
    const st = await api('status');
    S.ai = !!st.ai;
    if (st.signedIn) return start();
    clearCache();
    return st.setupOpen && !st.hasPassword ? showSetup() : st.setupOpen ? showSetup() : showLogin();
  } catch (e) {
    if (e instanceof AuthError) return showLogin();
    if (cached) { S.offline = true; $('#gate').hidden = true; $('#app').hidden = false; draw(); toast('Offline: showing what was saved on this device'); return; }
    gate(`<h1>ALM Lab HQ</h1><p>${esc(e.code === 'no_storage' ? 'This copy of the site is not connected to the HQ storage, so the HQ cannot open here.' : 'Could not reach the server. Check your connection and reload.')}</p><button class="btn primary" onclick="location.reload()">Reload</button>`);
  }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden) { flush(); refresh(); } });
addEventListener('online', () => { flush(); });
setInterval(() => { if (!document.hidden && !$('#app').hidden && !$('#sheet-root').children.length) refresh(); }, 60000);
boot();
