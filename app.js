'use strict';

/* =====================================================================
   Mi plan de gimnasio
   - Registro diario de series, repeticiones y peso por ejercicio.
   - Colores rojo → amarillo → verde según el progreso (Epley + volumen).
   - Guarda en el navegador y en tu hoja de Google (sin iniciar sesión; se descarga como Excel).
   ===================================================================== */

/* ---------- Configuración ---------- */
// Dirección de tu hoja de Google (Apps Script → Implementar → Aplicación web → URL que termina en /exec).
// Se puede probar otra con ?hoja=URL en el link.
const CONFIG = {
  urlGoogle: '',
};
{
  const otra = new URLSearchParams(location.search).get('hoja');
  if (otra && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(otra)) CONFIG.urlGoogle = otra;
  else if (otra && /^http:\/\/localhost(:\d+)?\//.test(otra)) CONFIG.urlGoogle = otra; // pruebas locales
}

const DIAS = [
  { id: 'lunes', nombre: 'Lunes', corto: 'Lun', offset: 0 },
  { id: 'martes', nombre: 'Martes', corto: 'Mar', offset: 1 },
  { id: 'miercoles', nombre: 'Miércoles', corto: 'Mié', offset: 2 },
  { id: 'jueves', nombre: 'Jueves', corto: 'Jue', offset: 3 },
  { id: 'viernes', nombre: 'Viernes', corto: 'Vie', offset: 4 },
];
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

const PLAN_POR_DEFECTO = {
  repsMin: 8,
  repsMax: 12,
  dias: {
    lunes: { grupo: 'Pierna', ejercicios: ['Abductores', 'Elevación de cuádriceps', 'Isquios con pesas'] },
    martes: { grupo: 'Bíceps y pecho', ejercicios: ['Curl de bíceps con mancuerna', 'Curl de bíceps en polea', 'Press inclinado en máquina', 'Press inclinado con mancuerna'] },
    miercoles: { grupo: 'Hombro, tríceps y espalda', ejercicios: ['Elevaciones laterales en polea', 'Hombro en pec deck', 'Tríceps en polea', 'Tríceps con barra', 'Espalda en barra', 'Espalda en máquina'] },
    jueves: { grupo: 'Pierna', igualA: 'lunes', ejercicios: [] },
    viernes: { grupo: 'Hombro, brazos, espalda y pecho', ejercicios: ['Elevaciones laterales en polea', 'Hombro en pec deck', 'Tríceps en polea', 'Curl de bíceps en polea', 'Espalda en barra', 'Press inclinado en máquina'] },
  },
};

const ESCALA_SESION = 5;      // ±5 % → color pleno (rojo / verde)
const ESCALA_TENDENCIA = 10;  // ±10 % en 4 semanas → color pleno
const ESCALA_VOLUMEN = 10;    // ±10 % de volumen semanal
const UMBRAL = 1;             // |puntaje| < 1 % → "Mantienes"

const LS = {
  reg: 'gym.registros.v1',
  plan: 'gym.plan.v1',
  cola: 'gym.cola.v1',          // cambios que faltan subir a la hoja
  planPend: 'gym.planPendiente',
};

const params = new URLSearchParams(location.search);
const state = {
  demo: params.has('demo'),
  plan: null,
  registros: [],
  idx: new Map(),
  porEj: new Map(),
  puntajes: new Map(),
  semana: null,
  diaId: 'lunes',
  ejSel: null,
  metrica: 'volumen',
  sucio: false,
  urlHoja: '',
  charts: {},
  cola: Promise.resolve(),
};

/* ---------- Utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const aISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const deISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const sumarDias = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const lunesDe = d => sumarDias(d, -((d.getDay() + 6) % 7));
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaCorta = s => { const d = deISO(s); return `${d.getDate()} ${MESES[d.getMonth()]}`; };
const fechaLarga = s => { const d = deISO(s); return `${d.getDate()} de ${MESES_LARGOS[d.getMonth()]}`; };
const fmt = n => Number(n).toLocaleString('es-PE', { maximumFractionDigits: 2 });
const fmtInt = n => Math.round(n).toLocaleString('es-PE');
const signo = (p, dec = 1) => `${p > 0.05 ? '+' : p < -0.05 ? '−' : '±'}${Math.abs(p).toFixed(dec)}%`;
const suma = a => a.reduce((x, y) => x + y, 0);
const prom = a => (a.length ? suma(a) / a.length : null);
const clave = r => `${r.fecha}|${r.ejercicio}`;
const diaPorId = id => DIAS.find(d => d.id === id);
const ordenDia = id => { const i = DIAS_SEMANA.indexOf(id); return i < 0 ? 9 : (i + 6) % 7; };
const nombreCorto = id => diaPorId(id)?.corto ?? (id ? id.slice(0, 3) : '');
const nombreDia = id => diaPorId(id)?.nombre ?? id;
const hoyISO = () => aISO(new Date());
const num = v => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
const sinAcentos = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/* ---------- Series de cada ejercicio ---------- */
// Cada serie se guarda aparte (reps y peso pueden cambiar de una serie a otra).
// Los registros antiguos solo tienen series × reps × peso: se leen como N series iguales.
const seriesDe = r => (Array.isArray(r.porSerie) && r.porSerie.length
  ? r.porSerie
  : Array.from({ length: r.series || 0 }, () => ({ reps: r.reps, peso: r.peso })));
// Resumen que usan las gráficas: cuántas series, la más pesada y sus reps.
function resumir(porSerie) {
  const peso = Math.max(...porSerie.map(s => s.peso));
  const reps = Math.max(...porSerie.filter(s => s.peso === peso).map(s => s.reps));
  return { series: porSerie.length, reps, peso };
}
const repsPromedio = r => prom(seriesDe(r).map(s => s.reps)) ?? 0;
// Un solo valor si todas las series coinciden; si no, "10/9/8".
const juntar = (vals, f = v => v) => (vals.every(v => v === vals[0]) ? f(vals[0]) : vals.map(f).join('/'));
// "3 × 10 con 40 kg" · "10, 9, 8 reps con 40 kg" · "10 × 40 kg, 8 × 45 kg"
function textoSeries(r) {
  const ss = seriesDe(r);
  if (!ss.length) return '';
  const mismoPeso = ss.every(s => s.peso === ss[0].peso);
  if (mismoPeso && ss.every(s => s.reps === ss[0].reps)) return `${ss.length} × ${ss[0].reps} con ${fmt(ss[0].peso)} kg`;
  if (mismoPeso) return `${ss.map(s => s.reps).join(', ')} reps con ${fmt(ss[0].peso)} kg`;
  return ss.map(s => `${s.reps} × ${fmt(s.peso)} kg`).join(', ');
}
// Para la hoja de Google y el CSV: "10x40;9x40;8x35"
const porSerieATexto = ss => ss.map(s => `${s.reps}x${s.peso}`).join(';');
function leerPorSerie(v) {
  const lista = Array.isArray(v)
    ? v
    : String(v ?? '').split(';').map(t => t.trim()).filter(Boolean).map(t => {
      const m = t.match(/^(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)$/i);
      return m ? { reps: +m[1], peso: Number(m[2].replace(',', '.')) } : null;
    });
  const ok = lista
    .map(s => s && { reps: Number(s.reps), peso: Number(s.peso) })
    .filter(s => s && Number.isInteger(s.reps) && s.reps > 0 && s.peso >= 0);
  return ok.length && ok.length === lista.length ? ok : null;
}

/* ---------- Métricas (con base en estudios) ---------- */
// Epley (1985): 1RM ≈ peso × (1 + reps / 30), con la mejor serie de la sesión
const e1rmSerie = s => (s.peso > 0 ? s.peso * (1 + s.reps / 30) : s.reps);
const e1rm = r => Math.max(0, ...seriesDe(r).map(e1rmSerie));
// Volumen de carga: suma de reps × peso de cada serie (= series × reps × peso si todas son iguales)
const volumen = r => suma(seriesDe(r).map(s => s.reps * (s.peso > 0 ? s.peso : 1)));
const pct = (a, b) => (b ? ((a - b) / b) * 100 : 0);
// Puntaje de la sesión vs. la vez anterior del mismo ejercicio
function puntaje(act, ant) {
  if (!act || !ant) return null;
  return 0.7 * pct(e1rm(act), e1rm(ant)) + 0.3 * pct(volumen(act), volumen(ant));
}

/* ---------- Escala de color rojo → amarillo → verde ---------- */
const ANCLAS = [[0, 70, 54], [41, 96, 53], [128, 89, 36]]; // hsl: rojo, amarillo, verde
function hslDe(p, rango) {
  const t = Math.max(-1, Math.min(1, p / rango));
  const [a, b, u] = t < 0 ? [ANCLAS[0], ANCLAS[1], t + 1] : [ANCLAS[1], ANCLAS[2], t];
  return a.map((v, i) => v + (b[i] - v) * u);
}
function colorDe(p, rango = ESCALA_SESION) {
  if (p == null || Number.isNaN(p)) return null;
  const [h, s, l] = hslDe(p, rango);
  return `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;
}
function hslARgb(h, s, l) {
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
function luminancia([r, g, b]) {
  const c = v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}
function tintaSobre(p, rango = ESCALA_SESION) {
  if (p == null) return 'var(--ink)';
  const [h, s, l] = hslDe(p, rango);
  const lum = luminancia(hslARgb(h, s / 100, l / 100));
  return 1.05 / (lum + 0.05) >= 3 ? '#ffffff' : '#111111';
}
function estado(p) {
  if (p == null) return { icono: '●', texto: 'Primera vez' };
  if (p >= UMBRAL) return { icono: '▲', texto: 'Progresas' };
  if (p <= -UMBRAL) return { icono: '▼', texto: 'Bajaste' };
  return { icono: '■', texto: 'Mantienes' };
}
function chipHTML(p, { rango = ESCALA_SESION, texto, mostrarNum = true, clase = '', titulo = '' } = {}) {
  const e = estado(p);
  const c = colorDe(p, rango);
  const style = c ? `--c:${c};--ci:${tintaSobre(p, rango)}` : '';
  const numero = p != null && mostrarNum ? ` <span class="num">${signo(p)}</span>` : '';
  return `<span class="chip ${clase}" style="${style}"${titulo ? ` title="${esc(titulo)}"` : ''}><i aria-hidden="true">${e.icono}</i>${esc(texto ?? e.texto)}${numero}</span>`;
}

/* ---------- Plan / rutina ---------- */
function normalizarPlan(p) {
  const base = JSON.parse(JSON.stringify(PLAN_POR_DEFECTO));
  if (!p || typeof p !== 'object' || !p.dias) return base;
  const out = {
    repsMin: Math.max(1, Math.round(+p.repsMin || base.repsMin)),
    repsMax: Math.max(1, Math.round(+p.repsMax || base.repsMax)),
    dias: {},
  };
  if (out.repsMax < out.repsMin) [out.repsMin, out.repsMax] = [out.repsMax, out.repsMin];
  for (const d of DIAS) {
    const x = p.dias[d.id] || base.dias[d.id];
    out.dias[d.id] = {
      grupo: String(x.grupo || ''),
      ...(x.igualA && x.igualA !== d.id ? { igualA: x.igualA } : {}),
      ejercicios: Array.isArray(x.ejercicios) ? x.ejercicios.map(e => String(e).trim()).filter(Boolean) : [],
    };
  }
  return out;
}
function ejerciciosDe(diaId) {
  const d = state.plan.dias[diaId];
  if (!d) return [];
  if (d.igualA && state.plan.dias[d.igualA]) return state.plan.dias[d.igualA].ejercicios;
  return d.ejercicios;
}
function todosLosEjercicios() {
  const set = new Set();
  for (const d of DIAS) ejerciciosDe(d.id).forEach(e => set.add(e));
  for (const e of state.porEj.keys()) set.add(e);
  return [...set];
}

/* ---------- Datos ---------- */
function analizar() {
  state.registros.sort((a, b) => a.fecha.localeCompare(b.fecha) || ordenDia(a.dia) - ordenDia(b.dia) || a.ejercicio.localeCompare(b.ejercicio));
  state.idx = new Map();
  state.porEj = new Map();
  state.puntajes = new Map();
  for (const r of state.registros) {
    state.idx.set(clave(r), r);
    if (!state.porEj.has(r.ejercicio)) state.porEj.set(r.ejercicio, []);
    const lista = state.porEj.get(r.ejercicio);
    state.puntajes.set(clave(r), puntaje(r, lista[lista.length - 1]));
    lista.push(r);
  }
}
function anteriorA(ej, fecha) {
  let res = null;
  for (const r of state.porEj.get(ej) || []) { if (r.fecha < fecha) res = r; else break; }
  return res;
}
const historialHasta = (ej, fecha) => (state.porEj.get(ej) || []).filter(r => r.fecha <= fecha);
const fechaDe = diaId => aISO(sumarDias(state.semana, diaPorId(diaId).offset));

function tendencia(ej) {
  const lista = state.porEj.get(ej) || [];
  if (lista.length < 2) return null;
  const ult = lista[lista.length - 1];
  const limite = aISO(sumarDias(deISO(ult.fecha), -28));
  const ventana = lista.filter(r => r.fecha >= limite);
  const primero = ventana.length >= 2 ? ventana[0] : lista[lista.length - 2];
  return pct(e1rm(ult), e1rm(primero));
}

// Doble progresión (ACSM 2009): al llegar al tope del rango, subir 2–10 % la carga.
function sugerencia(ultimo, hist) {
  const { repsMin, repsMax } = state.plan;
  // Se sube de peso cuando TODAS las series con el peso más alto llegan al tope: se usa la que menos reps hizo.
  const ult = { ...ultimo, reps: Math.min(...seriesDe(ultimo).filter(s => s.peso === ultimo.peso).map(s => s.reps)) };
  if (!(ult.peso > 0)) {
    return ult.reps >= repsMax ? `Llegaste a ${ult.reps} reps: agrega peso o una serie más.` : `Busca +1 repetición por serie (meta: ${repsMax}).`;
  }
  const paso = ult.peso < 20 ? 1 : 2.5;
  const redondear = x => Math.round(x / paso) * paso;
  const n = hist.length;
  if (n >= 3) {
    const p1 = puntaje(hist[n - 1], hist[n - 2]);
    const p2 = puntaje(hist[n - 2], hist[n - 3]);
    if (p1 <= -UMBRAL && p2 <= -UMBRAL) {
      return `Dos sesiones bajando: descansa bien o baja a ~${fmt(redondear(ult.peso * 0.9))} kg y vuelve a subir.`;
    }
  }
  if (ult.reps >= repsMax) {
    let nuevo = redondear(ult.peso * 1.05);
    if (nuevo <= ult.peso) nuevo = ult.peso + paso;
    return `Llegaste a ${ult.reps} reps: sube a ~${fmt(nuevo)} kg y vuelve a ${repsMin} reps.`;
  }
  if (ult.reps < repsMin - 2) {
    return `Muy pesado para ${repsMin}–${repsMax} reps: baja a ~${fmt(redondear(ult.peso * 0.9))} kg.`;
  }
  return `Mantén ${fmt(ult.peso)} kg y busca +1 rep por serie (meta: ${repsMax}).`;
}

/* ---------- Almacenamiento local ---------- */
function cargarLocal() {
  try { state.registros = JSON.parse(localStorage.getItem(LS.reg) || '[]'); } catch { state.registros = []; }
  try { state.plan = normalizarPlan(JSON.parse(localStorage.getItem(LS.plan) || 'null')); } catch { state.plan = normalizarPlan(null); }
}
function guardarLocal() {
  if (state.demo) return;
  localStorage.setItem(LS.reg, JSON.stringify(state.registros));
  localStorage.setItem(LS.plan, JSON.stringify(state.plan));
}
// Cola de cambios pendientes: así nada se pierde si no hay internet.
function cola() {
  try { const c = JSON.parse(localStorage.getItem(LS.cola)); if (c && c.poner && c.quitar) return c; } catch { /* vacía */ }
  return { poner: {}, quitar: [] };
}
const guardarCola = c => localStorage.setItem(LS.cola, JSON.stringify(c));
function hayPendientes() {
  const c = cola();
  return Object.keys(c.poner).length > 0 || c.quitar.length > 0 || localStorage.getItem(LS.planPend) === '1';
}
function upsert(r) {
  const k = clave(r);
  state.registros = state.registros.filter(x => clave(x) !== k);
  state.registros.push(r);
  if (state.demo) return;
  const c = cola();
  c.poner[k] = r;
  c.quitar = c.quitar.filter(x => x !== k);
  guardarCola(c);
}
function quitar(r) {
  const k = clave(r);
  state.registros = state.registros.filter(x => clave(x) !== k);
  if (state.demo) return;
  const c = cola();
  delete c.poner[k];
  if (!c.quitar.includes(k)) c.quitar.push(k);
  guardarCola(c);
}
function aplicarColaA(lista) {
  const c = cola();
  const m = new Map(lista.map(r => [clave(r), r]));
  c.quitar.forEach(k => m.delete(k));
  Object.values(c.poner).forEach(r => m.set(clave(r), r));
  return [...m.values()];
}
function normalizarRegistro(r) {
  const fecha = normalizarFecha(r && r.fecha);
  const ejercicio = String((r && r.ejercicio) || '').trim();
  const porSerie = leerPorSerie(r && r.porSerie);
  const { series, reps, peso } = porSerie
    ? resumir(porSerie)
    : { series: Number(r && r.series), reps: Number(r && r.reps), peso: Number(r && r.peso) };
  if (!fecha || !ejercicio || !(series > 0) || !(reps > 0) || !(peso >= 0)) return null;
  let dia = sinAcentos(r.dia || '');
  if (!DIAS_SEMANA.includes(dia)) dia = DIAS_SEMANA[deISO(fecha).getDay()];
  return { fecha, dia, ejercicio, series, reps, peso, ...(porSerie ? { porSerie } : {}) };
}

/* ---------- CSV (se abre con Excel) ---------- */
const CABECERA = ['fecha', 'dia', 'ejercicio', 'series', 'repeticiones', 'peso_kg', 'detalle_series'];
function registrosACsv(lista) {
  const celda = v => { const s = String(v); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const filas = [...lista]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || ordenDia(a.dia) - ordenDia(b.dia) || a.ejercicio.localeCompare(b.ejercicio))
    .map(r => [r.fecha, r.dia, r.ejercicio, r.series, r.reps, r.peso, r.porSerie ? porSerieATexto(r.porSerie) : ''].map(celda).join(','));
  return [CABECERA.join(','), ...filas].join('\n') + '\n';
}
function parsearCsv(texto) {
  texto = texto.replace(/^﻿/, '');
  const primera = texto.split(/\r?\n/, 1)[0] || '';
  const sep = primera.includes(';') && !primera.includes(',') ? ';' : ',';
  const filas = [];
  let fila = [], campo = '', comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false; } else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter(f => f.some(x => x.trim() !== ''));
}
function normalizarFecha(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}
function csvARegistros(texto) {
  const filas = parsearCsv(texto);
  if (!filas.length) return [];
  const cab = filas[0].map(h => sinAcentos(h));
  const col = (...nombres) => cab.findIndex(h => nombres.includes(h));
  const iF = col('fecha'), iD = col('dia'), iE = col('ejercicio');
  const iS = col('series'), iR = col('repeticiones', 'reps'), iP = col('peso_kg', 'peso', 'peso (kg)');
  const iDet = col('detalle_series', 'detalle');
  if ([iF, iE, iS, iR, iP].some(i => i < 0)) throw new Error('El CSV necesita las columnas: fecha, dia, ejercicio, series, repeticiones, peso_kg');
  const out = [];
  for (const f of filas.slice(1)) {
    const fecha = normalizarFecha(f[iF]);
    const ejercicio = String(f[iE] || '').trim();
    const porSerie = iDet >= 0 ? leerPorSerie(f[iDet]) : null;
    const { series, reps, peso } = porSerie ? resumir(porSerie) : { series: num(f[iS]), reps: num(f[iR]), peso: num(f[iP]) };
    if (!fecha || !ejercicio || !(series > 0) || !(reps > 0) || !(peso >= 0)) continue;
    let dia = iD >= 0 ? sinAcentos(f[iD]) : '';
    if (!DIAS_SEMANA.includes(dia)) dia = DIAS_SEMANA[deISO(fecha).getDay()];
    out.push({ fecha, dia, ejercicio, series, reps, peso, ...(porSerie ? { porSerie } : {}) });
  }
  return out;
}

/* ---------- Hoja de Google (leer y guardar, sin iniciar sesión) ---------- */
async function leerGoogle() {
  const sep = CONFIG.urlGoogle.includes('?') ? '&' : '?';
  const r = await fetch(`${CONFIG.urlGoogle}${sep}t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`La hoja respondió ${r.status}`);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'La hoja respondió con un error');
  return j;
}
async function enviarGoogle(datos) {
  // text/plain evita el "preflight" de CORS, que Apps Script no responde.
  const r = await fetch(CONFIG.urlGoogle, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(datos) });
  if (!r.ok) throw new Error(`La hoja respondió ${r.status}`);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'La hoja respondió con un error');
  return j;
}
function errorAmigable(e) {
  if (e instanceof TypeError) return 'No se pudo conectar con tu hoja de Google (¿sin internet?). Lo guardado queda en este dispositivo y se sube después.';
  return e.message || 'No se pudo conectar con tu hoja de Google.';
}

