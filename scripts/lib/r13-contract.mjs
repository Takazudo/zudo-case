import {deriveFacts, checkContract} from './metal-candidate-contract.mjs';

export const R13_DIR = 'engineering/r13-build-feedback-01';
export const R13_REVISION = 'R13-BUILD-FEEDBACK-01';
export const R13_PREVIEW = 'public/previews/r13-build-feedback-01.html';

const config = {
  dir: R13_DIR, revision: R13_REVISION, baseline: 'r12', previous: 'R12-BUILD-FEEDBACK-01',
  // A positive shift moves the center away from the nearest edge.
  slotShift: 3.5, slotTrim: 7, checkCount: 15,
};
export const deriveR13Facts = root => deriveFacts(root, config);
export const checkR13Contract = root => checkContract(root, config);
