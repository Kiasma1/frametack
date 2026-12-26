import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.mjs';
import { needsReview } from './review.mjs';

const digest = frame => createHash('sha256').update(frame.html).digest('hex');
const imageInfo = ({id, title, width, height, scale = 1, state, platform, version, kind, status, parents, description}) =>
  ({id, title, width, height, scale, state, platform, version, status, parents, description, kind:kind || 'html'});

function scan(frames) {
  const images = frames.filter(f => f.kind === 'image').map(({id,html,width,height,scale}) => ({id,html,width,height,scale}));
  if (!images.length) return Promise.resolve([]);
  return new Promise((resolve,reject) => {
    const child = execFile(process.platform === 'win32' ? 'python' : 'python3',
      ['-I','-B','-X','utf8',fileURLToPath(new URL('./inspect.py',import.meta.url))],
      {windowsHide:true,timeout:120000,maxBuffer:4*1024*1024},(err,out,stderr)=>{
        if(err) return reject(Error(stderr.trim() || err.message));
        try { resolve(JSON.parse(out)); } catch(e) { reject(e); }
      });
    child.stdin.on('error', err => { if (err.code !== 'EPIPE') reject(err); });
    child.stdin.end(JSON.stringify(images));
  });
}

async function list(file) {
  if((await stat(file)).size>4194304) throw Error('单批评审数据超过 4 MiB');
  const data = JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
  if(!Array.isArray(data)) throw Error('请提供 JSON 数组');
  return data;
}

export async function audit(root, {scanImages, findings, changes, revision}) {
  const store = createStore(root);
  let board = await store.read();
  if(revision && revision !== board.revision) throw Error('画布版本已变化，请先重新读取');
  const frames = new Map(board.frames.map(f=>[f.id,f]));
  const dirty = new Set();
  let detected = 0;
  for(const [source, entries] of [['scan',scanImages ? await scan(board.frames) : []],['ai',findings ? await list(findings) : []]]) {
    for(const row of entries) {
      const f = frames.get(row.frame);
      if(!f || !row.id || typeof row.id !== 'string') throw Error('需指定已存在的 frame 和稳定 id');
      const {id,x,y,text,severity='minor'} = row;
      const prev=f.notes.find(n=>n.id===id);
      if(prev) {
        if(prev.text===text && prev.x===x && prev.y===y && prev.issue?.source===source && prev.issue.severity===severity) continue;
        throw Error('同号批注内容不同，已保留原记录 '+id);
      }
      f.notes.push({id,x,y,text,issue:{source,severity,history:[{stage:'open',sha256:digest(f)}]}});
      dirty.add(f); detected++;
    }
  }
  for (const row of changes ? await list(changes) : []) {
    const {frame,id,stage,comment,evidence} = row;
    const f=frames.get(frame), n=f?.notes.find(note=>note.id===id);
    if(!n) throw Error('找不到批注 '+id);
    if(!n.issue) n.issue={source:'human',severity:'minor',history:[{stage:'open',sha256:digest(f)}]};
    const before=n.issue.history.at(-1).stage;
    const allowed={open:['accepted','deferred'],accepted:['ready','deferred'],ready:['verified','open'],deferred:['open'],verified:['open']};
    if(!allowed[before]?.includes(stage)) throw Error('不允许的状态变更 '+before+' → '+stage);
    if(typeof comment!=='string' || !comment.trim()) throw Error('请填写变更原因或复测结论');
    const event={stage,comment};
    if(stage==='verified' && n.issue.history[0].sha256 && n.issue.history[0].sha256!==digest(f))
      throw Error('原图已变化，需恢复原图或在新的画框重新评审');
    if(stage==='verified' && !evidence) throw Error('关闭问题需要提供复测画框 evidence');
    if(evidence) {
      const proof=frames.get(evidence);
      if(!proof || proof===f) throw Error('需要不同的有效复测画框');
      if(stage==='verified' && (proof.width!==f.width || proof.height!==f.height || (proof.scale||1)!==(f.scale||1)))
        throw Error('原图与复测画框的尺寸或缩放不同');
      event.evidence=evidence;
      event.sha256=digest(proof);
    }
    n.issue.history.push(event);dirty.add(f);
  }
  if(dirty.size) board=await store.update({revision:board.revision,changes:[...dirty].map(({id,notes})=>({id,notes}))});
  return summary(board,detected);
}

export function summary(board,added=0) {
  const issues = [], counts = {};
  const frames=new Map(board.frames.map(f=>[f.id,f]));
  for (const frame of board.frames) for (const note of frame.notes) {
    const stale=needsReview(note,frame.id,id=>frames.has(id)?digest(frames.get(id)):undefined);
    const stage=stale?'stale':note.issue?.history.at(-1).stage || 'open';
    counts[stage]=(counts[stage]||0)+1;
    issues.push({frame:frame.id,...note,stage,stale});
  }
  return {name:board.name,revision:board.revision,added,counts,issues,frames:board.frames.map(imageInfo)};
}
