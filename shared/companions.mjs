// Release switches: archived source and media remain in Git.
export const MARKO_ENABLED = false;
export const SINGLE_MIRA_PORTRAIT = 'mira-2';
export const DEFAULT_MIRA_PORTRAIT = SINGLE_MIRA_PORTRAIT || 'mira-1';

export function getEnabledCompanionSex(value) {
  return MARKO_ENABLED && value === 'male' ? 'male' : 'female';
}
export const COMPANION_ASSET_DISABLED_PATTERN = new RegExp(
  '(?:^|[/_.-])(?:' + [
    ...(!MARKO_ENABLED ? ['marko?', 'male', 'man'] : []),
    ...(SINGLE_MIRA_PORTRAIT ? ['mira-1', 'mira-2', 'mira-3'].filter(id=>id!==SINGLE_MIRA_PORTRAIT) : [])
  ].join('|') + ')(?:$|[/_.@-])', 'i');
export function isDisabledCompanionAsset(path) {
  return (!MARKO_ENABLED || !!SINGLE_MIRA_PORTRAIT) && COMPANION_ASSET_DISABLED_PATTERN.test(path.replaceAll('\\','/'));
}
export function getEnabledPortraitIds(knownIds) {
  return knownIds.filter(id=>!isDisabledCompanionAsset(id));
}
export const ENABLED_COMPANION_SEXES = MARKO_ENABLED ? ['female', 'male'] : ['female'];
