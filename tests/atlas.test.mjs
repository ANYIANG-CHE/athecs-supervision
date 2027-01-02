/* node tests/atlas.test.mjs [out.json] — the real server over an in-memory D1: five quarters of
   supervisions, mentorship and DQA. With out.json, saves the payload to preview dashboard.html on. */
import {readFileSync, writeFileSync} from 'fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'assert';
import {refresh, SCHEMA, pack} from '../functions/_lib/gas.js';
import {configure, freshRequest, FN} from '../functions/_lib/server.js';
import {GUIDE} from '../functions/_lib/guide.js';

const H = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const lit = (re, end) => { const i = H.search(re), a = H.indexOf('=', i) + 1; return new Function('return ' + H.slice(a, H.indexOf(end, a) + end.length - 1).replace(/;\s*$/, ''))(); };
const QS = lit(/^const SEED_QUESTIONS = /m, '\n').map(q => ({id:q.code, sec:q.sec, q:q.q}));
const TM = lit(/^var TM_SEED = /m, '\n').site;
const DQ = new Function(H.slice(H.indexOf('\nconst DQA_FA = '), H.indexOf('\n', H.indexOf('\nconst DQA_FA = ') + 1)) + H.slice(H.indexOf('\nvar DQA_SEED'), H.indexOf('\n};', H.indexOf('\nvar DQA_SEED')) + 3) + '\nreturn DQA_SEED')();

const sql = new DatabaseSync(':memory:');
SCHEMA.forEach(s => sql.exec(s));
const db = {prepare:s => { const st = sql.prepare(s); let a = []; const o = {bind(...x){ a = x; return o; }, async first(){ return st.get(...a) || null; }, async all(){ return {results:st.all(...a)}; }}; return o; }};
const put = (tab, head, rows) => { sql.prepare('INSERT INTO tabs VALUES(?,?,1)').run(tab, pack(head));
  rows.forEach(r => sql.prepare('INSERT INTO rows(tab,ver,del,data) VALUES(?,1,0,?)').run(tab, pack(head.map(h => r[h])))); };

