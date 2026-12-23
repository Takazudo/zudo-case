import {createSync, syncCli} from './lib/metal-candidate-sync.mjs';
import {checkR13Contract, deriveR13Facts, R13_DIR, R13_REVISION, R13_PREVIEW} from './lib/r13-contract.mjs';
export {POINTER_FILES, ARTIFACT_LEDGER, ROLES, PRIVATE_DETAIL} from './lib/metal-candidate-sync.mjs';

export const POINTER_KEY = 'archived_metal_7u40_r13';
export const IMAGE_DIR = 'public/images/metal-case/r13-build-feedback-01';
export const {verifyPackages, verifyPreview, buildPointer, runSync} = createSync({
  revision: R13_REVISION, dir: R13_DIR, preview: R13_PREVIEW,
  doc: 'archive/metal-case/design/r13-build-feedback-01.mdx', pointerKey: POINTER_KEY, imageDir: IMAGE_DIR,
  deriveFacts: deriveR13Facts, checkContract: checkR13Contract,
});

await syncCli(import.meta.url, R13_REVISION, runSync);
