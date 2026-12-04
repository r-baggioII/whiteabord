'use strict';
/* Modelo de datos: creación de elementos, geometría, texto, hit-testing y serialización.
 *
 * Tipos de elemento (objetos planos, compatibles con el formato .wboard):
 *   shape     {kind, x, y, w, h, fill, stroke, stroke_width, text, text_color, font_size, bold,
 *              font_family (id de FONTS), align ('left' | 'center' | 'right' | 'justify'),
 *              fixed_h (texto libre: la altura la eligió la persona)}
 *   image     {image (clave del recurso), x, y, w, h}
 *   connector {src, dst (ids o null), src_pt, dst_pt ([x, y]), stroke, stroke_width, arrow,
 *              points ([[x, y], ...]: waypoints, puntos de paso intermedios que se arrastran),
 *              src_anchor, dst_anchor ([u, v] entre 0 y 1: punto del borde donde se engancha
 *              ese extremo; sin anchor, sale del lado que mira al otro extremo),
 *              line ('straight' | 'curved' | 'elbow'), text (etiqueta en el medio de la flecha),
 *              font_size, text_color, bold, font_family}
 *   pen       {x, y, points ([x0, y0, x1, y1, ...] relativos), stroke, stroke_width}
 *   (shape con kind 'icon' tiene además `icon`: id del ícono; `stroke` es el color del ícono)
 *   Cualquier elemento puede tener `group`: los que comparten el mismo valor se seleccionan y mueven juntos.
 *   Las viñetas son parte del texto: cada párrafo que empieza con «• ».
 * Las propiedades que empiezan con "_" son cachés y no se guardan.
 */

const SHAPE_KINDS = ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'sticky', 'text', 'icon'];
const SHAPE_TOOLS = ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'sticky'];
const GROWING_KINDS = ['rect', 'rounded', 'sticky'];
const DEFAULT_SIZES = {
  rect: [180, 110], rounded: [180, 110], ellipse: [160, 120], diamond: [160, 140],
  triangle: [150, 130], sticky: [200, 200], text: [240, 30], icon: [104, 112],
};

const _hit = document.createElement('canvas').getContext('2d');

const isBox = it => it.type === 'shape' || it.type === 'image';

/* Tipografías. Las que no son «sans» se cargan de Google Fonts (ver index.html);
 * mientras se descargan, el canvas usa la de respaldo y después se vuelve a dibujar. */