let seed = 11; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const SECRET = 'SECRETxyz', PER = ['FY26Q1', 'FY26Q2', 'FY26Q3', 'FY26Q4', 'FY27Q1'];
const MO = {1:['10', '11', '12'], 2:['01', '02', '03'], 3:['04', '05', '06'], 4:['07', '08', '09']};
const months = k => MO[k[5]].map(m => (2000 + +k.slice(2, 4) - (k[5] === '1' ? 1 : 0)) + '-' + m);
const sites = Array.from({length:25}, (_, i) => ({site_id:'S' + i, facility:(i % 3 ? 'CMA' : 'HD') + ' Exemple ' + (i + 1), district:'District ' + 'ABCDEFGH'[i % 8], region:'Ouest', status:'ACTIVE'}));
/* the past quarters are the ones loaded from the mentorship workbook: four indicators, DAMA, no age, no system questions */
const PAST = DQ.indicators.filter(i => ['HTS_TST', 'HTS_POS', 'TX_NEW', 'TX_CURR'].includes(i.id)).map(i => ({id:i.id, g:i.g, l:i.l, src:['DAMA'], stock:i.stock}));
const T = {CYCLES:[], VISITS:[], ANSWERS:[], ACTIONS:[], FORMS:[], FORM_ENTRIES:[]};
const plan = sites.map(s => s.site_id);
PER.forEach((k, n) => {
  const up = n * 4, hit = p => rnd(100) < p, last = n === 4, cid = 'C-' + k, months3 = months(k);
  T.CYCLES.push({cycle_id:cid, name:k.slice(0, 4) + ' ' + k.slice(4), fy:2000 + +k.slice(2, 4), quarter:+k[5], status:last ? 'OPEN' : 'CLOSED', raw:JSON.stringify({planned:plan})});
  T.FORMS.push({form_id:'TM-S-' + k, title:'Mentorat ' + k, status:last ? 'OPEN' : 'ARCHIVED', layout:JSON.stringify({kind:'tm', level:'site', hist:!last || undefined, period:{key:k, months:months3}, sections:TM, sites:plan})},
    {form_id:'DQA-' + k, title:'DQA ' + k, status:last ? 'OPEN' : 'ARCHIVED', layout:JSON.stringify(last ? {kind:'dqa', level:'site', period:{key:k, months:months3}, vf:DQ.vf, sections:DQ.sections, indicators:DQ.indicators}
      : {kind:'dqa', level:'site', hist:true, period:{key:k, months:months3}, vf:DQ.vf, sections:[], indicators:PAST})});
  sites.forEach((s, i) => { const day = months3[1] + '-1' + (i % 9), st = hit(60) ? 'APPROVED' : 'SUBMITTED';
    if(hit(70 + up)){ const id = 'V' + k + i, qs = QS.map(q => [q, hit(6) ? '' : hit(72 + up) ? 100 : rnd(10) * 10]), xs = qs.map(q => q[1]).filter(x => x !== ''), sec = {};
      qs.forEach(([q, p]) => { if(p !== '') (sec[q.sec] = sec[q.sec] || []).push(p); });
      const o = xs => ({n:xs.reduce((a, b) => a + b, 0) / 100, d:xs.length, pct:1});
      T.VISITS.push({visit_id:id, cycle_id:cid, site_id:s.site_id, district:s.district, facility:s.facility, supervisor:SECRET, visit_date:day, status:st, submitted_at:Date.parse(day), updated_at:Date.parse(day), raw:JSON.stringify({scores:{overall:o(xs), clinical:o(xs), mne:o(xs), sections:Object.keys(sec).map(x => Object.assign({sec:x}, o(sec[x])))}})});
      qs.filter(x => /^Q3[5-8]$/.test(x[0].id)).forEach(([q]) => months3.forEach(m => { const reg = q.id === 'Q38' ? 60 : 30 + rnd(60); T.ANSWERS.push({visit_id:id, question_code:q.id + 'M' + m.replace('-', ''), numerator:String(hit(60 + up) ? reg : reg - 9), denominator:String(reg), score_pct:80}); }));
      qs.filter(x => !/^Q3[5-8]$/.test(x[0].id)).forEach(([q, p]) => T.ANSWERS.push({visit_id:id, question_code:q.id, section:q.sec, numerator:'4321', denominator:'98765', na:p === '' ? 'OUI' : '', score_pct:p, comment:SECRET, raw:SECRET}));
      qs.filter(x => x[1] !== '' && x[1] < 60).forEach(([q]) => T.ACTIONS.push({action_id:id + q.id, visit_id:id, site_id:s.site_id, cycle_id:cid, question_code:q.id, root_cause:SECRET, recommendation:SECRET, responsible:SECRET, deadline:months3[2] + '-28', status:hit(85 - up * 3) ? 'RESOLVED' : hit(50) ? 'OPEN' : 'ONGOING'}));
    }else if(hit(60)) T.VISITS.push({visit_id:'V' + k + i, cycle_id:cid, site_id:s.site_id, district:s.district, facility:s.facility, visit_date:day, status:hit(20) ? 'RETURNED' : 'DRAFT', updated_at:Date.parse(day), raw:JSON.stringify({_fill:{answered:rnd(60), total:62, any:1}})});
    if(hit(72 + up)){ const a = {}; TM.forEach(x => x.items.forEach(it => { a[it.id] = hit(5) ? {na:true} : it.t === 'yn' ? {n:hit(74 + up) ? '1' : '0', d:'1'} : {n:String(hit(70 + up) ? 20 : rnd(20)), d:'20', reco:SECRET, due:months3[2] + '-28', st:hit(75 - up) ? 'RESOLVED' : 'OPEN'}; }));
      T.FORM_ENTRIES.push({entry_id:'T' + k + i, form_id:'TM-S-' + k, site_id:s.site_id, status:st, data:JSON.stringify({a}), filled_by:SECRET, updated_at:1}); }
    else if(hit(50)) T.FORM_ENTRIES.push({entry_id:'T' + k + i, form_id:'TM-S-' + k, site_id:s.site_id, status:'DRAFT', data:'{}', updated_at:1});
    if(hit(64 + up)){ const d = {v:{}, a:{}, plan:[{p:'HTS_TST : ' + SECRET, a:SECRET, d:months3[2] + '-28', st:hit(70 - up) ? 'RESOLVED' : 'OPEN'}]};
      (last ? DQ.indicators : PAST).forEach(ind => { const v = d.v[ind.id] = {}; [0, 1, 2].forEach(m => { const reg = 20 + rnd(80), c = {REG:String(reg)};
        (ind.src || []).forEach(x => { if(!hit(4)) c[x] = String(hit((ind.id === 'HTS_TST' ? 40 : 74) + up) ? reg : Math.max(1, reg - 5 - rnd(12))); }); v[m + '|all'] = c; }); });
      if(last) GUIDE.mods.forEach(m => m.items.forEach(c => { d.a['C' + c.id] = {n:hit(60) ? '3' : String(1 + rnd(2)), p:SECRET}; }));
      if(last) DQ.sections.forEach(x => x.items.forEach(it => ['PTME', 'HTC', 'UPEC'].forEach(z => { d.a[it.id + '|' + z] = it.t === 'staff' ? {ex:'3', tr:hit(70) ? '3' : '1'} : {n:hit(70 + up) ? '3' : String(1 + rnd(2)), c:SECRET}; })));
      T.FORM_ENTRIES.push({entry_id:'D' + k + i, form_id:'DQA-' + k, site_id:s.site_id, status:st, data:JSON.stringify(d), updated_at:1}); }
  });
});
/* one facility with known figures: the FY26Q4 mentorship, then the FY27Q1 DQA; its active file was mistyped */
const ent = (f, s) => T.FORM_ENTRIES.find(e => e.form_id === f && (!s || e.site_id === s) && /APPROVED|SUBMITTED/.test(e.status));
const kv = T.FORM_ENTRIES.find(e => e.form_id === 'DQA-FY26Q4' && ent('DQA-FY27Q1', e.site_id) && ent('TM-S-FY26Q4', e.site_id)), ke = ent('DQA-FY27Q1', kv.site_id), kt = ent('TM-S-FY26Q4', kv.site_id);
{ const d = JSON.parse(kv.data); d.v.HTS_TST = {'0|all':{REG:'7001', DAMA:'7001'}, '1|all':{REG:'7003', DAMA:'3500'}}; d.v.TX_CURR = {'0|all':{REG:'9', DAMA:'9'}, '1|all':{REG:'5', DAMA:'5'}}; kv.data = JSON.stringify(d);
  const t = JSON.parse(kt.data); t.a['2.26'] = {n:'3', d:'4'}; kt.data = JSON.stringify(t); }
{ const d = JSON.parse(ke.data), c = r => ({REG:String(r), DAMA:String(r)}); d.v.HTS_TST = {'0|u15':c(2), '0|o15':c(10501), '1|u15':c(0), '1|o15':c(10503)}; d.v.TX_CURR = {'1|u15':c(4), '1|o15':c(1000)}; d.v.TB_STAT_N = {'0|o15':c(6)}; d.v.TB_STAT_D = {'0|o15':c(8)}; ke.data = JSON.stringify(d); }
/* one supervision re-done, one question asked per month, a cancelled test quarter, a closed and an open one-time instrument */
const cmDay = n => new Date(Math.floor((Date.now() + 36e5) / 864e5 + n) * 864e5 - 36e5);   /* midnight in Cameroon, n days from today */
const v0 = T.VISITS.find(v => v.cycle_id === 'C-FY27Q1' && v.status === 'APPROVED');
T.ANSWERS = T.ANSWERS.filter(a => !(a.visit_id === v0.visit_id && a.question_code === 'Q10'));
[50, 100].forEach((p, i) => T.ANSWERS.push({visit_id:v0.visit_id, question_code:'Q10M20261' + i, score_pct:p}));
[0, -1].forEach(n => T.ACTIONS.push({action_id:'day' + n, visit_id:v0.visit_id, site_id:v0.site_id, cycle_id:v0.cycle_id, question_code:'DAY' + n, deadline:cmDay(n), status:'OPEN'}));
T.VISITS.push(Object.assign({}, v0, {visit_id:'OLD', submitted_at:1, updated_at:1}));
T.ANSWERS.push({visit_id:'OLD', question_code:'Q01', score_pct:1.5}); T.ACTIONS.push({action_id:'OLD', visit_id:'OLD', site_id:v0.site_id, cycle_id:v0.cycle_id, question_code:'OLDQ', status:'OPEN'});
T.FORMS.push({form_id:'DQA-FY25Q4', title:'essai', status:'ARCHIVED', layout:JSON.stringify({kind:'dqa', level:'site', period:{key:'FY25Q4', months:[]}, sections:[], indicators:[]})},
  {form_id:'FM', title:'Milestone', status:'CLOSED', layout:'{"kind":"fm"}'}, {form_id:'DTAA', title:'Évaluation du district', status:'OPEN', layout:'{"kind":"dtaa"}'});
