import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {hash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import {extractDocumentUrls} from '../scripts/lib/preview-links-check.mjs';

const root = 'public/downloads/studies/h2d-right-01/';
const load = name => readFileSync(name, 'utf8');
const record = JSON.parse(load('project/h2d-right-01/outputs.json'));
const inputs = load('project/h2d-right-01/inputs.json');
const models = Object.entries(record.projects);
const files = models.map(([,p]) => p.file);
const guide = load('src/content/docs/fdm-guard/h2d.mdx');
const html = load(root+'Plates.html');
const archive = 'H2D-Right-01.zip';
const expected = [...files, archive, 'Plates.html'].sort();

test('study links, hashes, self-contained map and exact distribution inventory', () => {
  assert.equal(record.production_approved, false);
  assert.equal(record.physical_validation, false);
  assert.equal(record.slicer_validation, true);
  assert.equal(record.inputsSha256, hash('sha256', inputs));
  assert.deepEqual(Object.keys(record.projects).sort(), Object.keys(JSON.parse(inputs).outputs).sort());
  assert.equal(models.length, 12);
  assert.deepEqual(readdirSync(root).sort(), expected);
  assert.deepEqual(extractDocumentUrls(guide).filter(u => u.startsWith('/downloads/')).sort(),
    expected.map(n => root.slice(6)+n));
  assert.match(load('src/content/docs/fdm-guard/files.mdx'), /\(\.\/h2d\.mdx\)/);
  assert.doesNotMatch(html, /<script|<iframe|<image|(?:href|src)="(?:\/|https?:)/i);
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,%3Csvg [^"]+%3C\/svg%3E">/);
  assert.equal(html.match(/<svg /g).length, 144);
  assert.equal(html.match(/<path d="M/g).length, 306);
  for (const [name, data] of [...Object.entries(record.assets), ...models.map(([,p]) => [p.file,p])]) {
    const bytes = readFileSync(root+name);
    assert.equal(bytes.length, data.bytes, name);
    assert.ok(bytes.length <= 25*1024*1024);
    assert.equal(hash('sha256',bytes), data.sha256);
  }
});

test('reviewed replacements retain their exact grouping and plate-local bounds', () => {
  const layouts = JSON.parse(load('engineering/h2d-right-01/outputs/placements.json'));
  const counts = {
    'acrylic-3u60':13, 'acrylic-3u84':11, 'metal-7u60':8,
    'acrylic-7u60':23, 'metal-7u84':9, 'acrylic-7u84':24,
  };
  assert.deepEqual(Object.keys(layouts).sort(), Object.keys(counts).sort());
  const objects = models.flatMap(([,row]) => row.plates.flatMap(p => p.objects));
  assert.equal(objects.length,306);
  assert.equal(objects.filter(o => o.source.includes('pad')).length,18);
  assert.equal(objects.filter(o => o.support).length,29);
  let replaced = 0;
  const moved = new Set();
  for (const [key, {plates}] of Object.entries(layouts)) {
    const row = record.projects[key];
    assert.equal(row.plates.length,counts[key]);
    const width = Math.ceil(Math.sqrt(row.plates.length));
    for (const placements of plates) {
      const p = row.plates.find(x => x.objects[0].name === placements[0][0]);
      assert.deepEqual(p.objects.map(o => o.name),placements.map(x => x[0]));
      replaced++;
      for (const [i,[name,,x,y]] of placements.entries()) {
        const [u,v] = p.objects[i].bbox;
        assert.ok(Math.abs(u - ((p.id-1)%width)*420 - x) < 1e-5, name);
        assert.ok(Math.abs(v + Math.floor((p.id-1)/width)*384 - y) < 1e-5, name);
        moved.add(name);
      }
    }
  }
  assert.equal(replaced,24);
  assert.equal(moved.size,60);
});

test('Qhull disclosures include every affected project in the Studio ledger', () => {
  const observed = {};
  for (const [key,row] of models) {
    const entry = row.diagnostics.Qhull;
    if (!entry) continue;
    observed[key] = entry.count;
    const [size,material] = row.file.split('-');
    const family = material === 'Metal' ? '金属' : 'アクリル';
    assert.ok(html.includes(size+'　'+family+' '+entry.count+'件'));
    assert.ok(guide.split('\n').some(line=>line.includes('Qhull') &&
      line.replaceAll(' ', '').includes(size) && line.includes(entry.count+'件')));
  }
  assert.deepEqual(observed, {'metal-7u40':4, 'metal-10box':4, 'metal-7u60':8});
});

test('Studio diagnostic variants keep counts and context, unknown messages stop publication', () => {
  execFileSync('python3',['-B','-c',String.raw`
import sys
sys.path.insert(0,'engineering/h2d-right-01/outputs')
from publish import diagnostics
clip = 'ZFiller: encounter idx from clip: '
keys = [clip + str(i) for i in (1531,837,1452)]
subject = 'ZFiller: both point in subject : 1, 2, 4, 3'
report = dict(status='sliced', version='02.09.02.65',
              diagnostics=dict(zip(keys+[subject],[1,2,1,2])),
              errors_by_plate={k:[6] for k in keys+[subject]})
out = diagnostics(report)
assert out['ZFiller'] == dict(count=2, contextPlates=[6])
assert out['ZFillerClip'] == dict(count=4, contextPlates=[6], indices={
    '1531':dict(count=1, contextPlates=[6]), '837':dict(count=2, contextPlates=[6]),
    '1452':dict(count=1, contextPlates=[6])})
report['errors_by_plate'][keys[1]] = [4,6]
assert diagnostics(report)['ZFillerClip']['contextPlates'] == [4,6]
for changes in [dict(status='failed'), dict(version='other'), dict(diagnostics={}),
                *[dict(diagnostics={**report['diagnostics'],k:1})
                  for k in [clip,clip+'1531 unclassified','overlap','unexpected error']]]:
    try:
        diagnostics({**report,**changes})
    except ValueError:
        continue
    raise AssertionError(changes)
`]);
});

test('both lid alternatives, one body, mapped supports, Studio evidence and R6 quantities', () => {
  const sizes = {
    '7u40':[14,10,10], '10box':[18,12,10], '3u60':[14,10,10],
    '3u84':[14,14,14], '7u60':[15,11,11], '7u84':[16,16,16],
  };
  for (const [key, row] of models) {
    const [family,size] = key.split('-');
    const metal = family === 'metal';
    const [body,acrylic,lid] = sizes[size];
    const counts = metal ? {body} : {body:acrylic,lid30:lid,lid50:lid};
    const r6 = ['7u40','10box'].includes(size);
    assert.equal(row.file.endsWith('-R6.3mf'), r6);
    if (r6) assert.equal(row.plates.length, metal ? 6 : 17);
    assert.ok(row.plates.length <= 36);
    assert.ok(guide.split(row.file)[1].split('</PreviewLink>')[0].includes('↓ '+row.plates.length+'枚'));
    assert.ok(html.includes(row.sha256) && html.includes('href="'+row.file+'"'));
    assert.equal(row.inputSha256, JSON.parse(inputs).outputs[key]);
    for (const code of ['T1001','T65535','T65279']) {
      assert.equal(row.diagnostics[code].count, row.plates.length);
    }
    const names = new Set();
    for (const [index,p] of row.plates.entries()) {
      assert.equal(p.id, index+1);
      assert.equal(p.warning_message, '');
      assert.ok(p.seconds>0 && p.grams>0 && p.filament==='GFA00');
      assert.ok(p.min_gap === null || p.min_gap >= 4-1e-6);
      assert.ok(p.objects.length);
      assert.ok(['guard','board'].includes(p.material));
      const [lo,hi] = row.ranges[p.group+' '+p.material];
      assert.ok(lo<=p.id && p.id<=hi);
      counts[p.group] -= p.objects.length;
      if (key==='metal-7u40' && p.material==='guard') {
        assert.equal(p.objects.length,4);
        assert.equal(p.objects.filter(o=>o.source.includes('pad')).length,2);
      }
      for (const obj of p.objects) {
        assert.ok(obj.source.startsWith(p.group+'-'));
        assert.equal(obj.source.includes('-panel-'),p.material==='board');
        assert.ok(obj.errorMm<.0001 && obj.triangles>0 && obj.bbox[2]===0);
        assert.ok(html.includes('<title>'+obj.name+'</title>'));
        assert.ok(!names.has(obj.name));
        names.add(obj.name);
      }
    }
    assert.equal(names.size,row.objects);
    assert.ok(Object.values(counts).every(n=>n===0), key);
  }
});

test('ZIP matches standalone projects and OPC inventory, nozzle mapping and meshes match receipts', () => {
  execFileSync('python3',['-c',String.raw`
from pathlib import Path
from zipfile import ZipFile
import json,xml.etree.ElementTree as ET,re
base=Path('public/downloads/studies/h2d-right-01')
rows=json.loads(Path('project/h2d-right-01/outputs.json').read_text())['projects']
estimates=json.loads(Path('engineering/h2d-right-01/outputs/estimates.json').read_text())
assert estimates.keys()==rows.keys()
for name,row in rows.items():
 assert estimates[name]['sha256']==row['sha256']
 assert estimates[name]['minutesGrams']==[[round(p['seconds']/60),round(p['grams'],2)] for p in row['plates']]
with ZipFile(base/'H2D-Right-01.zip') as z:
 assert sorted(z.namelist())==sorted(['Plates.html']+[r['file'] for r in rows.values()])
 for name in z.namelist():assert z.read(name)==(base/name).read_bytes()
for row in rows.values():
 with ZipFile(base/row['file']) as z:
  assert sorted(z.namelist())==sorted(['3D/3dmodel.model','[Content_Types].xml','_rels/.rels','Metadata/project_settings.config','Metadata/model_settings.config'])
  assert b'<Relationships xmlns=' in z.read('_rels/.rels')
  assert b'<Types xmlns=' in z.read('[Content_Types].xml')
  assert not any(re.search(rb'/Users/|/home/|/workspace/|account_id|user_id|https?://github',z.read(n),re.I) for n in z.namelist())
  cfg=json.loads(z.read('Metadata/project_settings.config'))
  assert cfg['filament_map_mode']=='Manual' and cfg['filament_map']==['2','2']
  assert cfg['filament_nozzle_map']==['1','1'] and cfg['physical_extruder_map']==['1','0']
  assert cfg['nozzle_diameter']==['0.6','0.6']
  assert cfg['filament_settings_id']==['Bambu PLA Basic @BBL H2D 0.6 nozzle','Generic PLA @BBL H2D']
  settings=ET.fromstring(z.read('Metadata/model_settings.config'))
  model=ET.fromstring(z.read('3D/3dmodel.model'))
  def meta(n):return {x.get('key'):x.get('value') for x in n.findall('metadata')}
  ids={x.get('id'):x for x in settings.findall('object')}
  resources={x.get('id'):x for x in model.find('{*}resources')}
  assert len(resources)==2*len(ids)==2*row['objects']
  for p,plate in zip(settings.findall('plate'),row['plates'],strict=True):
   m=meta(p)
   assert m['plater_name']==plate['label'] and m['filament_map_mode']=='Manual' and m['filament_maps']=='2 2'
   for ref,part in zip(p.findall('model_instance'),plate['objects'],strict=True):
    obj=ids.pop(meta(ref)['object_id'])
    assert meta(obj)['name']==part['name'] and meta(obj)['extruder']=='1'
    assert (meta(obj).get('enable_support')=='1')==part['support']
    mesh=resources[obj.find('part').get('id')]
    assert len(mesh.find('{*}mesh/{*}triangles'))==part['triangles']
  assert not ids
`]);
});
