/* ============================================================
   APP.JS · Lógica de la interfaz
   ============================================================ */

const CONFIG = {
  USAR_DATOS_REALES: true,
  SUPABASE: {
    URL: SUPABASE_URL,
    KEY: SUPABASE_KEY,
    TABLA_ESTADO: 'estado_actual',
    TABLA_HIST:   'lecturas',
    VISTA_CURVA:  'curva_horaria',
    INTERVALO:    5000,
    RED_POSITIVA_ES_EXPORT: false,
    PAGE_SIZE:    1000,
    MAX_PAGES:    10
  },
  TIENE_BATERIA: false,
  TIENE_SOLAR: false,
  TIENE_COCHE: false,
  COCHE_MAX: 11
};

const $=id=>document.getElementById(id),cl=(v,a,b)=>Math.max(a,Math.min(b,v));

const TZ = 'Europe/Madrid';
const _fmtFecha = new Intl.DateTimeFormat('fr-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
const _fmtHora  = new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',hour12:false});
const _fmtMin   = new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hour12:false});
const fechaMadrid   = d => _fmtFecha.format(d);
const minutosMadrid = d => { const [h,m]=_fmtMin.format(d).split(':').map(Number); return h*60+m; };

function parseTs(s){
  if(!s) return null;
  const limpio = String(s).replace(/(\.\d{3})\d+/, '$1');
  const d = new Date(limpio);
  return isNaN(d.getTime()) ? null : d;
}

const fmtW = kw => Math.round((kw||0)*1000) + ' W';

/* ============================================================
   SERIES VISIBLES (Curva 24h/7d)
   ============================================================ */
const SERIES_DEFAULT = { 'solar':false, 'casa':true, 'coche':false, 'venta':false };

const Series = (function(){
  let estado = {...SERIES_DEFAULT};
  try{
    const guardado = localStorage.getItem('chart-series');
    if(guardado){
      const obj = JSON.parse(guardado);
      estado = Object.assign({}, SERIES_DEFAULT, obj);
    }
  }catch(e){}
  function guardar(){
    try{ localStorage.setItem('chart-series', JSON.stringify(estado)); }catch(e){}
  }
  return {
    visible: (k) => estado[k] !== false,
    toggle: (k) => { estado[k] = !estado[k]; guardar(); return estado[k]; }
  };
})();

/* ============================================================
   RELOJ
   ============================================================ */
function reloj(){
  const d=new Date();
  const h=String(d.getHours()).padStart(2,'0');
  const m=String(d.getMinutes()).padStart(2,'0');
  const rl=$('reloj'); if(rl) rl.textContent=h+':'+m;
  const dias=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
  const mes=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const fc=$('fecha'); if(fc) fc.textContent=dias[d.getDay()]+', '+d.getDate()+' de '+mes[d.getMonth()];
}
reloj();setInterval(reloj,1000);

/* ============================================================
   LUCES / TERMOSTATO / ESCENAS (Resumen)
   ============================================================ */
function tLuz(el){
  el.classList.toggle('on');
  const c=el.closest('.card');c.classList.toggle('on');
  const b=c.querySelector('.slider').value;
  c.querySelector('.card-sub').textContent=el.classList.contains('on')?'Encendida · '+b+'%':'Apagada';
}
function brillo(s){
  const v=s.value;s.style.setProperty('--p',v+'%');
  const c=s.closest('.card'),t=c.querySelector('.toggle');
  c.querySelector('.brillo-val').textContent=v+'%';
  if(v>0&&!t.classList.contains('on')){t.classList.add('on');c.classList.add('on')}
  if(v==0&&t.classList.contains('on')){t.classList.remove('on');c.classList.remove('on')}
  c.querySelector('.card-sub').textContent=t.classList.contains('on')?'Encendida · '+v+'%':'Apagada';
}
let tempObj=22;
function temp(d){
  tempObj=cl(tempObj+d,10,30);
  const ts=$('temp-set'); if(ts) ts.textContent=tempObj;
  const fg=document.querySelector('.dial .fg');
  if(fg) fg.style.strokeDashoffset=251.3*(1-(tempObj-10)/20);
}
function escena(el){
  document.querySelectorAll('.scene').forEach(s=>s.classList.remove('active'));
  el.classList.add('active');
  const n=el.querySelector('.nm').textContent;
  const a={'Buenos días':()=>{setL(true,70);setT(21)},'Cine':()=>setL(true,20),'Noche':()=>{setL(false,0);setT(19)},'Salir':()=>{setL(false,0);setT(18)},'Fiesta':()=>setL(true,90)};
  if(a[n])a[n]();
}
function setL(on,br){
  document.querySelectorAll('[data-light]').forEach(c=>{
    const t=c.querySelector('.toggle'),s=c.querySelector('.slider');
    t.classList.toggle('on',on);c.classList.toggle('on',on);
    s.value=br;s.style.setProperty('--p',br+'%');
    c.querySelector('.brillo-val').textContent=br+'%';
    c.querySelector('.card-sub').textContent=on?'Encendida · '+br+'%':'Apagada';
  });
}
function setT(t){
  tempObj=t;
  const ts=$('temp-set'); if(ts) ts.textContent=t;
  const fg=document.querySelector('.dial .fg');
  if(fg) fg.style.strokeDashoffset=251.3*(1-(t-10)/20);
}
document.querySelectorAll('.nav-item').forEach(i=>i.addEventListener('click',()=>{
  document.querySelectorAll('.nav-item').forEach(x=>x.classList.remove('active'));
  i.classList.add('active');
  if(innerWidth<=900)document.querySelector('.sidebar').classList.remove('open');
}));

/* ============================================================
   ESTADO ENERGÉTICO ACTUAL
   ============================================================ */
const E={sol:0,casa:0,coche:0,cocheOn:false,cocheDeseada:7.4,cocheModo:'max',
  exp:0,imp:0,bat:65,energiaDiaKwh:0,kwhCoche:0};

/* ============================================================
   SUPABASE
   ============================================================ */
async function supaFetch(path){
  const s=CONFIG.SUPABASE;
  if(!s.URL || !s.KEY){
    console.error('[SUPA] Falta URL o KEY. ¿Cargó supabase-config.js?');
    throw new Error('Supabase no configurado');
  }
  const data = await supaFetchRaw(path, { method: 'GET' });
  return data;
}

async function leerEstadoActual(){
  const d=await supaFetch(CONFIG.SUPABASE.TABLA_ESTADO+'?id=eq.1&select=*');
  return d&&d[0]?d[0]:null;
}

function isoParaSupabase(d){
  const pad=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+
         'T'+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
}

async function leerLecturasHoras(horas){
  const s=CONFIG.SUPABASE;
  const PAGE = s.PAGE_SIZE || 1000;
  const MAX_PAGES = s.MAX_PAGES || 10;
  const todas = [];
  const desdeMs = Date.now() - horas*3600*1000;
  const desdeIso = isoParaSupabase(new Date(desdeMs));
  console.log('[LECTURAS] desde', desdeIso, 'hasta ahora · paginado', PAGE, 'x', MAX_PAGES);

  let offset = 0;
  for(let p=0; p<MAX_PAGES; p++){
    const path = s.TABLA_HIST+'?select=ts,solar_w,casa_w,red_w,coche_w'+
                 '&ts=gte.'+encodeURIComponent(desdeIso)+
                 '&order=ts.desc&limit='+PAGE+'&offset='+offset;
    const filas = await supaFetch(path);
    console.log('[LECTURAS] página', p+1, '→', filas ? filas.length : 0, 'filas');
    if(!filas || !filas.length) break;
    todas.push(...filas);
    if(filas.length < PAGE) break;
    offset += PAGE;
  }
  console.log('[LECTURAS] TOTAL (últimas', horas, 'h):', todas.length);
  return todas.reverse();
}

