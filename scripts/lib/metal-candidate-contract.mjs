// Shared numerical checks for the split-guard 7U40 design, starting with R13.
// This is a data-consistency check of nominal CAD outputs, not a physical, strength or
// manufacturing validation.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {parseCsv, sha256} from './r11-contract.mjs';

const round4 = x => Math.round(x * 1e4) / 1e4;

// Reads the outputs and derives the facts that the ledger pointer, the generated tables and the contract use.
export function deriveFacts(root, {dir, baseline}) {
  const raw = p => readFileSync(path.join(root, dir, p));
  const json = p => JSON.parse(raw(p));
  const manifestBytes = raw('out/parts-manifest.json');
  const manifest = JSON.parse(manifestBytes);
  const params = json('parameters.json');
  const validation = json('out/validation.json');
  const assembly = json('out/assembly-path-check.json');
  const reference = json('out/reference-clearance.json');
  const previewManifest = json('out/preview-manifest.json');
  const holes = parseCsv(raw('out/panel-hole-map.csv').toString('utf8'));

  const parts = manifest.parts;
  const of = c => parts.filter(p => p.category === c);
  const pa12 = of('pa12'), sheets = of('aluminum'), home = of('home-print');
  const body = pa12.filter(p => p.id.startsWith('body-')), lid = pa12.filter(p => p.id.startsWith('lid-'));
  const liners = home.filter(p => p.id.startsWith('liner-')), washers = home.filter(p => p.id === 'round-washer');
  const fileRefs = parts.flatMap(p => Object.entries(p.files).map(([kind, ref]) => ({kind, ...ref})));
  const count = (panel, shape) => holes.filter(h => h.panel_id === panel && h.shape === shape).length;
  const slots = holes.filter(h => h.shape === 'slot'), rounds = holes.filter(h => h.shape === 'round');
  const walls = ['panel-front', 'panel-back', 'panel-left', 'panel-right'];
  const upperZ = params.joint_stations.upper_axis_z;
  // Upper holes are the wall-sheet round holes at the upper screw axis; the flat pattern starts above the floor gap.
  const upper = rounds.filter(h => walls.includes(h.panel_id) && Number(h.width_or_diameter_mm) === params.slots.upper_round_hole_diameter
    && Math.abs(Number(h.y_mm) + 2.5 - upperZ) < 1e-6);
  const lower = rounds.filter(h => ['panel-left', 'panel-right'].includes(h.panel_id)
    && +h.x_mm === 167 && +h.y_mm === 15 && +h.width_or_diameter_mm === 5.5);
  const comparison = Object.fromEntries(validation[`aluminum_vs_${baseline}`].map(a => [a.id, a]));

  return {
    manifest, manifestBytes, params, validation, assembly, reference, previewManifest, holes,
    revision: manifest.revision, model: manifest.model, status: manifest.status,
    production_approved: manifest.production_approved,
    base_revision: params.base_revision, previous_revision: params.previous_review_revision,
    counts: {
      part_models: parts.length, pa12: pa12.length, pa12_body: body.length, pa12_lid: lid.length,
      aluminum: sheets.length, liner_models: liners.length, washer_models: washers.length,
      step: fileRefs.filter(f => f.kind === 'step').length,
      stl: fileRefs.filter(f => f.kind === 'stl').length,
      dxf: fileRefs.filter(f => f.kind === 'dxf').length,
    },
    pa12_quantities: pa12.map(p => p.quantity), sheet_quantities: sheets.map(p => p.quantity),
    liner_instances: liners.reduce((n, p) => n + p.quantity, 0),
    washer_instances: washers.reduce((n, p) => n + p.quantity, 0),
    washers: manifest.washers,
    lid_fasteners: manifest.lid_fasteners,
    sheet_cutouts: {
      body_slots: slots.length, body_upper_round_holes: upper.length,
      side_lower_centers: lower.length, rail_round_holes: rounds.filter(h => h.panel_id !== 'lid-plate').length - upper.length - lower.length,
      lid_round_holes: rounds.filter(h => h.panel_id === 'lid-plate').length, total: holes.length,
    },
    per_sheet: Object.fromEntries(['panel-front', 'panel-back', 'panel-floor', 'panel-left', 'panel-right', 'lid-plate']
      .map(id => [id, {slot: count(id, 'slot'), round: count(id, 'round')}])),
    slot_sizes: [...new Set(slots.map(h => `${Number(h.total_length_mm)}x${Number(h.width_or_diameter_mm)}`))],
    body_slot_mm: [params.slots.new_length, params.slots.width],
    upper_round_hole_mm: params.slots.upper_round_hole_diameter,
    l_brackets: validation.counts.body_brackets,
    screws: manifest.body_screws,
    max_pa12_mm: Math.max(...pa12.flatMap(p => p.dimensions_mm)),
    pa12_volume_cm3: {body: round4(manifest.pa12_volume_cm3.body), lid: round4(manifest.pa12_volume_cm3.lid), total: round4(manifest.pa12_volume_cm3.total)},
    envelope: params.body,
    floor_dims: sheets.find(p => p.id === 'panel-floor')?.dimensions_mm,
    changed_sheets: sheets.filter(p => p[`changed_from_${baseline}`]).map(p => p.id).sort(),
    identical_sheets: Object.values(comparison).filter(a => a.identical).map(a => a.id).sort(),
    file_refs: [...fileRefs, manifest.hole_map],
  };
}

