/* Smoke test por CDP: no depende de la salida por consola de Edge, que en
   Windows es un binario de subsistema GUI y no siempre engancha stdout.
   Lanza Edge headless con puerto de depuración, se conecta por WebSocket
   (Node 22+ trae WebSocket global) y evalúa el guion dentro de la página. */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { edgeBinary, pageUrl, makeProfile, HEADLESS_FLAGS } from './edge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EDGE = edgeBinary();
/* puerto único por proceso: Edge deja un navegador vivo aunque se mate el
   lanzador, y un puerto reutilizado devuelve el target del zombi. */
const PORT = 9411 + (process.pid % 400);
const PAGE = pageUrl(process.argv[2]);
const PROBE = process.argv[3] || path.join(HERE, 'probe_ui.js');
const PROFILE_DIR = makeProfile('ep_');

const sleep = ms => new Promise(r => setTimeout(r, ms));

const child = spawn(EDGE, [
  ...HEADLESS_FLAGS,
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=' + PROFILE_DIR,
  '--window-size=1680,960',
  PAGE,
], { stdio: 'ignore', detached: false });

let ws = null;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      target = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch { /* todavía no levanta */ }
  }
  if (!target) throw new Error('Edge no expuso ningún target en el puerto ' + PORT);

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = e => rej(new Error('WS: ' + (e.message || 'error')));
  });

  let id = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id;
    pending.set(n, m => (m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });

  const evaluate = async expr => {
    const r = await send('Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description
        || r.exceptionDetails.text);
    }
    return r.result.value;
  };

  await send('Runtime.enable');
  /* Tamaño fijo: con CI=1 va `--no-sandbox`, el navegador pinta una barra de
     aviso y la página perdía 47 px de alto; las pruebas de distribución fallaban
     solo en el CI. */
  await send('Emulation.setDeviceMetricsOverride',
    { width: 1656, height: 868, deviceScaleFactor: 1, mobile: false });
  /* y tema del sistema fijo: el Chrome de Linux arranca en claro */
  await send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  /* esperar a que la app haya arrancado de verdad */
  for (let i = 0; i < 40; i++) {
    if (await evaluate('!!(window.BARCOMP && window.BARCOMP.ST.model && document.querySelector("[data-md]"))')) break;
    await sleep(250);
  }
  const ready = await evaluate('!!(window.BARCOMP && window.BARCOMP.ST.model && document.querySelector("[data-md]"))');
  if (!ready) throw new Error('la aplicación no arrancó (window.BARCOMP ausente)');

  /* el guion grande y, dentro de su mismo ámbito, uno por función (tools/probes) */
  const END = "return log.join('\\n');";
  const DIR = path.join(HERE, 'probes');
  const extra = fs.readdirSync(DIR).filter(f => f.endsWith('.js')).sort()
    .map(f => `{\n${fs.readFileSync(path.join(DIR, f), 'utf8')}\n}`).join('\n');
  const raw = fs.readFileSync(PROBE, 'utf8'), cut = raw.lastIndexOf(END);
  const probe = process.argv[3] || cut < 0 ? raw : raw.slice(0, cut) + extra + '\n' + END;
  const log = await evaluate(`(function(){${probe}})()`);
  console.log(log);
  const bad = String(log).split('\n').filter(l => /^(FALLA|ERROR|ALERT)/.test(l));
  console.log(bad.length ? `\n${bad.length} PROBLEMA(S)` : '\nsin excepciones');
  process.exitCode = bad.length ? 1 : 0;
} catch (err) {
  console.error('ERROR ' + err.message);
  process.exitCode = 2;
} finally {
  try {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ id: 99999, method: 'Browser.close' }));
      await sleep(300);
    }
  } catch { /* da igual */ }
  try { ws && ws.close(); } catch { /* ya cerrado */ }
  child.kill();
  try {
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  } catch { /* Edge puede seguir con algún archivo tomado */ }
}
