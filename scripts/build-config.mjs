// Genera web/js/config.js con los datos de Supabase tomados de las variables de entorno.
// Vercel lo ejecuta en cada deploy (ver vercel.json). Sin variables, queda el modo local.
import { writeFileSync } from 'node:fs';

const env = process.env;
const pick = (...names) => names.map(n => env[n]).find(Boolean) || '';
const cfg = {
  supabaseUrl: pick('SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: pick('SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
  // Opcional: dirección del canal en vivo en Cloudflare (ver realtime/). Vacío = Supabase Realtime.
  realtimeUrl: pick('REALTIME_URL'),
};

const file = new URL('../web/js/config.js', import.meta.url);
writeFileSync(file, `/* Generado por scripts/build-config.mjs: no editar a mano en el deploy. */\nwindow.WB_CONFIG = ${JSON.stringify(cfg, null, 2)};\n`);
console.log(cfg.supabaseUrl && cfg.supabaseAnonKey
  ? `config.js: usando Supabase en ${cfg.supabaseUrl}`
  : 'config.js: faltan SUPABASE_URL y SUPABASE_ANON_KEY, la app queda en modo local');
if (cfg.supabaseUrl) console.log(cfg.realtimeUrl
  ? `config.js: canal en vivo en ${cfg.realtimeUrl}`
  : 'config.js: canal en vivo en Supabase Realtime (sin REALTIME_URL)');
