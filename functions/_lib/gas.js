/* =====================================================================
   THE WORKBOOK, ON D1                                            (v6.0.0)

   The server logic was written for Google Apps Script against a workbook. It
   runs here unchanged on top of this file, which gives it the same calls
   (SpreadsheetApp, Utilities, LockService ...) over a D1 database:

     rows(id, tab, ver, del, data)  one sheet row = one JSON array, header apart
     tabs(tab, header, ver)         each tab's header row
     meta(k, v)                     'ver' — raised once per write, in the write

   Each running copy of the server keeps the workbook in memory and, before
   every request, reads only the rows written since it last looked (ver > what
   it holds). A request then runs on memory, and its own changes are written
   back row by row at the end, in one transaction. Nothing is read twice and a
   request never re-reads a tab it already holds.
   ===================================================================== */

const enc = new TextEncoder();
const reviver = (k, v) => (v && typeof v === 'object' && !Array.isArray(v) && '$d' in v && Object.keys(v).length === 1) ? new Date(v.$d) : v;
function pack(arr){
  return JSON.stringify(arr.map(v => v instanceof Date ? {$d:v.getTime()} : (v === undefined || v === null ? '' : v)));
}
function unpack(s){ try{ return JSON.parse(s, reviver); }catch(e){ return []; } }

/* ------------------------------------------------------------------ the cache */
const C = {ver:-1, tabs:new Map(), files:[], dirty:false};
function tabOf(name, create){
  let t = C.tabs.get(name);
  if(!t && create){ t = {name, header:[], rows:[], byId:new Map(), hdDirty:false, del:[], exists:true}; C.tabs.set(name, t); }
  return t || null;
}
export function invalidate(){ C.ver = -1; C.tabs = new Map(); C.files = []; C.dirty = false; }

function applyRows(list){
  for(const x of list){
    const t = tabOf(x.tab, true);
    const cur = t.byId.get(x.id);
    if(x.del){ if(cur){ t.rows.splice(t.rows.indexOf(cur), 1); t.byId.delete(x.id); } continue; }
    if(cur){ cur.v = unpack(x.data); continue; }
    const row = {id:x.id, v:unpack(x.data)};
    /* ids only grow, so a new row belongs after every row held */
    t.rows.push(row); t.byId.set(x.id, row);
  }
}
export async function refresh(db){
  const first = C.ver < 0;
  const since = first ? 0 : C.ver;
  const meta = await db.prepare("SELECT v FROM meta WHERE k='ver'").first();
  const now = meta ? Number(meta.v) : 0;
  if(!first && now === C.ver) return;
  const hs = await db.prepare('SELECT tab, header FROM tabs WHERE ver > ?').bind(since).all();
  for(const h of hs.results || []){ const t = tabOf(h.tab, true); t.header = unpack(h.header); }
  if(!first){
    /* only what changed, through the ver index. "ORDER BY id" here made D1 walk the whole
       table by id on every request (8.5 M rows read in a day, over the free limit). */
    const r = await db.prepare('SELECT id, tab, del, data FROM rows INDEXED BY rows_ver WHERE ver > ?').bind(since).all();
    applyRows((r.results || []).sort((a, b) => a.id - b.id));
    C.ver = now;
    return;
  }
  /* in pages: a first load is the whole workbook */
  let after = 0;
  for(;;){
    /* live rows only, through their own index: two rows in three are deletion markers,
       which a fresh copy has nothing to remove from */
    const r = await db.prepare('SELECT id, tab, del, data FROM rows INDEXED BY rows_live WHERE del = 0 AND id > ? ORDER BY id LIMIT 2000').bind(after).all();
    const list = r.results || [];
    applyRows(list);
    if(list.length < 2000) break;
    after = list[list.length - 1].id;
  }
  C.ver = now;
}

/* Everything this request changed, in one transaction; the version is raised in it. */
export async function flush(db){
  if(!C.dirty) return 0;
  const V = "(SELECT v FROM meta WHERE k='ver')";
  const st = [db.prepare("UPDATE meta SET v = v + 1 WHERE k='ver'")];
  for(const t of C.tabs.values()){
    if(t.hdDirty) st.push(db.prepare(`INSERT INTO tabs(tab, header, ver) VALUES(?, ?, ${V}) ON CONFLICT(tab) DO UPDATE SET header = excluded.header, ver = excluded.ver`).bind(t.name, pack(t.header)));
    for(const id of t.del) st.push(db.prepare(`UPDATE rows SET del = 1, data = '[]', ver = ${V} WHERE id = ?`).bind(id));
    for(const r of t.rows){
      if(r.id == null) st.push(db.prepare(`INSERT INTO rows(tab, ver, del, data) VALUES(?, ${V}, 0, ?)`).bind(t.name, pack(r.v)));
      /* shortcut: a changed row is written whole, so two servers changing different cells of
         the SAME row in the same instant keep only the later one; cell-level merge if it bites */
      else if(r.dirty) st.push(db.prepare(`UPDATE rows SET data = ?, ver = ${V} WHERE id = ?`).bind(pack(r.v), r.id));
    }
  }
  for(const f of C.files) st.push(db.prepare('INSERT INTO files(id, name, mime, data, at) VALUES(?, ?, ?, ?, ?)').bind(f.id, f.name, f.mime, f.data, Date.now()));
  await db.batch(st);
  /* rows written here come back with their ids at the next refresh: drop the id-less copies */
  for(const t of C.tabs.values()){
    t.rows = t.rows.filter(r => r.id != null); t.rows.forEach(r => { delete r.dirty; });
    t.hdDirty = false; t.del = [];
  }
  C.files = []; C.dirty = false;
  await refresh(db);
  return st.length;
}

