/**
 * One Gmail integration for two apps: the Seagirt reports and the Project Intelligence communication drafts (PIC-…)
 * share the same Google sign-in, send route, confirmation rules and audit (projects/seagirt/server/gmail/api.mjs). The
 * Gmail API asks its `reports` adapter for a draft's context; this routes PI ids to Project Intelligence and every other
 * id to Seagirt, unchanged. `getPi` is read at call time (the PI plugin is created after the Seagirt one).
 */
export const isPiDraft = id => /^PIC-\d{8}-[0-9a-f]{8}$/.test(String(id ?? ''));

export function composeReportAccess(seagirt, getPi) {
  const pick = id => (isPiDraft(id) && getPi() ? getPi() : seagirt);
  return {
    sendContext: (req, file, id, o) => pick(id).sendContext(req, file, id, o),
    recordSend: (req, file, id, o) => pick(id).recordSend(req, file, id, o),
  };
}
