import { ProviderError, sendSms, sendOmniCalls } from "./providers.js";

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".csv": "text/csv",
  ".txt": "text/plain",
};

function send(res, code, body, type = "application/json") {
  return new Response(body, { status: code, headers: { "Content-Type": type } });
}

function sha(s) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s)))
    .then(buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join(""));
}

function tok() {
  const arr = new Uint8Array(24);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, "0")).join("");
}

// In-memory users store (persisted via KV in production, but using memory for demo)
// For Cloudflare Workers, use KV namespace. Here we'll use a simple in-memory fallback.
const USERS_KEY = "tnsdma_users";
let usersCache = null;

async function loadUsers(env) {
  if (usersCache) return usersCache;
  if (env.USERS_KV) {
    const data = await env.USERS_KV.get(USERS_KEY);
    if (data) return usersCache = JSON.parse(data);
  }
  // First-run defaults
  const vars = loadVars(env);
  const adminEmail = (vars.ADMIN_EMAIL || "demo@tnsdma.local").trim();
  const adminPassword = vars.ADMIN_PASSWORD || "demo-admin";
  const hash = await sha(adminPassword);
  const seed = {
    users: [{ id: "admin1", role: "admin", name: "Collector Admin", email: adminEmail, pass: hash, phone: "", created: Date.now() }],
    tokens: {}
  };
  usersCache = seed;
  if (env.USERS_KV) await env.USERS_KV.put(USERS_KEY, JSON.stringify(seed));
  return seed;
}

async function saveUsers(env, db) {
  usersCache = db;
  if (env.USERS_KV) await env.USERS_KV.put(USERS_KEY, JSON.stringify(db));
}

function loadVars(env) {
  const kv = { ...env };
  return kv;
}

function userByToken(db, t) {
  const id = db.tokens[t];
  return db.users.find(u => u.id === id);
}

function normalizeSmsNumbers(values) {
  if (!Array.isArray(values) || values.length === 0) throw new ProviderError("at least one recipient number is required", 400);
  const numbers = values.map(value => {
    const digits = String(value).replace(/\D/g, "");
    const national = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
    if (!/^[6-9]\d{9}$/.test(national)) throw new ProviderError("all SMS recipients must be valid Indian mobile numbers", 400);
    return national;
  });
  return [...new Set(numbers)];
}

function normalizeCallNumber(value) {
  const input = String(value || "").trim();
  const digits = input.replace(/\D/g, "");
  let e164;
  if (input.startsWith("+")) e164 = "+" + digits;
  else if (/^[6-9]\d{9}$/.test(digits)) e164 = "+91" + digits;
  else e164 = "+" + digits;
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) throw new ProviderError("call recipients must be valid international phone numbers", 400);
  return e164;
}

async function handleApiHealth(env) {
  const vars = loadVars(env);
  return send(null, 200, JSON.stringify({
    ok: true,
    providers: {
      fast2sms: Boolean(vars.FLASH2SMS_API_KEY),
      omnidimension: Boolean(vars.OMNIDIMENSION_API_KEY)
    }
  }));
}

async function handleApiSmsSend(request, env) {
  const vars = loadVars(env);
  const { numbers, message, sender } = await request.json();
  const result = await sendSms({
    apiKey: vars.FLASH2SMS_API_KEY,
    numbers,
    message,
    fetchImpl: fetch
  });
  return send(null, result.ok ? 200 : 502, JSON.stringify(result));
}

async function handleApiOmniCall(request, env) {
  const vars = loadVars(env);
  const { numbers, message, agentId } = await request.json();
  const result = await sendOmniCalls({
    apiKey: vars.OMNIDIMENSION_API_KEY,
    agentId: agentId || "288218",
    numbers,
    message,
    fetchImpl: fetch
  });
  return send(null, result.ok ? 200 : 502, JSON.stringify(result));
}

async function handleApiDispatch(request, env) {
  const vars = loadVars(env);
  const body = await request.json();
  const channels = Array.isArray(body.channels) ? body.channels : ["sms"];
  const allPhones = Array.isArray(body.contactPhones) ? body.contactPhones : [];
  const smsPhones = Array.isArray(body.smsNumbers) ? body.smsNumbers : allPhones;
  const callPhones = Array.isArray(body.callNumbers) ? body.callNumbers : allPhones;
  const out = {};
  if (channels.includes("sms") && smsPhones.length) {
    out.sms = await sendSms({ apiKey: vars.FLASH2SMS_API_KEY, numbers: smsPhones, message: body.message, fetchImpl: fetch });
  }
  if (channels.includes("call") && callPhones.length) {
    out.call = await sendOmniCalls({ apiKey: vars.OMNIDIMENSION_API_KEY, agentId: body.agentId || "288218", numbers: callPhones, message: body.message, fetchImpl: fetch });
  }
  return send(null, 200, JSON.stringify(out));
}

