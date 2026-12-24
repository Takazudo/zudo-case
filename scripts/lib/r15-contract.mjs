import {deriveFacts, checkContract} from './metal-candidate-contract.mjs';
import {checkBracketCenters} from './r14-contract.mjs';

export const R15_DIR = 'engineering/r15-no-corner-brackets-01';
export const R15_REVISION = 'R15-NO-CORNER-BRACKETS-01';
export const R15_PREVIEW = 'public/previews/r15-no-corner-brackets-01.html';

const WALLS = ['panel-front', 'panel-back', 'panel-left', 'panel-right'];
// On a wall, the slots for the floor brackets run vertically; the vertical-corner slots ran horizontally.
const isCornerSlot = h => WALLS.includes(h.panel_id) && +h.angle_deg === 0;

function checkCornersAreOpen(f, eq) {
  const {params, manifest, validation: v, assembly} = f;
  checkBracketCenters(16)(f, eq);
  eq('no corner slot in the walls', f.holes.filter(h => h.shape === 'slot' && isCornerSlot(h)), []);
  eq('no corner screw', f.screws.stacks.filter(s => s.kind === 'corner').map(s => s.id), []);
  eq('removed corner joints', [params.removed_corner_joints.brackets, params.removed_corner_joints.fastener_sites], [8, 16]);

  const changed = rows => rows.filter(r => !r.identical).map(r => r.id).sort();
  eq('only the corner guards change', [changed(v.corner_guards_vs_r14), changed(v.spans_vs_r14), changed(v.lid_frames_vs_r14)],
    [manifest.parts.filter(p => p.id.startsWith('body-corner-')).map(p => p.id).sort(), [], []]);
  eq('walls and corner guards match the rule', [...v.aluminum_vs_r14, ...v.corner_guards_vs_r14].every(r => r.passed), true);
  eq('corner guards cannot leave the finished body', [assembly.corner_guard_retention.length,
    assembly.corner_guard_retention.every(r => r.blocked)], [20, true]);
  // Disclosure, not a pass condition of the design: nothing holds these ends from inside.
  eq('front/back sheet ends', assembly.front_back_end_support.ends.map(e => [e.inward_obstacles.length, e.outward_obstacles.length]),
    [[0, 1], [0, 1], [0, 1], [0, 1]]);
}

const config = {
  dir: R15_DIR, revision: R15_REVISION, baseline: 'r14', previous: 'R14-BRACKET-01',
  slotShift: 0, slotTrim: 0, removedSlot: isCornerSlot, checkCount: 19, checkAdditional: checkCornersAreOpen,
  expected: {
    brackets: 8,
    washers: {body_outside: 26, bracket_inside: 16, body_upper_inside: 4, lid_wall: 16},
    bodyScrews: [26, {8: 6, 13: 4, 14: 16}, {4: 6, 5: 20}],
    wallSlots: 2,
    pa12Volume: {body: 144.6061, lid: 120.055, total: 264.6611},
    changedSheets: ['panel-back', 'panel-front', 'panel-left', 'panel-right'],
    identicalSheets: ['lid-plate', 'panel-floor'],
  },
};
export const deriveR15Facts = root => deriveFacts(root, config);
export const checkR15Contract = root => checkContract(root, config);
