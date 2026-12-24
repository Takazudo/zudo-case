import {createSync, syncCli} from './lib/metal-candidate-sync.mjs';
import {checkR14Contract, deriveR14Facts, R14_DIR, R14_REVISION, R14_PREVIEW} from './lib/r14-contract.mjs';
export {POINTER_FILES, ARTIFACT_LEDGER, ROLES, PRIVATE_DETAIL} from './lib/metal-candidate-sync.mjs';

export const POINTER_KEY = 'archived_metal_7u40_r14';
export const IMAGE_DIR = 'public/images/metal-case/r14-bracket-01';
export const {verifyPackages, verifyPreview, buildPointer, runSync} = createSync({
  revision: R14_REVISION, dir: R14_DIR, preview: R14_PREVIEW,
  doc: 'archive/metal-case/design/r14-bracket-01.mdx', pointerKey: POINTER_KEY, imageDir: IMAGE_DIR,
  deriveFacts: deriveR14Facts, checkContract: checkR14Contract,
});

await syncCli(import.meta.url, R14_REVISION, runSync);
