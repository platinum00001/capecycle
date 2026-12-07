// End-to-end check of the core flows in demo mode. Usage: node tests/e2e.mjs [baseUrl]
// Needs puppeteer-core and Chrome (CHROME=/usr/bin/google-chrome).
import puppeteer from "puppeteer-core";
import path from "path";
const BASE = (process.argv[2] || "http://localhost:8765/").replace(/\/?$/, "/");
const SHOTS = new URL("../docs/screens/", import.meta.url).pathname;
const PHOTO = new URL("./sample-photo.png", import.meta.url).pathname;
const results = []; const errors = [];
const check = (name, ok, extra = "") => { results.push({ name, ok: !!ok, extra }); console.log((ok ? "PASS " : "FAIL ") + name + (extra ? " — " + extra : "")); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
page.on("dialog", d => d.accept());
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const go = async (hash) => { await page.goto(BASE + hash, { waitUntil: "networkidle0" }); await page.waitForFunction(() => !document.querySelector("#app").textContent.includes("Loading…")); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const tap = async (sel) => { await page.$eval(sel, e => e.scrollIntoView({ block: "center" })); await page.click(sel); };
const text = (sel) => page.$eval(sel, e => e.textContent);

await go(""); await page.evaluate(() => localStorage.clear()); await go("#/");
check("home loads with hero", (await text("h1")).includes("second tide"));
check("demo banner visible", await page.$eval("#demo-banner", e => !e.hidden && e.textContent.includes("Demo mode")));
check("featured auctions shown", (await page.$$(".listing-card")).length >= 1);
check("impact counter shown", (await text(".impact")).includes("lb"));
check("example badges present", (await page.$$(".badge.example")).length > 0);
check("no horizontal scroll on phone", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await page.screenshot({ path: SHOTS + "home-mobile.png", fullPage: false });

await go("#/browse?cat=furniture");
const cats = await page.$$eval(".listing-card .meta", els => els.length);
check("browse furniture filter", (await text("main")).includes("in Furniture") && cats > 0);
await go("#/browse?type=free"); check("browse free filter", (await text("main")).includes("Free"));

// sign in (demo)
await go("#/signin"); await page.type("#email", "tester@capecycle.test"); await page.type("#display_name", "Test Buyer");
await Promise.all([page.waitForFunction(() => location.hash.startsWith("#/profile")), tap("#signin-form button")]);
await page.waitForSelector("#profile-form"); check("demo sign-in", (await text("#nav-account")).includes("Test Buyer"));

// create listing (auction + photo)
await go("#/sell");
await page.type("#title", "E2E test lobster trap coffee table");
const fileInput = await page.$("#photos"); await fileInput.uploadFile(PHOTO);
await page.waitForSelector("#photos-preview img"); check("phone photo upload preview", true);
await page.type("#start_price", "20");
check("fee shown before listing", (await text("#fee-out")).includes("10%"));
await page.$eval("input[name=type][value=fixed]", e => e.click()); await page.type("#price_fixed", "50");
check("fixed fee 8%", (await text("#fee-out")).includes("8%"));
await page.$eval("input[name=type][value=auction]", e => e.click());
await Promise.all([page.waitForFunction(() => location.hash.startsWith("#/listing/")), tap("#sell-form button[type=submit]")]);
await page.waitForSelector(".bigprice");
check("listing created (auction)", (await text("h1")).includes("lobster trap") && (await page.$(".main-img img")) !== null);
await page.screenshot({ path: SHOTS + "listing-mobile.png" });

// bid on example auction l-1
await go("#/listing/l-1");
const lowErr = await page.evaluate(async () => { try { await window.capeCycle.api.placeBid("l-1", 1); return "accepted"; } catch (e) { return e.message; } });
check("low bid rejected", /at least/.test(lowErr), lowErr);
const min = await page.$eval("#bid-amt", e => e.min);
await page.$eval("#bid-amt", (e, v) => e.value = v, min); await tap("#bid-form button");
await page.waitForFunction(() => document.querySelector("table.bids")?.textContent.includes("Test Buyer"));
check("valid bid accepted + in history", true, "bid $" + min);

// soft close: force an example auction to end in 60s, then bid
await page.evaluate(() => { const k = "capecycle_demo_v1"; const db = JSON.parse(localStorage.getItem(k)); db.listings.find(l => l.id === "l-12").ends_at = new Date(Date.now() + 60e3).toISOString(); localStorage.setItem(k, JSON.stringify(db)); });
await go("#/listing/l-12"); const before = await page.evaluate(() => JSON.parse(localStorage.getItem("capecycle_demo_v1")).listings.find(l => l.id === "l-12").ends_at);
await tap("#bid-form button"); await sleep(600);
const after = await page.evaluate(() => JSON.parse(localStorage.getItem("capecycle_demo_v1")).listings.find(l => l.id === "l-12").ends_at);
check("soft close extends to +2 min", Date.parse(after) - Date.now() > 110e3 && Date.parse(after) > Date.parse(before), `remaining ${Math.round((Date.parse(after) - Date.now()) / 1000)}s`);

// ended auction rejects bids (data layer)
const endedErr = await page.evaluate(async () => { const k = "capecycle_demo_v1"; const db = JSON.parse(localStorage.getItem(k)); const l = db.listings.find(l => l.id === "l-6"); l.ends_at = new Date(Date.now() - 1000).toISOString(); db.bids.push({ id: "x", listing_id: "l-6", bidder_id: "me-x", amount: 25, created_at: new Date().toISOString() }); localStorage.setItem(k, JSON.stringify(db));
  try { await window.capeCycle.api.placeBid("l-6", 999); return "accepted"; } catch (e) { return e.message; } });
check("bid after end rejected", /ended/.test(endedErr), endedErr);

// buy it now
await go("#/listing/l-3"); await tap("#bin-btn"); await page.waitForSelector(".square-box");
check("Buy-It-Now + Square placeholder", (await text(".square-box")).includes("Pay via Square"));

// wanted: post + respond
await go("#/wanted"); await page.type("#w-title", "E2E wanted: bike rack"); await tap("#wanted-form button");
await page.waitForFunction(() => document.querySelector("main").textContent.includes("E2E wanted: bike rack"));
check("wanted post created", true);
const form = await page.$("form[data-respond='w-1']"); await (await form.$("textarea")).type("I have a Sunfish hull in Bourne"); await (await form.$("button")).click();
await page.waitForFunction(() => document.querySelector("main").textContent.includes("Sunfish hull in Bourne"));
check("wanted response posted", true);

// donate to a cause
await go("#/donate"); await page.$eval("input[name=mode][value=proceeds]", e => e.click());
await page.type("#d-title", "E2E donated beach umbrella"); await page.$eval("#d-w", e => e.value = "8");
await tap("#donate-form button[type=submit]"); await page.waitForFunction(() => document.querySelector("main").textContent.includes("Thank you"));
await tap("main a.btn.primary"); await page.waitForSelector(".bigprice");
check("donation listed with cause", (await text("main")).includes("Proceeds go to"));

// rating + profile
await go("#/profile/u-ted"); await tap("#rate-form button"); await page.waitForFunction(() => document.querySelector("main").textContent.includes("Test Buyer"));
check("rate a seller", true);
await go("#/profile"); check("profile lists own listings", (await text("main")).includes("lobster trap"));
await go("#/terms"); check("terms has MA sales tax + pickup/shipping + fees", /6\.25%/.test(await text("main")) && /Pickup \(default\)/.test(await text("main")) && /10% of the final price/.test(await text("main")));
await go("#/faq"); check("faq loads", (await page.$$("details")).length >= 6);

await page.setViewport({ width: 1280, height: 900 }); await go("#/"); await page.screenshot({ path: SHOTS + "home-desktop.png" });
await go("#/browse"); await page.screenshot({ path: SHOTS + "browse-desktop.png" });
check("no JS errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
