/* ALM Lab HQ — the Studio: a 3D office where each agent has a room, plus the chat panel. */
import { AGENTS, agentById } from './shared/agents.js';
import { S, $, esc, api, adopt, on, toast, today, AuthError } from './lib.js';

const QUICK = {
  manager: ['Plan my day', 'What matters most this week?', "Write today's briefing"],
  sales: ['Who do I follow up today?', 'Write a follow-up for my newest lead', 'Draft a first message to a roofer'],
  ads: ['Which accounts need attention?', 'Where is money being wasted?', 'What should I test next?'],
  clients: ['Who could buy more from me?', 'Which clients are at risk?', 'What do I owe clients this week?'],
  web: ['Checklist before a site goes live', 'Plan this week\'s SEO jobs'],
  content: ['5 post ideas for ALM Lab', 'Script a short video about getting roofing leads'],
  money: ['Am I on track this month?', 'What is my profit so far?'],
  growth: ['3 ways to get more leads this week', 'Should I raise my prices?'],
};

let three = null, scene3d = null, root = null, current = null, busy = false;
const chats = {}; // agentId -> { loaded, messages: [{role,text,actions,err}] }
const listMode = () => { try { return localStorage.getItem('almlab_hq_list') === '1'; } catch { return false; } };

/* ---------- chat ---------- */
function chatHtml(agent) {
  const c = chats[agent.id] || { messages: [] }, name = S.data.settings.ownerName;
  const msgs = c.messages.map(m => `${m.actions && m.actions.length ? `<div class="did">${m.actions.map(a => `<span>✓ ${esc(a)}</span>`).join('')}</div>` : ''}<div class="msg ${m.err ? 'a err' : m.role === 'user' ? 'u' : 'a'}">${esc(m.text)}</div>`).join('');
  return `<section class="chat" aria-label="Chat with the ${esc(agent.name)}">
    <div class="chat-head"><span class="avatar" style="--c:${agent.color}">${agent.short}</span><div style="flex:1;min-width:0"><h2>${esc(agent.name)}</h2><p>${esc(agent.blurb)}</p></div><button class="btn primary sm" data-act="chat-exit">Exit ×</button></div>
    ${S.ai ? '' : '<p class="note">The agents are not switched on yet, so they cannot answer. Everything else in the HQ works.</p>'}
    <div class="msgs" id="msgs" aria-live="polite"><div class="msg a intro">Hi${name ? ' ' + esc(name) : ''}, I'm your ${esc(agent.name)}. ${esc(agent.blurb)} What do you need?</div>${msgs}${busy ? '<div class="msg a"><span class="typing" aria-label="Thinking"><i></i><i></i><i></i></span></div>' : ''}</div>
    <div class="quick">${(QUICK[agent.id] || []).map(q => `<button data-act="chat-quick">${esc(q)}</button>`).join('')}</div>
    <form class="composer" id="composer"><textarea id="chat-input" rows="1" placeholder="Message…" aria-label="Message the ${esc(agent.name)}" ${busy ? 'disabled' : ''}></textarea><button class="btn primary" ${busy ? 'disabled' : ''}>Send</button></form>
    <div class="spread"><button class="linkbtn" data-act="chat-clear">Clear chat</button></div>
    <p class="small dim">Agents can add and edit tasks, leads, money entries, ideas and notes, and delete only tasks they created themselves. They can't send, post or pay.</p>
  </section>`;
}
function paintChat(keepInput) {
  const box = $('#chat-root'); if (!box) return;
  const draft = keepInput ? ($('#chat-input') || {}).value : '';
  box.innerHTML = current ? chatHtml(current) : '';
  if (!current) return;
  const input = $('#chat-input'); if (draft) input.value = draft;
  const msgs = $('#msgs'); msgs.scrollTop = msgs.scrollHeight;
  $('#composer').addEventListener('submit', e => { e.preventDefault(); send(input.value); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(min-width:700px)').matches) { e.preventDefault(); send(input.value); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; });
}
async function send(text) {
  text = String(text || '').trim();
  if (!text || busy || !current) return;
  const agent = current, c = chats[agent.id] = chats[agent.id] || { loaded: true, messages: [] };
  c.messages.push({ role: 'user', text }); busy = true; paintChat();
  try {
    const r = await api('chat', { agent: agent.id, message: text, today: today() });
    c.messages.push({ role: 'assistant', text: r.reply, actions: r.actions });
    if (r.state) adopt(r.state);
  } catch (e) {
    if (e instanceof AuthError) { location.reload(); return; }
    c.messages.push({ role: 'assistant', text: e.message || 'That did not go through. Try again.', err: true });
  }
  busy = false;
  if (current === agent) paintChat();
}
async function openAgent(id, ask) {
  const agent = agentById(id); if (!agent || !root) return;
  current = agent; busy = false;
  root.querySelector('.studio')?.classList.add('chatting');
  $('#studio-exit').hidden = false; $('#studio-hint').hidden = true;
  if (scene3d) scene3d.focus(agent.id);
  paintChat();
  if (!chats[id] || !chats[id].loaded) {
    try { const r = await api('history', null, '&agent=' + id); chats[id] = { loaded: true, messages: r.history.map(m => ({ role: m.role, text: m.text, actions: m.actions })) }; if (current === agent && !busy) paintChat(true); }
    catch { chats[id] = chats[id] || { loaded: false, messages: [] }; }
  }
  if (ask) send(ask);
  else $('#chat-root').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function exitAgent() {
  current = null;
  root.querySelector('.studio')?.classList.remove('chatting');
  $('#studio-exit').hidden = true; $('#studio-hint').hidden = false;
  if (scene3d) scene3d.fit();
  paintChat(); scrollTo({ top: 0, behavior: 'smooth' });
}
on('chat-exit', exitAgent);
on('chat-quick', el => send(el.textContent));
on('chat-clear', async () => { if (!current) return; const id = current.id; try { await api('clearchat', { agent: id }); chats[id] = { loaded: true, messages: [] }; paintChat(); toast('Chat cleared'); } catch (e) { toast(e.message); } });
on('agent-open', el => openAgent(el.dataset.id));
on('studio-toggle', () => { try { localStorage.setItem('almlab_hq_list', listMode() ? '0' : '1'); } catch { /* preference just won't stick */ } const keep = current; unmountStudio(); mountStudio(root, keep && keep.id); });

/* ---------- the 3D office ---------- */
function buildScene(T, host, labelsEl) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  host.prepend(renderer.domElement);
  const scene = new T.Scene(); scene.background = new T.Color('#e6eaef'); scene.fog = new T.Fog('#e6eaef', 60, 150);
  const cam = new T.PerspectiveCamera(38, 1, 0.5, 400);
  scene.add(new T.HemisphereLight('#ffffff', '#b9c0c9', 1.9));
  const sun = new T.DirectionalLight('#ffffff', 1.5); sun.position.set(18, 30, 12); scene.add(sun);

  const mat = (c, o) => new T.MeshLambertMaterial({ color: c, ...(o || {}) });
  const M = { floor: mat('#c9ced5'), room: mat('#b4bac2'), frame: mat('#8f97a1'), glass: mat('#dfe9f2', { transparent: true, opacity: 0.28, depthWrite: false }), desk: mat('#f3f4f6'), dark: mat('#17191d'), screen: mat('#7aa5f5', { emissive: '#27469a', emissiveIntensity: 0.5 }), head: mat('#d6d3cf'), leaf: mat('#4fae5a'), pot: mat('#f1f1ee'), ground: mat('#dfe3e8'), tower: mat('#cdd4dd'), sofa: mat('#6d7480') };
  const box = (w, h, d, m, x, y, z, parent) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); (parent || scene).add(b); return b; };

  // ground, skyline, floor plate
  const ground = new T.Mesh(new T.PlaneGeometry(500, 500), M.ground); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.62; scene.add(ground);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, r = 70 + rnd() * 45, h = 22 + rnd() * 44; box(9 + rnd() * 8, h, 9 + rnd() * 8, M.tower, Math.cos(a) * r, h / 2 - 0.6, Math.sin(a) * r); }
  const RW = 7, RD = 6.4, COR = 3.4, COLS = 4;
  const W = COLS * RW, D = RD * 2 + COR;
  box(W + 1.6, 0.6, D + 1.6, M.floor, 0, -0.3, 0);

  const pick = [], anchors = [], rooms = {};
  AGENTS.forEach((agent, i) => {
    const col = i % COLS, back = i < COLS, g = new T.Group();
    g.position.set(-W / 2 + RW * (col + 0.5), 0, back ? -(COR / 2 + RD / 2) : (COR / 2 + RD / 2));
    const face = back ? 1 : -1; // agents look towards the corridor
    scene.add(g);
    box(RW - 0.3, 0.06, RD - 0.3, M.room, 0, 0.03, 0, g);
    box(RW - 1.6, 0.03, 0.5, mat(agent.color), 0, 0.08, face * (RD / 2 - 0.5), g); // door stripe in the agent's colour
    // glass walls + posts
    const h = 2.5;
    for (const [w, d, x, z] of [[RW - 0.3, 0.06, 0, -RD / 2 + 0.15], [RW - 0.3, 0.06, 0, RD / 2 - 0.15], [0.06, RD - 0.3, -RW / 2 + 0.15, 0], [0.06, RD - 0.3, RW / 2 - 0.15, 0]]) { box(w, h, d, M.glass, x, h / 2, z, g); box(w + 0.02, 0.08, d + 0.02, M.frame, x, h, z, g); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.12, h, 0.12, M.frame, sx * (RW / 2 - 0.15), h / 2, sz * (RD / 2 - 0.15), g);
    // desk, monitors, chair, agent, plant
    const dz = -face * 0.2;
    box(3.2, 0.1, 1.3, M.desk, 0, 1.0, dz, g);
    for (const sx of [-1.4, 1.4]) box(0.1, 1.0, 1.1, M.desk, sx, 0.5, dz, g);
    for (const sx of [-0.78, 0.78]) { box(1.4, 0.82, 0.07, M.dark, sx, 1.62, dz + face * 0.22, g); box(1.3, 0.72, 0.03, M.screen, sx, 1.62, dz + face * 0.22 - face * 0.05, g); box(1.3, 0.72, 0.03, M.screen, sx, 1.62, dz + face * 0.22 + face * 0.05, g); box(0.1, 0.24, 0.1, M.dark, sx, 1.15, dz + face * 0.22, g); }
    const az = dz - face * 1.25;
    box(0.9, 0.9, 0.12, M.dark, 0, 1.25, az - face * 0.42, g); box(0.9, 0.12, 0.9, M.dark, 0, 0.72, az, g);
    const body = new T.Mesh(new T.CapsuleGeometry(0.42, 0.7, 4, 12), M.dark); body.position.set(0, 1.32, az); g.add(body);
    const head = new T.Mesh(new T.SphereGeometry(0.44, 24, 18), M.head); head.position.set(0, 2.3, az); g.add(head);
    const band = new T.Mesh(new T.TorusGeometry(0.44, 0.07, 8, 24), mat(agent.color)); band.rotation.x = Math.PI / 2; band.position.set(0, 1.72, az); g.add(band);
    const px = (col % 2 ? -1 : 1) * (RW / 2 - 0.9), pz = -face * (RD / 2 - 0.9);
    const pot = new T.Mesh(new T.CylinderGeometry(0.28, 0.22, 0.5, 10), M.pot); pot.position.set(px, 0.3, pz); g.add(pot);
    const leaf = new T.Mesh(new T.IcosahedronGeometry(0.55, 0), M.leaf); leaf.position.set(px, 1.0, pz); g.add(leaf);
    const hit = box(RW - 0.4, 3, RD - 0.4, new T.MeshBasicMaterial({ visible: false }), 0, 1.5, 0, g); hit.userData.agent = agent.id; pick.push(hit);
    const wp = new T.Vector3(); head.getWorldPosition(wp);
    rooms[agent.id] = { head: wp.clone(), face, center: g.position.clone() };
    anchors.push({ agent, pos: new T.Vector3(g.position.x, 3.2, g.position.z) });
  });
  // corridor: sofas + arcs from the Manager's room to every other room
  for (const x of [-W / 4, W / 4]) { box(2.6, 0.5, 1, M.sofa, x, 0.3, 0); box(2.6, 0.5, 0.25, M.sofa, x, 0.75, -0.4); }
  const arcMat = new T.LineBasicMaterial({ color: '#35e15d', transparent: true, opacity: 0.55 });
  const from = rooms.manager.center;
  for (const a of AGENTS.slice(1)) {
    const to = rooms[a.id].center, mid = from.clone().add(to).multiplyScalar(0.5); mid.y = 6 + from.distanceTo(to) * 0.18;
    const curve = new T.QuadraticBezierCurve3(new T.Vector3(from.x, 2.7, from.z), mid, new T.Vector3(to.x, 2.7, to.z));
    scene.add(new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(32)), arcMat));
  }

  // labels (real buttons, so they are tappable and readable by screen readers)
  labelsEl.innerHTML = anchors.map(a => `<button class="room-label" data-act="agent-open" data-id="${a.agent.id}"><i style="background:${a.agent.color}"></i>${esc(a.agent.room)}</button>`).join('');
  const labelEls = [...labelsEl.children];

  /* camera: orbit around a target */
  const FIT = { theta: 0.72, phi: 0.92, radius: 46, target: new T.Vector3(1.5, 0, 4) };
  const view = { theta: FIT.theta, phi: FIT.phi, radius: FIT.radius, target: FIT.target.clone() };
  let goal = null, raf = 0, dirty = true, alive = true, showLabels = true;
  // far enough back that the whole floor fits whichever way the screen is turned
  const fitRadius = () => { const vf = T.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(vf) * cam.aspect); return Math.max(17 / Math.sin(hf), 13 / Math.sin(vf)); };
  const clamp = () => { view.phi = Math.max(0.25, Math.min(1.5, view.phi)); view.radius = Math.max(5, Math.min(110, view.radius)); };
  const v = new T.Vector3();
  function draw() {
    clamp();
    cam.position.set(view.target.x + view.radius * Math.sin(view.phi) * Math.sin(view.theta), view.target.y + view.radius * Math.cos(view.phi), view.target.z + view.radius * Math.sin(view.phi) * Math.cos(view.theta));
    cam.lookAt(view.target);
    renderer.render(scene, cam);
    const w = host.clientWidth, h = host.clientHeight;
    anchors.forEach((a, i) => {
      v.copy(a.pos).project(cam);
      const ok = showLabels && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      labelEls[i].style.display = ok ? '' : 'none';
      if (ok) { labelEls[i].style.left = ((v.x + 1) / 2 * w) + 'px'; labelEls[i].style.top = ((1 - v.y) / 2 * h) + 'px'; }
    });
  }
  function tick() {
    raf = 0; if (!alive) return;
    if (goal) {
      const k = 0.14; let far = 0;
      for (const key of ['theta', 'phi', 'radius']) { const d = goal[key] - view[key]; view[key] += d * k; far += Math.abs(d); }
      far += view.target.distanceTo(goal.target); view.target.lerp(goal.target, k);
      if (far < 0.01) { Object.assign(view, { theta: goal.theta, phi: goal.phi, radius: goal.radius }); view.target.copy(goal.target); goal = null; }
      dirty = true;
    }
    if (dirty) { dirty = false; draw(); }
    if (goal) raf = requestAnimationFrame(tick);
  }
  const kick = () => { dirty = true; if (!raf) raf = requestAnimationFrame(tick); };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function go(to) {
    // take the short way round
    let th = to.theta; while (th - view.theta > Math.PI) th -= Math.PI * 2; while (th - view.theta < -Math.PI) th += Math.PI * 2;
    goal = { ...to, theta: th };
    if (reduce) { Object.assign(view, { theta: th, phi: to.phi, radius: to.radius }); view.target.copy(to.target); goal = null; }
    kick();
  }

  let overview = true;
  function resize() { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); if (overview && !goal) view.radius = fitRadius(); kick(); }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();

  /* touch + mouse */
  const pts = new Map(); let moved = 0, downAt = 0, pinch = 0;
  const el = renderer.domElement; el.style.touchAction = 'none';
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) { moved = 0; downAt = performance.now(); } pinch = 0; goal = null; overview = false; });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 1) { moved += Math.abs(dx) + Math.abs(dy); view.theta -= dx * 0.006; view.phi -= dy * 0.005; kick(); }
    else if (pts.size === 2) { const [a, b] = [...pts.values()], dist = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) { view.radius *= pinch / dist; kick(); } pinch = dist; moved = 99; }
  });
  const up = e => {
    const had = pts.delete(e.pointerId); pinch = 0;
    if (!had || pts.size || moved > 8 || performance.now() - downAt > 500) return;
    const r = el.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
    const hit = ray.intersectObjects(pick, false)[0];
    if (hit) openAgent(hit.object.userData.agent);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = 0; });
  el.addEventListener('wheel', e => { e.preventDefault(); view.radius *= e.deltaY > 0 ? 1.08 : 0.92; kick(); }, { passive: false });

  return {
    fit() { showLabels = true; overview = true; go({ theta: FIT.theta, phi: FIT.phi, radius: fitRadius(), target: FIT.target.clone() }); },
    focus(id) { const r = rooms[id]; if (!r) return; showLabels = false; overview = false; go({ theta: r.face > 0 ? 0 : Math.PI, phi: 1.32, radius: 5.4, target: new T.Vector3(r.head.x, 1.95, r.head.z) }); },
    nudge(kind) { goal = null; overview = false; if (kind === 'left') view.theta -= 0.28; if (kind === 'right') view.theta += 0.28; if (kind === 'up') view.phi -= 0.14; if (kind === 'down') view.phi += 0.14; if (kind === 'in') view.radius *= 0.82; if (kind === 'out') view.radius *= 1.2; kick(); },
    dispose() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); scene.traverse(o => { if (o.geometry) o.geometry.dispose(); }); Object.values(M).forEach(m => m.dispose()); renderer.dispose(); renderer.forceContextLoss?.(); el.remove(); },
  };
}
on('pad', el => { if (!scene3d) return; const k = el.dataset.k; if (k === 'fit') { if (current) scene3d.focus(current.id); else scene3d.fit(); } else scene3d.nudge(k); });

