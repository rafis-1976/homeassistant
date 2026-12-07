fetch('https://mwzhyozqmsqmfpgtzeek.supabase.co/rest/v1/lecturas', {
  method: 'POST',
  headers: {
    'apikey': 'eyJhbGci...TU_KEY...',
    'Authorization': 'Bearer eyJhbGci...TU_KEY...',
    'Content-Type': 'application/json',
    'Prefer': 'return=representation'
  },
  body: JSON.stringify({
    ts: new Date().toISOString(),
    solar_w: 0,
    casa_w: 500,
    red_w: 500,
    coche_w: 0
  })
}).then(r => r.json()).then(console.log).catch(console.error);