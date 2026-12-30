# Mapa del proyecto — BARCOMP (Twister Register) · 2026-11-12

Entrada de la auditoría delta sobre `historico/informe-2026-09-10.md`. Cifras de hoy.

## Propósito
Programa offline (un solo `index.html`) para diseño de barras dobladas, medición de piezas
dobladas, registro y búsqueda de compensaciones del tablero de la dobladora. Usuario: ingeniero
de proceso en taller sin internet, PC y celular. Sin software ni archivos externos.

## Datos reales disponibles (restricción dura)
- Reportes de escaneo 3D: ÁNGULOS de doblado medidos + puntos XYZ referidos a un 0 que el
  usuario NO tiene ni puede obtener. Los puntos hoy son poco aprovechables.
- Sin nube de puntos, sin CAD de medición, sin software de metrología.

## Convención de signo (regla del usuario)
Compensación/Δ de ángulo POSITIVA = doblar más = cierra el ángulo interno. Negativa = doblar
menos. `E.bendSense`, fix 988c9f3. Reportes por ángulos guardan ángulo INTERNO absoluto;
ajuste tecleado c: real interno = plano + c («corrección a aplicar»).

## Stack
TypeScript 7 + Three.js 0.185, esbuild a `../index.html` (6027 líneas). Node >=22.18.
`npm run check` = typecheck + test_motor.js (5540 l) + build + tools/ui_test (Edge/Chrome headless por CDP: probe_ui.js y tools/probes/*.js).
CI en `.github/`. Fuente `web/src`: ~20 900 líneas.

## Módulos (web/src)
- `engine/` motor puro: kinematics (597), model (302), compensate (350, lazo: ganancia,
  banda muerta, tope), measure (191), fitting (229), ptfit (410, método por puntos, LM),
  datums (318, puntos de coincidencia), proximity (134), pins (825) + fixture (453) +
  contact (365) + load (1161) + sag (200) (amarre y gravedad), section/fibre/brep/step
  (sección, exportar STEP), csv, lims, machine, feasible, expr, doc (550, JSON guardado).
- `state.ts` (1094): ST global, variantes `{base, deltas, tailDelta}`, datasets, reportes.
- Pandeo: `engine/bow.ts` + `bowcurve` (curvatura) + `bowscan` (lectura del escáner) + `bowwhere`
  (rectas y dobleces del diagrama) + `bowfit` (lecturas de regla); `bowstate.ts` borradores de UI,
  `app/bowedit.ts` pasos del asistente, `panels/bow.ts` pintado.
- `ptstate.ts` (230), `proxstate.ts` (119): borradores de UI por puntos / cercanía.
- `panels/`: left, model, meas, angles (268), ptsmeas (122), points, comp (199), pins (301),
  fixture, section, lims, mach, datums, prox, focus, status, shell, fmt, render.
- `app/`: actions (619), events/{change 606, click 187, keyboard 200}, history (deshacer),
  files, phone (125, modo celular), render, theme.
- `scene/`: stage (415), layers (742), geometry, view, build. `ribbon.ts` cinta inferior.
- `report.ts` (573): reporte imprimible. `i18n/` es/en/de (~590 claves cada uno).
- `shell.html`, `app.css` (807).

## Interfaz
Modos: Modelar, Medir, Compensar y botón Reporte en la cabecera (en teléfono, Compensar —si está activo— y Reporte van en el cajón ☰). Cajones: Archivo, Modelos, Referencia, Vista, Piezas. Pestañas de Modelar en 4 grupos (`TAB_GROUPS`, `panels/fmt.ts`): Diseño = model(Tabla)+points(Coordenadas); Material y pandeo = section+bow; Sujeción y carga = fixture+pins; Máquina = mach+lims. `ptstyle` ya no es pestaña: es el pliegue «Estilo de puntos» del cajón Vista (`ptStyleBody()`); un `ST.tab==='ptstyle'` viejo cae en la primera del modo (`normTab()`). Tira de condiciones `#cond` (`panels/conditions.ts`, visible en los 3 modos; acciones `cd*` en `actions.ts`): Pandeo, Carga, Pines, Midiendo contra. Datos inventados (demo, proceso, simular) solo al final del cajón Archivo. Por ángulos/Por puntos en 3 bloques `.angblk` (1 Datos, 2 Resultado, 3 Aplicar). Ayudas largas tras «?» con `eyebrowH()` (título + «?» a la derecha) o `lineH()` (línea sin título), ambos en `fmt.ts`; estado en un Set fuera de `ST`; el «?» nunca tiene fila propia. «Calculando…» (`app/busy.ts`, `#busy`): si la última edición con carga o pines pasó de 150 ms en ese aparato, avisa y corre un turno después; teclas y botones terminan antes lo pendiente. Nitidez al girar: `PACE` en `scene/stage.ts`. Cinta inferior con teclado (`ribbon.ts`: ←/→/Inicio/Fin). Zonas táctiles con `--hit` en `app.css` (28 px escritorio, 40 px teléfono; dentro de filas de tabla `--hitRow` 34 px de alto con ancho completo, y la 2.ª fila de pestañas del teléfono 36 px). En teléfono la tira se resta al 3D (`--vpPhone - --condH`), no al panel. Lateral izquierdo `#lf`, visor `#vp`, derecha `#rt`,
inferior `#bt` + cinta `#rb`. Medir tiene métodos: nube/CSV, Por ángulos (reportes, plano /
tablero / reporte, entrada absoluta o ajuste, salida pieza real o compensación a tablero),
Por puntos (objetivo/medida por PI, mover solo ángulos o ángulos y distancias).
Otras funciones: varios puntos de coincidencia, rastreador de cercanía, pieza libre con
gravedad, amarre por pines, fixture, límites, máquina, sección, reporte.

## Historia
142 commits desde la auditoría del 09-10. Lo nuevo sin auditar: medición por ángulos
(e61000e..eaa279e), por puntos (b893054, 5221782), punto de coincidencia y múltiples datums,
cercanía, pieza libre, sección/tubo, colores del reporte.
`plan-fases.md` (787 l) vivo: abierto amarre y carga, preguntas al taller, provisionales.
`CONTEXTO_BARCOMP.md` (2190 l) es la guía interna; §6 reglas de interfaz, §7 trampas.

## Ausencias y sospechas
- `simulate()` sigue inventando la pieza medida (alfa de demostración): ¿aún útil?
- `web/barcomp_viewer.html` suelto; `tools/` con probes y demos (¿vivos?); `__pycache__`.
- El banco corre en un navegador real pero no juzga la distribución: mirar capturas.
- Documentación muy grande (README 903 + CONTEXTO 2190 + plan 787): caro en tokens por sesión.
- Sin validación contra datos reales de máquina: ganancia y signos no confirmados con material.

## Fase 5 (2026-12-22)
- `engine/springest.ts`: resorte elastoplástico de la sección real (`springEstimate`, `Mat.sbFac` 0.1–5). Ajuste con piezas: `sbFromPieces()` en `state.ts` (solo piezas reales, n≥3, desvío ≥5°). Bloque «Recuperación estimada» en `panels/meas.ts` (campo `data-sbf`, acciones `sbfit`/`usesbest`/`sbgopins`).
- `Lims.solidRfac` (×medida, 0 = apagado): `feasibility().tightSolid` (aviso, no entra en `ok`), `fibreStrain`; línea en Tabla (`panels/model.ts`) y detalle en Sección.
- `panels/angles.ts` `bowView()` + acción `angbowrec`: «Compensar solo el resto» (variante «… · comp k (sin pandeo)»; el clon no hereda el lote, igual que «comp k»). `bowExplain` usa medido − diseño (+ = más abierto).
- `PtInput.limits` en `engine/ptfit.ts` (A = solo ediciones, B = con medidas; recorta B−A con banda muerta y tope; `cut`/`cutTail`); `ptUI.limits` (`data-pli`) y `ptResult()` toman los límites de `ST.comp`.
- Pestaña «Comparar» (`cond2`, grupo Sujeción y carga): `condstate.ts` (borrador `condUI`, fuera de `ST`), `engine/condcmp.ts`, `panels/cond2.ts`, `formUnder()` en `state.ts` (no toca `ST`; huecos de caché `cmpA`/`cmpB`, se sueltan al salir con `condRelease()`).

## Fases 6–12 (2026-12-29): Estudio, material, hoja, orden libre
- Explicado para el usuario en `MEJORAS.md` (raíz).
- **Lo guardable** vive en `ST.ext` (`engine/extras.ts`: study, sheets, mats, ends, barMarks, stock). Claves opcionales en el JSON, escritas en orden canónico; `ui.view` guarda color, capas y cercanía (fuera del deshacer). Se edita con `editExt()` (`app/edit.ts`): repinta y apila un paso.
- **Motores**: `study` (caras, secciones, pares, `studyRemap`), `studylever` (palancas, propuesta, tolerancias, lote), `studyorder` (orden, lecturas), `sheet` + `sheettpl` (fórmulas, plantillas), `materials`, `secprops`, `barmarks`.
- **Estado compartido**: `studystate.ts` (`studyBars()`, `shownBar()` = barra elegida, o la pieza medida activa, o el diseño; `trioOf()` = diseño, real y compensado, este de `angleRecModel()` en `state.ts`; `relIn()`, `bendsMoved()`: al añadir o quitar un doblez de la REFERENCIA traslada estudio y plano), `sheetstate.ts` (funciones de barra de la hoja), `orderstate.ts` (orden visible y modelo reordenado).
- **Modo Estudio** (`study`, 4.º modo; en teléfono en ☰): ssec, sface · slever, stol · spool, slot · sheet. En Modelar: `mat` y `ends`. Paneles en `panels/study/`, escuchas en `app/feat/`, 3D en `scene/feat/`, textos en `i18n/feat/` (tres idiomas en un archivo), estilos en `src/css/`, sondas en `tools/probes/`.
- **Función nueva** = un archivo en cada una de esas carpetas + su línea en `TABS_OF`/`TAB_GROUPS`/`SUB_LABEL` (`fmt.ts`), `PANES` (`panels/render.ts`), `i18n/feat/index.ts` y `app.ts`.
- **Teclado de tablas**: `app/events/grid.ts` (selección, edición, rangos, pegado); un campo nuevo se registra en `CELL_ATTRS` (`panels/focus.ts`). Un lote es un paso (`runBatch`, `busy.ts`). La Hoja lleva su propio teclado.
- **3D**: el bucle de dibujo se para solo (`wake()`/`markDirty()`, `scene/stage.ts`); `rebuildDev()` rehace solo los vectores; `setOnPrePick` da el toque al estudio antes que a los puntos. `shownShift()` es la única cifra de separación en pantalla.
- `web/src/css/short.css`: teléfono acostado y anchos menores de 1180. El umbral de «teléfono» es `PHONE_MQ` (`app/phone.ts`).
- Pruebas: `web/test/*.test.js` (estudio, hoja, material, modos, guardado, revision = casos que hallaron los revisores). `BARCOMP_OUT=ruta node build.mjs` compila sin tocar la página.
