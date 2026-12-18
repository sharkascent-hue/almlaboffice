/* ALM Lab HQ — invoices, proposals, client reports and business details. */
import { newId, addDays, monthOf, addMonths, OPEN_STAGES } from './shared/core.js';
import { S, esc, today, money, dShort, monthName, commit, render, on, toast, openSheet, api, $ } from './lib.js';

const clientOf = id => S.data.clients.find(c => c.id === id);
const invTotal = v => (v.items || []).reduce((t, x) => t + (x.amount || 0), 0);
const waLink = (phone, text) => { let d = String(phone || '').replace(/[^0-9+]/g, ''); if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '353' + d.slice(1); return 'https://wa.me/' + d + '?text=' + encodeURIComponent(text); };
const parseItems = txt => String(txt || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = /^(.*?)[\s\-–:]*€?\s*([\d.,]+)\s*(\/\s*m(onth)?)?\s*$/i.exec(l); return m ? { desc: m[1].trim(), name: m[1].trim(), amount: Number(m[2].replace(/,/g, '')), price: Number(m[2].replace(/,/g, '')), monthly: !!m[3] } : { desc: l, name: l, amount: 0, price: 0, monthly: false }; });

/* ---------- share links ---------- */
async function share(kind, id, m, { phone, text }) {
  try {
    const { url } = await api('share', { kind, id, m });
    const msg = text + '\n' + url;
    openSheet({
      title: 'Send it', intro: 'This link opens a clean page your client can see without logging in.',
      html: `<label class="field"><span>Link</span><input value="${esc(url)}" readonly onclick="this.select()"></label>
        <label class="field"><span>Message</span><textarea id="share-msg" rows="4">${esc(msg)}</textarea></label>
        <div class="row wrap" style="margin-bottom:14px">${phone ? `<a class="btn primary" id="share-wa" href="${esc(waLink(phone, msg))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        <button type="button" class="btn" id="share-copy">Copy message</button><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open page</a></div>`,
    });
    $('#share-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#share-msg').value); toast('Copied'); } catch { toast('Copy did not work: select and copy it instead'); } };
    const ta = $('#share-msg'), wa = $('#share-wa'); if (ta && wa) ta.oninput = () => { wa.href = waLink(phone, ta.value); };
  } catch (e) { toast(e.message); }
}

/* ---------- business details (shown on invoices and proposals) ---------- */
export function businessSheet() {
  const b = S.data.settings.business || {};
  openSheet({
    title: 'Your business details', intro: 'Shown on invoices and proposals you send.',
    fields: [{ name: 'name', label: 'Business name', value: b.name || 'ALM Lab' }, { name: 'address', label: 'Address', type: 'textarea', value: b.address },
      [{ name: 'email', label: 'Email', type: 'email', value: b.email }, { name: 'phone', label: 'Phone', type: 'tel', value: b.phone }],
      [{ name: 'iban', label: 'IBAN (for payment)', value: b.iban }, { name: 'bic', label: 'BIC', value: b.bic }],
      [{ name: 'vat', label: 'VAT number (if registered)', value: b.vat }, { name: 'terms', label: 'Days to pay', type: 'number', step: '1', value: b.terms || 14 }]],
    onSubmit(v) { commit({ t: 'set', k: 'business', v }); toast('Saved'); },
  });
}
on('business-edit', businessSheet);