async function leerUltimasLecturas(n){
  const s=CONFIG.SUPABASE;
  const path = s.TABLA_HIST+'?select=ts,solar_w,casa_w,red_w,coche_w'+
               '&order=ts.desc&limit='+n;
  const filas = await supaFetch(path);
  console.log('[LECTURAS] Últimas', n, 'filas totales →', filas.length);
  return filas.reverse();
}

async function leerCurvaDias(dias){
  const s=CONFIG.SUPABASE;
  const desde=new Date(); desde.setDate(desde.getDate()-(dias-1));
  const desdeStr=fechaMadrid(desde);
  const path = s.VISTA_CURVA+'?dia=gte.'+desdeStr+'&order=dia.asc,hora.asc';
  const filas = await supaFetch(path);
  console.log('[CURVA] Días', dias, 'desde', desdeStr, '→', filas.length, 'filas');
  return filas;
}

/* ============================================================
   INDICADOR SUPABASE
   ============================================================ */
function marcarIndicador(ok,msg){
  const ind=$('data-indicator')||crearIndicador();
  if(!ind)return;
  ind.textContent=ok?'🟢 Supabase':'🔴 Error';
  ind.style.color=ok?'var(--g)':'var(--r)';
  ind.title=ok?'Datos en directo desde Supabase':('Error: '+(msg||'sin conexión'));
}
function crearIndicador(){
  const head=document.querySelector('.energy-card .card-name');
  if(!head)return null;
  const el=document.createElement('span');
  el.id='data-indicator';
  el.style.cssText='font-size:10px;font-weight:700;padding:2px 7px;border-radius:20px;background:rgba(255,255,255,.05);margin-left:8px;cursor:help;letter-spacing:.4px';
  head.appendChild(el);return el;
}

/* ============================================================
   HELPERS
   ============================================================ */
function pintaS(el){
  if(!el)return;
  const a=+el.min,b=+el.max,v=+el.value;
  el.style.setProperty('--p',((v-a)/(b-a)*100)+'%');
}
function pFlujo(el,on,col,p){
  if(!el)return;el.classList.toggle('on',on);if(!on)return;
  el.style.stroke=col;el.style.filter='drop-shadow(0 0 5px '+col+')';
  el.style.animationDuration=Math.max(.5,1.5-p*.15).toFixed(2)+'s';
}
function setTxt(id,t){const e=$(id);if(e)e.textContent=t}
function addClass(id,c){const e=$(id);if(e)e.classList.add(c)}
function toggleClass(id,c,v){const e=$(id);if(e)e.classList.toggle(c,v)}

/* ============================================================
   VISIBILIDAD: todos los iconos visibles, valores "—" si no aplican
   ============================================================ */
function aplicarVisibilidadSecciones(){
  // ============================================================
  // SOLAR
  // ============================================================
  if(!CONFIG.TIENE_SOLAR){
    const vSolar = $('v-solar');   if(vSolar)   vSolar.textContent = '—';
    const vFron  = $('v-fronius'); if(vFron)    vFron.textContent  = '—';

    ['f-solar','f-export','f-export-direct'].forEach(id=>{
      const el=$(id); if(el){ el.classList.remove('on'); el.style.opacity='0.15'; }
    });

    const gSob = $('g-sobrante');
    if(gSob){ gSob.classList.remove('excedente'); gSob.style.opacity='0.35'; }
    const vSob = $('v-sobrante'); if(vSob) vSob.textContent = '—';
    const vSub = $('v-sub-sobrante'); if(vSub) vSub.textContent = 'Sin instalación FV';
    const vExc = $('v-excedente'); if(vExc) vExc.style.display = 'none';

    document.querySelectorAll('.wire-export').forEach(el=>el.style.opacity='0.2');
    document.querySelectorAll('.wire-lbl').forEach(el=>el.style.opacity='0.2');

    ['n-solar','n-fronius'].forEach(id=>{
      const el=$(id); if(el) el.classList.remove('act');
    });

    document.querySelectorAll('.grid .card').forEach(el=>{
      if(el.querySelector('#fron-prod')){
        el.style.opacity = '0.45';
        const badge = el.querySelector('#badge-fronius');
        if(badge){ badge.className='badge blue'; badge.textContent='Sin instalación'; }
        const prod = el.querySelector('#fron-prod'); if(prod) prod.textContent='—';
        const hoy  = el.querySelector('#fron-hoy');  if(hoy)  hoy.textContent='—';
        const temp = el.querySelector('#fron-temp'); if(temp) temp.textContent='—';
      }
    });

    document.querySelectorAll('.serie-btn[data-serie="solar"]').forEach(b=>{
      b.classList.remove('active');
      b.style.opacity = '0.4';
      b.style.pointerEvents = 'none';
      b.title = 'Sin instalación fotovoltaica';
    });
    document.querySelectorAll('.serie-btn[data-serie="venta"]').forEach(b=>{
      b.classList.remove('active');
      b.style.opacity = '0.4';
      b.style.pointerEvents = 'none';
      b.title = 'Sin instalación fotovoltaica';
    });

    document.querySelectorAll('.bars').forEach(bars=>{
      const card = bars.closest('.card');
      if(card) card.style.opacity = '0.4';
    });
    document.querySelectorAll('.card').forEach(card=>{
      if(card.querySelector('#sem-prod')) card.style.opacity = '0.4';
    });

    document.querySelectorAll('.section-title').forEach(t=>{
      if(t.textContent.includes('Impacto ambiental')) t.style.opacity = '0.4';
    });
    document.querySelectorAll('.grid .card').forEach(card=>{
      const txt = card.textContent;
      if(txt.includes('árboles equivalentes') ||
         txt.includes('Km en coche') ||
         txt.includes('Independencia energética') ||
         txt.includes('Energía total generada')){
        card.style.opacity = '0.4';
      }
    });

    document.querySelectorAll('.ctrl').forEach(el=>{
      if(el.textContent.includes('Producción solar')){
        const inp = el.querySelector('input[type="range"]');
        if(inp){ inp.value = 0; inp.disabled = true; inp.style.opacity = '0.4'; }
        const lbl = el.querySelector('#lbl-solar');
        if(lbl) lbl.textContent = '—';
      }
    });

    const tarInd = document.getElementById('tariff-indicator');
    if(tarInd) tarInd.style.opacity = '0.5';
  }

  // ============================================================
  // COCHE
  // ============================================================
  if(!CONFIG.TIENE_COCHE){
    const vCoche = $('v-coche'); if(vCoche) vCoche.textContent = '—';
    const fCoche = $('f-coche'); if(fCoche){ fCoche.classList.remove('on'); fCoche.style.opacity='0.15'; }
    const nCoche = $('n-coche'); if(nCoche) nCoche.classList.remove('act');

    const cardCoche = $('card-coche');
    if(cardCoche){
      cardCoche.style.opacity = '0.45';
      const badge = cardCoche.querySelector('#badge-coche');
      if(badge){ badge.className = 'badge blue'; badge.textContent = 'Sin coche'; }
      const pot = cardCoche.querySelector('#coche-pot'); if(pot) pot.textContent = '—';
      const hoy = cardCoche.querySelector('#coche-hoy'); if(hoy) hoy.textContent = '—';
      cardCoche.querySelectorAll('.mode-btn, .toggle').forEach(el=>{
        el.style.pointerEvents = 'none';
        el.style.opacity = '0.4';
      });
    }

    document.querySelectorAll('.ctrl').forEach(el=>{
      if(el.textContent.includes('Coche')){
        const inp = el.querySelector('input[type="range"]');
        if(inp){ inp.value = 0; inp.disabled = true; inp.style.opacity = '0.4'; }
        const lbl = el.querySelector('#lbl-coche');
        if(lbl) lbl.textContent = '—';
      }
    });

    document.querySelectorAll('.serie-btn[data-serie="coche"]').forEach(b=>{
      b.classList.remove('active');
      b.style.opacity = '0.4';
      b.style.pointerEvents = 'none';
    });
  }

  // ============================================================
  // BATERÍA
  // ============================================================
  if(!CONFIG.TIENE_BATERIA){
    const nBat = $('n-bat');
    if(nBat){
      nBat.style.display = '';
      nBat.classList.remove('act');
      nBat.style.opacity = '0.35';
    }
    const vBat = $('v-bat'); if(vBat) vBat.textContent = '—';
    const fBatIn  = $('f-bat-in');  if(fBatIn){  fBatIn.classList.remove('on');  fBatIn.style.opacity='0.15'; }
    const fBatOut = $('f-bat-out'); if(fBatOut){ fBatOut.classList.remove('on'); fBatOut.style.opacity='0.15'; }

    const cardBat = $('card-bat');
    if(cardBat){
      cardBat.style.display = '';
      cardBat.style.opacity = '0.45';
      const badge = cardBat.querySelector('#badge-bat');
      if(badge){ badge.className = 'badge blue'; badge.textContent = 'Sin batería'; }
      const nivel = cardBat.querySelector('#bat-nivel'); if(nivel) nivel.textContent = '—';
      const pot   = cardBat.querySelector('#bat-pot');   if(pot)   pot.textContent   = '—';
      const bar   = cardBat.querySelector('#bar-bat');   if(bar)   bar.style.width   = '0%';
    }
  }
}

