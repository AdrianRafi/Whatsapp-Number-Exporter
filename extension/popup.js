"use strict";
/* ============ helpers ============ */
const $ = (s, r = document) => r.querySelector(s);
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const ICON = {
  chev: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5l3-3"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 0 1-11.8 7L4 20l1.1-4A8 8 0 1 1 20 12Z"/></svg>',
};
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const sod = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const fmtDate = (ms) => ymd(new Date(ms));
const fmtTime = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const fmtShort = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const fmtLong = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const n0 = (n) => Number(n).toLocaleString("en-US");
const plus = (n) => (n ? "+" + n : "");
const local = (n) => (n && n.startsWith("880") ? "0" + n.slice(3) : "");
const leadKey = (l) => l.number || "lid:" + l.lid;
const countryOf = (l) => (l.number ? COUNTRIES.of(l.number) : null);
const countryKey = (l) => { const c = countryOf(l); return c ? c.iso || "other" : "hidden"; };
const plural = (n, w) => `${n0(n)} ${w}${n === 1 ? "" : "s"}`;

function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add("hidden"), 2200);
}
function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = el("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function writeFile(rows, base, format, colWidths) {
  if (format === "csv") download(buildCsv(rows), base + ".csv", "text/csv;charset=utf-8");
  else download(buildXlsx(rows, { sheetName: "Sheet1", colWidths }), base + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

/* ============ state ============ */
const COLS = [
  ["phone", "Phone", (l) => (l.number ? plus(l.number) : `Hidden by WhatsApp (LID ${l.lid})`), 22],
  ["local", "Local number", (l) => local(l.number), 15],
  ["name", "Name", (l) => l.name, 24],
  ["country", "Country", (l) => (countryOf(l) || {}).name || "", 16],
  ["labels", "Labels", (l) => l.labels.map(labelName).join(", "), 18],
  ["first_date", "First message date", (l) => fmtDate(l.first), 18],
  ["first_time", "First message time", (l) => fmtTime(l.first), 17],
  ["last_date", "Last message date", (l) => fmtDate(l.last), 18],
  ["messages", "Total messages", (l) => l.count, 15],
  ["reply", "Reply status", (l) => replyStatus(l), 16],
  ["saved", "Saved contact", (l) => (l.saved ? "Yes" : "No"), 14],
];
const DEFAULT_COLS = ["phone", "local", "name", "first_date", "first_time", "last_date", "messages"];
const DEFAULT_UI = {
  tab: "leads",
  leads: { range: "today", from: "", to: "", countries: [], labels: [], reply: "all", saved: "all", onlyNew: false, format: "xlsx", columns: DEFAULT_COLS },
  groups: { format: "xlsx", dedupe: true, selected: [] },
  audience: { range: "30", from: "", to: "", countries: [], labels: [], names: true },
  chart: { range: "30" },
  dismissed: "",
};
const S = { license: null, remote: null, data: null, error: null, loading: true, tabId: null, ui: null, exported: {}, menus: new Set() };
const isPro = () => !!S.license;
const locked = (tab) => !isPro() && !!(S.remote && S.remote.premium_only && S.remote.premium_only[tab]);
const labelName = (id) => ((S.data && S.data.labels.find((x) => x.id === id)) || { name: `Label ${id}` }).name;
function replyStatus(l) {
  if (l.count - l.incoming === 0) return "Never replied";
  if (!l.lastFromMe) return "Awaiting reply";
  return "Replied";
}
let saveTimer;
const saveUi = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => Store.set("ui", S.ui), 250); };

/* ============ date range ============ */
function rangeOf(st) {
  const today = sod(Date.now());
  switch (st.range) {
    case "today": return [today, today + DAY];
    case "yesterday": return [today - DAY, today];
    case "7": return [today - 6 * DAY, today + DAY];
    case "30": return [today - 29 * DAY, today + DAY];
    case "90": return [today - 89 * DAY, today + DAY];
    case "month": { const d = new Date(); return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), today + DAY]; }
    case "all": return [0, Infinity];
    default: {
      let a = st.from ? parseYmd(st.from) : today, b = st.to ? parseYmd(st.to) + DAY : today + DAY;
      if (a >= b) [a, b] = [b - DAY, a + DAY];
      return [a, b];
    }
  }
}
function rangeControl(st, chipsList, onChange) {
  const wrap = el("div", { class: "section" });
  const chips = el("div", { class: "chips" });
  const from = el("input", { type: "date", "aria-label": "From" });
  const to = el("input", { type: "date", "aria-label": "To" });
  const sync = () => {
    chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.r === st.range)));
    const [a, b] = rangeOf(st);
    const oldest = S.data && S.data.oldest ? S.data.oldest : Date.now();
    from.value = ymd(new Date(a === 0 ? oldest : a));
    to.value = ymd(new Date((b === Infinity ? sod(Date.now()) + DAY : b) - DAY));
  };
  for (const [r, label] of chipsList) chips.append(el("button", { class: "chip", "data-r": r, onclick: () => { st.range = r; sync(); onChange(); } }, label));
  const custom = () => { st.range = "custom"; st.from = from.value; st.to = to.value; sync(); onChange(); };
  from.onchange = custom; to.onchange = custom;
  wrap.append(chips, el("div", { class: "dates" }, from, el("span", { text: "–" }), to));
  sync();
  return wrap;
}

