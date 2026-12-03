/* Conexión con Supabase. Vacío = modo local (todo queda en este navegador).
 * En Vercel este archivo se genera solo a partir de las variables de entorno
 * SUPABASE_URL y SUPABASE_ANON_KEY (ver scripts/build-config.mjs y el README).
 * La clave «anon» o «publishable» es pública por diseño: los permisos los
 * controlan las políticas de supabase/schema.sql. */
window.WB_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  realtimeUrl: '',   // opcional: canal en vivo en Cloudflare (ver realtime/)
};
