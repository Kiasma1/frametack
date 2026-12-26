import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { imageHTML, parseFrame } from '../lib/frame.mjs';

const helper = fileURLToPath(new URL('../lib/inspect.py', import.meta.url));
const python = process.platform === 'win32' ? 'python' : 'python3';
const inspect = input => spawnSync(python, ['-I', '-B', '-X', 'utf8', helper], {
  input, encoding: 'utf8', windowsHide: true, timeout: 15000,
});
const scan = frames => {
  const result = inspect(JSON.stringify(frames));
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  return JSON.parse(result.stdout);
};

// 11 × 9 test images with a green rectangle and a white background, respectively.
const art = 'iVBORw0KGgoAAAANSUhEUgAAAAsAAAAJCAIAAABrBkF6AAAAK0lEQVR4nGP8//8/A17AhF+agYGBBUIxNjJilf5f/5+wGdRQwUgFvxBWAQA7XwkNMSgNNAAAAABJRU5ErkJggg==';
const blank = 'iVBORw0KGgoAAAANSUhEUgAAAAsAAAAJCAIAAABrBkF6AAAAFklEQVR4nGP8//8/A17AhF+aYaSpAACYkQMPZKbxFQAAAABJRU5ErkJggg==';
const frame = (id, data = art, scale = 1) => parseFrame(id, imageHTML('data:image/png;base64,' + data,
  { width: 11, height: 9, scale }));

test('image triage accepts visible content and rounded logical dimensions', () => {
  assert.deepEqual(scan([frame('图像'), frame('125%', art, 1.25), frame('200%', art, 2)]), []);
});

test('image triage reports stable per-frame findings, ignores script and external sources', () => {
  const frames = [
    { ...frame('空白', blank), width: 12 },
    { ...frame('缺失'), html: '<script>throw Error()</script><img src="https://example.invalid/file.png">' },
    frame('截断', art.slice(0, 48)), { ...frame('缩放'), scale: 0 }, frame('正常'),
  ];
  const found = scan(frames);
  assert.deepEqual(found.map(f => [f.frame, f.id]), [
    ['空白', 'auto-blank'], ['空白', 'auto-size'], ['缺失', 'auto-damaged'],
    ['截断', 'auto-damaged'], ['缩放', 'auto-size'],
  ]);
  for (const f of found) {
    assert.match(f.text, /待人工复核/);
    assert.equal(f.severity, 'major');
    assert.equal(f.x, 0.5);
    assert.equal(f.y, 0.5);
  }
});

test('invalid audit input fails without printing partial results', () => {
  for (const input of ['{', '{}', JSON.stringify([frame('空白', blank), null])]) {
    const result = inspect(input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /筛查输入无效/);
  }
});
