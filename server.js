// Serves the dashboard and provider APIs. Local secrets come from .dev.vars;
// Render secrets come from environment variables.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ProviderError, sendSms, sendOmniCalls } = require("./providers");
const PORT = Number(process.env.PORT) || 8787;
const ROOT = __dirname;
const PUBLIC_ASSETS = new Set(["index.html", "app.js", "styles.css", "login.html", "user.html", "tn-logo.png", "tn-logo.webp"]);

// ---- Auth + live-location store (users.json). First-run credentials come from .dev.vars.
const USERS_FILE = path.join(ROOT, "users.json");
function loadUsers() {
  try { return JSON.parse(fs.readFileSync(USERS_FILE, "utf8")); }
  catch (e) {
    if (e.code !== "ENOENT") throw e;
    const config = loadVars();
    const adminEmail = (config.ADMIN_EMAIL || "").trim();
    const adminPassword = config.ADMIN_PASSWORD || "";
    if (!adminEmail || !adminPassword) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .dev.vars before first run.");
    const seed = { users: [{ id: "admin1", role: "admin", name: "Collector Admin", email: adminEmail, pass: sha(adminPassword), phone: "", created: Date.now() }], tokens: {} };
    fs.writeFileSync(USERS_FILE, JSON.stringify(seed, null, 1));
    return seed;
  }
}
function saveUsers(db) { fs.writeFileSync(USERS_FILE, JSON.stringify(db, null, 1)); }
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const tok = () => crypto.randomBytes(24).toString("hex");
function userByToken(db, t) { const id = db.tokens[t]; return db.users.find((u) => u.id === id); }

function loadVars() {
  const kv = { ...process.env };
  let contents;
  try {
    contents = fs.readFileSync(path.join(ROOT, ".dev.vars"), "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return kv;
  }
  contents.split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
    if (match && !Object.prototype.hasOwnProperty.call(process.env, match[1].trim())) {
      kv[match[1].trim()] = match[2].trim();
    }
  });
  return kv;
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".csv": "text/csv", ".txt": "text/plain" };

