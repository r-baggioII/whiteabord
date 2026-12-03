'use strict';
/* Modelo de datos: creación de elementos, geometría, texto, hit-testing y serialización.
 *
 * Tipos de elemento (objetos planos, compatibles con el formato .wboard):
 *   shape     {kind, x, y, w, h, fill, stroke, stroke_width, text, text_color, font_size, bold}
 *   image     {image (clave del recurso), x, y, w, h}
 *   connector {src, dst (ids o null), src_pt, dst_pt ([x, y]), stroke, stroke_width, arrow,
 *              line ('straight' | 'curved')}
 *   pen       {x, y, points ([x0, y0, x1, y1, ...] relativos), stroke, stroke_width}
 *   (shape con kind 'icon' tiene además `icon`: id del ícono; `stroke` es el color del ícono)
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

function fontString(it, scale = 1) {
  return `${it.bold ? 700 : 400} ${it.font_size * scale}px ${FONT_FAMILY}`;
}

/* ---------------- creación ---------------- */

function makeShape(kind, x, y, w, h, d) {
  let fill = d.fill, stroke = d.stroke, sw = d.stroke_width;
  if (kind === 'sticky') { fill = d.sticky_fill; stroke = TRANSPARENT; sw = 0; }
  else if (kind === 'text') { fill = TRANSPARENT; stroke = TRANSPARENT; sw = 0; }
  const it = {
    type: 'shape', id: uid(), kind, x, y, w, h, fill, stroke, stroke_width: sw,
    text: '', text_color: d.text_color, font_size: d.font_size, bold: d.bold,
  };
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

/* Lado de la figura que mira hacia `toward`: punto del contorno y normal hacia afuera. */
function sideAnchor(it, toward) {
  const c = center(it);
  const dx = (toward.x - c.x) / Math.max(it.w, 1);
  const dy = (toward.y - c.y) / Math.max(it.h, 1);
  const n = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
  const far = { x: c.x + n.x * (it.w + 10), y: c.y + n.y * (it.h + 10) };
  return { p: edgePoint(it, c, far), n };
}

/* Geometría del conector: extremos y, si es curvo, puntos de control de la curva Bézier. */
function connectorGeom(c, byId) {
  const s = c.src ? byId.get(c.src) : null;
  const d = c.dst ? byId.get(c.dst) : null;
  const a = s ? center(s) : { x: c.src_pt[0], y: c.src_pt[1] };
  const b = d ? center(d) : { x: c.dst_pt[0], y: c.dst_pt[1] };
  if (c.line !== 'curved' && c.line !== 'elbow') {
    return { p1: s ? edgePoint(s, a, b) : a, p2: d ? edgePoint(d, b, a) : b, curved: false };
  }
  let p1 = a, p2 = b, n1 = null, n2 = null;
  if (s) ({ p: p1, n: n1 } = sideAnchor(s, b));
  if (d) ({ p: p2, n: n2 } = sideAnchor(d, a));
  if (c.line === 'elbow') return { p1, p2, pts: elbowRoute(p1, n1, p2, n2), elbow: true };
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
  if (!g.curved) return [g.p1, g.p2];
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(bezierAt(g, i / n));
  return pts;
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
  return padRect({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }, 4 + it.stroke_width * 3);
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

function wrapText(text, font, maxW) {
  _hit.font = font;
  const m = s => _hit.measureText(s).width;
  const out = [];
  for (const para of text.split('\n')) {
    const tokens = para.split(/(\s+)/).filter(t => t.length);
    let line = '';
    for (const tok of tokens) {
      if (m(line + tok) <= maxW) { line += tok; continue; }
      if (/^\s+$/.test(tok)) { out.push(line); line = ''; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = '';
      let piece = '';
      for (const ch of tok) {            // palabra más larga que el ancho: cortar por letras
        if (piece && m(piece + ch) > maxW) { out.push(piece); piece = ch; } else piece += ch;
      }
      line = piece;
    }
    out.push(line);
  }
  return out;
}

/* Calcula las líneas del texto y ajusta la altura cuando hace falta. */
function layoutText(it) {
  if (it.type !== 'shape') return;
  const lh = it.font_size * LINE_HEIGHT;
  let ta = textArea(it);
  const lines = it.text ? wrapText(it.text, fontString(it), Math.max(ta.w, 10)) : [];
  const th = Math.max(lines.length, 1) * lh;
  if (it.kind === 'text') {
    it.h = th + 8;
  } else if (it.kind === 'icon') {
    it.h = Math.max(it.h, (it.text ? th + 12 : 0) + 28);
  } else if (GROWING_KINDS.includes(it.kind) && th > ta.h + 0.5) {
    it.h += th - ta.h;
  }
  it._lines = lines;
  it._lh = lh;
  it._th = th;
}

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
    layoutText(it);
  } else if (it.type === 'connector' || it.type === 'pen') {
    if ('stroke' in kw && alpha(kw.stroke)) it.stroke = kw.stroke;
    if ('stroke_width' in kw) it.stroke_width = Math.max(1, +kw.stroke_width || 1);
    if ('arrow' in kw && it.type === 'connector') it.arrow = kw.arrow;
    if ('line' in kw && it.type === 'connector') it.line = kw.line;
    if ('dash' in kw && it.type === 'connector') it.dash = !!kw.dash;
  }
}

/* ---------------- serialización ---------------- */

function toDict(it, z, byId) {
  switch (it.type) {
    case 'shape':
      return {
        type: 'shape', id: it.id, kind: it.kind, x: r2(it.x), y: r2(it.y), w: r2(it.w), h: r2(it.h), z,
        fill: it.fill, stroke: it.stroke, stroke_width: it.stroke_width, text: it.text,
        text_color: it.text_color, font_size: it.font_size, bold: it.bold,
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
        stroke: it.stroke, stroke_width: it.stroke_width, arrow: it.arrow, line: it.line, dash: !!it.dash,
      };
    }
  }
  return null;
}

function fromDict(d) {
  const num = (v, def) => (typeof v === 'number' && isFinite(v) ? v : def);
  switch (d.type) {
    case 'shape': {
      const it = {
        type: 'shape', id: d.id || uid(), kind: SHAPE_KINDS.includes(d.kind) ? d.kind : 'rect',
        x: num(d.x, 0), y: num(d.y, 0), w: num(d.w, 160), h: num(d.h, 100),
        fill: d.fill || '#ffffffff', stroke: d.stroke || '#ff1a1a1a', stroke_width: num(d.stroke_width, 2),
        text: String(d.text || ''), text_color: d.text_color || '#ff1a1a1a',
        font_size: num(d.font_size, 16), bold: !!d.bold,
      };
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
    case 'connector':
      return {
        type: 'connector', id: d.id || uid(), src: d.src || null, dst: d.dst || null,
        src_pt: Array.isArray(d.src_pt) ? d.src_pt.slice(0, 2) : [0, 0],
        dst_pt: Array.isArray(d.dst_pt) ? d.dst_pt.slice(0, 2) : [0, 0],
        stroke: d.stroke || '#ff1a1a1a', stroke_width: num(d.stroke_width, 2),
        arrow: ['end', 'both', 'none'].includes(d.arrow) ? d.arrow : 'end',
        line: ['curved', 'elbow'].includes(d.line) ? d.line : 'straight',
        dash: !!d.dash,
      };
  }
  return null;
}
