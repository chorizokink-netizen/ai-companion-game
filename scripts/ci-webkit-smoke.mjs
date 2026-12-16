import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { devices, expect, webkit } from '@playwright/test';
import sharp from 'sharp';

const url = process.env.REVIEW_URL || 'http://127.0.0.1:4173/ai-companion-game/';
const screenshot = process.env.REVIEW_SCREENSHOT || 'artifacts/iphone13-smoke.png';
const profile = process.env.REVIEW_DEVICE || 'iPhone 13';
const server = process.env.REVIEW_URL ? null : spawn(process.execPath, ['scripts/review-server.mjs'], { stdio: 'inherit' });
let browser, page;
try {
  if (server) {
    for (let i = 0; ; i++) {
      if (await fetch(url).then(r => r.ok, () => false)) break;
      if (i >= 80 || server.exitCode !== null) throw Error('Production preview failed to start');
      await delay(150);
    }
  }
  browser = await webkit.launch();
  const { defaultBrowserType, ...device } = devices[profile];
  page = await browser.newPage({ ...device, locale: 'uk-UA' });
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const button = name => page.getByRole('button', { name, exact: true });
  const start = performance.now();
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 10_000 });
  expect(response?.ok()).toBe(true);
  await button('Мені є 18').waitFor({ timeout: Math.max(100, 10_000 - (performance.now() - start)) });
  const loadMs = Math.round(performance.now() - start);
  expect(loadMs).toBeLessThanOrEqual(10_000);
  const { data, info } = await sharp(await page.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let white = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (Math.min(data[i], data[i + 1], data[i + 2]) >= 245) white++;
  }
  expect(white / (info.width * info.height), 'opening screen must not be blank white').toBeLessThan(.5);
  await button('Мені є 18').tap();
  await button('Обрати стиль').tap();
  await expect(page.locator('.companion-canvas[data-scene-ready=true] canvas')).toBeVisible({ timeout: 45_000 });
  await button('Увійти до кімнати').tap();
  if (await button('Пропустити').isVisible()) await button('Пропустити').tap();
  await expect(page.getByRole('heading', { name: 'Міра вдома', exact: true })).toBeVisible();
  await expect(page.locator('.companion-canvas[data-scene-ready=true] canvas')).toBeVisible({ timeout: 45_000 });
  await expect(button('Чат')).toHaveCount(0);
  await expect(button('Разом')).toHaveCount(0);
  await button('Подзвонити Мірі').tap();
  const call=page.locator('main[data-call-screen=active]');
  await expect(call).toHaveAttribute('data-call-server','demo');
  await page.getByRole('textbox',{name:'Повідомлення під час дзвінка'}).fill('Привіт! Мене звати Олена.');
  await button('Надіслати повідомлення').tap();
  await expect(page.locator('.video-call-caption')).toContainText('Олена');
  await button('Завершити дзвінок').tap();
  await expect(page.getByRole('heading',{name:'Дзвінок завершено'})).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('tykho:messages'))).toBeNull();
  expect(errors).toEqual([]);
  console.log(`${profile}: ${loadMs} ms; age gate, avatar and video call passed; no console errors`);
} finally {
  try {
    if (page) {
      await mkdir(dirname(screenshot), { recursive: true });
      await page.screenshot({ path: screenshot, scale: 'css', timeout: 10_000 });
    }
  } finally {
    await browser?.close();
    server?.kill();
  }
}
