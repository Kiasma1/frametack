import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { validateIssue, needsReview } from './review.mjs';
import { isPortable, marker } from './frame.mjs';

const read = file => readFile(new URL('../web/' + file, import.meta.url), 'utf8');
const dataTag = '<script id="canvas-data" type="application/json">';
const cssTag = '<link rel="stylesheet" href="style.css">';
const appTag = '<script src="app.js"></script>';

// Share the exact same viewer code in the HTTP script and portable document.
export async function viewerRuntime() {
  const [metadata, compare, app]=await Promise.all([
    readFile(new URL('./frame.mjs', import.meta.url),'utf8'),read('compare.js'),read('app.js')
  ]);
  return '(function(){\n'+metadata.replace(/^export /gm,'')+
    '\nwindow.__CANVAS_PARSE_FRAME__ = parseFrame;\nwindow.__CANVAS_IMAGE__ = imageFile;\n})();\n'+compare+'\n'+app;
}

export async function buildPortable(board) {
  const [page, css, runtime] = await Promise.all([read('index.html'),read('style.css'),viewerRuntime()]);
  if (!page.includes(cssTag) || !page.includes(appTag)) {
    throw new Error('Viewer template is missing a stylesheet or runtime');
  }
  // Capture a pristine document before the application adds iframes or menus.
  // Re-exporting only needs to replace the data block, even when offline.
  const data = JSON.stringify(board)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  const boot = `${dataTag}${data}</script>
<script id="canvas-runtime" type="module">
window.__CANVAS__ = JSON.parse(document.getElementById('canvas-data').textContent);
window.__CANVAS_TEMPLATE__ = '<!doctype html>${marker}' + document.documentElement.outerHTML;
${runtime}
</script>`;
  return page.replace(/<!doctype html>/i, '<!doctype html>' + marker)
    .replace(cssTag, () => '<style>' + css + '</style>')
    .replace(appTag, () => boot);
}

// Read a returned review as data. Never run its scripts or parse it as a page.
export function readPortable(html) {
  const start = html.indexOf(dataTag);
  const end = html.indexOf('</script>', start);
  if (!isPortable(html) || start < 0 || end < start + dataTag.length) {
    throw new Error('Expected a review exported by FrameTack.');
  }
  const board = JSON.parse(html.slice(start + dataTag.length, end));
  const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
  const validNote = n => typeof n?.text === 'string' && fraction(n.x) && fraction(n.y) && (!n.issue || validateIssue(n.issue));
  const validFrame = f => typeof f?.id === 'string' && typeof f.title === 'string'
    && ['keep', 'adopt', 'reject'].includes(f.status)
    && Array.isArray(f.notes) && f.notes.every(validNote);
  if (typeof board?.name !== 'string' || !Array.isArray(board.frames) || !board.frames.every(validFrame)) {
    throw new Error('Invalid review data in FrameTack export.');
  }
  const byId=new Map(board.frames.map(f=>[f.id,f]));
  const cached=new Map();
  const digest=id=>{
    const html=byId.get(id)?.html;
    if(typeof html!=='string') return;
    if(!cached.has(id)) cached.set(id,createHash('sha256').update(html).digest('hex'));
    return cached.get(id);
  };
  for(const f of board.frames) for(const n of f.notes) {
    if(needsReview(n,f.id,digest)) n.stale=true;
  }
  return board;
}
