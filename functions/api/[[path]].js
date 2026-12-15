/* =====================================================================
   /api — THE ATHECS SERVER ON CLOUDFLARE                         (v6.0.0)

   Same questions and answers as the Apps Script web app it replaces, so a
   phone needs nothing but the new address:
     GET  /api?action=…&token=…      reads   (doGet)
     POST /api   {token, kind, …}    writes  (doPost, text/plain: no preflight)
     GET  /api/file/<id>             a stored photo or document
     POST /api/import                the one-time copy of the workbook (IMPORT_KEY)
     POST /api/admin                 a maintenance function by name (ADMIN_KEY)

   Requests are taken one at a time inside a running copy, because they share
   its in-memory workbook; Cloudflare runs as many copies as the traffic needs.
   ===================================================================== */
import {refresh, flush, invalidate, SCHEMA, pack} from '../_lib/gas.js';
import {configure, freshRequest, FN} from '../_lib/server.js';
const {doGet, doPost} = FN;

const CORS = {'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
              'Access-Control-Allow-Headers':'Content-Type, X-Device-Key', 'Access-Control-Max-Age':'86400'};
const json = (o, status) => new Response(JSON.stringify(o), {status:status || 200,
  headers:Object.assign({'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'}, CORS)});

let ready = false;
let TIMING = '';   /* Server-Timing of the last request: requests here run one at a time */
let chain = Promise.resolve();
function serial(fn){ const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; }

/* run the Apps Script logic on the in-memory workbook, then write what changed */
async function run(db, fn){
  return serial(async () => {
    try{
      const t0 = Date.now(); await refresh(db); freshRequest();
      const t1 = Date.now(); const out = fn();
      const t2 = Date.now(); await flush(db);
      TIMING = `load;dur=${t1 - t0}, work;dur=${t2 - t1}, save;dur=${Date.now() - t2}`;
      return out;
    }catch(e){
      invalidate();            /* half a request's changes never survive in memory */
      throw e;
    }
  });
}

