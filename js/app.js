import { CONFIG, CATEGORIES, TOWNS, CONDITIONS } from "./config.js";
const LIVE = !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
const mod = LIVE ? await import("./data-supabase.js") : await import("./data-demo.js");
const { api, minNextBid } = mod;
window.capeCycle = { api, mode: api.mode }; // handy for testing in the console

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const money = (n) => n == null ? "" : "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const catName = (k) => (CATEGORIES.find(c => c[0] === k) || [k, k])[1];
const catIcon = (k) => (CATEGORIES.find(c => c[0] === k) || [0, 0, "📦"])[2];
const condName = (k) => (CONDITIONS.find(c => c[0] === k) || [k, k])[1];
const opts = (list, sel) => list.map(o => Array.isArray(o) ? `<option value="${o[0]}" ${o[0] === sel ? "selected" : ""}>${esc(o[1])}</option>` : `<option ${o === sel ? "selected" : ""}>${esc(o)}</option>`).join("");
const stars = (n) => "★★★★★".slice(0, Math.round(n)) + "☆☆☆☆☆".slice(0, 5 - Math.round(n));
const ago = (iso) => { const s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.floor(s/60) + "m ago"; if (s < 86400) return Math.floor(s/3600) + "h ago"; return Math.floor(s/86400) + "d ago"; };
const isEnded = (l) => l.type === "auction" && Date.parse(l.ends_at) <= Date.now();
const exampleBadge = (x) => x?.is_example ? `<span class="badge example" title="Sample data for the demo">Example</span>` : "";
function toast(msg, ms = 3200){ $$(".toast").forEach(x => x.remove()); const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role","status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
function notice(el, kind, msg){ el.innerHTML = `<div class="notice ${kind}">${esc(msg)}</div>`; }

function countdownText(iso){
  const ms = Date.parse(iso) - Date.now(); if (ms <= 0) return "Ended";
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`; if (h > 0) return `${h}h ${m}m ${sec}s`; return `${m}m ${String(sec).padStart(2,"0")}s`;
}
setInterval(() => $$("[data-ends]").forEach(el => { el.textContent = countdownText(el.dataset.ends); el.classList.toggle("soon", Date.parse(el.dataset.ends) - Date.now() < 3600e3); }), 1000);

let session = null;
async function refreshSession(){
  session = await api.session();
  const a = $("#nav-account"); a.textContent = session ? (session.profile?.display_name || "My profile") : "Sign in"; a.href = session ? "#/profile" : "#/signin";
  a.dataset.nav = session ? "profile" : "signin";
}
function needSignIn(next){ return `<div class="wrap" style="padding:30px 16px"><div class="panel" style="max-width:480px;margin:auto;text-align:center">
  <h2>Sign in to continue</h2><p>It's free, and takes one email.</p><a class="btn primary" href="#/signin?next=${encodeURIComponent(next)}">Sign in with email</a></div></div>`; }

// ---------- images ----------
function resizeImage(file, max = 1000, q = 0.72){
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", q)); };
    img.onerror = () => rej(new Error("Couldn't read that photo. Try a JPG or PNG."));
    img.src = url;
  });
}
function photoInput(name = "photos"){
  return `<div class="field"><label for="${name}">Photos <span class="hint">(up to 4; take them right from your phone)</span></label>
    <input id="${name}" name="${name}" type="file" accept="image/*" multiple>
    <div class="photos-preview" id="${name}-preview"></div></div>`;
}
function wirePhotos(form, name = "photos"){
  const input = $(`#${name}`, form), prev = $(`#${name}-preview`, form); form._photos = [];
  input.addEventListener("change", async () => {
    const files = [...input.files].slice(0, 4); form._photos = [];
    prev.innerHTML = "<span class='hint'>Preparing photos…</span>";
    for (const f of files) { try { form._photos.push(await resizeImage(f, LIVE ? 1400 : 900, LIVE ? 0.8 : 0.7)); } catch (e) { toast(e.message); } }
    prev.innerHTML = form._photos.map(p => `<img src="${p}" alt="">`).join("");
  });
}

// ---------- components ----------
function listingCard(l){
  const price = l.type === "auction" ? (l.current_bid ?? l.start_price) : l.price;
  const free = l.type === "fixed" && Number(l.price) === 0;
  const status = l.status === "sold" ? `<span class="badge ended">Sold</span>` : isEnded(l) ? `<span class="badge ended">Ended</span>` : "";
  return `<a class="card listing-card" href="#/listing/${encodeURIComponent(l.id)}">
    <div class="thumb">${l.photos?.[0] ? `<img loading="lazy" src="${esc(l.photos[0])}" alt="">` : `<div style="display:flex;height:100%;align-items:center;justify-content:center;font-size:3rem">${catIcon(l.category)}</div>`}
      <div class="badges">${free ? `<span class="badge free">Free</span>` : `<span class="badge ${l.type}">${l.type === "auction" ? "Auction" : "Buy now"}</span>`}${status}${exampleBadge(l)}</div></div>
    <div class="body"><div class="title">${esc(l.title)}</div>
      <div class="price">${free ? "Free" : money(price)}${l.type === "auction" ? ` <span class="meta">· ${l.bid_count} bid${l.bid_count === 1 ? "" : "s"}</span>` : ""}</div>
      <div class="meta">📍 ${esc(l.pickup_town)}${l.shipping_available ? " · ships" : ""}${l.cause_id ? " · 💚 cause" : ""}</div>
      ${l.type === "auction" && l.status === "active" ? `<div class="meta">⏱ <span class="countdown" data-ends="${l.ends_at}">${countdownText(l.ends_at)}</span></div>` : ""}
    </div></a>`;
}
const grid = (rows, empty = "Nothing here yet.") => rows.length ? `<div class="grid g4">${rows.map(listingCard).join("")}</div>` : `<div class="empty">${empty}</div>`;
const waveSvg = `<svg class="wave" viewBox="0 0 1440 50" preserveAspectRatio="none" aria-hidden="true"><path d="M0 30c120-20 240-20 360 0s240 20 360 0 240-20 360 0 240 20 360 0v20H0z" fill="#f3ead7"/></svg>`;

