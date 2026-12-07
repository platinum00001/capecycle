// Demo-mode data layer: same interface as data-supabase.js, stored in localStorage.
// Bid rules mirror the server-side trigger in supabase/migrations (higher bid, before ends_at, 2-minute soft close).
import { buildSeed } from "./seed.js";
import { CONFIG } from "./config.js";
const KEY = "capecycle_demo_v1";
const uid = (p) => p + "-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export function bidIncrement(cur){ return cur < 25 ? 1 : cur < 100 ? 2 : cur < 500 ? 5 : 10; }
export function minNextBid(l){ return l.current_bid == null ? Number(l.start_price) : Number(l.current_bid) + bidIncrement(Number(l.current_bid)); }

function load(){
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch(e) { db = null; }
  if (!db || db.version !== 1) { db = buildSeed(Date.now()); save(db); }
  // keep example auctions alive: roll forward example auctions that ended with no real (non-example) bids
  const now = Date.now(); let changed = false;
  for (const l of db.listings) {
    if (l.is_example && l.type === "auction" && l.status === "active" && Date.parse(l.ends_at) < now &&
        !db.bids.some(b => b.listing_id === l.id && !b.bidder_id.startsWith("u-"))) {
      l.ends_at = new Date(now + (6 + Math.random()*40) * 3600e3).toISOString(); changed = true;
    }
  }
  if (changed) save(db);
  return db;
}
function save(db){
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch(e){ throw new Error("Your browser storage is full (demo mode keeps photos locally). Try fewer or smaller photos."); }
}
function requireUser(db){ if (!db.session) throw new Error("Please sign in first."); return db.session.user_id; }
function withSeller(db, l){ return { ...l, seller: db.profiles.find(p => p.id === l.seller_id) || null }; }

