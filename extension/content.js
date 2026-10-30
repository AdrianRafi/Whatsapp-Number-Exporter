// Lead Exporter — content script for web.whatsapp.com
// Read-only: reads WhatsApp Web's local browser database. Never sends, changes or uploads anything.
(() => {
  if (window.__leadExporterV2) return;
  window.__leadExporterV2 = true;

  const DB_NAME = "model-storage";
  const SKIP_RE = /@(broadcast|newsletter|call)$/i;
  const PN_RE = /^\d{6,}(:\d+)?@(c\.us|s\.whatsapp\.net)$/i;
  const LID_RE = /^\d{6,}(:\d+)?@lid$/i;
  const GROUP_RE = /@g\.us$/i;
  const JID_IN_TEXT = /[\d-]{6,}(?::\d+)?@(c\.us|s\.whatsapp\.net|lid|g\.us)/i;

  /* ---------- IndexedDB helpers ---------- */
  function openDb(name, version) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name, version);
      req.onupgradeneeded = (e) => { e.target.transaction.abort(); reject(new Error("WhatsApp database not found.")); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Could not open the WhatsApp database."));
      req.onblocked = () => reject(new Error("Database is busy. Refresh the WhatsApp tab and try again."));
    });
  }

  async function getDb() {
    if (!indexedDB.databases) throw new Error("This browser is not supported. Please use the latest Chrome.");
    const list = await indexedDB.databases();
    const info = list.find((d) => d.name === DB_NAME);
    if (!info) throw new Error("No WhatsApp data found yet. Log in to WhatsApp Web, let your chats finish loading, then scan again.");
    return openDb(info.name, info.version);
  }

  function eachRecord(db, storeName, fn) {
    return new Promise((resolve, reject) => {
      if (!db.objectStoreNames.contains(storeName)) return resolve(false);
      let req;
      try { req = db.transaction(storeName, "readonly").objectStore(storeName).openCursor(); }
      catch (e) { return resolve(false); }
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return resolve(true);
        try { fn(cur.value, cur.primaryKey); } catch (_) {}
        cur.continue();
      };
      req.onerror = () => reject(req.error);
    });
  }

  /* ---------- id helpers ---------- */
  function jid(x) {
    if (!x) return null;
    if (typeof x === "string") return x;
    if (typeof x === "object") {
      if (typeof x._serialized === "string") return x._serialized;
      if (x.user && x.server) return `${x.user}@${x.server}`;
    }
    return null;
  }
  const normJid = (j) => (j ? String(j).replace(/:\d+@/, "@").replace("@s.whatsapp.net", "@c.us") : null);
  const digits = (j) => String(j).split("@")[0].split(":")[0].replace(/\D/g, "");
  const isPerson = (j) => PN_RE.test(j) || LID_RE.test(j);

  function messageRemote(v, key) {
    let id = v && v.id !== undefined ? v.id : key;
    if (id && typeof id === "object") {
      if (id.remote) return { remote: normJid(jid(id.remote)), fromMe: !!id.fromMe };
      if (typeof id._serialized === "string") id = id._serialized;
    }
    if (typeof id === "string") {
      const p = id.split("_");
      if (p.length >= 3 && (p[0] === "true" || p[0] === "false")) return { remote: normJid(p[1]), fromMe: p[0] === "true" };
    }
    if (v) {
      const fromMe = !!(v.id && v.id.fromMe);
      const other = jid(fromMe ? v.to : v.from);
      if (other) return { remote: normJid(other), fromMe };
    }
    return null;
  }

  function timeMs(v) {
    const n = Number(v && (v.t ?? v.timestamp ?? v.messageTimestamp));
    if (!isFinite(n) || n <= 0) return null;
    return n > 1e12 ? n : n * 1000;
  }

  const str = (x) => (typeof x === "string" && x.trim() ? x.trim() : "");
  const savedName = (v) => str(v.name) || str(v.shortName);
  const publicName = (v) => str(v.pushname) || str(v.notifyName) || str(v.verifiedName);
  const isSaved = (v) => v.isAddressBookContact === true || v.isAddressBookContact === 1 || !!str(v.name);

  function collectLidPairs(v, key, lidMap) {
    const strs = [];
    const push = (s) => { const j = typeof s === "string" ? s : jid(s); if (j) strs.push(normJid(j)); };
    push(key);
    if (v && typeof v === "object") for (const k of Object.keys(v)) push(v[k]);
    const lid = strs.find((s) => LID_RE.test(s));
    const pn = strs.find((s) => PN_RE.test(s));
    if (lid && pn) lidMap.set(lid, pn);
  }

  function participantsOf(v) {
    const out = [];
    const take = (arr) => {
      for (const el of arr) {
        const raw = typeof el === "string" ? el : jid(el && (el.id ?? el.jid ?? el.participant ?? el));
        const j = normJid(raw);
        if (j && isPerson(j)) out.push({ jid: j, admin: !!(el && typeof el === "object" && (el.isAdmin || el.isSuperAdmin || el.admin)) });
      }
    };
    if (Array.isArray(v.participants)) take(v.participants);
    if (!out.length) for (const k of Object.keys(v)) if (Array.isArray(v[k])) { take(v[k]); if (out.length) break; }
    return out;
  }

  // The logged-in WhatsApp account's own number (WhatsApp Web keeps it in localStorage)
  function myNumber() {
    for (const k of ["last-wid-md", "last-wid"]) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const m = raw.replace(/"/g, "").match(/^(\d{6,})(?::\d+)?@(c\.us|s\.whatsapp\.net)/);
        if (m) return m[1];
      } catch (_) {}
    }
    return "";
  }

  /* ---------- scan ---------- */
  async function scan() {
    const db = await getDb();
    try {
      const stores = Array.from(db.objectStoreNames);
      const lidMap = new Map();
      const contacts = new Map();
      const chatInfo = new Map();
      const labelNames = new Map();
      const labelAssoc = new Map();
      const groups = new Map();

      const addLabel = (chat, id) => {
        if (!chat || id === undefined || id === null || id === "") return;
        if (!labelAssoc.has(chat)) labelAssoc.set(chat, new Set());
        labelAssoc.get(chat).add(String(id));
      };
      const group = (id) => {
        if (!groups.has(id)) groups.set(id, { id, name: "", members: new Map() });
        return groups.get(id);
      };

      await eachRecord(db, "contact", (v, k) => {
        const id = normJid(jid(v.id) || k);
        if (id) contacts.set(id, { saved: isSaved(v), savedName: savedName(v), publicName: publicName(v) });
        collectLidPairs(v, k, lidMap);
      });

      for (const s of stores) {
        if (s !== "contact" && /lid|pn|mapping/i.test(s)) await eachRecord(db, s, (v, k) => collectLidPairs(v, k, lidMap));
      }

      await eachRecord(db, "chat", (v, k) => {
        const id = normJid(jid(v.id) || k);
        if (!id) return;
        chatInfo.set(id, { t: timeMs(v), name: str(v.name) || str(v.formattedTitle) });
        if (Array.isArray(v.labels)) v.labels.forEach((l) => addLabel(id, typeof l === "object" ? l && l.id : l));
        if (GROUP_RE.test(id)) group(id).name = str(v.name) || str(v.formattedTitle) || group(id).name;
        collectLidPairs(v, k, lidMap);
      });

      // Labels (WhatsApp Business)
      for (const s of stores) {
        if (!/label/i.test(s)) continue;
        const assocStore = /assoc|chat|map/i.test(s);
        await eachRecord(db, s, (v, k) => {
          if (!v || typeof v !== "object") return;
          if (!assocStore && str(v.name)) { labelNames.set(String(v.id ?? k), str(v.name)); return; }
          let chat = null, labelId = null;
          for (const [key, val] of Object.entries(v)) {
            const sv = typeof val === "string" ? val : jid(val);
            if (!chat && sv && JID_IN_TEXT.test(sv) && /^[\d-]+(:\d+)?@/.test(sv)) { chat = normJid(sv); continue; }
            if (labelId === null && /label/i.test(key) && (typeof val === "string" || typeof val === "number")) labelId = String(val);
          }
          if (!chat && typeof k === "string") { const m = k.match(JID_IN_TEXT); if (m) chat = normJid(m[0]); }
          if (chat && labelId !== null) addLabel(chat, labelId);
        });
      }

      // Group members
      for (const s of stores) {
        if (!/group|participant/i.test(s)) continue;
        await eachRecord(db, s, (v, k) => {
          if (!v || typeof v !== "object") return;
          let gid = normJid(jid(v.id) || (typeof k === "string" ? k : null));
          if (!gid || !GROUP_RE.test(gid)) {
            const found = Object.values(v).map((x) => normJid(typeof x === "string" ? x : jid(x))).find((x) => x && GROUP_RE.test(x));
            if (!found) return;
            gid = found;
          }
          const g = group(gid);
          if (!g.name) g.name = str(v.subject) || str(v.name);
          for (const p of participantsOf(v)) {
            const prev = g.members.get(p.jid);
            g.members.set(p.jid, { jid: p.jid, admin: p.admin || (prev && prev.admin) || false });
          }
        });
      }

      // Messages
      const agg = new Map();
      let msgCount = 0;
      const hasMsg = await eachRecord(db, "message", (v, k) => {
        const r = messageRemote(v, k);
        const t = timeMs(v);
        if (!r || !r.remote || !t || SKIP_RE.test(r.remote) || GROUP_RE.test(r.remote)) return;
        msgCount++;
        let a = agg.get(r.remote);
        if (!a) { a = { first: t, last: t, lastFromMe: r.fromMe, count: 0, incoming: 0 }; agg.set(r.remote, a); }
        if (t < a.first) a.first = t;
        if (t >= a.last) { a.last = t; a.lastFromMe = r.fromMe; }
        a.count++;
        if (!r.fromMe) a.incoming++;
      });
      if (!hasMsg || msgCount === 0) throw new Error("Couldn't read message data. Copy the diagnostics from the Premium tab and send them to support.");

      const resolve = (j) => (LID_RE.test(j) ? lidMap.get(j) || null : j);
      const personName = (...ids) => {
        for (const id of ids) { const c = id && contacts.get(id); if (c && c.savedName) return c.savedName; }
        for (const id of ids) { const c = id && contacts.get(id); if (c && c.publicName) return c.publicName; }
        for (const id of ids) { const c = id && chatInfo.get(id); if (c && c.name && !/^\+?[\d\s()-]+$/.test(c.name)) return c.name; }
        return "";
      };
      const personSaved = (...ids) => ids.some((id) => id && contacts.get(id) && contacts.get(id).saved);

      // Leads (1:1 chats)
      const people = new Map();
      for (const [remote, a] of agg) {
        if (!isPerson(remote)) continue;
        const pn = resolve(remote);
        const lid = LID_RE.test(remote) ? remote : null;
        const key = pn || remote;
        let p = people.get(key);
        if (!p) {
          p = { number: pn ? digits(pn) : "", lid: lid ? digits(lid) : "", name: "", saved: false, labels: new Set(),
                first: a.first, last: 0, lastFromMe: false, count: 0, incoming: 0, ids: new Set() };
          people.set(key, p);
        }
        p.ids.add(remote); if (pn) p.ids.add(pn);
        if (lid && !p.lid) p.lid = digits(lid);
        p.first = Math.min(p.first, a.first);
        if (a.last >= p.last) { p.last = a.last; p.lastFromMe = a.lastFromMe; }
        p.count += a.count;
        p.incoming += a.incoming;
      }
      const pnToLid = new Map();
      for (const [lidJ, pnJ] of lidMap) pnToLid.set(pnJ, lidJ);
      const leads = [];
      for (const p of people.values()) {
        const ids = Array.from(p.ids);
        for (const id of p.ids) if (pnToLid.has(id)) ids.push(pnToLid.get(id));
        p.name = personName(...ids);
        p.saved = personSaved(...ids);
        ids.forEach((id) => (labelAssoc.get(id) || []).forEach((l) => p.labels.add(l)));
        leads.push({ number: p.number, lid: p.lid, name: p.name, saved: p.saved, labels: Array.from(p.labels),
          first: p.first, last: p.last, lastFromMe: p.lastFromMe, count: p.count, incoming: p.incoming });
      }
      leads.sort((x, y) => x.first - y.first);

      // Groups
      const groupList = [];
      for (const g of groups.values()) {
        const members = [];
        for (const m of g.members.values()) {
          const pn = resolve(m.jid);
          members.push({ number: pn ? digits(pn) : "", lid: LID_RE.test(m.jid) ? digits(m.jid) : "", name: personName(m.jid, pn), admin: m.admin });
        }
        if (!members.length && !g.name) continue;
        groupList.push({ id: g.id, name: g.name || "Unnamed group", members });
      }
      groupList.sort((a, b) => a.name.localeCompare(b.name));

      const usedLabels = new Set();
      leads.forEach((l) => l.labels.forEach((x) => usedLabels.add(x)));
      const labels = Array.from(new Set([...labelNames.keys(), ...usedLabels]))
        .map((id) => ({ id, name: labelNames.get(id) || `Label ${id}` }))
        .sort((a, b) => a.name.localeCompare(b.name));

      return { leads, groups: groupList, labels, me: myNumber(), oldest: leads.length ? leads[0].first : null, totalMessages: msgCount };
    } finally {
      db.close();
    }
  }

  // Structure only (store and field names). Never message content or numbers.
  async function diagnose() {
    const out = { url: location.host, ua: navigator.userAgent.slice(0, 120) };
    try {
      const list = await indexedDB.databases();
      out.databases = list.map((d) => `${d.name} (v${d.version})`);
      const db = await getDb();
      try {
        out.stores = {};
        for (const s of Array.from(db.objectStoreNames)) {
          const info = { count: 0, fields: [], idType: "" };
          await new Promise((res) => {
            try {
              const st = db.transaction(s, "readonly").objectStore(s);
              const c = st.count();
              c.onsuccess = () => { info.count = c.result; };
              const cur = st.openCursor();
              cur.onsuccess = () => {
                const r = cur.result;
                if (r) {
                  const v = r.value;
                  info.fields = v && typeof v === "object" ? Object.keys(v).slice(0, 40) : [typeof v];
                  const id = v && v.id !== undefined ? jid(v.id) || v.id : r.primaryKey;
                  info.idType = typeof id + (typeof id === "string" ? " • " + id.replace(/\d/g, "9").replace(/_[A-Z0-9]{8,}/g, "_XXX").slice(0, 60) : "");
                }
                res();
              };
              cur.onerror = () => res();
            } catch (e) { info.error = e.message; res(); }
          });
          out.stores[s] = info;
        }
      } finally { db.close(); }
    } catch (e) { out.error = e.message; }
    return out;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (msg && msg.type === "LE_PING") { send({ ok: true }); return; }
    if (msg && msg.type === "LE_SCAN") {
      scan().then((r) => send({ ok: true, ...r })).catch((e) => send({ ok: false, error: e.message }));
      return true;
    }
    if (msg && msg.type === "LE_DIAG") {
      diagnose().then((r) => send({ ok: true, info: r })).catch((e) => send({ ok: false, error: e.message }));
      return true;
    }
  });
})();
