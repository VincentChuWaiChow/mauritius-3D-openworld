import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const importer = new URL('../../../scripts/data/build_street_tiles.py', import.meta.url).pathname;
const timestamp = '2026-12-10T06:12:34Z';
const query = '[out:json];(way[building](bbox);relation[type=multipolygon](bbox););out body geom;\r\n';
const url = 'https://example.org/api/interpreter?source=fixture';
const geom = ring => ring.map(([lon,lat]) => ({lon,lat}));
const square = [[57.500000123,-20.1],[57.509,-20.1],[57.509,-20.091],[57.500000123,-20.091],[57.500000123,-20.1]];
const hole = [[57.503,-20.097],[57.506,-20.097],[57.506,-20.094],[57.503,-20.094],[57.503,-20.097]];
const shift = (ring,x,y=0) => ring.map(([lon,lat]) => [lon+x,lat+y]);
const way = (id,ring=square,tags={building:'yes'}) => ({type:'way',id,tags,geometry:geom(ring)});
const member = (ref,ring,role='outer') => ({type:'way',ref,role,...(ring?{geometry:geom(ring)}:{})});
const relation = (id,members,tags={building:'yes',type:'multipolygon'}) => ({type:'relation',id,tags,members});
const snapshot = elements => ({osm3s:{timestamp_osm_base:timestamp},elements});

