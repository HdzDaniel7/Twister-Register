/* =========================================================================
   BARCOMP — motor JavaScript.

   Es el ÚNICO motor desde el 2026-09-08. Hasta esa fecha había un gemelo en
   Python (numpy + Tkinter) que compartía el esquema JSON y se comparaba contra
   este con `compare_engines.py`; se retiró del alcance por decisión del dueño
   del proyecto. Quien vigila hoy que los números no se muevan en silencio es el
   fixture congelado de `test/fixtures/`, no una segunda implementación.

   Este archivo es solo un barril: reexporta `engine/*.ts`, partido por
   responsabilidad (matemática de base, doblez/modelo, cinemática, variantes,
   ajuste y colocación, proceso simulado y compensación, medida por ángulos, expresiones de celda,
   y esquema/documento). Quien importa `./engine.ts` no nota el reparto.
   ========================================================================= */
export * from './engine/math.ts';
export * from './engine/bend.ts';
export * from './engine/kinematics.ts';
export * from './engine/fibre.ts';
export * from './engine/model.ts';
export * from './engine/feasible.ts';
export * from './engine/lims.ts';
export * from './engine/machine.ts';
export * from './engine/fitting.ts';
export * from './engine/compensate.ts';
export * from './engine/springest.ts';
export * from './engine/condcmp.ts';
export * from './engine/measure.ts';
export * from './engine/ptfit.ts';
export * from './engine/datums.ts';
export * from './engine/expr.ts';
export * from './engine/doc.ts';
export * from './engine/ptstyle.ts';
export * from './engine/csv.ts';
export * from './engine/path.ts';
export * from './engine/section.ts';
export * from './engine/fixture.ts';
export * from './engine/pins.ts';
export * from './engine/sag.ts';
export * from './engine/bowcurve.ts';
export * from './engine/bow.ts';
export * from './engine/bowscan.ts';
export * from './engine/bowwhere.ts';
export * from './engine/bowfit.ts';
export * from './engine/load.ts';
export * from './engine/step.ts';
export * from './engine/brep.ts';
export * from './engine/proximity.ts';
export * from './engine/study.ts';
export * from './engine/studylever.ts';
export * from './engine/studyorder.ts';
export * from './engine/sheet.ts';
export * from './engine/sheettpl.ts';
export * from './engine/materials.ts';
export * from './engine/secprops.ts';
export * from './engine/barmarks.ts';
export * from './engine/extras.ts';
