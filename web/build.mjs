#!/usr/bin/env node
/**
 * Compila  src/*  ->  ../index.html  +  barcomp_viewer.html
 * (un solo archivo, offline, file://)
 *
 *     node build.mjs          (o  npm run build)
 *
 * esbuild empaqueta src/app.ts y todo lo que importa —incluido three.js y
 * OrbitControls— en un IIFE que se puede empotrar en un <script> inline. No
 * queda ningún import en tiempo de ejecución, ningún fetch y ninguna CDN: el
 * HTML resultante abre con doble clic en un taller sin red.
 *
 * Requiere `npm install` una sola vez (three + esbuild quedan en node_modules).
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
/* Dos salidas del MISMO archivo:
   · ../index.html         lo que publica GitHub Pages (raíz del repo)
   · barcomp_viewer.html   copia local para abrir con doble clic; va en .gitignore */
const PAGE = path.join(ROOT, '..', 'index.html');
const LOCAL = path.join(ROOT, 'barcomp_viewer.html');

const result = await build({
  entryPoints: [path.join(SRC, 'app.ts')],
  bundle: true,
  format: 'iife',
  target: ['chrome110', 'firefox110', 'safari16'],
  minify: true,
  /* 'eof' y no 'none': el artefacto REDISTRIBUYE three.js, y su licencia MIT
     pide que el aviso de copyright viaje con la copia. Con 'none' se borraba,
     y el HTML que se publica en Pages y se copia por USB al taller incumplia
     la licencia de su unica dependencia. Con 'eof' el aviso baja al final del
     bundle y se mantiene solo si manana entra otra libreria. */
  legalComments: 'eof',
  charset: 'utf8',
  write: false,
  logLevel: 'info',
});

let js = result.outputFiles[0].text;
/* app.css primero (tokens y base); luego un archivo por función, en orden
   alfabético para que el build salga igual en todas partes */
const CSSDIR = path.join(SRC, 'css');
const css = [path.join(SRC, 'app.css'),
  ...fs.readdirSync(CSSDIR).filter(f => f.endsWith('.css')).sort().map(f => path.join(CSSDIR, f))]
  .map(f => fs.readFileSync(f, 'utf8')).join('\n');

/* `</script` dentro del bundle cerraría el bloque antes de tiempo. Solo puede
   aparecer dentro de una cadena (el HTML del reporte), y ahí `<\/script` es
   exactamente el mismo texto. */
js = js.replaceAll('</script', '<\\/script');
if (/<\/script/i.test(css)) {
  console.error('app.css contiene "</script>": rompería el HTML.');
  process.exit(1);
}

/* Sello de compilación. Sin esto, una copia en el taller y otra en Pages son
   indistinguibles, y un número calculado con una versión vieja del motor es
   indepurable. `sucio` avisa de un build hecho sobre cambios sin commitear. */
const git = (cmd, fallback) => {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return fallback;
  }
};
const ver = {
  sha: git('git rev-parse --short HEAD', 'sin-git'),
  fecha: new Date().toISOString().slice(0, 16).replace('T', ' '),
  sucio: git('git status --porcelain', '') !== '',
};

let html = fs.readFileSync(path.join(SRC, 'shell.html'), 'utf8');
html = html
  .replace('/*__CSS__*/', () => css)
  .replace('/*__VER__*/', () => JSON.stringify(ver))
  .replace('/*__APP__*/', () => js);
if (html.includes('/*__')) {
  console.error('Quedaron marcadores sin sustituir en shell.html.');
  process.exit(1);
}

/* El artefacto REDISTRIBUYE three.js: su aviso de copyright tiene que ir
   dentro. Esto no es un recordatorio, es una condicion de la compilacion —
   volver a `legalComments: 'none'` la rompe aqui en vez de publicar un HTML
   que incumple la licencia de su unica dependencia. Ver THIRD-PARTY.md. */
if (!/Three\.js Authors/i.test(html)) {
  console.error('El artefacto no lleva el aviso de licencia de three.js.');
  console.error('Revisa `legalComments` en este mismo archivo. Ver THIRD-PARTY.md.');
  process.exit(1);
}

/* BARCOMP_OUT: escribir solo ahí, para probar sin tocar la página publicada */
if (process.env.BARCOMP_OUT) {
  fs.writeFileSync(process.env.BARCOMP_OUT, html, 'utf8');
  console.log(`${(html.length / 1024).toFixed(0)} KB  ->  ${process.env.BARCOMP_OUT}`);
  process.exit(0);
}
fs.writeFileSync(PAGE, html, 'utf8');
fs.writeFileSync(LOCAL, html, 'utf8');
console.log(`${(html.length / 1024).toFixed(0)} KB  ->  ${PAGE}`);
console.log(`${(html.length / 1024).toFixed(0)} KB  ->  ${LOCAL}`);
console.log(`versión ${ver.sha}${ver.sucio ? '+sucio' : ''}  ${ver.fecha}`);