const FONTS = [
  { id: 'sans', label: 'Sans', css: FONT_FAMILY },
  { id: 'roboto', label: 'Roboto', css: '"Roboto", sans-serif', web: 'Roboto' },
  { id: 'opensans', label: 'Open Sans', css: '"Open Sans", sans-serif', web: 'Open Sans' },
  { id: 'montserrat', label: 'Montserrat', css: '"Montserrat", sans-serif', web: 'Montserrat' },
  { id: 'lora', label: 'Lora', css: '"Lora", Georgia, serif', web: 'Lora' },
  { id: 'playfair', label: 'Playfair Display', css: '"Playfair Display", Georgia, serif', web: 'Playfair Display' },
  { id: 'serif', label: 'Georgia', css: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', label: 'Roboto Mono', css: '"Roboto Mono", Consolas, monospace', web: 'Roboto Mono' },
  { id: 'caveat', label: 'Caveat', css: '"Caveat", cursive', web: 'Caveat' },
  { id: 'marker', label: 'Permanent Marker', css: '"Permanent Marker", cursive', web: 'Permanent Marker' },
];
const FONT_INDEX = new Map(FONTS.map(f => [f.id, f]));
const ALIGNS = ['left', 'center', 'right', 'justify'];
const BULLET = '• ';
const BULLET_RE = /^\s*•\s/;

const fontDef = id => FONT_INDEX.get(id) || FONTS[0];
const textAlign = it => (ALIGNS.includes(it.align) ? it.align : it.kind === 'text' ? 'left' : 'center');

const _fontsRequested = new Set();
/* Pide la tipografía al navegador; al terminar avisa con el evento «wb-fonts». */
function requestFont(id) {
  const f = fontDef(id);
  if (!f.web || _fontsRequested.has(f.id) || !document.fonts) return;
  _fontsRequested.add(f.id);
  Promise.all([400, 700].map(w => document.fonts.load(`${w} 16px "${f.web}"`)))
    .then(() => window.dispatchEvent(new Event('wb-fonts')))
    .catch(() => { /* sin conexión: queda la de respaldo */ });
}

function fontString(it, scale = 1) {
  requestFont(it.font_family);
  return `${it.bold ? 700 : 400} ${it.font_size * scale}px ${fontDef(it.font_family).css}`;
}

/* ---------------- creación ---------------- */

function makeShape(kind, x, y, w, h, d) {
  let fill = d.fill, stroke = d.stroke, sw = d.stroke_width;
  if (kind === 'sticky') { fill = d.sticky_fill; stroke = TRANSPARENT; sw = 0; }
  else if (kind === 'text') { fill = TRANSPARENT; stroke = TRANSPARENT; sw = 0; }
  const it = {
    type: 'shape', id: uid(), kind, x, y, w, h, fill, stroke, stroke_width: sw,
    text: '', text_color: d.text_color, font_size: d.font_size, bold: d.bold, font_family: d.font_family || 'sans',
  };
  if (d.align) it.align = d.align;
  layoutText(it);
  return it;
}

function makeIcon(iconId, cx, cy, d) {
  const def = ICON_INDEX.get(iconId);
  const color = def ? def.color : '#ff4a5368';
  const [w, h] = DEFAULT_SIZES.icon;
  const it = {
    type: 'shape', id: uid(), kind: 'icon', icon: iconId, x: cx - w / 2, y: cy - h / 2, w, h,
    fill: iconTint(color), stroke: color, stroke_width: 2, text: def ? def.label : '',
    text_color: '#ff1f2233', font_size: 13, bold: false,
  };
  layoutText(it);
  return it;
}

/* Cuadrado donde se dibuja el ícono dentro de su tarjeta (arriba de la etiqueta). */
function iconRect(it) {
  const textBlock = it.text ? it._th + 12 : 0;
  const avail = Math.max(it.h - textBlock, 8);
  const s = Math.max(4, Math.min(it.w * 0.6, avail * 0.7));
  return { x: it.x + (it.w - s) / 2, y: it.y + (avail - s) / 2 + (it.text ? 3 : 0), s };
}

/* ---------------- geometría ---------------- */

function shapePath(it) {
  const { x, y, w, h } = it;
  const p = new Path2D();
  const kind = it.type === 'shape' ? it.kind : 'rect';
  switch (kind) {
    case 'icon':
    case 'rounded': {
      const r = Math.max(0, Math.min(kind === 'icon' ? 14 : 16, w / 4, h / 4));
      p.moveTo(x + r, y);
      p.arcTo(x + w, y, x + w, y + h, r);
      p.arcTo(x + w, y + h, x, y + h, r);
      p.arcTo(x, y + h, x, y, r);
      p.arcTo(x, y, x + w, y, r);
      p.closePath();
      break;
    }
    case 'ellipse':
      p.ellipse(x + w / 2, y + h / 2, Math.max(w / 2, 0.1), Math.max(h / 2, 0.1), 0, 0, Math.PI * 2);
      break;
    case 'diamond':
      p.moveTo(x + w / 2, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w / 2, y + h); p.lineTo(x, y + h / 2);
      p.closePath();
      break;
    case 'triangle':
      p.moveTo(x + w / 2, y); p.lineTo(x + w, y + h); p.lineTo(x, y + h);
      p.closePath();
      break;
    default:
      p.rect(x, y, w, h);
  }
  return p;
}

const center = it => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });

function containsPoint(it, p) {
  if (it.type !== 'shape' || ['text', 'rect', 'sticky', 'icon'].includes(it.kind)) {
    return p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h;
  }
  return _hit.isPointInPath(shapePath(it), p.x, p.y);
}

/* Punto donde el segmento inside→outside sale del contorno de la figura. */
function edgePoint(it, inside, outside) {
  if (containsPoint(it, outside)) return inside;
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const p = { x: inside.x + (outside.x - inside.x) * mid, y: inside.y + (outside.y - inside.y) * mid };
    if (containsPoint(it, p)) lo = mid; else hi = mid;
  }
  return { x: inside.x + (outside.x - inside.x) * hi, y: inside.y + (outside.y - inside.y) * hi };
}

/* Lado de la figura que mira hacia `toward`: punto del contorno y normal hacia afuera.
 * `from` es el punto interior desde donde se busca el borde (el centro, o corrido si hay
 * varias flechas paralelas). */
function sideAnchor(it, toward, from = center(it)) {
  const c = center(it);
  const dx = (toward.x - c.x) / Math.max(it.w, 1);
  const dy = (toward.y - c.y) / Math.max(it.h, 1);
  const n = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
  const far = { x: from.x + n.x * (it.w + 10), y: from.y + n.y * (it.h + 10) };
  return { p: edgePoint(it, from, far), n };
}

/* ---- puntos de enganche: cualquier punto del borde, guardado relativo a la figura ---- */
const validAnchor = a => (Array.isArray(a) && a.length === 2 && a.every(v => typeof v === 'number' && isFinite(v))
  ? [clamp(a[0], 0, 1), clamp(a[1], 0, 1)] : null);