/* ---------- mount ---------- */
const agentList = () => `<div class="agent-grid">${AGENTS.map(a => `<button class="agent-card" data-act="agent-open" data-id="${a.id}"><span class="avatar" style="--c:${a.color}">${a.short}</span><span><span class="li-title" style="display:block">${esc(a.name)}</span><span class="li-sub" style="display:block">${esc(a.blurb)}</span></span></button>`).join('')}</div>`;

export async function mountStudio(el, openId, ask) {
  root = el; current = null;
  const asList = listMode();
  el.innerHTML = asList
    ? `<div class="spread"><h2 style="font-size:22px;font-weight:800">Your agents</h2><button class="btn sm" data-act="studio-toggle">3D office</button></div>${agentList()}<span id="studio-exit" hidden></span><span id="studio-hint" hidden></span><div id="chat-root"></div>`
    : `<div class="studio"><div class="labels" id="labels"></div>
        <div class="studio-hint" id="studio-hint">Tap an agent to chat</div>
        <button class="studio-exit" id="studio-exit" data-act="chat-exit" hidden>← Exit office</button>
        <button class="studio-toggle" data-act="studio-toggle">List</button>
        <div class="pad" role="group" aria-label="Move the camera">
          <span></span><span></span><button data-act="pad" data-k="up" aria-label="Tilt up">▲</button><span></span>
          <button data-act="pad" data-k="in" aria-label="Zoom in">+</button><button data-act="pad" data-k="left" aria-label="Turn left">◀</button><button class="fit" data-act="pad" data-k="fit">Fit</button><button data-act="pad" data-k="right" aria-label="Turn right">▶</button>
          <button data-act="pad" data-k="out" aria-label="Zoom out">−</button><span></span><button data-act="pad" data-k="down" aria-label="Tilt down">▼</button><span></span>
        </div></div><div id="chat-root"></div>`;
  if (!asList) {
    try {
      three = three || await import('/vendor/three.module.min.js');
      if (root !== el || !el.isConnected) return;
      scene3d = buildScene(three, $('.studio', el), $('#labels', el));
    } catch (e) {
      console.warn('3D office unavailable, showing the list instead', e);
      $('.studio', el).outerHTML = `<p class="note">The 3D office could not start on this device, so here is the list instead.</p>${agentList()}`;
    }
  }
  if (openId) openAgent(openId, ask);
}
export function unmountStudio() { if (scene3d) { scene3d.dispose(); scene3d = null; } current = null; busy = false; }