async function sincronizar() {
  if (state.demo) { setSync('demo'); return; }
  if (!CONFIG.urlGoogle) { setSync('sinHoja'); return; }
  setSync('cargando');
  try {
    const j = await leerGoogle();
    state.urlHoja = j.hoja || '';
    state.registros = aplicarColaA((j.registros || []).map(normalizarRegistro).filter(Boolean));
    if (j.plan && localStorage.getItem(LS.planPend) !== '1') state.plan = normalizarPlan(j.plan);
    analizar();
    guardarLocal();
    render({ conservarDia: state.sucio });
    renderConexion();
    encolarSubida();
  } catch (e) {
    console.warn(e);
    setSync('error', errorAmigable(e));
  }
}
function encolarSubida() {
  state.cola = state.cola.then(subirCambios).catch(e => {
    console.warn(e);
    setSync('error', errorAmigable(e));
  });
  return state.cola;
}
async function subirCambios() {
  if (state.demo) return;
  if (!CONFIG.urlGoogle) { setSync('sinHoja'); return; }
  if (!hayPendientes()) { setSync('ok'); return; }
  setSync('guardando');
  for (let vuelta = 0; vuelta < 3 && hayPendientes(); vuelta++) {
    const c = cola();
    const poner = Object.values(c.poner), quitarK = [...c.quitar];
    if (poner.length || quitarK.length) {
      await enviarGoogle({ accion: 'cambios', poner, quitar: quitarK });
      // Saca de la cola solo lo que se envió (pudo cambiar mientras tanto).
      const c2 = cola();
      for (const r of poner) if (JSON.stringify(c2.poner[clave(r)]) === JSON.stringify(r)) delete c2.poner[clave(r)];
      c2.quitar = c2.quitar.filter(k => !quitarK.includes(k));
      guardarCola(c2);
    }
    if (localStorage.getItem(LS.planPend) === '1') {
      await enviarGoogle({ accion: 'plan', plan: state.plan });
      localStorage.setItem(LS.planPend, '0');
    }
  }
  setSync(hayPendientes() ? 'error' : 'ok', hayPendientes() ? 'Quedaron cambios por subir; se reintentará.' : '');
}
function setSync(tipo, detalle = '') {
  const t = {
    demo: ['var(--s1)', 'Modo ejemplo'],
    cargando: ['var(--axis)', 'Cargando…'],
    guardando: ['var(--warn)', 'Guardando…'],
    ok: ['var(--good)', 'Guardado en tu hoja de Google'],
    sinHoja: ['var(--warn)', 'Guardado solo en este dispositivo'],
    error: ['var(--crit)', 'Sin conexión: guardado en este dispositivo'],
  }[tipo];
  const el = $('#sync');
  el.innerHTML = `<i class="punto" style="background:${t[0]}"></i>${t[1]}`;
  el.title = detalle || t[1];
  state.syncTipo = tipo;
  state.syncDetalle = detalle;
}