const anchorPoint = (it, a) => ({ x: it.x + a[0] * it.w, y: it.y + a[1] * it.h });

// Normal hacia afuera: la del lado del recuadro más cercano al punto.
function anchorNormal(a) {
  const d = [a[0], 1 - a[0], a[1], 1 - a[1]];
  const i = d.indexOf(Math.min(...d));
  return [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }][i];
}

/* Punto del borde más cercano a `p` (en figuras curvas o con puntas, sobre la línea desde el centro). */
function borderPoint(it, p) {
  const c = center(it);
  if (it.type === 'shape' && ['ellipse', 'diamond', 'triangle'].includes(it.kind)) {
    const dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1;
    const k = (it.w + it.h) * 2 / l;
    return edgePoint(it, c, { x: c.x + dx * k, y: c.y + dy * k });
  }
  const x = clamp(p.x, it.x, it.x + it.w), y = clamp(p.y, it.y, it.y + it.h);
  const dist = [x - it.x, it.x + it.w - x, y - it.y, it.y + it.h - y];
  const i = dist.indexOf(Math.min(...dist));
  return [{ x: it.x, y }, { x: it.x + it.w, y }, { x, y: it.y }, { x, y: it.y + it.h }][i];
}

/* Dónde se engancha una flecha que se suelta en `p` sobre la figura: en el punto del borde
 * más cercano (se pega a la mitad de cada lado si pasa cerca). Soltada en el medio de la
 * figura devuelve null: el extremo queda «automático» y sale del lado que mira al otro. */
