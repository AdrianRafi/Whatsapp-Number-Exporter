// Storage, license and live settings
const Store = {
  get: (k) => chrome.storage.local.get(k).then((r) => r[k]),
  set: (k, v) => chrome.storage.local.set({ [k]: v }),
  del: (k) => chrome.storage.local.remove(k),
};

const Api = {
  base: () => new URL(CONFIG.SUPABASE_URL).origin,
  async rpc(fn, body = {}, timeoutMs = 8000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${Api.base()}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`server ${res.status}`);
      return res.json();
    } finally { clearTimeout(timer); }
  },
};

const License = (() => {
  const RECHECK_MS = 24 * 60 * 60 * 1000;
  const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

  async function deviceId() {
    let id = await Store.get("deviceId");
    if (!id) { id = crypto.randomUUID(); await Store.set("deviceId", id); }
    return id;
  }
  const deviceLabel = () => `Chrome ${(navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ""}`.trim();

  const MESSAGES = {
    not_found: "This license key wasn't found. Check it and try again.",
    blocked: "This license has been disabled. Please contact the seller.",
    device_limit: "This license is already active on another device. Remove it there first, or ask the seller to reset it.",
    bad_request: "That doesn't look like a valid license key.",
  };

  async function activate(key) {
    key = String(key || "").trim().toUpperCase();
    if (key.length < 10) return { ok: false, message: MESSAGES.bad_request };
    let r;
    try { r = await Api.rpc("activate_license", { p_key: key, p_device: await deviceId(), p_label: deviceLabel() }); }
    catch (e) { return { ok: false, message: "Couldn't reach the server. Check your internet and try again." }; }
    if (!r || !r.ok) return { ok: false, message: MESSAGES[r && r.code] || "Activation failed." };
    const lic = { key, plan: r.plan || "", customer: r.customer || "", verifiedAt: Date.now() };
    await Store.set("license", lic);
    return { ok: true, license: lic };
  }

  async function current() {
    const lic = await Store.get("license");
    if (!lic) return null;
    if (Date.now() - lic.verifiedAt < RECHECK_MS) return lic;
    try {
      const r = await Api.rpc("activate_license", { p_key: lic.key, p_device: await deviceId(), p_label: deviceLabel() });
      if (r && r.ok) { Object.assign(lic, { plan: r.plan || lic.plan, customer: r.customer || lic.customer, verifiedAt: Date.now() }); await Store.set("license", lic); return lic; }
      await Store.del("license");
      return null;
    } catch (e) {
      return Date.now() - lic.verifiedAt < OFFLINE_GRACE_MS ? lic : null;
    }
  }

  async function deactivate() {
    const lic = await Store.get("license");
    if (lic) { try { await Api.rpc("deactivate_license", { p_key: lic.key, p_device: await deviceId() }); } catch (e) {} }
    await Store.del("license");
  }

  return { activate, current, deactivate, deviceId, deviceLabel };
})();

const Remote = (() => {
  const defaults = () => ({
    free_export_limit: CONFIG.FREE_EXPORT_LIMIT,
    buy_link: CONFIG.BUY_LINK,
    notice: "", notice_type: "info",
    latest_version: "", min_version: "", update_message: "",
    premium_only: { groups: false, audience: false, chart: false },
    plans: [],
  });
  const merge = (d) => {
    const out = defaults();
    if (d && typeof d === "object") {
      for (const k of Object.keys(out)) if (d[k] !== undefined && d[k] !== null && d[k] !== "") out[k] = d[k];
      out.premium_only = { ...defaults().premium_only, ...(d.premium_only || {}) };
      out.free_export_limit = Math.max(0, parseInt(out.free_export_limit, 10) || 0);
      if (!Array.isArray(out.plans)) out.plans = [];
    }
    return out;
  };
  async function load() {
    try {
      const data = await Api.rpc("get_app_settings", {}, 4000);
      await Store.set("remote_settings", data);
      return merge(data);
    } catch (e) {
      return merge(await Store.get("remote_settings"));
    }
  }
  return { load };
})();

// Tells the seller which WhatsApp number uses the extension (only after the user agreed on first run)
const Install = {
  async register(me) {
    if (!(await Store.get("consent"))) return;
    const version = chrome.runtime.getManifest().version;
    const sig = `${me || ""}|${version}`;
    const last = (await Store.get("lastRegister")) || {};
    if (last.sig === sig && Date.now() - last.at < 12 * 60 * 60 * 1000) return;
    try {
      await Api.rpc("register_install", { p_device: await License.deviceId(), p_number: me || "", p_version: version, p_label: License.deviceLabel() }, 6000);
      await Store.set("lastRegister", { sig, at: Date.now() });
    } catch (e) {}
  },
};

function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function buildCsv(rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}
