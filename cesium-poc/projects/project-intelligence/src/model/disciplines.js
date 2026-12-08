/**
 * Discipline groups and the words / model codes that name them (generic AEC vocabulary), shared by the server's
 * projection and the browser (e.g. to match a workspace discipline to a project's own facet value: Mechanical ↔ HVAC).
 */
export const DISCIPLINES = Object.freeze([
  ['Architecture', /\b(architect\w*|ark|arc|interiors?)\b/i], ['Structural', /\b(struct\w*|struc|str)\b/i], ['Electrical', /\b(electric\w*|ele|elec|lighting)\b/i],
  ['Mechanical', /\b(mechanical|hvac|ventilation|heating|cooling|mep)\b/i], ['Plumbing', /\b(plumbing|drainage|domestic water|sanitary)\b/i], ['Fire', /\b(fire|sprinkler)\b/i], ['Civil', /\b(civil|external works|landscap\w*)\b/i],
]);
export const disciplineOf = text => DISCIPLINES.find(([, re]) => re.test(String(text ?? '')))?.[0] ?? null;