/* ============ dropdown ============ */
function closeMenus() { S.menus.forEach((f) => f()); }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
function dropdown({ title, options, value, multi, onChange, disabled, up, min }) {
  const wrap = el("div", { class: "dd" });
  const btn = el("button", { type: "button", "aria-haspopup": "true", "aria-expanded": "false", disabled: !!disabled });
  let menu = null;
  const summary = () => {
    if (multi) {
      if (!value.length) return "All";
      const names = options.filter((o) => value.includes(o.value)).map((o) => o.label);
      return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0] || "All";
    }
    return (options.find((o) => o.value === value) || options[0]).label;
  };
  const paint = () => {
    btn.innerHTML = "";
    btn.append(el("span", { class: "k", text: title }), el("span", { class: "v", text: disabled ? "None found" : summary() }));
    btn.insertAdjacentHTML("beforeend", ICON.chev);
    wrap.classList.toggle("active", !min && (multi ? value.length > 0 : value !== options[0].value));
  };
  const close = () => {
    if (!menu) return;
    menu.remove(); menu = null;
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", outside);
    S.menus.delete(close);
  };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  btn.onclick = () => {
    if (menu) return close();
    closeMenus();
    menu = el("div", { class: "menu" + (up ? " up" : "") });
    if (multi) {
      for (const o of options) {
        const cb = el("input", { type: "checkbox" });
        cb.checked = value.includes(o.value);
        cb.onchange = () => {
          const next = cb.checked ? [...value, o.value] : value.filter((v) => v !== o.value);
          if (min && next.length < min) { cb.checked = true; return; }
          value = next; paint(); onChange(value);
        };
        menu.append(el("label", {}, cb, el("span", { text: o.label }), o.count !== undefined ? el("span", { class: "c", text: n0(o.count) }) : null));
      }
      if (!min && value.length) menu.append(el("div", { class: "sep" }), el("label", { onclick: () => { value = []; paint(); onChange(value); close(); } }, el("span", { text: "Clear selection" })));
    } else {
      for (const o of options) {
        const rb = el("input", { type: "radio", name: "dd-" + title });
        rb.checked = value === o.value;
        rb.onchange = () => { value = o.value; paint(); onChange(value); close(); };
        menu.append(el("label", {}, rb, el("span", { text: o.label })));
      }
    }
    wrap.append(menu);
    btn.setAttribute("aria-expanded", "true");
    setTimeout(() => document.addEventListener("mousedown", outside));
    S.menus.add(close);
  };
  paint();
  wrap.append(btn);
  return wrap;
}
function seg(options, value, onChange) {
  const s = el("div", { class: "seg", role: "group" });
  for (const [v, label] of options) {
    s.append(el("button", { type: "button", "aria-pressed": String(v === value), onclick: (e) => {
      s.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
      e.currentTarget.setAttribute("aria-pressed", "true");
      onChange(v);
    } }, label));
  }
  return s;
}
function switchRow(title, sub, checked, onChange) {
  const input = el("input", { type: "checkbox", role: "switch" });
  input.checked = checked;
  input.onchange = () => onChange(input.checked);
  return el("label", { class: "switch section" }, el("div", {}, el("div", { class: "t", text: title }), sub ? el("div", { class: "s", text: sub }) : null), input);
}

/* ============ shared filter options ============ */
function countryOptions(list) {
  const counts = new Map();
  for (const l of list) {
    const k = countryKey(l);
    const name = k === "hidden" ? "Hidden numbers" : (countryOf(l) || {}).name || "Other";
    const c = counts.get(k) || { value: k, label: name, count: 0 };
    c.count++; counts.set(k, c);
  }
  return Array.from(counts.values()).sort((a, b) => b.count - a.count);
}
function labelOptions() {
  const opts = S.data.labels.map((x) => ({ value: x.id, label: x.name, count: S.data.leads.filter((l) => l.labels.includes(x.id)).length }));
  if (opts.length) opts.push({ value: "__none", label: "No label", count: S.data.leads.filter((l) => !l.labels.length).length });
  return opts;
}
function filterLeads(st, { reply = false, saved = false, onlyNew = false, numbersOnly = false } = {}) {
  const [a, b] = rangeOf(st);
  return S.data.leads.filter((l) =>
    l.first >= a && l.first < b &&
    (!numbersOnly || l.number) &&
    (!st.countries.length || st.countries.includes(countryKey(l))) &&
    (!st.labels.length || (st.labels.includes("__none") && !l.labels.length) || l.labels.some((x) => st.labels.includes(x))) &&
    (!reply || st.reply === "all" || (st.reply === "never" && l.count - l.incoming === 0) || (st.reply === "awaiting" && !l.lastFromMe)) &&
    (!saved || st.saved === "all" || (st.saved === "saved") === l.saved) &&
    (!onlyNew || !st.onlyNew || !S.exported[leadKey(l)])
  );
}
const limitRows = (list) => (isPro() ? list : list.slice(0, S.remote.free_export_limit));
function exportLabel(base, total) {
  const lim = S.remote.free_export_limit;
  if (!isPro() && total > lim) return `${base} (first ${n0(lim)} on free plan)`;
  return base;
}