/* ---------- invoices ---------- */
export function invoicesSection() {
  const t = today(), list = (S.data.invoices || []).slice().sort((a, b) => (b.issued || '').localeCompare(a.issued || ''));
  const open = list.filter(v => v.status !== 'paid'), late = open.filter(v => v.due && v.due < t);
  const owed = open.reduce((s, v) => s + invTotal(v), 0);
  const noBiz = !(S.data.settings.business || {}).iban;
  return `<section class="card"><div class="card-head"><div><h2>Invoices</h2><p class="small muted">${open.length ? `${money(owed)} owed across ${open.length} invoice${open.length === 1 ? '' : 's'}${late.length ? ` · <b style="color:var(--bad)">${late.length} overdue</b>` : ''}` : 'Nothing owed right now.'}</p></div><button class="plus" data-act="inv-add" aria-label="New invoice">+</button></div>
    ${noBiz ? `<p class="note" style="margin-bottom:10px">Add your IBAN so invoices show how to pay. <button class="linkbtn" data-act="business-edit">Add business details</button></p>` : ''}
    ${list.slice(0, 25).map(v => { const c = clientOf(v.clientId), isLate = v.status !== 'paid' && v.due && v.due < t; return `<div class="list-item"><div class="spread"><button class="task-body" data-act="inv-edit" data-id="${v.id}" style="flex:1"><div class="li-title">${esc(c ? c.name : v.billTo.split('\n')[0] || 'No client')} · ${money(invTotal(v), true)}</div><div class="li-sub">No. ${esc(v.number)} · issued ${v.issued ? dShort(v.issued) : '–'} · due ${v.due ? dShort(v.due) : '–'}</div></button>
      <span class="pill ${v.status === 'paid' ? 'good' : isLate ? 'bad' : v.status === 'sent' ? 'warn' : ''}">${v.status === 'paid' ? 'Paid' : isLate ? 'Overdue' : v.status === 'sent' ? 'Sent' : 'Draft'}</span></div>
      <div class="row wrap" style="gap:6px;margin-top:8px"><button class="btn sm" data-act="inv-send" data-id="${v.id}">${v.status === 'draft' ? 'Send' : isLate ? 'Send reminder' : 'Send again'}</button>${v.status !== 'paid' ? `<button class="btn sm primary" data-act="inv-paid" data-id="${v.id}">Mark paid</button>` : ''}</div></div>`; }).join('') || '<p class="empty">No invoices yet. Tap + to make one, or "Invoice all retainers" to bill every active client at once.</p>'}
    <div class="row wrap" style="margin-top:12px"><button class="btn sm" data-act="inv-retainers">Invoice all retainers</button><button class="btn sm" data-act="business-edit">Business details</button></div></section>`;
}
const nextNumber = () => { const y = today().slice(0, 4); const n = (S.data.invoices || []).filter(v => (v.number || '').startsWith('ALM-' + y)).length + 1; return `ALM-${y}-${String(n).padStart(3, '0')}`; };
function invSheet(v, preset) {
  const isNew = !v, terms = (S.data.settings.business || {}).terms || 14;
  v = v || { number: nextNumber(), clientId: '', billTo: '', items: [], issued: today(), due: addDays(today(), terms), status: 'draft', note: '', ...(preset || {}) };
  openSheet({
    title: isNew ? 'New invoice' : 'Invoice ' + v.number,
    fields: [
      { name: 'clientId', label: 'Client', type: 'select', value: v.clientId, options: [['', 'Choose a client'], ...S.data.clients.map(c => [c.id, c.name])] },
      { name: 'billTo', label: 'Bill to (name and address shown on the invoice)', type: 'textarea', value: v.billTo },
      { name: 'items', label: 'What it is for, one line each with the amount', type: 'textarea', value: (v.items || []).map(x => `${x.desc} ${x.amount}`).join('\n'), placeholder: 'Google Ads management, January 800\nWebsite hosting 20' },
      [{ name: 'issued', label: 'Date', type: 'date', value: v.issued }, { name: 'due', label: 'Due', type: 'date', value: v.due }],
      [{ name: 'number', label: 'Invoice number', value: v.number }, { name: 'status', label: 'Status', type: 'select', value: v.status, options: [['draft', 'Draft'], ['sent', 'Sent'], ['paid', 'Paid']] }],
      { name: 'note', label: 'Note on the invoice (optional)', value: v.note },
    ],
    onSubmit(f) {
      const items = parseItems(f.items).map(x => ({ desc: x.desc, amount: x.amount }));
      if (!items.length) return 'Add at least one line with an amount.';
      if (!f.clientId && !f.billTo) return 'Choose a client or fill in who to bill.';
      const c = clientOf(f.clientId);
      commit({ t: 'upsert', c: 'invoices', item: { id: isNew ? newId('v') : v.id, ...f, billTo: f.billTo || (c ? c.name : ''), items } });
    },
    onDelete: isNew ? null : () => commit({ t: 'del', c: 'invoices', id: v.id }),
  });
}
on('inv-add', () => invSheet(null));
on('inv-add-client', el => { const c = clientOf(el.dataset.id); invSheet(null, c ? { clientId: c.id, billTo: c.name, items: c.retainer ? [{ desc: `${(c.services || [])[0] || 'Marketing'} management, ${monthName(monthOf(today()))}`, amount: c.retainer }] : [] } : null); });
on('inv-edit', el => invSheet(S.data.invoices.find(x => x.id === el.dataset.id)));
on('inv-retainers', () => {
  const ym = monthOf(today()), mName = monthName(ym);
  const due = S.data.clients.filter(c => c.status === 'active' && c.retainer > 0 && !S.data.invoices.some(v => v.clientId === c.id && (v.items || []).some(x => x.desc.includes(mName))));
  if (!due.length) return toast('Every active client already has an invoice for ' + mName);
  const terms = (S.data.settings.business || {}).terms || 14; let n = (S.data.invoices || []).filter(v => (v.number || '').startsWith('ALM-' + ym.slice(0, 4))).length;
  openSheet({ title: `Invoice ${due.length} retainers for ${mName}`, intro: 'Creates one draft invoice per client. You can check each one, then send.',
    html: `<table class="tbl" style="margin-bottom:14px">${due.map(c => `<tr><td>${esc(c.name)}</td><td>${money(c.retainer, true)}</td></tr>`).join('')}</table>`, submit: `Create ${due.length}`,
    onSubmit() { commit(due.map(c => ({ t: 'upsert', c: 'invoices', item: { id: newId('v'), number: `ALM-${ym.slice(0, 4)}-${String(++n).padStart(3, '0')}`, clientId: c.id, billTo: c.name, items: [{ desc: `${(c.services || [])[0] || 'Marketing'} management, ${mName}`, amount: c.retainer }], issued: today(), due: addDays(today(), terms), status: 'draft' } }))); toast('Drafts created'); } });
});
on('inv-send', el => {
  const v = S.data.invoices.find(x => x.id === el.dataset.id); if (!v) return;
  const c = clientOf(v.clientId), late = v.status !== 'paid' && v.due && v.due < today();
  const text = late ? `Hi${c && c.contact ? ' ' + c.contact.split(' ')[0] : ''}, just a reminder that invoice ${v.number} for ${money(invTotal(v), true)} was due on ${dShort(v.due)}. Here it is with the payment details:` : `Hi${c && c.contact ? ' ' + c.contact.split(' ')[0] : ''}, here's invoice ${v.number} for ${money(invTotal(v), true)}, due ${dShort(v.due)}. Payment details are on it:`;
  if (v.status === 'draft') commit({ t: 'upsert', c: 'invoices', item: { id: v.id, status: 'sent' } }, true);
  share('invoice', v.id, '', { phone: c && c.phone, text });
});
on('inv-paid', el => {
  const v = S.data.invoices.find(x => x.id === el.dataset.id); if (!v) return;
  const mid = newId('m');
  commit([{ t: 'upsert', c: 'invoices', item: { id: v.id, status: 'paid', paidOn: today(), moneyId: mid } }, { t: 'upsert', c: 'money', item: { id: mid, date: today(), type: 'in', amount: invTotal(v), category: 'Retainer', clientId: v.clientId, note: 'Invoice ' + v.number, by: 'you' } }]);
  toast('Marked paid and added to Money');
});

