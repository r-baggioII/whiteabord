'use strict';
/* Dibujo en el canvas. El contexto ya tiene aplicada la transformación mundo → pantalla. */

const BG_COLOR = '#F5F6F8';
const DOT_COLOR = '#C8CAD2';

function drawGrid(ctx, view, zoom) {
  let step = 25;
  while (step * zoom < 18) step *= 2;
  const x0 = Math.floor(view.x / step) * step;
  const y0 = Math.floor(view.y / step) * step;
  const nx = Math.ceil((view.x + view.w - x0) / step) + 1;
  const ny = Math.ceil((view.y + view.h - y0) / step) + 1;
  if (nx * ny > 40000) return;
  const r = (step * zoom > 30 ? 1.1 : 0.8) / zoom;
  ctx.fillStyle = DOT_COLOR;
  ctx.beginPath();
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) ctx.rect(x0 + i * step - r, y0 + j * step - r, 2 * r, 2 * r);
  }
  ctx.fill();
}

function drawText(ctx, it) {
  const ta = textArea(it);
  ctx.font = fontString(it);
  ctx.fillStyle = css(it.text_color);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const align = textAlign(it);
  let y = (it.kind === 'text' ? ta.y : ta.y + (ta.h - it._th) / 2) + it._lh / 2;
  for (const line of it._lines) {
    drawTextLine(ctx, line, ta, align, y);
    y += it._lh;
  }
}

/* Una línea con su alineación. En «justificado» se reparte el espacio sobrante entre
 * las palabras (menos en la última línea de cada párrafo, como en un procesador de texto). */
function drawTextLine(ctx, line, ta, align, y) {
  const text = line.t.trimEnd();
  if (!text) return;
  const left = ta.x + line.ind;
  const avail = ta.w - line.ind;
  if (align === 'justify' && !line.end) {
    const bm = line.bullet ? text.match(BULLET_RE) : null;
    const head = bm ? bm[0] : '';
    const words = text.slice(head.length).split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      if (head) ctx.fillText(head, left, y);
      const start = left + line.bullet;
      const used = words.reduce((s, w) => s + ctx.measureText(w).width, 0);
      const gap = (avail - line.bullet - used) / (words.length - 1);
      let x = start;
      for (const w of words) {
        ctx.fillText(w, x, y);
        x += ctx.measureText(w).width + gap;
      }
      return;
    }
  }
  const w = ctx.measureText(text).width;
  const x = align === 'center' ? left + (avail - w) / 2 : align === 'right' ? left + avail - w : left;
  ctx.fillText(text, x, y);
}

function drawShape(ctx, it, rs) {
  const path = shapePath(it);
  if (alpha(it.fill) > 0) {
    ctx.fillStyle = css(it.fill);
    if (it.kind === 'sticky') {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.16)';
      ctx.shadowBlur = 10 * rs.scale;
      ctx.shadowOffsetY = 3 * rs.scale;
      ctx.fill(path);
      ctx.restore();
    } else {
      ctx.fill(path);
    }
  }
  if (it.kind === 'icon') {
    const ir = iconRect(it);
    ctx.save();
    ctx.translate(ir.x, ir.y);
    ctx.scale(ir.s / 24, ir.s / 24);
    ctx.lineWidth = Math.max(0.6, it.stroke_width * 0.9);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = css(alpha(it.stroke) ? it.stroke : '#ff4a5368');
    ctx.stroke(iconPath2D(it.icon));
    ctx.restore();
  } else if (it.stroke_width > 0 && alpha(it.stroke) > 0) {
    ctx.lineWidth = it.stroke_width;
    ctx.strokeStyle = css(it.stroke);
    ctx.lineJoin = it.kind === 'rect' || it.kind === 'sticky' ? 'miter' : 'round';
    ctx.stroke(path);
  }
  if (rs.editingId !== it.id && it.text && it._lines) drawText(ctx, it);
}

function drawImageItem(ctx, it, rs) {
  const img = rs.getImage(it.image);
  if (img && img.complete && img.naturalWidth) {
    ctx.drawImage(img, it.x, it.y, it.w, it.h);
  } else {
    ctx.fillStyle = '#E2E4EA';
    ctx.fillRect(it.x, it.y, it.w, it.h);
  }
}

