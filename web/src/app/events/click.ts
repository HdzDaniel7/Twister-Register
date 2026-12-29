/* ----------------------------------------------------------------- clics --
   Dos escuchas: la de las pestanas y la global. La global es un despachador
   por atributos data-*; para agregar un boton basta con darle el suyo.     */
import { ST, removeReport, addDatum, removeDatum, setDatum, seedDatums321, datumsFromFixture, recomputeAll } from '../../state.ts';
import { noFixtureMsg } from '../../panels/datums.ts';
import { setLang } from '../../i18n.ts';
import { fitView, setView, rebuildScene } from '../../scene.ts';
import { drawRibbon } from '../../ribbon.ts';
import { renderShell, renderLeft, renderRight, renderStatus, renderPanels } from '../../panels.ts';
import type { DatumMode, Mode } from '../../types.ts';
import type { ViewName } from '../../scene.ts';
import { $ } from '../../dom.ts';
import { setFold, setHelp } from '../../panels/fmt.ts';
import { refresh, renderAll, selectBend, setMode, openDrawer } from '../render.ts';
import { setTheme } from '../theme.ts';
import { action, setPivot, variantById, varActivate, varDuplicate, varDelete, setSecKind, setKMode, setCmp } from '../actions.ts';
import { commit } from '../history.ts';
import { runEdit } from '../busy.ts';
import { angUI, angleDs } from '../../panels/angles.ts';
import { ptUI } from '../../ptstate.ts';
import { condToggle } from '../../condstate.ts';
import { bowUI, bowCur } from '../../panels/bow.ts';
import { bowRedraw, bowLeg, bowDir, bowShape } from '../bowedit.ts';

export function bindClick(): void {
  $('#tabs')!.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest('[data-t]') as HTMLElement | null;
    if (!t) return;
    const antes = ST.tab;
    ST.tab = t.dataset.t as string;
    renderShell(); renderRight();
    /* el resalte 3D del pandeo vive solo con su pestaña abierta */
    if (antes !== ST.tab && (antes === 'bow' || ST.tab === 'bow')) rebuildScene();
  });

  /* Los plegables recuerdan su estado entre repintados (ver `fold()`).
     `toggle` no burbujea: se escucha en captura. */
  document.addEventListener('toggle', e => {
    const d = e.target as HTMLDetailsElement;
    if (d && d.dataset && d.dataset.fold) setFold(d.dataset.fold, d.open);
  }, true);

  /* Un clic fuera del cajón lo cierra, como cualquier menú. Va ANTES del
     despachador y no consume el evento: si el clic era sobre un botón, ese
     botón sigue haciendo lo suyo. */
  document.body.addEventListener('click', e => {
    if (!ST.drawer) return;
    const t = e.target as HTMLElement;
    if (t.closest('#lf') || t.closest('[data-dr]')) return;
    openDrawer(null);
  });

  /* Cualquier rama de aquí abajo puede tocar el documento —borrar una cota,
     quitar un modelo, aplicar la compensación—, así que se apila DESPUÉS del
     despachador entero y no dentro de una rama. commit() no hace nada si el
     documento no cambió, así que un clic en una pestaña no gasta un paso. */
  document.body.addEventListener('click', e => {
    /* los dos interruptores de la tira también resuelven: mismo aviso */
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    const cx = (e.target as HTMLElement).closest<HTMLElement>('[data-cx]');
    if (a === 'cdload' || a === 'cdpins' || a === 'cxnow' || a === 'cxswap' || cx) {
      runEdit(() => { onClick(e); commit(); }); return;
    }
    onClick(e); commit();
  });
}

