/* ============================================================================
   AUS Degree Planner — degree plan module
   Data: AUS Undergraduate Catalog 2026–2027, BSCoE (pp. 123–124, course
   descriptions pp. 170+). Prerequisites hand-checked against the catalog text.
   ========================================================================== */
(function(){
  "use strict";

  const DATA = JSON.parse(document.getElementById("appdata").textContent);
  const DEGREES = Object.assign({}, DATA.degrees, DATA.doubles || {});
  let DEG = DEGREES[Object.keys(DATA.degrees)[0]];
  const CAT = DATA.catalog;
  const AREAS = DATA.areas;
  const INDEX = DATA.index;
  const KEY = "aus.plan.v3";
  const MAX_CH = 19;

  /* ---------------- dom helpers ---------------- */
  const $  = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));

  /* ---------------- tiny accessors ---------------- */
  const titleOf = c => (CAT[c] && CAT[c].t) || (INDEX[c] && INDEX[c][0]) || c;
  const crOf = c => (CAT[c] ? CAT[c].cr : (INDEX[c] ? INDEX[c][1] : 3));
  // Free electives come from the catalog index, which only carries a parsed
  // prerequisite list; normalise both sources to one record shape.
  function recOf(code){
    if(CAT[code]) return CAT[code];
    const ix = INDEX[code];
    if(!ix) return {t:code, cr:3, d:"", r:[]};
    return {t:ix[0], cr:ix[1], d:"", r:(ix[2] ? [["pre", ix[2]]] : []), index:true};
  }
  // Some courses exist under two numbers; the catalogue says "equivalent to".
  // Only one of them is ever scheduled, so plans always use the live code.
  const ALIAS = {"CMP 213":"MTH 213"};
  const canon = c => ALIAS[c] || c;
  const termIndexOf = id => DEG.terms.findIndex(t => t.id === id);
  // position -1 means "credited by transfer", and a stale index can survive a
  // degree switch - neither may crash the course sheet
  const tLabel = (i, fallback) => (DEG.terms[i] ? DEG.terms[i].label : (fallback || "an earlier semester"));
  const termById = id => DEG.terms[termIndexOf(id)];
  const isMje = c => DEG.core.indexOf(c) === -1 && DEG.ien.indexOf(c) === -1 &&
                     DEG.gerFixed.indexOf(c) === -1 &&
                     (DEG.mje.core.indexOf(c) > -1 || DEG.mje.breadth.indexOf(c) > -1);
  /* ---------------- term offerings (Banner snapshots) ----------------
     f = Fall 2026, s = Spring 2027, u = Summer 2026 (I+II). A 1 means at
     least one section was published that season. Absent course = no data,
     and no data never raises a flag. */
  const OFFER = DATA.offer || {};
  const RECENT = DATA.recent || {};
  const RECENT_LABEL = (() => {
    const m = DATA.recentTerms || {};
    return {202720:"Spring 2027",202710:"Fall 2026",202640:"Summer II 2026",202630:"Summer I 2026",
            202620:"Spring 2026",202610:"Fall 2025",202540:"Summer II 2025",202530:"Summer I 2025"};
  })();
  const OFFER_SAMPLED = DATA.offerSampled || [];
  const sampledText = () => OFFER_SAMPLED.length
    ? OFFER_SAMPLED.length + " terms (" + OFFER_SAMPLED[0] + " – " + OFFER_SAMPLED[OFFER_SAMPLED.length - 1] + ")"
    : "the sampled terms";
  const SEASON_OF = {Fall:"f", Spring:"s", Summer:"u"};
  const SEASON_NAME = {f:"Fall", s:"Spring", u:"Summer"};
  const seasonOf = id => { const t = termById(id); return t ? (SEASON_OF[t.season] || null) : null; };
  const offerOf = code => OFFER[code] || null;
  function offeredIn(code, termId){
    const o = OFFER[code], sn = seasonOf(termId);
    if(!o || !sn) return null;
    return !!o[sn];
  }
  const seasonsRan = o => ["f","s","u"].filter(k => o[k]).map(k => SEASON_NAME[k]);

  // category colour = what the course *is*; warm colours are reserved for problems
  const DOT = {core:"#3d5a80", ien:"#3d5a80", ger:"#1f6b62", "ger-area":"#1f6b62",
               "mje-core":"#6b3a63", "mje-breadth":"#6b3a63", free:"#7d6b47",
               minor:"#1f7c99", se:"#3d6b3a", conc:"#3d6b3a", aiml:"#6b6b2f"};

  function primaryArea(code){
    for(const a of DEG.areaOrder){ if((AREAS[a] || []).indexOf(code) > -1) return a; }
    return null;
  }
  /* A fixed general-education course may have an approved alternative: the BSEE
     accepts CHM 101 + CHM 101L or BIO 101 + BIO 101L (catalogue p.131). Each
     gerAlt group is [default, alternative, ...]. A placed alternative fills the
     same slot as the default; when both are placed the default holds the slot
     and the other one is an ordinary free elective, so the slot counts once. */
  function gerAltGroups(){ return (DEG.gerAlt || []).filter(g => Array.isArray(g) && g.length > 1); }
  function gerAltGroup(code){
    for(const g of gerAltGroups()) if(g.indexOf(code) > -1) return g;
    return [code];
  }
  // the placed code that fills this fixed slot (default first), or null
  function gerSlotPlaced(code){
    const pos = placements();
    for(const c of gerAltGroup(code)) if(pos.has(c)) return c;
    return null;
  }
  // an alternative is shadowed when an earlier member of its group is placed
  function gerAltShadowed(code){
    const g = gerAltGroup(code);
    if(g.length < 2 || g[0] === code) return false;
    const pos = placements();
    for(let i = 0; i < g.indexOf(code); i++) if(pos.has(g[i])) return true;
    return false;
  }
  // true for a fixed GER course, and for the alternative while it fills the slot
  function isGerFixed(code){
    return (DEG.gerFixed.indexOf(code) > -1 || gerAltGroup(code).length > 1) && !gerAltShadowed(code);
  }
  // every code that belongs to a fixed GER slot, alternatives included
  function gerFixedCodes(){
    const out = DEG.gerFixed.slice();
    for(const g of gerAltGroups()) for(const c of g) if(out.indexOf(c) < 0) out.push(c);
    return out;
  }
  function bucketOf(code){
    if(DEG.core.indexOf(code) > -1) return "core";
    if(DEG.ien.indexOf(code) > -1) return "ien";
    if(isGerFixed(code)) return "core";   // required by the program, not chosen
    if(DEG.mje.core.indexOf(code) > -1) return "mje-core";
    if(DEG.mje.breadth.indexOf(code) > -1) return "mje-breadth";
    if(S.gerAny[code]) return "ger-area";
    if(primaryArea(code)) return "ger-area";
    return "free";
  }
  function bucketLabel(code){
    const b = bucketOf(code);
    if(b === "core") return isGerFixed(code)
      ? "Required course — general education" : "Major requirement";
    if(b === "ien") return "Innovation & entrepreneurship";
    if(b === "ger") return "General education";
    if(b === "mje-core") return "Major elective · core list";
    if(b === "mje-breadth") return "Major elective · breadth list";
    if(b === "ger-area"){
      if(!primaryArea(code)) return "GER core · any area";
      return "GER core · " + DEG.areas[primaryArea(code)].short;
    }
    const mn = minorNow();
    if(mn && isMinorCourse(code)) return "Minor · " + mn.name;
    return "Free elective";
  }
  function bucketPill(code){
    const b = bucketOf(code);
    if(b === "mje-core" || b === "mje-breadth") return "m";
    if(b === "ger" || b === "ger-area") return "g";
    if(b === "free") return "f";
    return "";
  }

  /* ---------------- state ----------------
     One plan per degree id, so a second program only needs a new entry in
     DATA.degrees — nothing else in this file changes. */
  function freshTerms(deg){
    const terms = {};
    for(const t of deg.terms) terms[t.id] = [];
    return terms;
  }
  function freshTransfers(){
    const t = {};
    for(const id in DEGREES) t[id] = [];
    return t;
  }
  function freshState(){
    const plans = {}, transfers = {}, minors = {}, concs = {}, notes = {}, autoMinor = {}, retakes = {}, grades = {};
    for(const id in DEGREES){
      plans[id] = freshTerms(DEGREES[id]); transfers[id] = []; minors[id] = null; concs[id] = null; notes[id] = {};
      autoMinor[id] = null; retakes[id] = {}; grades[id] = {};
    }
    const gerAny = {};
    for(const id in DEGREES) gerAny[id] = {};
    return {v:7, degree:Object.keys(DEGREES)[0], plans:plans, transfers:transfers, minors:minors, concs:concs,
            notes:notes, autoMinor:autoMinor, retakes:retakes, grades:grades, showSummer:false, gerAny:gerAny};
  }
  function loadState(){
    try{
      const raw = localStorage.getItem(KEY);
      if(!raw) return freshState();
      const d = JSON.parse(raw);
      if(!d || typeof d !== "object" || !d.plans || typeof d.plans !== "object") return freshState();
      const plans = {};
      for(const id in DEGREES){
        const src = d.plans[id];
        const terms = {};
        for(const t of DEGREES[id].terms){
          const arr = src && src[t.id];
          terms[t.id] = Array.isArray(arr)
            ? arr.filter(c => typeof c === "string" && (CAT[c] || INDEX[c]))
            : [];
        }
        plans[id] = terms;
      }
      const transfers = {};
      for(const id in DEGREES){
        const src = (d.transfers && d.transfers[id]);
        const list = Array.isArray(src) ? src : [];
        transfers[id] = list.map(x => {
          if(!x || typeof x !== "object") return null;
          const note = (typeof x.note === "string") ? x.note : "";
          if(typeof x.code === "string" && x.code && (CAT[x.code] || INDEX[x.code])){
            return {code:x.code, note:note};
          }
          if((!x.code || x.code === null) && typeof x.label === "string" && x.label.trim()){
            return {code:null, label:x.label.trim(), cr:Math.max(1, Math.min(6, Number(x.cr) || 3)), note:note};
          }
          return null;
        }).filter(Boolean);
      }
      // a course credited by transfer must not also sit in a semester
      for(const id in DEGREES){
        const tr = new Set(transfers[id].filter(x => x.code).map(x => x.code));
        for(const t of DEGREES[id].terms) plans[id][t.id] = plans[id][t.id].filter(c => !tr.has(c));
      }
      const degree = (d.degree && DEGREES[d.degree]) ? d.degree : Object.keys(DEGREES)[0];
      const minors = {}, concs = {};
      const known = DATA.minors || {};
      for(const id in DEGREES){
        const mid = d.minors && d.minors[id];
        minors[id] = (mid && known[mid]) ? mid : null;
        const cid = d.concs && d.concs[id];
        const cknown = DEGREES[id].concs || {};
        concs[id] = (cid && cknown[cid]) ? cid : null;
      }
      const autoMinor = {}; const retakes = {}; const grades = {};
      const GRADE_OK = {"A":1,"A-":1,"B+":1,"B":1,"B-":1,"C+":1,"C":1,"C-":1,"D+":1,"D":1,"F":1,"W":1,"I":1,"P":1};
      for(const id in DEGREES){
        const rec = d.autoMinor && d.autoMinor[id];
        const codes = rec && Array.isArray(rec.codes) ? rec.codes : [];
        autoMinor[id] = (rec && rec.id && minors[id] === rec.id)
          ? {id:rec.id, codes:codes.filter(c => typeof c === "string" && (CAT[c] || INDEX[c]))}
          : null;
        const dt = DEGREES[id].terms, dpos = {};
        for(let i = 0; i < dt.length; i++){
          for(const c of (plans[id][dt[i].id] || [])) if(dpos[c] === undefined) dpos[c] = i;
        }
        // a retake only makes sense in a term strictly after the course itself;
        // anything else (old builds, hand-edited storage) is dropped on load
        const rsrc = d.retakes && d.retakes[id];
        const rout = {};
        if(rsrc && typeof rsrc === "object" && !Array.isArray(rsrc)){
          for(const c in rsrc){
            if(dpos[c] === undefined || !Array.isArray(rsrc[c])) continue;
            const out = [];
            for(const tid of rsrc[c]){
              const ti = dt.findIndex(t => t.id === tid);
              if(ti > dpos[c] && out.indexOf(tid) < 0) out.push(tid);
            }
            if(out.length) rout[c] = out;
          }
        }
        retakes[id] = rout;
        // one grade per course, only for courses in the plan and only values
        // from the AUS scale (W/I/P are recorded but carry no grade points)
        const gsrc = d.grades && d.grades[id];
        const gout = {};
        if(gsrc && typeof gsrc === "object" && !Array.isArray(gsrc)){
          for(const c in gsrc){
            if(dpos[c] !== undefined && typeof gsrc[c] === "string" &&
               Object.prototype.hasOwnProperty.call(GRADE_OK, gsrc[c])) gout[c] = gsrc[c];
          }
        }
        grades[id] = gout;
      }
      const notes = {};
      for(const id in DEGREES){
        const src2 = (d.notes && d.notes[id]) || {};
        const out = {};
        for(const k in src2){
          if(typeof src2[k] === "string" && src2[k].trim()) out[k] = src2[k].slice(0, 1200);
        }
        notes[id] = out;
      }
      const gerAny = {};
      for(const id in DEGREES){
        const src3 = (d.gerAny && d.gerAny[id]) || {};
        const out = {};
        for(const k in src3) if(src3[k]) out[k] = 1;
        gerAny[id] = out;
      }
      return {v:7, degree:degree, plans:plans, transfers:transfers, minors:minors, concs:concs, notes:notes,
              autoMinor:autoMinor, retakes:retakes, grades:grades, showSummer:!!d.showSummer, gerAny:gerAny};
    }catch(e){
      // never silently throw a saved plan away: keep the raw text so it can be recovered
      let raw = null;
      try{ raw = localStorage.getItem(KEY); }catch(e2){}
      if(raw){
        try{ localStorage.setItem(KEY + ".corrupt", raw); }catch(e3){}
        try{ localStorage.setItem(KEY + ".corrupt.at", new Date().toISOString()); }catch(e3){}
        window.__planRestoreFailed = true;
      }
      return freshState();
    }
  }
  const STATE = loadState();
  DEG = DEGREES[STATE.degree];
  const S = {
    get terms(){ return STATE.plans[STATE.degree]; },
    get transfers(){ return STATE.transfers[STATE.degree]; },
    get notes(){ return STATE.notes[STATE.degree] || (STATE.notes[STATE.degree] = {}); },
    get gerAny(){ return STATE.gerAny[STATE.degree] || (STATE.gerAny[STATE.degree] = {}); },
    get retakes(){ return STATE.retakes[STATE.degree] || (STATE.retakes[STATE.degree] = {}); },
    get grades(){ return STATE.grades[STATE.degree] || (STATE.grades[STATE.degree] = {}); }
  };
  function noteOf(code){ return S.notes[canon(code)] || ""; }
  function saveNote(code, text){
    code = canon(code);
    const t = (text || "").slice(0, 1200);
    if(t.trim()) S.notes[code] = t; else delete S.notes[code];
    save();
  }
  const UI = {drawer:null, modal:null, page:"plan"};

  function save(){
    try{
      localStorage.setItem(KEY, JSON.stringify({v:6, degree:STATE.degree, plans:STATE.plans,
        transfers:STATE.transfers, minors:STATE.minors, concs:STATE.concs, notes:STATE.notes,
        autoMinor:STATE.autoMinor, retakes:STATE.retakes, grades:STATE.grades, showSummer:!!STATE.showSummer, gerAny:STATE.gerAny}));
    }
    catch(e){ /* private mode: session only */ }
  }
  function placements(){
    const m = new Map();
    for(const t of S.transfers) if(t.code) m.set(t.code, -1);   // -1 = credited before the plan starts
    DEG.terms.forEach((t, i) => { for(const c of (S.terms[t.id] || [])) if(!m.has(c)) m.set(c, i); });
    return m;
  }
  const isTransferred = code => S.transfers.some(t => t.code === code);
  // A transfer is either mapped to a catalog course (t.code) or a generic block
  // of credit that can only count as a free elective (t.label + t.cr).
  const xferCr = t => t.code ? crOf(t.code) : (Number(t.cr) || 3);
  const xferLabel = t => t.code ? titleOf(t.code) : (t.label || "Transfer credit");
  const genericCr = () => S.transfers.filter(t => !t.code).reduce((s, t) => s + xferCr(t), 0);
  function creditsOf(id){ return (S.terms[id] || []).reduce((s, c) => s + crOf(c), 0); }
  // retakes sit outside the degree total but still occupy the semester
  function retakeCr(id){
    let n = 0;
    for(const c in S.retakes) if((S.retakes[c] || []).indexOf(id) > -1) n += crOf(c);
    return n;
  }
  function hoursOf(id){ return creditsOf(id) + retakeCr(id); }
  function placedCodes(){ return Array.from(placements().keys()); }

  /* ---------------- requirements engine ---------------- */
  // A requirement clause is [kind, [codes]]. "pre" = one of the codes must sit in an
  // earlier term; "co" = one of them must sit in the same term or earlier.
  function clauseStatus(kind, group, idx, pos){
    const hits = group.filter(c => pos.has(c));
    const before = group.filter(c => pos.has(c) && pos.get(c) < idx);
    const same = group.filter(c => pos.has(c) && pos.get(c) === idx);
    if(kind === "pre"){
      if(before.length) return {ok:true, code:before[0], where:pos.get(before[0])};
      if(same.length) return {ok:false, code:same[0], where:idx, sameTerm:true};
      if(hits.length) return {ok:false, code:hits[0], where:pos.get(hits[0]), later:true};
      return {ok:false, code:null};
    }
    if(before.length || same.length) return {ok:true, code:(before[0] || same[0]), where:pos.get(before[0] || same[0])};
    if(hits.length) return {ok:false, code:hits[0], where:pos.get(hits[0]), later:true};
    return {ok:false, code:null};
  }

  /* Major-elective sub-rules that come from the catalogue alongside the 12/15 ch
     minimum. mje.nonEle lists courses outside the department, of which only
     mje.nonEleMax may count (BSEE p.132: one). mje.dscMin is the minimum DSC
     credit inside the elective quota (BSDSC p.95: 9 of the 15 ch). Both are
     course/credit counts on the placed major electives, read by the issues
     engine and by the Major electives card. */
  function mjeRuleStats(mjePlaced){
    const mje = DEG.mje || {};
    const placed = mjePlaced || Array.from(placements().keys()).filter(isMje);
    const out = {placed:placed.length};
    if(Array.isArray(mje.nonEle) && mje.nonEle.length && mje.nonEleMax != null){
      const list = placed.filter(c => mje.nonEle.indexOf(c) > -1);
      out.nonEle = {list:list, count:list.length, max:Number(mje.nonEleMax)};
    }
    if(mje.dscMin != null){
      const list = placed.filter(c => /^DSC\s/.test(c));
      out.dsc = {list:list, cr:list.reduce((s, c) => s + crOf(c), 0), min:Number(mje.dscMin)};
    }
    return out;
  }

  function computeIssues(){
    const pos = placements();
    const out = [];
    const gp = planGhosts();
    const anyGhosts = ghostTotal(gp) > 0;
    for(const t of DEG.terms){
      const idx = termIndexOf(t.id);
      const codes = S.terms[t.id] || [];
      for(const code of codes){
        if(offeredIn(code, t.id) === false){
          const ran = seasonsRan(offerOf(code));
          out.push({term:t.id, code:code, lvl:"warn", kind:"offer",
            msg:"not offered in " + SEASON_NAME[seasonOf(t.id)] + " — " +
              (ran.length ? "it ran in " + ran.join(" and ") + " in the sampled terms"
                          : "no section in Fall 2026, Spring 2027 or Summer 2026")});
        }
        // recOf covers courses that have no full catalogue record but do have a
        // prerequisite list in the course index - those were never checked before.
        const rec = recOf(code);
        if(!rec.r || !rec.r.length) continue;
        rec.r.forEach(([kind, group]) => {
          const st = clauseStatus(kind, group, idx, pos);
          if(st.ok) return;
          let msg;
          if(kind === "pre"){
            if(st.sameTerm) msg = "needs " + st.code + " completed before it, but " + st.code + " is in the same semester";
            else if(st.later) msg = "needs " + st.code + " before it, but " + st.code + " is in " + tLabel(st.where);
            else msg = "needs " + group.join(" or ") + " first — not in the plan";
          }else{
            if(st.later) msg = "needs " + st.code + " no later than this semester, but " + st.code + " is in " + tLabel(st.where);
            else msg = "needs " + group.join(" or ") + " in this semester or earlier — not in the plan";
          }
          out.push({term:t.id, code:code, lvl:"warn", msg:msg});
        });
      }
      const cr = hoursOf(t.id);
      // each term has its own cap: summer is 9 ch, a normal semester 19
      const cap = t.cap || (t.season === "Summer" ? 9 : MAX_CH);
      if(cr > cap) out.push({term:t.id, code:null, lvl:"error", msg:cr + " credit hours — over the " + cap + " ch cap"});
      else if(cr > 0 && cr < 12 && !anyGhosts && t.season !== "Summer")
        out.push({term:t.id, code:null, lvl:"info", msg:cr + " credit hours — under the 12 ch full-time minimum"});
    }
    const seen = {};
    for(const t of DEG.terms) for(const c of (S.terms[t.id] || [])) (seen[c] = seen[c] || []).push(t.id);
    for(const c in seen) if(seen[c].length > 1){
      out.push({term:seen[c][1], code:c, lvl:"error", msg:"placed in " + seen[c].length + " semesters — a course can only count once"});
    }
    // major-elective sub-rules: too many non-ELE courses (BSEE), or a DSC minimum
    // the remaining elective slots can no longer reach (BSDSC). Plan-level issues:
    // no term and no single course is at fault.
    const mrs = mjeRuleStats();
    if(mrs.nonEle && mrs.nonEle.count > mrs.nonEle.max){
      const n = mrs.nonEle;
      out.push({term:null, code:null, lvl:"warn", kind:"mje",
        msg:n.count + " non-ELE courses among the major electives (" + n.list.join(", ") + ") — " + DEG.short +
            " allows only " + (n.max === 1 ? "one" : n.max) + " non-ELE course" + (n.max === 1 ? "" : "s") +
            "; drop or replace the extra to stay within the rule"});
    }
    if(mrs.dsc && mrs.placed && mrs.dsc.cr < mrs.dsc.min){
      // every unfilled major-elective slot can still take one 3-ch DSC course
      const reach = mrs.dsc.cr + 3 * (gp.mje || 0);
      if(reach < mrs.dsc.min){
        out.push({term:null, code:null, lvl:"warn", kind:"mje",
          msg:mrs.dsc.cr + " of " + mrs.dsc.min + " ch in DSC-coded major electives — at least " + mrs.dsc.min +
              " ch of the " + DEG.mje.total + " ch must be DSC courses"});
      }
    }
    return out;
  }

  function computeProgress(){
    const pos = placements();
    const placed = Array.from(pos.keys());
    // "core" = every course the program requires of you, including the fixed
    // general-education courses (writing, physics, maths, chemistry). Only the
    // GER areas you pick from are excluded.
    const coreSet = DEG.core.concat(DEG.gerFixed.filter(c => DEG.core.indexOf(c) === -1));
    // a fixed course with an approved alternative is done when either code is on
    // the plan, and the slot is counted once even if both are placed
    const coreDone = coreSet.filter(c => pos.has(c) || gerAltGroup(c).some(a => a !== c && pos.has(a)));

    const mjePlaced = placed.filter(isMje);
    // Each major's elective rule has to be satisfied in its own right. A course
    // that sits on both lists may count for both majors (that is the AUS rule),
    // but within one major it is only ever counted once.
    function groupProgress(g){
      const coreList = new Set(g.core || []), brList = new Set(g.breadth || []);
      let coreCr = 0, brCr = 0;
      for(const c of mjePlaced){
        const inCore = coreList.has(c), inBr = brList.has(c);
        if(!inCore && !inBr) continue;
        if(inCore && (coreCr < g.coreMin || !inBr)) coreCr += crOf(c);
        else brCr += crOf(c);
      }
      const coreCounted = Math.min(coreCr, g.total);
      const breadthCounted = Math.min(brCr, g.breadthMax || 0, Math.max(0, g.total - coreCounted));
      return {coreCr:coreCr, brCr:brCr, coreCounted:coreCounted, breadthCounted:breadthCounted,
              counted:Math.min(g.total, coreCounted + breadthCounted)};
    }
    const mjeGroups = (DEG.mje.groups && DEG.mje.groups.length)
      ? DEG.mje.groups
      : [Object.assign({id:"self", label:DEG.name, short:DEG.short}, DEG.mje)];
    const mjeDetail = mjeGroups.map(g => Object.assign({label:g.short || g.name, total:g.total, coreMin:g.coreMin, breadthMax:g.breadthMax}, groupProgress(g)));
    // the headline figure is DISTINCT credits: shared electives are only counted once
    const mjeDistinct = mjePlaced.reduce((s, c) => s + crOf(c), 0);
    const mjeCounted = Math.min(DEG.mje.total, mjeDistinct);
    const coreCounted = mjeDetail.reduce((s, g) => s + g.coreCounted, 0);
    const breadthCounted = mjeDetail.reduce((s, g) => s + g.breadthCounted, 0);
    const coreCr = mjeDetail.reduce((s, g) => s + g.coreCr, 0);
    const brCr = mjeDetail.reduce((s, g) => s + g.brCr, 0);
    const mjeOverflow = Math.max(0, coreCr + brCr - mjeCounted);

    const areaPlaced = {};
    for(const a of DEG.areaOrder) areaPlaced[a] = [];
    let areaCr = 0;
    for(const c of placed){
      const a = primaryArea(c);
      if(a){ areaPlaced[a].push(c); areaCr += crOf(c); }
    }
    const areasDone = DEG.areaOrder.filter(a => areaPlaced[a].length > 0).length;
    const extraAreaDone = areaCr >= 15;

    const freeBase = placed.filter(c => bucketOf(c) === "free").reduce((s, c) => s + crOf(c), 0);
    const freeCr = freeBase + mjeOverflow + genericCr();
    const total = placed.reduce((s, c) => s + crOf(c), 0) + genericCr();
    const transferCr = S.transfers.reduce((s, t) => s + xferCr(t), 0);

    return {
      total:total, transferCr:transferCr, coreDone:coreDone.length, coreAll:coreSet.length,
      mjeCounted:mjeCounted, coreListCr:coreCounted, breadthCr:breadthCounted, mjeDetail:mjeDetail,
      mjeRules:mjeRuleStats(mjePlaced),
      areaPlaced:areaPlaced, areasDone:areasDone, extraAreaDone:extraAreaDone, areaCr:areaCr,
      freeCr:freeCr, issues:computeIssues()
    };
  }

  /* ---------------- minors ---------------- */
  const MINORS = DATA.minors || {};
  // A stored minor is normally an id string, but an older build could leave the
  // whole record ({id:"acm"}) behind, and a plan saved against a catalogue that
  // has since dropped a minor can carry an id this build cannot resolve. Read
  // the entry defensively so the picker can always offer a remove control.
  const minorIdOf = v => (typeof v === "string") ? v
                    : (v && typeof v.id === "string") ? v.id : null;
  // A minor whose catalogue rule depends on the student's degree carries a
  // `variants` map: one entry per degree id (e.g. "cpe") plus a "*" fallback.
  // A double major inherits the variant of any of its parts, so cpe+cs and
  // cpe+mth read the computer-engineering rule. Resolved fresh on every call
  // (never cached) so a degree switch re-reads the variant.
  const minorVariantOf = m => {
    if(!m || !m.variants) return null;
    const deg = DEGREES[STATE.degree];
    const keys = [STATE.degree].concat((deg && deg.parts) || []);
    for(const k of keys) if(m.variants[k]) return m.variants[k];
    return m.variants["*"] || null;
  };
  const minorById = v => {
    const id = minorIdOf(v);
    const base = (id && MINORS[id]) || null;
    if(!base) return null;
    const variant = minorVariantOf(base);
    return variant ? Object.assign({}, base, variant) : base;
  };
  const minorIdNow = () => minorIdOf(STATE.minors[STATE.degree]);
  const minorRawNow = () => STATE.minors[STATE.degree] || null;
  const minorNow = () => minorById(STATE.minors[STATE.degree]);

  /* ---- minor prerequisite courses the degree does not cover ----------------
     A minor's required courses can have catalogue prerequisites that the degree
     neither requires nor lists (BSEE + CS minor: CMP 305 needs CMP 213 or
     MTH 213, and neither is a BSEE course). Without them the auto-placer can
     never schedule the minor. For every prerequisite group of the minor's
     required courses where no alternative is covered by the degree (core,
     fixed GER, IEN, major electives, GER areas), the minor's own lists or the
     plan, one alternative is added as an extra minor requirement. */
  function minorRequiredCourses(m){
    const out = [], pos = placements();
    const collect = (list, pick) => {
      list = list || [];
      const all = (pick || 1) >= list.length;    // a pick-N group forces a course only once chosen
      for(const c of list) if((all || pos.has(c)) && out.indexOf(c) < 0) out.push(c);
    };
    collect(m.req, m.reqPick);
    collect(m.req2, m.req2Pick);
    return out;
  }
  function minorPrereqAdds(m){
    if(!m) return [];
    const pos = placements();
    const auto = STATE.autoMinor[STATE.degree];
    const autoCodes = (auto && auto.id === m.id && Array.isArray(auto.codes)) ? new Set(auto.codes) : null;
    const covered = new Set();
    const mark = c => { if(c) covered.add(canon(c)); };
    for(const c of degreeCourseSet()) mark(c);
    for(const c of [].concat(m.req || [], m.req2 || [], m.elec || [])) mark(c);
    // the plan counts too, except what this minor auto-placed for itself:
    // otherwise its own added prerequisite would hide the requirement (and its
    // credit) on the next render and reload
    for(const c of pos.keys()) if(!autoCodes || !autoCodes.has(c)) mark(c);
    const canTake = c => {
      const rec = CAT[c] || recOf(c);
      for(const [kind, group] of (rec.r || [])){
        if(kind !== "pre" && kind !== "co") continue;
        if(!group.some(x => covered.has(canon(x)))) return false;
      }
      return true;
    };
    const out = [], byCode = new Map();
    for(const rc of minorRequiredCourses(m)){
      const rec = CAT[rc] || recOf(rc);
      for(const [kind, group] of (rec.r || [])){
        if(kind !== "pre" && kind !== "co") continue;
        if(group.some(x => covered.has(canon(x)))) continue;
        const opts = [];
        for(const raw of group){ const c = canon(raw); if(c && opts.indexOf(c) < 0) opts.push(c); }
        let pick = opts.filter(c => pos.has(c))[0] || null;   // (a) already on the plan
        if(!pick) pick = opts.filter(canTake)[0] || null;      // (b) own prerequisites covered
        if(!pick) pick = opts[0] || null;                      // (c) first alternative
        if(!pick || covered.has(pick)) continue;
        // a prerequisite that cannot itself be taken with what the degree and
        // minor already cover would only swap one unmet prerequisite for another
        if(!pos.has(pick) && !canTake(pick)) continue;
        let ent = byCode.get(pick);
        if(!ent){ ent = {code:pick, for:[]}; byCode.set(pick, ent); out.push(ent); }
        if(ent.for.indexOf(rc) < 0) ent.for.push(rc);
      }
    }
    return out;
  }
  // Credit value of the minor as planned: catalogue total plus any added
  // prerequisite courses.
  function minorTotal(m, adds){
    if(!m) return 0;
    const list = adds || minorPrereqAdds(m);
    return (m.total || 0) + list.reduce((s, a) => s + crOf(a.code), 0);
  }

  // Catalogue rule: courses used for a minor do NOT double count against core,
  // major or general-education requirements - but free electives DO. So the net
  // cost of a minor is its total minus whatever free-elective courses in the plan
  // already sit inside the minor's lists.
  function minorCovered(m){
    if(!m) return 0;
    let covered = 0;
    for(const c of minorCountingSetFor(m)) covered += crOf(c);
    return Math.min(covered, minorTotal(m));
  }
  // A minor only grows the degree target when its own courses can actually be
  // scheduled. If not one of them has a legal term the card says so and the
  // total stays at the plain degree value - 0/130, never a phantom 0/145.
  const minorNet = () => {
    const m = minorNow();
    if(!m) return 0;
    if(minorDeferred(m)) return 0;
    return Math.max(0, minorTotal(m) - minorCovered(m));
  };
  // Only free-elective credit may double count. A core or major course that happens
  // to sit on a minor list does NOT satisfy the minor (catalogue, p. 99).
  const countsForMinor = c => {
    const pos = placements();
    return pos.has(c) && bucketOf(c) === "free";
  };

  // Auto-placement may only use a term where the course actually runs and where
  // every prerequisite is already met in an earlier semester (a corequisite may
  // sit alongside it). Otherwise the slot is left unfilled.
  function legalIn(code, term, pos){
    if(offeredIn(code, term.id) === false) return false;
    const idx = termIndexOf(term.id);
    const rec = recOf(code);
    for(const [kind, group] of (rec.r || [])){
      const ok = group.some(c => pos.has(c) && (kind === "co" ? pos.get(c) <= idx : pos.get(c) < idx));
      if(!ok) return false;
    }
    return true;
  }

  function minorSlotsPlan(){
    const m = minorNow();
    if(!m) return [];
    const pos = placements();
    const out = [];
    const reqDone = (m.req || []).filter(countsForMinor);
    const pickN = m.reqPick || 1;
    if(m.req && m.req.length && pickN < m.req.length){
      // "choose 3 of 4" must keep offering a slot until all three are placed
      const placed = new Set(reqDone);
      const opts = (m.req || []).filter(c => !placed.has(c) && !pos.has(c));
      const left = Math.max(0, pickN - placed.size);
      for(let i = 0; i < left && opts.length; i++){
        const label = opts.length === 1 ? "Minor · " + opts[0]
                    : "Minor · choose " + (left - i) + " of " + opts.length;
        out.push({k:"minor", pick:opts.slice(), label:label});
      }
    }else{
      // a required course already on the plan in the major cannot be added again:
      // no slot for it (the card says it is taken but does not count)
      for(const c of (m.req || [])) if(!countsForMinor(c) && !pos.has(c)) out.push({k:"minor", code:c, label:c});
    }
    if(m.req2 && m.req2.length && !m.req2.some(countsForMinor)){
      const left = m.req2.filter(c => !pos.has(c));
      if(left.length) out.push({k:"minor", pick:left,
        label: left.length === 1 ? "Minor · " + left[0] : "Minor · choose 1 of " + left.length});
    }
    const elecPlaced = (m.elec || []).filter(countsForMinor).reduce((s2, c) => s2 + crOf(c), 0);
    const elecLeft = Math.max(0, (m.elecTotal || 0) - elecPlaced);
    for(let i = 0; i < Math.round(elecLeft / 3); i++) out.push({k:"minor", elec:true, label:"Minor elective"});

    const terms = DEG.terms.filter(t => t.id !== "sum");
    const room = {}, used = {};
    for(const t of terms) room[t.id] = Math.min(17, t.cap || MAX_CH) - (S.terms[t.id] || []).reduce((s2, c) => s2 + crOf(c), 0);
    const placed = [];
    for(const slot of out){
      const probes = slot.code ? [slot.code]
                  : slot.pick ? slot.pick
                  : (m.elec || []).filter(c => !pos.has(c));
      const cands = terms.filter(t => room[t.id] >= 3 &&
        (!probes.length || probes.some(c => legalIn(c, t, pos))));
      cands.sort((a, b) => ((a.season === "Summer") - (b.season === "Summer")) ||
        ((used[a.id] || 0) - (used[b.id] || 0)) || (room[b.id] - room[a.id]));
      const t = cands[0];
      if(!t) continue;                         // no legal term: leave the slot unfilled
      room[t.id] -= 3;
      used[t.id] = (used[t.id] || 0) + 1;
      const code = slot.code || (slot.pick && slot.pick.length === 1 ? slot.pick[0] : null);
      if(code && !pos.has(code)) pos.set(code, termIndexOf(t.id));
      placed.push(Object.assign({term:t.id}, slot));
    }
    return placed;
  }

  // courses that appear on both the major-elective lists and the minor lists:
  // the ones worth knowing about when you are deciding where a course counts
  function minorOverlap(m){
    const pool = new Set([].concat(m.req || [], m.req2 || [], m.elecAll || m.elec || []));
    const both = [].concat(DEG.mje.core || [], DEG.mje.breadth || []).filter(c => pool.has(c));
    const uniq = [...new Set(both)];
    if(!uniq.length) return "";
    return '<details class="mn-ov"><summary>' + uniq.length +
      ' course' + (uniq.length === 1 ? "" : "s") + ' on both the major-elective and minor lists</summary>' +
      '<ul class="mn-ov-list">' + uniq.map(c =>
        '<li><b>' + esc(c) + '</b><span>' + esc(titleOf(c)) + '</span>' +
        '<i>' + (DEG.mje.core.indexOf(c) > -1 ? "major elective · core list" : "major elective · breadth list") +
        ' · minor list</i></li>').join("") + '</ul>' +
      '<p class="mn-ov-note">A course counts once. Put it where it does more work — as a major elective it leaves minor room for another course; as minor credit it leaves the major-elective slot open.</p></details>';
  }

  // why a minor course cannot be placed: the catalogue groups with no code on the plan
  function minorMissingPrereqs(code){
    const cat = CAT[code] || {}, pos = placements(), out = [];
    for(const g of (cat.r || [])){
      if(g[1].some(c => { const i = pos.get(c); return i !== undefined && i > -1; })) continue;
      out.push(g[1].join(" or "));
    }
    return out;
  }
  function minorCard(){
    const m = minorNow();
    if(!m) return "";
    const pos = placements();
    const reqPlaced = (m.req || []).filter(countsForMinor);
    const req2Done = (m.req2 || []).some(countsForMinor);
    // only the courses that actually earn minor credit (the 9 ch cap applies)
    const counted = minorCountingSet();
    const electiveRows = (m.elec || []).filter(c => counted.has(c));
    // prerequisite courses the degree does not cover are extra minor requirements
    const adds = minorPrereqAdds(m);
    const preRows = adds.map(a => a.code).filter(c => counted.has(c));
    const total = minorTotal(m, adds);
    const stuck = minorUnplaceable(m);          // required courses no term can take
    const pendingPlan = minorSinglesPlan(m).planned;   // can go on the plan right now
    const netNow = minorNet();
    const deferred = minorDeferred(m);
    const warn = stuck.length
      ? '<div class="mn-warn"><b>' + (stuck.length === 1
            ? "A required minor course has no legal term"
            : stuck.length + " required minor courses have no legal term") + '</b>' +
          '<span>' + stuck.map(c => esc(c) + (minorMissingPrereqs(c).length ? ' (needs ' + esc(minorMissingPrereqs(c).join('; ')) + ')' : '')).join(", ") + ' — no semester both offers ' +
          (stuck.length === 1 ? "it" : "them") + ' and already has the prerequisite in an earlier term. ' +
          (deferred ? 'Until ' + (stuck.length === 1 ? "it is" : "they are") +
            ' on the plan the minor does not raise the ' + DEG.total + '-ch degree total. ' : '') +
          'Place ' + (stuck.length === 1 ? "it" : "them") +
          ' yourself once the prerequisite is in an earlier semester, or try the automatic placement again.</span>' +
          '<button class="linkbtn" type="button" data-minorplace="1">Try placing ' +
          (stuck.length === 1 ? "it" : "them") + ' again</button></div>'
      : "";
    const placeNote = pendingPlan.length
      ? '<div class="mn-warn"><b>' + pendingPlan.length + ' minor course' + (pendingPlan.length === 1 ? '' : 's') + ' can be placed now</b>' +
        '<span>' + pendingPlan.map(p => esc(p.code) + ' → ' + esc((DEG.terms[termIndexOf(p.term)] || {}).label || p.term)).join(", ") +
        ' — the prerequisites are in an earlier term.</span>' +
        '<button class="linkbtn" type="button" data-minorplace="1">Place ' + (pendingPlan.length === 1 ? 'it' : 'them') + ' now</button></div>'
      : "";
    const prereqRows = adds.map(a => {
      const done = counted.has(a.code);
      return '<div class="rrow click" data-course="' + esc(a.code) + '">' +
        '<span class="code" style="min-width:auto">prereq</span>' +
        '<span class="nm">' + esc(a.code) + ' — needed for ' + esc(a.for.join(", ")) + '</span>' +
        '<span class="tag' + (done ? " done" : " miss") + '">' + (done ? "1 / 1" : "0 / 1") + ' done</span></div>';
    }).join("");
    return '<section class="reqcard">' +
      '<div class="rc-head"><h3>Minor · ' + esc(m.name) + '</h3><span>' + total + ' ch · ' + esc(m.dept) + '</span></div>' +
      '<div class="rc-bar"><i style="width:' + Math.min(100, (reqPlaced.concat(electiveRows, preRows).reduce((s2,c)=>s2+crOf(c),0)) / total * 100) + '%"></i></div>' +
      '<div class="rc-body">' +
        '<div class="rrow"><span class="code" style="min-width:auto">req</span><span class="nm">' + esc(m.reqLabel || "Requirements") + '</span>' +
          '<span class="tag' + (reqPlaced.length >= (m.reqPick || 1) ? " done" : " miss") + '">' + Math.min(reqPlaced.length, (m.reqPick || 1)) + ' / ' + (m.reqPick || 1) + '</span></div>' +
        (m.req2 ? '<div class="rrow"><span class="code" style="min-width:auto">req</span><span class="nm">' + esc(m.req2Label || "Second requirement") + '</span>' +
          '<span class="tag' + (req2Done ? " done" : " miss") + '">' + (req2Done ? "done" : "needed") + '</span></div>' : "") +
        '<div class="rrow"><span class="code" style="min-width:auto">elec</span><span class="nm">' + esc(m.elecLabel || "Minor electives") + '</span>' +
          '<span class="tag' + (electiveRows.reduce((s2,c)=>s2+crOf(c),0) >= (m.elecTotal || 0) ? " done" : " miss") + '">' +
          electiveRows.reduce((s2,c)=>s2+crOf(c),0) + ' / ' + (m.elecTotal || 0) + ' ch</span></div>' +
        prereqRows +
        reqRows(reqPlaced.concat(electiveRows), pos) +
        warn + placeNote +
        minorOverlap(m) +
      '</div>' +
      '<p class="rc-note">' + (m.variantLabel ? '<b>' + esc(m.variantLabel) + '.</b> ' : "") +
        'Minor courses cannot also count as core, major or GER credit; free electives can. ' +
        (adds.length ? 'Includes ' + adds.reduce((s2,a)=>s2+crOf(a.code),0) + ' ch of prerequisite coursework (' +
            adds.map(a => a.code).join(", ") + ') that the major does not cover. ' : "") +
        (netNow ? 'This minor adds ' + netNow + ' ch on top of the major.'
                : deferred ? 'This minor is not counted in the degree total yet — its required courses are not on the plan.'
                           : 'This minor adds 0 ch on top of the major — your free electives already cover it.') +
        (minorSurplus().length
          ? ' <b>' + minorSurplus().length + ' placed course' + (minorSurplus().length > 1 ? "s" : "") + ' (' +
            minorSurplus().join(", ") + ') ' + (minorSurplus().length > 1 ? "are" : "is") +
            ' on the minor lists but surplus — not counted toward its ' + total + ' ch.</b>'
          : "") + '</p>' +
      '</section>';
  }

  // The minor's named courses ("MTH 343, MTH 351" or a 4-of-5 group) plus the
  // prerequisite courses it adds (pre:true), ordered so an added prerequisite
  // is placed before the required course that needs it. Pure: it works on a
  // copy of the placement map, so the card can ask "is any of this schedulable?"
  // without touching the plan.
  function minorSinglesDetailed(m){
    const out = [];
    if(!m) return out;
    const adds = minorPrereqAdds(m);
    const emitted = new Set();
    const addFor = c => {
      for(const a of adds){
        if(a.for.indexOf(c) < 0 || emitted.has(a.code)) continue;
        emitted.add(a.code);
        out.push({code:a.code, pre:true, for:a.for.slice()});
      }
    };
    const req = m.req || [], req2 = m.req2 || [];
    const reqAll = req.length > 0 && (m.reqPick || 1) >= req.length;
    for(const c of req){
      addFor(c);
      if(reqAll) out.push({code:c, pre:false});
    }
    const req2All = req2.length > 0 && (m.req2Pick || 1) >= req2.length;
    for(const c of req2){
      addFor(c);
      if(req2All) out.push({code:c, pre:false});
    }
    // an added prerequisite whose required course is somehow not listed
    for(const a of adds) if(!emitted.has(a.code)){
      emitted.add(a.code);
      out.push({code:a.code, pre:true, for:a.for.slice()});
    }
    return out;
  }
  function minorSingles(m){ return minorSinglesDetailed(m).map(e => e.code); }
  function minorSinglesPlan(m){
    m = m || minorNow();
    const entries = m ? minorSinglesDetailed(m) : [];
    const singles = entries.map(e => e.code);
    const planned = [];
    if(!entries.length) return {singles:singles, planned:planned};
    const pos = new Map(placements());
    // a normal semester is preferred; summer stays available as a fallback
    const terms = DEG.terms.filter(t => t.id !== "sum")
      .sort((a, b) => (a.season === "Summer") - (b.season === "Summer"));
    const extra = {};        // credit this dry run has already put in each term
    for(const ent of entries){
      const c = ent.code;
      if(pos.has(c)) continue;
      for(const t of terms){
        const cap = t.cap || (t.season === "Summer" ? 9 : MAX_CH);
        const used = (S.terms[t.id] || []).reduce((s2, x) => s2 + crOf(x), 0) + (extra[t.id] || 0);
        if(used + crOf(c) > cap) continue;
        if(!legalIn(c, t, pos)) continue;
        planned.push({code:c, term:t.id, pre:!!ent.pre, for:ent.for});
        extra[t.id] = (extra[t.id] || 0) + crOf(c);
        pos.set(c, termIndexOf(t.id));
        break;
      }
      // no legal term: leave the course out rather than break a prerequisite
    }
    return {singles:singles, planned:planned};
  }
  const minorAnyPlaced = m => minorSingles(m || minorNow()).some(c => placements().has(c));
  // "Deferred": the minor has named courses and not one of them could be put on
  // the plan. Only then does the degree total drop back to the plain value, and
  // the card explains it - a minor fully covered by free electives is not deferred.
  const minorDeferred = m => !!m && minorUnplaceable(m).length > 0 && !minorAnyPlaced(m);
  // Named courses the minor still needs that no term can legally take. The minor
  // card turns this into a visible warning; minorNet() uses it to keep the
  // degree total honest when none of them could be scheduled at all.
  function minorUnplaceable(m){
    if(!m) return [];
    const plan = minorSinglesPlan(m);
    const willPlace = new Set(plan.planned.map(p => p.code));
    const pos = placements();
    return plan.singles.filter(c => !willPlace.has(c) && !pos.has(c));
  }

  function autoPlaceMinorSingles(){
    const m = minorNow();
    if(!m) return 0;
    const planned = minorSinglesPlan(m).planned;
    if(!planned.length) return 0;
    for(const p of planned) S.terms[p.term].push(p.code);
    const rec = STATE.autoMinor[STATE.degree];
    const codes = (rec && rec.id === m.id) ? rec.codes.slice() : [];
    for(const p of planned) if(codes.indexOf(p.code) < 0) codes.push(p.code);
    STATE.autoMinor[STATE.degree] = {id:m.id, codes:codes};
    return planned.length;
  }

  // Courses that are required by the degree in some form. A minor must never
  // take one of these off the plan, whichever removal path is used.
  function degreeCourseSet(){
    const out = new Set([].concat(
      DEG.core || [], DEG.ien || [], gerFixedCodes(),
      DEG.mje.core || [], DEG.mje.breadth || []));
    for(const g of (DEG.mje.groups || [])){
      for(const c of (g.core || [])) out.add(c);
      for(const c of (g.breadth || [])) out.add(c);
    }
    for(const a in AREAS) for(const c of (AREAS[a] || [])) out.add(c);
    for(const c in S.gerAny) out.add(c);
    return out;
  }
  // A minor applied by an earlier build has no autoMinor record, so there is no
  // list of what was placed for it. Fall back to the courses that can only be
  // there because of the minor: named in req/req2, required by nothing else in
  // the degree, and no more than the requirement asks for. Under-remove rather
  // than take a course the user put there by hand.
  function minorOwnPlaced(m){
    if(!m) return [];
    const pos = placements(), keep = degreeCourseSet(), out = [];
    const take = (list, n) => {
      let left = n || 1;
      for(const c of (list || [])){
        if(left <= 0) break;
        if(out.indexOf(c) > -1 || keep.has(c)) continue;
        if(!pos.has(c) || pos.get(c) < 0) continue;      // not on the plan, or transferred
        out.push(c); left--;
      }
    };
    take(m.req, m.reqPick || 1);
    take(m.req2, m.req2Pick || 1);
    const adds = minorPrereqAdds(m).map(a => a.code);
    take(adds, adds.length);
    return out;
  }

  // Only courses the minor is responsible for leave with it: the codes this
  // module auto-placed for it, or - for a legacy state - its unambiguously
  // minor-only courses. Hand-placed courses outside the minor's lists stay.
  function dropAutoMinor(m){
    m = m || minorNow();
    const rec = STATE.autoMinor[STATE.degree];
    const codes = (rec && Array.isArray(rec.codes) && rec.codes.length)
      ? rec.codes.slice()
      : minorOwnPlaced(m);
    const keep = degreeCourseSet();
    for(const c of codes){
      if(keep.has(c)) continue;
      for(const t of DEG.terms) S.terms[t.id] = (S.terms[t.id] || []).filter(x => x !== c);
    }
    STATE.autoMinor[STATE.degree] = null;
  }
  function setMinor(id){
    const prev = STATE.minors[STATE.degree] || null;
    if((id || null) !== (prev || null)) dropAutoMinor(minorById(prev));
    STATE.minors[STATE.degree] = id || null;
    if(id) autoPlaceMinorSingles();
    save(); render();
    if(UI.page === "req") renderReq();
    closeDrawer();
    closeModal();
    const m = minorNow();
    const stuck = m ? minorUnplaceable(m) : [];
    toast(m ? ("Minor added · " + m.name + (stuck.length
              ? " — " + stuck.join(", ") + (stuck.length > 1 ? " need" : " needs") + " a manual term" : ""))
            : "Minor removed");
  }

  function openMinorPicker(){
    const cur = minorNow();
    const curId = minorIdNow();
    // the raw stored value, not the resolved catalogue object: a minor this
    // build cannot name must still be removable from here
    const onPlan = minorRawNow();
    const rows = Object.keys(MINORS).map(id => minorById(id)).filter(Boolean).map(m => {
      const covered = minorCovered(m);
      const total = minorTotal(m);
      const net = Math.max(0, total - covered);
      const on = !!curId && curId === m.id;
      return '<button class="minor-row' + (on ? " is-on" : "") + '" type="button" data-minor="' + m.id + '">' +
        '<span class="mr-top"><b>' + esc(m.name) + '</b><span class="mr-ch">' + total + ' ch</span></span>' +
        '<span class="mr-mid">' + esc(m.why) + '</span>' +
        (m.variantLabel
          ? '<span class="mr-mid"><b>' + esc(m.variantLabel) + '</b> · ' + esc(m.reqLabel) + '</span>'
          : "") +
        '<span class="mr-bot">' + (covered ? covered + ' ch already covered by your free electives · ' : "") +
          'adds <b>' + net + ' ch</b> · up to ' + Math.min(total, DEG.free) +
          ' ch can double as free electives' + (on ? " · on your plan" : "") + '</span></button>';
    }).join("");
    UI.modal = {kind:"minor"};
    $("#modal").innerHTML =
      '<div class="m-head"><span class="m-kicker">Add a minor</span><h3>Choose a minor for ' + esc(DEG.short) + '</h2>' +
        '<button class="m-x" type="button" data-mclose="1" aria-label="Close">✕</button></div>' +
      '<div class="m-body"><p class="m-note">A minor costs its full credit value unless you already spend free electives inside its course lists — ' +
        'minor courses never double count against core, major or GER requirements.</p>' + rows +
        (onPlan ? '<button class="minor-row clear" type="button" data-minor=""><span class="mr-top"><b>Remove the minor</b></span>' +
          '<span class="mr-bot">' + (cur ? 'Back to the plain ' + esc(DEG.short) + ' plan'
            : 'Clear the minor this plan still has on file') + '</span></button>' : "") +
      '</div>';
    $("#modal").classList.add("show");
    $("#modal").setAttribute("aria-hidden", "false");
    $("#scrim").hidden = false;
    $("#scrim").classList.add("show");
  }

  /* ---------------- concentrations (BSCS only) ----------------
     The catalogue offers the BSCS as a general option (12 ch of major electives)
     or with one concentration (15 ch: 9 ch named courses + 6 ch electives, and the
     free-elective requirement drops from 6 to 3). Selecting a concentration swaps
     the major-elective rule; the degree total stays 122 either way. */
  const concList = () => DEG.concs || {};
  const concNow = () => concList()[STATE.concs[STATE.degree]] || null;

  function applyConc(){
    if(!DEG._mjeBase){ DEG._mjeBase = DEG.mje; DEG._freeBase = DEG.free; DEG._totalBase = DEG.total; }
    const c = concNow();
    if(c){
      DEG.mje = {core:c.req.slice(), breadth:c.elec.slice(),
                 coreMin:(c.reqTotal || 9), breadthMax:(c.elecTotal || 6),
                 total:c.total, conc:c};
      DEG.free = (c.free != null) ? c.free : 3;
      DEG.total = DEG._totalBase + (c.degreeExtra || 0);
    }else{
      DEG.mje = DEG._mjeBase;
      DEG.free = DEG._freeBase;
      DEG.total = DEG._totalBase;
    }
  }

  function setConc(id){
    STATE.concs[STATE.degree] = id || null;
    save(); render();
    if(UI.page === "req") renderReq();
    closeModal(); closeDrawer();
    const c = concNow();
    toast(c ? "Concentration set · " + c.short : "Concentration removed — general option");
  }

  function openConcPicker(){
    const cur = concNow();
    const rows = Object.values(concList()).map(c => {
      const on = cur && cur.id === c.id;
      return '<button class="minor-row' + (on ? " is-on" : "") + '" type="button" data-conc="' + c.id + '">' +
        '<span class="mr-top"><b>' + esc(c.name) + '</b><span class="mr-ch">' + c.total + ' ch</span></span>' +
        '<span class="mr-mid">' + esc(c.why) + '</span>' +
        '<span class="mr-bot">' + esc(c.reqLabel) + ' · ' + esc(c.elecLabel) +
          ' · free electives drop to 3 ch' + (on ? " · on your plan" : "") + '</span></button>';
    }).join("");
    UI.modal = {kind:"conc"};
    $("#modal").innerHTML =
      '<div class="m-head"><span class="m-kicker">BSCS option</span><h3>Choose a concentration</h3>' +
        '<button class="m-x" type="button" data-mclose="1" aria-label="Close">✕</button></div>' +
      '<div class="m-body"><p class="m-note">The catalogue offers the BSCS as a general option (12 ch of major electives, ' +
        '6 ch free) or with one concentration (15 ch, 3 ch free). Both come to 122 credit hours; only the composition changes.</p>' + rows +
        (cur ? '<button class="minor-row clear" type="button" data-conc=""><span class="mr-top"><b>No concentration</b></span>' +
          '<span class="mr-bot">Back to the general BSCS option</span></button>' : "") +
      '</div>';
    $("#modal").classList.add("show");
    $("#modal").setAttribute("aria-hidden", "false");
    $("#scrim").hidden = false;
    $("#scrim").classList.add("show");
  }

  /* ---------------- render: overview ---------------- */
  function stat(label, val, max, unit){
    return '<div class="ov-stat"><span>' + label + '</span><b>' + val +
           ' <em>/ ' + max + (unit ? " " + unit : "") + '</em></b></div>';
  }
  function renderOverview(){
    const p = computeProgress();
    const mNow = minorNow();
    const netMinor = minorNet();
    const totalAll = DEG.total + netMinor;
    const pct = Math.min(100, Math.round(p.total / totalAll * 100));
    const n = p.issues.filter(i => i.lvl !== "info").length;
    $("#overview").innerHTML =
      '<div class="ov-left">' +
        '<div class="ov-num"><b>' + p.total + '</b><span>/ ' + totalAll + ' credit hours' +
          (mNow ? (minorDeferred(mNow) ? ' · minor not scheduled yet' : ' incl. minor') : '') + '</span></div>' +
        '<div class="ov-bar"><i style="width:' + pct + '%"></i></div>' +
        (p.transferCr ? '<div class="ov-sub">' + (p.total - p.transferCr) + ' in semesters · ' + p.transferCr + ' by transfer</div>' : '') +
      '</div>' +
      '<div class="ov-stats">' +
        stat("Major core", p.coreDone, p.coreAll) +
        stat("Major electives", p.mjeCounted, DEG.mje.total, "ch") +
        stat("GER areas", p.areasDone + (p.extraAreaDone ? 1 : 0), 5) +
        stat("Free electives", Math.min(p.freeCr, 99), DEG.free, "ch") +
      '</div>' +
      '<div class="ov-right">' +
        (Object.keys(concList()).length
          ? '<button class="btn minor-btn' + (concNow() ? " on" : "") + '" id="concBtn" type="button">' +
             (concNow() ? esc(concNow().short) : "+ Concentration") + '</button>'
          : "") +
        '<button class="btn minor-btn' + (minorRawNow() ? " on" : "") + '" id="minorBtn" type="button">' +
          (mNow ? esc(mNow.short) : (minorRawNow() ? "Minor" : "+ Minor")) + '</button>' +
        '<button class="issue-btn ' + (n ? "warn" : "ok") + '" id="issueBtn" type="button">' +
          '<span class="dot"></span>' + (n ? n + " issue" + (n > 1 ? "s" : "") : "No issues") +
        '</button>' +
        '<button class="btn" id="reqJump" type="button">Checklist</button>' +
      '</div>';
    $("#issueBtn").addEventListener("click", () => setPage("req"));
    $("#reqJump").addEventListener("click", () => setPage("req"));
    const mb = $("#minorBtn"); if(mb) mb.addEventListener("click", openMinorPicker);
    const cb = $("#concBtn"); if(cb) cb.addEventListener("click", openConcPicker);
  }

  /* ---------------- render: board ---------------- */
  function slotLabel(slot){
    if(slot.k === "minor") return slot.label || "Minor requirement";
    if(slot.k === "mje") return "Major elective";
    if(slot.k === "free") return "Free elective";
    if(slot.area === "any") return "GER · any core area";
    return "GER · " + DEG.areas[slot.area].short;
  }
  // Slots are counted across the whole plan (transfers included); whatever is
  // still missing is shown as a dashed prompt on the terms that declare it.
  function planGhosts(){
    const pos = placements();
    const areaCount = {};
    let totalArea = 0, mje = 0, free = 0;
    for(const c of pos.keys()){
      if(isMje(c)) mje++;
      const a = primaryArea(c);
      if(a){ areaCount[a] = (areaCount[a] || 0) + 1; totalArea++; }
      else if(bucketOf(c) === "free") free++;
      if(S.gerAny[c] && !primaryArea(c)) totalArea++;
    }
    free += S.transfers.filter(t => !t.code).length;
    let needMje = 0, needFree = 0;
    for(const id in DEG.slots) for(const s of DEG.slots[id]){
      if(s.k === "mje") needMje += s.n || 1;
      else if(s.k === "free") needFree += s.n || 1;
    }
    if(concNow()){ needMje = Math.ceil(concNow().total / 3); needFree = Math.ceil(DEG.free / 3); }
    const st = {
      mje: Math.max(0, needMje - mje),
      free: Math.max(0, needFree - free),
      any: 0,
      counts: {}
    };
    const missingAreas = DEG.areaOrder.filter(a => !areaCount[a]).length;
    st.any = Math.max(0, 5 - (totalArea + missingAreas));
    for(const a of DEG.areaOrder) st.counts[a] = areaCount[a] ? 0 : 1;
    return st;
  }
  function ghostTotal(st){
    return st.mje + st.free + st.any + DEG.areaOrder.reduce((s, a) => s + st.counts[a], 0);
  }
  function ghostsForTerm(termId, st){
    const out = [];
    for(const s of (DEG.slots[termId] || [])){
      if(s.k === "mje"){
        for(let i = 0; i < (s.n || 1) && st.mje > 0; i++){ out.push(s); st.mje--; }
      }else if(s.k === "free"){
        for(let i = 0; i < (s.n || 1) && st.free > 0; i++){ out.push(s); st.free--; }
      }else if(s.area === "any"){
        if(st.any > 0){ out.push(s); st.any--; }
      }else if(st.counts[s.area] > 0){
        out.push(s); st.counts[s.area]--;
      }
    }
    return out;
  }
  function slotKey(slot){
    if(slot.k === "minor") return "minor";
    if(slot.k === "mje") return "mje";
    if(slot.k === "free") return "free";
    return "ger:" + slot.area;
  }
  // Which placed courses actually count toward the minor: one pick per "choose N"
  // group, then electives up to the elective cap. Anything else in the pool is
  // surplus - it still earns degree credit, but it is not minor credit.
  // The courses that earn minor credit for a given minor record (default: the
  // one on this degree's plan). It takes the record so the picker can price
  // every row - each cs variant included - without switching the active minor.
  function minorCountingSetFor(m){
    const out = new Set();
    if(!m) return out;
    const placed = Array.from(placements().keys()).filter(countsForMinor);
    const take = (list, n) => {
      let left = n || 0;
      for(const c of (list || [])){
        if(left <= 0) break;
        if(placed.indexOf(c) > -1 && !out.has(c)){ out.add(c); left--; }
      }
    };
    take(m.req, m.reqPick || 1);
    take(m.req2, m.req2Pick || 1);
    // prerequisite courses the minor adds are requirements too, so they count
    const adds = minorPrereqAdds(m).map(a => a.code);
    take(adds, adds.length);
    let cr = m.elecTotal || 0;
    for(const c of (m.elec || [])){
      if(cr <= 0) break;
      if(placed.indexOf(c) > -1 && !out.has(c)){ out.add(c); cr -= crOf(c); }
    }
    return out;
  }
  function minorCountingSet(){ return minorCountingSetFor(minorNow()); }
  function minorSurplus(){
    const m = minorNow();
    if(!m) return [];
    const counted = minorCountingSet();
    const pool = [].concat(m.req || [], m.req2 || [], m.elec || []);
    return Array.from(placements().keys()).filter(c =>
      pool.indexOf(c) > -1 && countsForMinor(c) && !counted.has(c));
  }
  function isMinorCourse(code){
    return minorCountingSet().has(code);
  }
  // Same idea for the BSCS concentration: the named courses all count, electives
  // count until the elective cap is reached.
  function concCountingSet(){
    const c = concNow();
    const out = new Set();
    if(!c) return out;
    const pos = placements();
    for(const x of (c.req || [])) if(pos.has(x)) out.add(x);
    let left = c.elecTotal || 0;
    for(const x of (c.elec || [])){
      if(left <= 0) break;
      if(pos.has(x) && !out.has(x)){ out.add(x); left -= crOf(x); }
    }
    return out;
  }
  const isConcCourse = code => concCountingSet().has(code);

  // Which requirement each placed course actually fills. A GER area only absorbs
  // the FIRST course that lands in it; a second one in the same area is a free
  // elective. Major electives stop absorbing once the quota is met. Everything
  // left over is free. This is what the colours show.
  const TINT = {core:"#dbe4f1", ien:"#dbe4f1", ger:"#d4e9e4", free:"#ece6d7",
                "mje-core":"#e8ddf2", "mje-breadth":"#e8ddf2",
                minor:"#cfe9f6", se:"#dcebd2", aiml:"#e6e9d4", conc:"#dcebd2"};

  function roleMap(){
    const map = {};
    const push = (c, r) => { if(!map[c]) map[c] = []; if(map[c].indexOf(r) < 0) map[c].push(r); };
    const areaUsed = {};
    let mjeLeft = (DEG.mje && DEG.mje.total) || 0;

    for(const t of DEG.terms){
      for(const c of (S.terms[t.id] || [])){
        if(DEG.core.indexOf(c) > -1 || DEG.ien.indexOf(c) > -1 ||
           isGerFixed(c)){ push(c, "core"); continue; }
        const a = primaryArea(c);
        if(a){
          if(!areaUsed[a]){ areaUsed[a] = true; push(c, "ger"); }
          else push(c, "free");
          continue;
        }
        if(isMje(c) && mjeLeft > 0){ push(c, "mje-core"); mjeLeft -= crOf(c); continue; }
        push(c, "free");
      }
    }
    return map;
  }

  // A double concentration has two lists; a course can sit in one or both.
  function concParts(code){
    const c = concNow();
    if(!c) return [];
    const counted = concCountingSet();
    if(!counted.has(code)) return [];
    if(c.id === "double" && c.parts){
      const out = [];
      for(const key in c.parts){
        const p = c.parts[key];
        if((p.req || []).indexOf(code) > -1 || (p.elec || []).indexOf(code) > -1) out.push(key);
      }
      return out.length ? out : ["conc"];
    }
    return ["conc"];
  }

  function chipRoles(code, map){
    const roles = [];
    let base = (map && map[code]) || [bucketOf(code)];
    const mnOnly = isMinorCourse(code);
    if(!map && mnOnly && base.length === 1 && base[0] === "free") base = ["minor"];
    for(const r of base) roles.push({k:r, c:TINT[r] || TINT.core});
    if(mnOnly && base.indexOf("minor") < 0) roles.push({k:"minor", c:TINT.minor});
    for(const p of concParts(code)) roles.push({k:p, c:TINT[p] || TINT.conc});
    return roles;
  }
  function chipHtml(code, bad, termId, roleMapArg){
    const b = bucketOf(code);
    const minor = isMinorCourse(code);
    const offered = termId ? offeredIn(code, termId) : null;
    const noOff = offered === false;
    const unk = offered === null;
    const o = offerOf(code);
    const sn = SEASON_NAME[seasonOf(termId)] || "this term";
    let tip = code + " — " + titleOf(code) + " (" + crOf(code) + " ch)";
    if(noOff){
      tip += " · NOT offered in " + sn + " — seen in " +
        (seasonsRan(o).join(", ") || "none of the sampled terms");
    }else if(unk){
      tip += " · no section in any of " + sampledText() + " — check before relying on it";
    }
    const dot = noOff ? "#c47b16" : unk ? "#9a9385" : minor ? "#5b7fa6" : (DOT[b] || DOT.core);
    const roles = chipRoles(code, roleMapArg);
    const grad = roles.length > 0
      ? "linear-gradient(180deg," + roles.map((r, i) =>
          r.c + " " + Math.round(i * 100 / roles.length) + "% " +
          Math.round((i + 1) * 100 / roles.length) + "%").join(",") + ")"
      : "";
    // an error or a season problem keeps the chip's own colour, but the roles stay
    // visible as a banded strip down the left edge
    const stateful = bad || noOff || unk;
    const split = roles.length > 1 && !stateful;
    return '<button class="chip' + (bad ? " bad" : "") + (minor ? " mn" : "") + (noOff ? " nooff" : "") + (unk ? " unk" : "") +
      (noteOf(code) ? " hasnote" : "") +
      (split ? " split" : "") + (stateful && grad ? " splitstate" : "") + '" type="button" ' +
      'data-code="' + esc(code) + '" style="--dot:' + dot +
      (stateful ? (grad ? ";--roles:" + grad : "") : (grad ? ";background:" + grad : "")) +
      '" title="' + esc(tip) + '">' +
      '<span class="b"></span>' +
      '<span class="txt"><span class="code">' + esc(code) + (unk ? '<span class="qm">?</span>' : "") +
        '</span><span class="nm">' + esc(titleOf(code)) + '</span></span>' +
      '<span class="cr">' + crOf(code) + (S.grades[code] ? ' <b class="gr">' + esc(S.grades[code]) + '</b>' : '') + '</span>' +
    '</button>';
  }
  function ghostHtml(slot, termId){
    const key = slotKey(slot);
    const credits = (slot.k === "mje" || slot.k === "ger" || slot.k === "minor") ? 3 : null;
    const carry = slot.k === "minor"
      ? (slot.pick && slot.pick.length ? ' data-mpick="' + esc(slot.pick.join("|")) + '"'
        : slot.code ? ' data-mcode="' + esc(slot.code) + '"' : ' data-melec="1"')
      : "";
    return '<button class="chip ghost" type="button" data-slot="' + esc(key) + '" data-term="' + termId + '"' + carry + '>' +
      '<span class="lbl"><span class="plus">+</span><span class="nm">' + esc(slotLabel(slot)) + '</span></span>' +
      '<span class="cr">' + (credits ? credits : "") + '</span>' +
    '</button>';
  }
  function termCard(t, bad, ghosts, rmap){
    const codes = S.terms[t.id] || [];
    const cr = hoursOf(t.id);
    const cap = t.cap || MAX_CH;
    const summer = t.season === "Summer";
    const el = document.createElement("article");
    el.className = "term" + (summer ? " summer" : "");
    el.dataset.term = t.id;

    const noCount = codes.filter(c => offeredIn(c, t.id) === false).length;
    const unkCount = codes.filter(c => offeredIn(c, t.id) === null).length;
    let body = codes.map(c => chipHtml(c, bad.has(c), t.id, rmap)).join("");
    body += ghosts.map(s => ghostHtml(s, t.id)).join("");
    let retakeCount = 0;
    for(const rc in S.retakes){
      if((S.retakes[rc] || []).indexOf(t.id) > -1){
        body += '<button class="chip retake" type="button" data-code="' + esc(rc) + '" data-retaketerm="' + t.id + '">' +
          '<span class="b"></span><span class="txt"><span class="code">' + esc(rc) + '</span>' +
          '<span class="nm">retake · term only</span></span><span class="cr">' + crOf(rc) +
          (S.grades[rc] ? ' <b class="gr">' + esc(S.grades[rc]) + '</b>' : '') + '</span></button>';
        retakeCount++;
      }
    }
    if(!codes.length && !ghosts.length && !retakeCount){
      body = '<div class="term-empty">' +
        '<span>' + (summer ? "Optional" : "Empty") + '</span>' +
        '<p>' + (summer
          ? "Leave it empty if you are not taking summer courses."
          : "Add a course below, or drag one here from another term.") + '</p></div>';
    }

    el.innerHTML =
      '<header class="term-head">' +
        '<div><div class="ty">' + (summer ? "Summer" : "Year " + t.year) + '</div><div class="ts">' +
          esc(summer ? "after Year " + t.year : t.season) +
          (summer ? '<span class="opt-tag">optional</span>' : "") + '</div></div>' +
        '<div class="tmeta">' +
          (noCount ? '<span class="offbadge">' + noCount + ' not offered</span>' : "") +
          (unkCount ? '<span class="unkbadge" title="No section in Fall 2026, Spring 2027 or Summer 2026">' + unkCount + ' unverified</span>' : "") +
          '<span class="ch' + (cr > cap ? " over" : "") + '">' + cr + ' ch</span>' +
          (gpaOf(t.id).cr ? '<span class="tgpa" title="Semester GPA">' + gpaOf(t.id).gpa.toFixed(2) + ' GPA</span>' : '') +
          (ghosts.length ? '<span class="slots">' + ghosts.length + ' to add</span>' : "") +
        '</div>' +
      '</header>' +
      '<div class="term-body">' + body + '</div>' +
      '<div class="term-foot"><button class="addbtn" type="button" data-add="' + t.id + '">+ Add course</button></div>';
    return el;
  }
  function renderGpaTop(){
    let g = $("#gpaTop");
    if(!g){
      const ov = $("#overview");
      if(!ov) return;
      g = document.createElement("div");
      g.id = "gpaTop";
      ov.insertAdjacentElement("afterend", g);
    }
    g.innerHTML = gpaCard();
  }
  function renderBoard(){
    renderGpaTop();
    const bad = new Set(computeIssues().filter(i => i.code && i.lvl !== "info" && i.kind !== "offer").map(i => i.code));
    const board = $("#board");
    board.innerHTML = "";
    const st = planGhosts();
    const mp = minorSlotsPlan();
    const rmap = roleMap();
    const isSummer = t => t.season === "Summer";
    const visible = DEG.terms.filter(t => !isSummer(t) || STATE.showSummer || (S.terms[t.id] || []).length || retakeCr(t.id) > 0);
    visible.forEach((t, i) => {
      const g = ghostsForTerm(t.id, st).concat(mp.filter(x => x.term === t.id));
      if(i === visible.length - 1){
        while(st.mje > 0){ g.push({k:"mje", label:"Major elective"}); st.mje--; }
        while(st.free > 0){ g.push({k:"free", label:"Free elective"}); st.free--; }
      }
      board.appendChild(termCard(t, bad, g, rmap));
    });
    renderXfer();
    renderStart();
    renderTools();
  }
  function renderXfer(){
    const list = S.transfers;
    const cr = list.reduce((s, t) => s + xferCr(t), 0);
    const chips = list.map((t, i) =>
      '<button class="chip xt" type="button" data-xid="' + i + '" title="Open, edit the source, or remove this credit">' +
        '<span class="chk">✓</span>' +
        '<span class="txt"><span class="code">' + esc(t.code || "FREE") + '</span>' +
          '<span class="nm">' + esc(t.code ? (t.note || titleOf(t.code)) : t.label) + '</span></span>' +
        '<span class="cr">' + xferCr(t) + '</span>' +
      '</button>').join("");
    $("#xfer").innerHTML =
      '<span class="lbl">Transfer / exam credit</span>' +
      (list.length ? chips
        : '<span class="xfer-hint">A-Level, IB, AP or transfer credit — add a course here and it counts toward the degree and unlocks its prerequisites.</span>') +
      '<button class="addbtn" type="button" data-xadd="1" style="width:auto;padding:0 12px">+ Add credit</button>' +
      (cr ? '<span class="slots" style="margin-left:auto">' + cr + ' ch credited</span>' : "");
  }
  function renderStart(){
    const el = $("#startbar");
    if(placements().size || S.transfers.length){ el.innerHTML = ""; return; }
    el.innerHTML =
      '<div class="startbar">' +
        '<div><b>Start from an empty plan</b>' +
        '<span>Add courses term by term, or load the catalog’s standard sequence and edit it.</span></div>' +
        '<button class="btn" type="button" data-loadstd="1">Load standard plan</button>' +
      '</div>';
  }
  function renderTools(){
    const el = $("#plantools");
    if(!placements().size && !S.transfers.length){ el.innerHTML = ""; return; }
    el.innerHTML =
      '<span class="pt-hint">Click a course for prerequisites and moves · drag it to another semester</span>' +
      '<span class="pt-actions">' +
        '<button class="linkbtn" type="button" data-summer="1">' +
          (STATE.showSummer ? "Hide empty summer terms" : "+ Summer term") + '</button>' +
        '<button class="linkbtn" type="button" data-loadstd="1">Load standard plan</button>' +
        '<button class="linkbtn" type="button" data-clearplan="1">Clear plan</button>' +
      '</span>';
  }

  /* ---------------- drawer ---------------- */
  function ghostOptions(el){
    if(el.dataset.mpick) return {pick: el.dataset.mpick.split("|")};
    if(el.dataset.mcode) return {only: el.dataset.mcode};
    if(el.dataset.melec) return {elec: true};
    return {};
  }
  function openDrawer(termId, mode, opts){
    UI.panelOpenedAt = Date.now();
    let m = mode || "all", area = null;
    if(m.indexOf("ger:") === 0){ area = m.slice(4); m = "ger"; }
    opts = opts || {};
    UI.drawer = {term:termId, mode:m, area:area, q:"", pick:opts.pick || null, only:opts.only || null, elec:!!opts.elec};
    const d = $("#drawer");
    d.classList.add("open");
    d.setAttribute("aria-hidden", "false");
    renderDrawer();
    setTimeout(() => { const s = $("#drawerSearch"); if(s) s.focus(); }, 90);
  }
  function closeDrawer(){
    $("#drawer").classList.remove("open");
    $("#drawer").setAttribute("aria-hidden", "true");
    UI.drawer = null;
  }
  function drawerTabs(mode){
    const tabs = [
      ["all", "All"], ["required", "Required"], ["mje", "Major electives"],
      ["ger", "GER"], ["free", "Free elective"]
    ];
    if(minorNow()) tabs.push(["minor", "Minor"]);
    return tabs.map(([k, label]) => {
      const active = (mode === k);
      return '<button class="dtab' + (active ? " is-active" : "") + '" type="button" data-dtab="' + k + '">' + label + '</button>';
    }).join("");
  }
  function readiness(code, idx){
    const rec = recOf(code);
    if(!rec.r || !rec.r.length) return {ok:true, text: rec.pr ? "No course prerequisite" : "No prerequisites listed"};
    const pos = placements();
    const notes = [];
    let ok = true;
    for(const [kind, group] of rec.r){
      const st = clauseStatus(kind, group, idx, pos);
      if(st.ok) continue;
      ok = false;
      if(st.sameTerm) notes.push(st.code + " must be earlier");
      else if(st.later) notes.push(st.code + " is later");
      else notes.push("needs " + group.join(" or "));
    }
    return {ok:ok, text: ok ? "Prerequisites met" : notes.join(" · ")};
  }
  function pickRow(code, termId){
    code = canon(code);
    const idx = termIndexOf(termId);
    // already taken earlier: offer a retake instead of a move, in every tab
    const posR = placements().get(code);
    if(posR !== undefined && posR > -1 && idx > posR) return retakeRow(code, termId);
    const rec = CAT[code];
    const title = rec ? rec.t : (INDEX[code] ? INDEX[code][0] : code);
    const credits = crOf(code);
    const pos = placements().get(code);
    const credited = pos === -1;
    let act = "+ Add", disabled = false, cls = "";
    if(credited){ act = "Transfer"; disabled = true; cls = " here"; }
    else if(pos === idx){ act = "Here"; disabled = true; cls = " here"; }
    else if(pos !== undefined){ act = "Move here"; }
    const r = readiness(code, idx);
    let meta = credited
      ? "Already credited by transfer"
      : pos !== undefined && pos !== idx
        ? "In " + tLabel(pos) + " · will move"
        : (r.ok ? '<span class="ok">' + r.text + '</span>' : '<span class="no">' + esc(r.text) + '</span>');
    if(!credited){
      const off = offeredIn(code, termId);
      if(off === false) meta += '<span class="no"> · not offered in ' + SEASON_NAME[seasonOf(termId)] + '</span>';
      else if(off === null) meta += '<span class="unk"> · no section found in any sampled term</span>';
    }
    return '<button class="pick" type="button" data-pick="' + esc(code) + '" data-term="' + termId + '"' +
      (disabled ? " disabled" : "") + '>' +
      '<span>' +
        '<span class="l1"><span class="code">' + esc(code) + '</span>' +
        '<span class="nm">' + esc(title) + '</span></span>' +
        '<span class="l2">' + credits + ' ch<span class="dot"></span>' + meta + '</span>' +
      '</span>' +
      '<span class="act' + cls + '">' + act + '</span>' +
    '</button>';
  }
  function transferRow(code){
    const on = isTransferred(code);
    return '<button class="pick" type="button" data-tpick="' + esc(code) + '"' + (on ? " disabled" : "") + '>' +
      '<span><span class="l1"><span class="code">' + esc(code) + '</span><span class="nm">' + esc(titleOf(code)) + '</span></span>' +
      '<span class="l2">' + crOf(code) + ' ch<span class="dot"></span>' + (on ? "already credited" : "no semester needed") + '</span></span>' +
      '<span class="act' + (on ? " here" : "") + '">' + (on ? "Added" : "Add") + '</span></button>';
  }
  function section(title, note, rows){
    if(!rows) return "";
    return '<div class="dsec"><div class="dsec-head"><span class="t">' + title + '</span><span class="c">' + (note || "") + '</span></div>' + rows + '</div>';
  }
  function areaTile(area){
    const list = AREAS[area] || [];
    const placed = (S.terms[UI.drawer.term] || []).filter(c => primaryArea(c) === area).length;
    return '<button class="pick" type="button" data-area="' + area + '">' +
      '<span><span class="l1"><span class="nm">' + esc(DEG.areas[area].name) + '</span></span>' +
      '<span class="l2">' + list.length + ' approved courses<span class="dot"></span>' + placed + ' placed here</span></span>' +
      '<span class="act">Browse</span></button>';
  }

  // a course you have already taken can still be added: as a retake in a later
  // term, shown on the board but never counted twice
  function retakeRow(code, termId){
    const pos = placements().get(code);
    const already = (S.retakes[code] || []).indexOf(termId) > -1;
    return '<button class="pick" type="button" data-retake="' + esc(code) + '" data-term="' + termId + '"' + (already ? " disabled" : "") + '>' +
      '<span><span class="l1"><span class="code">' + esc(code) + '</span><span class="nm">' + esc(titleOf(code)) + '</span></span>' +
      '<span class="l2">already placed' + (pos !== undefined ? ' \u00b7 ' + esc(tLabel(pos)) : '') +
        (already ? ' \u00b7 retake already here' : ' \u00b7 add a retake in this term') + '</span></span>' +
      '<span class="act">' + (already ? "Here" : "Retake") + '</span></button>';
  }

  function drawerBody(){
    const d = UI.drawer;
    if(!d) return "";
    const idx = termIndexOf(d.term);
    const q = d.q.trim().toLowerCase();
    const match = c => !q || (c + " " + titleOf(c)).toLowerCase().indexOf(q) > -1;
    let html = "";

    if(d.mode === "transfer"){
      const form =
        '<div class="dsec"><div class="dsec-head"><span class="t">No matching course?</span><span class="c">free elective</span></div>' +
        '<p class="dsec-note">A-Level Computer Science, IB credit or an internship block often has no exact AUS equivalent. ' +
        'Add it here and it counts as free-elective credit.</p>' +
        '<div class="genform">' +
          '<input id="gAddLabel" type="text" placeholder="Label — e.g. A-Level Computer Science">' +
          '<input id="gAddCr" type="number" min="1" max="6" value="3" aria-label="Credit hours">' +
          '<button class="btn" type="button" data-gadd="1">Add</button>' +
        '</div></div>';
      if(!q || q.length < 2){
        return form + '<p class="dsec-note" style="padding:18px 12px;text-align:center">' +
          'Or search for a specific AUS course you already have credit for.<br>' +
          'A-Level, IB, AP or a course transferred from another university — it counts toward the degree without taking a semester.</p>';
      }
      const all = [...new Set(Object.keys(INDEX).concat(Object.keys(CAT)))].filter(match);
      all.sort();
      const res = all.slice(0, 80);
      return form + '<div class="dsec"><div class="dsec-head"><span class="t">Courses</span><span class="c">' + all.length +
        ' match' + (all.length === 1 ? "" : "es") + '</span></div>' +
        (res.length ? res.map(transferRow).join("") : '<p class="dsec-note">Nothing matches “' + esc(q) + '”.</p>') +
        (all.length > 80 ? '<p class="dsec-note">Showing the first 80 — refine the search.</p>' : "") + '</div>';
    }

    if(d.mode === "all"){
      const unplaced = DEG.core.filter(c => !placements().has(c));
      const missing = unplaced.filter(match);
      const coreAll = DEG.core.concat(DEG.gerFixed.filter(c => DEG.core.indexOf(c) === -1));
      const placedHit = q ? coreAll.filter(c => placements().has(c) && match(c)) : [];
      html += section("Required courses · " + (DEG.core.length - unplaced.length) + " of " + DEG.core.length + " placed",
        !unplaced.length ? "all placed" : (missing.length ? missing.length + " left" : "no search matches"),
        (missing.length || placedHit.length) ? (missing.map(c => pickRow(c, d.term)).join("") + placedHit.map(c => pickRow(c, d.term)).join("")) :
        '<p class="dsec-note">' + (unplaced.length
          ? "No required course matches “" + esc(d.q) + "”."
          : "Every required course is already in your plan.") + '</p>');

      const core = DEG.mje.core.filter(match), br = DEG.mje.breadth.filter(match);
      html += section("Major electives · core list", "min " + DEG.mje.coreMin + " ch", core.map(c => pickRow(c, d.term)).join(""));
      if(DEG.mje.breadth.length){
        html += section("Major electives · breadth list", "max " + DEG.mje.breadthMax + " ch", br.map(c => pickRow(c, d.term)).join(""));
      }
      html += '<div class="dsec"><div class="dsec-head"><span class="t">General education</span><span class="c">15 ch core</span></div>' +
              DEG.areaOrder.map(areaTile).join("") + '</div>';
      html += '<div class="dsec"><div class="dsec-head"><span class="t">Free elective</span><span class="c">' + DEG.free + ' ch</span></div>' +
              '<button class="pick" type="button" data-dtab="free"><span><span class="l1"><span class="nm">Browse the full AUS catalog</span></span>' +
              '<span class="l2">' + Object.keys(INDEX).length + ' courses outside this program</span></span><span class="act">Search</span></button></div>';
      return html;
    }

    if(d.mode === "minor"){
      const m = minorNow();
      if(!m) return '<p class="dsec-note">No minor selected. Use the Minor button above the board.</p>';
      const pos = placements();
      let pool, title, cap;
      if(d.pick){
        pool = d.pick.slice();
        title = "Minor · choose one of " + d.pick.length;
        cap = "pick 1";
      }else if(d.only){
        pool = [d.only];
        title = "Minor requirement";
        cap = "required";
      }else if(d.elec){
        pool = (m.elec || []).slice();
        title = "Minor electives";
        cap = m.elecTotal + " ch";
      }else{
        pool = [].concat(minorPrereqAdds(m).map(a => a.code), m.req || [], m.req2 || [], m.elec || []);
        title = "Minor · " + m.name;
        cap = minorTotal(m) + " ch";
      }
      pool = pool.filter((c, i, arr) => arr.indexOf(c) === i && !pos.has(c)).filter(match).sort();
      return section(title, cap,
        pool.length ? pool.map(c => pickRow(c, d.term)).join("") :
        '<p class="dsec-note">Nothing left to place from this list.</p>');
    }

    if(d.mode === "required"){
      const unplaced = DEG.core.filter(c => !placements().has(c));
      const codes = unplaced.filter(match);
      if(!codes.length){
        // three separate cases: everything placed, a search that finds nothing,
        // and a search with results
        const msg = unplaced.length
          ? "No required course matches “" + esc(d.q) + "” — " + unplaced.length + " still to place."
          : (d.q.trim() ? "No required course matches “" + esc(d.q) + "”."
                        : "All " + DEG.core.length + " required courses are placed. Use the other tabs to add electives.");
        return '<p class="dsec-note" style="padding:20px 12px">' + msg + '</p>';
      }
      return codes.map(c => pickRow(c, d.term)).join("");
    }

    if(d.mode === "mje"){
      const core = DEG.mje.core.filter(match), br = DEG.mje.breadth.filter(match);
      let out = section("Core elective list", "at least " + DEG.mje.coreMin + " ch",
          '<p class="dsec-note">Pick at least ' + Math.round(DEG.mje.coreMin / 3) + ' courses (' + DEG.mje.coreMin + ' ch) from this list.</p>' +
          core.map(c => pickRow(c, d.term)).join(""));
      if(DEG.mje.breadth.length){
        out += section("Breadth elective list", "at most " + DEG.mje.breadthMax + " ch",
          '<p class="dsec-note">At most ' + Math.round(DEG.mje.breadthMax / 3) + ' courses (' + DEG.mje.breadthMax + ' ch) may come from here.</p>' +
          br.map(c => pickRow(c, d.term)).join(""));
      }
      return out;
    }

    if(d.mode === "ger"){
      const areaDesc = {
        arab: "History and culture of the Arab world — 3 to 6 credit hours from this approved list.",
        culture: "Culture in a critical perspective — Western, global, literary, historical and philosophical perspectives.",
        arts: "Arts and literature — art, music, performance and literary studies.",
        human: "Human interaction and behaviour — social and behavioural sciences."
      };
      const areaChips = '<div class="areachips">' +
        '<button class="dtab ' + (!d.area ? "is-active" : "") + '" type="button" data-garea="">All areas</button>' +
        DEG.areaOrder.map(a =>
          '<button class="dtab ' + (d.area === a ? "is-active" : "") + '" type="button" data-garea="' + a + '">' +
          esc(DEG.areas[a].short) + '</button>').join("") +
        '</div>';

      if(d.area === "any"){
        return areaChips + '<div class="dsec"><div class="dsec-head"><span class="t">Any core area</span><span class="c">3 ch</span></div>' +
          '<p class="dsec-note">One more course from any of the four core areas — extra credit towards the 15 ch core minimum.</p>' +
          DEG.areaOrder.map(areaTile).join("") + '</div>';
      }

      if(d.area){
        const list = (AREAS[d.area] || []).filter(match);
        return areaChips + section(DEG.areas[d.area].name, list.length + (list.length === 1 ? " course" : " courses"),
          '<p class="dsec-note">' + areaDesc[d.area] + '</p>' +
          (list.length ? list.map(c => pickRow(c, d.term)).join("") : '<p class="dsec-note">Nothing matches.</p>'));
      }

      let out = areaChips;
      for(const a of DEG.areaOrder){
        const list = (AREAS[a] || []).filter(match);
        out += section(DEG.areas[a].name, list.length + (list.length === 1 ? " course" : " courses"),
          '<p class="dsec-note">' + areaDesc[a] + '</p>' +
          (list.length ? list.map(c => pickRow(c, d.term)).join("") : '<p class="dsec-note">Nothing matches.</p>'));
      }
      return out;
    }

    // free
    if(!q || q.length < 2){
      return '<p class="dsec-note" style="padding:22px 12px;text-align:center">Type at least two characters to search all AUS courses.<br>Any course that is not already required can be a free elective.</p>';
    }
    const all = [...new Set(Object.keys(INDEX).concat(Object.keys(CAT)))].filter(match);
    all.sort();
    const res = all.slice(0, 80);
    return '<div class="dsec"><div class="dsec-head"><span class="t">Results</span><span class="c">' + all.length + ' match' + (all.length === 1 ? "" : "es") + '</span></div>' +
      (res.length ? res.map(c => pickRow(c, d.term)).join("") : '<p class="dsec-note">Nothing matches “' + esc(q) + '”.</p>') +
      (all.length > 80 ? '<p class="dsec-note">Showing the first 80 — refine the search.</p>' : "") + '</div>';
  }
  function drawerFoot(){
    const d = UI.drawer;
    if(d.mode === "transfer"){
      const cr = S.transfers.reduce((s, x) => s + xferCr(x), 0);
      return '<span class="s">' + S.transfers.length + ' courses · ' + cr + ' ch credited</span>' +
             '<button class="btn primary" type="button" data-close="1">Done</button>';
    }
    const cr = hoursOf(d.term);
    const left = MAX_CH - cr;
    return '<span class="s">' + cr + ' of ' + MAX_CH + ' ch' + (left >= 0 ? " · " + left + " left" : " · over the cap") + '</span>' +
           '<button class="btn primary" type="button" data-close="1">Done</button>';
  }
  function renderDrawer(){
    const d = UI.drawer;
    if(!d) return;
    const isX = d.mode === "transfer";
    const t = isX ? null : termById(d.term);
    const xcr = S.transfers.reduce((s, x) => s + xferCr(x), 0);
    const title = isX ? "Credit by exam or transfer" : t.label;
    const sub = isX
      ? S.transfers.length + " courses · " + xcr + " ch credited"
      : hoursOf(d.term) + " ch · " + (S.terms[d.term] || []).length + " courses";
    const drawer = $("#drawer");
    drawer.innerHTML =
      '<div class="drawer-head">' +
        '<div><div class="dh-kicker">' + (isX ? "Add credit" : "Add to") + '</div><h2>' + esc(title) + '</h2>' +
        '<div class="sub">' + esc(sub) + '</div></div>' +
        '<button class="icon-btn" type="button" data-close="1" aria-label="Close">✕</button>' +
      '</div>' +
      '<div class="drawer-search"><input id="drawerSearch" type="text" placeholder="' +
        (isX ? "Search any course — e.g. MTH 103" : "Search courses…") + '" value="' + esc(d.q) + '" autocomplete="off"></div>' +
      (isX ? "" : '<div class="drawer-tabs" id="drawerTabs">' + drawerTabs(d.mode) + '</div>') +
      '<div class="drawer-body" id="drawerBody">' + drawerBody() + '</div>' +
      '<div class="drawer-foot" id="drawerFoot">' + drawerFoot() + '</div>';
  }
  function paintDrawer(){
    const d = UI.drawer;
    if(!d) return;
    const isX = d.mode === "transfer";
    if(!isX && $("#drawerTabs")) $("#drawerTabs").innerHTML = drawerTabs(d.mode);
    $("#drawerBody").innerHTML = drawerBody();
    $("#drawerBody").scrollTop = 0;
    $("#drawerFoot").innerHTML = drawerFoot();
    const subEl = $("#drawer .sub");
    if(subEl) subEl.textContent = isX
      ? (S.transfers.length + " courses · " + S.transfers.reduce((s, x) => s + xferCr(x), 0) + " ch credited")
      : (hoursOf(d.term) + " ch · " + (S.terms[d.term] || []).length + " courses");
  }
  function bindDrawerOnce(){
    const drawer = $("#drawer");
    drawer.addEventListener("click", e => {
      if(e.target.closest("[data-close]")){ closeDrawer(); return; }
      const area = e.target.closest("[data-garea]");
      if(area){
        UI.drawer.area = area.dataset.garea || null;
        paintDrawer();
        return;
      }
      const areaTileBtn = e.target.closest("[data-area]");
      if(areaTileBtn){
        UI.drawer.mode = "ger";
        UI.drawer.area = areaTileBtn.dataset.area;
        paintDrawer();
        return;
      }
      const tab = e.target.closest("[data-dtab]");
      if(tab){
        UI.drawer.mode = tab.dataset.dtab;
        UI.drawer.area = null;
        UI.drawer.q = "";
        const s = $("#drawerSearch"); if(s) s.value = "";
        paintDrawer();
        return;
      }
      const rk = e.target.closest("[data-retake]");
      if(rk){
        const code = rk.dataset.retake, tid = rk.dataset.term;
        const posR = placements().get(code);
        if(posR === undefined || posR === -1 || termIndexOf(tid) <= posR){
          toast("A retake must sit in a term after " + code + "'s original term");
          return;
        }
        const list = S.retakes[code] || (S.retakes[code] = []);
        if(list.indexOf(tid) < 0) list.push(tid);
        save(); render(); closeDrawer();
        toast(code + " marked as a retake in " + ((DEG.terms[termIndexOf(tid)] || {}).label || tid));
        return;
      }
      const pick = e.target.closest("[data-pick]");
      if(pick) pickCourse(pick.dataset.pick, pick.dataset.term);
      const tpick = e.target.closest("[data-tpick]");
      if(tpick) addTransfer(tpick.dataset.tpick);
      const gadd = e.target.closest("[data-gadd]");
      if(gadd){
        const l = $("#gAddLabel"), c = $("#gAddCr");
        addGeneric(l ? l.value : "", c ? c.value : 3);
      }
    });
    drawer.addEventListener("input", e => {
      if(e.target && e.target.id === "drawerSearch" && UI.drawer){
        UI.drawer.q = e.target.value;
        const b = $("#drawerBody");
        b.innerHTML = drawerBody();
        b.scrollTop = 0;
      }
    });
  }

  /* ---------------- actions ---------------- */
  // A retake has to sit in a term after the course's own term. Whenever a course
  // is placed or moved, drop any retake that is no longer later than it.
  function pruneRetakes(code){
    const list = S.retakes[code];
    if(!list || !list.length) return 0;
    const pos = placements().get(code);
    const keep = (pos === undefined || pos === -1) ? [] : list.filter(tid => termIndexOf(tid) > pos);
    const dropped = list.length - keep.length;
    if(keep.length) S.retakes[code] = keep; else delete S.retakes[code];
    return dropped;
  }
  const retakeDropNote = n => n ? " · dropped " + n + " retake" + (n === 1 ? "" : "s") + " now before it" : "";
  function pickCourse(code, termId){
    code = canon(code);
    if(isTransferred(code)){ toast(code + " is already credited by transfer — remove the transfer first"); return; }
    const pos = placements().get(code);
    if(pos === termIndexOf(termId)) return;
    if(pos !== undefined){
      const from = DEG.terms[pos];
      S.terms[from.id] = (S.terms[from.id] || []).filter(c => c !== code);
      S.terms[termId].push(code);
      const droppedRetakes = pruneRetakes(code);
      save(); render();
      syncDrawer();
      toast("Moved " + code + " to " + (termById(termId) ? termById(termId).label : "that semester") + retakeDropNote(droppedRetakes));
      return;
    }
    S.terms[termId].push(code);
    pruneRetakes(code);
    save(); render();
    syncDrawer();
    toast("Added " + code + " · " + titleOf(code));
  }
  function syncDrawer(){ if(UI.drawer) paintDrawer(); }
  function moveCourse(code, termId){
    code = canon(code);
    const pos = placements().get(code);
    if(pos === undefined || pos === -1) return;
    if(pos === termIndexOf(termId)) return;
    const from = DEG.terms[pos];
    S.terms[from.id] = (S.terms[from.id] || []).filter(c => c !== code);
    S.terms[termId].push(code);
    const droppedRetakes = pruneRetakes(code);
    save(); render();
    toast("Moved " + code + " to " + termById(termId).label + retakeDropNote(droppedRetakes));
  }
  // dragging a retake chip moves that retake, not the original course
  function moveRetake(code, fromTerm, toTerm){
    code = canon(code);
    const list = S.retakes[code] || [];
    if(fromTerm === toTerm || list.indexOf(fromTerm) < 0) return;
    const pos = placements().get(code);
    const toIdx = termIndexOf(toTerm);
    const toLabel = (termById(toTerm) || {}).label || toTerm;
    if(pos === undefined || pos === -1 || toIdx <= pos){
      toast("A retake must sit in a term after " + code + "'s original term");
      return;
    }
    if(list.indexOf(toTerm) > -1){
      toast(code + " is already marked as a retake in " + toLabel);
      return;
    }
    S.retakes[code] = list.map(t => t === fromTerm ? toTerm : t);
    save(); render();
    toast(code + " retake moved to " + toLabel);
  }
  function removeCourse(code){
    for(const t of DEG.terms) S.terms[t.id] = (S.terms[t.id] || []).filter(c => c !== code);
    delete S.retakes[code];
    delete S.grades[code];
    save(); render();
    toast("Removed " + code);
  }
  function addTransfer(code){
    if(!code || isTransferred(code)) return;
    for(const t of DEG.terms) S.terms[t.id] = (S.terms[t.id] || []).filter(c => c !== code);
    delete S.retakes[code];
    delete S.grades[code];
    S.transfers.push({code:code, note:""});
    save(); render(); syncDrawer();
    toast(code + " added as transfer credit — it counts toward the degree and satisfies its prerequisites");
  }
  function removeTransfer(code){
    const i = S.transfers.findIndex(t => t.code === code);
    if(i > -1) S.transfers.splice(i, 1);
    save(); render();
    toast("Removed transfer credit for " + code);
  }
  function removeTransferAt(i){
    if(i < 0 || i >= S.transfers.length) return;
    S.transfers.splice(i, 1);
    save(); render();
    toast("Removed transfer credit");
  }
  function addGeneric(label, cr){
    label = String(label || "").trim();
    if(!label) return;
    S.transfers.push({code:null, label:label, cr:Math.max(1, Math.min(6, Number(cr) || 3)), note:""});
    save(); render(); syncDrawer();
    toast(label + " added as free-elective credit");
  }
  function openXferModal(i){
    const t = S.transfers[i];
    if(!t) return;
    if(t.code){ openModal(t.code); return; }
    $("#modal").innerHTML =
      '<div class="m-head">' +
        '<div><div class="m-kicker">Transfer credit</div><h3>' + esc(t.label) + '</h3>' +
          '<div class="m-meta"><span class="pill f">Free elective</span><span class="pill">' + xferCr(t) + ' ch</span></div></div>' +
        '<button class="icon-btn" type="button" data-mclose="1" aria-label="Close">✕</button>' +
      '</div>' +
      '<div class="m-body">' +
        '<p class="m-desc">This credit does not map to a single AUS course, so it counts as free-elective credit: it adds to your total and to the 6 ch free-elective requirement, and it takes no semester.</p>' +
        '<div class="m-sub">Label and credit hours</div>' +
        '<div style="display:flex;gap:8px">' +
          '<input class="move-sel" id="gLabel" style="flex:1;min-width:0" value="' + esc(t.label) + '">' +
          '<input class="move-sel" id="gCr" type="number" min="1" max="6" style="width:76px;text-align:center" value="' + xferCr(t) + '">' +
        '</div>' +
      '</div>' +
      '<div class="m-foot"><div class="left"><button class="btn" type="button" id="gSave">Save</button></div>' +
      '<div class="right"><button class="btn danger" type="button" id="gRemove">Remove</button></div></div>';
    $("#modal").classList.add("show");
    $("#modal").setAttribute("aria-hidden", "false");
    $("#scrim").hidden = false;
    requestAnimationFrame(() => $("#scrim").classList.add("show"));
    $("#gSave").addEventListener("click", () => {
      const label = $("#gLabel").value.trim();
      if(label) t.label = label;
      t.cr = Math.max(1, Math.min(6, Number($("#gCr").value) || 3));
      save(); render(); closeModal();
      toast("Transfer credit updated");
    });
    $("#gRemove").addEventListener("click", () => { removeTransferAt(i); closeModal(); });
  }

  /* ---------------- course modal ---------------- */
  function safeOpen(code){
    try { openModal(code); }
    catch(err){
      if(window.__diagLog) window.__diagLog("ERROR opening " + code + ": " + err.message);
      try { toast("Could not open " + code + " — " + err.message); } catch(e2){}
      console.error("openModal failed", code, err);
    }
  }

  function openModal(code){
    code = canon(code);
    UI.panelOpenedAt = Date.now();
    const rec = recOf(code);
    const pos = placements().get(code);
    const transferred = isTransferred(code);
    const idx = (pos === undefined || transferred) ? null : pos;
    const badge = bucketLabel(code);
    const pill = bucketPill(code);
    const pos2 = placements();
    let reqHtml = "";

    if(transferred){
      reqHtml = '<div class="reqline ok"><span class="st">✓</span><span class="txt">Credited by transfer — no semester needed, and any prerequisite naming this course already counts as done.</span></div>';
    }else if(rec.r && rec.r.length){
      reqHtml = rec.r.map(([kind, group]) => {
        if(idx === null){
          return '<div class="reqline no"><span class="st">!</span><span class="txt"><b>' + (kind === "pre" ? "Prerequisite" : "Corequisite") +
            ':</b> ' + esc(group.join(" or ")) + ' <span>— not placed yet</span></span></div>';
        }
        const st = clauseStatus(kind, group, idx, pos2);
        if(st.ok) return '<div class="reqline ok"><span class="st">✓</span><span class="txt"><b>' + (kind === "pre" ? "Prerequisite" : "Corequisite") +
          ':</b> ' + esc(st.code) + ' <span>— ' + tLabel(st.where) + '</span></span></div>';
        const where = st.code ? (st.sameTerm ? "same semester" : "later, in " + tLabel(st.where)) : "not in the plan";
        return '<div class="reqline no"><span class="st">!</span><span class="txt"><b>' + (kind === "pre" ? "Prerequisite" : "Corequisite") +
          ':</b> ' + esc(st.code || group.join(" or ")) + ' <span>— ' + where + '</span></span></div>';
      }).join("");
    }else if(rec.pr){
      reqHtml = '<div class="reqline ok"><span class="st">✓</span><span class="txt">No course prerequisite — see the catalog note below.</span></div>';
    }else{
      reqHtml = '<div class="reqline ok"><span class="st">✓</span><span class="txt">No prerequisites for this course.</span></div>';
    }

    // every course gets a section line, even when the catalogue has no description
    const rec2 = RECENT[code];
    const dayNames = {1:"Mon",2:"Tue",3:"Wed",4:"Thu",5:"Fri",6:"Sat",7:"Sun"};
    const hm = m => String(Math.floor(m/60)).padStart(2,"0") + ":" + String(m%60).padStart(2,"0");
    const secHtml =
      '<div class="m-sub">Sections in the class search</div>' +
      (rec2
        ? '<div class="reqline ok"><span class="st">✓</span><span class="txt"><b>' +
            (RECENT_LABEL[rec2.t] || rec2.t) + ' · ' + rec2.n + (rec2.n === 1 ? " section" : " sections") +
          '</b>' + (rec2.i && rec2.i.toLowerCase() !== "staff" ? ' · ' + esc(rec2.i) : '') +
          (rec2.b != null ? ' <span>— ' + (rec2.d || []).map(d => dayNames[d] || d).join("/") +
             ' ' + hm(rec2.b) + "–" + hm(rec2.e) + '</span>' : ' <span>— no fixed meeting time</span>') +
          '</span></div>'
        : '<div class="reqline no"><span class="st">!</span><span class="txt">No section in any of the eight sampled terms — it may not have been scheduled yet.</span></div>');

    const offRec = offerOf(code);
    const offerHtml =
      '<div class="m-sub">When it runs</div>' +
      '<div class="offer-row">' +
        ["f","s","u"].map((k, i) => {
          const on = offRec ? !!offRec[k] : null;
          const n = offRec && offRec.n ? offRec.n[i] : 0;
          return '<span class="off' + (on === true ? " yes" : on === false ? " no" : " unk") + '">' +
            SEASON_NAME[k] + '<b>' + (on === true ? "✓" : on === false ? "—" : "?") + '</b>' +
            '<i>' + (on === true ? n + (n === 1 ? " section" : " sections") : on === false ? "none" : "no data") + '</i></span>';
        }).join("") +
      '</div>' +
      '<p class="offer-note">' +
        (offRec
          ? "AUS class search, " + OFFER_SAMPLED.join(", ") + ". A season counts as offered if any section ran in either year; a dash means no section in two years of that season."
          : "No section in any of the " + OFFER_SAMPLED.length + " sampled terms. It may simply not have been scheduled yet — treat this as unknown rather than cancelled.") +
      '</p>';

    const termOptions = DEG.terms.map(t => '<option value="' + t.id + '"' + (pos !== undefined && idx === termIndexOf(t.id) ? " selected" : "") + '>' + esc(t.label) + '</option>').join("");

    let foot;
    if(transferred){
      const tr = S.transfers.find(x => x.code === code);
      foot =
        '<div class="left"><input class="move-sel" id="noteIn" style="min-width:230px" placeholder="Source — e.g. A-Level Maths" value="' + esc(tr ? tr.note : "") + '">' +
          '<button class="btn" type="button" id="noteBtn">Save</button></div>' +
        '<div class="right"><button class="btn danger" type="button" id="rmxBtn">Remove credit</button></div>';
    }else{
      const laterTerms = DEG.terms.filter((t, i) => pos !== undefined && i > idx)
        .map(t => '<option value="' + t.id + '">' + esc(t.label) + '</option>').join("");
      const retakeBtn = (pos !== undefined && laterTerms)
        ? '<select class="move-sel" id="retakeSel">' + laterTerms + '</select>' +
          '<button class="btn" type="button" id="retakeAdd">Add retake</button>' : "";
      const retakeList = (pos !== undefined && (S.retakes[code] || []).length)
        ? (S.retakes[code] || []).map(tid => '<button class="linkbtn" type="button" data-unretake="' + tid + '">remove retake · ' +
            esc((DEG.terms[termIndexOf(tid)] || {}).label || tid) + '</button>').join(" ") : "";
      foot =
        '<div class="left"><select class="move-sel" id="moveSel">' + termOptions + '</select>' +
          '<button class="btn" type="button" id="moveBtn">' + (pos === undefined ? "Add" : "Move") + '</button>' +
          (pos !== undefined ? '<select class="move-sel" id="gradeSel" title="Grade earned">' +
            '<option value="">grade —</option>' +
            GRADE_LIST.map(g => '<option value="' + g + '"' + (S.grades[code] === g ? " selected" : "") + '>' + g + '</option>').join("") +
            '</select>' : "") +
          retakeBtn + retakeList + '</div>' +
        '<div class="right">' +
          (pos !== undefined ? '<button class="btn danger" type="button" id="rmBtn">Remove</button>' : "") +
          (bucketOf(code) === "free" || S.gerAny[code]
            ? '<button class="btn" type="button" id="gerAnyBtn">' +
              (S.gerAny[code] ? "Unmark any-area GER" : "Count as any-area GER") + '</button>' : "") +
          '<button class="btn primary" type="button" id="weekBtn">Send to week</button>' +
        '</div>';
    }

    $("#modal").innerHTML =
      '<div class="m-head">' +
        '<div><div class="m-kicker">' + esc(code) + '</div><h3>' + esc(rec.t) + '</h3>' +
          '<div class="m-meta"><span class="pill ' + pill + '">' + esc(badge) + '</span>' +
          '<span class="pill">' + rec.cr + ' ch</span>' +
          (transferred ? '<span class="pill">Credited by transfer</span>'
            : pos !== undefined ? '<span class="pill">' + esc(tLabel(pos, "unplaced")) + '</span>'
            : '<span class="pill">Not in plan</span>') +
          '</div></div>' +
        '<button class="icon-btn" type="button" data-mclose="1" aria-label="Close">✕</button>' +
      '</div>' +
      '<div class="m-body">' +
        (rec.ph
          ? '<div class="ph-note"><span><b>Special-topics placeholder</b> — no catalogue description or credit hours; confirm with the department. The ' +
              rec.cr + ' ch shown is assumed for planning.</span></div>'
          : '<p class="m-desc">' + esc(rec.d || (rec.index
            ? "Free-elective course from the wider AUS catalog — open the course catalog for its full description."
            : "No description in the catalog extract.")) + '</p>') +
        '<div class="m-sub">Your note</div>' +
        '<div class="notebox"><textarea id="noteArea" rows="3" maxlength="1200" placeholder="Take with Dr. X · hard grader · exam-heavy · avoid the 8 AM section…">' +
          esc(noteOf(code)) + '</textarea>' +
          '<div class="notehint"><span id="noteState">' + (noteOf(code) ? "saved" : "saves as you type") + '</span>' +
          '<button class="linkbtn" type="button" id="noteClear">clear</button></div></div>' +
        '<div class="m-sub">Prerequisites &amp; corequisites</div>' + reqHtml +
        secHtml + offerHtml +
        (rec.pr ? '<p class="m-raw">“' + esc(rec.pr) + '”</p>' : "") +
      '</div>' +
      '<div class="m-foot">' + foot + '</div>';

    $("#modal").classList.add("show");
    $("#modal").setAttribute("aria-hidden", "false");
    $("#scrim").hidden = false;
    requestAnimationFrame(() => $("#scrim").classList.add("show"));

    const moveBtn = $("#moveBtn");
    if(moveBtn) moveBtn.addEventListener("click", () => {
      const to = $("#moveSel").value;
      if(pos === undefined) pickCourse(code, to);
      else moveCourse(code, to);
      closeModal();
    });
    const rm = $("#rmBtn");
    if(rm) rm.addEventListener("click", () => { removeCourse(code); closeModal(); });
    const gerAnyBtn = $("#gerAnyBtn");
    if(gerAnyBtn) gerAnyBtn.addEventListener("click", () => {
      if(S.gerAny[code]) delete S.gerAny[code]; else S.gerAny[code] = 1;
      save(); render(); if(UI.page === "req") renderReq(); closeModal();
      toast(S.gerAny[code] ? code + " counts as your any-area GER" : code + " is a free elective again");
    });
    const weekBtn = $("#weekBtn");
    if(weekBtn) weekBtn.addEventListener("click", () => {
      closeModal();
      setPage("week");
      if(window.WeekApp && window.WeekApp.prefill) window.WeekApp.prefill(code, rec.t);
      toast(code + " sent to the week builder — set its days and time");
    });
    const noteArea = $("#noteArea");
    if(noteArea){
      let tmr = null;
      const stamp = () => {
        const el = $("#noteState");
        if(el) el.textContent = noteOf(code) ? "saved" : "saves as you type";
        document.querySelectorAll('.chip[data-code="' + code + '"]').forEach(ch => ch.classList.toggle("hasnote", !!noteOf(code)));
        if(typeof renderReg === "function" && UI.page === "reg") renderReg();
      };
      noteArea.addEventListener("input", () => {
        clearTimeout(tmr);
        saveNote(code, noteArea.value);
        tmr = setTimeout(stamp, 350);
      });
      noteArea.addEventListener("blur", () => { saveNote(code, noteArea.value); stamp(); });
      const clr = $("#noteClear");
      if(clr) clr.addEventListener("click", () => { noteArea.value = ""; saveNote(code, ""); stamp(); noteArea.focus(); });
    }
    const retakeAdd = $("#retakeAdd");
    if(retakeAdd) retakeAdd.addEventListener("click", () => {
      const tid = $("#retakeSel").value;
      const list = S.retakes[code] || (S.retakes[code] = []);
      if(list.indexOf(tid) < 0) list.push(tid);
      save(); render(); closeModal();
      toast(code + " marked as a retake in " + ((DEG.terms[termIndexOf(tid)] || {}).label || tid));
    });
    $$("[data-unretake]").forEach(unretake => unretake.addEventListener("click", () => {
      const tid = unretake.dataset.unretake;
      S.retakes[code] = (S.retakes[code] || []).filter(x => x !== tid);
      if(!S.retakes[code].length) delete S.retakes[code];
      save(); render(); closeModal();
      toast("Retake removed");
    }));
    const gradeSel = $("#gradeSel");
    if(gradeSel) gradeSel.addEventListener("change", () => {
      if(gradeSel.value) S.grades[code] = gradeSel.value; else delete S.grades[code];
      save(); render();
      const li = lastAttemptIdx(code);
      const r = li > -1 ? gpaOf(DEG.terms[li].id) : {gpa:null};
      toast(gradeSel.value ? code + " · " + gradeSel.value + (r.gpa != null ? " — term GPA " + r.gpa.toFixed(2) : "") : "Grade cleared");
    });
    const rmx = $("#rmxBtn");
    if(rmx) rmx.addEventListener("click", () => { removeTransfer(code); closeModal(); });
    const noteBtn = $("#noteBtn");
    if(noteBtn) noteBtn.addEventListener("click", () => {
      const tr = S.transfers.find(x => x.code === code);
      if(tr){ tr.note = $("#noteIn").value.trim(); save(); render(); }
      toast("Note saved");
      closeModal();
    });
  }
  function closeModal(){
    $("#modal").classList.remove("show");
    $("#modal").setAttribute("aria-hidden", "true");
    $("#scrim").classList.remove("show");
    setTimeout(() => { if(!$("#modal").classList.contains("show")) $("#scrim").hidden = true; }, 200);
    UI.modal = null;
  }

  /* ---------------- requirements page ---------------- */
  function tagFor(code, pos){
    if(isTransferred(code)) return '<span class="tag done">Transfer</span>';
    const p = pos.get(code);
    if(p === undefined) return '<span class="tag miss">Not placed</span>';
    return '<span class="tag done">' + esc(tLabel(p).replace("Year ", "Y")) + '</span>';
  }
  function reqRows(codes, pos){
    return codes.map(c =>
      '<div class="rrow click" data-course="' + esc(c) + '">' +
        '<span class="code">' + esc(c) + '</span>' +
        '<span class="nm">' + esc(titleOf(c)) + '</span>' + tagFor(c, pos) +
      '</div>').join("");
  }
  // Fixed general-education rows. A course with an approved alternative shows the
  // pair on one row and is ticked once whichever of them is on the plan.
  function gerFixedRows(codes, pos){
    return codes.map(c => {
      const g = gerAltGroup(c);
      if(g.length < 2) return reqRows([c], pos);
      const pick = gerSlotPlaced(c);
      const names = g.map(x => titleOf(x)).join(" or ");
      const tag = !pick ? '<span class="tag miss">Not placed</span>'
        : isTransferred(pick) ? '<span class="tag done">Transfer</span>'
        : '<span class="tag done">' + (pick !== c ? esc(pick) + ' · ' : '') +
          esc(tLabel(pos.get(pick)).replace("Year ", "Y")) + '</span>';
      return '<div class="rrow click" data-course="' + esc(pick || c) + '" title="' + esc(g.join(" or ") + " — " + names) + '">' +
        '<span class="code" style="min-width:auto">' + esc(g.join(" / ")) + '</span>' +
        '<span class="nm">' + esc(names) + '</span>' + tag + '</div>';
    }).join("");
  }

  /* ---------------- GPA (AUS 4.00 scale) ----------------
     quality points = grade points x credit hours; SGPA is the term average,
     CGPA the whole record. Preparatory/non-credit and W/I/N/P are left out. */
  const GRADE_PTS = {"A":4.0,"A-":3.7,"B+":3.5,"B":3.2,"B-":2.9,"C+":2.6,"C":2.3,
                     "C-":2.0,"D+":1.7,"D":1.4,"F":0.0};
  const GRADE_LIST = ["A","A-","B+","B","B-","C+","C","C-","D+","D","F","W","I","P"];
  function currentSemester(){
    const d = new Date(), m = d.getMonth() + 1, y = d.getFullYear();
    const season = (m >= 9 || m === 1) ? "Fall" : (m <= 4 ? "Spring" : "Summer");
    return {season:season, year:y, label:season + " " + y};
  }
  // The latest attempt is the one that counts: the later of the course's own
  // term and any retake term. Returns a term index, or -1 when unplaced.
  function lastAttemptIdx(code, pos){
    const pm = pos || placements();
    let last = pm.get(code);
    if(last === undefined) last = -1;
    for(const rt of (S.retakes[code] || [])){ const i = termIndexOf(rt); if(i > last) last = i; }
    return last;
  }
  function gpaOf(termId){
    const idx = termIndexOf(termId);
    const pos = placements();
    let qp = 0, cr = 0;
    for(const code in S.grades){
      const g = S.grades[code];
      const pts = GRADE_PTS[g];
      if(typeof pts !== "number") continue;
      // the last attempt is the one that counts: the latest of its placement and any retake
      if(lastAttemptIdx(code, pos) !== idx) continue;
      const k = crOf(code);
      qp += pts * k; cr += k;
    }
    return {qp:qp, cr:cr, gpa:cr ? qp / cr : null};
  }
  function gpaAll(){
    let qp = 0, cr = 0;
    for(const t of DEG.terms){ const r = gpaOf(t.id); qp += r.qp; cr += r.cr; }
    return {qp:qp, cr:cr, gpa:cr ? qp / cr : null};
  }
  function gpaCard(){
    const all = gpaAll();
    const rows = DEG.terms.map(t => {
      const r = gpaOf(t.id);
      if(!r.cr) return "";
      return '<div class="rrow"><span class="nm">' + esc(t.label) + '</span>' +
        '<span class="tag' + (r.gpa >= 2 ? " done" : " miss") + '">' + r.gpa.toFixed(2) + '</span></div>';
    }).join("");
    const cur = currentSemester();
    return '<section class="reqcard"><div class="rc-head"><h3>GPA</h3><span>' + (all.cr ? all.cr + " ch graded" : "no grades yet") + '</span></div>' +
      '<div class="rc-body">' +
        '<p class="rc-note" style="margin:0 0 8px">Today is ' + esc(new Date().toDateString()) + ' — current semester: <b>' + esc(cur.label) + '</b>.</p>' +
        (rows || '<p class="rc-note">Open a course and set its grade to see semester and cumulative GPA.</p>') +
        (all.cr ? '<div class="rrow"><span class="nm"><b>Cumulative</b></span><span class="tag' + (all.gpa >= 2 ? " done" : " miss") + '">' + all.gpa.toFixed(2) + '</span></div>' : "") +
      '</div></section>';
  }

  function renderReq(){
    applyConc();
    const p = computeProgress();
    const pos = placements();
    const areasDone = p.areasDone + (p.extraAreaDone ? 1 : 0);
    const issues = p.issues;
    const hardIssues = issues.filter(i => i.lvl !== "info");

    const majorCard =
      '<section class="reqcard">' +
        '<div class="rc-head"><h3>Major requirements</h3><span>' + p.coreDone + ' of ' + p.coreAll + ' · ' + DEG.coreCh + ' ch</span></div>' +
        '<div class="rc-bar' + (p.coreDone === p.coreAll ? " full" : "") + '"><i style="width:' + (p.coreDone / p.coreAll * 100) + '%"></i></div>' +
        '<div class="rc-body">' + reqRows(DEG.core, pos) + '</div>' +
        '<p class="rc-note">The ' + DEG.core.length + ' courses the ' + DEG.short + ' program requires (' + DEG.coreCh + ' credit hours), including NGN 397 professional training.</p>' +
      '</section>';

    const gerCard =
      '<section class="reqcard">' +
        '<div class="rc-head"><h3>General education</h3><span>' + areasDone + ' of 5 areas</span></div>' +
        '<div class="rc-bar' + (areasDone === 5 ? " full" : "") + '"><i style="width:' + (areasDone / 5 * 100) + '%"></i></div>' +
        '<div class="rc-body">' +
          DEG.areaOrder.map(a => {
            const list = p.areaPlaced[a];
            const tag = list.length ? (list[0] + (list.length > 1 ? " +" + (list.length - 1) : "")) : "0 of 1";
            return '<div class="rrow"><span class="code" style="min-width:auto">' + (list.length ? "✓" : "○") + '</span>' +
              '<span class="nm">' + esc(DEG.areas[a].name) + '</span>' +
              '<span class="tag' + (list.length ? " done" : " miss") + '">' + esc(tag) + '</span></div>';
          }).join("") +
          '<div class="rrow"><span class="code" style="min-width:auto">' + (p.extraAreaDone ? "✓" : "○") + '</span>' +
            '<span class="nm">Additional core-area course</span>' +
            '<span class="tag' + (p.extraAreaDone ? " done" : " miss") + '">' + (p.extraAreaDone ? "done" : (p.areaCr + " of 15 ch")) + '</span></div>' +
          '<div class="rrow"><span class="code" style="min-width:auto">—</span><span class="nm" style="color:var(--muted)">Fixed general-education courses (coloured as core)</span><span class="tag">required</span></div>' +
          gerFixedRows(DEG.gerFixed.filter(c => DEG.core.indexOf(c) === -1), pos) +
          reqRows(["NGN 211"], pos) +
        '</div>' +
        '<p class="rc-note">Core areas need one course each plus one more from any area (15 ch). CHM 101, PHY 101, MTH 103/104, WRI 101/102 and ENG 204 are fixed by the program. NGN 211 counts for both GER statistics and the major.' +
          (gerAltGroups().length
            ? ' Either sequence fills a slot once: ' + gerAltGroups().map(g => g.join(" or ")).join(", ") + '.'
            : '') + '</p>' +
      '</section>';

    const mjeRows = Array.from(pos.keys()).filter(isMje);
    const freeCarry = Array.from(pos.keys()).filter(c => bucketOf(c) === "free");
    const genericRows = S.transfers.map((t, i) => ({t:t, i:i})).filter(o => !o.t.code).map(o =>
      '<div class="rrow click" data-xid="' + o.i + '">' +
        '<span class="code" style="min-width:auto">—</span>' +
        '<span class="nm">' + esc(o.t.label) + '</span>' +
        '<span class="tag done">Transfer · ' + xferCr(o.t) + ' ch</span></div>').join("");
    const mjeRuleRows = (DEG.mje.groups && DEG.mje.groups.length)
      ? p.mjeDetail.map(g =>
          '<div class="rrow"><span class="code" style="min-width:auto">' + esc(g.label) + '</span>' +
            '<span class="nm">Major electives for this major</span>' +
            '<span class="tag' + (g.counted >= g.total ? " done" : " miss") + '">' + g.counted + ' / ' + g.total + ' ch</span></div>' +
          '<div class="rrow"><span class="code" style="min-width:auto">· core</span><span class="nm">' +
            (DEG.mje.conc ? esc(DEG.mje.conc.reqLabel) :
              (g.breadthMax ? 'From the required list — min ' + g.coreMin + ' ch' : 'From the elective list')) + '</span>' +
            '<span class="tag' + (g.coreCounted >= g.coreMin ? " done" : " miss") + '">' + Math.min(g.coreCr, g.total) + ' / ' + g.coreMin + ' ch</span></div>' +
          (g.breadthMax
            ? '<div class="rrow"><span class="code" style="min-width:auto">· breadth</span><span class="nm">' +
            (DEG.mje.conc ? esc(DEG.mje.conc.elecLabel) : 'From the breadth list — max ' + g.breadthMax + ' ch') + '</span>' +
              '<span class="tag' + (g.brCr > g.breadthMax ? " miss" : "") + '">' + g.breadthCounted + ' / ' + g.breadthMax + ' ch</span></div>'
            : "")).join("")
      : '<div class="rrow"><span class="code" style="min-width:auto">required</span><span class="nm">' +
          (DEG.mje.conc ? esc(DEG.mje.conc.reqLabel) :
            (DEG.mje.breadth.length ? 'From the required list — min ' : 'Major electives from the list — ') + DEG.mje.coreMin + ' ch') + '</span>' +
          '<span class="tag' + (p.coreListCr >= DEG.mje.coreMin ? " done" : " miss") + '">' + Math.min(p.coreListCr, DEG.mje.total) + ' / ' + DEG.mje.coreMin + ' ch</span></div>' +
        (DEG.mje.breadth.length
          ? '<div class="rrow"><span class="code" style="min-width:auto">electives</span><span class="nm">' +
            (DEG.mje.conc ? esc(DEG.mje.conc.elecLabel) : 'From the breadth list — max ' + DEG.mje.breadthMax + ' ch') + '</span>' +
            '<span class="tag' + (p.breadthCr > DEG.mje.breadthMax ? " miss" : "") + '">' + p.breadthCr + ' / ' + DEG.mje.breadthMax + ' ch</span></div>'
          : "");
    // sub-rules carried in the degree data: the non-ELE cap (BSEE) and the DSC
    // minimum inside the elective quota (BSDSC). Shown under the quota rows.
    const mr = p.mjeRules || {};
    const mjeSubRows = [];
    if(mr.nonEle){
      mjeSubRows.push(
        '<div class="rrow" title="' + esc(mr.nonEle.list.length ? "Non-ELE courses placed: " + mr.nonEle.list.join(", ") : "No non-ELE course placed yet") + '">' +
          '<span class="code" style="min-width:auto">· non-ELE</span>' +
          '<span class="nm">At most ' + (mr.nonEle.max === 1 ? "one course" : mr.nonEle.max + " courses") + ' from outside ELE may count</span>' +
          '<span class="tag' + (mr.nonEle.count > mr.nonEle.max ? " flag" : "") + '">' + mr.nonEle.count + ' / ' + mr.nonEle.max + '</span></div>');
    }
    if(mr.dsc){
      mjeSubRows.push(
        '<div class="rrow" title="At least ' + mr.dsc.min + ' ch of the ' + DEG.mje.total + ' ch major electives must be DSC-coded courses">' +
          '<span class="code" style="min-width:auto">· DSC min</span>' +
          '<span class="nm">At least ' + mr.dsc.min + ' ch in DSC-coded courses</span>' +
          '<span class="tag' + (mr.dsc.cr >= mr.dsc.min ? " done" : (mr.dsc.list.length ? " flag" : "")) + '">' +
            mr.dsc.cr + ' / ' + mr.dsc.min + ' ch</span></div>');
    }
    const electCard =
      '<section class="reqcard">' +
        '<div class="rc-head"><h3>Major electives</h3><span>' + p.mjeCounted + ' of ' + DEG.mje.total + ' ch</span></div>' +
        '<div class="rc-bar' + (p.mjeCounted >= DEG.mje.total ? " full" : "") + '"><i style="width:' + Math.min(100, p.mjeCounted / DEG.mje.total * 100) + '%"></i></div>' +
        '<div class="rc-body">' + mjeRuleRows + mjeSubRows.join("") +
          (mjeRows.length ? reqRows(mjeRows, pos) : '<p class="dsec-note">No major electives chosen yet — pick them from the board.</p>') +
        '</div>' +
        '<div class="rc-head" style="border-top:1px solid var(--line-2)"><h3>Free electives</h3><span>' + p.freeCr + ' of ' + DEG.free + ' ch</span></div>' +
        '<div class="rc-bar' + (p.freeCr >= DEG.free ? " full" : "") + '"><i style="width:' + Math.min(100, p.freeCr / DEG.free * 100) + '%"></i></div>' +
        '<div class="rc-body">' +
          (freeCarry.length || genericRows
            ? (freeCarry.length ? reqRows(freeCarry, pos) : "") + genericRows
            : '<p class="dsec-note">Any ' + Math.round(DEG.free / 3) + ' courses (' + DEG.free + ' ch) of your choice.</p>') +
        '</div>' +
        '<p class="rc-note">' + (DEG.double
            ? 'Each major’s elective rule has to be met in its own right. A course that sits on both lists counts for both, which is why ' + DEG.mje.total + ' ch covers the ' + (DEG.mje.groups || []).map(g => g.total).join(' + ') + ' ch of the two majors.'
            : 'Degree total: ' + p.total + ' of ' + DEG.total + ' ch. Major electives beyond ' + DEG.mje.total + ' ch roll into free electives.') + '</p>' +
      '</section>';

    const issueCard =
      '<section class="reqcard">' +
        '<div class="rc-head"><h3>Issues</h3><span>' + (hardIssues.length ? hardIssues.length + " to review" : "none") + '</span></div>' +
        '<div class="issue-list">' +
          (issues.length ? issues.map(i => {
            const t = i.term ? termById(i.term) : null;
            return '<button class="issue ' + i.lvl + '" type="button" data-issue-term="' + esc(i.term || "") + '" data-issue-code="' + esc(i.code || "") + '">' +
              '<span class="ico">' + (i.lvl === "warn" ? "!" : i.lvl === "error" ? "×" : "i") + '</span>' +
              '<span><b>' + (i.code ? esc(i.code) : (t ? esc(t.label) : "Plan")) + '</b> — ' + esc(i.msg) +
              '<span>' + (t ? esc(t.label) : "") + '</span></span></button>';
          }).join("") : '<div class="empty-ok">No problems found. Every prerequisite is in an earlier semester.</div>') +
        '</div>' +
        '<p class="rc-note">Prerequisites must be completed in an <em>earlier</em> semester; corequisites may be taken alongside. Click an issue to find it on the board.</p>' +
      '</section>';

    let dmBanner = "";
    if(DEG.double){
      const separate = (DEG.parts || []).reduce((s, p) => s + (DEGREES[p] ? DEGREES[p].total : 0), 0);
      const saved = separate - DEG.total;
      dmBanner =
        '<div class="dm-banner">' +
          '<div class="dm-title">Double major · ' + esc(DEG.short) + '</div>' +
          '<p>' + esc(DEG.why || "") + '</p>' +
          '<p class="dm-facts">' + DEG.total + ' ch in total, spread over ' +
            (DEG.terms.filter(t => t.season !== "Summer").length / 2) + ' years. Taking the two degrees separately would be ' +
            separate + ' ch — the shared general education, shared core and shared electives save ' + saved + ' ch.</p>' +
        '</div>';
    }
    $("#reqGrid").innerHTML = dmBanner + '<div class="reqcol">' + majorCard + '</div><div class="reqcol">' + gerCard + electCard + minorCard() + issueCard + '</div>';
  }
  function onReqClick(e){
    const mp = e.target.closest("[data-minorplace]");
    if(mp){
      const n = autoPlaceMinorSingles();
      save(); render();
      toast(n ? "Placed " + n + " minor course" + (n === 1 ? "" : "s")
              : "Still no legal term — the note in the minor card says why");
      return;
    }
    const issue = e.target.closest("[data-issue-code], [data-issue-term]");
    if(issue){
      const code = issue.dataset.issueCode, term = issue.dataset.issueTerm;
      setPage("plan");
      flash(code || term);
      return;
    }
    const x = e.target.closest("[data-xid]");
    if(x){ openXferModal(Number(x.dataset.xid)); return; }
    const course = e.target.closest("[data-course]");
    if(course) openModal(course.dataset.course);
  }
  function flash(key){
    if(!key) return;
    const el = document.querySelector('.chip[data-code="' + key + '"]') || document.querySelector('.term[data-term="' + key + '"]');
    if(!el) return;
    el.scrollIntoView({block:"center", behavior:"smooth"});
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1500);
  }

  /* ---------------- toast ---------------- */
  let toastTimer = null;
  function toast(msg, actionHtml, ms){
    const el = $("#toast");
    el.innerHTML = "<span>" + esc(msg) + "</span>" + (actionHtml || "");
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms || 4200);
  }

  /* ---------------- navigation ---------------- */
  function setPage(p){
    if(p === "req") renderReq();
    closeDrawer(); closeModal();
    $$(".tab").forEach(b => b.classList.toggle("is-active", b.dataset.page === p));
    $$(".page").forEach(s => s.classList.toggle("is-active", s.id === "page-" + p));
    UI.page = p;
    if(p === "week"){ const c = $("#calScroll"); if(c) c.scrollTop = 0; }
    if(p === "reg" && window.RegApp) window.RegApp.show();
    if(p === "sched" && window.RegApp) window.RegApp.showSched();
    document.body.classList.toggle("on-week", p === "week");
    try{ localStorage.setItem("aus.tab", p); }catch(e){}
    try{
      const u = new URL(location.href);
      if(u.searchParams.get("tab") !== p){ u.searchParams.set("tab", p); history.replaceState(null, "", u); }
    }catch(e){}
  }

  /* ---------------- render ---------------- */
  function render(){
    applyConc();
    renderOverview();
    renderBoard();
    if(UI.page === "req") renderReq();
  }

  /* ---------------- events ---------------- */
  function bindGlobal(){
    $("#board").addEventListener("click", e => {
      const add = e.target.closest("[data-add]");
      if(add){ openDrawer(add.dataset.add, "all"); return; }
      const ghost = e.target.closest("[data-slot]");
      if(ghost){ openDrawer(ghost.dataset.term, ghost.dataset.slot, ghostOptions(ghost)); return; }
      const chip = e.target.closest("[data-code]");
      if(chip){
        // skip only if the sheet really opened on pointerup — a failed open must
        // not swallow the click as well
        const alreadyOpen = Date.now() - (UI.lastTap || 0) < 500 &&
                            $("#modal").classList.contains("show");
        if(alreadyOpen) return;
        safeOpen(chip.dataset.code);
        return;
      }
    });

    // A chip is a <button> inside a draggable card: on a touch screen, or when the
    // mouse moves a pixel while pressing, the browser starts a drag and the click
    // never arrives. Opening on pointerup (with a small movement threshold) means
    // the sheet always appears.
    let tap = null;
    $("#board").addEventListener("pointerdown", e => {
      const chip = e.target.closest("[data-code]");
      tap = chip ? {code: chip.dataset.code, x: e.clientX, y: e.clientY, t: Date.now()} : null;
    });
    $("#board").addEventListener("pointerup", e => {
      if(!tap) return;
      const moved = Math.abs(e.clientX - tap.x) + Math.abs(e.clientY - tap.y);
      if(moved < 10 && Date.now() - tap.t < 900){
        UI.lastTap = Date.now();
        safeOpen(tap.code);
      }
      tap = null;
    });
    $("#board").addEventListener("pointercancel", () => { tap = null; });

    // Touch screens do not reliably deliver pointerdown/click to a draggable chip;
    // handle the touch sequence directly so a tap always opens the course sheet.
    let ttap = null;
    $("#board").addEventListener("touchstart", e => {
      const chip = e.target.closest("[data-code]");
      const t = e.touches && e.touches[0];
      ttap = (chip && t) ? {code: chip.dataset.code, x: t.clientX, y: t.clientY, t: Date.now()} : null;
    }, {passive:true});
    $("#board").addEventListener("touchend", e => {
      if(!ttap) return;
      const t = e.changedTouches && e.changedTouches[0];
      const moved = t ? Math.abs(t.clientX - ttap.x) + Math.abs(t.clientY - ttap.y) : 99;
      if(moved < 14 && Date.now() - ttap.t < 900){
        UI.lastTap = Date.now();
        if(e.cancelable) e.preventDefault();
        safeOpen(ttap.code);
      }
      ttap = null;
    }, {passive:false});
    $("#board").addEventListener("touchcancel", () => { ttap = null; });

    // Drag with pointer events instead of HTML5 drag-and-drop. Native drag on a
    // <button> swallows the press on some devices, which made chips open nothing.
    let drag = null;
    $("#board").addEventListener("pointerdown", e => {
      const chip = e.target.closest("[data-code]");
      if(!chip || e.button === 2) return;
      drag = {code: chip.dataset.code, x: e.clientX, y: e.clientY, el: chip,
              retake: chip.classList.contains("retake"),
              from: (chip.closest("[data-term]") || {}).dataset ? chip.closest("[data-term]").dataset.term : null,
              started: false, ghost: null};
    });
    $("#board").addEventListener("pointermove", e => {
      if(!drag) return;
      const dist = Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
      if(!drag.started && dist > 12){
        drag.started = true;
        drag.el.classList.add("dragging");
        const g = drag.el.cloneNode(true);
        g.className = "chip drag-ghost";
        g.style.cssText = "position:fixed;pointer-events:none;z-index:99999;opacity:.92;width:" +
                          drag.el.offsetWidth + "px;margin:0";
        document.body.appendChild(g);
        drag.ghost = g;
      }
      if(drag.started){
        drag.ghost.style.left = (e.clientX + 14) + "px";
        drag.ghost.style.top  = (e.clientY - 16) + "px";
        const over = document.elementFromPoint(e.clientX, e.clientY);
        const term = over && over.closest("[data-term]");
        $$(".term.dragover").forEach(t => t.classList.remove("dragover"));
        if(term) term.classList.add("dragover");
      }
    });
    $("#board").addEventListener("pointerup", e => {
      if(!drag) return;
      const d = drag; drag = null;
      if(!d.started) return;                       // a tap: the tap handler deals with it
      const over = document.elementFromPoint(e.clientX, e.clientY);
      const term = over && over.closest("[data-term]");
      $$(".term.dragover").forEach(t => t.classList.remove("dragover"));
      d.el.classList.remove("dragging");
      if(d.ghost) d.ghost.remove();
      if(term && term.dataset.term !== d.from){
        if(d.retake) moveRetake(d.code, d.from, term.dataset.term);
        else moveCourse(d.code, term.dataset.term);
      }
      UI.lastTap = Date.now();                     // do not also open the sheet
    });
    $("#board").addEventListener("pointercancel", () => {
      if(!drag) return;
      if(drag.ghost) drag.ghost.remove();
      if(drag.el) drag.el.classList.remove("dragging");
      $$(".term.dragover").forEach(t => t.classList.remove("dragover"));
      drag = null;
    });

    $("#startbar").addEventListener("click", e => {
      if(e.target.closest("[data-loadstd]")) loadStandard();
    });
    $("#plantools").addEventListener("click", e => {
      if(e.target.closest("[data-clearplan]")) clearAll();
      else if(e.target.closest("[data-loadstd]")) loadStandard();
      else if(e.target.closest("[data-summer]")){
        STATE.showSummer = !STATE.showSummer; save(); renderBoard();
        toast(STATE.showSummer ? "Empty summer terms shown" : "Empty summer terms hidden");
      }
    });
    $("#xfer").addEventListener("click", e => {
      if(e.target.closest("[data-xadd]")){ openDrawer(null, "transfer"); return; }
      const chip = e.target.closest("[data-xid]");
      if(chip) openXferModal(Number(chip.dataset.xid));
    });

    // tabs
    $$(".tab").forEach(b => b.addEventListener("click", () => setPage(b.dataset.page)));

    // scrim / modal
    $("#scrim").addEventListener("click", () => {
      if(Date.now() - (UI.panelOpenedAt || 0) < 400) return;   // same gesture that opened it
      if($("#modal").classList.contains("show")) closeModal(); else closeDrawer();
    });
    document.addEventListener("keydown", e => {
      if(e.key === "Escape"){
        if($("#modal").classList.contains("show")) closeModal();
        else if(UI.drawer) closeDrawer();
      }
    });
    $("#modal").addEventListener("click", e => {
      if(e.target.closest("[data-mclose]")) return closeModal();
      const row = e.target.closest("[data-minor]");
      if(row){ setMinor(row.dataset.minor || null); return; }
      const crow = e.target.closest("[data-conc]");
      if(crow){ setConc(crow.dataset.conc || null); return; }
    });

    // program selector — single majors, then double majors
    const sel = $("#degreeSel");
    const opt = id => '<option value="' + id + '"' + (id === STATE.degree ? " selected" : "") + '>' +
      DEGREES[id].name + " · " + (DEGREES[id].double ? DEGREES[id].total + " ch" : DEGREES[id].short) +
      '</option>';
    const singles = Object.keys(DATA.degrees);
    const doubles = Object.keys(DATA.doubles || {});
    sel.innerHTML =
      '<optgroup label="Single major">' + singles.map(opt).join("") + '</optgroup>' +
      (doubles.length ? '<optgroup label="Double major">' + doubles.map(opt).join("") + '</optgroup>' : "");
    sel.addEventListener("change", e => {
      const id = e.target.value;
      if(!DEGREES[id]) return;
      STATE.degree = id;
      DEG = DEGREES[id];
      save();
      closeDrawer();
      closeModal();
      render();
      if(UI.page === "req") renderReq();
      updateFootnotes();
      toast("Switched to " + DEG.name + " · " + DEG.short);
    });
  }

  /* ---------------- plan actions ---------------- */
  function snapshot(){
    return {
      terms: JSON.parse(JSON.stringify(STATE.plans[STATE.degree])),
      transfers: JSON.parse(JSON.stringify(STATE.transfers[STATE.degree])),
      autoMinor: STATE.autoMinor[STATE.degree] ? JSON.parse(JSON.stringify(STATE.autoMinor[STATE.degree])) : null,
      retakes: JSON.parse(JSON.stringify(S.retakes)),
      grades: JSON.parse(JSON.stringify(S.grades))
    };
  }
  function restoreSnapshot(snap, msg){
    STATE.plans[STATE.degree] = snap.terms;
    STATE.transfers[STATE.degree] = snap.transfers;
    STATE.autoMinor[STATE.degree] = snap.autoMinor || null;
    STATE.retakes[STATE.degree] = snap.retakes || {};
    STATE.grades[STATE.degree] = snap.grades || {};
    save(); render();
    if(UI.page === "req") renderReq();
    if(msg) toast(msg);
  }
  function undoToast(msg, snap){
    toast(msg, '<button type="button" id="undoPlan">Undo</button>', 7000);
    const b = $("#undoPlan");
    if(b) b.addEventListener("click", () => {
      restoreSnapshot(snap, "Restored your plan");
      $("#toast").classList.remove("show");
    });
  }
  function loadStandard(){
    const snap = snapshot();
    const terms = {};
    for(const t of DEG.terms) terms[t.id] = (DEG.seed[t.id] || []).slice();
    STATE.plans[STATE.degree] = terms;
    STATE.transfers[STATE.degree] = [];
    STATE.autoMinor[STATE.degree] = null;
    STATE.retakes[STATE.degree] = {};
    STATE.grades[STATE.degree] = {};
    // a minor that stayed applied gets another go at the fresh sequence: before
    // this, loading the standard plan dropped the minor's courses and left its
    // credit in the denominator for good
    const minorPlaced = autoPlaceMinorSingles();
    save(); render();
    if(UI.page === "req") renderReq();
    const yrs = Math.round(DEG.terms.filter(t => t.season !== "Summer").length / 2);
    undoToast("Standard " + yrs + "-year plan loaded" + (minorPlaced
      ? " · " + minorPlaced + " minor course" + (minorPlaced === 1 ? "" : "s") + " placed" : ""), snap);
  }
  function clearAll(){
    const snap = snapshot();
    STATE.plans[STATE.degree] = freshTerms(DEG);
    STATE.transfers[STATE.degree] = [];
    STATE.autoMinor[STATE.degree] = null;
    STATE.retakes[STATE.degree] = {};
    STATE.grades[STATE.degree] = {};
    save(); render();
    if(UI.page === "req") renderReq();
    undoToast("Plan cleared", snap);
  }

  function updateFootnotes(){
    document.title = "AUS Degree Planner — " + DEG.name;
    $("#footnote").textContent =
      "Standard " + DEG.short + " sequence from the AUS Undergraduate Catalog " + DEG.catalog +
      " (p." + DEG.page + "). Maximum load 19 ch per semester. " +
      "Availability comes from the AUS class search across " + OFFER_SAMPLED.length + " terms, " +
      OFFER_SAMPLED[0] + " to " + OFFER_SAMPLED[OFFER_SAMPLED.length - 1] + " — " +
      "a season counts as offered if a section ran in either year. " +
      "Drag any course to another semester, or click it for prerequisites, moving and removal.";
  }

  /* ---------------- boot ---------------- */
  function boot(){
    render();
    bindGlobal();
    bindDrawerOnce();
    // initial tab: ?tab= wins, else the last tab used
    let startPage = "plan";
    try{
      const q = new URLSearchParams(location.search).get("tab");
      const saved = localStorage.getItem("aus.tab");
      startPage = ["week","req","plan","reg","sched"].indexOf(q) > -1 ? q : (saved || "plan");
    }catch(e){}
    setPage(startPage);
    if(window.__planRestoreFailed){
      toast("Your saved plan could not be read — it has been kept as aus.plan.v3.corrupt in browser storage.", "", 12000);
    }
    $("#reqGrid").addEventListener("click", onReqClick);
    updateFootnotes();
    $("#reqFootnote").innerHTML =
      '<div style="display:flex;gap:18px;flex-wrap:wrap">' +
        '<button class="linkbtn" id="loadStdBtn" type="button">Load the standard four-year plan</button>' +
        '<button class="linkbtn" id="clearAllBtn" type="button">Clear the whole plan</button>' +
      '</div>' +
      '<span style="display:block;margin-top:6px">Both actions can be undone from the toast that appears, and the same two buttons sit above the board on the plan page.</span>';
    $("#loadStdBtn").addEventListener("click", loadStandard);
    $("#clearAllBtn").addEventListener("click", clearAll);
  }
  boot();

  // ?diag=1 — an on-screen log of what a click actually does, for when a chip
  // refuses to open on a machine we cannot reproduce.
  if(/[?&]diag=1/.test(location.search)){
    const box = document.createElement("div");
    box.id = "diag";
    box.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:99999;background:#0d0d0d;color:#7df;font:11px/1.45 Consolas,monospace;padding:9px 11px;border-radius:8px;max-width:560px;white-space:pre-wrap;opacity:.95;pointer-events:none";
    document.body.appendChild(box);
    const stamp = (document.querySelector(".buildstamp") || {}).textContent || "";
    const log = m => {
      const line = new Date().toLocaleTimeString() + "  " + m;
      box.textContent = (line + String.fromCharCode(10) + box.textContent)
        .split(String.fromCharCode(10)).slice(0, 9).join(String.fromCharCode(10));
    };
    log("diag · " + stamp.replace(" · if this date looks old, press Ctrl+Shift+R", ""));
    window.__diagLog = log;
    window.addEventListener("error", ev => log("ERROR " + ev.message + " @ " + (ev.filename||"").split("/").pop() + ":" + ev.lineno));
    ["pointerdown","pointerup","click","touchstart","touchend"].forEach(t => {
      document.querySelector("#board").addEventListener(t, e => {
        const c = e.target.closest("[data-code]");
        log(t + " → " + (c ? c.dataset.code : (e.target.className || e.target.tagName)));
      }, true);
    });
    document.addEventListener("click", () => setTimeout(() => {
      log("sheet open? " + document.querySelector("#modal").classList.contains("show"));
    }, 80), true);
  }

  // expose for the week page
  window.PlanApp = {
    openModal:openModal, setPage:setPage,
    state:() => STATE,
    deg:() => DEG,
    degrees:DEGREES,
    terms:() => DEG.terms.map((t, i) => ({id:t.id, label:t.label, index:i, courses:((STATE.plans[STATE.degree] || {})[t.id] || []).slice()})),
    placements:placements,
    recOf:recOf,
    canon:canon,
    titleOf:titleOf,
    crOf:crOf,
    bucketOf:bucketOf,
    bucketLabel:bucketLabel,
    isTransferred:isTransferred,
    noteOf:noteOf,
    saveNote:saveNote,
    toast:(m) => toast(m),
    seasonOf:(id) => seasonOf(id)
  };
})();