/* ============================================================
   RENDER ESTADO ACTUAL (Flujo superior)
   ============================================================ */
function renderE(){
  const{sol,casa,coche,exp,imp}=E;

  setTxt('v-solar',  CONFIG.TIENE_SOLAR ? fmtW(sol) : '—');
  setTxt('v-casa',   fmtW(casa));
  setTxt('v-coche',  CONFIG.TIENE_COCHE ? (coche>0.005 ? fmtW(coche) : 'Apagado') : '—');
  setTxt('v-fronius',CONFIG.TIENE_SOLAR ? fmtW(sol) : '—');
  setTxt('v-red',    fmtW(exp>0.005 ? exp : imp));

  pFlujo($('f-solar'),CONFIG.TIENE_SOLAR && sol>.005,'#ffc107',sol);
  pFlujo($('f-casa'),casa>.005,'#4fc3f7',casa);
  pFlujo($('f-coche'),CONFIG.TIENE_COCHE && coche>.005,'#b388ff',coche);
  pFlujo($('f-export'),CONFIG.TIENE_SOLAR && exp>.005,'#4caf50',exp);
  pFlujo($('f-import'),imp>.005,'#ef5350',imp);

  toggleClass('n-solar','act',CONFIG.TIENE_SOLAR && sol>.005);
  if(CONFIG.TIENE_SOLAR) addClass('n-fronius','act');
  toggleClass('n-casa','act',casa>.005);
  toggleClass('n-coche','act',CONFIG.TIENE_COCHE && coche>.005);
  toggleClass('n-red','act',exp>.005||imp>.005);

  const b=$('estado-red');
  if(b){
    b.className='badge';
    if(exp>.005){b.classList.add('green');b.textContent='⬆️ Exportando '+fmtW(exp)+' a la red'}
    else if(imp>.005){b.classList.add('red');b.textContent='⬇️ Importando '+fmtW(imp)+' de la red'}
    else{b.classList.add('blue');b.textContent='♻️ Autoconsumo total'}
  }

  setTxt('lbl-solar', CONFIG.TIENE_SOLAR ? fmtW(sol) : '—');
  setTxt('lbl-casa',  fmtW(casa));
  setTxt('lbl-coche', CONFIG.TIENE_COCHE ? fmtW(coche) : '—');

  if(CONFIG.TIENE_SOLAR){
    setTxt('fron-prod', Math.round(sol*1000));
    setTxt('fron-temp', (32+sol*2).toFixed(0)+' °C');
    const bf=$('badge-fronius');
    if(bf){
      if(sol>.005){bf.className='badge green';bf.textContent='Produciendo'}
      else{bf.className='badge blue';bf.textContent='Standby'}
    }
  }
  setTxt('fron-hoy', E.energiaDiaKwh.toFixed(2)+' kWh');

  if(CONFIG.TIENE_COCHE){
    const bc=$('badge-coche');
    if(bc){
      bc.className='badge';
      if(E.cocheOn&&coche>.005){bc.classList.add('purple');bc.textContent=(E.cocheModo==='solar'?'☀️ Solar':'⚡ Cargando')}
      else if(E.cocheOn&&coche<=.005){bc.classList.add('blue');bc.textContent='⏸ En espera'}
      else{bc.classList.add('blue');bc.textContent='Desconectado'}
    }
    setTxt('coche-pot', Math.round(coche*1000));
    const ic=$('ico-coche'); if(ic) ic.style.background=E.cocheOn?'rgba(179,136,255,.18)':'rgba(255,255,255,.05)';
    toggleClass('card-coche','on',E.cocheOn&&coche>.005);
  }
}

/* ============================================================
   APLICAR ESTADO ACTUAL
   ============================================================ */
function aplicarEstado(fila){
  if(!fila) return;
  const w=k=>{const v=parseFloat(fila[k]);return isNaN(v)?null:v/1000};
  const solar=w('solar_w'),casa=w('casa_w'),coche=w('coche_w'),red=w('red_w');

  if(CONFIG.TIENE_SOLAR){
    if(solar!==null) E.sol=solar;
  } else {
    E.sol = 0;
  }

  if(casa!==null) E.casa=casa;

  if(CONFIG.TIENE_COCHE){
    if(coche!==null){
      E.coche=coche; E.cocheOn=coche>0.005;
      const t=$('t-coche'); if(t) t.classList.toggle('on',E.cocheOn);
    }
  } else {
    E.coche = 0;
    E.cocheOn = false;
  }

  if(red!==null){
    if(CONFIG.SUPABASE.RED_POSITIVA_ES_EXPORT){
      if(red>=0){E.exp=red;E.imp=0} else {E.exp=0;E.imp=-red}
    } else {
      if(red>=0){E.imp=red;E.exp=0} else {E.imp=0;E.exp=-red}
    }
  }
  if(fila.energia_dia_kwh!=null) E.energiaDiaKwh=parseFloat(fila.energia_dia_kwh)||0;

  const s=$('in-solar'),cc=$('in-casa'),cch=$('in-coche');
  if(s && CONFIG.TIENE_SOLAR){s.value=E.sol.toFixed(2);pintaS(s)}
  if(cc){cc.value=E.casa.toFixed(2);pintaS(cc)}
  if(cch&&E.cocheOn&&CONFIG.TIENE_COCHE){cch.value=E.coche.toFixed(2);pintaS(cch)}
  renderE();
}
async function pollEstado(){
  try{
    const f=await leerEstadoActual();
    if(f){aplicarEstado(f);marcarIndicador(true)}
    else marcarIndicador(false,'sin fila id=1');
  }catch(e){marcarIndicador(false,e.message);console.warn('Supabase:',e.message)}
}

/* ============================================================
   GRÁFICA DETALLADA (Curva 24h / 7d - Original)
   ============================================================ */
