export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const eur = (n, d) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: d ?? 2, maximumFractionDigits: d ?? 2 }).format(n || 0);
export const date = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
export const q = new URLSearchParams(location.search);
export async function load(kind) {
  const r = await fetch(`/api/hq?a=public&kind=${kind}&id=${encodeURIComponent(q.get('id') || '')}&m=${encodeURIComponent(q.get('m') || '')}&s=${encodeURIComponent(q.get('s') || '')}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { document.getElementById('root').innerHTML = `<h1>Link not valid</h1><p class="mute">${esc(j.error || 'This page could not be found.')}</p>`; return null; }
  return j;
}
export const brand = b => `<div class="brand"><img src="/img/logo.png" alt=""><div><b>${esc(b.name)}</b><span>${esc(b.site)}</span></div></div>`;
