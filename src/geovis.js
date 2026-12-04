/* ===== VISUALIZADOR MULTICAMADAS · SATÉLITE RGB, NDVI, MDE E NWI ===== */
const GEOVIS = __GEOVIS__;
const GV_PER = { s26: 'Estação seca 2026 (set–nov)', s25: 'Estação seca 2025 (set–nov)', c26: 'Quadra chuvosa 2026 (mar–mai)' };
const GV_GPER = { s26: ['2026-09-01', '2026-12-01', 20], s25: ['2025-09-01', '2025-12-01', 20], c26: ['2026-03-01', '2026-06-01', 40] }; // períodos no Earth Engine [início, fim exclusivo, nuvem %]
const GV_HAS = { s26: ['rgb', 'ndvi', 'ndwi', 'ndmi'], s25: ['rgb', 'ndvi'], c26: ['ndvi'] }; // camadas com recorte de 10 m por propriedade
const GV_PI = { s26: 0, s25: 1, c26: 2 }, GV_LI = { rgb: 0, ndvi: 1, ndwi: 2, ndmi: 3 };
const GV_CM = {
  rdylgn: ['#a50026', '#d73027', '#f46d43', '#fdae61', '#fee08b', '#ffffbf', '#d9ef8b', '#a6d96a', '#66bd63', '#1a9850', '#006837'],
  rdbu: ['#67001f', '#b2182b', '#d6604d', '#f4a582', '#fddbc7', '#f7f7f7', '#d1e5f0', '#92c5de', '#4393c3', '#2166ac', '#053061'],
  brbg: ['#543005', '#8c510a', '#bf812d', '#dfc27d', '#f6e8c3', '#f5f5f5', '#c7eae5', '#80cdc1', '#35978f', '#01665e', '#003c30'],
};
const GV_IDX = {
  ndvi: { n: 'NDVI', f: '(B8 − B4)/(B8 + B4)', r: [-0.1, 0.85], cm: 'rdylgn', cls: [['< 0', 'água, sombra'], ['0–0,2', 'solo exposto ou vegetação seca'], ['0,2–0,5', 'vegetação intermediária'], ['> 0,5', 'vegetação densa e vigorosa']] },
  ndwi: { n: 'NDWI (água superficial, McFeeters)', f: '(B3 − B8)/(B3 + B8)', r: [-0.6, 0.3], cm: 'rdbu', cls: [['> 0', 'água livre (açudes, rios)'], ['−0,3 a 0', 'solo úmido, várzea'], ['< −0,3', 'vegetação e solo seco']] },
  ndmi: { n: 'NDMI (umidade da vegetação e do solo, Gao)', f: '(B8 − B11)/(B8 + B11)', r: [-0.4, 0.5], cm: 'brbg', cls: [['> 0,3', 'vegetação com alta umidade'], ['0 a 0,3', 'umidade moderada'], ['< 0', 'estresse hídrico, solo seco']] },
};
const GV_DEM = { hip: 'Hipsometria', som: 'Relevo sombreado', dec: 'Declividade', asp: 'Orientação das vertentes' };
const GV_ASP = [['N', '#e41a1c'], ['NE', '#ff7f00'], ['L', '#ffff33'], ['SE', '#4daf4a'], ['S', '#00bfc4'], ['SO', '#377eb8'], ['O', '#984ea3'], ['NO', '#f781bf']];
const GV_DECC = [[3, '#1a9850', '0–3% plano'], [8, '#a6d96a', '3–8% suave ondulado'], [20, '#fee08b', '8–20% ondulado'], [45, '#f46d43', '20–45% forte ondulado'], [1e9, '#a50026', '> 45% montanhoso']];
const gvHex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const gvRamp = (cols, t) => { t = Math.max(0, Math.min(1, t)) * (cols.length - 1); const i = Math.min(cols.length - 2, Math.floor(t)), f = t - i, a = gvHex(cols[i]), b = gvHex(cols[i + 1]); return a.map((v, k) => Math.round(v + (b[k] - v) * f)); };
const GV_LUT = Object.fromEntries(Object.entries(GV_CM).map(([k, c]) => [k, Array.from({ length: 101 }, (_, i) => gvRamp(c, i / 100))]));
const gvInv = (cm, r, g, b) => { let best = 0, bd = 1e9; GV_LUT[cm].forEach((c, i) => { const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (d < bd) { bd = d; best = i; } }); return bd > 1800 ? null : best / 100; };
const GV_HIP = ['#0b6e4f', '#5fa35a', '#c9d27e', '#e8c46b', '#c98a4b', '#8b5a3c', '#f2f2f2'];
// imagens: cache de <img> e de pixels
const GV_IMG = {}, GV_PIX = new Map();
const gvLoad = url => GV_IMG[url] || (GV_IMG[url] = new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error('imagem indisponível')); im.src = url; }));
function gvPixels(im, key, R) { if (GV_PIX.has(key)) return GV_PIX.get(key); const w = R ? R[2] : im.naturalWidth || im.width, h = R ? R[3] : im.naturalHeight || im.height; const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, R ? R[0] : 0, R ? R[1] : 0, w, h, 0, 0, w, h); const d = x.getImageData(0, 0, w, h); if (GV_PIX.size > 40) GV_PIX.clear(); GV_PIX.set(key, d); return d; }
// MDE: decodifica Terrain-RGB e gera produtos (hipsometria, sombreamento, declividade, orientação)
const GV_DEMC = new Map();
function gvDem(im, key, bb, fixo) {
  if (GV_DEMC.has(key)) return GV_DEMC.get(key);
  const d = gvPixels(im, key + '#px'), W = d.width, H = d.height, z = new Float32Array(W * H);
  let mn = 1e9, mx = -1e9; for (let k = 0; k < W * H; k++) { const a = d.data[4 * k + 3]; const v = a ? -10000 + (d.data[4 * k] * 65536 + d.data[4 * k + 1] * 256 + d.data[4 * k + 2]) * 0.1 : NaN; z[k] = v; if (v === v) { if (v < mn) mn = v; if (v > mx) mx = v; } }
  const latc = (bb[1] + bb[3]) / 2, dx = (bb[2] - bb[0]) / W * 111320 * Math.cos(latc * Math.PI / 180), dy = (bb[3] - bb[1]) / H * 110574;
  const at = (i, j) => { i = Math.max(0, Math.min(W - 1, i)); j = Math.max(0, Math.min(H - 1, j)); const v = z[j * W + i]; return v === v ? v : z[Math.min(W * H - 1, Math.max(0, j * W + i))]; };
  const sl = new Float32Array(W * H), as = new Float32Array(W * H), hs = new Float32Array(W * H);
  const az = 315 * Math.PI / 180, alt = 45 * Math.PI / 180, ex = fixo ? 3 : 1.5;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = at(i - 1, j - 1), b = at(i, j - 1), c = at(i + 1, j - 1), dd = at(i - 1, j), f = at(i + 1, j), g = at(i - 1, j + 1), h = at(i, j + 1), ii = at(i + 1, j + 1);
    const gx = ((c + 2 * f + ii) - (a + 2 * dd + g)) / (8 * dx), gy = ((g + 2 * h + ii) - (a + 2 * b + c)) / (8 * dy); // gy > 0: desce para o norte
    const k = j * W + i, s = Math.hypot(gx, gy); sl[k] = s * 100;
    const asp = Math.atan2(-gx, gy); // direção para onde a vertente desce (0 = N, sentido horário)
    as[k] = (asp * 180 / Math.PI + 360) % 360;
    if (!(s === s)) { sl[k] = NaN; as[k] = 0; hs[k] = 0.5; continue; }
    const sv = Math.atan(s * ex);
    hs[k] = Math.max(0, Math.sin(alt) * Math.cos(sv) + Math.cos(alt) * Math.sin(sv) * Math.cos(az - asp));
  }
  const r0 = fixo ? 0 : mn, r1 = fixo ? 1100 : Math.max(mn + 20, mx);
  const mk = fn => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), o = x.createImageData(W, H); for (let k = 0; k < W * H; k++) { if (z[k] !== z[k]) continue; const [r, g, b] = fn(k); o.data[4 * k] = r; o.data[4 * k + 1] = g; o.data[4 * k + 2] = b; o.data[4 * k + 3] = 255; } x.putImageData(o, 0, 0); return c; };
  const R = { W, H, z, sl, as, mn, mx, r0, r1,
    hip: mk(k => { const c = gvRamp(GV_HIP, (z[k] - r0) / (r1 - r0)), s = 0.55 + 0.45 * hs[k]; return c.map(v => v * s); }),
    som: mk(k => { const v = Math.round(255 * (0.15 + 0.85 * hs[k])); return [v, v, v]; }),
    dec: mk(k => gvHex((GV_DECC.find(c => sl[k] < c[0]) || GV_DECC[0])[1])),
    asp: mk(k => { const c = gvHex(GV_ASP[Math.round(as[k] / 45) % 8][1]), s = sl[k] < 2 ? 0.35 : 0.65 + 0.35 * hs[k]; return sl[k] < 2 ? [200, 200, 200] : c.map(v => v * s); }) };
  GV_DEMC.set(key, R); return R;
}
// CAR: geometria codificada (deltas inteiros × 1e-5)
const GV_CAR = {};
const gvCar = cod => { if (GV_CAR[cod]) return GV_CAR[cod]; const im = ATEG_CAR.IM[cod]; if (!im) return null; return GV_CAR[cod] = im.g.map(pl => pl.map(r => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 1e5, y / 1e5]); } return o; })); };
// drenagem (Copernicus DEM ~830 m, mesmo motor do módulo de drenagem)
let GV_DREN = null;
async function gvDren() {
  if (GV_DREN || typeof DREN_CE === 'undefined') return GV_DREN;
  const D = DREN_CE, eng = (typeof DR_ENG !== 'undefined' && DR_ENG.ce) || criarDH(D); if (typeof DR_ENG !== 'undefined') DR_ENG.ce = eng;
  const B = await eng.preparar(), W = D.W, dLon = (D.bb[2] - D.bb[0]) / W, dLat = (D.bb[3] - D.bb[1]) / D.H, segs = [];
  for (let k = 0; k < W * D.H; k++) { const d = B.down[k]; if (d < 0 || B.acc[k] < 25 || (B.reg && !B.reg[k])) continue; segs.push([D.bb[0] + (k % W + 0.5) * dLon, D.bb[3] - ((k / W | 0) + 0.5) * dLat, D.bb[0] + (d % W + 0.5) * dLon, D.bb[3] - ((d / W | 0) + 0.5) * dLat, B.acc[k]]); }
  return GV_DREN = segs;
}
const GV_KX = GEO.proj.kx, GV_S = GEO.proj.s;
let GV_CEP = null; const gvCE = () => GV_CEP || (GV_CEP = (() => { const p = new Path2D(); GEO.mun.forEach(m => p.addPath(new Path2D(m.d))); return p; })());
const gvP2LL = (x, y) => [x / (GV_KX * GV_S) + GEO.proj.minx, GEO.proj.maxy - y / GV_S];
const gvBBproj = d => { const n = d.match(/-?\d+(\.\d+)?/g).map(Number); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); } const a = gvP2LL(x0, y1), b = gvP2LL(x1, y0); return [a[0], a[1], b[0], b[1]]; };
const gvUnion = bs => [Math.min(...bs.map(b => b[0])), Math.min(...bs.map(b => b[1])), Math.max(...bs.map(b => b[2])), Math.max(...bs.map(b => b[3]))];
const GV_CW = 960, GV_CH = 720;
function gvFit(bb, pad = 0.06) { // ajusta o enquadramento à proporção do canvas (em km)
  const latc = (bb[1] + bb[3]) / 2, kx = Math.cos(latc * Math.PI / 180); let w = (bb[2] - bb[0]) * kx, h = bb[3] - bb[1]; w *= 1 + pad; h *= 1 + pad;
  if (w / h > GV_CW / GV_CH) h = w * GV_CH / GV_CW; else w = h * GV_CW / GV_CH; const cx = (bb[0] + bb[2]) / 2, cy = latc; return [cx - w / kx / 2, cy - h / 2, cx + w / kx / 2, cy + h / 2]; }