// ---------- pages ----------
const pages = {};

pages.home = async () => {
  const [auctions, impact, causes, wanted] = await Promise.all([
    api.listListings({ type: "auction", sort: "ending", limit: 4 }), api.impact(), api.listCauses(), api.listWanted()]);
  return `
  <section class="hero"><div class="wrap">
    <span class="pill">♻︎ Falmouth &amp; Upper Cape · local pickup first</span>
    <h1>Give Cape treasures a second tide.</h1>
    <p class="lead">Bid on timed auctions, grab it now at a fixed price, post what you're hunting for, or donate to a local cause. Everything stays local and out of the landfill.</p>
    <div class="actions"><a class="btn primary" href="#/browse">Browse items</a><a class="btn ghost" href="#/sell">Sell something</a><a class="btn ghost" href="#/donate">Donate</a></div>
  </div>${waveSvg}</section>

  <section><div class="wrap">
    <h2>How it works</h2>
    <div class="grid g3">
      <div class="card step"><div class="num">1</div><h3>List in a minute</h3><p>Snap photos with your phone. Choose a timed auction or a fixed Buy-It-Now price.</p></div>
      <div class="card step"><div class="num">2</div><h3>Bid or buy</h3><p>Auctions soft-close: a bid in the last 2 minutes adds 2 more, so nobody gets sniped.</p></div>
      <div class="card step"><div class="num">3</div><h3>Meet up locally</h3><p>Pick up in your town by default. Some sellers offer shipping.</p></div>
    </div>
  </div></section>

  <section style="padding-top:0"><div class="wrap">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px"><h2>Ending soon</h2><a href="#/browse?type=auction&sort=ending">All auctions →</a></div>
    ${grid(auctions, "No live auctions right now.")}
  </div></section>

  <section class="impact"><div class="wrap">
    <div class="grid g3" style="text-align:center">
      <div><div class="stat">${impact.items.toLocaleString()}</div><div class="label">items found a new home</div></div>
      <div><div class="stat">${impact.lbs.toLocaleString()} lb</div><div class="label">kept out of the landfill</div></div>
      <div><div class="stat">${money(impact.to_causes || 0)}</div><div class="label">raised for local causes</div></div>
    </div>
    ${impact.example ? `<p class="meta" style="text-align:center;margin:12px 0 0;color:var(--navy)">Demo numbers from example data.</p>` : ""}
  </div></section>

  <section><div class="wrap grid g2">
    <div class="card body" style="padding:18px"><h2>📣 Wanted board</h2><p>Can't find it? Post what you need and neighbors will reply.</p>
      ${wanted.slice(0, 3).map(w => `<div class="meta" style="padding:6px 0;border-top:1px solid var(--line)"><b style="color:var(--navy)">${esc(w.title)}</b> · ${esc(w.town || "")} ${w.max_budget ? "· up to " + money(w.max_budget) : ""} ${exampleBadge(w)}</div>`).join("")}
      <a class="btn navy small" href="#/wanted" style="margin-top:10px">See all requests</a></div>
    <div class="card body" style="padding:18px"><h2>💚 Donate</h2><p>Give it away free to a good home, or let it sell with 100% of the proceeds going to a local cause.</p>
      <a class="btn primary small" href="#/donate">Donate an item</a></div>
  </div></section>

  <section class="causes" style="padding-top:0"><div class="wrap">
    <h2>Partners &amp; causes</h2>
    <p class="meta">These are placeholder causes for the preview. Launch partners aren't confirmed yet.</p>
    <div class="grid g4">${causes.map(c => `<div class="card"><h3>${esc(c.name)}</h3><p class="meta">${esc(c.description || "")}</p><span class="meta">📍 ${esc(c.town || "")}</span> ${exampleBadge(c)}</div>`).join("")}</div>
  </div></section>`;
};

pages.browse = async (params) => {
  const cat = params.get("cat") || "all", type = params.get("type") || "", q = params.get("q") || "", sort = params.get("sort") || "newest";
  const rows = await api.listListings({ category: cat, type, q, sort });
  const chip = (k, label) => `<button class="chip ${cat === k ? "on" : ""}" data-cat="${k}">${label}</button>`;
  setTimeout(() => {
    const go = (patch) => { const p = new URLSearchParams({ cat, type, q, sort, ...patch }); for (const [k, v] of [...p]) if (!v || v === "all") p.delete(k); location.hash = "#/browse" + (p.toString() ? "?" + p : ""); };
    $$("[data-cat]").forEach(b => b.onclick = () => go({ cat: b.dataset.cat }));
    $("#f-type").onchange = (e) => go({ type: e.target.value });
    $("#f-sort").onchange = (e) => go({ sort: e.target.value });
    $("#f-search").onsubmit = (e) => { e.preventDefault(); go({ q: $("#f-q").value.trim() }); };
  });
  return `<section><div class="wrap">
    <h1>Browse</h1>
    <div class="filters" role="tablist">${chip("all", "All")}${CATEGORIES.map(c => chip(c[0], c[2] + " " + c[1])).join("")}</div>
    <div class="toolbar">
      <form id="f-search" style="display:flex;gap:8px;flex:2;min-width:220px"><input id="f-q" type="search" placeholder="Search kayaks, chairs, Woods Hole…" value="${esc(q)}" aria-label="Search"><button class="btn navy small">Go</button></form>
      <select id="f-type" aria-label="Listing type">${opts([["", "All types"], ["auction", "Auctions"], ["fixed", "Buy it now"], ["free", "Free"]], type)}</select>
      <select id="f-sort" aria-label="Sort">${opts([["newest", "Newest"], ["ending", "Ending soonest"], ["price_low", "Lowest price"]], sort)}</select>
    </div>
    <p class="meta">${rows.length} item${rows.length === 1 ? "" : "s"}${cat !== "all" ? " in " + esc(catName(cat)) : ""}</p>
    ${grid(rows, "No matches. Try another category, or <a href='#/wanted'>post a Wanted request</a>.")}
  </div></section>`;
};

