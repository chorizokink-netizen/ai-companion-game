// Release switch: keep Marko's assets and source in Git for a later re-enable.
export const MARKO_ENABLED = false;

export function getEnabledCompanionSex(value) {
  return MARKO_ENABLED && value === 'male' ? 'male' : 'female';
}

export function getEnabledPortraitIds(knownIds) {
  return knownIds.filter(id => MARKO_ENABLED || !/^mark(?:o)?(?:-|$)/i.test(id));
}

export const COMPANION_ASSET_DISABLED_PATTERN = /(?:^|[/_.-])(?:marko?|male|man)(?:$|[/_.@-])/i;
export function isDisabledCompanionAsset(path) {
  return !MARKO_ENABLED && COMPANION_ASSET_DISABLED_PATTERN.test(path);
}

export const ENABLED_COMPANION_SEXES = MARKO_ENABLED ? ['female', 'male'] : ['female'];