export const api = {
  mode: "demo",
  async session(){ const db = load(); if (!db.session) return null; return { ...db.session, profile: db.profiles.find(p=>p.id===db.session.user_id) }; },
  async signIn(email, display_name){
    const db = load(); email = String(email).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email.");
    let p = db.profiles.find(x => x.email === email);
    if (!p) { p = { id: uid("me"), email, display_name: display_name || email.split("@")[0], town:"Falmouth", bio:"", created_at:new Date().toISOString() }; db.profiles.push(p); }
    db.session = { user_id: p.id, email }; save(db);
    return { instant: true };
  },
  async signOut(){ const db = load(); db.session = null; save(db); },
  async updateProfile(patch){ const db = load(); const id = requireUser(db); const p = db.profiles.find(x=>x.id===id);
    Object.assign(p, { display_name: patch.display_name?.trim() || p.display_name, town: patch.town || p.town, bio: patch.bio ?? p.bio }); save(db); return p; },

  async listListings({ category, q, type, sort, status = "active", sellerId, limit } = {}){
    const db = load(); const now = Date.now();
    let rows = db.listings.filter(l => {
      if (sellerId) return l.seller_id === sellerId;
      if (status === "active" && (l.status !== "active" || (l.type === "auction" && Date.parse(l.ends_at) <= now))) return false;
      if (category && category !== "all" && l.category !== category) return false;
      if (type === "auction" && l.type !== "auction") return false;
      if (type === "fixed" && l.type !== "fixed") return false;
      if (type === "free" && !(l.type === "fixed" && Number(l.price) === 0)) return false;
      if (q) { const s = q.toLowerCase(); if (!(l.title + " " + l.description + " " + l.pickup_town).toLowerCase().includes(s)) return false; }
      return true;
    });
    const sorters = {
      ending: (a,b) => (a.type==="auction"?Date.parse(a.ends_at):9e15) - (b.type==="auction"?Date.parse(b.ends_at):9e15),
      newest: (a,b) => Date.parse(b.created_at) - Date.parse(a.created_at),
      price_low: (a,b) => (a.current_bid ?? a.price ?? a.start_price) - (b.current_bid ?? b.price ?? b.start_price),
    };
    rows.sort(sorters[sort] || sorters.newest);
    if (limit) rows = rows.slice(0, limit);
    return rows.map(l => withSeller(db, l));
  },
  async getListing(id){ const db = load(); const l = db.listings.find(x => x.id === id); if (!l) return null;
    const bids = db.bids.filter(b => b.listing_id === id).sort((a,b) => b.amount - a.amount)
      .map(b => ({ ...b, bidder: db.profiles.find(p => p.id === b.bidder_id) }));
    return { ...withSeller(db, l), bids, cause: db.causes.find(c => c.id === l.cause_id) || null };
  },
  async createListing(d){
    const db = load(); const me = requireUser(db);
    if (!d.title?.trim()) throw new Error("Add a title.");
    const isAuction = d.type === "auction";
    const l = { id: uid("l"), seller_id: me, title: d.title.trim(), description: d.description || "", category: d.category, condition: d.condition,
      type: isAuction ? "auction" : "fixed", status: "active", pickup_town: d.pickup_town, shipping_available: !!d.shipping_available,
      shipping_note: d.shipping_note || "", photos: d.photos || [], est_weight_lbs: Number(d.est_weight_lbs) || null, cause_id: d.cause_id || null,
      start_price: isAuction ? Number(d.start_price) : null, reserve: isAuction && d.reserve ? Number(d.reserve) : null,
      price: d.price === "" || d.price == null ? null : Number(d.price), current_bid: null, bid_count: 0, high_bidder_id: null,
      ends_at: isAuction ? new Date(Date.now() + Number(d.duration_hours || 72) * 3600e3).toISOString() : null,
      created_at: new Date().toISOString(), is_example: false };
    if (isAuction && !(l.start_price >= 1)) throw new Error("Starting bid must be at least $1.");
    if (!isAuction && !(l.price >= 0)) throw new Error("Set a price (0 for free).");
    db.listings.push(l); save(db); return l;
  },
  // Mirrors public.place_bid() / private.bids_before_insert() in the SQL.
  async placeBid(listingId, amount){
    const db = load(); const me = requireUser(db); const l = db.listings.find(x => x.id === listingId);
    amount = Math.round(Number(amount) * 100) / 100; const now = Date.now();
    if (!l) throw new Error("Listing not found.");
    if (l.type !== "auction") throw new Error("This isn't an auction.");
    if (l.status !== "active") throw new Error("This auction is closed.");
    if (now >= Date.parse(l.ends_at)) throw new Error("This auction has ended.");
    if (l.seller_id === me) throw new Error("You can't bid on your own listing.");
    const min = minNextBid(l);
    if (!(amount >= min)) throw new Error(`Bid must be at least $${min.toFixed(2)}.`);
    const softMs = CONFIG.SOFT_CLOSE_MINUTES * 60e3; let extended = false;
    if (Date.parse(l.ends_at) - now < softMs) { l.ends_at = new Date(now + softMs).toISOString(); extended = true; }
    l.current_bid = amount; l.bid_count++; l.high_bidder_id = me;
    db.bids.push({ id: uid("b"), listing_id: l.id, bidder_id: me, amount, created_at: new Date(now).toISOString() });
    save(db); return { listing: l, extended };
  },
  async buyNow(listingId){
    const db = load(); const me = requireUser(db); const l = db.listings.find(x => x.id === listingId);
    if (!l || l.status !== "active") throw new Error("No longer available.");
    if (l.seller_id === me) throw new Error("That's your listing.");
    if (l.price == null) throw new Error("No Buy-It-Now price.");
    if (l.type === "auction" && (Date.parse(l.ends_at) <= Date.now() || (l.current_bid ?? 0) >= l.price)) throw new Error("Buy-It-Now is no longer available.");
    l.status = "sold"; l.buyer_id = me; l.sold_at = new Date().toISOString(); save(db); return l;
  },

  async listWanted(){ const db = load(); const me = db.session?.user_id;
    return db.wanted.filter(w => w.status === "open").sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map(w => {
      const all = db.responses.filter(r => r.wanted_id === w.id);
      // same privacy rule as RLS: responses visible to the poster and the responder
      const visible = all.filter(r => r.user_id === me || w.user_id === me || w.is_example).map(r => ({ ...r, user: db.profiles.find(p => p.id === r.user_id) }));
      return { ...w, user: db.profiles.find(p => p.id === w.user_id), responses: visible, response_count: all.length };
    });
  },
  async createWanted(d){ const db = load(); const me = requireUser(db); if (!d.title?.trim()) throw new Error("What are you looking for?");
    const w = { id: uid("w"), user_id: me, title: d.title.trim(), details: d.details || "", category: d.category, max_budget: d.max_budget ? Number(d.max_budget) : null,
      town: d.town, status: "open", created_at: new Date().toISOString() }; db.wanted.push(w); save(db); return w; },
  async respondWanted(wantedId, message){ const db = load(); const me = requireUser(db); if (!message?.trim()) throw new Error("Write a short message.");
    const r = { id: uid("r"), wanted_id: wantedId, user_id: me, message: message.trim(), created_at: new Date().toISOString() }; db.responses.push(r); save(db); return r; },

  async listCauses(){ return load().causes; },
  async createDonation(d){
    const db = load(); const me = requireUser(db);
    if (!d.item_title?.trim()) throw new Error("Tell us what you're donating.");
    if (d.mode === "proceeds" && !d.cause_id) throw new Error("Pick a cause.");
    const don = { id: uid("d"), donor_id: me, ...d, status: "submitted", created_at: new Date().toISOString() };
    db.donations.push(don); save(db);
    // donated items go straight onto the marketplace
    const listing = await api.createListing({ title: (d.mode === "free" ? "Free: " : "") + d.item_title, description: (d.description || "") + (d.mode === "free" ? "\n\nFree to a good home." : "\n\nAll proceeds go to the chosen cause."),
      category: d.category, condition: d.condition, type: "fixed", price: d.mode === "free" ? 0 : Number(d.suggested_price || 10), pickup_town: d.pickup_town,
      photos: d.photos, est_weight_lbs: d.est_weight_lbs, cause_id: d.mode === "proceeds" ? d.cause_id : null });
    const db2 = load(); db2.donations.find(x => x.id === don.id).listing_id = listing.id; db2.donations.find(x => x.id === don.id).status = "listed"; save(db2);
    return { donation: don, listing };
  },
  async myDonations(){ const db = load(); const me = db.session?.user_id; return db.donations.filter(d => d.donor_id === me); },

  async getProfile(id){ const db = load(); const p = db.profiles.find(x => x.id === id); if (!p) return null;
    const ratings = db.ratings.filter(r => r.ratee_id === id).map(r => ({ ...r, rater: db.profiles.find(x => x.id === r.rater_id) }));
    const avg = ratings.length ? ratings.reduce((s,r) => s + r.stars, 0) / ratings.length : null;
    return { ...p, ratings, avg_rating: avg }; },
  async rateUser(rateeId, stars, comment){ const db = load(); const me = requireUser(db);
    if (me === rateeId) throw new Error("You can't rate yourself."); stars = Number(stars); if (!(stars >= 1 && stars <= 5)) throw new Error("Pick 1-5 stars.");
    db.ratings.push({ id: uid("rt"), rater_id: me, ratee_id: rateeId, listing_id: null, stars, comment: comment || "", created_at: new Date().toISOString() }); save(db); },

  async impact(){ const db = load(); const now = Date.now();
    const done = db.listings.filter(l => l.status === "sold" || (l.type === "auction" && Date.parse(l.ends_at) <= now && l.bid_count > 0 && (l.current_bid >= (l.reserve || 0))));
    return { items: done.length, lbs: Math.round(done.reduce((s,l) => s + (Number(l.est_weight_lbs) || 0), 0)),
      to_causes: done.filter(l => l.cause_id).reduce((s,l) => s + Number(l.current_bid ?? l.price ?? 0), 0), example: true }; },
  async reset(){ localStorage.removeItem(KEY); load(); },
};
