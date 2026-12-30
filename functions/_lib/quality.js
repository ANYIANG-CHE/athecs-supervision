/* =====================================================================
   DQA, MENTORSHIP AND FOLLOW-UP ON THE PUBLIC DASHBOARD        (v6.6.0)

   What leaves this file is public. It is built field by field: percentages,
   levels, codes, dates and statuses. NEVER a count from a register, a typed
   recommendation, a root cause, a comment, a responsible person or an account.
   A recommendation is published as the CODE of what failed ('HTS_INDEX',
   '1.3'), its deadline and its status; the text stays in the app.

   The scores are the app's own (index.html: dqaMonth, dqaVf, dqaAns, tmPct).
   tests/quality.test.mjs runs both on the same pages: change one, change both.
   ===================================================================== */
import {GUIDE, FROM} from './guide.js';

const SETTLED = {SUBMITTED:1, APPROVED:1, SIGNED:1};
const N = v => v === '' || v == null || isNaN(Number(v)) ? null : Number(v);
const r2 = x => Math.round(x * 100) / 100;
const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const SVC = ['PTME', 'HTC', 'UPEC'];
const parse = s => { try{ return JSON.parse(String(s || 'null')); }catch(e){ return null; } };

/* ---------- one DQA page ---------- */
const skip = (d, k) => (d.skip || {})[k] || '';
const naOf = (d, ind) => ((d.v || {})[ind.id] || {}).na || skip(d, 'g:' + ind.g);
const srcsOf = (d, ind) => (ind.src || []).filter(s => !((d.hd || {}).noDama && s === 'DAMA'));
function month(d, ind, m, src){
  const v = (d.v || {})[ind.id] || {}, at = a => N((v[m + '|' + a] || {})[src]);
  if(!ind.age) return at('all');
  const xs = ['u15', 'o15'].map(at).filter(x => x != null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) : at('all');
}
/* the months verified: all; the last for a period count; for a stock, the last one filled in */
function rowsOfInd(d, ind, nM){
  const all = Array.from({length:nM}, (_, i) => i);
  if(ind.stock){
    const v = (d.v || {})[ind.id] || {};
    const typed = all.filter(m => Object.keys(v).some(k => k.indexOf(m + '|') === 0
      && Object.keys(v[k] || {}).some(s => s !== 'DAMA' && v[k][s] != null && v[k][s] !== '')));
    return [typed.length ? typed[typed.length - 1] : nM - 1];
  }
  return ind.per ? [nM - 1] : all;
}
/* register ÷ report × 100. 'x': the register has a figure, the report has none. 'inf': reported 0. */
function factor(reg, rep){
  if(reg == null) return null;
  if(rep == null) return 'x';
  if(rep === 0) return reg === 0 ? 100 : 'inf';
  return r2(reg / rep * 100);
}
function answer(d, it, svc){
  if(skip(d, 's3:' + String(it.id).split('.')[0])) return null;
  const x = (d.a || {})[it.id + '|' + svc] || {};
  if(x.na) return null;
  if(it.t === 'staff'){ const tr = N(x.tr), ex = N(x.ex);
    return tr == null || !ex ? null : tr >= ex ? 3 : tr > 0 ? 2 : 1; }
  return N(x.n);
}
export function dqaPage(L, d){
  const yms = (L.period || {}).months || [], nM = yms.length || 3, o = {v:{}, na:{}, sec:{}, wk:[]};
  (L.indicators || []).filter(i => !i.retired && !i.off).forEach(ind => {
    const na = naOf(d, ind); if(na){ o.na[ind.id] = na === true ? 'NA' : String(na).slice(0, 2); return; }
    const ms = rowsOfInd(d, ind, nM), x = {m:ms.map(m => ind.per ? '' : yms[m] || '')};
    srcsOf(d, ind).forEach(s => { x[s] = ms.map(m => factor(month(d, ind, m, 'REG'), month(d, ind, m, s))); });
    o.v[ind.id] = x;
  });
  const every = [];
  (L.sections || []).forEach(sec => { const xs = [];
    (sec.items || []).filter(it => !it.retired).forEach(it => { const a = SVC.map(s => answer(d, it, s)).filter(x => x != null);
      xs.push(...a); if(a.includes(1)) o.wk.push(String(it.id)); });
    every.push(...xs); if(xs.length) o.sec[sec.k] = r2(mean(xs)); });
  o.sys = every.length ? r2(mean(every)) : null;
  return o;
}