pages.listing = async (params, id) => {
  const l = await api.getListing(id);
  if (!l) return `<div class="wrap empty">That listing doesn't exist (or was removed). <a href="#/browse">Browse</a></div>`;
  const mine = session && session.user_id === l.seller_id;
  const ended = isEnded(l), free = l.type === "fixed" && Number(l.price) === 0;
  const fee = l.type === "auction" ? CONFIG.FEES.auction : CONFIG.FEES.fixed;
  const bin = l.price != null && l.status === "active" && !ended && (l.type === "fixed" || (l.current_bid ?? 0) < l.price);
  const winner = ended && l.bid_count > 0 && l.current_bid >= (l.reserve || 0);
  const squareLink = CONFIG.SQUARE_CHECKOUT_LINKS[l.id];
  const squareBox = `<div class="square-box"><b>💳 Pay via Square: coming soon.</b><br>Online checkout isn't switched on yet. For now the seller contacts you to arrange payment (cash, card, or a Square payment link) at pickup.${squareLink ? `<br><a class="btn primary small" style="margin-top:8px" href="${esc(squareLink)}" target="_blank" rel="noopener">Pay with Square</a>` : ""}</div>`;
  let action = "";
  if (l.status === "sold") action = `<div class="notice ok">This item has found a new home${l.buyer_id && session?.user_id === l.buyer_id ? ". It's yours!" : "."}</div>${session?.user_id === l.buyer_id ? squareBox : ""}`;
  else if (l.type === "auction") {
    const min = minNextBid(l);
    action = `<div class="meta">${l.current_bid != null ? "Current bid" : "Starting bid"}</div><div class="bigprice">${money(l.current_bid ?? l.start_price)}</div>
      <div class="meta">${l.bid_count} bid${l.bid_count === 1 ? "" : "s"}${l.reserve ? (l.current_bid >= l.reserve ? " · reserve met" : " · reserve not met yet") : ""}</div>
      <p style="margin:10px 0">⏱ ${ended ? "<b>Auction ended</b>" : `Ends in <span class="countdown" data-ends="${l.ends_at}">${countdownText(l.ends_at)}</span>`}<br><span class="meta">${new Date(l.ends_at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></p>
      ${ended ? (winner ? `<div class="notice ok">Won by ${esc(l.bids[0]?.bidder?.display_name || "a neighbor")} for ${money(l.current_bid)}.</div>${session?.user_id === l.high_bidder_id ? squareBox : ""}` : `<div class="notice info">${l.bid_count ? "Reserve not met." : "No bids."} The seller may relist.</div>`)
      : mine ? `<div class="notice info">This is your listing. You can't bid on it.</div>`
      : `<form id="bid-form"><label for="bid-amt">Your bid (min ${money(min)})</label>
          <div style="display:flex;gap:8px"><input id="bid-amt" type="number" inputmode="decimal" min="${min}" step="0.01" value="${min}" required><button class="btn primary">Place bid</button></div>
          <div class="hint">Bids are binding. A bid in the final ${CONFIG.SOFT_CLOSE_MINUTES} minutes extends the auction by ${CONFIG.SOFT_CLOSE_MINUTES} minutes.</div><div id="bid-msg"></div></form>`}
      ${bin && !mine ? `<hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><button class="btn navy block" id="bin-btn">Buy It Now · ${money(l.price)}</button>` : ""}`;
  } else {
    action = `<div class="bigprice">${free ? "Free" : money(l.price)}</div>${l.cause_id ? `<div class="notice ok">💚 Proceeds go to ${esc(l.cause?.name || "a local cause")}.</div>` : ""}
      ${mine ? `<div class="notice info">This is your listing.</div>` : `<button class="btn primary block" id="bin-btn" style="margin-top:10px">${free ? "Claim it (free)" : "Buy It Now"}</button>`}`;
  }
  setTimeout(() => {
    $$(".gallery .thumbs img").forEach(img => img.onclick = () => { $(".gallery .main-img img").src = img.src; $$(".gallery .thumbs img").forEach(i => i.classList.toggle("on", i === img)); });
    const bf = $("#bid-form");
    if (bf) bf.onsubmit = async (e) => { e.preventDefault(); if (!session) return (location.hash = "#/signin?next=" + encodeURIComponent(location.hash));
      const btn = $("button", bf); btn.disabled = true;
      try { const r = await api.placeBid(l.id, $("#bid-amt").value); toast(r.extended ? "Bid placed! Soft close: the auction was extended 2 minutes." : "Bid placed! You're the high bidder."); render(); }
      catch (err) { notice($("#bid-msg"), "err", err.message); btn.disabled = false; } };
    const bb = $("#bin-btn");
    if (bb) bb.onclick = async () => { if (!session) return (location.hash = "#/signin?next=" + encodeURIComponent(location.hash));
      if (!confirm(free ? "Claim this item? The seller will contact you to arrange pickup." : `Buy for ${money(l.price)}? Payment is arranged with the seller (Square checkout coming soon).`)) return;
      try { await api.buyNow(l.id); toast("It's yours! The seller will reach out to arrange pickup and payment."); render(); } catch (err) { toast(err.message); } };
  });
  return `<div class="wrap"><div class="detail">
    <div class="gallery">
      <div class="main-img">${l.photos?.[0] ? `<img src="${esc(l.photos[0])}" alt="${esc(l.title)}">` : ""}</div>
      ${l.photos?.length > 1 ? `<div class="thumbs">${l.photos.map((p, i) => `<img src="${esc(p)}" class="${i ? "" : "on"}" alt="Photo ${i + 1}">`).join("")}</div>` : ""}
    </div>
    <div class="side">
      <div class="panel">
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px"><span class="badge ${free ? "free" : l.type}">${free ? "Free" : l.type === "auction" ? "Auction" : "Fixed price"}</span>${exampleBadge(l)}</div>
        <h1 style="font-size:1.5rem">${esc(l.title)}</h1>
        ${action}
        <dl class="facts">
          <dt>Condition</dt><dd>${esc(condName(l.condition))}</dd>
          <dt>Category</dt><dd>${catIcon(l.category)} ${esc(catName(l.category))}</dd>
          <dt>Pickup</dt><dd>📍 ${esc(l.pickup_town)}</dd>
          <dt>Shipping</dt><dd>${l.shipping_available ? "Available" + (l.shipping_note ? " · " + esc(l.shipping_note) : "") : "Local pickup only"}</dd>
          ${l.est_weight_lbs ? `<dt>Est. weight</dt><dd>${esc(l.est_weight_lbs)} lb kept from landfill</dd>` : ""}
          <dt>Seller</dt><dd><a href="#/profile/${encodeURIComponent(l.seller_id)}">${esc(l.seller?.display_name || "Neighbor")}</a></dd>
        </dl>
        ${mine && !free ? `<p class="hint">Cape Cycle fee: ${Math.round(fee * 100)}% (${l.type === "auction" ? "auction commission" : "fixed price"}). Shown before you list.</p>` : ""}
        <p class="hint">Meet in a public place (many town police stations have safe-exchange spots). MA sales tax note: see <a href="#/terms">Terms</a>.</p>
      </div>
    </div>
    <div class="desc"><h3>Description</h3><p style="white-space:pre-line">${esc(l.description || "No description.")}</p>
      ${l.type === "auction" ? `<h3>Bid history</h3>${l.bids.length ? `<table class="bids"><thead><tr><th>Bidder</th><th>Amount</th><th>When</th></tr></thead><tbody>
        ${l.bids.map(b => `<tr><td>${esc(b.bidder?.display_name || "Neighbor")}</td><td><b>${money(b.amount)}</b></td><td class="meta">${ago(b.created_at)}</td></tr>`).join("")}</tbody></table>` : `<p class="meta">No bids yet. Be the first.</p>`}` : ""}
</div></div></div>`;
};

pages.sell = async (params) => {
  if (!session) return needSignIn("#/sell");
  const causes = await api.listCauses();
  setTimeout(() => {
    const f = $("#sell-form"); wirePhotos(f);
    const sync = () => { const auc = f.type.value === "auction"; $$(".auc", f).forEach(el => el.hidden = !auc); $$(".fix", f).forEach(el => el.hidden = auc);
      f.start_price.required = auc; f.price_fixed.required = !auc; fees(); };
    const fees = () => { const auc = f.type.value === "auction"; const rate = auc ? CONFIG.FEES.auction : CONFIG.FEES.fixed;
      const base = Number(auc ? f.start_price.value : f.price_fixed.value) || 0;
      $("#fee-out").innerHTML = base > 0 ? `Fee ${Math.round(rate * 100)}% = <b>${money(base * rate)}</b> · you'd get <b>${money(base * (1 - rate))}</b>${auc ? " at the starting bid (more if bidding goes higher)" : ""}.`
        : base === 0 && !auc && f.price_fixed.value !== "" ? "Free item: no fee." : `Fee: ${Math.round(rate * 100)}% of the final price, only when it sells.`; };
    $$("input[name=type]", f).forEach(r => r.onchange = sync); f.oninput = fees; f.shipping_available.onchange = () => $("#ship-note").hidden = !f.shipping_available.checked; sync();
    f.onsubmit = async (e) => { e.preventDefault(); const btn = $("button[type=submit]", f); btn.disabled = true; const fd = Object.fromEntries(new FormData(f));
      try { const l = await api.createListing({ ...fd, shipping_available: f.shipping_available.checked, photos: f._photos });
        toast("Listed! 🎉"); location.hash = "#/listing/" + encodeURIComponent(l.id); }
      catch (err) { notice($("#sell-msg"), "err", err.message); btn.disabled = false; } };
  });
  return `<section><div class="wrap" style="max-width:720px">
    <h1>Sell something</h1>
    <p class="meta">Fees are charged only when it sells: <b>${Math.round(CONFIG.FEES.auction * 100)}%</b> on auctions, <b>${Math.round(CONFIG.FEES.fixed * 100)}%</b> on fixed price. Free items: no fee.</p>
    <form id="sell-form" class="panel">
      <div class="field"><label>Listing type</label><div class="seg">
        <label><input type="radio" name="type" value="auction" checked> Timed auction</label>
        <label><input type="radio" name="type" value="fixed"> Fixed price</label></div></div>
      <div class="field"><label for="title">Title</label><input id="title" name="title" required minlength="3" maxlength="120" placeholder="e.g. Pair of Adirondack chairs"></div>
      ${photoInput()}
      <div class="row"><div class="field"><label for="category">Category</label><select id="category" name="category">${opts(CATEGORIES.map(c => [c[0], c[1]]), "furniture")}</select></div>
        <div class="field"><label for="condition">Condition</label><select id="condition" name="condition">${opts(CONDITIONS, "good")}</select></div></div>
      <div class="field"><label for="description">Description</label><textarea id="description" name="description" maxlength="4000" placeholder="Size, brand, any wear, pickup details"></textarea></div>
      <div class="row auc"><div class="field"><label for="start_price">Starting bid ($)</label><input id="start_price" name="start_price" type="number" inputmode="decimal" min="1" step="1" placeholder="25"></div>
        <div class="field"><label for="reserve">Reserve ($, optional)</label><input id="reserve" name="reserve" type="number" inputmode="decimal" min="0" step="1"><div class="hint">Hidden minimum. It won't sell below this.</div></div></div>
      <div class="row auc"><div class="field"><label for="duration_hours">Auction length</label><select id="duration_hours" name="duration_hours">${opts([["24", "1 day"], ["72", "3 days"], ["120", "5 days"], ["168", "7 days"]], "72")}</select></div>
        <div class="field"><label for="price_bin">Buy-It-Now price ($, optional)</label><input id="price_bin" name="price" type="number" inputmode="decimal" min="1" step="1"></div></div>
      <div class="field fix" hidden><label for="price_fixed">Price ($, 0 = free)</label><input id="price_fixed" name="price_fixed" type="number" inputmode="decimal" min="0" step="1" placeholder="40"></div>
      <div class="row"><div class="field"><label for="pickup_town">Pickup town</label><select id="pickup_town" name="pickup_town">${opts(TOWNS, session.profile?.town || "Falmouth")}</select></div>
        <div class="field"><label for="est_weight_lbs">Approx. weight (lb)</label><input id="est_weight_lbs" name="est_weight_lbs" type="number" inputmode="decimal" min="0" step="1" placeholder="for the landfill counter"></div></div>
      <div class="field"><label class="check"><input type="checkbox" name="shipping_available"> I can ship this (pickup is the default)</label>
        <div id="ship-note" hidden><input name="shipping_note" placeholder="e.g. USPS, about $10, buyer pays" style="margin-top:6px"></div></div>
      <div class="field"><label for="cause_id">Give the proceeds to a cause? (optional)</label><select id="cause_id" name="cause_id"><option value="">No, I keep the proceeds</option>${opts(causes.map(c => [c.id, c.name]))}</select></div>
      <div class="notice info" id="fee-out"></div>
      <div id="sell-msg"></div>
      <button class="btn primary block" type="submit">Publish listing</button>
    </form></div></section>`;
};
// the fixed-price input shares the "price" field name at submit time
document.addEventListener("submit", (e) => { if (e.target.id === "sell-form") { const f = e.target; if (f.type.value === "fixed") { f.price.value = f.price_fixed.value; } } }, true);

