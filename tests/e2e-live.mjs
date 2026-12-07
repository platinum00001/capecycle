// Live-mode smoke test (no session needed, sends no email). Usage: node tests/e2e-live.mjs [baseUrl]
import puppeteer from "puppeteer-core";
const BASE = (process.argv[2] || "https://platinum00001.github.io/capecycle/").replace(/\/?$/, "/");
const out = []; const check = (n, ok, x = "") => { out.push(ok); console.log((ok ? "PASS " : "FAIL ") + n + (x ? " — " + x : "")); };
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true });
const errs = [], rest = [], otp = [];
p.on("pageerror", e => errs.push(e.message)); p.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
await p.setRequestInterception(true);
p.on("request", r => { const u = r.url();
  if (u.includes("/auth/v1/otp")) { otp.push({ url: u, body: r.postData() }); return r.respond({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{}" }); } // mocked: never emails anyone
  r.continue(); });
p.on("response", r => { const u = r.url(); if (u.includes("/rest/v1/")) rest.push(r.status() + " " + u.split("/rest/v1/")[1].split("?")[0]); });
const go = async (h) => { await p.goto(BASE + h, { waitUntil: "networkidle0" }); await p.waitForFunction(() => !document.querySelector("#app").textContent.includes("Loading…")); };
await go(""); await p.evaluate(() => localStorage.clear());
await go("#/");
check("live mode (no demo banner)", await p.$eval("#demo-banner", e => e.hidden), await p.evaluate(() => window.capeCycle.mode));
check("causes load from DB on home", (await p.$$eval(".causes .card h3", e => e.map(x => x.textContent))).length === 4);
check("impact counter from DB (0 items)", (await p.$eval(".impact", e => e.textContent)).includes("0"));
await go("#/browse"); check("browse shows empty DB state", (await p.$eval("main", e => e.textContent)).includes("0 items"));
await go("#/donate"); check("donate page needs sign-in (causes list gated behind form)", (await p.$eval("main", e => e.textContent)).includes("Sign in to donate"));
await go("#/signin"); await p.type("#email", "wiring-test@example.invalid"); await p.$eval("#signin-form button", e => e.click());
await p.waitForSelector("#signin-msg .notice"); 
check("magic-link request sent to Supabase /auth/v1/otp", otp.length === 1 && /wiring-test/.test(otp[0].body) && /capecycle/.test(otp[0].body), "redirect in body: " + (otp[0]?.body.match(/"?redirect_to"?[^&,}]*/) || otp[0]?.url.match(/redirect_to=[^&]*/) || [""])[0]);
check("sign-in confirmation shown", (await p.$eval("#signin-msg", e => e.textContent)).includes("Check your email"));
check("REST calls all 2xx and only cc_ objects", rest.length > 0 && rest.every(x => x.startsWith("200") && /cc_/.test(x)), [...new Set(rest)].join(", "));
check("no JS errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close(); process.exit(out.every(Boolean) ? 0 : 1);
