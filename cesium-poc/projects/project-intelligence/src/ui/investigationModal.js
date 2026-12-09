/**
 * The ONE investigation modal of Project Intelligence (My Workspace, Ask the Twin "investigate"): a shell with a fixed
 * header (record, status, expand, close), a tab bar, a scrolling body and a fixed footer (back, previous / next, a
 * secondary action menu, one primary action). The caller fills it; this module owns only behaviour:
 *
 *   one instance at a time (opening again replaces the content, never stacks) · dimmed, non-scrolling background whose
 *   scroll position is kept · Escape and the close button · focus moved in on open, kept inside (Tab cycles), returned
 *   to the element that opened it · hide / show while another surface (a draft drawer, a report preview) is in front.
 */
import { esc, icon } from './dom.js';
import './investigationModal.css';

let active = null;

export function createInvestigationModal({ onClose = () => {}, onClick = () => {}, label = 'Investigation' } = {}) {
  const scrim = document.createElement('div');
  scrim.className = 'im-scrim';
  scrim.innerHTML = `<div class="im" role="dialog" aria-modal="true" aria-label="${esc(label)}">
    <header class="im-head" data-im="head"></header><nav class="im-tabs" role="tablist" data-im="tabs"></nav>
    <div class="im-body" data-im="body" tabindex="-1"></div><footer class="im-foot" data-im="foot"></footer></div>`;
  const box = scrim.querySelector('.im');
  const part = k => scrim.querySelector(`[data-im="${k}"]`);
  let opener = null, scrollY = 0, open = false;
  const key = e => {
    if (!open || scrim.hidden) return;
    if (e.key === 'Escape' && !document.querySelector('.pi-drawer, .rp-scrim, .rp-confirm-scrim, .im-menu')) { e.preventDefault(); api.close(); return; }
    if (e.key === 'Escape' && document.querySelector('.im-menu')) { e.preventDefault(); document.querySelector('.im-menu')?.remove(); return; }
    if (e.key === 'Tab') {
      const f = [...box.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
    }
  };
  scrim.addEventListener('mousedown', e => { if (e.target === scrim) api.close(); });
  scrim.addEventListener('click', e => onClick(e));
  const lock = on => {
    if (on) { scrollY = window.scrollY; document.documentElement.classList.add('im-locked'); }
    else { document.documentElement.classList.remove('im-locked'); window.scrollTo(0, scrollY); }
  };

  const api = {
    part,
    get isOpen() { return open; },
    get root() { return box; },
    /** Shows the modal (if another investigation modal is open, it is closed first: never two). */
    open({ focusTarget = null } = {}) {
      if (active && active !== api) active.close();
      active = api;
      if (!open) { opener = document.activeElement; document.body.append(scrim); lock(true); document.addEventListener('keydown', key, true); open = true; }
      scrim.hidden = false;
      (focusTarget ?? part('body')).focus({ preventScroll: true });
    },
    /** New content: header, tabs and footer HTML; the body is reset to the top. */
    render({ head, tabs, foot }) {
      if (head !== undefined) part('head').innerHTML = head;
      if (tabs !== undefined) { part('tabs').innerHTML = tabs; part('tabs').hidden = !tabs; }
      if (foot !== undefined) part('foot').innerHTML = foot;
    },
    body(html, { keepScroll = false } = {}) { const b = part('body'); const y = b.scrollTop; b.innerHTML = html; b.scrollTop = keepScroll ? y : 0; return b; },
    /** Temporarily out of the way (a draft or a report is in front); show() brings it back unchanged. */
    hide() { scrim.hidden = true; },
    show() { if (open) { scrim.hidden = false; part('body').focus({ preventScroll: true }); } },
    close() {
      if (!open) return;
      open = false;
      document.removeEventListener('keydown', key, true);
      document.querySelector('.im-menu')?.remove();
      scrim.remove(); lock(false);
      if (active === api) active = null;
      onClose();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    },
    /** A small menu of secondary actions anchored to a footer button. items: [{ id, label, icon }] */
    menu(anchor, items, choose) {
      document.querySelector('.im-menu')?.remove();
      const m = document.createElement('div');
      m.className = 'im-menu'; m.setAttribute('role', 'menu');
      m.innerHTML = items.map(x => `<button type="button" role="menuitem" data-mi="${esc(x.id)}">${icon(x.icon ?? 'arrow', 15)} ${esc(x.label)}</button>`).join('');
      box.append(m);
      const r = anchor.getBoundingClientRect(), b = box.getBoundingClientRect();
      m.style.right = `${Math.max(8, b.right - r.right)}px`; m.style.bottom = `${Math.max(8, b.bottom - r.top + 6)}px`;
      m.querySelector('button')?.focus();
      const off = e => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); document.removeEventListener('mousedown', off); } };
      setTimeout(() => document.addEventListener('mousedown', off), 0);
      m.addEventListener('click', e => { const t = e.target.closest('[data-mi]'); if (t) { m.remove(); document.removeEventListener('mousedown', off); choose(t.dataset.mi); } });
    },
  };
  return api;
}

/** "Return to My Workspace" after a full investigation: a small chip until the user goes back (or dismisses it). */
const RETURN_KEY = 'pi.ws.return';
export function rememberWorkspace(state) { try { sessionStorage.setItem(RETURN_KEY, JSON.stringify({ ...state, at: Date.now() })); } catch { /* not kept */ } }
export function takeWorkspace(project, role, section = 'workspace') {
  try {
    const s = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null');
    if (!s || s.project !== project || s.role !== role || (s.section ?? 'workspace') !== section || Date.now() - s.at > 2 * 3600e3) return null;
    return s;
  } catch { return null; }
}
export function forgetWorkspace() { try { sessionStorage.removeItem(RETURN_KEY); } catch { /* nothing */ } document.querySelector('.im-return')?.remove(); }
const SCREEN = { workspace: 'My Workspace', overview: 'Project Overview', delivery: 'Information Delivery', readiness: 'Construction Readiness', knowledge: 'Project Knowledge', coordination: 'BIM Coordination', 'bim-quality': 'BIM Quality', engineering: 'Engineering', modelling: 'Modelling', 'document-management': 'Document Management' };
const stored = () => { try { return JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null'); } catch { return null; } };
export function showReturnChip(app, label, section = 'workspace') {
  document.querySelector('.im-return')?.remove();
  const chip = document.createElement('div');
  chip.className = 'im-return';
  chip.innerHTML = `<button type="button" data-ret>${icon('arrow', 15)} Return to ${esc(SCREEN[stored()?.section ?? section] ?? 'the previous screen')}${label ? ` · ${esc(label)}` : ''}</button><button type="button" data-x aria-label="Dismiss">${icon('close', 14)}</button>`;
  chip.addEventListener('click', e => {
    if (e.target.closest('[data-x]')) { forgetWorkspace(); return; }
    if (!e.target.closest('[data-ret]')) return;
    let s = null; try { s = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null'); } catch { /* none */ }
    chip.remove();
    app.go(s?.section ?? section, s?.query ?? {});
  });
  document.body.append(chip);
}