pages.wanted = async () => {
  const posts = await api.listWanted();
  setTimeout(() => {
    const f = $("#wanted-form");
    if (f) f.onsubmit = async (e) => { e.preventDefault(); try { await api.createWanted(Object.fromEntries(new FormData(f))); toast("Request posted!"); render(); } catch (err) { notice($("#wanted-msg"), "err", err.message); } };
    $$("form[data-respond]").forEach(rf => rf.onsubmit = async (e) => { e.preventDefault();
      if (!session) return (location.hash = "#/signin?next=%23%2Fwanted");
      try { await api.respondWanted(rf.dataset.respond, $("textarea", rf).value); toast("Reply sent to the poster."); render(); } catch (err) { toast(err.message); } });
  });
  return `<section><div class="wrap">
    <h1>Wanted board</h1><p>Tell neighbors what you're looking for. Sellers reply with what they have. Only you and the person replying can see each reply.</p>
    <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:20px" id="wanted-grid">
      <div>${posts.length ? posts.map(w => `<div class="card wanted-item" style="margin-bottom:12px">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">${esc(w.title)}</h3><span>${w.category ? `<span class="badge">${esc(catName(w.category))}</span>` : ""} ${exampleBadge(w)}</span></div>
          <div class="meta">${esc(w.user?.display_name || "Neighbor")} · 📍 ${esc(w.town || "Upper Cape")} ${w.max_budget ? "· budget up to " + money(w.max_budget) : ""} · ${ago(w.created_at)}</div>
          ${w.details ? `<p style="margin:8px 0">${esc(w.details)}</p>` : ""}
          ${w.responses.map(r => `<div class="resp"><b>${esc(r.user?.display_name || "Neighbor")}:</b> ${esc(r.message)} <span class="meta">${ago(r.created_at)}</span></div>`).join("")}
          ${w.response_count > w.responses.length ? `<div class="meta">${w.response_count - w.responses.length} private repl${w.response_count - w.responses.length === 1 ? "y" : "ies"}</div>` : ""}
          ${session?.user_id === w.user_id ? `<div class="meta">This is your request.</div>` : `<form data-respond="${esc(w.id)}" style="margin-top:8px"><textarea placeholder="I have one! Price, condition, pickup town…" style="min-height:60px" required></textarea><button class="btn navy small" style="margin-top:6px">Reply</button></form>`}
        </div>`).join("") : `<div class="empty">No requests yet.</div>`}</div>
      <div>${session ? `<form id="wanted-form" class="panel"><h2>Post a request</h2>
          <div class="field"><label for="w-title">What are you looking for?</label><input id="w-title" name="title" required minlength="3" maxlength="120" placeholder="e.g. Kayak roof rack"></div>
          <div class="field"><label for="w-details">Details</label><textarea id="w-details" name="details" maxlength="2000"></textarea></div>
          <div class="row"><div class="field"><label for="w-cat">Category</label><select id="w-cat" name="category">${opts(CATEGORIES.map(c => [c[0], c[1]]), "other")}</select></div>
          <div class="field"><label for="w-budget">Max budget ($)</label><input id="w-budget" name="max_budget" type="number" inputmode="decimal" min="0"></div></div>
          <div class="field"><label for="w-town">Your town</label><select id="w-town" name="town">${opts(TOWNS, session.profile?.town || "Falmouth")}</select></div>
          <div id="wanted-msg"></div><button class="btn primary block">Post request</button></form>`
        : `<div class="panel"><h2>Post a request</h2><p>Sign in to post or reply.</p><a class="btn primary" href="#/signin?next=%23%2Fwanted">Sign in</a></div>`}</div>
    </div></div></section>
    <style>@media (max-width:760px){#wanted-grid{grid-template-columns:1fr!important}#wanted-grid>div:last-child{order:-1}}</style>`;
};

