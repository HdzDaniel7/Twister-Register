#!/usr/bin/env node
/** Pruebas del motor de estudio (study, studylever, studyorder).
 *      node test/estudio.test.js        Sale con código 1 si algo falla. */
import * as E from '../src/engine.ts';
import * as S from '../src/engine/study.ts';
import * as L from '../src/engine/studylever.ts';
import * as O from '../src/engine/studyorder.ts';

let fails = 0, count = 0;
function ok(name, cond, detail = '') {
  count++;
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}
const near = (a, b, t = 1e-6) => a !== null && Math.abs(a - b) <= t;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rnd = E.mulberry32(7);
const rint = n => Math.floor(rnd() * n);

/* barra: filas [rot, angle, twist?] */
const bar = (rows, extra = {}) => E.normalizeModel({
  section: { width: 40, thickness: 12, ...extra }, tail: 150,
  bends: rows.map(([rot, angle, twist = 0]) => ({ feed: 150, rot, angle, radius: 30, twist })),
});
const sec = (idx, o = {}) => ({
  id: 's', name: '', color: '#000000', invert: false, target: null, tol: null,
  members: idx.map(i => (Array.isArray(i) ? { i: i[0], k: i[1] } : { i, k: 1 })), ...o,
});
const T = (leg, face = 'T+') => ({ leg, face });
const samePis = (a, b, t = 1e-6) => {
  const p = E.fk(a).pis, q = E.fk(b).pis;
  return p.length === q.length && p.every((v, i) => v.distanceTo(q[i]) <= t);
};

console.log('\n— planos y relaciones —');
{
  const m = bar([[0, 30]]);
  const r = S.relate(m, T(0), T(1));
  ok('un doblez de 30 de plano: angle/inner/acute', near(r.angle, 30) && near(r.inner, 150) && near(r.acute, 30));
  ok('flat = +30, edge 0, twist 0', near(r.flat, 30) && near(r.edge, 0) && near(r.twist, 0), `${r.flat}`);
  const w = S.relate(bar([[90, 30]]), T(0, 'W+'), T(1, 'W+'));
  ok('de canto: edge = +30, flat 0, cantos a 30', near(w.edge, 30) && near(w.flat, 0) && near(w.angle, 30), `${w.edge}`);
  const n = S.relate(m, T(0), T(1), { plusFlat: -1, plusEdge: 1 });
  ok('plusFlat invierte flat', near(n.flat, -30));
  const tw = S.relate(bar([[0, 0, 25]]), T(0), T(1));
  ok('torsión pura 25: twist = 25 y cara a 25', near(tw.twist, 25) && near(tw.angle, 25) && near(tw.flat, 0));
  /* tramo 0: feed 150, trim 30·tan15; centro = (150 − trim)/2, y = espesor/2 */
  const p = S.planeOf(m, T(0));
  ok('centro de cara en la parte recta', near(p.p.x, (150 - 30 * Math.tan(Math.PI / 12)) / 2) && near(p.p.y, 6) && near(p.p.z, 0));
  ok('canto a medio ancho', near(S.planeOf(m, T(0, 'W-')).p.z, -20));
  ok('plano: u, v, n a derechas', p.u.clone().cross(p.v).distanceTo(p.n) < 1e-12);
  ok('gap entre las dos caras del tramo = −12', near(S.relate(m, T(0), T(0, 'T-')).gap, -12));
  const c = S.relate(m, T(0, 'C0'), T(1, 'C1'));
  ok('tapas: normales a 150 (180 − 30)', near(c.angle, 150), `${c.angle}`);
  ok('tapas fuera de su tramo no valen', !S.planeOf(m, T(1, 'C0')).ok && !S.planeOf(m, T(0, 'C1')).ok);
  ok('tramo inexistente', !S.planeOf(m, T(2)).ok && !S.planeOf(m, T(-1)).ok && !S.relate(m, T(0), T(5)).ok);
  const z = bar([]);
  ok('0 dobleces: entrada = cola', near(S.relate(z, T(0), T(0, 'T-')).angle, 180) && near(S.relate(z, T(0, 'C0'), T(0, 'C1')).gap, -150));
  const rd = bar([[0, 20]], { kind: 'round', width: 16 });
  ok('redonda: media del diámetro en ambas caras', near(S.planeOf(rd, T(0)).p.y, 8) && near(S.planeOf(rd, T(0, 'W+')).p.z, 8));
}

