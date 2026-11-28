// 10BOX-v2 viewer entry: explicit model adapter for the current 10BOX-V2-FEEDBACK-R02
// assembly (body, lid, rails, spacers and stand). The model JSON is loaded relative
// to this module on the preview origin, never from the zzmod deployment.
import { createScene } from './scene.js';
import { startCaseViewer } from '../shared/viewer-app.js';

const KINDS = {
  sides: 'printed', ends: 'printed', floor: 'printed', lidEdges: 'printed', lidRoof: 'printed', feet: 'printed',
  brackets: 'metal', hardware: 'metal', railHardware: 'metal',
  washers: 'washer', rails: 'rail', railPCB: 'pcb', railPads: 'pcb', spacers: 'spacer',
};

startCaseViewer({
  id: 'tenbox-v2',
  modelUrl: new URL('../models/tenbox-v2.json', import.meta.url).href,
  createScene,
  kindFor: part => KINDS[part.cat] || 'printed',
  // Donor 10BOX states: lid closed / removed (lifted, display only) / exploded.
  lidStates: ['closed', 'open', 'exploded'],
  standCategory: 'feet',
});
