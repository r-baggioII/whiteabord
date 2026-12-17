'use strict';
/* Cuentas, tableros, permisos y tiempo real.
 *
 * - Con Supabase configurado en js/config.js: cuentas reales, tableros en la
 *   base de datos y colaboración en vivo entre computadoras.
 * - Sin configurar: «modo local». Las cuentas y los tableros quedan en este
 *   navegador, y la colaboración funciona entre pestañas. Sirve para probar. */

const USER_COLORS = ['#e8590c', '#2f9e44', '#1971c2', '#ae3ec9', '#c2255c', '#0c8599', '#f08c00', '#5f3dc4'];
function colorFor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return USER_COLORS[h % USER_COLORS.length];
}
/* Días que un tablero pasa en la papelera antes de borrarse del todo (el mismo
 * plazo está en supabase/schema.sql, función trash_expired). */
const TRASH_DAYS = 30;
const DAY_MS = 86400000;
const trashExpiresAt = deletedAt => new Date(deletedAt).getTime() + TRASH_DAYS * DAY_MS;
const normEmail = e => String(e || '').trim().toLowerCase();
const displayName = (name, email) => (name && name.trim()) || String(email || '').split('@')[0];

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    document.head.appendChild(s);
  });
}

async function createBackend() {
  const cfg = window.WB_CONFIG || {};
  if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
    if (!window.supabase) await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');
    return new SupabaseBackend(cfg);
  }
  return new LocalBackend();
}

/* ====================================================================== Supabase */
const SUPABASE_ERRORS = [
  [/invalid login credentials/i, 'Email o contraseña incorrectos.'],
  [/email not confirmed/i, 'Tenés que confirmar tu email antes de ingresar (revisá tu correo).'],
  [/already registered|already been registered/i, 'Ya existe una cuenta con ese email.'],
  [/password should be at least/i, 'La contraseña tiene que tener al menos 6 caracteres.'],
  [/rate limit|too many/i, 'Demasiados intentos. Esperá un momento y probá de nuevo.'],
  [/unable to validate email|invalid email/i, 'El email no es válido.'],
  [/failed to fetch|network/i, 'No hay conexión con el servidor.'],
  [/should be different from the old/i, 'La contraseña nueva tiene que ser distinta de la anterior.'],
  [/auth session missing|invalid or has expired|otp_expired|link.*expired/i, 'El link del email venció o ya se usó. Pedí uno nuevo.'],
  [/only request this after|security purposes/i, 'Ya te mandamos un email hace poco. Esperá un minuto y probá de nuevo.'],
  [/deleted_at|purge_trash/i, 'Falta actualizar la base de datos: ejecutá de nuevo supabase/schema.sql en el SQL Editor de Supabase.'],
];
function translateError(msg) {
  for (const [re, text] of SUPABASE_ERRORS) if (re.test(msg)) return text;
  return msg;
}

class SupabaseBackend {
  constructor(cfg) {
    this.mode = 'supabase';
    // Los links de los emails vuelven con datos en el #: hay que leerlos antes de
    // crear el cliente, porque Supabase los consume y borra al iniciar.
    const params = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
    this.recovering = params.get('type') === 'recovery'; // volvió del link de «olvidé mi contraseña»
    this.linkError = params.get('error_description') || params.get('error_code')
      ? translateError(`${params.get('error_code') || ''} ${params.get('error_description') || ''}`) : '';
    this.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    this.sb.auth.onAuthStateChange(event => {
      if (event === 'PASSWORD_RECOVERY') this.recovering = true;
      else if (event === 'SIGNED_OUT') this.recovering = false;
    });
    this.realtimeUrl = String(cfg.realtimeUrl || '').replace(/\/+$/, '').replace(/^http/, 'ws');
    this.user = null;
  }

  _map(u) {
    if (!u) return null;
    const email = normEmail(u.email);
    return { id: u.id, email, name: displayName(u.user_metadata && u.user_metadata.name, email) };
  }

  _check(error) {
    if (error) throw new Error(translateError(error.message || String(error)));
  }

  _role(row) { return row.owner_id === this.user.id ? 'owner' : 'editor'; }

  async init() {
    const { data } = await this.sb.auth.getSession();
    this.user = this._map(data.session && data.session.user);
    return this.user;
  }

  onAuthChange(cb) {
    // Se difiere: llamar a Supabase dentro de este callback puede bloquearlo.
    this.sb.auth.onAuthStateChange((event, session) => {
      this.user = this._map(session && session.user);
      setTimeout(() => cb(this.user, event), 0);
    });
  }