/* ------------------------------------------------------------------ Sheet / Range */
class Range {
  constructor(t, r, c, nr, nc){ this.t = t; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  getValues(){
    const out = [];
    for(let i = 0; i < this.nr; i++){
      const src = rowVals(this.t, this.r + i);
      const line = [];
      for(let j = 0; j < this.nc; j++){ const v = src ? src[this.c - 1 + j] : undefined; line.push(v === undefined || v === null ? '' : v); }
      out.push(line);
    }
    return out;
  }
  getValue(){ return this.getValues()[0][0]; }
  getDisplayValues(){ return this.getValues().map(r => r.map(v => v instanceof Date ? v.toISOString() : String(v))); }
  setValues(vals){
    for(let i = 0; i < vals.length; i++) for(let j = 0; j < vals[i].length; j++) setCell(this.t, this.r + i, this.c + j, vals[i][j]);
    return this;
  }
  setValue(v){ return this.setValues([[v]]); }
  clearContent(){ return this.setValues(Array.from({length:this.nr}, () => Array(this.nc).fill(''))); }
  clear(){ return this.clearContent(); }
  setFontWeight(){ return this; } setBackground(){ return this; } setFontColor(){ return this; }
  setNumberFormat(){ return this; } setWrap(){ return this; } setHorizontalAlignment(){ return this; }
  getRow(){ return this.r; } getColumn(){ return this.c; } getNumRows(){ return this.nr; } getNumColumns(){ return this.nc; }
}
function rowVals(t, r){
  if(r === 1) return t.header;
  const row = t.rows[r - 2]; return row ? row.v : null;
}
function setCell(t, r, c, v){
  if(v === undefined || v === null) v = '';
  /* as in Sheets: a leading apostrophe only says "keep this as text" and is not stored */
  if(typeof v === 'string' && v.charAt(0) === "'") v = v.slice(1);
  C.dirty = true;
  if(r === 1){ while(t.header.length < c) t.header.push(''); t.header[c - 1] = v; t.hdDirty = true; return; }
  while(t.rows.length < r - 1) t.rows.push({id:null, v:[]});
  const row = t.rows[r - 2];
  while(row.v.length < c) row.v.push('');
  row.v[c - 1] = v; row.dirty = true;
}
function lastCol(t){ let w = t.header.length; for(const r of t.rows) if(r.v.length > w) w = r.v.length; return w; }
function blank(v){ return v === '' || v === null || v === undefined; }
class Sheet {
  constructor(t){ this.t = t; }
  getName(){ return this.t.name; }
  getLastRow(){
    for(let i = this.t.rows.length - 1; i >= 0; i--) if(this.t.rows[i].v.some(v => !blank(v))) return i + 2;
    return this.t.header.some(v => !blank(v)) ? 1 : 0;
  }
  getLastColumn(){ return lastCol(this.t); }
  getMaxRows(){ return Math.max(1000, this.t.rows.length + 1); }
  getMaxColumns(){ return Math.max(26, lastCol(this.t)); }
  getRange(r, c, nr, nc){
    if(typeof r === 'string') throw new Error('A1 ranges are not supported here: ' + r);
    return new Range(this.t, r, c, nr || 1, nc || 1);
  }
  getDataRange(){ return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(vals){ const r = this.getLastRow() + 1; vals.forEach((v, j) => setCell(this.t, r, j + 1, v)); return this; }
  deleteRow(r){ return this.deleteRows(r, 1); }
  deleteRows(r, n){
    if(r < 2) throw new Error('cannot delete the header row');
    const gone = this.t.rows.splice(r - 2, n);
    for(const g of gone){ if(g.id != null){ this.t.del.push(g.id); this.t.byId.delete(g.id); } }
    C.dirty = true; return this;
  }
  setFrozenRows(){ return this; }
  protect(){ return {setWarningOnly(){ return this; }, setDescription(){ return this; }}; }
  autoResizeColumns(){ return this; } setColumnWidth(){ return this; }
}
const SS = {
  getSheetByName(name){ const t = tabOf(name, false); return t ? new Sheet(t) : null; },
  insertSheet(name){ const t = tabOf(name, true); t.hdDirty = true; C.dirty = true; return new Sheet(t); },
  getSheets(){ return [...C.tabs.values()].map(t => new Sheet(t)); },
  deleteSheet(){ /* only ever the empty default sheet: nothing to do */ },
  getId(){ return 'd1'; }
};
export const SpreadsheetApp = {openById(){ return SS; }, getActive(){ return SS; }, flush(){}};

/* ------------------------------------------------------------------ the rest of Apps Script */
export const LockService = {getScriptLock(){ return {tryLock(){ return true; }, waitLock(){}, releaseLock(){}, hasLock(){ return true; }}; }};
export const Session = {getScriptTimeZone(){ return 'Africa/Douala'; }};
export const Logger = {log(x){ console.log(typeof x === 'string' ? x : JSON.stringify(x)); }};
export const ContentService = {
  MimeType:{JSON:'application/json', TEXT:'text/plain'},
  createTextOutput(s){ return {content:String(s), mime:'application/json', setMimeType(m){ this.mime = m; return this; }, getContent(){ return this.content; }}; }
};
function b64(bytes){ let s = ''; for(let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] & 255); return btoa(s); }
function unb64(s){ const t = atob(String(s)); const out = new Uint8Array(t.length); for(let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i); return out; }
const DTF = {};
export const Utilities = {
  DigestAlgorithm:{SHA_256:'SHA_256'}, Charset:{UTF_8:'UTF_8'},
  getUuid(){ return crypto.randomUUID(); },
  base64Encode(bytes){ return b64(typeof bytes === 'string' ? enc.encode(bytes) : bytes); },
  base64Decode(s){ return Array.from(unb64(s)); },
  newBlob(bytes, type, name){ return {bytes, type, name}; },
  /* signed bytes, as Apps Script gives them, so PIN digests made there still match */
  computeDigest(alg, s){ return Array.from(sha256(enc.encode(String(s)))).map(b => b > 127 ? b - 256 : b); },
  formatDate(d, tz, fmt){
    const zone = tz === 'Etc/GMT' ? 'UTC' : tz;
    /* one formatter per zone: building one is slow on Cloudflare, and the dashboard formats thousands of dates */
    const F = DTF[zone] || (DTF[zone] = new Intl.DateTimeFormat('en-GB', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'}));
    const p = {}; F.formatToParts(d).forEach(x => { p[x.type] = x.value; });
    return String(fmt).replace(/yyyy|MM|dd|HH|mm|ss/g, k => ({yyyy:p.year, MM:p.month, dd:p.day, HH:p.hour, mm:p.minute, ss:p.second})[k]);
  },
  sleep(){}
};
/* Files (photos, ID pieces) live in D1, written with the rest of the request. */
export const FILES = {
  put(dataUrl, name){
    const i = dataUrl.indexOf(','), meta = dataUrl.slice(0, i);
    const mime = meta.substring(meta.indexOf(':') + 1, meta.indexOf(';')) || 'application/octet-stream';
    const id = crypto.randomUUID();
    C.files.push({id, name:String(name || ''), mime, data:dataUrl.slice(i + 1)}); C.dirty = true;
    return id;
  }
};
export const DriveApp = {
  Access:{PRIVATE:'PRIVATE'}, Permission:{NONE:'NONE'},
  getFoldersByName(){ return {hasNext(){ return true; }, next(){ return {}; }}; }, createFolder(){ return {}; }
};

/* ------------------------------------------------------------------ SHA-256, synchronous */
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,
  0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,
  0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,
  0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(msg){
  const l = msg.length, n = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(n);
  m.set(msg); m[l] = 0x80; const bits = l * 8;
  for(let i = 0; i < 8; i++) m[n - 1 - i] = Math.floor(bits / Math.pow(2, 8 * i)) & 255;
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), W = new Uint32Array(64);
  const rot = (x, k) => (x >>> k) | (x << (32 - k));
  for(let o = 0; o < n; o += 64){
    for(let i = 0; i < 16; i++) W[i] = (m[o + 4 * i] << 24) | (m[o + 4 * i + 1] << 16) | (m[o + 4 * i + 2] << 8) | m[o + 4 * i + 3];
    for(let i = 16; i < 64; i++){
      const s0 = rot(W[i - 15], 7) ^ rot(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rot(W[i - 2], 17) ^ rot(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for(let i = 0; i < 64; i++){
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32);
  for(let i = 0; i < 8; i++){ out[4 * i] = H[i] >>> 24; out[4 * i + 1] = H[i] >>> 16; out[4 * i + 2] = H[i] >>> 8; out[4 * i + 3] = H[i]; }
  return out;
}

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)",
  "INSERT OR IGNORE INTO meta(k, v) VALUES('ver', 0)",
  "CREATE TABLE IF NOT EXISTS tabs (tab TEXT PRIMARY KEY, header TEXT NOT NULL, ver INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS rows (id INTEGER PRIMARY KEY AUTOINCREMENT, tab TEXT NOT NULL, ver INTEGER NOT NULL, del INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS rows_ver ON rows(ver)",
  "CREATE INDEX IF NOT EXISTS tabs_ver ON tabs(ver)",
  "CREATE INDEX IF NOT EXISTS rows_live ON rows(id) WHERE del = 0",
  "CREATE TABLE IF NOT EXISTS devkeys (uid TEXT NOT NULL, h TEXT NOT NULL, at INTEGER, PRIMARY KEY(uid, h))",
  "CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT, mime TEXT, data TEXT, at INTEGER)"
];
export { pack, unpack };
