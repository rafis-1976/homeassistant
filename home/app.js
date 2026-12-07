async function supaFetch(path){
  const s = CONFIG.SUPABASE;
  if(!s.URL || !s.KEY){
    console.error('[SUPA] Falta URL o KEY. ¿Cargó supabase-config.js?');
    throw new Error('Supabase no configurado');
  }

  // ✅ Usa el helper universal (soporta legacy eyJ... y nueva sb_publishable_...)
  const data = await supaFetchRaw(path, { method: 'GET' });

  console.log('[SUPA] GET', path, '→', Array.isArray(data) ? data.length + ' filas' : data);
  if(Array.isArray(data) && data.length > 0){
    console.log('[SUPA] Primera fila:', data[0]);
    console.log('[SUPA] Última fila:', data[data.length-1]);
  }
  return data;
}