const ChartDet={rango:'24h',crudo:[],puntos:null,escala:null,modo:null,avisoRango:null};

function prepararPuntos24h(filas){
  const pts = [];
  filas.forEach(f=>{
    const t = parseTs(f.ts);
    if(!t) return;
    const min = minutosMadrid(t);
    pts.push({
      ts: t.getTime(),
      dia: fechaMadrid(t),
      min: min,
      label: String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0'),
      solar: (+f.solar_w||0)/1000,
      casa:  (+f.casa_w ||0)/1000,
      coche: (+f.coche_w||0)/1000,
      red:   (+f.red_w  ||0)/1000
    });
  });
  pts.sort((a,b)=>a.ts-b.ts);
  return pts;
}

function prepararPuntos7d(filas){
  const porDia = {};
  filas.forEach(f=>{
    const k = f.dia;
    if(!porDia[k]) porDia[k] = {solar:0, casa:0};
    porDia[k].solar += (+f.solar_kw||0);
    porDia[k].casa  += (+f.casa_kw ||0);
  });
  const nombres=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const arr = [];
  for(let i=6;i>=0;i--){
    const d = new Date();
    d.setDate(d.getDate()-i);
    const key = fechaMadrid(d);
    const datos = porDia[key] || {solar:0, casa:0};
    arr.push({
      dia: key,
      label: nombres[d.getDay()],
      labelFull: nombres[d.getDay()]+' '+String(d.getDate()).padStart(2,'0'),
      solar: datos.solar,
      casa: datos.casa,
      esHoy: key === fechaMadrid(new Date())
    });
  }
  return arr;
}

function curve(p){
  if(p.length<2)return'';
  let d='M'+p[0][0]+','+p[0][1];
  for(let i=0;i<p.length-1;i++){
    const a=p[i-1]||p[i],b=p[i],c=p[i+1],e=p[i+2]||c;
    d+=' C'+(b[0]+(c[0]-a[0])/6)+','+(b[1]+(c[1]-a[1])/6)+
       ' '+(c[0]-(e[0]-b[0])/6)+','+(c[1]-(e[1]-b[1])/6)+
       ' '+c[0]+','+c[1];
  }
  return d;
}

function dibujarChartDet(){
  const svg=$('chart-det');
  if(!svg) return;
  let gBars = svg.querySelector('#chart-det-bars');
  if(!gBars){
    gBars = document.createElementNS('http://www.w3.org/2000/svg','g');
    gBars.id = 'chart-det-bars';
    svg.appendChild(gBars);
  }
  gBars.innerHTML='';

  if(ChartDet.rango==='24h'){
    ChartDet.modo='line';
    dibujar24hLineas(gBars);
  } else {
    ChartDet.modo='bars';
    dibujar7dBarras(gBars);
  }
}

function dibujar24hLineas(gBars){
  const puntos = prepararPuntos24h(ChartDet.crudo);
  const W=900,H=340,pL=50,pR=20,pT=20,pB=40;
  const innerW=W-pL-pR, innerH=H-pT-pB;
  gBars.innerHTML='';

  if(puntos.length === 0){
    $('chart-det-grid').innerHTML='<text x="'+W/2+'" y="'+(H/2-10)+'" text-anchor="middle" fill="#9aa0a6" font-size="14">Sin datos disponibles</text>'+
      '<text x="'+W/2+'" y="'+(H/2+15)+'" text-anchor="middle" fill="#6b7280" font-size="12">La tabla lecturas está vacía o no hay datos recientes</text>'+
      '<text x="'+W/2+'" y="'+(H/2+35)+'" text-anchor="middle" fill="#6b7280" font-size="11">Comprueba que Home Assistant sigue enviando datos a Supabase</text>';
    ['det-area-solar','det-area-venta','det-line-solar','det-line-casa','det-line-coche']
      .forEach(id=>{const e=$(id); if(e) e.setAttribute('d','')});
    const st=$('chart-det-stats'); if(st) st.innerHTML='';
    return;
  }

  const ultimoTs = puntos[puntos.length-1].ts;
  const horasAtras = (Date.now() - ultimoTs) / 3600000;
  ChartDet.avisoRango = horasAtras > 24
    ? '⚠️ Último dato hace ' + Math.round(horasAtras) + ' h (' + fechaMadrid(new Date(ultimoTs)) + ')'
    : null;

  const valsFlat = puntos.flatMap(p=>[p.solar,p.casa,p.coche,p.red]);
  const minMin = puntos[0].min;
  const maxMin = puntos[puntos.length-1].min;

  const maxV=Math.max(1,...valsFlat);
  const minV=Math.min(0,...puntos.map(p=>p.red));
  const spanV=Math.max(0.5,maxV-minV);
  const px=min=>pL+innerW*min/1440;
  const py=v=>pT+innerH*(1-(v-minV)/spanV);

  let g='';
  const pasos=5;
  for(let i=0;i<=pasos;i++){
    const v=minV+spanV*i/pasos;
    const y=py(v);
    g+='<line class="grid-line" x1="'+pL+'" y1="'+y+'" x2="'+(W-pR)+'" y2="'+y+'"/>';
    g+='<text class="ax-lbl" x="'+(pL-8)+'" y="'+(y+4)+'" text-anchor="end">'+v.toFixed(1)+'</text>';
  }
  for(let h=0;h<=24;h+=2){
    const x=px(h*60);
    g+='<line class="grid-line" x1="'+x+'" y1="'+pT+'" x2="'+x+'" y2="'+(H-pB)+'" opacity=".4"/>';
    g+='<text class="ax-lbl" x="'+x+'" y="'+(H-12)+'" text-anchor="middle">'+String(h).padStart(2,'0')+'h</text>';
  }
  g+='<text class="ax-lbl" x="'+(pL-8)+'" y="'+(pT-4)+'" text-anchor="end">kW</text>';

  if(minV<0){
    g+='<line x1="'+pL+'" y1="'+py(0)+'" x2="'+(W-pR)+'" y2="'+py(0)+'" stroke="#4fc3f7" stroke-width="1" stroke-dasharray="2 4" opacity=".5"/>';
  }
  $('chart-det-grid').innerHTML=g;

  const linea=(getter,filtro)=>{
    const pts=[];
    puntos.forEach(p=>{
      const v=getter(p);
      if(v===null||v===undefined) return;
      if(filtro&&!filtro(v)) return;
      pts.push([px(p.min),py(v)]);
    });
    if(pts.length === 1){
      return 'M'+(pL)+','+pts[0][1]+' L'+(W-pR)+','+pts[0][1];
    }
    return pts.length>1?curve(pts):'';
  };

  const dSolar = (CONFIG.TIENE_SOLAR && Series.visible('solar')) ? linea(p=>p.solar) : '';
  const dCasa  = Series.visible('casa')  ? linea(p=>p.casa)  : '';
  const dCoche = (CONFIG.TIENE_COCHE && Series.visible('coche')) ? linea(p=>p.coche,v=>v>0.01) : '';

  $('det-line-solar').setAttribute('d',dSolar);
  $('det-line-casa').setAttribute('d',dCasa);
  $('det-line-coche').setAttribute('d',dCoche);

  if(CONFIG.TIENE_SOLAR && Series.visible('venta')){
    const y0 = py(0);
    const ptsVenta = puntos.map(p=>{
      const esVenta = (p.red !== null && p.red !== undefined && p.red < -0.01);
      return [px(p.min), esVenta ? py(p.red) : y0];
    });
    let dVenta = '';
    if(ptsVenta.length > 1){
      dVenta = 'M ' + px(minMin) + ',' + y0 + ' ' +
               ptsVenta.map(pt => 'L ' + pt[0] + ',' + pt[1]).join(' ') +
               ' L ' + px(maxMin) + ',' + y0 + ' Z';
    }
    $('det-area-venta').setAttribute('d', dVenta);
  } else {
    $('det-area-venta').setAttribute('d','');
  }

  let dots='';
  puntos.forEach(p=>{
    if(CONFIG.TIENE_SOLAR && Series.visible('solar') && p.solar>0)
      dots+='<circle cx="'+px(p.min)+'" cy="'+py(p.solar)+'" r="3" fill="#ffc107" opacity=".9"/>';
    if(Series.visible('casa') && p.casa>0)
      dots+='<circle cx="'+px(p.min)+'" cy="'+py(p.casa )+'" r="3" fill="#4fc3f7" opacity=".85"/>';
  });
  gBars.innerHTML=dots;

  if(dSolar){
    const base=' L'+px(maxMin)+','+py(0)+' L'+px(minMin)+','+py(0)+' Z';
    $('det-area-solar').setAttribute('d',dSolar+base);
  } else {
    $('det-area-solar').setAttribute('d','');
  }

  ChartDet.puntos=puntos;
  ChartDet.escala={px,py,pL,pR,pT,pB,W,H};
  dibujarStats24h(calcularEnergia24h(puntos), puntos);
}