/* ---------- Render ---------- */
function render({ conservarDia = false } = {}) {
  renderSemana();
  renderResumen();
  if (!conservarDia) renderDia();
  renderGraficaDia();
  renderTimeline();
  renderProgreso();
}

function renderSemana() {
  const ini = state.semana, fin = sumarDias(ini, 4);
  $('#semTitulo').textContent = `Semana del ${ini.getDate()} ${MESES[ini.getMonth()]} al ${fin.getDate()} ${MESES[fin.getMonth()]}`;
  const hoy = hoyISO();
  $('#dias').innerHTML = DIAS.map(d => {
    const f = aISO(sumarDias(ini, d.offset));
    const ejs = ejerciciosDe(d.id);
    const hechos = ejs.filter(e => state.idx.has(`${f}|${e}`));
    const p = prom(hechos.map(e => state.puntajes.get(`${f}|${e}`)).filter(x => x != null));
    const activo = d.id === state.diaId;
    const color = colorDe(p);
    return `<button type="button" role="tab" class="dia-tab ${activo ? 'activo' : ''} ${f === hoy ? 'hoy' : ''}" data-dia="${d.id}" aria-selected="${activo}">
      <span class="dt-nombre">${d.nombre}</span>
      <span class="dt-fecha">${fechaCorta(f)}${f === hoy ? ' · hoy' : ''}</span>
      <span class="dt-grupo">${esc(state.plan.dias[d.id].grupo)}</span>
      <span class="dt-estado">${hechos.length
        ? `<i class="punto" style="${color ? `background:${color}` : ''}"></i>${hechos.length}/${ejs.length} · ${estado(p).texto}`
        : '<i class="punto vacio"></i>Sin registrar'}</span>
    </button>`;
  }).join('');
}

