import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePiperUkrainian as normalize} from './piper-uk-text.mjs';

test('preserves spoken punctuation for questions and pause boundaries', () => {
  assert.equal(normalize('Міро, збираєшся на прогулянку? Добре. Ходімо!'),
    'міро, збираєшся на прогулянку? добре. ходімо!');
  assert.equal(normalize('П’ю чай — хочеш теж…'), "п'ю чай, хочеш теж.");
});

test('suppresses emoji, emoji components, links, addresses and unread symbols', () => {
  assert.equal(normalize('Привіт 👩🏽‍💻, як ти? 🛑 7️⃣'), 'привіт, як ти?');
  assert.equal(normalize('Ось: https://example.com/a?q=b. Напиши на mira@example.com!'),
    'ось. напиши на!');
  assert.equal(normalize('🛑 🇺🇦 … # %% 📱'), '');
});

test('speaks integers, grouped thousands, signs and leading zeros', () => {
  assert.equal(normalize('Маю 2 чашки й 21 хвилину.'), 'маю дві чашки й двадцять одна хвилину.');
  assert.equal(normalize('Це 1 234 567 і 0012.'), "це один мільйон двісті тридцять чотири тисячі п'ятсот шістдесят сім і нуль нуль один два.");
  assert.equal(normalize('На вулиці −2°C.'), 'на вулиці мінус два градуси.');
});

test('speaks Ukrainian decimal fractions and percentages', () => {
  assert.equal(normalize('1,25 та 0.05, 80%.'),
    "одна ціла двадцять п'ять сотих та нуль цілих п'ять сотих, вісімдесят відсотків.");
  assert.equal(normalize('Волога 2,5%?'), "волога дві цілі п'ять десятих відсотка?");
  assert.equal(normalize('Число 0,0012.'), 'число нуль кома нуль нуль один два.');
});

test('speaks a local time, abbreviated minutes, and telephone digits', () => {
  assert.equal(normalize('О 19:05 будемо вдома, зачекай 2 хв.'), "о дев'ятнадцятій нуль п'ять будемо вдома, зачекай дві хвилини.");
  assert.equal(normalize('Напиши 501-123-45-67'), "напиши п'ять нуль один один два три чотири п'ять шість сім");
});

test('emits only vocabulary symbols and bounds pathological input', () => {
  const spoken = normalize('25 🌗 25 перша. Її Марко! Wi-Fi / YouTube, пес Rex?');
  assert.match(spoken, /^[а-щьюяєіїґ\u0301\u0306\u0308 !',\-.:;?]+$/u);
  assert.match(spoken, /вай фай ютуб/u);
  assert.ok(normalize('а'.repeat(1e5)).length <= 1200);
  assert.equal(normalize(null), '');
});
