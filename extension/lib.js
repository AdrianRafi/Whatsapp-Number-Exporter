// Storage, license and live settings
const Store = {
  get: (k) => chrome.storage.local.get(k).then((r) => r[k]),
  set: (k, v) => chrome.storage.local.set({ [k]: v }),
  del: (k) => chrome.storage.local.remove(k),
};

// kind: "not_configured" | "timeout" | "network" | "http" (with status) | "bad_response"
class ApiError extends Error {
  constructor(kind, status) {
    super(status ? `${kind} ${status}` : kind);
    this.kind = kind;
    this.status = status || 0;
  }
}

const Api = {
  // A zip shipped with the placeholder config.js can never reach the server
  configured() {
    const url = String(CONFIG.SUPABASE_URL || ""), key = String(CONFIG.SUPABASE_ANON_KEY || "");
    if (!url || !key || /YOUR-PROJECT-ID|YOUR-PUBLISHABLE-KEY/i.test(url + key)) return false;
    try { new URL(url); return true; } catch (e) { return false; }
  },
  base: () => new URL(CONFIG.SUPABASE_URL).origin,
  async rpc(fn, body = {}, timeoutMs = 8000) {
    if (!Api.configured()) throw new ApiError("not_configured");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let res;
      try {
        res = await fetch(`${Api.base()}/rest/v1/rpc/${fn}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
      } catch (e) {
        throw new ApiError(ctrl.signal.aborted ? "timeout" : "network");
      }
      if (!res.ok) throw new ApiError("http", res.status);
      try { return await res.json(); }
      catch (e) { throw new ApiError(ctrl.signal.aborted ? "timeout" : "bad_response"); }
    } finally { clearTimeout(timer); }
  },
};

const License = (() => {
  const RECHECK_MS = 24 * 60 * 60 * 1000;
  const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
  const ACTIVATE_TIMEOUT_MS = 20000; // slow mobile connections need more than 8s
  const RECHECK_TIMEOUT_MS = 15000;
  const RETRY_DELAY_MS = 1500;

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

  // Each message ends with a short code the customer can send to support
  function errorMessage(e) {
    const kind = e && e.kind;
    let text;
    if (kind === "not_configured") {
      text = "This copy of the extension isn't set up correctly. Please ask the seller for the latest version.";
    } else if (kind === "timeout") {
      text = "The license server took too long to answer. Your internet may be slow. Please try again.";
    } else if (kind === "network") {
      text = "Couldn't connect to the license server. Check your internet. If it still fails, turn off any VPN or antivirus web protection, or try another network such as a mobile hotspot.";
    } else if (kind === "http" && [401, 403, 404].includes(e.status)) {
      text = "The license server rejected this copy of the extension. Please ask the seller for the latest version.";
    } else if (kind === "http" && e.status >= 500) {
      text = "The license server is having a problem right now. Please try again in a few minutes.";
    } else if (kind === "http" || kind === "bad_response") {
      text = "The license server sent an unexpected reply. Please try again.";
    } else {
      text = "Something went wrong while activating. Please try again or contact the seller.";
    }
    const code = kind === "http" ? `HTTP ${e.status}` : kind || (e && e.message) || "unknown";
    return `${text} (Error: ${code})`;
  }

  // Quick failures (dropped connection, server hiccup) get one retry; a timeout already waited long enough
  const retryable = (e) => e && (e.kind === "network" || (e.kind === "http" && e.status >= 500));

  async function callActivate(key) {
    const args = { p_key: key, p_device: await deviceId(), p_label: deviceLabel() };
    try {
      return await Api.rpc("activate_license", args, ACTIVATE_TIMEOUT_MS);
    } catch (e) {
      if (!retryable(e)) throw e;
      await new Promise((res) => setTimeout(res, RETRY_DELAY_MS));
      return Api.rpc("activate_license", args, ACTIVATE_TIMEOUT_MS);
    }
  }

  async function activate(key) {
    key = String(key || "").trim().toUpperCase();
    if (key.length < 10) return { ok: false, message: MESSAGES.bad_request };
    let r;
    try { r = await callActivate(key); }
    catch (e) { return { ok: false, message: errorMessage(e) }; }
    if (!r || !r.ok) return { ok: false, message: MESSAGES[r && r.code] || `Activation failed. (Error: ${(r && r.code) || "empty reply"})` };
    const lic = { key, plan: r.plan || "", customer: r.customer || "", verifiedAt: Date.now() };
    await Store.set("license", lic);
    return { ok: true, license: lic };
  }

  async function current() {
    const lic = await Store.get("license");
    if (!lic) return null;
    if (Date.now() - lic.verifiedAt < RECHECK_MS) return lic;
    try {
      const r = await Api.rpc("activate_license", { p_key: lic.key, p_device: await deviceId(), p_label: deviceLabel() }, RECHECK_TIMEOUT_MS);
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
