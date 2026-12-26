// Shared by the local viewer and standalone exports. Only decode raster data,
// never insert or execute a frame's HTML in the viewer.
;(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  const pixelLimit = 16 * 1024 * 1024;
  const dpr = f => Number(f.scale || 1);
  const sameSize = (a, b) => a.width === b.width && a.height === b.height && dpr(a) === dpr(b);

  function initialPair(frames, id) {
    const parent = f => frames.find(a => a !== f && f.parents?.includes(a.id) && sameSize(a, f))
      || frames.find(a => a !== f && f.parents?.includes(a.id));
    const current = frames.find(f => f.id === id) || frames.find(f => parent(f)) || frames[0];
    const before = parent(current);
    if (before) return [before, current];
    const others = frames.filter(f => f !== current);
    const after = others.find(f => f.parents?.includes(current.id) && sameSize(f, current))
      || others.find(f => f.parents?.includes(current.id))
      || others.find(f => f.group === current.group && sameSize(f, current))
      || others.find(f => sameSize(f, current)) || others[0];
    return [current, after];
  }

  async function decode(f) {
    const src = /<img\b[^>]{0,4096}?\ssrc\s*=\s*["'](data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2})["']/i.exec(f.html)?.[1];
    if (!src || src.length > 16 * 1024 * 1024) throw Error('无法读取截图，请检查图片格式和大小。');
    if (f.width * f.height * dpr(f) ** 2 > pixelLimit) throw Error('截图过大，请选用不超过 1,678 万像素的图片。');
    const image = new Image();
    image.alt = f.title || f.id;
    image.draggable = false;
    image.src = src;
    try { await image.decode(); } catch { throw Error('图片解码失败，请换一张截图。'); }
    if (image.naturalWidth * image.naturalHeight > pixelLimit) throw Error('图片分辨率过高，无法安全对比。');
    return image;
  }

  // Read one strip at a time. Composite onto the same white background as
  // the preview, so transparent padding is compared as the user sees it.
  async function difference(a, b, canvas, active) {
    const w = canvas.width = a.naturalWidth;
    const h = canvas.height = a.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    if (!ctx) throw Error('浏览器无法分配差异画布，请改用较小的图片。');
    const rows = Math.max(1, Math.floor(524288 / w));
    let changed = 0;
    for (let y = 0; y < h; y += rows) {
      if (!active()) return;
      const height = Math.min(rows, h - y);
      const read = image => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, y, w, height);
        ctx.drawImage(image, 0, y, w, height, 0, y, w, height);
        return ctx.getImageData(0, y, w, height);
      };
      const base = read(a), p = base.data, q = read(b).data;
      for (let i = 0; i < p.length; i += 4) {
        if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2]) {
          changed++;
          p[i] = 218; p[i + 1] = 31; p[i + 2] = 100;
        } else {
          p[i] = p[i + 1] = p[i + 2] = 173 + (p[i] + p[i + 1] + p[i + 2]) * (82 / 765);
        }
      }
      ctx.putImageData(base, 0, y);
      if (y + height < h) await new Promise(requestAnimationFrame);
    }
    const percent = 100 * changed / (w * h);
    const ratio = changed && percent < .01 ? '< 0.01%' : percent.toFixed(2) + '%';
    return '玫红标出差异  ·  ' + changed.toLocaleString() + ' / ' + (w * h).toLocaleString() + ' 像素  ·  ' + ratio;
  }

  const layout = `
    <style>
      #hc-compare {width:calc(100vw - 40px); height:calc(100dvh - 40px); max-width:none; max-height:none;
        padding:0; font:13px/1.45 var(--font); font-variant-numeric:tabular-nums}
      #hc-compare[open] {display:flex; flex-direction:column}
      #hc-compare :is(header,nav,footer,.hc-pair,.hc-tools,.hc-range,.hc-picker) {display:flex; align-items:center; gap:8px}
      #hc-compare header {padding:12px 18px; justify-content:space-between; flex-wrap:wrap}
      #hc-compare nav {gap:2px; background:var(--bg); border-radius:9px; padding:3px}
      #hc-compare :is(button,select) {font:inherit; border:1px solid var(--line); border-radius:7px;
        padding:6px 10px; min-height:33px; color:var(--ink-2); cursor:pointer; background:white}
      #hc-compare nav button {border-color:transparent; background:transparent; padding:4px 16px; min-height:30px}
      #hc-compare button:enabled:hover {color:var(--violet); background:var(--violet-soft)}
      #hc-compare button[aria-pressed=true] {color:var(--violet); background:white; box-shadow:0 1px 4px #33231920; font-weight:600}
      #hc-compare button:disabled {cursor:default; opacity:.45}
      #hc-compare .hc-close {background:var(--ink); color:white; border-color:transparent}
      #hc-compare .hc-pair {padding:0 18px 12px; gap:12px}
      #hc-compare .hc-picker {min-width:0; flex:1; white-space:nowrap}
      #hc-compare .hc-picker b {font-weight:600; color:var(--ink-2)}
      #hc-compare .hc-picker select {width:100%; min-width:0; text-overflow:ellipsis}
      #hc-compare small {font-size:12px; color:var(--muted)}
      #hc-compare .hc-swap {font:18px/1 system-ui}
      #hc-compare .hc-stage {flex:1; min-height:140px; display:grid; grid-template-rows:minmax(0,1fr);
        grid-template-columns:minmax(0,1fr); gap:1px; background:var(--line); border-block:1px solid var(--line)}
      #hc-compare .hc-duo {grid-template-columns:repeat(2,minmax(0,1fr))}
      #hc-compare .hc-pane {display:flex; overflow:auto; padding:16px; background:var(--bg); overscroll-behavior:contain}
      #hc-compare .hc-picture {position:relative; margin:auto; flex:none; background:white; box-shadow:var(--shadow),0 0 0 1px var(--line)}
      #hc-compare .hc-picture :is(img,canvas) {display:block; width:100%; height:100%; object-fit:contain; user-select:none}
      #hc-compare .hc-layer {position:absolute; inset:0; background:white}
      #hc-compare .hc-wipe {cursor:ew-resize; touch-action:pan-y}
      #hc-compare .hc-wipe::after {content:""; position:absolute; inset:0 auto 0 var(--divider);
        width:2px; margin-left:-1px; background:var(--violet); box-shadow:0 0 0 1px #ffffff9c}
      #hc-compare .hc-wipe::before {content:"↔"; display:grid; place-items:center; position:absolute; z-index:1;
        top:50%; left:var(--divider); transform:translate(-50%,-50%); width:28px; height:28px;
        font:16px system-ui; background:var(--violet); color:white; border-radius:50%; box-shadow:var(--shadow)}
      #hc-compare footer {justify-content:space-between; padding:11px 18px; min-height:54px; color:var(--ink-2); flex-wrap:wrap}
      #hc-compare .hc-range input {width:clamp(100px,22vw,340px); accent-color:var(--violet); cursor:pointer}
      #hc-compare output {min-width:38px; text-align:right}
      @media(max-width:920px) {
        #hc-compare .hc-picker {flex-wrap:wrap; gap:4px 10px}
        #hc-compare small {order:1}
        #hc-compare select {order:2}
        #hc-compare .hc-swap {align-self:flex-end}
      }
      @media(max-width:700px) {
        #hc-compare {width:100vw; height:100dvh; border-radius:0; border:0}
        #hc-compare :is(header,footer) {padding:8px 10px}
        #hc-compare .hc-pair {padding:0 10px 8px; gap:5px}
        #hc-compare nav {order:2; width:100%}
        #hc-compare nav button {flex:1; padding-inline:3px}
        #hc-compare .hc-pane {padding:9px}
        #hc-compare .hc-swap {padding-inline:6px}
      }
      @media(max-width:700px) and (orientation:portrait) {
        #hc-compare .hc-duo {grid-template-columns:minmax(0,1fr); grid-template-rows:repeat(2,minmax(0,1fr))}
      }
    </style>
    <header>
      <h2>截图对比</h2>
      <nav aria-label="对比模式">
        <button data-mode="side" title="1  并排查看">并排</button>
        <button data-mode="wipe" title="2  拖动分割线">滑动</button>
        <button data-mode="blend" title="3  调整复查图透明度">叠加</button>
        <button data-mode="diff" title="4  查看像素变化">差异</button>
      </nav>
      <div class="hc-tools">
        <button class="hc-zoom" aria-pressed="false">原始像素</button>
        <button class="hc-close" title="Esc  关闭对比">关闭</button>
      </div>
    </header>
    <div class="hc-pair">
      <label class="hc-picker"><b>A　基准</b><select aria-label="基准图"></select><small></small></label>
      <button class="hc-swap" aria-label="交换截图" title="交换基准图和复查图">⇄</button>
      <label class="hc-picker"><b>B　复查</b><select aria-label="复查图"></select><small></small></label>
    </div>
    <div class="hc-stage"></div>
    <footer>
      <span role="status"></span>
      <label class="hc-range" hidden><span></span><input type="range" min="0" max="100" value="50"><output></output></label>
      <button class="hc-download" hidden>保存差异图</button>
    </footer>`;

  window.openCanvasComparison = function (frames, initialId) {
    if (frames.length < 2 || document.querySelector('#hc-compare[open]')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'hc-compare';
    dialog.setAttribute('aria-label', '截图对比');
    dialog.innerHTML = layout; // static controls only
    const el = selector => dialog.querySelector(selector);
    const selectors = [...dialog.querySelectorAll('select')];
    const modes = [...dialog.querySelectorAll('[data-mode]')];
    const stage = el('.hc-stage'), status = el('[role=status]'), zoom = el('.hc-zoom');
    const range = el('.hc-range'), slider = el('input'), download = el('.hc-download');
    let pair = initialPair(frames, initialId);
    let images = [], mode = 'side', raw = false, generation = 0, compatible = false;

    function resize() {
      for (const picture of stage.querySelectorAll('.hc-picture')) {
        const pane = picture.parentNode;
        const pad = 2 * parseFloat(getComputedStyle(pane).paddingLeft);
        const {naturalWidth: w, naturalHeight: h} = images[Number(picture.dataset.index)];
        const scale = raw ? 1 : Math.min(1, (pane.clientWidth - pad) / w, (pane.clientHeight - pad) / h);
        picture.style.width = w * scale + 'px';
        picture.style.height = h * scale + 'px';
      }
    }

    const observer = new ResizeObserver(resize);
    function pane(index, content) {
      const box = document.createElement('div'), picture = document.createElement('div');
      box.className = 'hc-pane';
      picture.className = 'hc-picture';
      picture.dataset.index = index;
      picture.append(content);
      box.append(picture);
      stage.append(box);
      observer.observe(box);
      return picture;
    }

    function adjust() {
      const layer = el('.hc-layer');
      if (!layer) return;
      const value = slider.value + '%';
      el('output').value = value;
      if (mode === 'wipe') {
        layer.style.clipPath = 'inset(0 0 0 ' + value + ')';
        layer.parentNode.style.setProperty('--divider', value);
      } else layer.style.opacity = slider.value / 100;
    }

    function move(event) {
      const rect = event.currentTarget.getBoundingClientRect();
      slider.value = 100 * (event.clientX - rect.left) / rect.width;
      adjust();
    }

    function clear() {
      observer.disconnect();
      stage.replaceChildren();
      range.hidden = download.hidden = true;
      download.onclick = null;
      generation++;
    }

    async function show(next) {
      clear();
      mode = next;
      const serial = generation;
      const active = () => serial === generation && dialog.open;
      const [a, b] = images;
      for (const button of modes) button.setAttribute('aria-pressed', button.dataset.mode === mode);
      stage.classList.toggle('hc-duo', mode === 'side');
      if (mode === 'side') {
        const left = pane(0, a).parentNode, right = pane(1, b).parentNode;
        if (compatible) {
          for (const [source, target] of [[left, right], [right, left]]) {
            source.onscroll = () => {
              target.scrollLeft = source.scrollLeft;
              target.scrollTop = source.scrollTop;
            };
          }
        }
        status.textContent = compatible ? '同尺寸与缩放  ·  原始像素模式下同步滚动  ·  1–4 切换模式'
          : '原图尺寸、逻辑尺寸或缩放比例不同，仅支持并排查看。';
      } else if (mode === 'diff') {
        const canvas = document.createElement('canvas');
        canvas.setAttribute('aria-label', '像素差异图');
        status.textContent = '正在逐像素对比…';
        try {
          const result = await difference(a, b, canvas, active);
          if (!active()) return;
          pane(0, canvas);
          status.textContent = result;
          download.hidden = false;
          download.onclick = () => canvas.toBlob(blob => {
            if (!blob || !active()) return;
            const link = document.createElement('a');
            link.download = 'canvas-difference.png';
            link.href = URL.createObjectURL(blob);
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          });
        } catch (error) { if (active()) status.textContent = error.message; }
      } else {
        const picture = pane(0, a);
        b.classList.add('hc-layer');
        picture.append(b);
        range.hidden = false;
        slider.value = 50;
        if (mode === 'wipe') {
          status.textContent = '左侧 A　·　右侧 B　拖动画面分割线';
          el('.hc-range span').textContent = '分割位置';
          picture.classList.add('hc-wipe');
          picture.onpointerdown = event => {
            picture.setPointerCapture(event.pointerId);
            move(event);
          };
          picture.onpointermove = event => { if (picture.hasPointerCapture(event.pointerId)) move(event); };
        } else {
          status.textContent = 'A 为底图　·　B 为上层';
          el('.hc-range span').textContent = 'B 不透明度';
        }
        adjust();
      }
      resize();
    }

    function render(next) {
      for (const image of images) {
        image.classList.remove('hc-layer');
        image.style.clipPath = image.style.opacity = '';
      }
      show(next);
    }

    async function load() {
      clear();
      images = [];
      const serial = generation;
      selectors.forEach((select, index) => {
        select.value = pair[index].id;
        select.title = select.value;
        select.nextElementSibling.textContent = '';
      });
      for (const button of modes) button.disabled = true;
      status.textContent = '正在读取截图…';
      try {
        const decoded = await Promise.all(pair.map(decode));
        if (serial !== generation || !dialog.open) return;
        images = decoded;
        const [a, b] = images;
        compatible = sameSize(...pair) && a.naturalWidth === b.naturalWidth && a.naturalHeight === b.naturalHeight;
        for (const button of modes) button.disabled = button.dataset.mode !== 'side' && !compatible;
        selectors.forEach((select, index) => {
          const img = images[index], f = pair[index], label = select.nextElementSibling;
          label.textContent = img.naturalWidth + ' × ' + img.naturalHeight + '  ·  ' + dpr(f) + '×';
          label.title = '逻辑尺寸 ' + f.width + ' × ' + f.height;
        });
        render(compatible ? mode : 'side');
      } catch (error) { if (serial === generation) status.textContent = error.message; }
    }

    selectors.forEach((select, index) => {
      for (const f of frames) select.add(new Option(f.title && f.title !== f.id ? f.title + '  ·  ' + f.id : f.id, f.id));
      select.onchange = () => {
        if (select.value === pair[1 - index].id) pair.reverse();
        else pair[index] = frames.find(f => f.id === select.value);
        load();
      };
    });
    for (const button of modes) button.onclick = () => render(button.dataset.mode);
    slider.oninput = adjust;
    zoom.onclick = () => {
      raw = !raw;
      zoom.setAttribute('aria-pressed', raw);
      zoom.textContent = raw ? '适应窗口' : '原始像素';
      resize();
      if (!raw) requestAnimationFrame(resize);
    };
    el('.hc-swap').onclick = () => { pair.reverse(); load(); };
    el('.hc-close').onclick = () => dialog.close();
    dialog.onkeydown = event => {
      event.stopPropagation();
      if (event.target.matches('input, select') || event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^[1-4]$/.test(event.key)) modes[Number(event.key) - 1].click();
    };
    dialog.onclose = () => { clear(); dialog.remove(); };
    document.body.append(dialog);
    dialog.showModal();
    load();
  };
})();
