'use strict';

/* =====================================================================
   Mi plan de gimnasio
   - Registro diario de series, repeticiones y peso por ejercicio.
   - Colores rojo → amarillo → verde según el progreso (Epley + volumen).
   - Guarda en el navegador y en GitHub (datos/registro.csv, se abre con Excel).
   ===================================================================== */

/* ---------- Configuración ---------- */
const CONFIG = {
  owner: 'diegosucasacacohata-wq',
  repo: 'plan-gimnasio',
  branch: 'main',
  archivoRegistro: 'datos/registro.csv',
  archivoPlan: 'datos/plan.json',
  archivoLlave: 'datos/llave.json',
};
// Si la página se sirve desde GitHub Pages, deduce el repositorio de la URL.
if (location.hostname.endsWith('.github.io')) {
  CONFIG.owner = location.hostname.split('.')[0];
  const seg = location.pathname.split('/').filter(Boolean)[0];
  if (seg && !seg.includes('.')) CONFIG.repo = seg;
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
  pend: 'gym.pendiente',
  planPend: 'gym.planPendiente',
  borr: 'gym.borrados',
  token: 'gym.token',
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
  sha: { registro: null, plan: null, llave: null },
  llave: null,
  llaveCargada: false,
  remoto: { registro: null, plan: null },
  mensaje: '',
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

/* ---------- Métricas (con base en estudios) ---------- */
// Epley (1985): 1RM ≈ peso × (1 + reps / 30)
const e1rm = r => (r.peso > 0 ? r.peso * (1 + r.reps / 30) : r.reps);
// Volumen de carga: series × reps × peso
const volumen = r => r.series * r.reps * (r.peso > 0 ? r.peso : 1);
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
function sugerencia(ult, hist) {
  const { repsMin, repsMax } = state.plan;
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
const borrados = () => { try { return new Set(JSON.parse(localStorage.getItem(LS.borr) || '[]')); } catch { return new Set(); } };
function marcarBorrado(k, si) {
  const b = borrados();
  if (si) b.add(k); else b.delete(k);
  localStorage.setItem(LS.borr, JSON.stringify([...b]));
}
function upsert(r) {
  const k = clave(r);
  state.registros = state.registros.filter(x => clave(x) !== k);
  state.registros.push(r);
  if (!state.demo) marcarBorrado(k, false);
}
function quitar(r) {
  const k = clave(r);
  state.registros = state.registros.filter(x => clave(x) !== k);
  if (!state.demo) marcarBorrado(k, true);
}
function fusionar(remotos, locales) {
  const b = borrados();
  const m = new Map();
  for (const r of remotos) if (!b.has(clave(r))) m.set(clave(r), r);
  for (const r of locales) m.set(clave(r), r);
  return [...m.values()];
}

/* ---------- CSV (se abre con Excel) ---------- */
const CABECERA = ['fecha', 'dia', 'ejercicio', 'series', 'repeticiones', 'peso_kg'];
function registrosACsv(lista) {
  const celda = v => { const s = String(v); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const filas = [...lista]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || ordenDia(a.dia) - ordenDia(b.dia) || a.ejercicio.localeCompare(b.ejercicio))
    .map(r => [r.fecha, r.dia, r.ejercicio, r.series, r.reps, r.peso].map(celda).join(','));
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
  if ([iF, iE, iS, iR, iP].some(i => i < 0)) throw new Error('El CSV necesita las columnas: fecha, dia, ejercicio, series, repeticiones, peso_kg');
  const out = [];
  for (const f of filas.slice(1)) {
    const fecha = normalizarFecha(f[iF]);
    const ejercicio = String(f[iE] || '').trim();
    const series = num(f[iS]), reps = num(f[iR]), peso = num(f[iP]);
    if (!fecha || !ejercicio || !(series > 0) || !(reps > 0) || !(peso >= 0)) continue;
    let dia = iD >= 0 ? sinAcentos(f[iD]) : '';
    if (!DIAS_SEMANA.includes(dia)) dia = DIAS_SEMANA[deISO(fecha).getDay()];
    out.push({ fecha, dia, ejercicio, series, reps, peso });
  }
  return out;
}

/* ---------- GitHub (guardar y leer) ---------- */
const token = () => localStorage.getItem(LS.token) || '';
const API = () => `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/contents/`;
function cabeceras(tok = token()) {
  const h = { Accept: 'application/vnd.github+json' };
  if (tok) h.Authorization = `Bearer ${tok}`;
  return h;
}
function textoAB64(t) {
  const bytes = new TextEncoder().encode(t);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64ATexto(b) {
  const bin = atob(String(b).replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
async function leerArchivo(ruta) {
  const url = `${API()}${ruta}?ref=${encodeURIComponent(CONFIG.branch)}`;
  let r = await fetch(url, { headers: cabeceras(), cache: 'no-store' });
  if ((r.status === 401 || r.status === 403) && token()) r = await fetch(url, { headers: cabeceras(''), cache: 'no-store' });
  if (r.status === 404) return { texto: null, sha: null };
  if (!r.ok) {
    // Plan B: la copia publicada junto a la página.
    const r2 = await fetch(`${ruta}?t=${Date.now()}`, { cache: 'no-store' });
    if (r2.ok) return { texto: await r2.text(), sha: undefined };
    throw new Error(`GitHub respondió ${r.status}`);
  }
  const j = await r.json();
  return { texto: b64ATexto(j.content || ''), sha: j.sha };
}
async function escribirArchivo(ruta, texto, sha, mensaje, tok = token()) {
  const body = { message: mensaje, content: textoAB64(texto), branch: CONFIG.branch };
  if (sha) body.sha = sha;
  const r = await fetch(API() + ruta, {
    method: 'PUT',
    headers: { ...cabeceras(tok), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    let msg = `GitHub respondió ${r.status}`;
    try { msg += `: ${(await r.json()).message}`; } catch { /* sin cuerpo */ }
    const e = new Error(msg);
    e.status = r.status;
    throw e;
  }
  return (await r.json()).content.sha;
}
function errorAmigable(e) {
  if (e.status === 401) return 'El token no es válido o ya venció. Crea uno nuevo en ⚙ Ajustes.';
  if (e.status === 403 || e.status === 404) return 'El token no tiene permiso de escritura en este repositorio (Contents: Read and write).';
  return e.message || 'No se pudo conectar con GitHub.';
}

async function sincronizar() {
  if (state.demo) { setSync('demo'); return; }
  setSync('cargando');
  try {
    const [reg, plan, llave] = await Promise.all([
      leerArchivo(CONFIG.archivoRegistro),
      leerArchivo(CONFIG.archivoPlan),
      leerArchivo(CONFIG.archivoLlave).catch(() => ({ texto: null, sha: null })),
    ]);
    state.sha.llave = llave.sha;
    try { state.llave = llave.texto ? JSON.parse(llave.texto) : null; } catch { state.llave = null; }
    state.llaveCargada = true;
    renderConexion();
    state.sha.registro = reg.sha;
    state.sha.plan = plan.sha;
    state.remoto.registro = reg.texto;
    state.remoto.plan = plan.texto;
    const remotos = reg.texto ? csvARegistros(reg.texto) : [];
    state.registros = localStorage.getItem(LS.pend) === '1' ? fusionar(remotos, state.registros) : remotos;
    if (plan.texto && localStorage.getItem(LS.planPend) !== '1') {
      try { state.plan = normalizarPlan(JSON.parse(plan.texto)); } catch { /* plan inválido: se queda el local */ }
    }
    analizar();
    guardarLocal();
    render({ conservarDia: state.sucio });
    encolarSubida();
  } catch (e) {
    console.warn(e);
    setSync(localStorage.getItem(LS.pend) === '1' ? 'local' : 'error', e.message);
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
  const pendReg = localStorage.getItem(LS.pend) === '1';
  const pendPlan = localStorage.getItem(LS.planPend) === '1';
  if (!pendReg && !pendPlan) { setSync(token() ? 'ok' : 'lectura'); return; }
  if (!token()) { setSync('local'); return; }
  setSync('guardando');
  if (pendReg) {
    let texto = registrosACsv(state.registros);
    if (texto !== state.remoto.registro) {
      const msg = state.mensaje || 'Actualizar registro de entrenamiento';
      try {
        if (state.sha.registro === undefined) state.sha.registro = (await leerArchivo(CONFIG.archivoRegistro)).sha;
        state.sha.registro = await escribirArchivo(CONFIG.archivoRegistro, texto, state.sha.registro, msg);
      } catch (e) {
        if (e.status !== 409 && e.status !== 422) throw e;
        // Alguien (otro dispositivo) guardó antes: mezclar y reintentar.
        const rem = await leerArchivo(CONFIG.archivoRegistro);
        state.registros = fusionar(rem.texto ? csvARegistros(rem.texto) : [], state.registros);
        analizar();
        render({ conservarDia: state.sucio });
        texto = registrosACsv(state.registros);
        state.sha.registro = await escribirArchivo(CONFIG.archivoRegistro, texto, rem.sha, msg);
      }
      state.remoto.registro = texto;
    }
    localStorage.setItem(LS.pend, '0');
    localStorage.removeItem(LS.borr);
    guardarLocal();
  }
  if (pendPlan) {
    const texto = JSON.stringify(state.plan, null, 2) + '\n';
    if (texto !== state.remoto.plan) {
      try {
        state.sha.plan = await escribirArchivo(CONFIG.archivoPlan, texto, state.sha.plan, 'Actualizar rutina');
      } catch (e) {
        if (e.status !== 409 && e.status !== 422) throw e;
        const rem = await leerArchivo(CONFIG.archivoPlan);
        state.sha.plan = await escribirArchivo(CONFIG.archivoPlan, texto, rem.sha, 'Actualizar rutina');
      }
      state.remoto.plan = texto;
    }
    localStorage.setItem(LS.planPend, '0');
  }
  setSync('ok');
}
function setSync(tipo, detalle = '') {
  const t = {
    demo: ['var(--s1)', 'Modo ejemplo'],
    cargando: ['var(--axis)', 'Cargando…'],
    guardando: ['var(--warn)', 'Guardando en GitHub…'],
    ok: ['var(--good)', 'Guardado en GitHub'],
    lectura: ['var(--axis)', 'Conecta GitHub para guardar'],
    local: ['var(--warn)', 'Guardado solo en este dispositivo'],
    error: ['var(--crit)', 'Sin conexión con GitHub'],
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
  return `<article class="ej" data-ej="${esc(ej)}">
    <div class="ej-cab"><h3>${esc(ej)}</h3><span data-chip>${chip}</span></div>
    <p class="ej-ultima">${prev
      ? `Anterior (${nombreCorto(prev.dia)} ${fechaCorta(prev.fecha)}): <b>${prev.series} × ${prev.reps}</b> con <b>${fmt(prev.peso)} kg</b>`
      : 'Sin sesiones anteriores'}</p>
    <div class="ej-cuerpo">
      <div class="campos">
        <label>Series<input name="series" type="number" inputmode="numeric" min="1" max="20" step="1" value="${hoy?.series ?? ''}" placeholder="${prev?.series ?? 3}"></label>
        <label>Reps<input name="reps" type="number" inputmode="numeric" min="1" max="100" step="1" value="${hoy?.reps ?? ''}" placeholder="${prev?.reps ?? state.plan.repsMin}"></label>
        <label>Peso kg<input name="peso" type="number" inputmode="decimal" min="0" max="999" step="0.25" value="${hoy?.peso ?? ''}" placeholder="${prev ? prev.peso : 0}"></label>
        ${prev && !hoy ? '<button type="button" class="btn btn-repetir" title="Copiar los valores de la sesión anterior">↺ Igual</button>' : ''}
      </div>
      <div class="ej-graf">${sparkline(hist)}</div>
    </div>
    <p class="ej-sug">💡 ${esc(sug)}</p>
  </article>`;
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
    return `<circle cx="${x(i).toFixed(1)}" cy="${y(r.peso).toFixed(1)}" r="4.5" style="fill:${c}"><title>${fechaCorta(r.fecha)}: ${r.series}×${r.reps} con ${fmt(r.peso)} kg</title></circle>`;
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
      return r ? ` ${signo(ctx.parsed.y)}  ${ctx.dataset.label} · ${r.series}×${r.reps} con ${fmt(r.peso)} kg` : '';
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
    const detalle = lista.map(r => `${nombreCorto(r.dia)} ${fechaCorta(r.fecha)}: ${r.series}×${r.reps} con ${fmt(r.peso)} kg`).join('\n');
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
      <span class="mini-dato">${ult ? `Última: ${ult.series}×${ult.reps} con ${fmt(ult.peso)} kg` : 'Aún sin registros'}</span>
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
        return [` ${fmt(r.peso)} kg · ${r.series}×${r.reps}`, ` ${p == null ? 'Primera vez' : `${signo(p)} ${estado(p).texto}`}`];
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
    volumen: { titulo: 'Volumen (series × reps × kg)', f: volumen, u: v => `${fmtInt(v)} kg` },
    series: { titulo: 'Series por sesión', f: r => r.series, u: v => `${fmt(v)}` },
    reps: { titulo: 'Repeticiones por serie', f: r => r.reps, u: v => `${fmt(v)}` },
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
        <td>${r.series}</td><td>${r.reps}</td><td>${fmt(r.peso)} kg</td><td>${fmtInt(volumen(r))} kg</td>
        <td>${fmt(Math.round(e1rm(r) * 10) / 10)} kg</td><td class="izq">${chipHTML(p)}</td>
        <td><button type="button" class="btn-borrar" data-clave="${esc(clave(r))}" title="Borrar esta sesión" aria-label="Borrar sesión del ${fechaCorta(r.fecha)}">🗑</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="9" class="izq">Sin sesiones.</td></tr>'}</tbody>`;
}

/* ---------- Acciones ---------- */
function leerCampos(card) {
  const v = n => num($(`[name=${n}]`, card).value);
  const series = v('series'), reps = v('reps'), peso = v('peso');
  const vacio = [series, reps, peso].every(x => x == null);
  const valido = series > 0 && reps > 0 && peso >= 0 && Number.isInteger(series) && Number.isInteger(reps);
  return { series, reps, peso, vacio, valido };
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
    if (existe && existe.series === v.series && existe.reps === v.reps && existe.peso === v.peso) continue;
    upsert({ fecha, dia: diaId, ejercicio: ej, series: v.series, reps: v.reps, peso: v.peso });
    cambios++;
  }
  if (incompletos.length) {
    $('#msgGuardar').textContent = `Completa series, reps y peso en: ${incompletos.join(', ')}.`;
    if (!cambios) return;
  }
  if (!cambios) { $('#msgGuardar').textContent = 'No hay cambios que guardar.'; return; }
  const msg = `Registro ${nombreDia(diaId)} ${fecha}`;
  aplicarCambios(msg);
  $('#msgGuardar').textContent = state.demo
    ? 'Guardado solo en esta vista (modo ejemplo).'
    : token() ? 'Guardado ✓ Subiendo a GitHub…' : 'Guardado solo en este dispositivo. Conéctalo arriba (🔒) para verlo en todos lados.';
}
function aplicarCambios(mensaje) {
  analizar();
  render();
  if (state.demo) return;
  guardarLocal();
  localStorage.setItem(LS.pend, '1');
  state.mensaje = mensaje;
  encolarSubida().then(() => {
    if (state.syncTipo === 'ok' && /Subiendo/.test($('#msgGuardar').textContent)) $('#msgGuardar').textContent = 'Guardado en GitHub ✓';
    if (state.syncTipo === 'error') $('#msgGuardar').textContent = `Guardado en este dispositivo. ${state.syncDetalle}`;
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
  ['#inpToken', '#inpClave', '#inpClave2', '#inpClaveDesb'].forEach(sel => { $(sel).value = ''; });
  renderConexion();
  $('#estadoToken').textContent = state.syncTipo === 'error' && state.syncDetalle ? state.syncDetalle : '';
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
/* ---------- Conexión universal: token cifrado con tu clave ---------- */
// El token se guarda cifrado (PBKDF2 + AES-GCM) en datos/llave.json.
// En un dispositivo nuevo basta con escribir la clave una vez.
const ITER_CLAVE = 600000;
const aB64 = buf => { const u = new Uint8Array(buf); let t = ''; for (let i = 0; i < u.length; i++) t += String.fromCharCode(u[i]); return btoa(t); };
const deB64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function derivarLlave(clave, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function cifrarToken(tok, clave) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await derivarLlave(clave, salt, ITER_CLAVE);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(tok));
  return { v: 1, kdf: 'PBKDF2-SHA256', iter: ITER_CLAVE, cifrado: 'AES-GCM-256', salt: aB64(salt), iv: aB64(iv), ct: aB64(ct) };
}
async function descifrarToken(obj, clave) {
  const k = await derivarLlave(clave, deB64(obj.salt), obj.iter || ITER_CLAVE);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(obj.iv) }, k, deB64(obj.ct));
  return new TextDecoder().decode(pt);
}
async function probarToken(tok) {
  const r = await fetch(`https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}`, { headers: cabeceras(tok), cache: 'no-store' });
  return r.status;
}

// Primera vez (o cambiar token / clave): guarda el token cifrado en el repo.
async function configurarConexion() {
  const msg = t => { $('#estadoToken').textContent = t; };
  if (state.demo) return msg('En modo ejemplo no se guarda nada. Abre la página sin "?demo".');
  const tok = $('#inpToken').value.trim() || token();
  const c1 = $('#inpClave').value, c2 = $('#inpClave2').value;
  if (!tok) return msg('Pega el token primero.');
  if (c1.length < 8) return msg('La clave debe tener al menos 8 caracteres.');
  if (c1 !== c2) return msg('Las dos claves no coinciden.');
  msg('Probando el token…');
  try {
    const st = await probarToken(tok);
    if (st === 401) return msg('Ese token no es válido. Revisa que lo copiaste completo.');
    if (st !== 200) return msg(`El token no tiene acceso a ${CONFIG.owner}/${CONFIG.repo}. Revisa "Repository access".`);
    msg('Guardando tu llave cifrada en GitHub…');
    const obj = await cifrarToken(tok, c1);
    const texto = JSON.stringify(obj, null, 2) + '\n';
    try {
      if (!state.sha.llave) state.sha.llave = (await leerArchivo(CONFIG.archivoLlave)).sha;
      state.sha.llave = await escribirArchivo(CONFIG.archivoLlave, texto, state.sha.llave, 'Guardar llave cifrada', tok);
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      const rem = await leerArchivo(CONFIG.archivoLlave);
      state.sha.llave = await escribirArchivo(CONFIG.archivoLlave, texto, rem.sha, 'Guardar llave cifrada', tok);
    }
    state.llave = obj;
    state.llaveCargada = true;
  } catch (e) {
    return msg(errorAmigable(e));
  }
  localStorage.setItem(LS.token, tok);
  ['#inpToken', '#inpClave', '#inpClave2'].forEach(sel => { $(sel).value = ''; });
  msg('Conectado ✓ Subiendo lo que tengas guardado…');
  await sincronizar();
  await state.cola;
  renderConexion();
  msg(state.syncTipo === 'error' ? state.syncDetalle : 'Listo ✓ En tus otros dispositivos solo escribe tu clave.');
}

// Dispositivo nuevo: con la clave se recupera el token guardado.
async function desbloquear(clave, salida) {
  const msg = t => { if (salida) salida.textContent = t; };
  if (state.demo) return msg('En modo ejemplo no se guarda nada.');
  if (!clave) return msg('Escribe tu clave.');
  msg('Comprobando…');
  try {
    if (!state.llave) {
      const r = await leerArchivo(CONFIG.archivoLlave);
      state.sha.llave = r.sha;
      state.llave = r.texto ? JSON.parse(r.texto) : null;
    }
    if (!state.llave) return msg('Todavía no configuraste una clave. Hazlo en ⚙ Ajustes.');
    let tok;
    try { tok = await descifrarToken(state.llave, clave); } catch { return msg('Clave incorrecta.'); }
    const st = await probarToken(tok);
    if (st === 401) return msg('Tu token de GitHub venció. Crea uno nuevo en ⚙ Ajustes → Configurar.');
    if (st !== 200) return msg('El token guardado ya no tiene acceso al repositorio. Configúralo de nuevo en ⚙ Ajustes.');
    localStorage.setItem(LS.token, tok);
  } catch (e) {
    return msg(e.message || 'No se pudo conectar con GitHub.');
  }
  msg('Conectado ✓');
  await sincronizar();
  await state.cola;
  renderConexion();
}

function renderConexion() {
  const conectado = !!token();
  const banner = $('#bannerConectar');
  if (state.demo || conectado || !state.llaveCargada) {
    banner.hidden = true;
  } else if (state.llave) {
    banner.hidden = false;
    banner.innerHTML = `<b>🔒 Este dispositivo todavía no guarda en GitHub.</b> Escribe tu clave una sola vez y lo que registres aquí se verá en todos tus dispositivos.
      <span class="fila"><input type="password" id="inpClaveBanner" placeholder="Tu clave" autocomplete="current-password"><button type="button" class="btn primario" data-accion="desbloquear">Conectar</button></span>
      <span class="nota" id="msgBanner" role="status"></span>`;
  } else {
    banner.hidden = false;
    banner.innerHTML = `<b>☁ Falta un paso para que tus datos se vean en todos tus dispositivos.</b> Conecta GitHub una sola vez; después, en otro celular o computadora solo escribes tu clave.
      <span class="fila"><button type="button" class="btn primario" data-accion="configurar">Conectar GitHub</button></span>`;
  }
  $('#estadoConexion').textContent = state.demo
    ? 'Modo ejemplo: no se guarda nada.'
    : conectado
      ? `✓ Este dispositivo guarda en ${CONFIG.owner}/${CONFIG.repo}. Tus datos se ven en todos tus dispositivos.`
      : state.llave
        ? 'Este dispositivo todavía no está conectado. Escribe tu clave:'
        : 'Aún no conectas GitHub: lo que registres queda solo en este dispositivo.';
  $('#bloqueDesbloquear').hidden = state.demo || conectado || !state.llave;
  $('#bloqueConfig').open = !state.demo && !conectado && !state.llave;
  $('#btnQuitarToken').hidden = !conectado;
  $('#lblTokenOpcional').textContent = conectado ? ' (déjalo vacío para usar el actual)' : '';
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
        Series: r.series, Repeticiones: r.reps, 'Peso (kg)': r.peso,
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
        'Últimas series × reps': u ? `${u.series} × ${u.reps}` : '',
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
    aplicarCambios(`Importar ${nuevos.length} filas desde CSV`);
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
        out.push({ fecha, dia: d.id, ejercicio: ej, series: rnd() < 0.15 ? 4 : 3, reps, peso: s.peso });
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
    const b = e.target.closest('.btn-repetir');
    if (!b) return;
    const card = b.closest('.ej');
    $$('input', card).forEach(i => { if (!i.value) i.value = i.placeholder; });
    alEscribir({ target: b });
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
    aplicarCambios(`Borrar ${r.ejercicio} ${r.fecha}`);
  });
  $('#btnAjustes').onclick = abrirAjustes;
  $('#sync').onclick = abrirAjustes;
  $('[data-cerrar]').onclick = () => $('#ajustes').close();
  $('#ajustes').addEventListener('click', e => { if (e.target === $('#ajustes')) $('#ajustes').close(); });
  $('#btnToken').onclick = configurarConexion;
  $('#btnDesbloquear').onclick = () => desbloquear($('#inpClaveDesb').value, $('#estadoToken'));
  $('#inpClaveDesb').addEventListener('keydown', e => { if (e.key === 'Enter') desbloquear(e.target.value, $('#estadoToken')); });
  $('#bannerConectar').addEventListener('click', e => {
    const b = e.target.closest('[data-accion]');
    if (!b) return;
    if (b.dataset.accion === 'desbloquear') desbloquear($('#inpClaveBanner').value, $('#msgBanner'));
    else { abrirAjustes(); $('#bloqueConfig').open = true; }
  });
  $('#bannerConectar').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'inpClaveBanner') desbloquear(e.target.value, $('#msgBanner'));
  });
  $('#btnQuitarToken').onclick = () => {
    localStorage.removeItem(LS.token);
    $('#estadoToken').textContent = 'Este dispositivo se desconectó. Tus datos siguen en GitHub.';
    renderConexion();
    setSync(localStorage.getItem(LS.pend) === '1' ? 'local' : 'lectura');
  };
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
  $('#btnPlan').onclick = () => guardarPlan(leerEditorPlan(), token() ? 'Rutina guardada ✓ (subiendo a GitHub)' : 'Rutina guardada en este dispositivo ✓');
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
  }
  analizar();
  const pf = params.get('fecha');
  let f = pf && /^\d{4}-\d{2}-\d{2}$/.test(pf) ? deISO(pf) : new Date();
  if (state.demo && !pf && state.registros.length) f = deISO(state.registros[state.registros.length - 1].fecha);
  irAFecha(f);
  $('#txtRango').textContent = `${state.plan.repsMin}–${state.plan.repsMax}`;
  $('#txtRepo').textContent = CONFIG.repo;
  $('#lnkCsv').href = `https://github.com/${CONFIG.owner}/${CONFIG.repo}/blob/${CONFIG.branch}/${CONFIG.archivoRegistro}`;
  conectarEventos();
  render();
  setSync(state.demo ? 'demo' : localStorage.getItem(LS.pend) === '1' ? 'local' : 'cargando');
  sincronizar();
}

init();
