# Mi plan de gimnasio 🏋️

Página para registrar cada día **series, repeticiones y peso** de la rutina, con gráficas y colores de progreso
(rojo = bajaste, amarillo = te mantienes, verde = progresas).

- **Página:** https://diegosucasacacohata-wq.github.io/plan-gimnasio/
- **Ejemplo con datos inventados:** https://diegosucasacacohata-wq.github.io/plan-gimnasio/?demo

## Dónde se guardan los datos

En **una hoja de Google** del dueño, sin que nadie tenga que iniciar sesión: la página lee y guarda a través de
una *aplicación web* de Apps Script ([`google/Codigo.gs`](google/Codigo.gs)).

| Hoja | Qué tiene |
|---|---|
| `Registro` | Cada sesión: `fecha, dia, ejercicio, series, repeticiones, peso_kg`. Se descarga como Excel. |
| `Ajustes` | La rutina (se edita desde ⚙ Ajustes → Rutina en la página). |

Si no hay internet, lo guardado queda en el dispositivo y se sube solo después.
Desde ⚙ Ajustes también se descarga un **Excel (.xlsx)** con las hojas *Registro*, *Resumen* y *Rutina*.

### Instalar la hoja (una sola vez)

1. Crea una hoja de Google nueva → **Extensiones → Apps Script**.
2. Borra lo que haya, pega [`google/Codigo.gs`](google/Codigo.gs) y guarda.
3. **Implementar → Nueva implementación → Aplicación web**. *Ejecutar como:* Yo. *Quién tiene acceso:* Cualquier persona.
4. Autoriza con tu cuenta y copia la URL que termina en `/exec`. Va en `CONFIG.urlGoogle` de `app.js`.

## Cómo se calcula el progreso

- **Fuerza estimada (1RM)** con la fórmula de Epley: `peso × (1 + reps / 30)`.
- **Volumen**: `series × reps × peso` (Schoenfeld, Ogborn y Krieger, 2017).
- **Puntaje de la sesión** = 70 % cambio de fuerza estimada + 30 % cambio de volumen, contra la vez anterior
  del mismo ejercicio. −5 % o menos = rojo, 0 % = amarillo, +5 % o más = verde.
- **Sugerencia**: doble progresión en 8–12 reps; al llegar al tope, subir la carga 2–10 % (ACSM, 2009).

Archivos: `index.html`, `estilos.css`, `app.js`. Sin servidor: funciona en GitHub Pages.
