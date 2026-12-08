/**
 * An area a later phase delivers: a clear unavailable state with what it will hold. No data, KPI or list is shown.
 */
import { esc } from '../ui/dom.js';
import { emptyState } from '../ui/components.js';

export function mountPlanned({ host, section, role }) {
  host.innerHTML = `<section class="pi-page">
    <header class="pi-pagehead"><div><h1>${esc(section.label)}</h1><div class="pi-pagehead-meta">Not available yet</div></div></header>
    <div class="pi-card pi-planned">${emptyState({ icon: section.icon, title: `${section.label} is not available yet`,
      text: `${section.planned ?? ''} As ${role.label}, this area will answer: ${role.question}` })}
      <p class="pi-small pi-muted" style="text-align:center;margin:0 0 12px">Nothing is shown until the records it needs exist. Missing evidence is treated as unknown, never as passed.</p></div>
  </section>`;
  return { destroy() {} };
}

/** A section that cannot show anything for this project, with why and where to fix it. */
export function mountNotice({ host, section, app, iconName = 'info', title, text, action = null }) {
  host.innerHTML = `<section class="pi-page">
    <header class="pi-pagehead"><div><h1>${esc(section.label)}</h1><div class="pi-pagehead-meta">${esc(app.project?.name ?? '')}</div></div></header>
    <div class="pi-card pi-planned">${emptyState({ icon: iconName, title, text,
      actions: action ? `<button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-notice-go="${esc(action[0])}">${esc(action[1])}</button>` : '' })}</div>
  </section>`;
  const onClick = event => { const t = event.target.closest('[data-notice-go]'); if (t) app.go(t.dataset.noticeGo); };
  host.addEventListener('click', onClick);
  return { destroy() { host.removeEventListener('click', onClick); } };
}