function renderResumen() {
  const ini = aISO(state.semana), fin = aISO(sumarDias(state.semana, 6));
  const sem = state.registros.filter(r => r.fecha >= ini && r.fecha <= fin);
  const diasHechos = new Set(sem.map(r => r.fecha)).size;
  const diasSem = new Set(sem.map(r => r.dia));
  const pIni = aISO(sumarDias(state.semana, -7)), pFin = aISO(sumarDias(state.semana, -1));
  const prev = state.registros.filter(r => r.fecha >= pIni && r.fecha <= pFin && diasSem.has(r.dia));
  const vol = suma(sem.map(volumen)), volPrev = suma(prev.map(volumen));
  const dVol = vol && volPrev ? pct(vol, volPrev) : null;
  const ps = sem.map(r => state.puntajes.get(clave(r))).filter(p => p != null);
  const suben = ps.filter(p => p >= UMBRAL).length, bajan = ps.filter(p => p <= -UMBRAL).length;
  let mejor = null;
  for (const r of sem) { const p = state.puntajes.get(clave(r)); if (p != null && (!mejor || p > mejor.p)) mejor = { r, p }; }
  const pasada = aISO(sumarDias(state.semana, 4)) < hoyISO();
  const faltan = 5 - Math.min(5, diasHechos);
  const tiles = [
    { lbl: 'Días entrenados', val: `${diasHechos} de 5`, sub: faltan === 0 ? '¡Semana completa!' : pasada ? `${faltan} sin registrar` : `Faltan ${faltan}` },
    { lbl: 'Volumen total', val: vol ? `${fmtInt(vol)} kg` : '—', sub: dVol != null ? chipHTML(dVol, { rango: ESCALA_VOLUMEN, texto: 'vs. anterior', titulo: 'Comparado con los mismos días de la semana anterior' }) : 'Sin semana anterior para comparar' },
    { lbl: 'Ejercicios que progresan', val: ps.length ? `${suben} de ${ps.length}` : '—', sub: ps.length ? `${bajan} bajaron · ${ps.length - suben - bajan} se mantienen` : 'Registra para comparar' },
    { lbl: 'Mejor progreso', val: mejor ? esc(mejor.r.ejercicio) : '—', chico: true, sub: mejor ? chipHTML(mejor.p) : '' },
  ];
  $('#resumen').innerHTML = tiles.map(t => `<div class="tile">
      <div class="tile-lbl">${t.lbl}</div>
      <div class="tile-val ${t.chico ? 'chico' : ''}">${t.val}</div>
      <div class="tile-sub">${t.sub}</div>
    </div>`).join('');
}

function renderDia() {
  state.sucio = false;
  const d = diaPorId(state.diaId);
  const fecha = fechaDe(d.id);
  const pd = state.plan.dias[d.id];
  $('#diaTitulo').textContent = `${d.nombre} ${fechaLarga(fecha)}`;
  $('#diaGrupo').textContent = pd.grupo + (pd.igualA ? ` · misma rutina que el ${nombreDia(pd.igualA).toLowerCase()}` : '');
  $('#msgGuardar').textContent = '';
  const ejs = ejerciciosDe(d.id);
  if (!ejs.length) {
    $('#ejercicios').innerHTML = '<div class="vacio-msg">Este día no tiene ejercicios. Agrégalos en ⚙ Ajustes → Rutina.</div>';
    $('#diaEstado').innerHTML = '';
    return;
  }
  $('#ejercicios').innerHTML = ejs.map(ej => tarjetaEjercicio(ej, fecha)).join('');
  const hechos = ejs.filter(e => state.idx.has(`${fecha}|${e}`));
  const p = prom(hechos.map(e => state.puntajes.get(`${fecha}|${e}`)).filter(x => x != null));
  $('#diaEstado').innerHTML = hechos.length ? chipHTML(p, { texto: `${hechos.length}/${ejs.length} · ${estado(p).texto}`, titulo: 'Promedio del día' }) : '';
}

function tarjetaEjercicio(ej, fecha) {
  const hoy = state.idx.get(`${fecha}|${ej}`);
  const prev = anteriorA(ej, fecha);
  const hist = historialHasta(ej, fecha);
  const ult = hist[hist.length - 1];
  const sug = ult ? sugerencia(ult, hist) : `Primera vez: elige un peso con el que llegues a ${state.plan.repsMin}–${state.plan.repsMax} repeticiones.`;
  const chip = hoy ? chipHTML(state.puntajes.get(clave(hoy))) : '';
  const filas = hoy ? seriesDe(hoy).map((s, i) => filaSerie(i, s, sugeridaSerie(prev, i))) : [filaSerie(0, {}, sugeridaSerie(prev, 0))];
  return `<article class="ej" data-ej="${esc(ej)}">
    <div class="ej-cab"><h3>${esc(ej)}</h3><span data-chip>${chip}</span></div>
    <p class="ej-ultima">${prev
      ? `Anterior (${nombreCorto(prev.dia)} ${fechaCorta(prev.fecha)}): <b>${esc(textoSeries(prev))}</b>`
      : 'Sin sesiones anteriores'}</p>
    <div class="ej-cuerpo">
      <div class="ej-series">
        <div class="series-cab" aria-hidden="true"><span>Serie</span><span>Reps</span><span>Peso kg</span><span></span></div>
        <div class="series" data-series>${filas.join('')}</div>
        <div class="series-acciones">
          <button type="button" class="btn btn-agregar-serie">+ Agregar serie</button>
          ${prev && !hoy ? '<button type="button" class="btn btn-repetir" title="Copiar las series de la sesión anterior">↺ Igual que la anterior</button>' : ''}
        </div>
      </div>
      <div class="ej-graf">${sparkline(hist)}</div>
    </div>
    <p class="ej-sug">💡 ${esc(sug)}</p>
  </article>`;
}
// Lo que se muestra en gris en una serie vacía: la misma serie de la sesión anterior.
function sugeridaSerie(prev, i) {
  if (!prev) return { reps: state.plan.repsMin, peso: '' };
  const ss = seriesDe(prev);
  return ss[Math.min(i, ss.length - 1)];
}
function filaSerie(i, s = {}, ph = {}) {
  const n = i + 1;
  return `<div class="serie">
    <span class="serie-n" aria-hidden="true">${n}</span>
    <input name="reps" type="number" inputmode="numeric" min="1" max="100" step="1" value="${s.reps ?? ''}" placeholder="${ph.reps ?? ''}" aria-label="Repeticiones de la serie ${n}">
    <input name="peso" type="number" inputmode="decimal" min="0" max="999" step="0.25" value="${s.peso ?? ''}" placeholder="${ph.peso ?? ''}" aria-label="Peso en kg de la serie ${n}">
    <button type="button" class="btn-quitar-serie" title="Quitar esta serie" aria-label="Quitar la serie ${n}">✕</button>
  </div>`;
}
function agregarSerie(card) {
  const cont = $('[data-series]', card);
  const filas = $$('.serie', cont);
  // El peso suele repetirse entre series: se copia el de la serie anterior (se puede cambiar).
  const pesoAnt = filas.length ? num($('[name=peso]', filas[filas.length - 1]).value) : null;
  const prev = anteriorA(card.dataset.ej, fechaDe(state.diaId));
  cont.insertAdjacentHTML('beforeend', filaSerie(filas.length, { peso: Number.isFinite(pesoAnt) ? pesoAnt : undefined }, sugeridaSerie(prev, filas.length)));
  $('.serie:last-child [name=reps]', cont).focus();
}
function quitarSerie(card, fila) {
  fila.remove();
  $$('.serie', card).forEach((f, i) => {
    const n = i + 1;
    $('.serie-n', f).textContent = n;
    $('[name=reps]', f).setAttribute('aria-label', `Repeticiones de la serie ${n}`);
    $('[name=peso]', f).setAttribute('aria-label', `Peso en kg de la serie ${n}`);
    $('.btn-quitar-serie', f).setAttribute('aria-label', `Quitar la serie ${n}`);
  });
  ($('.btn-agregar-serie', card)).focus();
}
function copiarAnterior(card) {
  const prev = anteriorA(card.dataset.ej, fechaDe(state.diaId));
  if (!prev) return;
  $('[data-series]', card).innerHTML = seriesDe(prev).map((s, i) => filaSerie(i, s, s)).join('');
}