function fixture(t,elements) {
  const directory=mkdtempSync(join(tmpdir(),'street-features-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const input=join(directory,'input.json'), queryFile=join(directory,'query.txt');
  writeFileSync(input,JSON.stringify(snapshot(elements)));
  writeFileSync(queryFile,query);
  const run=(name='out',options=['--query-file',queryFile,'--source-url',url]) => spawnSync('python3',
    [importer,input,join(directory,name),...options],{encoding:'utf8'});
  const index=(name='out')=>JSON.parse(readFileSync(join(directory,name,'index.json'),'utf8'));
  const tiles=(name='out')=>index(name).keys.map(key=>({key,...JSON.parse(readFileSync(join(directory,name,`${key}.json`),'utf8'))}));
  const features=(kind='buildings',name='out')=>tiles(name).flatMap(tile=>tile[kind]);
  return {directory,input,run,index,tiles,features};
}

test('v2 producer retains concavity, precise raw coordinates, tags, identity and exact acquisition provenance',t=>{
  const concave = [[57.5,-20.1],[57.504,-20.1],[57.504,-20.099],[57.50123456789,-20.099],[57.50123456789,-20.096],[57.5,-20.096],[57.5,-20.1]];
  const tags={building:'commercial',name:' Exact name ',height:'14 ft','building:levels':' 4 ',min_height:'2.5',
    'building:min_level':'1','roof:shape':'hipped','roof:height':'3','roof:colour':'#12abcd','building:material':'stone','building:colour':'cream'};
  const f=fixture(t,[way(13,concave,tags)]),result=f.run();
  assert.equal(result.status,0,result.stderr);
  const source={url,query,timestamp,sha256:createHash('sha256').update(readFileSync(f.input)).digest('hex'),
    license:'ODbL-1.0',attribution:'© OpenStreetMap contributors; https://www.openstreetmap.org/copyright'};
  assert.equal(f.index().schemaVersion,2);
  assert.deepEqual(f.index().source,source);
  const [feature]=f.features();
  assert.equal(feature.id,13);
  assert.deepEqual(feature.source,{type:'way',id:13,url:'https://www.openstreetmap.org/way/13'});
  assert.deepEqual(feature.tags,tags);
  assert.deepEqual(feature.geometry,{type:'Polygon',coordinates:[concave]});
  assert.deepEqual(feature.points,concave);
  assert.equal(feature.height,'14 ft');
  assert.equal(feature.levels,' 4 ');
  assert.equal(feature.name,' Exact name ');
  assert.deepEqual(f.tiles()[0].source,source);
});

test('unordered/reversed relation fragments preserve courtyard, disjoint outers and every original segment',t=>{
  const other=shift(square,.02);
  const fragments=[member(3,[...square.slice(2)].reverse()),member(4,other),member(2,square.slice(0,3)),member(5,hole,'inner')];
  const f=fixture(t,[relation(13,fragments)]),result=f.run();
  assert.equal(result.status,0,result.stderr);
  const [feature]=f.features();
  assert.equal(feature.id,'r13');
  assert.equal(feature.geometry.type,'MultiPolygon');
  assert.equal(feature.geometry.coordinates.length,2);
  const rings=feature.geometry.coordinates.flat();
  assert.equal(rings.length,3);
  assert(rings.some(ring=>JSON.stringify(ring)===JSON.stringify(hole)));
  const segments=ring=>ring.slice(1).map((p,i)=>[JSON.stringify(ring[i]),JSON.stringify(p)].sort().join('|'));
  assert.deepEqual(rings.flatMap(segments).sort(),fragments.flatMap(m=>segments(m.geometry.map(p=>[p.lon,p.lat]))).sort());
  assert.deepEqual(feature.points,feature.geometry.coordinates[0][0]);
});

test('recursive support geometry resolves member ways/nodes without rendering support elements or duplicate tagged outers',t=>{
  const nodes=square.slice(0,-1).map(([lon,lat],i)=>({type:'node',id:i+100,lon,lat}));
  const outer={type:'way',id:1,tags:{building:'yes'},nodes:[100,101,102,103,100]};
  const f=fixture(t,[...nodes,outer,way(2,hole,{}),relation(1,[member(1),member(2,undefined,'inner')])]);
  const result=f.run();
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(f.features().map(feature=>feature.id),['r1']);
  assert.deepEqual(f.features()[0].geometry.coordinates,[square,hole]);
  assert.equal(f.index().counts.suppressedMemberWays,1);
});

test('mapped type=building outline/parts retain separate IDs, resolved evidence and one tile owner across a boundary',t=>{
  const small=[[57.506,-20.099],[57.508,-20.099],[57.508,-20.092],[57.506,-20.092],[57.506,-20.099]];
  const f=fixture(t,[way(1),way(2,small,{'building:part':'yes',height:'8'}),
    relation(50,[member(1,undefined,'outline'),member(2,undefined,'part')],{type:'building'})]);
  const result=f.run();
  assert.equal(result.status,0,result.stderr);
  const outline=f.features().find(f=>f.id===1),part=f.features().find(f=>f.id===2);
  assert.deepEqual(outline.partIds,[2]);
  assert.equal(part.parentId,1);
  assert.deepEqual(part.parentLink,{status:'mapped',method:'relation',relationId:'r50'});
  assert.equal(f.tiles().filter(tile=>tile.buildings.length).length,1);
  assert.equal(f.features().length,2,'group relation must not produce another overlapping polygon');
});

test('containment allows shared boundaries and labels only a unique geometric parent as estimated',t=>{
  const small=[[57.505,-20.1],[57.509,-20.1],[57.509,-20.091],[57.505,-20.091],[57.505,-20.1]];
  const f=fixture(t,[way(1),way(2,small,{'building:part':'yes'})]);
  assert.equal(f.run().status,0);
  assert.deepEqual(f.features().find(f=>f.id===2).parentLink,{status:'estimated',method:'containment'});
  assert.equal(f.tiles().filter(tile=>tile.buildings.length).length,1);
});

test('ambiguous containment never guesses and courtyard voids are not inferred parents',t=>{
  const f=fixture(t,[way(1),way(2),way(3,hole,{'building:part':'yes'})]);
  assert.equal(f.run().status,0);
  assert.equal(f.features().find(f=>f.id===3).parentId,undefined);
  assert.match(f.index().diagnostics.join('\n'),/2 containment candidates/);
  const g=fixture(t,[relation(1,[member(11,square),member(12,hole,'inner')]),way(3,hole,{'building:part':'yes'})]);
  assert.equal(g.run().status,0);
  assert.equal(g.features().find(f=>f.id===3).parentId,undefined);
  assert.match(g.index().diagnostics.join('\n'),/0 containment candidates/);
});

test('containment rejects concave shortcuts and parts whose own smaller hole fills a parent courtyard',t=>{
  const concave=[[57.5,-20.1],[57.509,-20.1],[57.509,-20.097],[57.503,-20.097],[57.503,-20.091],[57.5,-20.091],[57.5,-20.1]];
  const shortcut=[[57.501,-20.099],[57.508,-20.099],[57.501,-20.092],[57.501,-20.099]];
  const f=fixture(t,[way(1,concave),way(2,shortcut,{'building:part':'yes'})]);
  assert.equal(f.run().status,0);
  assert.equal(f.features().find(f=>f.id===2).parentId,undefined);
  const smaller=hole.map(([x,y])=>[57.5045+(x-57.5045)/2,-20.0955+(y+20.0955)/2]);
  const g=fixture(t,[relation(1,[member(11,square),member(12,hole,'inner')]),
    relation(2,[member(21,square),member(22,smaller,'inner')],{'building:part':'yes',type:'multipolygon'})]);
  assert.equal(g.run().status,0);
  assert.equal(g.features().find(f=>f.id==='r2').parentId,undefined);
});

test('relation outlines and way parts with the same numeric OSM ID keep distinct namespaces',t=>{
  const f=fixture(t,[way(1,hole,{'building:part':'yes'}),relation(1,[member(10,square)]),
    relation(20,[{type:'relation',ref:1,role:'outline'},member(1,undefined,'part')],{type:'building'})]);
  assert.equal(f.run().status,0);
  assert.equal(f.features().length,2);
  assert.equal(f.features().find(f=>f.id===1).parentId,'r1');
  assert.deepEqual(f.features().find(f=>f.id==='r1').partIds,[1]);
});

test('only mapped parks/gardens/pedestrian areas become park features; roads retain raw grade/width tags',t=>{
  const roadTags={highway:'residential',width:' 7.5 m ',lanes:'2',oneway:'-1',bridge:'yes',tunnel:'no',layer:'1'};
  const f=fixture(t,[way(1,square,{leisure:'park',name:'Actual park'}),way(2,shift(square,.02),{leisure:'garden'}),
    way(3,shift(square,.04),{highway:'pedestrian',area:'yes'}),way(4,square,{landuse:'grass'}),
    way(5,[[57.500000123,-20.1],[57.500123456,-20.100123456]],roadTags),
    {type:'node',id:6,lon:57.5,lat:-20.1,tags:{leisure:'park'}}]);
  const result=f.run();
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(f.features('parks').map(f=>f.id).sort(),[1,2,3]);
  assert.equal(f.features('roads').length,1);
  assert.deepEqual(f.features('roads')[0].tags,roadTags);
  assert.deepEqual(f.features('roads')[0].points,[[57.500000123,-20.1],[57.500123456,-20.100123456]]);
  assert.equal(f.index().counts.unsupported,1);
});

test('unchanged inputs produce identical directory bytes and a populated destination is never overwritten',t=>{
  const f=fixture(t,[way(1),way(2,shift(square,.02),{leisure:'park'})]);
  assert.equal(f.run('a').status,0);
  assert.equal(f.run('b').status,0);
  for(const file of readdirSync(join(f.directory,'a')))
    assert.deepEqual(readFileSync(join(f.directory,'a',file)),readFileSync(join(f.directory,'b',file)));
  const previous=readFileSync(join(f.directory,'a','index.json'));
  assert.notEqual(f.run('a').status,0);
  assert.deepEqual(readFileSync(join(f.directory,'a','index.json')),previous);
});

for(const [name,elements] of [
  ['open polygon',[way(1,square.slice(0,-1))]],
  ['self intersection',[way(1,[square[0],square[2],square[1],square[3],square[0]])]],
  ['missing relation member',[relation(1,[member(1,square),member(2,undefined,'inner')])]],
  ['ambiguous endpoint',[relation(1,[member(1,square.slice(0,3)),member(2,square.slice(2)),member(3,square.slice(0,3))])]],
  ['uncontained hole',[relation(1,[member(1,square),member(2,shift(hole,.02),'inner')])]],
  ['nested outers',[relation(1,[member(1,square),member(2,hole)])]],
  ['out of region',[way(1,shift(square,1))]],
  ['incomplete building group',[way(1),relation(2,[member(1,undefined,'outline'),member(999,undefined,'part')],{type:'building'})]],
]) test(`invalid selected topology fails before output creation: ${name}`,t=>{
  const f=fixture(t,elements),result=f.run();
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Street feature build failed:/);
  assert(!readdirSync(f.directory).includes('out'));
  mkdirSync(join(f.directory,'existing'));
  writeFileSync(join(f.directory,'existing','sentinel'),'valid prior tiles');
  assert.notEqual(f.run('existing').status,0);
  assert.equal(readFileSync(join(f.directory,'existing','sentinel'),'utf8'),'valid prior tiles');
});

test('empty/partial snapshots, absent timestamp/query/source, conflicting IDs and invalid coordinates fail closed',t=>{
  for(const document of [snapshot([]),{...snapshot([way(1)]),remark:'runtime error: query timed out'},
    {elements:[way(1)]},snapshot([way(1),way(1,hole)]),snapshot([way(1,[[null,1],...square.slice(1)])])]) {
    const f=fixture(t,[way(1)]);
    writeFileSync(f.input,JSON.stringify(document));
    const result=f.run();
    assert.notEqual(result.status,0,result.stderr);
    assert(!readdirSync(f.directory).includes('out'));
  }
  const f=fixture(t,[way(1)]);
  assert.notEqual(f.run('out',[]).status,0);
  assert(!readdirSync(f.directory).includes('out'));
});