pages.donate = async () => {
  const causes = await api.listCauses();
  setTimeout(() => {
    const f = $("#donate-form"); if (!f) return; wirePhotos(f, "dphotos");
    const sync = () => { const p = f.mode.value === "proceeds"; $("#cause-wrap").hidden = !p; $("#price-wrap").hidden = !p; };
    $$("input[name=mode]", f).forEach(r => r.onchange = sync); sync();
    f.onsubmit = async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(f)); delete fd.dphotos; const btn = $("button[type=submit]", f); btn.disabled = true;
      try { const { listing } = await api.createDonation({ ...fd, photos: f._photos });
        app.innerHTML = `<section><div class="wrap" style="max-width:640px"><div class="panel" style="text-align:center"><h1>Thank you! 💚</h1>
          <p>Your donation is listed${fd.mode === "proceeds" ? " and every dollar goes to the cause you picked" : " free to a good home"}.</p>
          <a class="btn primary" href="#/listing/${encodeURIComponent(listing.id)}">View the listing</a> <a class="btn light" href="#/">Home</a></div></div></section>`; }
      catch (err) { notice($("#donate-msg"), "err", err.message); btn.disabled = false; } };
  });
  return `<section><div class="wrap" style="max-width:760px">
    <h1>Donate an item</h1>
    <p>Two ways to give: <b>free to a good home</b> (a neighbor picks it up), or <b>sell for a cause</b> (Cape Cycle waives its fee and 100% of the sale goes to the local cause you pick).</p>
    ${!session ? `<div class="panel"><p>Sign in so we can connect you with whoever picks it up.</p><a class="btn primary" href="#/signin?next=%23%2Fdonate">Sign in to donate</a></div>` : `
    <form id="donate-form" class="panel">
      <div class="field"><label>How do you want to give?</label><div class="seg">
        <label><input type="radio" name="mode" value="free" checked> Free to a good home</label>
        <label><input type="radio" name="mode" value="proceeds"> Proceeds to a cause</label></div></div>
      <div class="field" id="cause-wrap" hidden><label>Choose a cause</label><div class="cause-pick">
        ${causes.map((c, i) => `<label><input type="radio" name="cause_id" value="${esc(c.id)}" ${i ? "" : "checked"}><span><b>${esc(c.name)}</b> ${exampleBadge(c)}<br><span class="meta">${esc(c.description || "")}</span></span></label>`).join("")}</div></div>
      <div class="field"><label for="d-title">What is it?</label><input id="d-title" name="item_title" required minlength="3" maxlength="120" placeholder="e.g. Kids' bike, 20 in."></div>
      ${photoInput("dphotos")}
      <div class="row"><div class="field"><label for="d-cat">Category</label><select id="d-cat" name="category">${opts(CATEGORIES.map(c => [c[0], c[1]]), "household")}</select></div>
        <div class="field"><label for="d-cond">Condition</label><select id="d-cond" name="condition">${opts(CONDITIONS, "good")}</select></div></div>
      <div class="field"><label for="d-desc">Notes</label><textarea id="d-desc" name="description" placeholder="Anything a new owner should know"></textarea></div>
      <div class="row"><div class="field"><label for="d-town">Pickup town</label><select id="d-town" name="pickup_town">${opts(TOWNS, session.profile?.town || "Falmouth")}</select></div>
        <div class="field"><label for="d-w">Approx. weight (lb)</label><input id="d-w" name="est_weight_lbs" type="number" inputmode="decimal" min="0"></div></div>
      <div class="field" id="price-wrap" hidden><label for="d-price">Suggested price ($)</label><input id="d-price" name="suggested_price" type="number" inputmode="decimal" min="1" value="10"></div>
      <div class="field"><label for="d-email">Contact email</label><input id="d-email" name="contact_email" type="email" value="${esc(session.email || "")}"></div>
      <div id="donate-msg"></div>
      <button class="btn primary block" type="submit">Donate it</button>
    </form>`}</div></section>`;
};

