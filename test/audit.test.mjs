import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {audit,summary} from '../lib/audit.mjs';
import {createStore} from '../lib/store.mjs';
import {buildPortable, readPortable, viewerRuntime} from '../lib/portable.mjs';
import {imageHTML,imageFile,parseFrame} from '../lib/frame.mjs';
const raw = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'hc-audit-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const save=(id,content)=>writeFile(join(root,id),content);
  await save('one.html','<p>旧稿</p>');
  await save('two.html','<p>新版</p>');
  const run=async (key,rows)=>{
    const file=join(root,key+'.json');
    await writeFile(file,JSON.stringify(rows));
    return audit(root,{[key]:file});
  };
  return {root,save,run,store:createStore(root)};
}
const finding={frame:'one.html',id:'match',x:.6317,y:.1099,text:'真正的颜色 < > &',severity:'major'};
const event=(stage,evidence)=>({id:finding.id,frame:finding.frame,stage,evidence,comment:'复核 '+stage});

test('live viewer is classic script compatible and local image frames keep dimensions and safe metadata',async t=>{
  new Function(await viewerRuntime());
  const {save,store}=await setup(t);
  await save('tiny.png',Buffer.from(raw,'base64'));
  const pic=(await store.read()).frames.find(f=>f.id==='tiny.png');
  assert.equal(pic.kind,'image');assert.equal(pic.width,1);
  assert.ok(pic.html.includes(raw));
  const html=imageHTML('data:image/png;base64,'+raw,{width:1170,height:2532,scale:3,title:'<script> & / 文字',platform:'iOS'});
  assert.ok(!html.includes('<script>'));
  const f=parseFrame('phone.html',html);
  assert.deepEqual([f.width,f.height,f.scale,f.platform],[390,844,3,'iOS']);
  assert.throws(()=>imageFile('bad.jpg',new Uint8Array([2,4,5])));
  assert.throws(()=>imageHTML('https://invalid.local',{width:15,height:15}));
});

test('AI notes merge without touching decisions, preserve coordinates, and reject conflicts atomically',async t=>{
  const {root,store,run}=await setup(t);
  const {revision}=await store.read();
  await store.update({revision,changes:[{id:'one.html',status:'reject',notes:[{id:'manual',x:0,y:1,text:'原意见'}]}]});
  const a=await run('findings',[finding]);
  assert.equal(a.added,1);
  assert.equal((await run('findings',[finding])).added,0);
  assert.equal((await store.read()).frames[0].status,'reject');
  await assert.rejects(audit(root,{revision}));
  await assert.rejects(run('findings',[{...finding,id:'new'},{...finding,text:'overwrite'}]));
  await assert.rejects(run('findings',[{...finding,id:'err',x:-1}]));
  assert.equal((await store.read()).revision,a.revision);
  const snapshot=readPortable(await buildPortable(await store.read()));
  assert.equal(summary(snapshot).frames[0].status,'reject');
  assert.deepEqual(summary(snapshot).issues.map(n=>[n.id,n.x,n.y]),[['manual',0,1],['match',.6317,.1099]]);
  assert.match(await readFile(join(root,'.html-canvas/feedback.md'),'utf8'),/63.17%, 10.99%/);
});

test('only retested issues can close and replacement of the evidence invalidates the verdict',async t=>{
  const {store,save,run}=await setup(t);
  await run('findings',[finding]);
  await assert.rejects(run('changes',[event('verified','two.html')]));
  await run('changes',[event('accepted'),event('ready')]);
  await save('narrow.html','<meta name="canvas-width" content="390">');
  for(const proof of [undefined,'one.html','missing.html','narrow.html']) await assert.rejects(run('changes',[event('verified',proof)]));
  const a=await run('changes',[event('verified','two.html')]);
  assert.equal(a.counts.verified,1);
  const html=await buildPortable(await store.read());
  assert.equal(summary(readPortable(html)).counts.verified,1);
  assert.equal(summary(readPortable(html.replace('新版','替换'))).counts.stale,1);
  await save('two.html','new contents');
  const live=await store.read();
  assert.equal(live.frames.find(f=>f.id==='one.html').notes[0].stale,true);
  assert.equal(summary(live).counts.stale,1);
  const retest=await run('changes',[event('open'),event('accepted'),event('ready'),event('verified','two.html')]);
  assert.equal(retest.counts.verified,1);
  assert.equal(retest.issues[0].issue.history.length,8);
});
