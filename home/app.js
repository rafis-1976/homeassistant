/* ============================================================
   APP.JS · Lógica de la interfaz (Con Chart.js y agrupación manual)
   ============================================================ */

const CONFIG = {
  USAR_DATOS_REALES: true,
  SUPABASE: {
    URL: SUPABASE_URL,
    KEY: SUPABASE_KEY,
    TABLA_ESTADO: 'estado_actual',
    TABLA_HIST:   'lecturas',
    VISTA_CURVA:  'curva_horaria',
    VISTA_BALANCE: 'balance_diario', // Usamos la diaria como fuente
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

const E={sol:0,casa:0,coche:0,cocheOn:false,cocheDeseada:7.4,cocheModo:'max',
  exp:0,imp:0,bat:65,energiaDiaKwh:0,kwhCoche:0};

async function supaFetch(path){
  const s=CONFIG.SUPABASE;
  if(!s.URL || !s.KEY) throw new Error('Supabase no configurado');
  return await supaFetchRaw(path, { method: 'GET' });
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

  let offset = 0;
  for(let p=0; p<MAX_PAGES; p++){
    const path = s.TABLA_HIST+'?select=ts,solar_w,casa_w,red_w,coche_w'+
                 '&ts=gte.'+encodeURIComponent(desdeIso)+
                 '&order=ts.desc&limit='+PAGE+'&offset='+offset;
    const filas = await supaFetch(path);
    if(!filas || !filas.length) break;
    todas.push(...filas);
    if(filas.length < PAGE) break;
    offset += PAGE;
  }
  return todas.reverse();
}

function pintaS(el){ if(!el)return; const a=+el.min,b=+el.max,v=+el.value; el.style.setProperty('--p',((v-a)/(b-a)*100)+'%'); }
function pFlujo(el,on,col,p){ if(!el)return;el.classList.toggle('on',on);if(!on)return; el.style.stroke=col;el.style.filter='drop-shadow(0 0 5px '+col+')'; el.style.animationDuration=Math.max(.5,1.5-p*.15).toFixed(2)+'s'; }
function setTxt(id,t){const e=$(id);if(e)e.textContent=t}
function addClass(id,c){const e=$(id);if(e)e.classList.add(c)}
function toggleClass(id,c,v){const e=$(id);if(e)e.classList.toggle(c,v)}

function aplicarVisibilidadSecciones(){
  if(!CONFIG.TIENE_SOLAR){
    const vSolar = $('v-solar'); if(vSolar) vSolar.textContent = '—';
    const vFron = $('v-fronius'); if(vFron) vFron.textContent = '—';
    ['f-solar','f-export','f-export-direct'].forEach(id=>{ const el=$(id); if(el){ el.classList.remove('on'); el.style.opacity='0.15'; } });
    const gSob = $('g-sobrante'); if(gSob){ gSob.classList.remove('excedente'); gSob.style.opacity='0.35'; }
    const vSob = $('v-sobrante'); if(vSob) vSob.textContent = '—';
    const vSub = $('v-sub-sobrante'); if(vSub) vSub.textContent = 'Sin instalación FV';
    const vExc = $('v-excedente'); if(vExc) vExc.style.display = 'none';
    document.querySelectorAll('.wire-export, .wire-lbl').forEach(el=>el.style.opacity='0.2');
    ['n-solar','n-fronius'].forEach(id=>{ const el=$(id); if(el) el.classList.remove('act'); });
    document.querySelectorAll('.grid .card').forEach(el=>{
      if(el.querySelector('#fron-prod')){
        el.style.opacity = '0.45';
        const badge = el.querySelector('#badge-fronius');
        if(badge){ badge.className='badge blue'; badge.textContent='Sin instalación'; }
        ['#fron-prod','#fron-hoy','#fron-temp'].forEach(s=>{const e=el.querySelector(s);if(e)e.textContent='—';});
      }
    });
    document.querySelectorAll('.ctrl').forEach(el=>{
      if(el.textContent.includes('Producción solar')){
        const inp = el.querySelector('input[type="range"]');
        if(inp){ inp.value = 0; inp.disabled = true; inp.style.opacity = '0.4'; }
        const lbl = el.querySelector('#lbl-solar'); if(lbl) lbl.textContent = '—';
      }
    });
  }

  if(!CONFIG.TIENE_COCHE){
    const vCoche = $('v-coche'); if(vCoche) vCoche.textContent = '—';
    const fCoche = $('f-coche'); if(fCoche){ fCoche.classList.remove('on'); fCoche.style.opacity='0.15'; }
    const nCoche = $('n-coche'); if(nCoche) nCoche.classList.remove('act');
    const cardCoche = $('card-coche');
    if(cardCoche){
      cardCoche.style.opacity = '0.45';
      const badge = cardCoche.querySelector('#badge-coche');
      if(badge){ badge.className = 'badge blue'; badge.textContent = 'Sin coche'; }
      ['#coche-pot','#coche-hoy'].forEach(s=>{const e=cardCoche.querySelector(s);if(e)e.textContent='—';});
      cardCoche.querySelectorAll('.mode-btn, .toggle').forEach(el=>{ el.style.pointerEvents = 'none'; el.style.opacity = '0.4'; });
    }
    document.querySelectorAll('.ctrl').forEach(el=>{
      if(el.textContent.includes('Coche')){
        const inp = el.querySelector('input[type="range"]');
        if(inp){ inp.value = 0; inp.disabled = true; inp.style.opacity = '0.4'; }
        const lbl = el.querySelector('#lbl-coche'); if(lbl) lbl.textContent = '—';
      }
    });
  }
}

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
    if(bf){ if(sol>.005){bf.className='badge green';bf.textContent='Produciendo'} else {bf.className='badge blue';bf.textContent='Standby'} }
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

function aplicarEstado(fila){
  if(!fila) return;
  const w=k=>{const v=parseFloat(fila[k]);return isNaN(v)?null:v/1000};
  const solar=w('solar_w'),casa=w('casa_w'),coche=w('coche_w'),red=w('red_w');

  if(CONFIG.TIENE_SOLAR){ if(solar!==null) E.sol=solar; } else { E.sol = 0; }
  if(casa!==null) E.casa=casa;
  if(CONFIG.TIENE_COCHE){
    if(coche!==null){ E.coche=coche; E.cocheOn=coche>0.005; const t=$('t-coche'); if(t) t.classList.toggle('on',E.cocheOn); }
  } else { E.coche = 0; E.cocheOn = false; }

  if(red!==null){
    if(CONFIG.SUPABASE.RED_POSITIVA_ES_EXPORT){ if(red>=0){E.exp=red;E.imp=0} else {E.exp=0;E.imp=-red} } 
    else { if(red>=0){E.imp=red;E.exp=0} else {E.imp=0;E.exp=-red} }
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
    if(f){aplicarEstado(f);}
  }catch(e){console.warn('Supabase:',e.message)}
}

/* ============================================================
   GRÁFICO 1: DÍA (Curva apilada con navegación de fechas)
   ============================================================ */
let chartDiaInstance = null;
let fechaGraficoActual = new Date();

function cambiarDia(delta) {
  fechaGraficoActual.setDate(fechaGraficoActual.getDate() + delta);
  cargarGraficoDia();
}

function cambiarFechaManual(fechaStr) {
  if (!fechaStr) return;
  fechaGraficoActual = new Date(fechaStr + 'T12:00:00');
  cargarGraficoDia();
}

async function cargarGraficoDia() {
  const canvas = $('canvas-dia');
  if (!canvas) return;

  try {
    const fechaStr = fechaMadrid(fechaGraficoActual);
    const hoyStr = fechaMadrid(new Date());
    
    const inputFecha = $('selector-fecha');
    if (inputFecha) inputFecha.value = fechaStr;
    
    const titulo = $('titulo-grafico-dia');
    if (titulo) {
      if (fechaStr === hoyStr) {
        titulo.textContent = "Consumo y producción (Hoy)";
      } else {
        const opciones = { day: 'numeric', month: 'short' };
        titulo.textContent = "Consumo y producción (" + fechaGraficoActual.toLocaleDateString('es-ES', opciones) + ")";
      }
    }

    const diffTiempo = new Date().getTime() - fechaGraficoActual.getTime();
    const horasAtras = (diffTiempo / (1000 * 3600)) + 24; 

    const filas = await leerLecturasHoras(horasAtras);
    
    const puntosDia = filas.filter(f => {
      const t = parseTs(f.ts);
      return t && fechaMadrid(t) === fechaStr;
    });

    const etiquetas = [];
    const dataCasa = [];
    const dataFVCons = [];
    const dataRedImp = [];

    puntosDia.forEach(f => {
      const t = parseTs(f.ts);
      const min = minutosMadrid(t);
      etiquetas.push(String(Math.floor(min/60)).padStart(2,'0') + ':' + String(min%60).padStart(2,'0'));
      
      const casa = (+f.casa_w || 0) + (+f.coche_w || 0);
      const solar = +f.solar_w || 0;
      const red = +f.red_w || 0;

      const fvCons = Math.min(casa, solar);
      const redImp = red > 0 ? red : 0;

      dataCasa.push(casa);
      dataFVCons.push(fvCons);
      dataRedImp.push(redImp);
    });

    let totCons = 0, totFVCons = 0, totFVGen = 0, totFVVend = 0;
    puntosDia.forEach(f => {
      const casa = (+f.casa_w || 0) + (+f.coche_w || 0);
      const solar = +f.solar_w || 0;
      const red = +f.red_w || 0;
      totCons += casa;
      totFVGen += solar;
      totFVCons += Math.min(casa, solar);
      totFVVend += Math.max(0, solar - casa);
    });

    actualizarStats('stats-dia', totCons, totFVCons, totFVGen, totFVVend);

    if (chartDiaInstance) chartDiaInstance.destroy();

    const ctx = canvas.getContext('2d');
    const gradientFV = ctx.createLinearGradient(0, 0, 0, 300);
    gradientFV.addColorStop(0, 'rgba(76, 175, 80, 0.9)');
    gradientFV.addColorStop(1, 'rgba(76, 175, 80, 0.4)');

    const gradientRed = ctx.createLinearGradient(0, 0, 0, 300);
    gradientRed.addColorStop(0, 'rgba(239, 83, 80, 0.9)');
    gradientRed.addColorStop(1, 'rgba(239, 83, 80, 0.4)');

    chartDiaInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels: etiquetas,
        datasets: [
          {
            label: 'Consumo',
            data: dataCasa,
            borderColor: '#0f172a',
            borderWidth: 2,
            fill: false,
            pointRadius: 0,
            tension: 0.3
          },
          {
            label: 'FV Consumida',
            data: dataFVCons,
            backgroundColor: gradientFV,
            borderColor: 'transparent',
            fill: 'origin',
            pointRadius: 0,
            tension: 0.3
          },
          {
            label: 'Red Consumida',
            data: dataRedImp,
            backgroundColor: gradientRed,
            borderColor: 'transparent',
            fill: 'origin',
            pointRadius: 0,
            tension: 0.3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${(ctx.raw/1000).toFixed(2)} kW`
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#9aa0a6', maxTicksLimit: 12 } },
          y: { 
            beginAtZero: true, 
            grid: { color: 'rgba(255,255,255,0.05)' }, 
            ticks: { color: '#9aa0a6', callback: v => (v/1000).toFixed(1) + ' kW' }
          }
        }
      }
    });

  } catch (e) {
    console.error('[GRAFICO DIA] Error:', e);
  }
}

/* ============================================================
   GRÁFICO 2: SEMANA / MES / AÑO (Agrupación manual desde balance_diario)
   ============================================================ */
let chartPeriodosInstance = null;
let rangoActual = 'mes';

async function cargarGraficoPeriodos() {
  const canvas = $('canvas-periodos');
  if (!canvas) return;

  try {
    // 1. Descargamos los datos diarios de los últimos 365 días
    // para tener suficiente histórico para agrupar por meses y años.
    const haceUnAno = new Date();
    haceUnAno.setDate(haceUnAno.getDate() - 365);
    const desdeStr = fechaMadrid(haceUnAno);
    
    // Llamamos a la vista diaria que sí tenemos segura
    const path = `${CONFIG.SUPABASE.VISTA_BALANCE}?periodo=gte.${desdeStr}&order=periodo.asc`;
    const filas = await supaFetch(path);

    // 2. Agrupar en el cliente según el rango
    const agrupado = {};
    
    filas.forEach(d => {
      let key = d.periodo; // formato YYYY-MM-DD
      let label = d.periodo;

      if (rangoActual === 'semana') {
        // Calcular semana ISO
        const date = new Date(d.periodo + 'T12:00:00');
        const day = date.getDay() || 7; // Lunes=1
        date.setDate(date.getDate() - day + 1);
        key = fechaMadrid(date); // Lunes de esa semana
        label = 'S' + getWeekNumber(new Date(d.periodo + 'T12:00:00'));
      } 
      else if (rangoActual === 'mes') {
        key = d.periodo.substring(0, 7); // YYYY-MM
        const [y, m] = key.split('-');
        label = new Date(y, m-1).toLocaleString('es-ES', { month: 'short' });
      }
      else if (rangoActual === 'anio') {
        key = d.periodo.substring(0, 4); // YYYY
        label = key;
      }

      if (!agrupado[key]) {
        agrupado[key] = {
          label: label,
          consumo: 0,
          fv_consumida: 0,
          fv_generada: 0,
          fv_vendida: 0
        };
      }

      // Sumamos los valores (redondeando a kWh para que no haya decimales infinitos)
      agrupado[key].consumo += (d.consumo_red_kwh || 0) + (d.fv_consumida_kwh || 0);
      agrupado[key].fv_consumida += (d.fv_consumida_kwh || 0);
      agrupado[key].fv_generada += (d.fv_generada_kwh || 0);
      agrupado[key].fv_vendida += (d.fv_vendida_kwh || 0);
    });

    // Convertir a array y limitar el número de barras (ej. últimos 12-15)
    const datos = Object.values(agrupado);
    const maxBarras = rangoActual === 'mes' ? 12 : 15;
    const datosRecortados = datos.slice(-maxBarras);

    const etiquetas = datosRecortados.map(d => d.label);
    const dataConsumo = datosRecortados.map(d => d.consumo);
    const dataFVCons = datosRecortados.map(d => d.fv_consumida);
    const dataFVGen = datosRecortados.map(d => d.fv_generada);
    const dataFVVend = datosRecortados.map(d => d.fv_vendida);

    // 3. Calcular totales para abajo
    let totCons = 0, totFVCons = 0, totFVGen = 0, totFVVend = 0;
    datosRecortados.forEach(d => {
      totCons += d.consumo;
      totFVCons += d.fv_consumida;
      totFVGen += d.fv_generada;
      totFVVend += d.fv_vendida;
    });
    actualizarStats('stats-periodos', totCons, totFVCons, totFVGen, totFVVend);

    // 4. Dibujar gráfico
    if (chartPeriodosInstance) chartPeriodosInstance.destroy();

    const ctx = canvas.getContext('2d');
    chartPeriodosInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: etiquetas,
        datasets: [
          { label: 'Consumo Total', data: dataConsumo, backgroundColor: '#ef5350', borderRadius: 2 },
          { label: 'FV Consumida', data: dataFVCons, backgroundColor: '#4caf50', borderRadius: 2 },
          { label: 'FV Generada', data: dataFVGen, backgroundColor: '#ffc107', borderRadius: 2 },
          { label: 'FV Vendida', data: dataFVVend, backgroundColor: '#8bc34a', borderRadius: 2 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { 
            position: 'bottom',
            labels: { color: '#e2e8f0', usePointStyle: true, boxWidth: 8 }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${ctx.raw.toFixed(2)} kWh`
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#9aa0a6' } },
          y: { 
            beginAtZero: true, 
            grid: { color: 'rgba(255,255,255,0.05)' }, 
            ticks: { color: '#9aa0a6', callback: v => v.toFixed(1) + ' kWh' }
          }
        }
      }
    });

  } catch (e) {
    console.error('[GRAFICO PERIODOS] Error:', e);
  }
}