function sparkline(hist) {
  if (hist.length < 2) return '<div class="spark-vacio">La gráfica aparece desde tu 2.ª sesión</div>';
  const pts = hist.slice(-10);
  const W = 300, H = 62, px = 8, py = 8;
  const vs = pts.map(r => r.peso);
  let min = Math.min(...vs), max = Math.max(...vs);
  if (min === max) { min -= 1; max += 1; }
  const x = i => px + (i * (W - 2 * px)) / (pts.length - 1);
  const y = v => H - py - ((v - min) / (max - min)) * (H - 2 * py);
  const d = pts.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r.peso).toFixed(1)}`).join('');
  const puntos = pts.map((r, i) => {
    const c = colorDe(state.puntajes.get(clave(r))) || 'var(--neutral)';
    return `<circle cx="${x(i).toFixed(1)}" cy="${y(r.peso).toFixed(1)}" r="4.5" style="fill:${c}"><title>${fechaCorta(r.fecha)}: ${textoSeries(r)}</title></circle>`;
  }).join('');
  const a = pts[0], b = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Peso de las últimas ${pts.length} sesiones: de ${fmt(a.peso)} a ${fmt(b.peso)} kg">
      <path class="spark-linea" d="${d}"/>${puntos}
    </svg><small>Peso: ${fmt(a.peso)} → ${fmt(b.peso)} kg · últimas ${pts.length} sesiones</small>`;
}

/* ---------- Gráficas (Chart.js) ---------- */
function tema() {
  const cs = getComputedStyle(document.documentElement);
  const v = n => cs.getPropertyValue(n).trim();
  return {
    ink: v('--ink'), ink2: v('--ink-2'), line: v('--line'), axis: v('--axis'),
    surface: v('--surface'), neutral: v('--neutral'),
    series: [1, 2, 3, 4, 5, 6, 7, 8].map(i => v(`--s${i}`)),
  };
}
function opcionesBase(t) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 250 },
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 6, right: 8 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: t.surface, titleColor: t.ink2, bodyColor: t.ink, borderColor: t.line, borderWidth: 1,
        padding: 10, boxPadding: 4, usePointStyle: true, bodyFont: { weight: '600' },
        filter: item => item.parsed.y != null && !Number.isNaN(item.parsed.y),
      },
    },
    scales: {
      x: { grid: { display: false }, border: { color: t.axis }, ticks: { color: t.ink2, font: { size: 11 }, maxRotation: 0, autoSkipPadding: 10 } },
      y: { grid: { color: t.line }, border: { display: false }, ticks: { color: t.ink2, font: { size: 11 } } },
    },
  };
}
function grafica(id, config, vacioMsg) {
  const canvas = document.getElementById(id);
  const box = canvas.parentElement;
  state.charts[id]?.destroy();
  delete state.charts[id];
  box.querySelector('.grafica-vacia')?.remove();
  if (!config || !window.Chart) {
    canvas.hidden = true;
    const msg = !window.Chart && config ? 'No se pudo cargar la librería de gráficas (¿sin internet?).' : vacioMsg;
    box.insertAdjacentHTML('beforeend', `<div class="grafica-vacia">${esc(msg)}</div>`);
    return;
  }
  canvas.hidden = false;
  state.charts[id] = new Chart(canvas, config);
}

function renderGraficaDia() {
  const d = diaPorId(state.diaId);
  $('#graficaDiaTitulo').textContent = `Cómo van tus ${d.nombre.toLowerCase()}`;
  const ejs = ejerciciosDe(d.id);
  const lista = state.registros.filter(r => r.dia === d.id && ejs.includes(r.ejercicio));
  const fechas = [...new Set(lista.map(r => r.fecha))].sort().slice(-10);
  const t = tema();
  $('#leyendaDia').innerHTML = fechas.length >= 2
    ? ejs.map((ej, i) => `<span><i style="background:${t.series[i % 8]}"></i>${esc(ej)}</span>`).join('')
    : '';
  if (fechas.length < 2) {
    grafica('graficaDia', null, `Registra al menos dos ${d.nombre.toLowerCase()} para ver cómo vas.`);
    return;
  }
  const datasets = ejs.map((ej, i) => {
    const regs = fechas.map(f => state.idx.get(`${f}|${ej}`) || null);
    const base = regs.find(Boolean);
    return {
      label: ej,
      data: regs.map(r => (r && base ? +pct(e1rm(r), e1rm(base)).toFixed(1) : null)),
      _regs: regs,
      borderColor: t.series[i % 8], backgroundColor: t.series[i % 8],
      borderWidth: 2, tension: 0.25, spanGaps: true,
      pointRadius: 4, pointHoverRadius: 6, pointBorderColor: t.surface, pointBorderWidth: 2,
    };
  });
  const o = opcionesBase(t);
  o.scales.y.ticks.callback = v => `${v > 0 ? '+' : ''}${v}%`;
  o.scales.y.grid.color = ctx => (ctx.tick && ctx.tick.value === 0 ? t.axis : t.line);
  o.plugins.tooltip.callbacks = {
    title: items => (items[0] ? `${d.nombre} ${fechaLarga(fechas[items[0].dataIndex])}` : ''),
    label: ctx => {
      const r = ctx.dataset._regs[ctx.dataIndex];
      return r ? ` ${signo(ctx.parsed.y)}  ${ctx.dataset.label} · ${textoSeries(r)}` : '';
    },
  };
  grafica('graficaDia', { type: 'line', data: { labels: fechas.map(fechaCorta), datasets }, options: o });
}

function renderTimeline() {
  const semanas = [];
  for (let i = 9; i >= 0; i--) semanas.push(sumarDias(state.semana, -7 * i));
  const selISO = aISO(state.semana);
  const ejs = todosLosEjercicios();
  const datosSemana = (ej, lun) => {
    const ini = aISO(lun), fin = aISO(sumarDias(lun, 6));
    return (state.porEj.get(ej) || []).filter(r => r.fecha >= ini && r.fecha <= fin);
  };
  const celda = (ej, lun) => {
    const lista = datosSemana(ej, lun);
    const sel = aISO(lun) === selISO ? ' hm-sel' : '';
    if (!lista.length) return `<td class="hm-vacia${sel}" title="Sin registro">·</td>`;
    const p = prom(lista.map(r => state.puntajes.get(clave(r))).filter(x => x != null));
    const ult = lista[lista.length - 1];
    const bg = colorDe(p) || 'var(--neutral)';
    const detalle = lista.map(r => `${nombreCorto(r.dia)} ${fechaCorta(r.fecha)}: ${textoSeries(r)}`).join('\n');
    const titulo = `${ej}\n${detalle}\n${p == null ? 'Primera vez' : `${signo(p)} → ${estado(p).texto}`}`;
    return `<td class="${sel.trim()}"><button type="button" class="hm-celda" data-ej="${esc(ej)}" style="background:${bg};color:${tintaSobre(p)}" title="${esc(titulo)}">${fmt(ult.peso)}<span class="hm-ico" aria-hidden="true">${estado(p).icono}</span></button></td>`;
  };
  const filaProm = semanas.map(lun => {
    const ini = aISO(lun), fin = aISO(sumarDias(lun, 6));
    const ps = state.registros.filter(r => r.fecha >= ini && r.fecha <= fin).map(r => state.puntajes.get(clave(r))).filter(x => x != null);
    const sel = ini === selISO ? ' hm-sel' : '';
    if (!ps.length) return `<td class="hm-vacia${sel}">·</td>`;
    const p = prom(ps);
    return `<td class="${sel.trim()}"><span class="hm-celda" style="background:${colorDe(p)};color:${tintaSobre(p)};cursor:default" title="Promedio de la semana: ${signo(p)}">${signo(p, 1)}</span></td>`;
  }).join('');
  $('#timeline').innerHTML = `
    <thead><tr><th></th>${semanas.map(l => `<th class="${aISO(l) === selISO ? 'sel' : ''}">${fechaCorta(aISO(l))}</th>`).join('')}</tr></thead>
    <tbody>
      <tr class="prom"><th scope="row">Promedio semanal</th>${filaProm}</tr>
      ${ejs.map(ej => `<tr><th scope="row" title="${esc(ej)}">${esc(ej)}</th>${semanas.map(l => celda(ej, l)).join('')}</tr>`).join('')}
    </tbody>`;
  // En pantallas angostas, mostrar primero las semanas más recientes.
  const sc = $('.hm-scroll');
  sc.scrollLeft = sc.scrollWidth;
}

