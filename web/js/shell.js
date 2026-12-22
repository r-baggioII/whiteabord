'use strict';
/* Sesión: login y registro, lista de tableros, papelera, compartir y conexión en tiempo real.
 * Rutas: #/login · #/ (mis tableros) · #/papelera · #/b/<id> (un tablero). */
(() => {
  const $ = s => document.querySelector(s);
  const app = window.WB;
  const SCREENS = ['#loading', '#auth-screen', '#home-screen'];

  let backend = null;
  let user = null;
  let current = null;          // tablero abierto
  let room = null;             // canal en tiempo real del tablero abierto
  let authMode = 'login';
  let routing = Promise.resolve();
  const sid = uid();           // identifica esta pestaña

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const avatar = (u, cls = '') =>
    `<span class="avatar ${cls}" style="background:${colorFor(u.id || u.email)}" title="${esc(u.name || u.email)}${u.email ? ` · ${esc(u.email)}` : ''}">${esc(initials(u.name || u.email))}</span>`;

  const EDITOR_UI = ['#board', '.topbar', '#collab', '#toolbar', '.zoombar', '#hint', '#empty', '#icon-panel', '#arrow-pop'];
  function show(screen) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== screen);
    // Con una pantalla encima, el editor no recibe foco ni lo leen los lectores de pantalla.
    for (const s of EDITOR_UI) $(s).inert = !!screen;
  }

  function timeAgo(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'recién';
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    if (s < 86400 * 7) return `hace ${Math.floor(s / 86400)} d`;
    return new Date(iso).toLocaleDateString();
  }

  /* ------------------------------------------------------------------ rutas */
  function route() {
    // Encadenadas: abrir un tablero mientras se cierra otro no se mezcla.
    routing = routing.then(doRoute).catch(err => { console.error(err); app.toast(err.message); });
    return routing;
  }

  async function doRoute() {
    if (!user || backend.recovering) {
      await leaveBoard();
      showAuth();
      return;
    }
    const m = location.hash.match(/^#\/b\/([\w-]+)/);
    if (m) await enterBoard(m[1]);
    else if (location.hash === '#/papelera') {
      await leaveBoard();
      await showTrash();
    } else {
      if (location.hash !== '#/') history.replaceState(null, '', '#/');
      await leaveBoard();
      await showHome();
    }
  }

  const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
  window.addEventListener('hashchange', route);

  /* ------------------------------------------------------------------ login */
  /* Modos: login · register · forgot (pedir el link por email) · reset (elegir
   * una contraseña nueva, al volver desde ese link). */
  const AUTH_MODES = {
    login: {
      title: 'Ingresá a tu cuenta', submit: 'Ingresar', switchText: '¿No tenés cuenta?', switchLink: 'Registrate',
      switchTo: 'register', fields: ['email', 'password'], forgot: true,
    },
    register: {
      title: 'Creá tu cuenta', submit: 'Registrarme', switchText: '¿Ya tenés cuenta?', switchLink: 'Ingresá',
      switchTo: 'login', fields: ['name', 'email', 'password'], newPassword: true,
    },
    forgot: {
      title: 'Recuperá tu contraseña', submit: 'Enviarme el link', switchText: '¿Te acordaste?', switchLink: 'Ingresá',
      switchTo: 'login', fields: ['email'],
      desc: 'Escribí el email de tu cuenta y te mandamos un link para elegir una contraseña nueva.',
    },
    reset: {
      title: 'Elegí una contraseña nueva', submit: 'Guardar contraseña', fields: ['password'], newPassword: true,
      passwordLabel: 'Contraseña nueva', switchTo: 'login', switchText: '', switchLink: 'Volver al login',
    },
  };

  function setAuthMode(mode) {
    authMode = mode;
    const m = AUTH_MODES[mode];
    const f = $('#auth-form');
    $('#auth-title').textContent = m.title;
    $('#auth-submit').textContent = m.submit;
    $('#auth-switch-text').textContent = m.switchText;
    $('#auth-switch').textContent = m.switchLink;
    $('#auth-desc').textContent = m.desc || '';
    $('#auth-desc').classList.toggle('hidden', !m.desc);
    for (const name of ['name', 'email', 'password']) $(`.f-${name}`).classList.toggle('hidden', !m.fields.includes(name));
    $('#auth-forgot').classList.toggle('hidden', !m.forgot);
    $('#auth-password-label').textContent = m.passwordLabel || 'Contraseña';
    f.password.autocomplete = m.newPassword ? 'new-password' : 'current-password';
    f.password.value = '';
    setPasswordVisible(false);
    authMessage('');
  }

  function focusFirstField() {
    const f = $('#auth-form');
    f[authMode === 'login' && f.email.value ? 'password' : AUTH_MODES[authMode].fields[0]].focus();
  }

  /* Botón del ojo: muestra u oculta lo que se está escribiendo en la contraseña. */
  function setPasswordVisible(visible) {
    const btn = $('#pw-toggle');
    const label = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
    $('#auth-form').password.type = visible ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(visible));
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  $('#pw-toggle').addEventListener('mousedown', e => e.preventDefault()); // no le saca el foco al campo
  $('#pw-toggle').addEventListener('click', () => {
    const input = $('#auth-form').password;
    const pos = [input.selectionStart, input.selectionEnd];
    setPasswordVisible(input.type === 'password');
    input.focus();
    try { input.setSelectionRange(...pos); } catch (e) { /* algunos navegadores no lo permiten */ }
  });

  $('#auth-forgot').addEventListener('click', e => {
    e.preventDefault();
    setAuthMode('forgot');
    focusFirstField();
  });

  function authMessage(text, kind = 'error') {
    const el = $('#auth-msg');
    el.textContent = text;
    el.className = `form-msg ${kind}`;
  }

  function showAuth() {
    if (backend.recovering && authMode !== 'reset') setAuthMode('reset');
    if (!backend.recovering && authMode === 'reset') setAuthMode('login');
    show('#auth-screen');
    document.title = (authMode === 'reset' ? 'Contraseña nueva' : 'Ingresar') + ' — WhiteBoard';
    $('#mode-note').classList.toggle('hidden', backend.mode !== 'local');
    setTimeout(focusFirstField, 0);
  }

  $('#auth-switch').addEventListener('click', async e => {
    e.preventDefault();
    if (authMode === 'reset') {
      // Abandona el cambio de contraseña: la sesión que abrió el link se cierra.
      await backend.cancelRecovery();
      user = null;
      setAuthMode('login');
      route();
      return;
    }
    setAuthMode(AUTH_MODES[authMode].switchTo);
    focusFirstField();
  });

  $('#auth-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const btn = $('#auth-submit');
    btn.disabled = true;
    authMessage('');
    try {
      const cred = { email: f.email.value, password: f.password.value, name: f.name.value };
      if (authMode === 'forgot') {
        if (!cred.email.trim()) throw new Error('Escribí el email de tu cuenta.');
        const r = await backend.requestPasswordReset(cred.email);
        if (r.sent) {
          authMessage(`Si hay una cuenta con ${normEmail(cred.email)}, te llegó un email con un link para elegir una contraseña nueva. Revisá también la carpeta de spam.`, 'ok');
        } else {
          setAuthMode('reset'); // modo local: no hay emails, se cambia acá mismo
          focusFirstField();
        }
        return;
      }
      if (authMode === 'reset') {
        user = await backend.updatePassword(cred.password);
        setAuthMode('login');
        history.replaceState(null, '', '#/');
        await route();
        app.toast('Listo: tu contraseña nueva ya está guardada.');
        return;
      }
      if (authMode === 'register') {
        const r = await backend.signUp(cred);
        if (r.needsConfirm) {
          setAuthMode('login');
          authMessage(`Te enviamos un email a ${normEmail(cred.email)}. Confirmá la cuenta desde ahí y después ingresá.`, 'ok');
          return;
        }
        user = r.user;
      } else {
        user = await backend.signIn(cred);
      }
      setAuthMode('login'); // borra la contraseña y la vuelve a ocultar
      route();
    } catch (err) {
      authMessage(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  async function signOut() {
    await leaveBoard();
    await backend.signOut();
    user = null;
    setAuthMode('login');
    history.replaceState(null, '', '#/');
    route();
  }

  /* ------------------------------------------------------------------ avisos propios */
  /* Pregunta con un diálogo de la app (en lugar de confirm()). Devuelve true si se
   * acepta. Con danger, el botón es rojo y el foco arranca en «Cancelar». */
  function ask({ title, body, ok = 'Aceptar', danger = false }) {
    const d = $('#confirm-dialog');
    $('#confirm-title').textContent = title;
    $('#confirm-body').textContent = body;
    $('#confirm-ok').textContent = ok;
    $('#confirm-ok').classList.toggle('danger', danger);
    d.returnValue = '';
    d.showModal();
    $(danger ? '#confirm-cancel' : '#confirm-ok').focus();
    return new Promise(resolve => d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true }));
  }

  /* Aviso abajo con acciones (por ejemplo «Deshacer»). Se va solo a los 8 s,
   * salvo con el mouse o el foco encima. */
  let snackTimer = null;
  function snackbar(text, actions = []) {
    const el = $('#snackbar');
    $('#snackbar-text').textContent = text;
    $('#snackbar-text').title = text;
    const box = $('#snackbar-actions');
    box.innerHTML = '';
    for (const a of actions) {
      const b = document.createElement('button');
      b.textContent = a.label;
      b.addEventListener('click', () => { hideSnackbar(); a.run(); });
      box.appendChild(b);
    }
    el.classList.remove('hidden');
    armSnackbar();
  }
  function armSnackbar() {
    clearTimeout(snackTimer);
    snackTimer = setTimeout(hideSnackbar, 8000);
  }
  function hideSnackbar() {
    clearTimeout(snackTimer);
    $('#snackbar').classList.add('hidden');
  }
  $('#snackbar-close').addEventListener('click', hideSnackbar);
  $('#snackbar').addEventListener('mouseenter', () => clearTimeout(snackTimer));
  $('#snackbar').addEventListener('focusin', () => clearTimeout(snackTimer));
  $('#snackbar').addEventListener('mouseleave', armSnackbar);

  /* ------------------------------------------------------------------ mis tableros */
  /* Orden de la lista: «Último modificado» (el más nuevo primero) o «Nombre».
   * La opción que elige el cliente se recuerda en este navegador. */
  const SORTS = {
    updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
    title: (a, b) => (a.title || '').localeCompare(b.title || ''),
  };
  const DEFAULT_SORT = 'updated';
  const savedSort = () => localStorage.getItem('wb:boards-sort');
  const currentSort = () => (SORTS[savedSort()] ? savedSort() : DEFAULT_SORT);

  function homeChrome(view) {
    show('#home-screen');
    $('#home-user').innerHTML = `${avatar(user)}<span><b>${esc(user.name)}</b><small>${esc(user.email)}</small></span>`;
    $('#home-mode').classList.toggle('hidden', backend.mode !== 'local');
    $('#boards-main').classList.toggle('hidden', view !== 'boards');
    $('#trash-main').classList.toggle('hidden', view !== 'trash');
  }

  async function showHome() {
    homeChrome('boards');
    document.title = 'Mis tableros — WhiteBoard';
    $('#board-grid').innerHTML = '<div class="grid-empty">Cargando…</div>';
    $('#shared-grid').innerHTML = '';
    let boards;
    try {
      boards = await backend.listBoards();
      if (!boards.length && await importLegacyBoard()) boards = await backend.listBoards();
    } catch (err) {
      $('#board-grid').innerHTML = `<div class="grid-empty">No se pudieron cargar los tableros: ${esc(err.message)}</div>`;
      return;
    }
    const sort = currentSort();
    $('#boards-sort').value = sort;
    const by = SORTS[sort];
    const mine = boards.filter(b => b.role === 'owner').sort(by);
    const shared = boards.filter(b => b.role !== 'owner').sort(by);
    $('#board-grid').innerHTML = `<button class="board-card new-card" id="new-card"><span>+</span>Nuevo tablero</button>`
      + mine.map(cardHtml).join('');
    $('#shared-section').classList.toggle('hidden', !shared.length);
    $('#shared-grid').innerHTML = shared.map(cardHtml).join('');
    updateTrashCount();
  }

  $('#boards-sort').addEventListener('change', e => {
    localStorage.setItem('wb:boards-sort', e.target.value);
    showHome();
  });

  async function updateTrashCount() {
    const n = await backend.listTrash().then(list => list.length, () => 0);
    $('#trash-count').textContent = n;
    $('#trash-count').classList.toggle('hidden', !n);
    $('#trash-link').title = n ? `${n} ${n === 1 ? 'tablero' : 'tableros'} en la papelera` : 'La papelera está vacía';
  }

  async function moveToTrash(id, title) {
    const ok = await ask({
      title: `¿Eliminar «${title}»?`,
      body: `Va a la papelera y deja de estar disponible para las personas con acceso. Podés restaurarlo desde la papelera durante ${TRASH_DAYS} días; después se elimina definitivamente.`,
      ok: 'Mover a la papelera',
    });
    if (!ok) return;
    await backend.trashBoard(id);
    await route();
    snackbar(`«${title}» se movió a la papelera.`, [
      { label: 'Deshacer', run: () => restore(id, title) },
      { label: 'Ver papelera', run: () => go('#/papelera') },
    ]);
  }

  async function restore(id, title) {
    try {
      await backend.restoreBoard(id);
      await route();
      snackbar(`«${title}» volvió a tus tableros.`, [{ label: 'Abrir', run: () => go(`#/b/${id}`) }]);
    } catch (err) {
      app.toast(err.message);
    }
  }

  /* ------------------------------------------------------------------ papelera */
  function daysLeft(b) {
    return Math.max(0, Math.ceil((trashExpiresAt(b.deleted_at) - Date.now()) / DAY_MS));
  }

  function trashCardHtml(b) {
    const left = daysLeft(b);
    const when = left <= 1 ? 'Se elimina en menos de un día' : `Se elimina en ${left} días`;
    return `<div class="board-card trash-card" data-id="${esc(b.id)}">
      <div class="card-thumb" style="--c:${colorFor(b.id)}"><span>${esc(initials(b.title))}</span></div>
      <div class="card-body">
        <div class="card-title">${esc(b.title || 'Sin título')}</div>
        <div class="card-meta${left <= 3 ? ' soon' : ''}" title="Eliminado el ${esc(new Date(b.deleted_at).toLocaleString())}">${when}</div>
      </div>
      <div class="trash-actions">
        <button class="restore-btn" data-trash="restore">Restaurar</button>
        <button class="icon-btn" data-trash="purge" title="Eliminar definitivamente" aria-label="Eliminar definitivamente"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button>
      </div>
    </div>`;
  }

  let trashList = [];
  async function showTrash() {
    homeChrome('trash');
    document.title = 'Papelera — WhiteBoard';
    $('#trash-grid').innerHTML = '<div class="grid-empty">Cargando…</div>';
    $('#empty-trash-btn').classList.add('hidden');
    try {
      trashList = await backend.listTrash();
    } catch (err) {
      $('#trash-grid').innerHTML = `<div class="grid-empty">No se pudo cargar la papelera: ${esc(err.message)}</div>`;
      return;
    }
    $('#empty-trash-btn').classList.toggle('hidden', !trashList.length);
    $('#trash-grid').innerHTML = trashList.length
      ? trashList.map(trashCardHtml).join('')
      : '<div class="grid-empty">La papelera está vacía.</div>';
  }

  $('#trash-main').addEventListener('click', async e => {
    try {
      if (e.target.closest('#empty-trash-btn')) {
        const n = trashList.length;
        const ok = await ask({
          title: '¿Vaciar la papelera?',
          body: `Se van a eliminar definitivamente ${n === 1 ? 'el tablero' : `los ${n} tableros`} de la papelera, para vos y para todas las personas que tenían acceso. Esto no se puede deshacer.`,
          ok: 'Vaciar papelera', danger: true,
        });
        if (!ok) return;
        for (const b of trashList) await backend.deleteBoard(b.id);
        await route();
        snackbar('La papelera quedó vacía.');
        return;
      }
      const act = e.target.closest('[data-trash]');
      if (!act) return;
      const card = act.closest('.board-card[data-id]');
      const id = card.dataset.id;
      const title = card.querySelector('.card-title').textContent;
      if (act.dataset.trash === 'restore') {
        await restore(id, title);
      } else if (act.dataset.trash === 'purge') {
        const ok = await ask({
          title: `¿Eliminar «${title}» definitivamente?`,
          body: 'Se borra para vos y para todas las personas que tenían acceso. Esto no se puede deshacer.',
          ok: 'Eliminar definitivamente', danger: true,
        });
        if (!ok) return;
        await backend.deleteBoard(id);
        await route();
        snackbar(`«${title}» se eliminó definitivamente.`);
      }
    } catch (err) {
      app.toast(err.message);
      route();
    }
  });

  function cardHtml(b) {
    const owner = b.role === 'owner';
    return `<div class="board-card" data-id="${esc(b.id)}" tabindex="0">
      <div class="card-thumb" style="--c:${colorFor(b.id)}"><span>${esc(initials(b.title))}</span></div>
      <div class="card-body">
        <div class="card-title">${esc(b.title || 'Sin título')}</div>
        <div class="card-meta">${owner ? '' : `de ${esc(b.owner_email || 'otra persona')} · `}${timeAgo(b.updated_at)}</div>
      </div>
      <div class="card-actions">
        ${owner ? `<button class="icon-btn" data-act="rename" title="Cambiar nombre"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg></button>
        <button class="icon-btn" data-act="share" title="Compartir"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M18 8v6M15 11h6"/></svg></button>
        <button class="icon-btn" data-act="delete" title="Eliminar"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button>`
        : `<button class="icon-btn" data-act="leave" title="Salir de este tablero"><svg viewBox="0 0 24 24"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/></svg></button>`}
      </div>
    </div>`;
  }

  async function createAndOpen() {
    try {
      const b = await backend.createBoard('Sin título', { items: [] });
      go(`#/b/${b.id}`);
    } catch (err) {
      app.toast(`No se pudo crear el tablero: ${err.message}`);
    }
  }

  // El tablero que se guardaba en este navegador antes de que existieran las cuentas.
  async function importLegacyBoard() {
    if (localStorage.getItem('wb:legacy-imported')) return false;
    const old = await app.legacyBoard();
    localStorage.setItem('wb:legacy-imported', '1');
    if (!old || !Array.isArray(old.items) || !old.items.length) return false;
    const { view, ...data } = old;
    await backend.createBoard(old.title || 'Tablero importado', data);
    app.toast('Importamos el tablero que tenías guardado en este navegador');
    return true;
  }

  $('#home-screen').addEventListener('click', async e => {
    if (e.target.closest('#new-card, #new-board-btn')) { createAndOpen(); return; }
    if (e.target.closest('#signout-btn')) { signOut(); return; }
    if (e.target.closest('#trash-main')) return; // la papelera tiene su propio manejador
    const card = e.target.closest('.board-card[data-id]');
    if (!card) return;
    const id = card.dataset.id;
    const act = e.target.closest('[data-act]');
    if (!act) { go(`#/b/${id}`); return; }
    const title = card.querySelector('.card-title').textContent;
    try {
      if (act.dataset.act === 'rename') {
        let t = prompt('Nombre del tablero', title);
        if (t == null || !t.trim()) return;
        t = t.trim();
        if (t.length > 80) t = t.slice(0, 80);
        await backend.saveBoard(id, { title: t });
      } else if (act.dataset.act === 'delete') {
        await moveToTrash(id, title);
        return;
      } else if (act.dataset.act === 'leave') {
        const ok = await ask({
          title: `¿Salir de «${title}»?`,
          body: 'Vas a dejar de verlo hasta que te vuelvan a invitar.',
          ok: 'Salir del tablero', danger: true,
        });
        if (!ok) return;
        await backend.removeMember(id, user.email);
      } else if (act.dataset.act === 'share') {
        openShare({ id, title, role: 'owner' });
        return;
      }
      showHome();
    } catch (err) {
      app.toast(err.message);
    }
  });
  $('#home-screen').addEventListener('keydown', e => {
    const card = e.target.closest('.board-card[data-id]');
    if (card && e.key === 'Enter' && e.target === card) go(`#/b/${card.dataset.id}`);
  });

  /* ------------------------------------------------------------------ tablero */
  async function enterBoard(id) {
    if (current && current.id === id) { show(null); return; }
    await leaveBoard();
    hideSnackbar();
    show('#loading');
    const b = await backend.getBoard(id).catch(err => { app.toast(err.message); return null; });
    if (b && b.deleted_at) {
      history.replaceState(null, '', '#/papelera');
      await showTrash();
      const title = b.title || 'Sin título';
      snackbar(`«${title}» está en la papelera.`, [{ label: 'Restaurar', run: () => restore(b.id, title) }]);
      return;
    }
    if (!b) {
      app.toast('El tablero no existe o no tenés acceso.');
      history.replaceState(null, '', '#/');
      await showHome();
      return;
    }
    current = b;
    show(null);
    app.openBoard(b.id, { ...(b.data || {}), title: b.title }, {
      persist: data => backend.saveBoard(b.id, { title: data.title, data }),
      sendOps: op => room && room.sendOps(op),
      sendCursor: pt => room && room.sendCursor(pt ? { ...pt, sid, id: user.id, name: user.name } : { sid, gone: true }),
      fetchAssets: async () => {
        const fresh = await backend.getBoard(b.id).catch(() => null);
        if (fresh && fresh.data) app.mergeAssets(fresh.data.assets);
      },
      newBoard: createAndOpen,
    });
    renderPeers([]);
    const me = { sid, id: user.id, name: user.name, email: user.email };
    room = backend.joinRoom(b.id, me, {
      onOps: op => app.applyRemote(op),
      onCursor: p => app.setCursor(p.sid, p.gone ? null : { x: p.x, y: p.y, name: p.name, color: colorFor(p.id) }),
      onPresence: list => renderPeers(list),
      onStatus: () => app.toast('Sin conexión en tiempo real: tus cambios se guardan, pero no vas a ver a los demás en vivo.'),
    });
  }

  async function leaveBoard() {
    if (!current) return;
    current = null;
    if (room) { room.leave(); room = null; }
    $('#share-dialog').open && $('#share-dialog').close();
    await app.closeBoard();
  }

  function renderPeers(list) {
    const seen = new Set([user.id]);
    const others = [];
    for (const p of list) {
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      others.push(p);
    }
    const shown = others.slice(0, 4);
    $('#peers').innerHTML = shown.map(p => avatar(p)).join('')
      + (others.length > shown.length ? `<span class="avatar more">+${others.length - shown.length}</span>` : '');
    $('#peers').title = others.length ? `En este tablero: ${others.map(p => p.name).join(', ')}` : '';
    $('#me-btn').innerHTML = avatar(user, 'me');
  }

  // La barra superior deja lugar al panel de colaboración (su ancho cambia con las personas conectadas).
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--collab-w', `${$('#collab').offsetWidth}px`);
  }).observe($('#collab'));

  $('#home-btn').addEventListener('click', () => go('#/'));
  $('#share-btn').addEventListener('click', () => current && openShare(current));
  $('#me-btn').addEventListener('click', e => {
    e.stopPropagation();
    const m = $('#user-menu');
    $('#user-menu-name').innerHTML = `<b>${esc(user.name)}</b><small>${esc(user.email)}</small>`;
    m.classList.toggle('hidden');
    const r = e.currentTarget.getBoundingClientRect();
    m.style.top = `${r.bottom + 6}px`;
    m.style.right = `${innerWidth - r.right}px`;
  });
  document.addEventListener('click', e => { if (!e.target.closest('#user-menu')) $('#user-menu').classList.add('hidden'); });
  $('#user-menu').addEventListener('click', e => {
    const b = e.target.closest('[data-shell]');
    if (!b) return;
    $('#user-menu').classList.add('hidden');
    if (b.dataset.shell === 'home') go('#/');
    if (b.dataset.shell === 'signout') signOut();
  });

  /* ------------------------------------------------------------------ compartir */
  let shareBoard = null;

  async function openShare(b) {
    shareBoard = b;
    const owner = b.role === 'owner' || b.owner_id === user.id;
    $('#share-name').textContent = b.title || 'Sin título';
    $('#share-form').classList.toggle('hidden', !owner);
    $('#share-note').textContent = owner
      ? 'Quienes agregues pueden ver y editar este tablero en tiempo real. Si todavía no tienen cuenta, lo van a ver al registrarse con ese email.'
      : 'Solo quien creó el tablero puede invitar o quitar personas.';
    $('#share-msg').textContent = '';
    $('#share-local').classList.toggle('hidden', backend.mode !== 'local');
    $('#share-dialog').showModal();
    if (owner) $('#share-email').focus();
    await refreshMembers();
  }

  async function refreshMembers() {
    const b = shareBoard;
    const owner = b.role === 'owner' || b.owner_id === user.id;
    const list = $('#share-list');
    list.innerHTML = '<li class="muted">Cargando…</li>';
    try {
      const members = await backend.listMembers(b.id);
      const ownerEmail = owner ? user.email : (b.owner_email || '');
      list.innerHTML = `<li>${avatar({ id: ownerEmail, name: ownerEmail })}<span>${esc(ownerEmail || 'Dueño')}${owner ? ' (vos)' : ''}</span><em>Dueño</em></li>`
        + members.map(m => `<li>${avatar({ id: m.email, name: m.email })}<span>${esc(m.email)}${m.email === user.email ? ' (vos)' : ''}</span>
            ${owner ? `<button class="link-btn" data-remove="${esc(m.email)}">Quitar</button>` : '<em>Puede editar</em>'}</li>`).join('');
    } catch (err) {
      list.innerHTML = `<li class="muted">${esc(err.message)}</li>`;
    }
  }

  $('#share-form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#share-email').value;
    const msg = $('#share-msg');
    msg.className = 'form-msg';
    try {
      await backend.addMember(shareBoard.id, email);
      $('#share-email').value = '';
      msg.className = 'form-msg ok';
      msg.textContent = `Listo: ${normEmail(email)} ya puede abrir el tablero.`;
      refreshMembers();
    } catch (err) {
      msg.className = 'form-msg error';
      msg.textContent = err.message;
    }
  });

  $('#share-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    try {
      await backend.removeMember(shareBoard.id, b.dataset.remove);
      refreshMembers();
    } catch (err) {
      app.toast(err.message);
    }
  });

  $('#copy-link').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#/b/${shareBoard.id}`;
    try {
      await navigator.clipboard.writeText(url);
      $('#share-msg').className = 'form-msg ok';
      $('#share-msg').textContent = 'Link copiado. Solo lo pueden abrir las personas invitadas.';
    } catch (err) {
      prompt('Copiá este link:', url);
    }
  });

  /* ------------------------------------------------------------------ inicio */
  async function start() {
    show('#loading');
    try {
      backend = await createBackend();
      user = await backend.init();
    } catch (err) {
      console.error(err);
      $('#loading').textContent = `No se pudo iniciar: ${err.message}`;
      return;
    }
    backend.onAuthChange((u, event) => {
      if (event !== 'PASSWORD_RECOVERY' && (u && u.id) === (user && user.id)) return;
      user = u;
      route();
    });
    setAuthMode(backend.recovering ? 'reset' : 'login');
    if (backend.linkError) {
      // El link del email venció o ya se usó: se avisa y se limpia la dirección.
      history.replaceState(null, '', location.pathname + location.search + '#/');
      if (!user) authMessage(backend.linkError);
      else app.toast(backend.linkError);
    }
    route();
  }

  start();
})();