// Helper para sacar la semana ISO
function getWeekNumber(d) {
  d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay()||7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1));
  return Math.ceil((((d - yearStart) / 86400000) + 1)/7);
}

function setRangoBalance(r) {
  rangoActual = r;
  document.querySelectorAll('.range-btn').forEach(b => {
    if(['semana', 'mes', 'anio'].includes(b.dataset.rango)) {
      b.classList.toggle('active', b.dataset.rango === r);
    }
  });
  cargarGraficoPeriodos();
}

function actualizarStats(idElemento, totCons, totFVCons, totFVGen, totFVVend) {
  const el = $(idElemento);
  if (!el) return;

  const bloque = (color, valor, texto) => `
    <div class="stat">
      <span class="dot" style="background:${color}"></span>
      <div><b>${valor.toFixed(1)} kWh</b><small>${texto}</small></div>
    </div>`;

  el.innerHTML = 
    bloque('#ef5350', totCons, 'Consumo Total') +
    bloque('#4caf50', totFVCons, 'FV Consumida') +
    bloque('#ffc107', totFVGen, 'FV Generada') +
    bloque('#8bc34a', totFVVend, 'FV Vendida');
}

/* ============================================================
   INIT
   ============================================================ */
function iniciarSupabase(){
  if(!CONFIG.USAR_DATOS_REALES) return;
  const b=$('btn-auto');
  if(b){b.textContent='🔄 Modo datos reales';b.style.opacity='.7'}

  aplicarVisibilidadSecciones();

  pollEstado();
  setInterval(pollEstado, CONFIG.SUPABASE.INTERVALO);

  cargarGraficoDia();
  cargarGraficoPeriodos();

  setInterval(cargarGraficoDia, 60000);
  setInterval(cargarGraficoPeriodos, 300000);
}

pintaS($('in-solar'));
pintaS($('in-casa'));
pintaS($('in-coche'));
renderE();

if(CONFIG.USAR_DATOS_REALES) iniciarSupabase();