function renderProgreso() {
  const ejs = todosLosEjercicios();
  $('#multiples').innerHTML = ejs.map(ej => {
    const lista = state.porEj.get(ej) || [];
    const ult = lista[lista.length - 1];
    const tend = tendencia(ej);
    const activo = ej === state.ejSel ? ' activo' : '';
    return `<button type="button" class="mini${activo}" data-ej="${esc(ej)}">
      <span class="mini-cab"><span class="mini-nombre" title="${esc(ej)}">${esc(ej)}</span>${tend != null ? chipHTML(tend, { rango: ESCALA_TENDENCIA, texto: '', titulo: 'Tendencia de fuerza estimada en 4 semanas' }) : ''}</span>
      <span class="mini-dato">${ult ? `Última: ${esc(textoSeries(ult))}` : 'Aún sin registros'}</span>
      ${lista.length >= 2 ? sparkline(lista).replace(/<small>.*<\/small>/, '') : '<span class="spark-vacio">Sin gráfica todavía</span>'}
    </button>`;
  }).join('');
  renderDetalle();
}

function renderDetalle() {
  const ejs = todosLosEjercicios();
  if (!state.ejSel || !ejs.includes(state.ejSel)) state.ejSel = ejerciciosDe(state.diaId)[0] || ejs[0] || null;
  const sel = $('#selEjercicio');
  sel.innerHTML = ejs.map(ej => `<option value="${esc(ej)}"${ej === state.ejSel ? ' selected' : ''}>${esc(ej)}</option>`).join('');
  $$('.mini').forEach(m => m.classList.toggle('activo', m.dataset.ej === state.ejSel));
  $$('#segMetrica button').forEach(b => b.classList.toggle('activo', b.dataset.m === state.metrica));
  const ej = state.ejSel;
  const lista = (state.porEj.get(ej) || []).slice(-24);
  const todas = state.porEj.get(ej) || [];
  $('#detTitulo').textContent = ej || 'Sin ejercicios';
  const ult = todas[todas.length - 1];
  $('#detSub').textContent = ult
    ? `${todas.length} sesiones desde el ${fechaLarga(todas[0].fecha)} · Próxima vez: ${sugerencia(ult, todas)}`
    : 'Todavía no registras este ejercicio.';

  const t = tema();
  const labels = lista.map(r => `${nombreCorto(r.dia)} ${fechaCorta(r.fecha)}`);
  // 1) Peso por sesión: puntos coloreados por progreso
  if (lista.length >= 1) {
    const o = opcionesBase(t);
    o.scales.y.grace = '20%';
    o.scales.y.ticks.maxTicksLimit = 6;
    o.scales.y.ticks.callback = v => `${fmt(v)} kg`;
    o.plugins.tooltip.callbacks = {
      label: ctx => {
        const r = lista[ctx.dataIndex];
        const p = state.puntajes.get(clave(r));
        return [` ${textoSeries(r)}`, ` ${p == null ? 'Primera vez' : `${signo(p)} ${estado(p).texto}`}`];
      },
    };
    grafica('graficaPeso', {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Peso', data: lista.map(r => r.peso),
          borderColor: t.series[0], borderWidth: 2, tension: 0.2,
          pointRadius: 5, pointHoverRadius: 7, pointBorderColor: t.surface, pointBorderWidth: 2,
          pointBackgroundColor: lista.map(r => colorDe(state.puntajes.get(clave(r))) || t.neutral),
        }],
      },
      options: o,
    });
  } else {
    grafica('graficaPeso', null, 'Sin datos todavía.');
  }
  // 2) Métrica elegida (una sola escala por gráfica)
  const met = {
    volumen: { titulo: 'Volumen (reps × kg de cada serie)', f: volumen, u: v => `${fmtInt(v)} kg` },
    series: { titulo: 'Series por sesión', f: r => r.series, u: v => `${fmt(v)}` },
    reps: { titulo: 'Repeticiones por serie (promedio)', f: r => Math.round(repsPromedio(r) * 10) / 10, u: v => `${fmt(v)}` },
    e1rm: { titulo: '1RM estimado (Epley)', f: e1rm, u: v => `${fmt(Math.round(v * 10) / 10)} kg` },
  }[state.metrica];
  $('#metTitulo').textContent = met.titulo;
  if (lista.length >= 1) {
    const o = opcionesBase(t);
    o.scales.y.beginAtZero = state.metrica !== 'e1rm';
    o.scales.y.ticks.callback = v => met.u(v);
    o.plugins.tooltip.callbacks = { label: ctx => ` ${met.u(ctx.parsed.y)}` };
    grafica('graficaMetrica', {
      type: state.metrica === 'e1rm' ? 'line' : 'bar',
      data: {
        labels,
        datasets: [{
          label: met.titulo, data: lista.map(met.f),
          backgroundColor: t.series[0], borderColor: t.series[0], borderWidth: state.metrica === 'e1rm' ? 2 : 0,
          borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', maxBarThickness: 26,
          pointRadius: 3.5, pointBackgroundColor: t.series[0], pointBorderColor: t.surface, pointBorderWidth: 2, tension: 0.2,
        }],
      },
      options: o,
    });
  } else {
    grafica('graficaMetrica', null, 'Sin datos todavía.');
  }
  // 3) Tabla (lo mismo que las gráficas, sin depender del mouse)
  const filas = [...todas].reverse();
  $('#tablaDet').innerHTML = `
    <thead><tr><th>Fecha</th><th class="izq">Día</th><th>Series</th><th>Reps</th><th>Peso</th><th>Volumen</th><th>1RM est.</th><th class="izq">Cambio</th><th></th></tr></thead>
    <tbody>${filas.map(r => {
      const p = state.puntajes.get(clave(r));
      return `<tr>
        <td>${fechaCorta(r.fecha)} ${deISO(r.fecha).getFullYear()}</td><td class="izq">${nombreDia(r.dia)}</td>
        <td>${r.series}</td><td>${juntar(seriesDe(r).map(s => s.reps))}</td><td>${juntar(seriesDe(r).map(s => s.peso), fmt)} kg</td><td>${fmtInt(volumen(r))} kg</td>
        <td>${fmt(Math.round(e1rm(r) * 10) / 10)} kg</td><td class="izq">${chipHTML(p)}</td>
        <td><button type="button" class="btn-borrar" data-clave="${esc(clave(r))}" title="Borrar esta sesión" aria-label="Borrar sesión del ${fechaCorta(r.fecha)}">🗑</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="9" class="izq">Sin sesiones.</td></tr>'}</tbody>`;
}