  /* Manda el email con el link para elegir una contraseña nueva. Supabase no
   * dice si el email existe, para no revelar quién tiene cuenta. */
  async requestPasswordReset(email) {
    const { error } = await this.sb.auth.resetPasswordForEmail(normEmail(email), {
      redirectTo: location.origin + location.pathname,
    });
    this._check(error);
    return { sent: true };
  }

  // Se usa al volver desde el link del email (ya con una sesión de recuperación).
  async updatePassword(password) {
    if (String(password).length < 6) throw new Error('La contraseña tiene que tener al menos 6 caracteres.');
    const { data, error } = await this.sb.auth.updateUser({ password });
    this._check(error);
    this.recovering = false;
    this.user = this._map(data.user);
    return this.user;
  }

  async cancelRecovery() {
    this.recovering = false;
    await this.signOut();
  }

  async signUp({ email, password, name }) {
    const { data, error } = await this.sb.auth.signUp({
      email: normEmail(email), password,
      options: { data: { name: (name || '').trim() }, emailRedirectTo: location.origin + location.pathname },
    });
    this._check(error);
    // Con la confirmación por email activa, Supabase no avisa si el email ya existía.
    if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) {
      throw new Error('Ya existe una cuenta con ese email.');
    }
    this.user = this._map(data.session && data.session.user);
    return { user: this.user, needsConfirm: !data.session };
  }

  async signIn({ email, password }) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email: normEmail(email), password });
    this._check(error);
    this.user = this._map(data.user);
    return this.user;
  }

  async signOut() {
    await this.sb.auth.signOut();
    this.user = null;
  }

  async listBoards() {
    const { data, error } = await this.sb.from('boards')
      .select('id,title,owner_id,owner_email,updated_at,data').is('deleted_at', null)
      .order('updated_at', { ascending: false });
    this._check(error);
    return data.map(b => ({
      ...b,
      item_count: (b.data && Array.isArray(b.data.items)) ? b.data.items.length : 0,
      data: undefined,
      role: this._role(b)
    }));
  }

  /* Papelera: solo los tableros propios (los permisos de la base ya esconden los
   * vencidos). Antes borra del todo los que cumplieron el plazo. */
  async listTrash() {
    await this.sb.rpc('purge_trash').then(({ error }) => error && console.warn(error.message));
    const { data, error } = await this.sb.from('boards')
      .select('id,title,owner_id,owner_email,updated_at,deleted_at')
      .eq('owner_id', this.user.id).not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false });
    this._check(error);
    return data.map(b => ({ ...b, role: 'owner' }));
  }

  // La hora la pone la base (ver boards_before_write).
  async trashBoard(id) {
    const { data, error } = await this.sb.from('boards')
      .update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id');
    this._check(error);
    if (!data.length) throw new Error('Solo quien creó el tablero puede eliminarlo.');
  }

  async restoreBoard(id) {
    const { data, error } = await this.sb.from('boards').update({ deleted_at: null }).eq('id', id).select('id');
    this._check(error);
    if (!data.length) throw new Error('El tablero ya no está en la papelera.');
  }

  async createBoard(title, data) {
    const { data: row, error } = await this.sb.from('boards')
      .insert({ title, data: data || { items: [] }, owner_id: this.user.id })
      .select('id,title,owner_id,owner_email,updated_at').single();
    this._check(error);
    return { ...row, role: 'owner' };
  }

  async getBoard(id) {
    const { data, error } = await this.sb.from('boards').select('*').eq('id', id).maybeSingle();
    if (error && /invalid input syntax/i.test(error.message)) return null;
    this._check(error);
    return data ? { ...data, role: this._role(data) } : null;
  }

  async saveBoard(id, patch) {
    const { error } = await this.sb.from('boards').update(patch).eq('id', id);
    this._check(error);
  }

  async deleteBoard(id) {
    const { error } = await this.sb.from('boards').delete().eq('id', id);
    this._check(error);
  }

  async listMembers(id) {
    const { data, error } = await this.sb.from('board_members').select('email,role').eq('board_id', id).order('added_at');
    this._check(error);
    return data;
  }

  async addMember(id, email) {
    const { error } = await this.sb.from('board_members').insert({ board_id: id, email: normEmail(email) });
    if (error && error.code === '23505') throw new Error('Esa persona ya tiene acceso.');
    if (error && /row-level security/i.test(error.message)) throw new Error('Solo quien creó el tablero puede invitar, y no a sí mismo.');
    this._check(error);
  }

  async removeMember(id, email) {
    const { error } = await this.sb.from('board_members').delete().eq('board_id', id).eq('email', normEmail(email));
    this._check(error);
  }

  /* Con realtimeUrl configurado, lo en vivo pasa por Cloudflare (ver realtime/).
   * Si no, por un canal privado de Supabase «board:<id>»: solo entran quienes
   * tienen acceso al tablero (ver supabase/schema.sql). */
  joinRoom(id, me, h) {
    if (this.realtimeUrl) {
      return joinCloudflareRoom(`${this.realtimeUrl}/board/${id}`, me, h, async () => {
        const { data } = await this.sb.auth.getSession();
        return data.session ? data.session.access_token : '';
      });
    }
    const ch = this.sb.channel(`board:${id}`, {
      config: { private: true, broadcast: { self: false }, presence: { key: me.sid } },
    });
    ch.on('broadcast', { event: 'ops' }, m => h.onOps(m.payload))
      .on('broadcast', { event: 'cursor' }, m => h.onCursor(m.payload))
      .on('presence', { event: 'sync' }, () => h.onPresence(Object.values(ch.presenceState()).map(list => list[0])))
      .subscribe(status => {
        if (status === 'SUBSCRIBED') ch.track(me);
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') h.onStatus && h.onStatus('error');
      });
    return {
      sendOps: payload => ch.send({ type: 'broadcast', event: 'ops', payload }),
      sendCursor: payload => ch.send({ type: 'broadcast', event: 'cursor', payload }),
      leave: () => this.sb.removeChannel(ch),
    };
  }
}

