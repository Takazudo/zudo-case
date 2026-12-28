// zudo-block-v2-7U40HP viewer entry: explicit model adapter for the current
// EXPOSED-RAIL-01 assembly. The model JSON is loaded relative to this
// module on the preview origin, never from the zzmod deployment.
import { createScene } from './scene.js';
import { startCaseViewer } from '../shared/viewer-app.js';

const KINDS = {
  panels: 'printed', floor: 'printed', lidEdges: 'printed', lidRoof: 'printed',
  brackets: 'metal', hardware: 'metal', railHardware: 'metal',
  washers: 'washer', rails: 'rail', railPCB: 'pcb', railPads: 'pcb', railSpacers: 'spacer', feet: 'rubber',
};

startCaseViewer({
  id: 'zudo-block-v2-7u40hp',
  modelUrl: new URL('../models/zudo-block-v2-7u40hp.json', import.meta.url).href,
  createScene,
  kindFor: part => (part.cat.endsWith('polymer') ? 'washer' : KINDS[part.cat.replace(/^lid-/, '')]) || 'printed',
  // The 7U40 lid has only a display-only lift (model lid.open_lift_mm); no stand.
  lidStates: ['closed', 'open'],
});