function dibujar7dBarras(gBars){
  const datos = prepararPuntos7d(ChartDet.crudo);
  const W=900,H=340,pL=50,pR=20,pT=20,pB=60;
  const innerW=W-pL-pR, innerH=H-pT-pB;

  ['det-area-solar','det-area-venta','det-line-solar','det-line-casa','det-line-coche']
    .forEach(id=>{const e=$(id); if(e) e.setAttribute('d','')});

  const maxV = Math.max(1, ...datos.flatMap(d=>[d.solar,d.casa]));
  const yMax = Math.ceil(maxV*1.1);

  let g='';
  const pasos=5;
  for(let i=0;i<=pasos;i++){
    const v=yMax*i/pasos;
    const y=pT+innerH*(1-i/pasos);
    g+='<line class="grid-line" x1="'+pL+'" y1="'+y+'" x2="'+(W-pR)+'" y2="'+y+'"/>';
    g+='<text class="ax-lbl" x="'+(pL-8)+'" y="'+(y+4)+'" text-anchor="end">'+v.toFixed(1)+'</text>';
  }
  g+='<text class="ax-lbl" x="'+(pL-8)+'" y="'+(pT-4)+'" text-anchor="end">kWh</text>';
  $('chart-det-grid').innerHTML=g;

  const nDias = datos.length;
  const anchoGrupo = innerW / nDias;
  const anchoBarra = Math.min(38, anchoGrupo * 0.32);
  const gap = 6;

  const verSolar = CONFIG.TIENE_SOLAR && Series.visible('solar');
  const verCasa  = Series.visible('casa');

  let bars='';
  let etiquetas='';
  const pyBar = v => pT + innerH * (1 - v/yMax);

  datos.forEach((d,i)=>{
    const cx = pL + anchoGrupo*(i + 0.5);
    const yS = pyBar(d.solar);
    const yC = pyBar(d.casa);
    const hS = pT + innerH - yS;
    const hC = pT + innerH - yC;

    if(verSolar && verCasa){
      const xS = cx - gap/2 - anchoBarra;
      const xC = cx + gap/2;
      bars+='<rect x="'+xS.toFixed(1)+'" y="'+yS.toFixed(1)+'" width="'+anchoBarra.toFixed(1)+'" height="'+Math.max(0,hS).toFixed(1)+'" rx="4" fill="#ffc107" opacity=".9"/>';
      bars+='<rect x="'+xC.toFixed(1)+'" y="'+yC.toFixed(1)+'" width="'+anchoBarra.toFixed(1)+'" height="'+Math.max(0,hC).toFixed(1)+'" rx="4" fill="#4fc3f7" opacity=".85"/>';
    } else if(verSolar){
      const x = cx - anchoBarra;
      bars+='<rect x="'+x.toFixed(1)+'" y="'+yS.toFixed(1)+'" width="'+(anchoBarra*2).toFixed(1)+'" height="'+Math.max(0,hS).toFixed(1)+'" rx="4" fill="#ffc107" opacity=".9"/>';
    } else if(verCasa){
      const x = cx - anchoBarra;
      bars+='<rect x="'+x.toFixed(1)+'" y="'+yC.toFixed(1)+'" width="'+(anchoBarra*2).toFixed(1)+'" height="'+Math.max(0,hC).toFixed(1)+'" rx="4" fill="#4fc3f7" opacity=".85"/>';
    }

    const colorEt = d.esHoy ? '#4fc3f7' : '#9aa0a6';
    const pesoEt  = d.esHoy ? '700' : '400';
    etiquetas+='<text x="'+cx.toFixed(1)+'" y="'+(H-30)+'" text-anchor="middle" fill="'+colorEt+'" font-size="12" font-weight="'+pesoEt+'" font-family="inherit">'+d.label+'</text>';
    etiquetas+='<text x="'+cx.toFixed(1)+'" y="'+(H-14)+'" text-anchor="middle" fill="#6b7280" font-size="10" font-family="inherit">'+d.labelFull.split(' ')[1]+'</text>';

    bars+='<rect x="'+(cx-anchoGrupo/2).toFixed(1)+'" y="'+pT+'" width="'+anchoGrupo.toFixed(1)+'" height="'+innerH+'" fill="transparent" class="bar-hit" data-idx="'+i+'"/>';
  });

  gBars.innerHTML = bars + etiquetas;

  ChartDet.puntos = datos;
  ChartDet.escala = {px:null,py:pyBar,pL,pR,pT,pB,W,H,anchoGrupo,nDias};
  dibujarStats7d(calcularEnergia7d(ChartDet.crudo));
}

function calcularEnergia24h(puntos){
  let consumida=0, producida=0, comprada=0, vertida=0;
  for(let i=0;i<puntos.length-1;i++){
    const dtH = (puntos[i+1].ts - puntos[i].ts) / 3600000;
    if(dtH<=0 || dtH>1) continue;
    const p = puntos[i];
    consumida += (p.casa + p.coche) * dtH;
    producida += p.solar * dtH;
    if(p.red > 0)      comprada += p.red * dtH;
    else if(p.red < 0) vertida  += -p.red * dtH;
  }
  return {consumida, producida, comprada, vertida};
}

function calcularEnergia7d(filas){
  let producida=0, consumida=0, auto=0;
  filas.forEach(f=>{
    const s=+f.solar_kw||0, c=+f.casa_kw||0;
    producida += s;
    consumida += c;
    auto += Math.min(s,c);
  });
  const vertida  = Math.max(0, producida - auto);
  const comprada = Math.max(0, consumida - auto);
  return {consumida, producida, comprada, vertida};
}

