import {deriveFacts, checkContract} from './metal-candidate-contract.mjs';

export const R14_DIR = 'engineering/r14-bracket-01';
export const R14_REVISION = 'R14-BRACKET-01';
export const R14_PREVIEW = 'public/previews/r14-bracket-01.html';

export const checkBracketCenters = slotCount => (f, eq) => {
  const {params, manifest, validation} = f;
  const bore = params.joint_stations.bracket_bore_from_bend;
  eq('bracket datum from photo', [bore, manifest.bracket_bore_from_bend_mm,
    Math.round(params.bracket_photo.ruler_reading_mm * 10) / 10, params.bracket_photo.physical_fit_verified],
    [12.2, 12.2, 12.2, false]);

  // Front/back sheets fit between the sides. Wall sheets start above the floor.
  // The side ends and the floor include the opposite sheet and its 1 mm washer.
  for (const h of f.holes.filter(h => h.shape === 'slot')) {
    const axis = +h.angle_deg === 0 ? 0 : 1;
    const size = manifest.parts.find(p => p.id === h.panel_id).dimensions_mm[axis];
    const coordinate = axis ? +h.y_mm : +h.x_mm;
    const full = h.panel_id === 'panel-floor' || (!axis && ['panel-left','panel-right'].includes(h.panel_id));
    eq(`${h.panel_id} ${h.x_mm},${h.y_mm} inset`,
      +Math.min(coordinate, size - coordinate).toFixed(4), full ? 14.7 : 12.2);
  }

  const slots = validation.bracket_slots;
  const brackets = new Set(slots.map(s => s.bracket));
  eq('one through-slot per leg', [slots.length, new Set(slots.map(s => s.site)).size, brackets.size,
    [...brackets].every(id => slots.filter(s => s.bracket === id).length === 2)], [slotCount, slotCount, slotCount / 2, true]);
  eq('bores coincide and slots are clear through metal and print',
    slots.every(s => s.passed && s.bore_center_error_mm === 0 && s.blocked_mm3 === 0), true);
  eq('preview joint section', f.previewManifest.scene_parts.bracket, 15);
};

const config = {
  dir: R14_DIR, revision: R14_REVISION, baseline: 'r13', previous: 'R13-BUILD-FEEDBACK-01',
  // A positive shift moves the center away from the nearest edge.
  slotShift: -2.8, slotTrim: 0, checkCount: 16, checkAdditional: checkBracketCenters(32),
};
export const deriveR14Facts = root => deriveFacts(root, config);
export const checkR14Contract = root => checkContract(root, config);