{
  /* redonda: sin caras, dos costados comparan la DIRECCIÓN de los tramos */
  const rd = bar([[90, 30]], { kind: 'round', width: 16 });
  ok('redonda: canto de 30 da 30 entre tramos', near(S.relate(rd, T(0), T(1)).angle, 30) && near(S.relate(rd, T(0), T(1)).inner, 150));
}

console.log('\n— qué cara se tocó —');
{
  const m = bar([[0, 40], [90, 25]]);
  const S0 = E.buildPath(m).samples, K = E.fk(m), L = E.legSpans(m);
  let good = 0, all = 0;
  for (let leg = 0; leg <= 2; leg++) {
    for (const face of ['T+', 'T-', 'W+', 'W-']) {
      const pl = S.planeOf(m, T(leg, face), K);
      const r = S.faceAt(m, pl.p, pl.n, S0);
      /* la normal al revés no cambia el lado: manda dónde cayó el punto */
      const back = S.faceAt(m, pl.p, pl.n.clone().negate(), S0);
      all++; if (r && r.leg === leg && r.face === face && back && back.face === face) good++;
    }
  }
  ok('las 4 caras de los 3 tramos', good === all, `${good}/${all}`);
  const c0 = S.faceAt(m, S.planeOf(m, T(0, 'C0'), K).p, S.planeOf(m, T(0, 'C0'), K).n, S0);
  const c1 = S.faceAt(m, S.planeOf(m, T(2, 'C1'), K).p, S.planeOf(m, T(2, 'C1'), K).n, S0);
  ok('tapas', c0.face === 'C0' && c0.leg === 0 && c1.face === 'C1' && c1.leg === 2 && L.length === 3);
  ok('sin trayectoria no hay cara', S.faceAt(m, S0[0].p, S0[0].y, []) === null);
}

console.log('\n— rango tecleado —');
{
  const r = S.parseRange('3-7, 9', 12);
  ok('«3-7, 9»', same(r, { list: [2, 3, 4, 5, 6, 8], bad: false }), JSON.stringify(r));
  ok('invertido, con B y repetido', same(S.parseRange('B4 – B2; 3', 5), { list: [1, 2, 3], bad: false }));
  ok('fuera de la barra o basura: bad', S.parseRange('9', 5).bad && S.parseRange('a', 5).bad && !S.parseRange('a', 5).list.length);
}

console.log('\n— clases —');
{
  const c = S.bendClasses(bar([[89.6, 30]]))[0], d = S.bendClasses(bar([[90.4, 30]]))[0];
  ok('89.6 y 90.4 dan el mismo side', c.side === d.side && c.side === 1 && near(c.skew, -0.4) && near(d.skew, 0.4));
  const e = S.bendClasses(bar([[-90, 30]]))[0];
  ok('−90 es el otro lado', e.ori === 'W' && e.side === -1 && near(e.signed, -30) && near(e.skew, 0));
  ok('180 de plano voltea', near(S.bendClasses(bar([[180, 20]]))[0].signed, -20));
  ok('theta sin signo', near(S.bendClasses(bar([[0, -20]]))[0].theta, 20));
  const rd = S.bendClasses(bar([[89.6, 30], [0.8, 30]], { kind: 'round', width: 16 }));
  ok('redonda: ori T y lado estable junto a 90', rd.every(x => x.ori === 'T' && x.side === 1));
  ok('demoModel: 10 de plano y 5 de canto', S.bendClasses(E.demoModel()).filter(x => x.ori === 'W').length === 5);
}

