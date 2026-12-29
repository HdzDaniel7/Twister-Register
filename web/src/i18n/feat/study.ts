/* Textos del modo Estudio (armazón). Un archivo por función, con los tres
   idiomas juntos: `feature()` exige las mismas claves en los tres. */
import { feature } from './feature.ts';

export const study = feature({
  modeStudy: 'Estudio', modeStudyTip: 'Relacionar caras y secciones, predecir cambios y llevar hojas de cálculo',
  stRel: 'Relaciones', stPred: 'Predicción', stRead: 'Lecturas', stSheet: 'Hoja',
  stSec: 'Secciones', stFace: 'Caras y planos', stLever: 'Qué doblez mover', stTol: 'Tolerancias',
  stPool: 'Lecturas sueltas', stLot: 'Lote', stMat: 'Material', stEnds: 'Extremos y marcas',
}, {
  modeStudy: 'Study', modeStudyTip: 'Relate faces and sections, predict changes and keep worksheets',
  stRel: 'Relations', stPred: 'Prediction', stRead: 'Readings', stSheet: 'Sheet',
  stSec: 'Sections', stFace: 'Faces and planes', stLever: 'Which bend to move', stTol: 'Tolerances',
  stPool: 'Loose readings', stLot: 'Batch', stMat: 'Material', stEnds: 'Ends and marks',
}, {
  modeStudy: 'Studie', modeStudyTip: 'Flächen und Abschnitte verknüpfen, Änderungen vorhersagen, Tabellen führen',
  stRel: 'Beziehungen', stPred: 'Vorhersage', stRead: 'Messwerte', stSheet: 'Tabelle',
  stSec: 'Abschnitte', stFace: 'Flächen und Ebenen', stLever: 'Welche Biegung ändern', stTol: 'Toleranzen',
  stPool: 'Lose Messwerte', stLot: 'Los', stMat: 'Werkstoff', stEnds: 'Enden und Marken',
}, ['stMat']);
