export const marker = '<!-- html-canvas:standalone -->';
export function isPortable(html) {
  return html.slice(0, 100).includes(marker);
}

function decode(text) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|#(?:x[\da-f]+|\d+));/gi, (match, name) => {
    if (name[0] !== '#') return entities[name.toLowerCase()];
    const hex = name[1].toLowerCase() === 'x';
    const n = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
  }).trim();
}

export function parseFrame(id, html) {
  // Limit the metadata pass even when a prototype contains large inline assets.
  const head = html.slice(0, 65536)
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .split(/<\/head\s*>|<body\b/i, 1)[0];
  const meta = new Map();
  for (const [tag] of head.matchAll(/<meta\b(?:[^'"<>]|"[^"]*"|'[^']*')*>/gi)) {
    const data = new Map();
    for (const [, key, dbl, single, bare] of tag.matchAll(/\s([^\s"'=<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      data.set(key.toLowerCase(), decode(dbl ?? single ?? bare));
    }
    const name = data.get('name')?.toLowerCase();
    if (name?.startsWith('canvas-')) meta.set(name.slice(7), data.get('content') || '');
  }
  const image = meta.get('kind') === 'image';
  const scale = Number(meta.get('scale'));
  const size = (key, fallback) => {
    const n = Number(meta.get(key));
    return Number.isInteger(n) && n >= (image ? 1 : 100) && n <= (image ? 16384 : 4096) ? n : fallback;
  };
  const title = decode(head.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '');
  const slash = id.lastIndexOf('/');
  const basename = id.slice(slash + 1).replace(/\.html?$/i, '');
  const rawParent = meta.get('parent') || '';
  const parents = [...new Set(rawParent.split(/[,，]/).map(s => s.trim()).filter(Boolean))];
  return {
    id, title: title || basename, group: slash < 0 ? '' : id.slice(0, slash), html,
    width: size('width', 1280), height: size('height', 800),
    parent: parents[0] ?? null, parents, description: meta.get('description') || '',
    ...(image ? { kind: 'image', scale: scale >= .25 && scale <= 8 ? scale : 1,
      platform: meta.get('platform') || '', version: meta.get('version') || '', state: meta.get('state') || '' } : {}),
    status: 'keep', x: null, y: null, notes: [],
  };
}

// Portable snapshots and the local server use the same image representation.
export function imageHTML(dataURL, opts) {
  const { width, height, scale = 1, title = '', platform = '', version = '', state = '',
    parent = '', description = '' } = opts;
  if (!/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(dataURL) ||
      !Number.isFinite(scale) || scale < .25 || scale > 8 || width * height > 24000000 ||
      ![width,height].every(n => Number.isInteger(n) && n > 0 && n <= 16384 && Math.round(n/scale) >= 1 && Math.round(n/scale) <= 16384))
    throw Error('无效的图片格式、像素尺寸或缩放');
  const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const meta = { kind:'image', width:Math.round(width/scale), height:Math.round(height/scale),
    scale, platform, version, state, parent, description: description || [platform,version,state,width+' × '+height+' px',Math.round(scale*100)+'%'].filter(Boolean).join(' · ') };
  return '<!doctype html><html><head><meta charset="utf-8"><title>'+esc(title)+'</title>'+
    Object.entries(meta).map(([k,v])=>'<meta name="canvas-'+k+'" content="'+esc(v)+'">').join('')+
    '<style>html,body,img{margin:0;width:100%;height:100%;display:block;overflow:hidden}</style></head>'+
    '<body><img alt="'+esc(title)+'" src="'+dataURL+'"></body></html>';
}

// Header-only inspection for drag/drop and directory scans. Browsers do the decoding.
export function imageFile(name, bytes) {
  const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const word = i => v.getUint16(i);
  const tag = (i,n) => String.fromCharCode(...bytes.subarray(i,i+n));
  const u24 = i => v.getUint16(i,true)+bytes[i+2]*65536;
  let width, height, type;
  if(bytes.length>=33 && v.getUint32(0)===0x89504e47 && v.getUint32(4)===0x0d0a1a0a && tag(12,4)==='IHDR'){
    type='png';width=v.getUint32(16);height=v.getUint32(20);
  } else if(bytes.length>=30 && tag(0,4)==='RIFF' && tag(8,4)==='WEBP'){
    type='webp';
    switch(tag(12,4)){
      case 'VP8X': width=u24(24)+1; height=u24(27)+1; break;
      case 'VP8 ': width=v.getUint16(26,true)&16383; height=v.getUint16(28,true)&16383; break;
      case 'VP8L': {const bits=v.getUint32(21,true);width=(bits&16383)+1;height=((bits>>>14)&16383)+1;break;}
    }
  } else if(bytes.length>10 && word(0)===0xffd8){
    type='jpeg';
    for(let p=2; p+9<=bytes.length && bytes[p]===255;){
      const m=bytes[p+1];
      if(m===255){p++;continue;}
      const len=word(p+2);
      if(len<2 || p+2+len>bytes.length || m===218 || m===217) break;
      if(m>=192 && m<=207 && ![196,200,204].includes(m) && len>=7){
        height=word(p+5);width=word(p+7);break;
      }
      p+=2+len;
    }
  }
  if (!width || !height) throw Error('无法读取截图 '+name);
  let data='';
  if (typeof Buffer !== 'undefined') data=Buffer.from(bytes).toString('base64');
  else for(let i=0;i<bytes.length;i+=24576) data+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));
  return imageHTML('data:image/'+type+';base64,'+data,{width,height,title:name.split('/').pop().replace(/\.[^.]+$/,'')});
}
