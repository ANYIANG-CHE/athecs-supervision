/* node tests/quality.test.mjs — the public dashboard's figures against the app's own scoring, and its privacy. */
import {readFileSync} from 'fs';
import assert from 'assert';
import {dashQuality, codeOf} from '../functions/_lib/quality.js';
import {GUIDE, FROM} from '../functions/_lib/guide.js';

/* the app's real functions, lifted out of index.html */
const H = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const grab = re => { const m = re.exec(H); assert(m, 'not in index.html: ' + re); return m[0]; };
const fn = n => { const i = H.indexOf('\nfunction ' + n + '(') + 1; assert(i > 0, n);
  const line = H.slice(i, H.indexOf('\n', i)); return /\}\s*(\/\*.*\*\/)?$/.test(line) ? line : H.slice(i, H.indexOf('\n}', i) + 2); };
const names = ['dqaInds', 'dqaAges', 'dqaN', 'dqaD', 'dqaSrcs', 'dqaSkip', 'dqaNa', 'dqaMi', 'dqaRows', 'dqaStockM', 'dqaMonth', 'dqaVf', 'dqaPct', 'dqaStaff', 'dqaAns', 'dqaS3',
  'dqaVfBands', 'dqaBand', 'dqaS1', 'dqaSample', 'dqaPrev', 'dqaPrevPlan', 'dqaLvlOf', 'dqaLvlAvg', 'dqaLvl',
  'tmItems', 'tmA', 'tmBlank', 'tmDerived', 'tmAreaSum', 'tmPct', 'tmMean', 'tmScores', 'tmDone'];
const app = new Function([grab(/^const DQA_FA = .*$/m), H.slice(H.indexOf('\nvar DQA_SEED'), H.indexOf('\n};', H.indexOf('\nvar DQA_SEED')) + 3), grab(/^const DQA_SVC = .*$/m),
  grab(/^const DQA_FEEDS = .*$/m), grab(/^const DQA_GUIDE = .*$/m), grab(/^const DQA_S1B = [\s\S]*?\n.*\]\];$/m), grab(/^const DQA_S1C = .*$/m), grab(/^const DQA_FROM = [\s\S]*?\};$/m),
  'const fmForms = () => [], fmEntry = () => null, fmStatus = () => "", dqaIs = () => false;', grab(/^var TM_SEED = .*$/m), ...names.map(fn), 'return {DQA_SEED, TM_SEED, DQA_GUIDE, DQA_FROM, ' + names.join(',') + '};'].join('\n'))();

let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const maybe = (p, v) => rnd(100) < p ? v : undefined;
const layD = {kind:'dqa', level:'site', period:{key:'FY27Q1', months:['2026-10', '2026-11']}, vf:app.DQA_SEED.vf, sections:app.DQA_SEED.sections, indicators:app.DQA_SEED.indicators};
const layT = {kind:'tm', level:'site', period:{key:'FY27Q1', months:['2026-10', '2026-11']}, sections:app.TM_SEED.site};
const SECRET = 'SECRETxyz';
function dqaData(){
  const d = {hd:{team:SECRET, noDama:rnd(4) === 0, need:SECRET}, v:{}, a:{}, skip:{}, plan:[{p:'HTS_INDEX : ' + SECRET, a:SECRET, w:SECRET, d:'2026-01-05', c:SECRET}, {p:SECRET, a:SECRET, w:SECRET}]};
  layD.indicators.forEach(i => { const v = d.v[i.id] = {why:SECRET}; if(rnd(8) === 0) v.na = 'NI';
    [0, 1].forEach(m => ['u15', 'o15', 'all'].forEach(a => { const c = {}; ['REG', 'MOH', 'DAMA', 'DHIS2', 'SCAN'].forEach(s => { const x = maybe(80, String(rnd(12))); if(x !== undefined) c[s] = x; }); v[m + '|' + a] = c; })); });
  layD.sections.forEach(s => s.items.forEach(it => ['PTME', 'HTC', 'UPEC'].forEach(k => { d.a[it.id + '|' + k] = it.t === 'staff' ? {ex:String(rnd(4)), tr:String(rnd(4))} : rnd(6) === 0 ? {na:true} : {n:String(1 + rnd(3)), c:SECRET}; })));
  app.DQA_GUIDE.mods.forEach(m => m.items.forEach(c => { if(!app.DQA_FROM[c.id]) d.a['C' + c.id] = {n:['1', '2', '3', 'NO', undefined][rnd(5)], p:SECRET}; }));
  d.s1 = {a:{f:maybe(90, '30')}, b:{}}; ['TARV', 'SEXE', 'CVC', 'CVR', 'CV'].forEach(k => { d.s1.b[k] = {e:maybe(90, String(20 + rnd(11))), g:maybe(90, String(20 + rnd(11))), k:maybe(90, String(15 + rnd(12))), na:rnd(6) === 0}; });
  d.s2c = {mohA:maybe(90, String(rnd(3))), mohE:'2'};
  if(rnd(3) === 0) d.skip['s3:G'] = 'NE'; if(rnd(3) === 0) d.skip['g:PTME'] = 'NI';
  return d;
}
function tmData(){ const a = {}; app.tmItems({layout:layT}).forEach(it => { a[it.id] = rnd(8) === 0 ? {na:true, c:SECRET} : {n:String(it.t === 'yn' ? rnd(2) : rnd(20)), d:String(rnd(20)), root:SECRET, reco:SECRET, who:SECRET, due:'2026-01-05', st:'OPEN'}; }); return {a, plan:[{p:SECRET, a:SECRET}]}; }