/* ---------- proposals ---------- */
export function proposalsSection() {
  const list = (S.data.proposals || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const label = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' };
  return `<section class="card"><div class="card-head"><div><h2>Proposals</h2><p class="small muted">Send a clean page with an Accept button.</p></div><button class="plus" data-act="prop-add" aria-label="New proposal">+</button></div>
    ${list.slice(0, 15).map(p => { const m = p.items.filter(x => x.monthly).reduce((t, x) => t + x.price, 0), o = p.items.filter(x => !x.monthly).reduce((t, x) => t + x.price, 0); return `<div class="list-item"><div class="spread"><button class="task-body" data-act="prop-edit" data-id="${p.id}" style="flex:1"><div class="li-title">${esc(p.to)} · ${esc(p.title)}</div><div class="li-sub">${[m ? money(m) + '/month' : '', o ? money(o) + ' one-off' : ''].filter(Boolean).join(' + ') || 'No prices yet'}${p.sentOn ? ' · sent ' + dShort(p.sentOn) : ''}</div></button><span class="pill ${p.status === 'accepted' ? 'good' : p.status === 'declined' ? 'bad' : p.status === 'sent' ? 'warn' : ''}">${label[p.status]}</span></div>
      ${p.status === 'draft' || p.status === 'sent' ? `<div class="row" style="margin-top:8px"><button class="btn sm ${p.status === 'draft' ? 'primary' : ''}" data-act="prop-send" data-id="${p.id}">${p.status === 'draft' ? 'Send' : 'Send again'}</button></div>` : ''}</div>`; }).join('') || '<p class="empty">No proposals yet.</p>'}</section>`;
}
function propSheet(p, preset) {
  const isNew = !p;
  p = p || { title: 'Google Ads to get you more calls', to: '', leadId: '', intro: '', items: [{ name: 'Google Ads management', detail: 'Campaign set-up, daily checks, monthly report', price: 800, monthly: true }], status: 'draft', validUntil: addDays(today(), 14), ...(preset || {}) };
  const leads = S.data.leads.filter(l => OPEN_STAGES.includes(l.stage));
  openSheet({
    title: isNew ? 'New proposal' : 'Proposal',
    fields: [
      [{ name: 'to', label: 'For (business)', value: p.to, required: true }, { name: 'leadId', label: 'Lead (optional)', type: 'select', value: p.leadId, options: [['', 'None'], ...leads.map(l => [l.id, l.business || l.name])] }],
      { name: 'title', label: 'Title', value: p.title, required: true },
      { name: 'intro', label: 'Intro (what you will do for them and why)', type: 'textarea', value: p.intro, placeholder: 'Hi John, as discussed: we set up Google Ads so you get calls for roof repairs across Dublin…' },
      { name: 'items', label: 'Services, one per line with the price. Add "/month" for monthly.', type: 'textarea', value: p.items.map(x => `${x.name} ${x.price}${x.monthly ? '/month' : ''}`).join('\n'), placeholder: 'Google Ads management 800/month\nNew website 900' },
      [{ name: 'validUntil', label: 'Valid until', type: 'date', value: p.validUntil }, { name: 'status', label: 'Status', type: 'select', value: p.status, options: [['draft', 'Draft'], ['sent', 'Sent'], ['accepted', 'Accepted'], ['declined', 'Declined']] }],
    ],
    onSubmit(f) {
      const old = new Map(p.items.map(x => [x.name, x.detail]));
      const items = parseItems(f.items).map(x => ({ name: x.name, price: x.price, monthly: x.monthly, detail: old.get(x.name) || '' }));
      if (!items.length) return 'Add at least one service.';
      commit({ t: 'upsert', c: 'proposals', item: { id: isNew ? newId('o') : p.id, ...f, items, ...(isNew ? { createdAt: new Date().toISOString(), by: 'you' } : {}), ...(f.status === 'accepted' || f.status === 'declined' ? { decidedOn: p.decidedOn || today() } : {}) } });
    },
    onDelete: isNew ? null : () => commit({ t: 'del', c: 'proposals', id: p.id }),
  });
}
on('prop-add', () => propSheet(null));
on('prop-edit', el => propSheet(S.data.proposals.find(x => x.id === el.dataset.id)));
on('prop-send', el => {
  const p = S.data.proposals.find(x => x.id === el.dataset.id); if (!p) return;
  const lead = S.data.leads.find(l => l.id === p.leadId);
  commit([{ t: 'upsert', c: 'proposals', item: { id: p.id, status: 'sent', sentOn: today(), followUp: addDays(today(), 2) } }, ...(lead ? [{ t: 'upsert', c: 'leads', item: { id: lead.id, stage: 'quoted', followUp: addDays(today(), 2) } }] : [])], true);
  share('proposal', p.id, '', { phone: lead && lead.phone, text: `Hi${lead ? ' ' + lead.name.split(' ')[0] : ''}, here's the proposal we talked about. You can accept it right on the page:` });
});

/* ---------- monthly client report ---------- */
on('report-send', el => {
  const c = clientOf(el.dataset.id); if (!c) return;
  const thisMonth = monthOf(today()), last = addMonths(thisMonth, -1);
  openSheet({ title: 'Monthly report for ' + c.name, intro: 'A results page for your client: leads, spend, cost per lead and the month before.',
    fields: [{ name: 'm', label: 'Month', type: 'seg', value: Number(today().slice(8)) <= 7 ? last : thisMonth, options: [[last, monthName(last)], [thisMonth, monthName(thisMonth) + ' so far']] }],
    submit: 'Make link',
    onSubmit(f) { setTimeout(() => share('report', c.id, f.m, { phone: c.phone, text: `Hi${c.contact ? ' ' + c.contact.split(' ')[0] : ''}, here's your results report for ${monthName(f.m)}:` }), 50); },
  });
});
