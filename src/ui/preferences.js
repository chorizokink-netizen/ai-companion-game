export const languages = { uk: 'Українська', pl: 'Polski', en: 'English' };
export const fontSizes = ['standard', 'large', 'largest'];
export const defaultPreferences = {language:'auto', fontSize:'standard', contrast:false, region:'auto'};

export function uiLanguage(selection, locales = []) {
  if (Object.hasOwn(languages, selection)) return selection;
  for (const locale of locales) {
    const code = String(locale).toLowerCase().split(/[-_]/)[0];
    if (Object.hasOwn(languages, code)) return code;
  }
  return 'uk';
}

export function preferences(value) {
  return {
    language: Object.hasOwn(languages, value?.language) ? value.language : 'auto',
    fontSize: fontSizes.includes(value?.fontSize) ? value.fontSize : 'standard',
    contrast: value?.contrast === true,
    region: ['PL','UA','GB','other'].includes(value?.region) ? value.region : 'auto',
  };
}
