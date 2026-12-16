/**
 * Plan de gimnasio — guarda en esta hoja de Google lo que registras en la página.
 *
 * Cómo instalarlo (una sola vez):
 *   1. En la hoja: Extensiones → Apps Script. Borra lo que haya y pega todo este código. Guarda.
 *   2. Implementar → Nueva implementación → tipo "Aplicación web".
 *      Ejecutar como: Yo.  Quién tiene acceso: Cualquier persona.  → Implementar.
 *   3. Autoriza el acceso con tu cuenta y copia la "URL de la aplicación web" (termina en /exec).
 *
 * Hojas que crea:
 *   Registro → fecha, dia, ejercicio, series, repeticiones, peso_kg, detalle_series  (una fila por ejercicio y día;
 *              detalle_series = reps x peso de cada serie, p. ej. "10x40;9x40;8x35")
 *   Ajustes  → la rutina (la cambia la página desde ⚙ Ajustes → Rutina)
 */

const HOJA_REGISTRO = 'Registro';
const HOJA_AJUSTES = 'Ajustes';
const CABECERA = ['fecha', 'dia', 'ejercicio', 'series', 'repeticiones', 'peso_kg', 'detalle_series'];
const COLS = CABECERA.length;

// Leer todo (la página lo pide al abrirse)
function doGet() {
  return responder({
    ok: true,
    registros: leerRegistros(),
    plan: leerPlan(),
    hoja: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
  });
}

// Guardar cambios (la página los manda al tocar "Guardar día")
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const datos = JSON.parse(e.postData.contents);
    if (datos.accion === 'cambios') aplicarCambios(datos.poner || [], datos.quitar || []);
    else if (datos.accion === 'plan') guardarPlan(datos.plan);
    else throw new Error('Acción desconocida');
    return responder({ ok: true });
  } catch (err) {
    return responder({ ok: false, error: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

function hoja(nombre, cabecera) {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let h = libro.getSheetByName(nombre);
  if (!h) {
    h = libro.insertSheet(nombre);
    if (cabecera) {
      h.getRange(1, 1, 1, cabecera.length).setValues([cabecera]).setFontWeight('bold');
      h.setFrozenRows(1);
      h.getRange('A:C').setNumberFormat('@'); // fecha, día y ejercicio como texto
    }
  }
  // Hojas creadas antes de guardar cada serie: les falta la columna detalle_series.
  if (cabecera && h.getRange(1, cabecera.length).getValue() === '') {
    h.getRange(1, cabecera.length).setValue(cabecera[cabecera.length - 1]).setFontWeight('bold');
    h.getRange(1, cabecera.length, h.getMaxRows(), 1).setNumberFormat('@');
  }
  return h;
}

function fechaTexto(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v).trim();
}

function leerRegistros() {
  const h = hoja(HOJA_REGISTRO, CABECERA);
  const n = h.getLastRow();
  if (n < 2) return [];
  return h.getRange(2, 1, n - 1, COLS).getValues()
    .filter(f => f[0] !== '' && f[2] !== '')
    .map(f => ({
      fecha: fechaTexto(f[0]),
      dia: String(f[1]),
      ejercicio: String(f[2]),
      series: Number(f[3]),
      reps: Number(f[4]),
      peso: Number(f[5]),
      porSerie: String(f[6] || ''),
    }));
}

function aplicarCambios(poner, quitar) {
  const mapa = new Map();
  leerRegistros().forEach(r => mapa.set(r.fecha + '|' + r.ejercicio, r));
  quitar.forEach(k => mapa.delete(String(k)));
  poner.forEach(r => {
    if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.fecha)) || !r.ejercicio) return;
    const limpio = {
      fecha: String(r.fecha),
      dia: String(r.dia || '').slice(0, 20),
      ejercicio: String(r.ejercicio).slice(0, 100),
      series: Number(r.series) || 0,
      reps: Number(r.reps) || 0,
      peso: Number(r.peso) || 0,
      porSerie: textoPorSerie(r.porSerie),
    };
    mapa.set(limpio.fecha + '|' + limpio.ejercicio, limpio);
  });
  const filas = Array.from(mapa.values())
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.ejercicio.localeCompare(b.ejercicio))
    .map(r => [r.fecha, r.dia, r.ejercicio, r.series, r.reps, r.peso, r.porSerie]);
  const h = hoja(HOJA_REGISTRO, CABECERA);
  const n = h.getLastRow();
  if (n > 1) h.getRange(2, 1, n - 1, COLS).clearContent();
  if (filas.length) h.getRange(2, 1, filas.length, COLS).setValues(filas);
}

// [{reps: 10, peso: 40}, …] → "10x40;9x40" (si ya viene como texto, se deja igual)
function textoPorSerie(v) {
  if (Array.isArray(v)) {
    return v.filter(s => s && Number(s.reps) > 0 && Number(s.peso) >= 0)
      .map(s => Number(s.reps) + 'x' + Number(s.peso)).join(';').slice(0, 500);
  }
  return String(v || '').slice(0, 500);
}

function leerPlan() {
  const h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_AJUSTES);
  if (!h) return null;
  const v = h.getRange('B1').getValue();
  try { return v ? JSON.parse(v) : null; } catch (e) { return null; }
}

function guardarPlan(plan) {
  if (!plan || typeof plan !== 'object') throw new Error('Rutina inválida');
  const h = hoja(HOJA_AJUSTES);
  h.getRange('A1').setValue('rutina (la cambia la página)');
  h.getRange('B1').setNumberFormat('@').setValue(JSON.stringify(plan).slice(0, 45000));
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