export async function onRequest(ctx){
  const {request, env, params} = ctx;
  if(request.method === 'OPTIONS') return new Response(null, {status:204, headers:CORS});
  const db = env.DB;
  if(!db) return json({ok:false, error:'no database bound'}, 500);
  if(!ready){ await db.batch(SCHEMA.map(s => db.prepare(s))); ready = true; }
  configure(env);
  const url = new URL(request.url);
  const path = [].concat(params.path || []).join('/');

  try{
    if(path.startsWith('file/')) return await file(db, path.slice(5));
    if(path === 'import') return await importTab(db, env, request);
    if(path === 'admin') return await admin(db, env, request);
    if(path) return json({ok:false, error:'unknown path'}, 404);

    const parameter = Object.fromEntries(url.searchParams), act = parameter.action;
    /* READS NEED A SIGNED-IN PHONE (v6.5.0). The shared token is public, so it cannot be
       what lets the region's data out: a read names its account (uid) and carries that
       phone's key (X-Device-Key header). READS_OPEN=1 in the environment reopens reads
       at once, without a release, if the field ever needs it. */
    /* fail closed: only GET reads and POST writes exist; the gate holds whatever the method or token */
    if(request.method !== 'GET' && request.method !== 'POST') return json({ok:false, error:'method not allowed'}, 405);
    const gate = env.READS_OPEN !== '1' && !!(READ_SIGNED[act] || READ_STRIP[act]);
    const signed = gate ? await signedIn(db, String(parameter.uid || ''), request.headers.get('X-Device-Key') || '') : true;
    if(gate && READ_SIGNED[act] && !signed)
      return json({ok:false, refused:true, needKey:true, error:'this phone is not signed in to the account — confirm the PIN with a network'});
    if(act === 'here') return await here(db, env, parameter);
    let out;
    if(request.method === 'POST'){
      const contents = await request.text();
      let b = null; try{ b = JSON.parse(contents); }catch(e){}
      const refused = b && !KEY_KINDS[b.kind] && await keyRefused(db, env, b);
      if(refused) return json(refused);
      out = await run(db, () => doPost({postData:{contents, type:'text/plain'}, parameter}));
      if(b && KEY_KINDS[b.kind] && b.token === env.TOKEN) out = await keyIssue(db, b, out);
    }else{
      out = await run(db, () => doGet({parameter, queryString:url.search.slice(1)}));
      if(!signed && READ_STRIP[act]) out = stripContacts(out, READ_STRIP[act]);
    }
    return new Response(out && out.getContent ? out.getContent() : JSON.stringify(out),
      {headers:Object.assign({'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'Server-Timing':TIMING}, CORS)});
  }catch(e){
    return json({ok:false, error:String(e && e.message || e)}, 200);
  }
}

async function file(db, id){
  const f = await db.prepare('SELECT mime, data, name FROM files WHERE id = ?').bind(String(id)).first();
  if(!f) return new Response('not found', {status:404, headers:CORS});
  const bin = atob(f.data), bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  /* the type was given by the phone: only pictures and PDF are shown, anything else is a download,
     and nothing served here may ever run as a page */
  const SAFE = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
  const mime = SAFE.includes(f.mime) ? f.mime : 'application/octet-stream';
  return new Response(bytes, {headers:Object.assign({'Content-Type':mime,
    'Content-Disposition':(mime === 'application/octet-stream' ? 'attachment' : 'inline') + '; filename="file"',
    'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':"sandbox; default-src 'none'",
    'Cache-Control':'private, max-age=604800, immutable'}, CORS)});
}

/* The workbook arrives one tab at a time, in pieces:
   {key, tab, header, rows:[[…]], first:true|false}. Dates come as {"$d": ms}.
   The first piece of a tab retires what that tab held before, so the copy can be
   run again and always leaves exactly what the workbook has. */
async function importTab(db, env, request){
  const b = await request.json();
  if(!env.IMPORT_KEY || b.key !== env.IMPORT_KEY) return json({ok:false, error:'bad import key'}, 403);
  const tab = String(b.tab || '');
  if(!tab || !Array.isArray(b.rows)) return json({ok:false, error:'no tab or rows'}, 400);
  const V = "(SELECT v FROM meta WHERE k='ver')";
  return serial(async () => {
    const st = [db.prepare("UPDATE meta SET v = v + 1 WHERE k='ver'")];
    if(b.first){
      st.push(db.prepare(`UPDATE rows SET del = 1, data = '[]', ver = ${V} WHERE tab = ? AND del = 0`).bind(tab));
      st.push(db.prepare(`INSERT INTO tabs(tab, header, ver) VALUES(?, ?, ${V}) ON CONFLICT(tab) DO UPDATE SET header = excluded.header, ver = excluded.ver`)
        .bind(tab, JSON.stringify(b.header || [])));
    }
    for(const r of b.rows) st.push(db.prepare(`INSERT INTO rows(tab, ver, del, data) VALUES(?, ${V}, 0, ?)`).bind(tab, JSON.stringify(r)));
    if(b.files) for(const f of b.files) st.push(db.prepare('INSERT OR REPLACE INTO files(id, name, mime, data, at) VALUES(?, ?, ?, ?, ?)')
      .bind(String(f.id), String(f.name || ''), String(f.mime || ''), String(f.data || ''), Date.now()));
    await db.batch(st);
    invalidate();
    const n = await db.prepare('SELECT COUNT(*) n FROM rows WHERE tab = ? AND del = 0').bind(tab).first();
    return json({ok:true, tab, received:b.rows.length, total:n ? n.n : 0});
  });
}

/* A maintenance function from the old editor (setup, activerAdmin, etatDesComptes …),
   by name, with the administrator's key. Returns what the function returns. */
async function admin(db, env, request){
  const b = await request.json();
  if(!env.ADMIN_KEY || b.key !== env.ADMIN_KEY) return json({ok:false, error:'bad admin key'}, 403);
  const f = FN[String(b.fn || '')];
  if(typeof f !== 'function') return json({ok:false, error:'unknown function'}, 400);
  const out = await run(db, () => f.apply(null, Array.isArray(b.args) ? b.args : []));
  return json({ok:true, result:out && out.getContent ? JSON.parse(out.getContent()) : out});
}
export { pack };

/* Who else has this page open (v6). A phone on a page pings every minute; the answer
   lists the others seen in the last 3 minutes. Kept apart from the workbook: a ping
   changes no data, so it must not make every server reread anything. */
async function here(db, env, q){
  if(q.token !== env.TOKEN) return json({ok:false, error:'bad token'});
  const entry = String(q.entry || '').slice(0, 200), uid = String(q.uid || '').slice(0, 80);
  if(!entry || !uid) return json({ok:false, error:'no entry or uid'});
  const now = Date.now();
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS presence (entry TEXT, uid TEXT, name TEXT, at INTEGER, PRIMARY KEY(entry, uid))'),
    db.prepare('INSERT INTO presence(entry, uid, name, at) VALUES(?, ?, ?, ?) ON CONFLICT(entry, uid) DO UPDATE SET name = excluded.name, at = excluded.at')
      .bind(entry, uid, String(q.name || '').slice(0, 120), now),
    db.prepare('DELETE FROM presence WHERE at < ?').bind(now - 86400000)
  ]);
  const r = await db.prepare('SELECT uid, name, at FROM presence WHERE entry = ? AND uid <> ? AND at > ? ORDER BY at DESC')
    .bind(entry, uid, now - 180000).all();
  return json({ok:true, now, others:(r.results || []).map(x => ({uid:x.uid, name:x.name, ago:Math.round((now - x.at) / 1000)}))});
}

/* DEVICE KEYS (v6.1). The shared token is public (it is in the app), and an account id
   is easy to guess. So a phone that proves a PIN gets its own random key; only its hash
   is stored. A write that names an account (envelope uid) which holds keys must carry
   one of them. An account with no key yet is accepted as before, unless KEYS_REQUIRED
   is set: then every named account needs a key.
   shortcut: only the envelope uid is checked, not names inside payloads (an admin acting
   on another account names that account there); per-handler checks if that is abused. */
const KEY_KINDS = {pinCheckPost:1, pinSet:1, pinKey:1};
async function sha(s){
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function keyRefused(db, env, b){
  const uid = String(b.uid || '');
  if(b.token !== env.TOKEN) return null;                      /* doPost answers that */
  /* unnamed: only an enrolment request comes from nobody yet; with keys required, the rest is refused */
  if(!uid) return (env.KEYS_REQUIRED === '1' && b.kind !== 'user')
    ? {ok:false, refused:true, needKey:true, error:'unnamed change refused — sign in first'} : null;
  const n = await db.prepare('SELECT COUNT(*) n FROM devkeys WHERE uid = ?').bind(uid).first();
  if(!(n && n.n) && env.KEYS_REQUIRED !== '1') return null;
  if(b.key && await db.prepare('SELECT 1 FROM devkeys WHERE uid = ? AND h = ?').bind(uid, await sha(b.key)).first()) return null;
  return {ok:false, refused:true, needKey:true, error:'this device is not signed in to this account — enter the PIN again, with a network'};
}
/* Reads that hand out the region's work need a signed-in phone; reads a phone needs before
   it is signed in (its own state, the accounts and posts it may choose from) answer without
   contact details (phone, e-mail, matricule, ID digits). A phone's merge never blanks a field
   it already holds. (v6.5.0) */
const READ_SIGNED = {data:1, pull:1, taken:1, here:1};
const READ_STRIP = {users:'users', slots:'slots', find:'found', userstate:'user'};
async function signedIn(db, uid, k){
  return !!(uid && k && await db.prepare('SELECT 1 FROM devkeys WHERE uid = ? AND h = ?').bind(uid, await sha(k)).first());
}
function stripContacts(out, field){
  let j; try{ j = JSON.parse(out.getContent()); }catch(e){ return out; }
  if(!j || !j[field]) return out;
  const cut = u => u && typeof u === 'object' ? Object.assign({}, u, {phone:'', email:'', matricule:'', idLast:''}) : u;
  j[field] = Array.isArray(j[field]) ? j[field].map(cut) : cut(j[field]);
  j.redacted = true;
  return {getContent:() => JSON.stringify(j)};
}
async function keyIssue(db, b, out){
  let j; try{ j = JSON.parse(out.getContent()); }catch(e){ return out; }
  const uid = String((b.payload && b.payload.uid) || b.uid || '');
  if(!uid || !j || !(j.valid || (b.kind === 'pinSet' && j.ok && j.set))) return out;
  const key = crypto.randomUUID() + crypto.randomUUID();
  /* a new PIN (a reset after a lost phone, or a change) retires every other device */
  if(b.kind === 'pinSet') await db.prepare('DELETE FROM devkeys WHERE uid = ?').bind(uid).run();
  await db.prepare('INSERT INTO devkeys(uid, h, at) VALUES(?, ?, ?)').bind(uid, await sha(key), Date.now()).run();
  j.key = key;
  return {getContent:() => JSON.stringify(j)};
}
