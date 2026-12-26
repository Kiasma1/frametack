import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { capture } from '../lib/capture.mjs';
import { createStore } from '../lib/store.mjs';

test('append captures only new groups while keeping the original decisions and parent IDs', {skip: false}, async t=>{
  if(!pillow) return t.skip('Pillow required');
  const {dir,board,run}=await setup(t);
  execFileSync(python,[...args,"from PIL import Image;Image.new('RGB',(320,480),'blue').save('a.png')"],{cwd:dir,windowsHide:true});
  await run([{source:'a.png',group:'A'}]);
  const store=createStore(board), first=await store.read();
  await store.update({revision:first.revision,changes:[{id:'A/a.html',status:'adopt'}]});
  async function append(item) {
    const plan=join(dir,'next.json');
    await writeFile(plan,JSON.stringify({items:[{source:'a.png',...item}]}));
    return capture(plan,board,{append:true});
  }
  await assert.rejects(append({}),/group/);
  await assert.rejects(append({group:'B',parentGroup:'missing'}),/父版/);
  await append({group:'B',parentGroup:'A'});
  const result=await store.read();
  assert.equal(result.frames[0].status,'adopt');
  assert.equal(result.frames[1].parent,'A/a.html');
  await assert.rejects(append({group:'B'}),/同名/);
  assert.equal((await store.read()).revision,result.revision);
});

const python = process.platform === 'win32' ? 'python' : 'python3';
const args = ['-I', '-B', '-X', 'utf8', '-c'];
const pillow = spawnSync(python, [...args, 'from PIL import Image'], { windowsHide: true }).status === 0;

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'canvas-capture-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const plan = join(dir, '计划.json'), board = join(dir, 'review');
  async function run(items) {
    await writeFile(plan, '\ufeff' + JSON.stringify({ items }));
    return capture(plan, board);
  }
  return { dir, board, run };
}

test('capture preserves image bytes, metadata, relative parent IDs and inputs', { skip: !pillow }, async t => {
  const { dir, board, run } = await setup(t);
  await mkdir(join(dir, 'shots'));
  execFileSync(python, [...args,
    "from PIL import Image\nfor ext in ['png','jpg','webp']: Image.new('RGB',(780,1688),'white').save('shots/page-'+ext+'.'+ext)"],
    { cwd: dir, windowsHide: true });
  await writeFile(join(dir, 'shots', 'omit.txt'), 'private');
  const before = await readFile(join(dir, 'shots', 'page-png.png'));
  const items = [
    { source: 'shots', group: '基准', platform: 'iOS', version: '1.0', scale: 2 },
    { source: 'shots/page-png.png', group: '复查', parentGroup: '基准', platform: 'Android',
      scale: 2, title: '<新版本>', state: '列表' },
  ];
  const result = await run(items);
  assert.equal(result.count, 4);
  const { frames } = await createStore(board).read();
  assert.equal(frames.length, 4);
  const image = frames.find(frame => frame.platform === 'Android');
  assert.deepEqual([image.width, image.height, image.scale], [390, 844, 2]);
  assert.equal(image.parent, '基准/page-png.html');
  assert.equal(image.title, '<新版本>');
  assert.equal(image.state, '列表');
  assert.ok(image.html.includes(before.toString('base64')));
  assert.ok(!image.html.includes('<新版本>'));
  await assert.rejects(run(items), /已存在/);
  assert.deepEqual(await readFile(join(dir, 'shots', 'page-png.png')), before);
});

test('capture rejects invalid plans and input without leaving any board', { skip: !pillow }, async t => {
  const { dir, run } = await setup(t);
  await writeFile(join(dir, 'bad.png'), 'invalid');
  execFileSync(python, [...args, "from PIL import Image; Image.new('RGB',(120,180)).save('a.png')"],
    { cwd: dir, windowsHide: true });
  const good = { source: 'a.png', group: 'top' };
  for (const [item, error] of [
    [{ source: 'https://example.invalid/test.html' }, /本地/],
    [{ source: 'bad.png' }, /采集失败/],
    [{ ...good, command: 'unsupported' }, /不支持/],
    [{ ...good, scale: 0 }, /scale/],
    [{ ...good, name: '../escape' }, /名称/],
    [{ ...good, group: '../escape' }, /分组/],
    [{ ...good, name: 'b', parent: 'absent.html' }, /父版/],
    [good, /重复/],
  ]) await assert.rejects(run([good, item]), error);
  assert.deepEqual((await readdir(dir)).sort(), ['a.png', 'bad.png', '计划.json']);
});

// Enable where a sandboxed Chrome, Edge or Playwright Chromium is installed.
test('capture replays local HTML at two DPRs and blocks external subresources', {
  skip: !pillow || process.env.FRAMETACK_WEB_TEST !== '1',
}, async t => {
  const { dir, board, run } = await setup(t);
  const source = 'page.html';
  await writeFile(join(dir, source), '<img src="https://example.invalid/test">');
  await assert.rejects(run([{ source }]), /外部请求/);
  await writeFile(join(dir, source),
    '<button onclick="document.querySelector(\'input\').hidden=false">展开</button><input hidden>');
  const result = await run([{ source, group: 'Web',
    viewports: [{ width: 390, height: 844, scale: 2 }, { width: 1280, height: 800 }],
    states: [{ name: 'initial' }, { name: 'open', steps: [
      { click: 'button' }, { waitFor: 'input' }, { fill: 'input', value: '文字' },
    ] }],
  }]);
  assert.deepEqual(result.frames.map(f => f.width), [780, 780, 1280, 1280]);
  const { frames } = await createStore(board).read();
  const phone = frames.filter(f => f.width === 390);
  assert.equal(phone.length, 2);
  assert.equal(phone[0].id, 'Web/page-390x844@2x-initial.html');
  assert.notEqual(phone[0].html.split('base64,')[1], phone[1].html.split('base64,')[1]);
});
