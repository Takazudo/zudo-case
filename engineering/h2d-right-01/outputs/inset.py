"""Keep the paired shallow side guards clear of the bed edge after tree support."""
import geometry
import project
import zslice
from build import require, sha


def inset(manifest, initial, dest):
    buckets = zslice.load(manifest)[0][initial.stem]
    plates = [(group, material, parts)
              for group in zslice.GROUPS for material in zslice.MATERIALS
              for parts in geometry.pack(buckets[group, material])]
    # Check our replay of the pinned packer before moving exactly two origins.
    check = dest.parent / 'replay' / dest.name
    check.parent.mkdir()
    project.write_project(check, plates)
    require(sha(check) == sha(initial), 'layout replay mismatch')
    group, mat, pair = plates[17]
    require((group, mat, len(pair)) == ('lid30', 'guard', 2), 'changed plate 18')
    for part, side, shift in zip(pair, ('left', 'right'), (5, -5)):
        require(part.name.endswith('lid30-' + side + '-1.1') and part.support, part.name)
        part.xy = tuple(n + shift for n in part.xy)
    project.write_project(dest, plates)
    project.verify(dest)
