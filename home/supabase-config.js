/* ============================================================
   CONFIGURACIÓN DE SUPABASE
   ============================================================ */
const SUPABASE_URL = 'https://mwzhyozqmsqmfpgtzeek.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C8wBfWO_rnKjffPtc4DOQA_tkVY7xVo';

/* Cliente oficial (solo si la librería está cargada) */
let supabaseClient = null;
if (typeof supabase !== 'undefined' && supabase.createClient) {
  supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  console.log('[CONFIG] Cliente Supabase creado');
} else {
  console.warn('[CONFIG] Librería supabase no cargada — usando fetch manual');
}

/* Helper universal de fetch:
   - Clave legacy eyJ...      → manda apikey + Authorization Bearer
   - Clave nueva sb_publish..  → manda SOLO apikey
*/
async function supaFetchRaw(path, options = {}) {
  const esLegacyJWT = SUPABASE_KEY.startsWith('eyJ');
  const headers = {
    'apikey': SUPABASE_KEY,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation',
    ...(esLegacyJWT ? { 'Authorization': 'Bearer ' + SUPABASE_KEY } : {}),
    ...(options.headers || {})
  };

  const url = SUPABASE_URL + '/rest/v1/' + path;
  console.log('[SUPA-RAW]', options.method || 'GET', url);

  const r = await fetch(url, { ...options, headers });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch(e) { data = text; }

  if (!r.ok) {
    console.error('[SUPA-RAW] Error', r.status, data);
    throw new Error('Supabase ' + r.status + ': ' + (typeof data === 'string' ? data : JSON.stringify(data)));
  }
  console.log('[SUPA-RAW] OK', r.status, Array.isArray(data) ? data.length + ' filas' : '');
  return data;
}