/* ---------- one mentorship page ---------- */
function tmPct(it, d){
  if(it.retired || it.t === 'count' || it.count || it.t === 'derived') return null;   /* derived: district checklist only */
  const a = (d.a || {})[it.id] || {};
  if(a.na || a.n === '' || a.n == null) return null;
  if(it.t === 'yn') return Number(a.n) ? 100 : 0;
  if(a.d === '' || a.d == null || !Number(a.d)) return null;
  return Math.min(100, Number(a.n) / Number(a.d) * 100);
}
export function tmPage(L, d){
  const o = {sec:{}, it:{}}, every = [];
  (L.sections || []).forEach(sec => { const xs = [];
    (sec.items || []).forEach(it => { const p = tmPct(it, d); if(p != null){ xs.push(p); o.it[it.id] = r2(p); } });
    every.push(...xs); if(xs.length) o.sec[sec.k] = r2(mean(xs)); });
  o.all = every.length ? r2(mean(every)) : null;
  return o;
}

/* What a typed DQA weakness is about, as a code the form itself defines — or nothing. */
export function codeOf(text, L){
  const t = String(text || '');
  if(/^\s*(registre (absent|non)|register (missing|not))/i.test(t)) return {k:'reg', f:''};
  const word = id => new RegExp('(^|[^A-Za-z0-9_.])' + String(id).replace(/\./g, '\\.') + '(?![A-Za-z0-9_])').exec(t);
  const first = (L.indicators || []).map(i => [i.id, word(i.id)]).filter(x => x[1]).sort((a, b) => a[1].index - b[1].index)[0];
  if(first) return {k:'ind', f:first[0]};
  const it = (L.sections || []).flatMap(s => s.items || []).find(x => new RegExp('^\\s*' + String(x.id).replace(/\./g, '\\.') + '(?![0-9])').test(t));
  return it ? {k:'sys', f:String(it.id)} : {k:'', f:''};
}

/* ---------- the competencies of one DQA page ----------
   The app's own levels (dqaLvl): 3 mastered, 2 partial, 1 not mastered. Some are typed, the others
   come from the sections already filled in. prior: the action plan of the DQA before this one. */
const ofPct = p => p == null ? null : p >= 95 ? 3 : p >= 75 ? 2 : 1;
const ofAvg = x => x == null ? null : x >= 2.5 ? 3 : x >= 1.5 ? 2 : 1;
export function levels(L, d, page, prior){
  const s1 = d.s1 || {}, b = s1.b || {}, found = N((s1.a || {}).f), out = {};
  const conc = k => { const x = b[k] || {}, m = Math.min(N(x.e) == null ? Infinity : N(x.e), N(x.g) == null ? Infinity : N(x.g)); return x.na || N(x.k) == null || !isFinite(m) || !m ? null : N(x.k) / m * 100; };
  const part = k => found ? mean(Object.values(b).filter(x => x && !x.na && N(x[k]) != null).map(x => Math.min(100, N(x[k]) / found * 100))) : null;
  const vf = L.vf || {ok:[95, 105], warn:[90, 110]}, fs = Object.values(page.v).flatMap(x => Object.keys(x).filter(k => k !== 'm').flatMap(k => x[k])).filter(x => x != null && x !== 'x');
  const within = (x, r) => x !== 'inf' && x >= r[0] && x <= r[1];
  const items = (L.sections || []).flatMap(s => s.items || []);
  GUIDE.mods.forEach(m => m.items.forEach(({id}) => {
    const src = (FROM[id] || [''])[0]; let v = null;
    if(!src) v = N(((d.a || {})['C' + id] || {}).n);
    else if(src === 's1f') v = ofPct(part('e'));
    else if(src === 's1r') v = ofPct(part('g'));
    else if(src === 's1cv') v = ofPct(mean(['CVC', 'CVR', 'CV'].map(conc).filter(x => x != null)));
    else if(src.startsWith('s1:')) v = ofPct(conc(src.slice(3)));
    else if(src === 'vf') v = !fs.length ? null : fs.every(x => within(x, vf.ok)) ? 3 : fs.every(x => within(x, vf.warn)) ? 2 : 1;
    else if(src === 'compl'){ const c = d.s2c || {}; v = skip(d, 's2c') || N(c.mohA) == null || !N(c.mohE) ? null : ofPct(N(c.mohA) / N(c.mohE) * 100); }
    else if(src === 'prev'){ const pl = (prior || []).filter(p => p && String(p.p || p.a || '').trim()), mk = pl.map((_, i) => (d.prev || {})[i]).filter(Boolean);
      v = !pl.length || mk.length < pl.length ? null : mk.every(x => x === 'Y') ? 3 : mk.some(x => x !== 'N') ? 2 : 1; }
    else if(src.startsWith('a:')){ const it = items.find(x => x.id === src.slice(2)); v = it ? ofAvg(mean(SVC.map(s => answer(d, it, s)).filter(x => x != null))) : null; }
    if(v === 1 || v === 2 || v === 3) out[id] = v;
  }));
  return out;
}