/* ============ states ============ */
function emptyState(panel, { icon, title, text, action, onAction }) {
  panel.innerHTML = "";
  const box = el("div", { class: "empty" });
  if (icon) box.insertAdjacentHTML("beforeend", icon);
  box.append(el("h3", { text: title }), el("p", { text }));
  if (action) box.append(el("button", { class: "ghost", onclick: onAction }, action));
  panel.append(box);
}
function dataState(panel, tab) {
  if (locked(tab)) {
    const names = { groups: "group member export", audience: "Facebook audience files", chart: "lead charts" };
    emptyState(panel, { icon: ICON.lock, title: "This is a Premium feature", text: `Upgrade to unlock ${names[tab]}, plus unlimited exports in every tab.`, action: "See Premium", onAction: () => showTab("premium") });
    return false;
  }
  if (!S.tabId && !S.loading) {
    emptyState(panel, { icon: ICON.chat, title: "Open WhatsApp Web", text: "Log in at web.whatsapp.com, then open this extension again.", action: "Open WhatsApp Web", onAction: () => chrome.tabs.create({ url: "https://web.whatsapp.com/" }) });
    return false;
  }
  if (S.loading) { emptyState(panel, { title: "Reading your chats…", text: "This takes a few seconds." }); return false; }
  if (S.error) { emptyState(panel, { title: "Couldn't read WhatsApp data", text: S.error, action: "Try again", onAction: scan }); return false; }
  return true;
}

/* ============ Leads ============ */
function renderLeads() {
  const panel = $("#panel-leads");
  if (!dataState(panel, "leads")) return;
  const st = S.ui.leads;
  panel.innerHTML = "";
  const body = el("div", { class: "body" });
  const foot = el("div", { class: "foot" });

  body.append(rangeControl(st, [["today", "Today"], ["yesterday", "Yesterday"], ["7", "7 days"], ["month", "This month"], ["all", "All"]], () => { saveUi(); update(); }));

  const filters = el("div", { class: "filters section" },
    dropdown({ title: "Country", multi: true, value: st.countries, options: countryOptions(S.data.leads), onChange: (v) => { st.countries = v; saveUi(); update(); } }),
    dropdown({ title: "Label", multi: true, value: st.labels, options: labelOptions(), disabled: !S.data.labels.length, onChange: (v) => { st.labels = v; saveUi(); update(); } }),
    dropdown({ title: "Replies", value: st.reply, options: [{ value: "all", label: "All" }, { value: "never", label: "Never replied" }, { value: "awaiting", label: "Awaiting reply" }], onChange: (v) => { st.reply = v; saveUi(); update(); } }),
    dropdown({ title: "Contacts", value: st.saved, options: [{ value: "all", label: "All" }, { value: "unsaved", label: "Unsaved" }, { value: "saved", label: "Saved" }], onChange: (v) => { st.saved = v; saveUi(); update(); } }),
  );
  body.append(filters);

  const historyCount = () => Object.keys(S.exported).length;
  const clear = el("button", { class: "link", onclick: async () => { S.exported = {}; await Store.set("exported", {}); update(); toast("Export history cleared"); } });
  body.append(switchRow("Only new leads", "Skip numbers you've already exported", st.onlyNew, (v) => { st.onlyNew = v; saveUi(); update(); }));
  const histRow = el("div", { class: "section", style: "margin-top:4px" }, clear);
  body.append(histRow);

  const count = el("b", { class: "num" });
  const sub = el("div", { class: "sub" });
  const list = el("ul", { class: "rows" });
  const more = el("div", { class: "more" });
  body.append(el("div", { class: "summary" }, count, el("span", { text: "leads" })), sub, list, more);

  const exportBtn = el("button", { class: "primary", onclick: exportLeads });
  const colOptions = COLS.map(([value, label]) => ({ value, label }));
  foot.append(
    el("div", { class: "row" },
      seg([["xlsx", "Excel"], ["csv", "CSV"]], st.format, (v) => { st.format = v; saveUi(); }),
      dropdown({ title: "Columns", multi: true, min: 1, up: true, value: st.columns, options: colOptions, onChange: (v) => { st.columns = v; saveUi(); } }),
    ),
    exportBtn,
  );
  panel.append(body, foot);

  function update() {
    const rows = filterLeads(st, { reply: true, saved: true, onlyNew: true });
    count.textContent = n0(rows.length);
    const hidden = rows.filter((l) => !l.number).length;
    const parts = [];
    if (S.data.oldest) parts.push(`WhatsApp Web has chats from ${fmtLong(S.data.oldest)}.`);
    if (hidden) parts.push(`${plural(hidden, "number")} hidden by WhatsApp.`);
    sub.textContent = parts.join(" ");
    list.innerHTML = "";
    const lim = S.remote.free_export_limit;
    rows.slice(0, 40).forEach((l, i) => {
      const name = el("span", { class: "n" }, l.number ? plus(l.number) : "Hidden number", l.name ? el("em", { text: l.name }) : null);
      list.append(el("li", { class: !isPro() && i >= lim ? "dim" : "" }, name, el("span", { class: "d", text: fmtShort(l.first) })));
    });
    more.textContent = rows.length > 40 ? `+ ${plural(rows.length - 40, "more lead")} in the file` : "";
    exportBtn.disabled = !rows.length;
    exportBtn.textContent = exportLabel("Export leads", rows.length);
    const h = historyCount();
    histRow.classList.toggle("hidden", !st.onlyNew || !h);
    clear.textContent = `Clear export history (${plural(h, "number")})`;
  }
  async function exportLeads() {
    const all = filterLeads(st, { reply: true, saved: true, onlyNew: true });
    const take = limitRows(all);
    const cols = COLS.filter((c) => st.columns.includes(c[0]));
    const rows = [cols.map((c) => c[1]), ...take.map((l) => cols.map((c) => c[2](l)))];
    if (take.length < all.length) rows.push([], [`Free plan: ${take.length} of ${all.length} leads exported. Go Premium to export all.`]);
    const [a, b] = rangeOf(st);
    const name = `leads_${a ? fmtDate(a) : "start"}_to_${b === Infinity ? fmtDate(Date.now()) : fmtDate(b - DAY)}`;
    writeFile(rows, name, st.format, cols.map((c) => c[3]));
    const now = Date.now();
    take.forEach((l) => (S.exported[leadKey(l)] = now));
    await Store.set("exported", S.exported);
    toast(`Exported ${plural(take.length, "lead")}`);
    update();
  }
  update();
}

