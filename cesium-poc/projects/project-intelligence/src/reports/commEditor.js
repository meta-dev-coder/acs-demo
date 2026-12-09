/**
 * Phase 5.4: the ONE communication draft editor of Project Intelligence (record drafts from every workspace, report
 * distribution, escalation, agenda, meeting invitation drafts). It extends the earlier draft editor:
 *
 *   recipients   one compact line with the proposed recipients from the project's documents (a simulated or undocumented
 *                contact is marked, never filled in as an address); To / CC / BCC are the user's
 *   attachments  the report's real files (checkboxes); the draft records exactly which files go with it
 *   use          Copy · Download .eml (opens as an editable draft in a mail program) · Send with Gmail
 *   Gmail        the same Google sign-in and send flow as Seagirt (/api/gmail): Connect Gmail (popup), then Send opens a
 *                confirmation of the recipients, subject and attachments; only the user's confirmation sends it, once
 *                (idempotency key). Nothing is ever sent automatically.
 */
import { PI_API, piRequest, getActiveProject } from '../ui/api.js';
import { esc, fmtBytes, icon } from '../ui/dom.js';
import './reports.css';

const GMAIL = '/api/gmail';
const STATE_TEXT = { DRAFT: 'Draft', SENDING: 'Sending…', SENT: 'Sent', FAILED: 'Send failed', SEND_STATUS_UNKNOWN: 'Send status unknown' };
const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');

async function gmailStatus() {
  try { const r = await fetch(`${GMAIL}/status`, { credentials: 'same-origin' }); return r.ok ? await r.json() : { configured: false, missing: ['server'] }; } catch { return { configured: false, missing: ['server'] }; }
}

/** Create a record-based draft (the earlier editor's entry point) and open it. */
export async function openRecordDraft(drawer, recordId, activityId = null, type = 'information', extra = {}) {
  const { draft } = await piRequest('/intel/comms', { method: 'POST', body: { type, recordId, ...(activityId ? { activityId } : {}), ...extra } });
  return openCommDraft(drawer, draft.id, { draft });
}

