import { study } from './study.ts';
import { sections } from './sections.ts';
import { faces } from './faces.ts';
import { levers } from './levers.ts';
import { pool } from './pool.ts';
import { lot } from './lot.ts';
import { sheet } from './sheet.ts';
import { material } from './material.ts';
import { ends } from './ends.ts';

/* Una función nueva: su archivo al lado y una línea en cada lista. */
export type FeatKey = keyof typeof study.es
  | keyof typeof sections.es
  | keyof typeof faces.es
  | keyof typeof levers.es
  | keyof typeof pool.es
  | keyof typeof lot.es
  | keyof typeof sheet.es
  | keyof typeof material.es
  | keyof typeof ends.es;
const of = (l: 'es' | 'en' | 'de'): Record<FeatKey, string> => ({
  ...study[l], ...sections[l], ...faces[l], ...levers[l], ...pool[l], ...lot[l], ...sheet[l], ...material[l], ...ends[l],
});
export const FEAT_SAME: string[] = [study, sections, faces, levers, pool, lot, sheet, material, ends].flatMap(f => f.same);
export const FEAT = { es: of('es'), en: of('en'), de: of('de') };