/* ============ Groups ============ */
function renderGroups() {
  const panel = $("#panel-groups");
  if (!dataState(panel, "groups")) return;
  const st = S.ui.groups;
  const groups = S.data.groups;
  panel.innerHTML = "";
  if (!groups.length) {
    emptyState(panel, { title: "No groups found", text: "Open a few group chats in WhatsApp Web so their member lists load, then rescan from the status at the top." });
    return;
  }
  const valid = new Set(groups.map((g) => g.id));
  st.selected = st.selected.filter((id) => valid.has(id));

  const body = el("div", { class: "body" });
  const foot = el("div", { class: "foot" });
  const search = el("input", { type: "search", placeholder: `Search ${plural(groups.length, "group")}`, "aria-label": "Search groups" });
  const selAllBox = el("input", { type: "checkbox" });
  const selInfo = el("span", { class: "num" });
  const list = el("ul", { class: "glist" });
  body.append(search, el("div", { class: "selall" }, el("label", {}, selAllBox, el("span", { text: "Select all" })), selInfo), list);

  const exportBtn = el("button", { class: "primary", onclick: exportGroups });
  foot.append(
    el("div", { class: "row", style: "justify-content:space-between" },
      seg([["xlsx", "Excel"], ["csv", "CSV"]], st.format, (v) => { st.format = v; saveUi(); }),
      el("label", { class: "switch", style: "gap:8px" }, el("span", { class: "s", text: "Remove duplicates" }),
        (() => { const i = el("input", { type: "checkbox", role: "switch" }); i.checked = st.dedupe; i.onchange = () => { st.dedupe = i.checked; saveUi(); update(); }; return i; })()),
    ),
    exportBtn,
  );
  panel.append(body, foot);

  const visible = () => { const q = search.value.trim().toLowerCase(); return groups.filter((g) => !q || g.name.toLowerCase().includes(q)); };
  function drawList() {
    list.innerHTML = "";
    for (const g of visible()) {
      const cb = el("input", { type: "checkbox" });
      cb.checked = st.selected.includes(g.id);
      cb.onchange = () => { st.selected = cb.checked ? [...st.selected, g.id] : st.selected.filter((x) => x !== g.id); saveUi(); update(); };
      list.append(el("li", {}, el("label", {}, cb, el("span", { class: "gn", text: g.name }), el("span", { class: "gc", text: g.members.length ? plural(g.members.length, "member") : "Open to load" }))));
    }
  }
  function members() {
    const chosen = groups.filter((g) => st.selected.includes(g.id));
    const out = [];
    const seen = new Map();
    for (const g of chosen) for (const m of g.members) {
      const k = m.number || "lid:" + m.lid;
      if (st.dedupe && seen.has(k)) { seen.get(k).groups.push(g.name); continue; }
      const row = { ...m, groups: [g.name] };
      seen.set(k, row); out.push(row);
    }
    return out;
  }
  function update() {
    const vis = visible();
    selAllBox.checked = vis.length > 0 && vis.every((g) => st.selected.includes(g.id));
    selAllBox.indeterminate = !selAllBox.checked && vis.some((g) => st.selected.includes(g.id));
    const m = members();
    selInfo.textContent = st.selected.length ? `${plural(st.selected.length, "group")}, ${plural(m.length, "member")}` : "";
    exportBtn.disabled = !m.length;
    exportBtn.textContent = exportLabel(m.length ? `Export ${plural(m.length, "member")}` : "Select groups to export", m.length);
  }
  selAllBox.onchange = () => {
    const ids = visible().map((g) => g.id);
    st.selected = selAllBox.checked ? Array.from(new Set([...st.selected, ...ids])) : st.selected.filter((x) => !ids.includes(x));
    saveUi(); drawList(); update();
  };
  search.oninput = () => { drawList(); update(); };
  function exportGroups() {
    const all = members();
    const take = limitRows(all);
    const rows = [["Group", "Phone", "Local number", "Name"],
      ...take.map((m) => [m.groups.join(", "), m.number ? plus(m.number) : `Hidden by WhatsApp (LID ${m.lid})`, local(m.number), m.name])];
    if (take.length < all.length) rows.push([], [`Free plan: ${take.length} of ${all.length} members exported. Go Premium to export all.`]);
    const chosen = groups.filter((g) => st.selected.includes(g.id));
    const base = chosen.length === 1 ? "group_" + chosen[0].name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40) : `groups_${chosen.length}`;
    writeFile(rows, base || "group", st.format, [28, 18, 15, 24]);
    toast(`Exported ${plural(take.length, "member")}`);
  }
  drawList(); update();
}

