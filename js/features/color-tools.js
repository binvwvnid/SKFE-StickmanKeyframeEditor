// js/features/color-tools.js
// v8.1.9：所有颜色块统一走 SKFE 自带调色盘。
// - 不再给颜色输入框插外置吸管 / 预设按钮，也不调用系统原生取色对话框。
// - 全局委托拦截所有 input[type=color]（含主题面板与动态生成控件）。
// - 调色盘 PC 端贴近颜色，手机端贴底；内部保留吸管与色库；只输出 #RRGGBB，不改透明度。
window.SKFE = window.SKFE || {};
SKFE.features = SKFE.features || {};

SKFE.features.colorTools = (function () {
  'use strict';

  let D = null;
  function init(deps) { D = deps; }

  function T(key, fallback) {
    if (typeof window.t !== 'function') return fallback;
    const v = window.t(key);
    return (v == null || v === key) ? fallback : v;
  }

  const SWATCH_KEY = 'skfe_color_swatches_v1';
  const PALETTE_FAV_KEY = 'skfe_palette_fav';
  const DEFAULT_SWATCHES = ['#111111', '#ffffff', '#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b', '#f4f6f9'];
  const ORIGINAL_COLORS = ['#000000', '#FF0000', '#4F4F4F', '#FF6600', '#66CC00', '#CC0000', '#FFCC00', '#33CCFF', '#980098', '#CC6600'];
  const VIVID_COLORS = ['#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db', '#9b59b6', '#e84393', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#5ac8fa', '#007aff', '#af52de', '#ff2d55'];
  const SOFT_COLORS = ['#f8c9c0', '#fbd9b8', '#fbeeb8', '#c8e6c9', '#b2dfdb', '#bbdefb', '#e1bee7', '#f8bbd0', '#d7ccc8', '#bcaaa4', '#cfd8dc', '#c5cae9', '#b39d9d', '#e6ccd4', '#d4c5e0', '#f0d9e8'];
  const GRAY_COLORS = ['#000000', '#222222', '#444444', '#666666', '#999999', '#cccccc', '#eeeeee', '#ffffff'];

  let savedSwatches = [];
  let paletteEl = null;
  let backdropEl = null;
  let hintEl = null;
  let svBox = null;
  let hueBar = null;
  let hexInput = null;
  let previewEl = null;
  let favGrid = null;
  let originalGrid = null;
  let vividGrid = null;
  let softGrid = null;
  let grayGrid = null;
  let eyedropperBtn = null;

  let targetInput = null;
  let originalColor = null;
  let lastCommittedColor = null;
  let draftColor = '#111111';
  let hsv = { h: 0, s: 0, v: 7 };
  let paletteOpen = false;
  let eyedropperOn = false;
  let pickState = null;
  let colorToastEl = null;
  let lastInterceptAt = 0;

  function loadFavs() {
    try {
      const old = JSON.parse(localStorage.getItem(SWATCH_KEY) || '[]');
      const newer = JSON.parse(localStorage.getItem(PALETTE_FAV_KEY) || '[]');
      const arr = Array.isArray(newer) && newer.length ? newer : old;
      savedSwatches = arr.filter(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 60);
    } catch (_) { savedSwatches = DEFAULT_SWATCHES.slice(); }
    return savedSwatches;
  }
  function persistSwatches() {
    try {
      localStorage.setItem(SWATCH_KEY, JSON.stringify(savedSwatches));
      localStorage.setItem(PALETTE_FAV_KEY, JSON.stringify(savedSwatches));
    } catch (_) {}
  }

  function showColorToast(msg) {
    if (!colorToastEl) {
      colorToastEl = document.createElement('div');
      colorToastEl.className = 'ui-toast color-toast';
      document.body.appendChild(colorToastEl);
    }
    colorToastEl.textContent = msg;
    colorToastEl.style.display = 'block';
    colorToastEl.style.opacity = '1';
    clearTimeout(colorToastEl._timer);
    colorToastEl._timer = setTimeout(() => {
      colorToastEl.style.opacity = '0';
      setTimeout(() => { colorToastEl.style.display = 'none'; }, 260);
    }, 1400);
  }

  function normalizeHex(v) {
    v = String(v || '').trim();
    if (!v) return null;
    if (!v.startsWith('#')) v = '#' + v;
    if (/^#[0-9a-fA-F]{3}$/.test(v)) v = '#' + v.slice(1).split('').map(c => c + c).join('');
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
  }
  function hexToRgb(hex) {
    hex = hex.replace('#', '');
    const n = parseInt(hex, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h, s: mx ? d / mx * 100 : 0, v: mx * 100 };
  }
  function hsvToRgb(h, s, v) {
    s /= 100; v /= 100;
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }

  function applyColorToInput(input, color, emitChange) {
    if (!input) return;
    const hex = normalizeHex(color);
    if (!hex) return;
    input.value = hex;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (emitChange) input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /* 调色盘不再需要“确定”：拖动期间只派发 input 实时改画面，
     每次交互结束补一次 change 让宿主记一条可撤销的历史快照。 */
  function commitColorChange() {
    if (!paletteOpen || !targetInput) return;
    const hex = normalizeHex(draftColor);
    if (!hex || hex === lastCommittedColor) return;
    const current = normalizeHex(targetInput.value);
    if (current !== hex) applyColorToInput(targetInput, hex, false);
    lastCommittedColor = hex;
    targetInput.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function renderSwatches() { renderPaletteCells(); }

  function makeCell(hex, fav) {
    const cell = document.createElement('div');
    cell.className = 'skfe-palette-cell' + (hex.toLowerCase() === draftColor.toLowerCase() ? ' active' : '');
    cell.style.background = hex;
    cell.dataset.hex = hex;
    cell.title = hex;
    if (fav) {
      cell.classList.add('fav');
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'skfe-palette-cell-del';
      del.textContent = '×';
      del.title = '删除该颜色';
      del.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        savedSwatches = savedSwatches.filter(c => c.toLowerCase() !== hex.toLowerCase());
        persistSwatches();
        renderPaletteCells();
      });
      cell.appendChild(del);
    }
    cell.addEventListener('click', e => {
      if (fav && e.target && e.target.closest('.skfe-palette-cell-del')) return;
      setColor(hex);
      commitColorChange();
    });
    return cell;
  }
  function fillGrid(el, colors, fav) {
    if (!el) return;
    el.innerHTML = '';
    colors.forEach(hex => el.appendChild(makeCell(hex, fav)));
  }
  function renderPaletteCells() {
    fillGrid(favGrid, savedSwatches, true);
    fillGrid(originalGrid, ORIGINAL_COLORS, false);
    fillGrid(vividGrid, VIVID_COLORS, false);
    fillGrid(softGrid, SOFT_COLORS, false);
    fillGrid(grayGrid, GRAY_COLORS, false);
  }

  function syncUI() {
    if (!paletteEl) return;
    previewEl.style.background = draftColor;
    hexInput.value = draftColor;
    svBox.style.background = 'linear-gradient(to top,#000,transparent), linear-gradient(to right,#fff, hsl(' + hsv.h + ',100%,50%))';
    const ring = paletteEl.querySelector('.skfe-palette-sv-ring');
    ring.style.left = hsv.s + '%';
    ring.style.top = (100 - hsv.v) + '%';
    paletteEl.querySelector('.skfe-palette-hue-ring').style.left = (hsv.h / 360 * 100) + '%';
    /* 移动端 SV / 色带拖动时 syncUI 每帧都跑；预设色块网格不随 draft 变化，
       在这里重建 62 个节点是上滑卡顿的主因，移到 openSwatches / 预设增删时重建。 */
  }
  function setColor(hex) {
    const safe = normalizeHex(hex);
    if (!safe) return;
    draftColor = safe;
    const rgb = hexToRgb(safe);
    hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    syncUI();
    if (targetInput) applyColorToInput(targetInput, draftColor, false);
  }
  function setHsv(h, s, v) {
    hsv = { h: ((h % 360) + 360) % 360, s: Math.max(0, Math.min(100, s)), v: Math.max(0, Math.min(100, v)) };
    const rgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
    setColor(rgbToHex(rgb.r, rgb.g, rgb.b));
  }

  function switchTab(tab) {
    if (!paletteEl) return;
    paletteEl.querySelectorAll('.skfe-palette-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    paletteEl.querySelector('[data-view="picker"]').hidden = tab !== 'picker';
    paletteEl.querySelector('[data-view="preset"]').hidden = tab !== 'preset';
    paletteEl.querySelector('[data-view="soft"]').hidden = tab !== 'soft';
  }

  function isMobilePalette() {
    return window.innerWidth <= 640 || (navigator.maxTouchPoints > 0 && window.innerWidth <= 900);
  }
  function positionNear(anchor) {
    if (!paletteEl) return;
    if (isMobilePalette()) {
      paletteEl.style.left = '';
      paletteEl.style.top = '';
      return;
    }
    const r = anchor.getBoundingClientRect();
    const pw = paletteEl.offsetWidth || 420;
    const ph = paletteEl.offsetHeight || 520;
    let left = r.left;
    let top = r.bottom + 8;
    if (left + pw > window.innerWidth - 12) left = window.innerWidth - pw - 12;
    if (top + ph > window.innerHeight - 12) top = Math.max(12, r.top - ph - 8);
    paletteEl.style.left = Math.max(12, left) + 'px';
    paletteEl.style.top = Math.max(12, top) + 'px';
  }

  function bindDrag(el, pick) {
    if (!el) return;
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      /* 不加这一句，移动端浏览器会把 SV / 色带上的上滑判成浮窗滚动，
         随后派发 pointercancel，颜色不再跟手，表现为卡顿。 */
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      pick(e);

      let pending = null;
      let raf = 0;
      const flush = () => {
        raf = 0;
        if (!pending) return;
        const ev = pending;
        pending = null;
        pick(ev);
      };
      const move = ev => {
        ev.preventDefault();
        pending = ev;
        if (!raf) raf = requestAnimationFrame(flush);
      };
      const finish = () => {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (pending) { const ev = pending; pending = null; pick(ev); }
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', finish);
        el.removeEventListener('pointercancel', finish);
        commitColorChange();
      };
      el.addEventListener('pointermove', move, { passive: false });
      el.addEventListener('pointerup', finish);
      el.addEventListener('pointercancel', finish);
    });
  }

  function sampleCanvasColor(clientX, clientY) {
    if (!D || !D.getCanvas || !D.getCtx) return null;
    const canvas = D.getCanvas();
    const ctx = D.getCtx();
    if (!canvas || !ctx) return null;
    const r = canvas.getBoundingClientRect();
    const sx = canvas.width / Math.max(1, r.width);
    const sy = canvas.height / Math.max(1, r.height);
    const px = Math.floor((clientX - r.left) * sx);
    const py = Math.floor((clientY - r.top) * sy);
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return null;
    try {
      const d = ctx.getImageData(px, py, 1, 1).data;
      if (d[3] < 8) return D.getPageBgColor ? D.getPageBgColor() : '#ffffff';
      return rgbToHex(d[0], d[1], d[2]);
    } catch (_) { return null; }
  }

  function sampleElementColor(target) {
    let el = target;
    while (el && el !== document.documentElement) {
      const bg = getComputedStyle(el).backgroundColor || '';
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (m && (!m[4] || parseFloat(m[4]) > 0.05)) return rgbToHex(Number(m[1]), Number(m[2]), Number(m[3]));
      el = el.parentElement;
    }
    return D && D.getPageBgColor ? normalizeHex(D.getPageBgColor()) : '#ffffff';
  }
  function pickColorAt(e) {
    return sampleCanvasColor(e.clientX, e.clientY) || sampleElementColor(e.target);
  }
  function stopColorPick() {
    if (!pickState) return;
    document.removeEventListener('pointerdown', onPickPointerDown, true);
    document.removeEventListener('pointermove', onPickPointerMove, true);
    window.removeEventListener('pointerup', onPickPointerUp, true);
    window.removeEventListener('pointercancel', onPickPointerUp, true);
    pickState = null;
  }
  function onPickPointerDown(e) {
    if (!pickState) return;
    if (paletteEl && paletteEl.contains(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    pickState.down = true;
    const c = pickColorAt(e);
    if (c) setColor(c);
  }
  function onPickPointerMove(e) {
    if (!pickState || !pickState.down) return;
    if (paletteEl && paletteEl.contains(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    const c = pickColorAt(e);
    if (c) setColor(c);
  }
  function onPickPointerUp() {
    if (!pickState) return;
    const wasDown = pickState.down;
    stopColorPick();
    setEyedropper(false);
    if (wasDown) {
      commitColorChange();
      showColorToast('已取色 ' + draftColor);
    }
  }
  function setEyedropper(on) {
    eyedropperOn = !!on;
    if (eyedropperBtn) eyedropperBtn.classList.toggle('active', eyedropperOn);
    if (hintEl) hintEl.style.display = eyedropperOn ? 'block' : 'none';
    if (eyedropperOn) {
      pickState = { down: false };
      document.addEventListener('pointerdown', onPickPointerDown, true);
      document.addEventListener('pointermove', onPickPointerMove, true);
      window.addEventListener('pointerup', onPickPointerUp, true);
      window.addEventListener('pointercancel', onPickPointerUp, true);
    } else {
      stopColorPick();
    }
  }
  function startColorPick(input, btn) {
    openSwatches(input, btn || input);
    setEyedropper(true);
  }
  function cancelColorPick() {
    setEyedropper(false);
    closeSwatches();
  }

  function openSwatches(input, anchor) {
    if (!input || input.disabled || !paletteEl) return;
    targetInput = input;
    originalColor = normalizeHex(input.value) || '#111111';
    lastCommittedColor = originalColor;
    paletteOpen = true;
    setEyedropper(false);
    setColor(originalColor);
    renderPaletteCells();
    switchTab('picker');
    paletteEl.classList.add('open');
    if (backdropEl) backdropEl.classList.add('open');
    requestAnimationFrame(() => positionNear(anchor || input));
  }
  function closeSwatches() {
    if (!paletteOpen) return;
    /* 实时生效：关闭只收起浮窗，不再回滚到打开前的颜色。
       历史快照由各交互出口的 commitColorChange() 负责。 */
    commitColorChange();
    setEyedropper(false);
    paletteOpen = false;
    targetInput = null;
    originalColor = null;
    lastCommittedColor = null;
    if (paletteEl) paletteEl.classList.remove('open');
    if (backdropEl) backdropEl.classList.remove('open');
  }

  function buildPalette() {
    if (paletteEl) return;
    const wrap = document.createElement('div');
    wrap.className = 'skfe-palette-backdrop';
    wrap.innerHTML = '<div class="skfe-palette-float" role="dialog" aria-modal="false" aria-label="SKFE 调色盘">' +
      '<div class="skfe-palette-top">' +
        '<button type="button" class="skfe-palette-tab active" data-tab="picker">调色盘</button>' +
        '<button type="button" class="skfe-palette-tab" data-tab="preset">预设</button>' +
        '<button type="button" class="skfe-palette-tab" data-tab="soft">柔和</button>' +
        '<button type="button" class="skfe-palette-close" aria-label="取消并关闭调色盘">×</button>' +
      '</div>' +
      '<div class="skfe-palette-body">' +
        '<div data-view="picker">' +
          '<div class="skfe-palette-sv"><span class="skfe-palette-sv-ring"></span></div>' +
          '<div class="skfe-palette-hue"><span class="skfe-palette-hue-ring"></span></div>' +
          '<div class="skfe-palette-row">' +
            '<span class="skfe-palette-preview"></span>' +
            '<input class="skfe-palette-hex" type="text" maxlength="7" spellcheck="false" aria-label="颜色十六进制值">' +
            '<button type="button" class="skfe-palette-add" title="加入预设">＋</button>' +
            '<button type="button" class="skfe-palette-eyedropper" title="画面吸色" aria-label="画面吸色"><svg viewBox="0 0 24 24"><path d="m14 4 6 6-8 8H6v-6z"/><path d="m12 6 6 6"/></svg></button>' +
          '</div>' +
        '</div>' +
        '<div data-view="preset" hidden>' +
          '<div class="skfe-palette-label">我的预设</div><div class="skfe-palette-grid" data-grid="fav"></div>' +
          '<div class="skfe-palette-label">原作颜色</div><div class="skfe-palette-grid" data-grid="original"></div>' +
          '<div class="skfe-palette-label">高饱和主体</div><div class="skfe-palette-grid" data-grid="vivid"></div>' +
        '</div>' +
        '<div data-view="soft" hidden>' +
          '<div class="skfe-palette-label">柔和</div><div class="skfe-palette-grid" data-grid="soft"></div>' +
          '<div class="skfe-palette-label">黑白</div><div class="skfe-palette-grid" data-grid="gray"></div>' +
        '</div>' +
      '</div>' +
    '</div>';
    document.body.appendChild(wrap);
    backdropEl = wrap;
    paletteEl = wrap.querySelector('.skfe-palette-float');
    hintEl = document.createElement('div');
    hintEl.className = 'skfe-palette-hint';
    hintEl.textContent = T('colorPick.hint', '点击画布任意位置取色');
    document.body.appendChild(hintEl);

    svBox = paletteEl.querySelector('.skfe-palette-sv');
    hueBar = paletteEl.querySelector('.skfe-palette-hue');
    hexInput = paletteEl.querySelector('.skfe-palette-hex');
    previewEl = paletteEl.querySelector('.skfe-palette-preview');
    favGrid = paletteEl.querySelector('[data-grid="fav"]');
    originalGrid = paletteEl.querySelector('[data-grid="original"]');
    vividGrid = paletteEl.querySelector('[data-grid="vivid"]');
    softGrid = paletteEl.querySelector('[data-grid="soft"]');
    grayGrid = paletteEl.querySelector('[data-grid="gray"]');
    eyedropperBtn = paletteEl.querySelector('.skfe-palette-eyedropper');

    paletteEl.querySelectorAll('.skfe-palette-tab').forEach(b => {
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); switchTab(b.dataset.tab); });
    });
    paletteEl.querySelector('.skfe-palette-close').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); closeSwatches(); });
    paletteEl.querySelector('.skfe-palette-add').addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      if (!savedSwatches.includes(draftColor)) {
        savedSwatches.unshift(draftColor);
        savedSwatches = savedSwatches.slice(0, 60);
        persistSwatches();
        renderPaletteCells();
      }
    });
    eyedropperBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); setEyedropper(!eyedropperOn); });
    hexInput.addEventListener('change', e => {
      const v = normalizeHex(e.target.value);
      if (v) { setColor(v); commitColorChange(); } else e.target.value = draftColor;
    });
    bindDrag(svBox, e => {
      const rect = svBox.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      setHsv(hsv.h, x * 100, (1 - y) * 100);
    });
    bindDrag(hueBar, e => {
      const rect = hueBar.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setHsv(x * 360, hsv.s, hsv.v);
    });
  }

  function enhanceColorInputs() {
    document.querySelectorAll('input[type="color"]').forEach(inp => {
      if (inp.dataset.skfeColorPalette) return;
      inp.dataset.skfeColorPalette = '1';
      inp.classList.add('skfe-color-input');
      /* 不再插入外置工具按钮；全局委托会在 pointerdown / keydown 时接管。 */
    });
  }

  function boot() {
    loadFavs();
    buildPalette();
    enhanceColorInputs();

    const intercept = e => {
      const inp = e.target && e.target.closest ? e.target.closest('input[type="color"]') : null;
      if (!inp || inp.disabled) return;
      /* 必须先阻止默认行为再判断节流：同一次点击会先触发 pointerdown、再触发 click，
         若节流命中时直接 return，click 的默认动作仍会弹出系统调色盘。 */
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lastInterceptAt < 120) return;
      lastInterceptAt = now;
      openSwatches(inp, inp);
    };
    document.addEventListener('pointerdown', intercept, true);
    document.addEventListener('click', intercept, true);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const inp = e.target && e.target.closest ? e.target.closest('input[type="color"]') : null;
      if (!inp || inp.disabled) return;
      e.preventDefault(); e.stopPropagation();
      openSwatches(inp, inp);
    }, true);
    document.addEventListener('pointerdown', () => enhanceColorInputs(), true);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !eyedropperOn) return;
      e.preventDefault(); e.stopPropagation();
      setEyedropper(false);
    }, true);
    window.addEventListener('resize', () => {
      if (paletteOpen && targetInput) positionNear(targetInput);
    });
  }

  function updateColorToolLabels() {
    if (hintEl) hintEl.textContent = T('colorPick.hint', '点击画布任意位置取色');
  }

  return {
    init,
    boot,
    loadFavs,
    loadSwatches: loadFavs,
    persistSwatches,
    showColorToast,
    applyColorToInput,
    renderSwatches,
    openSwatches,
    closeSwatches,
    sampleCanvasColor,
    startColorPick,
    stopColorPick,
    cancelColorPick,
    enhanceColorInputs,
    updateColorToolLabels
  };
})();
