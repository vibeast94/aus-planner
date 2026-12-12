/* ==========================================================================
   Registration — live sections, clash checking, schedule generation
   Data path:  /api/sections?term=..&codes=..   (local server -> AUS Banner)
               falls back to sections_<term>.json when the server has no API
   ========================================================================== */
(function(){
  const DATA = JSON.parse(document.getElementById("appdata").textContent);
  const CAT = DATA.catalog || {}, INDEX = DATA.index || {}, AREAS = DATA.areas || {};
  const OFFER = DATA.offer || {};

  const TERMS = [
    ["202720", "Spring 2027", "s"], ["202710", "Fall 2026", "f"],
    ["202640", "Summer II 2026", "u"], ["202630", "Summer I 2026", "u"],
    ["202620", "Spring 2026", "s"], ["202610", "Fall 2025", "f"],
    ["202540", "Summer II 2025", "u"], ["202530", "Summer I 2025", "u"]
  ];
  const TERM_LABEL = Object.fromEntries(TERMS.map(t => [t[0], t[1]]));
  const TERM_SEASON = Object.fromEntries(TERMS.map(t => [t[0], t[2]]));
  const KEY = "aus.reg.v2";
  const LIMIT = 40;
  const NODE_BUDGET = 250000;

  const R = {
    planTerm:null, banner:"202720",
    data:{}, catalog:null, pick:{}, gen:{},
    loading:false, error:null, source:null, live:null,
    results:null, schedIndex:0, alerts:null, started:false
  };

  const $ = s => document.querySelector(s);
  const toast = m => (window.PlanApp && PlanApp.toast ? PlanApp.toast(m) : (console.log("[reg]", m), null));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const DAY = {1:"Mon",2:"Tue",3:"Wed",4:"Thu",5:"Fri",6:"Sat",7:"Sun"};
  const hm = m => { const h = Math.floor(m/60), mm = m%60, ap = h < 12 ? "AM" : "PM", hh = h%12 === 0 ? 12 : h%12;
    return hh + ":" + String(mm).padStart(2,"0") + " " + ap; };
  const dayTxt = d => (d || []).map(x => DAY[x] || x).join("/");
  const codeTitle = c => (CAT[c] && CAT[c].t) || c;
  const codeCr = c => (CAT[c] && CAT[c].cr != null ? CAT[c].cr : 3);
  const recOf = c => CAT[c] || (INDEX[c] ? {r:(INDEX[c][2] ? [["pre", INDEX[c][2]]] : [])} : {r:[]});
  const numOf = c => { const m = /(\d{3,5})/.exec(c); return m ? Number(m[1]) : 0; };
  const subjOf = c => c.split(" ")[0];
  const isOpen = s => s.cap == null || s.enr == null ? true : (s.enr < s.cap && s.open !== false);

  /* ---------------------------------------------------------------- storage */
  const planKey = () => (PlanApp.state().degree || "deg") + ":" + R.planTerm + ":" + R.banner;
  function loadSaved(){
    try{
      const all = JSON.parse(localStorage.getItem(KEY) || "{}");
      const box = all[planKey()] || {};
      R.pick = box.pick || {};
      R.gen = box.gen || {};
    }catch(e){ R.pick = {}; R.gen = {}; }
  }
  function saveSaved(){
    try{
      const all = JSON.parse(localStorage.getItem(KEY) || "{}");
      all[planKey()] = {pick:R.pick, gen:R.gen};
      localStorage.setItem(KEY, JSON.stringify(all));
    }catch(e){}
  }

  /* ------------------------------------------------------------------ terms */
  function termsWithCourses(){ return PlanApp.terms().filter(t => t.courses.length); }
  function defaultPlanTerm(){ const w = termsWithCourses(); return w.length ? (w[1] || w[0]).id : null; }
  const seasonOf = id => PlanApp.seasonOf(id);

  /* ------------------------------------------------------------------- data */
  function paint(){
    const body = $("#regBody");
    if(!body) return;
    const term = PlanApp.terms().find(t => t.id === R.planTerm);
    if(!term || !term.courses.length){
      body.innerHTML = '<div class="reg-empty">Nothing scheduled in ' + esc(term ? term.label : "this term") +
        ' yet. Add courses on the Degree plan tab and they appear here.</div>';
      return;
    }
    if(R.loading && !Object.keys(R.data).length){ body.innerHTML = skeleton(term); return; }
    if(R.error){
      body.innerHTML = '<div class="reg-empty">Could not read the class list (' + esc(R.error) + '). ' +
        'Start the site with <code>start-planner.vbs</code> so live seats are available.</div>';
      return;
    }
    body.innerHTML = bodyHtml(term);
  }
  function skeleton(term){
    return '<div class="reg-summary"><div class="rs-item"><b>' + term.courses.length + '</b><span>courses</span></div>' +
      '<div class="rs-item"><b>' + term.courses.reduce((n,c) => n + codeCr(c), 0) + '</b><span>credit hours</span></div>' +
      '<div class="rs-item"><b>…</b><span>reading seats</span></div></div>' +
      term.courses.map(c => '<section class="reg-course"><header class="rc-head"><div class="rc-id">' +
        '<span class="rc-code">' + esc(c) + '</span><span class="rc-title">' + esc(codeTitle(c)) + '</span></div>' +
        '<div class="rc-state"><span class="rc-count">loading sections…</span></div></header>' +
        '<div class="rs-list">' + [0,1,2].map(() => '<div class="rs-skel"></div>').join("") + '</div></section>').join("");
  }

  function fetchLive(term, codes, fresh){
    const url = "api/sections?term=" + encodeURIComponent(R.banner) +
      "&codes=" + encodeURIComponent(codes.join(",")) + "&all=1" + (fresh ? "&fresh=1" : "");
    return fetch(url, {cache:"no-store"}).then(r => {
      if(!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(j => {
      if(!j.ok) throw new Error(j.error || "api error");
      let got = 0;
      for(const code in j.sections){
        const list = (j.sections[code] && j.sections[code].sections) || [];
        if(list.length){ R.data[code] = list; got++; }
      }
      if(!got) throw new Error("Banner returned no sections");
      if(j.catalog) R.catalog = j.catalog;
      R.source = "live";
      R.live = {at:j.fetchedAt, ms:j.ms, cached:j.cached, age:(j.age != null ? j.age : null)};
      return true;
    });
  }
  function fetchStatic(term, codes){
    return fetch("sections_" + R.banner + ".json", {cache:"no-store"})
      .then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(j => {
        const by = {};
        for(const s of (j.sections || [])){
          const code = ((s.s || "").trim() + " " + (s.n || "").trim()).trim();
          (by[code] = by[code] || []).push(s);
        }
        for(const k in by) by[k].sort((a,b) => String(a.seq).localeCompare(String(b.seq)));
        for(const code of codes) R.data[code] = by[code] || [];
        const cat = {};
        for(const code in by){
          const list = by[code];
          cat[code] = [list.length, list.filter(isOpen).length,
                       list.reduce((n, x) => n + Math.max(0, (x.cap || 0) - (x.enr || 0)), 0)];
        }
        R.catalog = cat;
        R.source = "file";
        R.live = {at:(j.fetchedAt || "").slice(11,19) || "saved", ms:0, cached:true};
        return true;
      });
  }
  function sig(){
    const t = PlanApp.terms().find(x => x.id === R.planTerm);
    return (t ? t.courses.join(",") : "") + "|" + R.banner;
  }
  function load(fresh){
    const term = PlanApp.terms().find(t => t.id === R.planTerm);
    if(!term || !term.courses.length){ R.loading = false; paint(); return Promise.resolve(); }
    R.loadedSig = sig();
    const codes = term.courses.slice();
    const haveData = Object.keys(R.data).length > 0;
    R.error = null;
    // the saved list paints instantly; the live pass replaces it when it lands
    R.loading = !haveData;
    paint();
    const first = haveData ? Promise.resolve() : fetchStatic(term, codes).catch(() => {});
    return first
      .then(() => { R.loading = false; paint(); return fetchLive(term, codes, fresh); })
      .then(() => {
        R.loading = false; paint();
        // a fresh click returns the current index at once and rebuilds behind it,
        // so pick the rebuilt one up shortly after
        if(fresh && R.live && R.live.age > 5){
          // a rebuild is running behind that answer: poll quietly until it lands
          R.pending = true; paint();
          let tries = 0;
          const tick = () => {
            tries++;
            if(tries > 14){ R.pending = false; paint(); return; }
            setTimeout(() => load(false).then(() => {
              if(R.live && R.live.age <= 8){ R.pending = false; paint(); }
              else tick();
            }), 2500);
          };
          tick();
        }
      })
      .catch(() => { R.loading = false; paint(); });
  }

  /* -------------------------------------------------------------- rendering */
  function overlap(a, b){
    for(const m1 of a.meet || []){
      for(const m2 of b.meet || []){
        const shared = (m1.d || []).some(d => (m2.d || []).indexOf(d) >= 0);
        if(shared && Math.min(m1.e, m2.e) > Math.max(m1.b, m2.b)) return true;
      }
    }
    return false;
  }
  function pickedSections(term){
    const out = [];
    for(const code of term.courses){
      const crn = R.pick[code];
      const s = (R.data[code] || []).find(x => String(x.crn) === String(crn));
      if(s) out.push({code:code, s:s});
    }
    return out;
  }
  function clashSet(picked){
    const bad = new Set(), pairs = [];
    for(let i = 0; i < picked.length; i++){
      for(let j = i + 1; j < picked.length; j++){
        if(overlap(picked[i].s, picked[j].s)){
          bad.add(String(picked[i].s.crn)); bad.add(String(picked[j].s.crn));
          pairs.push(picked[i].code + " × " + picked[j].code);
        }
      }
    }
    return {bad:bad, pairs:pairs};
  }

  function sectionRow(s, code, picked, bad){
    const clash = bad.has(String(s.crn));
    const open = isOpen(s);
    const seats = s.cap == null ? "—" : (s.enr != null ? s.enr + " / " + s.cap : "? / " + s.cap);
    const m = (s.meet || [])[0];
    const time = m ? dayTxt(m.d) + " " + hm(m.b) + "–" + hm(m.e) : "no fixed time";
    const room = m ? [m.bldgLong || m.bldg, m.room].filter(Boolean).join(" ") : "";
    return '<button class="rs-row' + (picked ? " is-picked" : "") + (clash ? " is-clash" : "") + (!open ? " is-full" : "") +
      '" type="button" data-pick="' + esc(code) + '" data-crn="' + esc(s.crn) + '">' +
      '<span class="sr-radio" aria-hidden="true"></span>' +
      '<span class="sr-crn">' + esc(s.crn) + '</span>' +
      '<span class="sr-time">' + esc(time) + '</span>' +
      '<span class="sr-prof">' + esc(s.inst && s.inst.toLowerCase() !== "staff" ? s.inst : "Staff") + '</span>' +
      '<span class="sr-room">' + esc(room) + '</span>' +
      '<span class="sr-seats">' + esc(seats) + '</span>' +
      '<span class="sr-flag">' + (!open ? "full" : clash ? "clash" : "") + '</span></button>';
  }

  function bodyHtml(term){
    const picked = pickedSections(term);
    const cl = clashSet(picked);
    const totalCr = term.courses.reduce((n,c) => n + codeCr(c), 0);
    const fullCount = term.courses.filter(c => { const l = R.data[c] || []; return l.length && !l.some(isOpen); }).length;
    const missing = term.courses.filter(c => !(R.data[c] || []).length);

    let html = '<div class="reg-summary">' +
      '<div class="rs-item"><b>' + term.courses.length + '</b><span>courses</span></div>' +
      '<div class="rs-item"><b>' + totalCr + '</b><span>credit hours</span></div>' +
      '<div class="rs-item' + (fullCount ? " warn" : "") + '"><b>' + fullCount + '</b><span>already full</span></div>' +
      '<div class="rs-item' + (cl.pairs.length ? " bad" : "") + '"><b>' + cl.pairs.length + '</b><span>clashes in your picks</span></div>' +
      '<div class="rs-item' + (missing.length ? " warn" : "") + '"><b>' + missing.length + '</b><span>no section this term</span></div>' +
      '<div class="rs-when">' + liveLabel() + '</div></div>' +
      (cl.pairs.length ? '<div class="reg-alert">' + esc(cl.pairs.join(" · ")) + ' — pick a different section for one of them.</div>' : "");

    html += picksBar(term, picked);
    html += alertsPanel();
    html += '<section class="prof"><div class="prof-head"><h3>Find a professor</h3>' +
      '<p>Search a surname to see every section they teach in ' + esc(TERM_LABEL[R.banner]) + ', with seats.</p></div>' +
      '<input class="prof-in" id="profQ" type="search" placeholder="e.g. Nofal" autocomplete="off">' +
      '<div id="profOut" class="prof-out"></div></section>';

    for(const code of term.courses){
      const secs = R.data[code] || [];
      const pickedCrn = R.pick[code];
      const openN = secs.filter(isOpen).length;
      const note = PlanApp.noteOf(code);
      html += '<section class="reg-course' + (secs.length && !openN ? " is-full" : "") + '">' +
        '<header class="rc-head"><div class="rc-id">' +
          '<span class="rc-code">' + esc(code) + '</span>' +
          '<button class="rc-title" type="button" data-open="' + esc(code) + '">' + esc(codeTitle(code)) + '</button>' +
          '<span class="rc-role">' + esc(PlanApp.bucketLabel(code)) + '</span>' +
          '<span class="rc-cr">' + codeCr(code) + ' ch</span>' +
        '</div><div class="rc-state">' +
          (secs.length ? '<span class="rc-count' + (openN ? "" : " bad") + '">' + openN + ' of ' + secs.length + ' open</span>' : '<span class="rc-count bad">no sections</span>') +
        '</div></header>' +
        (note ? '<div class="rc-note">“' + esc(note) + '”</div>' : "") +
        (secs.length
          ? '<div class="rs-list">' + secs.map(s => sectionRow(s, code, String(pickedCrn) === String(s.crn), cl.bad)).join("") + '</div>'
          : '<p class="rc-none">No section in the ' + esc(TERM_LABEL[R.banner]) + ' list.</p>') +
        '</section>';
    }
    html += recommendations(term);
    return html;
  }

  function ageText(sec){
    if(sec == null) return "";
    if(sec < 15) return "just now";
    if(sec < 90) return sec + " s old";
    const m = Math.round(sec / 60);
    return m + " min old";
  }
  function liveLabel(){
    if(R.loading) return '<span class="live-dot"></span>refreshing…';
    if(!R.live) return "";
    const live = R.source === "live";
    if(!live){
      return '<span class="live-dot"></span>saved list · ' + esc(R.live.at || "") +
        '<button class="linkbtn" type="button" id="regRefresh">refresh</button>';
    }
    // the clock is when Banner was read; the age is how old that reading is now
    return '<span class="live-dot on"></span>seats as of <b>' + esc(R.live.at) + '</b>' +
      (R.live.age != null ? ' · ' + esc(ageText(R.live.age)) : '') +
      (R.live.ms > 1500 ? ' · read in ' + (R.live.ms / 1000).toFixed(1) + ' s' : '') +
      (R.pending ? ' · refreshing…' : '') +
      '<button class="linkbtn" type="button" id="regRefresh">refresh now</button>';
  }

  function profChooser(term){
    const rows = term.courses.map(code => {
      const secs = R.data[code] || [];
      const profs = [...new Set(secs.map(s => s.inst).filter(Boolean))].filter(p => p.toLowerCase() !== "staff").sort();
      if(!profs.length) return "";
      const cur = (R.gen.only && R.gen.only[code]) || [];
      return '<details class="pc"><summary><b>' + esc(code) + '</b>' +
        '<span>' + (cur.length ? cur.length + " allowed" : "any professor") + '</span></summary>' +
        profs.map(p => '<label class="pc-row"><input type="checkbox" data-only="' + esc(code) + '" value="' + esc(p) + '"' +
          (cur.indexOf(p) > -1 ? " checked" : "") + '><span>' + esc(p) + '</span></label>').join("") +
        '</details>';
    }).join("");
    return '<div class="rr-block"><div class="rr-h">Professors allowed in each course</div>' +
      '<p class="rr-none" style="margin:-2px 0 8px">Tick nobody to accept anyone; tick one or more to allow only those.</p>' +
      '<div class="pc-grid">' + rows + '</div></div>';
  }

  function picksBar(term, picked){
    const cr = picked.reduce((n, p) => n + codeCr(p.code), 0);
    if(!picked.length){
      return '<div class="picks-bar"><span class="pb-empty">Pick a section for each course — the picks build your week and feed the schedule finder.</span></div>';
    }
    return '<div class="picks-bar">' +
      '<span class="pb-count"><b>' + picked.length + '</b> of ' + term.courses.length + ' picked · ' + cr + ' ch</span>' +
      '<span class="pb-actions">' +
        '<button class="btn primary" type="button" id="pbWeek">Build my week</button>' +
        '<button class="btn" type="button" id="pbCopy">Copy CRNs</button>' +
        '<button class="btn" type="button" id="pbClear">Clear</button>' +
      '</span></div>';
  }


  /* ---------------------------------------------------------- seat alerts */
  function alertsPanel(){
    const a = R.alerts || {email:"", interval:600, watches:[], mailConfigured:false};
    const mins = Math.round((a.interval || 600) / 60);
    const rows = (a.watches || []).map(w =>
      '<li><b>' + esc(w.code) + '</b><span>\u00a7' + esc(w.seq || "") + ' \u00b7 CRN ' + esc(w.crn) + '</span>' +
      '<button class="linkbtn" type="button" data-unwatch="' + esc(w.crn) + '">remove</button></li>').join("");
    return '<section class="alerts"><div class="al-head"><h3>Seat alerts</h3>' +
      '<p>Checks the public class search every ' + mins + ' min and emails you when a watched section has a seat.</p></div>' +
      '<div class="al-row">' +
        '<input id="alEmail" type="email" placeholder="you@example.com" value="' + esc(a.email || "") + '">' +
        '<select id="alEvery">' + [5, 10, 15, 30].map(m =>
          '<option value="' + (m * 60) + '"' + (mins === m ? " selected" : "") + '>' + m + ' min</option>').join("") + '</select>' +
        '<button class="btn" type="button" id="alSave">Save</button>' +
      '</div>' +
      '<div class="al-row">' +
        '<input id="alCrn" type="text" inputmode="numeric" placeholder="CRN, e.g. 20501">' +
        '<button class="btn" type="button" id="alWatch">Watch this CRN</button>' +
      '</div>' +
      (rows ? '<ul class="al-list">' + rows + '</ul>' : '<p class="al-none">No sections watched yet.</p>') +
      (a.mailConfigured ? '' : '<p class="al-warn">Email is not configured on this computer yet — alerts are written to <code>alerts.log</code> until <code>alerts_config.json</code> exists.</p>') +
      '</section>';
  }

  function loadAlerts(){
    return fetch("api/alerts?action=get", {cache:"no-store"}).then(r => r.json())
      .then(d => { if(d.ok) R.alerts = d; return d; }).catch(() => null);
  }

  function alertsAction(qs){
    return fetch("api/alerts?" + qs, {cache:"no-store"}).then(r => r.json())
      .then(d => {
        if(d.ok){
          R.alerts = Object.assign({}, R.alerts, {
            email: d.email != null ? d.email : R.alerts.email,
            interval: d.interval != null ? d.interval : R.alerts.interval,
            watches: d.watches || R.alerts.watches});
          paint();
          toast("Alert saved");
        } else toast(d.error || "Could not save the alert");
      })
      .catch(() => toast("Alert service is not running — restart start-planner.vbs"));
  }

  /* -------------------------------------------------------------- generator */
  function generator(term){
    const g = R.gen;
    const dayChips = [1,2,3,4,5].map(d =>
      '<label class="dchip"><input type="checkbox" data-gday="' + d + '"' +
        ((!g.days || g.days.indexOf(d) >= 0) ? " checked" : "") + '><span>' + DAY[d] + '</span></label>').join("");
    return '<section class="gen" id="genPanel">' +
      '<header class="gen-head"><div><h3>Build every possible schedule</h3>' +
        '<p>Clash-free combinations of the sections on this page, filtered by your rules.</p></div>' +
        '<span class="gen-actions"><button class="linkbtn" type="button" data-genclear="1">clear professor filters</button>' +
        '<button class="btn primary" type="button" id="genRun">Generate</button></span></header>' +
      '<div class="gen-grid">' +
        '<label class="mini">Start no earlier than<input type="time" id="genStart" value="' + esc(g.start || "") + '"></label>' +
        '<label class="mini">Finish no later than<input type="time" id="genEnd" value="' + esc(g.end || "") + '"></label>' +
        '<div class="mini">Days<span class="dchips">' + dayChips + '</span></div>' +
        '<label class="mini">Never with these professors<input type="text" id="genExclude" placeholder="surname, surname" value="' + esc(g.exclude || "") + '"></label>' +
        '<label class="mini chk"><input type="checkbox" id="genOpen"' + (g.onlyOpen === false ? "" : " checked") + '><span>only sections with seats</span></label>' +
      '</div>' +
      (term ? profChooser(term) : "") +
      '<div id="genOut" class="gen-out">' + (R.results ? resultsHtml() : "") + '</div></section>';
  }

  function readGen(){
    const g = R.gen;
    g.start = ($("#genStart") || {}).value || "";
    g.end = ($("#genEnd") || {}).value || "";
    g.exclude = ($("#genExclude") || {}).value || "";
    g.days = [...document.querySelectorAll("[data-gday]")].filter(i => i.checked).map(i => Number(i.dataset.gday));
    const open = $("#genOpen");
    g.onlyOpen = open ? open.checked : true;
    g.require = g.require || {};
    saveSaved();
  }

  function minutes(v){
    if(!v) return null;
    const parts = v.split(":");
    return Number(parts[0]) * 60 + Number(parts[1] || 0);
  }

  function allowed(s, g){
    if(g.onlyOpen !== false && !isOpen(s)) return false;
    const ex = (g.exclude || "").toLowerCase().split(",").map(x => x.trim()).filter(Boolean);
    if(ex.length){
      const inst = (s.inst || "").toLowerCase();
      if(ex.some(x => inst.indexOf(x) >= 0)) return false;
    }
    if(g.start){
      const from = minutes(g.start);
      if((s.meet || []).some(m => m.b < from)) return false;
    }
    if(g.end){
      const to = minutes(g.end);
      if((s.meet || []).some(m => m.e > to)) return false;
    }
    if(g.days && g.days.length && g.days.length < 5){
      if((s.meet || []).some(m => (m.d || []).some(d => g.days.indexOf(d) < 0))) return false;
    }
    return true;
  }

  function findSchedules(term, list, g){
    const order = term.courses.slice().sort((a, b) => (list[a] || []).length - (list[b] || []).length);
    const opts = order.map(code => {
      const only = (g.only || {})[code] || [];
      return (list[code] || []).filter(s => allowed(s, g) && (!only.length || only.indexOf(s.inst) > -1));
    });
    const out = [];
    let nodes = 0;
    const chosen = [];
    if(!order.length) return {schedules:[], nodes:0, complete:true, blockers:[]};
    function step(i){
      if(out.length >= LIMIT || nodes > NODE_BUDGET) return;
      if(i === order.length){ out.push(chosen.slice()); return; }
      for(const s of opts[i]){
        nodes++;
        if(nodes > NODE_BUDGET) return;
        if(chosen.some(c => overlap(c.s, s))) continue;
        chosen.push({code:order[i], s:s});
        step(i + 1);
        chosen.pop();
        if(out.length >= LIMIT) return;
      }
    }
    step(0);
    const blockers = order.filter((c, i) => !opts[i].length);
    const tight = order.map((c, i) => ({c:c, n:opts[i].length}))
      .filter(x => x.n > 0).sort((a, b) => a.n - b.n).slice(0, 3);
    return {schedules:out, nodes:nodes, complete:out.length < LIMIT, blockers:blockers, tight:tight};
  }

  const DAYN = {1:"Mon",2:"Tue",3:"Wed",4:"Thu",5:"Fri"};

  function currentSchedule(){
    const r = R.results;
    if(!r || !r.schedules.length) return null;
    const i = Math.min(Math.max(0, R.schedIndex || 0), r.schedules.length - 1);
    R.schedIndex = i;
    return r.schedules[i];
  }

  function previewHtml(){
    const r = R.results;
    if(!r || !r.schedules.length) return "";
    const sch = currentSchedule();
    const i = R.schedIndex, n = r.schedules.length;

    let minB = 24 * 60, maxE = 0;
    for(const p of sch) for(const m of (p.s.meet || [])){
      if(m.b < minB) minB = m.b;
      if(m.e > maxE) maxE = m.e;
    }
    if(!isFinite(minB) || maxE <= minB){ minB = 8 * 60; maxE = 18 * 60; }
    const H = 46;                              // px per hour
    const fromH = Math.floor(minB / 60), toH = Math.ceil(maxE / 60);
    const days = [1, 2, 3, 4, 5].filter(d => d <= 5);

    const head = days.map(d => '<div class="sg-h">' + DAYN[d] + '</div>').join("");
    const rails = [];
    for(let h = fromH; h < toH; h++){
      rails.push('<div class="sg-hr" style="top:' + ((h - fromH) * H) + 'px"><span>' +
        (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? " AM" : " PM") + '</span></div>');
    }
    const cols = days.map(d => '<div class="sg-col" style="height:' + ((toH - fromH) * H) + 'px"></div>').join("");
    const blocks = [];
    for(const p of sch){
      for(const m of (p.s.meet || [])){
        for(const d of (m.d || [])){
        const col = days.indexOf(d);
        if(col < 0) continue;
        if(col < 0) continue;
        const top = ((m.b - fromH * 60) / 60) * H;
        const hgt = Math.max(26, ((m.e - m.b) / 60) * H - 2);
        const seats = p.s.cap == null ? "" : (isOpen(p.s) ? (p.s.cap - (p.s.enr || 0)) + " seats" : "full");
        blocks.push('<button class="sg-ev" type="button" data-open="' + esc(p.code) + '" style="left:' +
          (col * 20) + '%;top:' + top + 'px;height:' + hgt + 'px">' +
          '<b>' + esc(p.code) + '</b>' +
          '<i>' + esc(hm(m.b) + "–" + hm(m.e)) + '</i>' +
          '<u>' + esc((p.s.inst || "Staff").split(" ").slice(-1)[0]) + (seats ? " · " + esc(seats) : "") + '</u>' +
        '</button>');
        }
      }
    }

    return '<div class="sg-bar">' +
        '<button class="sg-nav" type="button" data-sgnav="-1" aria-label="Previous schedule"' + (i === 0 ? " disabled" : "") + '>‹</button>' +
        '<span class="sg-count">Schedule <b>' + (i + 1) + '</b> of ' + n + '</span>' +
        '<button class="sg-nav" type="button" data-sgnav="1" aria-label="Next schedule"' + (i === n - 1 ? " disabled" : "") + '>›</button>' +
        '<span class="sg-hint">use ← →</span>' +
        '<span class="sg-actions">' +
          '<button class="btn" type="button" id="sgWeek">Send to week</button>' +
          '<button class="btn primary" type="button" id="sgUse">Use this schedule</button>' +
        '</span>' +
      '</div>' +
      '<div class="sg">' +
        '<div class="sg-gutter"></div>' + head +
        '<div class="sg-rail" style="height:' + ((toH - fromH) * H) + 'px">' + rails.join("") + '</div>' +
        '<div class="sg-cols" style="left:0;right:0;height:' + ((toH - fromH) * H) + 'px">' + cols + '</div>' +
        '<div class="sg-evs" style="height:' + ((toH - fromH) * H) + 'px">' + blocks.join("") + '</div>' +
      '</div>';
  }

  function resultsHtml(){
    const r = R.results;
    if(!r) return "";
    if(!r.schedules.length){
      const b = (r.blockers || []);
      return '<p class="gen-none">No combination satisfies those rules.' +
        (b.length ? ' <b>' + b.map(esc).join(", ") + '</b> ' + (b.length === 1 ? "has" : "have") +
          ' no section left after the filters.' : "") +
        ((r.tight && r.tight.length && !b.length)
          ? ' Tightest courses: ' + r.tight.map(t => t.c + ' (' + t.n + ' section' + (t.n === 1 ? "" : "s") + ')').join(", ") + '.'
          : '') +
        ' Loosen a time window, untick a day, or allow full sections.</p>';
    }
    const head = '<p class="gen-lead"><b>' + r.schedules.length + '</b> schedule' +
      (r.schedules.length === 1 ? "" : "s") + (r.complete ? "" : " (stopped at " + LIMIT + ")") +
      ' · checked ' + r.nodes.toLocaleString() + ' combinations · ' + r.ms + ' ms</p>';
    return head + '<div id="sgWrap">' + previewHtml() + '</div>';
  }

  function updatePreview(){
    const wrap = $("#sgWrap");
    if(wrap) wrap.innerHTML = previewHtml();
  }

  function runGenerator(){
    readGen();
    const term = PlanApp.terms().find(t => t.id === R.planTerm);
    if(!term) return;
    const t0 = performance.now();
    const r = findSchedules(term, R.data, R.gen);
    r.ms = Math.round(performance.now() - t0);
    R.results = r; R.schedIndex = 0;
    const out = $("#genOut");
    if(out) out.innerHTML = resultsHtml();
  }

  /* ---------------------------------------------------------- suggestions */
  function recommendations(term){
    const pos = PlanApp.placements();
    const done = new Set(), whereDone = {};
    for(const [code, i] of pos){
      if(i === -1 || (i >= 0 && i < term.index)){
        done.add(code);
        whereDone[code] = i === -1 ? "transfer credit" : (PlanApp.terms()[i] || {}).label;
      }
    }
    const inPlanLevel = {};
    for(const [code, i] of pos){
      if(i < 0) continue;
      const sj = subjOf(code);
      inPlanLevel[sj] = Math.max(inPlanLevel[sj] || 0, numOf(code));
    }
    const tooLow = code => {
      const n = numOf(code);
      if(n < 100) return true;
      if(/preparatory|basic academic writing|fundamentals of (logic|information)/i.test(codeTitle(code))) return true;
      const floor = inPlanLevel[subjOf(code)];
      return !!(floor && n < floor);
    };
    const prereqHit = code => {
      const groups = recOf(code).r || [];
      if(!groups.length) return {ok:true, why:"no prerequisites"};
      const hits = [];
      for(const grp of groups){
        const group = grp[1] || grp;
        const hit = group.find(g => done.has(g));
        if(!hit) return {ok:false, blocked:group};
        hits.push(hit);
      }
      return {ok:true, why:hits.map(h => h + " done" + (whereDone[h] ? " (" + whereDone[h] + ")" : "")).join(" · ")};
    };

    const deg = PlanApp.deg();
    const core = new Set(deg.core || []);
    const mje = new Set([].concat((deg.mje && deg.mje.core) || [], (deg.mje && deg.mje.breadth) || []));
    const conc = new Set([].concat(...Object.values(deg.concs || {}).map(c => [].concat(c.core || [], c.list || [], c.elec || []))));
    const areaOf = code => { for(const a in AREAS) if((AREAS[a] || []).indexOf(code) >= 0) return a; return null; };

    const pulled = [], needed = [], extras = [], blocked = [];
    const src = R.catalog || {};
    for(const code in src){
      const stat = src[code] || [0,0,0];
      const openN = stat[1] || 0, seats = stat[2] || 0;
      const secs = R.data[code] || [];
      const openSecs = secs.filter(isOpen);
      const p = pos.get(code);
      const row0 = {code:code, cr:codeCr(code), secs:openN, seats:seats};

      if(p !== undefined && p > term.index){
        if(!openN || tooLow(code)) continue;
        const pr = prereqHit(code);
        if(!pr.ok) continue;
        pulled.push(Object.assign(row0, {why:"frees " + (PlanApp.terms()[p] || {}).label, detail:pr.why}));
        continue;
      }
      if(p !== undefined) continue;
      if(tooLow(code)) continue;
      const pr = prereqHit(code);
      if(!pr.ok){
        if(openN) blocked.push(Object.assign(row0, {detail:"needs " + pr.blocked.join(" or ")}));
        continue;
      }
      if(!openN) continue;
      const row = Object.assign(row0, {detail:pr.why});
      if(core.has(code) || (mje.size && mje.has(code)) || conc.has(code) || areaOf(code)){
        row.why = core.has(code) ? "core still missing" : (mje.has(code) ? "major elective" : (areaOf(code) ? "fills the " + areaOf(code) + " area" : "concentration"));
        needed.push(row);
      }else{
        row.why = "free elective";
        extras.push(row);
      }
    }
    const bySeats = (a, b) => b.seats - a.seats;
    pulled.sort(bySeats); needed.sort(bySeats); extras.sort(bySeats); blocked.sort(bySeats);

    const fullHere = term.courses.filter(c => { const l = R.data[c] || []; return l.length && !l.some(isOpen); });

    const list = (rows, n) => rows.slice(0, n).map(c =>
      '<li><button type="button" data-open="' + esc(c.code) + '">' +
      '<b>' + esc(c.code) + '</b> ' + esc(codeTitle(c.code)) +
      '<span>' + esc(c.why) + ' · ' + c.cr + ' ch · ' + c.seats + ' seats</span>' +
      '<em>' + esc(c.detail) + '</em></button></li>').join("");

    let html = '<section class="reg-recs"><h3>Backups</h3>' +
      '<p class="rr-lead">Checked against the semesters <b>before</b> this one — a prerequisite taken alongside this term does not count.</p>';

    if(fullHere.length){
      html += '<div class="rr-block"><div class="rr-h">Full right now — when else it runs</div><ul class="rr-list">' +
        fullHere.map(c => {
          const o = OFFER[c] || {};
          const seasons = [o.f ? "Fall" : "", o.s ? "Spring" : "", o.u ? "Summer" : ""].filter(Boolean).join(" · ") || "no data";
          return '<li><button type="button" data-open="' + esc(c) + '"><b>' + esc(c) + '</b> ' + esc(codeTitle(c)) +
            '<span>' + esc(seasons) + '</span></button></li>';
        }).join("") + '</ul></div>';
    }
    const blocks = [
      ["Pull forward from a later semester", list(pulled, 8), pulled.length],
      ["Still missing from your degree", list(needed, 8), needed.length],
      ["Extra credit that would count", list(extras, 6), extras.length],
      ["Eligible, but a prerequisite is not finished yet", list(blocked, 5), blocked.length]
    ];
    for(const b of blocks){
      if(!b[1]) continue;
      html += '<div class="rr-block"><div class="rr-h">' + esc(b[0]) +
        (b[2] > 8 && b[0].indexOf("Eligible") < 0 ? ' <i>top 8 of ' + b[2] + '</i>' : '') + '</div><ul class="rr-list">' + b[1] + '</ul></div>';
    }
    if(!pulled.length && !needed.length && !extras.length){
      html += '<div class="rr-block"><p class="rr-none">Nothing in this class list fits — try another term.</p></div>';
    }
    html += '</section>';
    return html;
  }

  /* ---------------------------------------------------------------- wiring */
  function fillControls(){
    const sel = $("#regTerm");
    if(sel){
      const terms = PlanApp.terms();
      sel.innerHTML = terms.map(t => '<option value="' + t.id + '"' + (t.id === R.planTerm ? " selected" : "") + '>' +
        esc(t.label) + (t.courses.length ? " · " + t.courses.length : " · empty") + '</option>').join("");
    }
    const cat = $("#regCatalog");
    if(cat) cat.value = R.banner;
  }

  function applySchedule(i, quiet){
    const sch = R.results && R.results.schedules[i];
    if(!sch) return;
    for(const p of sch) R.pick[p.code] = p.s.crn;
    saveSaved();
    paint();
    if(!quiet) return;
    toast("Schedule " + (i + 1) + " applied to your picks");
  }

  function buildWeek(){
    const term = PlanApp.terms().find(t => t.id === R.planTerm);
    const picked = pickedSections(term);
    if(!picked.length){ toast("Pick a section first"); return; }
    if(!window.WeekApp || !window.WeekApp.applySections){ toast("Week builder is not ready"); return; }
    window.WeekApp.applySections(picked.map(p => p.s));
    PlanApp.setPage("week");
    toast("Week built from " + picked.length + " sections");
  }

  function copyCrns(){
    const term = PlanApp.terms().find(t => t.id === R.planTerm);
    const picked = pickedSections(term);
    const text = picked.map(p => p.code + " " + p.s.crn).join("\n");
    if(!text){ toast("Nothing picked yet"); return; }
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(() => toast("Copied " + picked.length + " CRNs"), () => toast("Copy blocked by the browser"));
    }else{
      toast(text.replace(/\n/g, " · "));
    }
  }

  let profTimer = null;
  function profSearch(q){
    const out = $("#profOut");
    if(!out) return;
    if(!q || q.trim().length < 2){ out.innerHTML = ""; return; }
    out.innerHTML = '<p class="rr-none">searching…</p>';
    fetch("api/professors?term=" + encodeURIComponent(R.banner) + "&q=" + encodeURIComponent(q.trim()), {cache:"no-store"})
      .then(r => r.json())
      .then(d => {
        if(!d.ok) throw new Error(d.error || "failed");
        if(!d.professors.length){ out.innerHTML = '<p class="rr-none">No professor matches “' + esc(q) + '”.</p>'; return; }
        out.innerHTML = d.professors.map(p => {
          const rows = p.sections.map(x => {
            const m = (x.meet || [])[0];
            const left = x.cap == null ? null : Math.max(0, x.cap - (x.enr || 0));
            const seats = left == null ? "—" : (left === 0 ? "full" : left + " free");
            return '<div class="prof-row"><span class="pc">' + esc(x.code) + '</span>' +
              '<span>§' + esc(x.seq) + '</span>' +
              '<span>' + esc(m ? dayTxt(m.d) + " " + hm(m.b) + "–" + hm(m.e) : "—") + '</span>' +
              '<span class="ps">' + esc(seats) + '</span>' +
              '<span class="pcr">' + esc(x.crn) + '</span></div>';
          }).join("");
          return '<div class="prof-card"><div class="prof-name">' + esc(p.name) +
            '<i>' + p.sections.length + (p.sections.length === 1 ? " section" : " sections") + '</i></div>' + rows + '</div>';
        }).join("");
      })
      .catch(err => { out.innerHTML = '<p class="rr-none">Search failed — ' + esc(err.message) + "</p>"; });
  }

  function onBodyClick(e){
    const pick = e.target.closest("[data-pick]");
    if(pick){
      const code = pick.dataset.pick, crn = pick.dataset.crn;
      if(String(R.pick[code]) === String(crn)) delete R.pick[code]; else R.pick[code] = crn;
      saveSaved(); paint();
      return;
    }
    const nav = e.target.closest("[data-sgnav]");
    if(nav){
      const r = R.results;
      if(r && r.schedules.length){
        R.schedIndex = Math.min(r.schedules.length - 1, Math.max(0, (R.schedIndex || 0) + Number(nav.dataset.sgnav)));
        updatePreview();
      }
      return;
    }
    if(e.target.closest("#alSave")){
      const email = (($("#alEmail") || {}).value || "").trim();
      if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)){
        toast("That does not look like an email address");
        return;
      }
      const every = ($("#alEvery") || {}).value || "600";
      alertsAction("action=set&email=" + encodeURIComponent(email) + "&interval=" + encodeURIComponent(every));
      return;
    }
    const uw = e.target.closest("[data-unwatch]");
    if(uw){ alertsAction("action=unwatch&crn=" + encodeURIComponent(uw.dataset.unwatch)); return; }
    if(e.target.closest("#alWatch")){
      const crn = (($("#alCrn") || {}).value || "").trim();
      if(!crn) return;
      const term = PlanApp.terms().find(t => t.id === R.planTerm);
      let code = "", seq = "";
      for(const c of (term ? term.courses : [])){
        const sec = (R.data[c] || []).find(x => String(x.crn) === crn);
        if(sec){ code = c; seq = sec.seq; break; }
      }
      if(!code){
        toast("No section with CRN " + crn + " in the " + (TERM_LABEL[R.banner] || "current") + " list");
        return;
      }
      alertsAction("action=watch&term=" + encodeURIComponent(R.banner) + "&code=" + encodeURIComponent(code) +
        "&crn=" + encodeURIComponent(crn) + "&seq=" + encodeURIComponent(seq));
      return;
    }
    if(e.target.closest("#sgUse")){ applySchedule(R.schedIndex || 0, true); return; }
    if(e.target.closest("#sgWeek")){ applySchedule(R.schedIndex || 0, false); buildWeek(); return; }
    const use = e.target.closest("[data-use]");
    if(use){ applySchedule(Number(use.dataset.use)); return; }
    const open = e.target.closest("[data-open]");
    if(open){ PlanApp.openModal(open.dataset.open); return; }
    if(e.target.closest("#pbWeek")){ buildWeek(); return; }
    if(e.target.closest("#pbCopy")){ copyCrns(); return; }
    if(e.target.closest("#pbClear")){ R.pick = {}; saveSaved(); paint(); return; }
    if(e.target.closest("[data-genclear]")){
      R.gen.only = {}; saveSaved(); renderSched(); return;
    }
    if(e.target.closest("#genRun")){ runGenerator(); return; }
    if(e.target.closest("#profQ")) return;
    if(e.target.closest("#regRefresh")){ load(true); return; }
  }

  function onBodyInput(e){
    if(e.target.id === "profQ"){
      clearTimeout(profTimer);
      const v = e.target.value;
      profTimer = setTimeout(() => profSearch(v), 250);
    }
  }

  function onBodyChange(e){
    const cb = e.target.closest("[data-only]");
    if(cb){
      const code = cb.dataset.only, name = cb.value;
      R.gen.only = R.gen.only || {};
      const arr = (R.gen.only[code] || []).slice();
      const at = arr.indexOf(name);
      if(cb.checked && at < 0) arr.push(name);
      if(!cb.checked && at > -1) arr.splice(at, 1);
      if(arr.length) R.gen.only[code] = arr; else delete R.gen.only[code];
      saveSaved();
      const sum = cb.closest("details").querySelector("summary span");
      if(sum) sum.textContent = arr.length ? arr.length + " allowed" : "any professor";
      return;
    }
    if(e.target.closest("#genStart, #genEnd, #genExclude, #genOpen, [data-gday]")) readGen();
  }

  document.addEventListener("keydown", e => {
    const page = document.querySelector("#page-sched");
    if(!page || !page.classList.contains("is-active")) return;
    if(/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "")) return;
    const r = R.results;
    if(!r || !r.schedules.length) return;
    if(e.key === "ArrowRight" || e.key === "ArrowLeft"){
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      R.schedIndex = Math.min(r.schedules.length - 1, Math.max(0, (R.schedIndex || 0) + step));
      updatePreview();
    }
  });

  function init(){
    if(R.started || !window.PlanApp) return;
    R.started = true;
    R.planTerm = defaultPlanTerm() || PlanApp.terms()[0].id;
    loadSaved();
    fillControls();
    loadAlerts().then(() => paint());
    load(false);
    const sel = $("#regTerm");
    if(sel) sel.addEventListener("change", () => {
      R.planTerm = sel.value;
      const best = TERMS.find(t => t[2] === seasonOf(R.planTerm) && t[0].startsWith("2027"));
      if(best) R.banner = best[0];
      loadSaved(); fillControls(); R.data = {}; R.results = null;
      paint(); load(false);
    });
    const cat = $("#regCatalog");
    if(cat) cat.addEventListener("change", () => {
      R.banner = cat.value; R.data = {}; R.results = null; loadSaved(); paint(); load(false);
    });
    ["#regBody", "#schedBody"].forEach(sel => {
      const host = $(sel);
      if(!host) return;
      host.addEventListener("click", onBodyClick);
      host.addEventListener("change", onBodyChange);
      host.addEventListener("input", onBodyInput);
    });
  }

  function schedHtml(){
    const term = PlanApp.terms().find(t => t.id === R.planTerm);
    if(!term || !term.courses.length){
      return '<div class="reg-empty">Nothing scheduled in ' + esc(term ? term.label : "this term") +
        '. Add courses on the Degree plan tab first.</div>';
    }
    // saved results survive a section list that has not loaded (or failed to):
    // the timetable is already computed, so show it instead of the placeholder
    if(!Object.keys(R.data).length && !R.results){
      return '<div class="reg-empty">Reading ' + esc(TERM_LABEL[R.banner]) + ' sections…</div>';
    }
    return generator(term);
  }
  // The generated results live in R.results, not in the DOM: whenever the page
  // is rebuilt they have to be painted back into the fresh #genOut.
  function paintResults(){
    const out = $("#genOut");
    if(out && R.results) out.innerHTML = resultsHtml();
  }
  function renderSched(){
    const el = $("#schedBody");
    if(!el) return;
    if(!R.planTerm) R.planTerm = defaultPlanTerm();
    el.innerHTML = schedHtml();
    paintResults();
  }
  function showSched(){
    init();
    if(!R.started) return;
    if(!R.planTerm) R.planTerm = defaultPlanTerm();
    // a tab switch rebuilds the page from schedHtml(); keep the schedule the
    // user had stepped to and redraw the results into the fresh #genOut
    const keep = R.schedIndex || 0;
    const paintAll = () => { R.schedIndex = keep; renderSched(); };
    if(!Object.keys(R.data).length) load(false).then(paintAll);
    else paintAll();
  }

  function show(){
    init();
    if(!R.started) return;
    const cur = PlanApp.terms().find(t => t.id === R.planTerm);
    if(!cur || !cur.courses.length) R.planTerm = defaultPlanTerm() || R.planTerm;
    fillControls();
    if(R.loadedSig !== sig()) load(false); else paint();
  }

  window.RegApp = {show:show, showSched:showSched, renderSched:renderSched, init:init, refresh:() => load(true), state:R,
    __test:{overlap, allowed, findSchedules, minutes, isOpen, recommendations, bodyHtml}};

  // a direct ?tab=reg load runs before plan.js has exported PlanApp, so wait
  // for it instead of giving up on the first call
  function boot(){
    if(window.PlanApp){
      const reg = document.querySelector("#page-reg");
      const sched = document.querySelector("#page-sched");
      if(reg && reg.classList.contains("is-active")) show();
      else if(sched && sched.classList.contains("is-active")) showSched();
      return;
    }
    setTimeout(boot, 50);
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
