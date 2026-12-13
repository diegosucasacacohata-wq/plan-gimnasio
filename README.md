# Mi plan de gimnasio 🏋️

Página para registrar cada día **series, repeticiones y peso** de la rutina, con gráficas y colores de progreso
(rojo = bajaste, amarillo = te mantienes, verde = progresas).

- **Página:** https://diegosucasacacohata-wq.github.io/plan-gimnasio/
- **Ejemplo con datos inventados:** https://diegosucasacacohata-wq.github.io/plan-gimnasio/?demo

## Dónde se guardan los datos

| Archivo | Qué tiene |
|---|---|
| `datos/registro.csv` | Cada sesión: `fecha, dia, ejercicio, series, repeticiones, peso_kg`. Se abre con Excel. |
| `datos/plan.json` | La rutina de cada día (se edita desde ⚙ Ajustes → Rutina). |

| `datos/llave.json` | El token de GitHub **cifrado** con tu clave (PBKDF2 + AES-GCM). Sin la clave no sirve. |

Los datos son **universales**: cualquier dispositivo que abra la página ve lo mismo, porque se leen de este repositorio.
Para **guardar**, la página necesita un *fine-grained token* con permiso **Contents: Read and write** solo para este
repositorio. Se configura **una sola vez** en ⚙ Ajustes junto con una *clave del gimnasio*; en cualquier otro celular o
computadora solo se escribe esa clave. Desde Ajustes también se descarga un **Excel (.xlsx)** con las hojas
*Registro*, *Resumen* y *Rutina*.

## Cómo se calcula el progreso

- **Fuerza estimada (1RM)** con la fórmula de Epley: `peso × (1 + reps / 30)`.
- **Volumen**: `series × reps × peso` (Schoenfeld, Ogborn y Krieger, 2017).
- **Puntaje de la sesión** = 70 % cambio de fuerza estimada + 30 % cambio de volumen, contra la vez anterior
  del mismo ejercicio. −5 % o menos = rojo, 0 % = amarillo, +5 % o más = verde.
- **Sugerencia**: doble progresión en 8–12 reps; al llegar al tope, subir la carga 2–10 % (ACSM, 2009).

Archivos: `index.html`, `estilos.css`, `app.js`. Sin servidor: funciona en GitHub Pages.
