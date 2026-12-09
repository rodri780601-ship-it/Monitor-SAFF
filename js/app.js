/* Monitor Regional SAFF — carrusel de evolución por región.
   Sin dependencias: los gráficos se dibujan en SVG. pdf.js se carga solo al agregar informes PDF. */
(function () {
  'use strict';

  const STORE_KEY = 'saffMonitor.v1.extra';
  const OPT_KEY = 'saffMonitor.v1.opts';
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const NS = 'http://www.w3.org/2000/svg';
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  const PLAZO = [
    { k: 'al_dia', label: 'Al día', c: 'var(--s-ok)' },
    { k: 'por_vencer', label: 'Por vencer', c: 'var(--s-pv)' },
    { k: 'criticas', label: 'Crítica', c: 'var(--s-cri)' },
    { k: 'atrasadas', label: 'Atrasada', c: 'var(--s-atr)' }
  ];
  const ETAPAS = [
    { k: 'sin_asignar', label: 'Sin analista asignado', short: 'Sin asignar', c: 'var(--e-sin)', frase: 'aún no tiene analista asignado' },
    { k: 'falta_tecnico', label: 'Falta informe técnico', short: 'Falta técnico', c: 'var(--e-tec)', frase: 'espera el informe técnico' },
    { k: 'falta_legal', label: 'Falta informe legal', short: 'Falta legal', c: 'var(--e-leg)', frase: 'espera el informe legal' },
    { k: 'faltan_ambos', label: 'Faltan ambos informes', short: 'Faltan ambos', c: 'var(--e-amb)', frase: 'espera ambos informes (técnico y legal)' },
    { k: 'falta_cerrar', label: 'Falta resolución', short: 'Falta cerrar', c: 'var(--e-cer)', frase: 'tiene ambos informes y solo falta la resolución' }
  ];

  /* ---------------- utilidades ---------------- */
  const $ = (s, el = document) => el.querySelector(s);
  const fmt = (n) => (n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('es-CL'));
  const fmt1 = (n) => (n == null || !isFinite(n) ? '—' : n.toLocaleString('es-CL', { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lab = (f) => `${+f.slice(8, 10)} ${MES[+f.slice(5, 7) - 1]}`;
  const labLong = (f) => `${+f.slice(8, 10)} de ${MES_L[+f.slice(5, 7) - 1]} de ${f.slice(0, 4)}`;
  const alerta = (r) => (r.criticas || 0) + (r.por_vencer || 0);
  const carga = (r) => (r.analistas ? r.en_evaluacion / r.analistas : null);
  const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Del|La|Las|Los|Y)\b/g, (w) => w.toLowerCase()).replace(/^Oficina Provincial /, 'Of. Prov. ')
    .replace(/^Oficina Regional de /, 'Of. Regional ').replace(/^Oficina Comunal /, 'Of. Comunal ').replace(/^Area /, 'Área ');

  function el(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  function h(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  /* ---------------- datos ---------------- */
  let opts = { skipEmpty: true, speed: 20, view: 'gen' };
  try { Object.assign(opts, JSON.parse(localStorage.getItem(OPT_KEY) || '{}')); } catch (e) { /* sin almacenamiento */ }
  const saveOpts = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch (e) { /* */ } };

  function loadExtra() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch (e) { return []; }
  }
  function saveExtra(list) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  let DB; // { records, cuts, regions:[{region, orden, series}], byRegion: Map, national:[...] }
  function buildDB() {
    const map = new Map();
    const extra = loadExtra();
    const extraKeys = new Set();
    for (const r of (window.SAFF_BASE || [])) map.set(r.region + '|' + r.fecha, r);
    for (const r of extra) { map.set(r.region + '|' + r.fecha, r); extraKeys.add(r.region + '|' + r.fecha); }
    const records = [...map.values()];
    const cuts = [...new Set(records.map((r) => r.fecha))].sort();
    const byRegion = new Map();
    for (const r of records) {
      if (!byRegion.has(r.region)) byRegion.set(r.region, []);
      byRegion.get(r.region).push(r);
    }
    const regions = [...byRegion.entries()].map(([region, s]) => ({ region, orden: s[0].orden, series: s.sort((a, b) => (a.fecha < b.fecha ? -1 : 1)) }))
      .sort((a, b) => a.orden - b.orden);
    const keys = ['en_evaluacion', 'atrasadas', 'criticas', 'por_vencer', 'al_dia', 'sin_asignar', 'falta_tecnico', 'falta_legal', 'faltan_ambos', 'falta_cerrar', 'ley_20283', 'dl_701', 'otras_no_analizadas', 'analistas', 'abogados', 'planes', 'avisos', 'sin_analista_ley', 'sin_analista_dl'];
    const national = cuts.map((f) => {
      const o = { fecha: f, region: 'Chile', regiones: 0 };
      for (const k of keys) o[k] = 0;
      for (const r of records) if (r.fecha === f) { o.regiones++; for (const k of keys) o[k] += r[k] || 0; }
      return o;
    });
    DB = { records, cuts, byRegion, regions, national, extraKeys };
  }

  function status(series) {
    const last = series[series.length - 1];
    if (!last || !last.en_evaluacion) return 'none';
    const prev = series[series.length - 2];
    const t = last.en_evaluacion, atr = last.atrasadas || 0, al = alerta(last);
    if (atr >= 5 || atr / t >= 0.03 || (atr + al) / t >= 0.12) return 'bad';
    if (atr > 0 || al / t >= 0.03 || (last.sin_asignar || 0) / t > 0.2 || (prev && prev.en_evaluacion >= 10 && t / prev.en_evaluacion - 1 > 0.25)) return 'warn';
    return 'ok';
  }
  const STATUS_TXT = { ok: 'Estable', warn: 'Atención', bad: 'Crítico', none: 'Sin cartera' };
  const isEmptyRegion = (reg) => Math.max(...reg.series.map((r) => r.en_evaluacion)) <= 2;

  /* ---------------- tooltip ---------------- */
  const tip = $('#tooltip');
  function showTip(ev, title, rows) {
    tip.innerHTML = `<b>${esc(title)}</b>` + rows.map(([c, k, v]) => `<div class="r"><span>${c ? `<i style="--c:${c}"></i>` : ''}${esc(k)}</span><span>${esc(v)}</span></div>`).join('');
    tip.hidden = false;
    const w = tip.offsetWidth, hh = tip.offsetHeight;
    let x = ev.clientX + 14, y = ev.clientY + 14;
    if (x + w > window.innerWidth - 8) x = ev.clientX - w - 14;
    if (y + hh > window.innerHeight - 8) y = ev.clientY - hh - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  function bindTip(node, fn) {
    node.addEventListener('pointermove', (ev) => { const [t, r] = fn(); showTip(ev, t, r); });
    node.addEventListener('pointerleave', hideTip);
  }

  /* ---------------- gráficos SVG ---------------- */
  function svgBox(container, height) {
    const W = Math.max(260, container.clientWidth || 500);
    const svg = el('svg', { viewBox: `0 0 ${W} ${height}`, width: '100%', height, role: 'img' }, container);
    return { svg, W, H: height };
  }
  function niceMax(v) {
    if (v <= 5) return 5;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }
  function yAxis(svg, x0, x1, y, max, ticks, fmtFn = fmt) {
    if (!ticks) ticks = max % 5 === 0 ? 5 : 4;
    const g = el('g', { class: 'ax' }, svg);
    for (let i = 0; i <= ticks; i++) {
      const v = (max * i) / ticks, yy = y(v);
      el('line', { x1: x0, x2: x1, y1: yy, y2: yy, class: 'gridline' }, g);
      const t = el('text', { x: x0 - 6, y: yy + 4, 'text-anchor': 'end' }, g); t.textContent = fmtFn(v);
    }
  }

  // Columnas apiladas por corte
  function stackedColumns(container, rows, layers, opt = {}) {
    container.innerHTML = '';
    const { svg, W, H } = svgBox(container, opt.height || 165);
    svg.setAttribute('aria-label', opt.aria || 'Gráfico de columnas apiladas');
    const m = { t: 16, r: 8, b: 20, l: 38 };
    const tot = rows.map((r) => layers.reduce((a, L) => a + (r[L.k] || 0), 0));
    const max = niceMax(Math.max(1, ...tot));
    const y = (v) => H - m.b - ((H - m.t - m.b) * v) / max;
    yAxis(svg, m.l, W - m.r, y, max);
    const n = rows.length, band = (W - m.l - m.r) / n, bw = Math.min(54, band * 0.62);
    const ax = el('g', { class: 'ax' }, svg);
    rows.forEach((r, i) => {
      const cx = m.l + band * i + band / 2;
      let acc = 0;
      const g = el('g', { class: 'gy', style: `animation-delay:${i * 60}ms` }, svg);
      for (const L of layers) {
        const v = r[L.k] || 0;
        if (v > 0) el('rect', { x: cx - bw / 2, y: y(acc + v), width: bw, height: Math.max(0.5, y(acc) - y(acc + v)), fill: L.c, rx: 2 }, g);
        acc += v;
      }
      const t = el('text', { x: cx, y: y(acc) - 5, 'text-anchor': 'middle', class: 'vlabel' }, svg); t.textContent = fmt(acc);
      const lt = el('text', { x: cx, y: H - 5, 'text-anchor': 'middle' }, ax); lt.textContent = lab(r.fecha);
      const hit = el('rect', { x: cx - band / 2, y: m.t, width: band, height: H - m.t - m.b, fill: 'transparent' }, svg);
      bindTip(hit, () => [`Corte ${labLong(r.fecha)}`, [...layers.slice().reverse().map((L) => [L.c, L.label, fmt(r[L.k] || 0)]), [null, 'Total', fmt(acc)]]]);
    });
  }

  // Barras 100% horizontales: una por corte
  function stacked100(container, rows, layers, opt = {}) {
    container.innerHTML = '';
    const rowH = opt.rowH || 18;
    const H = rows.length * (rowH + 5) + 4;
    const { svg, W } = svgBox(container, H);
    svg.setAttribute('aria-label', opt.aria || 'Distribución porcentual por corte');
    const l = 50, r0 = 6, w = W - l - r0;
    rows.forEach((r, i) => {
      const yy = 2 + i * (rowH + 5);
      const t = el('text', { x: l - 8, y: yy + rowH / 2 + 4, 'text-anchor': 'end', class: 'ax' }, svg);
      t.textContent = lab(r.fecha); t.setAttribute('fill', 'var(--muted)'); t.setAttribute('font-size', '11.5');
      const total = layers.reduce((a, L) => a + (r[L.k] || 0), 0);
      if (!total) { const e = el('text', { x: l + 4, y: yy + rowH / 2 + 4, fill: 'var(--muted)', 'font-size': 12 }, svg); e.textContent = 'sin solicitudes'; return; }
      let acc = 0;
      const g = el('g', { class: 'gx', style: `animation-delay:${i * 50}ms` }, svg);
      for (const L of layers) {
        const v = r[L.k] || 0; if (!v) continue;
        const x = l + (w * acc) / total, ww = (w * v) / total;
        const rect = el('rect', { x, y: yy, width: Math.max(0.5, ww - 1), height: rowH, fill: L.c, rx: 3 }, g);
        const p = Math.round((100 * v) / total);
        if (ww > 34) { const tt = el('text', { x: x + ww / 2, y: yy + rowH / 2 + 4, 'text-anchor': 'middle', class: 'vlabel light' }, g); tt.textContent = p + '%'; }
        bindTip(rect, () => [`${labLong(r.fecha)}`, [[L.c, L.label, `${fmt(v)} (${p}%)`], [null, 'Cartera', fmt(total)]]]);
        acc += v;
      }
    });
  }

  // Dona
  function donut(container, parts, opt = {}) {
    container.innerHTML = '';
    const size = opt.size || 120;
    const svg = el('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img', 'aria-label': opt.aria || 'Gráfico de dona' }, container);
    const R = size / 2 - 4, cx = size / 2, cy = size / 2, sw = 14;
    const total = parts.reduce((a, p) => a + p.v, 0);
    el('circle', { cx, cy, r: R - sw / 2, fill: 'none', stroke: '#eef1ec', 'stroke-width': sw }, svg);
    let a0 = -Math.PI / 2;
    for (const p of parts) {
      if (!p.v) continue;
      const a1 = a0 + (2 * Math.PI * p.v) / total;
      const rr = R - sw / 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const d = p.v === total
        ? `M ${cx} ${cy - rr} A ${rr} ${rr} 0 1 1 ${cx - 0.01} ${cy - rr}`
        : `M ${cx + rr * Math.cos(a0)} ${cy + rr * Math.sin(a0)} A ${rr} ${rr} 0 ${large} 1 ${cx + rr * Math.cos(a1)} ${cy + rr * Math.sin(a1)}`;
      const path = el('path', { d, fill: 'none', stroke: p.c, 'stroke-width': sw, class: 'arc' }, svg);
      bindTip(path, () => [p.label, [[p.c, 'Solicitudes', `${fmt(p.v)} (${pct(p.v, total)}%)`]]]);
      a0 = a1;
    }
    const t = el('text', { x: cx, y: cy + 2, 'text-anchor': 'middle', 'font-size': 21, 'font-weight': 750, fill: 'var(--ink)' }, svg); t.textContent = fmt(total);
    const t2 = el('text', { x: cx, y: cy + 16, 'text-anchor': 'middle', 'font-size': 9.5, fill: 'var(--muted)' }, svg); t2.textContent = opt.center || 'solicitudes';
  }

  // Barras horizontales por oficina (apiladas por estado de plazo)
  function officeBars(container, offices, regionName) {
    container.innerHTML = '';
    if (!offices.length) { container.innerHTML = '<p class="empty-note">El informe no detalla oficinas para este corte.</p>'; return; }
    const list = offices.slice().sort((a, b) => b.en_evaluacion - a.en_evaluacion).slice(0, 8);
    const rowH = 16, gap = 6;
    const names = list.map((o) => titleCase(o.oficina));
    const H = list.length * (rowH + gap) + 4;
    const { svg, W } = svgBox(container, H);
    svg.setAttribute('aria-label', `Solicitudes en evaluación por oficina en ${regionName}`);
    // ancho de etiquetas
    const probe = el('text', { x: 0, y: -10, 'font-size': 12 }, svg);
    let lw = 0; for (const n of names) { probe.textContent = n; lw = Math.max(lw, probe.getComputedTextLength ? probe.getComputedTextLength() : n.length * 6.5); }
    probe.remove();
    lw = Math.min(Math.max(lw + 10, 90), W * 0.42);
    const max = Math.max(1, ...list.map((o) => o.en_evaluacion));
    const w = W - lw - 40;
    list.forEach((o, i) => {
      const yy = 2 + i * (rowH + gap);
      const t = el('text', { x: lw - 8, y: yy + rowH / 2 + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--ink)' }, svg);
      t.textContent = names[i];
      if (t.getComputedTextLength && t.getComputedTextLength() > lw - 10) {
        let s = names[i]; while (s.length > 4 && t.getComputedTextLength() > lw - 10) { s = s.slice(0, -1); t.textContent = s + '…'; }
      }
      let acc = 0;
      const g = el('g', { class: 'gx', style: `animation-delay:${i * 50}ms` }, svg);
      for (const L of PLAZO) {
        const v = o[L.k] || 0; if (!v) continue;
        el('rect', { x: lw + (w * acc) / max, y: yy, width: Math.max(1, (w * v) / max), height: rowH, fill: L.c, rx: 3 }, g);
        acc += v;
      }
      const vt = el('text', { x: lw + (w * acc) / max + 6, y: yy + rowH / 2 + 4, class: 'vlabel' }, svg); vt.textContent = fmt(acc);
      const hit = el('rect', { x: 0, y: yy - 2, width: W, height: rowH + 4, fill: 'transparent' }, svg);
      bindTip(hit, () => [titleCase(o.oficina), [
        ...PLAZO.slice().reverse().map((L) => [L.c, L.label, fmt(o[L.k] || 0)]),
        [null, '—', ''],
        ...ETAPAS.map((E) => [E.c, E.short, fmt(o[E.k] || 0)]),
        ...(o.analistas != null ? [[null, 'Analistas / abogados', `${o.analistas} / ${o.abogados}`]] : [])
      ]]);
    });
  }

  // Dotación: barras de carga por analista + líneas de analistas y abogados
  function staffChart(container, rows) {
    container.innerHTML = '';
    const { svg, W, H } = svgBox(container, 150);
    svg.setAttribute('aria-label', 'Carga por analista y dotación por corte');
    const m = { t: 16, r: 8, b: 20, l: 34 };
    const vals = rows.flatMap((r) => [carga(r) || 0, r.analistas || 0, r.abogados || 0]);
    const max = niceMax(Math.max(1, ...vals));
    const y = (v) => H - m.b - ((H - m.t - m.b) * v) / max;
    yAxis(svg, m.l, W - m.r, y, max, null, (v) => fmt(v));
    const n = rows.length, band = (W - m.l - m.r) / n, bw = Math.min(40, band * 0.5);
    const ax = el('g', { class: 'ax' }, svg);
    rows.forEach((r, i) => {
      const cx = m.l + band * i + band / 2, c = carga(r);
      if (c != null) {
        const g = el('g', { class: 'gy', style: `animation-delay:${i * 60}ms` }, svg);
        el('rect', { x: cx - bw / 2, y: y(c), width: bw, height: Math.max(0.5, y(0) - y(c)), fill: '#cfe3d5', rx: 3 }, g);
        const t = el('text', { x: cx, y: y(c) - 5, 'text-anchor': 'middle', class: 'vlabel' }, svg); t.textContent = fmt1(c);
      }
      const lt = el('text', { x: cx, y: H - 7, 'text-anchor': 'middle' }, ax); lt.textContent = lab(r.fecha);
    });
    const line = (k, color) => {
      const pts = rows.map((r, i) => [m.l + band * i + band / 2, y(r[k] || 0)]);
      el('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }, svg);
      pts.forEach((p) => el('circle', { cx: p[0], cy: p[1], r: 3.5, fill: color }, svg));
    };
    line('analistas', 'var(--e-tec)');
    line('abogados', 'var(--e-leg)');
    rows.forEach((r, i) => {
      const cx = m.l + band * i + band / 2;
      const hit = el('rect', { x: cx - band / 2, y: m.t, width: band, height: H - m.t - m.b, fill: 'transparent' }, svg);
      bindTip(hit, () => [`Corte ${labLong(r.fecha)}`, [['#cfe3d5', 'Solicitudes por analista', fmt1(carga(r))], ['var(--e-tec)', 'Analistas técnicos', fmt(r.analistas)], ['var(--e-leg)', 'Abogados', fmt(r.abogados)]]]);
    });
  }

  // Sparkline
  function spark(container, values, color) {
    container.innerHTML = '';
    const W = Math.max(80, container.clientWidth || 140), H = 22;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, container);
    const vs = values.map((v) => (v == null ? 0 : v));
    const max = Math.max(1, ...vs), min = 0;
    const x = (i) => (vs.length === 1 ? W / 2 : 3 + ((W - 6) * i) / (vs.length - 1));
    const y = (v) => H - 3 - ((H - 6) * (v - min)) / (max - min || 1);
    const pts = vs.map((v, i) => `${x(i)},${y(v)}`).join(' ');
    el('polygon', { points: `${x(0)},${H} ${pts} ${x(vs.length - 1)},${H}`, fill: color, opacity: 0.12 }, svg);
    el('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }, svg);
    el('circle', { cx: x(vs.length - 1), cy: y(vs[vs.length - 1]), r: 3, fill: color }, svg);
  }

  // Ranking nacional: barras horizontales por región
  function regionRanking(container, regions) {
    container.innerHTML = '';
    const items = regions.map((rg) => {
      const s = rg.series, last = s[s.length - 1], prev = s[s.length - 2];
      return { rg, last, prev, v: last ? last.en_evaluacion : 0, st: isEmptyRegion(rg) ? 'none' : status(s) };
    }).sort((a, b) => b.v - a.v);
    const rowH = 14, gap = 4, lw = 118;
    const H = items.length * (rowH + gap);
    const { svg, W } = svgBox(container, H);
    svg.setAttribute('aria-label', 'Solicitudes en evaluación por región en el último corte');
    const max = Math.max(1, ...items.map((i) => i.v));
    const w = W - lw - 92;
    const col = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', none: 'var(--none)' };
    items.forEach((it, i) => {
      const yy = i * (rowH + gap);
      const g = el('g', { style: 'cursor:pointer' }, svg);
      const t = el('text', { x: lw - 8, y: yy + rowH / 2 + 4, 'text-anchor': 'end', 'font-size': 12.5, fill: 'var(--ink)' }, g); t.textContent = it.rg.region;
      const gb = el('g', { class: 'gx', style: `animation-delay:${i * 35}ms` }, g);
      el('rect', { x: lw, y: yy, width: Math.max(2, (w * it.v) / max), height: rowH, rx: 4, fill: col[it.st], opacity: 0.9 }, gb);
      const vt = el('text', { x: lw + (w * it.v) / max + 6, y: yy + rowH / 2 + 4, class: 'vlabel' }, g); vt.textContent = fmt(it.v);
      if (it.prev) {
        const d = it.v - it.prev.en_evaluacion;
        const dt = el('text', { x: W - 4, y: yy + rowH / 2 + 4, 'text-anchor': 'end', 'font-size': 12, 'font-weight': 650, fill: d > 0 ? 'var(--bad)' : d < 0 ? 'var(--ok)' : 'var(--muted)' }, g);
        dt.textContent = (d > 0 ? '▲ +' : d < 0 ? '▼ −' : '= ') + (d ? fmt(Math.abs(d)) : '');
      }
      const hit = el('rect', { x: 0, y: yy - 2, width: W, height: rowH + 4, fill: 'transparent' }, g);
      bindTip(hit, () => [it.rg.region, [[col[it.st], 'Estado', STATUS_TXT[it.st]], [null, 'En evaluación', fmt(it.v)], [null, 'Corte anterior', it.prev ? fmt(it.prev.en_evaluacion) : '—'], [null, 'Atrasadas', fmt(it.last.atrasadas)], [null, 'Sin analista', fmt(it.last.sin_asignar)]]]);
      hit.addEventListener('click', () => goToRegion(it.rg.region));
    });
  }

  // Tabla de calor región × corte
  function heatTable(container, regions, cuts) {
    const show = cuts.slice(-8);
    const tbl = h('table', 'heat');
    const thead = h('thead'); const tr0 = h('tr');
    tr0.appendChild(h('th', null, 'Región'));
    for (const f of show) tr0.appendChild(h('th', null, esc(lab(f))));
    tr0.appendChild(h('th', null, 'Δ último'));
    thead.appendChild(tr0); tbl.appendChild(thead);
    const tb = h('tbody');
    for (const rg of regions) {
      const tr = h('tr');
      const st = isEmptyRegion(rg) ? 'none' : status(rg.series);
      const td0 = h('td', 'reg', `<i class="dot ${st}"></i>${esc(rg.region)}`);
      td0.addEventListener('click', () => goToRegion(rg.region));
      tr.appendChild(td0);
      const byF = Object.fromEntries(rg.series.map((r) => [r.fecha, r]));
      const mx = Math.max(1, ...rg.series.map((r) => r.en_evaluacion));
      for (const f of show) {
        const r = byF[f];
        const v = r ? r.en_evaluacion : null;
        const td = h('td', null, v == null ? '·' : fmt(v));
        if (v != null && v > 0) {
          const a = 0.08 + 0.62 * (v / mx);
          td.style.background = `rgba(47,125,79,${a.toFixed(2)})`;
          if (a > 0.45) td.style.color = '#fff';
        }
        if (r) bindTip(td, () => [`${rg.region} · ${labLong(f)}`, [[null, 'En evaluación', fmt(r.en_evaluacion)], ['var(--s-atr)', 'Atrasadas', fmt(r.atrasadas)], ['var(--s-cri)', 'En alerta', fmt(alerta(r))], ['var(--e-sin)', 'Sin analista', fmt(r.sin_asignar)]]]);
        tr.appendChild(td);
      }
      const s = rg.series, d = s.length > 1 ? s[s.length - 1].en_evaluacion - s[s.length - 2].en_evaluacion : null;
      tr.appendChild(h('td', 'dlt ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat'), d == null ? '—' : (d > 0 ? '+' : d < 0 ? '−' : '±') + fmt(Math.abs(d))));
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    container.innerHTML = '';
    container.appendChild(tbl);
  }

  /* ---------------- síntesis automática ---------------- */
  function changeTxt(a, b, unit = '') {
    if (b == null) return '';
    const d = a - b;
    if (d === 0) return `<b class="flat">se mantuvo</b> en ${fmt(a)}${unit}`;
    const p = b ? Math.round((100 * Math.abs(d)) / b) : null;
    return `<b class="${d > 0 ? 'up' : 'down'}">${d > 0 ? 'subió' : 'bajó'}${p != null && b >= 5 ? ' ' + p + '%' : ''}</b> (${fmt(b)} → ${fmt(a)}${unit})`;
  }

  function synthRegion(rg) {
    const s = rg.series, last = s[s.length - 1], prev = s[s.length - 2], first = s[0];
    const out = [];
    const t = last.en_evaluacion;
    if (!t) {
      out.push(`No registra solicitudes en evaluación en el corte del ${labLong(last.fecha)}.`);
      return out;
    }
    // 1. Tendencia de la cartera
    let s1 = `La cartera en evaluación ${prev ? changeTxt(t, prev.en_evaluacion) + ' respecto del corte anterior' : 'es de ' + fmt(t)}`;
    const mx = Math.max(...s.map((r) => r.en_evaluacion)), mn = Math.min(...s.map((r) => r.en_evaluacion));
    if (s.length >= 3 && t === mx) s1 += ', y es <b>el nivel más alto de la serie</b>';
    else if (s.length >= 3 && t === mn) s1 += ', y es <b>el nivel más bajo de la serie</b>';
    if (s.length >= 3 && first !== prev) s1 += `. Frente al primer corte (${lab(first.fecha)}: ${fmt(first.en_evaluacion)}) está ${t >= first.en_evaluacion ? 'un ' + pct(t - first.en_evaluacion, first.en_evaluacion || 1) + '% arriba' : 'un ' + pct(first.en_evaluacion - t, first.en_evaluacion || 1) + '% abajo'}`;
    out.push(s1 + '.');
    // 2. Plazos
    const atr = last.atrasadas || 0, al = alerta(last);
    if (!atr && !al) out.push('<b class="down">Ninguna solicitud atrasada ni en alerta</b> de plazo legal.');
    else {
      let s2 = `<b class="${atr ? 'up' : ''}">${fmt(atr)} atrasada${atr === 1 ? '' : 's'}</b> y <b>${fmt(al)} en alerta</b> (críticas o por vencer)`;
      if (prev) { const d = atr + al - (prev.atrasadas + alerta(prev)); if (d) s2 += `; ${d > 0 ? Math.abs(d) + ' más' : Math.abs(d) + ' menos'} que en el corte anterior`; }
      out.push(s2 + '.');
    }
    // 3. Cuello de botella
    const et = ETAPAS.map((E) => ({ E, v: last[E.k] || 0 })).sort((a, b) => b.v - a.v)[0];
    if (et && et.v) {
      let s3 = `Principal cuello de botella: el <b>${pct(et.v, t)}%</b> de la cartera ${et.E.frase}`;
      if (et.E.k !== 'sin_asignar' && last.sin_asignar) s3 += `; además, <b>${fmt(last.sin_asignar)}</b> sin analista asignado${prev ? (last.sin_asignar > prev.sin_asignar ? ' (aumentó desde ' + fmt(prev.sin_asignar) + ')' : last.sin_asignar < prev.sin_asignar ? ' (bajó desde ' + fmt(prev.sin_asignar) + ')' : '') : ''}`;
      out.push(s3 + '.');
    }
    // 4. Dotación y carga
    const c = carga(last), cp = prev ? carga(prev) : null;
    if (c != null) out.push(`Carga de <b>${fmt1(c)} solicitudes por analista</b> técnico (${fmt(last.analistas)} analistas, ${fmt(last.abogados)} abogado${last.abogados === 1 ? '' : 's'})${cp != null ? `, frente a ${fmt1(cp)} en el corte anterior` : ''}.`);
    // 5. Oficinas
    const ofs = last.oficinas || [];
    if (ofs.length > 1) {
      const wAtr = ofs.slice().sort((a, b) => b.atrasadas + alerta(b) - (a.atrasadas + alerta(a)))[0];
      const big = ofs.slice().sort((a, b) => b.en_evaluacion - a.en_evaluacion)[0];
      if (wAtr && wAtr.atrasadas + alerta(wAtr) > 0) out.push(`Los casos con plazo comprometido se concentran en <b>${esc(titleCase(wAtr.oficina))}</b> (${fmt(wAtr.atrasadas)} atrasada${wAtr.atrasadas === 1 ? '' : 's'}, ${fmt(alerta(wAtr))} en alerta).`);
      else out.push(`<b>${esc(titleCase(big.oficina))}</b> concentra el ${pct(big.en_evaluacion, t)}% de la cartera regional.`);
    }
    return out;
  }

  function synthNational() {
    const N = DB.national, last = N[N.length - 1], prev = N[N.length - 2];
    const out = [];
    out.push(`En el corte del ${labLong(last.fecha)} hay <b>${fmt(last.en_evaluacion)}</b> solicitudes en evaluación en el país; ${prev ? 'la cartera ' + changeTxt(last.en_evaluacion, prev.en_evaluacion) + ' frente al corte anterior' : ''}.`);
    if (prev) {
      const deltas = DB.regions.map((rg) => {
        const a = rg.series.find((r) => r.fecha === last.fecha), b = rg.series.find((r) => r.fecha === prev.fecha);
        return { rg, d: a && b ? a.en_evaluacion - b.en_evaluacion : 0 };
      });
      const ups = deltas.filter((x) => x.d > 0).sort((a, b) => b.d - a.d).slice(0, 3);
      const downs = deltas.filter((x) => x.d < 0).sort((a, b) => a.d - b.d).slice(0, 2);
      if (ups.length) out.push(`Mayores alzas: ${ups.map((x) => `<b>${esc(x.rg.region)}</b> (+${fmt(x.d)})`).join(', ')}${downs.length ? `. Bajas: ${downs.map((x) => `${esc(x.rg.region)} (−${fmt(-x.d)})`).join(', ')}` : ''}.`);
    }
    out.push(`Plazos: <b class="${last.atrasadas ? 'up' : 'down'}">${fmt(last.atrasadas)} atrasadas</b> y <b>${fmt(alerta(last))} en alerta</b> en todo el país${prev ? ` (antes ${fmt(prev.atrasadas)} y ${fmt(alerta(prev))})` : ''}.`);
    out.push(`<b>${fmt(last.sin_asignar)}</b> solicitudes (${pct(last.sin_asignar, last.en_evaluacion)}%) siguen sin analista técnico asignado${prev ? '; ' + changeTxt(last.sin_asignar, prev.sin_asignar) : ''}.`);
    const crit = DB.regions.filter((rg) => status(rg.series) === 'bad').map((rg) => rg.region);
    const warn = DB.regions.filter((rg) => status(rg.series) === 'warn').map((rg) => rg.region);
    out.push(crit.length ? `Regiones en estado <b class="up">crítico</b>: ${crit.map(esc).join(', ')}.${warn.length ? ` En atención: ${warn.map(esc).join(', ')}.` : ''}` : warn.length ? `Sin regiones en estado crítico. En atención: ${warn.map(esc).join(', ')}.` : 'Todas las regiones con cartera están en estado estable.');
    return out;
  }

  /* ---------------- láminas ---------------- */
  function kpiTile(label, color, series, key, opt = {}) {
    const vals = series.map((r) => (opt.fn ? opt.fn(r) : r[key]));
    const v = vals[vals.length - 1], p = vals.length > 1 ? vals[vals.length - 2] : null;
    const d = p == null || v == null ? null : v - p;
    const div = h('div', 'kpi');
    const better = opt.higherIsBetter ? -1 : 1;
    const cls = d == null || Math.abs(d) < 1e-9 || opt.neutral ? 'flat' : d * better > 0 ? 'up' : 'down';
    const dTxt = d == null ? 'sin corte anterior' : `<b class="${cls}">${d > 0 ? '▲ +' : d < 0 ? '▼ −' : '= '}${d ? (opt.dec ? fmt1(Math.abs(d)) : fmt(Math.abs(d))) : ''}</b> vs corte anterior`;
    div.innerHTML = `<div class="lbl"><i style="--c:${color}"></i>${esc(label)}</div>
      <div class="val">${opt.dec ? fmt1(v) : fmt(v)}${opt.unit ? `<small>${esc(opt.unit)}</small>` : ''}</div>
      <div class="chg">${dTxt}</div><div class="spark"></div>`;
    requestAnimationFrame(() => spark($('.spark', div), vals, color));
    return div;
  }

  function kpiRow(series) {
    const row = h('section', 'kpis');
    row.append(
      kpiTile('En evaluación', 'var(--brand-2)', series, 'en_evaluacion'),
      kpiTile('Atrasadas', 'var(--s-atr)', series, 'atrasadas'),
      kpiTile('En alerta (crít. + por vencer)', 'var(--s-cri)', series, null, { fn: alerta }),
      kpiTile('Sin analista asignado', 'var(--e-sin)', series, 'sin_asignar'),
      kpiTile('Solicitudes por analista', 'var(--e-tec)', series, null, { fn: carga, dec: true })
    );
    return row;
  }

  function card(title, expl, cls) {
    const c = h('div', 'card' + (cls ? ' ' + cls : ''));
    c.innerHTML = `<h4>${esc(title)}</h4>${expl ? `<p class="expl">${expl}</p>` : ''}<div class="chart"></div>`;
    return c;
  }
  const legend = (layers) => `<div class="legend">${layers.map((L) => `<span><i style="--c:${L.c}"></i>${esc(L.label)}</span>`).join('')}</div>`;

  function renderRegion(rg, stage) {
    const s = rg.series, last = s[s.length - 1];
    const st = status(s);
    const slide = h('article', 'slide');
    const idx = DB.regions.indexOf(rg) + 1;
    slide.innerHTML = `<div class="slide-head"><div><div class="kicker">Región ${idx} de ${DB.regions.length} · de norte a sur</div><h2>${esc(rg.region)}</h2></div>
      <div class="meta"><span class="status-pill ${st}">${STATUS_TXT[st]}</span><span>Último corte: ${esc(labLong(last.fecha))} · ${s.length} cortes analizados</span></div></div>`;
    const syn = h('section', 'synth');
    syn.innerHTML = `<h3>Síntesis de la evolución</h3><ul>${synthRegion(rg).map((x) => `<li>${x}</li>`).join('')}</ul>`;
    slide.appendChild(syn);
    slide.appendChild(kpiRow(s));

    const g2 = h('section', 'grid2');
    const c1 = card('Cartera en evaluación y estado de plazo', 'Cada columna es un corte. El color muestra cuánto plazo legal le queda a cada solicitud.');
    c1.insertAdjacentHTML('beforeend', legend(PLAZO));
    const c2 = card('¿En qué etapa está detenida la cartera?', 'Proporción de solicitudes según el paso que falta completar, en cada corte.');
    c2.insertAdjacentHTML('beforeend', legend(ETAPAS.map((E) => ({ c: E.c, label: E.short }))));
    g2.append(c1, c2);
    slide.appendChild(g2);

    const g3 = h('section', 'grid3');
    const c3 = card('Marco legal', 'Último corte: Ley 20.283 (bosque nativo y otras) y DL 701.');
    const c4 = card('Oficinas · último corte', 'Solicitudes en evaluación por oficina, coloreadas por estado de plazo. Pase el mouse para ver etapas.');
    c4.insertAdjacentHTML('beforeend', legend(PLAZO));
    const c5 = card('Dotación y carga de trabajo', 'Barras: solicitudes por analista. Líneas: analistas técnicos y abogados con casos asignados.');
    c5.insertAdjacentHTML('beforeend', legend([{ c: '#cfe3d5', label: 'Solicitudes por analista' }, { c: 'var(--e-tec)', label: 'Analistas' }, { c: 'var(--e-leg)', label: 'Abogados' }]));
    g3.append(c3, c4, c5);
    slide.appendChild(g3);

    stage.replaceChildren(slide);
    // dibujar luego de insertar (para medir anchos)
    stackedColumns($('.chart', c1), s, PLAZO, { aria: `${rg.region}: solicitudes en evaluación por estado de plazo en cada corte` });
    stacked100($('.chart', c2), s.slice(-7), ETAPAS.map((E) => ({ k: E.k, c: E.c, label: E.label })), { aria: `${rg.region}: distribución de la cartera por etapa pendiente` });
    const lc = $('.chart', c3);
    lc.style.display = 'flex'; lc.style.alignItems = 'center'; lc.style.gap = '14px'; lc.style.flexWrap = 'wrap';
    const dn = h('div'); lc.appendChild(dn);
    donut(dn, [{ v: last.ley_20283 || 0, c: 'var(--l-ley)', label: 'Ley 20.283' }, { v: last.dl_701 || 0, c: 'var(--l-dl)', label: 'DL 701' }], { aria: 'Composición por marco legal', center: 'en evaluación' });
    const firstL = s[0];
    const side = h('div', 'muted', `<div><i class="sw" style="--c:var(--l-ley)"></i><b>Ley 20.283:</b> ${fmt(last.ley_20283)} (${pct(last.ley_20283, last.en_evaluacion)}%)</div>
      <div><i class="sw" style="--c:var(--l-dl)"></i><b>DL 701:</b> ${fmt(last.dl_701)} (${pct(last.dl_701, last.en_evaluacion)}%)</div>
      ${s.length > 1 ? `<div style="margin-top:6px">En ${esc(lab(firstL.fecha))}: ${pct(firstL.dl_701, firstL.en_evaluacion)}% DL 701</div>` : ''}
      ${last.otras_no_analizadas ? `<div style="margin-top:6px">+${fmt(last.otras_no_analizadas)} solicitudes fuera del análisis (en recepción, devueltas, etc.)</div>` : ''}`);
    lc.appendChild(side);
    officeBars($('.chart', c4), last.oficinas || [], rg.region);
    staffChart($('.chart', c5), s);
  }

  function renderNational(stage) {
    const N = DB.national, last = N[N.length - 1];
    const slide = h('article', 'slide');
    slide.innerHTML = `<div class="slide-head"><div><div class="kicker">Panorama nacional · ${DB.regions.length} regiones</div><h2>Chile</h2></div>
      <div class="meta"><span>Último corte: ${esc(labLong(last.fecha))} · ${N.length} cortes analizados</span></div></div>`;
    const syn = h('section', 'synth');
    syn.innerHTML = `<h3>Síntesis nacional</h3><ul>${synthNational().map((x) => `<li>${x}</li>`).join('')}</ul>`;
    slide.appendChild(syn);
    slide.appendChild(kpiRow(N));
    const g = h('section', 'nat-grid');
    const c1 = card('Cartera por región · último corte', 'Color según el semáforo regional; a la derecha, el cambio frente al corte anterior. Haga clic para ir a la región.');
    const c2 = card('Evolución región por región', 'Solicitudes en evaluación en cada corte. Más oscuro = más alto dentro de la historia de esa región.');
    g.append(c1, c2);
    slide.appendChild(g);
    const g2 = h('section', 'grid2');
    const c3 = card('Cartera nacional y estado de plazo', 'Suma de todas las regiones en cada corte.');
    c3.insertAdjacentHTML('beforeend', legend(PLAZO));
    const c4 = card('¿En qué etapa está detenida la cartera nacional?', 'Proporción según el paso que falta completar.');
    c4.insertAdjacentHTML('beforeend', legend(ETAPAS.map((E) => ({ c: E.c, label: E.short }))));
    g2.append(c3, c4);
    slide.appendChild(g2);
    stage.replaceChildren(slide);
    regionRanking($('.chart', c1), DB.regions);
    heatTable($('.chart', c2), DB.regions, DB.cuts);
    stackedColumns($('.chart', c3), N, PLAZO, { aria: 'Cartera nacional por estado de plazo en cada corte', height: 140 });
    stacked100($('.chart', c4), N.slice(-7), ETAPAS.map((E) => ({ k: E.k, c: E.c, label: E.label })), { aria: 'Cartera nacional por etapa pendiente', rowH: 15 });
  }

  function renderEmpty(regs, stage) {
    const slide = h('article', 'slide');
    slide.innerHTML = `<div class="slide-head"><div><div class="kicker">Regiones con cartera mínima</div><h2>${regs.map((r) => esc(r.region)).join(' · ')}</h2></div>
      <div class="meta"><span class="status-pill none">Sin cartera relevante</span></div></div>
      <section class="synth"><h3>Síntesis</h3><ul><li>Estas regiones han tenido entre 0 y 2 solicitudes en evaluación en todos los cortes; no requieren seguimiento de plazos por ahora.</li></ul></section>`;
    const row = h('section', 'mini-row');
    for (const rg of regs) {
      const last = rg.series[rg.series.length - 1];
      const c = h('div', 'big-empty', `<div>${esc(rg.region)}</div><div class="n">${fmt(last.en_evaluacion)}</div><div>en evaluación · ${esc(lab(last.fecha))}</div><div class="spk" style="margin-top:10px"></div>
        <div class="muted" style="margin-top:6px">Atrasadas: ${fmt(last.atrasadas)} · Otras fuera del análisis: ${fmt(last.otras_no_analizadas)}</div>`);
      row.appendChild(c);
      requestAnimationFrame(() => spark($('.spk', c), rg.series.map((r) => r.en_evaluacion), 'var(--brand-2)'));
    }
    slide.appendChild(row);
    stage.replaceChildren(slide);
  }

  /* ---------------- análisis por dimensión (marco legal / tipo de solicitud) ---------------- */
  const VIEWS = [
    { id: 'gen', label: 'General' },
    { id: 'ley', label: 'Marco legal' },
    { id: 'tipo', label: 'Tipo de solicitud' }
  ];
  const DIMS = {
    ley: {
      id: 'ley', title: 'Marco legal', lower: 'marco legal', shareLabel: '% DL 701', rgb: '161,120,92',
      layers: [
        { k: 'ley_20283', label: 'Ley 20.283', short: 'Ley 20.283', noun: 'a la Ley 20.283', c: 'var(--l-ley)' },
        { k: 'dl_701', label: 'DL 701', short: 'DL 701', noun: 'al DL 701', c: 'var(--l-dl)' }
      ],
      unassigned: [
        { k: 'sin_analista_ley', of: 'ley_20283', label: 'Ley 20.283', c: 'var(--l-ley)' },
        { k: 'sin_analista_dl', of: 'dl_701', label: 'DL 701', c: 'var(--l-dl)' }
      ]
    },
    tipo: {
      id: 'tipo', title: 'Tipo de solicitud', lower: 'tipo de solicitud', shareLabel: '% avisos', rgb: '224,122,95',
      layers: [
        { k: 'planes', label: 'Planes', short: 'Planes', noun: 'a planes', c: 'var(--t-plan)' },
        { k: 'avisos', label: 'Avisos', short: 'Avisos', noun: 'a avisos', c: 'var(--t-av)' }
      ]
    }
  };
  const dimTot = (r, dim) => dim.layers.reduce((a, L) => a + (r[L.k] || 0), 0);
  const dimShare = (r, dim) => { const t = dimTot(r, dim); return t ? (100 * (r[dim.layers[1].k] || 0)) / t : null; };

  function synthDim(s, dim, nat) {
    const [A, B] = dim.layers;
    const last = s[s.length - 1], prev = s[s.length - 2], first = s[0];
    const out = [];
    const T = dimTot(last, dim);
    if (!T) { out.push(`Sin solicitudes en evaluación clasificadas por ${dim.lower} en el corte del ${labLong(last.fecha)}.`); return out; }
    const a = last[A.k] || 0, b = last[B.k] || 0;
    // 1. Composición y su cambio
    let s1;
    if (!b) s1 = `Toda la cartera en evaluación (${fmt(T)}) corresponde <b>${A.noun}</b>; no hay ${B.short} en evaluación`;
    else if (!a) s1 = `Toda la cartera en evaluación (${fmt(T)}) corresponde <b>${B.noun}</b>`;
    else s1 = `<b>${fmt(a)}</b> solicitudes (${pct(a, T)}%) corresponden ${A.noun} y <b>${fmt(b)}</b> (${pct(b, T)}%) ${B.noun}`;
    const sh = dimShare(last, dim), shp = prev ? dimShare(prev, dim) : null;
    if (shp != null && (a || b) && (prev[B.k] || last[B.k])) {
      const d = sh - shp;
      s1 += Math.abs(d) < 0.5 ? `; la participación de ${B.short} se mantuvo estable` : `; la participación de ${B.short} ${d > 0 ? 'subió' : 'bajó'} <b>${fmt1(Math.abs(d))} puntos</b> frente al corte anterior`;
      const shs = s.map((r) => dimShare(r, dim)).filter((v) => v != null);
      if (shs.length >= 3 && b) {
        if (sh === Math.max(...shs)) s1 += ' y es la más alta de la serie';
        else if (sh === Math.min(...shs)) s1 += ' y es la más baja de la serie';
      }
    }
    out.push(s1 + '.');
    // 2. Variación por componente
    if (prev) {
      const dA = a - (prev[A.k] || 0), dB = b - (prev[B.k] || 0), d = dA + dB;
      let s2 = `Frente al corte anterior, ${A.short} ${changeTxt(a, prev[A.k] || 0)}`;
      if (b || prev[B.k]) s2 += ` y ${B.short} ${changeTxt(b, prev[B.k] || 0)}`;
      if (d && (b || prev[B.k])) {
        const main = Math.abs(dA) >= Math.abs(dB) ? A : B, md = main === A ? dA : dB;
        if (Math.sign(md) === Math.sign(d)) s2 += `. ${main.short} explica la mayor parte ${d > 0 ? 'del aumento' : 'de la baja'} de la cartera (${md > 0 ? '+' : '−'}${fmt(Math.abs(md))} de ${d > 0 ? '+' : '−'}${fmt(Math.abs(d))})`;
      }
      out.push(s2 + '.');
    }
    if (s.length >= 3 && first !== prev) {
      const fa = first[A.k] || 0, fb = first[B.k] || 0;
      out.push(`Desde el primer corte (${lab(first.fecha)}): ${A.short} ${fmt(fa)} → ${fmt(a)}${fb || b ? `, ${B.short} ${fmt(fb)} → ${fmt(b)}` : ''}.`);
    }
    // 3. Sin analista por marco legal
    if (dim.unassigned) {
      const [UA, UB] = dim.unassigned;
      const ua = last[UA.k] || 0, ub = last[UB.k] || 0;
      if (!ua && !ub) out.push('Todas las solicitudes tienen analista técnico asignado, en ambos marcos legales.');
      else {
        const pa = pct(ua, a), pb = pct(ub, b);
        let s3 = `Sin analista asignado: <b>${fmt(ua)}</b> de Ley 20.283${a ? ` (${pa}% de esa cartera)` : ''} y <b>${fmt(ub)}</b> de DL 701${b ? ` (${pb}%)` : ''}`;
        if (a && b && Math.abs(pa - pb) >= 5) s3 += `; la falta de asignación pesa más en <b>${pa > pb ? 'Ley 20.283' : 'DL 701'}</b>`;
        out.push(s3 + '.');
      }
    }
    // 4. Concentración regional (solo nacional)
    if (nat) {
      for (const L of dim.layers) {
        const tot = last[L.k] || 0;
        if (!tot) continue;
        const top = DB.regions.map((rg) => { const r = rg.series.find((x) => x.fecha === last.fecha); return { rg, v: r ? r[L.k] || 0 : 0 }; })
          .filter((x) => x.v > 0).sort((x, y) => y.v - x.v).slice(0, 3);
        const sum = top.reduce((acc, x) => acc + x.v, 0);
        out.push(`${L.short} se concentra en ${top.map((x) => `<b>${esc(x.rg.region)}</b> (${fmt(x.v)})`).join(', ')}: ${pct(sum, tot)}% del total nacional.`);
      }
    }
    return out;
  }

  function dimKpis(series, dim) {
    const [A, B] = dim.layers;
    const row = h('section', 'kpis');
    const tiles = [
      kpiTile(A.label, A.c, series, A.k),
      kpiTile(B.label, B.c, series, B.k),
      kpiTile(`Participación ${B.short}`, B.c, series, null, { fn: (r) => dimShare(r, dim), dec: true, unit: '%', neutral: true })
    ];
    if (dim.unassigned) for (const U of dim.unassigned) tiles.push(kpiTile(`Sin analista · ${U.label}`, 'var(--e-sin)', series, U.k));
    else { tiles.push(kpiTile('Total en evaluación', 'var(--brand-2)', series, null, { fn: (r) => dimTot(r, dim) })); row.classList.add('k4'); }
    row.append(...tiles);
    return row;
  }

  // Barras horizontales por región, apiladas por componente (último corte)
  function regionComposition(container, regions, dim) {
    container.innerHTML = '';
    const [, B] = dim.layers;
    const items = regions.map((rg) => { const last = rg.series[rg.series.length - 1]; return { rg, last, t: dimTot(last, dim) }; })
      .filter((x) => x.t > 0).sort((a, b) => b.t - a.t);
    if (!items.length) { container.innerHTML = '<p class="empty-note">Sin datos en el último corte.</p>'; return; }
    const rowH = 14, gap = 4, lw = 118;
    const H = items.length * (rowH + gap);
    const { svg, W } = svgBox(container, H);
    svg.setAttribute('aria-label', `Solicitudes por ${dim.lower} y región en el último corte`);
    const max = Math.max(1, ...items.map((i) => i.t));
    const w = W - lw - 118;
    items.forEach((it, i) => {
      const yy = i * (rowH + gap);
      const g = el('g', { style: 'cursor:pointer' }, svg);
      const t = el('text', { x: lw - 8, y: yy + rowH / 2 + 4, 'text-anchor': 'end', 'font-size': 12.5, fill: 'var(--ink)' }, g); t.textContent = it.rg.region;
      const gb = el('g', { class: 'gx', style: `animation-delay:${i * 35}ms` }, g);
      let acc = 0;
      for (const L of dim.layers) {
        const v = it.last[L.k] || 0; if (!v) continue;
        el('rect', { x: lw + (w * acc) / max, y: yy, width: Math.max(1, (w * v) / max - 1), height: rowH, rx: 3, fill: L.c }, gb);
        acc += v;
      }
      const vt = el('text', { x: lw + (w * acc) / max + 6, y: yy + rowH / 2 + 4, class: 'vlabel' }, g); vt.textContent = fmt(acc);
      const p = pct(it.last[B.k] || 0, it.t);
      const pt = el('text', { x: W - 4, y: yy + rowH / 2 + 4, 'text-anchor': 'end', 'font-size': 12, 'font-weight': 650, fill: p ? 'var(--ink)' : 'var(--muted)' }, g);
      pt.textContent = `${p}% ${B.short}`;
      const hit = el('rect', { x: 0, y: yy - 2, width: W, height: rowH + 4, fill: 'transparent' }, g);
      bindTip(hit, () => [it.rg.region, [...dim.layers.map((L) => [L.c, L.label, `${fmt(it.last[L.k] || 0)} (${pct(it.last[L.k] || 0, it.t)}%)`]), [null, 'Total', fmt(it.t)]]]);
      hit.addEventListener('click', () => goToRegion(it.rg.region));
    });
  }

  // Tabla de calor: participación del segundo componente, región × corte
  function heatShare(container, regions, cuts, dim) {
    const show = cuts.slice(-8);
    const [A, B] = dim.layers;
    const tbl = h('table', 'heat');
    const thead = h('thead'); const tr0 = h('tr');
    tr0.appendChild(h('th', null, 'Región'));
    for (const f of show) tr0.appendChild(h('th', null, esc(lab(f))));
    tr0.appendChild(h('th', null, 'Δ pts'));
    thead.appendChild(tr0); tbl.appendChild(thead);
    const tb = h('tbody');
    for (const rg of regions) {
      if (isEmptyRegion(rg)) continue;
      const tr = h('tr');
      const td0 = h('td', 'reg', esc(rg.region));
      td0.addEventListener('click', () => goToRegion(rg.region));
      tr.appendChild(td0);
      const byF = Object.fromEntries(rg.series.map((r) => [r.fecha, r]));
      for (const f of show) {
        const r = byF[f];
        const v = r ? dimShare(r, dim) : null;
        const td = h('td', null, v == null ? '·' : Math.round(v) + '%');
        if (v != null && v > 0) {
          const al = 0.08 + 0.72 * (v / 100);
          td.style.background = `rgba(${dim.rgb},${al.toFixed(2)})`;
          if (al > 0.45) td.style.color = '#fff';
        }
        if (r) bindTip(td, () => [`${rg.region} · ${labLong(f)}`, [[A.c, A.label, fmt(r[A.k] || 0)], [B.c, B.label, fmt(r[B.k] || 0)], [null, `Participación ${B.short}`, v == null ? '—' : fmt1(v) + '%']]]);
        tr.appendChild(td);
      }
      const s = rg.series;
      const a1 = s.length ? dimShare(s[s.length - 1], dim) : null, a0 = s.length > 1 ? dimShare(s[s.length - 2], dim) : null;
      const d = a1 != null && a0 != null ? Math.round(a1 - a0) : null;
      tr.appendChild(h('td', 'dlt flat', d == null ? '—' : (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d)));
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    container.innerHTML = '';
    container.appendChild(tbl);
  }

  // Tabla de datos por corte
  function dimTable(container, rows, dim) {
    const [A, B] = dim.layers;
    const show = rows.slice(-8);
    const tbl = h('table', 'dtable');
    tbl.innerHTML = `<thead><tr><th>Corte</th><th><i class="sw" style="--c:${A.c}"></i>${esc(A.short)}</th><th><i class="sw" style="--c:${B.c}"></i>${esc(B.short)}</th><th>Total</th><th>${esc(dim.shareLabel)}</th>${dim.unassigned ? '<th>Sin analista</th>' : ''}</tr></thead>`;
    const tb = h('tbody');
    show.forEach((r, i) => {
      const sh = dimShare(r, dim);
      const prev = i > 0 ? show[i - 1] : null;
      const d = prev ? dimTot(r, dim) - dimTot(prev, dim) : null;
      const ua = dim.unassigned ? dim.unassigned.reduce((acc, U) => acc + (r[U.k] || 0), 0) : null;
      tb.appendChild(h('tr', null, `<td>${esc(lab(r.fecha))}</td><td>${fmt(r[A.k] || 0)}</td><td>${fmt(r[B.k] || 0)}</td>
        <td><b>${fmt(dimTot(r, dim))}</b>${d ? ` <small class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}</small>` : ''}</td>
        <td>${sh == null ? '—' : fmt1(sh) + '%'}</td>${ua != null ? `<td>${fmt(ua)}</td>` : ''}`));
    });
    tbl.appendChild(tb);
    container.innerHTML = '';
    container.appendChild(tbl);
  }

  function dimDonut(container, s, dim) {
    const last = s[s.length - 1], first = s[0], T = dimTot(last, dim);
    container.style.display = 'flex'; container.style.alignItems = 'center'; container.style.gap = '14px'; container.style.flexWrap = 'wrap';
    const dn = h('div'); container.appendChild(dn);
    donut(dn, dim.layers.map((L) => ({ v: last[L.k] || 0, c: L.c, label: L.label })), { aria: `Composición por ${dim.lower}`, center: 'en evaluación' });
    const B = dim.layers[1];
    container.appendChild(h('div', 'muted', dim.layers.map((L) => `<div><i class="sw" style="--c:${L.c}"></i><b>${esc(L.label)}:</b> ${fmt(last[L.k] || 0)} (${pct(last[L.k] || 0, T)}%)</div>`).join('')
      + (s.length > 1 && dimTot(first, dim) ? `<div style="margin-top:6px">En ${esc(lab(first.fecha))}: ${pct(first[B.k] || 0, dimTot(first, dim))}% ${esc(B.short)}</div>` : '')));
  }

  function renderDimRegion(rg, dim, stage) {
    const s = rg.series, last = s[s.length - 1];
    const st = status(s);
    const slide = h('article', 'slide');
    const idx = DB.regions.indexOf(rg) + 1;
    slide.innerHTML = `<div class="slide-head"><div><div class="kicker">${esc(dim.title)} · Región ${idx} de ${DB.regions.length}</div><h2>${esc(rg.region)}</h2></div>
      <div class="meta"><span class="status-pill ${st}">${STATUS_TXT[st]}</span><span>Último corte: ${esc(labLong(last.fecha))} · ${s.length} cortes analizados</span></div></div>`;
    const syn = h('section', 'synth');
    syn.innerHTML = `<h3>Síntesis por ${esc(dim.lower)}</h3><ul>${synthDim(s, dim, false).map((x) => `<li>${x}</li>`).join('')}</ul>`;
    slide.appendChild(syn);
    slide.appendChild(dimKpis(s, dim));

    const g2 = h('section', 'grid2');
    const c1 = card(`Cartera por ${dim.lower} en cada corte`, 'Cada columna es un corte; el color separa los componentes.');
    c1.insertAdjacentHTML('beforeend', legend(dim.layers));
    const c2 = card(`Participación de cada ${dim.lower === 'marco legal' ? 'marco legal' : 'tipo'}`, 'Proporción de la cartera en cada corte.');
    c2.insertAdjacentHTML('beforeend', legend(dim.layers));
    g2.append(c1, c2);
    slide.appendChild(g2);

    const g3 = h('section', dim.unassigned ? 'grid3 dim' : 'grid2 dim');
    const c3 = card('Composición · último corte', null);
    let c4 = null;
    if (dim.unassigned) {
      c4 = card('Sin analista asignado por marco legal', 'Solicitudes que aún no tienen analista técnico, en cada corte.');
      c4.insertAdjacentHTML('beforeend', legend(dim.unassigned));
    }
    const c5 = card('Detalle por corte', 'Últimos cortes; el número pequeño es el cambio del total frente al corte anterior.');
    g3.append(...[c3, c4, c5].filter(Boolean));
    slide.appendChild(g3);

    stage.replaceChildren(slide);
    stackedColumns($('.chart', c1), s, dim.layers, { aria: `${rg.region}: solicitudes por ${dim.lower} en cada corte` });
    stacked100($('.chart', c2), s.slice(-7), dim.layers, { aria: `${rg.region}: participación por ${dim.lower}` });
    dimDonut($('.chart', c3), s, dim);
    if (c4) stackedColumns($('.chart', c4), s, dim.unassigned, { aria: `${rg.region}: sin analista por marco legal`, height: 150 });
    dimTable($('.chart', c5), s, dim);
  }

  function renderDimNational(dim, stage) {
    const N = DB.national, last = N[N.length - 1];
    const slide = h('article', 'slide');
    slide.innerHTML = `<div class="slide-head"><div><div class="kicker">${esc(dim.title)} · Panorama nacional · ${DB.regions.length} regiones</div><h2>Chile</h2></div>
      <div class="meta"><span>Último corte: ${esc(labLong(last.fecha))} · ${N.length} cortes analizados</span></div></div>`;
    const syn = h('section', 'synth');
    syn.innerHTML = `<h3>Síntesis nacional por ${esc(dim.lower)}</h3><ul>${synthDim(N, dim, true).map((x) => `<li>${x}</li>`).join('')}</ul>`;
    slide.appendChild(syn);
    slide.appendChild(dimKpis(N, dim));
    const g = h('section', 'nat-grid');
    const c1 = card(`Cartera por región y ${dim.lower} · último corte`, `A la derecha, la participación de ${esc(dim.layers[1].short)}. Haga clic para ir a la región.`);
    c1.insertAdjacentHTML('beforeend', legend(dim.layers));
    const c2 = card(`Participación de ${dim.layers[1].short} región por región`, 'Porcentaje de la cartera de cada región en cada corte. Más intenso = mayor participación.');
    g.append(c1, c2);
    slide.appendChild(g);
    const g2 = h('section', 'grid2');
    const c3 = card(`Cartera nacional por ${dim.lower}`, 'Suma de todas las regiones en cada corte.');
    c3.insertAdjacentHTML('beforeend', legend(dim.layers));
    const c4 = dim.unassigned
      ? card('Sin analista asignado por marco legal', 'Suma nacional en cada corte.')
      : card('Participación nacional por tipo', 'Proporción de la cartera nacional en cada corte.');
    c4.insertAdjacentHTML('beforeend', legend(dim.unassigned || dim.layers));
    g2.append(c3, c4);
    slide.appendChild(g2);
    stage.replaceChildren(slide);
    regionComposition($('.chart', c1), DB.regions, dim);
    heatShare($('.chart', c2), DB.regions, DB.cuts, dim);
    stackedColumns($('.chart', c3), N, dim.layers, { aria: `Cartera nacional por ${dim.lower}`, height: 140 });
    if (dim.unassigned) stackedColumns($('.chart', c4), N, dim.unassigned, { aria: 'Sin analista por marco legal, nacional', height: 140 });
    else stacked100($('.chart', c4), N.slice(-7), dim.layers, { aria: 'Participación nacional por tipo de solicitud', rowH: 15 });
  }

  /* ---------------- carrusel ---------------- */
  let slides = [], cur = 0, paused = false, hoverPause = false, elapsed = 0, lastTs = null;

  function buildSlides() {
    slides = [{ type: 'nat', key: 'Chile' }];
    const empties = opts.skipEmpty ? DB.regions.filter(isEmptyRegion) : [];
    let emptyAdded = false;
    for (const rg of DB.regions) {
      if (empties.includes(rg)) {
        if (!emptyAdded) { slides.push({ type: 'empty', regs: empties, key: '__empty' }); emptyAdded = true; }
        continue;
      }
      slides.push({ type: 'reg', rg, key: rg.region });
    }
  }

  function renderRail() {
    const ol = $('#regionRail');
    ol.innerHTML = '';
    const mk = (label, n, segCls, slideIdx, extraCls) => {
      const li = h('li', extraCls || '');
      const b = h('button', null, `<span class="seg ${segCls}"></span><span>${esc(label)}</span><span class="n">${n}</span>`);
      b.addEventListener('click', () => go(slideIdx, true));
      li.appendChild(b); li.dataset.slide = slideIdx;
      ol.appendChild(li);
    };
    mk('Panorama nacional', fmt(DB.national[DB.national.length - 1].en_evaluacion), 'nat', 0, 'nat');
    for (const rg of DB.regions) {
      const i = slides.findIndex((s) => s.key === rg.region || (s.type === 'empty' && s.regs.includes(rg)));
      const last = rg.series[rg.series.length - 1];
      mk(rg.region, fmt(last.en_evaluacion), isEmptyRegion(rg) ? 'none' : status(rg.series), i);
    }
  }

  function highlightRail() {
    for (const li of document.querySelectorAll('#regionRail li')) li.classList.toggle('active', +li.dataset.slide === cur);
  }

  function render() {
    const stage = $('#stage');
    hideTip();
    const s = slides[cur];
    const dim = DIMS[opts.view];
    if (s.type === 'nat') dim ? renderDimNational(dim, stage) : renderNational(stage);
    else if (s.type === 'empty') renderEmpty(s.regs, stage);
    else dim ? renderDimRegion(s.rg, dim, stage) : renderRegion(s.rg, stage);
    highlightRail();
    highlightTabs();
    const hash = '#' + (dim ? opts.view + '/' : '') + encodeURIComponent(s.key);
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function renderTabs() {
    const nav = $('#viewTabs');
    nav.innerHTML = '';
    for (const v of VIEWS) {
      const b = h('button', null, esc(v.label));
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.dataset.view = v.id;
      b.addEventListener('click', () => setView(v.id));
      nav.appendChild(b);
    }
  }
  function highlightTabs() {
    for (const b of document.querySelectorAll('#viewTabs button')) b.setAttribute('aria-selected', b.dataset.view === opts.view ? 'true' : 'false');
  }
  function setView(v) {
    if (!VIEWS.some((x) => x.id === v) || v === opts.view) return;
    opts.view = v; saveOpts();
    elapsed = 0;
    render();
  }

  function go(i, manual) {
    cur = (i + slides.length) % slides.length;
    elapsed = 0;
    render();
    window.scrollTo({ top: 0, behavior: manual ? 'smooth' : 'auto' });
  }
  function goToRegion(name) {
    const i = slides.findIndex((s) => s.key === name || (s.type === 'empty' && s.regs.some((r) => r.region === name)));
    if (i >= 0) go(i, true);
  }

  function tick(ts) {
    if (lastTs == null) lastTs = ts;
    const dt = ts - lastTs; lastTs = ts;
    const modalOpen = !!document.querySelector('.modal:not([hidden])');
    if (!paused && !hoverPause && !modalOpen && !document.hidden) {
      elapsed += dt;
      if (elapsed >= opts.speed * 1000) go(cur + 1);
    }
    $('#progressBar').style.width = Math.min(100, (100 * elapsed) / (opts.speed * 1000)) + '%';
    requestAnimationFrame(tick);
  }

  function setPaused(p) {
    paused = p;
    const b = $('#btnPlay');
    b.classList.toggle('paused', p);
    b.setAttribute('aria-label', p ? 'Reanudar' : 'Pausar');
  }

  /* ---------------- importación de informes ---------------- */
  let pdfjsPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsPromise) {
      pdfjsPromise = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = PDFJS;
        s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; res(window.pdfjsLib); };
        s.onerror = () => { pdfjsPromise = null; rej(new Error('No se pudo cargar el lector de PDF (requiere conexión a internet).')); };
        document.head.appendChild(s);
      });
    }
    return pdfjsPromise;
  }

  function logLine(msg, cls) { const d = h('div', cls, msg); $('#importLog').appendChild(d); }

  async function importFiles(files) {
    const list = [...files];
    if (!list.length) return;
    $('#importLog').innerHTML = '';
    const added = [];
    let pdfjs = null;
    for (const f of list) {
      try {
        if (/\.json$/i.test(f.name)) { await importJson(f); continue; }
        if (/Nacional/i.test(f.name)) { logLine(`↷ ${esc(f.name)}: es un informe nacional; el monitor usa los regionales (la suma nacional se calcula sola).`, 'muted'); continue; }
        if (!pdfjs) { logLine('Cargando lector de PDF…', 'muted'); pdfjs = await loadPdfJs(); }
        const buf = await f.arrayBuffer();
        const r = await window.SAFFParser.parse(buf, f.name, pdfjs);
        added.push(r);
        logLine(`✓ ${esc(r.region)} · ${esc(labLong(r.fecha))}: ${fmt(r.en_evaluacion)} en evaluación, ${fmt(r.atrasadas)} atrasadas, ${r.oficinas.length} oficinas`, 'ok');
      } catch (e) {
        logLine(`✗ ${esc(f.name)}: ${esc(e.message || e)}`, 'err');
      }
    }
    if (added.length) {
      const extra = loadExtra();
      const map = new Map(extra.map((r) => [r.region + '|' + r.fecha, r]));
      for (const r of added) map.set(r.region + '|' + r.fecha, r);
      if (!saveExtra([...map.values()])) logLine('No se pudo guardar en este navegador (almacenamiento bloqueado); los datos se verán solo hasta cerrar la página.', 'err');
      refreshAll();
      toast(`${added.length} informe${added.length === 1 ? '' : 's'} incorporado${added.length === 1 ? '' : 's'} a la serie`);
    }
  }

  async function importJson(f) {
    const data = JSON.parse(await f.text());
    const recs = Array.isArray(data) ? data : data.registros;
    if (!Array.isArray(recs) || !recs.every((r) => r.region && r.fecha && typeof r.en_evaluacion === 'number')) throw new Error('El archivo JSON no tiene el formato del monitor.');
    const extra = loadExtra();
    const map = new Map(extra.map((r) => [r.region + '|' + r.fecha, r]));
    const baseKeys = new Set((window.SAFF_BASE || []).map((r) => r.region + '|' + r.fecha));
    let n = 0;
    for (const r of recs) { if (!baseKeys.has(r.region + '|' + r.fecha) || DB.extraKeys.has(r.region + '|' + r.fecha)) { map.set(r.region + '|' + r.fecha, r); n++; } }
    saveExtra([...map.values()]);
    logLine(`✓ ${esc(f.name)}: ${n} registros nuevos o actualizados`, 'ok');
    refreshAll();
  }

  function exportJson() {
    const data = { formato: 'monitor-saff-v1', generado: new Date().toISOString(), registros: DB.records };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `monitor-saff-datos-${DB.cuts[DB.cuts.length - 1]}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function renderCuts() {
    const box = $('#cutsTable');
    box.innerHTML = '';
    for (const f of DB.cuts.slice().reverse()) {
      const recs = DB.records.filter((r) => r.fecha === f);
      const isAdded = recs.some((r) => DB.extraKeys.has(r.region + '|' + r.fecha));
      box.appendChild(h('div', isAdded ? 'added' : '', `<b>${esc(labLong(f))}</b>${recs.length} de 16 regiones${isAdded ? ' · agregado' : ''}`));
    }
  }

  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3800);
  }

  function refreshAll(keepKey) {
    const key = keepKey || (slides[cur] && slides[cur].key);
    buildDB();
    buildSlides();
    renderRail();
    renderCuts();
    const last = DB.cuts[DB.cuts.length - 1];
    $('#cutInfo').textContent = `${DB.cuts.length} cortes · último ${labLong(last)}`;
    const i = slides.findIndex((s) => s.key === key);
    cur = i >= 0 ? i : 0;
    elapsed = 0;
    render();
  }

  /* ---------------- eventos ---------------- */
  function openModal(id) { $(id).hidden = false; }
  function closeModals() { for (const m of document.querySelectorAll('.modal')) m.hidden = true; }

  function wire() {
    $('#btnPrev').addEventListener('click', () => go(cur - 1, true));
    $('#btnNext').addEventListener('click', () => go(cur + 1, true));
    $('#btnPlay').addEventListener('click', () => setPaused(!paused));
    const sp = $('#speed');
    sp.value = String(opts.speed);
    sp.addEventListener('change', () => { opts.speed = +sp.value; saveOpts(); });
    $('#btnFull').addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      else document.exitFullscreen && document.exitFullscreen();
    });
    $('#btnData').addEventListener('click', () => { renderCuts(); $('#importLog').innerHTML = ''; openModal('#dataModal'); });
    $('#btnHelp').addEventListener('click', () => openModal('#helpModal'));
    for (const m of document.querySelectorAll('.modal')) {
      m.addEventListener('click', (e) => { if (e.target === m || e.target.hasAttribute('data-close')) closeModals(); });
    }
    const stage = $('#stage');
    stage.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hoverPause = true; });
    stage.addEventListener('pointerleave', () => { hoverPause = false; });

    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, select, textarea')) return;
      if (e.key === 'Escape') { closeModals(); return; }
      if (document.querySelector('.modal:not([hidden])')) return;
      if (e.key === 'ArrowRight') go(cur + 1, true);
      else if (e.key === 'ArrowLeft') go(cur - 1, true);
      else if (e.key === ' ') { e.preventDefault(); setPaused(!paused); }
      else if (e.key === 'f' || e.key === 'F') $('#btnFull').click();
      else if (/^[1-9]$/.test(e.key) && VIEWS[+e.key - 1]) setView(VIEWS[+e.key - 1].id);
    });

    const fi = $('#fileInput');
    fi.addEventListener('change', () => { importFiles(fi.files); fi.value = ''; });
    const dz = $('#dropZone');
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', (e) => importFiles(e.dataTransfer.files));
    // Soltar archivos en cualquier parte de la página abre el panel
    window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); if ($('#dataModal').hidden) { renderCuts(); openModal('#dataModal'); } } });
    window.addEventListener('drop', (e) => { if (!e.target.closest('#dropZone')) e.preventDefault(); });

    $('#btnExport').addEventListener('click', exportJson);
    const ji = $('#jsonInput');
    ji.addEventListener('change', async () => { $('#importLog').innerHTML = ''; try { await importJson(ji.files[0]); } catch (e) { logLine('✗ ' + esc(e.message), 'err'); } ji.value = ''; });
    $('#btnReset').addEventListener('click', () => {
      const n = loadExtra().length;
      if (!n) { toast('No hay informes agregados que quitar.'); return; }
      saveExtra([]);
      refreshAll();
      $('#importLog').innerHTML = '';
      logLine(`Se quitaron ${n} informes agregados; quedan los datos base.`, 'muted');
    });
    const sk = $('#optSkipEmpty');
    sk.checked = !!opts.skipEmpty;
    sk.addEventListener('change', () => { opts.skipEmpty = sk.checked; saveOpts(); refreshAll(); });

    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 200); });
  }

  /* ---------------- inicio ---------------- */
  buildDB();
  buildSlides();
  wire();
  renderTabs();
  renderRail();
  $('#cutInfo').textContent = `${DB.cuts.length} cortes · último ${labLong(DB.cuts[DB.cuts.length - 1])}`;
  let hashKey = location.hash.slice(1);
  const hv = hashKey.match(/^(ley|tipo)\/(.*)$/);
  if (hv) { opts.view = hv[1]; hashKey = hv[2]; } else if (hashKey) opts.view = 'gen';
  if (!VIEWS.some((x) => x.id === opts.view)) opts.view = 'gen';
  hashKey = decodeURIComponent(hashKey);
  const hi = slides.findIndex((s) => s.key === hashKey);
  cur = hi >= 0 ? hi : 0;
  render();
  setPaused(false);
  requestAnimationFrame(tick);
})();