const forms = [{form_id:'D', status:'OPEN', layout:JSON.stringify(layD)}, {form_id:'T', status:'CLOSED', layout:JSON.stringify(layT)}];
const entries = [], src = {};
for(let i = 0; i < 40; i++){ const D = dqaData(), T = tmData(); src['S' + i] = {D, T};
  entries.push({entry_id:'D' + i, form_id:'D', site_id:'S' + i, status:i % 2 ? 'SUBMITTED' : 'APPROVED', data:JSON.stringify(D), filled_by:SECRET, updated_at:1});
  entries.push({entry_id:'T' + i, form_id:'T', site_id:'S' + i, status:'SUBMITTED', data:JSON.stringify(T), filled_by:SECRET, updated_at:1}); }
entries.push({entry_id:'X', form_id:'D', site_id:'S99', status:'DRAFT', data:JSON.stringify(dqaData()), updated_at:1});
const recs = [{rec_id:'D0|plan|0', status:'RESOLVED', at:5, note:SECRET, by_name:SECRET}];
const sites = new Set([...Object.keys(src), 'S99']);
const out = dashQuality({forms, entries, recs, sites, late:d => d < '2026-06-01', tms:Number});

/* same figures as the app */
const near = (a, b, w) => assert(a == null ? b == null : Math.abs(a - b) < .011, w + ': ' + a + ' / ' + b);
let n = 0, lv = 0;
out.dqa.forEach(r => { const f = {layout:layD}, e = {data:src[r.s].D, siteId:r.s}, s3 = app.dqaS3(f, e);
  near(s3.all, r.sys, 'system'); layD.sections.forEach(x => near(s3.area[x.k].all, r.sec[x.k], x.k));
  app.DQA_GUIDE.mods.forEach(m => m.items.forEach(c => { const x = app.dqaLvl(f, e, r.s, c.id); assert.equal(String(r.cmp[c.id] || ''), ['1', '2', '3'].includes(x) ? x : '', 'competency ' + c.id); if(r.cmp[c.id]) lv++; }));
  app.dqaInds(f).forEach(ind => { if(app.dqaNa(e, ind)) return assert(!r.v[ind.id] && r.na[ind.id], ind.id + ' not evaluated');
    app.dqaSrcs(e, ind).forEach(s => app.dqaRows(f, ind, e).forEach((m, j) => { const p = app.dqaVf(app.dqaMonth(e, ind, m, 'REG'), app.dqaMonth(e, ind, m, s)), g = r.v[ind.id][s][j]; n++;
      if(p === Infinity) assert.equal(g, 'inf'); else if(p == null) assert(g == null || g === 'x'); else near(p, g, ind.id + ' ' + s); })); }); });
out.tm.forEach(r => { const f = {layout:layT}, e = {data:src[r.s].T}, sc = app.tmScores(f, e); near(sc.all, r.all, 'mentorship'); layT.sections.forEach(x => near(sc.sec[x.k], r.sec[x.k], x.k)); });
assert.equal(out.dqa.length, 40); assert.equal(out.tm.length, 40); assert(n > 1500, 'too few factors compared: ' + n);

assert(lv > 800, 'too few levels compared: ' + lv); assert.deepEqual({GUIDE, FROM}, {GUIDE:app.DQA_GUIDE, FROM:app.DQA_FROM}, 'guide.js is no longer the guide of index.html');

/* nothing typed gets out, a draft has a state and no figure */
assert(!JSON.stringify(out).includes(SECRET), 'typed text in the public payload');
assert.deepEqual(out.state.filter(x => x.s === 'S99'), [{t:'dqa', q:'FY27Q1', s:'S99', st:'started'}]);
const r0 = out.rec.filter(r => r.s === 'S0' && r.t === 'dqa');
assert.deepEqual(r0.map(r => [r.k, r.f, r.st, r.late]), [['ind', 'HTS_INDEX', 'RESOLVED', false], ['', '', 'OPEN', false]]);
assert.equal(out.rec.find(r => r.s === 'S1' && r.f === 'HTS_INDEX').late, true);
assert.deepEqual(codeOf('Chiffres incohérents : HTS_INDEX_POS (3) > HTS_INDEX (2)', layD), {k:'ind', f:'HTS_INDEX_POS'});
assert.deepEqual(codeOf('H.2 (PTME) : registres', layD), {k:'sys', f:'H.2'});
assert.deepEqual(codeOf('Registre absent : CPN', layD), {k:'reg', f:''});
console.log('ok', n, 'factors,', out.rec.length, 'recommendations,', JSON.stringify(out).length, 'bytes for 40 facilities');
