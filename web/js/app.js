'use strict';
/* Aplicación: estado, interacción con el lienzo, historial, archivos e interfaz. */
(() => {
  const $ = s => document.querySelector(s);
  const canvas = $('#board');
  const ctx = canvas.getContext('2d');
  const editor = $('#editor');

  const CREATION_TOOLS = [...SHAPE_TOOLS, 'text', 'connector', 'pen'];
  const TOOL_KEYS = {
    v: 'select', h: 'hand', r: 'rect', u: 'rounded', o: 'ellipse', d: 'diamond',
    y: 'triangle', n: 'sticky', t: 'text', l: 'connector', p: 'pen',
  };
  const HINTS = {
    select: 'Arrastrá el fondo para moverte · rueda para zoom · Shift + arrastrar para seleccionar varios · Ctrl+G agrupa · doble clic para escribir',
    hand: 'Arrastrá para mover el lienzo',
    sticky: 'Clic o arrastrá para crear una nota adhesiva',
    text: 'Clic para escribir un texto',
    rect: 'Clic o arrastrá para dibujar (Shift = cuadrado)',
    rounded: 'Clic o arrastrá para dibujar (Shift = cuadrado)',
    ellipse: 'Clic o arrastrá para dibujar (Shift = círculo)',
    diamond: 'Clic o arrastrá para dibujar',
    triangle: 'Clic o arrastrá para dibujar',
    connector: 'Arrastrá desde una figura hasta otra para conectarlas (también podés arrastrar desde los puntos azules de cualquier figura)',
    pen: 'Dibujá a mano alzada · Esc para terminar',
  };
  const PALETTE = [
    '#ffffffff', '#fffff59d', '#ffffcc80', '#ffffab91', '#fff48fb1', '#ffce93d8',
    '#ff90caf9', '#ff80deea', '#ffa5d6a7', '#ffe6ee9c', '#ffe0e0e0', '#ff9e9e9e',
    '#ff1a1a1a', '#ffe53935', '#fffb8c00', '#ff43a047', '#ff1e88e5', '#ff8e24aa',
    TRANSPARENT,
  ];
  // Colores de las notas adhesivas: pasteles suaves y algunos más intensos.
  const STICKY_PALETTE = [
    '#fffff59d', '#ffffee58', '#ffffd54f', '#ffffcc80', '#ffffab91', '#ffff8a65',
    '#fff8bbd0', '#fff48fb1', '#ffe1bee7', '#ffce93d8', '#ffd1c4e9', '#ffb39ddb',
    '#ffbbdefb', '#ff90caf9', '#ffb2ebf2', '#ff80deea', '#ffb2dfdb', '#ff80cbc4',
    '#ffc8e6c9', '#ffa5d6a7', '#fff0f4c3', '#ffe6ee9c', '#ffd7ccc8', '#ffffffff',
  ];
  const FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128];
  const ALIGN_LABELS = { left: 'Izquierda', center: 'Centro', right: 'Derecha', justify: 'Justificado' };
  const ALIGN_ICONS = {
    left: 'M4 6h16M4 10h10M4 14h16M4 18h10',
    center: 'M4 6h16M7 10h10M4 14h16M7 18h10',
    right: 'M4 6h16M10 10h10M4 14h16M10 18h10',
    justify: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  };
  const CURSORS = {
    tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize',
    t: 'ns-resize', b: 'ns-resize', l: 'ew-resize', r: 'ew-resize',
  };
  const MAX_HISTORY = 300;

  /* ------------------------------------------------------------------ estado */
  const S = {
    items: [],               // el orden del arreglo es el orden de apilado (z)
    sel: new Set(),
    tool: 'select',
    zoom: 1, panX: 0, panY: 0,
    editing: null,
    title: 'Sin título',
    assets: {},              // clave → imagen en base64
    active: false,           // hay un tablero abierto (no se muestra el login ni la lista)
    boardId: null,
    defaults: {
      fill: '#ffffffff', stroke: '#ff1a1a1a', stroke_width: 2, text_color: '#ff1a1a1a',
      font_size: 16, bold: false, sticky_fill: '#fffff59d', arrow: 'end', line: 'curved',
    },
  };
  const images = new Map();
  let dpr = 1, cw = 0, ch = 0;
  let drag = null;
  let spaceDown = false;
  let hoverId = null, targetId = null;
  let dotsId = null, dotHover = -1;     // puntos de conexión visibles y el que está bajo el cursor
  let anchorMark = null;                // punto del borde donde saldría o se engancharía una flecha
  let history = [], hindex = 0;
  let fileHandle = null;
  let clip = null, clipText = null, pasteCount = 0;
  let lastDown = { t: 0, x: 0, y: 0, id: null };
  let lastPointer = null;
  let needsRender = false;
  let hooks = {};                       // conexión con la sesión: guardar, sincronizar, cursores
  const remoteCursors = new Map();      // otra pestaña/persona → { x, y, name, color, t }

  /* ------------------------------------------------------------------ utilidades */
  const indexMap = () => new Map(S.items.map(it => [it.id, it]));
  const find = id => S.items.find(it => it.id === id);
  const toWorld = (sx, sy) => ({ x: (sx - S.panX) / S.zoom, y: (sy - S.panY) / S.zoom });
  const toScreen = (wx, wy) => ({ x: wx * S.zoom + S.panX, y: wy * S.zoom + S.panY });
  const selectedItems = () => S.items.filter(it => S.sel.has(it.id));
  const singleSelected = () => (S.sel.size === 1 ? find([...S.sel][0]) : null);
  const viewRect = () => ({ x: -S.panX / S.zoom, y: -S.panY / S.zoom, w: cw / S.zoom, h: ch / S.zoom });
  const viewCenter = () => toWorld(cw / 2, ch / 2);

  function canvasPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function getImage(key) {
    let img = images.get(key);
    if (!img && S.assets[key]) {
      img = new Image();
      img.onload = invalidate;
      img.src = `data:${mimeFromBase64(S.assets[key])};base64,${S.assets[key]}`;
      images.set(key, img);
    }
    return img;
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  /* ------------------------------------------------------------------ dibujo */
  function invalidate() {
    if (!needsRender) {
      needsRender = true;
      requestAnimationFrame(render);
    }
  }

  function render() {
    needsRender = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const z = S.zoom;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * S.panX, dpr * S.panY);
    const view = viewRect();
    drawGrid(ctx, view, z);
    const byId = indexMap();
    const rs = { scale: z * dpr, zoom: z, editingId: S.editing, getImage };
    for (const it of S.items) {
      if (it.type !== 'connector' && !rectsIntersect(padRect(itemBounds(it, byId), 30), view)) continue;
      drawItem(ctx, it, rs, byId, S.sel.has(it.id));
    }
    if (!drag && hoverId && !S.sel.has(hoverId) && byId.get(hoverId)) {
      drawOutline(ctx, byId.get(hoverId), z, byId, 1.5);
    }
    if (targetId && byId.get(targetId)) drawOutline(ctx, byId.get(targetId), z, byId, 2.5);
    if (anchorMark) drawAnchorMark(ctx, anchorMark, z);
    const dotsItem = dotsId && !S.editing && S.tool === 'select' && !drag ? byId.get(dotsId) : null;
    if (dotsItem) drawConnectionDots(ctx, dotsItem, z, dotHover);
    const showHandles = !drag || !['move', 'create', 'pen'].includes(drag.mode);
    drawSelection(ctx, selectedItems(), z, byId, showHandles && !S.editing);
    drawGroupBoxes(ctx, selectedGroupRects(byId), z);
    if (drag && drag.mode === 'marquee') {
      const r = normRect(drag.start, drag.cur);
      ctx.fillStyle = 'rgba(66,98,255,0.08)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = SELECTION;
      ctx.lineWidth = 1 / z;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
    drawCursors();
    if (S.editing) positionEditor();
    updateArrowPop(byId);
    updateTextPop(byId);
    $('#empty').classList.toggle('hidden', S.items.length > 0 || CREATION_TOOLS.includes(S.tool));
  }

  /* Menú flotante sobre la flecha seleccionada. */
  function updateArrowPop(byId) {
    const pop = $('#arrow-pop');
    const c = singleSelected();
    if (!c || c.type !== 'connector' || drag || S.editing) {
      pop.classList.add('hidden');
      return;
    }
    const wasHidden = pop.classList.contains('hidden');
    pop.classList.remove('hidden');
    if (wasHidden) updateStyleBar();
    const mid = connectorMid(connectorGeom(c, byId));
    const s = toScreen(mid.x, mid.y);
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const gap = 22 + (hasLabel(c) ? (labelRect(c, byId).h / 2) * S.zoom : 0);
    // Probar arriba, abajo, a la derecha y a la izquierda; usar el primer lugar que no tape las figuras unidas.
    const avoid = [c.src, c.dst].map(id => id && byId.get(id)).filter(Boolean).map(it => {
      const a = toScreen(it.x, it.y);
      return { x: a.x - 6, y: a.y - 6, w: it.w * S.zoom + 12, h: it.h * S.zoom + 12 };
    });
    const fit = r => ({ x: clamp(r.x, 8, cw - w - 8), y: clamp(r.y, 70, ch - h - 8), w, h });
    const candidates = [
      { x: s.x - w / 2, y: s.y - h - gap }, { x: s.x - w / 2, y: s.y + gap },
      { x: s.x + gap, y: s.y - h / 2 }, { x: s.x - w - gap, y: s.y - h / 2 },
      // Si alrededor del medio no hay lugar: arriba o abajo de toda la flecha.
      ...(() => {
        const b = itemBounds(c, byId), a = toScreen(b.x, b.y), z = toScreen(b.x + b.w, b.y + b.h);
        return [{ x: s.x - w / 2, y: a.y - h - 12 }, { x: s.x - w / 2, y: z.y + 12 }];
      })(),
    ].map(fit);
    // El texto de la flecha no se tapa nunca; las figuras unidas, si se puede.
    let label = null;
    if (hasLabel(c)) {
      const lr = labelRect(c, byId), la = toScreen(lr.x, lr.y);
      label = { x: la.x - 4, y: la.y - 4, w: lr.w * S.zoom + 8, h: lr.h * S.zoom + 8 };
    }
    // Tampoco los waypoints ni los puntitos para agregar más (si no, no se podrían agarrar).
    const g = connectorGeom(c, byId);
    const spots = [...waypoints(c), ...g.legs.map(polylineMid)].map(q => {
      const sp = toScreen(q.x, q.y);
      return { x: sp.x - 10, y: sp.y - 10, w: 20, h: 20 };
    });
    if (label) spots.push(label);
    const free = r => !spots.some(k => rectsIntersect(k, r));
    const best = candidates.find(r => free(r) && !avoid.some(a => rectsIntersect(a, r)))
      || candidates.find(free) || candidates[0];
    pop.style.left = `${best.x}px`;
    pop.style.top = `${best.y}px`;
  }

  /* Menú flotante del texto: sobre lo seleccionado (o lo que se está escribiendo). Es corto
   * a propósito: tipografía, tamaño, negrita, alineación, viñetas, colores y agrupar. */
  function updateTextPop(byId) {
    const pop = $('#text-pop');
    const sel = selectedItems();
    // Mientras se escribe la etiqueta de una flecha, el menú sirve para el texto de la etiqueta.
    const labelEditing = !!S.editing && sel.length === 1 && sel[0].type === 'connector';
    const shapes = sel.filter(it => it.type === 'shape' || labelEditing);
    const multi = sel.length > 1;
    const show = !drag && sel.length && (shapes.length || multi)
      && !(sel.length === 1 && sel[0].type === 'connector' && !labelEditing);
    if (!show) {
      if (!pop.classList.contains('hidden')) { pop.classList.add('hidden'); $('#tp-menu').classList.add('hidden'); }
      return;
    }
    const wasHidden = pop.classList.contains('hidden');
    pop.classList.remove('hidden');
    pop.querySelectorAll('.tp-text-part').forEach(el => el.classList.toggle('hidden', !shapes.length));
    $('.tp-fill').classList.toggle('hidden', !shapes.some(it => it.type === 'shape' && it.kind !== 'text'));
    $('#tp-align').classList.toggle('hidden', labelEditing);
    const grouped = selectionIsGroup();
    pop.querySelectorAll('.tp-group-part').forEach(el => el.classList.toggle('hidden', !multi && !grouped));
    $('#tp-group').classList.toggle('active', grouped);
    $('#tp-group').title = grouped ? 'Desagrupar (Ctrl+Shift+G)' : 'Agrupar (Ctrl+G)';
    if (wasHidden) updateStyleBar();
    const b = labelEditing ? labelRect(sel[0], byId, 40) : unionRects(sel.map(it => itemBounds(it, byId)));
    const a = toScreen(b.x, b.y), z = toScreen(b.x + b.w, b.y + b.h);
    // Separado lo suficiente para no tapar los puntos azules de las flechas.
    const w = pop.offsetWidth, h = pop.offsetHeight, gap = DOT_OFFSET_PX + DOT_RADIUS_PX + 10;
    const minTop = $('.topbar').getBoundingClientRect().bottom + 8;   // no tapar la barra de arriba
    let top = a.y - h - gap;
    if (top < minTop) top = z.y + gap;               // no entra arriba: debajo
    if (top + h > ch - 8) top = clamp(a.y + 8, minTop, ch - h - 8);
    pop.style.left = `${clamp((a.x + z.x) / 2 - w / 2, 8, cw - w - 8)}px`;
    pop.style.top = `${top}px`;
  }

  // Menú chico que se abre debajo de un botón del menú flotante.
  function openTpMenu(btn, entries) {
    const m = $('#tp-menu');
    if (!m.classList.contains('hidden') && m.dataset.owner === btn.id) { hideMenus(); return; }
    hideMenus();
    m.dataset.owner = btn.id;
    m.innerHTML = '';
    for (const en of entries) {
      const b = document.createElement('button');
      b.className = en.current ? 'current' : '';
      if (en.icon) b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${en.icon}"/></svg>`;
      const span = document.createElement('span');
      span.textContent = en.label;
      if (en.font) span.style.fontFamily = en.font;
      b.appendChild(span);
      b.addEventListener('click', e => { e.stopPropagation(); hideMenus(); en.run(); });
      m.appendChild(b);
    }
    m.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    m.style.left = `${clamp(r.left, 8, window.innerWidth - m.offsetWidth - 8)}px`;
    const below = r.bottom + 6;
    m.style.top = `${below + m.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - m.offsetHeight - 6) : below}px`;
  }

  function currentTextStyle() {
    const shape = selectedItems().find(it => it.type === 'shape' || (it.type === 'connector' && it.id === S.editing));
    const d = S.defaults;
    return shape
      ? { font_family: shape.font_family || 'sans', font_size: shape.font_size, align: textAlign(shape) }
      : { font_family: d.font_family || 'sans', font_size: d.font_size, align: d.align || 'center' };
  }

  $('#tp-font').addEventListener('click', e => {
    e.stopPropagation();
    const cur = currentTextStyle().font_family;
    FONTS.forEach(f => requestFont(f.id));
    openTpMenu(e.currentTarget, FONTS.map(f => ({
      label: f.label, font: f.css, current: f.id === cur, run: () => applyStyle({ font_family: f.id }),
    })));
  });
  $('#tp-size').addEventListener('click', e => {
    e.stopPropagation();
    const cur = Math.round(currentTextStyle().font_size);
    openTpMenu(e.currentTarget, FONT_SIZES.map(n => ({ label: String(n), current: n === cur, run: () => applyStyle({ font_size: n }) })));
  });
  $('#tp-align').addEventListener('click', e => {
    e.stopPropagation();
    const cur = currentTextStyle().align;
    openTpMenu(e.currentTarget, ALIGNS.map(a => ({
      label: ALIGN_LABELS[a], icon: ALIGN_ICONS[a], current: a === cur, run: () => applyStyle({ align: a }),
    })));
  });
  $('#tp-bold').addEventListener('click', toggleBold);
  $('#tp-list').addEventListener('click', toggleList);
  $('#tp-group').addEventListener('click', () => toggleGroup());

  /* Viñetas: escribiendo, en los renglones donde está el cursor; si no, en todo el texto
   * de las figuras elegidas. */
  function toggleList() {
    const it = S.editing ? find(S.editing) : null;
    if (it) {
      const v = editor.value;
      const a = v.lastIndexOf('\n', editor.selectionStart - 1) + 1;
      let bEnd = v.indexOf('\n', editor.selectionEnd);
      if (bEnd < 0) bEnd = v.length;
      const block = toggleBullets(v.slice(a, bEnd));
      setEditorText(v.slice(0, a) + block + v.slice(bEnd), a + block.length, a + block.length);
      updateStyleBar();
      return;
    }
    const shapes = selectedItems().filter(x => x.type === 'shape');
    if (!shapes.length) return;
    const on = !shapes.every(x => x.text.trim() && x.text.split('\n').filter(p => p.trim()).every(p => BULLET_RE.test(p)));
    for (const x of shapes) { x.text = toggleBullets(x.text, on); layoutText(x); }
    commit();
    updateStyleBar();
  }

  function resizeCanvas() {
    dpr = window.devicePixelRatio || 1;
    cw = window.innerWidth;
    ch = window.innerHeight;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    invalidate();
  }

  /* ------------------------------------------------------------------ historial */
  function snapshot() {
    const byId = indexMap();
    return JSON.stringify(S.items.map((it, i) => toDict(it, i, byId)));
  }

  function resetHistory() {
    history = [snapshot()];
    hindex = 0;
    updateUndoButtons();
  }

  function commit() {
    if (S.editing) return;          // se guarda al terminar de escribir
    const s = snapshot();
    if (s === history[hindex]) return;
    history.length = hindex + 1;
    history.push(s);
    hindex++;
    if (history.length > MAX_HISTORY) { history.shift(); hindex--; }
    afterChange();
  }

  function afterChange() {
    updateUndoButtons();
    scheduleAutosave();
    syncLocal();
    invalidate();
  }

  function restore() {
    S.items = JSON.parse(history[hindex]).map(fromDict).filter(Boolean);
    const ids = new Set(S.items.map(it => it.id));
    S.sel = new Set([...S.sel].filter(id => ids.has(id)));
    afterChange();
    updateStyleBar();
  }

  function undo() {
    if (S.editing) finishEditing(); else commit();
    if (hindex > 0) { hindex--; restore(); }
  }

  function redo() {
    if (S.editing) finishEditing(); else commit();
    if (hindex < history.length - 1) { hindex++; restore(); }
  }

  function updateUndoButtons() {
    $('#undo-btn').disabled = hindex <= 0;
    $('#redo-btn').disabled = hindex >= history.length - 1;
  }

  /* ------------------------------------------------------------------ almacenamiento */
  const DB_NAME = 'whiteboard', STORE = 'kv';
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((res, rej) => {
        const r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return dbPromise;
  }
  async function storeGet(key) {
    try {
      const d = await db();
      return await new Promise((res, rej) => {
        const r = d.transaction(STORE).objectStore(STORE).get(key);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    } catch (e) {
      const v = localStorage.getItem('whiteboard:' + key);
      return v ? JSON.parse(v) : undefined;
    }
  }
  async function storeSet(key, val) {
    try {
      const d = await db();
      await new Promise((res, rej) => {
        const tx = d.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(val, key);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
    } catch (e) {
      localStorage.setItem('whiteboard:' + key, JSON.stringify(val));
    }
  }

  function boardData(withView = true) {
    const byId = indexMap();
    const items = S.items.map((it, i) => toDict(it, i, byId));
    const assets = {};
    for (const it of S.items) if (it.type === 'image' && S.assets[it.image]) assets[it.image] = S.assets[it.image];
    const data = { version: 1, app: 'whiteboard', title: S.title, items, assets };
    if (withView) data.view = { zoom: S.zoom, panX: S.panX, panY: S.panY };
    return data;
  }

  let saveTimer = null, saving = null;
  function scheduleAutosave() {
    if (!S.active) return;
    clearTimeout(saveTimer);
    $('#save-status').textContent = '';
    saveTimer = setTimeout(autosave, 800);
  }
  async function autosave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!hooks.persist) return;
    $('#save-status').textContent = 'Guardando…';
    const job = (async () => {
      try {
        await hooks.persist(boardData(false));
        if (!saveTimer) $('#save-status').textContent = '✓ Guardado';
      } catch (e) {
        console.warn(e);
        $('#save-status').textContent = '⚠ Sin guardar';
        toast(`No se pudo guardar: ${e.message}`);
      }
    })();
    saving = job;
    await job;
    if (saving === job) saving = null;
  }

  // La vista (zoom y posición) es de cada persona: se guarda solo en este navegador.
  let viewTimer = null;
  function scheduleViewSave() {
    if (!S.boardId) return;
    clearTimeout(viewTimer);
    const id = S.boardId;
    viewTimer = setTimeout(() => {
      try { localStorage.setItem(`wb:view:${id}`, JSON.stringify({ zoom: S.zoom, panX: S.panX, panY: S.panY })); } catch (e) { /* sin espacio */ }
    }, 400);
  }

  /* ------------------------------------------------------------------ colaboración
   * Cada cambio local se compara, elemento por elemento, con el último estado
   * compartido y se envía solo la diferencia: { up: [dicts], del: [ids], order?, title? }.
   * Los cambios que llegan de otras personas se aplican igual y también se
   * incorporan al historial, así «deshacer» no borra el trabajo de los demás. */
  let synced = new Map(), syncedOrder = [], syncedTitle = '';
  const knownAssets = new Set();
  const ASSET_INLINE_LIMIT = 180000;   // los mensajes en tiempo real tienen un tamaño máximo
  const itemKey = d => { const { z, ...rest } = d; return JSON.stringify(rest); };

  function currentDicts() {
    const byId = indexMap();
    return S.items.map((it, i) => toDict(it, i, byId)).filter(Boolean);
  }

  function markSynced(dicts = currentDicts()) {
    synced = new Map(dicts.map(d => [d.id, itemKey(d)]));
    syncedOrder = dicts.map(d => d.id);
    syncedTitle = S.title;
  }

  function diffOps(dicts) {
    const ids = dicts.map(d => d.id), present = new Set(ids), op = {};
    const up = dicts.filter(d => synced.get(d.id) !== itemKey(d));
    const del = syncedOrder.filter(id => !present.has(id));
    const expected = syncedOrder.filter(id => present.has(id)).concat(ids.filter(id => !synced.has(id)));
    if (up.length) op.up = up;
    if (del.length) op.del = del;
    if (expected.join() !== ids.join()) op.order = ids;
    return op;
  }

  async function syncLocal() {
    if (!hooks.sendOps || !S.active) return;
    const dicts = currentDicts();
    const op = diffOps(dicts);
    if (S.title !== syncedTitle) op.title = S.title;
    if (!Object.keys(op).length) return;
    markSynced(dicts);
    const assets = {};
    let size = 0;
    for (const d of op.up || []) {
      if (d.type === 'image' && S.assets[d.image] && !knownAssets.has(d.image)) {
        assets[d.image] = S.assets[d.image];
        size += S.assets[d.image].length;
        knownAssets.add(d.image);
      }
    }
    if (size > ASSET_INLINE_LIMIT) {
      // Imagen grande: primero se guarda y los demás la leen del servidor.
      op.fetchAssets = true;
      await autosave();
    } else if (size) {
      op.assets = assets;
    }
    hooks.sendOps(op);
  }

  // Mientras se arrastra: los demás ven el movimiento en vivo (sin tocar el historial).
  let lastTransient = 0;
  function syncTransient() {
    if (!hooks.sendOps) return;
    const now = performance.now();
    if (now - lastTransient < 60) return;
    lastTransient = now;
    const { up } = diffOps(currentDicts());
    if (up) hooks.sendOps({ up, transient: true });
  }

  function patchSnapshot(json, op) {
    let arr = JSON.parse(json);
    if (op.del) {
      const del = new Set(op.del);
      arr = arr.filter(d => !del.has(d.id));
    }
    if (op.up) {
      const idx = new Map(arr.map((d, i) => [d.id, i]));
      for (const d of op.up) {
        const i = idx.get(d.id);
        if (i !== undefined) arr[i] = d;
        else { idx.set(d.id, arr.length); arr.push(d); }
      }
    }
    if (op.order) {
      const pos = new Map(op.order.map((id, i) => [id, i]));
      arr.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
    }
    return JSON.stringify(arr.map((d, i) => ({ ...d, z: i })));
  }

  function applyRemote(op) {
    if (!S.active || !op) return;
    if (op.assets) {
      Object.assign(S.assets, op.assets);
      Object.keys(op.assets).forEach(k => knownAssets.add(k));
    }
    if (op.fetchAssets && hooks.fetchAssets) hooks.fetchAssets();
    if (op.title && op.title !== S.title) {
      S.title = syncedTitle = op.title;
      if (document.activeElement !== $('#title')) $('#title').value = S.title;
      document.title = `${S.title} — WhiteBoard`;
    }
    const busy = drag && drag.item ? drag.item.id : null;
    const index = new Map(S.items.map((it, i) => [it.id, i]));
    const added = [];
    for (const d of op.up || []) {
      synced.set(d.id, itemKey(d));
      if (d.id === busy) continue;               // lo estoy arrastrando yo: gana mi versión
      const it = fromDict(d);
      if (!it) continue;
      const i = index.get(d.id);
      if (i !== undefined) S.items[i] = it;
      else added.push(it);
    }
    S.items.push(...added);
    if (op.del) {
      const del = new Set(op.del);
      S.items = S.items.filter(it => !del.has(it.id));
      op.del.forEach(id => { synced.delete(id); S.sel.delete(id); });
      if (S.editing && del.has(S.editing)) { S.editing = null; editor.style.display = 'none'; }
    }
    if (op.order) {
      const pos = new Map(op.order.map((id, i) => [id, i]));
      S.items.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
      syncedOrder = op.order.slice();
    } else {
      const del = new Set(op.del || []);
      const known = new Set(syncedOrder);
      syncedOrder = syncedOrder.filter(id => !del.has(id));
      for (const d of op.up || []) if (!known.has(d.id)) syncedOrder.push(d.id);
    }
    if (!op.transient && (op.up || op.del || op.order)) {
      const keep = 80;
      const drop = Math.max(0, Math.min(hindex, history.length - keep));
      if (drop) { history.splice(0, drop); hindex -= drop; }
      history = history.map(h => patchSnapshot(h, op));
      updateUndoButtons();
    }
    if (S.sel.size) updateStyleBar();
    invalidate();
  }

  function mergeAssets(assets) {
    Object.assign(S.assets, assets || {});
    Object.keys(assets || {}).forEach(k => knownAssets.add(k));
    invalidate();
  }

  function setCursor(key, c) {
    if (c) remoteCursors.set(key, { ...c, t: Date.now() });
    else remoteCursors.delete(key);
    invalidate();
  }

  function drawCursors() {
    if (!remoteCursors.size) return;
    const now = Date.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `600 11px ${FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const [k, c] of remoteCursors) {
      if (now - c.t > 20000) { remoteCursors.delete(k); continue; }
      const s = toScreen(c.x, c.y);
      if (s.x < -30 || s.y < -30 || s.x > cw + 30 || s.y > ch + 30) continue;
      ctx.save();
      ctx.translate(Math.round(s.x), Math.round(s.y));
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(0, 15); ctx.lineTo(4, 11.5); ctx.lineTo(7, 18);
      ctx.lineTo(9.5, 17); ctx.lineTo(6.5, 10.5); ctx.lineTo(11.5, 10.5); ctx.closePath();
      ctx.fillStyle = c.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.fill(); ctx.stroke();
      const label = c.name || '';
      const w = ctx.measureText(label).width + 12;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(10, 17, w, 18, 6); else ctx.rect(10, 17, w, 18);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, 16, 26.5);
      ctx.restore();
    }
  }

  let lastCursorSent = 0;
  function sendCursor(w) {
    if (!hooks.sendCursor) return;
    const now = performance.now();
    if (w && now - lastCursorSent < 50) return;
    lastCursorSent = now;
    hooks.sendCursor(w ? { x: r2(w.x), y: r2(w.y) } : null);
  }

  /* Abrir y cerrar un tablero de la cuenta. */
  function openBoard(id, data, h) {
    hooks = h || {};
    S.boardId = id;
    S.active = true;
    fileHandle = null;
    remoteCursors.clear();
    knownAssets.clear();
    Object.keys(data.assets || {}).forEach(k => knownAssets.add(k));
    let view = null;
    try { view = JSON.parse(localStorage.getItem(`wb:view:${id}`)); } catch (e) { view = null; }
    resizeCanvas();
    loadBoard({ ...data, view }, !!view);
    markSynced();
    setTool('select');
    $('#save-status').textContent = '✓ Guardado';
  }

  async function closeBoard() {
    if (!S.active) return;
    finishEditing();
    if (saveTimer) await autosave();
    else if (saving) await saving;
    sendCursor(null);
    hooks = {};
    S.active = false;
    S.boardId = null;
    S.items = [];
    S.sel.clear();
    remoteCursors.clear();
    hideMenus();
    toggleIconPanel(false);
    invalidate();
  }

  const hasUnsavedChanges = () => !!(saveTimer || saving);

  function loadBoard(data, restoreView) {
    finishEditing();
    let title = data.title || 'Sin título';
    if (title.length > 80) title = title.slice(0, 80);
    S.title = title;
    $('#title').value = S.title;
    document.title = `${S.title} — WhiteBoard`;
    S.assets = { ...(data.assets || {}) };
    images.clear();
    const dicts = (Array.isArray(data.items) ? data.items : []).slice().sort((a, b) => (a.z || 0) - (b.z || 0));
    S.items = dicts.map(fromDict).filter(Boolean);
    S.sel.clear();
    if (restoreView && data.view && isFinite(data.view.zoom)) {
      S.zoom = clamp(data.view.zoom, MIN_ZOOM, MAX_ZOOM);
      S.panX = data.view.panX;
      S.panY = data.view.panY;
    } else {
      fitContent();
    }
    resetHistory();
    updateZoomLabel();
    updateStyleBar();
    invalidate();
  }

  /* ------------------------------------------------------------------ herramientas */
  function setTool(t) {
    if (S.editing) finishEditing();
    S.tool = t;
    document.querySelectorAll('.tool[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    $('#hint').textContent = HINTS[t] || '';
    targetId = null;
    updateCursor();
    invalidate();
  }

  function toolCursor() {
    if (spaceDown || S.tool === 'hand') return drag && drag.mode === 'pan' ? 'grabbing' : 'grab';
    if (S.tool === 'text') return 'text';
    if (CREATION_TOOLS.includes(S.tool)) return 'crosshair';
    return 'default';
  }
  function updateCursor(c) { canvas.style.cursor = c || toolCursor(); }

  /* ------------------------------------------------------------------ búsqueda de elementos */
  function itemAt(w, byId = indexMap()) {
    for (let i = S.items.length - 1; i >= 0; i--) {
      if (hitTest(S.items[i], w, S.zoom, byId)) return S.items[i];
    }
    return null;
  }

  function shapeAt(w, excludeId = null) {
    for (let i = S.items.length - 1; i >= 0; i--) {
      const it = S.items[i];
      if (isBox(it) && it.id !== excludeId && containsPoint(it, w)) return it;
    }
    return null;
  }

  /* Figura bajo el punto o muy cerca de su borde: así la flecha se engancha aunque no caiga justo encima. */
  function shapeNear(w, excludeId = null) {
    const inside = shapeAt(w, excludeId);
    if (inside) return inside;
    const tol = 14 / S.zoom;
    const pt = { x: w.x, y: w.y, w: 0, h: 0 };
    for (let i = S.items.length - 1; i >= 0; i--) {
      const it = S.items[i];
      if (isBox(it) && it.id !== excludeId && rectsIntersect(padRect(it, tol), pt)) return it;
    }
    return null;
  }

  /* ------------------------------------------------------------------ grupos */
  function groupMembers(it) {
    if (!it.group) return [it.id];
    return S.items.filter(x => x.group === it.group).map(x => x.id);
  }

  // Si se eligió una parte de un grupo, se suma el grupo entero.
  function withGroups(ids) {
    const groups = new Set();
    for (const it of S.items) if (ids.has(it.id) && it.group) groups.add(it.group);
    if (!groups.size) return ids;
    const out = new Set(ids);
    for (const it of S.items) if (groups.has(it.group)) out.add(it.id);
    return out;
  }

  // Grupos que están enteros en la selección (para el recuadro punteado).
  function selectedGroupRects(byId) {
    if (S.sel.size < 2) return [];
    const by = new Map();
    for (const it of S.items) {
      if (!it.group) continue;
      if (!by.has(it.group)) by.set(it.group, []);
      by.get(it.group).push(it);
    }
    const rects = [];
    for (const members of by.values()) {
      if (members.length > 1 && members.every(it => S.sel.has(it.id))) {
        rects.push(unionRects(members.map(it => itemBounds(it, byId))));
      }
    }
    return rects;
  }

  // La selección es exactamente un grupo (para ofrecer «Desagrupar»).
  function selectionIsGroup() {
    const sel = selectedItems();
    return sel.length > 1 && !!sel[0].group && sel.every(it => it.group === sel[0].group)
      && S.items.filter(it => it.group === sel[0].group).length === sel.length;
  }

  function groupSelection() {
    if (S.editing) finishEditing();
    if (S.sel.size < 2) { toast('Elegí dos o más elementos con Shift + clic para agruparlos'); return; }
    const g = uid();
    for (const it of selectedItems()) it.group = g;
    commit();
    toast('Agrupados: ahora se seleccionan y se mueven juntos');
  }

  function ungroupSelection() {
    if (S.editing) finishEditing();
    const sel = selectedItems().filter(it => it.group);
    if (!sel.length) return;
    for (const it of sel) delete it.group;
    commit();
    toast('Grupo separado');
  }

  const toggleGroup = () => (selectionIsGroup() ? ungroupSelection() : groupSelection());

  /* Borde de una figura bajo el cursor: desde ahí se puede sacar una flecha (de cualquier
   * punto, no solo de los puntos azules). Gana la figura de más arriba: si el cursor cae
   * adentro de una figura que tapa a otra, no hay borde. */
  const EDGE_PX = 7;
  function edgeAt(w) {
    if (S.tool !== 'select' || S.editing) return null;
    const tol = EDGE_PX / S.zoom;
    for (let i = S.items.length - 1; i >= 0; i--) {
      const it = S.items[i];
      if (!isBox(it)) continue;
      if (!rectsIntersect(padRect(it, tol), { x: w.x, y: w.y, w: 0, h: 0 })) continue;
      const q = borderPoint(it, w);
      // En elementos chicos en pantalla el borde ocuparía casi todo: ahí se usan los puntos azules.
      if (Math.hypot(q.x - w.x, q.y - w.y) <= tol && Math.min(it.w, it.h) * S.zoom > 40) {
        const a = anchorFor(it, q, S.zoom) || [(q.x - it.x) / it.w, (q.y - it.y) / it.h];
        return { it, anchor: a, pt: anchorPoint(it, a) };
      }
      if (containsPoint(it, w)) return null;
    }
    return null;
  }

  // Enganche al soltar una flecha sobre una figura, y la marca que lo muestra mientras se arrastra.
  function dropTarget(w, excludeId) {
    const tg = shapeNear(w, excludeId);
    if (!tg) return { tg: null, anchor: null };
    return { tg, anchor: anchorFor(tg, w, S.zoom) };
  }
  function markDrop(w, excludeId) {
    const { tg, anchor } = dropTarget(w, excludeId);
    targetId = tg ? tg.id : null;
    anchorMark = tg && anchor ? anchorPoint(tg, anchor) : null;
  }

  function dotAt(p) {
    const it = dotsId ? find(dotsId) : null;
    if (!it || S.editing || S.tool !== 'select') return -1;
    const lim = DOT_RADIUS_PX + 5;
    return connectionDots(it, S.zoom).findIndex(d => {
      const s = toScreen(d.x, d.y);
      return Math.hypot(s.x - p.x, s.y - p.y) <= lim;
    });
  }

  function newConnector(src, w) {
    const c = {
      type: 'connector', id: uid(), src: src ? src.id : null, dst: null,
      src_pt: [w.x, w.y], dst_pt: [w.x, w.y],
      stroke: alpha(S.defaults.stroke) ? S.defaults.stroke : '#ff1a1a1a',
      stroke_width: Math.max(1, S.defaults.stroke_width), arrow: S.defaults.arrow, line: S.defaults.line,
      text: '', font_size: 14, text_color: '#ff1a1a1a', bold: false, font_family: 'sans',
    };
    layoutText(c);
    S.items.push(c);
    S.sel.clear();
    return c;
  }

  function handleAt(it, p) {
    const lim = HANDLE_PX / 2 + 4;
    for (const [name, x, y] of handlePoints(it)) {
      const s = toScreen(x, y);
      if (Math.hypot(s.x - p.x, s.y - p.y) <= lim) return name;
    }
    return null;
  }

  function endpointAt(c, p) {
    const { p1, p2 } = connectorEnds(c, indexMap());
    const lim = HANDLE_PX / 2 + 5;
    const s2 = toScreen(p2.x, p2.y), s1 = toScreen(p1.x, p1.y);
    if (Math.hypot(s2.x - p.x, s2.y - p.y) <= lim) return 'dst';
    if (Math.hypot(s1.x - p.x, s1.y - p.y) <= lim) return 'src';
    return null;
  }

  /* Waypoints de la flecha seleccionada: el círculo de un waypoint ya puesto ({index}) o el
   * puntito a mitad de un tramo ({insert}: posición donde se agregaría uno nuevo). */
  function waypointAt(c, p) {
    const lim = HANDLE_PX / 2 + 4;
    const near = q => { const sp = toScreen(q.x, q.y); return Math.hypot(sp.x - p.x, sp.y - p.y) <= lim; };
    const wps = waypoints(c);
    for (let i = 0; i < wps.length; i++) if (near(wps[i])) return { index: i };
    const legs = connectorGeom(c, indexMap()).legs;
    for (let i = 0; i < legs.length; i++) {
      const m = polylineMid(legs[i]);
      if (near(m)) return { insert: i, at: m };
    }
    return null;
  }

  const shiftPoints = (c, dx, dy) => { if (c.points) c.points = c.points.map(([x, y]) => [x + dx, y + dy]); };

  function straighten(c) {
    delete c.points;
    commit();
    invalidate();
  }

  /* ------------------------------------------------------------------ edición de texto */
  const canWrite = it => !!it && (it.type === 'shape' || it.type === 'connector');

  function startEditing(it, selectAll = false) {
    if (!canWrite(it)) return;
    if (S.editing) finishEditing();
    S.editing = it.id;
    S.sel = new Set([it.id]);
    editor.value = it.text;
    editor.style.display = 'block';
    positionEditor();
    editor.focus({ preventScroll: true });
    if (selectAll) editor.select();
    else editor.setSelectionRange(editor.value.length, editor.value.length);
    updateStyleBar();
    invalidate();
  }

  function positionEditor() {
    const it = find(S.editing);
    if (!it) return;
    const z = S.zoom;
    if (it.type === 'connector') {
      // Etiqueta de flecha: centrada en la mitad del recorrido y tan ancha como el texto.
      const r = labelRect(it, indexMap(), 40);
      const c = toScreen(r.cx, r.cy);
      const w = (r.w - 8) * z + 6;
      editor.style.font = fontString(it, z);
      editor.style.lineHeight = String(LINE_HEIGHT);
      editor.style.color = css(it.text_color);
      editor.style.textAlign = 'center';
      editor.style.width = `${w}px`;
      editor.style.left = `${c.x - w / 2}px`;
      editor.style.height = '0px';
      const h = Math.max(editor.scrollHeight, it.font_size * LINE_HEIGHT * z);
      editor.style.height = `${h}px`;
      editor.style.top = `${c.y - h / 2}px`;
      return;
    }
    const ta = textArea(it);
    const s = toScreen(ta.x, ta.y);
    editor.style.font = fontString(it, z);
    editor.style.lineHeight = String(LINE_HEIGHT);
    editor.style.color = css(it.text_color);
    editor.style.textAlign = textAlign(it);
    editor.style.left = `${s.x}px`;
    editor.style.width = `${Math.max(ta.w * z, 20)}px`;
    editor.style.height = '0px';
    const h = Math.max(editor.scrollHeight, it.font_size * LINE_HEIGHT * z);
    editor.style.height = `${h}px`;
    editor.style.top = `${it.kind === 'text' ? s.y : s.y + (ta.h * z - h) / 2}px`;
  }

  function finishEditing() {
    if (!S.editing) return;
    const it = find(S.editing);
    S.editing = null;
    editor.style.display = 'none';
    if (document.activeElement === editor) editor.blur();
    if (it) {
      it.text = editor.value;
      layoutText(it);
      if (it.type === 'connector' && !it.text.trim()) { it.text = ''; layoutText(it); }
      if (it.kind === 'text' && !it.text.trim()) {
        S.items = S.items.filter(x => x !== it);
        S.sel.delete(it.id);
      }
    }
    commit();
    updateStyleBar();
    invalidate();
  }

  editor.addEventListener('input', () => {
    const it = find(S.editing);
    if (!it) return;
    it.text = editor.value;
    layoutText(it);
    invalidate();
  });
  editor.addEventListener('keydown', e => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      finishEditing();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      toggleBold();
      return;
    }
    // En una lista con viñetas, Enter sigue la lista; Enter en una viñeta vacía la termina.
    if (e.key === 'Enter' && !e.shiftKey && editor.selectionStart === editor.selectionEnd) {
      const v = editor.value, pos = editor.selectionStart;
      const lineStart = v.lastIndexOf('\n', pos - 1) + 1;
      const line = v.slice(lineStart, pos);
      const bm = line.match(BULLET_RE);
      if (!bm) return;
      e.preventDefault();
      if (!line.slice(bm[0].length).trim() && !v.slice(pos).split('\n')[0].trim()) {
        setEditorText(v.slice(0, lineStart) + v.slice(pos), lineStart, lineStart);
      } else {
        const ins = '\n' + bm[0];
        setEditorText(v.slice(0, pos) + ins + v.slice(pos), pos + ins.length, pos + ins.length);
      }
    }
  });

  // Cambia el texto del editor sin perder el lugar del cursor (y actualiza la figura).
  function setEditorText(value, a, b) {
    editor.value = value;
    editor.setSelectionRange(a, b);
    editor.dispatchEvent(new Event('input'));
  }
  editor.addEventListener('blur', () => {
    if (!document.hasFocus()) return;   // la ventana perdió el foco: seguir editando al volver
    finishEditing();
  });

  /* ------------------------------------------------------------------ ratón / puntero */
  canvas.addEventListener('mousedown', e => e.preventDefault());
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', () => {
    sendCursor(null);
    if (!drag && (hoverId || dotsId)) { hoverId = null; dotsId = null; dotHover = -1; invalidate(); }
  });

  function onPointerDown(e) {
    hideMenus();
    const ae = document.activeElement;
    if (ae && ae !== editor && ae !== document.body) ae.blur();
    if (S.editing) finishEditing();
    const p = canvasPoint(e);
    const w = toWorld(p.x, p.y);
    lastPointer = p;
    if (e.button === 1 || (e.button === 0 && (spaceDown || S.tool === 'hand'))) {
      e.preventDefault();
      drag = { mode: 'pan', sx: p.x, sy: p.y, px: S.panX, py: S.panY };
      canvas.setPointerCapture(e.pointerId);
      updateCursor('grabbing');
      return;
    }
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const t = S.tool;

    if (SHAPE_TOOLS.includes(t)) {
      const it = makeShape(t, w.x, w.y, 1, 1, S.defaults);
      S.items.push(it);
      S.sel = new Set([it.id]);
      drag = { mode: 'create', item: it, start: w };
    } else if (t === 'text') {
      const [tw] = DEFAULT_SIZES.text;
      const it = makeShape('text', w.x, w.y, tw, 30, S.defaults);
      it.y = w.y - it.h / 2;
      S.items.push(it);
      S.sel = new Set([it.id]);
      drag = { mode: 'textcreate', item: it };
    } else if (t === 'connector') {
      const src = shapeNear(w);
      const c = newConnector(src, w);
      if (src) {
        const a = anchorFor(src, w, S.zoom);
        if (a) c.src_anchor = a;
      }
      drag = { mode: 'connector', item: c, startScreen: p };
    } else if (t === 'pen') {
      const pen = {
        type: 'pen', id: uid(), x: 0, y: 0, points: [w.x, w.y],
        stroke: alpha(S.defaults.stroke) ? S.defaults.stroke : '#ff1a1a1a',
        stroke_width: Math.max(1, S.defaults.stroke_width) + 1,
      };
      penExtent(pen);
      S.items.push(pen);
      S.sel.clear();
      drag = { mode: 'pen', item: pen };
    } else {
      selectPointerDown(e, p, w);
    }
    updateStyleBar();
    invalidate();
  }

  function selectPointerDown(e, p, w) {
    const dot = dotAt(p);
    if (dot >= 0) {
      const src = find(dotsId);
      const c = newConnector(src, w);
      dotHover = -1;
      drag = { mode: 'connector', item: c, startScreen: p };
      return;
    }
    const single = singleSelected();
    if (single && isBox(single)) {
      const h = handleAt(single, p);
      if (h) {
        drag = { mode: 'resize', item: single, handle: h, start: w, orig: { x: single.x, y: single.y, w: single.w, h: single.h } };
        return;
      }
    }
    if (single && single.type === 'connector') {
      const end = endpointAt(single, p);
      if (end) { drag = { mode: 'endpoint', item: single, end }; return; }
      const wp = waypointAt(single, p);
      if (wp) {
        const now = performance.now();
        const again = lastDown.id === single.id && now - lastDown.t < 450 && Math.hypot(p.x - lastDown.x, p.y - lastDown.y) < 6;
        lastDown = { t: now, x: p.x, y: p.y, id: single.id };
        if (again && wp.index !== undefined) {
          // Doble clic en un waypoint: se borra y la flecha vuelve a ir derecho por ahí.
          single.points.splice(wp.index, 1);
          if (!single.points.length) delete single.points;
          commit();
          return;
        }
        if (again) { drag = { mode: 'dbledit', item: single }; return; }   // doble clic en el medio: escribir
        drag = { mode: 'waypoint', item: single, start: p, ...wp };
        return;
      }
    }
    const edge = edgeAt(w);
    if (edge) {
      const c = newConnector(edge.it, edge.pt);
      c.src_anchor = edge.anchor;
      drag = { mode: 'connector', item: c, startScreen: p, fromEdge: edge.it.id };
      return;
    }
    const byId = indexMap();
    const hit = itemAt(w, byId);
    const now = performance.now();
    const dbl = hit && lastDown.id === hit.id && now - lastDown.t < 450 && Math.hypot(p.x - lastDown.x, p.y - lastDown.y) < 6;
    lastDown = { t: now, x: p.x, y: p.y, id: hit ? hit.id : null };
    if (dbl && canWrite(hit)) {
      drag = { mode: 'dbledit', item: hit };
      return;
    }
    if (hit) {
      const ids = groupMembers(hit);     // si es parte de un grupo, se toma el grupo entero
      if (e.shiftKey) {
        if (ids.every(id => S.sel.has(id))) { ids.forEach(id => S.sel.delete(id)); return; }
        ids.forEach(id => S.sel.add(id));
      } else if (!S.sel.has(hit.id)) {
        S.sel = new Set(ids);
      }
      const orig = new Map();
      for (const it of selectedItems()) {
        orig.set(it.id, it.type === 'connector'
          ? { sp: it.src_pt.slice(), dp: it.dst_pt.slice(), pts: it.points ? it.points.map(q => q.slice()) : null }
          : { x: it.x, y: it.y });
      }
      drag = { mode: 'move', start: w, orig };
    } else if (e.shiftKey) {
      // Shift + arrastrar sobre el fondo: seleccionar con un recuadro (se suma a lo ya elegido).
      drag = { mode: 'marquee', start: w, cur: w, base: new Set(S.sel) };
    } else {
      // Arrastrar el fondo mueve el lienzo; un clic sin mover deselecciona.
      drag = { mode: 'pan', sx: p.x, sy: p.y, px: S.panX, py: S.panY, clickClears: true };
      updateCursor('grabbing');
    }
  }

  function onPointerMove(e) {
    const p = canvasPoint(e);
    const w = toWorld(p.x, p.y);
    lastPointer = p;
    sendCursor(w);
    if (!drag) { updateHover(p, w); return; }
    const d = drag;
    switch (d.mode) {
      case 'pan':
        S.panX = d.px + p.x - d.sx;
        S.panY = d.py + p.y - d.sy;
        scheduleViewSave();
        break;
      case 'create': {
        let r = normRect(d.start, w);
        if (e.shiftKey) {
          const side = Math.max(r.w, r.h);
          r = normRect(d.start, { x: d.start.x + (w.x >= d.start.x ? side : -side), y: d.start.y + (w.y >= d.start.y ? side : -side) });
        }
        Object.assign(d.item, { x: r.x, y: r.y, w: Math.max(r.w, 1), h: Math.max(r.h, 1) });
        layoutText(d.item);
        break;
      }
      case 'connector': {
        d.item.dst = null;
        delete d.item.dst_anchor;
        d.item.dst_pt = [w.x, w.y];
        markDrop(w, d.item.src);
        break;
      }
      case 'pen': {
        const pts = d.item.points;
        const lx = pts[pts.length - 2], ly = pts[pts.length - 1];
        if (Math.hypot(w.x - lx, w.y - ly) >= 1.5 / S.zoom) {
          pts.push(w.x, w.y);
          penExtent(d.item);
        }
        break;
      }
      case 'move': {
        const dx = w.x - d.start.x, dy = w.y - d.start.y;
        for (const it of selectedItems()) {
          const o = d.orig.get(it.id);
          if (!o) continue;
          if (it.type === 'connector') {
            it.src_pt = [o.sp[0] + dx, o.sp[1] + dy];
            it.dst_pt = [o.dp[0] + dx, o.dp[1] + dy];
            if (o.pts) it.points = o.pts.map(([x, y]) => [x + dx, y + dy]);
          } else {
            it.x = o.x + dx;
            it.y = o.y + dy;
          }
        }
        updateCursor('move');
        syncTransient();
        break;
      }
      case 'resize':
        doResize(d, w, e.shiftKey);
        syncTransient();
        break;
      case 'waypoint': {
        const c = d.item;
        if (d.index === undefined) {
          // Puntito de un tramo: el waypoint nuevo se crea recién cuando el mouse se mueve.
          if (Math.hypot(p.x - d.start.x, p.y - d.start.y) < 3) break;
          c.points = (c.points || []).slice();
          c.points.splice(d.insert, 0, [w.x, w.y]);
          d.index = d.insert;
        }
        c.points[d.index] = [w.x, w.y];
        syncTransient();
        break;
      }
      case 'marquee': {
        d.cur = w;
        const r = normRect(d.start, w);
        const byId = indexMap();
        S.sel = new Set(d.base);
        for (const it of S.items) if (rectsIntersect(itemBounds(it, byId), r)) S.sel.add(it.id);
        S.sel = withGroups(S.sel);
        break;
      }
      case 'endpoint': {
        const c = d.item;
        if (d.end === 'src') { c.src = null; delete c.src_anchor; c.src_pt = [w.x, w.y]; }
        else { c.dst = null; delete c.dst_anchor; c.dst_pt = [w.x, w.y]; }
        markDrop(w, d.end === 'src' ? c.dst : c.src);
        break;
      }
    }
    invalidate();
  }

  function doResize(d, w, shift) {
    const it = d.item, o = d.orig, h = d.handle;
    const dx = w.x - d.start.x, dy = w.y - d.start.y;
    let left = o.x, top = o.y, right = o.x + o.w, bottom = o.y + o.h;
    if (h.includes('l')) left += dx;
    if (h.includes('r')) right += dx;
    if (h.includes('t')) top += dy;
    if (h.includes('b')) bottom += dy;
    if (right - left < MIN_SIZE) { if (h.includes('l')) left = right - MIN_SIZE; else right = left + MIN_SIZE; }
    if (bottom - top < MIN_SIZE) { if (h.includes('t')) top = bottom - MIN_SIZE; else bottom = top + MIN_SIZE; }
    const keep = (it.type === 'image') !== shift;
    if (keep && h.length === 2 && o.h > 0) {
      const nh = (right - left) / (o.w / o.h);
      if (h.includes('t')) top = bottom - nh; else bottom = top + nh;
    }
    Object.assign(it, { x: left, y: top, w: right - left, h: bottom - top });
    // Texto libre: las esquinas y los tiradores de arriba/abajo fijan la altura (como en las figuras);
    // los de los costados solo cambian el ancho y la altura sigue al texto.
    if (it.type === 'shape' && it.kind === 'text' && (h.includes('t') || h.includes('b'))) it.fixed_h = true;
    layoutText(it);
    if (h.includes('t')) it.y = bottom - it.h;   // si el texto no entra, crece hacia arriba
  }

  function onPointerUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    targetId = null;
    anchorMark = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const p = canvasPoint(e);
    const w = toWorld(p.x, p.y);
    switch (d.mode) {
      case 'pan':
        if (d.clickClears && Math.hypot(p.x - d.sx, p.y - d.sy) < 4 && S.sel.size) S.sel.clear();
        break;
      case 'create': {
        const it = d.item;
        if (Math.abs(w.x - d.start.x) < 8 || Math.abs(w.y - d.start.y) < 8) {
          const [dw, dh] = DEFAULT_SIZES[it.kind];
          Object.assign(it, { x: d.start.x - dw / 2, y: d.start.y - dh / 2, w: dw, h: dh });
          layoutText(it);
        }
        setTool('select');
        S.sel = new Set([it.id]);
        if (it.kind === 'sticky') startEditing(it);
        else commit();
        break;
      }
      case 'textcreate':
        setTool('select');
        startEditing(d.item);
        break;
      case 'dbledit':
        startEditing(d.item);
        break;
      case 'connector': {
        const c = d.item;
        const { tg, anchor } = dropTarget(w, c.src);
        if (tg) {
          c.dst = tg.id;
          if (anchor) c.dst_anchor = anchor;
        }
        if (!c.dst && Math.hypot(p.x - d.startScreen.x, p.y - d.startScreen.y) < 6) {
          S.items = S.items.filter(x => x !== c);
          // Un clic en el borde (sin arrastrar) selecciona la figura, como un clic adentro.
          const src = d.fromEdge && find(d.fromEdge);
          if (src) S.sel = new Set(groupMembers(src));
        } else {
          S.sel = new Set([c.id]);
          setTool('select');
        }
        commit();
        break;
      }
      case 'pen': {
        const pen = d.item;
        penExtent(pen);
        const ox = pen._ext.x, oy = pen._ext.y;
        pen.points = pen.points.map((v, i) => v - (i % 2 ? oy : ox));
        pen.x += ox;
        pen.y += oy;
        penExtent(pen);
        commit();
        break;
      }
      case 'endpoint': {
        const c = d.item;
        const { tg, anchor } = dropTarget(w, d.end === 'src' ? c.dst : c.src);
        if (tg) {
          c[d.end] = tg.id;
          if (anchor) c[`${d.end}_anchor`] = anchor;
        }
        commit();
        break;
      }
      default:
        commit();
    }
    updateStyleBar();
    updateCursor();
    updateHover(p, w);
    invalidate();
  }

  function updateHover(p, w) {
    let cursor = null, hid = null;
    const prevDots = dotsId, prevDot = dotHover, prevMark = anchorMark;
    anchorMark = null;
    if (S.tool === 'select' && !spaceDown) {
      const single = singleSelected();
      const h = single && isBox(single) ? handleAt(single, p) : null;
      dotHover = dotAt(p);
      if (dotHover >= 0) cursor = 'crosshair';
      else if (h) cursor = CURSORS[h];
      else if (single && single.type === 'connector' && endpointAt(single, p)) cursor = 'crosshair';
      else if (single && single.type === 'connector' && waypointAt(single, p)) cursor = 'move';
      else {
        const edge = edgeAt(w);
        if (edge) { cursor = 'crosshair'; anchorMark = edge.pt; }
      }
      if (dotHover < 0) {
        const it = itemAt(w);
        if (it && !cursor) { hid = it.id; cursor = S.sel.has(it.id) ? 'move' : 'pointer'; }
        const cur = dotsId ? find(dotsId) : null;
        if (it && isBox(it)) dotsId = it.id;
        else if (!(cur && rectsIntersect(padRect(cur, (DOT_OFFSET_PX + 16) / S.zoom), { x: w.x, y: w.y, w: 0, h: 0 }))) dotsId = null;
      }
    } else {
      dotsId = null;
      dotHover = -1;
    }
    if (prevDots !== dotsId || prevDot !== dotHover || prevMark !== anchorMark) invalidate();
    if (S.tool === 'connector') {
      markDrop(w, null);
      invalidate();
    }
    if (hid !== hoverId) { hoverId = hid; invalidate(); }
    updateCursor(cursor);
  }

  /* ------------------------------------------------------------------ zoom y paneo */
  function zoomAt(factor, sx, sy) {
    const nz = clamp(S.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const w = toWorld(sx, sy);
    S.zoom = nz;
    S.panX = sx - w.x * nz;
    S.panY = sy - w.y * nz;
    updateZoomLabel();
    scheduleViewSave();
    invalidate();
  }
  const zoomCenter = f => zoomAt(f, cw / 2, ch / 2);
  const setZoom = z => zoomAt(z / S.zoom, cw / 2, ch / 2);

  function fitContent() {
    const byId = indexMap();
    const b = unionRects(S.items.map(it => itemBounds(it, byId)));
    if (!b) {
      S.zoom = 1; S.panX = cw / 2; S.panY = ch / 2;
    } else {
      const z = clamp(Math.min((cw - 160) / Math.max(b.w, 1), (ch - 160) / Math.max(b.h, 1), 1.5), MIN_ZOOM, MAX_ZOOM);
      S.zoom = z;
      S.panX = cw / 2 - (b.x + b.w / 2) * z;
      S.panY = ch / 2 - (b.y + b.h / 2) * z;
    }
    updateZoomLabel();
    scheduleViewSave();
    invalidate();
  }

  function updateZoomLabel() {
    $('#zoom-label').textContent = `${Math.round(S.zoom * 100)}%`;
  }

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? ch : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    // La rueda (y el pellizco del trackpad) hacen zoom donde está el mouse;
    // el desplazamiento horizontal del trackpad sigue moviendo el lienzo.
    if (dy) {
      const p = canvasPoint(e);
      zoomAt(Math.pow(2, -clamp(dy, -100, 100) / (e.ctrlKey || e.metaKey ? 120 : 300)), p.x, p.y);
    }
    if (dx && !(e.ctrlKey || e.metaKey)) {
      S.panX -= dx;
      scheduleViewSave();
      invalidate();
    }
  }, { passive: false });

  /* ------------------------------------------------------------------ operaciones */
  function deleteItems(ids) {
    const doomed = new Set(ids);
    for (const it of S.items) {
      if (it.type === 'connector' && (doomed.has(it.src) || doomed.has(it.dst))) doomed.add(it.id);
    }
    S.items = S.items.filter(it => !doomed.has(it.id));
    S.sel.clear();
    commit();
    updateStyleBar();
  }
  const deleteSelected = () => { if (S.sel.size) deleteItems([...S.sel]); };

  function selectAll() {
    S.sel = new Set(S.items.map(it => it.id));
    updateStyleBar();
    invalidate();
  }

  function bringToFront() {
    const sel = selectedItems();
    if (!sel.length) return;
    S.items = S.items.filter(it => !S.sel.has(it.id)).concat(sel);
    commit();
  }

  function sendToBack() {
    const sel = selectedItems();
    if (!sel.length) return;
    S.items = sel.concat(S.items.filter(it => !S.sel.has(it.id)));
    commit();
  }

  function translateItems(items, dx, dy) {
    for (const it of items) {
      if (it.type === 'connector') {
        it.src_pt = [it.src_pt[0] + dx, it.src_pt[1] + dy];
        it.dst_pt = [it.dst_pt[0] + dx, it.dst_pt[1] + dy];
        shiftPoints(it, dx, dy);
      } else {
        it.x += dx;
        it.y += dy;
      }
    }
  }

  function applyStyle(kw) {
    const sel = selectedItems();
    if (!sel.length) {
      Object.assign(S.defaults, kw);     // sin selección: estilo de los próximos elementos
      updateStyleBar();
      return;
    }
    for (const it of sel) setStyle(it, kw);
    // El último color elegido para una nota es el de las notas nuevas.
    if ('fill' in kw && alpha(kw.fill) && sel.every(it => it.kind === 'sticky')) S.defaults.sticky_fill = kw.fill;
    if (S.editing) positionEditor();
    commit();
    updateStyleBar();
    invalidate();
  }

  /* ------------------------------------------------------------------ portapapeles */
  function selectionData() {
    const byId = indexMap();
    const items = [], assets = {};
    S.items.forEach((it, i) => {
      if (!S.sel.has(it.id)) return;
      items.push(toDict(it, i, byId));
      if (it.type === 'image' && S.assets[it.image]) assets[it.image] = S.assets[it.image];
    });
    return { version: 1, app: 'whiteboard', items, assets };
  }

  function pasteData(data, offset) {
    Object.assign(S.assets, data.assets || {});
    const dicts = (data.items || []).slice().sort((a, b) => (a.z || 0) - (b.z || 0));
    const idmap = {}, created = [], groups = {};
    const regroup = it => { if (it.group) it.group = groups[it.group] || (groups[it.group] = uid()); };
    for (const d of dicts) {
      if (d.type === 'connector') continue;
      const it = fromDict(d);
      if (!it) continue;
      regroup(it);
      idmap[d.id] = it.id = uid();
      it.x += offset; it.y += offset;
      created.push(it);
    }
    for (const d of dicts) {
      if (d.type !== 'connector') continue;
      const c = fromDict(d);
      regroup(c);
      c.id = uid();
      c.src = idmap[d.src] || null;
      c.dst = idmap[d.dst] || null;
      c.src_pt = [c.src_pt[0] + offset, c.src_pt[1] + offset];
      c.dst_pt = [c.dst_pt[0] + offset, c.dst_pt[1] + offset];
      shiftPoints(c, offset, offset);
      created.push(c);
    }
    if (!created.length) return;
    S.items.push(...created);
    // Si lo pegado quedó fuera de la vista, traerlo al centro.
    const byId = indexMap();
    const b = unionRects(created.map(it => itemBounds(it, byId)));
    if (b && !rectsIntersect(b, viewRect())) {
      const c = viewCenter();
      translateItems(created, c.x - (b.x + b.w / 2), c.y - (b.y + b.h / 2));
    }
    S.sel = new Set(created.map(it => it.id));
    setTool('select');
    commit();
    updateStyleBar();
  }

  function copySelection(clipboardData) {
    if (!S.sel.size) return false;
    clip = selectionData();
    pasteCount = 0;
    const texts = selectedItems().filter(it => it.type === 'shape' && it.text).map(it => it.text);
    clipText = texts.join('\n');
    if (clipboardData) {
      clipboardData.setData('text/plain', clipText);
      clipboardData.setData('application/x-whiteboard', JSON.stringify(clip));
    }
    return true;
  }

  function pasteInternal() {
    if (!clip) return;
    pasteCount++;
    pasteData(clip, 24 * pasteCount);
  }

  function duplicate() {
    if (!S.sel.size) return;
    pasteData(selectionData(), 24);
  }

  function isTypingTarget(t) {
    return t === editor || (t && t.matches && t.matches('input, textarea, select'));
  }

  /* Ctrl+C / Ctrl+X / Ctrl+V se resuelven en el keydown (portapapeles interno) y los eventos
   * nativos copy/paste agregan el portapapeles del sistema cuando el navegador los dispara. */
  let justCopied = false, pendingPaste = null;

  function writeClip(cd) {
    if (!clip || !cd) return false;
    cd.setData('text/plain', clipText || '');
    cd.setData('application/x-whiteboard', JSON.stringify(clip));
    return true;
  }

  function keyCopy(cut) {
    if (!copySelection(null)) return;
    justCopied = true;
    setTimeout(() => { justCopied = false; }, 150);
    if (cut) deleteSelected();
  }

  function keyPaste() {
    clearTimeout(pendingPaste);
    pendingPaste = setTimeout(() => { pendingPaste = null; pasteInternal(); }, 120);
  }

  document.addEventListener('copy', e => {
    if (!S.active || isTypingTarget(e.target) || S.editing) return;
    if (justCopied ? writeClip(e.clipboardData) : copySelection(e.clipboardData)) e.preventDefault();
  });
  document.addEventListener('cut', e => {
    if (!S.active || isTypingTarget(e.target) || S.editing) return;
    if (justCopied) { if (writeClip(e.clipboardData)) e.preventDefault(); return; }
    if (copySelection(e.clipboardData)) { e.preventDefault(); deleteSelected(); }
  });
  document.addEventListener('paste', async e => {
    if (!S.active || isTypingTarget(e.target) || S.editing) return;
    clearTimeout(pendingPaste);
    pendingPaste = null;
    const cd = e.clipboardData;
    e.preventDefault();
    const files = [...cd.files].filter(f => f.type.startsWith('image/'));
    if (files.length) {
      const c = pastePoint();
      files.forEach((f, i) => addImageFile(f, { x: c.x + 30 * i, y: c.y + 30 * i }));
      return;
    }
    const custom = cd.getData('application/x-whiteboard');
    const text = cd.getData('text/plain');
    if (custom) {
      try {
        const data = JSON.parse(custom);
        if (clip && JSON.stringify(clip) === custom) { pasteInternal(); return; }
        pasteData(data, 0);
        return;
      } catch (err) { /* sigue */ }
    }
    if (clip && text === clipText) { pasteInternal(); return; }
    if (text && text.trim()) {
      const c = pastePoint();
      const it = makeShape('text', c.x, c.y, 320, 30, S.defaults);
      it.text = text;
      layoutText(it);
      it.y = c.y - it.h / 2;
      S.items.push(it);
      S.sel = new Set([it.id]);
      commit();
      updateStyleBar();
    }
  });

  function pastePoint() {
    if (lastPointer && lastPointer.x >= 0 && lastPointer.y >= 0 && lastPointer.x <= cw && lastPointer.y <= ch) {
      return toWorld(lastPointer.x, lastPointer.y);
    }
    return viewCenter();
  }

  /* ------------------------------------------------------------------ imágenes */
  function addImageBase64(b64, c) {
    const key = hashString(b64);
    S.assets[key] = b64;
    const img = getImage(key);
    const place = () => {
      const nw = img.naturalWidth || 300, nh = img.naturalHeight || 200;
      const s = Math.min(1, 600 / Math.max(nw, nh));
      const it = { type: 'image', id: uid(), image: key, x: c.x - nw * s / 2, y: c.y - nh * s / 2, w: nw * s, h: nh * s };
      S.items.push(it);
      S.sel = new Set([it.id]);
      setTool('select');
      commit();
      updateStyleBar();
    };
    if (img.complete && img.naturalWidth) place();
    else {
      img.addEventListener('load', place, { once: true });
      img.addEventListener('error', () => toast('No se pudo abrir la imagen'), { once: true });
    }
  }

  function addImageFile(file, c) {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      addImageBase64(url.slice(url.indexOf(',') + 1), c);
    };
    reader.readAsDataURL(file);
  }

  $('#image-input').addEventListener('change', e => {
    const c = viewCenter();
    [...e.target.files].forEach((f, i) => addImageFile(f, { x: c.x + 30 * i, y: c.y + 30 * i }));
    e.target.value = '';
  });

  window.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('drop', e => {
    if (!S.active) { e.preventDefault(); return; }
    e.preventDefault();
    const iconId = e.dataTransfer.getData('application/x-wb-icon');
    if (iconId) {
      const p = canvasPoint(e);
      insertIcon(iconId, toWorld(p.x, p.y));
      return;
    }
    const files = [...e.dataTransfer.files];
    const board = files.find(f => /\.(wboard|json)$/i.test(f.name));
    if (board) { openFromFile(board); return; }
    const p = canvasPoint(e);
    const w = toWorld(p.x, p.y);
    files.filter(f => f.type.startsWith('image/'))
      .forEach((f, i) => addImageFile(f, { x: w.x + 30 * i, y: w.y + 30 * i }));
  });

  /* ------------------------------------------------------------------ íconos */
  function iconSvg(def, color) {
    return `<svg viewBox="0 0 24 24" style="stroke:${css(color)}"><path d="${def.d}"/></svg>`;
  }

  function buildIconPanel(filter = '') {
    const q = filter.trim().toLowerCase();
    const list = $('#icon-list');
    list.innerHTML = '';
    let count = 0;
    for (const cat of ICON_LIBRARY) {
      const icons = cat.icons.filter(ic => !q || `${ic.label} ${ic.id} ${cat.name}`.toLowerCase().includes(q));
      if (!icons.length) continue;
      const h = document.createElement('div');
      h.className = 'ip-cat';
      h.innerHTML = `<i style="background:${css(cat.color)}"></i>`;
      h.append(cat.name);
      const grid = document.createElement('div');
      grid.className = 'ip-grid';
      for (const ic of icons) {
        const b = document.createElement('button');
        b.className = 'ip-item';
        b.draggable = true;
        b.title = `${ic.label} — clic o arrastrar`;
        b.innerHTML = iconSvg(ic, cat.color) + '<span></span>';
        b.lastChild.textContent = ic.label;
        b.addEventListener('click', () => insertIcon(ic.id, viewCenter()));
        b.addEventListener('dragstart', e => {
          e.dataTransfer.setData('application/x-wb-icon', ic.id);
          e.dataTransfer.effectAllowed = 'copy';
        });
        grid.appendChild(b);
        count++;
      }
      list.append(h, grid);
    }
    if (!count) list.innerHTML = '<div class="ip-empty">No hay íconos que coincidan</div>';
  }

  function toggleIconPanel(force) {
    const panel = $('#icon-panel');
    const open = force !== undefined ? force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    $('#icons-btn').classList.toggle('active', open);
    if (open && !$('#icon-list').childElementCount) buildIconPanel();
  }

  function insertIcon(iconId, c) {
    if (S.editing) finishEditing();
    const it = makeIcon(iconId, c.x, c.y, S.defaults);
    S.items.push(it);
    S.sel = new Set([it.id]);
    setTool('select');
    commit();
    updateStyleBar();
  }

  $('#icon-search').addEventListener('input', e => buildIconPanel(e.target.value));
  $('#icon-search').addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.target.value = ''; buildIconPanel(); e.target.blur(); }
  });

  /* ------------------------------------------------------------------ archivos */
  function safeName() {
    return (S.title || 'tablero').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'tablero';
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function saveFile(saveAs) {
    finishEditing();
    const text = JSON.stringify(boardData(false), null, 1);
    if (window.showSaveFilePicker) {
      try {
        if (!fileHandle || saveAs) {
          fileHandle = await window.showSaveFilePicker({
            suggestedName: `${safeName()}.wboard`,
            types: [{ description: 'Tablero WhiteBoard', accept: { 'application/json': ['.wboard'] } }],
          });
        }
        const wr = await fileHandle.createWritable();
        await wr.write(text);
        await wr.close();
        toast(`Guardado en ${fileHandle.name}`);
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.warn(err);
      }
    }
    download(new Blob([text], { type: 'application/json' }), `${safeName()}.wboard`);
    toast('Tablero descargado');
  }

  function confirmReplace() {
    return !S.items.length || confirm('El tablero actual se va a reemplazar. Si querés conservarlo, guardalo antes como archivo. ¿Continuar?');
  }

  async function openFile() {
    if (!confirmReplace()) return;
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({
          types: [{ description: 'Tablero WhiteBoard', accept: { 'application/json': ['.wboard', '.json'] } }],
        });
        const file = await h.getFile();
        if (await openFromFile(file, true)) fileHandle = h;
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }
    $('#file-input').click();
  }

  async function openFromFile(file, confirmed = false) {
    if (!confirmed && !confirmReplace()) return false;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.items)) throw new Error('formato no reconocido');
      if (!data.title) data.title = file.name.replace(/\.(wboard|json)$/i, '');
      fileHandle = null;
      loadBoard(data, false);
      syncLocal();
      autosave();
      toast(`Abierto: ${file.name}`);
      return true;
    } catch (err) {
      toast(`No se pudo abrir el archivo (${err.message})`);
      return false;
    }
  }

  $('#file-input').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) openFromFile(f, true);
    e.target.value = '';
  });

  function newBoard() {
    if (hooks.newBoard) { hooks.newBoard(); return; }
    if (!confirmReplace()) return;
    fileHandle = null;
    loadBoard({ title: 'Sin título', items: [] }, false);
    autosave();
  }

  function exportPNG() {
    finishEditing();
    const byId = indexMap();
    const b0 = unionRects(S.items.map(it => itemBounds(it, byId)));
    if (!b0) { toast('El tablero está vacío'); return; }
    const b = padRect(b0, 40);
    const scale = Math.min(2, 12000 / Math.max(b.w, b.h));
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(b.w * scale));
    off.height = Math.max(1, Math.round(b.h * scale));
    const c = off.getContext('2d');
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, off.width, off.height);
    c.setTransform(scale, 0, 0, scale, -b.x * scale, -b.y * scale);
    const rs = { scale, zoom: 1, editingId: null, getImage, bg: '#ffffff' };
    for (const it of S.items) drawItem(c, it, rs, byId, false);
    off.toBlob(blob => {
      if (blob) { download(blob, `${safeName()}.png`); toast('Imagen exportada'); }
      else toast('No se pudo exportar la imagen');
    }, 'image/png');
  }

  /* ------------------------------------------------------------------ barra de estilo */
  function setSwatch(btn, color) {
    btn.style.setProperty('--c', css(color));
    btn.classList.toggle('none', alpha(color) === 0);
    btn.dataset.value = color;
  }

  function updateStyleBar() {
    const sel = selectedItems();
    const d = S.defaults;
    let fill = d.fill, stroke = d.stroke, width = d.stroke_width, tc = d.text_color;
    let size = d.font_size, bold = d.bold, arrow = d.arrow;
    const shape = sel.find(it => it.type === 'shape');
    const line = sel.find(it => it.type === 'connector' || it.type === 'pen');
    const conn = sel.find(it => it.type === 'connector');
    if (shape) {
      ({ fill, stroke, text_color: tc, font_size: size, bold } = shape);
      width = shape.stroke_width;
    } else if (line) {
      stroke = line.stroke;
      width = line.stroke_width;
    }
    let lineStyle = d.line;
    if (conn) { arrow = conn.arrow; lineStyle = conn.line; }
    if (conn && conn.id === S.editing) ({ text_color: tc, font_size: size, bold } = conn);
    // Mostrar sólo los controles que aplican a lo seleccionado.
    const none = !sel.length;
    const has = t => sel.some(it => it.type === t);
    const show = (cls, on) => document.querySelectorAll(cls).forEach(el => el.classList.toggle('hidden', !on));
    show('.g-fill', none || has('shape'));
    show('.g-stroke', none || has('shape') || has('connector') || has('pen'));
    show('.g-text', none || has('shape'));
    show('.g-line', none || has('connector'));
    const onlyIcons = !none && sel.every(it => it.type === 'shape' && it.kind === 'icon');
    $('#stroke-lbl').textContent = onlyIcons ? 'Ícono' : !none && !has('shape') ? 'Línea' : 'Borde';
    document.querySelectorAll('[data-line]').forEach(b => b.classList.toggle('active', b.dataset.line === (lineStyle || 'straight')));
    document.querySelectorAll('[data-arrow]').forEach(b => b.classList.toggle('active', b.dataset.arrow === arrow));
    document.querySelectorAll('[data-dash]').forEach(b => b.classList.toggle('active', !!(conn && conn.dash)));
    $('#pop-width').textContent = Math.round(width);
    document.querySelectorAll('.swatch[data-color=fill]').forEach(b => setSwatch(b, fill));
    document.querySelectorAll('.swatch[data-color=stroke]').forEach(b => setSwatch(b, stroke));
    document.querySelectorAll('.swatch[data-color=text_color]').forEach(b => setSwatch(b, tc));
    if (document.activeElement !== $('#width')) $('#width').value = Math.round(width);
    if (document.activeElement !== $('#fontsize')) $('#fontsize').value = Math.round(size);
    $('#bold').classList.toggle('active', !!bold);
    $('#arrow').value = arrow;
    const ts = currentTextStyle();
    $('#tp-font-label').textContent = fontDef(ts.font_family).label;
    $('#tp-font-label').style.fontFamily = fontDef(ts.font_family).css;
    $('#tp-size-label').textContent = Math.round(ts.font_size);
    $('#tp-bold').classList.toggle('active', !!bold);
    $('#tp-align-path').setAttribute('d', ALIGN_ICONS[ts.align]);
    $('#tp-align').title = `Alineación: ${ALIGN_LABELS[ts.align].toLowerCase()}`;
    const textNow = S.editing ? editor.value : shape ? shape.text : '';
    const paras = textNow.split('\n').filter(p => p.trim());
    $('#tp-list').classList.toggle('active', !!paras.length && paras.every(p => BULLET_RE.test(p)));
  }

  function openPalette(btn) {
    const pal = $('#palette');
    if (!pal.classList.contains('hidden') && pal.dataset.prop === btn.dataset.color) { hideMenus(); return; }
    hideMenus();
    const prop = btn.dataset.color;
    const current = btn.dataset.value;
    pal.dataset.prop = prop;
    pal.innerHTML = '';
    const sel = selectedItems();
    const stickies = prop === 'fill' && (sel.length ? sel.every(it => it.kind === 'sticky') : S.tool === 'sticky');
    for (const c of stickies ? STICKY_PALETTE : PALETTE) {
      const b = document.createElement('button');
      b.className = 'sw' + (alpha(c) === 0 ? ' none' : '') + (c === current ? ' current' : '');
      b.style.setProperty('--c', css(c));
      b.title = alpha(c) === 0 ? 'Sin color' : argbToRgb(c);
      b.addEventListener('click', () => { applyStyle({ [prop]: c }); hideMenus(); });
      pal.appendChild(b);
    }
    const lab = document.createElement('label');
    lab.className = 'custom';
    lab.textContent = 'Otro color';
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = argbToRgb(current && alpha(current) ? current : '#ff4262ff');
    inp.addEventListener('change', () => { applyStyle({ [prop]: rgbToArgb(inp.value) }); hideMenus(); });
    lab.appendChild(inp);
    pal.appendChild(lab);
    const r = btn.getBoundingClientRect();
    pal.classList.remove('hidden');
    pal.style.left = `${clamp(r.left, 8, window.innerWidth - pal.offsetWidth - 8)}px`;
    const below = r.bottom + 8;
    pal.style.top = `${below + pal.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - pal.offsetHeight - 8) : below}px`;
  }

  document.querySelectorAll('.swatch').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); openPalette(b); }));
  $('#width').addEventListener('input', e => { if (e.target.value !== '') applyStyle({ stroke_width: +e.target.value }); });
  $('#fontsize').addEventListener('input', e => { if (+e.target.value >= 6) applyStyle({ font_size: +e.target.value }); });
  function toggleBold() { applyStyle({ bold: !$('#bold').classList.contains('active') }); }
  $('#bold').addEventListener('click', toggleBold);
  $('#arrow').addEventListener('change', e => { applyStyle({ arrow: e.target.value }); e.target.blur(); });
  document.querySelectorAll('[data-line]').forEach(b => b.addEventListener('click', () => applyStyle({ line: b.dataset.line })));
  document.querySelectorAll('[data-arrow]').forEach(b => b.addEventListener('click', () => applyStyle({ arrow: b.dataset.arrow })));
  $('#arrow-text').addEventListener('click', () => {
    const c = singleSelected();
    if (c && c.type === 'connector') startEditing(c, true);
  });
  document.querySelectorAll('[data-dash]').forEach(b => b.addEventListener('click', () => {
    const c = selectedItems().find(it => it.type === 'connector');
    applyStyle({ dash: !(c && c.dash) });
  }));
  const WIDTHS = [1, 2, 3, 4, 6, 8, 10, 12, 16, 20];
  document.querySelectorAll('[data-width]').forEach(b => b.addEventListener('click', () => {
    const c = selectedItems().find(it => it.type === 'connector') || selectedItems()[0];
    const cur = c ? c.stroke_width : S.defaults.stroke_width;
    const next = +b.dataset.width > 0 ? WIDTHS.find(v => v > cur) || 30 : [...WIDTHS].reverse().find(v => v < cur) || 1;
    applyStyle({ stroke_width: next });
  }));
  [$('#width'), $('#fontsize')].forEach(inp => inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === 'Escape') inp.blur();
  }));

  $('#title').addEventListener('input', e => {
    let val = e.target.value;
    if (val.length > 80) {
      val = val.slice(0, 80);
      e.target.value = val;
    }
    S.title = val.trim() || 'Sin título';
    document.title = `${S.title} — WhiteBoard`;
    scheduleAutosave();
    syncLocal();
  });
  $('#title').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); });

  /* ------------------------------------------------------------------ menús */
  function hideMenus() {
    ['#file-menu', '#palette', '#ctxmenu', '#tp-menu'].forEach(s => $(s).classList.add('hidden'));
  }

  $('#menu-btn').addEventListener('click', e => {
    e.stopPropagation();
    const open = $('#file-menu').classList.contains('hidden');
    hideMenus();
    if (open) $('#file-menu').classList.remove('hidden');
  });

  function showContextMenu(x, y, entries) {
    const m = $('#ctxmenu');
    m.innerHTML = '';
    for (const en of entries) {
      if (en === '-') { m.appendChild(document.createElement('hr')); continue; }
      const [label, kbd, fn] = en;
      const b = document.createElement('button');
      b.innerHTML = `<span></span>${kbd ? `<kbd>${kbd}</kbd>` : ''}`;
      b.firstChild.textContent = label;
      b.addEventListener('click', () => { hideMenus(); fn(); });
      m.appendChild(b);
    }
    m.classList.remove('hidden');
    m.style.left = `${Math.min(x, window.innerWidth - m.offsetWidth - 8)}px`;
    m.style.top = `${Math.min(y, window.innerHeight - m.offsetHeight - 8)}px`;
  }

  canvas.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (S.editing) finishEditing();
    hideMenus();
    const p = canvasPoint(e);
    const w = toWorld(p.x, p.y);
    lastPointer = p;
    const hit = itemAt(w);
    if (hit) {
      if (!S.sel.has(hit.id)) S.sel = new Set(groupMembers(hit));
      updateStyleBar();
      invalidate();
      const entries = [];
      if (hit.type === 'shape') entries.push(['Editar texto', 'Enter', () => startEditing(hit, true)], '-');
      if (hit.type === 'connector') {
        entries.push([hasLabel(hit) ? 'Editar texto de la flecha' : 'Agregar texto a la flecha', 'Doble clic', () => startEditing(hit, true)]);
        if (waypoints(hit).length) entries.push(['Quitar los puntos de quiebre', '', () => straighten(hit)]);
        entries.push('-');
      }
      entries.push(
        ['Copiar', 'Ctrl+C', () => copySelection(null)],
        ['Cortar', 'Ctrl+X', () => { if (copySelection(null)) deleteSelected(); }],
        ['Duplicar', 'Ctrl+D', duplicate], '-',
        ...(selectionIsGroup() ? [['Desagrupar', 'Ctrl+Shift+G', ungroupSelection]]
          : S.sel.size > 1 ? [['Agrupar', 'Ctrl+G', groupSelection]] : []),
        ['Traer al frente', 'Ctrl+]', bringToFront],
        ['Enviar al fondo', 'Ctrl+[', sendToBack], '-',
        ['Eliminar', 'Supr', deleteSelected],
      );
      showContextMenu(e.clientX, e.clientY, entries);
    } else {
      const entries = [];
      if (clip) entries.push(['Pegar', 'Ctrl+V', pasteInternal]);
      entries.push(
        ['Nota adhesiva aquí', 'N', () => {
          const [sw, sh] = DEFAULT_SIZES.sticky;
          const it = makeShape('sticky', w.x - sw / 2, w.y - sh / 2, sw, sh, S.defaults);
          S.items.push(it);
          startEditing(it);
        }],
        ['Texto aquí', 'T', () => {
          const it = makeShape('text', w.x, w.y, DEFAULT_SIZES.text[0], 30, S.defaults);
          it.y = w.y - it.h / 2;
          S.items.push(it);
          startEditing(it);
        }],
        ['Insertar imagen…', '', () => $('#image-input').click()], '-',
        ['Seleccionar todo', 'Ctrl+A', selectAll],
        ['Ajustar al contenido', 'Ctrl+1', fitContent],
      );
      showContextMenu(e.clientX, e.clientY, entries);
    }
  });

  const COMMANDS = {
    new: newBoard, open: openFile, save: () => saveFile(false), saveas: () => saveFile(true),
    export: exportPNG, image: () => $('#image-input').click(), help: () => $('#help').showModal(),
    undo, redo, front: bringToFront, back: sendToBack, duplicate, delete: deleteSelected,
    icons: () => toggleIconPanel(),
    zoomin: () => zoomCenter(1.25), zoomout: () => zoomCenter(0.8), zoom100: () => setZoom(1), fit: fitContent,
  };

  document.addEventListener('click', e => {
    const cmd = e.target.closest('[data-cmd]');
    if (cmd) { hideMenus(); COMMANDS[cmd.dataset.cmd](); return; }
    const tool = e.target.closest('[data-tool]');
    if (tool) { hideMenus(); setTool(tool.dataset.tool); return; }
    if (!e.target.closest('.menu, .popover')) hideMenus();
  });
  // Los botones no toman el foco: así el texto en edición y los atajos siguen funcionando.
  document.addEventListener('mousedown', e => {
    if (e.target.closest('button') && !e.target.closest('dialog, [draggable=true]')) e.preventDefault();
  });

  /* ------------------------------------------------------------------ teclado */
  window.addEventListener('keydown', e => {
    if (!S.active || isTypingTarget(e.target) || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod) {
      const actions = {
        z: () => (e.shiftKey ? redo() : undo()), y: redo, d: duplicate, a: selectAll,
        g: () => (e.shiftKey ? ungroupSelection() : groupSelection()),
        b: () => { if (selectedItems().some(it => it.type === 'shape')) toggleBold(); },
        s: () => saveFile(e.shiftKey), o: openFile, e: exportPNG,
        '=': () => zoomCenter(1.25), '+': () => zoomCenter(1.25), '-': () => zoomCenter(0.8),
        '0': () => setZoom(1), '1': fitContent, ']': bringToFront, '[': sendToBack,
      };
      if (actions[k]) { e.preventDefault(); actions[k](); }
      // Sin preventDefault: así el navegador también dispara los eventos nativos.
      else if (k === 'c') keyCopy(false);
      else if (k === 'x') keyCopy(true);
      else if (k === 'v') keyPaste();
      return;
    }
    if (e.altKey) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!spaceDown) { spaceDown = true; updateCursor(); }
      return;
    }
    if (TOOL_KEYS[k] && !e.shiftKey) { e.preventDefault(); setTool(TOOL_KEYS[k]); return; }
    if (k === 'i' && !e.shiftKey) { e.preventDefault(); toggleIconPanel(); return; }
    if (e.key === '?') { e.preventDefault(); $('#help').showModal(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
    if (e.key === 'Enter' || e.key === 'F2') {
      const it = singleSelected();
      if (canWrite(it)) { e.preventDefault(); startEditing(it, true); }
      return;
    }
    if (e.key === 'Escape') {
      hideMenus();
      if (drag) return;
      S.sel.clear();
      setTool('select');
      updateStyleBar();
      return;
    }
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (arrows[k] && S.sel.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      translateItems(selectedItems(), arrows[k][0] * step, arrows[k][1] * step);
      commit();
    }
  });

  window.addEventListener('keyup', e => {
    if (e.key === ' ' && spaceDown) { spaceDown = false; updateCursor(); }
  });
  window.addEventListener('blur', () => { spaceDown = false; updateCursor(); });

  /* ------------------------------------------------------------------ inicio */
  window.addEventListener('resize', resizeCanvas);
  // Al terminar de bajar una tipografía cambian las medidas del texto: se vuelve a acomodar.
  window.addEventListener('wb-fonts', () => {
    for (const it of S.items) layoutText(it);
    if (S.editing) positionEditor();
    invalidate();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) autosave(); });
  window.addEventListener('pagehide', () => { if (saveTimer) autosave(); });
  window.addEventListener('beforeunload', e => {
    if (!hasUnsavedChanges()) return;
    if (saveTimer) autosave();
    e.preventDefault();
    e.returnValue = '';
  });

  async function init() {
    resizeCanvas();
    S.panX = cw / 2;
    S.panY = ch / 2;
    resetHistory();
    setTool('select');
    updateStyleBar();
    updateZoomLabel();
    invalidate();
  }

  // Acceso para pruebas y depuración desde la consola.
  // También es la interfaz que usa la sesión (js/shell.js) para abrir tableros y sincronizarlos.
  window.WB = {
    S, commit, undo, redo, setTool, boardData, loadBoard, exportPNG, toWorld, toScreen, fitContent, toast,
    openBoard, closeBoard, applyRemote, mergeAssets, setCursor, flush: autosave,
    legacyBoard: () => storeGet('board').catch(() => undefined),
  };

  init();
})();