T.FORM_ENTRIES.push({entry_id:'x1', form_id:'DTAA', site_id:'S1', status:'APPROVED', data:'{}', updated_at:1}, {entry_id:'x2', form_id:'FM', site_id:'S1', status:'APPROVED', data:'{}', updated_at:1}, {entry_id:'x3', form_id:'DTAA', site_id:'S2', status:'SUBMITTED', data:'{}', updated_at:1});

const heads = {SITES:Object.keys(sites[0]), QUESTIONS:['question_code', 'section', 'question_fr', 'weight'], SETTINGS:['key', 'value'], REC_STATUS:['rec_id', 'status', 'at']};
put('SITES', heads.SITES, sites); put('QUESTIONS', heads.QUESTIONS, QS.map(q => ({question_code:q.id, section:q.sec, question_fr:q.q, weight:1})));
put('SETTINGS', heads.SETTINGS, [{key:'dash_names', value:'on'}]); put('REC_STATUS', heads.REC_STATUS, []);
Object.keys(T).forEach(t => put(t, [...new Set(T[t].flatMap(r => Object.keys(r)))], T[t]));
sql.exec("UPDATE meta SET v=1");

configure({TOKEN:'t', DASH_TOKEN:'d'}); await refresh(db); freshRequest();
const out = JSON.parse(FN.doGet({parameter:{action:'dash', rtoken:'d'}}).getContent());
assert(out.ok, out.error);
const txt = JSON.stringify(out), A = out.atlas, c0 = A.cells.find(c => c.c === v0.cycle_id && c.s === v0.site_id);
assert(!txt.includes(SECRET), 'typed text in the public payload');
assert(!txt.includes('4321') && !txt.includes('98765'), 'a question numerator or denominator in the public payload');
assert.equal(c0.qa.Q10, 75, 'a monthly question is the mean of its months');
assert.notEqual(c0.qa.Q01, 1.5, 'the newest supervision speaks');
assert(!A.recs.some(r => r.f === 'OLDQ'), 'a superseded supervision has no recommendation');
A.cells.forEach(c => { const m = c.qa || c.pqa; if(c.st === 'verified' || c.st === 'waiting') assert(m && Object.keys(m).length > 40); else assert(!m); });
assert.deepEqual(out.quality.quarters.map(q => q.key), PER, 'archived quarters stay, an archived test does not appear');
assert(A.recs.length > 50 && A.recs.every(r => ['OPEN', 'ONGOING', 'RESOLVED'].includes(r.st)) && A.questions.length === QS.length);
assert.deepEqual(A.forms.filter(f => f.status === 'OPEN').map(f => f.kind).sort(), ['', 'dqa', 'tm']);

