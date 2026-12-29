/* Clics y cambios de la pestaña «Secciones» (atributos data-se*). Todo lo que se
   guarda pasa por `editExt`: un paso de deshacer y repintado. Lo que es de
   pantalla (sección resaltada, barra mirada) va en `studyUI`. */
import * as E from '../../engine.ts';
import { ST, REF } from '../../state.ts';
import { T, LANG } from '../../i18n.ts';
import { study, studyUI, freeId } from '../../studystate.ts';
import { editExt } from '../edit.ts';
import { renderRight } from '../../panels.ts';
import { rebuildScene } from '../../scene.ts';
import { parseDec } from '../../panels/angles.ts';
import { sectionRows, barsMatrix, secName } from '../../panels/study/sections.ts';
import { gridCopyMatrix } from '../events/grid.ts';
import { download, safeName } from '../../io.ts';

const repaint = (): void => { renderRight(); rebuildScene(); };
const edit = (fn: (s: E.Study) => void): void => editExt(x => fn(x.study), { scene: true });

export function newSection(s: E.Study, members: E.StudySection['members'] = [], name = ''): E.StudySection {
  const id = freeId('s', s.sections);
  const sec: E.StudySection = {
    id, name: name || `${T('sec_one')} ${s.sections.length + 1}`,
    color: E.SECTION_COLORS[s.sections.length % E.SECTION_COLORS.length],
    members, invert: false, target: null, tol: null,
  };
  s.sections.push(sec);
  studyUI.sec = id;
  return sec;
}