/* ============ Audience ============ */
function renderAudience() {
  const panel = $("#panel-audience");
  if (!dataState(panel, "audience")) return;
  const st = S.ui.audience;
  panel.innerHTML = "";
  const body = el("div", { class: "body" });
  const foot = el("div", { class: "foot" });

  body.append(el("p", { class: "hint", text: "A customer list for Facebook ads. Upload it in Meta Ads Manager under Audiences → Create audience → Custom audience → Customer list." }));
  body.append(rangeControl(st, [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["month", "This month"], ["all", "All"]], () => { saveUi(); update(); }));
  body.append(el("div", { class: "filters section" },
    dropdown({ title: "Country", multi: true, value: st.countries, options: countryOptions(S.data.leads.filter((l) => l.number)), onChange: (v) => { st.countries = v; saveUi(); update(); } }),
    dropdown({ title: "Label", multi: true, value: st.labels, options: labelOptions(), disabled: !S.data.labels.length, onChange: (v) => { st.labels = v; saveUi(); update(); } }),
  ));
  body.append(switchRow("Include names", "Helps Facebook match more people", st.names, (v) => { st.names = v; saveUi(); }));

  const count = el("b", { class: "num" });
  const sub = el("div", { class: "sub" });
  body.append(el("div", { class: "summary" }, count, el("span", { text: "people in this audience" })), sub);

  const btn = el("button", { class: "primary", onclick: exportAudience });
  foot.append(btn);
  panel.append(body, foot);

  function update() {
    const all = filterLeads(st, { numbersOnly: true });
    const hidden = filterLeads(st).length - all.length;
    count.textContent = n0(all.length);
    const parts = ["Facebook needs at least 100 people to build an audience."];
    if (hidden) parts.unshift(`${plural(hidden, "hidden number")} left out.`);
    sub.textContent = parts.join(" ");
    btn.disabled = !all.length;
    btn.textContent = exportLabel("Download audience CSV", all.length);
  }
  function exportAudience() {
    const all = filterLeads(st, { numbersOnly: true });
    const take = limitRows(all);
    const rows = [st.names ? ["phone", "fn", "ln", "country"] : ["phone", "country"]];
    for (const l of take) {
      const iso = ((countryOf(l) || {}).iso || "").toLowerCase();
      if (st.names) {
        const parts = (l.name || "").replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
        rows.push([l.number, parts[0] || "", parts.length > 1 ? parts[parts.length - 1] : "", iso]);
      } else rows.push([l.number, iso]);
    }
    const [a, b] = rangeOf(st);
    download(buildCsv(rows).replace(/^\uFEFF/, ""), `audience_${a ? fmtDate(a) : "start"}_to_${b === Infinity ? fmtDate(Date.now()) : fmtDate(b - DAY)}.csv`, "text/csv;charset=utf-8");
    toast(take.length < all.length ? `Free plan: ${take.length} of ${all.length} exported` : `Exported ${plural(take.length, "person")}`);
  }
  update();
}

