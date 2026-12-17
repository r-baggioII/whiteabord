import { test, expect, openApp } from './helpers.mjs';

test.beforeEach(async ({ page }) => openApp(page));

test('css convierte colores #AARRGGBB a rgba', async ({ page }) => {
  expect(await page.evaluate(() => [css('#ff1e88e5'), css('#80000000'), css(''), css('red')]))
    .toEqual(['rgba(30,136,229,1)', 'rgba(0,0,0,0.502)', 'rgba(0,0,0,0)', 'red']);
});

test('alpha, rgbToArgb y argbToRgb son consistentes', async ({ page }) => {
  expect(await page.evaluate(() => [
    alpha('#80112233'), alpha('#112233'), alpha(undefined),
    rgbToArgb('#AABBCC'), rgbToArgb('#aabbcc', 16), argbToRgb('#ffaabbcc'), argbToRgb(''),
  ])).toEqual([128, 255, 255, '#ffaabbcc', '#10aabbcc', '#aabbcc', '#000000']);
});

test('clamp y r2 limitan y redondean', async ({ page }) => {
  expect(await page.evaluate(() => [clamp(5, 0, 3), clamp(-1, 0, 3), clamp(2, 0, 3), r2(1.23456), r2(-0.005)]))
    .toEqual([3, 0, 2, 1.23, -0]);
});

test('uid genera ids hexadecimales de 12 caracteres distintos', async ({ page }) => {
  const ids = await page.evaluate(() => Array.from({ length: 50 }, uid));
  expect(new Set(ids).size).toBe(50);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{12}$/);
});

test('hashString es estable y distingue textos', async ({ page }) => {
  const [a, b, c] = await page.evaluate(() => [hashString('hola'), hashString('hola'), hashString('holA')]);
  expect(a).toBe(b);
  expect(a).not.toBe(c);
  expect(a).toMatch(/^[0-9a-f]{16}$/);
});

test('mimeFromBase64 reconoce los formatos de imagen', async ({ page }) => {
  expect(await page.evaluate(() => ['iVBORw0', '/9j/4AA', 'R0lGOD', 'UklGRh', 'Qk02', 'PHN2Zy', 'xyz'].map(mimeFromBase64)))
    .toEqual(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/svg+xml', 'image/png']);
});

test('distToSegment mide la distancia a un segmento', async ({ page }) => {
  expect(await page.evaluate(() => [
    distToSegment(5, 5, 0, 0, 10, 0),   // encima del medio
    distToSegment(-3, 4, 0, 0, 10, 0),  // antes del inicio
    distToSegment(13, 4, 0, 0, 10, 0),  // después del final
    distToSegment(3, 4, 0, 0, 0, 0),    // segmento de largo cero
  ])).toEqual([5, 5, 5, 5]);
});

test('operaciones con rectángulos', async ({ page }) => {
  const r = await page.evaluate(() => ({
    norm: normRect({ x: 10, y: 20 }, { x: 0, y: 5 }),
    touching: rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 10, w: 5, h: 5 }),
    apart: rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 5, h: 5 }),
    pad: padRect({ x: 0, y: 0, w: 10, h: 10 }, 2),
    union: unionRects([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }]),
    empty: unionRects([]),
  }));
  expect(r).toEqual({
    norm: { x: 0, y: 5, w: 10, h: 15 },
    touching: true,
    apart: false,
    pad: { x: -2, y: -2, w: 14, h: 14 },
    union: { x: 0, y: -5, w: 25, h: 15 },
    empty: null,
  });
});
