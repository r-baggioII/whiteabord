import { test, expect, openApp } from './helpers.mjs';

test.beforeEach(async ({ page }) => openApp(page));

const DEFAULTS = {
  fill: '#ffffffff', stroke: '#ff1a1a1a', stroke_width: 2, text_color: '#ff1a1a1a',
  font_size: 16, bold: false, sticky_fill: '#fffff59d',
};

test('makeShape usa el estilo por defecto y las notas no tienen borde', async ({ page }) => {
  const [rect, sticky, text] = await page.evaluate(d => [
    makeShape('rect', 0, 0, 100, 50, d), makeShape('sticky', 0, 0, 200, 200, d), makeShape('text', 0, 0, 200, 30, d),
  ], DEFAULTS);
  expect(rect).toMatchObject({ type: 'shape', kind: 'rect', fill: '#ffffffff', stroke: '#ff1a1a1a', stroke_width: 2, text: '' });
  expect(sticky).toMatchObject({ fill: '#fffff59d', stroke: '#00000000', stroke_width: 0 });
  expect(text).toMatchObject({ fill: '#00000000', stroke: '#00000000', stroke_width: 0 });
});

test('containsPoint respeta la forma de cada figura', async ({ page }) => {
  const r = await page.evaluate(d => {
    const rect = makeShape('rect', 0, 0, 100, 100, d);
    const ellipse = makeShape('ellipse', 0, 0, 100, 100, d);
    const diamond = makeShape('diamond', 0, 0, 100, 100, d);
    return {
      rectCorner: containsPoint(rect, { x: 2, y: 2 }),
      rectOut: containsPoint(rect, { x: 101, y: 50 }),
      ellipseCenter: containsPoint(ellipse, { x: 50, y: 50 }),
      ellipseCorner: containsPoint(ellipse, { x: 3, y: 3 }),
      diamondCorner: containsPoint(diamond, { x: 5, y: 5 }),
    };
  }, DEFAULTS);
  expect(r).toEqual({ rectCorner: true, rectOut: false, ellipseCenter: true, ellipseCorner: false, diamondCorner: false });
});

test('toggleBullets agrega y saca viñetas', async ({ page }) => {
  expect(await page.evaluate(() => [
    toggleBullets('uno\ndos'),
    toggleBullets('• uno\n• dos'),
    toggleBullets('• uno\ndos'),
    toggleBullets('uno\n\ndos', true),
    toggleBullets('• uno', false),
  ])).toEqual(['• uno\n• dos', 'uno\ndos', '• uno\n• dos', '• uno\n\n• dos', 'uno']);
});

test('wrapText corta en líneas que entran en el ancho', async ({ page }) => {
  const lines = await page.evaluate(() => wrapText('una frase bastante larga para cortar\notra', '16px sans-serif', 80));
  expect(lines.length).toBeGreaterThan(2);
  expect(lines.at(-1)).toMatchObject({ t: 'otra', end: true });
  const widths = await page.evaluate(ls => {
    const c = document.createElement('canvas').getContext('2d');
    c.font = '16px sans-serif';
    return ls.map(l => c.measureText(l.t.trimEnd()).width);
  }, lines);
  for (const w of widths) expect(w).toBeLessThanOrEqual(80);
});

test('wrapText corta por letras una palabra más ancha que el espacio', async ({ page }) => {
  const lines = await page.evaluate(() => wrapText('supercalifragilisticoespialidoso', '16px sans-serif', 40));
  expect(lines.length).toBeGreaterThan(3);
  expect(lines.map(l => l.t).join('')).toBe('supercalifragilisticoespialidoso');
});

test('el texto agranda los rectángulos y las notas, no las elipses', async ({ page }) => {
  const r = await page.evaluate(d => {
    const long = 'línea\n'.repeat(12);
    const rect = makeShape('rect', 0, 0, 100, 40, d);
    const ellipse = makeShape('ellipse', 0, 0, 100, 40, d);
    for (const it of [rect, ellipse]) { it.text = long; layoutText(it); }
    return { rect: rect.h, ellipse: ellipse.h };
  }, DEFAULTS);
  expect(r.rect).toBeGreaterThan(40);
  expect(r.ellipse).toBe(40);
});

test('setStyle valida los valores', async ({ page }) => {
  const r = await page.evaluate(d => {
    const it = makeShape('rect', 0, 0, 100, 50, d);
    setStyle(it, { stroke_width: -3, font_size: 9999, align: 'diagonal', bold: 1 });
    const sticky = makeShape('sticky', 0, 0, 100, 100, d);
    setStyle(sticky, { stroke: '#ffff0000' });
    return { sw: it.stroke_width, fs: it.font_size, align: it.align, bold: it.bold, stickySw: sticky.stroke_width };
  }, DEFAULTS);
  expect(r).toEqual({ sw: 0, fs: 400, align: undefined, bold: true, stickySw: 2 });
});

test('toDict y fromDict conservan una figura', async ({ page }) => {
  const r = await page.evaluate(d => {
    const it = makeShape('diamond', 10.123, 20.456, 160, 140, d);
    Object.assign(it, { text: 'Hola', align: 'right', group: 'g1', font_family: 'serif' });
    const dict = toDict(it, 3, new Map());
    const back = toDict(fromDict(JSON.parse(JSON.stringify(dict))), 3, new Map());
    return { dict, back };
  }, DEFAULTS);
  expect(r.dict).toMatchObject({ kind: 'diamond', x: 10.12, y: 20.46, z: 3, text: 'Hola', align: 'right', group: 'g1' });
  expect(r.back).toEqual(r.dict);
});

test('fromDict completa datos faltantes o inválidos', async ({ page }) => {
  const r = await page.evaluate(() => {
    const s = fromDict({ type: 'shape', kind: 'hexagon', x: 'a', w: null });
    const c = fromDict({ type: 'connector', arrow: 'sideways', line: 'zigzag' });
    return { kind: s.kind, x: s.x, w: s.w, h: s.h, arrow: c.arrow, line: c.line, unknown: fromDict({ type: 'video' }) };
  });
  expect(r).toEqual({ kind: 'rect', x: 0, w: 160, h: 100, arrow: 'end', line: 'straight', unknown: null });
});

test('una flecha entre dos figuras se serializa con sus extremos en los bordes', async ({ page }) => {
  const r = await page.evaluate(d => {
    const a = makeShape('rect', 0, 0, 100, 100, d);
    const b = makeShape('rect', 300, 0, 100, 100, d);
    const c = fromDict({ type: 'connector', src: a.id, dst: b.id, line: 'straight' });
    const byId = new Map([a, b, c].map(it => [it.id, it]));
    return toDict(c, 2, byId);
  }, DEFAULTS);
  expect(r.src_pt[0]).toBeCloseTo(100, 0);
  expect(r.dst_pt[0]).toBeCloseTo(300, 0);
  expect(r.src_pt[1]).toBeCloseTo(50, 0);
});

test('fromDict conserva el estilo de las flechas', async ({ page }) => {
  const r = await page.evaluate(() => ['end', 'both', 'none'].map(arrow => {
    const c = fromDict({ type: 'connector', arrow, line: 'elbow', dash: true, src_pt: [0, 0], dst_pt: [100, 0] });
    return [c.arrow, c.line, c.dash];
  }));
  expect(r).toEqual([['end', 'elbow', true], ['both', 'elbow', true], ['none', 'elbow', true]]);
});
