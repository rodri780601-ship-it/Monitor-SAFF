/* Parser de "Informe Regional" SAFF (PDF) usando pdf.js.
   Expone window.SAFFParser.parse(arrayBuffer, fileName, pdfjsLib) -> registro regional. */
(function (root) {
  'use strict';

  const MESES = { enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06', julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10', noviembre: '11', diciembre: '12' };

  // Nombre canónico de región (clave normalizada -> [nombre corto, orden norte-sur])
  const REGIONES = [
    ['ARICA', 'Arica y Parinacota', 1], ['TARAPACA', 'Tarapacá', 2], ['ANTOFAGASTA', 'Antofagasta', 3],
    ['ATACAMA', 'Atacama', 4], ['COQUIMBO', 'Coquimbo', 5], ['VALPARAISO', 'Valparaíso', 6],
    ['METROPOLITANA', 'Metropolitana', 7], ['HIGGINS', "O'Higgins", 8], ['MAULE', 'Maule', 9],
    ['NUBLE', 'Ñuble', 10], ['BIO', 'Biobío', 11], ['ARAUCANIA', 'Araucanía', 12],
    ['RIOS', 'Los Ríos', 13], ['LAGOS', 'Los Lagos', 14], ['AISEN', 'Aysén', 15], ['AYSEN', 'Aysén', 15],
    ['MAGALLANES', 'Magallanes', 16]
  ];

  function norm(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  }

  function regionFrom(text) {
    const n = norm(text);
    for (const [k, name, ord] of REGIONES) if (n.includes(k)) return { region: name, orden: ord };
    return null;
  }

  async function pageLines(doc, p) {
    const pg = await doc.getPage(p);
    const tc = await pg.getTextContent();
    const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], h: i.height || Math.abs(i.transform[3]) }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      let L = lines.find((l) => Math.abs(l.y - it.y) < 2.5);
      if (!L) { L = { y: it.y, its: [], page: p }; lines.push(L); }
      L.its.push(it);
    }
    lines.sort((a, b) => b.y - a.y);
    for (const L of lines) { L.its.sort((a, b) => a.x - b.x); L.toks = L.its.map((i) => i.s); L.text = L.toks.join(' '); }
    return { lines, items };
  }

  const isHeaderLine = (t) => /^CONAF\b/.test(t) || /^Informe Regional\b/.test(t) || /Pág\.?$/.test(t);

  // Interpreta una fila de la tabla "Estado por oficina"
  function parseOfficeNumbers(str) {
    // str: "19 7% 1 (5%) — — 18 (95%) 1 (5%) 9 (47%) — 8 (42%) 1 (5%)"
    const s = str.replace(/\(\s*(\d+)\s*%\s*\)/g, '($1%)').replace(/\s+/g, ' ').trim();
    const m = s.match(/^(\d+)\s+(?:(\d+)\s*%\s+)?(.*)$/);
    if (!m) return null;
    const rest = m[3];
    const cells = [];
    const re = /(—|-|\d+\s*\(\d+%\))/g;
    let mm;
    while ((mm = re.exec(rest))) cells.push(mm[1] === '—' || mm[1] === '-' ? 0 : parseInt(mm[1], 10));
    if (cells.length !== 9) return null;
    return { en_eval: parseInt(m[1], 10), cells };
  }

  async function parse(buf, fileName, pdfjsLib) {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) pages.push(await pageLines(doc, p));
    const all = pages.flatMap((pg) => pg.lines);
    const fullText = all.map((l) => l.text).join('\n');
    const p1 = pages[0];
    const p1text = p1.lines.map((l) => l.text).join('\n');

    if (!/Informe\s+de\s+Gesti[oó]n\s+Regional/i.test(fullText) && !/Regional de/i.test(p1text)) {
      throw new Error('El archivo no parece un Informe Regional SAFF.');
    }

    // Región y fecha: desde el nombre del archivo, con respaldo en el contenido
    let reg = null, fecha = null;
    const fm = String(fileName || '').match(/(\d{4}-\d{2}-\d{2})/);
    if (fm) fecha = fm[1];
    const fn = String(fileName || '').split(/—|#U2014/);
    if (fn.length >= 2) reg = regionFrom(fn[1]);
    if (!reg) {
      const foot = all.find((l) => /·\s*\d{1,2} de \w+ de \d{4}/.test(l.text) && !/^CONAF$/.test(l.text));
      const hdrIdx = p1.lines.findIndex((l) => /R\s*E\s*G\s*I\s*Ó\s*N/.test(l.text));
      if (hdrIdx >= 0) reg = regionFrom(p1.lines[hdrIdx].text.replace(/R\s*E\s*G\s*I\s*Ó\s*N/, '') + ' ' + (p1.lines[hdrIdx + 1] || {}).text);
      if (!reg && foot) reg = regionFrom(foot.text);
    }
    if (!fecha) {
      const g = fullText.match(/Generado el (\d{1,2}) de (\w+) de (\d{4})/i);
      if (g && MESES[g[2].toLowerCase()]) fecha = `${g[3]}-${MESES[g[2].toLowerCase()]}-${g[1].padStart(2, '0')}`;
    }
    if (!reg) throw new Error('No se pudo identificar la región del informe.');
    if (!fecha) throw new Error('No se pudo identificar la fecha del informe (use el nombre original del archivo, con la fecha AAAA-MM-DD).');

    const r = { region: reg.region, orden: reg.orden, fecha };

    // Total en evaluación: el número de mayor tamaño en la portada
    const nums = p1.items.filter((i) => /^\d{1,3}(\.\d{3})*$/.test(i.s));
    nums.sort((a, b) => b.h - a.h);
    r.en_evaluacion = nums.length ? parseInt(nums[0].s.replace(/\./g, ''), 10) : 0;

    let m = p1text.match(/Otras solicitudes:\s*([\d.]+)/);
    r.otras_no_analizadas = m ? parseInt(m[1].replace(/\./g, ''), 10) : 0;
    m = p1text.match(/Ley 20\.283\s+([\d.]+)\s+\d+%\s+DL 701\s+([\d.]+)/);
    r.ley_20283 = m ? parseInt(m[1].replace(/\./g, ''), 10) : 0;
    r.dl_701 = m ? parseInt(m[2].replace(/\./g, ''), 10) : 0;
    // Planes vs avisos
    const tipoLine = p1.lines.find((l) => /^Planes/.test(l.text));
    m = tipoLine && tipoLine.text.match(/(\d+)\s+\d+%\s+Aviso.*?\s(\d+)\s+\d+%/);
    if (!m && tipoLine) {
      const ns = tipoLine.toks.filter((t) => /^\d+$/.test(t));
      if (ns.length >= 2) m = [null, ns[0], ns[1]];
    }
    r.planes = m ? parseInt(m[1], 10) : null;
    r.avisos = m ? parseInt(m[2], 10) : null;
    // Sin analista asignado por ley
    const iL = p1.lines.findIndex((l) => /^LEY 20\.283\s+DL 701$/.test(l.text));
    r.sin_analista_ley = 0; r.sin_analista_dl = 0;
    if (iL >= 0 && p1.lines[iL + 1]) {
      const ns = p1.lines[iL + 1].toks.filter((t) => /^\d+$/.test(t));
      if (ns.length >= 2) { r.sin_analista_ley = +ns[0]; r.sin_analista_dl = +ns[1]; }
    }

    m = fullText.match(/(\d+) analistas? · (\d+) oficinas?/);
    r.analistas = m ? +m[1] : 0;
    m = fullText.match(/(\d+) abogados? · (\d+) oficinas?/);
    r.abogados = m ? +m[1] : 0;

    // Tabla "Estado por oficina"
    const i0 = all.findIndex((l) => /^ESTADO POR OFICINA/.test(l.text));
    const i1 = all.findIndex((l, i) => i > i0 && /G\s*L\s*O\s*S\s*A\s*R\s*I\s*O\s+D\s*E\s+C/.test(l.text));
    const sec = i0 >= 0 ? all.slice(i0 + 1, i1 > 0 ? i1 : undefined).filter((l) => !isHeaderLine(l.text)) : [];
    const oficinas = [];
    const isNameTok = (t) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(t) && !/^\(?\d+%\)?$/.test(t);
    const headerish = (t) => /EVAL\.|ATRASA|CRÍTICA|VENCER|ASIG\.|CERRAR|Solicitudes en evaluación|categorías de plazo|en evaluación$/.test(t);
    for (let k = 0; k < sec.length; k++) {
      const L = sec[k];
      if (headerish(L.text)) continue;
      const firstNum = L.toks.findIndex((t) => /^\d+$/.test(t) || t === '—');
      if (firstNum < 0) continue;
      const nameToks = L.toks.slice(0, firstNum).filter(isNameTok);
      const numStr = L.toks.slice(firstNum).join(' ');
      const parsed = parseOfficeNumbers(numStr);
      if (!parsed) continue;
      let name = nameToks.join(' ');
      if (!name) {
        const prev = sec[k - 1], next = sec[k + 1];
        const pn = prev && !headerish(prev.text) ? prev.toks.filter(isNameTok).join(' ') : '';
        const nn = next && !next.toks.some((t) => /^\d+$/.test(t) && t !== '100') ? next.toks.filter(isNameTok).join(' ') : '';
        name = (pn + ' ' + nn).trim();
      }
      const c = parsed.cells;
      oficinas.push({ oficina: name.replace(/\s+/g, ' ').trim(), en_evaluacion: parsed.en_eval, atrasadas: c[0], criticas: c[1], por_vencer: c[2], al_dia: c[3], sin_asignar: c[4], falta_tecnico: c[5], falta_legal: c[6], faltan_ambos: c[7], falta_cerrar: c[8] });
    }
    // Recursos por oficina
    const j0 = all.findIndex((l) => /^RECURSOS POR OFICINA/.test(l.text));
    if (j0 >= 0) {
      for (let k = j0 + 1; k < Math.min(all.length, j0 + 60); k++) {
        const t = all[k].text;
        if (/^ESTADO POR OFICINA/.test(t)) break;
        const mm = t.match(/^(.*?[A-ZÑ].*?)\s+(\d+)\s+(\d+)$/);
        if (mm && !/N° ANALISTAS/.test(t)) {
          const o = oficinas.find((x) => norm(x.oficina) === norm(mm[1].trim()));
          if (o) { o.analistas = +mm[2]; o.abogados = +mm[3]; }
        }
      }
    }

    const sum = (k) => oficinas.reduce((a, o) => a + (o[k] || 0), 0);
    for (const k of ['atrasadas', 'criticas', 'por_vencer', 'al_dia', 'sin_asignar', 'falta_tecnico', 'falta_legal', 'faltan_ambos', 'falta_cerrar']) r[k] = sum(k);
    if (oficinas.length && sum('en_evaluacion') !== r.en_evaluacion) {
      // si la portada no se pudo leer bien, se usa la suma de oficinas
      if (!r.en_evaluacion || r.en_evaluacion < sum('en_evaluacion')) r.en_evaluacion = sum('en_evaluacion');
    }
    if (!oficinas.length && r.en_evaluacion) r.al_dia = r.en_evaluacion;
    r.oficinas = oficinas;
    return r;
  }

  const api = { parse, regionFrom, REGIONES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SAFFParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
