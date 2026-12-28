import {createSync, syncCli} from './lib/metal-candidate-sync.mjs';
import {checkR15Contract, deriveR15Facts, R15_DIR, R15_REVISION, R15_PREVIEW} from './lib/r15-contract.mjs';
export {POINTER_FILES, ARTIFACT_LEDGER, ROLES, PRIVATE_DETAIL} from './lib/metal-candidate-sync.mjs';

export const POINTER_KEY = 'current_metal_7u40_candidate';
export const IMAGE_DIR = 'public/images/metal-case/r15-no-corner-brackets-01';
export const {verifyPackages, verifyPreview, buildPointer, runSync} = createSync({
  revision: R15_REVISION, dir: R15_DIR, preview: R15_PREVIEW,
  doc: 'archive/metal-case/design/r15-no-corner-brackets-01.mdx', pointerKey: POINTER_KEY, imageDir: IMAGE_DIR,
  deriveFacts: deriveR15Facts, checkContract: checkR15Contract,
});

await syncCli(import.meta.url, R15_REVISION, runSync);
