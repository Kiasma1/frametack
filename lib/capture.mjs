import { execFile } from 'node:child_process';
import { lstat, mkdir, open, rmdir, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { imageHTML } from './frame.mjs';
import { createStore } from './store.mjs';

const MiB = 1024 * 1024;
const helper = fileURLToPath(new URL('./capture.py', import.meta.url));

// The plan describes inputs only. Never use a path, environment or command in
// the plan to launch a process. The isolated Python helper never writes files.
async function collect(plan) {
  const python = process.platform === 'win32' ? 'python' : 'python3';
  try {
    const { stdout } = await promisify(execFile)(python, ['-I', '-B', '-X', 'utf8', helper, plan], {
      windowsHide: true, timeout: 180000, maxBuffer: 72 * MiB,
    });
    return stdout.trim().split('\n').map(line => JSON.parse(line));
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('采集需要 Python 3、Pillow，网页另需 Playwright 和 Chromium。');
    throw new Error(err.stderr?.trim() || (err.killed ? '采集超时，请拆分计划。' : err.message));
  }
}

function segment(value) {
  if (typeof value !== 'string' || !value || value.length > 180 || /[<>:"/\\|?*,，\x00-\x1f]/.test(value) ||
      /^\./.test(value) || /[. ]$/.test(value) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(value)) {
    throw new Error('无效的画框名称或分组 ' + value);
  }
  return value;
}

export async function capture(planPath, outDir, {append=false}={}) {
  if (!planPath || !outDir) throw new Error('用法 frametack capture plan.json --out <新目录>');
  if ([planPath, outDir].some(p => /^(?:[\\/]{2}|[a-z][\w+.-]*:\/\/)/i.test(p))) {
    throw new Error('仅支持本地路径');
  }
  const out = resolve(outDir);
  const existing = await lstat(out).catch(err => { if (err.code !== 'ENOENT') throw err; });
  if (!append && existing) throw new Error('输出目录已存在，请另选新目录 ' + out);
  if (append && !existing?.isDirectory()) throw new Error('追加需要已存在的普通画布目录');

  const names = new Set(), groups = new Set();
  let bytes = 0;
  const records = (await collect(resolve(planPath))).map(({ dataURL, group, name, ...meta }) => {
    if (group) groups.add(segment(group));
    const id = (group ? group + '/' : '') + segment(name) + '.html';
    if (names.has(id.toLowerCase())) throw new Error('重复的画框 ' + id);
    names.add(id.toLowerCase());
    const html = imageHTML(dataURL, meta);
    const size = Buffer.byteLength(html);
    bytes += size;
    if (size > 8 * MiB || bytes > 64 * MiB) throw new Error('单帧上限 8 MiB，画布上限 64 MiB，请分批采集。');
    return { id, html, ...meta };
  });
  const ids = new Set(records.map(r => r.id));
  if (append) {
    if (records.some(r=>!r.id.includes('/'))) throw Error('追加采集请指定新分组 group');
    const current=await createStore(out).read();
    if (!current.frames.length) throw Error('追加目标没有画面，请先使用 --out');
    if (bytes+current.frames.reduce((n,f)=>n+Buffer.byteLength(f.html),0)>64*MiB)
      throw Error('追加后超过画布上限 64 MiB');
    for(const f of current.frames) ids.add(f.id);
    for(const group of groups) {
      const dir=await lstat(join(out,group)).catch(err=>{if(err.code!=='ENOENT') throw err;});
      if(dir) throw Error('同名分组已存在，原画面已保留 '+group);
    }
  }
  for (const { id, parent } of records) {
    if (parent && (parent === id || !ids.has(parent))) throw new Error('请指定采集计划或原画布中已有的父版 ' + parent);
  }

  // Validate every frame before reserving a fresh directory. In case of a
  // failed write remove only paths we created, never a whole directory tree.
  const files = [], dirs = [];
  if (!append) {
    await mkdir(out, { mode: 0o700 });
    dirs.push(out);
  }
  try {
    for (const group of groups) {
      const dir = join(out, group);
      await mkdir(dir, { mode: 0o700 });
      dirs.push(dir);
    }
    for (const { id, html } of records) {
      const path = join(out, id);
      const file = await open(path, 'wx', 0o600);
      files.push(path);
      try { await file.writeFile(html); } finally { await file.close(); }
    }
  } catch (err) {
    for (const file of files) await unlink(file).catch(() => {});
    for (const dir of dirs.reverse()) await rmdir(dir).catch(() => {});
    throw err;
  }
  return { out, bytes, count: records.length, frames: records.map(({ html, ...frame }) => frame) };
}