function pintarStatsEnergia(energia, etiquetaRango, puntos){
  const el=$('chart-det-stats'); if(!el) return;
  const {consumida, producida, comprada, vertida} = energia;

  const bloque=(color,valor,texto)=>`
    <div class="stat">
      <span class="dot" style="background:${color}"></span>
      <div><b>${valor}</b><small>${texto}</small></div>
    </div>`;

  let html =
    bloque('#4fc3f7', consumida.toFixed(1)+' kWh', '🏠 Energía consumida · '+etiquetaRango) +
    bloque('#ef5350', comprada.toFixed(1)+' kWh',  '🔻 Comprada a la red · '+etiquetaRango);

  if(CONFIG.TIENE_SOLAR){
    html += bloque('#ffc107', producida.toFixed(1)+' kWh', '☀️ Energía producida · '+etiquetaRango) +
            bloque('#4caf50', vertida.toFixed(1)+' kWh',   '⬆️ Vertida a la red · '+etiquetaRango);
  }

  if(puntos && puntos.length > 0){
    const ultimo = puntos[puntos.length-1];
    const minsAtras = Math.round((Date.now() - ultimo.ts) / 60000);
    const txt = minsAtras < 2 ? 'ahora mismo'
              : minsAtras < 60 ? ('hace ' + minsAtras + ' min')
              : minsAtras < 1440 ? ('hace ' + Math.round(minsAtras/60) + ' h')
              : ('hace ' + Math.round(minsAtras/1440) + ' días');
    html += '<div style="grid-column:1/-1;font-size:11px;color:var(--td);text-align:right;margin-top:4px">'+
            '🕐 Última lectura: ' + ultimo.label + ' (' + txt + ') · ' + puntos.length + ' puntos</div>';
  }

  el.innerHTML = html;
}

function dibujarStats24h(energia, puntos){ pintarStatsEnergia(energia, 'hoy', puntos); }
function dibujarStats7d(energia){ pintarStatsEnergia(energia, '7 días'); }

/* ============================================================
   HOVER (Curva original)
   ============================================================ */
function initHoverChartDet(){
  const svg=$('chart-det'); if(!svg) return;
  const tooltip=$('chart-det-tooltip');
  svg.addEventListener('mousemove',e=>{
    if(!ChartDet.puntos||!ChartDet.escala) return;
    const rect=svg.getBoundingClientRect();
    const xVB=(e.clientX-rect.left)/rect.width*900;
    if(ChartDet.modo==='line') hover24h(xVB,e,rect);
    else hover7d(xVB,e,rect);
  });
  svg.addEventListener('mouseleave',()=>{
    const h=$('chart-det-hover'); if(h) h.style.display='none';
    if(tooltip) tooltip.classList.remove('show');
  });
}
function hover24h(xVB,evt,rect){
  const{px}=ChartDet.escala;
  let idx=0,dist=Infinity;
  ChartDet.puntos.forEach((p,i)=>{
    const d=Math.abs(px(p.min)-xVB);
    if(d<dist){dist=d;idx=i}
  });
  const p=ChartDet.puntos[idx];
  if(!p) return;
  const x=px(p.min);
  const hov=$('chart-det-hover'); hov.style.display='';
  const cr=$('det-cross');
  cr.setAttribute('x1',x); cr.setAttribute('x2',x);
  cr.setAttribute('y1',20); cr.setAttribute('y2',300);

  const{py}=ChartDet.escala;
  const setDot=(id,v,visible)=>{
    const el=$(id);
    if(!visible||v===null||v===undefined||v===0){el.style.display='none';return}
    el.style.display='';
    el.setAttribute('cx',x);
    el.setAttribute('cy',py(v));
  };
  setDot('det-dot-solar',p.solar, CONFIG.TIENE_SOLAR && Series.visible('solar'));
  setDot('det-dot-casa', p.casa,  Series.visible('casa'));
  setDot('det-dot-coche',p.coche, CONFIG.TIENE_COCHE && Series.visible('coche'));

  const tt=$('chart-det-tooltip'); if(!tt) return;
  const fmt=v=>(v===null||v===undefined)?'—':v.toFixed(2)+' kW';

  let html = '<div style="font-weight:600;color:#4fc3f7;margin-bottom:4px">'+p.label+'</div>';
  if(CONFIG.TIENE_SOLAR && Series.visible('solar')) html += '<div><span class="dot" style="background:#ffc107"></span>Solar<b>'+fmt(p.solar)+'</b></div>';
  if(Series.visible('casa'))  html += '<div><span class="dot" style="background:#4fc3f7"></span>Casa<b>'+fmt(p.casa)+'</b></div>';
  if(CONFIG.TIENE_COCHE && Series.visible('coche')) html += '<div><span class="dot" style="background:#b388ff"></span>Coche<b>'+fmt(p.coche)+'</b></div>';
  if(CONFIG.TIENE_SOLAR && Series.visible('venta') && p.red < -0.01){
    html += '<div><span class="dot" style="background:#ffeb3b"></span>Excedente<b>'+fmt(-p.red)+'</b></div>';
  }
  tt.innerHTML = html;
  tt.classList.add('show');
  posicionarTooltip(tt,evt,rect);
}
function hover7d(xVB,evt,rect){
  const{pL,pR,W,anchoGrupo,nDias}=ChartDet.escala;
  const rel = xVB - pL;
  let idx = Math.floor(rel/anchoGrupo);
  if(idx<0) idx=0; if(idx>=nDias) idx=nDias-1;
  const d=ChartDet.puntos[idx];
  if(!d) return;

  const cx = pL + anchoGrupo*(idx+0.5);
  const hov=$('chart-det-hover'); hov.style.display='';
  const cr=$('det-cross');
  cr.setAttribute('x1',cx); cr.setAttribute('x2',cx);
  cr.setAttribute('y1',20); cr.setAttribute('y2',280);

  ['det-dot-solar','det-dot-casa','det-dot-coche'].forEach(id=>{
    const e=$(id); if(e) e.style.display='none';
  });

  const tt=$('chart-det-tooltip'); if(!tt) return;
  const auto = Math.min(d.solar,d.casa);
  let html = '<div style="font-weight:600;color:#4fc3f7;margin-bottom:4px">'+d.labelFull+'</div>';
  if(CONFIG.TIENE_SOLAR && Series.visible('solar')) html += '<div><span class="dot" style="background:#ffc107"></span>Solar<b>'+d.solar.toFixed(2)+' kWh</b></div>';
  if(Series.visible('casa'))  html += '<div><span class="dot" style="background:#4fc3f7"></span>Casa<b>'+d.casa.toFixed(2)+' kWh</b></div>';
  if(CONFIG.TIENE_SOLAR && Series.visible('solar') && Series.visible('casa'))
    html += '<div style="border-top:1px solid #2a2f3a;margin-top:4px;padding-top:4px"><span class="dot" style="background:#b388ff"></span>Autoconsumo<b>'+auto.toFixed(2)+' kWh</b></div>';
  tt.innerHTML = html;
  tt.classList.add('show');
  posicionarTooltip(tt,evt,rect);
}
function posicionarTooltip(tt,evt,rect){
  const wrap=tt.parentElement.getBoundingClientRect();
  let left=(evt.clientX-wrap.left)+16;
  let top =(evt.clientY-wrap.top)-30;
  const ttW=200, ttH=130;
  if(left+ttW>wrap.width) left=left-ttW-30;
  if(left<0) left=10;
  if(top<0) top=10;
  if(top+ttH>wrap.height) top=wrap.height-ttH-10;
  tt.style.left=left+'px';
  tt.style.top =top+'px';
}

async function cargarChartDet(){
  try{
    let filas = [];
    if(ChartDet.rango==='24h'){
      filas = await leerLecturasHoras(26);
      console.log('[CHART] Filas 24h:', filas.length);

      if(filas.length === 0){
        console.warn('[CHART] Sin datos en 26h. Buscando últimas lecturas sin filtro de fecha...');
        filas = await leerUltimasLecturas(500);
        console.log('[CHART] Filas fallback:', filas.length);
      }
    } else {
      filas = await leerCurvaDias(7);
      console.log('[CHART] Filas 7d:', filas.length);
    }
    ChartDet.crudo = filas;
    dibujarChartDet();
  }catch(e){
    console.error('[CHART] Error cargando datos:', e.message);
    const svg=$('chart-det');
    if(svg){
      $('chart-det-grid').innerHTML='<text x="450" y="160" text-anchor="middle" fill="#ef5350" font-size="14">⚠️ Error cargando datos</text>'+
        '<text x="450" y="185" text-anchor="middle" fill="#9aa0a6" font-size="12">'+String(e.message||e).slice(0,80)+'</text>';
    }
  }
}
function setRango(r){
  ChartDet.rango=r;
  document.querySelectorAll('.range-btn').forEach(b=>{
    b.classList.toggle('active',b.dataset.rango===r);
  });
  cargarChartDet();
}

