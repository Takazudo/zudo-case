import sys
from pathlib import Path
import ezdxf, json, numpy as np, itertools,zipfile,hashlib,gzip,io
from ezdxf import bbox
from ezdxf.path import make_path
from shapely import LineString
from shapely.ops import polygonize,unary_union
for m in ('10box-v2','7u40hp-v2'):
    data=Path('data')
    model=json.loads(gzip.decompress((data/(m+'.bin')).read_bytes()))
    plates=[p['profile'] for p in model['parts'] if 'profile' in p]
    with zipfile.ZipFile((Path(sys.argv[1]) if len(sys.argv)>1 else data)/(m+'-cad.zip')) as pack:
        check=json.loads(pack.read(m+'/checks.json'))
        assert all(k['max_common_volume_mm3'] < 1e-6 for k in check['data'])
        assert plates==json.loads(pack.read(m+'/profiles.json'))
        for line in pack.read(m+'/SHA256SUMS').decode().splitlines():
            digest, rel=line.split('  ')
            assert hashlib.sha256(pack.read(m+'/'+rel)).hexdigest()==digest
        for p in plates:
            key=p['key']; zone='lid-'+str(p['depth']) if p['depth'] else 'body'
            raw=pack.read(f'{m}/dxf/{zone}/{key}.dxf')
            doc=ezdxf.read(io.StringIO(raw.decode('utf-8')))
            entities=list(doc.modelspace());assert doc.units==4 and not doc.audit().has_errors
            assert np.max(abs(np.array(bbox.extents(entities).size)[:2]-np.ptp(p['outline'],axis=0)))<.001
            lines=[LineString([(round(q.x,5),round(q.y,5)) for q in make_path(e).flattening(.01)]) for e in entities]
            loops=list(polygonize(unary_union(lines)))
            assert len(loops)==1+len(p['holes']),(p['id'],len(loops),len(p['holes']))
        print(m,len(plates),'DXFs verified',len([p for p in plates if p['depth']==0]),len(plates)-len([p for p in plates if p['depth']==0]),'body, both lids')
