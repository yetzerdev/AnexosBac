'use strict';
const $ = id => document.getElementById(id);
const PIE = '"El presente formato de avalúo es propiedad exclusiva de BAC Credomatic y la misma debe ser protegida contra eventos que puedan alterar su disponibilidad, integridad y/o confidencialidad"';
const PIE_VALTECH = 'Edificio Plaza Leomar, Local # 203, Barrio Guamilito, 2da. Calle entre 4ta. Y 5ta. avenida nor oeste, Distrito Central de Negocios, San Pedro Sula; Cortés. valtechhn@gmail.com';
const ENC_VALTECH = ['VALUACIONES TÉCNICAS DE HONDURAS', 'VALTECH', 'Resolución: Registro VAC GPU No. 82/14-10-2025 C.N.B.S. #REGVR-VA-82-2025', 'San Pedro Sula; Cortes. / Tel. +504-9938-2374 / valtechhn@gmail.com', 'R.T.N.: 05019019310166'].join('\n');
const FRECUENTES = ['VISTA AÉREA COLINDANTE NORTE', 'VISTA AÉREA COLINDANTE SUR', 'VISTA AÉREA COLINDANTE ESTE', 'VISTA AÉREA COLINDANTE OESTE', 'VISTA AÉREA SUPERIOR', 'VISTA PANORÁMICA', 'VISTA AÉREA DE TERRENO', 'EMBALSE DE AGUA POTABLE', 'ACCESO A LA FINCA', 'BAÑOS Y DUCHAS'];

// Geometría en mm. La comparten vista previa, PDF y Excel.
// BAC: A4, 3 × 5 con leyenda bajo cada foto.
const G = { w: 210, h: 297, papel: 9, x: 9, ancho: 192, tituloY: 12, tituloH: 15.5, y0: 31, col: 60, sepX: 6, foto: 41, sepY: 9, pieY: 284, borde: 0.5, color: '#12304a', por: 15, leyendas: true, leyFuente: 'ArialNarrowI', leyPt: 10 };
// VALTECH: 3 × 6 con leyenda en Calibri 12 cursiva; el alto de las fotos se ajusta al papel.
const PAPEL = { oficio: [215.9, 355.6, 5], carta: [215.9, 279.4, 1], a4: [210, 297, 9] };
function geo(d) {
  if (d.formato !== 'valtech') return G;
  const [w, h, papel] = PAPEL[d.papel] || PAPEL.oficio;
  const ancho = 170, x = (w - ancho) / 2, sepX = 1.5, sepY = 6.8, y0 = 40.5, pieY = h - 6.5; // sepY: franja de la leyenda
  return { valtech: true, w, h, papel, x, ancho, sepX, sepY, y0, pieY, col: (ancho - 2 * sepX) / 3, foto: (pieY - 2 - y0 - 6 * sepY) / 6, borde: 0.3, color: '#000', por: 18, leyendas: true, leyFuente: 'CalibriI', leyPt: 12, leyMaxAlto: 6.4 };
}
const PT = 25.4 / 72;                 // mm por punto
const TAM_PIE = 6.5, TAM_PIE_V = 7;
const celda = (L, i) => ({ x: L.x + (i % 3) * (L.col + L.sepX), y: L.y0 + Math.floor(i / 3) * (L.foto + L.sepY) });

let docs = [], activo = null, guardarT, formatoPref = 'bac', logo = null;
const docActivo = () => docs.find(d => d.id === activo);
const nuevoId = () => Math.random().toString(36).slice(2);

function estado(txt, error) { $('estado').textContent = txt; $('estado').classList.toggle('error', !!error); }