/* ---------- Acciones ---------- */
function leerCampos(card) {
  // Las filas que quedaron en blanco no cuentan.
  const llenas = $$('.serie', card)
    .map(f => ({ reps: num($('[name=reps]', f).value), peso: num($('[name=peso]', f).value) }))
    .filter(s => s.reps != null || s.peso != null);
  const porSerie = llenas.filter(s => Number.isInteger(s.reps) && s.reps > 0 && s.peso != null && s.peso >= 0);
  const vacio = llenas.length === 0;
  const valido = !vacio && porSerie.length === llenas.length;
  return { porSerie, vacio, valido, ...(valido ? resumir(porSerie) : {}) };
}
function alEscribir(ev) {
  const card = ev.target.closest('.ej');
  if (!card) return;
  state.sucio = true;
  const ej = card.dataset.ej;
  const fecha = fechaDe(state.diaId);
  const v = leerCampos(card);
  const slot = $('[data-chip]', card);
  if (v.valido) {
    const prev = anteriorA(ej, fecha);
    slot.innerHTML = chipHTML(prev ? puntaje(v, prev) : null, { clase: 'sin-guardar', titulo: 'Sin guardar todavía' });
  } else {
    slot.innerHTML = '';
  }
  $('#msgGuardar').textContent = 'Tienes cambios sin guardar.';
}
function guardarDia() {
  const diaId = state.diaId;
  const fecha = fechaDe(diaId);
  let cambios = 0;
  const incompletos = [];
  for (const card of $$('#ejercicios .ej')) {
    const ej = card.dataset.ej;
    const v = leerCampos(card);
    const existe = state.idx.get(`${fecha}|${ej}`);
    if (v.vacio) {
      if (existe) { quitar(existe); cambios++; }
      continue;
    }
    if (!v.valido) { incompletos.push(ej); continue; }
    if (existe && porSerieATexto(seriesDe(existe)) === porSerieATexto(v.porSerie)) continue;
    upsert({ fecha, dia: diaId, ejercicio: ej, series: v.series, reps: v.reps, peso: v.peso, porSerie: v.porSerie });
    cambios++;
  }
  if (incompletos.length) {
    $('#msgGuardar').textContent = `Completa reps y peso de cada serie en: ${incompletos.join(', ')}.`;
    if (!cambios) return;
  }
  if (!cambios) { $('#msgGuardar').textContent = 'No hay cambios que guardar.'; return; }
  aplicarCambios();
  $('#msgGuardar').textContent = state.demo
    ? 'Guardado solo en esta vista (modo ejemplo).'
    : CONFIG.urlGoogle ? 'Guardado ✓ Subiendo a tu hoja…' : 'Guardado en este dispositivo.';
}
function aplicarCambios() {
  analizar();
  render();
  if (state.demo) return;
  guardarLocal();
  encolarSubida().then(() => {
    if (state.syncTipo === 'ok' && /Subiendo/.test($('#msgGuardar').textContent)) $('#msgGuardar').textContent = 'Guardado en tu hoja de Google ✓';
    if (state.syncTipo === 'error') $('#msgGuardar').textContent = 'Sin conexión: quedó guardado en este dispositivo y se sube solo cuando vuelva el internet.';
  });
}
function seleccionarEjercicio(ej, desplazar = false) {
  state.ejSel = ej;
  renderDetalle();
  if (desplazar) $('#detalle').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function confirmarSalida() {
  return !state.sucio || confirm('Tienes cambios sin guardar en este día. ¿Salir sin guardar?');
}

/* ---------- Ajustes ---------- */
function abrirAjustes() {
  renderConexion();
  $('#msgExcel').textContent = '';
  $('#msgPlan').textContent = '';
  renderEditorPlan();
  $('#ajustes').showModal();
}
function renderEditorPlan(plan = state.plan) {
  $('#editorPlan').innerHTML = `
    <div class="reps-fila">
      <label>Repeticiones mínimas<input type="number" id="pRepsMin" min="1" max="50" value="${plan.repsMin}"></label>
      <label>Repeticiones máximas<input type="number" id="pRepsMax" min="1" max="50" value="${plan.repsMax}"></label>
    </div>
    ${DIAS.map(d => {
      const x = plan.dias[d.id];
      const igual = !!x.igualA;
      const lista = igual ? (plan.dias[x.igualA]?.ejercicios || []) : x.ejercicios;
      return `<fieldset data-dia="${d.id}">
        <legend>${d.nombre}</legend>
        <label>Grupo muscular<input name="grupo" value="${esc(x.grupo)}"></label>
        ${d.id !== 'lunes' ? `<label class="check"><input type="checkbox" name="igual" ${igual && x.igualA === 'lunes' ? 'checked' : ''}> Igual que el lunes</label>` : ''}
        <label>Ejercicios (uno por línea)<textarea name="ejs" rows="${Math.max(3, lista.length + 1)}" ${igual ? 'disabled' : ''}>${esc(lista.join('\n'))}</textarea></label>
      </fieldset>`;
    }).join('')}`;
}
function leerEditorPlan() {
  const plan = { repsMin: +$('#pRepsMin').value, repsMax: +$('#pRepsMax').value, dias: {} };
  for (const fs of $$('#editorPlan fieldset')) {
    const id = fs.dataset.dia;
    const igual = $('[name=igual]', fs)?.checked;
    plan.dias[id] = {
      grupo: $('[name=grupo]', fs).value.trim(),
      ...(igual ? { igualA: 'lunes' } : {}),
      ejercicios: igual ? [] : $('[name=ejs]', fs).value.split('\n').map(s => s.trim()).filter(Boolean),
    };
  }
  return normalizarPlan(plan);
}
function guardarPlan(plan, aviso) {
  state.plan = plan;
  state.ejSel = null;
  analizar();
  render();
  $('#txtRango').textContent = `${state.plan.repsMin}–${state.plan.repsMax}`;
  if (state.demo) { $('#msgPlan').textContent = 'Rutina cambiada solo en esta vista (modo ejemplo).'; return; }
  guardarLocal();
  localStorage.setItem(LS.planPend, '1');
  $('#msgPlan').textContent = aviso;
  encolarSubida();
}
/* ---------- Estado de la conexión con la hoja ---------- */
function renderConexion() {
  const t = state.demo
    ? 'Modo ejemplo: no se guarda nada.'
    : !CONFIG.urlGoogle
      ? 'Todavía no está conectada la hoja de Google: lo que registres queda en este dispositivo y se subirá cuando se conecte.'
      : state.syncTipo === 'error'
        ? state.syncDetalle
        : '✓ Todo lo que registras se guarda en tu hoja de Google y se ve igual en cualquier celular o computadora. Nadie tiene que iniciar sesión.';
  $('#estadoConexion').textContent = t;
  const a = $('#lnkHoja');
  a.hidden = !state.urlHoja;
  if (state.urlHoja) a.href = state.urlHoja;
  const pie = $('#lnkCsv');
  if (pie && state.urlHoja) pie.href = state.urlHoja;
}

/* ---------- Excel / CSV ---------- */
function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function cargarSheetJS() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    s.onload = res;
    s.onerror = () => rej(new Error('No se pudo cargar el generador de Excel (¿sin internet?).'));
    document.head.appendChild(s);
  });
}
async function descargarExcel() {
  $('#msgExcel').textContent = 'Preparando Excel…';
  try {
    await cargarSheetJS();
    const X = window.XLSX;
    const registro = state.registros.map(r => {
      const p = state.puntajes.get(clave(r));
      return {
        Fecha: r.fecha, Día: nombreDia(r.dia), Ejercicio: r.ejercicio,
        Series: r.series, Repeticiones: juntar(seriesDe(r).map(s => s.reps)), 'Peso (kg)': juntar(seriesDe(r).map(s => s.peso)),
        'Volumen (kg)': volumen(r), '1RM estimado (kg)': Math.round(e1rm(r) * 10) / 10,
        'Cambio vs. anterior (%)': p == null ? '' : Math.round(p * 10) / 10, Estado: estado(p).texto,
      };
    });
    const resumen = todosLosEjercicios().map(ej => {
      const l = state.porEj.get(ej) || [];
      const u = l[l.length - 1];
      const tnd = tendencia(ej);
      return {
        Ejercicio: ej, Sesiones: l.length, 'Última fecha': u?.fecha ?? '', 'Último peso (kg)': u?.peso ?? '',
        'Últimas series': u ? textoSeries(u) : '',
        'Tendencia 4 semanas (%)': tnd == null ? '' : Math.round(tnd * 10) / 10,
        'Próxima vez': u ? sugerencia(u, l) : '',
      };
    });
    const rutina = DIAS.flatMap(d => ejerciciosDe(d.id).map((ej, i) => ({ Día: d.nombre, Grupo: state.plan.dias[d.id].grupo, Orden: i + 1, Ejercicio: ej })));
    const wb = X.utils.book_new();
    const hoja = (filas, anchos) => { const ws = X.utils.json_to_sheet(filas); ws['!cols'] = anchos.map(w => ({ wch: w })); return ws; };
    X.utils.book_append_sheet(wb, hoja(registro, [11, 11, 30, 8, 13, 10, 13, 17, 22, 12]), 'Registro');
    X.utils.book_append_sheet(wb, hoja(resumen, [30, 9, 13, 16, 20, 22, 60]), 'Resumen');
    X.utils.book_append_sheet(wb, hoja(rutina, [11, 30, 7, 30]), 'Rutina');
    X.writeFile(wb, `plan-gimnasio-${hoyISO()}.xlsx`);
    $('#msgExcel').textContent = 'Excel descargado ✓';
  } catch (e) {
    $('#msgExcel').textContent = e.message;
  }
}
function descargarCsv() {
  descargar(`registro-gimnasio-${hoyISO()}.csv`, '﻿' + registrosACsv(state.registros), 'text/csv;charset=utf-8');
  $('#msgExcel').textContent = 'CSV descargado ✓';
}
async function importarCsv(file) {
  try {
    const nuevos = csvARegistros(await file.text());
    if (!nuevos.length) { $('#msgExcel').textContent = 'El archivo no tiene filas válidas.'; return; }
    if (!confirm(`Se importarán ${nuevos.length} filas. Si una fecha y ejercicio ya existen, se reemplazan. ¿Continuar?`)) return;
    nuevos.forEach(upsert);
    aplicarCambios();
    $('#msgExcel').textContent = `Importadas ${nuevos.length} filas ✓`;
  } catch (e) {
    $('#msgExcel').textContent = e.message;
  }
}