console.log('\n— secciones —');
{
  const m = bar([[0, 30], [0, -10], [0, 25]]);
  const v = S.sectionValue(m, sec([0, 1, 2]));
  ok('suma 30−10+25 = 45, pos 55, neg −10', near(v.sum, 45) && near(v.pos, 55) && near(v.neg, -10));
  ok('planar: exacta y real.flat = 45', v.exact && near(v.real.flat, 45) && v.count === 3 && v.nT === 3 && !v.mixed);
  const k = S.sectionValue(m, sec([0, [1, -1], 2]));
  ok('peso −1: suma 65, ya no es el ángulo real', near(k.sum, 65) && !k.exact);
  const s = S.sectionValue(m, sec([0, 2]));
  ok('salteados: skipped [1], suma 55, no exacta', same(s.skipped, [1]) && near(s.sum, 55) && !s.exact);
  const i = S.sectionValue(m, sec([0, 1, 2], { invert: true }));
  ok('invert cambia el signo y sigue exacta', near(i.sum, -45) && i.exact);
  const mi = S.sectionValue(m, sec([0, 1, 2]), [true, false, true]);
  ok('lectura faltante', same(mi.missing, [1]) && near(mi.sum, 55) && mi.count === 2 && !mi.exact);
  const x = S.sectionValue(bar([[0, 30], [90, 40], [-90, 20]]), sec([0, 1, 2]));
  ok('mezcla de clases', x.mixed && !x.exact && x.nT === 2 && x.nW === 1);
  const w = S.sectionValue(bar([[90, 30], [0, 15]]), sec([0, 1]));
  ok('solo canto: exacta, edge = 45', w.exact && near(w.real.edge, 45) && near(w.sum, 45));
  ok('torsión en medio: no exacta', !S.sectionValue(bar([[0, 30, 10], [0, 20]]), sec([0, 1])).exact);
  const em = S.sectionValue(m, sec([]));
  ok('vacía', em.sum === 0 && em.real === null && !em.exact && em.skipped.length === 0);
  ok('barra de 0 dobleces', S.sectionValue(bar([]), sec([0])).count === 0);
  ok('redonda solo a 90: exacta', S.sectionValue(bar([[90, 30]], { kind: 'round', width: 16 }), sec([0])).exact);

  let good = true;
  for (let t = 0; t < 200; t++) {
    const n = 1 + rint(12);
    const flat = bar([...Array(n)].map(() => [0, Math.round((rnd() * 160 - 80) * 10) / 10]));
    const sense = { plusFlat: rnd() < 0.5 ? -1 : 1, plusEdge: 1 };
    const a = S.sectionValue(flat, sec([...Array(n).keys()]), null, sense);
    if (!(a.exact && Math.abs(E.wrap180(a.sum - a.real.flat)) < 1e-6)) good = false;
    const edge = bar([...Array(n)].map((_, i) => [i ? 0 : 90, rnd() * 100 - 50]));
    const b = S.sectionValue(edge, sec([...Array(n).keys()]));
    if (!(b.exact && Math.abs(E.wrap180(b.sum - b.real.edge)) < 1e-6)) good = false;
  }
  ok('aleatorias: planar sum == flat y canto sum == edge', good);

  const secs = [sec([0], { id: 'a' }), sec([2], { id: 'b' })];
  const cv = S.comboValue(m, { id: 'c', name: '', terms: [{ sec: 'a', k: 1 }, { sec: 'b', k: -2 }, { sec: 'no', k: 1 }], target: null, tol: null }, secs);
  ok('combo 30 − 2·25 = −20', near(cv.sum, -20) && same(cv.unknown, ['no']) && cv.missing.length === 0);
  const pair = { id: 'p', name: '', a: T(0), b: T(3), show: 'inner', target: null, tol: null };
  ok('pairValue inner = 135', near(S.pairValue(m, pair), 135));
  ok('pairValue sin tramo = null', S.pairValue(m, { ...pair, b: T(9) }) === null);
  ok('judge', S.judge(10, null, 1) === null && S.judge(null, 1, 1) === null
    && near(S.judge(10.5, 10, 1).dev, 0.5) && S.judge(10.5, 10, 1).ok && !S.judge(12, 10, 1).ok && !S.judge(10.1, 10, null).ok);
  /* ejes 0,0,90,90,0,0: la racha de canto es la sección W y no se repite */
  const au = S.autoSections(bar([[0, 10], [0, 10], [90, 10], [0, 10], [-90, 10], [0, 10]]));
  ok('autoSections', same(au.map(a => a.id), ['auto-T', 'auto-W', 'auto-run-1', 'auto-run-5']), au.map(a => a.id).join(' '));
  ok('autoSections: racha única no se duplica; 0 dobleces', S.autoSections(m).length === 1 && S.autoSections(bar([])).length === 0);
}

