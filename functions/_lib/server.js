/* GENERATED ONCE from Code.gs (Apps Script) on 2026-12-10, then maintained here.
   It runs on gas.js, which gives it the workbook calls over D1. Secrets come from
   the environment through configure(): none is written in this file. */
import {SpreadsheetApp, LockService, Session, Logger, ContentService, Utilities, DriveApp, FILES} from './gas.js';
import {dashQuality} from './quality.js';
var API_BASE = 'https://athecs.pages.dev/api';
/**
 * ATHECS — MENTORSHIP, DQA AND SUPERVISION, WEST REGION
 * Google Apps Script API  ·  NACC powered by ICAP Global Health © 2025-2026
 *
 * This script is the ONLY door to the data. The spreadsheet itself must never be
 * shared with supervisors: every role check happens here, on the server.
 *
 * SETUP (10 minutes) — see DEPLOIEMENT.md
 *   1. Open the sheet, Extensions ▸ Apps Script, paste this file, Save.
 *   2. Run  setup()  once (authorise when asked). It creates every tab.
 *   3. Deploy ▸ New deployment ▸ Web app
 *        Execute as: Me      Who has access: Anyone
 *      Copy the /exec URL.
 *   4. In the app: Console Super Utilisateur ▸ Paramètres ▸ paste the URL ▸ Save.
 */

var SCRIPT_VERSION = '6.7.0';   // 6: the Cloudflare server   // the app checks this: a mismatch means an old deployment

/* The version of index.html the region is supposed to be running. Every phone
   compares its own APP_VERSION against this on every single pull, and says so
   on screen when it is behind. It is here, and not in the app, because a phone
   running an old app cannot know that it is old — that was exactly the v4.0.0
   problem: the phone had no way to learn the news, and the news had no way to
   reach the phone. Raise this line when you upload a new index.html. */
var APP_EXPECTED = '5.24.0';

/* ═══════════════════════════════════════════════════════════════════════════
   ▼▼▼  VOTRE COMPTE ADMINISTRATEUR — ÉCRIVEZ VOS DEUX LIGNES ICI  ▼▼▼

   Le bouton « Exécuter » d'Apps Script ne sait PAS passer d'arguments à une
   fonction : il l'appelle toujours à vide. C'est pourquoi on met le nom ici,
   dans le fichier, plutôt que dans la parenthèse.

   1. Remplacez les deux lignes ci-dessous par votre nom et votre téléphone.
   2. Enregistrez (icône disquette).
   3. En haut, choisissez la fonction  activerAdmin  puis Exécuter.
   4. Le journal d'exécution affiche votre code à 6 chiffres.

   Un nom vide = aucun compte visible dans l'application. C'est obligatoire.
   ═══════════════════════════════════════════════════════════════════════════ */
var MON_NOM       = '';   // set from the environment (ADMIN_NAME)
var MON_TELEPHONE = '';   // set from the environment (ADMIN_PHONE)

/** Exécutez CETTE fonction depuis l'éditeur : elle ne prend aucun argument. */
function activerAdmin(){
  var out = nouveauCodeAdmin('A001', MON_NOM, MON_TELEPHONE);
  Logger.log(out);
  return out;
}
/** Le deuxième administrateur, si vous en voulez un. Changez MON_NOM d'abord. */
function activerAdmin2(){
  var out = nouveauCodeAdmin('A002', MON_NOM, MON_TELEPHONE);
  Logger.log(out);
  return out;
}
/** Qui occupe quoi, en une ligne chacun. Utile quand plus rien n'est clair. */
function etatDesComptes(){
  var out = ADMIN_SLOTS.concat(SUPER_SLOTS).map(function(sl){
    var r = userRow(sl.id) || {};
    var nom = String(r['name']||'').trim();
    return sl.id + ' · ' + (r['role']||'?') + ' · '
         + (nom ? nom : '— AUCUN NOM : invisible dans l\'application —')
         + (String(r['claimed_at']||'') ? ' · activé' : (nom ? ' · en attente d\'activation' : ''));
  }).join('\n');
  out = 'VERSION DU SCRIPT : ' + SCRIPT_VERSION + '\n\n' + out;
  Logger.log(out);
  return out;
}

/* ---------------------------------------------------------------------------
   THE PRIVILEGED SLOTS
   Two administrators and two super users. They are never enrolled like a
   supervisor: a slot is ASSIGNED, which generates a random 6-digit code, and
   the person claims it on their own phone with that code and then chooses
   their own PIN. No PIN is ever stored here or baked into the app.

   ADMIN is the root of trust: its claim code can only be produced from THIS
   editor, by running nouveauCodeAdmin('A001'). Whoever owns this workbook
   controls who administers the region — nobody else can. */
var ADMIN_SLOTS = [
  {id:'A001', label:'Administrateur 1'},
  {id:'A002', label:'Administrateur 2'}
];
/* Twenty, for twenty districts and eighty-four facilities. Two on 1 Sep 2026, six on
   14 Sep 2026, twenty on 23 Oct 2026: district cluster leads, district mentors, M&E
   assistants, M&E officers, the regional lead and the RTG coordinators each hold one.
   ensureSlots() only ADDS what is missing, so every slot already assigned keeps its
   holder, its claim and its PIN — running setup() after this change touches none of them.
   A free slot has no name, so it appears on no sign-in screen and nobody can sign into it:
   twenty posts cost nothing until they are given to somebody.

   WHY A LIST AND NOT A COUNT: the ids must stay stable for ever. U007 is U007 in the
   workbook, in the Journal and on a phone that has been offline for a month. Generating
   them from a loop keeps that exact property while making the ceiling one number. */
var SUPER_SLOTS = (function(){
  var out = [];
  /* 100 from 15 Dec 2026: the twenty were all taken. U001…U100 stay three digits. */
  for(var i = 1; i <= 100; i++)
    out.push({id:'U' + ('00' + i).slice(-3), label:'Super utilisateur ' + i});
  return out;
})();
/* HOW LONG A CLAIM CODE LIVES.
   It was 24 hours, and that is how the activation kept failing. The code is
   read out to somebody, sent on WhatsApp, and typed in when that person next
   has both their phone and a network — which in the West Region is routinely
   the following day or the day after. The code was expiring in the gap, and
   the screen said only "invalid", so it read as a broken account rather than
   a stale code. Seven days matches how the thing is actually used, the code
   is still single-use, still burned the moment it works, and it can now be
   re-issued in one tap (see recodeSlot) instead of expiring into a dead end. */
var CLAIM_TTL = 7*24*3600*1000;
var SHEET_ID = 'd1';
var TOKEN    = '';   // set from the environment (TOKEN)                 // change this, and change it in the app too
var DRIVE_FOLDER = 'ATHECS - Pieces justificatives';

/* ═══════════════════════════════════════════════════════════════════════════
   LEVELS OF ACCESS

   Until now there was one level and one region: a super user saw the West,
   all of it, because the West was all there was. The coordination team is
   now district cluster leads, district mentors, M&E assistants, M&E
   officers, the regional lead and the RTG coordinators — and other regions
   are coming, with national staff above them.

   Three things carry that, and no more:

     grade     district | region | national   — HOW WIDE
     regions   a list of region names         — WHICH, for a region grade
     districts a list of district names       — WHICH, for a district grade
     title     free text                      — the job, for human beings

   `title` is deliberately NOT a role. A new job description must never be a
   new version of this script, and it must never be a new branch in a
   permission test: what somebody is ALLOWED to do comes from `grade` alone,
   and what they are CALLED comes from `title`. Add "Chef de cluster de
   district" or "Coordonnateur RTG" by typing it; nothing here changes.

   WHAT A LEVEL IS WORTH is not decided here but in the app's POWERS table and
   in RESERVED below. Both are lists, for the same reason.
   ═══════════════════════════════════════════════════════════════════════════ */
var REGION_DEFAULT = 'Ouest';
var GRADES = ['district','region','national'];
var GRADE_RANK = {district:1, region:2, national:3};
/* A slot that has never been graded. Every one of them is graded by
   backfillScope() on the next setup(), so this is a safety net and not a
   working state — but the net must give TODAY'S behaviour, never less and
   never more: the whole of the one region that exists. */
var GRADE_FALLBACK = {ADMIN:'national', SUPER:'region'};
/* The sentinel that has always sat in a slot's `districts` cell. It means
   "not narrowed", and it must never be mistaken for a district called ALL. */
var SCOPE_ALL = 'ALL';
function scopeList(cell){
  return String(cell == null ? '' : cell).split(',')
    .map(function(x){ return String(x).trim(); })
    .filter(function(x){ return x && x.toUpperCase() !== SCOPE_ALL; });
}
function gradeOf(row){
  if(!row) return '';
  var g = String(row['grade'] || '').trim().toLowerCase();
  if(GRADES.indexOf(g) >= 0) return g;
  return GRADE_FALLBACK[String(row['role'] || '').toUpperCase()] || '';
}

/* WRITES RESERVED TO A LEVEL.
   A button hidden on a phone is a courtesy. This is the refusal. Each line is
   a push kind and the lowest grade allowed to send it; a kind that is not
   listed is not reserved and travels as it always has — which is what keeps
   every supervisor's own work, and every district lead's approvals, working
   unchanged. Adding a reservation later is one line. */
var RESERVED = {
  sites:       'region',    // publishing the region's facility register
  cycle:       'region',    // opening, closing and planning a cycle
  questions:   'region',    // editing the questionnaire
  qPublish:    'region',    // publishing it to the region
  formPublish: 'region',    // publishing an AHD / Foundational Milestone instrument
  formDelete:  'region',    // deleting a page
  siteReq:     'region',    // deciding a facility creation / transfer request
  assign:      'national',  // giving somebody a privileged account
  release:     'national',  // taking one away
  scopeSet:    'national',  // setting anybody's level and scope
  recode:      'national'   // issuing a fresh activation code for an existing holder
};

var TABS = {
  /* one row per account and device: what it still holds (v5.11.0 phones report it) */
  SYNC_STATUS: ['key','uid','name','role','districts','app_version','device','ua',
                'pending','parked','items','last_sync','reported_at'],
  USERS:    ['user_id','name','role','function','matricule','id_type','id_number','phone','email','districts',
             'sites','status','active','pin_reset_code','pin_reset_at','pin_help_at',
             'approved_by','approved_at','decision_note','device','enrolled_at','updated_at',
             /* privileged slots only: a slot with no claimed_at is "à activer" and accepts
                nothing but its claim code. Claiming burns the code and stamps claimed_at. */
             'claim_code','claim_code_at','claimed_at','assigned_by','assigned_at',
             /* LEVELS OF ACCESS — see the block above TABS. `grade` decides what the
                account may do, `regions` and `districts` decide where, and `title` is
                only ever printed. */
             'grade','regions','title',
             /* THE PIN BELONGS TO THE ACCOUNT, NOT TO A HANDSET.               (v5.7.0)
                It used to live only in the browser storage of whichever phone
                performed the activation. Sign out and in, change phone, change web
                address, clear site data, or let any write blank claimed_at, and the
                person was locked out of their own post with a code that had already
                been spent. The salted hash lives here instead; the digits never do,
                and no action returns either of these two cells. pin_fail/pin_fail_at
                throttle guessing, because four digits are four digits. */
             'pin_hash','pin_salt','pin_set_token','pin_set_at','pin_fail','pin_fail_at',
             /* ONE PERSON, TWO HATS. `dual` is explicit and never inferred: facility
                staff also carry a district, so guessing from the columns would hand
                people a supervisor role nobody gave them. The req_* cells hold a
                PENDING request and nothing else — they can never grant anything. */
             'dual','req_role','req_scope','req_fn','req_at','req_status','req_note','req_by',
             /* MENTOR / EVALUATOR (v5.25.0): the instruments the administrator opened to the
                account — TMS facility mentorship, TMD district checklist, DQA */
             'tools'],
  /* `region` was added on 23 Oct 2026 and every existing row reads 'Ouest'. A blank
     cell also reads 'Ouest', so a facility typed into the workbook by hand is never
     invisible to the region that owns it. Adding the Littoral is then data entry:
     type the facilities with region=Littoral and grade somebody for it. No release. */
  SITES:    ['site_id','district','area','facility','status','version','updated_at','region'],
  SITE_REQUESTS: ['request_id','ref','type','site_id','district_before','area_before','facility_before',
                  'district_after','area_after','facility_after','source','doc_ref','doc_date','doc_file_url',
                  'requester','requester_uid','function','matricule','id_type','id_number','phone','email',
                  'justification','gps_lat','gps_lng','status','decided_by','decided_at','decision_note','submitted_at'],
  QUESTIONS:['question_code','n','section','question_fr','type','domain','numerator','denominator',
             'default_den','weight','follow_up','is_dqa','per_month','active','version','items',
             /* v4.3.1 — a question is more than a wording and a type, and every one of
                these was being silently dropped on the way back to the phones */
             'subtitle','gate','den_from','sample_group','no_child','sort_order'],
  CYCLES:   ['cycle_id','name','fy','quarter','months','months_complete','open','close','deadline','status','raw'],
  VISITS:   ['visit_id','cycle_id','site_id','district','area','facility','supervisor','supervisor_uid',
             'visit_date','team','status','score_overall','score_clinical','score_mne',
             'answered','na_count','submitted_at','reviewed_by','reviewed_at','review_note',
             'months_complete','updated_at','conflict','raw'],
  VARCHIVE: ['visit_id','cycle_id','site_id','facility','supervisor','visit_date','status',
             'kept_id','archived_by','archived_at','raw'],
  ANSWERS:  ['visit_id','question_code','n','month','section','domain','numerator','denominator',
             'na','na_reason','score_pct','band','comment','raw'],
  SWOT:     ['visit_id','forces','faiblesses','opportunites','menaces'],
  ACTIONS:  ['action_id','visit_id','site_id','cycle_id','question_code','section','root_cause',
             'action_onsite','recommendation','responsible','deadline','status','site_note','created_at','updated_at'],
  MESSAGES: ['message_id','thread_id','scope','site_id','author_uid','author','body','sent_at'],
  THREADS:  ['thread_id','scope','site_id','visit_id','title','members','created_at'],
  AUDIT:    ['event_id','timestamp','user','user_id','action','entity','detail'],
  SETTINGS: ['key','value','updated_at'],
  /* A merged-away account is never destroyed: its whole record is kept here, with who
     merged it, when, and which account it became. */
  ARCHIVE:  ['archived_id','became_id','name','role','archived_by','archived_at','reason','raw'],
  /* The mapping the phones read, so a device still holding the dropped account swaps to
     the surviving one by itself instead of asking the person to enrol again. */
  MERGES:   ['drop_id','keep_id','merged_by','merged_at'],

  /* ─────────────────────────────────────────────────────────────────────
     DECLARATIONS — a road of its own.                          (v4.6.0)

     One-off requests sent to the sites: the CDC Foundational Milestone
     first, others after it. They are NOT supervisions and they share
     nothing with them — not a sheet, not a sync kind, not a score. The
     mentorship data is live and must stay exactly as it is.

     Each form carries its own LAYOUT, because each will be shaped
     differently. That is why `layout` is a JSON blob rather than columns:
     a fixed schema could serve one document and never the next. The app
     renders whatever the layout describes, so a new request is rows typed
     into this workbook — no new version of the app, no new link, and
     nothing added to its weight.

     Retiring one is a single cell: status ARCHIVED hides it from every
     phone and keeps the answers. Delete the rows to be rid of it.
     ───────────────────────────────────────────────────────────────────── */
  /* `layout` is a JSON blob. A Sheets cell holds 50,000 characters and the AHD
     readiness tool's layout is nearly 40,000 on its own, so a layout may span
     several cells and is joined back together on the way out. One cell was
     enough for the Foundational Milestone and will not be enough for the next
     instrument. */
  /* ROUTINE REQUESTS (v5.9.0): a short dated ask from a console account to named
     account types and districts, and one answer per person. */
  REQUESTS:     ['req_id','title','body','type','deadline','to_roles','to_districts','to_uids',
                 'status','created_by','created_uid','created_at','updated_at'],
  REQ_ANSWERS:  ['answer_id','req_id','uid','name','value','comment','file_url','status',
                 'review_note','reviewed_by','answered_at','updated_at'],
  /* v6.2.0: the follow-up of a mentorship / DQA recommendation, kept apart from the
     page so that resolving one never touches the approved, signed answers. */
  REC_STATUS:   ['rec_id','entry_id','site_id','k','item','status','note','by_name','uid','at'],
  FORMS:        ['form_id','title','subtitle','status','scope','fillers',
                 'opens','closes','version','updated_by','updated_at',
                 'layout','layout2','layout3','layout4'],
  FORM_ENTRIES: ['entry_id','form_id','site_id','district','area','facility',
                 'sent_back_by','sent_back_at','sent_back_why',
                 'status','filled_by','filled_uid','filled_at','updated_at','data',
                 /* `content_hash` is what a signature is a signature OF. Change an
                    answer and the hash changes, which is how a signature given
                    before the change is known to be stale rather than trusted. */
                 'content_hash','approved_by','approved_uid','approved_at'],

  /* One row per signature given. Keeping them out of FORM_ENTRIES means a
     signature can be voided without touching a site's answers, and the sheet
     reads as what it is: a register of who certified what, and when. */
  FORM_SIGNATURES: ['sig_id','form_id','role','site_id','signer_name','signer_title',
                    'signer_uid','signed_at','covers_hash','status','ink'],

  /* A page that was deleted. Without this a phone that already holds it would
     keep it for ever: the row is gone from the server, so nothing would ever
     mention it again. The same reasoning as VARCHIVE for supervisions. */
  FORM_GONE:    ['entry_id','form_id','site_id','deleted_by','deleted_at']
};


/* ═══════════════════════════════════════════════════════════════════════════
   THE REGION'S FACILITY REGISTER, SO THE WORKBOOK HAS IT TOO

   The eighty-six facilities have always lived inside index.html, which is why
   the SITES tab was empty and why facilities that were planned and not yet
   visited appeared on the public page as S012 rather than by name.

   The ids are not invented here. The app builds them as S001, S002 … in the
   order of its own register, so the id below is the SAME id that is already in
   the VISITS rows and in each cycle's plan. Writing these rows therefore names
   facilities that are already referred to everywhere else; it does not create
   anything new.

   RUN  remplirSites()  ONCE from this editor. It only ever adds or updates a row
   in the SITES tab, keyed on the id, and it writes nothing anywhere else — your
   supervisions are not reachable from it. Running it twice changes nothing.
   ═══════════════════════════════════════════════════════════════════════════ */
var REGISTRE = [
  ["S001","Bafang","Bafang-Chefferie","CSI Famkeu"],
  ["S002","Bafang","Manila","Hôpital Ad lucem Banka-Bafang"],
  ["S003","Bafang","Mouankeu","HD Bafang"],
  ["S004","Bafang","Ndokovi","CSI Ndokovi"],
  ["S005","Baham","Baham","CSI Demgo"],
  ["S006","Baham","Bahiala Cheffou","CSI Bahiala"],
  ["S007","Baham","Bangou-Carrefour","CMA Bangou Carefour"],
  ["S008","Baham","Bangou-Ville","CMA Bangou"],
  ["S009","Baham","Bapa Bametchetcha","CSI de Bapa"],
  ["S010","Baham","Batie","CMA Batie"],
  ["S011","Bamendjou","Bamendjou","HD Bamendjou"],
  ["S012","Bandja","Bandja-Ville","HD Bandja"],
  ["S013","Bandja","Fotouni","CMA de Foutouni Ex CSI"],
  ["S014","Bandjoun","Dja","HD Bandjoun"],
  ["S015","Bandjoun","Mbouo","Hopital EEC Mbouo"],
  ["S016","Bandjoun","Pete","Hopital Ad Lucem"],
  ["S017","Bandjoun","Semto","CMC Mission Catholique de Semto"],
  ["S018","Bandjoun","Yom","CMA Poumougne"],
  ["S019","Bangangte","Bamena","CSI Bamena"],
  ["S020","Bangangte","Bangangte","HD Bangangté"],
  ["S021","Bangangte","Bangoua","Hôpital EEC Bangoua"],
  ["S022","Bangangte","Bazou","CMA Bazou"],
  ["S023","Bangangte","Tonga","CMA Tonga"],
  ["S024","Bangourain","Bangourain","HD Bangourain"],
  ["S025","Bangourain","Kouhouat","CSI Kouhouat"],
  ["S026","Bangourain","Koumengba","CSI Koumengba"],
  ["S027","Batcham","Batcham Chefferie","CSI Batcham Chefferie"],
  ["S028","Batcham","Batcham Fiela","CSI Bameffo"],
  ["S029","Batcham","Batcham Ville","HD Batcham"],
  ["S030","Dschang","Baleveng","CMA Nkong Ni"],
  ["S031","Dschang","Doumbouo","CSI Doumbouo"],
  ["S032","Dschang","Fiala Foreke","Hopital Regional Annexe de Dschang (Ex HD)"],
  ["S033","Dschang","Fometa","CSI Fometa"],
  ["S034","Dschang","Ndoh-Djutsitsa","CMA Ndoh-Djuttitsa"],
  ["S035","Dschang","Siteu","Hopital St Vincent de Paul"],
  ["S036","Foumban","Foumban Nord","CS Medicalise Kueka"],
  ["S037","Foumban","Foumban Ouest","CMA Koukouet-Maloum"],
  ["S038","Foumban","Foumban Sud","HRa Foumban (Ex HD)"],
  ["S039","Foumban","Koupa Kagnam","CMA Koupa-Kagnam (Ex CSI)"],
  ["S040","Foumban","Koupa Matapit","CMA de Koupa Matapit"],
  ["S041","Foumban","Mambain","CMA Mambain"],
  ["S042","Foumban","Mataket","CMA Mataket"],
  ["S043","Foumban","Njisse","Hopital Protestant Njisse"],
  ["S044","Foumbot","Baigom 1","CSI Kwen Baïgom"],
  ["S045","Foumbot","Fosset","CSI Fosset"],
  ["S046","Foumbot","Foumbot 1","HD Foumbot"],
  ["S047","Foumbot","Foumbot 3","CSI Nkoundoubain"],
  ["S048","Foumbot","Foumbot 4","CSI Mbantou"],
  ["S049","Foumbot","Maka 2","CSI Maka 2"],
  ["S050","Foumbot","Momo","CSI Momo"],
  ["S051","Galim","Galim","HD Galim"],
  ["S052","Kekem","Kekem","HD Kekem"],
  ["S053","Kouoptamo","Chanas","CSI Chanas"],
  ["S054","Kouoptamo","Kouoptamo","HD Kouoptamo"],
  ["S055","Kouoptamo","Njintapon","CSI de Njitapon"],
  ["S056","Malantouen","Magba","CMA Magba"],
  ["S057","Malantouen","Malantouen","HD Malantouen"],
  ["S058","Malantouen","Matta Barrage","CSI Matta - barrage"],
  ["S059","Malantouen","Ngounso","CS BBHC Ngounso"],
  ["S060","Massangam","Massangam","HD Massangam"],
  ["S061","Mbouda","Bafounda","CSI Bamendjo"],
  ["S062","Mbouda","Mbouda Nord","HD Mbouda"],
  ["S063","Mbouda","Mbouda Sud","CMA Lepi"],
  ["S064","Mbouda","Mbouda-Ouest","Hôpital Ad Lucem Mbouda"],
  ["S065","Mbouda","Toumaka","CMA Babadjou"],
  ["S066","Mifi","Badiembou","CM de la Police"],
  ["S067","Mifi","Badiembou","CSI Badiembou"],
  ["S068","Mifi","Batoukop","CSI Batoukop"],
  ["S069","Mifi","Djeleng","CMA Djeleng"],
  ["S070","Mifi","Famla 1","Bafoussam Baptist Hospital - CBC Bamendzi"],
  ["S071","Mifi","Famla 1","HD MIFI FAMLA"],
  ["S072","Mifi","Kamkop","CS Prossaba"],
  ["S073","Mifi","King Place","PHC ACHA Annexe TAMDJA"],
  ["S074","Mifi","Kongso Bamougoum","CMA Kongso"],
  ["S075","Mifi","Kouogouo","CS Sacré Coeur"],
  ["S076","Mifi","Lafe Baleng","CMA Lafe-Baleng"],
  ["S077","Mifi","Tocket","CS la Paix"],
  ["S078","Mifi","Tyo","HR Bafoussam"],
  ["S079","Penka Michel","Balessing","CMA Balessing"],
  ["S080","Penka Michel","Bamendou 2","CSI Bamendou 2"],
  ["S081","Penka Michel","Bamendou-Chefferie","CSI Bamendou Chefferie"],
  ["S082","Penka Michel","Baneghang","CSI Bassossia"],
  ["S083","Penka Michel","Centre urbain","CSI Penka Michel"],
  ["S084","Santchou","Santchou","HD Santchou"]
];

/** Run this from the editor: Exécuter ▸ remplirSites. Takes a few seconds. */
function remplirSites(){
  var sh = sheet('SITES'), map = headerMap(sh);
  var have = {};
  rowsOf('SITES').forEach(function(r){ have[String(r.site_id || '')] = r; });
  var width = sh.getLastColumn();
  var add = [], upd = 0;
  REGISTRE.forEach(function(x){
    var cur = have[x[0]];
    if(cur){
      /* already there: only fill what is blank, never overwrite a correction
         somebody has typed into the workbook by hand */
      var cells = {};
      if(!String(cur.district || '').trim()) cells.district = x[1];
      if(!String(cur.area || '').trim())     cells.area     = x[2];
      if(!String(cur.facility || '').trim()) cells.facility = x[3];
      if(!String(cur.region || '').trim())   cells.region   = REGION_DEFAULT;
      if(!String(cur.status || '').trim())   cells.status   = 'ACTIVE';
      if(Object.keys(cells).length){
        Object.keys(cells).forEach(function(c){
          if(map[c] !== undefined) sh.getRange(rowOfSite(sh, map, x[0]), map[c] + 1).setValue(cells[c]);
        });
        upd++;
      }
      return;
    }
    var row = new Array(width).fill('');
    var o = {site_id:x[0], district:x[1], area:x[2], facility:x[3],
             status:'ACTIVE', version:1, region:REGION_DEFAULT, updated_at:new Date()};
    Object.keys(o).forEach(function(c){
      var i = map[c]; if(i !== undefined && i < width) row[i] = o[c];
    });
    add.push(row);
  });
  if(add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, width).setValues(add);
  setSetting('sites_published_at', new Date().getTime());
  setSetting('sites_published_by', 'éditeur Apps Script');
  var out = 'SITES : ' + add.length + ' ligne(s) ajoutée(s), ' + upd
          + ' complétée(s). Total ' + (sh.getLastRow() - 1) + '.'
          + '\n\nAucune supervision n\'a été touchée.';
  Logger.log(out);
  return out;
}
function rowOfSite(sh, map, id){
  var last = sh.getLastRow(); if(last < 2) return 2;
  var ids = sh.getRange(2, map['site_id'] + 1, last - 1, 1).getValues();
  for(var i = 0; i < ids.length; i++) if(String(ids[i][0]) === String(id)) return i + 2;
  return last + 1;
}

/* ------------------------------------------------------------------ setup */
function setup(){
  var ss = SpreadsheetApp.openById(SHEET_ID);
  Object.keys(TABS).forEach(function(name){
    var sh = ss.getSheetByName(name);
    if(!sh) sh = ss.insertSheet(name);
    if(sh.getLastRow() === 0){
      sh.getRange(1,1,1,TABS[name].length).setValues([TABS[name]])
        .setFontWeight('bold').setBackground('#0B3C71').setFontColor('#FFFFFF');
      sh.setFrozenRows(1);
    } else {
      addMissingColumns(sh, TABS[name]);   // safe upgrade: keeps every existing row
    }
    sh.protect().setWarningOnly(true);
  });
  ensureSlots();
  var filled = backfillScope();
  var def = ss.getSheetByName('Sheet1') || ss.getSheetByName('Feuille 1');
  if(def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  driveFolder();
  return 'OK — ' + Object.keys(TABS).length + ' tabs ready. '
       + filled.sites + ' facility row(s) given a region, '
       + filled.users + ' privileged account(s) given a level.';
}

/** THE UPGRADE, AND IT MUST BE INVISIBLE.
 *
 *  Two new ideas arrive in the workbook — a facility belongs to a region, and a
 *  privileged account has a level — and on the morning of the upgrade neither cell
 *  has anything in it. An empty cell must therefore mean EXACTLY what the region
 *  has always done, or the first pull after the deployment hands somebody less
 *  data than they had yesterday and a supervision cycle stops.
 *
 *  So every existing facility is written as 'Ouest', and every existing privileged
 *  account is written at the level its kind has always held. Nothing is guessed at
 *  read time, because a guess is a thing that can be got wrong later; it is written
 *  down once, here, and can be read and corrected in the workbook by a human being.
 *
 *  Only BLANK cells are touched. Re-running setup() a second time changes nothing,
 *  and a region or a level set by hand is never overwritten. */
function backfillScope(){
  var out = {sites:0, users:0};

  var sh = sheet('SITES'), map = headerMap(sh), last = sh.getLastRow();
  if(last > 1 && map['region'] !== undefined){
    var col = sh.getRange(2, map['region']+1, last-1, 1);
    var vals = col.getValues(), touched = false;
    for(var i=0;i<vals.length;i++){
      if(String(vals[i][0]||'').trim()) continue;
      vals[i][0] = REGION_DEFAULT; out.sites++; touched = true;
    }
    if(touched) col.setValues(vals);
  }

  var us = sheet('USERS'), um = headerMap(us), ul = us.getLastRow();
  if(ul > 1 && um['grade'] !== undefined){
    var width = us.getLastColumn();
    var rows = us.getRange(2,1,ul-1,width).getValues();
    for(var r=0;r<rows.length;r++){
      var role = String(rows[r][um['role']]||'').toUpperCase();
      if(role !== 'SUPER' && role !== 'ADMIN') continue;      // only a slot has a level
      if(String(rows[r][um['grade']]||'').trim()) continue;   // already graded
      rows[r][um['grade']] = GRADE_FALLBACK[role];
      if(um['regions'] !== undefined && !String(rows[r][um['regions']]||'').trim())
        rows[r][um['regions']] = REGION_DEFAULT;
      us.getRange(r+2, 1, 1, width).setValues([rows[r]]);
      out.users++;
    }
  }
  return out;
}

/** Which level and which places this account holds — the ONE place that is decided.
 *
 *  Returns {found, grade, regions, districts, all, stamp}. `all` is true when nothing
 *  is narrowed, which is what a national account and today's regional team both get.
 *
 *  A district grade with no district is NOT "everything": it is nothing, and that is
 *  the same rule the app has had since an emptied supervisor silently saw the whole
 *  West. An empty scope means nothing, never everything.
 *
 *  `stamp` changes whenever the level or the places change. A phone compares it with
 *  the one it is holding and, when it differs, asks for everything again — otherwise
 *  rows that came INTO scope without changing would never arrive, because they are
 *  older than the phone's `since`. */
function scopeFor(uid){
  var out = {found:false, grade:'', regions:[], districts:[], sites:[],
             all:true, degraded:false, uid:'', stamp:''};
  uid = String(uid || '').trim();
  if(!uid) return out;                       // an app too old to say who is asking
  var row = userRow(uid);
  if(!row) return out;                       // a merged-away or wiped account
  out.found = true;
  out.uid   = uid;
  out.grade = gradeOf(row);
  out.regions   = scopeList(row['regions']);
  out.districts = scopeList(row['districts']);
  out.sites     = scopeList(row['sites']);
  var role = String(row['role']||'').toUpperCase();
  var slot = (role === 'SUPER' || role === 'ADMIN');

  if(!slot){
    /* A supervisor or a facility focal point. Their reach has always been their
       districts plus their own facility, and the app has always filtered the
       display on exactly that. Saying it HERE too is what stops one district's
       supervisions from sitting in eighty-three other people's telephones — the
       larger half of the privacy problem, and the one nobody could see. */
    out.grade = 'district';
    out.all = !(out.districts.length || out.sites.length);
    if(role === 'MENTOR'){ out.all = false; out.districts = []; }
  } else if(out.grade === 'national'){
    out.all = true; out.regions = []; out.districts = [];
  } else if(out.grade === 'region'){
    out.all = !out.regions.length;           // a region grade with no region named = the one region
    out.districts = [];
  } else if(out.grade === 'district'){
    /* THE REGIONS CELL IS CLEARED, AND THIS LINE IS THE WHOLE RELEASE.
       A district-level post sits inside a region, so its `regions` cell is very
       often filled in too — scopeSet writes it, a hand-edit writes it, the default
       for a new post writes it. districtIn() passes a row whose REGION is in scope,
       which is correct for a regional console and catastrophic here: 'Ouest' in the
       cell let every district through, the lead received all twenty, and the stamp
       even said 'district' while it happened. A district grade is placed by its
       districts and by nothing else. */
    out.regions = [];
    out.all = !out.districts.length;
  } else {
    out.all = true;                          // unreadable level: today's behaviour, never less
  }

  /* ---- THE FLOOR, AND WHY IT IS NOT A HOLE -----------------------------------
     An account that resolves to NO place gets everything, and the payload says so.
     That looks like the opposite of the rule the app has held since an emptied
     supervisor silently saw the whole West — and it is not, because the two rules
     are about two different things:

       DISPLAY  (the app)     an empty scope shows NOTHING. Unchanged. That is what
                              keeps a supervisor off another district's figures.
       TRANSPORT (this file)  an empty scope sends EVERYTHING, and flags it.

     Sending nothing does not protect anybody; it empties a field telephone in the
     middle of a cycle and looks exactly like a server that has lost the data. An
     empty scope is a gap in the workbook, not an instruction, so it is reported
     rather than obeyed: `degraded` travels in the payload, the console counts the
     accounts in that state, and a human being fixes the cell.
     scopeSet() refuses to CREATE this state, so it can only arrive by hand. */
  if(out.all && !(out.grade === 'national' ||
                  (out.grade === 'region' && !out.regions.length) ||
                  !out.grade))
    out.degraded = true;

  out.stamp = [out.grade, out.all ? '*' : '', out.regions.join('|'),
               out.districts.join('|'), out.sites.join('|')].join('/');
  return out;
}

/* ---- THE ROW-BY-ROW TEST ---------------------------------------------------
   Everything the pull sends is filtered through these two, and nothing else, so
   there is exactly one definition of "inside my scope" to get right.

   districtIn() answers for a district name; siteIn() answers for a site id and
   is what almost every row actually carries. A site the workbook does not know
   is let through rather than dropped: a supervision whose facility was renamed
   must not vanish from the console that has to decide what to do about it. */
var _SITE_IDX = null, _DIST_REG = null;
function siteIndex(){
  if(_SITE_IDX) return _SITE_IDX;
  _SITE_IDX = {}; _DIST_REG = {};
  var put = function(id, dis, reg){
    id = String(id || ''); if(!id || _SITE_IDX[id]) return;
    dis = String(dis || '');
    reg = String(reg || '').trim() || REGION_DEFAULT;
    _SITE_IDX[id] = {district:dis, region:reg};
    if(dis && !_DIST_REG[dis]) _DIST_REG[dis] = reg;
  };
  rowsOf('SITES').forEach(function(r){ put(r.site_id, r.district, r.region); });
  /* ---- AND FROM THE WORK ITSELF, WHICH IS WHAT SAVED THIS -----------------------
     The eighty-four facilities live inside the app, so the SITES tab was never
     filled in. With it empty this index was empty, every siteIn() test fell through
     to its "a facility the workbook does not know is never silently dropped" branch,
     and EVERY ACCESS SCOPE SILENTLY FAILED OPEN: a district cluster lead was sent
     all twenty districts while the payload said district level.

     Failing open was the right call for one renamed facility and exactly the wrong
     one for an empty register, and the difference between the two cases is not
     something the test could see. So the index no longer depends on that tab: a
     supervision and a declaration both carry their own district, and that is enough
     to place them. SITES still wins where it has a row, because it is the only
     source that also carries the area and the region. */
  rowsOf('VISITS').forEach(function(r){ put(r.site_id, r.district, ''); });
  rowsOf('FORM_ENTRIES').forEach(function(r){ put(r.site_id, r.district, ''); });
  return _SITE_IDX;
}
/* Which region a district sits in, read off the facility list rather than kept in a
   second place that could disagree with it. A district nobody has a facility in
   reads as the default region, which is the only answer that cannot lose data. */
function districtRegion(d){
  siteIndex();
  return _DIST_REG[String(d||'')] || REGION_DEFAULT;
}
function districtIn(sc, district, region){
  if(sc.all) return true;
  if(sc.districts.length && sc.districts.indexOf(String(district||'')) >= 0) return true;
  if(sc.regions.length && sc.regions.indexOf(String(region||REGION_DEFAULT)) >= 0) return true;
  return false;
}
function siteIn(sc, siteId){
  if(sc.all) return true;
  siteId = String(siteId||'');
  if(!siteId) return true;                       // a row with no facility belongs to nobody's district
  if(sc.sites.length && sc.sites.indexOf(siteId) >= 0) return true;
  var s = siteIndex()[siteId];
  if(!s) return true;                            // unknown facility: never silently dropped
  return districtIn(sc, s.district, s.region);
}
/* A person's OWN work comes back whatever the scope says. This is the promise that
   makes the whole release safe to deploy on a Monday: a mistake in a scope cell can
   cost somebody the region's figures, and it can never cost them their own. */
function minePull(sc, uid){
  return sc.found && String(uid||'') && String(uid) === sc.uid;
}
/* Who wrote a Journal line, read once and kept. The Journal is the longest thing
   the pull touches — eight hundred lines — and reading the roster for each of them
   would turn one pull into eight hundred sheet reads. */
var _AUTHOR_IDX = null;
function authorOf(uid){
  uid = String(uid||''); if(!uid) return null;
  if(!_AUTHOR_IDX){
    _AUTHOR_IDX = {};
    userRows().forEach(function(u){ if(u && u.id) _AUTHOR_IDX[String(u.id)] = u; });
  }
  return _AUTHOR_IDX[uid] || null;
}
/* An ACCOUNT inside this scope. A privileged account is always visible — a
   district lead must be able to telephone the regional lead — and an ordinary
   account is visible when any of its districts or facilities is in scope. An
   account with no scope of its own is visible to everybody, because an enrolment
   that nobody can see is an enrolment nobody can approve. */
function userInScope(sc, u){
  if(sc.all) return true;
  if(!u) return false;
  if(String(u.id) === sc.uid) return true;
  var role = String(u.role||'').toUpperCase();
  if(role === 'SUPER' || role === 'ADMIN') return true;
  var ds = Array.isArray(u.districts) ? u.districts : [];
  var ss = Array.isArray(u.sites) ? u.sites : [];
  if(!ds.length && !ss.length) return true;
  for(var i=0;i<ds.length;i++) if(districtIn(sc, ds[i], districtRegion(ds[i]))) return true;
  for(var k=0;k<ss.length;k++) if(siteIn(sc, ss[k])) return true;
  return false;
}
/** The eight privileged slots (2 administrators + 6 super users) exist from the first
 *  setup(), unassigned and unclaimable.
 *  An unassigned slot has no name, so it appears nowhere and can be signed into by nobody. */
function ensureSlots(){
  ADMIN_SLOTS.concat(SUPER_SLOTS).forEach(function(sl){
    if(userRow(sl.id)) return;
    var role = (sl.id.charAt(0)==='A' ? 'ADMIN' : 'SUPER');
    upsert('USERS','user_id',sl.id,{
      user_id:sl.id, name:'', role:role,
      districts:SCOPE_ALL, status:'ACTIVE', active:true,
      /* A new post is created at the level its kind has always had: an
         administrator national, a super user regional. Narrowing it to a
         district is a decision somebody takes, never a default. */
      grade:GRADE_FALLBACK[role], regions:REGION_DEFAULT, title:'',
      updated_at:new Date()});
  });
}

/** Append any header this version expects but the sheet does not have yet.
 *  Existing data is never moved, reordered or deleted. Re-running setup() is safe. */
function addMissingColumns(sh, wanted){
  var have = sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getValues()[0]
               .map(function(h){ return String(h).trim(); });
  var missing = wanted.filter(function(w){ return have.indexOf(w) === -1; });
  if(!missing.length) return 0;
  sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing])
    .setFontWeight('bold').setBackground('#0B3C71').setFontColor('#FFFFFF');
  return missing.length;
}

function driveFolder(){
  var it = DriveApp.getFoldersByName(DRIVE_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(DRIVE_FOLDER);
}
/* One connection to the workbook per request: opening it is the slowest single call,
   and a request used to open it again for every sheet it touched.       (v5.8.3) */
var _SS = null;
function sheet(name){
  var ss = _SS || (_SS = SpreadsheetApp.openById(SHEET_ID));
  var sh = ss.getSheetByName(name);
  if(!sh){ setup(); sh = ss.getSheetByName(name); }
  return sh;
}
/** Address columns by HEADER NAME, never by position — a reordered column must not break the API. */
function headerMap(sh){
  var h = sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0];
  var m = {}; h.forEach(function(k,i){ m[String(k).trim()] = i; });
  return m;
}
/** Write a row by HEADER NAME.
 *
 *  This used to build the row in TABS order and drop it into columns 1..N. That is only
 *  correct while the sheet's physical column order happens to match TABS. It does not:
 *  addMissingColumns() appends a new column at the END of the sheet, while a new field
 *  added to TABS usually sits in the middle. From then on every value after the first
 *  divergence lands one column to the side — a status cell receives the "active" flag, a
 *  sites cell receives a date or a device string. That is what put approved supervisors
 *  on the "enrolment refused" screen.
 *
 *  Now each value is placed at the position the SHEET gives that header, so the physical
 *  order can be anything at all. Columns the sheet does not have are skipped, never shifted. */
function upsert(name, keyCol, keyVal, obj){
  var sh = sheet(name), map = headerMap(sh);
  var width = sh.getLastColumn();
  var row = new Array(width).fill('');
  Object.keys(obj).forEach(function(c){
    var i = map[c];
    if(i === undefined || i >= width) return;
    if(obj[c] !== undefined && obj[c] !== null) row[i] = obj[c];
  });
  var last = sh.getLastRow();
  if(last > 1 && keyCol && map[keyCol] !== undefined){
    var ki = map[keyCol];
    var keys = sh.getRange(2, ki+1, last-1, 1).getValues();
    for(var r=0; r<keys.length; r++){
      if(String(keys[r][0]) === String(keyVal)){
        sh.getRange(r+2, 1, 1, width).setValues([row]); return 'updated';
      }
    }
  }
  sh.getRange(sh.getLastRow()+1, 1, 1, width).setValues([row]); return 'inserted';
}
/* upsert() writes a WHOLE row: every column it is not given is blanked. That
   is what we want when the app sends a complete record, and exactly what we
   must not do when changing one field. patch() reads the row that is there
   and writes it back with the change applied. */
function patch(name, keyCol, keyVal, obj){
  var cur = null, rows = rowsOf(name);
  for(var i = 0; i < rows.length; i++){
    if(String(rows[i][keyCol]) === String(keyVal)){ cur = rows[i]; break; }
  }
  if(!cur) return 'missing';
  Object.keys(obj).forEach(function(k){ cur[k] = obj[k]; });
  return upsert(name, keyCol, keyVal, cur);
}
function saveFile(dataUrl, name){
  if(!dataUrl || dataUrl.indexOf('base64,') < 0) return '';
  try{ return API_BASE + '/file/' + FILES.put(dataUrl, name); }
  catch(e){ return 'ERR:'+e; }
}

/* ------------------------------------------------------------------ API */
function doPost(e){
  freshCaches();
  var lock = LockService.getScriptLock();
  try{
    /* Eight seconds, not twenty-five. A write that cannot start in eight seconds is
       queued behind something long, and the honest answer is to say so and let the phone
       come back — it keeps everything in its outbox and loses nothing. Twenty-five
       seconds of silence is long enough for a phone on mobile data to give up on the
       request entirely, and the app then reported a refusal that had never happened. */
    if(!lock.tryLock(8000))
      return json({ok:false, busy:true, error:'server busy — another write is in progress'});
    var b = JSON.parse(e.postData.contents);
    if(b.token !== TOKEN) return json({ok:false, error:'bad token'});
    var p = b.payload;

    /* ---- NOTHING FROM BEFORE THE RESET MAY COME BACK ---------------------------------
       A phone that was offline when the workbook was reset still holds its test
       supervisions in its outbox. On the next launch the app fires its push and its reads
       at the same moment, unordered — so the push can win, and the test data lands back in
       a workbook that was just cleaned. The phone then wipes itself, and the rows stay on
       the server for ever.

       The reset line belongs to the server, not to the ordering of two requests. Anything
       generated BEFORE the reset is test data by definition and is refused here — with
       ok:true, so the phone lets go of it instead of retrying for ever, and with a line in
       the Journal so nothing disappears in silence. */
    var dropped = beforeReset(b.kind, p);
    if(dropped) return json({ok:true, dropped:true, why:'generated before the reset'});

    /* ---- RESERVED WRITES -----------------------------------------------------------
       Hiding a button on a telephone is a courtesy to the person holding it. It is not
       a control: the same push can be sent by a phone running last month's app, which
       never heard of the restriction, or by anybody who edits the request. So the
       refusal lives here, where the data is, and the app's hidden buttons are the
       courtesy on top of it.

       Only the kinds named in RESERVED are tested. A supervisor submitting a
       supervision, a district lead approving one, a facility closing a recommendation:
       none of them is listed, so none of them changes behaviour by one byte. That is
       deliberate — this release must not be able to refuse a day's field work.

       An unidentified caller is NOT refused, for the same reason as the pull: an app
       too old to name itself must keep working. It is recorded instead, so a reserved
       write arriving without a name is visible in the Journal rather than silent. */
    var reserve = RESERVED[b.kind];
    if(reserve){
      var who = scopeFor(b.uid);
      if(who.found && (GRADE_RANK[who.grade] || 0) < GRADE_RANK[reserve]){
        saveAudit({id:'RF-'+new Date().getTime(), ts:new Date().getTime(),
          user:String((userRow(String(b.uid))||{})['name']||''), uid:String(b.uid||''),
          action:'REFUSED', entity:'scope',
          detail:b.kind + ' requires ' + reserve + ' level; this account is ' + who.grade});
        return json({ok:false, refused:true, need:reserve, have:who.grade,
          error:'this account is at ' + who.grade + ' level — ' + b.kind
              + ' belongs to the ' + reserve + ' team'});
      }
      /* v6: an unidentified caller is refused for reserved kinds (it was only recorded) */
      if(!who.found){
        saveAudit({id:'RU-'+new Date().getTime(), ts:new Date().getTime(),
          user:'', uid:String(b.uid||''), action:'REFUSED', entity:'scope',
          detail:'reserved write ' + b.kind + ' refused: caller not identified'});
        return json({ok:false, refused:true, need:reserve, error:'unidentified account — ' + b.kind + ' refused'});
      }
    }

    switch(b.kind){
      case 'user':      saveUser(p); break;
      case 'userFlag':  setUserFlags(p); break;
      case 'siteReq':   saveSiteReq(p); break;
      case 'visit':     saveVisit(p); break;
      case 'message':   saveMessage(p); break;
      case 'thread':    saveThread(p); break;
      case 'questions': saveQuestions(p); break;
      case 'cycle':     saveCycle(p); break;
      case 'audit':     saveAudit(p); break;
      case 'merge':     return json(mergeAccounts(p));
      case 'assign':    return json(assignSlot(p));
      case 'release':   return json(releaseSlot(p));
      case 'recode':    return json(recodeSlot(p));
      case 'pinSet':    return json(pinSet(p));
      /* Compared by POST and never by GET: a query string ends up in logs, in
         history and in a referrer, and a PIN has no business in any of them. */
      case 'pinCheckPost': return json(pinVerify(p));
      case 'pinKey':    return json(pinKey(p));
      case 'resolve':   return json(resolveConflict(p));
      case 'roleReq':   return json(roleRequest(p));
      case 'roleGrant': return json(roleGrant(p));
      case 'scopeSet':  return json(scopeSet(p));
      case 'penSet':    return json(penSet(p));
      case 'penReq':    return json(penReq(p));
      case 'qPublish':  return json(publishQuestions(p));
      case 'sites':     return json(saveSites(p));
      case 'formPublish':
        /* An instrument's STATE (in development / open / closed / archived) is the
           administrator's decision alone. Other consoles may still republish an
           instrument (its option lists) but never change its state. */
        var curForm = rowsOf('FORMS').filter(function(r){ return String(r.form_id) === String((p || {}).id || ''); })[0];
        var newSt = String((p || {}).status || 'DRAFT').toUpperCase();
        var oldSt = curForm ? String(curForm.status || '').toUpperCase() : '';
        if(newSt !== oldSt){
          var caller = userRow(String(b.uid || '')) || {};
          if(String(caller['role'] || '').toUpperCase() !== 'ADMIN')
            return json({ok:false, refused:true,
              error:'only an administrator can change the status of an instrument'});
        }
        return json(publishForm(p));
      case 'formEntry':   return json(saveFormEntry(p));
      case 'request':     return json(saveRequest(p, String(b.uid || '')));
      case 'reqAnswer':   return json(saveReqAnswer(p, String(b.uid || '')));
      case 'reqReview':   return json(reviewReqAnswer(p, String(b.uid || '')));
      case 'recStatus':   return json(saveRecStatus(p, String(b.uid || '')));
      case 'formApprove': return json(approveFormEntry(p, String(b.uid || '')));
      case 'formSign':    return json(signForm(p));
      case 'formDelete':  return json(deleteFormEntry(p));
      case 'syncReport':  return json(saveSyncReport(p));
      case 'roleRevoke':return json(roleRevoke(p));
      default: return json({ok:false, error:'unknown kind '+b.kind});
    }
    return json({ok:true, id:b.id});
  }catch(err){
    return json({ok:false, error:String(err)});
  }finally{
    try{ lock.releaseLock(); }catch(x){}
  }
}
/* THE PER-REQUEST CACHES.
   siteIndex(), districtRegion() and authorOf() each read a whole tab once and keep
   it, because the alternative is eight hundred sheet reads for one pull. Kept across
   two requests they would answer from a workbook that has since changed — a facility
   added a minute ago would be missing from the map, and a supervision at it would be
   let through or dropped on stale information. Apps Script may or may not reuse the
   execution context; this does not depend on knowing which. */
function freshCaches(){ _SITE_IDX = null; _DIST_REG = null; _AUTHOR_IDX = null; _SETTINGS = null; }

function doGet(e){
  freshCaches();
  var p = (e && e.parameter) || {};

  /* The public dashboard, and ONLY the public dashboard, is answered before
     the main password is checked — it has its own, and it must never be
     reachable with the supervisors' one. See dashPayload() at the end of
     this file for what it may and may not return. */
  if(p.action === 'dash'){
    if(String(p.rtoken || '') !== DASH_TOKEN)
      return json({ok:false, error:'bad dashboard token'});
    try{ return json(dashPayload(String(p.cycle || ''))); }
    catch(err){ return json({ok:false, error:String(err && err.message || err)}); }
  }

  if(p.token !== TOKEN) return json({ok:false, error:'bad token'});
  if(p.action === 'pull'){
    var sh = sheet('MESSAGES'), out = [];
    var last = sh.getLastRow();
    if(last > 1){
      var rows = sh.getRange(2,1,last-1,TABS.MESSAGES.length).getValues();
      var since = Number(p.since || 0);
      rows.forEach(function(r){
        var ts = new Date(r[7]).getTime();
        if(ts > since) out.push({id:r[0], threadId:r[1], scope:r[2], siteId:r[3],
                                 uid:r[4], who:r[5], body:r[6], ts:ts, read:[]});
      });
    }
    /* the conversations themselves travel with every pull: they are a handful of
       rows, and a message whose thread is missing is a message nobody can see */
    var threads = rowsOf('THREADS').map(function(r){
      return {id:String(r.thread_id), scope:r.scope||'GENERAL', siteId:r.site_id||'',
              visitId:r.visit_id||'', title:r.title||'',
              members:String(r.members||'').split(',').map(function(x){return x.trim();}).filter(Boolean),
              created:tms(r.created_at)||0};
    }).filter(function(t){ return t.id; });
    return json({ok:true, messages: out.slice(-200), threads: threads});
  }
  /* One device asking about itself: status, districts, PIN-reset code. */
  if(p.action === 'userstate'){
    var uid = String(p.uid||'');
    var one = userRows().filter(function(u){ return String(u.id) === uid; })[0];
    return json(withReset({ok:true, user: one || null}));
  }
  /* Central console: the roster, without PINs and without ID numbers — and now
     only the accounts the caller is responsible for. A district cluster lead
     approves enrolments in their districts; the other districts' identity
     documents are not theirs to read. An unidentified caller gets the whole
     roster, exactly as before, so an app too old to name itself is not locked out. */
  if(p.action === 'users'){
    var usc = scopeFor(p.uid);
    var roster = userRows();
    if(!usc.all) roster = roster.filter(function(u){ return userInScope(usc, u); });
    return json(withReset({ok:true, users: roster,
                           scope:{grade:usc.grade, all:usc.all, stamp:usc.stamp,
                                  degraded:usc.degraded}}));
  }
  /* The claim code, tested here and nowhere else. Burned on acceptance. */
  if(p.action === 'claim') return json(claimSlot(p));


  /* The privileged slots as every phone must see them: assigned or not, claimed or
     not. This is what lets the sign-in screen show "à activer" and refuse a PIN, and what
     makes a released slot disappear from the phone of whoever used to hold it. */
  if(p.action === 'slots'){
    /* One read of USERS for all the posts, instead of four sheet calls per post —
       the list took 18 seconds with 22 posts.                              (v5.8.3) */
    var byId = {};
    rowsOf('USERS').forEach(function(r){ var k = String(r['user_id']||''); if(k && !byId[k]) byId[k] = r; });
    var all = ADMIN_SLOTS.concat(SUPER_SLOTS).map(function(sl){
      var r = byId[sl.id] || {};
      return {id:sl.id, label:sl.label,
              role:(sl.id.charAt(0)==='A'?'ADMIN':'SUPER'),
              name:String(r['name']||''),
              phone:String(r['phone']||''),
              /* The level, the places and the job title. These travel to every phone
                 because they are the organisation chart, not a secret: it is how a
                 supervisor learns which district lead to telephone, and how the
                 administration screen can show who covers what without a second call.
                 Nothing here is a credential. */
              grade: gradeOf(r),
              regions:   scopeList(r['regions']),
              districts: scopeList(r['districts']),
              title: String(r['title']||''),
              assigned: !!String(r['name']||'').trim(),
              claimed: !!r['claimed_at'],
              /* THE STATE OF THE ACTIVATION CODE, so the console can say "expired,
                 issue another" instead of leaving the administrator to deduce it from
                 a refusal on somebody else's telephone. The code itself is never here
                 and never leaves claimSlot(). */
              hasCode:    !!String(r['claim_code']||'').trim(),
              /* WHETHER A PIN EXISTS — not the PIN, not its hash, not its salt.
                 This is what lets a phone that has never seen this post offer the
                 PIN door instead of demanding a code that was spent months ago. */
              hasPin:     !!String(r['pin_hash']||'').trim(),
              codeAt:     r['claim_code_at'] ? new Date(r['claim_code_at']).getTime() : 0,
              codeTtlMs:  CLAIM_TTL,
              active: r['active'] !== false && String(r['active']).toLowerCase() !== 'false'};
    });
    return json(withReset({ok:true, slots: all}));
  }

  /* Every device, whatever the role: the administrators' names and phone numbers.
     Nothing else — no PIN, no identity document, no other user. This is what makes
     a renamed super user appear under the new name on every phone. */
  if(p.action === 'admins'){
    var adm = userRows().filter(function(u){
        return (String(u.role) === 'SUPER' || String(u.role) === 'ADMIN')
            && String(u.name||'').trim();
      }).map(function(u){ return {id:u.id, name:u.name, phone:u.phone, role:u.role}; });
    return json(withReset({ok:true, admins: adm}));
  }
  /* The ONE place a temporary code is ever tested. The code is compared on the server
     and never sent back. A valid code is burned immediately: single use, and 24 hours
     of validity at most. Anything else answers a flat false. */
  if(p.action === 'pincheck'){
    var lk = LockService.getScriptLock();
    try{
      lk.waitLock(15000);
      var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow();
      if(last < 2) return json({ok:true, valid:false});
      var ids = sh.getRange(2, map['user_id']+1, last-1, 1).getValues();
      for(var i=0;i<ids.length;i++){
        if(String(ids[i][0]) !== String(p.uid||'')) continue;
        var row = i+2;
        var code = String(sh.getRange(row, map['pin_reset_code']+1).getValue()||'');
        var at   = sh.getRange(row, map['pin_reset_at']+1).getValue();
        var age  = at ? (new Date().getTime() - new Date(at).getTime()) : Infinity;
        var who = userRow(String(p.uid||''));
        if(codeLocked(who)) return json({ok:true, valid:false, locked:true});
        if(code && code !== String(p.code||'')) codeMiss(String(p.uid||''), who);
        if(!code || code !== String(p.code||'') || age > 24*3600*1000) return json({ok:true, valid:false});
        narrowWrite(String(p.uid||''), {pin_fail:0, pin_fail_at:''});
        sh.getRange(row, map['pin_reset_code']+1).setValue('');
        sh.getRange(row, map['pin_reset_at']+1).setValue('');
        sh.getRange(row, map['pin_help_at']+1).setValue('');
        /* The same one-time right to choose a PIN that claimSlot() hands out, so the
           PIN chosen next is saved on the ACCOUNT and works on any phone or address. */
        var tok = '';
        if(map['pin_set_token'] === undefined) addMissingColumns(sh, TABS.USERS);
        map = headerMap(sh);
        if(map['pin_set_token'] !== undefined && map['pin_set_at'] !== undefined){
          tok = Utilities.getUuid().replace(/-/g,'');
          sh.getRange(row, map['pin_set_token']+1).setValue(tok);
          sh.getRange(row, map['pin_set_at']+1).setValue(new Date());
        }
        return json({ok:true, valid:true, setToken:tok});
      }
      return json({ok:true, valid:false});
    }catch(err){ return json({ok:false, error:String(err)}); }
    finally{ try{ lk.releaseLock(); }catch(x){} }
  }
  /* ==================================================================
     THE MISSING HALF OF THE SYNC.
     Every phone pushed its work here and nothing ever came back except
     messages and the user roster. A supervision submitted on a
     supervisor's phone therefore never reached the console, so the
     coordination team had nothing to approve, and the facility's own
     focal point never received the report.
     This returns everything that changed since the caller last asked.
     ================================================================== */
  if(p.action === 'data'){
    var since = Number(p.since || 0);
    var full  = String(p.full || '') === '1';
    var out   = { ok:true, now: new Date().getTime(), version: SCRIPT_VERSION,
                  appExpected: APP_EXPECTED };

    /* ═══════════════════════════════════════════════════════════════════════
       WHO IS ASKING

       This used to read three parameters — token, since, full — and answer with
       every supervision, every answer, every recommendation, every account and
       every line of the Journal in the region. "Super users see everything" was
       therefore not a decision anybody had taken; it was the only thing the
       pull could do, and narrowing it inside the app would have been decoration:
       a cluster lead's telephone would still have been holding all twenty
       districts in its own storage.

       It now resolves the caller and sends their scope and nothing else.

       WHAT THIS IS AND IS NOT. Every telephone in the region shares one token,
       so this stops accidental exposure and casual curiosity — which is what
       the whole of the data on the whole of the phones amounts to in practice.
       It does not stop somebody who edits the request by hand: for that each
       account needs its own key, which is a release of its own and is written
       down in the deployment note rather than implied here.

       THE SAFETY NET, in three parts, because a scoping mistake must cost
       figures and never work:
         · an unidentified or unknown caller is answered exactly as before;
         · an account that resolves to no place is answered as before and the
           payload says `degraded` so the console can report it;
         · a person's own rows come back whatever the scope says.
       ═══════════════════════════════════════════════════════════════════════ */
    var sc  = scopeFor(p.uid);
    var mid = String(p.uid || '');
    /* District staff (role DISTRICT, v5.9.0) fill the district baseline and nothing of
       the mentorship: their district's supervisions and recommendations are not sent. */
    var myRole = String((userRow(mid) || {})['role'] || '').toUpperCase();
    var distOnly = ['DISTRICT','MENTOR'].indexOf(myRole) >= 0;
    /* A mentor / evaluator shares the pages of its facilities with the other mentors
       working them — drafts included, so two people filling one page online see each
       other's answers (merge3 keeps both). The district checklist follows the districts
       of those facilities. Nothing of any other instrument. (v5.25.5) */
    var mentor = myRole === 'MENTOR', mentorDist = {};
    if(mentor) sc.sites.forEach(function(id){ var s = siteIndex()[id]; if(s) mentorDist[String(s.district || '')] = 1; });
    out.scope = {grade:sc.grade, regions:sc.regions, districts:sc.districts,
                 all:sc.all, found:sc.found, degraded:sc.degraded, stamp:sc.stamp};
    /* consoles see what the phones in their scope still hold (v5.11.0) */
    var meRow = userRow(String(p.uid || '')) || {};
    if(['SUPER','ADMIN'].indexOf(String(meRow['role'] || '').toUpperCase()) >= 0){
      out.syncStatus = rowsOf('SYNC_STATUS').filter(function(r){
        if(sc.all) return true;
        var ds = String(r.districts || '').split(/\s*,\s*/);
        return ds.some(function(x){ return sc.districts.indexOf(x) >= 0; });
      }).map(function(r){
        var items = []; try{ items = JSON.parse(String(r.items || '[]')); }catch(e){}
        return {uid:String(r.uid), name:String(r.name || ''), role:String(r.role || ''),
                districts:String(r.districts || ''), ver:String(r.app_version || ''),
                device:String(r.device || ''), pending:Number(r.pending) || 0, parked:Number(r.parked) || 0,
                items:items, lastSync:tms(r.last_sync) || 0, at:tms(r.reported_at) || 0};
      });
    }

    var vRows = rowsOf('VISITS');
    var changed = vRows.filter(function(r){
      if(distOnly) return false;
      if(!(tms(r.updated_at) > since || tms(r.submitted_at) > since)) return false;
      return siteIn(sc, r.site_id) || String(r.supervisor_uid||'') === mid;
    });
    var wanted = {};
    out.visits = changed.map(function(r){
      wanted[String(r.visit_id)] = 1;
      return reviveVisit(r);
    });

    /* ANSWERS is the largest tab by far (64 rows per supervision) and only rows of
       the supervisions sent above are wanted. Most pulls send none, so reading the
       whole tab for nothing — every phone, every few seconds — was most of the
       server's load. It is read only when there is something to look up.  (v5.8.3) */
    var anyWanted = Object.keys(wanted).length > 0;
    out.answers = {};
    if(anyWanted) rowsOf('ANSWERS').forEach(function(r){
      var vid = String(r.visit_id); if(!wanted[vid]) return;
      var a; try{ a = JSON.parse(r.raw || 'null'); }catch(e){ a = null; }
      if(!a) a = flatAnswer(r);
      (out.answers[vid] = out.answers[vid] || {})[String(r.question_code)] = a;
    });

    out.swot = (anyWanted ? rowsOf('SWOT') : []).filter(function(r){ return wanted[String(r.visit_id)]; })
      .map(function(r){ return {visitId:String(r.visit_id),
        f:r.forces||'', w:r.faiblesses||'', o:r.opportunites||'', t:r.menaces||''}; });

    /* A recommendation moves on its own clock: the facility closes it long after the
       supervision was submitted. So it is pulled on its own updated_at, not the visit's. */
    out.actions = rowsOf('ACTIONS')
      .filter(function(r){
        if(distOnly) return false;
        if(!(tms(r.updated_at) > since || wanted[String(r.visit_id)])) return false;
        return wanted[String(r.visit_id)] || siteIn(sc, r.site_id);
      })
      .map(function(r){ return {
        id:String(r.action_id), visitId:String(r.visit_id), siteId:String(r.site_id),
        cycleId:String(r.cycle_id||''), qid:String(r.question_code||''), sec:r.section||'',
        root:r.root_cause||'', onsite:r.action_onsite||'', reco:r.recommendation||'',
        resp:r.responsible||'', deadline:fmtDate(r.deadline), status:r.status||'OPEN',
        siteNote:r.site_note||'', created:tms(r.created_at), updated:tms(r.updated_at) }; });

    /* A facility request names a district BEFORE and a district AFTER, and a brand-new
       facility has no site id at all — so the district cells are what decides, not the
       id. A transfer OUT of a district is as much that district's business as a
       transfer in, which is why both ends are tested. */
    out.siteReq = rowsOf('SITE_REQUESTS')
      .filter(function(r){
        if(!(tms(r.decided_at) > since || tms(r.submitted_at) > since)) return false;
        if(sc.all) return true;
        if(String(r.requester_uid||'') === mid) return true;
        if(String(r.site_id||'') && siteIn(sc, r.site_id)) return true;
        return districtIn(sc, r.district_after, districtRegion(r.district_after))
            || districtIn(sc, r.district_before, districtRegion(r.district_before));
      })
      .map(function(r){ return {
        id:String(r.request_id), ref:r.ref, type:r.type, siteId:String(r.site_id||''),
        before:{district:r.district_before, area:r.area_before, facility:r.facility_before},
        after:{district:r.district_after, area:r.area_after, facility:r.facility_after},
        source:r.source, docRef:r.doc_ref, docDate:fmtDate(r.doc_date), docFile:r.doc_file_url,
        reqName:r.requester, reqUid:r.requester_uid, reqFn:r['function'], reqMat:r.matricule,
        idType:r.id_type, phone:r.phone, email:r.email, justification:r.justification,
        status:r.status, decidedBy:r.decided_by, decidedAt:tms(r.decided_at),
        decisionNote:r.decision_note }; });

    /* A supervision archived after a double submission is DELETED from VISITS, so it
       would otherwise sit for ever on the phones that already had it — counting in
       nothing on the server and in everything on the phone. They learn it is gone here. */
    /* Declarations travel on every pull. They are small — a handful of rows —
       and a form nobody can see is a form nobody fills. */
    out.forms = rowsOf('FORMS').filter(function(r){
      return String(r.form_id || '') && String(r.status || '') !== 'ARCHIVED';
    }).map(function(r){
      var layout = null;
      var joined = String(r.layout || '') + String(r.layout2 || '')
                 + String(r.layout3 || '') + String(r.layout4 || '');
      try{ layout = JSON.parse(joined || 'null'); }catch(e){ layout = null; }
      return {id:String(r.form_id), title:String(r.title || ''),
              subtitle:String(r.subtitle || ''), status:String(r.status || 'DRAFT'),
              scope:String(r.scope || 'SITE'), fillers:String(r.fillers || 'SUPER'),
              opens:fmtDate(r.opens), closes:fmtDate(r.closes),
              version:Number(r.version) || 1, layout:layout};
    });
    var repForms = {};
    out.forms.forEach(function(f){ var k = String(((f.layout || {}).kind) || ''); if(k === 'tm' || k === 'dqa') repForms[f.id] = true; });
    out.formEntries = rowsOf('FORM_ENTRIES').filter(function(r){
      if(!(tms(r.updated_at) > since)) return false;
      if(mentor){
        if(String(r.filled_uid || '') === mid) return true;
        if(!repForms[String(r.form_id || '')]) return false;
        return String(r.site_id || '').indexOf('DIST-') === 0 ? !!mentorDist[String(r.district || '')]
                                                              : sc.sites.indexOf(String(r.site_id || '')) >= 0;
      }
      /* district staff receive their district page and, since v6.3.0, the SUBMITTED mentorship
         and DQA pages of their district's facilities (to read the report and follow up the
         recommendations) — never another instrument's pages, never a draft */
      if(distOnly && String(r.site_id || '').indexOf('DIST-') !== 0
         && !(repForms[String(r.form_id || '')] && ['SUBMITTED', 'APPROVED', 'SIGNED'].indexOf(String(r.status || '').toUpperCase()) >= 0)) return false;
      return siteIn(sc, r.site_id) || String(r.filled_uid||'') === mid;
    }).map(function(r){
      var data = null;
      try{ data = JSON.parse(String(r.data || 'null')); }catch(e){ data = null; }
      return {id:String(r.entry_id), formId:String(r.form_id || ''),
              siteId:String(r.site_id || ''), status:String(r.status || 'DRAFT'),
              by:String(r.filled_by || ''), uid:String(r.filled_uid || ''),
              at:tms(r.filled_at) || 0,
              updated:tms(r.updated_at) || 0, hash:String(r.content_hash || ''),
              approvedBy:String(r.approved_by || ''), approvedAt:tms(r.approved_at) || 0,
              sentBack: String(r.sent_back_by || '') ? {by:String(r.sent_back_by),
                at:tms(r.sent_back_at) || 0, why:String(r.sent_back_why || '')} : null,
              data:data};
    });

    /* The previous technical mentorship's DQA figures (archived, imported), for the comparison
       with the DQA. Sent to a phone that asks, and only when what it holds is not the same. */
    if(p.hist !== undefined){
      var hq = {};
      rowsOf('FORMS').forEach(function(r){
        var l = null; try{ l = JSON.parse(String(r.layout || '') + String(r.layout2 || '') + String(r.layout3 || '') + String(r.layout4 || '')); }catch(e){}
        if(l && l.hist && l.kind === 'dqa') hq[String(r.form_id)] = String((l.period || {}).key || '');
      });
      var hs = rowsOf('FORM_ENTRIES').filter(function(r){ return hq[String(r.form_id)] && siteIn(sc, r.site_id); }).map(function(r){
        var d = {}; try{ d = JSON.parse(String(r.data || '{}')) || {}; }catch(e){}
        return {s:String(r.site_id), q:hq[String(r.form_id)], v:d.v || {}};
      });
      var hk = mid + '-' + hs.length + '-' + JSON.stringify(hs).length;
      if(hk !== String(p.hist)){ out.hist = hs; out.histKey = hk; }
    }

    /* Routine requests: the ones addressed to the caller, the ones they sent, and all
       of them for a console account; answers likewise. */
    var rq = reqVisible(mid);
    out.requests = rq.requests; out.reqAnswers = rq.answers;
    out.recStatus = rowsOf('REC_STATUS').filter(function(r){ return String(r.rec_id || '') && recIn_(sc, r); }).map(function(r){
      return {id:String(r.rec_id), entryId:String(r.entry_id || ''), k:String(r.k || ''), item:String(r.item || ''),
              st:String(r.status || 'OPEN'), note:String(r.note || ''), by:String(r.by_name || ''), at:tms(r.at) || 0}; });

    /* Pages deleted since this phone last asked, so it drops its copy too. */
    out.formGone = rowsOf('FORM_GONE').filter(function(r){
      return tms(r.deleted_at) > since && siteIn(sc, r.site_id);
    }).map(function(r){ return {id:String(r.entry_id), formId:String(r.form_id || ''),
      siteId:String(r.site_id || ''), at:tms(r.deleted_at) || 0}; });

    /* Who may sign. The app cannot know this on its own, and a phone that does
       not know shows no Sign button to the very people who must sign. */
    out.formOfficers = {bo:String(getSetting('fm_bo_uid') || ''),
                        pi:String(getSetting('fm_pi_uid') || '')};

    /* Signatures travel too, so the phone that prints is the phone that knows
       whether the page it is about to print is certified. The drawn signature
       itself goes only to an account the workbook names as BO or PI. */
    /* A drawn signature is a forgery tool if it is handed to every phone that
       holds the app's token. It is sent only to the two people who gave it and
       to the accounts the workbook names as assembling the submission. Everyone
       else learns that a signature exists, not what it looks like. */
    var signer  = String(p.uid || '');
    var boUid   = String(getSetting('fm_bo_uid') || '');
    var piUid   = String(getSetting('fm_pi_uid') || '');
    var mayInk  = signer && (signer === boUid || signer === piUid ||
                  String(getSetting('fm_print_uids') || '').split(/[,;\s]+/)
                    .indexOf(signer) >= 0);
    out.formSignatures = rowsOf('FORM_SIGNATURES').filter(function(r){
      return String(r.sig_id || '') && siteIn(sc, r.site_id);
    }).map(function(r){
      var o = {id:String(r.sig_id), formId:String(r.form_id || ''),
               role:String(r.role || ''), siteId:String(r.site_id || ''),
               name:String(r.signer_name || ''), title:String(r.signer_title || ''),
               at:tms(r.signed_at) || 0, covers:String(r.covers_hash || ''),
               status:String(r.status || 'VALID')};
      if(mayInk) o.ink = String(r.ink || '');
      return o;
    });

    out.varchive = rowsOf('VARCHIVE').filter(function(r){ return tms(r.archived_at) > since; })
      .map(function(r){ return {id:String(r.visit_id), keptId:String(r.kept_id||''),
        at:tms(r.archived_at)}; });

    /* A phone still holding a merged-away account learns its new id from here. */
    out.merges = rowsOf('MERGES').filter(function(r){ return tms(r.merged_at) > since; })
      .map(function(r){ return {drop:String(r.drop_id), keep:String(r.keep_id),
        by:r.merged_by, at:tms(r.merged_at)}; });

    /* The console's Journal must be the REGION's history, not this one console's.
       Without this, a verification mission asking "who approved that?" gets an answer
       only if it happens to be holding the phone that did it. */
    /* THE JOURNAL. A line in it records a decision, not a facility, so it cannot be
       placed on the map the way a supervision can. It is therefore scoped by its
       AUTHOR: the regional team keeps the region's whole history, as it must for a
       verification mission, and a district lead keeps their own decisions and those
       of the people working in their districts. Nothing is deleted and nothing is
       rewritten — a narrower console simply reads a shorter Journal. */
    /* The Journal only ever grows and lines are appended in time order, and a phone
       keeps the last 800 at most — so only the end of the tab is read.    (v5.8.4) */
    out.audit = rowsTail('AUDIT', 3000).filter(function(r){
      if(!(tms(r.timestamp) > since)) return false;
      if(sc.all) return true;
      if(String(r.user_id||'') === mid) return true;
      return userInScope(sc, authorOf(r.user_id));
    })
      .map(function(r){ return {id:String(r.event_id), ts:tms(r.timestamp), user:r.user,
        uid:String(r.user_id||''), action:r.action, entity:r.entity, detail:r.detail,
        remote:true}; }).slice(-800);

    /* The reference data changes rarely and is bulky, so it travels only when asked for. */
    if(full){
      out.cycles = rowsOf('CYCLES').map(reviveCycle).filter(function(c){ return c && c.id && c.months.length; });

      /* the phones need to know WHICH questionnaire this is, or they cannot tell a
         newer one from an older one */
      out.qversion = String(getSetting('questionnaire_version')||'');
      out.questions = rowsOf('QUESTIONS').map(function(r){
        var items=null; try{ items = r.items? JSON.parse(r.items) : null; }catch(e){}
        var o = {id:String(r.question_code), code:String(r.question_code), n:Number(r.n)||0,
          sec:r.section, q:r.question_fr, type:r.type, dom:r.domain,
          weight:Number(r.weight)||1, active:String(r.active)!=='false' && r.active!==false,
          version:Number(r.version)||1};
        if(r.numerator)   o.num = r.numerator;
        if(r.denominator) o.den = r.denominator;
        if(r.default_den) o.defDen = Number(r.default_den);
        if(r.follow_up)   o.fu = r.follow_up;
        if(String(r.is_dqa)==='OUI')    o.dqa = 1;
        if(String(r.per_month)==='OUI') o.perMonth = true;
        if(items) o.items = items;
        /* ---- EVERYTHING BELOW USED TO BE LOST ON THE WAY BACK --------------------
           The phone rebuilt its questionnaire correctly at start-up and the very next
           pull replaced it with this object — which carried no subtitle, no gate, no
           carried denominator, no shared sample and no order. A per-month question came
           back without its flag, so its month stopped following the cycle and every DQA
           line read July. Nothing was wrong with the questionnaire; it was being undone
           twenty-five seconds after it was built. */
        if(r.subtitle)      o.sub = r.subtitle;
        if(String(r.gate)==='OUI' || r.gate===true) o.gate = true;
        if(r.den_from)      o.denFrom = String(r.den_from);
        if(r.sample_group)  o.sampleGroup = String(r.sample_group);
        if(String(r.no_child)==='OUI' || r.no_child===true) o.noChild = true;
        if(r.sort_order)    o.order = Number(r.sort_order);
        return o;
      }).filter(function(q){ return q.id && q.q; });

      out.sites = rowsOf('SITES').map(function(r){
        return {id:String(r.site_id), district:r.district, area:r.area, facility:r.facility,
                status:r.status||'ACTIVE', version:Number(r.version)||1,
                region:String(r.region||'').trim() || REGION_DEFAULT};
      }).filter(function(s){ return s.id; });
    }
    return json(withReset(out));
  }
  /* FIND MY ACCOUNT.
     Without this, a new or wiped phone can only offer "S'enrôler", so the person enrols a
     second time and you get two records for one human being. That is where every duplicate
     has come from. Here they type the phone number they enrolled with and their existing
     account is installed on the device.
     What travels back: what the sign-in screen needs to show, and nothing else.
     NEVER the PIN, never the identity-document number, never another person's record —
     a number that matches nothing returns nothing, so this cannot be used to browse the
     roster. The PIN is still required to actually get in. */
  if(p.action === 'find'){
    var digits = String(p.phone||'').replace(/[^0-9]/g,'');
    if(digits.length < 8) return json({ok:true, found:[]});
    var tail = digits.slice(-9);
    var out = userRows().filter(function(u){
      if(String(u.role) === 'SUPER') return false;
      var ph = String(u.phone||'').replace(/[^0-9]/g,'');
      return ph.length >= 8 && ph.slice(-9) === tail;
    }).map(function(u){
      return {id:u.id, name:u.name, role:u.role, fn:u.fn, matricule:u.matricule,
              idType:u.idType, idLast:u.idLast, phone:u.phone, email:u.email,
              districts:u.districts, sites:u.sites, status:u.status, active:u.active,
              decisionNote:u.decisionNote, enrolled:u.enrolled, hasPin:u.hasPin, tools:u.tools};
    });
    return json(withReset({ok:true, found: out}));
  }

  /* Before a supervisor starts a visit, the phone asks whether this facility has
     already been submitted for this cycle by somebody else. Cheap, and it stops the
     duplicate at the only moment it can still be stopped for free. */
  if(p.action === 'taken'){
    /* A facility is CLAIMED the moment somebody opens it, not when they submit it.
       This used to count only submitted work, so two supervisors could each be holding
       an open draft of the same facility with nothing to tell either of them — the
       collision surfaced days later, as a double submission neither could undo. */
    var rows = claimedVisitRows(String(p.cycleId||''), String(p.siteId||''));
    return json({ok:true, taken:rows.length, by:rows.map(function(r){
      return {supervisor:String(r.supervisor||''), uid:String(r.supervisor_uid||''),
              date:fmtDate(r.visit_date), status:String(r.status||''),
              id:String(r.visit_id)};
    })});
  }
  if(p.action === 'ping') return json({ok:true, app:'ATHECS', version:SCRIPT_VERSION,
                                       appExpected: APP_EXPECTED,
                                       time:new Date().toISOString()});

  /* What the workbook actually holds, in numbers. This is the answer to "I submitted a
     supervision and I cannot see it": either the workbook has it and the phone did not
     receive it, or the workbook never received it and the supervisor's phone is still
     holding it in its outbox. Nobody should have to guess which. */
  if(p.action === 'diag'){
    var vs = rowsOf('VISITS');
    var by = {};
    vs.forEach(function(r){ var st=String(r.status||'?'); by[st]=(by[st]||0)+1; });
    var us = rowsOf('USERS');
    var byRole = {};
    us.forEach(function(r){ var k=String(r.role||'?')+'/'+String(r.status||'?');
                            byRole[k]=(byRole[k]||0)+1; });
    var cy = rowsOf('CYCLES').map(reviveCycle).filter(Boolean);
    var open = cy.filter(function(c){ return c.status==='OPEN'; })[0];
    return json({ok:true, version:SCRIPT_VERSION, now:new Date().getTime(),
      sheetId: SHEET_ID,
      visits: vs.length, visitsByStatus: by,
      answers: rowsOf('ANSWERS').length,
      actions: rowsOf('ACTIONS').length,
      users: us.length, usersByRole: byRole,
      sites: rowsOf('SITES').length,
      questions: rowsOf('QUESTIONS').length,
      cycles: cy.length,
      openCycle: open ? {name:open.name, months:open.months.length,
                         ticked:(open.monthsComplete||[]).filter(Boolean).length} : null,
      /* the last few supervisions, so a name can be recognised at a glance */
      recent: vs.slice(-8).map(function(r){ return {
        id:String(r.visit_id), facility:String(r.facility||''), district:String(r.district||''),
        supervisor:String(r.supervisor||''), status:String(r.status||''),
        date:fmtDate(r.visit_date), submitted:tms(r.submitted_at) }; })
    });
  }
  return json({ok:true, app:'ATHECS — Mentorship, DQA and supervision, West Region'});
}
/** Attached to every read: a phone compares these with what it has already applied. */
/** ONE PERSON, ONE ACCOUNT.
 *  The surviving id is the one the existing supervisions already point at. Everything the
 *  dropped record holds and the survivor lacks is copied over, every row that referred to
 *  the dropped id is re-pointed, the dropped record is archived in full, and the mapping is
 *  published so the phone still holding it swaps silently. Nothing is destroyed. */
function mergeAccounts(p){
  var keepId = String(p.keepId||''), dropId = String(p.dropId||'');
  if(!keepId || !dropId || keepId === dropId) return {ok:false, error:'bad ids'};

  var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow(), width = sh.getLastColumn();
  if(last < 2) return {ok:false, error:'no users'};
  var rows = sh.getRange(2,1,last-1,width).getValues();
  var ki = map['user_id'];
  var keepRow = -1, dropRow = -1;
  for(var i=0;i<rows.length;i++){
    if(String(rows[i][ki]) === keepId) keepRow = i;
    if(String(rows[i][ki]) === dropId) dropRow = i;
  }
  if(keepRow < 0) return {ok:false, error:'kept account not found'};

  /* 1 · fill the survivor's blanks from the dropped record */
  if(dropRow >= 0){
    Object.keys(map).forEach(function(h){
      if(h === 'user_id' || h === 'status' || h === 'active') return;
      var c = map[h];
      var cur = rows[keepRow][c], other = rows[dropRow][c];
      if((cur === '' || cur === null) && other !== '' && other !== null) rows[keepRow][c] = other;
    });
    sh.getRange(keepRow+2, 1, 1, width).setValues([rows[keepRow]]);
  }

  /* 2 · re-point every row that named the dropped account */
  var moved = 0;
  moved += repoint('VISITS',        'supervisor_uid', dropId, keepId);
  moved += repoint('SITE_REQUESTS', 'requester_uid',  dropId, keepId);
  moved += repoint('MESSAGES',      'author_uid',     dropId, keepId);
  moved += repoint('AUDIT',         'user_id',        dropId, keepId);
  /* the visit's raw copy carries the uid too */
  moved += repointRaw('VISITS', dropId, keepId);

  /* 3 · archive the dropped record in full, then remove it from USERS */
  if(dropRow >= 0){
    var obj = {}; Object.keys(map).forEach(function(h){ obj[h] = rows[dropRow][map[h]]; });
    upsert('ARCHIVE','archived_id',dropId,{
      archived_id:dropId, became_id:keepId, name:obj['name']||'', role:obj['role']||'',
      archived_by:String(p.by||''), archived_at:new Date(),
      reason:String(p.reason||'compte en double'), raw:JSON.stringify(obj)});
    sh.deleteRow(dropRow+2);
  }
  upsert('MERGES','drop_id',dropId,{drop_id:dropId, keep_id:keepId,
    merged_by:String(p.by||''), merged_at:new Date()});
  return {ok:true, moved:moved, keepId:keepId, dropId:dropId};
}
function repoint(tab, col, from, to){
  var sh = sheet(tab), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2 || map[col] === undefined) return 0;
  var c = map[col] + 1;
  var vals = sh.getRange(2, c, last-1, 1).getValues();
  var n = 0;
  for(var i=0;i<vals.length;i++) if(String(vals[i][0]) === from){ vals[i][0] = to; n++; }
  if(n) sh.getRange(2, c, last-1, 1).setValues(vals);
  return n;
}
function repointRaw(tab, from, to){
  var sh = sheet(tab), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2 || map['raw'] === undefined) return 0;
  var c = map['raw'] + 1;
  var vals = sh.getRange(2, c, last-1, 1).getValues();
  var n = 0;
  for(var i=0;i<vals.length;i++){
    var t = String(vals[i][0]||''); if(!t) continue;
    try{
      var o = JSON.parse(t);
      if(String(o.uid) === from){ o.uid = to; vals[i][0] = JSON.stringify(o); n++; }
    }catch(e){}
  }
  if(n) sh.getRange(2, c, last-1, 1).setValues(vals);
  return n;
}

/* ---------------------------------------------------------------------------
   ASSIGN · CLAIM · RELEASE
   A slot moves between three states and the server owns every transition:
     unassigned            no name, invisible, nobody can sign in
     assigned, unclaimed   name shown "à activer", accepts ONLY the claim code
     claimed               accepts only the PIN that person chose on their phone
   Reassigning clears claimed_at, which is what makes the previous holder's
   phone let go of the account by itself at its next connection. */
function sixDigits(){ return String(Math.floor(100000 + Math.random()*900000)); }

function assignSlot(p){
  var id = String(p.slotId||'');
  var slot = ADMIN_SLOTS.concat(SUPER_SLOTS).filter(function(x){ return x.id===id; })[0];
  if(!slot) return {ok:false, error:'unknown slot'};
  /* Only an administrator may assign, and only a SUPER slot. An ADMIN slot is
     claimed from this editor alone — see nouveauCodeAdmin(). */
  if(id.charAt(0) === 'A') return {ok:false, error:'an admin slot is claimed from the Apps Script editor'};
  var by = userRow(String(p.byId||''));
  if(!by || String(by['role']) !== 'ADMIN') return {ok:false, error:'only an administrator can assign'};

  var cur = userRow(id) || {};
  /* ---- upsert() WRITES A WHOLE ROW -----------------------------------------------
     Every column it is not handed is BLANKED. That is right when the app sends a
     complete record and it is exactly the trap that once put approved supervisors on
     the enrolment-refused screen. The level, the places and the job title are three
     new columns on this row, so they are carried through here explicitly — otherwise
     assigning a post to its next holder would quietly strip its remit and the next
     pull would hand that person the whole region. */
  var lvl = String(p.grade||'').trim().toLowerCase();
  if(GRADES.indexOf(lvl) < 0) lvl = gradeOf(cur) || GRADE_FALLBACK.SUPER;
  var regs = Array.isArray(p.regions)   ? p.regions.filter(String).join(', ')
                                        : String(cur['regions'] || REGION_DEFAULT);
  var dsts = Array.isArray(p.districts) ? p.districts.filter(String).join(', ')
                                        : String(cur['districts'] || SCOPE_ALL);
  if(lvl === 'national'){ regs = ''; dsts = SCOPE_ALL; }
  else if(lvl === 'region'){ dsts = SCOPE_ALL; if(!regs.trim()) regs = REGION_DEFAULT; }
  else if(lvl === 'district' && !scopeList(dsts).length)
    return {ok:false, error:'name at least one district for a district-level account'};

  var code = sixDigits();
  upsert('USERS','user_id',id,{
    user_id:id, name:String(p.name||'').trim(), role:'SUPER',
    phone:String(p.phone||'').trim(), districts:dsts,
    grade:lvl, regions:regs,
    title:(p.title !== undefined ? String(p.title||'').slice(0,80)
                                 : String(cur['title']||'')),
    status:'ACTIVE', active:true,
    /* a new appointment is a new person: the previous holder's PIN goes with them */
    pin_hash:'', pin_salt:'', pin_set_token:'', pin_set_at:'', pin_fail:'', pin_fail_at:'',
    claim_code:code, claim_code_at:new Date(), claimed_at:'',
    assigned_by:String(by['name']||''), assigned_at:new Date(), updated_at:new Date()});
  return {ok:true, code:code, slotId:id, grade:lvl,
          until:(new Date().getTime() + CLAIM_TTL), ttlDays:Math.round(CLAIM_TTL/86400000)};
}

/* A FRESH ACTIVATION CODE FOR THE PERSON ALREADY IN THE POST.      (v5.6.3)

   This did not exist, and its absence is the whole complaint. The only way to
   put a new code in somebody's hands was "Reassign", which asks for the name
   and the telephone number again and warns that it removes their access — so
   re-issuing a code looked like starting the appointment over, and nobody
   wanted to touch it. Expiry therefore had no remedy.

   patch(), not upsert(): upsert writes the WHOLE row and blanks every column
   it is not handed, and this must touch exactly three cells. The level, the
   districts, the job title, the telephone and who appointed them are none of
   this function's business and are not rewritten by it.

   claimed_at is cleared on purpose. A slot whose holder has changed phone — or
   has moved to a new address, where the app holds no PIN for them — is a slot
   that must accept a code again, or that person is locked out of their own
   account with no way back that does not go through the editor. */
function recodeSlot(p){
  var id = String(p.slotId||'');
  var slot = SUPER_SLOTS.filter(function(x){ return x.id===id; })[0];
  if(!slot) return {ok:false, error:'unknown slot'};
  var by = userRow(String(p.byId||''));
  if(!by || String(by['role']) !== 'ADMIN') return {ok:false, error:'only an administrator can issue a code'};
  var cur = userRow(id);
  if(!cur || !String(cur['name']||'').trim())
    return {ok:false, error:'this post has nobody in it — assign it first'};
  var code = sixDigits();
  var now  = new Date();
  /* A new code is for somebody who cannot get in — a lost handset, a forgotten PIN.
     The old PIN therefore goes with it: the code exists to let them choose a new
     one, and leaving the old credential alive would mean the code changed nothing. */
  var r = patch('USERS','user_id',id,{
    claim_code:code, claim_code_at:now, claimed_at:'',
    pin_hash:'', pin_salt:'', pin_set_token:'', pin_set_at:'',
    pin_fail:'', pin_fail_at:'', updated_at:now});
  if(r === 'missing') return {ok:false, error:'row not found'};
  return {ok:true, code:code, slotId:id,
          name:String(cur['name']||''), phone:String(cur['phone']||''),
          until:(now.getTime() + CLAIM_TTL), ttlDays:Math.round(CLAIM_TTL/86400000)};
}

function releaseSlot(p){
  var id = String(p.slotId||'');
  var by = userRow(String(p.byId||''));
  if(!by || String(by['role']) !== 'ADMIN') return {ok:false, error:'only an administrator can release'};
  if(id.charAt(0) === 'A') return {ok:false, error:'an admin slot cannot be released from the app'};
  var old = userRow(id) || {};
  /* The POST keeps its remit; only the PERSON leaves. A district cluster lead who
     hands back U007 leaves behind a district-level post covering the same districts,
     ready for the next holder — and the administrator can still change it. Blanking
     the level here would mean every withdrawal silently promoted the post back to
     the whole region, which is the opposite of what a withdrawal is for. */
  upsert('USERS','user_id',id,{
    user_id:id, name:'', role:'SUPER', phone:'',
    districts:String(old['districts'] || SCOPE_ALL),
    grade:gradeOf(old) || GRADE_FALLBACK.SUPER,
    regions:String(old['regions'] || REGION_DEFAULT),
    title:String(old['title'] || ''),
    status:'ACTIVE', active:true,
    claim_code:'', claim_code_at:'', claimed_at:'',
    /* THE PIN LEAVES WITH THE PERSON. A post handed to somebody else must not keep
       the last holder's credential, or the previous occupant could sign straight
       back into an account that is no longer theirs. */
    pin_hash:'', pin_salt:'', pin_set_token:'', pin_set_at:'', pin_fail:'', pin_fail_at:'',
    assigned_by:String(by['name']||''), assigned_at:new Date(), updated_at:new Date()});
  return {ok:true};
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE PIN, HELD BY THE ACCOUNT                                      (v5.7.0)

   Everything that has gone wrong with privileged sign-in since the levels were
   introduced comes from one decision: the PIN existed only in the local storage
   of the device that activated the post, and the server held nothing but a date
   in claimed_at. So the account's whole identity rested on a single mutable cell
   and one browser's storage, and ANY of these locked somebody out for good:

     · signing out and in on a phone whose storage had been cleared
     · changing handset
     · moving to a new web address — a different origin is a different store
     · a write that blanked claimed_at
     · closing the app before the PIN box was answered

   The remedy is not another guard around that cell. It is to put the credential
   where the account is. From here the six-digit code is what it was always meant
   to be — a bootstrap used ONCE in the life of a post — and a holder proves who
   they are with their own PIN on any device, at any address, for ever after.

   WHAT IS STORED: a SHA-256 of salt + PIN, and the salt. Never the digits. No
   action returns either cell; testslot.js asserts that over the whole payload.
   WHAT IS SENT: the PIN itself, over HTTPS, in the request body — exactly as the
   six-digit code already travels, and as every sign-in on earth works.
   WHY A THROTTLE: four digits are guessable and the link password is shared, so
   five wrong answers close the account to guessing for fifteen minutes.
   ═══════════════════════════════════════════════════════════════════════════ */
var PIN_TRIES = 5, PIN_LOCK_MS = 15*60*1000, PIN_SET_TTL = CLAIM_TTL;

function pinSalt(){
  var a = Utilities.getUuid().replace(/-/g,'');
  return a + String(Math.floor(Math.random()*1e9));
}
function pinDigest(pin, salt){
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
                                    String(salt) + ':' + String(pin),
                                    Utilities.Charset.UTF_8);
  return Utilities.base64Encode(raw);
}
/** Set or replace the PIN of a privileged post. Authorised EITHER by the one-time
 *  token the claim handed back, OR by the PIN that is already on the account. */
function pinSet(p){
  var id = String(p.uid || p.slotId || '');
  var pin = String(p.pin || '').trim();
  if(!/^[0-9]{4,8}$/.test(pin)) return {ok:false, error:'a PIN is 4 to 8 digits'};
  /* THE CELLS MUST EXIST BEFORE ANYTHING IS WRITTEN INTO THEM.         (v5.7.1)
     narrowWrite() and upsert() both SKIP a column the sheet does not have — which is
     right, and here it would be silent ruin: a workbook upgraded from an older
     release has no pin_hash column, so the PIN would be "saved", nothing would be
     stored, hasPin would stay false, and the whole fault this release exists to cure
     would look unchanged. The columns are added here if they are missing, which is
     exactly what setup() does and costs nothing when they are already there; and if
     they still cannot be found afterwards the call FAILS LOUDLY rather than
     pretending. */
  var ush = sheet('USERS');
  if(headerMap(ush)['pin_hash'] === undefined) addMissingColumns(ush, TABS.USERS);
  if(headerMap(ush)['pin_hash'] === undefined)
    return {ok:false, error:'the USERS tab has no pin_hash column — run setup() once from the editor'};

  var cur = userRow(id);
  if(!cur) return {ok:false, error:'unknown account'};

  var byToken = false;
  var tok = String(p.setToken || '');
  if(tok && String(cur['pin_set_token'] || '') === tok){
    var at = cur['pin_set_at'] ? new Date(cur['pin_set_at']).getTime() : 0;
    byToken = at > 0 && (new Date().getTime() - at) <= PIN_SET_TTL;
  }
  if(!byToken){
    /* no token: the current PIN is the proof, and it is throttled like any other */
    var v = pinVerify({uid:id, pin:String(p.current || '')});
    if(!v.ok || !v.valid) return {ok:false, error:'the current PIN is needed to change it',
                                  locked:!!v.locked};
  }
  var salt = pinSalt();
  narrowWrite(id, {pin_hash:pinDigest(pin, salt), pin_salt:salt,
                   pin_set_token:'', pin_set_at:'',
                   pin_fail:0, pin_fail_at:'',
                   /* a PIN is proof of activation; the date is now only a record */
                   claimed_at: cur['claimed_at'] || new Date(),
                   updated_at: new Date()});
  return {ok:true, set:true};
}
/** Compare a PIN. Never says which part was wrong, and counts the attempts. */
/* A six-digit claim or reset code used to be open to unlimited guesses with the public token:
   a script could try the million codes within a code's week. Wrong codes now count with wrong
   PINs: PIN_TRIES, then PIN_LOCK_MS of waiting. (v6.4.2) */
function codeLocked(cur){
  var f = Number((cur || {})['pin_fail'] || 0) || 0;
  var s = cur && cur['pin_fail_at'] ? (new Date().getTime() - new Date(cur['pin_fail_at']).getTime()) : Infinity;
  return f >= PIN_TRIES && s < PIN_LOCK_MS;
}
function codeMiss(id, cur){
  var f = Number((cur || {})['pin_fail'] || 0) || 0;
  if(f >= PIN_TRIES) f = 0;                       /* the lock has expired: start again */
  narrowWrite(id, {pin_fail: f + 1, pin_fail_at: new Date()});
}
function pinVerify(p){
  var id = String(p.uid || p.slotId || '');
  var cur = userRow(id);
  if(!cur) return {ok:true, valid:false};
  var hash = String(cur['pin_hash'] || ''), salt = String(cur['pin_salt'] || '');
  if(!hash || !salt) return {ok:true, valid:false, noPin:true};

  var fails = Number(cur['pin_fail'] || 0) || 0;
  var since = cur['pin_fail_at'] ? (new Date().getTime() - new Date(cur['pin_fail_at']).getTime())
                                 : Infinity;
  if(fails >= PIN_TRIES && since < PIN_LOCK_MS)
    return {ok:true, valid:false, locked:true,
            waitMin: Math.ceil((PIN_LOCK_MS - since)/60000)};
  if(fails >= PIN_TRIES){ fails = 0; }          /* the lock has expired: start again */

  if(pinDigest(String(p.pin || ''), salt) === hash){
    if(fails) narrowWrite(id, {pin_fail:0, pin_fail_at:''});
    return {ok:true, valid:true,
            name:String(cur['name']||''), role:String(cur['role']||'')};
  }
  narrowWrite(id, {pin_fail: fails + 1, pin_fail_at: new Date()});
  return {ok:true, valid:false, left: Math.max(0, PIN_TRIES - (fails + 1))};
}

/** The ONE place a claim code is tested. Compared here, never returned, burned on use. */
function claimSlot(p){
  var lk = LockService.getScriptLock();
  try{
    lk.waitLock(15000);
    var id = String(p.slotId||'');
    var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow();
    if(last < 2) return {ok:true, valid:false};
    var ids = sh.getRange(2, map['user_id']+1, last-1, 1).getValues();
    for(var i=0;i<ids.length;i++){
      if(String(ids[i][0]) !== id) continue;
      var row = i+2;
      var code = String(sh.getRange(row, map['claim_code']+1).getValue()||'');
      var at   = sh.getRange(row, map['claim_code_at']+1).getValue();
      var age  = at ? (new Date().getTime() - new Date(at).getTime()) : Infinity;
      /* WHY, not just no. A refusal that cannot say whether the code was wrong,
         used, or simply a day too old sends the administrator looking for a fault
         in the account. None of this discloses the code itself. */
      if(!code) return {ok:true, valid:false, reason:'none'};
      var who = userRow(id);
      if(codeLocked(who)) return {ok:true, valid:false, reason:'locked', waitMin:Math.ceil(PIN_LOCK_MS/60000)};
      if(code !== String(p.code||'')){ codeMiss(id, who); return {ok:true, valid:false, reason:'wrong'}; }
      narrowWrite(id, {pin_fail:0, pin_fail_at:''});
      if(age > CLAIM_TTL) return {ok:true, valid:false, reason:'expired',
                                  issuedAt:(at ? new Date(at).getTime() : 0),
                                  ttlDays:Math.round(CLAIM_TTL/86400000)};
      sh.getRange(row, map['claim_code']+1).setValue('');
      sh.getRange(row, map['claim_code_at']+1).setValue('');
      sh.getRange(row, map['claimed_at']+1).setValue(new Date());
      /* The one-time right to CHOOSE a PIN, good for fifteen minutes. It is what
         lets the app finish the activation without asking for a PIN that does not
         exist yet, and it is why a half-finished activation is no longer fatal:
         the post simply still has no PIN, and another code puts that right. */
      var tok = Utilities.getUuid().replace(/-/g,'');
      if(map['pin_set_token'] !== undefined){
        sh.getRange(row, map['pin_set_token']+1).setValue(tok);
        if(map['pin_set_at'] !== undefined) sh.getRange(row, map['pin_set_at']+1).setValue(new Date());
      }
      return {ok:true, valid:true, setToken: tok,
              name: sh.getRange(row, map['name']+1).getValue(),
              role: sh.getRange(row, map['role']+1).getValue(),
              phone: sh.getRange(row, map['phone']+1).getValue()};
    }
    return {ok:true, valid:false};
  }catch(err){ return {ok:false, error:String(err)}; }
  finally{ try{ lk.releaseLock(); }catch(x){} }
}

/** RUN THIS FROM THE EDITOR to hand an administrator slot to somebody.
 *  It is deliberately not reachable from the app: whoever owns this workbook
 *  decides who administers the region, and nobody else can.
 *      nouveauCodeAdmin('A001', '<name>', '<phone>')  */
function nouveauCodeAdmin(slotId, name, phone){
  slotId = slotId || 'A001';
  if(slotId.charAt(0) !== 'A') return 'ERREUR : un slot administrateur commence par A (A001 ou A002).';
  var cur = userRow(slotId) || {};
  /* A slot with no name is invisible in the app: the Administration screen lists only
     slots that have been given to a named person. Running this from the toolbar button
     passes no arguments at all, so without this check the code would be issued for a
     nameless slot and nobody could ever use it. Say so instead. */
  var finalName = String(name || cur['name'] || '').trim();
  if(!finalName) return 'ERREUR : aucun nom.\n\n'
    + 'Le bouton « Exécuter » n\'envoie aucun argument à la fonction.\n'
    + 'Écrivez votre nom tout en haut de ce fichier, dans MON_NOM,\n'
    + 'enregistrez, puis exécutez la fonction  activerAdmin  (et non nouveauCodeAdmin).';
  var code = sixDigits();
  upsert('USERS','user_id',slotId,{
    user_id:slotId, name:finalName, role:'ADMIN',
    phone:String(phone || cur['phone'] || '').trim(), districts:SCOPE_ALL,
    /* An administrator is national: they assign the other accounts and set the
       level of each one, and that is the top of the ladder by definition. Written
       here as well as in ensureSlots() because upsert() blanks what it is not given. */
    grade:'national', regions:'', title:String(cur['title']||''),
    status:'ACTIVE', active:true,
    claim_code:code, claim_code_at:new Date(), claimed_at:'',
    assigned_by:'éditeur Apps Script', assigned_at:new Date(), updated_at:new Date()});
  return 'CODE POUR ' + slotId + ' (' + finalName + ') : ' + code
       + '\n\nValable 24 heures, usage unique.'
       + '\nLa personne ouvre l\'application ▸ Administration ▸ choisit son nom ▸ saisit ce code'
       + '\n▸ puis choisit son propre code PIN.';
}

/* ------------------------------------------------- readers for the data endpoint */
/** Every row of a tab as an object keyed by HEADER NAME — the same discipline as upsert().
 *  A reordered or newly appended column can never shift a value into the wrong field. */
function rowsOf(name){
  var sh = sheet(name), last = sh.getLastRow(), width = sh.getLastColumn();
  if(last < 2) return [];
  var head = sh.getRange(1,1,1,width).getValues()[0].map(function(h){ return String(h).trim(); });
  return sh.getRange(2,1,last-1,width).getValues().map(function(r){
    var o = {}; head.forEach(function(h,i){ if(h) o[h] = r[i]; }); return o;
  });
}
/** The last n rows of a tab, as rowsOf() returns them. */
function rowsTail(name, n){
  var sh = sheet(name), last = sh.getLastRow(), width = sh.getLastColumn();
  if(last < 2) return [];
  var first = Math.max(2, last - n + 1);
  var head = sh.getRange(1,1,1,width).getValues()[0].map(function(h){ return String(h).trim(); });
  return sh.getRange(first,1,last-first+1,width).getValues().map(function(r){
    var o = {}; head.forEach(function(h,i){ if(h) o[h] = r[i]; }); return o;
  });
}
function tms(v){
  if(v === '' || v === null || v === undefined) return 0;
  if(v instanceof Date) return v.getTime();
  var n = Number(v); if(!isNaN(n) && n > 1e11) return n;
  var d = new Date(v); var t = d.getTime();
  return isNaN(t) ? 0 : t;
}
function fmtDate(v){
  if(!v) return '';
  /* a date typed in the workbook is midnight in Cameroon, still the day before in GMT: read
     in GMT, every such deadline reached the phones one day early (v6.7.0) */
  if(v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, 'Africa/Douala', 'yyyy-MM-dd');
  return String(v);
}
/** Rebuild the supervision object the app works with. `raw` carries it exactly;
 *  the named columns are the fallback for a row written before raw existed. */
function reviveVisit(r){
  var v = null;
  try{ v = JSON.parse(r.raw || 'null'); }catch(e){}
  if(!v || !v.id){
    var mc = []; try{ mc = JSON.parse(r.months_complete||'[]'); }catch(e){}
    v = { id:String(r.visit_id), cycleId:String(r.cycle_id), siteId:String(r.site_id),
          supervisor:r.supervisor, uid:String(r.supervisor_uid||''), date:fmtDate(r.visit_date),
          team:r.team||'', status:r.status||'DRAFT', monthsComplete:mc,
          reviewedBy:r.reviewed_by||'', reviewNote:r.review_note||'' };
  }
  v.submitted  = tms(r.submitted_at) || v.submitted || 0;
  v.reviewedAt = tms(r.reviewed_at)  || v.reviewedAt || 0;
  v.updated    = tms(r.updated_at)   || v.submitted || 0;
  /* The conflict flag lives in the sheet, never in raw: it is the SERVER's finding
     about this visit and the others beside it, so it always overrides what the phone
     last uploaded — including clearing it once the supervisor has resolved it. */
  v.conflict = String(r.conflict||'').split(',').map(function(x){ return x.trim(); }).filter(Boolean);
  return v;
}
/** The cycle as the app holds it. `raw` is exact; the readable columns are the fallback
 *  for a row written before raw existed ("7/2026, 8/2026" and "true, true, false"). */
function reviveCycle(r){
  var c = null;
  try{ c = JSON.parse(r.raw || 'null'); }catch(e){}
  if(c && c.id && (c.months||[]).length) return c;
  var mo = String(r.months||'').split(',').map(function(t){
    var p = t.trim().split('/'); if(p.length!==2) return null;
    var m = Number(p[0])-1, y = Number(p[1]);
    return (isNaN(m)||isNaN(y)) ? null : {m:m, y:y};
  }).filter(Boolean);
  var mc = String(r.months_complete||'').split(',').map(function(t){
    return String(t).trim().toLowerCase() !== 'false';
  });
  while(mc.length < mo.length) mc.push(true);
  return {id:String(r.cycle_id), name:r.name, fy:Number(r.fy), q:Number(r.quarter),
          months:mo, monthsComplete:mc.slice(0,mo.length),
          open:fmtDate(r.open), close:fmtDate(r.close),
          deadline:fmtDate(r.deadline), status:r.status||'PLANNED'};
}

/** Last-resort reconstruction from the human-readable columns. Lossy by design:
 *  it cannot recover a follow-up answer, a delay or a checklist. */
function flatAnswer(r){
  var a = {};
  if(String(r.na) === 'OUI'){ a.na = true; a.naReason = r.na_reason || ''; }
  else {
    if(r.numerator   !== '' && r.numerator   !== null) a.num = r.numerator;
    if(r.denominator !== '' && r.denominator !== null) a.den = r.denominator;
  }
  if(r.comment) a.comment = r.comment;
  return a;
}

function withReset(o){
  o.resetAt      = Number(getSetting('reset_data_at')  || 0) || 0;
  o.resetUsersAt = Number(getSetting('reset_users_at') || 0) || 0;
  return o;
}
function json(o){
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ writers */
/** Read one USERS row as an object addressed by header name (or null). */
function userRow(uid){
  var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2 || map['user_id'] === undefined) return null;
  var ids = sh.getRange(2, map['user_id']+1, last-1, 1).getValues();
  for(var i=0;i<ids.length;i++){
    if(String(ids[i][0]) !== String(uid)) continue;
    var r = sh.getRange(i+2, 1, 1, sh.getLastColumn()).getValues()[0];
    var o = {}; Object.keys(map).forEach(function(k){ o[k] = r[map[k]]; });
    return o;
  }
  return null;
}

function saveUser(u){
  /* A phone posts its enrolment with status PENDING and keeps retrying until the server
     confirms. If that retry lands after central has already decided, it must not undo the
     decision — the decision belongs to the server, not to the phone. */
  var cur = userRow(u.id);
  var st  = u.status || 'PENDING';

  /* The roster (?action=users) deliberately never returns the identity document, the
     matricule, the device or the enrolment date. A console that learned about somebody
     through the roster therefore holds a record without them — and pushing that record back
     (on approval, on a transfer) used to blank those cells. Anything the API cannot return
     is kept as it stands unless the push actually carries a value. */
  var keepIfBlank = {
    id_type:    u.idType    || '', id_number: u.idNumber || '',
    matricule:  u.matricule || '', device:    u.device   || ''
  };
  /* ---- THE SLOT COLUMNS ARE NOT THE PHONE'S TO WRITE -------------------------------
     upsert() rebuilds the WHOLE row from the object it is given, so any column the
     object does not mention is blanked. This function never mentioned claim_code,
     claim_code_at, claimed_at, assigned_by or assigned_at — so every ordinary push of
     a privileged account erased them, and above all erased claimed_at.

     What that did in the field: an administrator activated with their 6-digit code,
     chose a PIN, and the app pushed the account like any other. That push blanked
     claimed_at. Twenty-five seconds later the phone asked the server about its slots,
     was told the slot was no longer claimed, wiped the PIN it had just been given and
     signed the person out — needing a brand-new code from the editor. Every single time.

     These five cells belong to assign / claim / release alone. Carry them through. */
  var slotCols = ['claim_code','claim_code_at','claimed_at','assigned_by','assigned_at',
                  'pin_hash','pin_salt','pin_set_token','pin_set_at','pin_fail','pin_fail_at',
                  'dual','req_role','req_scope','req_fn','req_at','req_status','req_note','req_by',
                  'grade','regions','title'];
  var keepSlot = {};
  if(cur) slotCols.forEach(function(k){ if(cur[k] !== undefined) keepSlot[k] = cur[k]; });

  /* ---- A PHONE MAY NOT GRANT ITSELF SCOPE ------------------------------------------
     This function wrote role, districts and sites straight from whatever arrived. The
     status was protected — an already-decided account could not be pushed back to
     PENDING — but the SCOPE was not. An enrolment push carrying role:'SUPERVISOR' and
     every district in the region would simply have been accepted.

     Once an account is settled, its role and its scope are the server's to change, and
     only through an approval (roleSet). An ordinary push may still correct the person's
     own details — name, function, telephone, email — and nothing else.

     This is not absolute: the link password is shared with every phone by design, so a
     determined person holding it can still forge a privileged message. What it does is
     close the ordinary path, make every grant an explicit and journalled act, and stop
     an accident or a curious user from becoming a supervisor of the whole region. */
  var settledNow = cur && ['ACTIVE','SUSPENDED','REJECTED']
        .indexOf(String(cur['status']||'').trim().toUpperCase()) >= 0;
  var lockedRole      = settledNow ? cur['role']      : (u.role || 'SUPERVISOR');
  var lockedDistricts = settledNow ? cur['districts'] : (Array.isArray(u.districts)? u.districts.join(', ') : String(u.districts||''));
  var lockedSites     = settledNow ? cur['sites']     : (Array.isArray(u.sites)? u.sites.join(', ') : String(u.siteId||''));
  var lockedTools     = settledNow ? (cur['tools'] || '') : (Array.isArray(u.tools)? u.tools.join(', ') : String(u.tools||''));
  { var ush = sheet('USERS'); if(headerMap(ush)['tools'] === undefined) addMissingColumns(ush, TABS.USERS); }
  if(cur) Object.keys(keepIfBlank).forEach(function(k){
    if(!keepIfBlank[k] && cur[k]) keepIfBlank[k] = cur[k];
  });
  var enrolledAt = u.enrolled ? new Date(u.enrolled)
                 : (cur && cur['enrolled_at'] ? cur['enrolled_at'] : new Date());
  var settled = ['ACTIVE','SUSPENDED','REJECTED'];
  var keep = cur && settled.indexOf(String(cur['status']||'').trim().toUpperCase()) >= 0;
  if(keep && String(st).toUpperCase() === 'PENDING'){
    st = String(cur['status']).trim().toUpperCase();
    u = Object.assign({}, u, {
      approvedBy:   u.approvedBy   || cur['approved_by'],
      decisionNote: u.decisionNote || cur['decision_note'],
      active:       cur['active'] !== false && String(cur['active']).toLowerCase() !== 'false'
    });
  }
  upsert('USERS','user_id',u.id,{
    user_id:u.id, name:u.name, role:lockedRole, 'function':u.fn||'', matricule:keepIfBlank.matricule,
    id_type:keepIfBlank.id_type, id_number:keepIfBlank.id_number,
    phone:u.phone||'', email:u.email||'',
    districts: lockedDistricts,
    sites: lockedSites,
    tools: lockedTools,
    status: st,
    active: u.active !== false,
    pin_reset_code: u.pinResetCode || '',
    pin_reset_at: u.pinResetAt ? new Date(u.pinResetAt) : '',
    pin_help_at: u.pinHelp ? new Date(u.pinHelp) : '',
    approved_by: u.approvedBy || '', approved_at: u.approvedAt ? new Date(u.approvedAt) : '',
    decision_note: u.decisionNote || '', device: keepIfBlank.device,
    enrolled_at: enrolledAt, updated_at: new Date(),
    claim_code:    keepSlot['claim_code']    !== undefined ? keepSlot['claim_code']    : '',
    claim_code_at: keepSlot['claim_code_at'] !== undefined ? keepSlot['claim_code_at'] : '',
    claimed_at:    keepSlot['claimed_at']    !== undefined ? keepSlot['claimed_at']    : '',
    assigned_by:   keepSlot['assigned_by']   !== undefined ? keepSlot['assigned_by']   : '',
    assigned_at:   keepSlot['assigned_at']   !== undefined ? keepSlot['assigned_at']   : '',
    pin_hash:      keepSlot['pin_hash']      !== undefined ? keepSlot['pin_hash']      : '',
    pin_salt:      keepSlot['pin_salt']      !== undefined ? keepSlot['pin_salt']      : '',
    pin_set_token: keepSlot['pin_set_token'] !== undefined ? keepSlot['pin_set_token'] : '',
    pin_set_at:    keepSlot['pin_set_at']    !== undefined ? keepSlot['pin_set_at']    : '',
    pin_fail:      keepSlot['pin_fail']      !== undefined ? keepSlot['pin_fail']      : '',
    pin_fail_at:   keepSlot['pin_fail_at']   !== undefined ? keepSlot['pin_fail_at']   : '',
    dual:          keepSlot['dual']          !== undefined ? keepSlot['dual']          : '',
    req_role:      keepSlot['req_role']      !== undefined ? keepSlot['req_role']      : '',
    req_scope:     keepSlot['req_scope']     !== undefined ? keepSlot['req_scope']     : '',
    req_fn:        keepSlot['req_fn']        !== undefined ? keepSlot['req_fn']        : '',
    req_at:        keepSlot['req_at']        !== undefined ? keepSlot['req_at']        : '',
    req_status:    keepSlot['req_status']    !== undefined ? keepSlot['req_status']    : '',
    req_note:      keepSlot['req_note']      !== undefined ? keepSlot['req_note']      : '',
    req_by:        keepSlot['req_by']        !== undefined ? keepSlot['req_by']        : '',
    /* LEVELS OF ACCESS, carried through for the same reason as everything above it:
       upsert() blanks what it is not handed. A phone never pushes a privileged row
       at all (pushUser refuses), and an ordinary account has no level — but a cell
       filled in by hand in the workbook must survive a push all the same. */
    grade:         keepSlot['grade']         !== undefined ? keepSlot['grade']         : '',
    regions:       keepSlot['regions']       !== undefined ? keepSlot['regions']       : '',
    title:         keepSlot['title']         !== undefined ? keepSlot['title']         : ''
  });
  if(u.idFile) saveFile(u.idFile, 'ID_'+u.name+'_'+u.id);
}

/* =====================================================================
   A SECOND HAT IS REQUESTED HERE, AND GRANTED SOMEWHERE ELSE

   roleRequest() is what a phone may send. It writes into the req_* cells and
   NOTHING else: it cannot touch role, districts, sites or dual. The worst a
   forged request can do is put a line in front of a super user, who will look
   at it and refuse it.

   roleGrant() is the approval. It is the only thing that sets `dual` and the
   second scope, it requires a privileged caller, and it clears the request.
   ===================================================================== */
function narrowWrite(userId, cells){
  var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2) return false;
  var ids = sh.getRange(2, map['user_id']+1, last-1, 1).getValues();
  for(var i=0;i<ids.length;i++){
    if(String(ids[i][0]) !== String(userId)) continue;
    var row = i+2, wrote = false;
    Object.keys(cells).forEach(function(c){
      if(map[c] === undefined) return;
      sh.getRange(row, map[c]+1).setValue(cells[c]); wrote = true;
    });
    if(map['updated_at'] !== undefined) sh.getRange(row, map['updated_at']+1).setValue(new Date());
    return wrote;
  }
  return false;
}
/** From a phone. Records a wish. Grants nothing. */
function roleRequest(p){
  var id = String(p.id||'');
  var cur = userRow(id);
  if(!cur) return {ok:false, error:'unknown account'};
  if(String(cur['status']||'').trim().toUpperCase() !== 'ACTIVE')
    return {ok:false, error:'an account must be approved before it can ask for a second role'};
  var want = String(p.want||'').toUpperCase();
  if(want !== 'SUPERVISOR' && want !== 'SITE') return {ok:false, error:'unknown role'};
  /* asking for the hat you already wear is not a request, it is a no-op */
  var isDualNow = String(cur['dual']||'').toLowerCase() === 'true';
  if(isDualNow) return {ok:false, error:'this account already carries both roles'};
  if(want === String(cur['role']||'').toUpperCase())
    return {ok:false, error:'this account already has that role'};
  var scope = Array.isArray(p.scope) ? p.scope.join(', ') : String(p.scope||'');
  if(!scope.trim()) return {ok:false, error:'no district or facility given'};
  narrowWrite(id, {
    req_role: want, req_scope: scope, req_fn: String(p.fn||''),
    req_at: new Date(), req_status: 'PENDING', req_note: '', req_by: ''});
  return {ok:true};
}
/** The approval. Only a privileged account may call it, and it is journalled. */
function roleGrant(p){
  var id = String(p.id||'');
  var by = userRow(String(p.byId||''));
  if(!by || ['SUPER','ADMIN'].indexOf(String(by['role']||'').toUpperCase()) < 0)
    return {ok:false, error:'only a super user or an administrator can grant a role'};
  var cur = userRow(id);
  if(!cur) return {ok:false, error:'unknown account'};

  if(p.refuse){
    narrowWrite(id, {req_status:'REFUSED', req_note:String(p.note||''), req_by:String(by['name']||'')});
    return {ok:true, refused:true};
  }
  var want = String(p.want||cur['req_role']||'').toUpperCase();
  if(want !== 'SUPERVISOR' && want !== 'SITE') return {ok:false, error:'unknown role'};
  var scope = Array.isArray(p.scope) ? p.scope.join(', ')
            : String(p.scope || cur['req_scope'] || '');
  if(!scope.trim()) return {ok:false, error:'no district or facility given'};

  var cells = {dual:true, req_role:'', req_scope:'', req_fn:'', req_at:'',
               req_status:'GRANTED', req_note:'', req_by:String(by['name']||'')};
  /* the hat being ADDED fills its own column; the column of the hat they already
     wear is never touched, so one can never quietly overwrite the other */
  if(want === 'SUPERVISOR') cells['districts'] = scope;
  else                      cells['sites']     = scope;
  narrowWrite(id, cells);
  return {ok:true, granted:want};
}
/* ---------------------------------------------------------------------
   MOVING SOMEBODY, ON PURPOSE

   saveUser() locks role, districts and sites the moment an account is
   settled, so that a phone cannot hand itself the whole region. That lock
   was right and it stays — but it also refused the one caller who is
   ENTITLED to move somebody: the console. An administrator changed a
   supervisor's districts, the change was saved on the phone, the push was
   ignored by the server, and the next pull put the old districts back. The
   administrator saw their own work undone and had no way to tell why.

   A transfer is a privileged act, so it travels like one — its own message,
   its own check on the caller, its own narrow write. Exactly the shape of
   roleGrant, for an account that carries a single hat.
   --------------------------------------------------------------------- */
function scopeSet(p){
  var id = String(p.id||'');
  var by = userRow(String(p.byId||''));
  if(!by || ['SUPER','ADMIN'].indexOf(String(by['role']||'').toUpperCase()) < 0)
    return {ok:false, error:'only a super user or an administrator can change an assignment'};
  var cur = userRow(id);
  if(!cur) return {ok:false, error:'unknown account'};
  if(String(cur['dual']||'').toLowerCase() === 'true')
    return {ok:false, error:'this account carries two roles — use roleGrant, which writes one hat without touching the other'};

  var what = String(p.what||'').toUpperCase();   // DISTRICTS | SITES | ROLE | GRADE | TOOLS
  var cells = {};
  if(String(cur['role']||'').toUpperCase() === 'MENTOR' || what === 'TOOLS'){
    if(String(by['role']||'').toUpperCase() !== 'ADMIN')
      return {ok:false, error:'a mentor / evaluator account is set by the administrator only'};
    if(what === 'TOOLS'){
      var ok = ['TMS','TMD','DQA'];
      var tl = (Array.isArray(p.tools) ? p.tools : []).map(function(x){ return String(x).toUpperCase(); })
                 .filter(function(x){ return ok.indexOf(x) >= 0; });
      var ush2 = sheet('USERS'); if(headerMap(ush2)['tools'] === undefined) addMissingColumns(ush2, TABS.USERS);
      narrowWrite(id, {tools: tl.join(', ')});
      return {ok:true, set:'TOOLS'};
    }
  }
  if(what === 'GRADE'){
    /* THE LEVEL, AND THE PLACES THAT GO WITH IT.
       Written together and never separately, because the two halves are only
       meaningful as a pair: a district level with no district, or a region level
       with no region, is an account that the pull then has to guess about — and
       guessing is what the whole of this release exists to remove. */
    var g = String(p.grade||'').trim().toLowerCase();
    if(GRADES.indexOf(g) < 0)
      return {ok:false, error:'a level is district, region or national — not "'+g+'"'};
    var curRole = String(cur['role']||'').toUpperCase();
    if(curRole !== 'SUPER' && curRole !== 'ADMIN')
      return {ok:false, error:'a level belongs to a privileged account; an ordinary '
                           + 'account is scoped by its districts and facilities'};
    var rs = Array.isArray(p.regions)   ? p.regions.filter(String)   : [];
    var ds = Array.isArray(p.districts) ? p.districts.filter(String) : [];
    if(g === 'region' && !rs.length)
      return {ok:false, error:'name at least one region for a regional account'};
    if(g === 'district' && !ds.length)
      return {ok:false, error:'name at least one district — an account with a district '
                           + 'level and no district would see nothing at all'};
    cells['grade']   = g;
    cells['regions'] = (g === 'national') ? '' : rs.join(', ');
    /* The sentinel, not an empty cell: 'ALL' has always been what a slot's districts
       cell holds when it is not narrowed, and every reader already knows the word. */
    cells['districts'] = (g === 'district') ? ds.join(', ') : SCOPE_ALL;
    if(p.title !== undefined) cells['title'] = String(p.title||'').slice(0,80);
    narrowWrite(id, cells);
    return {ok:true, set:'GRADE', grade:g};
  }
  if(what === 'DISTRICTS'){
    var ds = Array.isArray(p.scope) ? p.scope.join(', ') : String(p.scope||'');
    if(!ds.trim()) return {ok:false, error:'a supervisor with no district sees nothing — give at least one'};
    cells['districts'] = ds;
  } else if(what === 'SITES'){
    var ss = Array.isArray(p.scope) ? p.scope.join(', ') : String(p.scope||'');
    if(!ss.trim()) return {ok:false, error:'give at least one facility'};
    cells['sites'] = ss;
    /* For a single-hat facility account the districts have always been derived
       from the facilities. Keep that, or the person drops out of every list. */
    if(p.districts !== undefined)
      cells['districts'] = Array.isArray(p.districts) ? p.districts.join(', ') : String(p.districts||'');
  } else if(what === 'ROLE'){
    var r = String(p.role||'').toUpperCase();
    if(['SUPERVISOR','SITE','VIEWER','MENTOR'].indexOf(r) < 0)
      return {ok:false, error:'a privileged role is never given here — it is a slot, assigned by code'};
    if(r === 'MENTOR' && String(by['role']||'').toUpperCase() !== 'ADMIN')
      return {ok:false, error:'a mentor / evaluator account is set by the administrator only'};
    cells['role'] = r;
    /* a supervisor becoming a mentor keeps no district scope: the administrator's facilities place it */
    if(r === 'MENTOR'){ cells['districts'] = ''; if(p.sites !== undefined) cells['sites'] = (Array.isArray(p.sites) ? p.sites : []).join(', ');
      if(p.tools !== undefined){ var ush3 = sheet('USERS'); if(headerMap(ush3)['tools'] === undefined) addMissingColumns(ush3, TABS.USERS);
        cells['tools'] = (Array.isArray(p.tools) ? p.tools : []).map(function(x){ return String(x).toUpperCase(); })
          .filter(function(x){ return ['TMS','TMD','DQA'].indexOf(x) >= 0; }).join(', '); } }
  } else {
    return {ok:false, error:'say what is being changed: GRADE, DISTRICTS, SITES or ROLE'};
  }
  narrowWrite(id, cells);
  return {ok:true, set:what};
}

/* =====================================================================
   THE PEN ON A SUPERVISION

   One phone writes a facility; the others read it. The holder is
   supervisor_uid, and it is changed HERE rather than by a phone pushing a
   visit with a different name on it — otherwise two phones could each
   declare themselves the holder and the last one to sync would win.

   Who may move it: the holder, or a super user, or an administrator. That
   third case is the whole point — the holder is the person who is ill.
   ===================================================================== */
function visitRow_(id){
  var sh=sheet('VISITS'), map=headerMap(sh), last=sh.getLastRow();
  if(last<2) return null;
  var ids=sh.getRange(2, map['visit_id']+1, last-1, 1).getValues();
  for(var i=0;i<ids.length;i++) if(String(ids[i][0])===String(id))
    return {row:i+2, sh:sh, map:map};
  return null;
}
function penSet(p){
  var loc=visitRow_(String(p.visitId||''));
  if(!loc) return {ok:false, error:'unknown supervision'};
  var by=userRow(String(p.byId||''));
  if(!by) return {ok:false, error:'unknown caller'};
  var cur=loc.sh.getRange(loc.row, loc.map['supervisor_uid']+1).getValue();
  var privileged = ['SUPER','ADMIN'].indexOf(String(by['role']||'').toUpperCase()) >= 0;
  if(!privileged && String(cur) !== String(p.byId))
    return {ok:false, error:'only the holder, a super user or an administrator can transfer this supervision'};
  var st=String(loc.sh.getRange(loc.row, loc.map['status']+1).getValue()||'').toUpperCase();
  if(st==='SUBMITTED' || st==='APPROVED')
    return {ok:false, error:'a submitted supervision has no pen to hand over — reopen it first'};

  var to=userRow(String(p.toId||''));
  if(!to) return {ok:false, error:'unknown recipient'};
  if(String(to['status']||'').trim().toUpperCase() !== 'ACTIVE')
    return {ok:false, error:'the recipient account is not active'};

  loc.sh.getRange(loc.row, loc.map['supervisor_uid']+1).setValue(String(p.toId));
  loc.sh.getRange(loc.row, loc.map['supervisor']+1).setValue(String(p.toName||to['name']||''));
  /* raw is what the phones actually read back, so the holder has to change INSIDE it
     too — a row that disagrees with its own raw is a bug waiting for a quiet evening. */
  var rawCell = loc.map['raw'];
  if(rawCell !== undefined){
    var raw = loc.sh.getRange(loc.row, rawCell+1).getValue();
    try{
      var v = JSON.parse(raw||'null');
      if(v){ v.uid=String(p.toId); v.supervisor=String(p.toName||to['name']||''); v.penReq=null;
             v.updated=new Date().getTime();
             loc.sh.getRange(loc.row, rawCell+1).setValue(JSON.stringify(v)); }
    }catch(e){}
  }
  /* bump updated_at or the change never reaches a single phone */
  loc.sh.getRange(loc.row, loc.map['updated_at']+1).setValue(new Date());
  saveAudit({id:'PEN-'+new Date().getTime()+'-'+Math.floor(Math.random()*9999),
             ts:new Date().getTime(), user:String(by['name']||''), uid:String(p.byId||''),
             action:'PEN_TRANSFER', entity:'visit',
             detail:String(p.visitId)+' → '+String(p.toName||to['name']||'')+' ('+String(p.why||'')+')'});
  return {ok:true, holder:String(p.toId)};
}
/** A request is a note in the margin. It grants nothing; somebody still has to act. */
function penReq(p){
  var loc=visitRow_(String(p.visitId||''));
  if(!loc) return {ok:false, error:'unknown supervision'};
  var rawCell=loc.map['raw']; if(rawCell===undefined) return {ok:false, error:'no raw column'};
  var raw=loc.sh.getRange(loc.row, rawCell+1).getValue();
  var v=null; try{ v=JSON.parse(raw||'null'); }catch(e){}
  if(!v) return {ok:false, error:'this supervision has never been uploaded'};
  v.penReq={byId:String(p.byId||''), byName:String(p.byName||''), why:String(p.why||''),
            at:new Date().getTime(), status:'PENDING'};
  v.updated=new Date().getTime();
  loc.sh.getRange(loc.row, rawCell+1).setValue(JSON.stringify(v));
  loc.sh.getRange(loc.row, loc.map['updated_at']+1).setValue(new Date());
  saveAudit({id:'PENQ-'+new Date().getTime()+'-'+Math.floor(Math.random()*9999),
             ts:new Date().getTime(), user:String(p.byName||''), uid:String(p.byId||''),
             action:'PEN_REQUEST', entity:'visit',
             detail:String(p.visitId)+' — '+String(p.why||'')});
  return {ok:true};
}

/** Taking a hat away. Explicit, because an absence never travels by itself. */
function roleRevoke(p){
  var id = String(p.id||'');
  var by = userRow(String(p.byId||''));
  if(!by || ['SUPER','ADMIN'].indexOf(String(by['role']||'').toUpperCase()) < 0)
    return {ok:false, error:'only a super user or an administrator can revoke a role'};
  var cur = userRow(id);
  if(!cur) return {ok:false, error:'unknown account'};
  if(String(cur['dual']||'').toLowerCase() !== 'true')
    return {ok:false, error:'this account carries only one role'};
  var drop = String(p.drop||'').toUpperCase();          // the hat being removed
  if(drop !== 'SUPERVISOR' && drop !== 'SITE') return {ok:false, error:'unknown role'};
  if(drop === String(cur['role']||'').toUpperCase())
    return {ok:false, error:'the primary role cannot be removed — deactivate the account instead'};
  var cells = {dual:false, req_status:'', req_role:'', req_scope:'', req_fn:'', req_at:''};
  if(drop === 'SUPERVISOR') cells['districts'] = '';
  else                      cells['sites']     = '';
  narrowWrite(id, cells);
  return {ok:true, revoked:drop};
}

/** Narrow write: touches ONLY the PIN-recovery cells of one user.
 *  A phone that reports a forgotten PIN, or finishes a reset, must never be able to
 *  rewrite its own status, districts or role by pushing a whole stale record. */
function setUserFlags(p){
  var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2) return;
  var ids = sh.getRange(2, map['user_id']+1, last-1, 1).getValues();
  for(var i=0;i<ids.length;i++){
    if(String(ids[i][0]) !== String(p.id||'')) continue;
    var row = i+2;
    if(p.pinResetCode !== undefined) sh.getRange(row, map['pin_reset_code']+1).setValue(p.pinResetCode||'');
    if(p.pinResetAt   !== undefined) sh.getRange(row, map['pin_reset_at']+1).setValue(p.pinResetAt? new Date(p.pinResetAt):'');
    if(p.pinHelp      !== undefined) sh.getRange(row, map['pin_help_at']+1).setValue(p.pinHelp? new Date(p.pinHelp):'');
    sh.getRange(row, map['updated_at']+1).setValue(new Date());
    return;
  }
}

/* ---- user lifecycle reads -------------------------------------------------
   Deliberately narrow. PINs are never returned. Identity-document numbers are
   never returned either — central verifies those in the USERS tab of the
   workbook, which is private. Only the control fields a device needs. */
function userRows(){
  var sh = sheet('USERS'), last = sh.getLastRow();
  if(last < 2) return [];
  var map = headerMap(sh);
  var rows = sh.getRange(2,1,last-1,sh.getLastColumn()).getValues();
  return rows.map(function(r){
    return {
      id: r[map['user_id']], name: r[map['name']], role: r[map['role']],
      fn: r[map['function']], phone: r[map['phone']], email: r[map['email']],
      matricule: r[map['matricule']],
      idType: r[map['id_type']],
      /* only the last four characters travel — enough for the approver to check the
         document over the phone, never enough to reconstruct it. The full number
         stays in the private workbook. */
      idLast: String(r[map['id_number']]||'').slice(-4),
      districts: String(r[map['districts']]||'').split(',').map(function(x){return x.trim();}).filter(String),
      sites: String(r[map['sites']]||'').split(',').map(function(x){return x.trim();}).filter(String),
      status: r[map['status']] || 'PENDING',
      /* LEVELS OF ACCESS. `grade` is resolved rather than echoed, so a row whose
         cell was never filled in reports the level it actually behaves at. */
      grade: gradeOf({grade: map['grade'] !== undefined ? r[map['grade']] : '',
                      role: r[map['role']]}),
      regions: map['regions'] !== undefined ? scopeList(r[map['regions']]) : [],
      title:   map['title']   !== undefined ? String(r[map['title']]||'') : '',
      claimed: map['claimed_at'] !== undefined ? !!r[map['claimed_at']] : true,
      /* whether the account holds a PIN — never the PIN, its hash or its salt */
      hasPin: map['pin_hash'] !== undefined && !!String(r[map['pin_hash']]||'').trim(),
      active: r[map['active']] !== false && String(r[map['active']]).toLowerCase() !== 'false',
      /* the temporary code itself is NEVER returned by any endpoint — only the fact
         that one is outstanding, and the fact that the person reported a loss. */
      pinResetAt: r[map['pin_reset_at']] ? new Date(r[map['pin_reset_at']]).getTime() : null,
      pinPending: !!String(r[map['pin_reset_code']]||''),
      pinHelp: r[map['pin_help_at']] ? new Date(r[map['pin_help_at']]).getTime() : null,
      approvedBy: r[map['approved_by']], decisionNote: r[map['decision_note']],
      enrolled: r[map['enrolled_at']] ? new Date(r[map['enrolled_at']]).getTime() : null,
      /* the second hat, and any request for one. `dual` travels as a real boolean so
         that TAKING a hat away reaches the phones: an absence never travels by itself. */
      dual: map['dual'] !== undefined
            && String(r[map['dual']]).toLowerCase() === 'true',
      tools: map['tools'] !== undefined ? scopeList(r[map['tools']]) : [],
      req: (map['req_status'] !== undefined && String(r[map['req_status']]||'')) ? {
             role:   String(r[map['req_role']]||''),
             scope:  String(r[map['req_scope']]||'').split(',').map(function(x){return x.trim();}).filter(String),
             fn:     String(r[map['req_fn']]||''),
             at:     r[map['req_at']] ? new Date(r[map['req_at']]).getTime() : null,
             status: String(r[map['req_status']]||''),
             note:   String(r[map['req_note']]||''),
             by:     String(r[map['req_by']]||'')
           } : null
    };
  });
}
function saveSiteReq(r){
  var url = r.docFile ? saveFile(r.docFile, 'DOC_'+r.ref) : '';
  upsert('SITE_REQUESTS','request_id',r.id,{
    request_id:r.id, ref:r.ref, type:r.type, site_id:r.siteId||'',
    district_before:(r.before||{}).district||'', area_before:(r.before||{}).area||'',
    facility_before:(r.before||{}).facility||'',
    district_after:r.after.district, area_after:r.after.area, facility_after:r.after.facility,
    source:r.source, doc_ref:r.docRef, doc_date:r.docDate, doc_file_url:url,
    requester:r.reqName, requester_uid:r.reqUid, 'function':r.reqFn, matricule:r.reqMat||'',
    id_type:r.idType||'', id_number:r.idNumber||'', phone:r.phone, email:r.email||'',
    justification:r.justification||'',
    gps_lat:r.gps?r.gps.lat:'', gps_lng:r.gps?r.gps.lng:'',
    status:r.status, decided_by:r.decidedBy||'', decided_at:r.decidedAt?new Date(r.decidedAt):'',
    decision_note:r.decisionNote||'', submitted_at:new Date(r.deviceTs||Date.now())
  });
  if(r.status==='APPROVED' && r.siteId){
    upsert('SITES','site_id',r.siteId,{
      site_id:r.siteId, district:r.after.district, area:r.after.area, facility:r.after.facility,
      status:'ACTIVE', version:1, updated_at:new Date()
    });
  }
}
function saveVisit(p){
  var v = p.visit || p;
  upsert('VISITS','visit_id',v.id,{
    visit_id:v.id, cycle_id:v.cycleId, site_id:v.siteId,
    district:v._district||'', area:v._area||'', facility:v._facility||'',
    supervisor:v.supervisor, supervisor_uid:v.uid, visit_date:v.date, team:v.team||'', status:v.status,
    score_overall: v.scores ? round1(v.scores.overall.pct) : '',
    score_clinical:v.scores ? round1(v.scores.clinical.pct) : '',
    score_mne:     v.scores ? round1(v.scores.mne.pct) : '',
    answered: v.scores ? v.scores.overall.answered : '',
    na_count: v.scores ? v.scores.overall.na : '',
    submitted_at: v.submitted ? new Date(v.submitted) : '',
    reviewed_by:v.reviewedBy||'', reviewed_at:v.reviewedAt?new Date(v.reviewedAt):'',
    review_note:v.reviewNote||'',
    months_complete: JSON.stringify(v.monthsComplete||[]),
    updated_at: new Date(v.updated || Date.now()),
    raw: JSON.stringify(v)
  });
  if(p.answers) writeAnswers(v.id, p.answers);
  markConflicts(v.cycleId, v.siteId);
  if(v.swot) upsert('SWOT','visit_id',v.id,{visit_id:v.id, forces:v.swot.f, faiblesses:v.swot.w,
                                            opportunites:v.swot.o, menaces:v.swot.t});
  if(p.actions) p.actions.forEach(function(a){
    upsert('ACTIONS','action_id',a.id,{
      action_id:a.id, visit_id:a.visitId, site_id:a.siteId, cycle_id:a.cycleId,
      question_code:a.qid||'', section:a.sec||'', root_cause:a.root||'',
      action_onsite:a.onsite||'', recommendation:a.reco||'', responsible:a.resp||'',
      deadline:a.deadline||'', status:a.status, site_note:a.siteNote||'',
      created_at:new Date(a.created||Date.now()), updated_at:new Date(a.updated||Date.now())
    });
  });
}
/* =====================================================================
   ONE SUPERVISION PER SITE PER CYCLE

   The rule in the field is one supervisor phone per site. When two phones
   submit the same site for the same cycle anyway — a team that split up, a
   phone that was reinstalled, a visit begun twice — the second submission is
   not silently accepted and it is not silently refused. Both are flagged, both
   are held OUT of every score, and the supervisor decides which one counts.

   The console never decides. It can see the conflict; it cannot resolve it.
   ===================================================================== */
/* Everything alive on this facility for this cycle, drafts included: what decides
   whether a second supervisor may open it at all. */
function claimedVisitRows(cycleId, siteId){
  return rowsOf('VISITS').filter(function(r){
    return String(r.cycle_id)===String(cycleId) && String(r.site_id)===String(siteId)
        && ['DRAFT','SUBMITTED','APPROVED','RETURNED'].indexOf(String(r.status||'').toUpperCase()) >= 0;
  });
}
function liveVisitRows(cycleId, siteId){
  return rowsOf('VISITS').filter(function(r){
    return String(r.cycle_id)===String(cycleId) && String(r.site_id)===String(siteId)
        && ['SUBMITTED','APPROVED','RETURNED'].indexOf(String(r.status||'').toUpperCase()) >= 0;
  });
}
/** Write the conflict column for every submitted visit of this site+cycle.
 *  Self-healing: it is recomputed from scratch each time, so a resolved conflict
 *  clears itself and a re-uploaded visit cannot resurrect a stale flag. */
function markConflicts(cycleId, siteId){
  var rows = liveVisitRows(cycleId, siteId);
  var ids  = rows.map(function(r){ return String(r.visit_id); });
  var sh = sheet('VISITS'), map = headerMap(sh);
  if(map['conflict'] === undefined) return 0;      // workbook not upgraded yet: do nothing
  var last = sh.getLastRow(); if(last < 2) return 0;
  var keys = sh.getRange(2, map['visit_id']+1, last-1, 1).getValues();
  var n = 0;
  for(var r=0; r<keys.length; r++){
    var id = String(keys[r][0]);
    if(ids.indexOf(id) < 0) continue;
    var others = ids.filter(function(x){ return x !== id; });
    var want = (ids.length > 1) ? others.join(',') : '';
    var cell = sh.getRange(r+2, map['conflict']+1);
    if(String(cell.getValue()||'') !== want){
      cell.setValue(want);
      /* The phones pull what changed SINCE they last asked. A flag written without
         touching updated_at is a change no phone would ever be told about — it would
         clear on the server and stay for ever on every device. */
      if(map['updated_at'] !== undefined) sh.getRange(r+2, map['updated_at']+1).setValue(new Date());
      n++;
    }
  }
  return n;
}
/** The supervisor's decision. Only somebody who owns one of the conflicting
 *  supervisions may take it — not an administrator, not the console. */
function resolveConflict(p){
  var keepId = String(p.keepId||''), by = String(p.byId||'');
  if(!keepId) return {ok:false, error:'no visit chosen'};
  var all = rowsOf('VISITS');
  var keep = all.filter(function(r){ return String(r.visit_id)===keepId; })[0];
  if(!keep) return {ok:false, error:'unknown supervision'};
  var group = liveVisitRows(keep.cycle_id, keep.site_id);
  if(group.length < 2) return {ok:true, already:true};
  var mine = group.filter(function(r){ return String(r.supervisor_uid||'')===by; });
  if(!mine.length) return {ok:false, error:'only a supervisor who owns one of these supervisions can resolve it'};

  var drops = group.filter(function(r){ return String(r.visit_id)!==keepId; });
  drops.forEach(function(r){
    upsert('VARCHIVE','visit_id',String(r.visit_id),{
      visit_id:String(r.visit_id), cycle_id:r.cycle_id, site_id:r.site_id,
      facility:r.facility, supervisor:r.supervisor, visit_date:fmtDate(r.visit_date),
      status:r.status, kept_id:keepId, archived_by:by, archived_at:new Date(),
      raw:String(r.raw||'')});
    deleteRowsWhere('VISITS','visit_id',String(r.visit_id));
    deleteRowsWhere('ANSWERS','visit_id',String(r.visit_id));
    deleteRowsWhere('SWOT','visit_id',String(r.visit_id));
    deleteRowsWhere('ACTIONS','visit_id',String(r.visit_id));
  });
  markConflicts(keep.cycle_id, keep.site_id);
  return {ok:true, kept:keepId, archived:drops.map(function(r){ return String(r.visit_id); })};
}
function deleteRowsWhere(name, col, val){
  var sh = sheet(name), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2 || map[col] === undefined) return 0;
  var keys = sh.getRange(2, map[col]+1, last-1, 1).getValues();
  var n = 0;
  for(var r=keys.length-1; r>=0; r--) if(String(keys[r][0])===String(val)){ sh.deleteRow(r+2); n++; }
  return n;
}

function writeAnswers(visitId, answers){
  var sh = sheet('ANSWERS');
  // remove previous rows for this visit, then rewrite (submissions are immutable once approved)
  var last = sh.getLastRow();
  if(last > 1){
    var col = sh.getRange(2,1,last-1,1).getValues();
    for(var r=col.length-1; r>=0; r--) if(String(col[r][0])===String(visitId)) sh.deleteRow(r+2);
  }
  var map = headerMap(sh), width = sh.getLastColumn();
  var rows = [];
  Object.keys(answers).forEach(function(qc){
    var a = answers[qc];
    var o = { visit_id:visitId, question_code:qc, n:a._n||'', month:a._month||'', section:a._sec||'', domain:a._dom||'',
      numerator:   a.na?'NA':(a.num!==undefined?a.num:(a.v===true?1:a.v===false?0:'')),
      denominator: a.na?'NA':(a.den!==undefined?a.den:(a.v===undefined?'':1)),
      na: a.na?'OUI':'', na_reason:a.naReason||'',
      score_pct: a._pct===undefined?'':a._pct, band:a._band||'', comment:a.comment||'',
      /* The columns above are for a human reading the sheet. They flatten a yes/no to 1/0
         and drop the follow-up, the delay and the checklist, so they cannot rebuild the
         answer on another phone. This one can. */
      raw: JSON.stringify(a) };
    var row = new Array(width).fill('');
    Object.keys(o).forEach(function(c){ var i=map[c]; if(i!==undefined && i<width) row[i]=o[c]; });
    rows.push(row);
  });
  if(rows.length) sh.getRange(sh.getLastRow()+1,1,rows.length,width).setValues(rows);
}
/* ═══════════════════════════════════════════════════════════════════════════
   THE FACILITY REGISTER, WRITTEN DOWN

   The eighty-four facilities have always lived inside index.html, so the app
   never needed the server to hold them and the SITES tab was never filled.
   That was invisible for a year and then cost the whole public dashboard, which
   had no way to name a facility nobody had supervised yet.

   One console publishes the register here. It is the same shape as
   publishQuestions(): the app is the source, the workbook is the copy.

   IT ONLY EVER ADDS OR UPDATES. upsert() is keyed on site_id, so running it
   twice changes nothing, and a facility that is no longer in the app's register
   is LEFT ALONE rather than removed — a row here may be the only remaining
   record of where a supervision was carried out, and this function must never
   be the thing that erases it. Nothing outside the SITES tab is touched.
   ═══════════════════════════════════════════════════════════════════════════ */
function saveSites(p){
  var list = (p && p.sites) || [];
  if(!list.length) return {ok:false, error:'no facilities sent'};
  var n = 0, skipped = 0;
  /* READ THE TAB ONCE. This loop runs eighty-four times, and rowsOf() reads the whole
     sheet on every call — eighty-four full reads inside one locked write is how an
     Apps Script request times out halfway through, leaving the register half written
     and the lock held while twenty phones queue behind it. */
  var index = {};
  rowsOf('SITES').forEach(function(r){ index[String(r.site_id || '')] = r; });
  list.forEach(function(s){
    var id = String((s && s.id) || ''); if(!id){ skipped++; return; }
    var cur = index[id] || null;
    upsert('SITES', 'site_id', id, {
      site_id:   id,
      district:  String(s.district || (cur && cur.district) || ''),
      area:      String(s.area || (cur && cur.area) || ''),
      facility:  String(s.facility || (cur && cur.facility) || ''),
      status:    String(s.status || (cur && cur.status) || 'ACTIVE'),
      version:   Number(s.version) || Number(cur && cur.version) || 1,
      /* a region typed into the workbook by hand outranks the app's default */
      region:    String((cur && cur.region) || s.region || REGION_DEFAULT),
      updated_at: new Date()
    });
    n++;
  });
  setSetting('sites_published_at', new Date().getTime());
  setSetting('sites_published_by', String((p && p.who) || ''));
  return {ok:true, written:n, skipped:skipped};
}

/* ---------------------------------------------------------------------
   A CONVERSATION HAS TO EXIST ON MORE THAN ONE PHONE

   Messages were uploaded and handed back to everybody. The THREAD they
   belong to never left the phone that created it. So a supervisor opened a
   conversation about a facility, wrote in it, and the message arrived on
   every other phone attached to a thread none of them had — which means it
   was filtered out of every list and seen by nobody. It was not lost; it
   was invisible, which is worse, because the sender had no way to tell.
   --------------------------------------------------------------------- */
function saveThread(t){
  if(!t || !t.id) return;
  upsert('THREADS','thread_id',t.id,{
    thread_id:t.id, scope:t.scope||'', site_id:t.siteId||'', visit_id:t.visitId||'',
    title:t.title||'', members:(t.members||[]).join(', '),
    created_at:t.created?new Date(t.created):new Date()
  });
}
function saveMessage(m){
  upsert('MESSAGES','message_id',m.id,{
    message_id:m.id, thread_id:m.threadId, scope:m.scope||'', site_id:m.siteId||'',
    author_uid:m.uid, author:m.who, body:m.body, sent_at:new Date(m.ts)
  });
}
function saveQuestions(list){
  (list||[]).forEach(function(q){
    upsert('QUESTIONS','question_code',q.id,{
      question_code:q.id, n:q.n, section:q.sec, question_fr:q.q, type:q.type, domain:q.dom,
      numerator:q.num||'', denominator:q.den||'', default_den:q.defDen||'', weight:q.weight||1,
      follow_up:q.fu||'', is_dqa:q.dqa?'OUI':'', per_month:q.perMonth?'OUI':'',
      active:q.active!==false, version:q.version||1, items:q.items?JSON.stringify(q.items):'',
      subtitle:q.sub||'', gate:q.gate?'OUI':'', den_from:q.denFrom||'',
      sample_group:q.sampleGroup||'', no_child:q.noChild?'OUI':'', sort_order:q.order||''
    });
  });
}

/* =====================================================================
   PUBLISHING A QUESTIONNAIRE VERSION

   The questionnaire lives in two places: inside the app file, where it is
   built and shipped, and in the QUESTIONS tab, which is what the phones
   actually read on every pull. Until now nothing ever carried the first
   into the second. A corrected questionnaire therefore survived exactly as
   long as it took the phone to sync, and then the old one came back.

   An upgraded app publishes its set once. The stamp is what makes this
   safe: a build may only write a questionnaire NEWER than the one already
   there, so a phone still running last week's file cannot push last week's
   questions back over this week's.

   Codes no longer present are DEACTIVATED, never deleted: a supervision
   submitted against Q39 keeps a question to point at.
   ===================================================================== */
function publishQuestions(p){
  var stamp = String(p.stamp||'');
  if(!stamp) return {ok:false, error:'a questionnaire must carry its version stamp'};
  var have = String(getSetting('questionnaire_version')||'');
  if(have && stamp <= have)
    return {ok:true, skipped:true, current:have,
            note:'the workbook already holds this questionnaire version or a newer one'};

  var list = p.questions||[];
  if(!list.length) return {ok:false, error:'no questions'};

  /* ---- ONE READ, ONE WRITE ---------------------------------------------------------
     This used to call saveQuestions(), which upserts one question at a time — and every
     upsert reads the whole key column and writes one row. Sixty questions meant a
     hundred and twenty round trips to the spreadsheet, thirty to ninety seconds, with
     the script lock held for all of it.

     Every other phone's POST then queued behind that lock, waited its twenty-five
     seconds and gave up. Reads were unaffected, because doGet takes no lock — which is
     exactly the "lecture : ok · écriture : unreachable" the field reported. It was not
     a password problem and never had been.

     The whole block is now built in memory and written in a single setValues(). */
  var sh = sheet('QUESTIONS'), map = headerMap(sh), width = sh.getLastColumn();
  var last = sh.getLastRow();
  var head = TABS.QUESTIONS;

  var byCode = {}, order = [];
  if(last > 1){
    var existing = sh.getRange(2, 1, last-1, width).getValues();
    for(var i=0;i<existing.length;i++){
      var code = String(existing[i][map['question_code']]||'');
      if(!code) continue;
      if(byCode[code] === undefined){ byCode[code] = existing[i]; order.push(code); }
    }
  }
  var keep = {};
  list.forEach(function(q){ keep[String(q.id)] = 1; });

  var cell = function(q){
    var r = new Array(width).fill('');
    var vals = {
      question_code:q.id, n:q.n, section:q.sec, question_fr:q.q, type:q.type, domain:q.dom,
      numerator:q.num||'', denominator:q.den||'', default_den:q.defDen||'', weight:q.weight||1,
      follow_up:q.fu||'', is_dqa:q.dqa?'OUI':'', per_month:q.perMonth?'OUI':'',
      active:true, version:q.version||1, items:q.items?JSON.stringify(q.items):'',
      subtitle:q.sub||'', gate:q.gate?'OUI':'', den_from:q.denFrom||'',
      sample_group:q.sampleGroup||'', no_child:q.noChild?'OUI':'', sort_order:q.order||''
    };
    Object.keys(vals).forEach(function(c){
      var ix = map[c]; if(ix === undefined || ix >= width) return;
      if(vals[c] !== undefined && vals[c] !== null) r[ix] = vals[c];
    });
    return r;
  };

  /* the new set, in its own order; then whatever the workbook still holds and the new
     set does not mention, kept in place and switched OFF */
  var block = [], seen = {};
  list.forEach(function(q){ block.push(cell(q)); seen[String(q.id)] = 1; });
  var off = 0;
  order.forEach(function(code){
    if(seen[code]) return;
    var row = byCode[code];
    if(map['active'] !== undefined && map['active'] < width) row[map['active']] = false;
    block.push(row); off++;
  });

  if(last > 1) sh.getRange(2, 1, last-1, width).clearContent();
  if(block.length) sh.getRange(2, 1, block.length, width).setValues(block);
  setSetting('questionnaire_version', stamp);
  saveAudit({id:'QPUB-'+new Date().getTime(), ts:new Date().getTime(),
             user:String(p.who||''), uid:String(p.byId||''),
             action:'QUESTIONNAIRE_PUBLISHED', entity:'question',
             detail:list.length+' questions, version '+stamp+', '+off+' désactivée(s)'});
  return {ok:true, written:list.length, deactivated:off, version:stamp};
}
function saveCycle(c){
  upsert('CYCLES','cycle_id',c.id,{
    cycle_id:c.id, name:c.name, fy:c.fy, quarter:c.q,
    months:(c.months||[]).map(function(m){return (m.m+1)+'/'+m.y;}).join(', '),
    months_complete:(c.monthsComplete||[]).join(', '),
    open:c.open, close:c.close, deadline:c.deadline||'', status:c.status,
    /* The two columns above are for a human reading the sheet: "7/2026, 8/2026, 9/2026".
       They cannot be parsed back reliably, so a cycle opened at the centre never reached
       a single phone. This one can. */
    raw: JSON.stringify(c)
  });
}
function saveAudit(a){
  upsert('AUDIT','event_id',a.id,{ event_id:a.id, timestamp:new Date(a.ts), user:a.user,
    user_id:a.uid, action:a.action, entity:a.entity, detail:a.detail });
}
function round1(v){ return (v===null||v===undefined)?'':Math.round(v*10)/10; }

/* ------------------------------------------------------------------ settings */
/* Was this item generated before the last remise à zéro? Only data kinds are checked —
   an enrolment, a role request or a console setting is never test data. */
function beforeReset(kind, p){
  if(['visit','message','siteReq','audit'].indexOf(kind) < 0) return false;
  var line = Number(getSetting('reset_data_at') || 0);
  if(!line) return false;
  var t = 0;
  if(kind === 'visit'){
    var v = (p && p.visit) || p || {};
    t = Number(v.updated || v.submitted || v.created || 0);
  } else if(kind === 'message'){ t = Number((p && (p.ts || p.created)) || 0); }
  else if(kind === 'siteReq'){ t = Number((p && (p.submitted || p.created || p.decidedAt)) || 0); }
  else if(kind === 'audit'){ t = Number((p && p.ts) || 0); }
  /* No usable timestamp: keep it. Losing real work to a missing field would be far worse
     than letting one stray test row through, which a person can see and delete. */
  if(!t) return false;
  if(t >= line) return false;
  try{
    upsert('AUDIT','event_id','DROP-'+kind+'-'+t+'-'+Math.floor(Math.random()*9999),{
      event_id:'DROP-'+kind+'-'+t+'-'+Math.floor(Math.random()*9999),
      timestamp:new Date(), user:'serveur', action:'REFUS_AVANT_REMISE_A_ZERO',
      entity:kind, detail:'Élément daté du '+fmtDate(new Date(t))+', antérieur à la remise à zéro — non réintégré.'});
  }catch(e){}
  return true;
}

/* SETTINGS is read once per request, not once per key: a single pull asked for
   five keys and read the whole tab five times.                         (v5.8.4) */
var _SETTINGS = null;
function getSetting(k){
  if(!_SETTINGS){
    _SETTINGS = {};
    var sh = sheet('SETTINGS'), map = headerMap(sh), last = sh.getLastRow();
    if(last >= 2){
      sh.getRange(2,1,last-1,sh.getLastColumn()).getValues().forEach(function(r){
        var key = String(r[map['key']]);
        if(!(key in _SETTINGS)) _SETTINGS[key] = r[map['value']];   // first row wins, as before
      });
    }
  }
  return (k in _SETTINGS) ? _SETTINGS[k] : '';
}
function setSetting(k, v){ _SETTINGS = null; upsert('SETTINGS','key',k,{ key:k, value:v, updated_at:new Date() }); }

/* ------------------------------------------------------------------ start fresh */
/** REMISE À ZÉRO — run from this editor only, never reachable from the app.
 *
 *  startFresh()               clears the test supervisions and everything attached to them.
 *  startFreshIncludingUsers() also removes every account except the super users.
 *
 *  Both take a full copy of the workbook first and return its link, so nothing is ever
 *  actually lost. Both also stamp the reset, and every phone that has signal wipes its own
 *  copy of the test data within a few minutes — you do not have to touch each device.
 *
 *  Kept in both cases: the 84 facilities, the 64 questions, the cycles, the super users.
 *  Removed: visits, answers, SWOT, action plans, site-change requests, messages, threads,
 *  the audit log, and any facility created provisionally during the tests. */
/* ═══════════════════════════════════════════════════════════════════════════
   REMISE À ZÉRO — à exécuter depuis CET éditeur, jamais depuis l'application.

   Le mot de passe de liaison est public par construction : il est dans le fichier
   que chaque téléphone télécharge. Une adresse capable de tout effacer serait donc
   utilisable par quiconque ouvre ce fichier. Ces deux fonctions restent ici.

   · remiseAZero()            → efface les DONNÉES du test. Garde les enrôlements,
                                les formations sanitaires, les questions, les cycles.
   · remiseAZeroAvecComptes() → efface en plus les comptes, SAUF les administrateurs
                                et les super utilisateurs.

   Les deux prennent d'abord une COPIE COMPLÈTE du classeur, et le lien de cette
   sauvegarde est affiché dans le journal d'exécution.
   ═══════════════════════════════════════════════════════════════════════════ */
function remiseAZero(){            var o=doReset(false); Logger.log(o); return o; }
function remiseAZeroAvecComptes(){ var o=doReset(true);  Logger.log(o); return o; }
/* the older names, kept so nothing that referred to them breaks */
function startFresh(){ return doReset(false); }
function startFreshIncludingUsers(){ return doReset(true); }

function doReset(withUsers){
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH-mm');
  var backup = ss.copy('ATHECS — sauvegarde avant remise a zero ' + stamp);

  /* Everything the field test generated. VARCHIVE is here too: a supervision archived
     after a double submission is test data like any other. USERS, SITES, QUESTIONS,
     CYCLES, SETTINGS, MERGES and ARCHIVE are NOT touched — enrolments, the facility
     registry, the questionnaire and the cycles all survive, exactly as asked. */
  ['VISITS','ANSWERS','SWOT','ACTIONS','SITE_REQUESTS','MESSAGES','THREADS','AUDIT','VARCHIVE']
    .forEach(function(n){ clearRows(n); });

  /* The general announcements thread is not test data — it is furniture. Put it back. */
  upsert('THREADS','thread_id','T-GEN',{
    thread_id:'T-GEN', scope:'GENERAL', site_id:'', visit_id:'',
    title:'Annonces régionales — Région de l\'Ouest', created_at:new Date()});

  /* A pending role request is about an ENROLMENT, not about the test data, so it stays
     unless the accounts themselves are being cleared. */

  // facilities invented during the tests go; the 84 real ones stay
  var removedSites = 0;
  var sh = sheet('SITES'), map = headerMap(sh), last = sh.getLastRow();
  if(last > 1 && map['status'] !== undefined){
    var st = sh.getRange(2, map['status']+1, last-1, 1).getValues();
    for(var i=st.length-1; i>=0; i--){
      var v = String(st[i][0]).toUpperCase();
      if(v === 'PROVISIONAL' || v === 'PROVISOIRE'){ sh.deleteRow(i+2); removedSites++; }
    }
  }

  var removedUsers = 0;
  if(withUsers){
    var us = sheet('USERS'), um = headerMap(us), ul = us.getLastRow();
    if(ul > 1 && um['role'] !== undefined){
      var roles = us.getRange(2, um['role']+1, ul-1, 1).getValues();
      for(var r=roles.length-1; r>=0; r--){
        /* KEEP EVERY PRIVILEGED SLOT. This used to keep only SUPER, so the moment
           administrators existed a users reset deleted A001 and A002 — and locked the
           person running it out of their own console, with no way back except the
           Apps Script editor. */
        var rr = String(roles[r][0]).toUpperCase();
        if(rr !== 'SUPER' && rr !== 'ADMIN'){ us.deleteRow(r+2); removedUsers++; }
      }
    }
  }

  var now = new Date().getTime();
  setSetting('reset_data_at', now);
  if(withUsers) setSetting('reset_users_at', now);

  var msg = 'Remise à zéro effectuée.\n'
    + '  Sauvegarde complète : ' + backup.getUrl() + '\n'
    + '  Supervisions, réponses, plans d\'action, demandes de site, messages et journal : effacés.\n'
    + '  Formations sanitaires provisoires supprimées : ' + removedSites + '\n'
    + (withUsers ? '  Comptes supprimés (hors super utilisateurs) : ' + removedUsers + '\n' : '')
    + '  Les téléphones se videront tout seuls dès qu\'ils auront du réseau.';
  Logger.log(msg);
  return msg;
}
function clearRows(name){
  var sh = sheet(name), last = sh.getLastRow();
  if(last > 1) sh.deleteRows(2, last-1);
}

/* ------------------------------------------------------------------ repair */
/** Run ONCE after pasting this version, from the Apps Script editor.
 *
 *  Rows written by an earlier version landed one or more columns to the side, so a status
 *  cell may hold TRUE, a sites cell a date or a browser string. Every device then read a
 *  status it did not recognise and showed "enrolment refused".
 *
 *  This walks the USERS tab and repairs, by header name:
 *    status  — anything that is not PENDING / ACTIVE / SUSPENDED / REJECTED becomes ACTIVE,
 *              unless the row is explicitly deactivated, in which case SUSPENDED.
 *    active  — anything that is not a real boolean becomes TRUE, unless it reads "false".
 *    sites   — entries that are not real site ids from the SITES tab are dropped.
 *    pin_reset_code / pin_reset_at / pin_help_at — anything that is not a plain code or a
 *              date is cleared, so nobody is left with a phantom recovery code.
 *
 *  It returns the list of people it touched. Read that list: anyone in it is now treated as
 *  approved, because the sheet no longer holds the evidence of who was approved and who was
 *  not. Deactivate from the console anyone who should not be active. Nothing is deleted. */
function repairUsers(){
  var sh = sheet('USERS'), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2) return 'USERS is empty — nothing to repair.';
  var width = sh.getLastColumn();
  var rows  = sh.getRange(2,1,last-1,width).getValues();
  var OKST  = ['PENDING','ACTIVE','SUSPENDED','REJECTED'];

  var known = {};
  var ss = sheet('SITES'), sl = ss.getLastRow();
  if(sl > 1){
    var sm = headerMap(ss);
    ss.getRange(2, sm['site_id']+1, sl-1, 1).getValues().forEach(function(r){
      var id = String(r[0]).trim(); if(id) known[id] = 1;
    });
  }

  var touched = [], set = function(row,col,val){ sh.getRange(row, map[col]+1).setValue(val); };
  rows.forEach(function(r,i){
    var row = i+2, why = [];
    var name = String(r[map['name']]||'(sans nom)');

    var isOff = (r[map['active']] === false) || String(r[map['active']]).toLowerCase() === 'false';
    var st = String(r[map['status']]||'').trim().toUpperCase();
    if(OKST.indexOf(st) < 0){
      set(row,'status', isOff ? 'SUSPENDED' : 'ACTIVE');
      why.push('status "'+String(r[map['status']])+'" -> '+(isOff?'SUSPENDED':'ACTIVE'));
    }
    if(r[map['active']] !== true && r[map['active']] !== false){
      set(row,'active', !isOff); why.push('active');
    }
    if(map['sites'] !== undefined){
      var raw = String(r[map['sites']]||'').trim();
      if(raw){
        var keep = raw.split(',').map(function(x){ return x.trim(); })
                      .filter(function(x){ return known[x]; });
        if(keep.join(', ') !== raw){ set(row,'sites', keep.join(', ')); why.push('sites cleaned'); }
      }
    }
    ['pin_reset_code'].forEach(function(c){
      if(map[c] === undefined) return;
      var v = String(r[map[c]]||'').trim();
      if(v && !/^[0-9]{4,8}$/.test(v)){ set(row,c,''); why.push(c+' cleared'); }
    });
    if(map['pin_reset_code'] !== undefined && map['pin_reset_at'] !== undefined){
      var pc2 = String(r[map['pin_reset_code']]||'').trim();
      if(pc2 && !(r[map['pin_reset_at']] instanceof Date)){
        set(row,'pin_reset_code',''); why.push('phantom recovery code cleared');
      }
    }
    ['pin_reset_at','pin_help_at'].forEach(function(c){
      if(map[c] === undefined) return;
      var v = r[map[c]];
      if(v !== '' && !(v instanceof Date)){ set(row,c,''); why.push(c+' cleared'); }
    });
    if(why.length) touched.push(name + ' — ' + why.join('; '));
  });

  var msg = touched.length
    ? ('Repaired ' + touched.length + ' row(s):\n  ' + touched.join('\n  ')
       + '\n\nReview this list in the console (Validations): everyone above is now ACTIVE.')
    : 'Nothing to repair — every row was already clean.';
  Logger.log(msg);
  return msg;
}

/** Read-only check: prints the real column order of a tab next to the expected one.
 *  Use it if a value ever looks like it is in the wrong column again. */
function headerReport(){
  var out = [];
  Object.keys(TABS).forEach(function(name){
    var sh = sheet(name);
    var have = sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0]
                 .map(function(h){ return String(h).trim(); });
    var missing = TABS[name].filter(function(w){ return have.indexOf(w) === -1; });
    out.push(name + '\n  sheet:   ' + have.join(' | ')
                  + '\n  missing: ' + (missing.length ? missing.join(', ') : 'none'));
  });
  var msg = out.join('\n\n');
  Logger.log(msg);
  return msg;
}

/* ------------------------------------------------------------------ seeding */
/** Optional: run once to push the 84 sites and 64 questions into the sheet from the app's own seed.
 *  Not required — the app already carries them offline. */
function seedFromApp(){ return 'Use the app: Console ▸ Paramètres ▸ Synchroniser maintenant.'; }

/* ═══════════════════════════════════════════════════════════════════════════
   THE PUBLIC DASHBOARD                                            (v4.5.0)

   A SECOND, READ-ONLY DOOR. It has its own password, and that password is
   PUBLIC BY DESIGN: it is written inside dashboard.html, which anyone with
   the link can read. Treat everything this endpoint returns as published.

   That is why it is built as an ALLOW-LIST. Nothing is copied wholesale from
   a row; every field in the reply is named below by hand. A column added to
   a sheet later cannot leak through it, because nothing reads columns it was
   not told to read.

   WHAT IS DELIBERATELY NOT HERE, and must never be added:
     · supervisor names or uids, team members, who reviewed a supervision
     · any comment, root cause, recommendation text, or what a site replied
     · the whole SWOT sheet, the whole USERS sheet, the whole AUDIT sheet
     · SITE_REQUESTS, which carries identity numbers, phones and emails
     · PINs, and the main TOKEN, which this endpoint never accepts

   ONLY APPROVED SUPERVISIONS ARE PUBLISHED. A draft is a supervisor still
   typing; a submitted one has not been validated by the coordination team.
   Neither belongs on a page the whole country can open.

   THE NAME SWITCH. Facility names are shown by default. Put a row in the
   SETTINGS tab with key `dash_names` and value `NON` and every facility
   becomes a code instead — no redeployment, no new version, it takes effect
   on the next refresh. A circulated link is a one-way door, and this is the
   handle to pull if the naming turns out to be a mistake.
   ═══════════════════════════════════════════════════════════════════════════ */

var DASH_TOKEN = '';   // set from the environment (DASH_TOKEN)   // read-only. PUBLIC. Never the main TOKEN.

function dashNamesOn(){
  var v = String(getSetting('dash_names') || 'OUI').toUpperCase().trim();
  return !(v === 'NON' || v === 'NO' || v === 'FALSE' || v === '0');
}

/* Stable, collision-free labels: facilities sorted inside their district, so
   the same facility keeps the same code between refreshes. */
function dashCodes(sites){
  var by = {}, map = {};
  sites.forEach(function(s){ (by[s.district] = by[s.district] || []).push(s.facility); });
  Object.keys(by).forEach(function(d){
    by[d].sort();
    var pre = d.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'XXX';
    by[d].forEach(function(f, i){ map[d + '|' + f] = pre + '-' + ('0' + (i + 1)).slice(-2); });
  });
  return map;
}

/* A deadline may have been written as a date or as YYYY-MM-DD. Read both. */
function dashLate(v){
  if(!v) return false;
  var d = dashDay(v);
  return !!d && d < dashDay(new Date());
}
/* fmtDate, but only ever a real day: this page is public */
function dashDay(v){
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return String(v);
  return fmtDate((v instanceof Date) ? v : new Date(String(v || '')));
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE FACILITY REGISTER THE PUBLIC PAGE USES — AND WHY IT IS NOT JUST A TAB

   The dashboard read its facilities from the SITES tab alone. In the live
   workbook that tab is EMPTY: the app carries the eighty-four facilities inside
   index.html and has never needed the server to hold them, so nobody ever
   filled it in. Nothing noticed, because until the atlas arrived the published
   figures were built from the district and facility columns ON THE VISIT ROW
   and the tab was only used for coverage.

   The atlas then did this, once, and it cost the whole page:

       var site = siteIdx[sid]; if(!site) return;

   Every supervision in the region was dropped on that line. The layout still
   rendered perfectly — the filters, the tabs, the headings — with nothing
   behind it: no districts in the dropdown, no facilities, no figures, no
   board, no coverage. A page that looks finished and knows nothing is worse
   than a page that fails, because there is nothing to chase.

   So the register is now the UNION of everything that knows a facility exists:

     · the SITES tab, when it has been filled in — the only source with the
       area and the region, so it wins wherever it has a row;
     · every facility a SUPERVISION names — a visit row carries its own
       district and facility, which is how the old page worked at all;
     · every facility a DECLARATION page belongs to;
     · every facility id in a CYCLE'S PLAN, so a facility that was planned and
       never visited still counts as "not started" rather than vanishing.

   A facility known only from a plan has an id and no name. It is published
   with `named:false` rather than hidden, because the COUNT is what tells a
   coordinator something, and publishing the register from the console gives
   it its name permanently.
   ═══════════════════════════════════════════════════════════════════════════ */
function dashRegister(){
  var out = {}, fromTab = 0, unnamed = 0;
  rowsOf('SITES').forEach(function(r){
    if(String(r.status || 'ACTIVE').toUpperCase() === 'INACTIVE') return;
    var id = String(r.site_id || ''); if(!id) return;
    out[id] = {id:id, district:String(r.district || ''),
               facility:String(r.facility || ''), area:String(r.area || ''),
               region:String(r.region || '').trim() || REGION_DEFAULT, named:true};
    fromTab++;
  });
  /* A supervision names its own facility. This is the line that makes the page
     work on a workbook whose SITES tab was never filled. */
  var add = function(id, d, f, a){
    id = String(id || ''); if(!id || out[id]) return;
    out[id] = {id:id, district:String(d || ''), facility:String(f || ''),
               area:String(a || ''), region:REGION_DEFAULT,
               named: !!String(f || '').trim()};
    if(!out[id].named) unnamed++;
  };
  rowsOf('VISITS').forEach(function(r){
    add(r.site_id, r.district, r.facility, r.area);
  });
  rowsOf('FORM_ENTRIES').forEach(function(r){
    /* a district baseline page ('DIST-…') is a district, not a facility */
    if(String(r.site_id || '').indexOf('DIST-') === 0) return;
    add(r.site_id, r.district, r.facility, r.area);
  });
  /* planned and never visited: an id with no name anywhere. Counted, not hidden. */
  rowsOf('CYCLES').forEach(function(r){
    var c = null; try{ c = JSON.parse(r.raw || 'null'); }catch(e){}
    if(!c || !c.planned) return;
    c.planned.forEach(function(id){ add(id, '', '', ''); });
  });
  var list = [];
  Object.keys(out).forEach(function(k){ list.push(out[k]); });
  list.sort(function(a, b){
    return String(a.district).localeCompare(String(b.district))
        || String(a.facility).localeCompare(String(b.facility)); });
  return {sites:list, fromTab:fromTab, unnamed:unnamed};
}

function dashPayload(wantCycle){
  var named = dashNamesOn();

  var REG = dashRegister();
  var sites = REG.sites;
  var codes = dashCodes(sites);
  var label = function(d, f){ return named ? f : (codes[d + '|' + f] || '—'); };

  var cycles = rowsOf('CYCLES').map(function(r){
    return {id:String(r.cycle_id || ''), name:String(r.name || ''),
            status:String(r.status || '')};
  }).filter(function(c){ return c.id; });
  var open = cycles.filter(function(c){ return c.status === 'OPEN'; })[0];
  var shown = String(wantCycle || '') ||
              (open ? open.id : (cycles.length ? cycles[cycles.length - 1].id : ''));

  /* APPROVED only — see the note above. */
  var approved = rowsOf('VISITS').filter(function(r){
    return String(r.status || '') === 'APPROVED';
  });

  /* ---------- AND ONE PER SITE PER CYCLE: THE NEWEST ----------
     The app holds exactly this rule (supersededBy / countable in app.js). It did
     not live here, so a facility with two approved supervisions was counted TWICE
     on the public page while the app showed it once — or, before v4.15, the app
     showed it not at all. Two screens disagreeing about one facility is worse
     than either being a day late, so the rule is written in both places and the
     tie-break is the same: the later submitted_at wins, and on a tie the greater
     visit_id. */
  var bestOf = {};
  approved.forEach(function(r){
    var key = String(r.cycle_id || '') + '|' + String(r.site_id || '');
    var t = tms(r.submitted_at) || tms(r.updated_at) || 0;
    var cur = bestOf[key];
    if(!cur || t > cur.t || (t === cur.t && String(r.visit_id) > String(cur.r.visit_id)))
      bestOf[key] = {t: t, r: r};
  });
  var keep = {};
  Object.keys(bestOf).forEach(function(k){ keep[String(bestOf[k].r.visit_id)] = 1; });
  var superseded = approved.length - Object.keys(keep).length;
  approved = approved.filter(function(r){ return keep[String(r.visit_id)]; });


  /* ---------- coverage: how much of the region has been supervised ----------
     Against the facilities THIS CYCLE PLANNED, not against the whole register.
     Dividing 28 done by 84 registered read as 33% and was published as such.
     The plan travels inside the cycle's own `raw`, so there is no new column
     and a cycle that never set one still means the whole register. */
  var planSet = null;
  (function(){
    var row = rowsOf('CYCLES').filter(function(r){
      return String(r.cycle_id || '') === shown; })[0];
    if(!row) return;
    var c = null; try{ c = JSON.parse(row.raw || 'null'); }catch(e){}
    if(!c || !c.planned || !c.planned.length) return;
    planSet = {}; c.planned.forEach(function(id){ planSet[String(id)] = 1; });
  })();
  var inPlan = function(s){ return !planSet || planSet[s.id]; };
  var planSites = sites.filter(inPlan);


  /* ---------- scores: POOLED, never an average of percentages ----------
     Σ(numerator × weight) ÷ Σ(denominator × weight), exactly as the app does
     it. Averaging the per-visit percentages would quietly give a small
     facility the same voice as a large one and the dashboard would disagree
     with the report the supervisor is holding. */
  var weight = {};
  rowsOf('QUESTIONS').forEach(function(r){
    weight[String(r.question_code || '')] = Number(r.weight) || 1;
  });

  /* ═══════════════════════════════════════════════════════════════════════
     ONE SOURCE, AND IT IS BUILT HERE

     The blocks below — the sections, the facility table, the trend — used to
     work their own figures out of the ANSWERS flattening, which is wrong for
     every threshold, checklist and DQA question (see visitScores above). The
     atlas already carries the app's real numbers, so they are DERIVED FROM IT
     rather than computed a second time. Two pieces of code answering the same
     question is how a dashboard comes to disagree with the report a supervisor
     is holding, and there is now exactly one.
     ═══════════════════════════════════════════════════════════════════════ */
  /* ---- cycles in TIME order, not sheet order ----------------------------------
     Sheet order is the order rows were written, which is not time. Rendered
     straight it drew FY26 Q1 → FY25 Q4 → FY25 Q3 and the line ran backwards: a
     fall read as a rise. Cycles carry a fiscal year and a quarter — sort on those,
     and fall back to the name so an unnumbered cycle still lands somewhere
     sensible rather than wherever it happened to be typed. */
  var byTime = rowsOf('CYCLES').reduce(function(m, r){
    m[String(r.cycle_id || '')] = {fy: Number(r.fy) || 0, q: Number(r.quarter) || 0};
    return m;
  }, {});

  var ATLAS = dashAtlas(label, sites, cycles, byTime, weight);
  var siteIdx2 = {}; sites.forEach(function(x){ siteIdx2[x.id] = x; });
  var ACELL = {};                                  // cycle|site → cell
  ATLAS.cells.forEach(function(c){ ACELL[c.c + '|' + c.s] = c; });
  var inShown = ATLAS.cells.filter(function(c){ return c.c === shown; });
  var pctOf = function(n, d){ return (d > 0) ? Math.round((n / d) * 1000) / 10 : null; };

  /* ---------- coverage: how much of the region has been supervised ----------
     Against the facilities THIS CYCLE PLANNED, not against the whole register.
     Dividing 28 done by 84 registered read as 33% and was published as such.

     AND SUPERVISED MEANS SUPERVISED. This counted APPROVED work only, so a
     quarter in which every facility had been visited and nothing had yet been
     verified published a coverage of nought — which is not what happened in the
     field and is not a figure anybody can act on. A facility whose supervision
     has been submitted HAS been supervised; whether it has been checked is a
     different question, and it is published as its own number beside it. */
  var planned = {}, done = {}, verif = {}, seen = {}, seenV = {};
  planSites.forEach(function(s2){ planned[s2.district] = (planned[s2.district] || 0) + 1; });
  inShown.forEach(function(c){
    var st = siteIdx2[c.s]; if(!st) return;
    if(c.sb || c.ap){
      if(!seen[c.s]){ seen[c.s] = 1; done[st.district] = (done[st.district] || 0) + 1; }
    }
    if(c.ap && !seenV[c.s]){ seenV[c.s] = 1; verif[st.district] = (verif[st.district] || 0) + 1; }
  });
  var districts = Object.keys(planned).sort();
  /* ---- AN HONEST DENOMINATOR, OR NONE ------------------------------------------
     With no cycle plan AND no facility register, "planned" would be the facilities
     that happen to have work against them — so coverage would read 100% for ever,
     which is a lie told confidently. `basis` says what the denominator actually is,
     and the page refuses to draw a percentage when it is 'none'. */
  var basis = planSet ? 'plan' : (REG.fromTab ? 'register' : 'none');
  var coverage = {
    planned: planSites.length,
    registered: REG.fromTab,
    basis: basis,
    registerEmpty: REG.fromTab === 0,
    unnamed: REG.unnamed,
    byPlan: !!planSet,
    done: Object.keys(seen).length,
    verified: Object.keys(seenV).length,
    byDistrict: districts.map(function(d){
      return {district:d, planned:planned[d] || 0, done:done[d] || 0,
              verified:verif[d] || 0};
    })
  };

  /* The old per-answer pass that computed these from the ANSWERS flattening is
     gone: see visitScores() for why it was wrong for every threshold, checklist
     and DQA question, and why the figures now come from the app's own. */
  var secN = {}, secD2 = {};
  inShown.forEach(function(c){
    Object.keys(c.sec || {}).forEach(function(k){
      secN[k] = (secN[k] || 0) + c.sec[k][0];
      secD2[k] = (secD2[k] || 0) + c.sec[k][1];
    });
  });
  var sections = Object.keys(secD2).sort().map(function(k){
    return {section:k, pct:pctOf(secN[k], secD2[k])};
  });

  /* ---------- the facility table ---------- */
  /* Every facility with a VERIFIED supervision this cycle, whether or not a score
     could be worked out for it. A supervision that was carried out and approved
     belongs in this table; dropping it because its figures are missing hides the
     very row somebody needs to go and ask about. `pct` is simply null there. */
  var facilities = inShown.filter(function(c){ return c.ap > 0; }).map(function(c){
    var st = siteIdx2[c.s] || {};
    return {
      name:     label(st.district || '', st.facility || ''),
      district: st.district || '',
      area:     st.area || '',
      pct:      pctOf(c.n, c.d),
      date:     c.dt || ''
      /* and nothing else. No supervisor, no team, no reviewer, no note. */
    };
  }).sort(function(a, b){ return (b.pct || 0) - (a.pct || 0); });

  /* ---------- trend: oldest first, only cycles that actually have data ---------- */
  var cycN = {}, cycD2 = {};
  ATLAS.cells.forEach(function(c){
    if(!(c.d > 0)) return;
    cycN[c.c] = (cycN[c.c] || 0) + c.n;
    cycD2[c.c] = (cycD2[c.c] || 0) + c.d;
  });
  var trend = cycles.filter(function(c){ return cycD2[c.id] > 0; })
    .sort(function(a, b){
      var A = byTime[a.id] || {fy:0, q:0}, B = byTime[b.id] || {fy:0, q:0};
      return (A.fy - B.fy) || (A.q - B.q) || String(a.name).localeCompare(String(b.name));
    })
    .map(function(c){ return {cycle:c.name, pct:pctOf(cycN[c.id], cycD2[c.id])}; });

  /* ---------- recommendations: counts only, never the text ---------- */
  var total = 0, resolved = 0, ongoing = 0, overdue = 0;
  rowsOf('ACTIONS').forEach(function(r){
    if(String(r.cycle_id || '') !== shown) return;
    total++;
    var st = String(r.status || 'OPEN').toUpperCase();
    if(st === 'RESOLVED'){ resolved++; return; }
    if(st === 'ONGOING') ongoing++;
    if(dashLate(r.deadline)) overdue++;
  });

  return {
    ok: true,
    generated: new Date().getTime(),
    region: 'Région de l\'Ouest',
    named: named,
    version: SCRIPT_VERSION,
    cycles: cycles.map(function(c){ return {id:c.id, name:c.name, status:c.status}; }),
    cycle: (function(){
      var c = cycles.filter(function(x){ return x.id === shown; })[0];
      return c ? {id:c.id, name:c.name, status:c.status} : null;
    })(),
    coverage: coverage,
    sections: sections,
    facilities: facilities,
    trend: trend,
    actions: {total:total, resolved:resolved, ongoing:ongoing, overdue:overdue,
              rate: total > 0 ? Math.round((resolved / total) * 1000) / 10 : null},
    /* How many approved supervisions were set aside as older duplicates. Said out
       loud on the page, because a figure that quietly drops rows is a figure
       nobody can reconcile against the workbook. */
    superseded: superseded,
    /* ---------- WHERE EVERY PLANNED FACILITY STANDS ----------
       COUNTS ONLY. No supervisor name, no comment, no score for an unapproved
       supervision — a draft is a supervisor still typing and its number belongs
       to nobody. What is published is how many of each state a facility has, so
       the region can see at a glance who has not started, who is waiting to be
       verified, and where a facility was entered twice.

       This reads DRAFT and SUBMITTED rows, which nothing on this endpoint did
       before. It publishes no field out of them beyond a count. */
    siteStates: (function(){
      var byKey = {};
      rowsOf('VISITS').forEach(function(r){
        if(String(r.cycle_id || '') !== shown) return;
        var sid = String(r.site_id || ''); if(!sid) return;
        var st = String(r.status || '').toUpperCase();
        var o = byKey[sid] || (byKey[sid] = {draft:0, submitted:0, approved:0, returned:0});
        if(st === 'DRAFT') o.draft++;
        else if(st === 'SUBMITTED') o.submitted++;
        else if(st === 'APPROVED') o.approved++;
        else if(st === 'RETURNED') o.returned++;
      });
      return planSites.map(function(s){
        var o = byKey[s.id] || {draft:0, submitted:0, approved:0, returned:0};
        var total = o.draft + o.submitted + o.approved + o.returned;
        return {
          name: label(s.district, s.facility),
          district: s.district,
          draft: o.draft, submitted: o.submitted,
          approved: o.approved, returned: o.returned,
          /* more than one supervision entered for this facility this cycle */
          duplicate: (o.submitted + o.approved) > 1,
          state: o.approved ? 'verified'
               : o.submitted ? 'waiting'
               : o.returned ? 'returned'
               : o.draft ? 'started'
               : 'none'
        };
      }).sort(function(a, b){
        var rank = {none:0, started:1, returned:2, waiting:3, verified:4};
        return (rank[a.state] - rank[b.state])
            || String(a.name).localeCompare(String(b.name));
      });
    })(),
    ahd: dashAhd(label),
    /* DQA, mentorship and their follow-up: figures and codes only, see quality.js */
    quality: (function(){
      var ids = new Set(sites.map(function(s){ return s.id; }));
      try{ return dashQuality({forms:rowsOf('FORMS'), entries:rowsOf('FORM_ENTRIES'), recs:rowsOf('REC_STATUS'), sites:ids, late:dashLate, tms:tms}); }
      catch(e){ console.error('dashQuality', e); return null; }   /* the rest of the dashboard still shows */
    })(),

    /* ---------- THE ATLAS ----------------------------------------------------
       Everything above answers ONE cycle, rolled up for the whole region, because
       the page it was built for showed one cycle rolled up for the whole region.
       Asking it "how did Bafoussam's four facilities do on Care and Treatment
       across the last three quarters" meant three more requests and a roll-up it
       could not do, since a percentage cannot be re-pooled once it has been
       divided.

       The atlas publishes the UNDIVIDED numbers — numerator and denominator per
       facility, per cycle, per section — so the page can pool any slice the
       person asks for and get the same figure the supervisor is holding. One
       request, every filter, and no averaging of percentages anywhere.

       IT IS THE SAME ALLOW-LIST. Every field is named by hand below. No
       supervisor, no reviewer, no team, no comment, no root cause, no
       recommendation text, no SWOT, no account, no identity document, no PIN.
       What is added here beyond the block above is a facility's NAME, its
       district and region, and the STATE of its work — which is what the region
       asked to be able to see. */
    atlas: ATLAS
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   dashAtlas — the undivided numbers, every cycle, every facility

   Shapes are short on purpose: this travels over a mobile connection and the
   same three keys repeat several thousand times. The page expands them once on
   arrival, so nothing downstream has to know they were ever abbreviated.

     cells[]  one per (cycle, facility) that has ANY work against it
       c  cycle id            s  site id
       st state               'verified' | 'waiting' | 'returned' | 'started'
       dr/sb/ap/rt            how many drafts / submitted / approved / returned
       dup                    more than one settled supervision for this facility
       n,d                    pooled numerator, denominator — APPROVED, verified
       pn,pd                  the same for a SUBMITTED supervision not yet verified
       cn,cd / mn,md          clinical and M&E halves of the approved figure
       sec{}                  per section, [n,d], approved
       psec{}                 per section, [n,d], awaiting verification
       dt                     the visit date
       at,ar,ao,al            recommendations: total, resolved, ongoing, overdue
   ═══════════════════════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════════════════════
   WHERE A PUBLIC SCORE COMES FROM — AND WHERE IT MUST NOT

   This file used to work the scores out for itself, by summing the `numerator`
   and `denominator` columns of the ANSWERS tab. Those two columns are a
   FLATTENING written for a human being reading the spreadsheet, and
   writeAnswers() says so in as many words: they turn a Yes/No into 1/0 and
   "drop the follow-up, the delay and the checklist, so they cannot rebuild the
   answer on another phone."

   Rebuilding a SCORE out of them is the same mistake with a worse outcome:

     · a THRESHOLD question (reported delay in days) has no numerator column at
       all, so it landed as 0 ÷ 1 however fast the facility actually was;
     · a COMPOSITE question (a checklist) the same — every tick ignored;
     · a DQA concordance question scores the GAP between two counts, not their
       ratio, so publishing num ÷ den published a number that means something
       else entirely;
     · and a blank numerator reads as Number('') === 0, which is finite, so
       none of it failed loudly. It just quietly published a lower figure than
       the supervisor was holding.

   The app already computes the real thing on submission — it has the
   questionnaire, the gates, the carried denominators and the shared samples,
   and it writes the result into the visit's own `raw`. So the scores are read
   FROM THERE. One scoring engine for the whole project, in the app, and this
   file reports what it produced instead of guessing at it again.

   Returns {n, d, cn, cd, mn, md, sec:{name:[n,d]}} or null when the row is too
   old to carry its own scores, in which case the caller falls back to the
   flattening — a wrong-but-nonzero figure being better than a blank page for
   rows that predate this, and there are none that do in practice because
   `scores` has been written on every submission since the first release. */
function visitScores(row){
  var v = null;
  try{ v = JSON.parse(row.raw || 'null'); }catch(e){ return null; }
  if(!v || !v.scores) return null;
  var S = v.scores, o = {n:0, d:0, cn:0, cd:0, mn:0, md:0, sec:{}};
  var num = function(x){ return (typeof x === 'number' && isFinite(x)) ? x : 0; };
  if(!S.overall || !(num(S.overall.d) > 0)) return null;
  o.n = num(S.overall.n);  o.d = num(S.overall.d);
  if(S.clinical){ o.cn = num(S.clinical.n); o.cd = num(S.clinical.d); }
  if(S.mne){      o.mn = num(S.mne.n);      o.md = num(S.mne.d); }
  (S.sections || []).forEach(function(x){
    if(!x || !x.sec || !(num(x.d) > 0)) return;
    o.sec[String(x.sec)] = [num(x.n), num(x.d)];
  });
  return o;
}
/* What the app knows about a DRAFT and the workbook cannot work out for itself:
   how much of it is filled in. It travels on the visit as `_fill`, so a draft
   pushed by a phone running this release carries it and an older one does not —
   and a draft with no `_fill` is reported as a draft whose completeness is not
   known, never as a complete one. */
function visitFill(row){
  var v = null;
  try{ v = JSON.parse(row.raw || 'null'); }catch(e){ return null; }
  if(!v || !v._fill) return null;
  var f = v._fill;
  return {q:Number(f.q) || 0, c:Number(f.c) || 0, r:Number(f.r) || 0,
          any:Number(f.any) || 0,
          answered:Number(f.answered) || 0, total:Number(f.total) || 0};
}

function dashAtlas(label, sites, cycles, byTime, weight){
  var siteIdx = {};
  sites.forEach(function(s){ siteIdx[s.id] = s; });

  /* ---- the plan of every cycle, not only the one on screen ---- */
  var plans = {};
  rowsOf('CYCLES').forEach(function(r){
    var cid = String(r.cycle_id || ''); if(!cid) return;
    var c = null; try{ c = JSON.parse(r.raw || 'null'); }catch(e){}
    plans[cid] = (c && c.planned && c.planned.length)
      ? c.planned.map(String) : null;          // null = the whole register
  });

  /* ---- which supervision speaks for a facility in a cycle -------------------
     One per (cycle, site) per state, the newest, with the same tie-break as the
     app and as the block above: later submitted_at wins, and on a tie the greater
     visit id. Approved and submitted are resolved SEPARATELY, so a facility whose
     verified supervision is from last month and whose newer one is still waiting
     shows both numbers rather than one of them silently winning. */
  var best = {}, counts = {}, scored = {};
  rowsOf('VISITS').forEach(function(r){
    var cid = String(r.cycle_id || ''), sid = String(r.site_id || '');
    if(!cid || !sid) return;
    var key = cid + '|' + sid;
    var st = String(r.status || '').toUpperCase();
    var o = counts[key] || (counts[key] = {dr:0, sb:0, ap:0, rt:0,
                                           /* the draft board, which is the thing a
                                              coordinator actually opens this page for */
                                           dup:0, drUp:0, drGaps:0, drKnown:0,
                                           drAns:0, drTot:0, rtUp:0});
    if(st === 'DRAFT'){
      o.dr++;
      var up = tms(r.updated_at) || 0;
      if(up > o.drUp) o.drUp = up;                 // the newest draft's last movement
      var f = visitFill(r);
      if(f){ o.drKnown++; o.drAns += f.answered; o.drTot += f.total;
             if(f.any > 0) o.drGaps++; }
    }
    else if(st === 'SUBMITTED') o.sb++;
    else if(st === 'APPROVED') o.ap++;
    else if(st === 'RETURNED'){ o.rt++;
      var rup = tms(r.updated_at) || 0; if(rup > o.rtUp) o.rtUp = rup; }
    if(st !== 'APPROVED' && st !== 'SUBMITTED') return;
    var slot = (st === 'APPROVED') ? 'a' : 's';
    var t = tms(r.submitted_at) || tms(r.updated_at) || 0;
    var cur = (best[key] || (best[key] = {}))[slot];
    if(!cur || t > cur.t || (t === cur.t && String(r.visit_id) > String(cur.id))){
      best[key][slot] = {t:t, id:String(r.visit_id), date:dashDay(r.visit_date),
                         sub:tms(r.submitted_at) || 0};
      /* THE SCORES, AS THE APP COMPUTED THEM. Read once, here, for the one
         supervision that speaks for this facility in this slot. */
      scored[key + '|' + slot] = visitScores(r);
    }
  });

  /* visit id → which cell it speaks for, and in which slot */
  var voice = {};
  Object.keys(best).forEach(function(key){
    ['a','s'].forEach(function(slot){
      var b = best[key][slot]; if(b) voice[b.id] = {key:key, slot:slot};
    });
  });

  /* ---- THE FALLBACK, AND ONLY THE FALLBACK -------------------------------------
     Every supervision submitted since the first release carries its own scores, so
     this pass normally contributes nothing at all. It is kept for a row whose `raw`
     is missing or unreadable — a figure that is wrong in a known way beats a blank
     cell on a page somebody is using to decide where to go next week — and such a
     cell is marked `approx` so the page can say so rather than pretend. */
  var acc = {};
  var cell = function(key){
    return acc[key] || (acc[key] = {n:0, d:0, pn:0, pd:0, cn:0, cd:0, mn:0, md:0,
                                    sec:{}, psec:{}});
  };
  var needFallback = {};
  Object.keys(voice).forEach(function(vid){
    var v = voice[vid];
    if(!scored[v.key + '|' + v.slot]) needFallback[vid] = 1;
  });
  /* ---- one percentage per question, the one the app stored with the answer ----
     Never its numerator or denominator. A question asked once per month is the mean
     of its months. (v6.7.0) */
  var perQ = {};
  rowsOf('ANSWERS').forEach(function(a){
    var vid0 = String(a.visit_id || '');
    var vq = voice[vid0];
    if(vq && a.score_pct !== '' && a.score_pct != null && isFinite(Number(a.score_pct))){
      var kq = vq.key + '|' + vq.slot, code = String(a.question_code || '').replace(/M\d{6}$/, '');
      var pq = perQ[kq] || (perQ[kq] = {});
      (pq[code] || (pq[code] = [])).push(Number(a.score_pct));
    }
    if(!needFallback[vid0]) return;
    var v = voice[vid0]; if(!v) return;
    if(String(a.na || '') === 'OUI') return;          // N/A carries no number
    var num = Number(a.numerator), den = Number(a.denominator);
    if(!isFinite(num) || !isFinite(den) || den <= 0) return;
    /* a per-month question's code carries the month; its weight belongs to the
       question, not to July */
    var base = String(a.question_code || '').replace(/M\d{6}$/, '');
    var w = weight[base] || 1;
    var N = num * w, D = den * w;
    var o = cell(v.key);
    var sec = String(a.section || '');
    if(v.slot === 'a'){
      o.n += N; o.d += D;
      var dom = String(a.domain || '').toUpperCase();
      if(dom.indexOf('CLIN') === 0){ o.cn += N; o.cd += D; }
      else if(dom){ o.mn += N; o.md += D; }
      if(sec){ var p = o.sec[sec] || (o.sec[sec] = [0,0]); p[0] += N; p[1] += D; }
    } else {
      o.pn += N; o.pd += D;
      if(sec){ var q = o.psec[sec] || (o.psec[sec] = [0,0]); q[0] += N; q[1] += D; }
    }
  });

  var qOut = function(key, slot){
    var m = perQ[key + '|' + slot]; if(!m) return null;
    var o = {}; Object.keys(m).forEach(function(c){
      o[c] = Math.round(m[c].reduce(function(x, y){ return x + y; }, 0) / m[c].length * 10) / 10; });
    return o;
  };

  /* ---- recommendations of the supervisions shown: question code, deadline, status — never the text ---- */
  var recs = rowsOf('ACTIONS').map(function(r){
    var v = voice[String(r.visit_id || '')]; if(!v) return null;
    var p = v.key.split('|'); if(!siteIdx[p[1]]) return null;
    var st = String(r.status || '').toUpperCase(); if(st !== 'RESOLVED' && st !== 'ONGOING') st = 'OPEN';
    return {c:p[0], s:p[1], ap:v.slot === 'a', f:String(r.question_code || '').replace(/M\d{6}$/, ''),
            st:st, due:dashDay(r.deadline), late:st !== 'RESOLVED' && !!dashLate(r.deadline)};
  }).filter(function(x){ return x; });

  /* ---- recommendations, counts only, per cycle and facility ---- */
  var acts = {};
  rowsOf('ACTIONS').forEach(function(r){
    var cid = String(r.cycle_id || ''), sid = String(r.site_id || '');
    if(!cid || !sid) return;
    var key = cid + '|' + sid;
    var o = acts[key] || (acts[key] = {at:0, ar:0, ao:0, al:0});
    o.at++;
    var st = String(r.status || 'OPEN').toUpperCase();
    if(st === 'RESOLVED'){ o.ar++; return; }
    if(st === 'ONGOING') o.ao++;
    if(dashLate(r.deadline)) o.al++;
  });

  var cells = [];
  var keys = {};
  Object.keys(counts).forEach(function(k){ keys[k] = 1; });
  Object.keys(acts).forEach(function(k){ keys[k] = 1; });
  Object.keys(keys).forEach(function(key){
    var parts = key.split('|'), cid = parts[0], sid = parts[1];
    var site = siteIdx[sid]; if(!site) return;         // a facility since removed
    var c = counts[key] || {dr:0, sb:0, ap:0, rt:0};
    var o = acc[key] || {n:0, d:0, pn:0, pd:0, cn:0, cd:0, mn:0, md:0, sec:{}, psec:{}};
    var a = acts[key] || {at:0, ar:0, ao:0, al:0};
    var b = best[key] || {};
    /* THE APP'S OWN NUMBERS FIRST, the fallback only where there are none. */
    var SA = scored[key + '|a'], SS = scored[key + '|s'];
    var row = {c:cid, s:sid,
      st: c.ap ? 'verified' : c.sb ? 'waiting' : c.rt ? 'returned'
        : c.dr ? 'started' : 'none',
      dr:c.dr, sb:c.sb, ap:c.ap, rt:c.rt,
      dup: (c.sb + c.ap) > 1,
      dt: (b.a && b.a.date) || (b.s && b.s.date) || '',
      /* when the newest work actually moved — a date a coordinator can chase */
      sat: (b.a && b.a.sub) || (b.s && b.s.sub) || 0,
      at:a.at, ar:a.ar, ao:a.ao, al:a.al};

    /* ---- THE DRAFT BOARD ----------------------------------------------------
       Drafts are not a score and never become one, but they are the half of the
       quarter a coordinator can still do something about: who has started, how
       far they have got, and which ones have stopped moving. */
    if(c.dr){
      row.drUp = c.drUp;                       // last time any draft here moved
      if(c.drKnown){
        row.drInc = c.drGaps;                  // how many are still incomplete
        row.drKnown = c.drKnown;               // out of how many we can tell
        if(c.drTot > 0){ row.drAns = c.drAns; row.drTot = c.drTot; }
      }
    }
    if(c.rt) row.rtUp = c.rtUp;
    var qa = qOut(key, 'a'), pqa = qOut(key, 's');
    if(qa) row.qa = qa;
    if(pqa) row.pqa = pqa;

    if(SA){
      row.n = SA.n; row.d = SA.d;
      if(SA.cd > 0){ row.cn = SA.cn; row.cd = SA.cd; }
      if(SA.md > 0){ row.mn = SA.mn; row.md = SA.md; }
      if(Object.keys(SA.sec).length) row.sec = SA.sec;
    } else if(o.d > 0){
      row.n = o.n; row.d = o.d; row.approx = true;
      if(o.cd > 0){ row.cn = o.cn; row.cd = o.cd; }
      if(o.md > 0){ row.mn = o.mn; row.md = o.md; }
      if(Object.keys(o.sec).length) row.sec = o.sec;
    }
    if(SS){
      row.pn = SS.n; row.pd = SS.d;
      if(Object.keys(SS.sec).length) row.psec = SS.sec;
      if(SS.cd > 0){ row.pcn = SS.cn; row.pcd = SS.cd; }
      if(SS.md > 0){ row.pmn = SS.mn; row.pmd = SS.md; }
    } else if(o.pd > 0){
      row.pn = o.pn; row.pd = o.pd; row.approx = true;
      if(Object.keys(o.psec).length) row.psec = o.psec;
    }
    cells.push(row);
  });

  /* ---- the declarations, one row per facility per instrument ---- */
  var forms = rowsOf('FORMS').filter(function(r){
    return String(r.form_id || '') && String(r.status || '') !== 'ARCHIVED';
  }).map(function(r){
    var kind = '';
    var head = String(r.layout || '');
    if(head.indexOf('"kind":"ahd"') >= 0) kind = 'ahd';
    else if(head.indexOf('"kind":"tm"') >= 0) kind = 'tm';
    else if(head.indexOf('"kind":"dqa"') >= 0) kind = 'dqa';
    else if(head.indexOf('"kind":"fm"') >= 0 || /milestone/i.test(String(r.title||''))) kind = 'fm';
    return {id:String(r.form_id), title:String(r.title || ''), kind:kind,
            status:String(r.status || '')};
  });
  var formIdx = {};
  forms.forEach(function(f){ formIdx[f.id] = f; });
  /* STATE ONLY, and the date. Not one answer, not one evidence note, not one
     corrective action — those live behind the supervisors' token and stay there.
     dashAhd() publishes the AHD readiness SCORES under its own rules; this is the
     progress board, and it covers every instrument including the ones added next
     year without a line of code here changing. */
  var pages = rowsOf('FORM_ENTRIES').map(function(r){
    var f = formIdx[String(r.form_id || '')]; if(!f) return null;
    var sid = String(r.site_id || ''); if(!siteIdx[sid]) return null;
    return {f:f.id, k:f.kind, s:sid,
            st:String(r.status || 'DRAFT').toUpperCase(),
            at:tms(r.approved_at) || tms(r.filled_at) || 0};
  }).filter(function(x){ return x; });

  return {
    sites: sites.map(function(s){
      return {id:s.id,
              /* a facility known only from a cycle plan has no name anywhere in the
                 workbook. It is published with its id so the count is right, and
                 `named:false` so the page can say what is missing and how to fix it
                 rather than printing an id as though it were a facility. */
              name: s.named ? label(s.district, s.facility) : s.id,
              named: s.named !== false,
              district:s.district, region:s.region || REGION_DEFAULT, area:s.area || ''};
    }),
    regions: (function(){
      var r = {}; sites.forEach(function(s){ r[s.region || REGION_DEFAULT] = 1; });
      return Object.keys(r).sort();
    })(),
    cycles: cycles.map(function(c){
      var t = byTime[c.id] || {fy:0, q:0};
      return {id:c.id, name:c.name, status:c.status, fy:t.fy, q:t.q};
    }).sort(function(a, b){
      return (a.fy - b.fy) || (a.q - b.q) || String(a.name).localeCompare(String(b.name));
    }),
    plans: plans,
    cells: cells,
    recs: recs,
    questions: rowsOf('QUESTIONS').map(function(r){
      return {id:String(r.question_code || ''), sec:String(r.section || ''), q:String(r.question_fr || '')};
    }).filter(function(x){ return x.id; }),
    forms: forms,
    pages: pages
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE AHD SECTION OF THE PUBLIC DASHBOARD                        (v4.11.0)

   The same door, the same rules. Still an ALLOW-LIST: every field below is
   named by hand, and nothing is copied out of an entry wholesale.

   WHAT IS DELIBERATELY NOT HERE, and must never be added:
     · the assessment team, or any assessor's name or function
     · any evidence note, comment, corrective action, or who is responsible
       for one — the whole Action_Plan text, in other words
     · the DAMA facility code, TX_CURR, the site tier, the facility level
     · which service entry points a site does or does not have
     · anything at all from a site that has not been VERIFIED

   ONLY VERIFIED ASSESSMENTS ARE PUBLISHED. A submitted one is a site that
   has sent its answers in; it has not been checked, and it can still be sent
   back and corrected. A figure the coordination team has not stood behind
   does not belong on a page the whole country can open.

   THE NAME SWITCH is the mentorship's — the same `dash_names` setting, the
   same codes, applied here through the `label` the caller passes in. One
   handle covers both sections.

   THE SCORE IS THE APP'S, WHICH IS CDC'S: Yes ÷ (Yes + Partial + No), N/A
   excluded, PARTIAL COUNTS AS ZERO, one unresolved P1 gap makes a site
   Critical whatever the percentage, and a site with blanks is Incomplete
   rather than a number. Regional figures are POOLED — Σ ready ÷ Σ applicable
   over the published sites — never an average of percentages, for the same
   reason the mentorship pools: a four-bed health centre and a district
   hospital must not carry the same weight.
   ═══════════════════════════════════════════════════════════════════════════ */
function dashAhd(label){
  /* the instrument itself, joined back out of its cells */
  var frow = rowsOf('FORMS').filter(function(r){
    return String(r.status || '') !== 'ARCHIVED'
        && String(r.layout || '').indexOf('"kind":"ahd"') >= 0;
  })[0];
  if(!frow) return {present:false};
  var L;
  try{
    L = JSON.parse(String(frow.layout || '') + String(frow.layout2 || '')
                 + String(frow.layout3 || '') + String(frow.layout4 || ''));
  }catch(e){ return {present:false}; }
  if(!L || !L.sections || L.sections.length < 3) return {present:false};

  var P = L.sections[0], C = L.sections[1], T = L.sections[2];
  var fid = String(frow.form_id || '');

  /* ── SUBMITTED WORK COUNTS HERE TOO.                               (v5.6.5)
     This published APPROVED assessments only. Not one AHD assessment in the region
     has been validated yet — eleven are submitted and nought approved — so the whole
     readiness tab was empty while the work sat in the workbook. It is the same fault
     the supervision half had in 5.3.0 and the same rule applies: work feeds this page
     the moment it is SUBMITTED, and how much of it has been checked is a figure
     beside it, not a condition for showing any of it. */
  var entries = rowsOf('FORM_ENTRIES').filter(function(r){
    if(String(r.form_id || '') !== fid) return false;
    var st = String(r.status || '').toUpperCase();
    return st === 'APPROVED' || st === 'SUBMITTED' || st === 'SIGNED';
  });
  var nValidated = 0;
  entries.forEach(function(r){
    var st = String(r.status || '').toUpperCase();
    if(st === 'APPROVED' || st === 'SIGNED') nValidated++;
  });
  /* ---- AND THE SAME EMPTY TAB TOOK THE WHOLE AHD SECTION WITH IT ----------------
     `active` was built from the SITES tab and then used to DROP any assessment whose
     facility was not in it. With that tab empty, every assessment in the region was
     discarded and the readiness section published nothing at all — which is why the
     live page had no AHD tab. An empty register is not a statement that no facility
     is active; it is a register nobody filled in, and a filter built from it must
     not be applied. `closed` lists only the facilities the workbook has actually
     marked inactive, so the filter can only ever remove something it knows about. */
  var closed = {}, known = 0;
  rowsOf('SITES').forEach(function(r){
    var id = String(r.site_id || ''); if(!id) return;
    known++;
    if(String(r.status || 'ACTIVE').toUpperCase() === 'INACTIVE') closed[id] = 1;
  });
  var active = {};                       /* kept for the count published below */
  rowsOf('SITES').forEach(function(r){
    if(String(r.status || 'ACTIVE').toUpperCase() !== 'INACTIVE')
      active[String(r.site_id || '')] = 1;
  });

  /* ---------- one site's score, exactly as ahdScore() in the app ---------- */
  var scored = [];
  entries.forEach(function(r){
    if(closed[String(r.site_id || '')]) return;      /* only what is KNOWN to be closed */
    var data;
    try{ data = JSON.parse(String(r.data || 'null')); }catch(e){ return; }
    if(!data) return;
    var resp = data.resp || {};
    var s = {ready:0, applicable:0, na:0, missing:0, p1:0, gaps:0, total:0, dom:{}};
    for(var i = 0; i < C.items.length; i++){
      var it = C.items[i];
      if(it.parent) continue;                 /* a summary is scored from its lines */
      s.total++;
      var d = s.dom[it.d] || (s.dom[it.d] = {ready:0, applicable:0, gaps:0, p1:0});
      var v = String(((resp[it.k] || {}).v) || '');
      if(v === 'Yes'){ s.ready++; s.applicable++; d.ready++; d.applicable++; }
      else if(v === 'Partial' || v === 'No'){
        s.applicable++; d.applicable++; s.gaps++; d.gaps++;
        if(it.p === 'P1'){ s.p1++; d.p1++; }
      }
      else if(v === 'N/A'){ s.na++; }
      else { s.missing++; }
    }
    scored.push({row:r, data:data, s:s});
  });

  var pct = function(n, d){ return (d > 0) ? Math.round((n / d) * 1000) / 10 : null; };
  /* The band code is the APP'S OWN colour word — grey, red, amber, yellow,
     green — not a second vocabulary invented here. The public page and the
     coordinator's screen must not be able to disagree about what a site is,
     and a test compares the two on every run. */
  var bandOf = function(s){
    if(s.missing > 0) return {code:'grey', label:'Incomplete'};
    if(s.p1 > 0 && (L.scoring || {}).p1Override !== false)
      return {code:'red', label:'Critical readiness gap'};
    var bands = ((L.scoring || {}).bands) || [];
    var p = pct(s.ready, s.applicable); if(p === null) p = 0;
    for(var i = 0; i < bands.length; i++)
      if(p >= bands[i].min) return {code:String(bands[i].c), label:String(bands[i].label)};
    return {code:'red', label:'Critical readiness gap'};
  };

  /* ---------- the facility table: a score, a band, and two counts ---------- */
  var facilities = scored.map(function(x){
    var b = bandOf(x.s);
    /* ---- THE UNDIVIDED NUMBERS, FOR THE SAME REASON AS THE ATLAS -----------------
       `pct` alone cannot be re-pooled: asking "how ready is Bafoussam" from four
       facility percentages means averaging percentages, which gives a facility with
       nine applicable checks the same voice as one with ninety. ready/applicable
       travel so the page can pool any slice and get the figure the assessment
       actually produced. They are the same information as the percentage, undivided
       — nothing new is disclosed by publishing the two halves of a fraction whose
       answer is already published. */
    var domPairs = {};
    Object.keys(x.s.dom).forEach(function(k){
      domPairs[k] = [x.s.dom[k].ready, x.s.dom[k].applicable];
    });
    return {
      id:       String(x.row.site_id || ''),
      name:     label(String(x.row.district || ''), String(x.row.facility || '')),
      district: String(x.row.district || ''),
      pct:      pct(x.s.ready, x.s.applicable),
      ready:    x.s.ready,
      applicable: x.s.applicable,
      dom:      domPairs,
      band:     b.code,
      bandLabel:b.label,
      gaps:     x.s.gaps,
      p1:       x.s.p1,
      missing:  x.s.missing,
      date:     fmtDate(x.row.approved_at || x.row.filled_at)
      /* and nothing else. No assessor, no evidence, no action, no TX_CURR. */
    };
  }).sort(function(a, b){ return (b.pct || 0) - (a.pct || 0); });

  /* ---------- pooled, over every published site ---------- */
  var R = {ready:0, applicable:0, na:0, missing:0, gaps:0, p1:0, total:0};
  var domN = {}, domD = {}, domG = {}, domP = {};
  scored.forEach(function(x){
    R.ready += x.s.ready; R.applicable += x.s.applicable; R.na += x.s.na;
    R.missing += x.s.missing; R.gaps += x.s.gaps; R.p1 += x.s.p1; R.total += x.s.total;
    Object.keys(x.s.dom).forEach(function(k){
      var d = x.s.dom[k];
      domN[k] = (domN[k] || 0) + d.ready;      domD[k] = (domD[k] || 0) + d.applicable;
      domG[k] = (domG[k] || 0) + d.gaps;       domP[k] = (domP[k] || 0) + d.p1;
    });
  });

  var domains = C.domains.map(function(dm){
    var k = String(dm.n);
    return {n:k, name:String(dm.name || ''), pct:pct(domN[k], domD[k]),
            gaps:domG[k] || 0, p1:domP[k] || 0};
  });

  /* ---------- the five minimum high-priority checks ---------- */
  var allFive = 0;
  var checks = P.checks.map(function(c){
    return {label:String(c.label || ''), yes:0, no:0, blank:0};
  });
  scored.forEach(function(x){
    var ch = ((x.data.profile || {}).checks) || {}, five = 0;
    P.checks.forEach(function(c, i){
      var v = String(((ch[c.k] || {}).v) || '');
      if(v === 'Yes'){ checks[i].yes++; five++; }
      else if(v === 'No') checks[i].no++;
      else checks[i].blank++;
      /* the comment beside it is evidence text and never leaves the workbook */
    });
    if(five === P.checks.length) allFive++;
  });

  /* ---------- training, summarised over the region ----------
     One cadre on one topic at one site is one slot. Trained is Yes; Partial,
     No and blank are all "not yet", which is the same rule the app's own
     readiness table uses, so the two agree. */
  var topics = T.topics.map(function(tp){
    return {label:String(tp.label || ''), trained:0, slots:0, pct:null};
  });
  var cadreRoll = T.cadres.map(function(cd){
    return {label:String(cd.label || ''), trained:0, slots:0, pct:null};
  });
  scored.forEach(function(x){
    var tr = x.data.train || {};
    T.cadres.forEach(function(cd, ci){
      T.topics.forEach(function(tp, ti){
        var v = String(((tr[cd.k] || {})[tp.k]) || '');
        topics[ti].slots++; cadreRoll[ci].slots++;
        if(v === 'Yes'){ topics[ti].trained++; cadreRoll[ci].trained++; }
      });
    });
  });
  topics.forEach(function(o){ o.pct = pct(o.trained, o.slots); });
  cadreRoll.forEach(function(o){ o.pct = pct(o.trained, o.slots); });

  return {
    present:   true,
    title:     String(frow.title || L.title || 'AHD Site Readiness Assessment'),
    status:    String(frow.status || ''),
    assessed:  facilities.length,
    /* how many of those have actually been checked — stated, never used as a filter */
    validated: nValidated,
    awaiting:  Math.max(0, entries.length - nValidated),
    sites:     Object.keys(active).length,
    pct:       pct(R.ready, R.applicable),
    ready:     R.ready,
    applicable:R.applicable,
    na:        R.na,
    missing:   R.missing,
    gaps:      R.gaps,
    p1:        R.p1,
    units:     R.total,
    allFive:   allFive,
    domains:   domains,
    checks:    checks,
    facilities:facilities,
    training:  {byTopic:topics, byCadre:cadreRoll,
                trained: topics.reduce(function(a, o){ return a + o.trained; }, 0),
                slots:   topics.reduce(function(a, o){ return a + o.slots; }, 0)}
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   DECLARATIONS — the two writes                                   (v4.6.0)

   publishForm()   the console defines or retires a form
   saveFormEntry() a coordinator saves one site's answers

   Neither touches a supervision sheet. Both are upserts keyed on an id the
   app generates, so a phone that sends the same thing twice — a flaky
   connection, a retried outbox — writes the same row twice rather than two
   rows, which is the only behaviour that survives the field.
   ═══════════════════════════════════════════════════════════════════════════ */

function publishForm(p){
  var id = String((p && p.id) || '').trim();
  if(!id) return {ok:false, error:'no form id'};
  var layout = p.layout;
  /* A layout that will not stringify is a layout the phones cannot render;
     refuse it here rather than write a row that breaks every client. */
  var blob;
  try{ blob = JSON.stringify(layout || null); }
  catch(e){ return {ok:false, error:'layout is not serialisable'}; }
  /* split across the layout cells rather than refuse: 4 x 45,000 is room for
     any instrument we are likely to be sent */
  var CH = 45000, parts = [];
  for(var o = 0; o < (blob ? blob.length : 0); o += CH) parts.push(blob.substr(o, CH));
  if(parts.length > 4)
    return {ok:false, error:'layout too large even split across four cells ('
                            + blob.length + ')'};

  upsert('FORMS', 'form_id', id, {
    form_id:   id,
    title:     String(p.title || ''),
    subtitle:  String(p.subtitle || ''),
    status:    String(p.status || 'DRAFT').toUpperCase(),
    scope:     String(p.scope || 'SITE').toUpperCase(),
    fillers:   String(p.fillers || 'SUPER').toUpperCase(),
    opens:     p.opens || '',
    closes:    p.closes || '',
    version:   Number(p.version) || 1,
    updated_by:String(p.by || ''),
    updated_at:new Date(),
    layout:    parts[0] || '',
    layout2:   parts[1] || '',
    layout3:   parts[2] || '',
    layout4:   parts[3] || ''
  });
  return {ok:true, id:id, parts:parts.length, chars:(blob||'').length};
}

function saveFormEntry(p){
  var id = String((p && p.id) || '').trim();
  var fid = String((p && p.formId) || '').trim();
  if(!id || !fid) return {ok:false, error:'no entry id or form id'};

  /* A closed or archived form accepts nothing more. The deadline is the
     point of the exercise, and a late edit after the document has gone to
     CDC would make the submission and the workbook disagree. */
  var form = rowsOf('FORMS').filter(function(r){ return String(r.form_id) === fid; })[0];
  if(!form) return {ok:false, error:'unknown form'};
  var st = String(form.status || '').toUpperCase();
  if(st === 'CLOSED' || st === 'ARCHIVED')
    return {ok:false, error:'form is ' + st.toLowerCase()};

  /* v6: several people may fill one page. A phone that sends what the page looked
     like when it last synced (base) has only ITS changes applied: answers it did not
     touch keep what others saved meanwhile. Both changed one answer: the newest save
     stands and the page keeps both names in data._cf. A phone without base (older
     app) replaces the page, as before. */
  var prevRow = rowsOf('FORM_ENTRIES').filter(function(r){ return String(r.entry_id) === id; })[0];
  if(p.base && typeof p.base === 'object' && prevRow && String(prevRow.data || '')){
    var stored; try{ stored = JSON.parse(String(prevRow.data)); }catch(e){ stored = null; }
    if(stored) p.data = merge3(p.base, stored, p.data || {}, String(p.by || ''), String(prevRow.filled_by || ''));
  }

  var blob;
  try{ blob = JSON.stringify(p.data || {}); }
  catch(e){ return {ok:false, error:'answers are not serialisable'}; }
  if(blob.length > 45000)
    return {ok:false, error:'answers too large for one cell (' + blob.length + ')'};

  /* The register may have no row for this facility — see dashRegister(). The app
     knows where it is, so what it sent is used rather than writing blanks that the
     dashboard would then have to work around. */
  var site = rowsOf('SITES').filter(function(r){
    return String(r.site_id) === String(p.siteId || ''); })[0] || {};
  if(!site.district && p.district) site = {district:p.district, area:p.area || '',
                                           facility:p.facility || ''};

  /* What the answers currently are, as one short string. A signature records
     the hash it was given against; when this changes, that signature is no
     longer a signature of this document and is voided below. */
  var hash = contentHash(blob);
  var prev = rowsOf('FORM_ENTRIES').filter(function(r){
    return String(r.entry_id) === id; })[0];
  var changed = prev && String(prev.content_hash || '') && String(prev.content_hash) !== hash;

  var status = String(p.status || 'DRAFT').toUpperCase();
  if(changed){
    /* An edit after certification sends the entry back for approval. A
       signature that can survive a change to the thing it signed certifies
       nothing, and CDC would be right to say so. */
    voidSignatures(fid, String(p.siteId || ''), 'entry edited after signing');
    if(status === 'APPROVED' || status === 'SIGNED') status = 'SUBMITTED';
  }

  upsert('FORM_ENTRIES', 'entry_id', id, {
    entry_id:  id,
    form_id:   fid,
    site_id:   String(p.siteId || ''),
    /* denormalised from SITES so the sheet reads without a lookup, and so a
       site renamed later keeps the name it had when it was declared */
    district:  String(site.district || p.district || ''),
    area:      String(site.area || p.area || ''),
    facility:  String(site.facility || p.facility || ''),
    status:    status,
    filled_by: String(p.by || ''),
    filled_uid:String(p.uid || ''),
    filled_at: p.at ? new Date(Number(p.at)) : new Date(),
    updated_at:new Date(),
    data:      blob,
    /* why a page was sent back, so the workbook shows the whole round trip */
    sent_back_by:  p.sentBack ? String(p.sentBack.by  || '') : (prev ? prev.sent_back_by  : ''),
    sent_back_at:  p.sentBack ? new Date(Number(p.sentBack.at) || Date.now())
                              : (prev ? prev.sent_back_at : ''),
    sent_back_why: p.sentBack ? String(p.sentBack.why || '') : (prev ? prev.sent_back_why : ''),
    content_hash: hash,
    /* an edit undoes the approval along with the signature */
    approved_by:  changed ? '' : (prev ? prev.approved_by  : ''),
    approved_uid: changed ? '' : (prev ? prev.approved_uid : ''),
    approved_at:  changed ? '' : (prev ? prev.approved_at  : '')
  });
  return {ok:true, id:id, hash:hash, status:status, voided:!!changed};
}

/* ═══════════════════════════════════════════════════════════════════════════
   DECLARATIONS — verification and certification                   (v4.6.0)

   A site's page travels DRAFT → SUBMITTED → APPROVED → SIGNED. Nothing may
   be signed before it is approved, and nothing stays signed through an edit.
   Who may sign is a cell in SETTINGS — fm_bo_uid and fm_pi_uid — so the day
   a Business Official changes, the workbook changes and the app does not.
   ═══════════════════════════════════════════════════════════════════════════ */

/* A small, stable digest. Not a security hash — it answers one question:
   are these the same answers I was shown when I signed? */
function contentHash(s){
  s = String(s || '');
  var h1 = 0x811c9dc5, h2 = 0x01000193;
  for(var i = 0; i < s.length; i++){
    var c = s.charCodeAt(i);
    h1 = (h1 ^ c) * 16777619 >>> 0;
    h2 = (h2 + c * (i + 7)) >>> 0;
  }
  return ('00000000' + h1.toString(16)).slice(-8) +
         ('00000000' + h2.toString(16)).slice(-8) + '-' + s.length;
}

function voidSignatures(formId, siteId, why){
  var sh = sheet('FORM_SIGNATURES'), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2) return 0;
  var n = 0;
  var rows = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  for(var i = 0; i < rows.length; i++){
    if(String(rows[i][map['form_id']]) !== String(formId)) continue;
    if(String(rows[i][map['site_id']]) !== String(siteId)) continue;
    if(String(rows[i][map['status']]) === 'VOID') continue;
    sh.getRange(i + 2, map['status'] + 1).setValues([['VOID']]);
    /* The drawn signature is removed with it. A voided signature must not be
       sitting in the workbook waiting to be pasted onto something else. */
    sh.getRange(i + 2, map['ink'] + 1).setValues([['']]);
    n++;
  }
  if(n) saveAudit({id:'FMV-' + formId + '-' + siteId + '-' + Date.now(), ts:Date.now(),
                   user:'', uid:'', action:'formSignVoid',
                   entity:formId + '/' + siteId, detail:why || ''});
  return n;
}

function approveFormEntry(p, caller){
  var id = String((p && p.id) || '').trim();
  if(!id) return {ok:false, error:'no entry id'};
  var row = rowsOf('FORM_ENTRIES').filter(function(r){
    return String(r.entry_id) === id; })[0];
  if(!row) return {ok:false, error:'unknown entry'};

  var st = String(row.status || '').toUpperCase();
  if(st === 'DRAFT') return {ok:false, error:'entry is still a draft'};

  var on = p.approved === false ? false : true;
  /* v6.4.0: approving (or withdrawing an approval) belongs to an identified admin or
     super user holding the page's facility or district in scope — the same rule the
     app applies when it shows the button. Refusals go to the Journal. */
  var who = String(caller || '').trim(), acct = who ? userRow(who) : null;
  var role = String((acct || {})['role'] || '').toUpperCase();
  var why = !acct ? 'caller not identified'
    : (role !== 'ADMIN' && role !== 'SUPER') ? 'this account does not approve pages'
    : !recIn_(scopeFor(who), {entry_id:row.entry_id, site_id:row.site_id}) ? 'this page is outside your scope'
    : (on && who === String(row.filled_uid || '')) ? 'a page is approved by somebody other than the person who filled it'
    : '';
  if(why){
    saveAudit({id:'RA-' + new Date().getTime(), ts:new Date().getTime(), user:String((acct || {})['name'] || ''), uid:who,
      action:'REFUSED', entity:'formApprove', detail:id + ': ' + why});
    return {ok:false, refused:true, error:why};
  }
  patch('FORM_ENTRIES', 'entry_id', id, {
    status:       on ? 'APPROVED' : 'SUBMITTED',
    approved_by:  on ? String(acct['name'] || p.by || '') : '',
    approved_uid: on ? who : '',
    approved_at:  on ? new Date() : '',
    updated_at:   new Date()
  });
  /* Withdrawing an approval withdraws any signature that rested on it. */
  if(!on) voidSignatures(String(row.form_id || ''), String(row.site_id || ''),
                         'approval withdrawn');
  return {ok:true, id:id, status: on ? 'APPROVED' : 'SUBMITTED'};
}

/* signForm — one signature, or every approved site at once.

   payload: {formId, role:'BO'|'PI', uid, name, title, ink, siteIds:[...]}
   siteIds omitted or 'ALL' means every APPROVED site of that form: the mass
   signature. The result says exactly which sites were signed and which were
   refused, because a silent partial success is how a submission goes to CDC
   with a page missing. */
/* Delete one site's page — for a trial run, or a page entered against the
   wrong facility. It removes the row from the workbook; the phones learn of it
   on the next pull through `formGone`, so a page deleted here does not sit on
   somebody's phone for ever, counting in nothing on the server and in
   everything on the device. Only the console may do it. */
/* A phone's report of what it still holds. Never field data: the kind of each item,
   its facility and the server's last answer. One row per account and device. */
function saveSyncReport(p){
  if(!p || !p.uid || !p.device) return {ok:false, error:'no account or device'};
  /* typed on the way in: a report is read on the console, so nothing in it is markup */
  var items = JSON.stringify((Array.isArray(p.items) ? p.items : []).slice(0, 15).map(function(it){
    it = it || {};
    return {k:String(it.k || '').slice(0, 30), what:String(it.what || '').slice(0, 120),
            ts:Number(it.ts) || 0, tries:Math.max(0, parseInt(it.tries, 10) || 0),
            err:String(it.err || '').slice(0, 160), parked:!!it.parked};
  }));
  upsert('SYNC_STATUS', 'key', String(p.uid) + '|' + String(p.device), {
    key:String(p.uid) + '|' + String(p.device), uid:String(p.uid), name:String(p.name || ''),
    role:String(p.role || ''), districts:String(p.districts || ''), app_version:String(p.ver || ''),
    device:String(p.device), ua:String(p.ua || '').slice(0, 90),
    pending:Number(p.pending) || 0, parked:Number(p.parked) || 0, items:items.slice(0, 45000),
    last_sync:p.lastSync ? new Date(Number(p.lastSync)) : '', reported_at:new Date()});
  return {ok:true};
}

/* Remove an instrument from EVERY phone and from the workbook — for a trial run.
   Run from this editor: deleteFormEverywhere('DTAA-2026'). Each page gets a
   tombstone (FORM_GONE) so phones drop their copy, and the instrument row goes,
   so it leaves every phone's list on the next pull. Irreversible. */
function deleteFormEverywhere(formId){
  formId = String(formId || '').trim();
  if(!formId) throw new Error('give the form id, e.g. deleteFormEverywhere(\'DTAA-2026\')');
  var sh = sheet('FORM_ENTRIES'), map = headerMap(sh), last = sh.getLastRow(), gone = 0;
  if(last >= 2){
    var rows = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
    for(var i = rows.length - 1; i >= 0; i--){
      if(String(rows[i][map['form_id']]) !== formId) continue;
      var eid = String(rows[i][map['entry_id']]), sid = String(rows[i][map['site_id']]);
      sh.deleteRow(i + 2);
      upsert('FORM_GONE', 'entry_id', eid, {entry_id:eid, form_id:formId, site_id:sid,
             deleted_by:'editor', deleted_at:new Date()});
      voidSignatures(formId, sid, 'instrument deleted');
      gone++;
    }
  }
  var fs = sheet('FORMS'), fmap = headerMap(fs), fl = fs.getLastRow(), forms = 0;
  if(fl >= 2){
    var fr = fs.getRange(2, 1, fl - 1, fs.getLastColumn()).getValues();
    for(var k = fr.length - 1; k >= 0; k--){
      if(String(fr[k][fmap['form_id']]) === formId){ fs.deleteRow(k + 2); forms++; }
    }
  }
  saveAudit({id:'FMX-' + formId + '-' + Date.now(), ts:Date.now(), user:'editor', uid:'',
             action:'formDeleteEverywhere', entity:formId, detail:gone + ' page(s)'});
  Logger.log(formId + ': ' + forms + ' instrument row(s), ' + gone + ' page(s) removed');
  return {ok:true, forms:forms, pages:gone};
}

function deleteFormEntry(p){
  var id = String((p && p.id) || '').trim();
  if(!id) return {ok:false, error:'no entry id'};
  var by = userRow(String((p && p.byId) || ''));
  if(!by || ['SUPER','ADMIN'].indexOf(String(by['role'] || '').toUpperCase()) < 0)
    return {ok:false, error:'only a super user or an administrator can delete a page'};

  var sh = sheet('FORM_ENTRIES'), map = headerMap(sh), last = sh.getLastRow();
  if(last < 2) return {ok:false, error:'unknown entry'};
  var rows = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  var gone = null;
  for(var i = rows.length - 1; i >= 0; i--){
    if(String(rows[i][map['entry_id']]) !== id) continue;
    gone = {formId:String(rows[i][map['form_id']]), siteId:String(rows[i][map['site_id']]),
            facility:String(rows[i][map['facility']])};
    sh.deleteRow(i + 2);
  }
  if(!gone) return {ok:false, error:'unknown entry'};

  voidSignatures(gone.formId, gone.siteId, 'page deleted');
  /* a tombstone, so every phone drops its copy too */
  upsert('FORM_GONE', 'entry_id', id,
         {entry_id:id, form_id:gone.formId, site_id:gone.siteId,
          deleted_by:String(by['name'] || ''), deleted_at:new Date()});
  saveAudit({id:'FMD-' + id + '-' + Date.now(), ts:Date.now(),
             user:String(by['name'] || ''), uid:String(by['user_id'] || ''),
             action:'formDelete', entity:gone.formId + '/' + gone.siteId,
             detail:gone.facility});
  return {ok:true, id:id, siteId:gone.siteId, facility:gone.facility};
}

function signForm(p){
  var fid  = String((p && p.formId) || '').trim();
  var role = String((p && p.role) || '').trim().toUpperCase();
  var uid  = String((p && p.uid) || '').trim();
  if(!fid)  return {ok:false, error:'no form id'};
  if(role !== 'BO' && role !== 'PI') return {ok:false, error:'role must be BO or PI'};

  var form = rowsOf('FORMS').filter(function(r){ return String(r.form_id) === fid; })[0];
  if(!form) return {ok:false, error:'unknown form'};
  if(String(form.status || '').toUpperCase() === 'ARCHIVED')
    return {ok:false, error:'form is archived'};

  /* Who may sign is the workbook's answer, not the app's. */
  var want = String(getSetting(role === 'BO' ? 'fm_bo_uid' : 'fm_pi_uid') || '').trim();
  if(!want) return {ok:false, error:'no ' + role + ' is designated in SETTINGS'};
  if(uid !== want) return {ok:false, error:'this account is not the designated ' + role};

  var ink = String((p && p.ink) || '');
  if(!ink) return {ok:false, error:'no signature was drawn'};
  if(ink.length > 45000) return {ok:false, error:'signature image too large'};

  var entries = rowsOf('FORM_ENTRIES').filter(function(r){
    return String(r.form_id) === fid; });

  var want_sites = (p.siteIds && p.siteIds !== 'ALL') ? [].concat(p.siteIds).map(String) : null;
  var signed = [], refused = [];

  entries.forEach(function(r){
    var sid = String(r.site_id || '');
    if(want_sites && want_sites.indexOf(sid) < 0) return;
    if(String(r.status || '').toUpperCase() !== 'APPROVED' &&
       String(r.status || '').toUpperCase() !== 'SIGNED'){
      if(want_sites) refused.push({siteId:sid, why:'not approved'});
      return;                                   /* mass sign skips the rest silently */
    }
    writeSignature(fid, role, sid, p, String(r.content_hash || ''));
    signed.push(sid);
    /* SIGNED only once both have signed; one signature is not a certification. */
    if(hasBoth(fid, sid))
      patch('FORM_ENTRIES', 'entry_id', String(r.entry_id),
            {status:'SIGNED', updated_at:new Date()});
  });

  if(!signed.length) return {ok:false, error:'nothing approved to sign', refused:refused};

  /* The submission-level row is what the single certification page prints. */
  writeSignature(fid, role, '', p, '');
  saveAudit({id:'FMS-' + fid + '-' + role + '-' + Date.now(), ts:Date.now(),
             user:String(p.by || ''), uid:uid, action:'formSign', entity:fid,
             detail:role + ' signed ' + signed.length + ' site(s)'});
  return {ok:true, role:role, signed:signed, count:signed.length, refused:refused};
}

function writeSignature(fid, role, siteId, p, hash){
  var id = fid + '|' + role + '|' + (siteId || 'SUBMISSION');
  upsert('FORM_SIGNATURES', 'sig_id', id, {
    sig_id:       id,
    form_id:      fid,
    role:         role,
    site_id:      siteId,
    signer_name:  String(p.name  || ''),
    signer_title: String(p.title || ''),
    signer_uid:   String(p.uid   || ''),
    signed_at:    new Date(),
    covers_hash:  String(hash || ''),
    status:       'VALID',
    ink:          String(p.ink || '')
  });
}

function hasBoth(fid, siteId){
  var rows = rowsOf('FORM_SIGNATURES').filter(function(r){
    return String(r.form_id) === fid && String(r.site_id || '') === String(siteId)
        && String(r.status || 'VALID') !== 'VOID'; });
  var roles = {};
  rows.forEach(function(r){ roles[String(r.role)] = true; });
  return !!(roles.BO && roles.PI);
}


/* ═══════════════════════════════════════════════════════════════════════════
   THE FOUNDATIONAL MILESTONE, READY TO PUBLISH                    (v4.6.0)

   Run publishFM_FY27() ONCE from this editor and the request appears on every
   phone at its next connection. Nothing else has to be typed anywhere.

   The layout below was generated from the Word document itself — every label,
   all 28 checklist items, the staffing rows and the certification text are the
   document's own words, down to the underscores on the signature lines. It is
   a string on purpose: the app renders whatever the layout describes, so the
   next request is another row in FORMS and not another version of the app.

   Afterwards, from this same editor:
     setFMOfficers('A001','A002')  who may sign as Business Official and as
                                   Principal Investigator (their ATHECS ids)
     setFMPrinters('A001')         who assembles the submission and therefore
                                   needs the drawn signatures in order to print
     closeFM_FY27()                the deadline passes: no more entries
     archiveFM_FY27()              it leaves every phone; the answers are kept
   ═══════════════════════════════════════════════════════════════════════════ */
var FM_FY27_LAYOUT =
  "{\"id\":\"FM-FY27\",\"title\":\"Foundational Milestone FY27\",\"runningHeader\":\"FY27 Fo" +
  "undational Milestone Documentation for CDC-Cameroon Cooperative Agreements\",\"s" +
  "ectionHeading\":\"Section 3. Site-Level Foundational Milestone Documentation [Co" +
  "mplete for each supported site]\",\"pageBreakAfterItem\":17,\"sections\":[{\"type\":\"" +
  "header\",\"fields\":[{\"k\":\"region\",\"label\":\"Region\",\"from\":\"site.region\",\"readonl" +
  "y\":true},{\"k\":\"district\",\"label\":\"District\",\"from\":\"site.district\",\"readonly\":" +
  "true},{\"k\":\"site\",\"label\":\"Site Name\",\"from\":\"site.facility\",\"readonly\":true}," +
  "{\"k\":\"txcurr\",\"label\":\"TX_CURR as of FY26Q3 (June 30, 2026)\",\"type\":\"number\"}]" +
  "},{\"type\":\"checklist\",\"columns\":[\"Item\",\"Available Now or Will be Available by" +
  " Nov 30, 2026\",\"Comments\"],\"items\":[{\"k\":\"i01\",\"label\":\"At least one functiona" +
  "l computer that can connect to the internet\"},{\"k\":\"i02\",\"label\":\"At least one" +
  " functional phone for ScanForm data reporting\"},{\"k\":\"i03\",\"label\":\"SOP: Algor" +
  "ithm for viral load monitoring\"},{\"k\":\"i04\",\"label\":\"SOP: 3-test algorithm\"},{" +
  "\"k\":\"i05\",\"label\":\"SOP: Index Case Testing\"},{\"k\":\"i06\",\"label\":\"SOP:  5 C’s\"}" +
  ",{\"k\":\"i07\",\"label\":\"SOP: Early Infant Diagnosis\"},{\"k\":\"i08\",\"label\":\"SOP: Sc" +
  "reening for Known Positives\"},{\"k\":\"i09\",\"label\":\"SOP: Return to Care\"},{\"k\":\"" +
  "i10\",\"label\":\"SOP: Advanced HIV Disease\"},{\"k\":\"i11\",\"label\":\"SOP: pALD\"},{\"k\"" +
  ":\"i12\",\"label\":\"SOP: TPT\"},{\"k\":\"i13\",\"label\":\"ICT register\"},{\"k\":\"i14\",\"labe" +
  "l\":\"QA register\"},{\"k\":\"i15\",\"label\":\"ART registers\"},{\"k\":\"i16\",\"label\":\"Disp" +
  "ensation register\"},{\"k\":\"i17\",\"label\":\"TPT register\"},{\"k\":\"i18\",\"label\":\"TB " +
  "Presumptive/Suspect case register\"},{\"k\":\"i19\",\"label\":\"VL register\"},{\"k\":\"i2" +
  "0\",\"label\":\"HVL register\"},{\"k\":\"i21\",\"label\":\"ANC register\"},{\"k\":\"i22\",\"labe" +
  "l\":\"Labor and Delivery register\"},{\"k\":\"i23\",\"label\":\"Patients’ folders-Adult\"" +
  "},{\"k\":\"i24\",\"label\":\"Patients’ folders exposed and infected infant\"},{\"k\":\"i2" +
  "5\",\"label\":\"Daily appointment registers for PLHIV on ART\"},{\"k\":\"i26\",\"label\":" +
  "\"Absent and LTFU tracking tools\"},{\"k\":\"i27\",\"label\":\"AHD register\"},{\"k\":\"i28" +
  "\",\"label\":\"PCR Register\"}]},{\"type\":\"table\",\"title\":\"Site-Level Staffing Summa" +
  "ry\",\"rowHeader\":\"Position/Role Type\",\"columns\":[{\"k\":\"sup\",\"label\":\"# Supporte" +
  "d\",\"type\":\"number\"},{\"k\":\"fil\",\"label\":\"# Filled\",\"type\":\"number\"},{\"k\":\"vac\"," +
  "\"label\":\"# Vacant\",\"type\":\"number\"},{\"k\":\"dte\",\"label\":\"Expected Fill Date For" +
  " Vacant Position(s)\",\"type\":\"text\"},{\"k\":\"nte\",\"label\":\"Notes\",\"type\":\"text\"}]" +
  ",\"rows\":[{\"k\":\"r1\",\"label\":\"APS/Psychosocial/Testers\",\"describe\":false},{\"k\":\"" +
  "r2\",\"label\":\"Data Clerks\",\"describe\":false},{\"k\":\"r3\",\"label\":\"Clinical or Lab" +
  " Mentor\",\"describe\":false},{\"k\":\"r4\",\"label\":\"Cluster Lead/District Mentor\",\"d" +
  "escribe\":false},{\"k\":\"r5\",\"label\":\"Lab/Supply Chain/Sample Transport\",\"describ" +
  "e\":false},{\"k\":\"r6\",\"label\":\"Nurse\",\"describe\":false},{\"k\":\"r7\",\"label\":\"Senio" +
  "r Clinical Officer\",\"describe\":false},{\"k\":\"r8\",\"label\":\"Other (Describe)\",\"de" +
  "scribe\":true}],\"addRows\":true,\"note\":\"Instruction: Include all positions suppo" +
  "rted in whole or in part by the award; for vacant positions, provide the antic" +
  "ipated fill date and current recruitment status. Add additional rows as needed" +
  ".\"},{\"type\":\"certify\",\"title\":\"Section 4: Foundational Milestone Certification" +
  "\",\"text\":\"By signing, I am confirming the accuracy of the information reported" +
  " in the Foundational Milestone document above and that my organization is prep" +
  "ared to conduct activities in alignment with my approved workplan and EPMP, co" +
  "nsistent with the terms and conditions of the award.\",\"lines\":[\"Name: ________" +
  "____________________________________________\",\"Title: ________________________" +
  "_____________________________\",\"Signature: ___________________________________" +
  "______________\",\"Date:\"],\"signers\":[{\"k\":\"bo\",\"label\":\"Business Official:\"},{\"" +
  "k\":\"pi\",\"label\":\"Principal Investigator:\"}]}]}";

function publishFM_FY27(){
  var r = publishForm({
    id:'FM-FY27',
    title:'Foundational Milestone FY27',
    subtitle:'Section 3 \u2014 one page per supported site',
    status:'OPEN',
    scope:'SITE',
    /* Addressed to the COORDINATORS, who hold supervisor accounts. A coordinator
       who also holds a facility account carries the supervisor hat too, so the
       request reaches them in either space. The console sees every request
       regardless, because it verifies, certifies and prints them. */
    fillers:'SUPERVISOR',
    closes:'2026-11-05',      /* the date the document itself gives */
    version:1,
    by:'console',
    layout:JSON.parse(FM_FY27_LAYOUT)
  });
  Logger.log(JSON.stringify(r));
  return r;
}
/* ---------------------------------------------------------------------------
   EDIT THESE THREE LINES, then run setFMPeople() once.

   They are ATHECS account ids — the id shown beside the name in the Console,
   such as A001. Nothing here is a name and nothing here is a PIN.
   --------------------------------------------------------------------------- */
/* The app no longer collects signatures: the certification page is printed with
   its lines blank, for ink. These settings are kept because the server still
   accepts a signature and the workbook still has FORM_SIGNATURES, so nothing
   already recorded is lost — but no screen offers signing, and leaving them
   empty is now the normal state. */
var FM_BO_UID      = '';
var FM_PI_UID      = '';
var FM_PRINT_UIDS  = '';

/* These are ACCOUNT IDS, not claim codes. A claim code is six digits, used once
   on a phone to activate an account; it never appears in this file. An id is
   what the Console shows beside the name: a slot (A001, U005) or an enrolled
   account (U-mg7x2k-14).

   The Business Official and the Principal Investigator must hold their own
   accounts: the signature is drawn on the holder's phone, so an officer's
   signature given from somebody else's account certifies nothing. Assign them
   two free super-user slots from Console ▸ Administration — each assignment
   prints a six-digit code to give that person once. */

function setFMPeople(){
  setFMOfficers(FM_BO_UID, FM_PI_UID);
  setFMPrinters(FM_PRINT_UIDS);
  Logger.log('BO=' + FM_BO_UID + '  PI=' + FM_PI_UID + '  printers=' + FM_PRINT_UIDS);
  return {ok:true, bo:FM_BO_UID, pi:FM_PI_UID, printers:FM_PRINT_UIDS};
}

/* Who may fill which facility is NOT decided here. It is the facilities already
   granted to the account — the same site access the person requested and a super
   user approved, the one the supervisions already run on. There is nothing to
   assign for this request and nothing to undo after it: a coordinator who holds
   their facilities today holds them for this document too.

   An earlier version of this file carried a FORM_ASSIGN sheet with its own
   assignment per request. It was removed: two places deciding the same thing is
   how they come to disagree. */

function setFMOfficers(boUid, piUid){
  setSetting('fm_bo_uid', String(boUid || ''));
  setSetting('fm_pi_uid', String(piUid || ''));
  return {ok:true, bo:boUid, pi:piUid};
}
function setFMPrinters(uids){
  setSetting('fm_print_uids', String(uids || ''));
  return {ok:true, printers:uids};
}
function closeFM_FY27(){
  return publishForm({id:'FM-FY27', title:'Foundational Milestone FY27',
    status:'CLOSED', layout:JSON.parse(FM_FY27_LAYOUT)});
}
function archiveFM_FY27(){
  return publishForm({id:'FM-FY27', title:'Foundational Milestone FY27',
    status:'ARCHIVED', layout:JSON.parse(FM_FY27_LAYOUT)});
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE AHD SITE READINESS TOOL, READY TO PUBLISH                   (v4.9.0)

   Run publishAHD() ONCE from this editor. Afterwards:
     closeAHD()     the assessment window closes; files can still be made
     archiveAHD()   it leaves every phone; the answers stay in the workbook

   The layout was generated from the .xlsx itself — 141 scorable lines over 16
   domains, the six Domain 7 summaries that are scored from the lines beneath
   them, every priority, and the dropdowns exactly as the workbook declares
   them. It is nearly 40,000 characters, so it is stored across the layout
   cells and joined on the way out.

   The app also needs ahd-template.xlsx uploaded beside index.html: the export
   is that workbook with the answers written into it, so the formulas, the
   dropdowns, the bands and the Readiness_Dashboard come back alive.
   ═══════════════════════════════════════════════════════════════════════════ */
var AHD_LAYOUT =
  "{\"id\":\"AHD-FY27\",\"kind\":\"ahd\",\"title\":\"AHD Site Readiness Assessment\",\"sections\":[{\"type\":\"profile\",\"title\":\"Facility profile and assessment record\",\"fields\":[{\"k\":\"site\",\"label\":\"Facility / site name\",\"from\":\"site.facility\",\"readonly\":true},{\"k\":\"dama\",\"label\":\"DAMA facility ID / site code\",\"type\":\"text\"},{\"k\":\"region\",\"label\":\"Region\",\"from\":\"const:Ouest\",\"readonly\":true},{\"k\":\"district\",\"label\":\"Health district\",\"from\":\"site.district\",\"readonly\":true},{\"k\":\"level\",\"label\":\"Facility level\",\"type\":\"select\",\"options\":[\"Primary\",\"Secondary\",\"Tertiary\",\"Other\"]},{\"k\":\"adate\",\"label\":\"Assessment date\",\"type\":\"today\",\"readonly\":true},{\"k\":\"tier\",\"label\":\"Site tier\",\"type\":\"computed\",\"from\":\"tier(txcurr)\",\"readonly\":true,\"options\":[\"Tier 1\",\"Tier 2\",\"Tier 3\",\"Tier 4\"]},{\"k\":\"txcurr\",\"label\":\"Number of clients currently on ART (TX_CURR)\",\"type\":\"number\"},{\"k\":\"team\",\"label\":\"Assessment team / assessor(s)\",\"type\":\"people\"},{\"k\":\"partner\",\"label\":\"Implementing partner\",\"type\":\"text\",\"default\":\"NACC\"}],\"entryTitle\":\"Service entry points assessed (drop-down)\",\"entries\":[{\"k\":\"e1\",\"label\":\"HIV testing\"},{\"k\":\"e2\",\"label\":\"ART clinic\"},{\"k\":\"e3\",\"label\":\"TB clinic\"},{\"k\":\"e4\",\"label\":\"PMTCT/MCH\"},{\"k\":\"e5\",\"label\":\"OPD/emergency\"},{\"k\":\"e6\",\"label\":\"Inpatient ward\"},{\"k\":\"e7\",\"label\":\"Pediatric/adolescent clinic\"},{\"k\":\"e8\",\"label\":\"Laboratory\"},{\"k\":\"e9\",\"label\":\"Pharmacy\"},{\"k\":\"e10\",\"label\":\"Community/home-based services\"}],\"entryOptions\":[\"YES\",\"NO\"],\"checkTitle\":\"Minimum high-priority readiness checks\",\"checkCols\":[\"Ready?\",\"Evidence / comments\"],\"checks\":[{\"k\":\"h1\",\"label\":\"AHD identification: rapid CD4 testing (including VISITECT where used) or WHO staging is accessible, documented the same day, and linked to clinical action.\"},{\"k\":\"h2\",\"label\":\"TB screening and diagnosis: symptom screening plus GeneXpert or another WHO-recommended low-complexity automated NAAT, N-POC/NPOC-NAAT where implemented, sample transport, and urine LF-LAM for eligible AHD or seriously ill clients.\"},{\"k\":\"h3\",\"label\":\"Cryptococcal disease: CrAg access, fluconazole/pre-emptive treatment, meningitis referral, lumbar-puncture pathway, and ART-delay SOP.\"},{\"k\":\"h4\",\"label\":\"Core prophylaxis, treatment, nutrition, and supportive-care commodities are available on site or through a documented referral/resupply pathway.\"},{\"k\":\"h5\",\"label\":\"Referral, discharge, early follow-up, missed-visit tracking, and DAMA documentation are active and confidentiality-protected.\"}],\"checkOptions\":[\"Yes\",\"No\"],\"bands\":[\"Ready\",\"Substancially Ready\",\"Partially Ready\",\"Critical Readiness Gap\",\"Incomplete/No data\"]},{\"type\":\"scored\",\"title\":\"Facility Preparedness Checklist — 111 Parent Questions / 141 Scorable Response Units (OI sub-responses embedded)\",\"cols\":{\"no\":\"Item no.\",\"pri\":\"Priority level.\",\"req\":\"Preparedness requirement\",\"resp\":\"Response\",\"ev\":\"Evidence / notes\",\"who\":\"Person responsible\",\"due\":\"Proposed deadline\"},\"options\":[\"Yes\",\"Partial\",\"No\",\"N/A\"],\"domains\":[{\"n\":\"1\",\"name\":\"Governance, service model and accountability\"},{\"n\":\"2\",\"name\":\"Screening, early detection and identification of clients with AHD\"},{\"n\":\"3\",\"name\":\"Triage, danger signs, emergency stabilization and referral\"},{\"n\":\"4\",\"name\":\"CD4, laboratory and diagnostic network readiness\"},{\"n\":\"5\",\"name\":\"Tuberculosis screening, diagnosis, prevention and treatment\"},{\"n\":\"6\",\"name\":\"Cryptococcal disease screening, diagnosis, treatment and follow-up\"},{\"n\":\"7\",\"name\":\"Toxoplasmosis and other opportunistic infections readiness\"},{\"n\":\"8\",\"name\":\"Severe bacterial infection, meningitis, pneumonia and sepsis readiness\"},{\"n\":\"9\",\"name\":\"Kaposi’s sarcoma and malignancy care readiness\"},{\"n\":\"10\",\"name\":\"ART initiation, reinitiation, switching and adherence support\"},{\"n\":\"11\",\"name\":\"Prevention package, vaccination, nutrition and client safety\"},{\"n\":\"12\",\"name\":\"Pediatric, adolescent, maternity/PMTCT and family-centered services\"},{\"n\":\"13\",\"name\":\"Pharmacy, commodities and supply-chain readiness\"},{\"n\":\"14\",\"name\":\"Discharge, follow-up, retention and community linkage\"},{\"n\":\"15\",\"name\":\"Data, monitoring, quality improvement and mortality review\"},{\"n\":\"16\",\"name\":\"Human resources, training, supervision and job aids\"}],\"items\":[{\"k\":\"q1_1\",\"no\":\"1.1\",\"d\":\"1\",\"p\":\"P1\",\"q\":\"Facility has a written AHD/OI service SOP aligned with national guidance and current WHO AHD recommendations.\",\"row\":3,\"parent\":false},{\"k\":\"q1_2\",\"no\":\"1.2\",\"d\":\"1\",\"p\":\"P1\",\"q\":\"The SOP defines which AHD/OI services are provided on site, which are referred, and the responsible receiving hub for each service.\",\"row\":4,\"parent\":false},{\"k\":\"q1_3\",\"no\":\"1.3\",\"d\":\"1\",\"p\":\"P1\",\"q\":\"A same-day AHD pathway exists from HIV diagnosis or re-entry to clinical review, CD4/WHO staging, OI screening, prophylaxis/treatment decisions and follow-up booking.\",\"row\":5,\"parent\":false},{\"k\":\"q1_4\",\"no\":\"1.4\",\"d\":\"1\",\"p\":\"P2\",\"q\":\"Facility leadership reviews AHD/OI readiness at least quarterly and assigns owners for unresolved gaps.\",\"row\":6,\"parent\":false},{\"k\":\"q1_5\",\"no\":\"1.5\",\"d\":\"1\",\"p\":\"P2\",\"q\":\"The facility has visible client-flow/job aids for AHD entry points: HIV testing, ART, TB, PMTCT/MCH, inpatient/emergency/OPD, pediatrics and community return-to-care.\",\"row\":7,\"parent\":false},{\"k\":\"q1_6\",\"no\":\"1.6\",\"d\":\"1\",\"p\":\"P2\",\"q\":\"Confidentiality, consent, stigma-reduction and respectful-care expectations are included in AHD/OI workflows.\",\"row\":8,\"parent\":false},{\"k\":\"q2_1\",\"no\":\"2.1\",\"d\":\"2\",\"p\":\"P1\",\"q\":\"Staff use the WHO AHD definition: CD4 <=200 cells/mm3 for adults, adolescents and children >=5 years.\",\"row\":9,\"parent\":false},{\"k\":\"q2_2\",\"no\":\"2.2\",\"d\":\"2\",\"p\":\"P1\",\"q\":\"Children <5 years living with HIV are treated as having AHD unless on ART for >1 year and clinically stable.\",\"row\":10,\"parent\":false},{\"k\":\"q2_3\",\"no\":\"2.3\",\"d\":\"2\",\"p\":\"P1\",\"q\":\"Where CD4 is not available, WHO clinical stage 3 or 4 at presentation is used to identify AHD.\",\"row\":11,\"parent\":false},{\"k\":\"q2_4\",\"no\":\"2.4\",\"d\":\"2\",\"p\":\"P1\",\"q\":\"CD4 testing or clinical staging is triggered for all newly diagnosed clients, clients returning after interruption, clients with suspected/confirmed treatment failure and seriously ill PLHIV.\",\"row\":12,\"parent\":false},{\"k\":\"q2_5\",\"no\":\"2.5\",\"d\":\"2\",\"p\":\"P1\",\"q\":\"ART interruption, missed visits, high viral load, prior OI, weight loss or severe symptoms are flagged as high-risk re-entry triggers.\",\"row\":13,\"parent\":false},{\"k\":\"q2_6\",\"no\":\"2.6\",\"d\":\"2\",\"p\":\"P2\",\"q\":\"AHD status is documented clearly in the clinical record/register/DAMA and visible to clinicians, pharmacy and follow-up teams.\",\"row\":14,\"parent\":false},{\"k\":\"q2_7\",\"no\":\"2.7\",\"d\":\"2\",\"p\":\"P2\",\"q\":\"The facility has a procedure to prevent clients with suspected AHD from leaving before OI screening, prophylaxis/treatment decisions and follow-up are completed.\",\"row\":15,\"parent\":false},{\"k\":\"q3_1\",\"no\":\"3.1\",\"d\":\"3\",\"p\":\"P1\",\"q\":\"Triage staff identify serious illness in adults/adolescents, including respiratory rate >=30/min, heart rate >=120/min, temperature >=39 C or unable to walk unaided.\",\"row\":16,\"parent\":false},{\"k\":\"q3_2\",\"no\":\"3.2\",\"d\":\"3\",\"p\":\"P1\",\"q\":\"Staff recognize urgent symptoms of meningitis, severe pneumonia, sepsis, hypoxia, severe anemia, severe dehydration, seizures, altered mental status and severe malnutrition.\",\"row\":17,\"parent\":false},{\"k\":\"q3_3\",\"no\":\"3.3\",\"d\":\"3\",\"p\":\"P1\",\"q\":\"Emergency assessment and stabilization supplies are available at the appropriate facility level: pulse oximeter, thermometer, BP cuff, oxygen pathway, IV access, fluids and basic resuscitation supplies.\",\"row\":18,\"parent\":false},{\"k\":\"q3_4\",\"no\":\"3.4\",\"d\":\"3\",\"p\":\"P1\",\"q\":\"Referral criteria are written and visible for lumbar puncture, oxygen/IV medicines, radiology, inpatient monitoring, chemotherapy/oncology and specialist pediatric care.\",\"row\":19,\"parent\":false},{\"k\":\"q3_5\",\"no\":\"3.5\",\"d\":\"3\",\"p\":\"P1\",\"q\":\"Transport/referral arrangements include contact numbers, referral forms, transfer notes and escalation options after hours.\",\"row\":20,\"parent\":false},{\"k\":\"q3_6\",\"no\":\"3.6\",\"d\":\"3\",\"p\":\"P2\",\"q\":\"Back-referral communication confirms diagnosis, medicines started, pending results, follow-up appointment and danger signs requiring urgent return.\",\"row\":21,\"parent\":false},{\"k\":\"q3_7\",\"no\":\"3.7\",\"d\":\"3\",\"p\":\"P2\",\"q\":\"AHD/OI emergency cases are reviewed in morbidity/mortality or QI meetings when referral delays, stock-outs or avoidable deterioration occur.\",\"row\":22,\"parent\":false},{\"k\":\"q4_1\",\"no\":\"4.1\",\"d\":\"4\",\"p\":\"P1\",\"q\":\"CD4 testing is available on site or through a functioning sample transport/result-return system with defined turnaround time.\",\"row\":23,\"parent\":false},{\"k\":\"q4_2\",\"no\":\"4.2\",\"d\":\"4\",\"p\":\"P1\",\"q\":\"The facility can collect, test or track specimens for WHO-recommended rapid molecular TB tests, including GeneXpert/low-complexity automated NAAT and N-POC/NPOC-NAAT where implemented, urine LF-LAM, CrAg and other OI tests appropriate to service level and epidemiology.\",\"row\":24,\"parent\":false},{\"k\":\"q4_3\",\"no\":\"4.3\",\"d\":\"4\",\"p\":\"P1\",\"q\":\"Critical results are communicated rapidly to clinicians and documented in the client record and AHD register/DAMA.\",\"row\":25,\"parent\":false},{\"k\":\"q4_4\",\"no\":\"4.4\",\"d\":\"4\",\"p\":\"P2\",\"q\":\"Specimen collection areas protect privacy and infection prevention, including urine collection for LF-LAM and sputum collection for TB testing.\",\"row\":26,\"parent\":false},{\"k\":\"q4_5\",\"no\":\"4.5\",\"d\":\"4\",\"p\":\"P2\",\"q\":\"Quality assurance procedures are in place for point-of-care tests, including staff competency, storage temperatures, lot/expiry checks and external/internal QC where required.\",\"row\":27,\"parent\":false},{\"k\":\"q4_6\",\"no\":\"4.6\",\"d\":\"4\",\"p\":\"P2\",\"q\":\"Safety monitoring tests or referral pathways are available for medicines used in AHD/OI care, including hemoglobin, renal function, liver function and electrolytes where indicated.\",\"row\":28,\"parent\":false},{\"k\":\"q4_7\",\"no\":\"4.7\",\"d\":\"4\",\"p\":\"P2\",\"q\":\"There is a log for specimens sent, results received, abnormal/positive results, client notification and treatment linkage.\",\"row\":29,\"parent\":false},{\"k\":\"q5_1\",\"no\":\"5.1\",\"d\":\"5\",\"p\":\"P1\",\"q\":\"All PLHIV are systematically screened for TB at each health-care visit.\",\"row\":30,\"parent\":false},{\"k\":\"q5_2\",\"no\":\"5.2\",\"d\":\"5\",\"p\":\"P1\",\"q\":\"Adults/adolescents are screened using the WHO four-symptom screen: current cough, fever, weight loss or night sweats.\",\"row\":31,\"parent\":false},{\"k\":\"q5_3\",\"no\":\"5.3\",\"d\":\"5\",\"p\":\"P1\",\"q\":\"Adults/adolescents with HIV who have symptoms, screen positive, are seriously ill or have AHD receive concurrent TB testing with GeneXpert or another WHO-recommended low-complexity automated NAAT, N-POC/NPOC-NAAT where implemented, and urine LF-LAM where indicated.\",\"row\":32,\"parent\":false},{\"k\":\"q5_4\",\"no\":\"5.4\",\"d\":\"5\",\"p\":\"P1\",\"q\":\"A positive LF-LAM, GeneXpert, low-complexity automated NAAT or N-POC/NPOC-NAAT result triggers immediate TB treatment linkage and appropriate drug-resistance evaluation per national guidance.\",\"row\":33,\"parent\":false},{\"k\":\"q5_5\",\"no\":\"5.5\",\"d\":\"5\",\"p\":\"P2\",\"q\":\"Children with HIV are screened using age-appropriate symptoms and have access to respiratory and/or stool GeneXpert or other WHO-recommended NAAT pathways, N-POC/NPOC-NAAT where implemented, and urine LF-LAM where indicated.\",\"row\":34,\"parent\":false},{\"k\":\"q5_6\",\"no\":\"5.6\",\"d\":\"5\",\"p\":\"P1\",\"q\":\"TB preventive treatment is available for eligible PLHIV after TB disease is ruled out; regimen choice follows national guidance.\",\"row\":35,\"parent\":false},{\"k\":\"q5_7\",\"no\":\"5.7\",\"d\":\"5\",\"p\":\"P1\",\"q\":\"ART timing guidance is available for TB: start ART as soon as possible and within two weeks of TB treatment unless meningitis is suspected/confirmed or national guidance indicates otherwise.\",\"row\":36,\"parent\":false},{\"k\":\"q5_8\",\"no\":\"5.8\",\"d\":\"5\",\"p\":\"P2\",\"q\":\"The facility has TB infection prevention procedures for cough triage, separation/ventilation, masks and sputum collection.\",\"row\":37,\"parent\":false},{\"k\":\"q5_9\",\"no\":\"5.9\",\"d\":\"5\",\"p\":\"P2\",\"q\":\"TB/HIV co-management responsibilities, referral and follow-up are clearly assigned between HIV and TB services.\",\"row\":38,\"parent\":false},{\"k\":\"q6_1\",\"no\":\"6.1\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"CrAg screening or referral is available for adults/adolescents and eligible clients with AHD before ART initiation or reinitiation, according to national/WHO guidance.\",\"row\":39,\"parent\":false},{\"k\":\"q6_2\",\"no\":\"6.2\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"All CrAg-positive clients are assessed for headache, neck stiffness, fever, confusion, visual symptoms, seizures or other signs of meningitis.\",\"row\":40,\"parent\":false},{\"k\":\"q6_3\",\"no\":\"6.3\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"Suspected cryptococcal meningitis has a rapid referral pathway for lumbar puncture, CSF CrAg/India ink/culture as available and CSF opening-pressure management.\",\"row\":41,\"parent\":false},{\"k\":\"q6_4\",\"no\":\"6.4\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"Fluconazole is available for pre-emptive treatment/prophylaxis or maintenance according to national protocols.\",\"row\":42,\"parent\":false},{\"k\":\"q6_5\",\"no\":\"6.5\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"Hospital/hub pathway provides access to recommended cryptococcal meningitis induction regimens or safe alternatives, including amphotericin formulation and flucytosine where available.\",\"row\":43,\"parent\":false},{\"k\":\"q6_6\",\"no\":\"6.6\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"Medicine safety monitoring is available for cryptococcal meningitis treatment, including renal function, electrolytes, hemoglobin, IV fluids and electrolyte replacement at hub level.\",\"row\":44,\"parent\":false},{\"k\":\"q6_7\",\"no\":\"6.7\",\"d\":\"6\",\"p\":\"P1\",\"q\":\"ART timing SOP states that ART is deferred 4-6 weeks after starting antifungal treatment for cryptococcal meningitis.\",\"row\":45,\"parent\":false},{\"k\":\"q6_8\",\"no\":\"6.8\",\"d\":\"6\",\"p\":\"P2\",\"q\":\"Clients treated for cryptococcal disease have documented consolidation/maintenance plan, appointment schedule, adherence support and criteria for referral back.\",\"row\":46,\"parent\":false},{\"k\":\"q6_9\",\"no\":\"6.9\",\"d\":\"6\",\"p\":\"P2\",\"q\":\"CrAg testing, positive results, treatment initiation, referral completion and outcomes are monitored monthly.\",\"row\":47,\"parent\":false},{\"k\":\"q7_1\",\"no\":\"7.1\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Staff can recognize and promptly assess the clinical features and danger signs associated with:\",\"row\":48,\"parent\":true},{\"k\":\"q7_1_1\",\"no\":\"7.1.1\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Toxoplasmosis\\n\\nClinical features: new or severe headache, fever, focal neurological deficit or weakness, seizures, confusion or reduced consciousness.\\nDanger signs: convulsions, unconsciousness, rapidly worsening focal signs, inability to walk or drink, repeated vomiting, or signs of raised intracranial pressure requiring urgent stabilization/referral.\",\"row\":49,\"parent\":false},{\"k\":\"q7_1_2\",\"no\":\"7.1.2\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Pneumocystis pneumonia\\n\\nClinical features: subacute non-productive cough, progressive shortness of breath, rapid breathing, fever or low-grade fever, bilateral crepitations/reduced air entry, and hypoxaemia.\\nDanger signs: severe respiratory distress, chest indrawing or cyanosis, persistently low oxygen saturation, exhaustion, altered consciousness, or inability to feed/drink.\",\"row\":50,\"parent\":false},{\"k\":\"q7_1_3\",\"no\":\"7.1.3\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Histoplasmosis\\n\\nClinical features: persistent fever, marked weight loss, fatigue, cough or dyspnoea, lymphadenopathy, hepatosplenomegaly, mucocutaneous lesions, gastrointestinal symptoms, and pallor/bleeding suggesting cytopenias.\\nDanger signs: shock, severe respiratory distress, altered consciousness/CNS features, severe anaemia/bleeding, or rapid deterioration.\",\"row\":51,\"parent\":false},{\"k\":\"q7_1_4\",\"no\":\"7.1.4\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Chronic diarrhea\\n\\nClinical features: diarrhoea lasting 14 days or longer, frequent watery or bloody stools, abdominal pain, fever, weight loss, poor intake, and reduced urine output.\\nDanger signs: severe dehydration or shock, lethargy, inability to drink, repeated vomiting, blood in stool, severe malnutrition, sepsis, or worsening renal function.\",\"row\":52,\"parent\":false},{\"k\":\"q7_1_5\",\"no\":\"7.1.5\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Oral/esophageal candidiasis\\n\\nClinical features: oral erythema with removable white-beige plaques, angular cheilitis, painful or difficult swallowing, retrosternal pain, refusal/reluctance to eat, excessive salivation, or crying with feeds.\\nDanger signs: inability to swallow fluids/medicines, dehydration, severe pain, airway concern, or suspected disseminated/refractory disease.\",\"row\":53,\"parent\":false},{\"k\":\"q7_1_6\",\"no\":\"7.1.6\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Malnutrition\\n\\nClinical features: visible wasting or unintentional weight loss, low BMI/weight-for-height, low MUAC, bilateral pitting oedema, poor appetite, and faltering growth.\\nDanger signs/complications: lethargy, hypoglycaemia, hypothermia, shock/dehydration, severe infection, inability to eat/drink, or oedema with medical complications.\",\"row\":54,\"parent\":false},{\"k\":\"q7_2\",\"no\":\"7.2\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Appropriate diagnostic tests, clinical assessment tools, specimen referral and result-return pathways are available for:\",\"row\":55,\"parent\":true},{\"k\":\"q7_2_1\",\"no\":\"7.2.1\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Toxoplasmosis\\n\\nbrain CT/MRI referral where available; Toxoplasma IgG ; CSF testing/PCR\",\"row\":56,\"parent\":false},{\"k\":\"q7_2_2\",\"no\":\"7.2.2\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Pneumocystis pneumonia\\npulse oximetry; chest X-ray; induced sputum or nasopharyngeal aspirate, and bronchoalveolar lavage at referral level, for microscopy/PCR where available.\",\"row\":57,\"parent\":false},{\"k\":\"q7_2_3\",\"no\":\"7.2.3\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Histoplasmosis\\ncirculating Histoplasma antigen assay using urine and/or serum where available; fungal microscopy/histopathology and culture through a referral laboratory; full blood count and renal/liver assessment for severity and treatment monitoring.\",\"row\":58,\"parent\":false},{\"k\":\"q7_2_4\",\"no\":\"7.2.4\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Chronic diarrhea\\nstool examination for ova/parasites and modified acid-fast testing for coccidian parasites where available; stool culture/other pathogen tests based on syndrome and exposure; electrolytes/renal function for severe illness.\",\"row\":59,\"parent\":false},{\"k\":\"q7_2_5\",\"no\":\"7.2.5\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Oral/esophageal candidiasis\\n hydration and nutrition; clinical diagnosis or treatment trial for typical disease; KOH/Gram stain/culture for atypical, recurrent or refractory cases where available.\",\"row\":60,\"parent\":false},{\"k\":\"q7_2_6\",\"no\":\"7.2.6\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Malnutrition\\ncalibrated weight scale, length/height board, BMI/weight-for-height and age-appropriate growth charts, MUAC tape,\",\"row\":61,\"parent\":false},{\"k\":\"q7_3\",\"no\":\"7.3\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Current treatment, prophylaxis where applicable, stabilization and referral protocols are available and used for:\",\"row\":62,\"parent\":true},{\"k\":\"q7_3_1\",\"no\":\"7.3.1\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Toxoplasmosis\\nco-trimoxazole or pyrimethamine-based regimen according to national guidance); co-trimoxazole prophylaxis for eligible people\",\"row\":63,\"parent\":false},{\"k\":\"q7_3_2\",\"no\":\"7.3.2\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Pneumocystis pneumonia\\nhigh-dose co-trimoxazole treatment , oxygen and supportive care; adjunctive corticosteroid protocol for severe hypoxaemia/respiratory distress; admission/referral for severe disease or treatment failure; co-trimoxazole prophylaxis and timely ART according to national guidance.\",\"row\":64,\"parent\":false},{\"k\":\"q7_3_3\",\"no\":\"7.3.3\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Histoplasmosis\\n liposomal amphotericin B induction for severe/moderately severe disseminated disease followed by itraconazole; itraconazole for mild/moderate disease where appropriate; toxicity and interaction monitoring; rapid referral for severe/CNS disease; and ART initiation as soon as clinically appropriate when there is no CNS involvement.\",\"row\":65,\"parent\":false},{\"k\":\"q7_3_4\",\"no\":\"7.3.4\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Chronic diarrhea\\n low-osmolarity ORS and continued feeding; IV fluids for severe dehydration/shock; zinc for children and nutrition/micronutrient support for persistent diarrhoea;\",\"row\":66,\"parent\":false},{\"k\":\"q7_3_5\",\"no\":\"7.3.5\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Oral/esophageal candidiasis\\n topical nystatin or miconazole for uncomplicated oral disease where appropriate; systemic fluconazole for oesophageal or extensive disease; hydration, analgesia and nutrition support; referral and alternative therapy for inability to swallow, severe disease, treatment failure, recurrent disease or suspected azole resistance.\",\"row\":67,\"parent\":false},{\"k\":\"q7_3_6\",\"no\":\"7.3.6\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Malnutrition\\nstabilize hypoglycaemia, hypothermia, infection and dehydration; cautious initial feeding for complicated severe acute malnutrition (for example, F-75), then transition to F-100/RUTF for catch-up growth where indicated; continue breastfeeding/age-appropriate feeding; manage micronutrient needs; refer complicated cases and follow age-specific national protocols.\",\"row\":68,\"parent\":false},{\"k\":\"q7_4\",\"no\":\"7.4\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Essential medicines, supplies, nutrition commodities and supportive-care inputs are available on site or through a documented referral or resupply pathway for:\",\"row\":69,\"parent\":true},{\"k\":\"q7_4_1\",\"no\":\"7.4.1\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Toxoplasmosis\\nco-trimoxazole and/or pyrimethamine, sulfadiazine and folinic acid where used); anticonvulsant and emergency-stabilization supplies; IV access/fluids as indicated\",\"row\":70,\"parent\":false},{\"k\":\"q7_4_2\",\"no\":\"7.4.2\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Pneumocystis pneumonia\\n co-trimoxazole (oral and parenteral where used); reliable oxygen source and delivery devices; pulse oximeter; corticosteroid for severe disease per protocol; IV access/fluids; chest X-ray and respiratory-specimen collection materials; PPE/biosafety supplies; and reliable referral transport.\",\"row\":71,\"parent\":false},{\"k\":\"q7_4_3\",\"no\":\"7.4.3\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Histoplasmosis\\n  liposomal amphotericin B and itraconazole; IV infusion supplies; renal/electrolyte/liver monitoring; hydration and adverse-event medicines; and documented specialist/inpatient referral.\",\"row\":72,\"parent\":false},{\"k\":\"q7_4_4\",\"no\":\"7.4.4\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Chronic diarrhea\\nlow-osmolarity ORS; IV fluids and giving sets for severe dehydration; zinc for children; safe-water/feeding supplies and nutrition support; stool containers and transport media; microscopy/culture/relevant pathogen-test access\",\"row\":73,\"parent\":false},{\"k\":\"q7_4_5\",\"no\":\"7.4.5\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Oral/esophageal candidiasis\\n nystatin or miconazole for oral disease; fluconazole for oesophageal/extensive disease; alternative antifungal/referral access for refractory cases; oral-care supplies, analgesia, safe fluids/feeding support and hydration supplies; and diagnostic/referral access for atypical or non-responsive disease.\",\"row\":74,\"parent\":false},{\"k\":\"q7_4_6\",\"no\":\"7.4.6\",\"d\":\"7\",\"p\":\"P1\",\"q\":\"Malnutrition\\n nationally approved therapeutic feeds; feeding cups/spoons and safe-water supplies; glucose/sugar, appropriate rehydration solution; warmth/temperature monitoring; and referral transport.\",\"row\":75,\"parent\":false},{\"k\":\"q7_5\",\"no\":\"7.5\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Follow-up, adherence or supportive care, treatment response and referral completion are documented for each priority opportunistic infection or condition in the clinical record and DAMA where applicable:\",\"row\":76,\"parent\":true},{\"k\":\"q7_5_1\",\"no\":\"7.5.1\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Toxoplasmosis\",\"row\":77,\"parent\":false},{\"k\":\"q7_5_2\",\"no\":\"7.5.2\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Pneumocystis pneumonia\",\"row\":78,\"parent\":false},{\"k\":\"q7_5_3\",\"no\":\"7.5.3\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Histoplasmosis\",\"row\":79,\"parent\":false},{\"k\":\"q7_5_4\",\"no\":\"7.5.4\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Chronic diarrhea\",\"row\":80,\"parent\":false},{\"k\":\"q7_5_5\",\"no\":\"7.5.5\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Oral/esophageal candidiasis\",\"row\":81,\"parent\":false},{\"k\":\"q7_5_6\",\"no\":\"7.5.6\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Malnutrition\",\"row\":82,\"parent\":false},{\"k\":\"q7_6\",\"no\":\"7.6\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Staff competency, job aids, case review, monitoring and quality-improvement processes cover each priority opportunistic infection or condition:\",\"row\":83,\"parent\":true},{\"k\":\"q7_6_1\",\"no\":\"7.6.1\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Toxoplasmosis\",\"row\":84,\"parent\":false},{\"k\":\"q7_6_2\",\"no\":\"7.6.2\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Pneumocystis pneumonia\",\"row\":85,\"parent\":false},{\"k\":\"q7_6_3\",\"no\":\"7.6.3\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Histoplasmosis\",\"row\":86,\"parent\":false},{\"k\":\"q7_6_4\",\"no\":\"7.6.4\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Chronic diarrhea\",\"row\":87,\"parent\":false},{\"k\":\"q7_6_5\",\"no\":\"7.6.5\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Oral/esophageal candidiasis\",\"row\":88,\"parent\":false},{\"k\":\"q7_6_6\",\"no\":\"7.6.6\",\"d\":\"7\",\"p\":\"P2\",\"q\":\"Malnutrition\",\"row\":89,\"parent\":false},{\"k\":\"q8_1\",\"no\":\"8.1\",\"d\":\"8\",\"p\":\"P1\",\"q\":\"Facility has protocols for suspected bacterial meningitis, sepsis, severe pneumonia, dehydration, hypoxia and shock in adults, adolescents and children with AHD.\",\"row\":90,\"parent\":false},{\"k\":\"q8_2\",\"no\":\"8.2\",\"d\":\"8\",\"p\":\"P1\",\"q\":\"Empiric antibiotic access or referral pathway is defined for suspected acute bacterial meningitis and severe bacterial infection.\",\"row\":91,\"parent\":false},{\"k\":\"q8_3\",\"no\":\"8.3\",\"d\":\"8\",\"p\":\"P1\",\"q\":\"Blood culture, CSF testing, chest imaging and other diagnostics are available on site or through referral according to facility level.\",\"row\":92,\"parent\":false},{\"k\":\"q8_4\",\"no\":\"8.4\",\"d\":\"8\",\"p\":\"P1\",\"q\":\"Oxygen, pulse oximetry and emergency referral are available for clients with respiratory distress or hypoxia.\",\"row\":93,\"parent\":false},{\"k\":\"q8_5\",\"no\":\"8.5\",\"d\":\"8\",\"p\":\"P2\",\"q\":\"Staff know when to delay ART pending meningitis evaluation and when to seek senior HIV/TB/infectious disease advice.\",\"row\":94,\"parent\":false},{\"k\":\"q8_6\",\"no\":\"8.6\",\"d\":\"8\",\"p\":\"P2\",\"q\":\"Antimicrobial stewardship and pharmacovigilance processes record severe adverse drug reactions, toxicity and antibiotic use.\",\"row\":95,\"parent\":false},{\"k\":\"q9_1\",\"no\":\"9.1\",\"d\":\"9\",\"p\":\"P2\",\"q\":\"Staff routinely screen for skin/oral Kaposi’s sarcoma lesions, edema, ulcerated tumors, respiratory symptoms, GI bleeding symptoms and functional impairment.\",\"row\":96,\"parent\":false},{\"k\":\"q9_2\",\"no\":\"9.2\",\"d\":\"9\",\"p\":\"P2\",\"q\":\"Facility can distinguish likely mild/moderate from severe or symptomatic Kaposi’s sarcoma and document disease extent.\",\"row\":97,\"parent\":false},{\"k\":\"q9_3\",\"no\":\"9.3\",\"d\":\"9\",\"p\":\"P1\",\"q\":\"Immediate ART initiation is available for clients with mild/moderate Kaposi’s sarcoma unless another condition requires ART delay.\",\"row\":98,\"parent\":false},{\"k\":\"q9_4\",\"no\":\"9.4\",\"d\":\"9\",\"p\":\"P1\",\"q\":\"Severe or symptomatic Kaposi’s sarcoma has a rapid referral pathway for systemic chemotherapy/oncology while ART is initiated or continued.\",\"row\":99,\"parent\":false},{\"k\":\"q9_5\",\"no\":\"9.5\",\"d\":\"9\",\"p\":\"P2\",\"q\":\"Referral linkage tracks appointment completion, treatment start, treatment interruption and return-to-care after oncology visits.\",\"row\":100,\"parent\":false},{\"k\":\"q9_6\",\"no\":\"9.6\",\"d\":\"9\",\"p\":\"P3\",\"q\":\"Palliative care, wound care, pain control and psychosocial support are available or linked for clients with advanced malignancy.\",\"row\":101,\"parent\":false},{\"k\":\"q10_1\",\"no\":\"10.1\",\"d\":\"10\",\"p\":\"P1\",\"q\":\"Rapid ART initiation/reinitiation is available for clients with AHD alongside OI screening, prevention and treatment decisions.\",\"row\":102,\"parent\":false},{\"k\":\"q10_2\",\"no\":\"10.2\",\"d\":\"10\",\"p\":\"P1\",\"q\":\"ART delay exceptions are clearly written for cryptococcal meningitis, TB meningitis and other conditions requiring senior clinical review.\",\"row\":103,\"parent\":false},{\"k\":\"q10_3\",\"no\":\"10.3\",\"d\":\"10\",\"p\":\"P1\",\"q\":\"Clients returning after interruption receive same-day clinical assessment, ART reinitiation plan, adherence counselling and OI screening.\",\"row\":104,\"parent\":false},{\"k\":\"q10_4\",\"no\":\"10.4\",\"d\":\"10\",\"p\":\"P1\",\"q\":\"Clients on ART >6 months who are unwell have adherence review and viral load testing where available; elevated viral load triggers action per regimen/national guidance.\",\"row\":105,\"parent\":false},{\"k\":\"q10_5\",\"no\":\"10.5\",\"d\":\"10\",\"p\":\"P2\",\"q\":\"Staff review drug-drug interactions and toxicity risks for ART, TB medicines, antifungals, anticonvulsants, chemotherapy and other OI medicines.\",\"row\":106,\"parent\":false},{\"k\":\"q10_6\",\"no\":\"10.6\",\"d\":\"10\",\"p\":\"P2\",\"q\":\"Adherence support includes treatment literacy, side-effect counselling, pill-burden planning, mental health/substance-use referral and peer/community support where available.\",\"row\":107,\"parent\":false},{\"k\":\"q10_7\",\"no\":\"10.7\",\"d\":\"10\",\"p\":\"P2\",\"q\":\"Counselling materials are understandable to clients and caregivers and include danger signs and when to seek urgent care.\",\"row\":108,\"parent\":false},{\"k\":\"q11_1\",\"no\":\"11.1\",\"d\":\"11\",\"p\":\"P1\",\"q\":\"The AHD package includes screening, treatment and/or prophylaxis for major OIs, rapid ART when safe, and intensified adherence support.\",\"row\":109,\"parent\":false},{\"k\":\"q11_2\",\"no\":\"11.2\",\"d\":\"11\",\"p\":\"P1\",\"q\":\"Eligible clients receive co-trimoxazole, TB preventive treatment, fluconazole/pre-emptive treatment or other prophylaxis according to national guidance.\",\"row\":110,\"parent\":false},{\"k\":\"q11_3\",\"no\":\"11.3\",\"d\":\"11\",\"p\":\"P2\",\"q\":\"Vaccination status is reviewed, including BCG precautions for children living with HIV and other vaccines per national guidance.\",\"row\":111,\"parent\":false},{\"k\":\"q11_4\",\"no\":\"11.4\",\"d\":\"11\",\"p\":\"P2\",\"q\":\"Nutrition assessment and support are available, including weight/BMI or MUAC, food insecurity screening, malnutrition referral and therapeutic feeding pathway when indicated.\",\"row\":112,\"parent\":false},{\"k\":\"q11_5\",\"no\":\"11.5\",\"d\":\"11\",\"p\":\"P2\",\"q\":\"Prevention counselling covers OI danger signs, TB exposure, medicine adherence, safer sex, disclosure support where desired and family/partner testing options.\",\"row\":113,\"parent\":false},{\"k\":\"q11_6\",\"no\":\"11.6\",\"d\":\"11\",\"p\":\"P2\",\"q\":\"Facility ensures safe water, sanitation, hand hygiene, clean clinical areas and sharps/waste management for immunocompromised clients.\",\"row\":114,\"parent\":false},{\"k\":\"q12_1\",\"no\":\"12.1\",\"d\":\"12\",\"p\":\"P1\",\"q\":\"Pediatric AHD criteria are applied consistently and children <5 years living with HIV are not missed.\",\"row\":115,\"parent\":false},{\"k\":\"q12_2\",\"no\":\"12.2\",\"d\":\"12\",\"p\":\"P1\",\"q\":\"Pediatric ART and OI medicine formulations, dosing tools, weight scales, MUAC tape and caregiver counselling materials are available.\",\"row\":116,\"parent\":false},{\"k\":\"q12_3\",\"no\":\"12.3\",\"d\":\"12\",\"p\":\"P1\",\"q\":\"Children with AHD are screened for TB, severe pneumonia, severe bacterial infection, malnutrition and symptomatic meningitis/OIs.\",\"row\":117,\"parent\":false},{\"k\":\"q12_4\",\"no\":\"12.4\",\"d\":\"12\",\"p\":\"P2\",\"q\":\"Adolescent services protect confidentiality and provide developmentally appropriate adherence, mental health and sexual/reproductive health support.\",\"row\":118,\"parent\":false},{\"k\":\"q12_5\",\"no\":\"12.5\",\"d\":\"12\",\"p\":\"P2\",\"q\":\"Pregnant and postpartum clients with AHD receive rapid linkage across HIV, TB, maternity/PMTCT, OI and newborn/infant services.\",\"row\":119,\"parent\":false},{\"k\":\"q12_6\",\"no\":\"12.6\",\"d\":\"12\",\"p\":\"P2\",\"q\":\"Family-centered services include infant/child testing, partner/family testing options, caregiver treatment literacy and appointment coordination.\",\"row\":120,\"parent\":false},{\"k\":\"q12_7\",\"no\":\"12.7\",\"d\":\"12\",\"p\":\"P2\",\"q\":\"Safeguarding, mental health and social protection referral pathways are available for children, adolescents and pregnant/postpartum clients.\",\"row\":121,\"parent\":false},{\"k\":\"q13_1\",\"no\":\"13.1\",\"d\":\"13\",\"p\":\"P1\",\"q\":\"Minimum stock levels and reorder points are defined for AHD diagnostics, ART, co-trimoxazole, TPT, fluconazole, TB medicines, antibiotics and pediatric formulations.\",\"row\":122,\"parent\":false},{\"k\":\"q13_2\",\"no\":\"13.2\",\"d\":\"13\",\"p\":\"P1\",\"q\":\"Critical tracer items are reviewed at least monthly and stock-outs trigger documented mitigation and referral/borrowing procedures.\",\"row\":123,\"parent\":false},{\"k\":\"q13_3\",\"no\":\"13.3\",\"d\":\"13\",\"p\":\"P1\",\"q\":\"Storage conditions, expiry dates, lot numbers and temperature requirements are monitored for diagnostics and medicines such as LF-LAM, CrAg tests and amphotericin-related supplies.\",\"row\":124,\"parent\":false},{\"k\":\"q13_4\",\"no\":\"13.4\",\"d\":\"13\",\"p\":\"P2\",\"q\":\"Quantification accounts for new diagnoses, clients returning after interruption, inpatient discharges, treatment failure and expected AHD prevalence.\",\"row\":125,\"parent\":false},{\"k\":\"q13_5\",\"no\":\"13.5\",\"d\":\"13\",\"p\":\"P2\",\"q\":\"Pharmacy can dispense synchronized refills for ART and OI medicines and flag clients who fail to collect critical medicines.\",\"row\":126,\"parent\":false},{\"k\":\"q13_6\",\"no\":\"13.6\",\"d\":\"13\",\"p\":\"P2\",\"q\":\"Hub/referral facilities have lumbar puncture, CSF testing, amphotericin administration, electrolyte replacement and safety-monitoring supplies where those services are provided.\",\"row\":127,\"parent\":false},{\"k\":\"q13_7\",\"no\":\"13.7\",\"d\":\"13\",\"p\":\"P2\",\"q\":\"Adverse drug reactions, medicine substitutions and interruptions are documented and reported through pharmacovigilance systems.\",\"row\":128,\"parent\":false},{\"k\":\"q14_1\",\"no\":\"14.1\",\"d\":\"14\",\"p\":\"P1\",\"q\":\"Every hospitalized client with HIV/AHD leaves with documented diagnosis, medicines, ART/OI plan, pending results, danger signs and follow-up appointment.\",\"row\":129,\"parent\":false},{\"k\":\"q14_2\",\"no\":\"14.2\",\"d\":\"14\",\"p\":\"P1\",\"q\":\"Discharge planning includes medication review, adherence plan, counselling, referral/back-referral communication and individualized support needs.\",\"row\":130,\"parent\":false},{\"k\":\"q14_3\",\"no\":\"14.3\",\"d\":\"14\",\"p\":\"P1\",\"q\":\"Early post-discharge follow-up is scheduled, including phone call, clinic visit and/or home visit where acceptable and safe.\",\"row\":131,\"parent\":false},{\"k\":\"q14_4\",\"no\":\"14.4\",\"d\":\"14\",\"p\":\"P2\",\"q\":\"Client consent and preferred contact method are documented before phone or home follow-up to protect privacy and confidentiality.\",\"row\":132,\"parent\":false},{\"k\":\"q14_5\",\"no\":\"14.5\",\"d\":\"14\",\"p\":\"P2\",\"q\":\"Community health workers, peer supporters or case managers are linked to AHD clients at high risk of death, readmission or loss to follow-up.\",\"row\":133,\"parent\":false},{\"k\":\"q14_6\",\"no\":\"14.6\",\"d\":\"14\",\"p\":\"P2\",\"q\":\"Missed appointments or missed medicine pickups trigger rapid tracing and fast re-entry without punitive procedures.\",\"row\":134,\"parent\":false},{\"k\":\"q14_7\",\"no\":\"14.7\",\"d\":\"14\",\"p\":\"P2\",\"q\":\"The facility tracks 30-day post-discharge attendance, readmission, death and loss to follow-up for AHD clients.\",\"row\":135,\"parent\":false},{\"k\":\"q15_1\",\"no\":\"15.1\",\"d\":\"15\",\"p\":\"P1\",\"q\":\"AHD register/DAMA captures CD4, WHO stage, AHD status, TB screening/testing, LF-LAM, CrAg, OI diagnosis, prophylaxis, ART action, referral and follow-up outcome.\",\"row\":136,\"parent\":false},{\"k\":\"q15_2\",\"no\":\"15.2\",\"d\":\"15\",\"p\":\"P2\",\"q\":\"Monthly dashboard monitors AHD identification, CD4 coverage, TB screening/testing/treatment, CrAg coverage, OI treatment, stock-outs, hospitalization/discharge, mortality and loss to follow-up.\",\"row\":137,\"parent\":false},{\"k\":\"q15_3\",\"no\":\"15.3\",\"d\":\"15\",\"p\":\"P2\",\"q\":\"Data definitions align with national tools and WHO/UNAIDS-compatible AHD monitoring indicators where applicable.\",\"row\":138,\"parent\":false},{\"k\":\"q15_4\",\"no\":\"15.4\",\"d\":\"15\",\"p\":\"P2\",\"q\":\"Positive OI tests and high-risk clients are reconciled against treatment/referral logs to prevent missed treatment starts.\",\"row\":139,\"parent\":false},{\"k\":\"q15_5\",\"no\":\"15.5\",\"d\":\"15\",\"p\":\"P2\",\"q\":\"Deaths among PLHIV/AHD clients are reviewed for late diagnosis, missed OI screening, stock-out, referral delay, treatment interruption or follow-up gap.\",\"row\":140,\"parent\":false},{\"k\":\"q15_6\",\"no\":\"15.6\",\"d\":\"15\",\"p\":\"P3\",\"q\":\"QI projects are used to improve turnaround time, same-day package completion, commodity availability, discharge linkage and retention.\",\"row\":141,\"parent\":false},{\"k\":\"q15_7\",\"no\":\"15.7\",\"d\":\"15\",\"p\":\"P3\",\"q\":\"Facility reports AHD/OI indicators to district/national programme and uses feedback for site-level action.\",\"row\":142,\"parent\":false},{\"k\":\"q16_1\",\"no\":\"16.1\",\"d\":\"16\",\"p\":\"P1\",\"q\":\"All relevant staff are oriented to AHD definition, entry-point screening, triage danger signs, CD4 interpretation, WHO staging and same-day package flow.\",\"row\":143,\"parent\":false},{\"k\":\"q16_2\",\"no\":\"16.2\",\"d\":\"16\",\"p\":\"P1\",\"q\":\"Clinicians and nurses are trained in TB screening, LF-LAM, GeneXpert/low-complexity automated NAAT and N-POC/NPOC-NAAT pathways, CrAg screening, meningitis recognition, ART timing and referral criteria.\",\"row\":144,\"parent\":false},{\"k\":\"q16_3\",\"no\":\"16.3\",\"d\":\"16\",\"p\":\"P2\",\"q\":\"Laboratory staff are trained in specimen handling, point-of-care test quality assurance, result documentation and rapid communication of positive/critical results.\",\"row\":145,\"parent\":false},{\"k\":\"q16_4\",\"no\":\"16.4\",\"d\":\"16\",\"p\":\"P2\",\"q\":\"Pharmacy staff are trained in AHD commodity management, drug interactions, synchronized dispensing and missed pickup alerts.\",\"row\":146,\"parent\":false},{\"k\":\"q16_5\",\"no\":\"16.5\",\"d\":\"16\",\"p\":\"P2\",\"q\":\"Pediatric/maternity/community staff are trained in child/adolescent AHD criteria, caregiver counselling, PMTCT linkage and family-centered follow-up.\",\"row\":147,\"parent\":false},{\"k\":\"q16_6\",\"no\":\"16.6\",\"d\":\"16\",\"p\":\"P2\",\"q\":\"Updated job aids, algorithms, referral contacts and escalation pathways are visible in triage, consultation rooms, laboratory, pharmacy and inpatient wards.\",\"row\":148,\"parent\":false},{\"k\":\"q16_7\",\"no\":\"16.7\",\"d\":\"16\",\"p\":\"P3\",\"q\":\"Supervision includes direct observation, case review, data review and refresher mentoring after guideline or supply-chain changes.\",\"row\":149,\"parent\":false}]},{\"type\":\"matrix\",\"title\":\"Staff Training and Competency Matrix\",\"note\":\"Enter the number of staff trained by cadre/role and by AHD topic. Trainings can be in-person or virtual, conducted at site, regional or central levels.\",\"topics\":[{\"k\":\"t1\",\"label\":\"AHD definition & CD4 staging\"},{\"k\":\"t2\",\"label\":\"TB screen / LF-LAM / GeneXpert / N-POC\"},{\"k\":\"t3\",\"label\":\"CrAg / meningitis pathway\"},{\"k\":\"t4\",\"label\":\"ART timing & adherence\"},{\"k\":\"t5\",\"label\":\"Pediatric AHD\"},{\"k\":\"t6\",\"label\":\"Discharge / follow-up\"}],\"dateLabel\":\"Date refreshed\",\"rowHeader\":\"Cadre / role\",\"cadres\":[{\"k\":\"c1\",\"label\":\"Clinician / medical doctor\"},{\"k\":\"c2\",\"label\":\"Nurse / midwife\"},{\"k\":\"c3\",\"label\":\"APS / peer supporter\"},{\"k\":\"c4\",\"label\":\"Laboratory staff\"},{\"k\":\"c5\",\"label\":\"Pharmacist / dispenser\"},{\"k\":\"c6\",\"label\":\"Data Clerk / ACRR\"},{\"k\":\"c7\",\"label\":\"Community health worker\"},{\"k\":\"c8\",\"label\":\"Facility manager / QI lead\"}],\"options\":[\"Yes\",\"Partial\",\"No\"]},{\"type\":\"actions\",\"title\":\"Priority Action Plan\",\"note\":\"Automatically lists every Partial or No finding from the main Checklist\",\"auto\":[\"Gap #\",\"Item no.\",\"Domain\",\"Condition\",\"Pr.\",\"Current response\",\"Finding / gap\",\"Evidence / notes\",\"Suggested target date\"],\"user\":[\"Corrective action\",\"Person responsible\",\"Due date\"]}],\"scoring\":{\"ready\":\"Yes\",\"partial\":\"Partial\",\"no\":\"No\",\"na\":\"N/A\",\"bands\":[{\"min\":90,\"label\":\"Ready\",\"c\":\"green\"},{\"min\":80,\"label\":\"Substantially ready\",\"c\":\"yellow\"},{\"min\":60,\"label\":\"Partially ready\",\"c\":\"amber\"},{\"min\":0,\"label\":\"Critical readiness gap\",\"c\":\"red\"}],\"p1Override\":true,\"days\":{\"P1\":30,\"P2\":90,\"P3\":180}},\"tiers\":[{\"t\":\"Tier 1\",\"min\":2000},{\"t\":\"Tier 2\",\"min\":1000},{\"t\":\"Tier 3\",\"min\":500},{\"t\":\"Tier 4\",\"min\":0}]}";

function publishAHD(){
  var r = publishForm({
    id:'AHD-FY27',
    title:'AHD Site Readiness Assessment',
    subtitle:'Facility profile, 141 readiness responses, staff training and action plan',
    status:'OPEN',
    scope:'SITE',
    /* the coordinators and the facility focal points, as agreed */
    fillers:'SUPERVISOR,SITE',
    closes:'',
    version:1,
    by:'console',
    layout:JSON.parse(AHD_LAYOUT)
  });
  Logger.log(JSON.stringify(r));
  return r;
}
function closeAHD(){
  return publishForm({id:'AHD-FY27', title:'AHD Site Readiness Assessment',
    status:'CLOSED', layout:JSON.parse(AHD_LAYOUT)});
}
function archiveAHD(){
  return publishForm({id:'AHD-FY27', title:'AHD Site Readiness Assessment',
    status:'ARCHIVED', layout:JSON.parse(AHD_LAYOUT)});
}

/* ════════════════════════════════════════════════════════════════════════════
   THE DISTRICT BASELINE (DTAA), READY TO PUBLISH                   (v5.9.0)

   Run publishDTAA() ONCE from this editor. Afterwards:
     closeDTAA()     filling stops; pages can still be read and exported
     reopenDTAA()    filling starts again
     archiveDTAA()   it leaves every phone; the answers stay in the workbook

   One page per HEALTH DISTRICT, filled by district staff (role DISTRICT) and
   reviewed by the supervisors and consoles who cover that district. The page's
   site_id is 'DIST-<district>' and its district column carries the district,
   which is all the pull needs to send it to the right people.

   The questions themselves are written in the app. What lives here are the
   OPTION LISTS — staff roles, integrated services, trainings, needed items —
   because the administrator edits those in the app (no new release), and the
   app republishes this layout when they do. close/reopen/archive therefore
   keep whatever layout is in the workbook now, never this default.
   ════════════════════════════════════════════════════════════════════════════ */
var DTAA_ID = 'DTAA-2026';
var DTAA_TITLE = 'Évaluation initiale du district (DTAA)';
var DTAA_LAYOUT = {
  kind:'dtaa', version:1,
  lists:{
    roles:[
      {k:'mcd',   fr:'Chef de district de santé (CDS)', en:'Head of health district'},
      {k:'cbs',   fr:'Chef bureau santé (CBS)', en:'Head of health office (CBS)'},
      {k:'bagf',  fr:'Chef bureau des affaires générales et financières', en:'Head of general and financial affairs'},
      {k:'pfgas', fr:'Point focal GAS', en:'GAS focal point'},
      {k:'pfpev', fr:'Point focal PEV', en:'EPI focal point'},
      {k:'pfuhc', fr:'Point focal CSU / UHC', en:'UHC focal point'},
      {k:'pfpalu',fr:'Point focal Paludisme', en:'Malaria focal point'},
      {k:'pfvih', fr:'Point focal VIH', en:'HIV focal point', focal:'vih'},
      {k:'pfptme',fr:'Point focal PTME', en:'PMTCT focal point', focal:'ptme'},
      {k:'pftb',  fr:'Point focal TB', en:'TB focal point', focal:'tb'},
      {k:'pffech',fr:'Point focal FECh', en:'FECh focal point', focal:'fech'},
      {k:'pfmnt', fr:'Point focal MNT', en:'NCD focal point', focal:'mnt'},
      {k:'chas',  fr:'Chef d\u2019aire de santé', en:'Health area head'},
      {k:'drv',   fr:'Chauffeur', en:'Driver'},
      {k:'jan',   fr:'Agent d\u2019entretien', en:'Janitor'},
      {k:'oth',   fr:'Autre', en:'Other'}
    ],
    integ:[
      {k:'tb',   fr:'VIH \u2013 TB', en:'HIV \u2013 TB'},
      {k:'ptme', fr:'VIH \u2013 PTME / SMNI', en:'HIV \u2013 PMTCT / MNCH'},
      {k:'mnt',  fr:'VIH \u2013 MNT', en:'HIV \u2013 NCD'},
      {k:'pev',  fr:'VIH \u2013 PEV', en:'HIV \u2013 EPI'}
    ],
    topics:[
      {k:'pec',  fr:'Prise en charge globale du VIH', en:'Comprehensive HIV care'},
      {k:'coh',  fr:'Suivi de cohorte', en:'Cohort monitoring'},
      {k:'tpt',  fr:'Traitement préventif de la tuberculose (TPT)', en:'TB preventive treatment (TPT)'},
      {k:'ped',  fr:'Prise en charge des enfants vivant avec le VIH', en:'Care of children living with HIV'},
      {k:'idx',  fr:'Dépistage par cas index', en:'Index testing'},
      {k:'ahd',  fr:'Maladie VIH avancée', en:'Advanced HIV disease'},
      {k:'mnt',  fr:'Dépistage des MNT chez les PVVIH', en:'NCD screening in PLHIV'},
      {k:'heid', fr:'Suivi des nourrissons exposés au VIH', en:'HIV-exposed infant follow-up'},
      {k:'arvp', fr:'Schémas ARV pédiatriques', en:'Paediatric ARV regimens'},
      {k:'arva', fr:'Schémas ARV adultes', en:'Adult ARV regimens'},
      {k:'sup',  fr:'Supervision', en:'Supervision'},
      {k:'men',  fr:'Mentorat', en:'Mentoring'}
    ],
    needs:[
      {k:'pc',   fr:'Ordinateur', en:'Computer'},
      {k:'prn',  fr:'Imprimante', en:'Printer'},
      {k:'a4',   fr:'Papier A4 (rames)', en:'A4 paper (reams)'},
      {k:'pen',  fr:'Stylos (bics)', en:'Pens'},
      {k:'note', fr:'Blocs-notes', en:'Notebooks'},
      {k:'run',  fr:'Run charts (projet CQI)', en:'Run charts (CQI project)'}
    ],
    src:[
      {k:'obs', fr:'Observé', en:'Observed'},
      {k:'doc', fr:'Document vu', en:'Document seen'},
      {k:'dec', fr:'Déclaré', en:'Declared'}
    ]
  }
};
/* the layout as it stands in the workbook — the administrator's edits included */
function dtaaLayoutNow(){
  var r = rowsOf('FORMS').filter(function(x){ return String(x.form_id) === DTAA_ID; })[0];
  if(!r) return DTAA_LAYOUT;
  try{
    var j = JSON.parse(String(r.layout||'') + String(r.layout2||'') + String(r.layout3||'') + String(r.layout4||''));
    return j && j.kind === 'dtaa' ? j : DTAA_LAYOUT;
  }catch(e){ return DTAA_LAYOUT; }
}
function dtaaPublishAs(status){
  return publishForm({id:DTAA_ID, title:DTAA_TITLE,
    subtitle:'District baseline assessment \u2014 Sections I\u2013IV',
    status:status, scope:'DISTRICT', fillers:'DISTRICT', by:'console',
    layout:dtaaLayoutNow()});
}
/* An instrument's status, from this editor, keeping its layout and its fillers:
     setFormStatus('DTAA-2026', 'DRAFT')   in development: tried in the admin's demo
                                           mode, shown on no live phone
     setFormStatus('DTAA-2026', 'OPEN')    live: filled in the field
     setFormStatus('DTAA-2026', 'CLOSED')  filling stops; read and export only */
function setFormStatus(formId, status){
  status = String(status || '').toUpperCase();
  if(['DRAFT','OPEN','CLOSED','ARCHIVED'].indexOf(status) < 0)
    throw new Error('status must be DRAFT, OPEN, CLOSED or ARCHIVED');
  var r = patch('FORMS', 'form_id', String(formId), {status:status, updated_at:new Date()});
  if(r === 'missing') throw new Error('no instrument ' + formId);
  Logger.log(formId + ' → ' + status);
  return {ok:true, id:formId, status:status};
}
function devDTAA(){ return setFormStatus(DTAA_ID, 'DRAFT'); }
function publishDTAA(){ var r = dtaaPublishAs('OPEN'); Logger.log(JSON.stringify(r)); return r; }
function reopenDTAA(){ return dtaaPublishAs('OPEN'); }
function closeDTAA(){ return dtaaPublishAs('CLOSED'); }
function archiveDTAA(){ return dtaaPublishAs('ARCHIVED'); }


/* ==================================================================
   ROUTINE REQUESTS                                          (v5.9.0)
   Created by a console account (SUPER / ADMIN) only. Sent to account types
   (SUPERVISOR, SITE, DISTRICT, SUPER), optionally narrowed to districts, or to
   named accounts. One answer per person; the sender accepts it or sends it back.
   ================================================================== */
function isConsole_(uid){
  var r = userRow(uid) || {};
  return ['SUPER','ADMIN'].indexOf(String(r['role'] || '').toUpperCase()) >= 0;
}
function reqFor_(req, row){
  if(!row) return false;
  var uid = String(row['user_id'] || '');
  if(scopeList(req.to_uids).indexOf(uid) >= 0) return true;
  var roles = scopeList(req.to_roles), role = String(row['role'] || '').toUpperCase();
  var dual = String(row['dual'] || '').toLowerCase() === 'true';
  var hit = roles.indexOf(role) >= 0 || (dual && (roles.indexOf('SUPERVISOR') >= 0 || roles.indexOf('SITE') >= 0));
  if(!hit) return false;
  var ds = scopeList(req.to_districts);
  if(!ds.length) return true;
  var mine = scopeList(row['districts']);
  if(!mine.length) return role === 'SUPER';          /* a regional console holds every district */
  return mine.some(function(d){ return ds.indexOf(d) >= 0; });
}
function reqOut_(r){
  return {id:String(r.req_id), title:String(r.title || ''), body:String(r.body || ''), type:String(r.type || 'text'),
          deadline:fmtDate(r.deadline), toRoles:scopeList(r.to_roles), toDistricts:scopeList(r.to_districts),
          toUids:scopeList(r.to_uids), status:String(r.status || 'OPEN'), by:String(r.created_by || ''),
          byUid:String(r.created_uid || ''), at:tms(r.created_at), updated:tms(r.updated_at)};
}
function ansOut_(r){
  return {id:String(r.answer_id), reqId:String(r.req_id || ''), uid:String(r.uid || ''), name:String(r.name || ''),
          value:String(r.value === undefined ? '' : r.value), comment:String(r.comment || ''), file:String(r.file_url || ''),
          status:String(r.status || 'SENT'), note:String(r.review_note || ''), reviewedBy:String(r.reviewed_by || ''),
          at:tms(r.answered_at), updated:tms(r.updated_at)};
}
function reqVisible(uid){
  var row = userRow(uid), con = isConsole_(uid);
  var reqs = rowsOf('REQUESTS').filter(function(r){
    if(!String(r.req_id || '') || String(r.status || '') === 'DELETED') return false;
    return con || String(r.created_uid || '') === uid || reqFor_(r, row);
  });
  var ids = {}; reqs.forEach(function(r){ ids[String(r.req_id)] = String(r.created_uid || ''); });
  var ans = rowsOf('REQ_ANSWERS').filter(function(a){
    var rid = String(a.req_id || '');
    if(!(rid in ids)) return false;
    return con || String(a.uid || '') === uid || ids[rid] === uid;
  });
  return {requests:reqs.map(reqOut_), answers:ans.map(ansOut_)};
}
/* A district page (DIST-…) belongs to its district; any other page to its facility. */
function recIn_(sc, r){
  if(sc.all) return true;
  var sid = String(r.site_id || '');
  if(sid.indexOf('DIST-') === 0){
    var e = rowsOf('FORM_ENTRIES').filter(function(x){ return String(x.entry_id) === String(r.entry_id); })[0] || {};
    return sc.districts.indexOf(String(e.district || '')) >= 0 || (!sc.districts.length && sc.regions.length > 0);
  }
  return siteIn(sc, sid);
}
/* Whoever holds the page's site in scope — the mentor, the Cordo/Major of the district,
   the facility, the district team for its district page — may move a recommendation
   to ongoing or resolved. The answers, the approval and the signatures stay as they are. */
function saveRecStatus(p, uid){
  var who = userRow(uid);
  if(!who) return {ok:false, refused:true, error:'unknown account'};
  var e = rowsOf('FORM_ENTRIES').filter(function(r){ return String(r.entry_id) === String((p && p.entryId) || ''); })[0];
  if(!e) return {ok:false, error:'unknown page'};
  var k = String(p.k || ''), item = String(p.item || '').slice(0, 60), st = String(p.st || '').toUpperCase();
  if(['a', 'v', 'plan'].indexOf(k) < 0 || !item) return {ok:false, error:'bad recommendation'};
  if(['OPEN', 'ONGOING', 'RESOLVED'].indexOf(st) < 0) return {ok:false, error:'bad status'};
  if(!recIn_(scopeFor(uid), {entry_id:e.entry_id, site_id:e.site_id}))
    return {ok:false, refused:true, error:'this page is outside your scope'};
  var id = String(e.entry_id) + '|' + k + '|' + item;
  upsert('REC_STATUS', 'rec_id', id, {rec_id:id, entry_id:String(e.entry_id), site_id:String(e.site_id || ''), k:k, item:item,
    status:st, note:String(p.note || '').slice(0, 1000), by_name:String(who['name'] || ''), uid:uid, at:new Date()});
  return {ok:true};
}
function saveRequest(p, uid){
  if(!isConsole_(uid)) return {ok:false, refused:true, error:'only a console account can send a request'};
  var id = String((p && p.id) || '').trim();
  if(!id || !String(p.title || '').trim()) return {ok:false, error:'no request id or title'};
  var prev = rowsOf('REQUESTS').filter(function(r){ return String(r.req_id) === id; })[0];
  var by = userRow(uid) || {};
  upsert('REQUESTS', 'req_id', id, {
    req_id:id, title:String(p.title || '').slice(0, 300), body:String(p.body || '').slice(0, 3000),
    type:['text','number','yn','photo'].indexOf(String(p.type)) >= 0 ? String(p.type) : 'text',
    /* a leading apostrophe keeps the day as text: a sheet date would come back a day early in GMT */
    deadline:p.deadline ? "'" + String(p.deadline).slice(0, 10) : '', to_roles:(p.toRoles || []).join(','), to_districts:(p.toDistricts || []).join(','),
    to_uids:(p.toUids || []).join(','), status:['OPEN','CLOSED','DELETED'].indexOf(String(p.status)) >= 0 ? String(p.status) : 'OPEN',
    created_by:prev ? prev.created_by : String(by['name'] || ''), created_uid:prev ? prev.created_uid : uid,
    created_at:prev ? prev.created_at : new Date(), updated_at:new Date()});
  return {ok:true, id:id};
}
function saveReqAnswer(p, uid){
  var rid = String((p && p.reqId) || '');
  var req = rowsOf('REQUESTS').filter(function(r){ return String(r.req_id) === rid; })[0];
  if(!req) return {ok:false, error:'unknown request'};
  if(String(p.uid || '') !== uid) return {ok:false, refused:true, error:'an answer is sent by its own author'};
  if(String(req.status || '') !== 'OPEN') return {ok:false, refused:true, error:'request is ' + String(req.status).toLowerCase()};
  if(!reqFor_(req, userRow(uid))) return {ok:false, refused:true, error:'this request is not addressed to you'};
  var id = rid + '-' + uid;
  var prev = rowsOf('REQ_ANSWERS').filter(function(r){ return String(r.answer_id) === id; })[0];
  var url = p.photo ? saveFile(p.photo, 'REQ_' + id) : (prev ? String(prev.file_url || '') : '');
  if(String(url).indexOf('ERR:') === 0) return {ok:false, error:url};
  upsert('REQ_ANSWERS', 'answer_id', id, {
    answer_id:id, req_id:rid, uid:uid, name:String((userRow(uid) || {})['name'] || p.name || ''),
    value:String(p.value === undefined ? '' : p.value).slice(0, 2000), comment:String(p.comment || '').slice(0, 2000),
    file_url:url, status:'SENT', review_note:'', reviewed_by:'',
    answered_at:p.at ? new Date(Number(p.at)) : new Date(), updated_at:new Date()});
  return {ok:true, id:id, file:url};
}
function reviewReqAnswer(p, uid){
  var a = rowsOf('REQ_ANSWERS').filter(function(r){ return String(r.answer_id) === String((p && p.id) || ''); })[0];
  if(!a) return {ok:false, error:'unknown answer'};
  var req = rowsOf('REQUESTS').filter(function(r){ return String(r.req_id) === String(a.req_id); })[0] || {};
  if(!isConsole_(uid) && String(req.created_uid || '') !== uid) return {ok:false, refused:true, error:'only the sender reviews an answer'};
  var st = String(p.status || '').toUpperCase();
  if(['ACCEPTED','RETURNED'].indexOf(st) < 0) return {ok:false, error:'bad status'};
  patch('REQ_ANSWERS', 'answer_id', String(a.answer_id), {status:st, review_note:String(p.note || '').slice(0, 1000),
    reviewed_by:String((userRow(uid) || {})['name'] || ''), updated_at:new Date()});
  return {ok:true};
}

export function configure(env){
  TOKEN = String(env.TOKEN || '');
  DASH_TOKEN = String(env.DASH_TOKEN || '');
  MON_NOM = String(env.ADMIN_NAME || '');
  MON_TELEPHONE = String(env.ADMIN_PHONE || '');
  if(env.API_BASE) API_BASE = String(env.API_BASE);
}
export function freshRequest(){ _SS = null; freshCaches(); }
export {merge3};
export const FN = {activerAdmin, activerAdmin2, etatDesComptes, scopeList, gradeOf, remplirSites, rowOfSite, setup, backfillScope, scopeFor, siteIndex, districtRegion, districtIn, siteIn, minePull, authorOf, userInScope, ensureSlots, addMissingColumns, driveFolder, sheet, headerMap, upsert, patch, saveFile, doPost, freshCaches, doGet, mergeAccounts, repoint, repointRaw, sixDigits, assignSlot, recodeSlot, releaseSlot, pinSalt, pinDigest, pinSet, pinVerify, claimSlot, nouveauCodeAdmin, rowsOf, rowsTail, tms, fmtDate, reviveVisit, reviveCycle, flatAnswer, withReset, json, userRow, saveUser, narrowWrite, roleRequest, roleGrant, scopeSet, visitRow_, penSet, penReq, roleRevoke, setUserFlags, userRows, saveSiteReq, saveVisit, claimedVisitRows, liveVisitRows, markConflicts, resolveConflict, deleteRowsWhere, writeAnswers, saveSites, saveThread, saveMessage, saveQuestions, publishQuestions, saveCycle, saveAudit, round1, beforeReset, getSetting, setSetting, remiseAZero, remiseAZeroAvecComptes, startFresh, startFreshIncludingUsers, doReset, clearRows, repairUsers, headerReport, seedFromApp, dashNamesOn, dashCodes, dashLate, dashRegister, dashPayload, visitScores, visitFill, dashAtlas, dashAhd, publishForm, saveFormEntry, contentHash, voidSignatures, approveFormEntry, saveSyncReport, deleteFormEverywhere, deleteFormEntry, signForm, writeSignature, hasBoth, publishFM_FY27, setFMPeople, setFMOfficers, setFMPrinters, closeFM_FY27, archiveFM_FY27, publishAHD, closeAHD, archiveAHD, dtaaLayoutNow, dtaaPublishAs, setFormStatus, devDTAA, publishDTAA, reopenDTAA, closeDTAA, archiveDTAA, isConsole_, reqFor_, reqOut_, ansOut_, reqVisible, saveRequest, saveReqAnswer, reviewReqAnswer, recIn_, saveRecStatus};

/* Three-way merge of one page's answers (v6). B: what the sender started from,
   S: what is stored, C: what the sender has now. Objects are merged key by key;
   anything else (a value, a list) is one answer. The same function is in index.html. */
function merge3(B, S, C, who, other){
  var cf = [], at = Date.now();
  var isObj = function(x){ return !!x && typeof x === 'object' && !Array.isArray(x); };
  var eq = function(a, b){ return JSON.stringify(a) === JSON.stringify(b); };
  function m(b, s, c, path){
    if(isObj(c) && (isObj(s) || s === undefined) && (isObj(b) || b === undefined)){
      b = b || {}; s = s || {};
      var o = {}, keys = {};
      [b, s, c].forEach(function(x){ Object.keys(x).forEach(function(k){ keys[k] = 1; }); });
      Object.keys(keys).forEach(function(k){
        if(!path && k === '_cf') return;
        var v = m(b[k], s[k], c[k], path ? path + '.' + k : k);
        if(v !== undefined) o[k] = v;
      });
      return o;
    }
    if(eq(c, b)) return s;
    if(eq(s, b) || eq(s, c)) return c;
    cf.push({p:path, was:s === undefined ? null : s, now:c === undefined ? null : c, by:who, over:other, at:at});
    return c;
  }
  var out = m(B || {}, S || {}, C || {}, '');
  var seen = {}, all = [].concat((S || {})._cf || [], (C || {})._cf || [], cf).filter(function(x){
    var k = JSON.stringify(x); if(seen[k]) return false; seen[k] = 1; return true; });
  if(all.length) out._cf = all.slice(-30);
  return out;
}

/* v6.1 — a phone signed in with a PIN it holds asks for its device key. An account
   with a PIN on the server is checked as always (throttled). An account WITHOUT one
   takes the PIN this phone holds: it was set on that phone before PINs were kept on
   the server. Never overwrites a PIN that is there. */
function pinKey(p){
  var id = String(p.uid || ''), pin = String(p.pin || '').trim();
  var cur = userRow(id);
  if(!cur) return {ok:true, valid:false, unknown:true};   /* the phone re-sends the enrolment, then asks again */
  if(String(cur['pin_hash'] || '')) return pinVerify({uid:id, pin:pin});
  if(!/^[0-9]{4,8}$/.test(pin)) return {ok:true, valid:false};
  var ush = sheet('USERS');
  if(headerMap(ush)['pin_hash'] === undefined) addMissingColumns(ush, TABS.USERS);
  var salt = pinSalt();
  narrowWrite(id, {pin_hash:pinDigest(pin, salt), pin_salt:salt, pin_fail:0, pin_fail_at:'', updated_at:new Date()});
  saveAudit({id:'PK-'+new Date().getTime(), ts:new Date().getTime(), user:String(cur['name']||''), uid:id,
    action:'PIN_CARRY', entity:'user', detail:'PIN kept on the phone copied to the account (first device key)'});
  return {ok:true, valid:true, carried:true, name:String(cur['name']||''), role:String(cur['role']||'')};
}