/* ---------- one DQA against the one before it ----------
   Until FY26 the technical mentorship checklist held the DQA: four indicators, month by month,
   DAMA against the register, all ages together. Those quarters are kept as archived forms marked
   hist (loaded from the mentorship workbook). They have no recommendations and no competencies.
   Published: match factors, the change of the register figure in whole percent, and rates.
   The figures themselves stay here. */
const SAME = ['HTS_TST', 'HTS_POS', 'TX_NEW', 'TX_CURR'];
const sum = xs => xs.length ? xs.reduce((a, b) => a + b, 0) : null;
const rate = (n, d) => n == null || !d ? null : Math.min(100, r2(n / d * 100));
/* A figure typed in the wrong box: an active file does not move by more than half in a quarter,
   and nobody starts more than a quarter of a real active file in one month. */
const NEWMAX = r => r.TX_CURR >= 50 && r.TX_NEW > r.TX_CURR / 4;
const oddFig = (i, was, now) => i === 'TX_CURR' ? now[i] > was[i] * 1.5 || now[i] < was[i] * .5 : i === 'TX_NEW' && (NEWMAX(was) || NEWMAX(now));
function regPage(L, d){
  const nM = ((L.period || {}).months || []).length || 3, o = {reg:{}, rate:{}};
  const of = id => { const ind = (L.indicators || []).find(i => i.id === id && !i.retired && !i.off); if(!ind || naOf(d, ind)) return [];
    return rowsOfInd(d, ind, nM).map(m => month(d, ind, m, 'REG')).filter(x => x != null); };
  SAME.forEach(id => { const v = mean(of(id)); if(v != null) o.reg[id] = v; });
  o.rate.POS = rate(o.reg.HTS_POS, o.reg.HTS_TST);
  if(L.hist) return o;   /* its clinical questions hold the other three */
  o.rate.LINK = rate(o.reg.TX_NEW, o.reg.HTS_POS);
  o.rate.TB = rate(sum(of('TB_STAT_N')), sum(of('TB_STAT_D')));
  const tested = of('PMTCT_STAT_N');
  o.rate.PREG = rate(tested.length ? sum(tested.concat(of('PMTCT_STAT_POS_KNOWN'))) : null, sum(of('PMTCT_STAT_D')));
  return o;
}

/* the mentorship questions that ask what the DQA now checks in the registers */
const CLOSE = {TB:'2.26', PREG:'1.13', LINK:'2.1'};