/* ---------- Datos de ejemplo (?demo) ---------- */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function generarDemo() {
  const rnd = mulberry32(20261213);
  const base = {
    'Abductores': [35, 5], 'Elevación de cuádriceps': [30, 5], 'Isquios con pesas': [25, 5],
    'Curl de bíceps con mancuerna': [8, 1], 'Curl de bíceps en polea': [15, 2.5],
    'Press inclinado en máquina': [35, 5], 'Press inclinado con mancuerna': [12, 2],
    'Elevaciones laterales en polea': [5, 1], 'Hombro en pec deck': [25, 5],
    'Tríceps en polea': [20, 2.5], 'Tríceps con barra': [15, 2.5],
    'Espalda en barra': [35, 5], 'Espalda en máquina': [40, 5],
  };
  // Semanas "malas" para que se vean todos los colores
  const malas = { 'Tríceps con barra': [1, 0], 'Isquios con pesas': [3], 'Press inclinado con mancuerna': [2], 'Espalda en máquina': [0] };
  const hoy = hoyISO();
  const lunesActual = lunesDe(new Date());
  const st = {};
  const out = [];
  const SEMANAS = 10;
  for (let w = SEMANAS - 1; w >= 0; w--) {
    const lunes = sumarDias(lunesActual, -7 * w);
    for (const d of DIAS) {
      const fecha = aISO(sumarDias(lunes, d.offset));
      if (fecha > hoy) continue;
      if (rnd() < 0.05 && w > 0) continue; // faltó ese día
      for (const ej of ejerciciosDe(d.id)) {
        const [p0, paso] = base[ej] || [20, 2.5];
        const s = (st[ej] ||= { peso: p0, reps: 8 + Math.floor(rnd() * 3), nuevo: true });
        if (!s.nuevo) {
          const x = rnd();
          if (s.reps >= 12 && x < 0.8) { s.peso += paso; s.reps = 8 + (rnd() < 0.4 ? 1 : 0); }
          else if (x < 0.6) s.reps = Math.min(12, s.reps + 1);
          else if (x > 0.9) s.reps = Math.max(6, s.reps - 1);
        }
        s.nuevo = false;
        let reps = s.reps;
        if ((malas[ej] || []).includes(w)) reps = Math.max(5, reps - 2 - Math.floor(rnd() * 2));
        // Con el cansancio, las últimas series suelen salir con 1–2 reps menos.
        let r = reps;
        const porSerie = Array.from({ length: rnd() < 0.15 ? 4 : 3 }, (_, k) => {
          if (k > 0 && rnd() < 0.45) r = Math.max(4, r - 1);
          return { reps: r, peso: s.peso };
        });
        out.push({ fecha, dia: d.id, ejercicio: ej, ...resumir(porSerie), porSerie });
      }
    }
  }
  return out;
}

/* ---------- Inicio ---------- */
function irAFecha(f) {
  const dow = f.getDay();
  if (dow === 0 || dow === 6) {
    // Fin de semana: muestra el próximo lunes
    state.semana = lunesDe(sumarDias(f, dow === 6 ? 2 : 1));
    state.diaId = 'lunes';
  } else {
    state.semana = lunesDe(f);
    state.diaId = DIAS[(dow + 6) % 7].id;
  }
}
function conectarEventos() {
  $('#dias').addEventListener('click', e => {
    const b = e.target.closest('.dia-tab');
    if (!b || b.dataset.dia === state.diaId || !confirmarSalida()) return;
    state.diaId = b.dataset.dia;
    state.ejSel = null;
    render();
  });
  $('#semPrev').onclick = () => { if (!confirmarSalida()) return; state.semana = sumarDias(state.semana, -7); render(); };
  $('#semNext').onclick = () => { if (!confirmarSalida()) return; state.semana = sumarDias(state.semana, 7); render(); };
  $('#semHoy').onclick = () => { if (!confirmarSalida()) return; irAFecha(new Date()); render(); };
  $('#ejercicios').addEventListener('input', alEscribir);
  $('#ejercicios').addEventListener('click', e => {
    const card = e.target.closest('.ej');
    if (!card) return;
    if (e.target.closest('.btn-agregar-serie')) agregarSerie(card);
    else if (e.target.closest('.btn-quitar-serie')) quitarSerie(card, e.target.closest('.serie'));
    else if (e.target.closest('.btn-repetir')) copiarAnterior(card);
    else return;
    alEscribir({ target: card });
  });
  $('#btnGuardar').onclick = guardarDia;
  const elegir = e => { const b = e.target.closest('[data-ej]'); if (b) seleccionarEjercicio(b.dataset.ej, true); };
  $('#timeline').addEventListener('click', elegir);
  $('#multiples').addEventListener('click', elegir);
  $('#selEjercicio').onchange = e => seleccionarEjercicio(e.target.value);
  $('#segMetrica').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    state.metrica = b.dataset.m;
    renderDetalle();
  });
  $('#tablaDet').addEventListener('click', e => {
    const b = e.target.closest('.btn-borrar');
    if (!b) return;
    const r = state.idx.get(b.dataset.clave);
    if (!r || !confirm(`¿Borrar "${r.ejercicio}" del ${fechaLarga(r.fecha)}?`)) return;
    quitar(r);
    aplicarCambios();
  });
  $('#btnAjustes').onclick = abrirAjustes;
  $('#sync').onclick = abrirAjustes;
  $('[data-cerrar]').onclick = () => $('#ajustes').close();
  $('#ajustes').addEventListener('click', e => { if (e.target === $('#ajustes')) $('#ajustes').close(); });
  $('#btnSincronizar').onclick = async () => {
    await sincronizar();
    await state.cola;
    renderConexion();
  };
  document.addEventListener('visibilitychange', () => {
    // Al volver a la página, trae lo último (por si registraste desde otro dispositivo).
    if (!document.hidden && !state.sucio) sincronizar();
  });
  $('#btnXlsx').onclick = descargarExcel;
  $('#btnCsv').onclick = descargarCsv;
  $('#inpCsv').onchange = e => { const f = e.target.files[0]; if (f) importarCsv(f); e.target.value = ''; };
  $('#editorPlan').addEventListener('change', e => {
    if (e.target.name !== 'igual') return;
    const fs = e.target.closest('fieldset');
    const ta = $('[name=ejs]', fs);
    ta.disabled = e.target.checked;
    if (!e.target.checked && !ta.value.trim()) ta.value = ejerciciosDe('lunes').join('\n');
  });
  $('#btnPlan').onclick = () => guardarPlan(leerEditorPlan(), CONFIG.urlGoogle ? 'Rutina guardada ✓ (subiendo a tu hoja)' : 'Rutina guardada en este dispositivo ✓');
  $('#btnPlanDefecto').onclick = () => {
    if (!confirm('¿Volver a la rutina original? Tus registros no se borran.')) return;
    const p = normalizarPlan(null);
    renderEditorPlan(p);
    guardarPlan(p, 'Rutina original restaurada ✓');
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render({ conservarDia: state.sucio }));
  window.addEventListener('beforeunload', e => { if (state.sucio) { e.preventDefault(); e.returnValue = ''; } });
}

function init() {
  if (window.Chart) {
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  }
  if (state.demo) {
    state.plan = normalizarPlan(null);
    state.registros = generarDemo();
    $('#bannerDemo').hidden = false;
  } else {
    cargarLocal();
    // Versión anterior (GitHub): lo que quedó sin subir pasa a la cola de la hoja.
    if (localStorage.getItem('gym.pendiente') === '1') state.registros.forEach(upsert);
    ['gym.pendiente', 'gym.borrados', 'gym.token'].forEach(k => localStorage.removeItem(k));
  }
  analizar();
  const pf = params.get('fecha');
  let f = pf && /^\d{4}-\d{2}-\d{2}$/.test(pf) ? deISO(pf) : new Date();
  if (state.demo && !pf && state.registros.length) f = deISO(state.registros[state.registros.length - 1].fecha);
  irAFecha(f);
  $('#txtRango').textContent = `${state.plan.repsMin}–${state.plan.repsMax}`;
  conectarEventos();
  render();
  setSync(state.demo ? 'demo' : CONFIG.urlGoogle ? 'cargando' : 'sinHoja');
  renderConexion();
  sincronizar();
}

init();
