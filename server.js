import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";

const {
  PORT = 5500,
  DB_HOST = "localhost",
  DB_PORT = 3306,
  DB_USER,
  DB_PASSWORD,
  DB_NAME,
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI,
} = process.env;
for (const key of [
  "DB_USER",
  "DB_PASSWORD",
  "DB_NAME",
  "CLIENT_ID",
  "CLIENT_SECRET",
  "REDIRECT_URI",
]) {
  if (!process.env[key]) throw new Error(`Missing env ${key}`);
}

const db = mysql.createPool({
  host: DB_HOST,
  port: Number(DB_PORT),
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  charset: "utf8mb4",
  waitForConnections: true,
  connectionLimit: 5,
  connectTimeout: 10_000,
});

const FIND_USER_SQL =
  `SELECT u.id, u.name, u.email, u.role_id, u.password, r.name AS role
     FROM users u LEFT JOIN roles r ON r.id = u.role_id
    WHERE u.email = ?`;

async function findUser(email) {
  const [rows] = await db.execute(FIND_USER_SQL, [email]);
  return rows[0];
}

const page = readFileSync(
  new URL("./public/login.html", import.meta.url),
  "utf8",
);
const css = readFileSync(new URL("./public/style.css", import.meta.url));
const appleTouchIcon = readFileSync(
  new URL("./public/apple-touch-icon.png", import.meta.url),
);
const faviconIco = readFileSync(
  new URL("./public/favicon.ico", import.meta.url),
);
const faviconSvg = readFileSync(
  new URL("./public/favicon.svg", import.meta.url),
);
const favicon96 = readFileSync(
  new URL("./public/favicon-96x96.png", import.meta.url),
);
const webManifest = readFileSync(
  new URL("./public/site.webmanifest", import.meta.url),
);
const manifest192 = readFileSync(
  new URL("./public/web-app-manifest-192x192.png", import.meta.url),
);
const manifest512 = readFileSync(
  new URL("./public/web-app-manifest-512x512.png", import.meta.url),
);

// one-time authorization codes: code -> { user, expires }
const codes = new Map();
const CODE_TTL = 60_000;
setInterval(() => {
  for (const [code, v] of codes) if (v.expires < Date.now()) codes.delete(code);
}, CODE_TTL).unref();

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const sha = (s) => createHash("sha256").update(String(s)).digest();
const safeEqual = (a, b) => timingSafeEqual(sha(a), sha(b));

const validRequest = (p) =>
  p.get("client_id") === CLIENT_ID &&
  p.get("redirect_uri") === REDIRECT_URI &&
  Boolean(p.get("state"));

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  res.end(body);
}

const sendJson = (res, status, data) =>
  send(res, status, JSON.stringify(data), "application/json");

function renderLogin(res, params, { error = "", email = "" } = {}) {
  const values = {
    client_id: params.get("client_id"),
    redirect_uri: params.get("redirect_uri"),
    state: params.get("state"),
    email,
    error,
  };
  const html = page.replace(/\{\{(\w+)\}\}/g, (_, k) =>
    escapeHtml(values[k] ?? ""),
  );
  send(res, error ? 401 : 200, html, "text/html; charset=utf-8");
}

async function readForm(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new Error("Body too large");
  }
  return new URLSearchParams(raw);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const route = `${req.method} ${url.pathname}`;

    if (route === "GET /style.css") return send(res, 200, css, "text/css");

    if (route === "GET /apple-touch-icon.png")
      return send(res, 200, appleTouchIcon, "image/png");

    if (route === "GET /favicon.ico")
      return send(res, 200, faviconIco, "image/x-icon");

    if (route === "GET /favicon.svg")
      return send(res, 200, faviconSvg, "image/svg+xml");

    if (route === "GET /favicon-96x96.png")
      return send(res, 200, favicon96, "image/png");

    if (route === "GET /site.webmanifest")
      return send(res, 200, webManifest, "application/manifest+json");

    if (route === "GET /web-app-manifest-192x192.png")
      return send(res, 200, manifest192, "image/png");

    if (route === "GET /web-app-manifest-512x512.png")
      return send(res, 200, manifest512, "image/png");

    // 1. show login page
    if (route === "GET /authorize") {
      if (!validRequest(url.searchParams))
        return send(res, 400, "Invalid SSO request");
      return renderLogin(res, url.searchParams);
    }

    // 2. check credentials, redirect back with a one-time code
    if (route === "POST /authorize") {
      const form = await readForm(req);
      if (!validRequest(form)) return send(res, 400, "Invalid SSO request");

      const email = (form.get("email") ?? "").trim();
      const password = form.get("password") ?? "";
      const row = await findUser(email);
      if (
        !password ||
        !row?.password ||
        !(await bcrypt.compare(password, row.password))
      ) {
        return renderLogin(res, form, {
          error: "Invalid email or password.",
          email,
        });
      }

      const { password: _, ...user } = row;
      const code = randomBytes(32).toString("hex");
      codes.set(code, { user, expires: Date.now() + CODE_TTL });

      const back = new URL(REDIRECT_URI);
      back.searchParams.set("code", code);
      back.searchParams.set("state", form.get("state"));
      res.writeHead(303, { Location: back.href, "Cache-Control": "no-store" });
      return res.end();
    }

    // 3. server-to-server: existing app swaps the code for the user
    if (route === "POST /token") {
      const form = await readForm(req);
      if (
        form.get("client_id") !== CLIENT_ID ||
        !safeEqual(form.get("client_secret") ?? "", CLIENT_SECRET)
      ) {
        return sendJson(res, 401, { error: "invalid_client" });
      }
      const code = form.get("code") ?? "";
      const entry = codes.get(code);
      codes.delete(code); // single use
      if (!entry || entry.expires < Date.now()) {
        return sendJson(res, 400, { error: "invalid_grant" });
      }
      return sendJson(res, 200, { user: entry.user });
    }

    send(res, 404, "Not found");
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, "Server error");
  }
});

server.listen(PORT, () => console.log(`SSO server on http://localhost:${PORT}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => db.end().finally(() => process.exit(0)));
  });
}