// R13 and R14 join the front/back sheets to the side sheets with eight vertical-corner brackets.
export const WITH_CORNER_BRACKETS = {
  brackets: 16,
  washers: {body_outside: 42, bracket_inside: 32, body_upper_inside: 4, lid_wall: 16},
  bodyScrews: [42, {8: 6, 13: 4, 14: 32}, {4: 6, 5: 36}],
  wallSlots: 6,
  pa12Volume: {body: 158.259, lid: 120.055, total: 278.314},
  changedSheets: ['panel-back', 'panel-floor', 'panel-front', 'panel-left', 'panel-right'],
  identicalSheets: ['lid-plate'],
};
const FLOOR_SLOTS = 8, ROUND_HOLES = 28;

export function checkContract(root, config) {
  const {dir, revision, previous, checkCount, slotShift, slotTrim, checkAdditional, removedSlot = () => false,
    expected = WITH_CORNER_BRACKETS} = config;
  const washerTotal = Object.values(expected.washers).reduce((n, q) => n + q, 0);
  const slotTotal = 4 * expected.wallSlots + FLOOR_SLOTS;
  const errors = [];
  const eq = (label, actual, expected) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      errors.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  };
  let f;
  try { f = deriveFacts(root, config); } catch (e) { return [`${revision} outputs unreadable: ${e.message}`]; }
  const {manifest, params, validation: v, assembly, reference} = f;

  // Identity and approval state.
  eq('revision', f.revision, revision);
  eq('parameters.revision', params.revision, revision);
  eq('model', [f.model, params.model], ['7u40', '7u40']);
  eq('status', f.status, 'CAD_REVIEW_CANDIDATE_NOT_PHYSICALLY_VERIFIED');
  eq('production_approved', [f.production_approved, params.production_approved, manifest.parts.every(p => p.production_approved === false)], [false, false, true]);
  eq('base / previous revision', [f.base_revision, f.previous_revision], ['R10-FULLSET-01', previous]);

  eq('model counts', f.counts, {part_models: 31, pa12: 24, pa12_body: 16, pa12_lid: 8, aluminum: 6, liner_models: 0, washer_models: 1, step: 31, stl: 31, dxf: 6});
  eq('manifest.counts', manifest.counts, {nylon_parts: 24, sheetmetal_parts: 6, liner_models: 0, liner_instances: 0, washer_models: 1, washer_instances: washerTotal, part_models: 31, files: {step: 31, stl: 31, dxf: 6}});
  eq('PA12 / sheet quantity 1 each', [f.pa12_quantities.every(q => q === 1), f.sheet_quantities.every(q => q === 1)], [true, true]);
  eq('validation body/lid nylon parts', [v.counts.body_nylon_parts, v.counts.lid_nylon_parts], [16, 8]);

  eq('liner instances', [f.liner_instances, v.counts.body_liners], [0, 0]);
  eq('washer instances', [f.washer_instances, v.counts.loose_washers], [washerTotal, washerTotal]);
  eq('washer breakdown', f.washers, expected.washers);
  eq('lid fasteners', f.lid_fasteners, {nylon: 8, aluminum: 1, vertical_screws: 8, horizontal_screws: 8, nuts: 16, round_washers: 16});

  eq('sheet cutouts', f.sheet_cutouts, {body_slots: slotTotal, body_upper_round_holes: 8, side_lower_centers: 2, rail_round_holes: 10, lid_round_holes: 8, total: slotTotal + ROUND_HOLES});
  eq('manifest.sheet_cutouts', {...manifest.sheet_cutouts, per_sheet: undefined}, f.sheet_cutouts);
  eq('per-sheet cutouts', f.per_sheet, {
    'panel-front': {slot: expected.wallSlots, round: 2}, 'panel-back': {slot: expected.wallSlots, round: 2},
    'panel-floor': {slot: FLOOR_SLOTS, round: 0},
    'panel-left': {slot: expected.wallSlots, round: 8}, 'panel-right': {slot: expected.wallSlots, round: 8}, 'lid-plate': {slot: 0, round: 8},
  });
  eq('manifest per-sheet cutouts', Object.fromEntries(Object.keys(f.per_sheet).map(id => [id, manifest.sheet_cutouts.per_sheet[id]])), f.per_sheet);
  eq('slot size in hole map (length x width)', f.slot_sizes, ['8.5x5.5']);
  eq('body slot mm / upper round hole mm (parameters.slots)', [f.body_slot_mm, f.upper_round_hole_mm], [[8.5, 5.5], 5.5]);
  eq('validation hole counts', [v.counts.body_slots, v.counts.body_round_upper_holes, v.counts.body_round_rail_holes, v.counts.lid_plate_bolt_holes, v.counts.upper_printed_round_holes], [slotTotal, 8, 10, 8, 8]);

  eq('metal L brackets', f.l_brackets, expected.brackets);
  eq('validation counts equal expected_counts', Object.keys(v.expected_counts).every(k => v.counts[k] === v.expected_counts[k]), true);

  eq('body hardware', [f.screws.positions, f.screws.by_length_mm, f.screws.nuts_by_height_mm],
    expected.bodyScrews);
  for (const site of f.screws.stacks) {
    const side = ['left','right'].includes(site.face);
    const short = side && ['upper','center'].includes(site.kind);
    const bracket = site.sheet_hole === 'slot';
    eq(site.id, [site.nut_type, site.length_mm, site.bracket_washer, site.inside_washer, site.printed_hole],
      [short ? 'normal' : 'nylon-lock', short ? 8 : bracket ? 14 : 13, bracket, !side && site.kind === 'upper', site.sheet_hole]);
  }
  eq('short bolts remain a physical check', v.hardware_review.partial_thread_sites.map(p => p.overlap_mm).sort(), [1.5,1.5,1.5,1.5,2.5,2.5]);
  eq('guard trim', params.guard.tab_trim_inward_end, 3);
  eq('lands', v.corner_lands.map(p => p.passed && p.head_clearance_mm), [0.6,0.6,0.6,0.6]);
  eq('both leaves per center', [v.center_laps.length, v.center_laps.every(p => p.passed)], [8,true]);
  const center = reference.source_receipt.center_hardware;
  eq('central rail joints', [center.spacer_mm, center.exterior_lap_mm, center.under_head_mm, center.retained], [8,3,22,60]);
  eq('viewer uses checked center hardware', f.previewManifest.source_meshes_replaced, [...center.adapted].sort());
  const split = manifest.parts.filter(p => /^body-(top|bottom)-(left|right)-(under|over)$/.test(p.id));
  eq('split side parts', [split.length, split.every(p => round4(Math.max(...p.dimensions_mm)) === 114.6)], [8,true]);

  // Every existing round hole stays put, and only the slots a revision removes are gone. Compare each slot along its own axis
  // relative to the nearest plate edge so a symmetric trim would fail.
  const old = parseCsv(readFileSync(path.join(root, 'engineering', previous.toLowerCase(), 'out/panel-hole-map.csv'), 'utf8'));
  const sizes = new Map(manifest.parts.filter(p => p.category === 'aluminum').map(p => [p.id,p.dimensions_mm]));
  for (const h of old) {
    const slot = h.shape === 'slot';
    const axis = +h.angle_deg === 0 ? 0 : 1;
    const center = [+h.x_mm, +h.y_mm];
    if (slot) center[axis] += Math.sign(sizes.get(h.panel_id)[axis] / 2 - center[axis]) * slotShift;
    const gone = slot && removedSlot(h);
    const matches = f.holes.filter(n => n.panel_id === h.panel_id && n.shape === h.shape &&
      n.angle_deg === h.angle_deg && +n.width_or_diameter_mm === +h.width_or_diameter_mm &&
      +n.total_length_mm === +h.total_length_mm - (slot ? slotTrim : 0) && +n.x_mm === round4(center[0]) && +n.y_mm === round4(center[1]));
    eq(previous + ' ' + h.panel_id + ' ' + h.x_mm + ',' + h.y_mm, matches.length, gone ? 0 : 1);
  }

  // PA12 size and volume.
  eq('max PA12 dimension mm', [round4(f.max_pa12_mm), round4(manifest.longest_pa12_dimension_mm)], [188.1, 188.1]);
  eq('PA12 volume cm3 (body/lid/total)', f.pa12_volume_cm3, expected.pa12Volume);

  // Envelope and the change against the previous sheets.
  eq('metal envelope (parameters.body)', f.envelope, {width: 229.4, depth: 334, height: 91, metal: 1.5});
  eq('floor sheet dims', f.floor_dims, [229.4, 334, 1.5]);
  eq('sheets changed vs previous', f.changed_sheets, expected.changedSheets);
  eq('sheets identical to previous', f.identical_sheets, expected.identicalSheets);

  // Saved nominal reports.
  eq('validation.passed and every check', [v.passed, Object.values(v.checks).every(x => x === true), Object.keys(v.checks).length], [true, true, checkCount]);
  checkAdditional?.(f, eq);
  eq('manifest export readback', manifest.validation.passed, true);
  eq('assembly path check', [assembly.passed, assembly.steps.every(s => s.passed), assembly.sheet_insertions.every(s => s.clear), assembly.lid_lift.clear, assembly.negative_controls.every(c => c.blocked), assembly.negative_controls.length], [true, true, true, true, true, 6]);
  eq('reference clearance', [reference.pass_, reference.exact_source_collisions.length], [true, 0]);

  // Every out/ file listed in the parts manifest matches its hash.
  for (const ref of f.file_refs) {
    try {
      const b = readFileSync(path.join(root, dir, 'out', ref.path));
      if (b.length !== ref.bytes || sha256(b) !== ref.sha256) errors.push(`out/${ref.path}: hash/bytes differ from parts-manifest`);
    } catch (e) { errors.push(`out/${ref.path}: unreadable (${e.code || e.message})`); }
  }
  eq('hash-checked out/ files', f.file_refs.length, 69);
  return errors;
}
