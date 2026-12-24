import {ACTIVE_HEROINE,femalePortraitIds} from './heroine-config.mjs';
// Release switches: archived source and media remain in Git.
export const MARKO_ENABLED = false;
export const SINGLE_MIRA_PORTRAIT = ACTIVE_HEROINE.id;
export const DEFAULT_MIRA_PORTRAIT = SINGLE_MIRA_PORTRAIT || femalePortraitIds[0];

export function getEnabledCompanionSex(value) {
  return MARKO_ENABLED && value === 'male' ? 'male' : 'female';
}
const escapeRegex=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export const COMPANION_ASSET_DISABLED_PATTERN = new RegExp(
  '(?:^|[/_.-])(?:' + [
    ...(!MARKO_ENABLED ? ['marko?', 'male', 'man'] : []),
    ...(SINGLE_MIRA_PORTRAIT ? [...femalePortraitIds.filter(id=>id!==SINGLE_MIRA_PORTRAIT).map(escapeRegex),
      '(?!'+escapeRegex(SINGLE_MIRA_PORTRAIT)+'(?:$|[/_.@-]))(?:heroine-[a-z0-9]+|mira-[0-9]+)'] : [])
  ].join('|') + ')(?:$|[/_.@-])', 'i');
export function isDisabledCompanionAsset(path) {
  const name=String(path).replaceAll('\\','/');
  if((!MARKO_ENABLED || !!SINGLE_MIRA_PORTRAIT) && COMPANION_ASSET_DISABLED_PATTERN.test(name))return true;
  return false;
}
export function getEnabledPortraitIds(knownIds) {
  return knownIds.filter(id=>!isDisabledCompanionAsset(id));
}
export const ENABLED_COMPANION_SEXES = MARKO_ENABLED ? ['female', 'male'] : ['female'];
