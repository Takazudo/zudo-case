#!/usr/bin/env python3
"""Rebuild the R12 proposal CAD, its reports and the interactive mesh preview.

Immutable R10/R11 inputs are read in place from ../r11-build-feedback-04/source.
Nothing here uploads, orders or approves anything.
"""
from pathlib import Path
import argparse, json, time
from revision.core import ROOT, P
from revision.body import build_body
from revision.lid import build_lid
from revision.preview import make_preview


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--preview-only',action='store_true',help='Build CAD and viewer; skip manufacturing exports')
    ap.add_argument('--verify',action='store_true',help='Run nominal CAD contact/intersection and original-frame checks')
    ap.add_argument('--out',type=Path,default=ROOT/'out')
    args=ap.parse_args();start=time.time();args.out.mkdir(parents=True,exist_ok=True)
    print('Building R12 body and lid…',flush=True)
    body,bm=build_body();lid,lm=build_lid();parts=body+lid
    print(f'Built {len(parts)} solid components in {time.time()-start:.1f}s',flush=True)
    if args.verify:
        from revision.validation import validate_all
        from revision.reference_check import validate_reference
        from revision.assembly_check import check_assembly
        reports=dict(validation=validate_all(parts,bm,lm),assembly=check_assembly(parts))
        reference=validate_reference(parts)
        (args.out/'validation.json').write_text(json.dumps(reports['validation'],indent=2,ensure_ascii=False)+'\n')
        (args.out/'assembly-path-check.json').write_text(json.dumps(reports['assembly'],indent=2,ensure_ascii=False)+'\n')
        (args.out/'reference-clearance.json').write_text(json.dumps(reference,indent=2,ensure_ascii=False)+'\n')
        print('CAD validation:',reports['validation']['checks'],flush=True)
        print('Straight-push assembly:',{f"{s['step']} {s['label']}":s['passed'] for s in reports['assembly']['steps']},'sheet insertions:',[r['clear'] for r in reports['assembly']['sheet_insertions']],'lid lift:',reports['assembly']['lid_lift']['clear'],'controls blocked:',[c['blocked'] for c in reports['assembly']['negative_controls']],flush=True)
        print('Reference clearance:',reference['pass_'],flush=True)
        if not reports['validation']['passed'] or not reports['assembly']['passed'] or not reference['pass_']:
            raise RuntimeError('Review check failed; see validation, assembly-path-check and reference-clearance reports')
    if not args.preview_only:
        from revision.exporter import export_parts
        manifest=export_parts(parts,bm,lm,args.out)
        print('Exports:',manifest['counts'],flush=True)
    # Generate display triangulations after exact checks and file readback.
    # Some OCC bounding-box methods include tessellation deflection; all design
    # bounds use the separate exact helper, and display meshing stays last.
    report=make_preview(parts,bm,lm,args.out)
    print('Preview:',report,flush=True)
    print(f'Done in {time.time()-start:.1f}s: {args.out}',flush=True)


if __name__=='__main__':main()