async function handleApiContacts(request, env, method) {
  // Simple in-memory/contact registry - in production use KV or D1
  if (method === "GET") {
    return send(null, 200, JSON.stringify({ contacts: [] }));
  }
  if (method === "POST") {
    const contact = await request.json();
    return send(null, 201, JSON.stringify({ ok: true, contact }));
  }
  return send(null, 405, JSON.stringify({ ok: false, error: "Method not allowed" }));
}

async function handleApiUsers(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const db = await loadUsers(env);
  const user = token ? userByToken(db, token) : null;
  if (!user) return send(null, 401, JSON.stringify({ ok: false, error: "unauthorized" }));
  return send(null, 200, JSON.stringify({ ok: true, user }));
}

async function handleApiAdminSession(request, env) {
  const { email, password } = await request.json();
  const db = await loadUsers(env);
  const hash = await sha(password);
  const user = db.users.find(u => u.email === email && u.pass === hash);
  if (!user) return send(null, 401, JSON.stringify({ ok: false, error: "invalid credentials" }));
  const t = tok();
  db.tokens[t] = user.id;
  await saveUsers(env, db);
  return send(null, 200, JSON.stringify({ ok: true, token: t, user: { id: user.id, name: user.name, email: user.email, role: user.role } }));
}

async function handleApiLocationSharing(request, env) {
  const { token, enabled } = await request.json();
  const db = await loadUsers(env);
  const user = token ? userByToken(db, token) : null;
  if (!user) return send(null, 401, JSON.stringify({ ok: false, error: "unauthorized" }));
  user.locationEnabled = enabled;
  await saveUsers(env, db);
  return send(null, 200, JSON.stringify({ ok: true }));
}

async function handleApiLocation(request, env) {
  const { token, lat, lng } = await request.json();
  const db = await loadUsers(env);
  const user = token ? userByToken(db, token) : null;
  if (!user || !user.locationEnabled) return send(null, 401, JSON.stringify({ ok: false, error: "unauthorized" }));
  user.lat = lat;
  user.lng = lng;
  user.locUpdated = Date.now();
  await saveUsers(env, db);
  return send(null, 200, JSON.stringify({ ok: true }));
}

// WhatsApp/Gmail web automation stubs (require browser context - not available in Workers)
async function handleApiWaStatus() { return send(null, 200, JSON.stringify({ logged: false })); }
async function handleApiWaSend() { return send(null, 501, JSON.stringify({ ok: false, error: "WhatsApp Web automation not available in Worker" })); }
async function handleApiGmailStatus() { return send(null, 200, JSON.stringify({ logged: false })); }
async function handleApiGmailSend() { return send(null, 501, JSON.stringify({ ok: false, error: "Gmail automation not available in Worker" })); }

async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    if (path === "/api/health" && request.method === "GET") return handleApiHealth(env);
    if (path === "/api/sms-send" && request.method === "POST") return handleApiSmsSend(request, env);
    if (path === "/api/omni-call" && request.method === "POST") return handleApiOmniCall(request, env);
    if (path === "/api/dispatch" && request.method === "POST") return handleApiDispatch(request, env);
    if (path === "/api/contacts" && (request.method === "GET" || request.method === "POST")) return handleApiContacts(request, env, request.method);
    if (path === "/api/users" && request.method === "GET") return handleApiUsers(request, env);
    if (path === "/api/admin-session" && request.method === "POST") return handleApiAdminSession(request, env);
    if (path === "/api/location-sharing" && request.method === "POST") return handleApiLocationSharing(request, env);
    if (path === "/api/location" && request.method === "POST") return handleApiLocation(request, env);
    if (path === "/api/wa-status" && request.method === "GET") return handleApiWaStatus();
    if (path === "/api/wa-send" && request.method === "POST") return handleApiWaSend();
    if (path === "/api/gmail-status" && request.method === "GET") return handleApiGmailStatus();
    if (path === "/api/gmail-send" && request.method === "POST") return handleApiGmailSend();
  } catch (e) {
    if (e instanceof ProviderError) return send(null, e.status, JSON.stringify({ ok: false, error: e.message }));
    console.error("API error:", e);
    return send(null, 500, JSON.stringify({ ok: false, error: "internal server error" }));
  }
  return send(null, 404, JSON.stringify({ ok: false, error: "not found" }));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    // API routes first
    if (path.startsWith("/api/")) {
      return handleApiRequest(request, env);
    }

    // Static assets via ASSETS binding
    try {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404) return asset;
    } catch {}

    // SPA fallback: serve index.html for non-API routes
    const indexReq = new Request(new URL("/index.html", request.url), request);
    return env.ASSETS.fetch(indexReq);
  }
};