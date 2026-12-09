/**
 * Suggested starter questions for Ask the Twin, by role perspective and screen. These are QUESTIONS only: the answers
 * always come from the assistant's lookups at the time they are asked.
 */
const BY_ROLE = {
  'project-manager': ['What is blocking construction over the next six weeks?', 'Which activities need intervention?', 'What should I focus on this week?'],
  'bim-manager': ['Which model findings affect upcoming work?', 'Which model deliveries are still waiting for acceptance?', 'What needs my review?'],
  'information-manager': ['Which deliverables are overdue?', 'Which information exchanges are still pending?', 'Who is late with information others need?'],
  'bim-coordinator': ['Which coordination findings need review?', 'Show me issues affecting upcoming activities.', 'Which clashes are on Level 2?'],
  'document-controller': ['Which documents are waiting for review?', 'Which acknowledgements are missing?', 'Which submissions are outstanding?'],
  'design-engineer': ['What information am I waiting for?', 'Which engineering inputs are overdue?', 'Who is waiting on my work?'],
  'bim-modeller': ['What should I work on today?', 'Which model corrections are assigned to me?', 'Which tasks are waiting for information?'],
};
/** Questions about what is selected on screen (the server resolves "this" from the validated selection). */
const BY_SELECTION = {
  activity: ['Why is this blocked?', 'What needs to happen before it can start?', 'Who is responsible for the blockers?'],
  issue: ['Is this a genuine clash?', 'Which activities could it affect?', 'Who needs to review it?'],
  auditFinding: ['Why did this fail?', 'Which elements are affected?', 'Who should correct it?'],
  element: ['What is this?', 'Which records refer to this element?'],
  default: ['What is this?', 'Who is responsible for this?', 'What evidence supports it?'],
};
export function startersFor(role, screen) {
  const sel = screen?.element ? 'element' : screen?.params?.activity ? 'activity' : (() => { const m = /^WI-([a-zA-Z]+)-/.exec(screen?.params?.item ?? '') ?? /^([a-zA-Z]+):/.exec(screen?.params?.show ?? ''); return m ? m[1] : null; })();
  const own = BY_ROLE[role] ?? BY_ROLE['project-manager'];
  return sel ? [...(BY_SELECTION[sel] ?? BY_SELECTION.default).slice(0, 2), ...own.slice(0, 2)] : own;
}