const today = A.recs.find(r => r.f === 'DAY0'), yest = A.recs.find(r => r.f === 'DAY-1');
assert.equal(today.due, new Date(Date.now() + 36e5).toISOString().slice(0, 10), 'a deadline keeps its Cameroon day');
assert(!today.late && yest.late, 'late from the day after the deadline, not on it');

/* the previous technical mentorship against the DQA */
const PV = out.quality.prev, kq = r => r.s === kv.site_id, chg = i => PV.chg.find(r => kq(r) && r.p === 'FY26Q4' && r.q === 'FY27Q1' && r.i === i);
assert.deepEqual(out.quality.dqa.find(r => kq(r) && r.q === 'FY26Q4').v.HTS_TST, {m:months('FY26Q4'), DAMA:[100, 200.09, null]});
assert.equal(chg('HTS_TST').v, 50); assert.equal(chg('TX_CURR').v, 19980, 'the active file is the latest month, all ages');
assert(chg('TX_CURR').odd && !chg('HTS_TST').odd, 'only the implausible figure is set aside');
['FY26Q4', 'FY27Q1'].forEach(q => assert.equal(PV.rate.find(r => kq(r) && r.i === 'TB' && r.q === q).v, 75));
/* the loaded quarters are history: figures and coverage, no recommendation, no competency */
assert(!out.quality.rec.some(r => r.q < 'FY27') && out.quality.rec.length, 'a past quarter has no open recommendation');
assert(out.quality.dqa.every(r => !!r.cmp === (r.q === 'FY27Q1')) && out.quality.quarters.every(q => !!q.hist === (q.key < 'FY27')));
['7001', '7003', '7002', '3500', '10501', '10503', '10502', '10504'].forEach(n => assert(!new RegExp('[^0-9.]' + n + '[^0-9]').test(txt), 'a register figure in the public payload: ' + n));