/* ============================================================
   BOTONES DE SERIES (Curva original)
   ============================================================ */
function initSerieBotones(){
  const cont = $('serie-btns');
  if(!cont) return;

  cont.querySelectorAll('.serie-btn').forEach(btn=>{
    const k = btn.dataset.serie;
    if((k==='solar'||k==='venta') && !CONFIG.TIENE_SOLAR){ btn.style.display=''; btn.style.opacity='.4'; btn.style.pointerEvents='none'; return; }
    if(k==='coche' && !CONFIG.TIENE_COCHE){ btn.style.display=''; btn.style.opacity='.4'; btn.style.pointerEvents='none'; return; }
    btn.classList.toggle('active', Series.visible(k));
    btn.addEventListener('click', ()=>{
      const activo = Series.toggle(k);
      btn.classList.toggle('active', activo);
      dibujarChartDet();
    });
  });
}

/* ============================================================
   BARRAS SEMANALES (Original)
   ============================================================ */
async function cargarSemana(){
  if(!CONFIG.TIENE_SOLAR) return;
  if(!$('bars-semana')) return;
  try{
    const filas=await leerCurvaDias(7);
    const porDia={};
    filas.forEach(f=>{
      const k=f.dia;
      if(!porDia[k]) porDia[k]={solar:0,casa:0};
      porDia[k].solar += (+f.solar_kw||0);
      porDia[k].casa  += (+f.casa_kw ||0);
    });
    const arr=[];
    for(let i=6;i>=0;i--){
      const d=new Date();
      d.setDate(d.getDate()-i);
      const key=fechaMadrid(d);
      const datos=porDia[key]||{solar:0,casa:0};
      arr.push({fecha:key,dia:d,solar:datos.solar,casa:datos.casa});
    }
    dibujarSemana(arr);
  }catch(e){
    console.warn('Error semana:',e.message);
  }
}
function dibujarSemana(arr){
  if(!CONFIG.TIENE_SOLAR) return;
  const el=$('bars-semana'); if(!el) return;
  const nombres=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const maxV=Math.max(1,...arr.map(d=>Math.max(d.solar,d.casa)));
  let totalProd=0,totalCons=0;
  el.innerHTML=arr.map(d=>{
    totalProd+=d.solar; totalCons+=d.casa;
    const hS=maxV>0?(d.solar/maxV*100):0;
    const hC=maxV>0?(d.casa /maxV*100):0;
    const esHoy=fechaMadrid(d.dia)===fechaMadrid(new Date());
    return '<div class="bar-group" title="'+d.fecha+'">' +
      '<div class="bar-pair">' +
        '<div class="bar solar" style="height:'+hS.toFixed(1)+'%"></div>' +
        '<div class="bar cons"  style="height:'+hC.toFixed(1)+'%"></div>' +
      '</div>' +
      '<div class="bar-day" '+(esHoy?'style="color:var(--a);font-weight:700"':'')+'>'+nombres[d.dia.getDay()]+'</div>' +
    '</div>';
  }).join('');
  setTxt('sem-prod',totalProd.toFixed(1)+' kWh');
  setTxt('sem-cons',totalCons.toFixed(1)+' kWh');
  const auto=totalCons>0?Math.round(Math.min(totalProd,totalCons)/totalCons*100):0;
  setTxt('sem-auto',auto+' %');
  setTxt('sem-ahorro',(Math.min(totalProd,totalCons)*0.15).toFixed(2)+' €');
}

/* ============================================================
   SLIDERS / COCHE (Original)
   ============================================================ */
['in-solar','in-casa'].forEach(id=>{
  const el=$(id);
  if(!el) return;
  el.addEventListener('input',()=>{
    if(CONFIG.USAR_DATOS_REALES) return;
    if(id==='in-solar')E.sol=+el.value;else E.casa=+el.value;
    pintaS(el);renderE();
  });
});
const cs=$('in-coche'); if(cs) cs.addEventListener('input',e=>{E.cocheDeseada=+e.target.value;pintaS(e.target)});
const btnAuto=$('btn-auto');
if(btnAuto) btnAuto.addEventListener('click',()=>{
  if(CONFIG.USAR_DATOS_REALES){alert('Estás en modo datos reales.');return}
});
function tCoche(el){
  el.classList.toggle('on');
  E.cocheOn=el.classList.contains('on');
  renderE();
}
function setModoCoche(m){
  E.cocheModo=m;
  toggleClass('modo-max','active',m==='max');
  toggleClass('modo-solar','active',m==='solar');
  renderE();
}

/* ============================================================
   NUEVA SECCIÓN: BALANCE ENERGÉTICO (Barras Apiladas)
   ============================================================ */
const ChartBalance = { rango: 'dia', datos: [], escala: null };

async function cargarBalance() {
  try {
    let vista = 'balance_diario';
    if (ChartBalance.rango === 'semana') vista = 'balance_semanal';
    if (ChartBalance.rango === 'anio') vista = 'balance_anual';

    const path = `${vista}?order=periodo.desc&limit=15`;
    const filas = await supaFetch(path);
    ChartBalance.datos = filas.reverse();
    dibujarBalance();
  } catch (e) {
    console.error('[BALANCE] Error:', e.message);
  }
}

function setRangoBalance(r) {
  ChartBalance.rango = r;
  document.querySelectorAll('.range-btn').forEach(b => {
    if(['dia', 'semana', 'anio'].includes(b.dataset.rango)) {
      b.classList.toggle('active', b.dataset.rango === r);
    }
  });
  cargarBalance();
}

