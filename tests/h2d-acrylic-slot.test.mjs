import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';

const check = mode => execFileSync('python3', ['-B', 'engineering/acrylic-slot-h2d-r1/check.py', mode], {encoding: 'utf8'});

test('R1 CAD ownership, portable mesh and 3MF readback, right nozzle and plate map', () => {
  assert.match(check('verify'), /39 sheets, 401 openings, 46 meshes, 22 plates, 2 projects/);
});

test('reject unsafe seams, missing openings, changed meshes, assignments and packages', () => {
  assert.match(check('negative'), /13 mutations rejected/);
});