pages.signin = async (params) => {
  const next = params.get("next") || "#/profile";
  setTimeout(() => { const f = $("#signin-form"); f.onsubmit = async (e) => { e.preventDefault(); const btn = $("button", f); btn.disabled = true;
    try { const r = await api.signIn(f.email.value, f.display_name?.value);
      if (r.instant) { await refreshSession(); toast("Signed in (demo)."); location.hash = next; }
      else { notice($("#signin-msg"), "ok", "Check your email for a sign-in link. Open it on this device."); } }
    catch (err) { notice($("#signin-msg"), "err", err.message); btn.disabled = false; } }; });
  return `<section><div class="wrap" style="max-width:460px">
    <form id="signin-form" class="panel"><h1>Sign in</h1>
      <p>No passwords. ${LIVE ? "We'll email you a magic link." : "<b>Demo mode:</b> you're signed in right away on this device, no email is sent. The live site emails a magic link."}</p>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required placeholder="you@example.com"></div>
      ${LIVE ? "" : `<div class="field"><label for="display_name">Display name</label><input id="display_name" name="display_name" maxlength="60" placeholder="e.g. Sam from Teaticket"></div>`}
      <div id="signin-msg"></div><button class="btn primary block">${LIVE ? "Email me a sign-in link" : "Sign in"}</button>
      <p class="hint">By signing in you agree to the <a href="#/terms">Terms</a>.</p></form></div></section>`;
};