function dibujarBalance() {
  const svg = $('chart-balance');
  if (!svg) return;
  const gGrid = $('chart-balance-grid');
  const gBars = $('chart-balance-bars');
  const tooltip = $('chart-balance-tooltip');
  const statsEl = $('chart-balance-stats');
  
  const datos = ChartBalance.datos;
  
  if (datos.length === 0) {
    gGrid.innerHTML = '<text x="450" y="170" text-anchor="middle" fill="#9aa0a6" font-size="14">Sin datos para este periodo</text>';
    gBars.innerHTML = '';
    statsEl.innerHTML = '';
    return;
  }

  const W = 900, H = 340, pL = 50, pR = 20, pT = 20, pB = 40;
  const innerW = W - pL - pR, innerH = H - pT - pB;
  
  let maxV = 1;
  datos.forEach(d => {
    const total = (d.consumo_red_kwh || 0) + (d.fv_consumida_kwh || 0);
    const totalGen = (d.fv_generada_kwh || 0); 
    maxV = Math.max(maxV, total, totalGen);
  });
  const yMax = Math.ceil(maxV * 1.1);

  let g = '';
  const pasos = 5;
  for (let i = 0; i <= pasos; i++) {
    const v = yMax * i / pasos;
    const y = pT + innerH * (1 - i / pasos);
    g += `<line class="grid-line" x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}"/>`;
    g += `<text class="ax-lbl" x="${pL - 8}" y="${y + 4}" text-anchor="end">${v.toFixed(1)}</text>`;
  }
  g += `<text class="ax-lbl" x="${pL - 8}" y="${pT - 4}" text-anchor="end">kWh</text>`;
  gGrid.innerHTML = g;

  const nDias = datos.length;
  const anchoGrupo = innerW / nDias;
  const anchoBarra = Math.min(40, anchoGrupo * 0.5);

  let bars = '';
  let etiquetas = '';
  
  const pyBar = v => pT + innerH * (1 - v / yMax);

  datos.forEach((d, i) => {
    const cx = pL + anchoGrupo * (i + 0.5);
    const xBar = cx - anchoBarra / 2;

    const vRed = d.consumo_red_kwh || 0;
    const vFVCons = d.fv_consumida_kwh || 0;
    
    const hRed = innerH * (vRed / yMax);
    const hFVCons = innerH * (vFVCons / yMax);
    
    const yRed = pT + innerH - hRed;
    const yFVCons = yRed - hFVCons;

    bars += `<rect x="${xBar.toFixed(1)}" y="${yRed.toFixed(1)}" width="${anchoBarra.toFixed(1)}" height="${Math.max(0, hRed).toFixed(1)}" rx="2" fill="url(#gRed)" class="bar-seg" data-idx="${i}" data-tipo="red"/>`;
    bars += `<rect x="${xBar.toFixed(1)}" y="${yFVCons.toFixed(1)}" width="${anchoBarra.toFixed(1)}" height="${Math.max(0, hFVCons).toFixed(1)}" rx="2" fill="url(#gFVCons)" class="bar-seg" data-idx="${i}" data-tipo="fvcons"/>`;

    const yGen = pyBar(d.fv_generada_kwh || 0);
    bars += `<circle cx="${cx.toFixed(1)}" cy="${yGen.toFixed(1)}" r="4" fill="#ffc107" stroke="#fff" stroke-width="1" class="bar-seg" data-idx="${i}" data-tipo="fvgen"/>`;

    let label = d.periodo;
    if (ChartBalance.rango === 'dia') label = d.periodo.split('-').slice(1).join('/');
    if (ChartBalance.rango === 'semana') label = d.periodo.replace('2026-', 'S');
    if (ChartBalance.rango === 'anio') label = d.periodo; 
    
    const colorEt = (i === nDias - 1) ? '#4fc3f7' : '#9aa0a6';
    const pesoEt = (i === nDias - 1) ? '700' : '400';
    etiquetas += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="${colorEt}" font-size="12" font-weight="${pesoEt}" font-family="inherit">${label}</text>`;
    
    bars += `<rect x="${(cx - anchoGrupo/2).toFixed(1)}" y="${pT}" width="${anchoGrupo.toFixed(1)}" height="${innerH}" fill="transparent" class="bar-hit" data-idx="${i}"/>`;
  });

  gBars.innerHTML = bars + etiquetas;
  ChartBalance.escala = { pL, pR, pT, pB, W, H, anchoGrupo, nDias, yMax, pyBar, innerH };

  let totalRed = 0, totalFVCons = 0, totalFVGen = 0, totalFVVend = 0;
  datos.forEach(d => {
    totalRed += (d.consumo_red_kwh || 0);
    totalFVCons += (d.fv_consumida_kwh || 0);
    totalFVGen += (d.fv_generada_kwh || 0);
    totalFVVend += (d.fv_vendida_kwh || 0);
  });

  const bloque = (color, valor, texto) => `
    <div class="stat">
      <span class="dot" style="background:${color}"></span>
      <div><b>${valor.toFixed(1)} kWh</b><small>${texto}</small></div>
    </div>`;

  statsEl.innerHTML = 
    bloque('#ef5350', totalRed, '🔻 Red (Consumida)') +
    bloque('#4caf50', totalFVCons, '☀️ FV (Consumida)') +
    bloque('#ffc107', totalFVGen, '☀️ FV (Generada)') +
    bloque('#8bc34a', totalFVVend, '⬆️ FV (Vendida)');
    
  initHoverBalance();
}

function initHoverBalance() {
  const svg = $('chart-balance');
  const tooltip = $('chart-balance-tooltip');
  if (!svg || !tooltip) return;

  svg.onmousemove = (e) => {
    if (!ChartBalance.datos || !ChartBalance.escala) return;
    const rect = svg.getBoundingClientRect();
    const xVB = (e.clientX - rect.left) / rect.width * 900;
    const { pL, pR, anchoGrupo, nDias } = ChartBalance.escala;

    let idx = Math.floor((xVB - pL) / anchoGrupo);
    if (idx < 0) idx = 0;
    if (idx >= nDias) idx = nDias - 1;

    const d = ChartBalance.datos[idx];
    if (!d) return;

    const cx = pL + anchoGrupo * (idx + 0.5);
    const hov = $('chart-balance-hover');
    hov.style.display = '';
    const cross = $('bal-cross');
    cross.setAttribute('x1', cx);
    cross.setAttribute('x2', cx);
    cross.setAttribute('y1', 20);
    cross.setAttribute('y2', 300);

    const fmt = v => (v || 0).toFixed(2) + ' kWh';
    let html = `<div style="font-weight:600;color:#4fc3f7;margin-bottom:4px">${d.periodo}</div>`;
    html += `<div><span class="dot" style="background:#ef5350"></span>Red consumida <b>${fmt(d.consumo_red_kwh)}</b></div>`;
    html += `<div><span class="dot" style="background:#4caf50"></span>FV consumida <b>${fmt(d.fv_consumida_kwh)}</b></div>`;
    html += `<div><span class="dot" style="background:#ffc107"></span>FV generada <b>${fmt(d.fv_generada_kwh)}</b></div>`;
    html += `<div><span class="dot" style="background:#8bc34a"></span>FV vendida <b>${fmt(d.fv_vendida_kwh)}</b></div>`;

    tooltip.innerHTML = html;
    tooltip.classList.add('show');

    const wrapRect = tooltip.parentElement.getBoundingClientRect();
    let left = (e.clientX - wrapRect.left) + 16;
    let top = (e.clientY - wrapRect.top) - 30;
    const ttW = 220, ttH = 140;
    if (left + ttW > wrapRect.width) left = left - ttW - 30;
    if (left < 0) left = 10;
    if (top < 0) top = 10;
    if (top + ttH > wrapRect.height) top = wrapRect.height - ttH - 10;

    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  };

  svg.onmouseleave = () => {
    const hov = $('chart-balance-hover');
    if (hov) hov.style.display = 'none';
    if (tooltip) tooltip.classList.remove('show');
  };
}

async function iniciarBalance() {
  cargarBalance();
  setInterval(cargarBalance, 300000);
}

/* ============================================================
   ARRANQUE
   ============================================================ */
function iniciarSupabase(){
  if(!CONFIG.USAR_DATOS_REALES) return;
  const b=$('btn-auto');
  if(b){b.textContent='🔄 Modo datos reales';b.style.opacity='.7'}

  aplicarVisibilidadSecciones();

  pollEstado();
  setInterval(pollEstado, CONFIG.SUPABASE.INTERVALO);

  cargarChartDet();
  setInterval(cargarChartDet, 60000);
  initHoverChartDet();

  iniciarBalance(); // ⬅️ AÑADIDO: inicia el balance por días/semanas/años

  if(CONFIG.TIENE_SOLAR){
    cargarSemana();
    setInterval(cargarSemana, 300000);
  }

  initSerieBotones();
}

pintaS($('in-solar'));
pintaS($('in-casa'));
pintaS($('in-coche'));
renderE();

if(CONFIG.USAR_DATOS_REALES) iniciarSupabase();