/* a phone that asks gets the past DQA figures once; an older phone is sent nothing new */
const pull = h => JSON.parse(FN.doGet({parameter:{action:'data', token:'t', since:String(Date.now()), ...(h === undefined ? {} : {hist:h})}}).getContent()), first = pull('0');
assert(first.hist.some(h => h.s === kv.site_id && h.q === 'FY26Q4' && h.v.HTS_TST['0|all'].REG === '7001') && first.hist.every(h => h.q < 'FY27'));
assert.equal(pull(first.histKey).hist, undefined); assert.equal(pull().hist, undefined);

/* every pair of questions the comparison page uses exists on both sides */
const D = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8'), P = /const PAIRS = \{[\s\S]*?\n\};/.exec(D);
if(P){ const pairs = new Function(P[0] + ' return PAIRS')(), tm = TM.flatMap(s => s.items), used = [];
  Object.values(pairs).forEach(g => Object.entries(g.q).forEach(([c, t]) => { assert(QS.some(q => q.id === c), c); const it = tm.find(i => i.id === t); assert(it && it.t !== 'count', t); used.push(c, 't' + t); }));
  assert.equal(new Set(used).size, used.length, 'a question is paired once'); console.log(used.length / 2, 'question pairs'); }
/* submitted work is counted, and the page says how much of it is not approved yet */
{ const src = /function notYet\(\)\{[\s\S]*?\n\}/.exec(D)[0], rows = ['waiting', 'waiting', 'verified', 'returned', 'none'].map(st => ({st}));
  const run = (page, ap) => new Function('PAGE', 'F', 'get', 'done', 'W', 'NAME', 'esc', src + ' return notYet()')(page, {ap}, () => rows, r => r.st === 'verified' || (!ap && r.st === 'waiting'), (f, e) => e, t => t, x => x);
  assert(run('sup', false).includes('sup 2 of 3.') && !run('sup', false).includes('dqa')); assert(run('home', false).includes('dqa 2 of 3')); assert.equal(run('sup', true), ''); }
if(process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
console.log('ok', A.cells.length, 'supervisions,', A.recs.length, 'recommendations,', Math.round(txt.length / 1024), 'KB');