// tiff georreferenciado (EPSG:4326), RGB 8 bits ou 1 banda float32
function gvTiff(W, H, bb, data, float) {
  const spp = float ? 1 : 3, bps = float ? 32 : 8, nbytes = W * H * spp * bps / 8;
  const tags = [[256, 3, 1, W], [257, 3, 1, H], [258, 3, spp, null], [259, 3, 1, 1], [262, 3, 1, float ? 1 : 2], [273, 4, 1, 0], [277, 3, 1, spp], [278, 3, 1, H], [279, 4, 1, nbytes], [284, 3, 1, 1], [339, 3, spp, null], [33550, 12, 3, null], [33922, 12, 6, null], [34735, 3, 16, null]];
  const extra = { 258: Array(spp).fill(bps), 339: Array(spp).fill(float ? 3 : 1), 33550: [(bb[2] - bb[0]) / W, (bb[3] - bb[1]) / H, 0], 33922: [0, 0, 0, bb[0], bb[3], 0], 34735: [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326] };
  const sz = { 3: 2, 4: 4, 12: 8 }; let off = 8 + 2 + tags.length * 12 + 4; const ext = {};
  tags.forEach(t => { const n = sz[t[1]] * t[2]; if (n > 4) { ext[t[0]] = off; off += n + (n % 2); } });
  const dataOff = off, buf = new ArrayBuffer(dataOff + nbytes), v = new DataView(buf); v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, 8, true); v.setUint16(8, tags.length, true);
  tags.forEach((t, i) => { const p = 10 + i * 12; v.setUint16(p, t[0], true); v.setUint16(p + 2, t[1], true); v.setUint32(p + 4, t[2], true); const vals = extra[t[0]] || [t[0] === 273 ? dataOff : t[3]];
    const w = (q, x) => t[1] === 3 ? v.setUint16(q, x, true) : t[1] === 4 ? v.setUint32(q, x, true) : v.setFloat64(q, x, true);
    if (sz[t[1]] * t[2] > 4) vals.forEach((x, k) => w(ext[t[0]] + k * sz[t[1]], x)); else vals.forEach((x, k) => w(p + 8 + k * sz[t[1]], x)); });
  v.setUint32(10 + tags.length * 12, 0, true);
  if (float) new Float32Array(buf, dataOff, W * H).set(data); else new Uint8Array(buf, dataOff, nbytes).set(data);
  return new Blob([buf], { type: 'image/tiff' });
}
function GeoVisual({ idx, nome, downloads }) {
  const [esc, setEsc] = useState(idx.length === 1 ? 'mun' : 'ce'), [mun, setMun] = useState(idx.length === 1 ? idx[0] : null), [bac, setBac] = useState(BAC_N[0]), [prop, setProp] = useState(null);
  const [cam, setCam] = useState('rgb'), [nwi, setNwi] = useState('ndwi'), [dem, setDem] = useState('hip'), [per, setPer] = useState('s26');
  const [cmp, setCmp] = useState(false), [per2, setPer2] = useState('s25'), [cut, setCut] = useState(50), [op, setOp] = useState(100);
  const [ov, setOv] = useState({ mun: true, bac: false, dren: false, car: true, app: false, pts: true });
  const [geeImg, setGeeImg] = useState(null);
  const [gst, setGst] = useState(null), [motor, setMotor] = useState('pub'), [geeL, setGeeL] = useState({}), [gBusy, setGBusy] = useState(0), [gErr, setGErr] = useState('');
  const [ini, setIni] = useState('2026-09-01'), [fim, setFim] = useState('2026-11-30'), [nuv, setNuv] = useState(20), gSeq = useRef({});
  useEffect(() => { if (GV_AG()) gvAg('/gee/status').then(s => { setGst(s); if (s.ok) setMotor('gee'); }).catch(e => setGst({ ok: false, erro: e.message })); }, []);
  const [view, setView] = useState(null), [hov, setHov] = useState(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [tick, setTick] = useState(0);
  const cv = useRef(null), drag = useRef(null);
  const props = useMemo(() => (typeof CARP !== 'undefined' ? CARP : []).filter(p => p.lat != null && GEOVIS.pmap[p.id] != null).sort((a, b) => (a.munPt || '').localeCompare(b.munPt || '') || String(a.id).localeCompare(String(b.id))), []);
  const ms = esc === 'mun' && mun != null ? [GEO.mun[mun]] : esc === 'bac' ? GEO.mun.filter(m => BAC_OF(m.r) === bac) : GEO.mun;
  const P = esc === 'prop' && prop ? props.find(p => p.id === prop) : null, chip = P ? GEOVIS.chips[GEOVIS.pmap[P.id]] : null;
  const frame = useMemo(() => chip ? [chip[0], chip[1], chip[2], chip[3]] : esc === 'ce' ? GEOVIS.bb : gvUnion(ms.map(m => gvBBproj(m.d))), [esc, mun, bac, prop]);
  useEffect(() => { setView(gvFit(frame)); }, [frame]);
  const lay = cam === 'nwi' ? nwi : cam; // rgb | ndvi | ndwi | ndmi | dem
  const gper = p => p === 'usr' ? [ini, fim, nuv] : GV_GPER[p], gk = (p, l) => (l === 'dem' ? 'dem:' + dem : l) + '|' + (l === 'dem' ? '' : gper(p).join(','));
  const gTop = motor === 'gee' ? geeL[gk(per, lay)] : null;
  const fonte = motor === 'gee' ? (cam === 'dem' ? 'Copernicus DEM GLO-30 (COPERNICUS/DEM/GLO30) · Google Earth Engine' : 'Sentinel-2 L2A harmonizado (COPERNICUS/S2_SR_HARMONIZED) · mediana das cenas do período com máscara SCL · Google Earth Engine') : cam === 'dem' ? 'Copernicus DEM GLO-30 (ESA/Airbus) · Planetary Computer' : 'Sentinel-2 L2A (ESA Copernicus) · mosaico das cenas de menor nuvem · Planetary Computer';
  // carrega as imagens necessárias
  const need = useMemo(() => { const u = []; const st = (p, l) => GEOVIS.st[p + '|' + l]; if (cam === 'dem') { u.push(GEOVIS.st.dem); if (chip) u.push(GEOVIS.demSheets[chip[5]]); } else { for (const p of (cmp ? [per, per2] : [per]).filter(p => p !== 'usr')) { u.push(st(p, lay)); if (op < 100 && lay !== 'rgb') u.push(st(p, 'rgb')); } if (chip) u.push(GEOVIS.sheets[chip[5]]); } return [...new Set(u.filter(Boolean))]; }, [cam, lay, per, per2, cmp, op, chip]);
  useEffect(() => { let on = true; setBusy(true); Promise.all(need.map(gvLoad)).then(() => on && (setBusy(false), setTick(t => t + 1))).catch(e => on && (setBusy(false), setMsg('Não foi possível carregar a imagem: ' + e.message))); if (ov.dren) gvDren().then(() => on && setTick(t => t + 1)); return () => { on = false; }; }, [need.join('|'), ov.dren]);
  // motor Earth Engine: renderiza a vista atual (qualquer zoom, resolução nativa) a cada mudança de área, camada ou período
  useEffect(() => { if (motor !== 'gee' || !view || !(gst && gst.ok)) return; const V = view.map(v => +v.toFixed(6));
    const want = [[per, lay]]; if (cmp && lay !== 'dem') want.push([per2, lay]); if (op < 100 && lay !== 'rgb' && lay !== 'dem') want.push([per, 'rgb']);
    const t = setTimeout(() => { want.forEach(([p, l]) => { const k = gk(p, l), n = (gSeq.current[k] || 0) + 1; gSeq.current[k] = n; const [a, b, nv] = gper(p); setGBusy(c => c + 1);
      gvAg('/gee/imagem', { camada: l === 'dem' ? dem : l, ini: a, fim: b, nuvem: nv, bbox: V, largura: GV_CW, altura: GV_CH }, 'blob').then(async r => { const img = await createImageBitmap(r.blob); if (gSeq.current[k] === n) { setGeeL(o => ({ ...o, [k]: { img, bb: V, meta: r.meta } })); setGErr(''); } })
        .catch(e => setGErr('Earth Engine: ' + e.message)).finally(() => setGBusy(c => c - 1)); }); }, 450);
    return () => clearTimeout(t); }, [motor, gst, view, lay, dem, per, per2, cmp, op < 100, ini, fim, nuv]);
  const drawG = (x, V, g) => { if (!g) return; const a = toPx(V, g.bb[0], g.bb[3]), b = toPx(V, g.bb[2], g.bb[1]); x.drawImage(g.img, a[0], a[1], b[0] - a[0], b[1] - a[1]); };
  const G = (p, l) => motor === 'gee' ? geeL[gk(p, l)] : null;
  // fontes raster do período/camada: [img, bb, sx, sy, sw, sh, chave]
  const fontes = async (p, l) => { const o = []; if (l === 'dem') { const im = await gvLoad(GEOVIS.st.dem); o.push({ dem: gvDem(im, 'st', GEOVIS.bb, true), bb: GEOVIS.bb, key: 'st' }); if (chip) { const im2 = await gvLoad(GEOVIS.demSheets[chip[5]]); const sl = chip[6], cx = (sl % 4) * 96, cy = Math.floor(sl / 4) * 96; const c = document.createElement('canvas'); c.width = 96; c.height = 96; c.getContext('2d').drawImage(im2, cx, cy, 96, 96, 0, 0, 96, 96); o.push({ dem: gvDem(c, 'chip' + GEOVIS.pmap[P.id], chip, false), bb: chip, key: 'chip' }); } return o; }
    const im = await gvLoad(GEOVIS.st[p + '|' + l]); o.push({ img: im, bb: GEOVIS.bb, sx: 0, sy: 0, sw: im.naturalWidth, sh: im.naturalHeight, key: 'st|' + p + '|' + l });
    if (chip && GV_HAS[p].includes(l)) { const im2 = await gvLoad(GEOVIS.sheets[chip[5]]); const sl = chip[6]; o.push({ img: im2, bb: chip, sx: (sl % 4) * 1024 + GV_LI[l] * 256, sy: Math.floor(sl / 4) * 768 + GV_PI[p] * 256, sw: 256, sh: Math.min(256, chip[7]), key: 'ch' + chip[5] + '|' + sl + '|' + p + '|' + l }); }
    return o; };
  const toPx = (V, lon, lat) => [(lon - V[0]) / (V[2] - V[0]) * GV_CW, (V[3] - lat) / (V[3] - V[1]) * GV_CH];
  const drawSrc = (x, V, s, demProd) => { const a = toPx(V, s.bb[0], s.bb[3]), b = toPx(V, s.bb[2], s.bb[1]); if (s.dem) x.drawImage(s.dem[demProd], a[0], a[1], b[0] - a[0], b[1] - a[1]); else x.drawImage(s.img, s.sx, s.sy, s.sw, s.sh, a[0], a[1], b[0] - a[0], b[1] - a[1]); };
  const rasterOnly = async (x, V, p) => { x.fillStyle = '#20242a'; x.fillRect(0, 0, GV_CW, GV_CH); x.imageSmoothingEnabled = true;
    const k = GV_CW / (V[2] - V[0]) / (GV_KX * GV_S), sy = GV_CH / (V[3] - V[1]) / GV_S; x.save(); if (V[2] - V[0] > 0.6) { x.setTransform(k, 0, 0, sy, -(V[0] - GEO.proj.minx) * GV_KX * GV_S * k, -(GEO.proj.maxy - V[3]) * GV_S * sy); x.clip(gvCE()); x.setTransform(1, 0, 0, 1, 0, 0); } // recorta o mar só em escala regional (limites simplificados)
    try { await rasterIn(x, V, p); } finally { x.restore(); } };
  const rasterIn = async (x, V, p) => {
    const pub = p !== 'usr'; // período personalizado só existe no Earth Engine
    if (lay === 'dem') { for (const s of await fontes(p, 'dem')) drawSrc(x, V, s, dem); drawG(x, V, G(p, 'dem')); return; }
    if (op < 100 && lay !== 'rgb') { if (pub) for (const s of await fontes(p, 'rgb')) drawSrc(x, V, s); drawG(x, V, G(p, 'rgb')); }
    x.globalAlpha = op / 100; if (pub) for (const s of await fontes(p, lay)) drawSrc(x, V, s); drawG(x, V, G(p, lay)); x.globalAlpha = 1; };
  const overlays = async (x, V) => { const k = GV_CW / (V[2] - V[0]) / (GV_KX * GV_S), sy = GV_CH / (V[3] - V[1]) / GV_S; // proj → px
    const T = () => x.setTransform(k, 0, 0, sy, -(V[0] - GEO.proj.minx) * GV_KX * GV_S * k, -(GEO.proj.maxy - V[3]) * GV_S * sy);
    const clip = () => { x.save(); T(); const pth = new Path2D(); GEO.mun.forEach(m => pth.addPath(new Path2D(m.d))); x.restore(); return pth; };
    if (ov.bac) { x.save(); T(); x.lineWidth = 2.4 / k; x.strokeStyle = '#00e5ff'; GEO.rh.forEach(r => x.stroke(new Path2D(r.d))); x.restore(); }
    if (ov.mun) { x.save(); T(); x.lineWidth = 0.9 / k; x.strokeStyle = 'rgba(255,255,255,.85)'; GEO.mun.forEach(m => x.stroke(new Path2D(m.d))); x.lineWidth = 2.6 / k; x.strokeStyle = '#ffd400'; ms.length < 184 && ms.forEach(m => x.stroke(new Path2D(m.d))); x.restore(); }
    if (ov.dren && GV_DREN) { x.save(); x.strokeStyle = '#4fc3ff'; x.lineCap = 'round'; for (const s of GV_DREN) { const a = toPx(V, s[0], s[1]), b = toPx(V, s[2], s[3]); if ((a[0] < -5 && b[0] < -5) || (a[0] > GV_CW + 5 && b[0] > GV_CW + 5) || (a[1] < -5 && b[1] < -5) || (a[1] > GV_CH + 5 && b[1] > GV_CH + 5)) continue; x.lineWidth = Math.min(4, 0.6 + Math.log10(s[4]) * 0.8); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); }
      if (ov.app) { const mpp = (V[2] - V[0]) * 111320 * Math.cos((V[1] + V[3]) / 2 * Math.PI / 180) / GV_CW; x.globalAlpha = 0.35; x.strokeStyle = '#2e7d32'; x.lineWidth = Math.max(1, 60 / mpp); for (const s of GV_DREN) { const a = toPx(V, s[0], s[1]), b = toPx(V, s[2], s[3]); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); } x.globalAlpha = 1; }
      x.restore(); }
    const cods = new Set(); if (ov.car) { const ps = P ? [P] : props; ps.forEach(p => { if (p.cod) cods.add(p.cod); }); x.save(); x.lineWidth = 1.6; for (const c of cods) { const g = gvCar(c); if (!g) continue; const b0 = ATEG_CAR.IM[c]; x.strokeStyle = P && P.cod === c ? '#ff2bd6' : '#ff9f1c'; for (const pl of g) for (const r of pl) { x.beginPath(); r.forEach(([lo, la], i) => { const q = toPx(V, lo, la); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); x.stroke(); } } x.restore(); }
    if (ov.pts) { x.save(); (P ? [P] : props).forEach(p => { const q = toPx(V, p.lon, p.lat); if (q[0] < 0 || q[0] > GV_CW || q[1] < 0 || q[1] > GV_CH) return; x.fillStyle = P ? '#ff2bd6' : '#fff'; x.strokeStyle = '#000'; x.lineWidth = 1; x.beginPath(); x.arc(q[0], q[1], P ? 5 : 2.6, 0, 7); x.fill(); x.stroke(); }); x.restore(); }
    // barra de escala
    const mpp = (V[2] - V[0]) * 111320 * Math.cos((V[1] + V[3]) / 2 * Math.PI / 180) / GV_CW, nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find(v => v / mpp > 90) || 100000, w = nice / mpp;
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(12, GV_CH - 38, w + 70, 26); x.fillStyle = '#fff'; x.fillRect(20, GV_CH - 22, w, 4); x.font = '12px system-ui'; x.fillText(nice >= 1000 ? nice / 1000 + ' km' : nice + ' m', 26 + w, GV_CH - 17);
    x.font = 'bold 14px system-ui'; x.fillText('N ↑', GV_CW - 44, 26); };
  const draw = async () => { const c = cv.current; if (!c || !view) return; const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0);
    try { await rasterOnly(x, view, per);
      if (cmp && lay !== 'dem') { const o = document.createElement('canvas'); o.width = GV_CW; o.height = GV_CH; await rasterOnly(o.getContext('2d'), view, per2); const cx = GV_CW * cut / 100; x.drawImage(o, cx, 0, GV_CW - cx, GV_CH, cx, 0, GV_CW - cx, GV_CH); x.fillStyle = '#fff'; x.fillRect(cx - 1.5, 0, 3, GV_CH); x.font = 'bold 12px system-ui'; x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(8, 8, 220, 20); x.fillRect(GV_CW - 228, 8, 220, 20); x.fillStyle = '#fff'; x.fillText('◀ ' + (GV_PER[per] || ini + ' a ' + fim), 14, 22); x.fillText(GV_PER[per2] + ' ▶', GV_CW - 222, 22); }
      if (geeImg) { const a = toPx(view, geeImg.bb[0], geeImg.bb[3]), b = toPx(view, geeImg.bb[2], geeImg.bb[1]); x.globalAlpha = op / 100; x.drawImage(geeImg.img, a[0], a[1], b[0] - a[0], b[1] - a[1]); x.globalAlpha = 1; x.strokeStyle = '#00e5ff'; x.setLineDash([6, 4]); x.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); x.setLineDash([]); }
      await overlays(x, view); setMsg(m => m.startsWith('Falha') ? '' : m); } catch (e) { setMsg('Falha ao desenhar: ' + e.message); } };
  useEffect(() => { draw(); }, [geeImg, geeL, motor, view, tick, lay, dem, per, per2, cmp, cut, op, ov, prop, esc, mun, bac]);
  // interação: arrastar e zoom
  const xyLL = e => { const r = cv.current.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height; return [view[0] + fx * (view[2] - view[0]), view[3] - fy * (view[3] - view[1]), fx, fy]; };
  const zoom = (f, cx = 0.5, cy = 0.5) => setView(V => { const w = V[2] - V[0], h = V[3] - V[1], lx = V[0] + cx * w, ly = V[3] - cy * h; return [lx - cx * w * f, ly - (1 - cy) * h * f, lx + (1 - cx) * w * f, ly + cy * h * f]; });
  useEffect(() => { const c = cv.current; if (!c) return; const wh = e => { e.preventDefault(); const [, , fx, fy] = xyLL(e); zoom(e.deltaY > 0 ? 1.25 : 0.8, fx, fy); }; c.addEventListener('wheel', wh, { passive: false }); return () => c.removeEventListener('wheel', wh); }, [view]);
  const valor = async (lon, lat) => { // valor do pixel na fonte de maior resolução
    const g = G(per, lay); if (g && lay !== 'rgb' && lay !== 'dem' && lon >= g.bb[0] && lon <= g.bb[2] && lat >= g.bb[1] && lat <= g.bb[3]) { const d = gvPixels(g.img, 'gee|' + gk(per, lay) + '|' + g.bb.join(',')), i = Math.min(d.width - 1, Math.floor((lon - g.bb[0]) / (g.bb[2] - g.bb[0]) * d.width)), j = Math.min(d.height - 1, Math.floor((g.bb[3] - lat) / (g.bb[3] - g.bb[1]) * d.height)), q = 4 * (j * d.width + i);
      if (d.data[q + 3] === 0) return 'sem pixel válido no período'; const I = GV_IDX[lay], t = gvInv(I.cm, d.data[q], d.data[q + 1], d.data[q + 2]); if (t != null) return I.n.split(' ')[0] + ' ≈ ' + nf(I.r[0] + t * (I.r[1] - I.r[0]), 2) + ' (Earth Engine)'; }
    const ss = await fontes(per, lay); for (const s of ss.slice().reverse()) { if (lon < s.bb[0] || lon > s.bb[2] || lat < s.bb[1] || lat > s.bb[3]) continue;
      if (s.dem) { const i = Math.floor((lon - s.bb[0]) / (s.bb[2] - s.bb[0]) * s.dem.W), j = Math.floor((s.bb[3] - lat) / (s.bb[3] - s.bb[1]) * s.dem.H), k = j * s.dem.W + i; const z = s.dem.z[k]; if (z !== z) return null; return 'altitude ' + nf(z, 0) + ' m · declividade ' + nf(s.dem.sl[k], 1) + '% · vertente ' + GV_ASP[Math.round(s.dem.as[k] / 45) % 8][0] + (s.key === 'st' ? ' (MDE ~600 m)' : ' (MDE 30 m)'); }
      if (lay === 'rgb') return s.key.startsWith('ch') ? 'Sentinel-2 10 m' : 'mosaico ~300 m';
      const d = gvPixels(s.img, s.key + '#px', [s.sx, s.sy, s.sw, s.sh]), i = Math.min(s.sw - 1, Math.floor((lon - s.bb[0]) / (s.bb[2] - s.bb[0]) * s.sw)), j = Math.min(s.sh - 1, Math.floor((s.bb[3] - lat) / (s.bb[3] - s.bb[1]) * s.sh)), p = 4 * (j * d.width + i);
      const I = GV_IDX[lay], t = gvInv(I.cm, d.data[p], d.data[p + 1], d.data[p + 2]); return t == null ? null : I.n.split(' ')[0] + ' ≈ ' + nf(I.r[0] + t * (I.r[1] - I.r[0]), 2) + (s.key.startsWith('ch') ? ' (10 m)' : ' (~300 m)'); }
    return null; };
  const onMove = async e => { if (!view) return; const [lon, lat] = xyLL(e); if (drag.current) { const d = drag.current, r = cv.current.getBoundingClientRect(); const dx = (e.clientX - d.x) / r.width * (d.V[2] - d.V[0]), dy = (e.clientY - d.y) / r.height * (d.V[3] - d.V[1]); setView([d.V[0] - dx, d.V[1] + dy, d.V[2] - dx, d.V[3] + dy]); return; }
    const v = await valor(lon, lat).catch(() => null); setHov({ lon, lat, v }); };
  // exportações
  const salvar = async (filename, data) => { if (!downloads) { setMsg('Downloads indisponíveis nesta visualização.'); return; } try { await downloads.save({ filename, data }); setMsg('Arquivo salvo: ' + filename); } catch (e) { setMsg(e.code === 'declined' ? 'Download cancelado.' : 'Não foi possível salvar.'); } };
  const nomeArq = () => sigNm(esc === 'prop' && P ? 'ateg-' + P.id : esc === 'ce' ? 'ceara' : esc === 'bac' ? bac : GEO.mun[mun].n) + '-' + (lay === 'dem' ? 'mde-' + dem : lay + '-' + per);
  const titulo = () => (lay === 'dem' ? GV_DEM[dem] : lay === 'rgb' ? 'Satélite (cor natural)' : GV_IDX[lay].n) + ' · ' + (esc === 'prop' && P ? 'Propriedade ATeG ' + P.id + ' (' + P.munPt + ')' : esc === 'ce' ? 'Ceará' : esc === 'bac' ? 'Bacia ' + bac : GEO.mun[mun].n);
  const exPNG = () => cv.current.toBlob(b => salvar(nomeArq() + '.png', b), 'image/png');
  const exTIF = async () => { const V = view, W = GV_CW, H = GV_CH;
    if (motor === 'gee') { const cm = lay === 'dem' ? (dem === 'hip' || dem === 'som' ? 'alt' : dem) : lay, [a, b, nv] = gper(per), larg = (V[2] - V[0]) * 111320 * Math.cos((V[1] + V[3]) / 2 * Math.PI / 180), alt = (V[3] - V[1]) * 110574;
      const nat = ['rgb', 'ndvi', 'ndwi'].includes(cm) ? 10 : cm === 'ndmi' ? 20 : 30, escala = Math.max(nat, Math.ceil(Math.sqrt(larg * alt / 12e6)));
      setMsg('Gerando GeoTIFF com valores no Earth Engine (' + escala + ' m)…'); try { const r = await gvAg('/gee/geotiff', { camada: cm, ini: a, fim: b, nuvem: nv, bbox: V.map(v => +v.toFixed(6)), escala_m: escala }, 'blob'); return salvar(r.nome || nomeArq() + '.tif', r.blob); } catch (e) { setMsg('Earth Engine: ' + e.message); return; } }
    if (lay === 'dem') { const ss = await fontes(per, 'dem'), z = new Float32Array(W * H).fill(-9999); for (const s of ss) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const lon = V[0] + (i + 0.5) / W * (V[2] - V[0]), lat = V[3] - (j + 0.5) / H * (V[3] - V[1]); if (lon < s.bb[0] || lon > s.bb[2] || lat < s.bb[1] || lat > s.bb[3]) continue; const a = Math.floor((lon - s.bb[0]) / (s.bb[2] - s.bb[0]) * s.dem.W), b = Math.floor((s.bb[3] - lat) / (s.bb[3] - s.bb[1]) * s.dem.H), v = s.dem.z[b * s.dem.W + a]; if (v === v) z[j * W + i] = v; }
      return salvar(nomeArq().replace(/-mde-.*/, '-altitude-m') + '.tif', gvTiff(W, H, V, z, true)); }
    const o = document.createElement('canvas'); o.width = W; o.height = H; const x = o.getContext('2d'); await rasterOnly(x, V, per); const d = x.getImageData(0, 0, W, H).data, rgb = new Uint8Array(W * H * 3); for (let k = 0; k < W * H; k++) { rgb[3 * k] = d[4 * k]; rgb[3 * k + 1] = d[4 * k + 1]; rgb[3 * k + 2] = d[4 * k + 2]; }
    salvar(nomeArq() + '.tif', gvTiff(W, H, V, rgb, false)); };
  const exPDF = () => { const J = window.jspdf && window.jspdf.jsPDF; if (!J) { setMsg('Gerador de PDF indisponível.'); return; } const doc = new J({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(13); doc.text(titulo(), 12, 12); doc.setFontSize(8.5); doc.text(doc.splitTextToSize(legTxt() + ' · Fonte: ' + fonte + ' · ' + (lay === 'dem' ? 'MDE 30 m (propriedade) e ~600 m (estado)' : GV_PER[per] + (cmp ? ' × ' + GV_PER[per2] : '')) + ' · Enquadramento: ' + view.map(v => v.toFixed(4)).join(', ') + ' (EPSG:4326) · Gerado em ' + new Date().toLocaleString('pt-BR') + ' · Plataforma de Inteligência Hídrica e Desenvolvimento Econômico do Ceará (CIIAGRO/SENAR)', 270), 12, 18);
    doc.addImage(cv.current.toDataURL('image/jpeg', 0.92), 'JPEG', 12, 30, 240, 180); salvar(nomeArq() + '.pdf', doc.output('blob')); };
  const legTxt = () => lay === 'rgb' ? 'Composição de cores naturais B4/B3/B2' : lay === 'dem' ? (dem === 'dec' ? 'Declividade: ' + GV_DECC.map(c => c[2]).join('; ') : dem === 'asp' ? 'Orientação: ' + GV_ASP.map(a => a[0]).join(', ') + ' (cinza = plano < 2%)' : dem === 'hip' ? 'Hipsometria (altitude, m) com sombreamento' : 'Relevo sombreado (sol a 315°, 45°)') : GV_IDX[lay].n + ' = ' + GV_IDX[lay].f + '; escala ' + GV_IDX[lay].r.join(' a ');
  const Seg = ({ v, set, opts }) => html`<div class="seg" style=${{ display: 'flex', flexWrap: 'wrap' }}>${opts.map(([k, l, s]) => html`<button key=${k} aria-pressed=${v === k} onClick=${() => set(k)} title=${s || ''}>${l}${s ? html`<small style=${{ display: 'block', fontSize: 10.5, opacity: .75 }}>${s}</small>` : ''}</button>`)}</div>`;
  const leg = lay === 'rgb' ? null : lay === 'dem' ? (dem === 'dec' ? GV_DECC.map(c => [c[1], c[2]]) : dem === 'asp' ? GV_ASP.map(a => [a[1], a[0]]).concat([['#c8c8c8', 'plano']]) : null) : null;
  const demR = useMemo(() => { if (lay !== 'dem') return null; const c = GV_DEMC.get(chip ? 'chip' + GEOVIS.pmap[P.id] : 'st'); return c ? [c.r0, c.r1] : null; }, [lay, tick, prop]);
  return html`<div style=${{ display: 'grid', gap: 10 }}>
    <div class="grid" style=${{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,240px),1fr))', gap: 10, alignItems: 'end' }}>
      <div><span class="sub">Área de interesse</span>${html`<${Seg} v=${esc} set=${v => { setEsc(v); if (v === 'mun' && mun == null) setMun(idx[0]); if (v === 'prop' && !prop && props[0]) setProp(props[0].id); }} opts=${[['ce', 'Ceará'], ['bac', 'Bacia'], ['mun', 'Município'], ['prop', 'Propriedade ATeG']]} />`}</div>
      ${esc === 'bac' && html`<label class="f"><span>Bacia hidrográfica</span><select value=${bac} onChange=${e => setBac(e.target.value)}>${BAC_N.map(b => html`<option key=${b} value=${b}>${b}</option>`)}</select></label>`}
      ${esc === 'mun' && html`<label class="f"><span>Município</span><select value=${mun ?? ''} onChange=${e => setMun(+e.target.value)}>${GEO.mun.map((m, i) => [m, i]).sort((a, b) => a[0].n.localeCompare(b[0].n)).map(([m, i]) => html`<option key=${i} value=${i}>${m.n}</option>`)}</select></label>`}
      ${esc === 'prop' && html`<label class="f"><span>Propriedade ATeG (código · município · atividade · CAR)</span><select value=${prop || ''} onChange=${e => setProp(e.target.value)}>${props.map(p => html`<option key=${p.id} value=${p.id}>${p.id} · ${p.munPt} · ${p.atv}${p.cod ? ' · CAR' : ' · sem CAR'}</option>`)}</select></label>`}
    </div>
    ${GV_AG() && html`<div class="row" style=${{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}><span class="sub">Motor das imagens</span><${Seg} v=${motor} set=${v => (v === 'pub' || (gst && gst.ok)) && setMotor(v)} opts=${[['gee', 'Google Earth Engine', gst ? (gst.ok ? 'tempo real · projeto ' + gst.projeto : 'não conectado') : 'verificando…'], ['pub', 'Mosaicos publicados', 'Planetary Computer, ~300 m']]} />
      ${motor === 'gee' && html`<span class="pill" style=${{ fontSize: 11.5 }}><i class="dot" style=${{ background: gBusy ? '#fdae61' : gErr ? '#d73027' : '#1a9850' }}></i>${gBusy ? 'processando no Earth Engine…' : gErr ? 'erro' : 'atualizado'}</span>`}</div>`}
    ${gErr && motor === 'gee' && html`<div class="note" role="status" style=${{ margin: 0, color: 'var(--warn)' }}>${gErr}</div>`}
    <div><span class="sub">Camada</span>${html`<${Seg} v=${cam} set=${setCam} opts=${[['rgb', 'Satélite normal', 'imagem RGB'], ['ndvi', 'NDVI', 'vegetação e vigor'], ['dem', 'DEM', 'elevação e relevo'], ['nwi', 'NWI', 'umidade e água']]} />`}</div>
    <div class="row" style=${{ gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
      ${cam === 'nwi' && html`<${Seg} v=${nwi} set=${setNwi} opts=${[['ndwi', 'NDWI · água superficial (B3, B8)'], ['ndmi', 'NDMI · umidade da vegetação e do solo (B8, B11)']]} />`}
      ${cam === 'dem' && html`<${Seg} v=${dem} set=${setDem} opts=${Object.entries(GV_DEM)} />`}
      ${cam !== 'dem' && html`<label class="f"><span>Período de aquisição</span><select value=${per} onChange=${e => setPer(e.target.value)}>${Object.entries(GV_PER).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}${motor === 'gee' && html`<option value="usr">Período personalizado (Earth Engine)</option>`}</select></label>
        ${motor === 'gee' && per === 'usr' && html`<label class="f"><span>Data inicial</span><input type="date" min="2017-03-28" value=${ini} onChange=${e => setIni(e.target.value)} /></label><label class="f"><span>Data final</span><input type="date" value=${fim} onChange=${e => setFim(e.target.value)} /></label><label class="f" style=${{ minWidth: 140 }}><span>Nuvens até ${nuv}%</span><input type="range" min="5" max="80" step="5" value=${nuv} onChange=${e => setNuv(+e.target.value)} /></label>`}
        <label class="chk"><input type="checkbox" checked=${cmp} onChange=${e => setCmp(e.target.checked)} /> Comparar com</label>
        ${cmp && html`<select value=${per2} onChange=${e => setPer2(e.target.value)} aria-label="Segundo período">${Object.entries(GV_PER).filter(([k]) => k !== per).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select>
          <label class="f" style=${{ minWidth: 160 }}><span>Cortina: ${cut}%</span><input type="range" min="0" max="100" value=${cut} onInput=${e => setCut(+e.target.value)} /></label>`}
        ${lay !== 'rgb' && html`<label class="f" style=${{ minWidth: 160 }}><span>Opacidade sobre o RGB: ${op}%</span><input type="range" min="0" max="100" step="5" value=${op} onInput=${e => setOp(+e.target.value)} /></label>`}`}
    </div>
    <div class="row" style=${{ gap: 12, flexWrap: 'wrap', fontSize: 12.5 }}>Sobreposições: ${[['mun', 'Limites municipais'], ['bac', 'Regiões hidrográficas'], ['dren', 'Drenagem (MDE)'], ['app', 'APP 30 m de cursos d’água (estimada)'], ['car', 'Perímetros CAR'], ['pts', 'Propriedades ATeG']].map(([k, l]) => html`<label key=${k} class="chk"><input type="checkbox" checked=${ov[k]} onChange=${e => setOv(o => ({ ...o, [k]: e.target.checked, ...(k === 'app' && e.target.checked ? { dren: true } : {}) }))} /> ${l}</label>`)}</div>
    <div style=${{ position: 'relative' }}>
      <canvas ref=${cv} width=${GV_CW} height=${GV_CH} style=${{ width: '100%', height: 'auto', display: 'block', borderRadius: 6, background: '#20242a', cursor: drag.current ? 'grabbing' : 'grab', touchAction: 'none' }} role="img" aria-label=${titulo()}
        onPointerDown=${e => { drag.current = { x: e.clientX, y: e.clientY, V: view }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerUp=${() => { drag.current = null; }} onPointerMove=${onMove} onPointerLeave=${() => setHov(null)} />
      <div style=${{ position: 'absolute', right: 8, top: 36, display: 'grid', gap: 4 }}>${[['+', () => zoom(0.7)], ['−', () => zoom(1.4)], ['⤢', () => setView(gvFit(frame))]].map(([t, f]) => html`<button key=${t} class="btn" style=${{ padding: '2px 9px', fontSize: 15 }} onClick=${f} aria-label=${t === '+' ? 'Aproximar' : t === '−' ? 'Afastar' : 'Reenquadrar'}>${t}</button>`)}</div>
      ${(busy || (motor === 'gee' && gBusy > 0)) && html`<div style=${{ position: 'absolute', left: 12, top: 12, background: 'rgba(0,0,0,.6)', color: '#fff', padding: '3px 8px', borderRadius: 4, fontSize: 12 }}>${motor === 'gee' && gBusy > 0 ? 'Processando no Earth Engine…' : 'Carregando imagem…'}</div>`}
      <div style=${{ position: 'absolute', right: 8, bottom: 8, background: 'rgba(0,0,0,.6)', color: '#fff', padding: '3px 8px', borderRadius: 4, fontSize: 11.5, fontFamily: 'var(--font-m)' }}>${hov ? `${Math.abs(hov.lat).toFixed(5)}° S · ${Math.abs(hov.lon).toFixed(5)}° O${hov.v ? ' · ' + hov.v : ''}` : 'mova o cursor sobre o mapa'}</div></div>
    <div class="grid" style=${{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', gap: 12, fontSize: 12.5 }}>
      <div><b>Legenda · ${lay === 'dem' ? GV_DEM[dem] : lay === 'rgb' ? 'Satélite (cor natural)' : GV_IDX[lay].n}</b>
        ${lay !== 'rgb' && lay !== 'dem' && html`<div style=${{ height: 12, borderRadius: 3, margin: '6px 0 2px', background: 'linear-gradient(90deg,' + GV_CM[GV_IDX[lay].cm].join(',') + ')' }}></div><div class="row" style=${{ justifyContent: 'space-between', fontSize: 11 }}><span>${nf(GV_IDX[lay].r[0], 1)}</span><span>${nf((GV_IDX[lay].r[0] + GV_IDX[lay].r[1]) / 2, 2)}</span><span>${nf(GV_IDX[lay].r[1], 2)}</span></div>
          <div style=${{ fontSize: 11.5, color: 'var(--muted)' }}>${GV_IDX[lay].f} · ${GV_IDX[lay].cls.map(c => c[0] + ': ' + c[1]).join(' · ')}</div>`}
        ${lay === 'dem' && (dem === 'hip' || dem === 'som') && html`<div style=${{ height: 12, borderRadius: 3, margin: '6px 0 2px', background: dem === 'hip' ? 'linear-gradient(90deg,' + GV_HIP.join(',') + ')' : 'linear-gradient(90deg,#262626,#fff)' }}></div>${dem === 'hip' && demR && html`<div class="row" style=${{ justifyContent: 'space-between', fontSize: 11 }}><span>${nf(demR[0], 0)} m</span><span>${nf(demR[1], 0)} m</span></div>`}`}
        ${leg && html`<div class="row" style=${{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>${leg.map(([c, l]) => html`<span key=${l}><i class="dot" style=${{ background: c }}></i>${l}</span>`)}</div>`}
        ${lay === 'rgb' && html`<div style=${{ color: 'var(--muted)' }}>Bandas B4 (vermelho), B3 (verde) e B2 (azul), 10 m. Identifica estradas, edificações, vegetação, corpos d’água e áreas agrícolas.</div>`}</div>
      <div><b>Fonte e data</b><div style=${{ color: 'var(--muted)' }}>${fonte}. ${motor === 'gee' ? html`${lay === 'dem' ? 'MDE de superfície 30 m (2011–2015). ' : (per === 'usr' ? ini + ' a ' + fim : GV_PER[per]) + (cmp ? ' × ' + GV_PER[per2] : '') + ' · nuvens até ' + gper(per)[2] + '% por cena. '}${gTop ? html`Renderizado agora: ${gTop.meta.cenas != null ? gTop.meta.cenas + ' cenas' + ((gTop.meta.datas || []).length ? ' (' + gTop.meta.datas[0].split('-').reverse().join('/') + ' a ' + gTop.meta.datas[gTop.meta.datas.length - 1].split('-').reverse().join('/') + ')' : '') + ' · ' : ''}pixel exibido ≈ ${nf(Math.max(10, (view[2] - view[0]) * 111320 * Math.cos((view[1] + view[3]) / 2 * Math.PI / 180) / GV_CW), 0)} m (nativo ${lay === 'dem' ? 30 : 10} m; aproxime para ver o detalhe).` : 'Processando no Earth Engine…'}` : ''}${motor === 'gee' ? '' : html`${lay === 'dem' ? 'MDE de superfície, 30 m (estático, 2011–2015).' : GV_PER[per] + (cmp ? ' × ' + GV_PER[per2] : '') + ': mosaico pixel a pixel das cenas de menor cobertura de nuvens (limite de ' + (per === 'c26' ? 30 : 10) + '%).'} ${chip && lay !== 'dem' && !GV_HAS[per].includes(lay) ? 'Nesta propriedade, o recorte de 10 m existe só para ' + Object.entries(GV_HAS).map(([k, v]) => GV_PER[k].split(' (')[0] + ': ' + v.join(', ').toUpperCase()).join('; ') + '; aqui aparece o mosaico estadual. ' : ''}Resolução exibida: ${chip ? '10 m na janela da propriedade (' + (chip[4] >= 14 ? '~10' : chip[4] === 13 ? '~19' : chip[4] === 12 ? '~38' : '~76') + ' m de pixel para o tamanho do imóvel) e ~300 m fora dela' : '~300 m (mosaico estadual); detalhe de 10 m na escala Propriedade ATeG'}. Gerado em ${GEOVIS.gerado}.`}</div></div>
      <div><b>Exportar o mapa</b><div class="row" style=${{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}><button class="btn" onClick=${exPNG}>PNG</button><button class="btn" onClick=${exTIF}>GeoTIFF${lay === 'dem' ? ' (altitude, float32)' : ' (RGB)'}</button><button class="btn" onClick=${exPDF}>PDF</button></div>
        <div style=${{ color: 'var(--muted)', fontSize: 11.5, marginTop: 4 }}>GeoTIFF em EPSG:4326 com o enquadramento atual. Para índices, o arquivo leva as cores; valores contínuos do NDVI/NDWI/NDMI saem do ETL ou do Earth Engine.</div>${msg && html`<div class="note" role="status" style=${{ margin: '4px 0 0' }}>${msg}</div>`}</div></div>
    <${GvGee} view=${view} camada=${lay === 'dem' ? dem : lay} esc=${esc} P=${P} ms=${ms} geeImg=${geeImg} setGeeImg=${setGeeImg} downloads=${downloads} st=${gst} setSt=${setGst} per=${gper(per)} />
    <${GeeIntegracao} st=${gst} downloads=${downloads} />
    <div class="note" style=${{ margin: 0 }}>APP estimada: faixa de 30 m em cada margem da drenagem derivada do MDE (~830 m), para triagem; a APP legal depende da largura do rio e de nascentes e veredas. Reserva Legal: a consulta pública do SICAR não traz o polígono da RL; o mínimo legal (20% do imóvel no Ceará) aparece no módulo ATeG × CAR. Recortes de 10 m existem para as ${GEOVIS.chips.length} janelas que cobrem as ${Object.keys(GEOVIS.pmap).length} propriedades ATeG com coordenada; para outras áreas a 10 m, use o gerador de script do Earth Engine (Território › Earth Engine).</div>
  </div>`;
}

/* ---------- Google Earth Engine em tempo real (via agente local CIIAGRO_QGIS) ---------- */
const GV_AG = () => (typeof window !== 'undefined' && window.__AGENTE_QGIS && window.__AGENTE_QGIS.token) ? window.__AGENTE_QGIS : null;
async function gvAg(path, body, tipo, metodo) {
  const A = GV_AG(); const r = await fetch((A.base || '') + path, { method: metodo || (body ? 'POST' : 'GET'), headers: { Authorization: 'Bearer ' + A.token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { let d = ''; try { d = (await r.json()).detail; } catch (e) { } throw new Error(d || ('HTTP ' + r.status)); }
  return tipo === 'blob' ? { blob: await r.blob(), meta: JSON.parse(r.headers.get('X-GEE-Meta') || '{}'), nome: ((r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] } : r.json();
}
const gvRingsMun = m => m.d.split('M').filter(Boolean).map(seg => { const n = seg.replace(/Z/g, '').match(/-?\d+(\.\d+)?/g).map(Number), o = []; for (let i = 0; i < n.length; i += 2) o.push(gvP2LL(n[i], n[i + 1]).map(v => +v.toFixed(5))); if (o.length && (o[0][0] !== o[o.length - 1][0] || o[0][1] !== o[o.length - 1][1])) o.push(o[0]); return o; });
function gvArea(esc, P, ms) {
  if (esc === 'prop' && P) { if (P.cod && gvCar(P.cod)) return { geojson: { type: 'MultiPolygon', coordinates: gvCar(P.cod).map(pl => pl.map(r => { const o = r.map(q => [+q[0].toFixed(6), +q[1].toFixed(6)]); if (o[0][0] !== o[o.length - 1][0] || o[0][1] !== o[o.length - 1][1]) o.push(o[0]); return o; })) }, nome: 'imóvel CAR da propriedade ' + P.id };
    const d = 0.0045; return { bbox: [P.lon - d, P.lat - d, P.lon + d, P.lat + d], nome: 'janela de ~1 km na propriedade ' + P.id + ' (sem CAR)' }; }
  if (esc === 'ce') return { bbox: GEOVIS.bb, nome: 'Ceará (retângulo envolvente)' };
  return { geojson: { type: 'MultiPolygon', coordinates: ms.flatMap(m => gvRingsMun(m).map(r => [r])) }, nome: esc === 'bac' ? 'bacia (' + ms.length + ' municípios)' : ms[0].n };
}
function GvGee({ view, camada, esc, P, ms, geeImg, setGeeImg, downloads, st, setSt, per }) {
  const A = GV_AG();
  const [ini, fim0, nuv] = per, fim = fim0;
  const [res, setRes] = useState(null), [ser, setSer] = useState(null), [tl, setTl] = useState(''), [msg, setMsg] = useState(''), [run, setRun] = useState('');
  const go = async (k, fn) => { setRun(k); setMsg(''); try { await fn(); } catch (e) { setMsg('Earth Engine: ' + e.message); } setRun(''); };
  const corpo = () => ({ camada, ini, fim, nuvem: nuv, bbox: view.map(v => +v.toFixed(6)), largura: 960, altura: 720 });
  const estat = () => go('est', async () => { const ar = gvArea(esc, P, ms); const { nome, ...area } = ar; const r = await gvAg('/gee/estatisticas', { camada: camada === 'rgb' ? 'ndvi' : camada, ini, fim, nuvem: nuv, area }); setRes({ ...r, nome }); });
  const serie = () => go('ser', async () => { const ar = gvArea(esc, P, ms); const { nome, ...area } = ar; const r = await gvAg('/gee/serie', { camada: ['ndwi', 'ndmi'].includes(camada) ? camada : 'ndvi', area, ano_ini: 2019, ano_fim: +fim.slice(0, 4), nuvem: 40 }); setSer({ ...r, nome }); });
  const salvar = async (nome, data) => { if (downloads) { try { await downloads.save({ filename: nome, data }); setMsg('Arquivo salvo: ' + nome); } catch (e) { setMsg('Download cancelado.'); } } else { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = nome; a.click(); setMsg('Arquivo baixado: ' + nome); } };
  const tif = () => go('tif', async () => { const r = await gvAg('/gee/geotiff', corpo(), 'blob'); await salvar(r.nome || 'gee.tif', r.blob); });
  const pac = () => go('pac', async () => { const r = await gvAg('/gee/pacote', corpo()); await salvar('gee_pacote_' + camada + '.json', new Blob([JSON.stringify(r)], { type: 'application/json' })); });
  const tiles = () => go('tl', async () => { const r = await gvAg('/gee/tiles', { camada, ini, fim, nuvem: nuv }); setTl(r.url); });
  const importar = async e => { const f = e.target.files[0]; if (!f) return; try { const p = JSON.parse(await f.text()); if (p.tipo !== 'ciiagro-gee-pacote') throw new Error('arquivo não é um pacote do Earth Engine'); const bl = await (await fetch('data:image/png;base64,' + p.png_base64)).blob(); setGeeImg({ img: await createImageBitmap(bl), bb: p.meta.bbox, meta: p.meta }); setMsg('Pacote carregado: ' + p.meta.camada + ' · ' + (p.meta.periodo || []).join(' a ')); } catch (er) { setMsg('Não foi possível ler o pacote: ' + er.message); } e.target.value = ''; };
  const B = (k, t, f, dis) => html`<button class="btn" disabled=${!!run || dis} onClick=${f}>${run === k ? 'Processando…' : t}</button>`;
  const fx = v => v == null ? '—' : typeof v === 'number' ? nf(v, Math.abs(v) < 10 ? 3 : 1) : String(v);
  return html`<div class="card" style=${{ margin: 0, padding: 12, display: 'grid', gap: 8, border: '1px solid var(--line)' }}>
    <div class="row" style=${{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}><b style=${{ fontSize: 13.5 }}>Google Earth Engine · análises do polígono</b>
      <span class="pill" style=${{ fontSize: 11.5 }}><i class="dot" style=${{ background: A && st && st.ok ? '#1a9850' : '#d73027' }}></i>${!A ? 'plataforma publicada: sem conexão direta' : !st ? 'verificando…' : st.ok ? 'conectado · projeto ' + st.projeto + ' · ' + st.modo : 'agente sem Earth Engine'}</span></div>
    ${!A && html`<div style=${{ fontSize: 12.5, color: 'var(--muted)' }}>O navegador bloqueia chamadas da página publicada a serviços externos. A conexão com a API do Earth Engine roda no <b>agente local CIIAGRO_QGIS</b>: autentique uma vez (<code>autenticar_gee.bat</code>), informe o projeto Google Cloud em <code>config/agente.json</code> e abra a plataforma por <code>iniciar_agente.bat</code> (http://127.0.0.1:8765/app). Lá o mapa passa a ser renderizado pelo Earth Engine em qualquer zoom e período, e este painel calcula estatísticas e séries no polígono do CAR e exporta GeoTIFF com valores. Aqui, você pode carregar um pacote gerado pelo agente:</div>
      <label class="btn" style=${{ width: 'fit-content', cursor: 'pointer' }}>Importar pacote do Earth Engine (.json)<input type="file" accept=".json,application/json" style=${{ display: 'none' }} onChange=${importar} /></label>`}
    ${A && st && !st.ok && html`<div class="note" style=${{ margin: 0, color: 'var(--warn)' }}>${st.erro || 'Earth Engine não conectado.'} ${B('con', 'Tentar conectar', () => go('con', async () => setSt(await gvAg('/gee/conectar', {}))))}</div>`}
    ${A && st && st.ok && html`<div style=${{ fontSize: 12.5, color: 'var(--muted)' }}>Análises no Earth Engine para a área de interesse e o período selecionados acima (${ini} a ${fim}, nuvens até ${nuv}%). O mapa já é renderizado pelo Earth Engine quando o motor está nessa opção.</div>
      <div class="row" style=${{ gap: 6, flexWrap: 'wrap' }}>${B('est', 'Estatísticas do polígono', estat, camada === 'som')}${B('ser', 'Série mensal do índice', serie)}${B('tif', 'GeoTIFF com valores', tif)}${B('pac', 'Pacote para a plataforma publicada', pac)}${B('tl', 'URL de tiles (QGIS)', tiles)}</div>`}
    ${geeImg && html`<div style=${{ fontSize: 12, color: 'var(--muted)' }}>Camada do Earth Engine no mapa (contorno tracejado): ${geeImg.meta.camada} · ${(geeImg.meta.periodo || []).join(' a ')}${geeImg.meta.cenas != null ? ' · ' + geeImg.meta.cenas + ' cenas' : ''} · gerada em ${geeImg.meta.gerado || '—'}. <button class="btn" style=${{ padding: '1px 8px' }} onClick=${() => setGeeImg(null)}>Remover</button></div>`}
    ${res && html`<div style=${{ fontSize: 12.5 }}><b>Estatísticas · ${res.nome}</b> (${res.camada}, ${Array.isArray(res.periodo) ? res.periodo.join(' a ') : res.periodo}, ${res.escala_m} m, ${nf(res.area_poligono_ha, 1)} ha${res.cenas != null ? ', ' + res.cenas + ' cenas' : ''})
      <div class="scroll-x"><table class="tbl" style=${{ fontSize: 12 }}><tbody><tr>${Object.entries(res.estatisticas || {}).map(([k, v]) => html`<td key=${k}><span style=${{ color: 'var(--muted)' }}>${k.replace(/^[^_]+_/, '')}</span><br /><b class="num">${fx(v)}</b></td>`)}</tr></tbody></table></div>
      ${(res.classes || []).length > 0 && html`<div class="row" style=${{ gap: 10, flexWrap: 'wrap', marginTop: 4 }}>${res.classes.map((c, i) => html`<span key=${i}>${c.de == null ? '< ' + nf(c.ate, 2) : c.ate == null ? '≥ ' + nf(c.de, 2) : nf(c.de, 2) + ' a ' + nf(c.ate, 2)}: <b>${nf(c.area_ha, 1)} ha</b></span>`)}</div>`}</div>`}
    ${ser && html`<div style=${{ fontSize: 12.5 }}><b>Série mensal · ${ser.camada.toUpperCase()} · ${ser.nome}</b>${(() => { const S = ser.serie.filter(r => r.valor != null); if (S.length < 2) return html`<div>Poucos meses com imagem válida.</div>`; const W = 640, H = 150, x = i => 30 + i / (ser.serie.length - 1) * (W - 40), vs = S.map(r => r.valor), y0 = Math.min(...vs), y1 = Math.max(...vs), y = v => H - 20 - (v - y0) / ((y1 - y0) || 1) * (H - 30);
        return html`<svg viewBox=${`0 0 ${W} ${H}`} style=${{ width: '100%', height: 'auto' }} role="img" aria-label="Série mensal do índice"><path d=${ser.serie.map((r, i) => r.valor == null ? '' : (i && ser.serie[i - 1].valor != null ? 'L' : 'M') + x(i) + ',' + y(r.valor)).join('')} fill="none" stroke="#2E7D32" stroke-width="1.8" /><path d=${ser.serie.map((r, i) => r.media_historica == null ? '' : (i && ser.serie[i - 1].media_historica != null ? 'L' : 'M') + x(i) + ',' + y(r.media_historica)).join('')} fill="none" stroke="#999" stroke-dasharray="4 3" />${ser.serie.filter((r, i) => i % 12 === 0).map(r => html`<text key=${r.mes} x=${x(ser.serie.indexOf(r))} y=${H - 4} font-size="10" fill="var(--muted)">${r.mes.slice(0, 4)}</text>`)}<text x="2" y=${y(y1) + 4} font-size="10" fill="var(--muted)">${nf(y1, 2)}</text><text x="2" y=${y(y0)} font-size="10" fill="var(--muted)">${nf(y0, 2)}</text></svg>
          <div class="legend"><span><i class="sw" style=${{ background: '#2E7D32' }}></i>mensal</span><span><i class="sw" style=${{ background: '#999' }}></i>média histórica do mês</span>${(() => { const u = S[S.length - 1]; return u.anomalia != null ? html`<span>último mês ${u.mes}: anomalia ${u.anomalia >= 0 ? '+' : ''}${nf(u.anomalia, 3)}</span>` : ''; })()}</div>`; })()}</div>`}
    ${tl && html`<div style=${{ fontSize: 12 }}><b>Tiles XYZ (válidos por algumas horas):</b> <code style=${{ wordBreak: 'break-all' }}>${tl}</code></div>`}
    ${msg && html`<div class="note" role="status" style=${{ margin: 0 }}>${msg}</div>`}
  </div>`;
}

/* ---------- Integração da plataforma com o Earth Engine: recalcula os produtos de satélite ---------- */
const GEE_INT_PROD = [
  ['geosat', 'NDVI e relevo dos 184 municípios', 'Inteligência › NDVI e relevo, IVHE, cruzamentos e contexto da IA', 'Sentinel-2 (mediana por estação, 2019–2026) + Copernicus DEM, estatística zonal na malha IBGE'],
  ['acudes', 'Espelho d’água dos açudes', 'Laboratório › Monitoramento por satélite (Castanhão, Orós, Banabuiú)', 'Sentinel-2, NDWI + limiar de Otsu, maior corpo d’água vetorizado'],
  ['dren_rmf', 'Drenagem · Região Metropolitana', 'Drenagem IA + BIM (RMF)', 'MDE Copernicus, uso do solo Dynamic World e cor verdadeira Sentinel-2 na grade do motor'],
  ['dren_ce', 'Drenagem · Ceará', 'Drenagem IA + BIM (Ceará) e rede de drenagem do visualizador', 'MDE Copernicus e uso do solo Dynamic World na grade estadual']];
function GeeIntegracao({ st, downloads }) {
  const A = GV_AG(), ok = A && st && st.ok, ano = new Date().getFullYear();
  const [res, setRes] = useState(null), [tar, setTar] = useState(null), [msg, setMsg] = useState(''), [anoA, setAnoA] = useState(Math.min(2026, ano)), [feito, setFeito] = useState(false);
  const carregar = () => ok && gvAg('/gee/integracao').then(r => setRes(r.produtos)).catch(() => { });
  useEffect(() => { carregar(); }, [ok]);
  useEffect(() => { if (!tar || tar.estado !== 'executando') return; const t = setTimeout(() => gvAg('/gee/tarefa/' + tar.id).then(r => { setTar(r); if (r.estado === 'concluida') { setFeito(true); carregar(); } }).catch(e => setTar(o => ({ ...o, estado: 'erro', erro: e.message }))), 3000); return () => clearTimeout(t); }, [tar]);
  const base = k => k === 'dren_rmf' ? DREN_DATA : DREN_CE;
  const iniciar = async k => { setMsg(''); try { let r;
    if (k === 'geosat') r = await gvAg('/gee/integracao/geosat', { features: GEO.mun.map(m => ({ id: m.id, nome: m.n, coords: gvRingsMun(m).map(q => [q]) })), ano_ini: 2019, ano_fim: Math.min(2026, ano) });
    else if (k === 'acudes') r = await gvAg('/gee/integracao/acudes', { itens: Object.keys(S2_NOMES).flatMap(a => [['chuva', `${anoA}-06-01`, `${anoA}-08-01`], ['seca', `${anoA}-10-01`, `${anoA}-12-01`]].map(([pp, i, f]) => ({ chave: a + '_' + pp, bbox: S2_ACUDES[a + '_' + pp].bbox, ini: i, fim: f }))), nuvem: 20, res_m: 20 });
    else { const D = base(k); r = await gvAg('/gee/integracao/drenagem', { produto: k, bbox: D.bb, W: D.W, H: D.H, zq: D.zq || 0.5, z0: D.z0 ?? -10, ini: `${anoA - 1}-12-01`, fim: `${anoA}-12-01`, nuvem: 20 }); }
    setTar({ id: r.id, estado: 'executando', progresso: 0, etapa: 'iniciando', tipo: k }); } catch (e) { setMsg('Earth Engine: ' + e.message); } };
  const remover = async k => { try { await gvAg('/gee/integracao/' + k, null, 'json', 'DELETE'); carregar(); setFeito(true); } catch (e) { setMsg(e.message); } };
  const salvar = async (nome, data) => { if (downloads) { try { await downloads.save({ filename: nome, data }); setMsg('Arquivo salvo: ' + nome); } catch (e) { setMsg('Download cancelado.'); } } else { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = nome; a.click(); } };
  const exportar = async () => { try { const p = await gvAg('/gee/integracao/pacote'); await salvar('ciiagro_gee_integracao.json', new Blob([JSON.stringify(p)], { type: 'application/json' })); } catch (e) { setMsg(e.message); } };
  const importar = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const p = JSON.parse(await f.text()); if (p.tipo !== 'ciiagro-gee-integracao' || !p.produtos) throw new Error('não é um pacote de integração do Earth Engine');
    try { localStorage.setItem('ciiagro_gee_ovr', JSON.stringify(p.produtos)); } catch (er) { throw new Error('o navegador não tem espaço para guardar o pacote (' + Math.round(f.size / 1e6) + ' MB)'); }
    setMsg('Pacote importado (' + Object.keys(p.produtos).join(', ') + '). Recarregando…'); setTimeout(() => location.reload(), 600); } catch (er) { setMsg('Não foi possível importar: ' + er.message); } };
  const limpar = () => { try { localStorage.removeItem('ciiagro_gee_ovr'); } catch (e) { } location.reload(); };
  const emUso = k => !!GEE_OVR[k];
  return html`<div class="card" style=${{ margin: 0, padding: 12, display: 'grid', gap: 8, border: '1px solid var(--line)' }}>
    <b style=${{ fontSize: 13.5 }}>Integração da plataforma com o Google Earth Engine</b>
    <div style=${{ fontSize: 12.5, color: 'var(--muted)' }}>Recalcula no Earth Engine os produtos de satélite que alimentam as outras telas. O resultado substitui os dados embutidos assim que a plataforma é recarregada${ok ? '' : ' (aqui, por meio de um pacote gerado no agente local)'}.</div>
    <div class="scroll-x"><table class="tbl" style=${{ fontSize: 12.5 }}><thead><tr><th>Produto</th><th>Onde aparece</th><th>Processamento</th><th>Em uso nesta página</th>${ok && html`<th>No agente</th><th></th>`}</tr></thead><tbody>
      ${GEE_INT_PROD.map(([k, n, onde, como]) => html`<tr key=${k}><td><b>${n}</b></td><td>${onde}</td><td>${como}</td><td>${emUso(k) ? html`<span style=${{ color: '#1a9850', fontWeight: 700 }}>Earth Engine</span>` : 'dados publicados'}</td>
        ${ok && html`<td>${res && res[k] ? res[k].gerado + ' · ' + res[k].kb + ' kB' : '—'}</td><td style=${{ whiteSpace: 'nowrap' }}><button class="btn" disabled=${tar && tar.estado === 'executando'} onClick=${() => iniciar(k)}>${tar && tar.estado === 'executando' && tar.tipo === k ? 'Processando…' : 'Recalcular'}</button>${res && res[k] && html` <button class="btn" onClick=${() => remover(k)} title="Volta aos dados publicados">Remover</button>`}</td>`}</tr>`)}</tbody></table></div>
    ${ok && html`<div class="row" style=${{ gap: 10, flexWrap: 'wrap', alignItems: 'end' }}><label class="f"><span>Ano dos açudes e do uso do solo</span><select value=${anoA} onChange=${e => setAnoA(+e.target.value)}>${[2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019].filter(y => y <= ano).map(y => html`<option key=${y} value=${y}>${y}</option>`)}</select></label>
      <button class="btn" onClick=${exportar} disabled=${!res || !Object.keys(res).length}>Exportar pacote de integração (para a plataforma publicada)</button>
      ${feito && html`<button class="btn" style=${{ background: '#1a7f45', color: '#fff', borderColor: '#1a7f45' }} onClick=${() => location.reload()}>Recarregar a plataforma com os novos dados</button>`}</div>`}
    ${tar && html`<div style=${{ fontSize: 12.5 }}>${tar.estado === 'erro' ? html`<span style=${{ color: 'var(--warn)' }}>Erro no Earth Engine: ${tar.erro}</span>` : html`<div style=${{ height: 8, background: 'var(--panel2)', borderRadius: 4, overflow: 'hidden' }}><div style=${{ width: tar.progresso + '%', height: '100%', background: '#1a9850' }}></div></div><span>${tar.etapa} · ${tar.progresso}%${tar.estado === 'concluida' ? ' · concluído; recarregue a plataforma para aplicar' : ''}</span>`}</div>`}
    ${!A && html`<div class="row" style=${{ gap: 8, flexWrap: 'wrap' }}><label class="btn" style=${{ cursor: 'pointer' }}>Importar pacote de integração (.json)<input type="file" accept=".json,application/json" style=${{ display: 'none' }} onChange=${importar} /></label>${Object.keys(GEE_OVR).length > 0 && html`<button class="btn" onClick=${limpar}>Voltar aos dados publicados</button>`}</div>`}
    ${msg && html`<div class="note" role="status" style=${{ margin: 0 }}>${msg}</div>`}
  </div>`;
}