/* q: {forms, entries, recs, sites: Set of published ids, late: date → bool, tms: any → ms} */
export function dashQuality(q){
  const forms = [], peer = {};
  /* an archived quarter stays: it is the past of every trend. One archived with nothing submitted was a test. */
  const used = new Set(q.entries.filter(r => SETTLED[String(r.status || '').toUpperCase()]).map(r => String(r.form_id || '')));
  q.forms.forEach(r => {
    const st = String(r.status || '').toUpperCase(); if(st === 'DRAFT' || (st === 'ARCHIVED' && !used.has(String(r.form_id)))) return;
    if(!/"kind":"(dqa|tm)"/.test(String(r.layout || ''))) return;
    const L = parse(String(r.layout || '') + String(r.layout2 || '') + String(r.layout3 || '') + String(r.layout4 || ''));
    if(!L || !(L.period || {}).key || L.level === 'district') return;
    const f = {id:String(r.form_id), t:L.kind, q:String(L.period.key), L};
    forms.push(f); if(f.t === 'tm') peer[f.q] = f;
  });
  const out = {quarters:[], text:{}, dqa:[], tm:[], state:[], rec:[], prev:{chg:[], rate:[]}, guide:GUIDE};
  const rates = (r, o) => Object.keys(o).forEach(i => { if(o[i] != null) out.prev.rate.push({q:r.q, s:r.s, ap:r.ap, i, v:o[i]}); });
  if(!forms.length) return out;
  const recSt = {}; q.recs.forEach(r => { recSt[String(r.rec_id)] = {st:String(r.status || '').toUpperCase(), at:q.tms(r.at)}; });
  const qs = {};
  forms.sort((a, b) => a.q < b.q ? -1 : a.q > b.q ? 1 : 0);   /* the newest wording of a question wins */
  forms.forEach(f => {
    const o = qs[f.q] || (qs[f.q] = {key:f.q, months:(f.L.period.months || []).slice()});
    /* the DQA follows the mentorship's list of facilities unless it has its own, as in the app */
    const src = f.t === 'dqa' && !f.L.ownSites && peer[f.q] ? peer[f.q].L : f.L;
    o[f.t] = {plan:Array.isArray(src.sites) ? src.sites.map(String) : null};
    if(f.L.hist) o.hist = true;
    if(f.t === 'dqa' && f.L.vf) o.vf = {ok:f.L.vf.ok, warn:f.L.vf.warn};
    (f.L.sections || []).forEach(sec => { out.text[f.t + ':' + sec.k] = String(sec.fr || sec.k);
      (sec.items || []).forEach(it => { out.text[f.t + ':' + it.id] = String(it.q || ''); }); });
  });
  out.quarters = Object.keys(qs).sort().map(k => qs[k]);

  const byId = {}; forms.forEach(f => { byId[f.id] = f; });
  const best = {}, line = {};
  q.entries.forEach(r => { const f = byId[String(r.form_id || '')], sid = String(r.site_id || '');
    if(!f || !q.sites.has(sid)) return;
    const k = f.id + '|' + sid; if(!best[k] || q.tms(r.updated_at) >= q.tms(best[k].updated_at)) best[k] = r; });
  Object.values(best).forEach(r => {
    const f = byId[String(r.form_id)], s = String(r.site_id), st = String(r.status || 'DRAFT').toUpperCase();
    out.state.push({t:f.t, q:f.q, s, st:st === 'SUBMITTED' ? 'waiting' : SETTLED[st] ? 'verified' : 'started'});
    if(!SETTLED[st]) return;   /* a draft has a state, never a figure */
    const d = parse(r.data); if(!d || typeof d !== 'object') return;
    const ap = st !== 'SUBMITTED', page = f.t === 'dqa' ? dqaPage(f.L, d) : tmPage(f.L, d);
    out[f.t].push(Object.assign({q:f.q, s, ap}, page));
    if(f.t === 'dqa'){ const now = regPage(f.L, d); rates({q:f.q, s, ap}, now.rate);
      (line[s] || (line[s] = [])).push({q:f.q, ap, reg:now.reg, f, d, row:out.dqa[out.dqa.length - 1]}); }
    if(f.L.hist){ if(f.t === 'tm') rates({q:f.q, s, ap}, Object.fromEntries(Object.keys(CLOSE).map(i => [i, page.it[CLOSE[i]]]))); return; }
    const push = (k, item, own, due, c) => { const x = recSt[String(r.entry_id) + '|' + k + '|' + item];
      let w = (x && x.st) || String(own || 'OPEN').toUpperCase(); if(w !== 'RESOLVED' && w !== 'ONGOING') w = 'OPEN';
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(due || '')) ? String(due) : '';
      out.rec.push({t:f.t, q:f.q, s, ap, k:c.k, f:c.f, st:w, due:day, late:w !== 'RESOLVED' && !!day && q.late(day), at:x ? x.at : 0}); };
    if(f.t === 'tm') Object.keys(page.it).filter(id => page.it[id] < 100).forEach(id => { const a = (d.a || {})[id] || {};
      push('a', id, a.st, a.due, {k:'q', f:id}); });
    (Array.isArray(d.plan) ? d.plan : []).forEach((p, i) => { if(!p || !String(p.p || p.a || '').trim()) return;
      push('plan', i, p.st, p.d, f.t === 'dqa' ? codeOf(p.p, f.L) : {k:'', f:''}); });
  });
  /* each DQA against the same facility's one before it */
  Object.keys(line).forEach(s => { let was = null; line[s].sort((a, b) => a.q < b.q ? -1 : 1).forEach(p => {
    if(!p.f.L.hist) p.row.cmp = levels(p.f.L, p.d, p.row, was && was.d.plan);
    if(was) Object.keys(p.reg).forEach(i => { if(was.reg[i] > 0)
      out.prev.chg.push({p:was.q, q:p.q, s, ap:p.ap && was.ap, i, v:Math.round((p.reg[i] / was.reg[i] - 1) * 100), odd:oddFig(i, was.reg, p.reg)}); });
    was = p; }); });
  /* "not reported" means something only where that quarter's report exists somewhere:
     DHIS2 does not collect index testing, and that is nobody's missing month */
  const seen = {};
  const each = fn => out.dqa.forEach(r => Object.keys(r.v).forEach(i => Object.keys(r.v[i]).filter(s => s !== 'm').forEach(s => fn(r, i, s))));
  each((r, i, s) => { if(r.v[i][s].some(x => x != null && x !== 'x')) seen[r.q + '|' + i + '|' + s] = 1; });
  each((r, i, s) => { if(!seen[r.q + '|' + i + '|' + s]) r.v[i][s] = r.v[i][s].map(x => x === 'x' ? null : x); });
  return out;
}