/** Open an existing draft (PIC-…) in the drawer. */
export async function openCommDraft(drawer, draftId, { draft = null, onChange = null } = {}) {
  let d = draft ?? (await piRequest(`/intel/comms/${encodeURIComponent(draftId)}`)).draft;
  const reportFiles = d.reportId ? await allFiles(d.reportId, d.revision).catch(() => []) : [];
  let gmail = await gmailStatus();
  const el = drawer.open({ title: `${d.typeLabel} (draft)`, subtitle: `${d.recordId ?? d.reportId ?? ''}${d.activityId ? ` for ${d.activityId}` : ''} · ${d.id}`, width: 680, body: '<div class="rp-draft"></div>' });
  const host = el.querySelector('.rp-draft');
  const locked = () => ['SENT', 'SENDING', 'SEND_STATUS_UNKNOWN'].includes(d.sendState);

  function render(msg = null) {
    const atts = reportFiles.length ? reportFiles.map(f => `<label class="rp-att"><input type="checkbox" data-att="${esc(f.fileId)}" ${d.attachments.includes(f.fileId) ? 'checked' : ''} ${locked() ? 'disabled' : ''}>${icon('download', 14)}<span>${esc(f.fileName)}</span><small>${fmtBytes(f.bytes)} · r${f.revision}</small></label>`).join('') : '<p class="pi-small pi-muted">No report file is attached to this draft.</p>';
    const g = !gmail.configured ? '<span class="pi-small pi-muted">Gmail sending is not configured on this server: use Copy or .eml.</span>'
      : !gmail.connected || gmail.reconnectRequired ? `<button type="button" class="pi-btn pi-btn-sm" data-gconnect>${icon('mail', 15)} ${gmail.reconnectRequired ? 'Reconnect Gmail' : 'Connect Gmail'}</button>`
        : `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-gsend ${locked() ? 'disabled' : ''}>${icon('send', 15)} Send with Gmail</button><span class="pi-small pi-muted">as ${esc(gmail.email)} · <button type="button" class="pi-btn-text pi-small" data-gdisconnect>disconnect</button></span>`;
    const sends = (d.sends ?? []).length ? `<p class="pi-small rp-sendstate t-${d.sendState === 'SENT' ? 'ok' : d.sendState === 'DRAFT' ? 'unk' : 'bad'}">${esc(STATE_TEXT[d.sendState] ?? d.sendState)}${d.sends.at(-1)?.at ? ` · ${esc(String(d.sends.at(-1).at).slice(0, 16).replace('T', ' '))} UTC` : ''}${d.sends.at(-1)?.failure ? ` · ${esc(d.sends.at(-1).failure.message)}` : ''}</p>` : '';
    host.innerHTML = `<form class="kg-draft-form" onsubmit="return false">
      <label class="pi-field">To<input data-f="to" value="${esc(d.to)}" placeholder="name@company.com, …" ${locked() ? 'disabled' : ''}></label>
      <div class="rp-row2"><label class="pi-field">CC<input data-f="cc" value="${esc(d.cc)}" ${locked() ? 'disabled' : ''}></label><label class="pi-field">BCC<input data-f="bcc" value="${esc(d.bcc)}" ${locked() ? 'disabled' : ''}></label></div>
      ${d.ccRoles?.length ? `<p class="pi-small pi-muted">Also concerned (documented roles): ${esc(d.ccRoles.join('; '))}</p>` : ''}
      <label class="pi-field">Subject<input data-f="subject" value="${esc(d.subject)}" ${locked() ? 'disabled' : ''}></label>
      <label class="pi-field">Message<textarea data-f="body" rows="13" ${locked() ? 'disabled' : ''}>${esc(d.body)}</textarea></label>
      ${d.reportId ? `<fieldset class="rp-atts"><legend>Attachments</legend>${atts}</fieldset>` : ''}
      ${d.illustrative ? '<p class="pi-small rp-demo">Demonstration data: the report and contacts come from a demo dataset.</p>' : ''}
      <div class="pi-actions rp-draft-acts">${g}<button type="button" class="pi-btn pi-btn-sm" data-copy>${icon('clipboard', 15)} Copy</button><a class="pi-btn pi-btn-sm" data-eml href="#">${icon('download', 15)} .eml</a>
        <button type="button" class="pi-btn pi-btn-sm pi-btn-text" data-save ${locked() ? 'hidden' : ''}>Save draft</button>${locked() ? '<button type="button" class="pi-btn pi-btn-sm" data-copydraft>New draft from this</button>' : ''}</div>
      ${sends}<p class="pi-small pi-muted" data-msg>${esc(msg ?? '')}</p></form>`;
  }
  const val = k => host.querySelector(`[data-f="${k}"]`)?.value ?? '';
  const msg = t => { const m = host.querySelector('[data-msg]'); if (m) m.textContent = t; };
  async function save() {
    if (locked()) return d;
    const body = { to: val('to'), cc: val('cc'), bcc: val('bcc'), subject: val('subject'), body: val('body'), ...(d.reportId ? { attachments: [...host.querySelectorAll('[data-att]:checked')].map(x => x.dataset.att) } : {}) };
    d = (await piRequest(`/intel/comms/${d.id}`, { method: 'PUT', body })).draft;
    onChange?.(d);
    return d;
  }
  async function download() {
    await save();
    const r = await fetch(`${PI_API}/intel/comms/${d.id}/eml`, { credentials: 'same-origin', headers: { 'x-pi-project': getActiveProject() ?? '' } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j?.error?.message ?? `Download failed (${r.status}).`); }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = `${d.id}.eml`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function connect() {
    const w = window.open(`${GMAIL}/auth/login`, 'gmail-auth', 'popup,width=520,height=680');
    if (!w) { msg('The browser blocked the sign-in window: allow pop-ups for this site and try again.'); return; }
    const on = async e => { if (e.origin !== location.origin || e.data?.type !== 'gmail-auth') return; window.removeEventListener('message', on); gmail = await gmailStatus(); render(e.data.ok ? `Gmail connected${e.data.email ? ` as ${e.data.email}` : ''}.` : `Gmail was not connected: ${e.data.message ?? ''}`); };
    window.addEventListener('message', on);
  }
  /** The confirmation: recipients, subject and attachments exactly as they will be sent; nothing goes without it. */
  async function confirmSend() {
    await save();
    const list = v => String(v ?? '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    const to = list(d.to), cc = list(d.cc), bcc = list(d.bcc);
    if (!to.length) { msg('Add at least one recipient address in To.'); return; }
    const files = reportFiles.filter(f => d.attachments.includes(f.fileId));
    const dlg = document.createElement('div');
    dlg.className = 'rp-confirm-scrim';
    const needAck = d.illustrative && !(gmail.testRecipients ?? []).length;
    dlg.innerHTML = `<div class="rp-confirm" role="dialog" aria-modal="true" aria-label="Confirm sending"><h3>${icon('send', 18)} Send this email?</h3>
      <dl><dt>From</dt><dd>${esc(gmail.email)}</dd><dt>To</dt><dd>${to.map(esc).join(', ')}</dd>${cc.length ? `<dt>CC</dt><dd>${cc.map(esc).join(', ')}</dd>` : ''}${bcc.length ? `<dt>BCC</dt><dd>${bcc.map(esc).join(', ')}</dd>` : ''}
        <dt>Subject</dt><dd>${esc(d.subject)}</dd><dt>Attachments</dt><dd>${files.length ? files.map(f => `${esc(f.fileName)} (${fmtBytes(f.bytes)})`).join('<br>') : 'none'}</dd></dl>
      ${needAck ? '<label class="rp-ack"><input type="checkbox" data-ack> I understand this is based on demonstration data (simulated workflow and contacts), not real project records.</label>' : ''}
      ${(gmail.testRecipients ?? []).length ? `<p class="pi-small pi-muted">Demonstration data can be sent only to the approved test recipients (${esc(gmail.testRecipients.join(', '))}).</p>` : ''}
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-yes ${needAck ? 'disabled' : ''}>Send now</button><button type="button" class="pi-btn pi-btn-sm" data-no>Cancel</button></div><p class="pi-small" data-res></p></div>`;
    document.body.append(dlg);
    const yes = dlg.querySelector('[data-yes]');
    dlg.querySelector('[data-ack]')?.addEventListener('change', e => { yes.disabled = !e.target.checked; });
    const close = () => dlg.remove();
    dlg.querySelector('[data-no]').onclick = close;
    dlg.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    yes.focus();
    yes.onclick = async () => {
      yes.disabled = true; const res = dlg.querySelector('[data-res]'); res.textContent = 'Sending…';
      try {
        const r = await fetch(`${GMAIL}/send`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-pi-project': getActiveProject() ?? '' }, body: JSON.stringify({ reportId: d.id, fileName: d.id, idempotencyKey: newKey(), acknowledgeIllustrative: needAck ? true : undefined }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { res.textContent = j?.error?.message ?? `Not sent (${r.status}).`; yes.disabled = false; return; }
        d = (await piRequest(`/intel/comms/${d.id}`)).draft; onChange?.(d);
        close();
        render(j.status === 'SENT' ? `Sent from ${j.sender} to ${[...j.to, ...j.cc, ...j.bcc].length} recipient(s)${j.attachmentCount ? ` with ${j.attachmentCount} attachment(s)` : ''}.` : j.status === 'SEND_STATUS_UNKNOWN' ? 'Send status could not be confirmed: check your Gmail Sent folder before trying again.' : `Not sent: ${j.failure?.message ?? 'Gmail refused the message.'}`);
      } catch (error) { res.textContent = `Not sent: ${error.message}`; yes.disabled = false; }
    };
  }

  host.addEventListener('click', async e => {
    const b = e.target.closest('button, a[data-eml]');
    if (!b) return;
    try {
      if (b.matches('[data-eml]')) { e.preventDefault(); await download(); msg('Downloaded the .eml draft with its attachments.'); }
      else if (b.matches('[data-copy]')) { await save(); const text = `To: ${d.to}\n${d.cc ? `Cc: ${d.cc}\n` : ''}Subject: ${d.subject}\n\n${d.body}`; try { await navigator.clipboard.writeText(text); msg('Copied (attachments are not part of copied text).'); } catch { msg('Copy is not available here: select the text and copy it.'); } }
      else if (b.matches('[data-save]')) { await save(); msg('Draft saved.'); }
      else if (b.matches('[data-gconnect]')) connect();
      else if (b.matches('[data-gdisconnect]')) { await fetch(`${GMAIL}/disconnect`, { method: 'POST', credentials: 'same-origin' }); gmail = await gmailStatus(); render('Gmail disconnected.'); }
      else if (b.matches('[data-gsend]')) await confirmSend();
      else if (b.matches('[data-copydraft]')) { const n = (await piRequest(`/intel/comms/${d.id}/copy`, { method: 'POST' })).draft; d = n; onChange?.(d); render('A new editable draft was made from the sent one.'); }
    } catch (error) { msg(error.message); }
  });
  render();
  return d;
}

/** The files of the draft's report revision (the latest revision for a record draft). */
async function allFiles(reportId, revision = null) {
  const { report } = await piRequest(`/intel/reports/${encodeURIComponent(reportId)}${revision ? `?revision=${revision}` : ''}`);
  return (report.files ?? []).filter(f => f.format !== 'png');
}