/* ============ Chart ============ */
function chartColors(forExport) {
  if (forExport) return { bar: "#0f7a52", dim: "rgba(15,122,82,.28)", text: "#687874", line: "#e7edeb", ink: "#15211e", bg: "#ffffff" };
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const accent = v("--accent");
  return { bar: accent, dim: accent + "47", text: v("--faint"), line: v("--line"), ink: v("--ink"), bg: v("--bg") };
}
function paintBars(ctx, x, y, w, h, values, labelAt, c, highlightMax) {
  const max = Math.max(1, ...values);
  const base = h - 18;
  const n = values.length;
  const gap = n > 60 ? 1 : n > 20 ? 2 : 4;
  const bw = Math.max(1, (w - gap * (n - 1)) / n);
  const peak = values.indexOf(Math.max(...values));
  ctx.strokeStyle = c.line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x, y + base + .5); ctx.lineTo(x + w, y + base + .5); ctx.stroke();
  values.forEach((v, i) => {
    const bh = v ? Math.max(2, (v / max) * (base - 14)) : 0;
    if (!bh) return;
    ctx.fillStyle = highlightMax && i !== peak ? c.dim : c.bar;
    ctx.beginPath();
    ctx.roundRect(x + i * (bw + gap), y + base - bh, bw, bh, [Math.min(3, bw / 2), Math.min(3, bw / 2), 0, 0]);
    ctx.fill();
  });
  ctx.fillStyle = c.text; ctx.font = "10px 'Segoe UI', system-ui, sans-serif"; ctx.textBaseline = "top";
  values.forEach((_, i) => {
    const label = labelAt(i);
    if (!label) return;
    const cx = x + i * (bw + gap) + bw / 2;
    ctx.textAlign = i === 0 ? "left" : i === n - 1 ? "right" : "center";
    ctx.fillText(label, i === 0 ? x : i === n - 1 ? x + w : cx, y + base + 5);
  });
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillText(`max ${n0(max)}`, x, y + 9);
}
function drawCanvas(canvas, values, labelAt, highlightMax) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  paintBars(ctx, 0, 0, w, h, values, labelAt, chartColors(false), highlightMax);
}
const hourLabel = (h) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`);
const hourLong = (h) => (h % 12 || 12) + (h < 12 ? " AM" : " PM");
function chartModel(days) {
  const today = sod(Date.now());
  const start = today - (days - 1) * DAY;
  const daily = new Array(days).fill(0);
  const hours = new Array(24).fill(0);
  let prev = 0;
  for (const l of S.data.leads) {
    const d = sod(l.first);
    if (d >= start && d <= today) { daily[Math.round((d - start) / DAY)]++; hours[new Date(l.first).getHours()]++; }
    else if (d >= start - days * DAY && d < start) prev++;
  }
  const total = daily.reduce((a, b) => a + b, 0);
  const best = Math.max(...daily);
  const bestIdx = daily.indexOf(best);
  const count = (a, b) => S.data.leads.filter((l) => l.first >= a && l.first < b).length;
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  const lastMonthSame = Math.min(monthStart, lastMonthStart + (today + DAY - monthStart));
  return {
    days, start, daily, hours, total, prev, best, bestDay: start + bestIdx * DAY,
    avg: total / days,
    peakHour: hours.indexOf(Math.max(...hours)),
    week: [count(today - 6 * DAY, today + DAY), count(today - 13 * DAY, today - 6 * DAY)],
    month: [count(monthStart, today + DAY), count(lastMonthStart, lastMonthSame)],
  };
}
const pct = (a, b) => (b === 0 ? (a ? null : 0) : Math.round(((a - b) / b) * 100));
function deltaText(a, b) {
  const p = pct(a, b);
  if (p === null) return { t: "new", cls: "pos" };
  return { t: `${p > 0 ? "+" : ""}${p}%`, cls: p > 0 ? "pos" : p < 0 ? "neg" : "" };
}
function renderChart() {
  const panel = $("#panel-chart");
  if (!dataState(panel, "chart")) return;
  const st = S.ui.chart;
  panel.innerHTML = "";
  const body = el("div", { class: "body" });
  const foot = el("div", { class: "foot" });
  const days = () => parseInt(st.range, 10) || 30;

  const chips = el("div", { class: "chips" });
  for (const [r, label] of [["7", "7 days"], ["30", "30 days"], ["90", "90 days"]]) {
    chips.append(el("button", { class: "chip", "aria-pressed": String(st.range === r), onclick: (e) => {
      st.range = r; saveUi();
      chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
      e.currentTarget.setAttribute("aria-pressed", "true");
      update();
    } }, label));
  }
  const stats = el("div", { class: "stats" });
  const daily = el("canvas", { style: "height:130px", "aria-label": "Leads per day" });
  const hourly = el("canvas", { style: "height:100px", "aria-label": "Leads by hour" });
  const dailyHead = el("div", { class: "label" });
  const hourHead = el("div", { class: "label" });
  const compare = el("div", { class: "compare" });
  body.append(chips, stats, el("div", { class: "chartbox" }, dailyHead, daily), el("div", { class: "chartbox" }, hourHead, hourly), compare);
  foot.append(el("button", { class: "primary", onclick: () => exportPng(chartModel(days())) }, "Download chart as image"));
  panel.append(body, foot);

  function update() {
    const m = chartModel(days());
    const d = deltaText(m.total, m.prev);
    stats.innerHTML = "";
    const stat = (v, k, cls) => el("div", { class: "stat" }, el("div", { class: "v " + (cls || ""), text: v }), el("div", { class: "k", text: k }));
    stats.append(
      stat(n0(m.total), "Total leads"),
      stat(m.avg < 10 ? m.avg.toFixed(1) : n0(Math.round(m.avg)), "Per day"),
      stat(n0(m.best), m.best ? `Best: ${fmtShort(m.bestDay)}` : "Best day"),
      stat(d.t, `vs previous ${m.days} days`, d.cls),
    );
    dailyHead.innerHTML = ""; dailyHead.append(el("span", { text: "Leads per day" }), el("span", { text: `${fmtShort(m.start)} – ${fmtShort(Date.now())}` }));
    hourHead.innerHTML = ""; hourHead.append(el("span", { text: "Leads by hour" }), el("span", { text: m.total ? `Busiest: ${hourLong(m.peakHour)} – ${hourLong((m.peakHour + 1) % 24)}` : "" }));
    const step = Math.ceil(m.days / 5);
    drawCanvas(daily, m.daily, (i) => (i === 0 || i === m.days - 1 || (i % step === 0 && m.days - 1 - i > step / 2) ? fmtShort(m.start + i * DAY) : ""), false);
    drawCanvas(hourly, m.hours, (i) => (i % 6 === 0 || i === 23 ? hourLabel(i) : ""), true);
    const w = deltaText(...m.week), mo = deltaText(...m.month);
    compare.innerHTML = "";
    compare.append(
      el("div", {}, el("span", { text: "Last 7 days vs previous 7" }), el("span", {}, `${n0(m.week[0])} vs ${n0(m.week[1])}  `, el("b", { class: w.cls, text: w.t }))),
      el("div", {}, el("span", { text: "This month vs same days last month" }), el("span", {}, `${n0(m.month[0])} vs ${n0(m.month[1])}  `, el("b", { class: mo.cls, text: mo.t }))),
    );
  }
  renderChart.update = update;
  requestAnimationFrame(update);
}
function exportPng(m) {
  const W = 1000, H = 660, scale = 2;
  const cv = el("canvas"); cv.width = W * scale; cv.height = H * scale;
  const ctx = cv.getContext("2d"); ctx.scale(scale, scale);
  const c = chartColors(true);
  ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H);
  const font = (s, wgt = 400) => `${wgt} ${s}px 'Segoe UI', system-ui, sans-serif`;
  ctx.fillStyle = c.ink; ctx.font = font(26, 700); ctx.fillText("Lead report", 48, 64);
  ctx.fillStyle = c.text; ctx.font = font(15); ctx.fillText(`${fmtLong(m.start)} – ${fmtLong(Date.now())}  (${m.days} days)`, 48, 92);
  const d = deltaText(m.total, m.prev);
  const items = [[n0(m.total), "Total leads"], [m.avg < 10 ? m.avg.toFixed(1) : n0(Math.round(m.avg)), "Per day"], [n0(m.best), m.best ? `Best day, ${fmtShort(m.bestDay)}` : "Best day"], [d.t, `vs previous ${m.days} days`]];
  items.forEach(([v, k], i) => {
    const x = 48 + i * 230;
    ctx.fillStyle = c.ink; ctx.font = font(30, 650); ctx.fillText(v, x, 150);
    ctx.fillStyle = c.text; ctx.font = font(13); ctx.fillText(k, x, 172);
  });
  ctx.fillStyle = c.ink; ctx.font = font(15, 600); ctx.fillText("Leads per day", 48, 222);
  const step = Math.ceil(m.days / 6);
  paintBars(ctx, 48, 234, W - 96, 200, m.daily, (i) => (i === 0 || i === m.days - 1 || (i % step === 0 && m.days - 1 - i > step / 2) ? fmtShort(m.start + i * DAY) : ""), c, false);
  ctx.fillStyle = c.ink; ctx.font = font(15, 600);
  ctx.fillText(m.total ? `Leads by hour (busiest ${hourLong(m.peakHour)} – ${hourLong((m.peakHour + 1) % 24)})` : "Leads by hour", 48, 474);
  paintBars(ctx, 48, 486, W - 96, 130, m.hours, (i) => (i % 3 === 0 || i === 23 ? hourLabel(i) : ""), c, true);
  ctx.fillStyle = c.text; ctx.font = font(12); ctx.fillText("Made with Lead Exporter", 48, H - 20);
  cv.toBlob((blob) => { download(blob, `lead-report_${fmtDate(Date.now())}.png`, "image/png"); toast("Chart image downloaded"); }, "image/png");
}

/* ============ Premium ============ */
function renderPremium() {
  const panel = $("#panel-premium");
  panel.innerHTML = "";
  const body = el("div", { class: "body" });
  const r = S.remote;
  const lockedTabs = ["groups", "audience", "chart"].filter((t) => r.premium_only[t]);
  const tabName = { groups: "Group export", audience: "Facebook audience files", chart: "Charts" };

  if (isPro()) {
    body.append(el("div", { class: "plan-now pro" },
      el("div", { class: "t" }, el("span", { class: "crown", text: "♛" }), "Premium"),
      el("p", { text: `${S.license.plan && S.license.plan !== "lifetime" ? S.license.plan + " plan. " : ""}${S.license.customer ? S.license.customer + ", your" : "Your"} lifetime license is active on this browser.` })));
    body.append(el("div", { class: "section" }, el("div", { class: "label", text: "Included" }), el("ul", { class: "perks" },
      el("li", { text: "Unlimited exports in every tab" }), lockedTabs.map((t) => el("li", { text: tabName[t] })), el("li", { text: "All future updates" }))));
    body.append(el("div", { class: "section" }, el("button", { class: "link", onclick: async () => {
      if (!confirm("Remove the license from this browser? You can activate it again here or on another device.")) return;
      await License.deactivate(); S.license = null; renderAll(); toast("License removed");
    } }, "Remove license from this device")));
  } else {
    body.append(el("div", { class: "plan-now" },
      el("div", { class: "t", text: "Free plan" }),
      el("p", { text: `Exports are limited to ${n0(r.free_export_limit)} rows per file.${lockedTabs.length ? " Some tabs are Premium only." : ""}` })));
    body.append(el("div", { class: "section" }, el("div", { class: "label", text: "Premium includes" }), el("ul", { class: "perks" },
      el("li", { text: "Unlimited exports in every tab" }), lockedTabs.map((t) => el("li", { text: tabName[t] })), el("li", { text: "One-time payment, lifetime access" }))));

    const key = el("input", { type: "text", placeholder: "XXXX-XXXX-XXXX-XXXX", maxlength: "24", autocomplete: "off", spellcheck: "false", "aria-label": "License key" });
    const btn = el("button", { class: "ghost", type: "button" }, "Activate");
    const msg = el("div", { class: "error hidden" });
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = "Checking…"; msg.classList.add("hidden");
      const res = await License.activate(key.value);
      btn.disabled = false; btn.textContent = "Activate";
      if (!res.ok) { msg.textContent = res.message; msg.classList.remove("hidden"); return; }
      S.license = res.license; renderAll(); toast("Premium activated");
    };
    key.onkeydown = (e) => { if (e.key === "Enter") btn.click(); };
    body.append(el("div", { class: "section" }, el("div", { class: "label", text: "Have a license key?" }), el("div", { class: "keyrow" }, key, btn), msg));

    if (r.plans.length) {
      const ul = el("ul", { class: "plans" });
      for (const p of r.plans) ul.append(el("li", {}, el("span", { class: "pn" }, p.name, el("span", { class: "pd", text: plural(Number(p.devices) || 1, "device") })), el("span", { class: "pp", text: p.price || "" })));
      body.append(el("div", { class: "section" }, el("div", { class: "label", text: "Plans" }), ul));
    }
    if (r.buy_link) body.append(el("div", { class: "section" }, el("button", { class: "primary gold", onclick: () => chrome.tabs.create({ url: r.buy_link }) }, "Get Premium")));
  }

  const diagBox = el("textarea", { class: "hidden", readonly: true, "aria-label": "Diagnostics" });
  body.append(el("div", { class: "section", style: "margin-top:22px" }, el("button", { class: "link", onclick: async () => {
    diagBox.classList.remove("hidden"); diagBox.value = "Collecting…";
    try {
      const tabId = S.tabId || (await findTab());
      if (!tabId) { diagBox.value = "WhatsApp Web tab not found."; return; }
      S.tabId = tabId;
      const res = await send({ type: "LE_DIAG" });
      diagBox.value = JSON.stringify({ version: chrome.runtime.getManifest().version, ...(res && res.info ? res.info : res) }, null, 1);
      await navigator.clipboard.writeText(diagBox.value);
      toast("Diagnostics copied");
    } catch (e) { diagBox.value = "Error: " + e.message; }
  } }, "Copy diagnostics for support"), diagBox,
  el("p", { class: "hint", style: "margin-top:6px", text: `${S.data && S.data.me ? "WhatsApp " + plus(S.data.me) + ". " : ""}Version ${chrome.runtime.getManifest().version}. Your leads never leave this browser.` })));
  panel.append(body);
}

/* ============ banners ============ */
function renderBanners() {
  const box = $("#banners");
  box.innerHTML = "";
  const r = S.remote;
  const ver = chrome.runtime.getManifest().version;
  if (r.min_version && compareVersions(ver, r.min_version) < 0) {
    box.append(el("div", { class: "banner warning" }, el("span", {}, el("b", { text: "Update required. " }), r.update_message || "Please update Lead Exporter to keep everything working.")));
  } else if (r.latest_version && compareVersions(ver, r.latest_version) < 0) {
    box.append(el("div", { class: "banner update" }, el("span", {}, el("b", { text: `Version ${r.latest_version} is available. ` }), r.update_message || "Chrome installs it automatically, or update from chrome://extensions.")));
  }
  if (r.notice && S.ui.dismissed !== r.notice) {
    const x = el("button", { class: "x", "aria-label": "Dismiss", onclick: () => { S.ui.dismissed = r.notice; saveUi(); renderBanners(); } }, "×");
    box.append(el("div", { class: "banner " + (r.notice_type || "info") }, el("span", { text: r.notice }), x));
  }
}

/* ============ tabs ============ */
const RENDER = { leads: renderLeads, groups: renderGroups, audience: renderAudience, chart: renderChart, premium: renderPremium };
function showTab(tab) {
  S.ui.tab = tab; saveUi(); closeMenus();
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== "panel-" + tab));
  if (tab === "chart" && renderChart.update && !$("#panel-chart .empty")) requestAnimationFrame(renderChart.update);
}
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
function renderAll() {
  renderBanners();
  for (const k of Object.keys(RENDER)) RENDER[k]();
  showTab(S.ui.tab);
}

/* ============ WhatsApp connection ============ */
async function findTab() {
  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (!tabs.length) return null;
  return (tabs.find((t) => t.active) || tabs[0]).id;
}
async function send(msg) {
  try { return await chrome.tabs.sendMessage(S.tabId, msg); }
  catch (e) {
    await chrome.scripting.executeScript({ target: { tabId: S.tabId }, files: ["content.js"] });
    return await chrome.tabs.sendMessage(S.tabId, msg);
  }
}
function setStatus(on, text) {
  const s = $("#status");
  s.classList.toggle("on", on);
  s.querySelector("span").textContent = text;
}
async function scan() {
  S.loading = true; S.error = null;
  setStatus(false, "Reading chats");
  for (const k of ["leads", "groups", "audience", "chart"]) RENDER[k]();
  S.tabId = await findTab();
  if (!S.tabId) {
    S.loading = false; setStatus(false, "WhatsApp Web closed");
    renderAll(); return;
  }
  let res;
  try { res = await send({ type: "LE_SCAN" }); }
  catch (e) { res = { ok: false, error: "Couldn't connect to the WhatsApp tab. Refresh it and try again." }; }
  S.loading = false;
  if (!res || !res.ok) { S.error = (res && res.error) || "Something went wrong."; setStatus(false, "Error"); }
  else { S.data = res; setStatus(true, "Connected"); Install.register(res.me); }
  renderAll();
}
$("#status").addEventListener("click", scan);
$("#status").title = "Click to rescan";
$("#status").style.cursor = "pointer";

/* ============ first-run consent ============ */
function askConsent() {
  return new Promise((resolve) => {
    const box = el("div", { class: "consent" },
      el("div", { class: "inner" },
        el("h2", { text: "Before you start" }),
        el("p", { text: "Lead Exporter reads your chats inside this browser to build your exports. Your leads, contacts and messages are never uploaded." }),
        el("p", { text: "To manage licenses and support, the extension shares your own WhatsApp number, the app version and a random device ID with the seller." }),
        el("button", { class: "primary", onclick: async () => { await Store.set("consent", Date.now()); box.remove(); resolve(); } }, "Agree and continue"),
      ));
    document.body.append(box);
  });
}

/* ============ start ============ */
(async () => {
  const saved = (await Store.get("ui")) || {};
  S.ui = {
    ...DEFAULT_UI, ...saved,
    leads: { ...DEFAULT_UI.leads, ...(saved.leads || {}) },
    groups: { ...DEFAULT_UI.groups, ...(saved.groups || {}) },
    audience: { ...DEFAULT_UI.audience, ...(saved.audience || {}) },
    chart: { ...DEFAULT_UI.chart, ...(saved.chart || {}) },
  };
  if (!Array.isArray(S.ui.leads.columns) || !S.ui.leads.columns.length) S.ui.leads.columns = DEFAULT_COLS;
  S.exported = (await Store.get("exported")) || {};
  if (!(await Store.get("consent"))) await askConsent();
  showTab(S.ui.tab);
  [S.license, S.remote] = await Promise.all([License.current(), Remote.load()]);
  renderBanners(); renderPremium();
  scan();
})();
