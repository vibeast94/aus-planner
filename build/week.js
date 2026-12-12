(function(){
  "use strict";

  /* ================= constants ================= */
  const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const DAY_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  const HOUR = 56;            // px per hour
  const START_H = 7;          // grid starts 7 AM
  const END_H = 21;           // grid ends 9 PM
  const GRID_H = (END_H - START_H) * HOUR;
  const STORE = "aus.week.v1";

  // course palette — muted, paper-friendly, one shared hue system
  const PALETTE = [
    {bg:"#f7e7e2", bd:"#dbb2ab", tx:"#6c1a21", solid:"#8c2a2f"},
    {bg:"#e8ebf6", bd:"#bcc3de", tx:"#2e3b78", solid:"#3f4d96"},
    {bg:"#e0efec", bd:"#b0d2cc", tx:"#155249", solid:"#1f6b62"},
    {bg:"#f7ecda", bd:"#dfc7a0", tx:"#6b4510", solid:"#8a5a12"},
    {bg:"#f2e6ef", bd:"#d7bed0", tx:"#622c57", solid:"#7b3b6e"},
    {bg:"#edefdc", bd:"#cbd1a6", tx:"#434b17", solid:"#5b6624"},
    {bg:"#e6edf2", bd:"#bfcedb", tx:"#31465c", solid:"#43596c"}
  ];

  /* ================= helpers ================= */
  const $  = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));

  function t2m(v){
    if(!v) return null;
    const p = v.split(":");
    if(p.length < 2) return null;
    const h = Number(p[0]), m = Number(p[1]);
    if(!isFinite(h) || !isFinite(m)) return null;
    return h * 60 + m;
  }
  function m2t(m){ return pad(Math.floor(m/60)) + ":" + pad(m%60); }
  function fmtTime(m){
    const h = Math.floor(m/60), mi = m%60;
    const ap = h < 12 ? "AM" : "PM";
    const hh = h % 12 === 0 ? 12 : h % 12;
    return hh + ":" + pad(mi) + " " + ap;
  }
  function fmtRange(a, b){ return fmtTime(a) + "–" + fmtTime(b); }

  /* ================= course index for the subject / course pickers ================= */
  // Built from the same catalogue JSON the planner uses (embedded in #appdata).
  // If it is missing or malformed the pickers simply stay empty and typing still works.
  const SUBJECTS = new Map();   // "MTH" -> [{n:"205", t:"Differential Equations"}, ...]
  (function buildCourseIndex(){
    try{
      const el = document.getElementById("appdata");
      if(!el) return;
      const data = JSON.parse(el.textContent);
      const add = (code, title) => {
        const m = String(code || "").trim().match(/^([A-Z]{3})\s+(\d{3,5}[A-Z]?)$/);
        if(!m) return;
        const p = m[1], n = m[2];
        if(!SUBJECTS.has(p)) SUBJECTS.set(p, []);
        const list = SUBJECTS.get(p);
        if(!list.some(c => c.n === n)) list.push({n:n, t:String(title || "").trim()});
      };
      const cat = data.catalog || {}, idx = data.index || {};
      for(const code in cat) add(code, cat[code] && cat[code].t);
      for(const code in idx) add(code, idx[code] && idx[code][0]);
      for(const list of SUBJECTS.values()) list.sort((a,b) => a.n.localeCompare(b.n, undefined, {numeric:true}));
    }catch(e){ /* pickers degrade to plain inputs */ }
  })();
  const SUBJECT_KEYS = Array.from(SUBJECTS.keys()).sort();

  /* one type-to-filter dropdown, used by both pickers */
  const COMBO_CLOSERS = [];
  function combo(input, list, opts){
    let items = [], active = -1, isOpen = false;

    function close(){
      isOpen = false;
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
    COMBO_CLOSERS.push(close);
    function paint(){
      if(!items.length){
        list.innerHTML = '<div class="combo-empty">No match — keep typing</div>';
      }else{
        list.innerHTML = items.map((it, i) =>
          '<button type="button" role="option" class="combo-item' + (i === active ? " is-active" : "") +
          '" data-i="' + i + '"' + (i === active ? ' aria-selected="true"' : '') + '>' + opts.render(it) + '</button>'
        ).join("");
      }
      list.hidden = false;
      isOpen = true;
      input.setAttribute("aria-expanded", "true");
      const on = list.querySelector(".is-active");
      if(on && on.scrollIntoView) on.scrollIntoView({block:"nearest"});
    }
    function refresh(){
      COMBO_CLOSERS.forEach(fn => { if(fn !== close) fn(); });
      items = opts.items(input.value).slice(0, 80);
      active = items.length ? 0 : -1;
      paint();
    }
    function pick(it){ opts.onPick(it); close(); }

    input.addEventListener("focus", refresh);
    input.addEventListener("input", refresh);
    input.addEventListener("keydown", e => {
      if(e.key === "ArrowDown"){
        e.preventDefault();
        if(!isOpen) refresh();
        else { active = Math.min(items.length - 1, active + 1); paint(); }
      }else if(e.key === "ArrowUp"){
        e.preventDefault();
        if(isOpen){ active = Math.max(0, active - 1); paint(); }
      }else if(e.key === "Enter"){
        if(isOpen && active > -1 && items[active]){ e.preventDefault(); pick(items[active]); }
      }else if(e.key === "Escape" || e.key === "Tab"){
        close();
      }
    });
    input.addEventListener("blur", () => setTimeout(close, 130));
    list.addEventListener("mousedown", e => {
      const b = e.target.closest("[data-i]");
      if(!b) return;
      e.preventDefault();               // keep focus in the input while picking
      pick(items[Number(b.dataset.i)]);
    });
  }
  function fmtHour(h){ const ap = h < 12 ? "AM" : "PM"; return (h % 12 === 0 ? 12 : h % 12) + " " + ap; }
  function fmtDur(hours){
    const h = Math.floor(hours), m = Math.round((hours - h) * 60);
    return h + " h" + (m ? " " + m + " m" : "");
  }
  function dayList(days){
    const s = days.slice().sort((a,b)=>a-b).map(d=>DAYS[d]);
    return s.join(", ");
  }
  function codeOf(c){ return [c.prefix, c.number].filter(Boolean).join(" ").trim(); }
  function titleOf(c){ return (codeOf(c) ? codeOf(c) + " — " : "") + c.name; }
  function keyOf(c){ return (c.prefix + c.number || c.name).toLowerCase().replace(/\s+/g,""); }

  /* ================= state ================= */
  let courses = load();
  let pendingUndo = null;
  let toastTimer = null;

  function load(){
    try{
      const raw = localStorage.getItem(STORE);
      if(!raw) return [];
      const data = JSON.parse(raw);
      const list = Array.isArray(data) ? data : (data && data.courses);
      if(!Array.isArray(list)) return [];
      return list.filter(c => c && typeof c.name === "string" && Array.isArray(c.days) && typeof c.start === "number" && typeof c.end === "number");
    }catch(e){ return []; }
  }
  function save(){
    try{
      localStorage.setItem(STORE, JSON.stringify(courses));
      localStorage.setItem("aus.term", $("#term").value.trim());
    }catch(e){ /* storage may be blocked — app still works in-session */ }
  }

  /* ================= conflict engine ================= */
  // Two classes clash only if they share a day AND their time ranges overlap
  // with positive duration. Back-to-back (end === start) is explicitly fine.
  function findConflicts(cand, list){
    const out = [];
    for(const c of list){
      const shared = cand.days.filter(d => c.days.indexOf(d) !== -1);
      if(!shared.length) continue;
      const from = Math.max(cand.start, c.start);
      const to   = Math.min(cand.end,   c.end);
      if(to > from) out.push({course:c, days:shared, from:from, to:to});
    }
    return out;
  }

  /* ================= grid build ================= */
  const grid = $("#calGrid");
  const scroll = $("#calScroll");

  function buildGrid(){
    grid.style.setProperty("--grid-h", GRID_H + "px");
    grid.innerHTML = "";

    const corner = document.createElement("div");
    corner.className = "dhead corner";
    grid.appendChild(corner);

    for(let d = 0; d < 7; d++){
      const h = document.createElement("div");
      h.className = "dhead" + (d === 5 || d === 6 ? " we" : "");
      h.textContent = DAYS[d];
      grid.appendChild(h);
    }

    const gut = document.createElement("div");
    gut.className = "gut";
    gut.style.height = GRID_H + "px";
    for(let h = START_H; h <= END_H; h++){
      const l = document.createElement("div");
      l.className = "hlab";
      l.style.top = ((h - START_H) * HOUR) + "px";
      l.textContent = fmtHour(h);
      gut.appendChild(l);
    }
    grid.appendChild(gut);

    for(let d = 0; d < 7; d++){
      const col = document.createElement("div");
      col.className = "dcol" + (d === 5 || d === 6 ? " we" : "");
      col.dataset.day = d;
      grid.appendChild(col);
    }
  }

  /* ================= render ================= */
  function render(){
    renderEvents();
    markConflicts(PREVIEW_CONFLICTS);
    renderList();
    renderSummary();
    $("#emptyHint").style.opacity = courses.length ? "0" : "1";
    $("#emptyHint").style.visibility = courses.length ? "hidden" : "visible";
  }

  /* the class being typed / picked, drawn on the grid before it is added */
  let PREVIEW = null;
  let PREVIEW_CONFLICTS = [];

  function formPreview(c){
    if(!c || !c.days || !c.days.length) return null;
    if(c.start == null || c.end == null || c.end <= c.start) return null;
    if(!c.prefix && !c.number && !c.name) return null;
    return c;
  }

  function renderEvents(){
    $$(".dcol").forEach(col => $$(".ev", col).forEach(el => el.remove()));
    const sorted = courses.slice().sort((a,b) => a.start - b.start);

    for(const c of sorted){
      const p = PALETTE[c.color % PALETTE.length];
      const top = (c.start - START_H * 60) / 60 * HOUR;
      const height = Math.max((c.end - c.start) / 60 * HOUR - 2, 20);

      for(const d of c.days){
        const col = $('.dcol[data-day="' + d + '"]');
        if(!col) continue;
        const el = document.createElement("div");
        const tier = height < 35 ? " mini" : height < 48 ? " short" : height < 62 ? " tight" : "";
        el.className = "ev" + tier + (c.full && !c.muted ? " full" : "") + (c.rec ? " rec" : "");
        el.dataset.id = c.id;
        el.style.top = top + "px";
        el.style.height = height + "px";
        el.style.setProperty("--bg", p.bg);
        el.style.setProperty("--bd", p.bd);
        el.style.setProperty("--tx", p.tx);
        el.title = titleOf(c) + "\n" + dayList(c.days) + " · " + fmtRange(c.start, c.end)
                 + (c.room ? "\n" + c.room : "") + (c.instructor ? "\n" + c.instructor : "");
        el.innerHTML =
          (c.crn ? '<button class="rep" type="button" aria-label="Replace ' + esc(titleOf(c)) + '">⇄</button>' : '') +
          '<button class="x" type="button" aria-label="Remove ' + esc(titleOf(c)) + '">✕</button>' +
          (c.full && !c.muted ? '<span class="fulltag">FULL</span>' : '') +
          '<div class="code"><span class="cc">' + esc(codeOf(c) || "CLASS") + '</span>' +
            (c.instructor ? '<span class="ins">' + esc(lastName(c.instructor)) + '</span>' : '') + '</div>' +
          '<div class="nm">' + esc(c.name) + '</div>' +
          '<div class="tm">' + fmtRange(c.start, c.end) + '</div>' +
          (c.instructor ? '<div class="insb">' + esc(lastName(c.instructor)) + '</div>' : '');
        col.appendChild(el);
      }
    }

    // ghost of the class in the form — shown even when it clashes
    if(PREVIEW){
      const clash = PREVIEW_CONFLICTS.length > 0;
      const clashDays = new Set();
      for(const x of PREVIEW_CONFLICTS) for(const d of x.days) clashDays.add(d);
      const top = (PREVIEW.start - START_H * 60) / 60 * HOUR;
      const height = Math.max((PREVIEW.end - PREVIEW.start) / 60 * HOUR - 2, 20);
      const tier = height < 35 ? " mini" : height < 48 ? " short" : height < 62 ? " tight" : "";
      for(const d of PREVIEW.days){
        const col = $('.dcol[data-day="' + d + '"]');
        if(!col) continue;
        const el = document.createElement("div");
        el.className = "ev preview" + tier + (clash ? " clash" : "") + (clashDays.has(d) ? " squeezed" : "");
        el.dataset.preview = "1";
        el.style.top = top + "px";
        el.style.height = height + "px";
        el.title = (clash ? "Clashes with your schedule — not added" : "Preview — not added yet") +
                   "\n" + titleOf(PREVIEW) + "\n" + dayList(PREVIEW.days) + " · " + fmtRange(PREVIEW.start, PREVIEW.end) +
                   (PREVIEW.room ? "\n" + PREVIEW.room : "") + (PREVIEW.instructor ? "\n" + PREVIEW.instructor : "");
        el.innerHTML =
          '<div class="code"><span class="cc">' + esc(codeOf(PREVIEW) || "NEW CLASS") + '</span>' +
            (PREVIEW.instructor ? '<span class="ins">' + esc(lastName(PREVIEW.instructor)) + '</span>' : '') + '</div>' +
          '<div class="nm">' + esc(PREVIEW.name || "Preview") + '</div>' +
          '<div class="tm">' + (clash ? "clashes · " : "preview · ") + fmtRange(PREVIEW.start, PREVIEW.end) + '</div>' +
          (PREVIEW.instructor ? '<div class="insb">' + esc(lastName(PREVIEW.instructor)) + '</div>' : '');
        col.appendChild(el);
      }
    }
  }

  function renderList(){
    const ul = $("#clist");
    ul.innerHTML = "";
    const sorted = courses.slice().sort((a,b) => {
      const ka = codeOf(a) || a.name, kb = codeOf(b) || b.name;
      return ka.localeCompare(kb) || a.start - b.start;
    });

    if(!sorted.length){
      const li = document.createElement("li");
      li.className = "cempty";
      li.textContent = "No classes yet. Add one above and it appears on the grid.";
      ul.appendChild(li);
    }

    for(const c of sorted){
      const p = PALETTE[c.color % PALETTE.length];
      const li = document.createElement("li");
      li.className = "crow";
      li.dataset.id = c.id;
      const detail = dayList(c.days) + " · " + fmtRange(c.start, c.end) + (c.room ? " · " + c.room : "");
      const base = codeOf(c);
      const needsRec = !c.rec && SECTION_INDEX.has(base + "R") &&
                       !courses.some(x => x.rec && codeOf(x) === base + "R");
      li.innerHTML =
        '<span class="dot" style="background:' + p.solid + '"></span>' +
        '<div>' +
          '<div class="c1"><b>' + esc(codeOf(c) || "—") + '</b>' + esc(c.name) +
          (c.rec ? '<span class="tagrec">recitation</span>' : '') +
          (c.full && !c.muted ? '<span class="tagfull">full</span>' : '') +
          (needsRec ? '<button type="button" class="tagrec need" data-needsrec="' + esc(base) + '">recitation needed</button>' : '') + '</div>' +
          '<div class="c2">' + esc(detail) + '</div>' +
        '</div>' +
        (c.crn ? '<button class="crep" type="button" aria-label="Replace ' + esc(titleOf(c)) + '">⇄</button>' : '') +
        '<button class="crm" type="button" aria-label="Remove ' + esc(titleOf(c)) + '">✕</button>';
      ul.appendChild(li);
    }

    const n = courses.length;
    $("#listCount").textContent = n + (n === 1 ? " class" : " classes");
  }

  function renderSummary(){
    if(!courses.length){ $("#summary").innerHTML = "Nothing scheduled"; return; }
    const mins = courses.reduce((s,c) => s + (c.end - c.start) * c.days.length, 0);
    const codes = new Set(courses.map(keyOf));
    $("#summary").innerHTML =
      "<b>" + codes.size + "</b> course" + (codes.size === 1 ? "" : "s") +
      " · " + fmtDur(mins / 60) + " / week";
  }

  /* ================= form ================= */
  const form = $("#addForm");
  const clashBox = $("#clash");
  const formMsg = $("#formMsg");
  const crnInput = $("#f-crn");
  if(crnInput){
    const crnBtn = $("#crnAdd");
    const submitCrn = () => addByCrn(crnInput.value);
    if(crnBtn) crnBtn.addEventListener("click", submitCrn);
    crnInput.addEventListener("keydown", e => {
      if(e.key === "Enter"){ e.preventDefault(); submitCrn(); }
    });
  }

  const addBtn = $("#addBtn");

  function readForm(){
    const days = $$("#dayPick input:checked").map(i => Number(i.value));
    return {
      name: $("#f-name").value.trim(),
      prefix: $("#f-prefix").value.trim().toUpperCase(),
      number: $("#f-number").value.trim(),
      instructor: $("#f-instructor").value.trim(),
      room: $("#f-room").value.trim(),
      days: days,
      start: t2m($("#f-start").value),
      end: t2m($("#f-end").value)
    };
  }

  function basicProblem(c){
    if(!c.name) return "Give the class a name first.";
    if(!c.days.length) return "Pick at least one day.";
    if(c.start == null || c.end == null) return "Set a start and an end time.";
    if(c.end <= c.start) return "The end time must be after the start time.";
    return null;
  }

  function paintClash(list){
    if(!list.length){ clashBox.hidden = true; clashBox.innerHTML = ""; return; }
    const items = list.map(x =>
      "<li>" +
        "<b>" + esc(titleOf(x.course)) + "</b>" +
        "<em>" + esc(dayList(x.days)) + " · overlaps " + fmtRange(x.from, x.to) + "</em>" +
      "</li>"
    ).join("");
    clashBox.innerHTML =
      '<div class="clash-head">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M12 3.5 2.8 20h18.4L12 3.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>' +
          '<path d="M12 9.5v4.8M12 17.1v.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
        '</svg>' +
        '<span>Can&rsquo;t add — this class clashes with your schedule</span>' +
      '</div>' +
      "<ul>" + items + "</ul>";
    clashBox.hidden = false;
  }

  function liveCheck(){
    formMsg.hidden = true;
    const c = readForm();

    // ghost on the grid, drawn even when the form is not complete enough to add
    PREVIEW = formPreview(c);
    PREVIEW_CONFLICTS = PREVIEW ? findConflicts(PREVIEW, courses) : [];
    renderEvents();
    markConflicts(PREVIEW_CONFLICTS);

    const probe = basicProblem(c);

    // highlight nothing while the form is still incomplete or invalid
    if(probe){
      paintClash([]);
      addBtn.disabled = false;
      addBtn.textContent = "Add to week";
      renderSections();
      return [];
    }

    paintClash(PREVIEW_CONFLICTS);
    addBtn.disabled = PREVIEW_CONFLICTS.length > 0;
    addBtn.textContent = PREVIEW_CONFLICTS.length ? "Clashes — can\u2019t add" : "Add to week";
    renderSections();
    return PREVIEW_CONFLICTS;
  }

  function markConflicts(conflicts){
    $$(".ev.is-conflict").forEach(el => el.classList.remove("is-conflict", "squeezed"));
    for(const x of conflicts){
      for(const d of x.days){
        const col = $('.dcol[data-day="' + d + '"]');
        if(!col) continue;
        const ev = $('.ev[data-id="' + x.course.id + '"]', col);
        if(ev) ev.classList.add("is-conflict", "squeezed");
      }
    }
  }

  form.addEventListener("submit", function(e){
    e.preventDefault();
    const c = readForm();
    const problem = basicProblem(c);

    if(problem){
      formMsg.textContent = problem;
      formMsg.hidden = false;
      return;
    }

    // hard block, enforced here as well as on the button
    const conflicts = findConflicts(c, courses);
    if(conflicts.length){
      paintClash(conflicts);
      markConflicts(conflicts);
      addBtn.disabled = true;
      addBtn.textContent = "Clashes — can\u2019t add";
      return;
    }

    const same = courses.find(x => keyOf(x) === keyOf(c));
    const used = new Set(courses.map(x => x.color));
    let color = same ? same.color : 0;
    if(!same){
      color = 0;
      while(used.has(color) && color < PALETTE.length) color++;
      if(color >= PALETTE.length) color = courses.length % PALETTE.length;
    }

    let sec = pickedRecSec || (pickedCrn != null
      ? (currentSections().list.find(x => String(x.crn) === String(pickedCrn)) || null)
      : null);
    if(pickedRecSec){
      c.number = String(c.number || "").replace(/R$/, "") + "R";
    }
    const course = {
      id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: c.name,
      prefix: c.prefix,
      number: c.number,
      instructor: c.instructor,
      room: c.room,
      days: c.days.slice().sort((a,b)=>a-b),
      start: c.start,
      end: c.end,
      color: color,
      crn: sec ? sec.crn : null,
      seq: sec ? sec.seq : null,
      term: (SECTION_DATA && SECTION_DATA.termLabel) || null,
      cap: sec ? sec.cap : null,
      enr: sec ? sec.enr : null,
      open: sec ? sec.open : null,
      full: sec ? ((sec.cap != null) && (sec.enr >= sec.cap || sec.open === false)) : false,
      rec: /R$/.test(c.number || "")
    };

    if(replaceId){
      const old = courses.find(x => x.id === replaceId);
      if(old && keyOf(old) !== keyOf(c)) replaceId = null;   // different course: normal add
      else if(old){
        Object.assign(old, course, {id: old.id, color: old.color});
        replaceId = null;
        // clear the form, otherwise the replaced class stays on the grid as a
        // preview and reports a clash with itself
        ["f-name","f-prefix","f-number","f-instructor","f-room"].forEach(id => {
          const el = $("#" + id); if(el) el.value = "";
        });
        PREVIEW = null;
        PREVIEW_CONFLICTS = [];
        pickedCrn = null;
        paintClash([]);
        addBtn.disabled = false;
        addBtn.textContent = "Add to week";
        save(); render(); liveCheck(); renderSections();
        toast("Replaced " + codeOf(old) + " with section " + (sec ? sec.seq : ""));
        return;
      }
      replaceId = null;
    }
    courses.push(course);
    save();

    const keepCode = !course.rec && SECTION_INDEX.has(codeOf(course) + "R");
    $("#f-name").value = "";
    if(!keepCode){ $("#f-prefix").value = ""; $("#f-number").value = ""; }
    $("#f-instructor").value = "";
    $("#f-room").value = "";
    paintClash([]);
    addBtn.disabled = false;
    addBtn.textContent = "Add to week";
    pickedCrn = null;
    pickedRecSec = null;
    PREVIEW = null;
    PREVIEW_CONFLICTS = [];
    const baseCode = codeOf(course);
    if(!course.rec && SECTION_INDEX.has(baseCode + "R")){
      toast("Added " + baseCode + " — pick its recitation below");
    }
    renderSections();

    render();
    $("#f-name").focus();
    toast("Added " + titleOf(course) + " · " + dayList(course.days));
  });

  ["#f-name","#f-prefix","#f-number","#f-instructor","#f-room","#f-start","#f-end"].forEach(sel => {
    $(sel).addEventListener("input", liveCheck);
    $(sel).addEventListener("change", liveCheck);
  });
  $("#dayPick").addEventListener("change", liveCheck);

  /* ================= subject / course pickers ================= */
  const prefixIn = $("#f-prefix"), numberIn = $("#f-number"), nameIn = $("#f-name");

  if(SUBJECT_KEYS.length){
  combo(prefixIn, $("#prefixList"), {
    items(q){
      const s = String(q || "").trim().toUpperCase();
      return SUBJECT_KEYS
        .filter(p => !s || p.indexOf(s) === 0 || p.indexOf(s) > -1)
        .map(p => ({p:p, n:(SUBJECTS.get(p) || []).length}));
    },
    render(it){
      return "<b>" + esc(it.p) + "</b><span>" + it.n + " course" + (it.n === 1 ? "" : "s") + "</span>";
    },
    onPick(it){
      prefixIn.value = it.p;
      numberIn.value = "";
      nameIn.value = "";
      prefixIn.dispatchEvent(new Event("input", {bubbles:true}));
      setTimeout(() => numberIn.focus(), 0);
    }
  });

  combo(numberIn, $("#numberList"), {
    items(q){
      const p = String(prefixIn.value || "").trim().toUpperCase();
      const s = String(q || "").trim().toLowerCase();
      const out = [];
      if(p && SUBJECTS.has(p)){
        for(const c of SUBJECTS.get(p)){
          if(!s || c.n.toLowerCase().indexOf(s) === 0 || c.t.toLowerCase().indexOf(s) > -1) out.push({p:p, n:c.n, t:c.t});
        }
      }else{
        for(const key of SUBJECT_KEYS){
          for(const c of SUBJECTS.get(key)){
            if(!s) out.push({p:key, n:c.n, t:c.t});
            else if((key + " " + c.n).toLowerCase().indexOf(s) > -1 ||
                    c.n.toLowerCase().indexOf(s) === 0 ||
                    c.t.toLowerCase().indexOf(s) > -1) out.push({p:key, n:c.n, t:c.t});
            if(out.length > 120) break;
          }
          if(out.length > 120) break;
        }
      }
      return out;
    },
    render(it){
      return "<b>" + esc(it.p + " " + it.n) + "</b><span>" + esc(it.t) + "</span>";
    },
    onPick(it){
      prefixIn.value = it.p;
      numberIn.value = it.n;
      if(it.t) nameIn.value = it.t;
      numberIn.dispatchEvent(new Event("input", {bubbles:true}));
      liveCheck();
    }
  });
  }

  /* ================= live sections from Banner ================= */
  let SECTION_DATA = null;                  // {termLabel, fetchedAt, count, sections:[...]}
  let SECTION_INDEX = new Map();            // "MTH 213" -> [section, ...]
  let pickedCrn = null;
  let pickedRecSec = null;                  // recitation chosen from the inline list

  const secBlock = $("#secBlock"), secList = $("#secList"),
        secMeta = $("#secMeta"), secTerm = $("#secTerm"), secRefresh = $("#secRefresh");

  let CRN_INDEX = new Map();
  function indexSections(data){
    CRN_INDEX = new Map();
    SECTION_INDEX = new Map();
    for(const s of (data.sections || [])){
      const k = s.s + " " + s.n;
      if(!SECTION_INDEX.has(k)) SECTION_INDEX.set(k, []);
      SECTION_INDEX.get(k).push(s);
      if(s.crn) CRN_INDEX.set(String(s.crn), s);
    }
    for(const list of SECTION_INDEX.values()){
      list.sort((a, b) => String(a.seq).localeCompare(String(b.seq), undefined, {numeric:true}));
    }
  }

  function loadSections(){
    return fetch("sections.json", {cache:"no-store"})
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if(d && d.sections){ SECTION_DATA = d; indexSections(d); } })
      .catch(() => {})
      .then(() => renderSections());
  }

  function shortName(n){
    const parts = String(n || "").trim().split(/\s+/);
    return parts.length > 2 ? parts[0] + " " + parts[parts.length - 1] : String(n || "");
  }
  function lastName(n){
    const s = String(n || "").trim();
    if(!s || s === "Staff") return "";
    const parts = s.split(/\s+/);
    return parts[parts.length - 1];
  }
  function dayText(days){
    return (days || []).map(d => DAYS[d]).join("/");
  }
  function timeAgo(iso){
    const t = Date.parse(iso);
    if(!t) return "";
    const mins = Math.round((Date.now() - t) / 60000);
    if(mins < 1) return "just now";
    if(mins < 60) return mins + " min ago";
    const h = Math.round(mins / 60);
    if(h < 24) return h + " h ago";
    const d = new Date(t);
    return d.toLocaleDateString(undefined, {month:"short", day:"numeric"}) + ", " +
           d.toLocaleTimeString(undefined, {hour:"2-digit", minute:"2-digit"});
  }

  function currentSections(){
    const p = prefixIn.value.trim().toUpperCase(), n = numberIn.value.trim().toUpperCase();
    if(!p || !n) return {key:"", list:[]};
    return {key:p + " " + n, list:SECTION_INDEX.get(p + " " + n) || []};
  }

  let lastSecKey = "";
  function renderSections(){
    if(!secBlock) return;
    if(!SECTION_DATA){ secBlock.hidden = true; return; }
    const key = prefixIn.value.trim().toUpperCase() + " " + numberIn.value.trim().toUpperCase();
    if(!prefixIn.value.trim() || !numberIn.value.trim()){ secBlock.hidden = true; return; }

    secTerm.textContent = SECTION_DATA.termLabel || "";
    if(SECTION_DATA.term) SECTION_DATA.__term = SECTION_DATA.term;
    secMeta.textContent = (SECTION_DATA.count || 0).toLocaleString() + " sections · updated " +
                          timeAgo(SECTION_DATA.fetchedAt);
    const list = SECTION_INDEX.get(key) || [];
    lastSecKey = key;
    secBlock.hidden = false;

    if(!list.length){
      secList.innerHTML = '<div class="sec-empty">No ' + esc(key) + ' sections listed this term.</div>';
      return;
    }
    const recKey = key + "R";
    const recList = SECTION_INDEX.get(recKey) || [];
    const recBlock = recList.length ? (
      '<div class="sec-sub">Recitation · ' + esc(recKey) +
        ' <span>Banner lists it as its own course — pick the section your lecture requires</span></div>' +
      recList.map(s => {
        const m = (s.meet || [])[0];
        let line = "No meeting time";
        if(m){
          line = dayText(m.d) + " " + fmtTime(m.b) + "–" + fmtTime(m.e);
          if(m.room) line += " · " + (m.bldg ? m.bldg + " " : "") + m.room;
        }
        const full = (s.cap != null) && (s.enr >= s.cap || s.open === false);
        const seats = s.cap ? (s.enr + "/" + s.cap) : (s.open ? "open" : "closed");
        return '<button type="button" class="sec-row rec' +
               (isRecPicked(recKey, s.crn) ? " is-picked" : "") + '" data-reccrn="' + esc(s.crn) + '">' +
                 '<span class="sec-top">' +
                   '<span class="sec-seq">' + esc(s.seq) + '</span>' +
                   '<span class="sec-who">' + esc(shortName(s.inst)) + '</span>' +
                   '<span class="sec-seats' + (full ? " warn" : "") + '">' + esc(seats) + (full ? " FULL" : "") + '</span>' +
                 '</span>' +
                 '<span class="sec-bot">' + esc(line) + '</span>' +
               '</button>';
      }).join("")
    ) : "";

    secList.innerHTML = list.map(s => {
      const m = (s.meet || [])[0];
      let line = "No meeting time";
      if(m){
        line = dayText(m.d) + " " + fmtTime(m.b) + "–" + fmtTime(m.e);
        if(m.room) line += " · " + (m.bldg ? m.bldg + " " : "") + m.room;
      }
      const extra = (s.meet || []).length > 1 ? " · +" + (s.meet.length - 1) + " more" : "";
      const full = (s.cap != null) && (s.enr >= s.cap || s.open === false);
      const seats = s.cap ? (s.enr + "/" + s.cap) : (s.open ? "open" : "closed");
      return '<button type="button" class="sec-row' + (pickedCrn === s.crn ? " is-picked" : "") + '"' +
             ' data-crn="' + esc(s.crn) + '">' +
               '<span class="sec-top">' +
                 '<span class="sec-seq">' + esc(s.seq) + '</span>' +
                 '<span class="sec-who" title="' + esc(s.inst) + '">' + esc(shortName(s.inst)) + '</span>' +
                 '<span class="sec-seats' + (full ? " warn" : "") + '">' + esc(seats) + (full ? " FULL" : "") + '</span>' +
               '</span>' +
               '<span class="sec-bot">' + esc(line + extra) + '</span>' +
             '</button>';
    }).join("") + recBlock;
  }

  function isRecPicked(recKey, crn){
    if(pickedRecSec && String(pickedRecSec.crn) === String(crn)) return true;
    return courses.some(c => c.rec && codeOf(c) === recKey && String(c.crn) === String(crn));
  }

  function courseFromSection(sec, codeOverride){
    const code = codeOverride || ((sec.s || "").trim() + " " + (sec.n || "").trim()).trim();
    const parts = code.split(" ");
    const prefix = parts[0], number = parts.slice(1).join(" ");
    const m = (sec.meet || [])[0];
    const lecture = courses.find(c => codeOf(c) === code.replace(/R$/, ""));
    const used = new Set(courses.map(c => c.color));
    let color = lecture ? lecture.color : 0;
    if(!lecture){ while(used.has(color) && color < PALETTE.length) color++; }
    return {
      id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: sec.t || code,
      prefix: prefix, number: number,
      instructor: sec.inst === "Staff" ? "" : (sec.inst || ""),
      room: [m && (m.bldgLong || m.bldg), m && m.room].filter(Boolean).join(" "),
      days: m ? (m.d || []).slice().sort((a,b)=>a-b) : [],
      start: m ? m.b : 0, end: m ? m.e : 0,
      color: color,
      crn: sec.crn, seq: sec.seq, term: (SECTION_DATA && SECTION_DATA.termLabel) || null,
      cap: sec.cap, enr: sec.enr, open: sec.open,
      full: (sec.cap != null) && (sec.enr >= sec.cap || sec.open === false),
      rec: /R$/.test(number)
    };
  }

  function addByCrn(raw){
    const crns = String(raw || "").split(/[,\s]+/).filter(Boolean);
    if(!crns.length) return;
    if(!CRN_INDEX.size){ toast("The class list is not loaded yet"); return; }
    let added = 0, switched = 0;
    const problems = [];
    for(const crn of crns){
      const sec = CRN_INDEX.get(String(crn));
      if(!sec){ problems.push("CRN " + crn + " is not in the " + ((SECTION_DATA && SECTION_DATA.termLabel) || "current") + " list"); continue; }
      if(courses.some(c => String(c.crn) === String(crn))){
        problems.push("CRN " + crn + " is already on your schedule");
        continue;
      }
      const cand = courseFromSection(sec);
      if(!cand.days.length){ problems.push("CRN " + crn + " has no meeting time"); continue; }
      // a different section of a course already on the board is a section change,
      // not a second class
      const same = courses.find(c => codeOf(c) === codeOf(cand) && !!c.rec === !!cand.rec);
      if(same){
        const clash2 = findConflicts(cand, courses.filter(c => c.id !== same.id));
        if(clash2.length){
          problems.push("CRN " + crn + " (" + codeOf(cand) + ") clashes with " + codeOf(clash2[0].course) + " " + fmtRange(clash2[0].from, clash2[0].to));
          continue;
        }
        Object.assign(same, cand, {id: same.id, color: same.color});
        switched++;
        added++;
        continue;
      }
      const clash = findConflicts(cand, courses.filter(c => !(cand.rec && c.rec && codeOf(c) === codeOf(cand))));
      if(clash.length){
        problems.push("CRN " + crn + " (" + codeOf(cand) + ") clashes with " + codeOf(clash[0].course) + " " + fmtRange(clash[0].from, clash[0].to));
        continue;
      }
      if(cand.rec) courses = courses.filter(c => !(c.rec && codeOf(c) === codeOf(cand)));
      courses.push(cand);
      added++;
    }
    if(added){ save(); render(); liveCheck(); }
    $("#f-crn").value = "";
    toast(added
      ? (switched ? "Switched section" : "Added " + added + " class" + (added > 1 ? "es" : "") + " from CRN" + (added > 1 ? "s" : "")) +
        (problems.length ? " · " + problems.length + " skipped" : "")
      : problems[0] || "Nothing added");
    if(problems.length && added) console.warn(problems);
  }

  function addRecitation(baseKey, sec){
    const parts = baseKey.split(" ");
    const prefix = parts[0], number = parts.slice(1).join(" ") + "R";
    const m = (sec.meet || [])[0];
    if(!m){ toast("That recitation has no fixed time"); return; }
    const lecture = courses.find(c => codeOf(c) === baseKey);
    courses = courses.filter(c => !(c.rec && codeOf(c) === baseKey + "R"));
    courses.push({
      id: "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: sec.t || (lecture ? lecture.name : "Recitation"),
      prefix: prefix, number: number,
      instructor: sec.inst === "Staff" ? "" : sec.inst,
      room: [m.bldgLong || m.bldg, m.room].filter(Boolean).join(" "),
      days: (m.d || []).slice().sort((a,b)=>a-b),
      start: m.b, end: m.e,
      color: lecture ? lecture.color : (courses.length % PALETTE.length),
      crn: sec.crn, seq: sec.seq, term: (SECTION_DATA && SECTION_DATA.termLabel) || null,
      cap: sec.cap, enr: sec.enr, open: sec.open,
      full: (sec.cap != null) && (sec.enr >= sec.cap || sec.open === false),
      rec: true
    });
    save(); render(); renderSections();
    toast("Recitation " + number + " added · " + dayList((m.d || [])) + " " + fmtRange(m.b, m.e));
  }

  if(secList){
    secList.addEventListener("click", e => {
      const rrow = e.target.closest("[data-reccrn]");
      if(rrow){
        const key = lastSecKey;
        const s = (SECTION_INDEX.get(key + "R") || []).find(x => String(x.crn) === rrow.dataset.reccrn);
        if(!s) return;
        pickedRecSec = s;
        pickedCrn = null;
        if(s.t) nameIn.value = s.t;
        $("#f-instructor").value = s.inst === "Staff" ? "" : s.inst;
        const m = (s.meet || [])[0];
        if(m){
          $("#f-room").value = [m.bldgLong || m.bldg, m.room].filter(Boolean).join(" ");
          const on = new Set(m.d);
          $$("#dayPick input").forEach(i => { i.checked = on.has(Number(i.value)); });
          autoDays.clear();
          startEl.value = m2t(m.b);
          endEl.value = m2t(m.e);
          duration = m.e - m.b;
          endTouched = true;
        }
        ["f-name","f-instructor","f-room","f-start","f-end"].forEach(id => {
          const el = $("#" + id); if(el) el.dispatchEvent(new Event("input", {bubbles:true}));
        });
        COMBO_CLOSERS.forEach(fn => fn());
        liveCheck();
        renderSections();
        toast("Recitation " + key + "R · section " + s.seq + " loaded — press Add to week");
        return;
      }
      const row = e.target.closest("[data-crn]");
      if(!row) return;
      const s = currentSections().list.find(x => String(x.crn) === row.dataset.crn);
      if(!s) return;
      pickedCrn = s.crn;
      pickedRecSec = null;          // a lecture row disarms any chosen recitation

      if(s.t) nameIn.value = s.t;
      $("#f-instructor").value = s.inst === "Staff" ? "" : s.inst;

      const m = (s.meet || [])[0];
      if(m){
        $("#f-room").value = [m.bldgLong || m.bldg, m.room].filter(Boolean).join(" ");
        const on = new Set(m.d);
        $$("#dayPick input").forEach(i => { i.checked = on.has(Number(i.value)); });
        autoDays.clear();
        startEl.value = m2t(m.b);
        endEl.value = m2t(m.e);
        duration = m.e - m.b;      // keep this section's length if the start is nudged
        endTouched = true;
      }
      ["f-name","f-instructor","f-room","f-start","f-end"].forEach(id => {
        const el = $("#" + id); if(el) el.dispatchEvent(new Event("input", {bubbles:true}));
      });
      COMBO_CLOSERS.forEach(fn => fn());
      liveCheck();
    });
  }

  function refreshOneCourse(){
    const key = (prefixIn.value.trim() + " " + numberIn.value.trim()).toUpperCase().trim();
    if(!key) return Promise.resolve(false);
    const term = (SECTION_DATA && (SECTION_DATA.__term || SECTION_DATA.term)) || "202720";
    return fetch("api/sections?term=" + encodeURIComponent(term) +
                 "&codes=" + encodeURIComponent(key) + "&fresh=1", {cache:"no-store"})
      .then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(d => {
        if(!d.ok) throw new Error(d.error || "refresh failed");
        const list = (d.sections[key] && d.sections[key].sections) || [];
        if(!list.length) throw new Error("no sections returned");
        const recs = (SECTION_INDEX.get(key + "R") || []);
        SECTION_INDEX.set(key, list);
        if(recs.length) SECTION_INDEX.set(key + "R", recs);
        if(SECTION_DATA) SECTION_DATA.fetchedAt = new Date().toISOString();
        renderSections();
        toast(key + " · " + list.length + " sections, seats as of " + (d.fetchedAt || "just now"));
        return true;
      });
  }

  if(secRefresh){
    secRefresh.addEventListener("click", () => {
      const label = secRefresh.textContent;
      secRefresh.disabled = true;
      secRefresh.textContent = "Refreshing…";
      const reset = () => { secRefresh.disabled = false; secRefresh.textContent = label; };
      refreshOneCourse().then(reset).catch(err => {
        secRefresh.textContent = "Failed";
        toast("Refresh failed — " + (err.message || "is the site running from start-planner.vbs?"));
        setTimeout(reset, 2200);
      });
    });
  }

  // clear the picked highlight when the course changes
  [prefixIn, numberIn].forEach(el => el.addEventListener("input", () => { pickedCrn = null; }));

  loadSections();

  /* ================= default duration: start + 1 h 15 m ================= */
  const startEl = $("#f-start"), endEl = $("#f-end");
  let duration = 75;          // minutes carried forward
  let endTouched = false;     // true once the end time has been set by hand

  startEl.addEventListener("change", () => {
    const s = t2m(startEl.value);
    if(s == null) return;
    if(!endTouched) duration = 75;
    endEl.value = m2t(Math.min(23 * 60 + 59, s + duration));
    liveCheck();
  });
  endEl.addEventListener("change", () => {
    const s = t2m(startEl.value), e = t2m(endEl.value);
    if(s != null && e != null && e > s){ duration = e - s; endTouched = true; }
    liveCheck();
  });

  /* ================= day pairs: Mon+Wed, Tue+Thu ================= */
  const DAY_PARTNER = {1:3, 3:1, 2:4, 4:2};
  const dayInputs = $$("#dayPick input");
  const autoDays = new Set();     // partner days added automatically

  $("#dayPick").addEventListener("change", e => {
    const cb = e.target;
    if(!cb || cb.tagName !== "INPUT") return;
    const d = Number(cb.value), partner = DAY_PARTNER[d];
    if(cb.checked){
      if(partner != null && dayInputs[partner] && !dayInputs[partner].checked){
        dayInputs[partner].checked = true;
        autoDays.add(partner);
      }
    }else{
      autoDays.delete(d);
      if(partner != null && autoDays.has(partner) && dayInputs[partner]){
        dayInputs[partner].checked = false;
        autoDays.delete(partner);
      }
    }
    liveCheck();
  });

  /* ================= remove / undo ================= */
  /* ================= class detail sheet ================= */
  const evSheet = $("#evSheet");
  function closeEvSheet(){
    if(!evSheet) return;
    evSheet.classList.remove("show");
    evSheet.setAttribute("aria-hidden", "true");
    $("#scrim").classList.remove("show");
  }
  function openEvSheet(id){
    const c = courses.find(x => x.id === id);
    if(!c || !evSheet) return;
    const seats = (c.cap != null)
      ? (c.enr != null ? c.enr : "?") + " / " + c.cap + (c.full ? " — full" : " — " + Math.max(0, c.cap - (c.enr||0)) + " free")
      : "not from the class search";
    const rows = [
      ["Section", c.seq ? String(c.seq) : "—"],
      ["CRN", c.crn ? String(c.crn) : "—"],
      ["Term", c.term || "—"],
      ["Days", dayList(c.days)],
      ["Time", fmtRange(c.start, c.end)],
      ["Instructor", c.instructor || "—"],
      ["Room", c.room || "—"],
      ["Seats", seats]
    ].map(([k, v]) => '<div class="evsheet-row"><span>' + k + '</span><b>' + esc(String(v)) + '</b></div>').join("");
    evSheet.innerHTML =
      '<div class="evsheet-head"><div>' +
        '<div class="m-kicker">' + esc([c.prefix, c.number].filter(Boolean).join(" ") || "CLASS") + '</div>' +
        '<h3 style="margin:2px 0 0;font-size:20px">' + esc(c.name || "") + '</h3>' +
        '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">' +
          (c.rec ? '<span class="tagrec">recitation</span>' : '') +
          (c.full ? '<span class="tagfull">full</span>' : '') +
        '</div>' +
      '</div><button class="m-x" type="button" data-eclose="1" aria-label="Close">✕</button></div>' +
      '<div class="evsheet-body">' + rows + '</div>' +
      '<div class="evsheet-foot">' +
        (c.full ? '<button class="btn" type="button" data-emute="1">' +
          (c.muted ? "Show full warning" : "Ignore full warning") + '</button>' : '') +
        (c.crn ? '<button class="btn" type="button" data-eswap="1">Replace section</button>' : '') +
        '<button class="btn danger" type="button" data-eremove="1">Remove</button>' +
      '</div>';
    evSheet.dataset.id = id;
    evSheet.classList.add("show");
    evSheet.setAttribute("aria-hidden", "false");
    $("#scrim").hidden = false;
    $("#scrim").classList.add("show");
  }

  let replaceId = null;
  function startReplace(id){
    const c = courses.find(x => x.id === id);
    if(!c) return;
    replaceId = id;
    prefixIn.value = c.prefix || "";
    numberIn.value = c.number || "";
    pickedCrn = null;
    renderSections();
    toast("Replacing " + (codeOf(c) || c.name) + " — pick a section below, then Add");
    const rail = $("#addForm");
    if(rail) rail.scrollIntoView({behavior:"smooth", block:"center"});
    secBlock.scrollIntoView({behavior:"smooth", block:"center"});
  }

  function removeCourse(id, silent){
    const i = courses.findIndex(c => c.id === id);
    if(i < 0) return;
    const removed = courses[i];
    courses.splice(i, 1);
    // a lecture and its recitation are one choice: drop the pair together
    let recRemoved = null;
    if(!removed.rec){
      const base = codeOf(removed);
      if(SECTION_INDEX.has(base + "R")){
        const ri = courses.findIndex(c => c.rec && codeOf(c) === base + "R");
        if(ri >= 0){ recRemoved = courses[ri]; courses.splice(ri, 1); }
      }
    }
    save();
    render();
    liveCheck();
    if(silent) return;
    pendingUndo = { course: removed, index: i };
    toast("Removed " + titleOf(removed) + (recRemoved ? " and its recitation" : "") +
      '<button type="button" id="undoBtn">Undo</button>');
    const b = $("#undoBtn");
    if(b) b.addEventListener("click", function(){
      const p = pendingUndo;
      if(!p) return;
      courses.splice(Math.min(p.index, courses.length), 0, p.course);
      if(recRemoved) courses.push(recRemoved);
      pendingUndo = null;
      save(); render(); liveCheck(); hideToast();
      toast("Restored " + titleOf(p.course));
    });
  }

  $("#clist").addEventListener("click", function(e){
    if(e.target.closest(".crow") && !e.target.closest("button")){
      openEvSheet(e.target.closest(".crow").dataset.id);
      return;
    }
    const nr = e.target.closest("[data-needsrec]");
    if(nr){
      const parts = nr.dataset.needsrec.split(" ");
      prefixIn.value = parts[0];
      numberIn.value = parts.slice(1).join(" ");
      pickedCrn = null;
      renderSections();
      secBlock.scrollIntoView({behavior:"smooth", block:"center"});
      toast("Pick a recitation for " + nr.dataset.needsrec);
      return;
    }
    const rp = e.target.closest(".crep");
    if(rp){ startReplace(rp.closest(".crow").dataset.id); return; }
    const b = e.target.closest(".crm");
    if(!b) return;
    const id = b.closest(".crow").dataset.id;
    removeCourse(id);
  });

  if(evSheet){
    evSheet.addEventListener("click", e => {
      const id = evSheet.dataset.id;
      if(e.target.closest("[data-eclose]")){ closeEvSheet(); return; }
      if(e.target.closest("[data-eremove]")){ closeEvSheet(); removeCourse(id); return; }
      if(e.target.closest("[data-eswap]")){ closeEvSheet(); startReplace(id); return; }
      if(e.target.closest("[data-emute]")){
        const c = courses.find(x => x.id === id);
        if(c){ c.muted = !c.muted; save(); render(); closeEvSheet(); }
        return;
      }
    });
  }
  $("#scrim").addEventListener("click", () => { if(evSheet && evSheet.classList.contains("show")) closeEvSheet(); });
  document.addEventListener("keydown", e => {
    if(e.key === "Escape" && evSheet && evSheet.classList.contains("show")) closeEvSheet();
  });

  grid.addEventListener("click", function(e){
    if(e.target.closest(".ev") && !e.target.closest(".x") && !e.target.closest(".rep")){
      openEvSheet(e.target.closest(".ev").dataset.id);
      return;
    }
    const rep2 = e.target.closest(".ev .rep");
    if(rep2){
      startReplace(rep2.closest(".ev").dataset.id);
      return;
    }
    const x = e.target.closest(".ev .x");
    if(x){
      const id = x.closest(".ev").dataset.id;
      removeCourse(id);
      return;
    }
    if(e.target.closest(".ev")) return;

    // click an empty slot -> prefill the form for that day + time
    const col = e.target.closest(".dcol");
    if(!col) return;
    const day = Number(col.dataset.day);
    const rect = col.getBoundingClientRect();
    const y = e.clientY - rect.top;
    let mins = START_H * 60 + Math.floor((y / HOUR) * 60 / 30) * 30;
    mins = Math.max(START_H * 60, Math.min(mins, (END_H - 2) * 60));

    $$("#dayPick input").forEach(i => { i.checked = Number(i.value) === day; });
    $("#f-start").value = m2t(mins);
    $("#f-end").value = m2t(Math.min(mins + 75, END_H * 60));
    liveCheck();
    $("#f-name").focus();
    scrollToRail();
  });

  function scrollToRail(){
    if(window.scrollY > 8) return;
    const rail = $("#addForm");
    if(rail.getBoundingClientRect().top < 0) rail.scrollIntoView({behavior:"smooth", block:"start"});
  }

  // hovering a list row highlights its blocks on the grid
  $("#clist").addEventListener("mouseover", function(e){
    const row = e.target.closest(".crow");
    if(!row) return;
    $$('.ev[data-id="' + row.dataset.id + '"]').forEach(el => el.classList.add("hot"));
  });
  $("#clist").addEventListener("mouseout", function(e){
    const row = e.target.closest(".crow");
    if(!row) return;
    $$('.ev[data-id="' + row.dataset.id + '"]').forEach(el => el.classList.remove("hot"));
  });

  /* ================= clear all ================= */
  const clearBtn = $("#clearBtn");
  let armTimer = null;
  clearBtn.addEventListener("click", function(){
    if(!courses.length){ toast("Nothing to clear"); return; }
    if(!clearBtn.classList.contains("armed")){
      clearBtn.classList.add("armed");
      clearBtn.textContent = "Click again to clear";
      armTimer = setTimeout(function(){
        clearBtn.classList.remove("armed");
        clearBtn.textContent = "Clear all";
      }, 3500);
      return;
    }
    clearTimeout(armTimer);
    clearBtn.classList.remove("armed");
    clearBtn.textContent = "Clear all";
    const snapshot = courses.slice();
    courses = [];
    save(); render(); liveCheck();
    pendingUndo = { all: snapshot };
    toast("Cleared " + snapshot.length + " class" + (snapshot.length === 1 ? "" : "es") +
      '<button type="button" id="undoBtn">Undo</button>');
    const b = $("#undoBtn");
    if(b) b.addEventListener("click", function(){
      courses = pendingUndo.all.slice();
      pendingUndo = null;
      save(); render(); liveCheck(); hideToast();
      toast("Restored your week");
    });
  });

  /* ================= toast ================= */
  function toast(html){
    const el = $("#toast");
    el.innerHTML = html;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 6000);
  }
  function hideToast(){ $("#toast").classList.remove("show"); }

  /* ================= term field ================= */
  const term = $("#term");
  try{
    const t = localStorage.getItem("aus.term");
    if(t) term.value = t;
  }catch(e){}
  term.addEventListener("input", function(){
    try{ localStorage.setItem("aus.term", term.value.trim()); }catch(e){}
  });

  /* ================= boot ================= */
  buildGrid();
  render();
  liveCheck();

  /* ================= bridge used by the degree planner ================= */
  function applySections(list){
    const built = [];
    const seen = {};
    for(const sec of list || []){
      const c = courseFromSection(sec);
      if(!c || !c.days || !c.days.length) continue;
      const key = codeOf(c);
      if(seen[key]) continue;            // one block per course code
      seen[key] = 1;
      built.push(c);
    }
    courses = built;
    save(); render(); liveCheck();
    return built.length;
  }

  window.WeekApp = {
    applySections: applySections,
    prefill: function(code, name){
      const m = String(code || "").match(/^([A-Z]{3})\s*(\d{3,5}[A-Z]?)$/);
      $("#f-prefix").value = m ? m[1] : "";
      $("#f-number").value = m ? m[2] : "";
      $("#f-name").value = name || "";
      liveCheck();
      setTimeout(function(){ $("#f-name").focus(); $("#f-name").select(); }, 80);
    }
  };
})();