pages.profile = async (params, id) => {
  const own = !id || (session && id === session.user_id);
  if (own && !session) return needSignIn("#/profile");
  const pid = own ? session.user_id : id;
  const [p, listings, donations] = await Promise.all([api.getProfile(pid), api.listListings({ sellerId: pid }), own ? api.myDonations() : []]);
  if (!p) return `<div class="wrap empty">Profile not found.</div>`;
  setTimeout(() => {
    const ef = $("#profile-form"); if (ef) ef.onsubmit = async (e) => { e.preventDefault(); try { await api.updateProfile(Object.fromEntries(new FormData(ef))); await refreshSession(); toast("Saved."); render(); } catch (err) { toast(err.message); } };
    const so = $("#signout"); if (so) so.onclick = async () => { await api.signOut(); await refreshSession(); location.hash = "#/"; };
    const rf = $("#rate-form"); if (rf) rf.onsubmit = async (e) => { e.preventDefault(); try { await api.rateUser(pid, rf.stars.value, rf.comment.value); toast("Thanks for the rating."); render(); } catch (err) { toast(err.message); } };
    const rs = $("#reset-demo"); if (rs) rs.onclick = async () => { if (confirm("Reset all demo data on this device?")) { await api.reset(); await refreshSession(); location.hash = "#/"; } };
  });
  return `<section><div class="wrap">
    <div class="panel" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      <div style="width:64px;height:64px;border-radius:50%;background:var(--teal);display:flex;align-items:center;justify-content:center;font-size:1.6rem;font-weight:800;color:var(--navy)">${esc((p.display_name || "?")[0].toUpperCase())}</div>
      <div style="flex:1"><h1 style="margin:0;font-size:1.5rem">${esc(p.display_name)} ${exampleBadge(p)}</h1>
        <div class="meta">📍 ${esc(p.town || "Upper Cape")} · member since ${new Date(p.created_at).toLocaleDateString([], { month: "short", year: "numeric" })}</div>
        <div>${p.avg_rating ? `<span class="stars">${stars(p.avg_rating)}</span> ${p.avg_rating.toFixed(1)} (${p.ratings.length})` : `<span class="meta">No ratings yet</span>`}</div></div>
      ${own ? `<button class="btn light small" id="signout">Sign out</button>` : ""}
    </div>
    ${p.bio ? `<p style="margin-top:12px">${esc(p.bio)}</p>` : ""}
    <div class="grid g2" style="margin-top:18px">
      ${own ? `<form id="profile-form" class="panel"><h2>Edit profile</h2>
        <div class="field"><label for="p-name">Display name</label><input id="p-name" name="display_name" value="${esc(p.display_name)}" maxlength="60"></div>
        <div class="field"><label for="p-town">Town</label><select id="p-town" name="town">${opts(TOWNS, p.town)}</select></div>
        <div class="field"><label for="p-bio">About you</label><textarea id="p-bio" name="bio" maxlength="500">${esc(p.bio || "")}</textarea></div>
        <button class="btn navy">Save</button>
        ${LIVE ? "" : `<p class="hint" style="margin-top:12px">Demo data lives only in this browser. <button type="button" class="btn light small" id="reset-demo">Reset demo data</button></p>`}</form>`
      : session ? `<form id="rate-form" class="panel"><h2>Rate ${esc(p.display_name)}</h2>
        <div class="field"><label for="r-stars">Stars</label><select id="r-stars" name="stars">${opts([["5", "★★★★★ Great"], ["4", "★★★★ Good"], ["3", "★★★ OK"], ["2", "★★ Poor"], ["1", "★ Bad"]], "5")}</select></div>
        <div class="field"><label for="r-c">Comment</label><textarea id="r-c" name="comment" maxlength="500" placeholder="How was the pickup?"></textarea></div><button class="btn navy">Submit rating</button></form>` : ""}
      <div class="panel"><h2>Ratings</h2>${p.ratings.length ? p.ratings.map(r => `<div style="border-top:1px solid var(--line);padding:8px 0"><span class="stars">${stars(r.stars)}</span> <b>${esc(r.rater?.display_name || "Neighbor")}</b> <span class="meta">${ago(r.created_at)}</span><br>${esc(r.comment || "")}</div>`).join("") : `<p class="meta">No ratings yet.</p>`}</div>
    </div>
    <h2 style="margin-top:24px">${own ? "Your listings" : "Listings"}</h2>${grid(listings, own ? "You haven't listed anything yet. <a href='#/sell'>Sell something</a>" : "No listings.")}
    ${own && donations.length ? `<h2 style="margin-top:24px">Your donations</h2>${donations.map(d => `<div class="panel" style="margin-bottom:8px"><b>${esc(d.item_title)}</b> · ${d.mode === "free" ? "Free to a good home" : "Proceeds to a cause"} · <span class="badge">${esc(d.status)}</span>${d.listing_id ? ` · <a href="#/listing/${encodeURIComponent(d.listing_id)}">listing</a>` : ""}</div>`).join("")}` : ""}
  </div></section>`;
};

pages.about = async () => `<section><div class="wrap prose">
  <h1>About Cape Cycle</h1>
  <p>Cape Cycle is a hybrid local and online marketplace for used goods in Falmouth and the Upper Cape. It's part auction house, part swap shop, part neighborhood bulletin board, built so good stuff gets a second life instead of a trip to the transfer station.</p>
  <h2>Ways to use it</h2>
  <ul>
    <li><b>Timed auctions</b> with a soft close: any bid in the final ${CONFIG.SOFT_CLOSE_MINUTES} minutes extends the auction by ${CONFIG.SOFT_CLOSE_MINUTES} minutes, so the highest real bid wins, not the fastest sniper.</li>
    <li><b>Buy-It-Now</b> at a fixed price, or on an auction until bidding passes it.</li>
    <li><b>Wanted board:</b> post what you're hunting for and sellers come to you.</li>
    <li><b>Donate:</b> free to a good home, or sell with 100% of proceeds going to a local cause.</li>
    <li><b>Local pickup by default</b>, with optional shipping when the seller offers it.</li>
  </ul>
  <h2>Fees (launch pricing)</h2>
  <div class="fees"><div class="fee"><b>${Math.round(CONFIG.FEES.auction * 100)}%</b>auction commission</div><div class="fee"><b>${Math.round(CONFIG.FEES.fixed * 100)}%</b>fixed-price sales</div><div class="fee"><b>0%</b>free items &amp; cause donations</div></div>
  <p class="meta" style="margin-top:8px">Charged only when something sells. No listing fees.</p>
  <h2>Trust &amp; safety</h2>
  <ul><li>Email sign-in for every account; public ratings after each handoff.</li><li>Bids are checked on the server: higher than the last bid, before the end time, never by the seller.</li><li>Meet in public, well-lit spots. Many local police stations offer safe-exchange areas.</li></ul>
  <h2>Impact</h2><p>Each listing has an approximate weight, so the home page counts the pounds kept out of the landfill when items sell or get claimed.</p>
  <p><a class="btn primary" href="#/faq">FAQ</a> <a class="btn light" href="#/terms">Terms</a></p>
</div></section>`;