/* ====================================================================== Cloudflare */
/* Canal en vivo por WebSocket con el servidor de realtime/. Se reconecta solo
 * (con la sesión vigente de Supabase) y avisa una vez si se corta. */
function joinCloudflareRoom(url, me, h, getToken) {
  let ws = null, closed = false, retries = 0, retryTimer = null, pingTimer = null, warned = false, ready = false;

  const warn = () => {
    if (!warned && h.onStatus) h.onStatus('error');
    warned = true;
  };

  async function connect() {
    if (closed) return;
    const token = await getToken().catch(() => '');
    if (closed) return;
    ready = false;
    ws = new WebSocket(url);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token, me }));
    ws.onmessage = ({ data }) => {
      if (data === 'pong') return;
      let m;
      try { m = JSON.parse(data); } catch (e) { return; }
      if (m.t === 'ready') { ready = true; retries = 0; warned = false; }
      else if (m.t === 'presence') h.onPresence(m.list);
      else if (m.t === 'ops') h.onOps(m.p);
      else if (m.t === 'cursor') h.onCursor(m.p);
    };
    // Si la conexión falla al abrirse, algunos navegadores solo avisan con «error»
    // y otros con «error» y «close»: se reintenta una sola vez por conexión.
    const sock = ws;
    let done = false;
    const lost = code => {
      if (done || sock !== ws) return;
      done = true;
      ready = false;
      if (closed) return;
      h.onPresence([]);
      if (code === 4403) { warn(); return; }   // sin acceso: no tiene sentido reintentar
      if (retries >= 1) warn();
      const delay = Math.min(30000, 1000 * 2 ** retries++) * (0.75 + Math.random() / 2);
      retryTimer = setTimeout(connect, delay);
    };
    ws.onclose = e => lost(e.code);
    ws.onerror = () => lost(0);
  }

  const send = (t, p) => { if (ready && ws.readyState === 1) ws.send(JSON.stringify({ t, p })); };
  pingTimer = setInterval(() => { if (ws && ws.readyState === 1) ws.send('ping'); }, 25000);
  connect();
  return {
    sendOps: p => send('ops', p),
    sendCursor: p => send('cursor', p),
    leave: () => {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      if (ws) ws.close(1000, 'bye');
    },
  };
}

/* ====================================================================== Modo local */
class LocalBackend {
  constructor() {
    this.mode = 'local';
    this.user = null;
    this.recovering = false;
  }

  _get(key, def) {
    try {
      const v = localStorage.getItem(`wb:${key}`);
      return v ? JSON.parse(v) : def;
    } catch (e) {
      return def;
    }
  }