function send(res, code, body, type) {
  res.writeHead(code, { "Content-Type": type || "application/json" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const VARS = loadVars();

  if (req.method === "GET" && url.pathname === "/api/health") {
    return send(res, 200, JSON.stringify({
      ok: true,
      providers: {
        fast2sms: Boolean(VARS.FLASH2SMS_API_KEY),
        omnidimension: Boolean(VARS.OMNIDIMENSION_API_KEY)
      }
    }));
  }

  if ((req.method === "POST" && url.pathname.startsWith("/api/")) || (req.method === "GET" && url.pathname === "/api/users")) {
    let raw = "";
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (!tooLarge) {
        raw += chunk;
        if (raw.length > 1024 * 1024) {
          tooLarge = true;
          raw = "";
        }
      }
    });
    req.on("end", async () => {
      try {
        if (tooLarge) return send(res, 413, JSON.stringify({ ok: false, error: "request body too large" }));
        let body = {};
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          return send(res, 400, JSON.stringify({ ok: false, error: "request body must be valid JSON" }));
        }
        if (url.pathname === "/api/omni-call") {
          const result = await sendOmniCalls({
            apiKey: VARS.OMNIDIMENSION_API_KEY,
            agentId: body.agentId || "288218",
            numbers: body.numbers,
            message: body.message
          });
          return send(res, result.ok ? 200 : 502, JSON.stringify(result));
        }
        if (url.pathname === "/api/sms-send") {
          const result = await sendSms({
            apiKey: VARS.FLASH2SMS_API_KEY,
            numbers: body.numbers,
            message: body.message
          });
          return send(res, result.ok ? 200 : 502, JSON.stringify(result));
        }
        if (url.pathname === "/api/dispatch") {
          const channels = Array.isArray(body.channels) ? body.channels : ["sms"];
          const allPhones = Array.isArray(body.contactPhones) ? body.contactPhones : [];
          const smsPhones = Array.isArray(body.smsNumbers) ? body.smsNumbers : allPhones;
          const callPhones = Array.isArray(body.callNumbers) ? body.callNumbers : allPhones;
          const out = {};
          if (channels.includes("sms")) {
            out.sms = await sendSms({
              apiKey: VARS.FLASH2SMS_API_KEY,
              numbers: smsPhones,
              message: body.message
            });
          }
          if (channels.includes("call")) {
            out.call = await sendOmniCalls({
              apiKey: VARS.OMNIDIMENSION_API_KEY,
              agentId: body.agentId || "288218",
              numbers: callPhones,
              message: body.message
            });
          }
          if (channels.includes("whatsapp") || channels.includes("mail")) {
            if (process.env.RENDER === "true") {
              out.localAutomation = { ok: false, error: "WhatsApp and Gmail automation requires the local Chrome session." };
            } else {
              const auto = require("./auto.js");
              if (channels.includes("whatsapp")) out.wa = await auto.waSend(phones, body.message || "");
              if (channels.includes("mail")) out.mail = await auto.gmailSend(body.emails || [], body.subject || "TNSDMA Alert", body.message || "");
            }
          }
          const ok = Object.values(out).every((result) => !result || result.ok !== false);
          return send(res, ok ? 200 : 502, JSON.stringify({ ok, out }));
        }
        // --- Web-automation sends (WhatsApp and Gmail). SMS & Call blocks above untouched.
        if (url.pathname === "/api/wa-status") {
          const auto = require("./auto.js");
          return send(res, 200, JSON.stringify(await auto.waStatus()));
        }
        if (url.pathname === "/api/wa-send") {
          const auto = require("./auto.js");
          return send(res, 200, JSON.stringify(await auto.waSend(body.numbers || [], body.message || "")));
        }
        if (url.pathname === "/api/gmail-status") {
          const auto = require("./auto.js");
          return send(res, 200, JSON.stringify(await auto.gmailStatus()));
        }
        if (url.pathname === "/api/gmail-send") {
          const auto = require("./auto.js");
          return send(res, 200, JSON.stringify(await auto.gmailSend(body.emails || [], body.subject || "", body.message || "")));
        }
        if (url.pathname === "/api/auto-reply-status") {
          const auto = require("./auto.js");
          return send(res, 200, JSON.stringify(auto.autoReplyStatus()));
        }
        if (url.pathname === "/api/contacts") {
          return send(res, 200, JSON.stringify({ ok: true, simulated: true, saved: body }));
        }
        // ---- Auth + live locations (login page, user/admin split)
        if (url.pathname === "/api/signup") {
          const db = loadUsers();
          const { name, phone, email, password, lat, lng } = body;
          if (!name || !phone || !email || !password) return send(res, 400, JSON.stringify({ ok: false, error: "name, phone, email, password required" }));
          if (String(password).length < 6) return send(res, 400, JSON.stringify({ ok: false, error: "Password min 6 characters" }));
          if (db.users.some((u) => u.email === email)) return send(res, 400, JSON.stringify({ ok: false, error: "Email already registered — please login" }));
          const u = { id: "u" + Date.now(), role: "user", name, phone, email, pass: sha(password), lat: null, lng: null, lastSeen: 0, locationSharing: false, created: Date.now(), history: [] };
          db.users.push(u);
          const t = tok(); db.tokens[t] = u.id; saveUsers(db);
          return send(res, 200, JSON.stringify({ ok: true, token: t, role: "user", name }));
        }
        if (url.pathname === "/api/login") {
          const db = loadUsers();
          const { email, password, phone } = body;
          const u = db.users.find((x) => x.email === email);
          if (!u) return send(res, 401, JSON.stringify({ ok: false, error: "Not registered — please sign up" }));
          if (sha(password || "") !== u.pass) return send(res, 401, JSON.stringify({ ok: false, error: "Wrong password" }));
          const t = tok(); db.tokens[t] = u.id; saveUsers(db);
          return send(res, 200, JSON.stringify({ ok: true, token: t, role: u.role, name: u.name }));
        }
        if (url.pathname === "/api/admin-session") {
          const db = loadUsers();
          const admin = db.users.find((u) => u.role === "admin");
          if (!admin) return send(res, 404, JSON.stringify({ ok: false, error: "admin account not found" }));
          const t = tok(); db.tokens[t] = admin.id; saveUsers(db);
          return send(res, 200, JSON.stringify({ ok: true, token: t, role: "admin", name: admin.name }));
        }
        if (url.pathname === "/api/me") {
          const db = loadUsers();
          const u = userByToken(db, body.token || "");
          if (!u) return send(res, 401, JSON.stringify({ ok: false, error: "session expired" }));
          const { pass, ...safe } = u;
          return send(res, 200, JSON.stringify({ ok: true, user: safe }));
        }
        if (url.pathname === "/api/location-sharing") {
          const db = loadUsers();
          const u = userByToken(db, body.token || "");
          if (!u) return send(res, 401, JSON.stringify({ ok: false, error: "session expired" }));
          u.locationSharing = body.enabled === true;
          if (!u.locationSharing) {
            u.lat = null;
            u.lng = null;
            u.lastSeen = 0;
            u.history = [];
          }
          saveUsers(db);
          return send(res, 200, JSON.stringify({ ok: true, enabled: u.locationSharing }));
        }
        if (url.pathname === "/api/location") {
          const db = loadUsers();
          const u = userByToken(db, body.token || "");
          if (!u) return send(res, 401, JSON.stringify({ ok: false, error: "session expired" }));
          if (u.locationSharing !== true) return send(res, 403, JSON.stringify({ ok: false, error: "location sharing is off" }));
          u.lat = body.lat; u.lng = body.lng; u.lastSeen = Date.now();
          u.history = (u.history || []).concat([{ lat: body.lat, lng: body.lng, t: Date.now() }]).slice(-200);
          saveUsers(db);
          return send(res, 200, JSON.stringify({ ok: true }));
        }
        if (url.pathname === "/api/users") {
          const db = loadUsers();
          const me = userByToken(db, url.searchParams.get("token") || "");
          if (!me || me.role !== "admin") return send(res, 403, JSON.stringify({ ok: false, error: "admin only" }));
          const list = db.users.filter((u) => u.role === "user" || u.id === me.id).map((u) => ({ id: u.id, name: u.name, phone: u.phone, email: u.email, lat: u.lat, lng: u.lng, lastSeen: u.lastSeen, created: u.created, locationSharing: u.locationSharing === true }));
          return send(res, 200, JSON.stringify({ ok: true, users: list }));
        }
        return send(res, 404, JSON.stringify({ ok: false, error: "unknown endpoint" }));
      } catch (e) {
        const status = e instanceof ProviderError ? e.status : 500;
        if (status >= 500) console.error("API request failed:", e.message);
        return send(res, status, JSON.stringify({ ok: false, error: e.message || "internal server error" }));
      }
    });
    return;
  }

  // static
  let relative;
  try {
    relative = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch {
    return send(res, 400, "bad request", "text/plain");
  }
  const fp = path.resolve(ROOT, relative);
  if (!PUBLIC_ASSETS.has(relative) || !fp.startsWith(ROOT + path.sep) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    return send(res, 404, "not found", "text/plain");
  }
  send(res, 200, fs.readFileSync(fp), MIME[path.extname(fp)] || "application/octet-stream");
});

server.listen(PORT, "0.0.0.0", () => {
  const config = loadVars();
  console.log("TNSDMA Command Centre listening on port " + PORT);
  console.log("Provider keys configured:", {
    fast2sms: Boolean(config.FLASH2SMS_API_KEY),
    omnidimension: Boolean(config.OMNIDIMENSION_API_KEY)
  });
  if (config.AUTO_REPLY_ENABLED === "true" && process.env.RENDER !== "true") {
    const auto = require("./auto.js");
    console.log("Auto-reply configuration:", auto.startAutoReply(config));
  }
});
