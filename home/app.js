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
  const py=v=>pT+innerH*(1-(v-min