function onClick(e: MouseEvent): void {
  {
    /* guardia: un clic dentro de un campo no debe disparar la selección de
       fila, o destruiría el input que se está editando. NO lo quites.
       Las casillas, los colores y los radios SÍ siguen: una casilla suelta
       dentro de una fila la selecciona igual. Salvo que el campo lleve su
       propio data-*: ese campo es suyo y lo atiende `change`, y el clic no
       tiene nada más que hacer. Sin esta segunda salida, un clic en la casilla
       de VER de un modelo pasaba a la tarjeta que lo envuelve y ACTIVABA el
       modelo; activar repinta el cajón, y el `change` —que es donde se apunta
       el valor— llega DESPUÉS del `click`, ya sobre una casilla arrancada del
       documento. El interruptor se volvía solo a su sitio y no había manera de
       ocultar un modelo desde el cajón. */
    const campo = e.target as HTMLElement;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(campo.tagName) && !campo.dataset.v) {
      if (!['checkbox', 'color', 'radio'].includes((campo as HTMLInputElement).type)) return;
      if (Object.keys(campo.dataset).length) return;
    }
    const t = (e.target as HTMLElement).closest(
      '[data-help],[data-a],[data-cx],[data-v],[data-dm],[data-l],[data-th],[data-md],[data-dr],[data-dx],[data-dsel],[data-cm],[data-cmp],[data-mx],[data-px],' +
      '[data-mm],[data-pa],[data-pdof],[data-arv],[data-vsel],[data-vx],[data-vd],[data-vr],[data-r],[data-pnx],[data-hv],[data-sk],[data-km],[data-dtb],[data-bx],[data-bs],[data-bc],[data-bpd],[data-bph],[data-bpl]') as HTMLElement | null;
    if (!t) return;
    const d = t.dataset;
    /* «?»: abre o cierra su ayuda EN SITIO, sin repintar (ver `help()` en
       panels/fmt.ts): el foco se queda en el botón y el estado se recuerda. */
    if (d.help !== undefined) {
      const abre = t.getAttribute('aria-expanded') !== 'true';
      t.setAttribute('aria-expanded', String(abre));
      const txt = document.getElementById('hp-' + d.help);
      if (txt) txt.hidden = !abre;
      setHelp(d.help, abre);
      return;
    }
    /* los botones de la lista de varios puntos: `acción[:id[:valor]]`. Tocan el
       documento (anclaje), así que se recalcula todo y commit() lo apila. */
    if (d.dtb !== undefined) {
      const [ac, id, val] = d.dtb.split(':');
      if (ac === 'add') addDatum();
      else if (ac === '321') seedDatums321();
      else if (ac === 'fix') { if (!datumsFromFixture()) alert(noFixtureMsg()); }
      else if (ac === 'clear') ST.datums = [];
      else if (ac === 'del') removeDatum(id);
      else if (ac === 'f') setDatum(id, 'f', +val);
      recomputeAll(); renderLeft(); renderRight(); renderStatus(); rebuildScene();
      return;
    }
    /* pandeo: borrar un pandeo de la tabla, o seleccionar su fila */
    if (d.bx !== undefined) {
      const p = bowCur();
      if (p) { p.items.splice(+d.bx, 1); bowUI.item = -1; bowUI.sgn = {}; }
      bowRedraw(true);
      return;
    }
    /* elegir un pandeo (fila de la tabla o ficha): solo cambia lo que se edita */
    if (d.bs !== undefined || d.bc !== undefined) { bowUI.item = +(d.bs ?? d.bc ?? -1); bowRedraw(false); return; }
    if (d.bpl !== undefined) { bowLeg(+d.bpl); return; }
    if (d.bpd !== undefined) { bowDir(d.bpd); return; }
    if (d.bph !== undefined) { bowShape(d.bph); return; }
    /* «Comparar»: un conmutador de A o de B. Es borrador de interfaz (no toca ST
       ni apila un paso) y solo repinta la tabla; la escena no cambia. */
    if (d.cx !== undefined) { condToggle(d.cx); renderRight(); return; }
    if (d.l !== undefined) { setLang(d.l); renderAll(); return; }
    if (d.th !== undefined) { setTheme(d.th); return; }
    if (d.md !== undefined) {
      /* en el teléfono Compensar vive en el cajón ☰: elegirlo lo cierra */
      if (ST.drawer === 'menu') openDrawer(null);
      setMode(d.md as Mode); return;
    }
    /* el mismo menú abre y cierra su cajón */
    if (d.dr !== undefined) { openDrawer(ST.drawer === d.dr ? null : d.dr); return; }
    if (d.v !== undefined) { d.v === 'fit' ? fitView() : setView(d.v as ViewName); return; }
    if (d.cm !== undefined) { ST.view.cmode = d.cm as 'solid' | 'dev' | 'map'; renderShell(); rebuildScene(); return; }
    /* «Comparar contra»: solo cambia lo que se MIRA (Medir y colores de la
       escena). Es estado de vista, como `cmode`: ni toca la compensación ni
       apila un paso. */
    if (d.cmp !== undefined) { setCmp(d.cmp); return; }
    if (d.dm !== undefined) { ST.datum = d.dm as DatumMode; refresh(); return; }
    /* el método de medida: nube/CSV o por ángulos. Es estado de interfaz, no
       del documento, así que ni toca ST ni apila un paso. */
    if (d.mm !== undefined) { angUI.method = d.mm; ptUI.on = d.mm === 'points'; renderPanels(); rebuildScene(); return; }
    /* «Por puntos»: cómo se leen los puntos medidos (borrador de interfaz) */
    if (d.pa !== undefined) {
      if (d.pa === 'pivot' || d.pa === 'best') ptUI.align = d.pa;
      renderPanels(); rebuildScene(); return;
    }
    /* «Por puntos»: qué mueve el motor, todo o solo rodados y ángulos */
    if (d.pdof !== undefined) {
      if (d.pdof === 'all' || d.pdof === 'angles') ptUI.dof = d.pdof;
      renderPanels(); rebuildScene(); return;
    }
    /* reportes de una pieza por ángulos: borrar uno toca el documento (commit
       lo apila); ver cuál se edita es estado de interfaz y no apila nada. */
    if (d.a === 'angrdel') {
      const ds = angleDs(), k = +(d.k ?? -1);
      if (ds && Number.isInteger(k) && removeReport(ds, k)) {
        if (angUI.rep === k) angUI.rep = -1; else if (angUI.rep > k) angUI.rep -= 1;
        renderPanels(); rebuildScene(); drawRibbon();
      }
      return;
    }
    if (d.arv !== undefined) { angUI.rep = +d.arv; renderPanels(); return; }
    if (d.sk !== undefined) { setSecKind(d.sk); return; }
    if (d.km !== undefined) { setKMode(d.km); return; }
    if (d.vsel !== undefined) { varActivate(d.vsel); return; }
    if (d.vd !== undefined) { varDuplicate(variantById(d.vd)); return; }
    if (d.vx !== undefined) { varDelete(d.vx); return; }
    if (d.vr !== undefined) { ST.ref = d.vr; refresh(); return; }
    /* borrar una cota. El botón existía desde que se añadieron las cotas y no
       lo escuchaba nadie: se veía, se pulsaba y no pasaba nada. */
    if (d.mx !== undefined) {
      ST.marks = ST.marks.filter(m => m.id !== d.mx);
      renderLeft(); renderRight(); rebuildScene();
      return;
    }
    /* borrar un pedestal. No renumera los que quedan: el nombre es del taller
       —está escrito en el pedestal— y renumerarlo aquí lo despegaría del que
       hay atornillado a la mesa. */
    /* Qué barra se enseña con el amarre puesto, y con ella contra cuál se mide
       TODO. No es una capa más: es la pregunta «¿cuál de las dos estoy mirando?»,
       y por eso vive en la pestaña del amarre y no en la paleta de capas.
       Hasta el 2026-09-14 eran dos interruptores —«Medir contra» y «Ver»— y se
       podían poner distintos: la barra sujeta en pantalla con los puntos, las
       etiquetas y las cifras en la libre. El taller pidió uno: lo que se ve es
       lo que se mide, en todos los modelos a la vez. `refHeld` sigue siendo el
       dato que se guarda y se deshace; las capas solo deciden si la libre se
       dibuja además como referencia. */
    if (d.hv !== undefined) {
      ST.restraint.refHeld = d.hv !== 'free';
      ST.layers.nom.on = d.hv !== 'held';
      /* Y las OTRAS variantes con la activa: su capa es independiente, así que
         sin esto elegir «sujeta» dejaba la activa sujeta y la referencia
         dibujada LIBRE al lado. Eso no compara nada — es la mitad de cada
         cosa— y es justo lo que se veía en pantalla. */
      ST.layers.var.on = d.hv !== 'held';
      ST.layers.held.on = d.hv !== 'free';
      renderShell(); renderLeft(); renderRight(); renderStatus(); rebuildScene(); drawRibbon();
      return;
    }
    /* borrar un pin. Como con los pedestales, no renumera los que quedan: el
       nombre es del taller, no un índice. */
    if (d.pnx !== undefined) {
      ST.pins = ST.pins.filter(p => p.id !== d.pnx);
      renderRight(); rebuildScene();
      return;
    }
    if (d.px !== undefined) {
      ST.fixture = ST.fixture.filter(p => p.id !== d.px);
      renderRight(); rebuildScene();
      return;
    }
    if (d.dx !== undefined) {
      ST.datasets = ST.datasets.filter(x => x.id !== d.dx);
      if (!ST.datasets.some(x => x.id === ST.dsActive)) {
        ST.dsActive = ST.datasets[0] ? ST.datasets[0].id : null;
      }
      renderPanels(); rebuildScene(); drawRibbon(); return;
    }
    if (d.dsel !== undefined) {
      ST.dsActive = d.dsel;
      /* elegir una pieza por ángulos lleva el panel a su método, y una de
         nube a la nube: la pieza que se mira y el método que se enseña no se
         separan */
      const sel = ST.datasets.find(x => x.id === d.dsel);
      /* «Por puntos» no tiene piezas propias (la medida es una nube): quien la
         está usando no sale de ahí por elegir una pieza */
      if (sel) {
        angUI.method = sel.method === 'angles' ? 'angles' : (angUI.method === 'points' ? 'points' : 'cloud');
        angUI.note = ''; angUI.rep = -1; ptUI.on = angUI.method === 'points';
      }
      renderPanels(); rebuildScene(); drawRibbon(); return;
    }
    if (d.a === 'setpiv') { setPivot(+(d.i ?? 0)); return; }
    if (d.a !== undefined) {
      /* el reporte tapa todo: desde el cajón ☰ se cierra antes, para no
         dejarlo abierto debajo */
      if (d.a === 'report' && ST.drawer === 'menu') openDrawer(null);
      action(d.a); return;
    }
    if (d.r !== undefined) { selectBend(+d.r); return; }
  }
}