pages.faq = async () => {
  const qa = [
    ["What does it cost?", `Listing is free. When an item sells we keep ${Math.round(CONFIG.FEES.auction * 100)}% of an auction's final price or ${Math.round(CONFIG.FEES.fixed * 100)}% of a fixed-price sale. Free items and cause donations carry no fee.`],
    ["How do I pay?", "Online checkout through Square is coming soon. For now the buyer and seller arrange payment at pickup (cash, card, or a Square payment link)."],
    ["How does the soft close work?", `If a bid lands in the last ${CONFIG.SOFT_CLOSE_MINUTES} minutes, the clock resets to ${CONFIG.SOFT_CLOSE_MINUTES} minutes. It ends once ${CONFIG.SOFT_CLOSE_MINUTES} minutes pass with no new bid.`],
    ["What's a reserve?", "A hidden minimum price. If bidding doesn't reach it, the item doesn't sell and the seller can relist."],
    ["Pickup or shipping?", "Local pickup in the listed town is the default. When a seller offers shipping, the buyer pays the shipping cost, and they agree on the carrier."],
    ["Do I pay Massachusetts sales tax?", "Massachusetts sales tax is 6.25%. Occasional sales of personal household items by individuals are generally exempt as \"casual and isolated\" sales. Regular or business sellers may need to collect it. Cape Cycle will collect and remit tax where the marketplace-facilitator rules require it. This isn't tax advice."],
    ["What can't I sell?", "Weapons, recalled or unsafe items (like drop-side cribs), hazardous materials, counterfeit goods, live animals, or anything illegal in Massachusetts."],
    ["Where does donation money go?", "When you pick \"proceeds to a cause,\" Cape Cycle waives its fee and passes the full sale price to that cause. The causes listed in this preview are examples until partners are confirmed."],
  ];
  return `<section><div class="wrap prose"><h1>FAQ</h1>${qa.map(([q, a]) => `<details><summary>${esc(q)}</summary><p style="margin:8px 0 0">${esc(a)}</p></details>`).join("")}</div></section>`;
};

pages.terms = async () => `<section><div class="wrap prose">
  <h1>Terms &amp; fees</h1>
  <p class="meta">MVP draft for review before launch. Not legal advice.</p>
  <h2>1. The marketplace</h2><p>Cape Cycle connects buyers and sellers of used goods on the Upper Cape. We're not the owner of the items listed. Sellers are responsible for accurate descriptions and lawful items.</p>
  <h2>2. Fees</h2><p>No listing fees. On a completed sale the seller pays a commission: <b>${Math.round(CONFIG.FEES.auction * 100)}% of the final price on auctions</b> and <b>${Math.round(CONFIG.FEES.fixed * 100)}% on fixed-price (Buy-It-Now) sales</b>. Free items and sales whose proceeds go to a listed cause carry no Cape Cycle fee. Card processing fees may apply once online payment is live.</p>
  <h2>3. Auctions</h2><p>Bids are binding offers to buy. Each bid must beat the current bid by the posted increment and arrive before the end time. A bid in the final ${CONFIG.SOFT_CLOSE_MINUTES} minutes extends the end time by ${CONFIG.SOFT_CLOSE_MINUTES} minutes from that bid. If a reserve isn't met, there's no sale. Sellers can't bid on their own items.</p>
  <h2>4. Pickup vs. shipping</h2><p><b>Pickup (default):</b> buyer and seller agree on a time within 7 days of the sale in the listed town. Inspect the item at pickup; once you take it, the sale is final. <b>Shipping (optional):</b> only when the listing says so. The buyer pays shipping, the seller ships within 5 business days with tracking, and risk passes to the buyer when the carrier delivers. Items that arrive materially different from the description may be returned for a refund within 3 days of delivery.</p>
  <h2>5. Payments</h2><p>Online checkout (Square) is coming soon. Until then, payment is arranged directly between buyer and seller at pickup.</p>
  <h2>6. Massachusetts sales tax</h2><p>The Massachusetts sales tax rate is 6.25%. Casual and isolated sales by individuals who aren't in the business of selling are generally exempt. Sellers who sell regularly may need to register and collect tax. Once Cape Cycle processes payments, it will collect and remit sales tax where Massachusetts marketplace-facilitator rules require it. Check with the MA Department of Revenue or a tax advisor about your own situation.</p>
  <h2>7. Donations</h2><p>Free items are offered as-is to whoever claims them first. For cause sales, the full sale price goes to the chosen cause. Cape Cycle doesn't issue tax receipts for item donations unless the receiving organization does.</p>
  <h2>8. Conduct &amp; safety</h2><p>Be honest and respectful. Meet in public places. Prohibited items include weapons, recalled or unsafe goods, hazardous materials, counterfeit items and anything illegal. We may remove listings or accounts that break these rules.</p>
  <h2>9. Contact</h2><p>${esc(CONFIG.CONTACT_EMAIL)}</p>
</div></section>`;

// ---------- router ----------
async function render(){
  const raw = location.hash.replace(/^#\/?/, "") || ""; const [path, qs] = raw.split("?");
  const [name, id] = path.split("/").map(decodeURIComponent);
  const params = new URLSearchParams(qs || "");
  const page = pages[name || "home"] || (() => `<div class="wrap empty">Page not found. <a href="#/">Home</a></div>`);
  $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === name));
  $$("[data-tab]").forEach(a => a.classList.toggle("active", a.dataset.tab === (name || "home")));
  $("#nav").classList.remove("open");
  try { app.innerHTML = await page(params, id); }
  catch (err) { console.error(err); app.innerHTML = `<div class="wrap"><div class="notice err">Something went wrong: ${esc(err.message)}</div></div>`; }
  document.title = (name ? name[0].toUpperCase() + name.slice(1) + " · " : "") + "Cape Cycle";
  if (!render._keepScroll) window.scrollTo(0, 0);
}
let lastPath = "";
window.addEventListener("hashchange", () => { const p = location.hash.split("?")[0]; render._keepScroll = false; lastPath = p; render(); });
$("#menu-btn").onclick = () => { const n = $("#nav"); n.classList.toggle("open"); $("#menu-btn").setAttribute("aria-expanded", n.classList.contains("open")); };
$("#yr").textContent = new Date().getFullYear();
if (!LIVE) { const b = $("#demo-banner"); b.hidden = false; b.innerHTML = `Demo mode: sample listings marked “Example”; anything you add stays in this browser only. No real payments. <a href="#/about">Learn more</a>`; }
if (api.onAuthChange) api.onAuthChange(async () => { await refreshSession(); });
await refreshSession();
render();