console.log('\n— norma y remapeo —');
{
  ok('vacío', S.studyIsEmpty(S.STUDY_EMPTY()) && S.studyIsEmpty(S.normStudy(null, 5)) && S.studyIsEmpty(S.normStudy('x', 0)));
  const n = S.normStudy({
    sections: [{ id: 'a', name: 'x'.repeat(200), color: 'url(x)', members: [{ i: 0, k: -1 }, { i: 0 }, { i: 9 }, { i: 1, k: NaN }], target: 'no', tol: -1 }, { id: 'a' }, null],
    pairs: [{ a: T(0), b: T(3), show: 'zzz' }, { a: T(0), b: T(4) }, { a: T(1, 'C0'), b: T(0) }],
    combos: [{ terms: [{ sec: 'a', k: 2 }, { sec: 'nada' }] }],
    pool: [{ val: 90, to: 1 }, { val: 91, to: 1 }, { val: 'x' }],
    plusFlat: -1, plusEdge: 7, order: { free: 1, seq: [2, 2, 9], group: 'ori' }, notes: 5,
  }, 3);
  const s0 = n.sections[0];
  ok('saneo de secciones', s0.name.length === 80 && s0.color !== 'url(x)' && same(s0.members, [{ i: 0, k: -1 }, { i: 1, k: 1 }]) && s0.target === null && s0.tol === null);
  ok('ids únicos', new Set(n.sections.map(s => s.id)).size === 2);
  ok('pares, combos, pool, orden', n.pairs.length === 1 && n.pairs[0].show === 'angle' && n.combos[0].terms.length === 1
    && n.pool.length === 2 && n.pool[1].to === null && n.plusFlat === -1 && n.plusEdge === 1 && same(n.order.seq, [2, 0, 1]) && n.notes === '');
  ok('tope de 200', S.normStudy({ sections: Array(500).fill({}) }, 3).sections.length === 200);

  const base = S.normStudy({
    sections: [{ id: 'a', members: [{ i: 0 }, { i: 1, k: -1 }, { i: 3 }] }],
    pairs: [0, 1, 2, 3, 4].map(k => ({ a: T(k), b: T(4, 'C1') })),
    pool: [{ val: 1, to: 2 }], order: { free: true, seq: [3, 2, 1, 0] },
  }, 4);
  const legs = s => s.pairs.map(p => p.a.leg);
  const ins = S.studyRemap(base, [0, 1, 3, 4]);   // insertado entre viejo 1 y 2
  ok('insertar: miembros y tramos', same(ins.sections[0].members.map(m => m.i), [0, 1, 4]) && same(legs(ins), [0, 1, 2, 4, 5]) && ins.pairs[0].b.leg === 5, legs(ins).join());
  ok('insertar: orden visual conserva y añade', same(ins.order.seq, [4, 3, 1, 2, 0]), ins.order.seq.join());
  const app = S.studyRemap(base, [0, 1, 2, 3], 5);
  ok('añadir al final: la cola sigue siendo la cola', same(legs(app), [0, 1, 2, 3, 5]));
  const del = S.studyRemap(base, [0, null, 1, 2]);
  ok('borrar el doblez 1', same(del.sections[0].members.map(m => m.i), [0, 2]) && same(legs(del), [0, 1, 1, 2, 3]) && del.pool[0].to === 1, legs(del).join());
  ok('borrar el último', same(legs(S.studyRemap(base, [0, 1, 2, null])), [0, 1, 2, 3, 3]));
  ok('borrar todo', same(legs(S.studyRemap(base, [null, null, null, null])), [0, 0, 0, 0, 0]));
  ok('no muta el original', same(legs(base), [0, 1, 2, 3, 4]));

  let good = true;
  for (let t = 0; t < 500; t++) {
    const nb = 1 + rint(9);
    const perm = [...Array(nb).keys()];
    for (let i = nb - 1; i > 0; i--) { const j = rint(i + 1); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const inv = []; perm.forEach((v, i) => { inv[v] = i; });
    const st = S.normStudy({
      sections: [{ members: [...Array(nb).keys()].map(i => ({ i })) }],
      pairs: [...Array(nb + 1).keys()].map(k => ({ a: T(k), b: T(0) })),
      order: { free: true, seq: inv }, pool: [{ val: 1, to: rint(nb) }],
    }, nb);
    const go = S.studyRemap(st, perm);
    if (new Set(legs(go)).size !== nb + 1) good = false;
    if (!same(S.studyRemap(go, inv), st)) good = false;
    /* insertar y borrar de vuelta */
    const at = rint(nb + 1);
    const up = [...Array(nb).keys()].map(i => (i < at ? i : i + 1));
    const down = [...Array(nb + 1).keys()].map(i => (i < at ? i : i === at ? null : i - 1));
    if (!same(S.studyRemap(S.studyRemap(st, up, nb + 1), down, nb), st)) good = false;
  }
  ok('aleatorias: permutación e inversa, insertar y borrar', good);
}

console.log('\n— palancas —');
{
  const m = bar([[0, 30], [0, -20]]);
  const flat = x => S.relate(x, T(0), T(x.bends.length)).flat;
  const g = L.levers(m, flat);
  ok('palancas ±1 según el signo del ángulo', near(g[0].dAngle, 1) && near(g[1].dAngle, -1), g.map(x => x.dAngle).join());
  const a = L.applyDeltas(m, [2, 2]);
  ok('applyDeltas: + dobla más', near(a.bends[0].angle, 32) && near(a.bends[1].angle, -22) && m.bends[0].angle === 30);
  ok('applyDeltas conserva rectas', near(E.straightOf(a, 1), E.straightOf(m, 1)) && near(E.tailStraight(a), E.tailStraight(m)));
  ok('applyDeltas en cero no mueve nada', same(L.applyDeltas(m, [0, 0]), m));
  /* un doblez de 0°: la punta gira sobre el PI con brazo = cola = 150 */
  const tl = L.tipLevers(bar([[0, 0]]));
  /* a ±h el trim es el mismo (se cancela) y el brazo es cola = 150 + trim(h) */
  const h = 0.05 * Math.PI / 180;
  const arm = (150 + 30 * Math.tan(h / 2)) * Math.sin(h) / 0.05;
  ok('palanca de punta = brazo·π/180', near(tl[0].mm, arm), `${tl[0].mm}`);
  /* meta: flat 10 → 15, dos palancas (+1, −1): Δ = (2.5, −2.5) */
  const s = L.suggest(m, flat, 15, {});
  ok('suggest norma mínima', s.reached && near(s.deltas[0], 2.5) && near(s.deltas[1], -2.5) && near(s.before, 10) && near(s.after, 15), s.deltas.join());
  const c = L.suggest(m, flat, 15, { maxStep: 1 });
  ok('tope', !c.reached && near(c.deltas[0], 1) && near(c.deltas[1], -1) && same(c.clamped, [0, 1]) && near(c.after, 12));
  const al = L.suggest(m, flat, 15, { allow: [false, true] });
  ok('solo permitidos', al.reached && al.deltas[0] === 0 && near(al.deltas[1], -5));
  const none = L.suggest(m, () => 3, 5, {});
  ok('sin palancas: ceros, sin NaN', !none.reached && same(none.deltas, [0, 0]));
  ok('cantidad null', !L.suggest(m, () => null, 5, {}).reached);
  ok('0 dobleces', L.suggest(bar([]), flat, 5, {}).deltas.length === 0 && L.levers(bar([]), flat).length === 0);
  ok('envoltura ±180', near(L.levers(bar([[0, 90], [0, 90]]), flat)[0].dAngle, 1));
  const t = L.tolStack(m, flat, [0.3, 0.4]);
  ok('tolStack 0.7 / 0.5', near(t.worst, 0.7) && near(t.rss, 0.5));

  const demo = E.demoModel();
  const q = x => S.relate(x, T(0), T(15)).angle;
  const d = L.suggest(demo, q, q(demo) - 5, { maxStep: 4 });
  ok('demo: bajar 5° el ángulo entre extremos', d.reached && d.deltas.every(v => Number.isFinite(v) && Math.abs(v) <= 4), `${d.before} → ${d.after}`);
  let good = true;
  for (let k = 0; k < 30; k++) {
    const r = bar([...Array(2 + rint(8))].map(() => [rint(2) * 90, rnd() * 80 - 40, rnd() < 0.3 ? rnd() * 10 : 0]));
    const qq = x => S.relate(x, T(0), T(x.bends.length)).angle;
    const goal = qq(L.applyDeltas(r, r.bends.map(() => rnd() * 2 - 1)));
    const res = L.suggest(r, qq, goal, {});
    if (!res.reached || !near(qq(L.applyDeltas(r, res.deltas)), goal)) good = false;
  }
  ok('aleatorias: suggest llega a la meta', good);

  const l = L.lotStats([1, 2, 3, null, 5, 6], 3, 2);
  ok('lote: media, sd, fuera', l.n === 5 && near(l.mean, 3.4) && near(l.sd, Math.sqrt(4.3)) && l.min === 1 && l.max === 6 && l.out === 1);
  ok('lote: cpk y deriva', near(l.cpk, 1.6 / (3 * Math.sqrt(4.3))) && near(l.trend, 1) && l.drift);
  ok('lote sin deriva', !L.lotStats([1, 2, 1, 2, 1], null, null).drift && L.lotStats([1, 2, 1, 2, 1], null, null).cpk === null);
  const e = L.lotStats([null], 1, 1);
  ok('lote vacío y corto', e.n === 0 && e.mean === null && L.lotStats([1, 9], 1, 1).cpk === null && !L.lotStats([1, 9], 1, 1).drift);
}

console.log('\n— orden y lecturas —');
{
  const order = { free: false, seq: [2, 0, 1], group: 'none' };
  const m = bar([[0, 10], [90, 10], [0, 10]]);
  const cls = S.bendClasses(m);
  ok('free apagado da el natural y conserva seq', same(O.orderRows(order, 3, cls, []), [{ key: 'all', rows: [0, 1, 2] }]) && same(order.seq, [2, 0, 1]));
  ok('free encendido', same(O.orderRows({ ...order, free: true }, 3, cls, [])[0].rows, [2, 0, 1]));
  ok('por tipo', same(O.orderRows({ ...order, group: 'ori' }, 3, cls, []), [{ key: 'T', rows: [0] }, { key: 'W', rows: [1, 2] }]));
  ok('por sección', same(O.orderRows({ ...order, group: 'section' }, 3, cls, [sec([1], { id: 'a' })]), [{ key: 'a', rows: [1] }, { key: '', rows: [0, 2] }]));
  ok('moveRow', same(O.moveRow([0, 1, 2, 3], 0, 2), [1, 2, 0, 3]) && same(O.moveRow([0, 1], 5, 0), [0, 1]));
  ok('normOrder repara', same(O.normOrder({ seq: [1, 1, 7, -1] }, 3), { free: false, seq: [1, 0, 2], group: 'none' }));

  const demo = E.demoModel();
  demo.bends[3].twist = 12;
  const id = [...Array(15).keys()];
  ok('identidad bit a bit', same(O.reorderBends(demo, id, 'stay'), demo) && same(O.reorderBends(demo, id, 'travel'), demo));
  ok('seq inválida no cambia', same(O.reorderBends(demo, [0, 0], 'stay'), demo));
  let good = true;
  for (let t = 0; t < 50; t++) {
    const p = id.slice();
    for (let i = 14; i > 0; i--) { const j = rint(i + 1); [p[i], p[j]] = [p[j], p[i]]; }
    const inv = []; p.forEach((v, i) => { inv[v] = i; });
    for (const f of ['stay', 'travel']) {
      const go = O.reorderBends(demo, p, f);
      const ax = E.axisAngles(demo), ax2 = E.axisAngles(go);
      if (!p.every((old, j) => Math.abs(E.wrap180(ax2[j] - ax[old])) < 1e-9 && go.bends[j].angle === demo.bends[old].angle
        && go.bends[j].twist === demo.bends[old].twist && go.bends[j].feed === demo.bends[f === 'stay' ? j : old].feed)) good = false;
      if (!samePis(O.reorderBends(go, inv, f), demo)) good = false;
    }
  }
  ok('permutar: eje absoluto, avances; inversa recupera', good);

  const r = O.matchReadings([120.2, 149.8], [150, 120, 90], { amb: 0.5 });
  ok('asignación clara', r[0].to === 1 && r[1].to === 0 && near(r[0].diff, 0.2) && near(r[1].diff, -0.2) && r[0].sure && r[1].sure);
  const amb = O.matchReadings([135], [135.2, 134.9], { amb: 0.5 });
  ok('doblez libre casi igual: dudosa', amb[0].to === 1 && !amb[0].sure);
  const more = O.matchReadings([90, 10, NaN], [90], { amb: 0.1 });
  ok('más lecturas que dobleces', more[0].to === 0 && more[1].to === null && more[2].to === null && !more[1].sure);
  ok('allow', O.matchReadings([90], [90, 100], { allow: [false, true], amb: 0 })[0].to === 1);
  ok('vacíos', O.matchReadings([], [1], { amb: 0 }).length === 0 && O.matchReadings([1], [], { amb: 0 })[0].to === null);

  const brute = (vals, nom) => {
    const k = Math.min(vals.length, nom.length);
    const all = [];
    const go = (r, used, cost, n, map) => {
      if (r === vals.length) { if (n === k) all.push({ cost, map }); return; }
      go(r + 1, used, cost, n, [...map, null]);
      nom.forEach((v, b) => { if (!used.has(b)) go(r + 1, new Set([...used, b]), cost + Math.abs(vals[r] - v), n + 1, [...map, b]); });
    };
    go(0, new Set(), 0, 0, []);
    return all;
  };
  let cost = true, sure = true;
  for (let t = 0; t < 300; t++) {
    const vals = [...Array(1 + rint(5))].map(() => rint(40) / 2);
    const nom = [...Array(1 + rint(5))].map(() => rint(40) / 2);
    const res = O.matchReadings(vals, nom, { amb: 1 });
    const all = brute(vals, nom);
    const best = Math.min(...all.map(a => a.cost));
    const got = res.reduce((s, x) => s + (x.to === null ? 0 : Math.abs(x.diff)), 0);
    const used = res.filter(x => x.to !== null).map(x => x.to);
    if (!near(got, best) || used.length !== Math.min(vals.length, nom.length) || new Set(used).size !== used.length) cost = false;
    res.forEach((x, i) => {
      if (x.to === null) return;
      const alt = Math.min(Infinity, ...all.filter(a => a.map[i] !== x.to).map(a => a.cost));
      if (x.sure !== !(alt - best <= 1 + 1e-9)) sure = false;
    });
  }
  ok('costo óptimo contra fuerza bruta', cost);
  ok('sure contra fuerza bruta', sure);
}

console.log(fails ? `\n${fails} de ${count} FALLAN` : `\n${count} pruebas pasaron`);
process.exit(fails ? 1 : 0);
