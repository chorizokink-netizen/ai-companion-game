import roster from './companion-roster.json' with { type: 'json' };

// The shared release flag is also read by stages, the service worker and the server.
// A disabled companion stays in the source tree and can be restored by flipping the flag.
export const MARKO_ENABLED = roster.markoEnabled === true;
export const DEFAULT_COMPANION_ID = 'mira';
export const ENABLED_COMPANION_IDS = Object.freeze(MARKO_ENABLED ? ['mira', 'marko'] : ['mira']);
export const ENABLED_COMPANION_GENDERS = Object.freeze(ENABLED_COMPANION_IDS.map(id => id === 'marko' ? 'male' : 'female'));
export const ENABLED_NEURAL_PORTRAIT_IDS = Object.freeze(
  ENABLED_COMPANION_IDS.flatMap(id => [1, 2, 3].map(variant => `${id}-${variant}`))
);

export function companionFamily(value) {
  if (typeof value !== 'string') return null;
  const id = value.trim().toLowerCase();
  if (id === 'female' || id === 'woman') return 'mira';
  if (id === 'male' || id === 'man' || id === 'mark') return 'marko';
  return /^(mira|marko)(?:-[1-3])?$/.exec(id)?.[1] ?? null;
}

export function isCompanionEnabled(value) {
  return ENABLED_COMPANION_IDS.includes(companionFamily(value));
}

export function resolveCompanionId(value) {
  return isCompanionEnabled(value) ? companionFamily(value) : DEFAULT_COMPANION_ID;
}

export function companionGender(value) {
  return resolveCompanionId(value) === 'marko' ? 'male' : 'female';
}