function anchorFor(it, p, zoom) {
  const inset = Math.min(it.w, it.h) * 0.22;
  if (p.x > it.x + inset && p.x < it.x + it.w - inset && p.y > it.y + inset && p.y < it.y + it.h - inset) return null;
  const q = borderPoint(it, p);
  const c = center(it);
  const snap = 10 / zoom;
  for (const [u, v] of [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) {
    const m = borderPoint(it, { x: c.x + (u - 0.5) * it.w * 4, y: c.y + (v - 0.5) * it.h * 4 });
    if (Math.hypot(m.x - q.x, m.y - q.y) <= snap) return [(m.x - it.x) / it.w, (m.y - it.y) / it.h];
  }
  return [(q.x - it.x) / Math.max(it.w, 1e-6), (q.y - it.y) / Math.max(it.h, 1e-6)];
}

/* Varias flechas automáticas entre las mismas dos figuras se reparten en «carriles»
 * paralelos para que no queden una encima de la otra. Se calcula una vez por índice. */
const _lanes = new WeakMap();
const isLaned = (it, byId) => it.type === 'connector' && it.src && it.dst && it.src !== it.dst && !waypoints(it).length
  && !validAnchor(it.src_anchor) && !validAnchor(it.dst_anchor) && byId.get(it.src) && byId.get(it.dst);

function laneOffset(c, byId) {
  if (!isLaned(c, byId)) return null;
  let lanes = _lanes.get(byId);
  if (!lanes) {
    lanes = new Map();
    const groups = new Map();
    for (const it of byId.values()) {
      if (!isLaned(it, byId)) continue;
      const key = it.src < it.dst ? `${it.src}|${it.dst}` : `${it.dst}|${it.src}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    for (const [key, list] of groups) {
      if (list.length < 2) continue;
      const [ia, ib] = key.split('|').map(id => byId.get(id));
      const ca = center(ia), cb = center(ib);
      const l = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1;
      const perp = { x: -(cb.y - ca.y) / l, y: (cb.x - ca.x) / l };
      const room = Math.min(ia.w, ia.h, ib.w, ib.h) * 0.7;
      const step = Math.min(20, room / (list.length - 1));
      list.forEach((it, k) => {
        const o = (k - (list.length - 1) / 2) * step;
        lanes.set(it.id, { x: perp.x * o, y: perp.y * o });
      });
    }
    _lanes.set(byId, lanes);
  }
  return lanes.get(c.id) || null;
}

/* Waypoints (puntos de paso) del conector, como puntos {x, y}. */
function waypoints(c) {
  return Array.isArray(c.points)
    ? c.points.filter(q => Array.isArray(q) && q.length === 2 && q.every(v => typeof v === 'number' && isFinite(v)))
      .map(([x, y]) => ({ x, y }))
    : [];
}

function sampleBezier(seg, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(bezierAt(seg, i / n));
  return pts;
}

/* Geometría del conector: extremos y, según la forma, polilínea (`pts`), curva Bézier
 * (`c1`, `c2`) o curva suave por los waypoints (`segs`). `legs` son los tramos entre
 * puntos consecutivos (extremos y waypoints): en la mitad de cada uno se dibuja el
 * puntito que, al arrastrarlo, agrega un waypoint. */
function connectorGeom(c, byId) {
  const g = connectorGeomBase(c, byId);
  if (!g.legs) g.legs = [connectorPoints(g, 16)];
  return g;
}

function connectorGeomBase(c, byId) {
  const s = c.src ? byId.get(c.src) : null;
  const d = c.dst ? byId.get(c.dst) : null;
  const sa = s ? validAnchor(c.src_anchor) : null;
  const da = d ? validAnchor(c.dst_anchor) : null;
  const off = laneOffset(c, byId);
  const inner = (it, pt) => ({ x: clamp(pt.x, it.x + 1, it.x + it.w - 1), y: clamp(pt.y, it.y + 1, it.y + it.h - 1) });
  const from = it => (off ? inner(it, { x: center(it).x + off.x, y: center(it).y + off.y }) : center(it));
  // Punto de referencia de cada extremo: su enganche, el centro de la figura o el punto suelto.
  const a = s ? (sa ? anchorPoint(s, sa) : from(s)) : { x: c.src_pt[0], y: c.src_pt[1] };
  const b = d ? (da ? anchorPoint(d, da) : from(d)) : { x: c.dst_pt[0], y: c.dst_pt[1] };
  const wps = waypoints(c);
  // Con waypoints, cada extremo automático mira hacia el waypoint más cercano.
  const towardA = wps.length ? wps[0] : b;
  const towardB = wps.length ? wps[wps.length - 1] : a;
  if (c.line !== 'curved' && c.line !== 'elbow') {
    const p1 = s && !sa ? edgePoint(s, a, towardA) : a;
    const p2 = d && !da ? edgePoint(d, b, towardB) : b;
    if (!wps.length) return { p1, p2, curved: false, legs: [[p1, p2]] };
    const pts = [p1, ...wps, p2];
    return { p1, p2, pts, elbow: true, round: 0, legs: pts.slice(1).map((q, i) => [pts[i], q]) };
  }
  let p1 = a, p2 = b, n1 = null, n2 = null;
  if (s) ({ p: p1, n: n1 } = sa ? { p: a, n: anchorNormal(sa) } : sideAnchor(s, towardA, a));
  if (d) ({ p: p2, n: n2 } = da ? { p: b, n: anchorNormal(da) } : sideAnchor(d, towardB, b));
  if (c.line === 'elbow') {
    if (!wps.length) {
      const pts = elbowRoute(p1, n1, p2, n2);
      return { p1, p2, pts, elbow: true, legs: [pts] };
    }
    // En ángulo recto pasando por cada waypoint.
    const nodes = [p1, ...wps, p2], last = nodes.length - 2;
    // Cada tramo sale girando respecto del anterior, para no volver por la misma línea.
    const legs = [];
    for (let i = 0; i + 1 < nodes.length; i++) {
      const a0 = nodes[i], b0 = nodes[i + 1];
      let out = n1;
      if (i > 0) {
        const prev = legs[i - 1], u = prev[prev.length - 2], v = prev[prev.length - 1];
        out = Math.abs(v.x - u.x) < 0.5
          ? { x: Math.sign(b0.x - a0.x) || 1, y: 0 }
          : { x: 0, y: Math.sign(b0.y - a0.y) || 1 };
      }
      legs.push(elbowRoute(a0, out, b0, i === last ? n2 : null));
    }
    const pts = legs.reduce((acc, leg) => acc.concat(acc.length ? leg.slice(1) : leg), []);
    return { p1, p2, pts, elbow: true, legs };
  }
  if (wps.length) {
    // Curva suave (Catmull-Rom) que pasa por todos los waypoints.
    const P = [p1, ...wps, p2];
    const segs = [];
    for (let i = 0; i + 1 < P.length; i++) {
      const A = P[i], B = P[i + 1], prev = P[i - 1], next = P[i + 2];
      const k = clamp(Math.hypot(B.x - A.x, B.y - A.y) * 0.4, 12, 200);
      const c1 = prev ? { x: A.x + (B.x - prev.x) / 6, y: A.y + (B.y - prev.y) / 6 }
        : n1 ? { x: A.x + n1.x * k, y: A.y + n1.y * k } : { x: A.x + (B.x - A.x) / 3, y: A.y + (B.y - A.y) / 3 };
      const c2 = next ? { x: B.x - (next.x - A.x) / 6, y: B.y - (next.y - A.y) / 6 }
        : n2 ? { x: B.x + n2.x * k, y: B.y + n2.y * k } : { x: B.x - (B.x - A.x) / 3, y: B.y - (B.y - A.y) / 3 };
      segs.push({ p1: A, c1, c2, p2: B });
    }
    return { p1, p2, segs, spline: true, legs: segs.map(sg => sampleBezier(sg, 16)) };
  }
  const k = clamp(Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.45, 24, 240);
  const c1 = n1 ? { x: p1.x + n1.x * k, y: p1.y + n1.y * k } : { ...p1 };
  const c2 = n2 ? { x: p2.x + n2.x * k, y: p2.y + n2.y * k } : { ...p2 };
  return { p1, p2, c1, c2, curved: true };
}

/* Ruta ortogonal (en ángulo recto) entre dos extremos con sus normales de salida. */
function elbowRoute(p1, n1, p2, n2) {
  const horiz = n => n && n.x !== 0;
  if (!n1 && !n2) {
    n1 = Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y) ? { x: 1, y: 0 } : { x: 0, y: 1 };
  }
  let mid;
  if (n1 && n2 && horiz(n1) === horiz(n2)) {
    const m = 24;
    if (horiz(n1)) {
      let x = (p1.x + p2.x) / 2;
      if (n1.x === n2.x) x = n1.x > 0 ? Math.max(p1.x, p2.x) + m : Math.min(p1.x, p2.x) - m;
      mid = [{ x, y: p1.y }, { x, y: p2.y }];
    } else {
      let y = (p1.y + p2.y) / 2;
      if (n1.y === n2.y) y = n1.y > 0 ? Math.max(p1.y, p2.y) + m : Math.min(p1.y, p2.y) - m;
      mid = [{ x: p1.x, y }, { x: p2.x, y }];
    }
  } else if (n1 ? horiz(n1) : !horiz(n2)) {
    mid = [{ x: p2.x, y: p1.y }];      // primero horizontal, después vertical
  } else {
    mid = [{ x: p1.x, y: p2.y }];      // primero vertical, después horizontal
  }
  const pts = [p1, ...mid, p2];
  // quitar puntos repetidos o alineados
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i], q = out[out.length - 1];
    if (Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) < 0.5) continue;
    if (out.length >= 2) {
      const o = out[out.length - 2];
      if ((Math.abs(o.x - q.x) < 0.5 && Math.abs(q.x - p.x) < 0.5) || (Math.abs(o.y - q.y) < 0.5 && Math.abs(q.y - p.y) < 0.5)) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  if (out.length === 1) out.push(p2);
  return out;
}

function connectorEnds(c, byId) {
  const g = connectorGeom(c, byId);
  return { p1: g.p1, p2: g.p2 };
}

function bezierAt(g, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
  return {
    x: a * g.p1.x + b * g.c1.x + cc * g.c2.x + d * g.p2.x,
    y: a * g.p1.y + b * g.c1.y + cc * g.c2.y + d * g.p2.y,
  };
}

/* Puntos a lo largo del conector (polilínea) para hit-testing y límites. */
function connectorPoints(g, n = 28) {
  if (g.elbow) return g.pts;
  if (g.spline) {
    const per = Math.max(6, Math.ceil(n / g.segs.length));
    return g.segs.reduce((acc, sg) => acc.concat(sampleBezier(sg, per).slice(acc.length ? 1 : 0)), []);
  }
  if (!g.curved) return [g.p1, g.p2];
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(bezierAt(g, i / n));
  return pts;
}

/* Punto que está a mitad de camino a lo largo de una polilínea. */
function polylineMid(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc + seg >= total / 2 && seg > 0) {
      const t = (total / 2 - acc) / seg;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
    acc += seg;
  }
  return pts[0];
}

function penExtent(p) {
  const pts = p.points;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]);
    y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]);
  }
  p._ext = pts.length ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : { x: 0, y: 0, w: 0, h: 0 };
}

function itemBounds(it, byId) {
  if (isBox(it)) return { x: it.x, y: it.y, w: it.w, h: it.h };
  if (it.type === 'pen') {
    if (!it._ext) penExtent(it);
    const m = it.stroke_width / 2;
    return { x: it.x + it._ext.x - m, y: it.y + it._ext.y - m, w: it._ext.w + 2 * m, h: it._ext.h + 2 * m };
  }
  const pts = connectorPoints(connectorGeom(it, byId), 12);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const b = padRect({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, 4 + it.stroke_width * 3);
  return hasLabel(it) ? unionRects([b, labelRect(it, byId)]) : b;
}

/* ---------------- texto ---------------- */

function textArea(it) {
  const { x, y, w, h, kind } = it;
  if (kind === 'text') return { x: x + 4, y: y + 4, w: Math.max(w - 8, 1), h: Math.max(h - 8, 1) };
  if (kind === 'icon') {
    const th = it._th || it.font_size * LINE_HEIGHT;
    return { x: x + 4, y: y + h - th - 8, w: Math.max(w - 8, 1), h: th };
  }
  let r;
  if (kind === 'ellipse') r = { x: x + w * 0.15, y: y + h * 0.15, w: w * 0.7, h: h * 0.7 };
  else if (kind === 'diamond') r = { x: x + w * 0.22, y: y + h * 0.22, w: w * 0.56, h: h * 0.56 };
  else if (kind === 'triangle') r = { x: x + w * 0.22, y: y + h * 0.45, w: w * 0.56, h: h * 0.5 };
  else r = { x, y, w, h };
  const pad = Math.max(0, Math.min(TEXT_PAD, r.w / 4, r.h / 4));
  return { x: r.x + pad, y: r.y + pad, w: r.w - 2 * pad, h: r.h - 2 * pad };
}

/* Corta el texto en líneas que entran en `maxW`. Cada línea: {t, end (última del
 * párrafo), ind (sangría: las líneas que siguen a una viñeta quedan alineadas con su texto),
 * bullet (ancho de la viñeta, en la primera línea de un párrafo con viñeta)}. */
function wrapText(text, font, maxW) {
  _hit.font = font;
  const m = s => _hit.measureText(s).width;
  const out = [];
  for (const para of text.split('\n')) {
    const bm = para.match(BULLET_RE);
    const prefix = bm ? bm[0] : '';
    const ind = prefix ? m(prefix) : 0;
    const width = Math.max(maxW - ind, 10);
    const lines = [];
    const tokens = para.slice(prefix.length).split(/(\s+)/).filter(t => t.length);
    let line = '';
    for (const tok of tokens) {
      if (m(line + tok) <= width) { line += tok; continue; }
      if (/^\s+$/.test(tok)) { lines.push(line); line = ''; continue; }
      if (line.trim()) lines.push(line.trimEnd());
      line = '';
      let piece = '';
      for (const ch of tok) {            // palabra más larga que el ancho: cortar por letras
        if (piece && m(piece + ch) > width) { lines.push(piece); piece = ch; } else piece += ch;
      }
      line = piece;
    }
    lines.push(line);
    lines.forEach((t, i) => out.push({
      t: i === 0 ? prefix + t : t, end: i === lines.length - 1,
      ind: i === 0 ? 0 : ind, bullet: i === 0 ? ind : 0,
    }));
  }
  return out;
}

/* Agrega o saca la viñeta de cada párrafo. `on` indefinido: si todos los párrafos con
 * texto ya la tienen, se saca; si no, se agrega. Devuelve el texto nuevo. */
function toggleBullets(text, on) {
  const paras = text.split('\n');
  const filled = paras.filter(p => p.trim());
  if (on === undefined) on = !filled.length || !filled.every(p => BULLET_RE.test(p));
  return paras.map(p => {
    if (!p.trim() && paras.length > 1) return p;
    if (on) return BULLET_RE.test(p) ? p : BULLET + p;
    return p.replace(BULLET_RE, '');
  }).join('\n');
}

/* Calcula las líneas del texto y ajusta la altura cuando hace falta. */
const LABEL_MAX_W = 220;   // ancho máximo de la etiqueta de una flecha antes de cortar renglones

function layoutText(it) {
  if (it.type === 'connector') {
    const font = fontString(it);
    const lines = it.text ? wrapText(it.text, font, LABEL_MAX_W) : [];
    _hit.font = font;
    it._lines = lines;
    it._lh = it.font_size * LINE_HEIGHT;
    it._th = lines.length * it._lh;
    it._tw = lines.reduce((m, l) => Math.max(m, _hit.measureText(l.t.trimEnd()).width + l.ind), 0);
    return;
  }
  if (it.type !== 'shape') return;
  const lh = it.font_size * LINE_HEIGHT;
  let ta = textArea(it);
  const lines = it.text ? wrapText(it.text, fontString(it), Math.max(ta.w, 10)) : [];
  const th = Math.max(lines.length, 1) * lh;
  if (it.kind === 'text') {
    it.h = it.fixed_h ? Math.max(it.h, th + 8) : th + 8;
  } else if (it.kind === 'icon') {
    it.h = Math.max(it.h, (it.text ? th + 12 : 0) + 28);
  } else if (GROWING_KINDS.includes(it.kind) && th > ta.h + 0.5) {
    it.h += th - ta.h;
  }
  it._lines = lines;
  it._lh = lh;
  it._th = th;
}

/* Recuadro de la etiqueta de una flecha: centrado en la mitad del recorrido. */
function labelRect(c, byId, minW = 0) {
  const m = connectorMid(connectorGeom(c, byId));
  const w = Math.max(c._tw || 0, minW) + 12;
  const h = (c._th || c.font_size * LINE_HEIGHT) + 6;
  return { x: m.x - w / 2, y: m.y - h / 2, w, h, cx: m.x, cy: m.y };
}

const hasLabel = c => c.type === 'connector' && !!(c.text && c.text.trim());

/* ---------------- hit-testing ---------------- */

function hitTest(it, p, zoom, byId) {
  const tol = 6 / zoom;
  if (it.type === 'shape') {
    if (containsPoint(it, p)) return true;
    if (it.stroke_width > 0) {
      _hit.lineWidth = it.stroke_width + tol;
      return _hit.isPointInStroke(shapePath(it), p.x, p.y);
    }
    return false;
  }
  if (it.type === 'image') return containsPoint(it, p);
  if (it.type === 'connector') {
    if (hasLabel(it) && byId && containsPoint(labelRect(it, byId), p)) return true;
    const pts = connectorPoints(connectorGeom(it, byId));
    const lim = it.stroke_width / 2 + tol;
    for (let i = 0; i + 1 < pts.length; i++) {
      if (distToSegment(p.x, p.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= lim) return true;
    }
    return false;
  }
  if (it.type === 'pen') {
    const b = itemBounds(it, byId);
    if (!rectsIntersect(padRect(b, tol), { x: p.x, y: p.y, w: 0, h: 0 })) return false;
    const pts = it.points, lim = it.stroke_width / 2 + tol;
    if (pts.length === 2) return Math.hypot(p.x - it.x - pts[0], p.y - it.y - pts[1]) <= lim;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      if (distToSegment(p.x, p.y, it.x + pts[i], it.y + pts[i + 1], it.x + pts[i + 2], it.y + pts[i + 3]) <= lim) return true;
    }
  }
  return false;
}

/* ---------------- estilo ---------------- */

function setStyle(it, kw) {
  if (it.type === 'shape') {
    if ('fill' in kw) it.fill = kw.fill;
    if ('stroke' in kw) {
      it.stroke = kw.stroke;
      if (alpha(kw.stroke) && it.stroke_width === 0) it.stroke_width = 2;
    }
    if ('stroke_width' in kw) it.stroke_width = Math.max(0, +kw.stroke_width || 0);
    if ('text_color' in kw) it.text_color = kw.text_color;
    if ('font_size' in kw) it.font_size = clamp(+kw.font_size || 16, 4, 400);
    if ('bold' in kw) it.bold = !!kw.bold;
    if ('font_family' in kw) it.font_family = fontDef(kw.font_family).id;
    if ('align' in kw && ALIGNS.includes(kw.align)) it.align = kw.align;
    layoutText(it);
  } else if (it.type === 'connector' || it.type === 'pen') {
    if ('stroke' in kw && alpha(kw.stroke)) it.stroke = kw.stroke;
    if ('stroke_width' in kw) it.stroke_width = Math.max(1, +kw.stroke_width || 1);
    if ('arrow' in kw && it.type === 'connector') it.arrow = kw.arrow;
    if ('line' in kw && it.type === 'connector') it.line = kw.line;
    if ('dash' in kw && it.type === 'connector') it.dash = !!kw.dash;
    if (it.type === 'connector') {      // estilo de la etiqueta
      if ('text_color' in kw && alpha(kw.text_color)) it.text_color = kw.text_color;
      if ('font_size' in kw) it.font_size = clamp(+kw.font_size || 14, 4, 400);
      if ('bold' in kw) it.bold = !!kw.bold;
      if ('font_family' in kw) it.font_family = fontDef(kw.font_family).id;
      layoutText(it);
    }
  }
}

/* ---------------- serialización ---------------- */

function toDict(it, z, byId) {
  const d = toDictBase(it, z, byId);
  if (d && it.group) d.group = it.group;
  return d;
}

function toDictBase(it, z, byId) {
  switch (it.type) {
    case 'shape':
      return {
        type: 'shape', id: it.id, kind: it.kind, x: r2(it.x), y: r2(it.y), w: r2(it.w), h: r2(it.h), z,
        fill: it.fill, stroke: it.stroke, stroke_width: it.stroke_width, text: it.text,
        text_color: it.text_color, font_size: it.font_size, bold: it.bold,
        ...(it.font_family && it.font_family !== 'sans' ? { font_family: it.font_family } : {}),
        ...(ALIGNS.includes(it.align) ? { align: it.align } : {}),
        ...(it.fixed_h ? { fixed_h: true } : {}),
        ...(it.kind === 'icon' ? { icon: it.icon } : {}),
      };
    case 'image':
      return { type: 'image', id: it.id, image: it.image, x: r2(it.x), y: r2(it.y), w: r2(it.w), h: r2(it.h), z };
    case 'pen':
      return {
        type: 'pen', id: it.id, x: r2(it.x), y: r2(it.y), z,
        points: it.points.map(v => Math.round(v * 10) / 10), stroke: it.stroke, stroke_width: it.stroke_width,
      };
    case 'connector': {
      const { p1, p2 } = connectorEnds(it, byId);
      return {
        type: 'connector', id: it.id, src: it.src, dst: it.dst,
        src_pt: [r2(p1.x), r2(p1.y)], dst_pt: [r2(p2.x), r2(p2.y)], z,
        ...(waypoints(it).length ? { points: waypoints(it).map(q => [r2(q.x), r2(q.y)]) } : {}),
        ...(it.src && validAnchor(it.src_anchor) ? { src_anchor: validAnchor(it.src_anchor).map(v => Math.round(v * 1e4) / 1e4) } : {}),
        ...(it.dst && validAnchor(it.dst_anchor) ? { dst_anchor: validAnchor(it.dst_anchor).map(v => Math.round(v * 1e4) / 1e4) } : {}),
        stroke: it.stroke, stroke_width: it.stroke_width, arrow: it.arrow, line: it.line, dash: !!it.dash,
        ...(it.text ? {
          text: it.text, font_size: it.font_size, text_color: it.text_color, bold: !!it.bold,
          ...(it.font_family && it.font_family !== 'sans' ? { font_family: it.font_family } : {}),
        } : {}),
      };
    }
  }
  return null;
}

function fromDict(d) {
  const it = fromDictBase(d);
  if (it && d.group && typeof d.group === 'string') it.group = d.group;
  return it;
}

function fromDictBase(d) {
  const num = (v, def) => (typeof v === 'number' && isFinite(v) ? v : def);
  switch (d.type) {
    case 'shape': {
      const it = {
        type: 'shape', id: d.id || uid(), kind: SHAPE_KINDS.includes(d.kind) ? d.kind : 'rect',
        x: num(d.x, 0), y: num(d.y, 0), w: num(d.w, 160), h: num(d.h, 100),
        fill: d.fill || '#ffffffff', stroke: d.stroke || '#ff1a1a1a', stroke_width: num(d.stroke_width, 2),
        text: String(d.text || ''), text_color: d.text_color || '#ff1a1a1a',
        font_size: num(d.font_size, 16), bold: !!d.bold, font_family: fontDef(d.font_family).id,
      };
      if (ALIGNS.includes(d.align)) it.align = d.align;
      if (d.fixed_h) it.fixed_h = true;
      if (it.kind === 'icon') it.icon = String(d.icon || '');
      layoutText(it);
      return it;
    }
    case 'image':
      return { type: 'image', id: d.id || uid(), image: d.image, x: num(d.x, 0), y: num(d.y, 0), w: num(d.w, 100), h: num(d.h, 100) };
    case 'pen': {
      const it = {
        type: 'pen', id: d.id || uid(), x: num(d.x, 0), y: num(d.y, 0),
        points: Array.isArray(d.points) ? d.points.map(Number) : [],
        stroke: d.stroke || '#ff1a1a1a', stroke_width: num(d.stroke_width, 3),
      };
      penExtent(it);
      return it;
    }
    case 'connector': {
      const c = {
        type: 'connector', id: d.id || uid(), src: d.src || null, dst: d.dst || null,
        src_pt: Array.isArray(d.src_pt) ? d.src_pt.slice(0, 2) : [0, 0],
        dst_pt: Array.isArray(d.dst_pt) ? d.dst_pt.slice(0, 2) : [0, 0],
        stroke: d.stroke || '#ff1a1a1a', stroke_width: num(d.stroke_width, 2),
        arrow: ['end', 'both', 'none'].includes(d.arrow) ? d.arrow : 'end',
        line: ['curved', 'elbow'].includes(d.line) ? d.line : 'straight',
        dash: !!d.dash,
        text: String(d.text || ''), font_size: num(d.font_size, 14), text_color: d.text_color || '#ff1a1a1a',
        bold: !!d.bold, font_family: fontDef(d.font_family).id,
      };
      if (Array.isArray(d.points)) {
        const wps = waypoints(d);
        if (wps.length) c.points = wps.map(q => [q.x, q.y]);
      }
      if (validAnchor(d.src_anchor)) c.src_anchor = validAnchor(d.src_anchor);
      if (validAnchor(d.dst_anchor)) c.dst_anchor = validAnchor(d.dst_anchor);
      layoutText(c);
      return c;
    }
  }
  return null;
}