function arrowSize(c) { return 9 + c.stroke_width * 2.5; }

function drawArrowHead(ctx, tip, ux, uy, size) {
  const bx = tip.x - ux * size, by = tip.y - uy * size;
  const nx = -uy, ny = ux;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(bx + nx * size * 0.45, by + ny * size * 0.45);
  ctx.lineTo(bx - nx * size * 0.45, by - ny * size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function unit(dx, dy) {
  const l = Math.hypot(dx, dy);
  return l > 1e-6 ? { x: dx / l, y: dy / l } : null;
}

/* Traza el conector; `trimStart`/`trimEnd` acortan la línea para dejar lugar a las puntas. */
function connectorPath(ctx, g, trimStart = 0, trimEnd = 0) {
  ctx.beginPath();
  if (g.elbow) {
    const pts = g.pts.map(p => ({ ...p }));
    const n = pts.length;
    const us = connectorTangent(g, 'start'), ue = connectorTangent(g, 'end');
    pts[0] = { x: pts[0].x + us.x * trimStart, y: pts[0].y + us.y * trimStart };
    pts[n - 1] = { x: pts[n - 1].x - ue.x * trimEnd, y: pts[n - 1].y - ue.y * trimEnd };
    ctx.moveTo(pts[0].x, pts[0].y);
    const round = g.round === undefined ? 10 : g.round;
    for (let i = 1; i < n - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const r = Math.min(round, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
      if (r > 0) ctx.arcTo(b.x, b.y, c.x, c.y, r); else ctx.lineTo(b.x, b.y);
    }
    ctx.lineTo(pts[n - 1].x, pts[n - 1].y);
    return;
  }
  if (g.spline) {
    const us = connectorTangent(g, 'start'), ue = connectorTangent(g, 'end');
    ctx.moveTo(g.p1.x + us.x * trimStart, g.p1.y + us.y * trimStart);
    g.segs.forEach((sg, i) => {
      const e = i === g.segs.length - 1 ? { x: g.p2.x - ue.x * trimEnd, y: g.p2.y - ue.y * trimEnd } : sg.p2;
      ctx.bezierCurveTo(sg.c1.x, sg.c1.y, sg.c2.x, sg.c2.y, e.x, e.y);
    });
    return;
  }
  if (!g.curved) {
    const u = unit(g.p2.x - g.p1.x, g.p2.y - g.p1.y) || { x: 0, y: 0 };
    ctx.moveTo(g.p1.x + u.x * trimStart, g.p1.y + u.y * trimStart);
    ctx.lineTo(g.p2.x - u.x * trimEnd, g.p2.y - u.y * trimEnd);
    return;
  }
  const us = connectorTangent(g, 'start'), ue = connectorTangent(g, 'end');
  const s = { x: g.p1.x + us.x * trimStart, y: g.p1.y + us.y * trimStart };
  const e = { x: g.p2.x - ue.x * trimEnd, y: g.p2.y - ue.y * trimEnd };
  ctx.moveTo(s.x, s.y);
  ctx.bezierCurveTo(g.c1.x, g.c1.y, g.c2.x, g.c2.y, e.x, e.y);
}

/* Dirección de la línea en cada extremo (hacia adelante, de p1 a p2). */
function connectorTangent(g, which) {
  const fallback = unit(g.p2.x - g.p1.x, g.p2.y - g.p1.y) || { x: 1, y: 0 };
  if (g.elbow) {
    const p = g.pts, n = p.length;
    return which === 'end'
      ? unit(p[n - 1].x - p[n - 2].x, p[n - 1].y - p[n - 2].y) || fallback
      : unit(p[1].x - p[0].x, p[1].y - p[0].y) || fallback;
  }
  if (g.spline) {
    const f = g.segs[0], l = g.segs[g.segs.length - 1];
    return which === 'end'
      ? unit(l.p2.x - l.c2.x, l.p2.y - l.c2.y) || unit(l.p2.x - l.p1.x, l.p2.y - l.p1.y) || fallback
      : unit(f.c1.x - f.p1.x, f.c1.y - f.p1.y) || unit(f.p2.x - f.p1.x, f.p2.y - f.p1.y) || fallback;
  }
  if (!g.curved) return fallback;
  if (which === 'end') return unit(g.p2.x - g.c2.x, g.p2.y - g.c2.y) || unit(g.p2.x - g.c1.x, g.p2.y - g.c1.y) || fallback;
  return unit(g.c1.x - g.p1.x, g.c1.y - g.p1.y) || unit(g.c2.x - g.p1.x, g.c2.y - g.p1.y) || fallback;
}

function drawConnector(ctx, c, rs, byId, selected) {
  const g = connectorGeom(c, byId);
  const len = Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (selected) {
    ctx.strokeStyle = 'rgba(66,98,255,0.28)';
    ctx.lineWidth = c.stroke_width + 8 / rs.zoom;
    connectorPath(ctx, g);
    ctx.stroke();
  }
  if (len < 0.5) return;
  const size = arrowSize(c);
  const headEnd = (c.arrow === 'end' || c.arrow === 'both') && len > size;
  const headStart = c.arrow === 'both' && len > 2 * size;
  ctx.strokeStyle = css(c.stroke);
  ctx.lineWidth = c.stroke_width;
  connectorPath(ctx, g, headStart ? size * 0.8 : 0, headEnd ? size * 0.8 : 0);
  if (c.dash) ctx.setLineDash([c.stroke_width * 3 + 3, c.stroke_width * 2 + 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = css(c.stroke);
  ctx.lineWidth = 1;
  if (headEnd) {
    const u = connectorTangent(g, 'end');
    drawArrowHead(ctx, g.p2, u.x, u.y, size);
  }
  if (headStart) {
    const u = connectorTangent(g, 'start');
    drawArrowHead(ctx, g.p1, -u.x, -u.y, size);
  }
  drawConnectorLabel(ctx, c, rs, byId);
}

/* Etiqueta en el medio de la flecha, sobre un fondo del color del tablero que corta la línea.
 * Mientras se escribe se dibuja solo el fondo (el texto lo muestra el editor). */
function drawConnectorLabel(ctx, c, rs, byId) {
  const editing = rs.editingId === c.id;
  if (!editing && !hasLabel(c)) return;
  const r = labelRect(c, byId, editing ? 40 : 0);
  ctx.fillStyle = rs.bg || BG_COLOR;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(r.x, r.y, r.w, r.h, 5); else ctx.rect(r.x, r.y, r.w, r.h);
  ctx.fill();
  if (editing || !c._lines) return;
  ctx.font = fontString(c);
  ctx.fillStyle = css(c.text_color);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const ta = { x: r.x + 6, y: r.y + 3, w: r.w - 12, h: r.h - 6 };
  let y = ta.y + c._lh / 2;
  for (const line of c._lines) {
    drawTextLine(ctx, line, ta, 'center', y);
    y += c._lh;
  }
}

function penPath(ctx, p) {
  const pts = p.points, n = pts.length / 2;
  const X = i => p.x + pts[2 * i], Y = i => p.y + pts[2 * i + 1];
  ctx.beginPath();
  if (n < 1) return;
  ctx.moveTo(X(0), Y(0));
  if (n === 1) { ctx.lineTo(X(0) + 0.01, Y(0)); return; }
  if (n === 2) { ctx.lineTo(X(1), Y(1)); return; }
  for (let i = 1; i < n - 1; i++) {
    ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
  }
  ctx.lineTo(X(n - 1), Y(n - 1));
}

function drawPen(ctx, p) {
  penPath(ctx, p);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = p.stroke_width;
  ctx.strokeStyle = css(p.stroke);
  ctx.stroke();
}

function drawItem(ctx, it, rs, byId, selected) {
  switch (it.type) {
    case 'shape': drawShape(ctx, it, rs); break;
    case 'image': drawImageItem(ctx, it, rs); break;
    case 'connector': drawConnector(ctx, it, rs, byId, selected); break;
    case 'pen': drawPen(ctx, it); break;
  }
}

/* ---------------- selección ---------------- */

function handlePoints(it) {
  const { x, y, w, h } = it;
  return [
    ['tl', x, y], ['t', x + w / 2, y], ['tr', x + w, y], ['r', x + w, y + h / 2],
    ['br', x + w, y + h], ['b', x + w / 2, y + h], ['bl', x, y + h], ['l', x, y + h / 2],
  ];
}

function drawHandle(ctx, x, y, zoom) {
  ctx.beginPath();
  ctx.arc(x, y, HANDLE_PX / 2 / zoom, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = 1.5 / zoom;
  ctx.strokeStyle = SELECTION;
  ctx.stroke();
}

function drawOutline(ctx, it, zoom, byId, width) {
  ctx.strokeStyle = SELECTION;
  ctx.lineWidth = width / zoom;
  ctx.setLineDash([]);
  if (it.type === 'shape' && it.kind !== 'text') ctx.stroke(shapePath(it));
  else if (it.type === 'connector') {
    connectorPath(ctx, connectorGeom(it, byId));
    ctx.stroke();
  } else if (it.type === 'pen') {
    ctx.save();
    ctx.globalAlpha = 0.5;
    penPath(ctx, it);
    ctx.lineWidth = it.stroke_width + width * 2 / zoom;
    ctx.stroke();
    ctx.restore();
  } else {
    const b = itemBounds(it, byId);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  }
}

/* Recuadro punteado alrededor de cada grupo seleccionado. */
function drawGroupBoxes(ctx, rects, zoom) {
  ctx.strokeStyle = SELECTION;
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([6 / zoom, 4 / zoom]);
  for (const r of rects) {
    const b = padRect(r, 8 / zoom);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  }
  ctx.setLineDash([]);
}

function drawSelection(ctx, items, zoom, byId, showHandles) {
  ctx.setLineDash([]);
  for (const it of items) {
    if (isBox(it)) {
      ctx.strokeStyle = SELECTION;
      ctx.lineWidth = 1.5 / zoom;
      ctx.strokeRect(it.x, it.y, it.w, it.h);
    } else if (it.type === 'pen') {
      const b = itemBounds(it, byId);
      ctx.strokeStyle = SELECTION;
      ctx.lineWidth = 1.2 / zoom;
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.setLineDash([]);
    }
  }
  if (!showHandles || items.length !== 1) return;
  const it = items[0];
  if (isBox(it)) {
    for (const [, x, y] of handlePoints(it)) drawHandle(ctx, x, y, zoom);
  } else if (it.type === 'connector') {
    const g = connectorGeom(it, byId);
    // Puntitos llenos a mitad de cada tramo: arrastrarlos agrega un waypoint.
    ctx.fillStyle = SELECTION;
    for (const leg of g.legs) {
      const m = polylineMid(leg);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 3.5 / zoom, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const q of waypoints(it)) drawHandle(ctx, q.x, q.y, zoom);
    drawHandle(ctx, g.p1.x, g.p1.y, zoom);
    drawHandle(ctx, g.p2.x, g.p2.y, zoom);
  }
}

/* Puntos de conexión: aparecen al pasar sobre una figura; se arrastran para sacar una flecha. */
const DOT_OFFSET_PX = 18;
const DOT_RADIUS_PX = 5.5;

function connectionDots(it, zoom) {
  const off = DOT_OFFSET_PX / zoom;
  const { x, y, w, h } = it;
  return [
    { x: x + w / 2, y: y - off },
    { x: x + w + off, y: y + h / 2 },
    { x: x + w / 2, y: y + h + off },
    { x: x - off, y: y + h / 2 },
  ];
}

function drawConnectionDots(ctx, it, zoom, hoverIndex) {
  connectionDots(it, zoom).forEach((d, i) => {
    const hot = i === hoverIndex;
    ctx.beginPath();
    ctx.arc(d.x, d.y, (hot ? DOT_RADIUS_PX + 2 : DOT_RADIUS_PX) / zoom, 0, Math.PI * 2);
    ctx.fillStyle = hot ? SELECTION : '#fff';
    ctx.fill();
    ctx.lineWidth = 2 / zoom;
    ctx.strokeStyle = SELECTION;
    ctx.stroke();
  });
}

/* Punto del borde donde sale o se engancha la flecha. */
function drawAnchorMark(ctx, p, zoom) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, 5 / zoom, 0, Math.PI * 2);
  ctx.fillStyle = SELECTION;
  ctx.fill();
  ctx.lineWidth = 2 / zoom;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

/* Punto medio a lo largo del conector (para ubicar el menú flotante). */
function connectorMid(g) {
  const pts = connectorPoints(g, 24);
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
