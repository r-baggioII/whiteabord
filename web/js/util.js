'use strict';
/* Constantes y utilidades generales. */

const SELECTION = '#4262FF';
const FONT_FAMILY = '"Inter", "Segoe UI", "Noto Sans", Roboto, "Helvetica Neue", Arial, sans-serif';
const HANDLE_PX = 9;       // tamaño de los tiradores en píxeles de pantalla
const MIN_SIZE = 16;
const TEXT_PAD = 8;
const LINE_HEIGHT = 1.3;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 6;
const TRANSPARENT = '#00000000';

function uid() {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r2 = v => Math.round(v * 100) / 100;

/* Los colores se guardan como "#AARRGGBB" (mismo formato que la versión de escritorio). */
const _cssCache = new Map();
function css(argb) {
  if (!argb) return 'rgba(0,0,0,0)';
  let c = _cssCache.get(argb);
  if (c === undefined) {
    if (/^#[0-9a-f]{8}$/i.test(argb)) {
      const a = parseInt(argb.slice(1, 3), 16) / 255;
      const r = parseInt(argb.slice(3, 5), 16);
      const g = parseInt(argb.slice(5, 7), 16);
      const b = parseInt(argb.slice(7, 9), 16);
      c = `rgba(${r},${g},${b},${+a.toFixed(3)})`;
    } else {
      c = argb;
    }
    _cssCache.set(argb, c);
  }
  return c;
}

function alpha(argb) {
  return /^#[0-9a-f]{8}$/i.test(argb || '') ? parseInt(argb.slice(1, 3), 16) : 255;
}

function rgbToArgb(hex, a = 255) {
  return ('#' + a.toString(16).padStart(2, '0') + hex.replace('#', '')).toLowerCase();
}

function argbToRgb(argb) {
  return '#' + (argb && argb.length === 9 ? argb.slice(3) : '000000');
}

function hashString(s) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function mimeFromBase64(b64) {
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('R0lG')) return 'image/gif';
  if (b64.startsWith('UklGR')) return 'image/webp';
  if (b64.startsWith('Qk')) return 'image/bmp';
  if (b64.startsWith('PHN2') || b64.startsWith('PD94')) return 'image/svg+xml';
  return 'image/png';
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function normRect(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function rectsIntersect(a, b) {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

function padRect(r, m) {
  return { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m };
}

function unionRects(rects) {
  if (!rects.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
