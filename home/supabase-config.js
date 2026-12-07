/* ============================================================
   CONFIGURACIÓN DE SUPABASE
   ============================================================ */
const SUPABASE_URL = 'https://mwzhyozqmsqmfpgtzeek.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C8wBfWO_rnKjffPtc4DOQA_tkVY7xVo';

// Cliente oficial (soporta tanto claves legacy eyJ... como sb_publishable_...)
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/* Helper universal de fetch que funciona con CUALQUIER tipo de clave:
   - Si es legacy (eyJ...): manda apikey + Authorization Bearer
   - Si es nueva (sb_publishable_...): manda solo apikey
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
  const r = await fetch(url, { ...options, headers });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch(e) { data = text; }

  if (!r.ok) {
    throw new Error('Supabase ' + r.status + ': ' + (typeof data === 'string' ? data : JSON.stringify(data)));
  }
  return data;
}