/** La tabla al portapapeles: TSV, con coma decimal en es/de. */
export function copyMatrix(m: string[][], attr: 'data-se' | 'data-fa'): void {
  const text = gridCopyMatrix(m, LANG.cur !== 'en');
  const done = (ok: boolean): void => {
    const el = document.querySelector(`[data-msg="${attr}"]`);
    if (el) el.textContent = T(ok ? 'sec_copied' : 'sec_copyFail');
  };
  /* bajo file:// no siempre hay API de portapapeles: queda el camino viejo */
  const old = (): void => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    done(ok);
  };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), old);
  else old();
}
export function csvMatrix(m: string[][], name: string): void {
  const comma = LANG.cur !== 'en', sep = comma ? ';' : ',';
  const cell = (v: string): string => {
    const t = comma && /^-?\d+\.\d+$/.test(v) ? v.replace('.', ',') : v;
    return t.includes(sep) || /["\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  /* la marca de orden de bytes es lo que hace que Excel lea los acentos */
  download(`${safeName(name)}.csv`, '﻿' + m.map(r => r.map(cell).join(sep)).join('\r\n'), 'text/csv');
}

function click(action: string): void {
  const [act, id, arg] = action.split(':');
  const has = (s: E.Study): E.StudySection => s.sections.find(x => x.id === id)!;
  const n = REF().base.bends.length;

  switch (act) {
    case 'sense':
      edit(s => { if (id === 'flat') s.plusFlat = arg === '-1' ? -1 : 1; else s.plusEdge = arg === '-1' ? -1 : 1; });
      return;
    case 'new': edit(s => { newSection(s); }); return;
    case 'auto': {
      edit(s => {
        for (const a of E.autoSections(REF().base)) {
          const same = s.sections.some(x => x.members.length === a.members.length
            && x.members.every((m, k) => m.i === a.members[k].i && m.k === 1));
          if (same) continue;
          const name = a.id === 'auto-T' ? T('sec_flatName') : a.id === 'auto-W' ? T('sec_edgeName') : a.name;
          newSection(s, a.members, name);
        }
      });
      return;
    }
    case 'show': studyUI.sec = id; repaint(); return;
    case 'chip':
      studyUI.sec = id;
      edit(s => {
        const sec = has(s), i = +arg;
        const m = sec.members.find(x => x.i === i);
        /* fuera → suma → resta → fuera */
        if (!m) { sec.members.push({ i, k: 1 }); sec.members.sort((a, b) => a.i - b.i); }
        else if (m.k > 0) m.k = -1;
        else sec.members = sec.members.filter(x => x !== m);
      });
      return;
    case 'allT': case 'allW': {
      const want = act === 'allT' ? 'T' : 'W';
      studyUI.sec = id;
      delete studyUI.range[id];
      edit(s => {
        has(s).members = E.bendClasses(REF().base).filter(c => c.ori === want).map(c => ({ i: c.i, k: 1 }));
      });
      return;
    }
    case 'inv': edit(s => { const sec = has(s); sec.invert = !sec.invert; }); return;
    case 'dup':
      edit(s => {
        const src = has(s);
        const copy = newSection(s, src.members.map(m => ({ ...m })), `${secName(src)} 2`);
        copy.invert = src.invert; copy.target = src.target; copy.tol = src.tol;
      });
      return;
    case 'del':
      delete studyUI.range[id];
      edit(s => {
        s.sections = s.sections.filter(x => x.id !== id);
        for (const c of s.combos) c.terms = c.terms.filter(t => t.sec !== id);
      });
      return;
    case 'cnew':
      edit(s => {
        const cid = freeId('c', s.combos);
        s.combos.push({
          id: cid, name: `${T('sec_comboOne')} ${s.combos.length + 1}`,
          terms: s.sections.slice(0, Math.min(2, n + 1)).map(x => ({ sec: x.id, k: 1 })), target: null, tol: null,
        });
      });
      return;
    case 'cdel': edit(s => { s.combos = s.combos.filter(c => c.id !== id); }); return;
    case 'copy': copyMatrix(barsMatrix(sectionRows()), 'data-se'); return;
    case 'csv': csvMatrix(barsMatrix(sectionRows()), T('sec_title')); return;
  }
}

function change(field: string, el: HTMLInputElement): void {
  const [f, id, sub] = field.split(':');
  const raw = el.value;
  if (f === 'bar') { studyUI.bar = raw; repaint(); return; }
  const num = parseDec(raw);
  /* algo tecleado que no es un número no borra lo que había */
  const bad = raw.trim() !== '' && num === null;
  const sec = study().sections.find(x => x.id === id);
  switch (f) {
    case 'name': edit(s => { s.sections.find(x => x.id === id)!.name = raw.slice(0, 80); }); return;
    case 'color': edit(s => { s.sections.find(x => x.id === id)!.color = raw; }); return;
    case 'range': {
      const r = E.parseRange(raw, REF().base.bends.length);
      if (!raw.trim()) { delete studyUI.range[id]; renderRight(); return; }
      if (r.bad || !r.list.length || !sec) { studyUI.range[id] = raw; renderRight(); return; }
      delete studyUI.range[id];
      studyUI.sec = id;
      edit(s => {
        const x = s.sections.find(y => y.id === id)!;
        x.members = r.list.map(i => ({ i, k: x.members.find(m => m.i === i)?.k || 1 }));
      });
      return;
    }
    case 'target': case 'tol': case 'ctarget': case 'ctol': {
      if (bad || (num !== null && num < 0 && f.endsWith('tol'))) { renderRight(); return; }
      edit(s => {
        const x = f[0] === 'c' ? s.combos.find(y => y.id === id)! : s.sections.find(y => y.id === id)!;
        if (f.endsWith('tol')) x.tol = num; else x.target = num;
      });
      return;
    }
    case 'cname': edit(s => { s.combos.find(x => x.id === id)!.name = raw.slice(0, 80); }); return;
    case 'fac':
      if (bad) { renderRight(); return; }
      edit(s => {
        const c = s.combos.find(x => x.id === id)!;
        const t = c.terms.find(x => x.sec === sub);
        if (!num) c.terms = c.terms.filter(x => x.sec !== sub);
        else if (t) t.k = num;
        else c.terms.push({ sec: sub, k: num });
      });
      return;
  }
}

/** Escuchas propias de esta función, por delegación en document.body. */
export function bindSections(): void {
  document.body.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-se]');
    if (t && ST.mode === 'study') click(t.dataset.se!);
  });
  document.body.addEventListener('change', e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset?.sef !== undefined) change(t.dataset.sef, t);
  });
}