  _set(key, val) {
    try {
      localStorage.setItem(`wb:${key}`, JSON.stringify(val));
    } catch (e) {
      throw new Error('no queda espacio en este navegador (probá con imágenes más chicas)');
    }
  }

  async _hash(password, salt) {
    const bytes = new TextEncoder().encode(`${salt}:${password}`);
    if (window.crypto && crypto.subtle) {
      const h = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('');
    }
    return hashString(`${salt}:${password}`);
  }

  _public(u) { return u ? { id: u.id, email: u.email, name: u.name } : null; }

  // La sesión es por pestaña (así se pueden probar dos personas a la vez) y se
  // recuerda la última para no pedir el login en cada pestaña nueva.
  _login(u) {
    sessionStorage.setItem('wb:session', u.id);
    this._set('last-session', u.id);
    this.user = this._public(u);
  }

  async init() {
    const id = sessionStorage.getItem('wb:session') || this._get('last-session', null);
    const u = this._get('users', []).find(x => x.id === id);
    if (u) this._login(u);
    return this.user;
  }

  onAuthChange() {}

  async signUp({ email, password, name }) {
    email = normEmail(email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('El email no es válido.');
    if (String(password).length < 6) throw new Error('La contraseña tiene que tener al menos 6 caracteres.');
    const users = this._get('users', []);
    if (users.some(u => u.email === email)) throw new Error('Ya existe una cuenta con ese email.');
    const salt = uid();
    const u = { id: uid() + uid(), email, name: displayName(name, email), salt, pass: await this._hash(password, salt) };
    users.push(u);
    this._set('users', users);
    this._login(u);
    return { user: this.user, needsConfirm: false };
  }

  async signIn({ email, password }) {
    const u = this._get('users', []).find(x => x.email === normEmail(email));
    if (!u || u.pass !== await this._hash(password, u.salt)) throw new Error('Email o contraseña incorrectos.');
    this._login(u);
    return this.user;
  }

  /* En modo local no hay emails: todo vive en este navegador (cualquiera con
   * acceso a él ya puede leer los datos), así que se cambia la clave acá mismo. */
  async requestPasswordReset(email) {
    const u = this._get('users', []).find(x => x.email === normEmail(email));
    if (!u) throw new Error('No hay ninguna cuenta con ese email en este navegador.');
    this.recovering = u.id;
    return { sent: false };
  }

  async updatePassword(password) {
    if (String(password).length < 6) throw new Error('La contraseña tiene que tener al menos 6 caracteres.');
    const users = this._get('users', []);
    const u = users.find(x => x.id === (this.recovering || (this.user && this.user.id)));
    if (!u) throw new Error('No se encontró la cuenta.');
    u.salt = uid();
    u.pass = await this._hash(password, u.salt);
    this._set('users', users);
    this.recovering = false;
    this._login(u);
    return this.user;
  }

  async cancelRecovery() { this.recovering = false; }

  async signOut() {
    sessionStorage.removeItem('wb:session');
    localStorage.removeItem('wb:last-session');
    this.user = null;
  }

  _boards() { return this._get('boards', []); }
  _members(id) { return this._get(`members:${id}`, []); }
  // Igual que en Supabase: en la papelera solo lo ve el dueño, y vencido nadie.
  _canAccess(b) {
    if (b.deleted_at && Date.now() >= trashExpiresAt(b.deleted_at)) return false;
    if (b.owner_id === this.user.id) return true;
    return !b.deleted_at && this._members(b.id).some(m => m.email === this.user.email);
  }
  _meta(b) {
    const { id, title, owner_id, owner_email, updated_at, deleted_at = null, data } = b;
    const items = data && Array.isArray(data.items) ? data.items : (this._get(`board:${id}`, { items: [] }).items || []);
    return {
      id,
      title,
      owner_id,
      owner_email,
      updated_at,
      deleted_at,
      item_count: items.length,
      role: owner_id === this.user.id ? 'owner' : 'editor'
    };
  }
  _find(id, ownerOnly = false) {
    const b = this._boards().find(x => x.id === id);
    if (!b || !this._canAccess(b)) throw new Error('El tablero no existe o no tenés acceso.');
    if (ownerOnly && b.owner_id !== this.user.id) throw new Error('Solo quien creó el tablero puede hacer esto.');
    return b;
  }

  async listBoards() {
    return this._boards().filter(b => !b.deleted_at && this._canAccess(b))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(b => this._meta(b));
  }

  async listTrash() {
    this._purgeTrash();
    return this._boards().filter(b => b.deleted_at && b.owner_id === this.user.id)
      .sort((a, b) => b.deleted_at.localeCompare(a.deleted_at)).map(b => this._meta(b));
  }

  _purgeTrash() {
    const now = Date.now();
    for (const b of this._boards()) if (b.deleted_at && now >= trashExpiresAt(b.deleted_at)) this._remove(b.id);
  }

  _setDeleted(id, deleted) {
    this._find(id, true);
    const boards = this._boards();
    const b = boards.find(x => x.id === id);
    if (deleted && b.deleted_at) return;
    b.deleted_at = deleted ? new Date().toISOString() : null;
    this._set('boards', boards);
  }

  async trashBoard(id) { this._setDeleted(id, true); }

  async restoreBoard(id) { this._setDeleted(id, false); }

  async createBoard(title, data) {
    const now = new Date().toISOString();
    const b = { id: uid() + uid(), title, owner_id: this.user.id, owner_email: this.user.email, created_at: now, updated_at: now };
    this._set(`board:${b.id}`, data || { items: [] });
    this._set('boards', [...this._boards(), b]);
    return this._meta(b);
  }

  async getBoard(id) {
    const b = this._boards().find(x => x.id === id);
    if (!b || !this._canAccess(b)) return null;
    return { ...this._meta(b), data: this._get(`board:${id}`, { items: [] }) };
  }

  async saveBoard(id, patch) {
    this._find(id);
    if (patch.data) this._set(`board:${id}`, patch.data);
    const boards = this._boards();
    const b = boards.find(x => x.id === id);
    if (patch.title != null) b.title = patch.title;
    b.updated_at = new Date().toISOString();
    this._set('boards', boards);
  }

  async deleteBoard(id) {
    this._find(id, true);
    this._remove(id);
  }

  _remove(id) {
    this._set('boards', this._boards().filter(x => x.id !== id));
    localStorage.removeItem(`wb:board:${id}`);
    localStorage.removeItem(`wb:members:${id}`);
  }

  async listMembers(id) {
    this._find(id);
    return this._members(id);
  }

  async addMember(id, email) {
    const b = this._find(id, true);
    email = normEmail(email);
    if (email === b.owner_email) throw new Error('Ya sos dueño de este tablero.');
    const list = this._members(id);
    if (list.some(m => m.email === email)) throw new Error('Esa persona ya tiene acceso.');
    list.push({ email, role: 'editor', added_at: new Date().toISOString() });
    this._set(`members:${id}`, list);
  }

  async removeMember(id, email) {
    const b = this._find(id);
    email = normEmail(email);
    if (b.owner_id !== this.user.id && email !== this.user.email) throw new Error('Solo quien creó el tablero puede quitar personas.');
    this._set(`members:${id}`, this._members(id).filter(m => m.email !== email));
  }

  /* Tiempo real entre pestañas del mismo navegador. */
  joinRoom(id, me, h) {
    const bc = new BroadcastChannel(`wb-room:${id}`);
    const peers = new Map();   // sid → { info, t }
    const post = (type, payload) => bc.postMessage({ type, from: me.sid, payload });
    const emit = () => h.onPresence([me, ...[...peers.values()].map(p => p.info)]);
    bc.onmessage = ({ data: m }) => {
      if (!m || m.from === me.sid) return;
      if (m.type === 'ops') h.onOps(m.payload);
      else if (m.type === 'cursor') h.onCursor(m.payload);
      else if (m.type === 'hello' || m.type === 'here' || m.type === 'beat') {
        const isNew = !peers.has(m.from);
        peers.set(m.from, { info: m.payload, t: Date.now() });
        if (m.type === 'hello') post('here', me);
        if (isNew) emit();
      } else if (m.type === 'bye') {
        peers.delete(m.from);
        emit();
      }
    };
    const beat = setInterval(() => {
      post('beat', me);
      const now = Date.now();
      let changed = false;
      for (const [k, p] of peers) if (now - p.t > 12000) { peers.delete(k); changed = true; }
      if (changed) emit();
    }, 4000);
    const bye = () => post('bye', null);
    window.addEventListener('pagehide', bye);
    post('hello', me);
    emit();
    return {
      sendOps: payload => post('ops', payload),
      sendCursor: payload => post('cursor', payload),
      leave: () => {
        bye();
        clearInterval(beat);
        window.removeEventListener('pagehide', bye);
        bc.close();
      },
    };
  }
}
