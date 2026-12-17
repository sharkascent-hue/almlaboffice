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

/** Very small, safe formatter: escape everything, then allow **bold** and "- " list lines. */
function fmt(text) {
  return esc(text).split('\n').map(line => {
    let l = line.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s+(.*)$/, '<b>$1</b>');
    if (/^\s*[-•]\s+/.test(l)) l = '<span class="li">' + l.replace(/^\s*[-•]\s+/, '') + '</span>';
    return l;
  }).join('\n').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
let three = null, scene3d = null, root = null, current = null, busy = false;
const chats = {}; // agentId -> { loaded, messages: [{role,text,actions,err}] }
const listMode = () => { try { return localStorage.getItem('almlab_hq_list') === '1'; } catch { return false; } };

/* ---------- chat ---------- */
function chatHtml(agent) {
  const c = chats[agent.id] || { messages: [] }, name = S.data.settings.ownerName;
  const msgs = c.messages.map(m => `${m.actions && m.actions.length ? `<div class="did">${m.actions.map(a => `<span>✓ ${esc(a)}</span>`).join('')}</div>` : ''}<div class="msg ${m.err ? 'a err' : m.role === 'user' ? 'u' : 'a'}">${m.role === 'user' || m.err ? esc(m.text) : fmt(m.text)}</div>`).join('');
  return `<section class="chat" aria-label="Chat with the ${esc(agent.name)}">
    <div class="chat-head"><span class="avatar" style="--c:${agent.color}">${agent.short}</span><div style="flex:1;min-width:0"><h2>${esc(agent.name)}</h2><p>${esc(agent.blurb)}</p></div><button class="btn primary sm" data-act="chat-exit">Exit ×</button></div>
    ${S.ai ? '' : '<p class="note">The agents are not switched on yet, so they cannot answer. Everything else in the HQ works.</p>'}
    <div class="msgs" id="msgs" aria-live="polite"><div class="msg a intro">Hi${name ? ' ' + esc(name) : ''}, I'm your ${esc(agent.name)}. ${esc(agent.blurb)} What do you need?</div>${msgs}${busy ? '<div class="msg a"><span class="typing" aria-label="Working"><i></i><i></i><i></i></span> <span class="dim small">Working on it… searches can take a minute</span></div>' : ''}</div>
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
  const msgs = $('#msgs');
  const last = msgs.querySelector('.msg.a:last-of-type');
  if (last && !busy && last.offsetHeight > msgs.clientHeight * 0.6) msgs.scrollTop = last.offsetTop - msgs.offsetTop - 8; else msgs.scrollTop = msgs.scrollHeight;
  $('#composer').addEventListener('submit', e => { e.preventDefault(); send(input.value); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(min-width:700px)').matches) { e.preventDefault(); send(input.value); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; });
}
async function send(text) {
  text = String(text || '').trim();
  if (!text || busy || !current) return;
  const agent = current, c = chats[agent.id] = chats[agent.id] || { loaded: true, messages: [] };
  c.messages.push({ role: 'user', text }); busy = true; paintChat();
  if (scene3d && scene3d.working) scene3d.working(agent.id);
  try {
    const r = await api('chat', { agent: agent.id, message: text, today: today() });
    c.messages.push({ role: 'assistant', text: r.reply, actions: r.actions });
    if (r.state) adopt(r.state);
  } catch (e) {
    if (e instanceof AuthError) { location.reload(); return; }
    c.messages.push({ role: 'assistant', text: e.message || 'That did not go through. Try again.', err: true });
  }
  busy = false;
  if (scene3d && scene3d.working) scene3d.working(null);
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
  renderer.outputColorSpace = T.SRGBColorSpace;
  host.prepend(renderer.domElement);
  const scene = new T.Scene(); scene.background = new T.Color('#07090c'); scene.fog = new T.Fog('#07090c', 55, 140);
  const cam = new T.PerspectiveCamera(38, 1, 0.5, 400);
  scene.add(new T.HemisphereLight('#9fb4ff', '#0b0e12', 0.55));
  const key = new T.DirectionalLight('#dfe8ff', 0.9); key.position.set(-14, 30, 18); scene.add(key);

  const mat = (c, o) => new T.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.1, ...(o || {}) });
  const glow = (c, i) => new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i == null ? 1.4 : i, roughness: 0.4 });
  const mats = [];
  const keep = m => (mats.push(m), m);
  const M = {
    ground: keep(mat('#0b0e12')), plate: keep(mat('#14171c', { roughness: 0.55, metalness: 0.3 })), room: keep(mat('#1b1f26', { roughness: 0.5, metalness: 0.2 })),
    frame: keep(mat('#2b313a', { metalness: 0.6, roughness: 0.35 })), glass: keep(new T.MeshStandardMaterial({ color: '#7fa8ff', transparent: true, opacity: 0.08, roughness: 0.1, metalness: 0.4, depthWrite: false })),
    desk: keep(mat('#e9ecf0', { roughness: 0.4 })), dark: keep(mat('#111317', { roughness: 0.5 })), head: keep(mat('#e7e4df', { roughness: 0.35 })),
    leaf: keep(mat('#2fa24a')), pot: keep(mat('#d9d9d4')), sofa: keep(mat('#2a2f37')), tower: keep(mat('#0f1217', { roughness: 0.9 })),
  };
  const box = (w, h, d, m, x, y, z, parent) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); (parent || scene).add(b); return b; };

  // canvas textures: lit city windows and agent screens
  const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
  const winTex = canvasTex(64, 128, (g, w, h) => { g.fillStyle = '#0c0f14'; g.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) if (Math.random() < 0.32) { g.fillStyle = Math.random() < 0.8 ? '#f4d58a' : '#8fd3ff'; g.globalAlpha = 0.35 + Math.random() * 0.6; g.fillRect(x, y, 4, 4); } });
  winTex.wrapS = winTex.wrapT = T.RepeatWrapping;
  const towerMat = keep(new T.MeshStandardMaterial({ color: '#0f1217', emissive: '#ffffff', emissiveMap: winTex, emissiveIntensity: 0.9, roughness: 0.9 }));
  const screenTex = color => canvasTex(128, 72, (g, w, h) => {
    g.fillStyle = '#081018'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.08)'; for (let y = 12; y < h; y += 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); let y = h * 0.7; g.moveTo(4, y);
    for (let x = 4; x < w; x += 10) { y = Math.max(10, Math.min(h - 8, y + (Math.random() - 0.58) * 16)); g.lineTo(x, y); } g.stroke();
    g.fillStyle = color; for (let i = 0; i < 6; i++) { const bh = 6 + Math.random() * 18; g.globalAlpha = 0.55; g.fillRect(8 + i * 9, h - bh - 4, 6, bh); }
  });

  // ground, skyline, floor plate with a faint green grid
  const ground = new T.Mesh(new T.PlaneGeometry(500, 500), M.ground); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.62; scene.add(ground);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 30; i++) {
    const a = rnd() * Math.PI * 2, r = 70 + rnd() * 45, h = 22 + rnd() * 50, w = 9 + rnd() * 8, d = 9 + rnd() * 8;
    const m = towerMat.clone(); m.emissiveMap = winTex.clone(); m.emissiveMap.needsUpdate = true; m.emissiveMap.repeat.set(w / 8, h / 10); keep(m);
    box(w, h, d, m, Math.cos(a) * r, h / 2 - 0.6, Math.sin(a) * r);
  }
  const RW = 7, RD = 6.4, COR = 3.4, COLS = 4, W = COLS * RW, D = RD * 2 + COR;
  box(W + 1.6, 0.6, D + 1.6, M.plate, 0, -0.3, 0);
  const grid = new T.GridHelper(W + 1.6, 40, '#1f6b35', '#16301f'); grid.position.y = 0.005; grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);
  const edge = keep(glow('#35e15d', 1.2));
  for (const [w, d, x, z] of [[W + 1.6, 0.08, 0, D / 2 + 0.8], [W + 1.6, 0.08, 0, -D / 2 - 0.8], [0.08, D + 1.6, W / 2 + 0.8, 0], [0.08, D + 1.6, -W / 2 - 0.8, 0]]) box(w, 0.06, d, edge, x, 0.02, z);

  const pick = [], anchors = [], rooms = {}, bots = [];
  AGENTS.forEach((agent, i) => {
    const col = i % COLS, back = i < COLS, g = new T.Group();
    g.position.set(-W / 2 + RW * (col + 0.5), 0, back ? -(COR / 2 + RD / 2) : (COR / 2 + RD / 2));
    const face = back ? 1 : -1;
    scene.add(g);
    const accent = keep(glow(agent.color, 1.6)), accentSoft = keep(glow(agent.color, 0.6));
    box(RW - 0.3, 0.06, RD - 0.3, M.room, 0, 0.03, 0, g);
    box(RW - 1.6, 0.03, 0.18, accent, 0, 0.08, face * (RD / 2 - 0.45), g);
    const h = 2.5;
    for (const [w, d, x, z] of [[RW - 0.3, 0.06, 0, -RD / 2 + 0.15], [RW - 0.3, 0.06, 0, RD / 2 - 0.15], [0.06, RD - 0.3, -RW / 2 + 0.15, 0], [0.06, RD - 0.3, RW / 2 - 0.15, 0]]) {
      box(w, h, d, M.glass, x, h / 2, z, g); box(w + 0.02, 0.06, d + 0.02, accentSoft, x, h, z, g);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.1, h, 0.1, M.frame, sx * (RW / 2 - 0.15), h / 2, sz * (RD / 2 - 0.15), g);
    const lamp = new T.PointLight(agent.color, 6, 7, 1.6); lamp.position.set(0, 2.3, 0); g.add(lamp);
    const dz = -face * 0.2;
    box(3.2, 0.1, 1.3, M.desk, 0, 1.0, dz, g);
    box(3.2, 0.02, 0.04, accent, 0, 1.06, dz + face * 0.64, g);
    for (const sx of [-1.4, 1.4]) box(0.1, 1.0, 1.1, M.dark, sx, 0.5, dz, g);
    for (const sx of [-0.78, 0.78]) {
      const st = keep(new T.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveMap: screenTex(agent.color), emissiveIntensity: 1.1, map: null, roughness: 0.3 }));
      box(1.4, 0.82, 0.07, M.dark, sx, 1.62, dz + face * 0.22, g);
      const scr = box(1.3, 0.72, 0.02, st, sx, 1.62, dz + face * 0.22 - face * 0.05, g); if (face < 0) scr.rotation.y = Math.PI;
      box(1.3, 0.72, 0.02, st, sx, 1.62, dz + face * 0.22 + face * 0.05, g);
      box(0.1, 0.24, 0.1, M.dark, sx, 1.15, dz + face * 0.22, g);
    }
    const az = dz - face * 1.25;
    box(0.9, 0.9, 0.12, M.dark, 0, 1.25, az - face * 0.42, g); box(0.9, 0.12, 0.9, M.dark, 0, 0.72, az, g);
    const bot = new T.Group(); bot.position.set(0, 0, az); g.add(bot);
    const body = new T.Mesh(new T.CapsuleGeometry(0.42, 0.7, 4, 14), M.dark); body.position.y = 1.32; bot.add(body);
    const band = new T.Mesh(new T.TorusGeometry(0.43, 0.06, 8, 28), accent); band.rotation.x = Math.PI / 2; band.position.y = 1.72; bot.add(band);
    const head = new T.Mesh(new T.SphereGeometry(0.44, 28, 20), M.head); head.position.y = 2.3; bot.add(head);
    const visor = new T.Mesh(new T.BoxGeometry(0.5, 0.1, 0.08), accent); visor.position.set(0, 2.34, face * 0.41); bot.add(visor);
    const halo = new T.Mesh(new T.TorusGeometry(0.3, 0.025, 6, 24), accent); halo.rotation.x = Math.PI / 2; halo.position.y = 2.95; bot.add(halo);
    bots.push({ bot, head, halo, phase: i * 0.9, id: agent.id });
    const px = (col % 2 ? -1 : 1) * (RW / 2 - 0.9), pz = -face * (RD / 2 - 0.9);
    const pot = new T.Mesh(new T.CylinderGeometry(0.28, 0.22, 0.5, 12), M.pot); pot.position.set(px, 0.3, pz); g.add(pot);
    const leaf = new T.Mesh(new T.IcosahedronGeometry(0.55, 0), M.leaf); leaf.position.set(px, 1.0, pz); g.add(leaf);
    const hit = box(RW - 0.4, 3, RD - 0.4, new T.MeshBasicMaterial({ visible: false }), 0, 1.5, 0, g); hit.userData.agent = agent.id; pick.push(hit);
    const wp = new T.Vector3(); head.getWorldPosition(wp);
    rooms[agent.id] = { head: wp.clone(), face, center: g.position.clone(), bot };
    anchors.push({ agent, pos: new T.Vector3(g.position.x, 3.5, g.position.z) });
  });
  for (const x of [-W / 4, W / 4]) { box(2.6, 0.5, 1, M.sofa, x, 0.3, 0); box(2.6, 0.5, 0.25, M.sofa, x, 0.75, -0.4); }
  // big wall screen in the corridor
  const wall = keep(new T.MeshStandardMaterial({ color: '#fff', emissive: '#fff', emissiveMap: screenTex('#35e15d'), emissiveIntensity: 1, roughness: 0.3 }));
  box(4.2, 2.2, 0.1, M.dark, 0, 1.9, 0.62); box(4, 2, 0.02, wall, 0, 1.9, 0.68);

  // data links from the Manager to every room, with pulses travelling along them
  const from = rooms.manager.center, pulses = [];
  const arcMat = new T.LineBasicMaterial({ color: '#35e15d', transparent: true, opacity: 0.35 });
  for (const a of AGENTS.slice(1)) {
    const to = rooms[a.id].center, mid = from.clone().add(to).multiplyScalar(0.5); mid.y = 6 + from.distanceTo(to) * 0.18;
    const curve = new T.QuadraticBezierCurve3(new T.Vector3(from.x, 3, from.z), mid, new T.Vector3(to.x, 3, to.z));
    scene.add(new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(40)), arcMat));
    const dot = new T.Mesh(new T.SphereGeometry(0.12, 10, 8), keep(glow(a.color, 2.2))); scene.add(dot);
    pulses.push({ curve, dot, t: Math.random(), speed: 0.12 + Math.random() * 0.1 });
  }

  labelsEl.innerHTML = anchors.map(a => `<button class="room-label" data-act="agent-open" data-id="${a.agent.id}"><i style="background:${a.agent.color}"></i>${esc(a.agent.room)}</button>`).join('');
  const labelEls = [...labelsEl.children];

  /* camera */
  const FIT = { theta: 0.72, phi: 0.92, radius: 46, target: new T.Vector3(1.5, 0, 4) };
  const view = { theta: FIT.theta, phi: FIT.phi, radius: FIT.radius, target: FIT.target.clone() };
  let goal = null, raf = 0, alive = true, showLabels = true, overview = true, working = null, last = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fitRadius = () => { const vf = T.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(vf) * cam.aspect); return Math.max(17 / Math.sin(hf), 13 / Math.sin(vf)); };
  const clamp = () => { view.phi = Math.max(0.25, Math.min(1.5, view.phi)); view.radius = Math.max(5, Math.min(110, view.radius)); };
  const v = new T.Vector3();
  function draw(time) {
    clamp();
    cam.position.set(view.target.x + view.radius * Math.sin(view.phi) * Math.sin(view.theta), view.target.y + view.radius * Math.cos(view.phi), view.target.z + view.radius * Math.sin(view.phi) * Math.cos(view.theta));
    cam.lookAt(view.target);
    if (!reduce) {
      const s = time / 1000;
      for (const b of bots) {
        const fast = working === b.id;
        b.bot.position.y = Math.sin(s * (fast ? 6 : 1.6) + b.phase) * (fast ? 0.05 : 0.035);
        b.head.rotation.y = Math.sin(s * 0.7 + b.phase) * 0.35;
        b.halo.rotation.z = s * (fast ? 5 : 1.2); b.halo.scale.setScalar(fast ? 1 + Math.sin(s * 8) * 0.15 : 1);
      }
      for (const p of pulses) { p.t = (p.t + p.speed / 30) % 1; p.dot.position.copy(p.curve.getPoint(p.t)); }
    }
    renderer.render(scene, cam);
    const w = host.clientWidth, h = host.clientHeight;
    anchors.forEach((a, i) => {
      v.copy(a.pos).project(cam);
      const ok = showLabels && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      labelEls[i].style.display = ok ? '' : 'none';
      if (ok) { labelEls[i].style.left = ((v.x + 1) / 2 * w) + 'px'; labelEls[i].style.top = ((1 - v.y) / 2 * h) + 'px'; }
    });
  }
  function tick(time) {
    raf = 0; if (!alive) return;
    if (goal) {
      const k = 0.14; let far = 0;
      for (const key of ['theta', 'phi', 'radius']) { const d = goal[key] - view[key]; view[key] += d * k; far += Math.abs(d); }
      far += view.target.distanceTo(goal.target); view.target.lerp(goal.target, k);
      if (far < 0.01) { Object.assign(view, { theta: goal.theta, phi: goal.phi, radius: goal.radius }); view.target.copy(goal.target); goal = null; }
    }
    if (goal || time - last > 33 || reduce) { last = time; draw(time); } // about 30 frames a second is plenty
    if (!document.hidden && (goal || !reduce)) raf = requestAnimationFrame(tick);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener('visibilitychange', onVis);
  function go(to) {
    let th = to.theta; while (th - view.theta > Math.PI) th -= Math.PI * 2; while (th - view.theta < -Math.PI) th += Math.PI * 2;
    goal = { ...to, theta: th };
    if (reduce) { Object.assign(view, { theta: th, phi: to.phi, radius: to.radius }); view.target.copy(to.target); goal = null; }
    kick();
  }
  function resize() { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); if (overview && !goal) view.radius = fitRadius(); kick(); }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();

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
  // A plain mouse wheel scrolls the page as normal; pinch on a trackpad (or Ctrl + wheel) zooms the office.
  el.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); overview = false; view.radius *= e.deltaY > 0 ? 1.06 : 0.94; kick(); }, { passive: false });
  kick();

  return {
    fit() { showLabels = true; overview = true; go({ theta: FIT.theta, phi: FIT.phi, radius: fitRadius(), target: FIT.target.clone() }); },
    focus(id) { const r = rooms[id]; if (!r) return; showLabels = false; overview = false; go({ theta: r.face > 0 ? 0 : Math.PI, phi: 1.32, radius: 5.4, target: new T.Vector3(r.head.x, 1.95, r.head.z) }); },
    working(id) { working = id; kick(); },
    nudge(kind) { goal = null; overview = false; if (kind === 'left') view.theta -= 0.28; if (kind === 'right') view.theta += 0.28; if (kind === 'up') view.phi -= 0.14; if (kind === 'down') view.phi += 0.14; if (kind === 'in') view.radius *= 0.82; if (kind === 'out') view.radius *= 1.2; kick(); },
    dispose() {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', onVis);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.emissiveMap) o.material.emissiveMap.dispose(); });
      mats.forEach(m => m.dispose()); Object.values(M).forEach(m => m.dispose()); renderer.dispose(); renderer.forceContextLoss?.(); el.remove();
    },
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
        <div class="studio-hint" id="studio-hint">Tap an agent to chat · drag to look around · pinch or + / − to zoom</div>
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
