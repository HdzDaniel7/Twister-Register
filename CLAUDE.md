# BARCOMP (Twister Register)

Programa offline de un solo `index.html`: diseño de barras dobladas, medición de piezas, registro
y búsqueda de compensaciones del tablero de la dobladora. Taller sin internet, PC y celular
(Android sobre todo). No hay software de metrología ni archivos externos.

## Leer primero, y solo esto
- Este archivo y `.auditoria/mapa.md` bastan para casi cualquier tarea.
- `CONTEXTO_BARCOMP.md` (2200 líneas) y `README.md` (900): NO leer enteros. Buscar con grep la
  sección que haga falta (§6 reglas de interfaz, §7 trampas).
- `.auditoria/informe-2026-11-12.md`: auditoría vigente, con fases A–E. A, B y D (menús) hechas; C espera un reporte de ejemplo.

## Comandos (dentro de `web/`)
- `npm run check` = typecheck + `test_motor.js` + `test/*.test.js` + build + `tools/ui_test.mjs` (Edge o
  Chrome headless, corre `tools/probe_ui.js` y `tools/probes/*.js`).
- Por partes: `npm run typecheck`, `npm test`, `npm run build`, `npm run test:ui` (prueba el último build).
- El build escribe `../index.html` y la copia local `barcomp_viewer.html` (ignorada por git). Nunca editarlos a mano.
- Node ≥ 22.18. Versiones fijas en `package.json`; dependencias con `npm ci`.

## Reglas duras
- **Signo**: toda compensación o Δ de ángulo POSITIVA dobla más y CIERRA el ángulo interno;
  negativa dobla menos. Una sola fórmula: `E.bendDelta(base, otro)` en `engine/math.ts`. No
  escribir otra copia.
- **Referencia**: se mide contra el DISEÑO (base de la variante, o el plano tecleado), nunca
  contra el tablero ya compensado. `nominalModel()`, `baseModelOf()`, `designOf(ds)` en `state.ts`.
- Variante = `{base, deltas, tailDelta}`. `ST.model` = base + Δ = TABLERO (lo que va a máquina).
- Reportes por ángulos guardan el ángulo INTERNO absoluto. En modo «Desviación» se teclea medido − nominal (+ = más abierto) y la columna «Ajuste» calculada (= esa desviación, + dobla más) va literal
  al tablero (`angComp()`). En absoluto sale la MISMA compensación (desviación completa): el lazo `ST.comp` es solo de Compensar.
- Borradores de interfaz (`angUI`, `ptUI`, `proxUI`) no van en `ST`, ni al JSON, ni al deshacer.
- Textos: tres idiomas con las mismas claves (`i18n/keys.ts` lo exige al compilar).
- Lo guardable nuevo va en `ST.ext` (`engine/extras.ts`) y se edita con `editExt()`: así entra en el JSON y en el deshacer.
- Un atributo `data-*` no lo emiten dos paneles (hay prueba). Acciones: `data-a` + `app/actions.ts`.

## Trampas
- Archivos con CRLF: un reemplazo con `\n` no casa. Usar Edit, o convertir saltos.
- Campos de ángulo y puntos son `type=text` (coma decimal). Si admiten negativo llevan `data-neg`
  para la tecla ± del teléfono.
- El banco de interfaz no juzga la distribución visual: un cambio de pantalla se mira con capturas
  a 1440×900 y 360×740, claro y oscuro.
- Dos signos conviven: `AngleRow.dev` = diseño − medido (+ = sobredoblado); `bowScan`/`bowExplain` y
  «Comparar» usan medido − diseño (+ = más abierto). Convertir antes de mezclarlos.

## Mapa mínimo (`web/src`)
`engine/` motor puro (measure = ángulos, ptfit = puntos, compensate = lazo, doc = JSON) ·
`state.ts` estado y resúmenes · `panels/` pintado (angles, ptsmeas, comp, model) ·
`app/` acciones, eventos, historial, archivos · `scene/` 3D · `report.ts` · `i18n/`.
Función nueva: un archivo en `panels/study/`, `app/feat/`, `i18n/feat/`, `css/` y `tools/probes/` (ver el final de `mapa.md`).

## Diseño
- Tokens en `web/src/app.css` (`:root` oscuro; el claro va DOS veces: `data-theme` y
  `prefers-color-scheme`). El 3D y la cinta leen casi todo de ahí; `scene/layers.ts` tiene unos pocos fijos. Color nuevo = token en los tres bloques.
- `--nominal` azul, `--measured` ámbar, `--corrected` verde, `--synthetic` violeta = dato inventado.
- Zona táctil `--hit` (28 px, 40 en teléfono). Nada depende solo del color ni de un `title`.
- Piezas comunes en `panels/fmt.ts`: `eyebrowH()`/`lineH()` (ayuda tras «?»), `fold()`, `nfield()`, `cls()`.

## No tocar
- `web/test/fixtures/demo-2.6.json`: candado del sentido de giro. No regenerarlo para que pase la
  prueba; leer antes su `README.md`.
- `ANG_DIR` y `ROT_DIR` (`engine/kinematics.ts`): voltean la pieza entera.
- `SCHEMA` (`engine/doc.ts`): una clave nueva opcional no lo sube; cambiar el significado de un dato, sí.
- `piezas/`: geometría de clientes y el repo es PÚBLICO. Nunca subir su contenido.

## Terminado significa
- `npm run check` sale con 0, «todas las pruebas pasaron» y «sin excepciones», sin relajar tolerancias.
- Función nueva: prueba de motor o de interfaz, y textos en es/en/de.
- Lo que cambie para el usuario, explicado en `MEJORAS.md`.
- `.auditoria/mapa.md` al día si cambió la estructura.

## Decisiones
- 2026-12-22 · La desviación se compara contra el diseño RECTO; «diseño + pandeo» es opción visible.
- 2026-12-22 · Sin certificado de material: 6061-T6 y radio mínimo macizo son de manual, provisionales y editables.
- 2026-12-29 · Aleaciones sin definir por decisión del usuario; «Por puntos» en pausa (no hay referencia del 0).
- 2026-12-29 · Debe servir en Android 9 (Chrome 110+) y en cualquier otro teléfono o PC.
- 2026-12-29 · El estudio (secciones, pares) se numera con los dobleces de la REFERENCIA; el orden libre es solo visual.

## Costumbres
- Commit de fuentes (`feat:`/`fix:`) y otro aparte `build:` para `index.html`. Solo cuando se pida, y
  se empujan JUNTOS: el CI falla si `index.html` no corresponde a la fuente.
- Respuestas al usuario en español, breves.
- Datos del taller: reportes de escaneo con ángulo interno por doblez, «ángulo doble» (torsión
  entre dos planos) y puntos XYZ de SUPERFICIE contra un CAD alineado a un 0 que no se tiene.