/* ---------- Guardado automático en este navegador ---------- */
const db = new Promise((ok, mal) => {
  const r = indexedDB.open('anexos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => mal(r.error);
});
db.catch(() => {});
function guardar() {
  clearTimeout(guardarT);
  guardarT = setTimeout(async () => {
    try {
      const datos = docs.map(d => ({ ...d, qrBmp: undefined, fotos: d.fotos.map(f => ({ id: f.id, texto: f.texto, blob: f.blob })) }));
      const tx = (await db).transaction('kv', 'readwrite');
      tx.objectStore('kv').put({ docs: datos, activo, formatoPref }, 'estado');
      tx.onabort = () => estado('No se pudo guardar el avance en este navegador (sin espacio).', true);
    } catch (e) { console.warn('Sin guardado automático', e); }
  }, 400);
}
async function restaurar() {
  try {
    const d = await db;
    const s = await new Promise((ok, mal) => { const r = d.transaction('kv').objectStore('kv').get('estado'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
    if (!s) return;
    for (const x of s.docs) { for (const f of x.fotos) await abrir(f); if (x.qr) x.qrBmp = await createImageBitmap(x.qr).catch(() => null); }
    docs = [...s.docs.map(completar), ...docs];
    activo = activo || s.activo;
    if (s.formatoPref) formatoPref = s.formatoPref;
  } catch (e) { console.warn(e); }
}

/* ---------- Lectura de carpetas ---------- */
const esImagen = n => /\.(jpe?g|png|webp|bmp|gif|avif|jfif|heic|heif|tiff?)$/i.test(n);
const orden = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

async function leerHandle(h, ruta, out) {
  if (h.kind === 'file') { if (esImagen(h.name)) out.push({ ruta, file: await h.getFile() }); return; }
  for await (const c of h.values()) await leerHandle(c, [...ruta, h.name], out);
}
async function leerEntry(e, ruta, out) {
  if (e.isFile) { if (esImagen(e.name)) out.push({ ruta, file: await new Promise((a, b) => e.file(a, b)) }); return; }
  const lector = e.createReader();
  for (;;) { // readEntries entrega de 100 en 100
    const lote = await new Promise((a, b) => lector.readEntries(a, b));
    if (!lote.length) break;
    for (const c of lote) await leerEntry(c, [...ruta, e.name], out);
  }
}

// El texto sale del nombre de la foto, salvo nombres automáticos de cámara.
function textoDeNombre(n) {
  const t = n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(img|dji|dsc[nf]?|pxl|mvimg|vid|photo|foto|imagen|image|screenshot|captura|whatsapp)[\s\-.\d]|^(dsc[nf]?|img|image|imagen|foto)$|^[\d\s\-.()]+$|^[a-f\d]{8}-[a-f\d-]{20,}/i.test(t)) return '';
  return t.replace(/^\d+\s*[-.)]\s*|^\d+\s+/, '').replace(/\s*\(\d+\)$/, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim().toLocaleUpperCase('es');
}

async function abrir(f) { f.bmp = await createImageBitmap(f.blob); f.url = URL.createObjectURL(f.blob); return f; }
async function prepararFoto(file) {
  let bmp = await createImageBitmap(file); // ya aplica la rotación EXIF
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  return abrir({ id: nuevoId(), texto: textoDeNombre(file.name), blob });
}

// Rellena los campos que faltan (anexos guardados antes de existir VALTECH).
function completar(d) {
  d.formato = d.formato || 'bac';
  if (d.papel == null) d.papel = 'oficio';
  if (d.qr === undefined) d.qr = null; // imagen del QR que sube el usuario
  if (d.ref == null) d.ref = '';
  if (d.izq == null) d.izq = '';
  if (d.encabezado == null) d.encabezado = ENC_VALTECH;
  return d;
}
function nuevoAnexo() {
  const prev = docs.filter(x => x.formato === 'valtech').pop();
  return completar({
    id: nuevoId(), nombre: docs.length ? `Anexos ${docs.length + 1}` : 'Anexos', formato: formatoPref,
    pie: formatoPref === 'valtech' ? PIE_VALTECH : PIE, ajuste: 'cover', fotos: [],
    papel: prev ? prev.papel : 'oficio', encabezado: prev ? prev.encabezado : ENC_VALTECH, izq: prev ? prev.izq : '',
  });
}
async function agregar(archivos) {
  if (!archivos.length) return estado('No encontré imágenes en lo que soltaste.', true);
  const grupos = new Map();
  for (const a of archivos) { const k = a.ruta.join('/'); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(a); }
  const fallas = [];
  let d = docActivo(), agregadas = 0;
  let n = 0;
  for (const [ruta, lista] of [...grupos].sort((a, b) => orden.compare(a[0], b[0]))) {
    lista.sort((a, b) => orden.compare(a.file.name, b.file.name));
    const fotos = [];
    for (const a of lista) {
      estado(`Cargando foto ${++n} de ${archivos.length}…`);
      try { fotos.push(await prepararFoto(a.file)); } catch { fallas.push(a.file.name); }
    }
    if (!fotos.length) continue;
    // Todas las carpetas siguen llenando el mismo anexo, desde el primer espacio libre.
    if (!d) { d = nuevoAnexo(); docs.push(d); activo = d.id; }
    if (!d.fotos.length && ruta) {
      d.nombre = ruta.split('/')[0];
      const ref = d.nombre.match(/\b\d{4}-\d{3,6}\b/); // p. ej. 2026-10578 en el nombre de la carpeta
      if (ref && !d.ref) d.ref = ref[0];
    }
    d.fotos.push(...fotos); agregadas += fotos.length;
  }
  pintar(); guardar();
  if ($('auto').checked && agregadas) { await bajar(d, 'pdf'); await bajar(d, 'xlsx'); }
  if (fallas.length) estado(`No se pudieron abrir: ${fallas.join(', ')}. Conviértelas a JPG o PNG.`, true);
  else estado(`${agregadas} fotos agregadas a ${d.nombre}.`);
}

let cola = Promise.resolve();
const encolar = fn => cola = cola.then(fn).catch(e => { console.error(e); estado('Ocurrió un error: ' + (e.message || e), true); });

const traeArchivos = e => [...e.dataTransfer.types].includes('Files');
let prof = 0;
addEventListener('dragenter', e => { if (traeArchivos(e)) { prof++; document.body.classList.add('arrastrando'); } });
addEventListener('dragleave', e => { if (traeArchivos(e) && --prof <= 0) { prof = 0; document.body.classList.remove('arrastrando'); } });
addEventListener('dragover', e => { if (traeArchivos(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!traeArchivos(e)) return;
  e.preventDefault(); prof = 0;
  if ($('auto').checked) fuentesListas = cargarFuentes(); document.body.classList.remove('arrastrando');
  // Hay que pedir todo antes del primer await: luego dataTransfer se vacía.
  const tareas = [...e.dataTransfer.items].filter(i => i.kind === 'file').map(i => {
    const entry = i.webkitGetAsEntry && i.webkitGetAsEntry();
    const file = i.getAsFile();
    const handle = i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null;
    return async out => {
      const h = await handle;
      if (h) return leerHandle(h, [], out);
      if (entry) return leerEntry(entry, [], out);
      if (file && esImagen(file.name)) out.push({ ruta: [], file });
    };
  });
  encolar(async () => { const out = []; for (const t of tareas) await t(out); await agregar(out); });
});
$('archivos').onchange = e => {
  const out = [...e.target.files].filter(f => esImagen(f.name)).map(file => ({ ruta: (file.webkitRelativePath || '').split('/').slice(0, -1), file }));
  e.target.value = '';
  encolar(() => agregar(out));
};

/* ---------- Dibujo ---------- */
// Dibuja una imagen en un cuadro de w × h mm, con borde opcional.
function dibujar(img, w, h, ajuste, pxmm, borde = 0, color = '#000') {
  const c = document.createElement('canvas');
  const W = c.width = Math.round(w * pxmm), H = c.height = Math.round(h * pxmm);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  const { width: iw, height: ih } = img;
  if (ajuste === 'fill') x.drawImage(img, 0, 0, W, H);
  else {
    const k = Math[ajuste === 'cover' ? 'max' : 'min'](W / iw, H / ih);
    x.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k);
  }
  if (borde) { const b = Math.max(1, borde * pxmm); x.strokeStyle = color; x.lineWidth = b; x.strokeRect(b / 2, b / 2, W - b, H - b); }
  return c;
}
const dibujarFoto = (f, d, L, pxmm) => dibujar(f.bmp, L.col, L.foto, d.ajuste, pxmm, L.borde, L.color);


// Fuentes: [familia CSS, peso, estilo]
const FUENTE_CSS = {
  ArialNarrowI: ['"Arial Narrow", Arial', 400, 'italic'], CalibriI: ['Calibri, Carlito, Arial', 400, 'italic'],
  Calibri: ['Calibri, Carlito, Arial', 400, 'normal'], CalibriB: ['Calibri, Carlito, Arial', 700, 'normal'],
  CalibriBI: ['Calibri, Carlito, Arial', 700, 'italic'], SwissBO: ['"Swis721 BlkOul BT", "Arial Black", Arial', 700, 'normal'],
};
const regla = document.createElement('canvas').getContext('2d');
function medir(t, fuente, pt) { const [fam, w, s] = FUENTE_CSS[fuente]; regla.font = `${s} ${w} 100px ${fam}`; return regla.measureText(t).width / 100 * pt * PT; }
function partir(t, fuente, pt, max) {
  const lineas = []; let l = '';
  for (const p of t.split(/\s+/).filter(Boolean)) {
    const s = l ? l + ' ' + p : p;
    if (l && medir(s, fuente, pt) > max) { lineas.push(l); l = p; } else l = s;
  }
  if (l) lineas.push(l);
  return lineas;
}
// Tamaño fijo (BAC 10 pt, VALTECH 12 pt); solo se reduce si el texto no cabe en dos líneas
// (en VALTECH, además, las dos líneas deben caber en la franja bajo la foto).
function leyenda(texto, L) {
  const t = texto.toLocaleUpperCase('es'), f = L.leyFuente;
  const cabe = (ls, pt) => ls.length <= 2 && !ls.some(l => medir(l, f, pt) > L.col - 5) && (!L.leyMaxAlto || ls.length < 2 || pt * PT * 2.3 <= L.leyMaxAlto);
  let pt = L.leyPt, lineas;
  do { lineas = partir(t, f, pt, L.col - 5); }
  while (!cabe(lineas, pt) && (pt -= 0.5) >= 5);
  return { pt, lineas, fuente: f };
}
const pieFuente = L => L.valtech ? ['CalibriBI', TAM_PIE_V] : ['CalibriI', TAM_PIE];
const pieLineas = (d, L) => { const [f, pt] = pieFuente(L); return partir(d.pie, f, pt, L.valtech ? L.w - 16 : L.ancho); };
const numHojas = (d, L) => Math.max(1, Math.ceil(d.fotos.length / L.por));
// Separa los correos para pintarlos en azul.
const segmentos = t => t.split(/([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/).filter(Boolean).map(s => ({ t: s, azul: /@/.test(s) }));

/* Encabezado VALTECH: lista de elementos en mm, común a vista previa, PDF y Excel. */
const ESTILO_ENC = [['CalibriB', 8], ['SwissBO', 11], ['CalibriB', 9], ['Calibri', 7.5], ['CalibriB', 7.5]];
const BASE_ENC = [13.6, 18.4, 22.6, 26.4, 30.2];
function cabecera(d, L) {
  const cx = L.x + L.ancho / 2, max = L.ancho - 2 * 29, caja = { x: L.x + L.ancho - 25, y: 31.2, w: 25, h: 5.4 };
  const textos = [];
  d.encabezado.split('\n').slice(0, 5).forEach((s, i) => {
    s = s.trim(); if (!s) return;
    let [f, pt] = ESTILO_ENC[i];
    while (pt > 5 && medir(s, f, pt) > max) pt -= 0.25;
    textos.push({ s, x: cx, y: BASE_ENC[i], f, pt, al: 'c' });
  });
  if (d.izq.trim()) textos.push({ s: d.izq.trim(), x: L.x, y: 35, f: 'CalibriI', pt: 5, al: 'l' });
  textos.push({ s: 'No. Ref.', x: caja.x - 1.5, y: 35.4, f: 'Calibri', pt: 8, al: 'r' });
  if (d.ref.trim()) textos.push({ s: d.ref.trim(), x: caja.x + caja.w / 2, y: 35.2, f: 'CalibriBI', pt: 7, al: 'c' });
  textos.push({ s: 'ANEXO', x: cx, y: 39, f: 'CalibriBI', pt: 8, al: 'c', sub: true });
  return { textos, caja, qr: { x: L.x + 5, y: 10.5, t: 20 }, logo: { x: L.x + L.ancho - 24, y: 10, w: 24, h: 21 } };
}

function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function ubicar(e, x, y, w, h) { e.style.cssText += `left:calc(${x}*var(--u));top:calc(${y}*var(--u));` + (w ? `width:calc(${w}*var(--u));` : '') + (h ? `height:calc(${h}*var(--u));` : ''); return e; }
function textoHtml(t) {
  const e = el('div', 'txt'), [fam, w, s] = FUENTE_CSS[t.f], ancho = 140;
  e.style.cssText = `font-family:${fam};font-weight:${w};font-style:${s};font-size:calc(${t.pt * PT}*var(--u));text-align:${{ c: 'center', l: 'left', r: 'right' }[t.al]};` + (t.sub ? 'text-decoration:underline;' : '');
  e.textContent = t.s;
  const x = t.al === 'c' ? t.x - ancho / 2 : t.al === 'r' ? t.x - ancho : t.x;
  return ubicar(e, x, t.y - t.pt * PT * 0.8, ancho);
}

function pintarHojas() {
  const cont = $('hojas'), d = docActivo(), sc = cont.scrollTop;
  cont.replaceChildren();
  const dd = d || completar({ fotos: [], pie: formatoPref === 'valtech' ? PIE_VALTECH : PIE, ajuste: 'cover', formato: formatoPref }), L = geo(dd);
  for (let p = 0; p < numHojas(dd, L); p++) {
    const hoja = el('div', 'hoja');
    hoja.style.cssText = `--pw:${L.w};--ph:${L.h}`;
    if (L.valtech) pintarCabecera(hoja, dd, L);
    else hoja.append(ubicar(el('div', 'titulo', 'ANEXOS'), G.x, G.tituloY, G.ancho, G.tituloH));
    for (let i = 0; i < L.por; i++) {
      const k = p * L.por + i, f = dd.fotos[k], c = celda(L, i);
      const h = ubicar(el('div', 'hueco'), c.x, c.y, L.col, L.foto);
      hoja.append(h);
      if (!f) continue;
      h.classList.add('lleno'); h.draggable = true; h.title = 'Arrastra para cambiar el orden';
      h.append(dibujarFoto(f, dd, L, 7));
      h.ondragstart = e => e.dataTransfer.setData('text/x-foto', String(k));
      h.ondragover = e => { if ([...e.dataTransfer.types].includes('text/x-foto')) { e.preventDefault(); h.classList.add('sobre'); } };
      h.ondragleave = () => h.classList.remove('sobre');
      h.ondrop = e => {
        const o = e.dataTransfer.getData('text/x-foto'); if (o === '') return;
        e.preventDefault();
        const [m] = d.fotos.splice(+o, 1); d.fotos.splice(k, 0, m);
        pintar(); guardar();
      };
      if (!L.leyendas) continue;
      const t = ubicar(el('div', 'leyenda'), c.x, c.y + L.foto + 0.7, L.col);
      t.dataset.foto = f.id; hoja.append(t); pintarLeyenda(t, f, L);
    }
    const [pf, ppt] = pieFuente(L), pie = el('div', 'pie' + (L.valtech ? ' negrita' : ''));
    pieLineas(dd, L).forEach((l, j) => {
      if (j) pie.append('\n');
      for (const s of segmentos(l)) pie.append(s.azul ? el('span', 'correo', s.t) : s.t);
    });
    ubicar(pie, L.valtech ? 8 : L.x, L.pieY, L.valtech ? L.w - 16 : L.ancho);
    pie.style.fontSize = `calc(${ppt * PT}*var(--u))`;
    hoja.append(pie); cont.append(hoja);
  }
  cont.scrollTop = sc;
}
function pintarCabecera(hoja, d, L) {
  const C = cabecera(d, L);
  const q = ubicar(el('div', 'qr'), C.qr.x, C.qr.y, C.qr.t, C.qr.t);
  if (d.qrBmp) q.append(dibujar(d.qrBmp, C.qr.t, C.qr.t, 'contain', 10)); else { q.classList.add('vacio'); q.textContent = 'QR'; q.title = 'Sube la imagen del QR en el panel'; }
  hoja.append(q);
  if (logo) { const l = ubicar(el('div', 'logo'), C.logo.x, C.logo.y, C.logo.w, C.logo.h); l.append(dibujar(logo, C.logo.w, C.logo.h, 'contain', 7)); hoja.append(l); }
  hoja.append(ubicar(el('div', 'caja'), C.caja.x, C.caja.y, C.caja.w, C.caja.h));
  for (const t of C.textos) hoja.append(textoHtml(t));
}
function pintarLeyenda(t, f, L) {
  const l = leyenda(f.texto, L), [fam, w, st] = FUENTE_CSS[l.fuente];
  t.style.fontFamily = fam; t.style.fontWeight = w; t.style.fontStyle = st;
  t.textContent = l.lineas.join('\n');
  t.style.fontSize = `calc(${l.pt * PT}*var(--u))`;
}

function pintar() {
  const d = docActivo();
  $('vacio').hidden = docs.length > 0; $('panel').hidden = !d;
  $('btnPdf').disabled = $('btnExcel').disabled = !d;
  $('formato').value = d ? d.formato : formatoPref;
  // Campos VALTECH: visibles desde el inicio, aunque todavía no haya fotos.
  const v = d || completar({ formato: formatoPref, papel: 'oficio', encabezado: (docs.filter(x => x.formato === 'valtech').pop() || {}).encabezado });
  $('opValtech').hidden = v.formato !== 'valtech';
  $('papel').value = v.papel; $('ref').value = v.ref; $('izq').value = v.izq; $('encabezado').value = v.encabezado;
  $('qrNombre').textContent = d && d.qrBmp ? 'QR cargado' : 'Sin QR'; $('qrQuitar').hidden = !(d && d.qrBmp);
  $('carpetas').replaceChildren(...docs.map(x => {
    const li = el('li', x === d ? 'activa' : '');
    const b = el('button', 'abrir', `${x.nombre} (${x.fotos.length})`);
    b.onclick = () => { activo = x.id; $('hojas').scrollTop = 0; pintar(); guardar(); };
    const q = el('button', 'quitar', '×'); q.setAttribute('aria-label', 'Quitar anexo ' + x.nombre);
    q.onclick = () => {
      if (!confirm(`¿Quitar "${x.nombre}" y sus textos? Tus fotos originales no se tocan.`)) return;
      x.fotos.forEach(soltar); docs = docs.filter(y => y !== x);
      if (activo === x.id) activo = docs[0] ? docs[0].id : null;
      pintar(); guardar();
    };
    li.append(b, q); return li;
  }));
  if (d) {
    const L = geo(d);
    $('panel').classList.toggle('sin-leyendas', !L.leyendas);
    $('nombre').value = d.nombre; $('ajuste').value = d.ajuste; $('pie').value = d.pie;
    $('cuenta').textContent = `${d.fotos.length} fotos, ${numHojas(d, L)} ${numHojas(d, L) === 1 ? 'hoja' : 'hojas'}`;
    $('tituloLista').firstChild.textContent = L.leyendas ? 'Textos ' : 'Fotos ';
    $('lista').replaceChildren(...d.fotos.map((f, i) => {
      const li = el('li'), img = el('img'); img.src = f.url; img.alt = '';
      const inp = el('input'); inp.type = 'text'; inp.value = f.texto; inp.placeholder = 'Escribe el texto'; inp.setAttribute('list', 'frecuentes'); inp.setAttribute('aria-label', 'Texto de la foto ' + (i + 1));
      inp.oninput = () => { f.texto = inp.value.toLocaleUpperCase('es'); const t = document.querySelector(`[data-foto="${f.id}"]`); if (t) pintarLeyenda(t, f, L); guardar(); };
      inp.onfocus = () => { const t = document.querySelector(`[data-foto="${f.id}"]`); if (t) t.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
      inp.onkeydown = e => { if (e.key === 'Enter' && li.nextElementSibling) { e.preventDefault(); li.nextElementSibling.querySelector('input').focus(); } };
      const q = el('button', 'quitar', '×'); q.setAttribute('aria-label', 'Quitar foto ' + (i + 1));
      q.onclick = () => { soltar(f); d.fotos.splice(i, 1); pintar(); guardar(); };
      li.append(el('span', 'n', i + 1), img, inp, q); return li;
    }));
  }
  pintarHojas();
}
function soltar(f) { URL.revokeObjectURL(f.url); f.bmp.close(); }

$('nombre').oninput = e => { const d = docActivo(); d.nombre = e.target.value; document.querySelector('#carpetas .activa .abrir').textContent = `${d.nombre} (${d.fotos.length})`; guardar(); };
$('ajuste').onchange = e => { docActivo().ajuste = e.target.value; pintarHojas(); guardar(); };
$('pie').oninput = e => { docActivo().pie = e.target.value; pintarHojas(); guardar(); };
$('formato').onchange = e => {
  formatoPref = e.target.value;
  const d = docActivo();
  if (d) {
    d.formato = formatoPref;
    if (d.formato === 'valtech' && d.pie === PIE) d.pie = PIE_VALTECH;
    if (d.formato === 'bac' && d.pie === PIE_VALTECH) d.pie = PIE;
  }
  $('hojas').scrollTop = 0; pintar(); guardar();
};
// Si aún no hay anexo, escribir en estos campos lo crea (las fotos llegan después).
function asegurarDoc() {
  let d = docActivo();
  if (!d) { d = nuevoAnexo(); docs.push(d); activo = d.id; }
  return d;
}
for (const k of ['papel', 'ref', 'izq', 'encabezado']) {
  $(k)[k === 'papel' ? 'onchange' : 'oninput'] = e => {
    const nuevo = !docActivo(), d = asegurarDoc(); d[k] = e.target.value;
    if (nuevo) pintar(); else pintarHojas();
    guardar();
  };
}
$('qrArchivo').onchange = e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  encolar(async () => {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { return estado('No se pudo abrir la imagen del QR. Usa PNG o JPG.', true); }
    const d = asegurarDoc();
    if (d.qrBmp) d.qrBmp.close();
    d.qr = file.slice(0, file.size, file.type); d.qrBmp = bmp;
    pintar(); guardar(); estado('QR cargado.');
  });
};
$('qrQuitar').onclick = () => { const d = docActivo(); if (!d) return; if (d.qrBmp) d.qrBmp.close(); d.qr = null; d.qrBmp = null; pintar(); guardar(); };
$('frecuentes').append(...FRECUENTES.map(t => { const o = el('option'); o.value = t; return o; }));

/* ---------- PDF ---------- */
// Arial Narrow, Calibri y Swiss 721 son fuentes con licencia: no se publican con la página,
// se leen del equipo (Chrome/Edge piden permiso una vez). Debe llamarse dentro del clic.
const FUENTES = {};
const POSTSCRIPT = { 'ArialNarrow-Italic': 'ArialNarrowI', 'Calibri': 'Calibri', 'Calibri-Bold': 'CalibriB', 'Calibri-Italic': 'CalibriI', 'Calibri-BoldItalic': 'CalibriBI', 'Swiss721BT-BlackOutline': 'SwissBO' };
const USADAS = { bac: ['ArialNarrowI', 'CalibriB', 'CalibriI'], valtech: ['Calibri', 'CalibriB', 'CalibriI', 'CalibriBI', 'SwissBO'] };
const base64 = b => new Promise((ok, mal) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = mal; f.readAsDataURL(b); });
let fuentesPedidas = false;
async function cargarFuentes() {
  if (fuentesPedidas || !window.queryLocalFonts) return;
  fuentesPedidas = true;
  try {
    for (const f of await queryLocalFonts({ postscriptNames: Object.keys(POSTSCRIPT) })) FUENTES[POSTSCRIPT[f.postscriptName]] = await base64(await f.blob());
  } catch (e) { fuentesPedidas = false; console.warn('Fuentes del equipo no disponibles', e); }
}
// Respaldo: Helvetica, angostada para parecerse a Arial Narrow / Calibri.
const RESPALDO = { ArialNarrowI: ['italic', 0.82], CalibriI: ['italic', 0.82], CalibriB: ['bold', 1], Calibri: ['normal', 0.88], CalibriBI: ['bolditalic', 0.88], SwissBO: ['bold', 1] };
function fuentePdf(pdf, fuente, pt) {
  pdf.setFontSize(pt);
  if (FUENTES[fuente]) { pdf.setFont(fuente, 'normal'); return 1; }
  pdf.setFont('helvetica', RESPALDO[fuente][0]); return RESPALDO[fuente][1];
}
const anchoPdf = (pdf, t, fuente, pt) => { const k = fuentePdf(pdf, fuente, pt); return pdf.getTextWidth(t) * k; };
function escribir(pdf, t, x, y, fuente, pt, al = 'c') {
  const k = fuentePdf(pdf, fuente, pt), w = pdf.getTextWidth(t) * k;
  const x0 = al === 'c' ? x - w / 2 : al === 'r' ? x - w : x, op = {};
  if (k !== 1) op.horizontalScale = k;
  if (fuente === 'SwissBO' && !FUENTES.SwissBO) { pdf.setLineWidth(0.15); op.renderingMode = 'stroke'; } // contorno, como Swiss 721 Black Outline
  pdf.text(t, x0, y, op);
  return w;
}
// Línea centrada con los correos en azul.
function escribirSegmentos(pdf, linea, cx, y, fuente, pt) {
  // Cada segmento se dibuja sin espacios en los bordes; el espacio se suma aparte para que
  // el correo no quede pegado al texto anterior (en cursiva el espacio se ve muy angosto).
  const esp = anchoPdf(pdf, ' ', fuente, pt) * 1.6;
  const seg = segmentos(linea).map(s => ({ ...s, ini: /^\s/.test(s.t), fin: /\s$/.test(s.t), t: s.t.trim() })).filter(s => s.t);
  const ws = seg.map((s, i) => anchoPdf(pdf, s.t, fuente, pt) + (i < seg.length - 1 && (s.fin || seg[i + 1].ini || s.azul || seg[i + 1].azul) ? esp : 0));
  let x = cx - ws.reduce((a, b) => a + b, 0) / 2;
  seg.forEach((s, i) => {
    pdf.setTextColor(...(s.azul ? [5, 99, 193] : [0, 0, 0]));
    const w = escribir(pdf, s.t, x, y, fuente, pt, 'l');
    if (s.azul) { pdf.setDrawColor(5, 99, 193); pdf.setLineWidth(0.15); pdf.line(x, y + 0.4, x + w, y + 0.4); }
    x += ws[i];
  });
  pdf.setTextColor(0);
}
function cabeceraPdf(pdf, d, L) {
  const C = cabecera(d, L);
  if (d.qrBmp) pdf.addImage(dibujar(d.qrBmp, C.qr.t, C.qr.t, 'contain', 24).toDataURL('image/png'), 'PNG', C.qr.x, C.qr.y, C.qr.t, C.qr.t, 'qr' + d.id, 'FAST');
  if (logo) pdf.addImage(dibujar(logo, C.logo.w, C.logo.h, 'contain', 16).toDataURL('image/jpeg', 0.92), 'JPEG', C.logo.x, C.logo.y, C.logo.w, C.logo.h, 'logo', 'NONE');
  pdf.setDrawColor(0); pdf.setLineWidth(0.2); pdf.setLineDashPattern([0.8, 0.6], 0);
  pdf.rect(C.caja.x, C.caja.y, C.caja.w, C.caja.h);
  pdf.setLineDashPattern([], 0);
  pdf.setTextColor(0);
  for (const t of C.textos) {
    const w = escribir(pdf, t.s, t.x, t.y, t.f, t.pt, t.al);
    if (t.sub) { pdf.setDrawColor(0); pdf.setLineWidth(0.2); pdf.line(t.x - w / 2, t.y + 0.5, t.x + w / 2, t.y + 0.5); }
  }
}

function crearPdf(d) {
  const L = geo(d);
  const pdf = new jspdf.jsPDF({ unit: 'mm', format: [L.w, L.h], compress: true });
  for (const n of USADAS[L.valtech ? 'valtech' : 'bac']) if (FUENTES[n]) { pdf.addFileToVFS(n + '.ttf', FUENTES[n]); pdf.addFont(n + '.ttf', n, 'normal'); }
  for (let p = 0; p < numHojas(d, L); p++) {
    if (p) pdf.addPage([L.w, L.h]);
    if (L.valtech) cabeceraPdf(pdf, d, L);
    else {
      pdf.setFillColor(49, 134, 155); pdf.rect(G.x, G.tituloY, G.ancho, G.tituloH, 'F');
      pdf.setTextColor(255);
      const ty = G.tituloY + G.tituloH / 2 + 1.6, tw = escribir(pdf, 'ANEXOS', 105, ty, 'CalibriB', 14);
      pdf.setDrawColor(255); pdf.setLineWidth(0.3); pdf.line(105 - tw / 2, ty + 0.7, 105 + tw / 2, ty + 0.7);
      pdf.setTextColor(0);
    }
    d.fotos.slice(p * L.por, (p + 1) * L.por).forEach((f, i) => {
      const c = celda(L, i);
      pdf.addImage(dibujarFoto(f, d, L, 16).toDataURL('image/jpeg', 0.88), 'JPEG', c.x, c.y, L.col, L.foto, f.id, 'NONE');
      if (!L.leyendas) return;
      const l = leyenda(f.texto, L);
      l.lineas.forEach((t, j) => escribir(pdf, t, c.x + L.col / 2, c.y + L.foto + 0.7 + l.pt * PT * (0.95 + j * 1.15), l.fuente, l.pt));
    });
    const [pf, ppt] = pieFuente(L);
    pieLineas(d, L).forEach((t, j) => escribirSegmentos(pdf, t, L.w / 2, L.pieY + ppt * PT * (0.95 + j * 1.2), pf, ppt));
  }
  return pdf.output('blob');
}

/* ---------- Excel ---------- */
const pxDe = mm => Math.round(mm / 25.4 * 96), ptDe = mm => mm / PT, EMU = 36000; // EMU por mm
const anchoCol = mm => (pxDe(mm * 0.962) - 5) / 7; // Excel imprime las columnas ~4 % más anchas que en pantalla
async function crearExcel(d) {
  const wb = new ExcelJS.Workbook(), L = geo(d);
  for (let p = 0; p < numHojas(d, L); p++) {
    // Una pestaña por hoja: así cada una imprime exactamente en una página.
    const ws = wb.addWorksheet(numHojas(d, L) > 1 ? `Anexos ${p + 1}` : 'Anexos', { views: [{ showGridLines: false }] });
    if (L.valtech) hojaValtech(wb, ws, d, L, p); else hojaBac(wb, ws, d, L, p);
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function fotoExcel(wb, ws, d, L, f, fila, col, colFin) {
  const id = wb.addImage({ base64: dibujarFoto(f, d, L, 16).toDataURL('image/jpeg', 0.88), extension: 'jpeg' });
  ws.addImage(id, { tl: { nativeCol: col, nativeColOff: 0, nativeRow: fila - 1, nativeRowOff: 0 }, br: { nativeCol: colFin, nativeColOff: 0, nativeRow: fila, nativeRowOff: 0 }, editAs: 'oneCell' });
}
function hojaBac(wb, ws, d, L, p) {
  ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true,
    margins: { left: 0.3, right: 0.3, top: G.tituloY / 25.4, bottom: 0.2, header: 0, footer: 0 } };
  [G.col, G.sepX, G.col, G.sepX, G.col].forEach((mm, i) => ws.getColumn(i + 1).width = anchoCol(mm));
  ws.mergeCells('A1:E1');
  ws.getRow(1).height = ptDe(G.tituloH); ws.getRow(2).height = ptDe(G.y0 - G.tituloY - G.tituloH);
  const t = ws.getCell('A1');
  t.value = 'ANEXOS'; t.alignment = { vertical: 'middle', horizontal: 'center' };
  t.font = { name: 'Calibri', size: 14, bold: true, underline: true, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF31869B' } };
  for (let r = 0; r < 5; r++) { ws.getRow(3 + r * 2).height = ptDe(G.foto); ws.getRow(4 + r * 2).height = ptDe(G.sepY); }
  for (let i = 0; i < L.por; i++) {
    const f = d.fotos[p * L.por + i]; if (!f) break;
    const fila = 3 + Math.floor(i / 3) * 2, col = (i % 3) * 2;
    fotoExcel(wb, ws, d, L, f, fila, col, col + 1);
    const c = ws.getCell(fila + 1, col + 1), l = leyenda(f.texto, L);
    c.value = f.texto.toLocaleUpperCase('es');
    c.font = { name: 'Arial Narrow', size: l.pt, italic: true };
    c.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
  }
  ws.getRow(13).height = ptDe(G.pieY - G.y0 - 5 * (G.foto + G.sepY));
  ws.mergeCells('A14:E14');
  const pie = ws.getCell('A14'), n = pieLineas(d, L).length;
  pie.value = d.pie; pie.font = { name: 'Calibri', size: TAM_PIE, italic: true }; pie.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  ws.getRow(14).height = Math.max(1, n + (n === 1 ? 1 : 0)) * 10;
  ws.pageSetup.printArea = 'A1:E14';
}
const FUENTE_XLS = {
  Calibri: { name: 'Calibri' }, CalibriB: { name: 'Calibri', bold: true }, CalibriI: { name: 'Calibri', italic: true },
  CalibriBI: { name: 'Calibri', bold: true, italic: true }, SwissBO: { name: 'Swis721 BlkOul BT', bold: true },
};
function hojaValtech(wb, ws, d, L, p) {
  const SUP = 9; // margen superior en mm
  ws.pageSetup = { paperSize: L.papel, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true,
    margins: { left: 0.3, right: 0.3, top: SUP / 25.4, bottom: 0.15, header: 0, footer: 0 } };
  // A, C, E+F: columnas de fotos (la tercera se parte para el recuadro de No. Ref.)
  const cols = [L.col, L.sepX, L.col, L.sepX, L.col - 25, 25];
  cols.forEach((mm, i) => ws.getColumn(i + 1).width = anchoCol(mm));
  // Filas del encabezado: cada una termina justo bajo la línea base de su texto.
  const finEnc = [14.3, 19, 23.2, 27, 30.8, 37, L.y0];
  const alturas = finEnc.map((y, i) => y - (i ? finEnc[i - 1] : SUP));
  for (let r = 0; r < 6; r++) alturas.push(L.foto, L.sepY); // foto y franja de su leyenda
  alturas.push(L.pieY - 1.8 - (L.y0 + 6 * (L.foto + L.sepY))); // espacio antes del pie
  const filaPie = alturas.length + 1, n = pieLineas(d, L).length;
  alturas.push(n * TAM_PIE_V * PT * 1.25 + 1.5);
  alturas.forEach((mm, i) => ws.getRow(i + 1).height = ptDe(mm));

  const C = cabecera(d, L);
  const filaDe = { 13.6: 1, 18.4: 2, 22.6: 3, 26.4: 4, 30.2: 5, 39: 7 };
  for (const t of C.textos) {
    let celdaX;
    if (filaDe[t.y]) { ws.mergeCells(filaDe[t.y], 1, filaDe[t.y], 6); celdaX = ws.getCell(filaDe[t.y], 1); }
    else celdaX = ws.getCell(6, t.al === 'l' ? 1 : t.al === 'r' ? 5 : 6);
    celdaX.value = t.s;
    celdaX.font = { ...FUENTE_XLS[t.f], size: t.pt, underline: t.sub || undefined };
    celdaX.alignment = { horizontal: { c: 'center', l: 'left', r: 'right' }[t.al], vertical: filaDe[t.y] ? 'bottom' : 'middle', shrinkToFit: !!filaDe[t.y] };
  }
  const caja = ws.getCell(6, 6), punteada = { style: 'dashed', color: { argb: 'FF000000' } };
  caja.border = { top: punteada, left: punteada, bottom: punteada, right: punteada };
  caja.alignment = { horizontal: 'center', vertical: 'middle' };

  // Imágenes del encabezado, ubicadas en mm absolutos.
  const ancla = (x, y) => {
    let c = 0, r = 0; x -= L.x; y -= SUP;
    while (c < cols.length - 1 && x >= cols[c]) x -= cols[c++];
    while (r < alturas.length - 1 && y >= alturas[r]) y -= alturas[r++];
    return { nativeCol: c, nativeColOff: Math.round(x * EMU), nativeRow: r, nativeRowOff: Math.round(y * EMU) };
  };
  if (d.qrBmp) {
    const id = wb.addImage({ base64: dibujar(d.qrBmp, C.qr.t, C.qr.t, 'contain', 24).toDataURL('image/png'), extension: 'png' });
    ws.addImage(id, { tl: ancla(C.qr.x, C.qr.y), ext: { width: pxDe(C.qr.t), height: pxDe(C.qr.t) }, editAs: 'oneCell' });
  }
  if (logo) {
    const id = wb.addImage({ base64: dibujar(logo, C.logo.w, C.logo.h, 'contain', 16).toDataURL('image/jpeg', 0.92), extension: 'jpeg' });
    ws.addImage(id, { tl: ancla(C.logo.x, C.logo.y), ext: { width: pxDe(C.logo.w), height: pxDe(C.logo.h) }, editAs: 'oneCell' });
  }

  for (let i = 0; i < L.por; i++) {
    const f = d.fotos[p * L.por + i]; if (!f) break;
    const fila = finEnc.length + 1 + Math.floor(i / 3) * 2, col = (i % 3) * 2;
    fotoExcel(wb, ws, d, L, f, fila, col, col === 4 ? 6 : col + 1);
    if (col === 4) ws.mergeCells(fila + 1, 5, fila + 1, 6);
    const c = ws.getCell(fila + 1, col + 1), l = leyenda(f.texto, L);
    c.value = f.texto.toLocaleUpperCase('es');
    c.font = { name: 'Calibri', size: l.pt, italic: true };
    c.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
  }

  ws.mergeCells(filaPie, 1, filaPie, 6);
  const pie = ws.getCell(filaPie, 1), fuente = { name: 'Calibri', size: TAM_PIE_V, bold: true, italic: true };
  pie.value = { richText: segmentos(d.pie).map(s => ({ text: s.t, font: s.azul ? { ...fuente, underline: true, color: { argb: 'FF0563C1' } } : fuente })) };
  pie.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
  ws.pageSetup.printArea = `A1:F${filaPie}`;
}

let fuentesListas = Promise.resolve();
async function bajar(d, tipo) {
  estado(`Generando ${tipo === 'pdf' ? 'PDF' : 'Excel'} de ${d.nombre}…`);
  await new Promise(r => setTimeout(r, 30));
  if (tipo === 'pdf') await fuentesListas;
  const blob = tipo === 'pdf' ? crearPdf(d) : await crearExcel(d);
  const a = el('a'); a.href = URL.createObjectURL(blob);
  a.download = (d.nombre.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Anexos') + '.' + tipo;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  await new Promise(r => setTimeout(r, 300)); // separa descargas seguidas
}
const exportar = tipo => encolar(async () => {
  const lista = $('todas').checked ? docs : [docActivo()].filter(Boolean);
  for (const d of lista) await bajar(d, tipo);
  const faltan = lista.some(d => USADAS[d.formato === 'valtech' ? 'valtech' : 'bac'].some(n => !FUENTES[n]));
  if (lista.length) estado((lista.length === 1 ? `Listo: ${lista[0].nombre}.${tipo}` : `Listo: ${lista.length} archivos.`) + (tipo === 'pdf' && faltan ? ' Se usó una fuente parecida: permite el acceso a las fuentes (Chrome o Edge) para usar las originales.' : ''));
});
$('btnNuevo').onclick = () => encolar(() => { const d = nuevoAnexo(); docs.push(d); activo = d.id; pintar(); guardar(); });
$('btnPdf').onclick = () => { fuentesListas = cargarFuentes(); exportar('pdf'); };
$('btnExcel').onclick = () => exportar('xlsx');

encolar(async () => {
  try { const r = await fetch('logo-valtech.jpg'); if (r.ok) logo = await createImageBitmap(await r.blob()); } catch (e) { console.warn('Sin logo', e); }
  await restaurar();
  pintar();
});
