// Live data layer (used when SUPABASE_URL + SUPABASE_ANON_KEY are set in config.js).
// Same interface as data-demo.js. Bid rules are enforced server-side by the place_bid RPC + trigger.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { CONFIG } from "./config.js";
const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true, storageKey: "capecycle-auth" } }); // PKCE keeps the magic-link return out of the #/ hash router; own storage key so other apps on this project do not share sessions
const BUCKET = "cape-cycle-photos";
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const SELLER = "seller:cc_profiles!cc_listings_seller_id_fkey(id,display_name,town)";

async function me(){ const { data } = await sb.auth.getUser(); return data.user; }
async function requireUser(){ const u = await me(); if (!u) throw new Error("Please sign in first."); return u; }

// photos arrive as data URLs (resized in the browser); upload them to storage and keep public URLs
async function uploadPhotos(userId, dataUrls = []){
  const urls = [];
  for (const [i, d] of dataUrls.entries()){
    if (!d.startsWith("data:")) { urls.push(d); continue; }
    const blob = await (await fetch(d)).blob();
    const path = `${userId}/${Date.now()}-${i}.jpg`;
    ok(await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg" }));
    urls.push(sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
  }
  return urls;
}
export function bidIncrement(cur){ return cur < 25 ? 1 : cur < 100 ? 2 : cur < 500 ? 5 : 10; }
export function minNextBid(l){ return l.current_bid == null ? Number(l.start_price) : Number(l.current_bid) + bidIncrement(Number(l.current_bid)); }

export const api = {
  mode: "live",
  async session(){ const u = await me(); if (!u) return null;
    let profile = ok(await sb.from("cc_profiles").select("*").eq("id", u.id).maybeSingle());
    if (!profile) profile = ok(await sb.rpc("cc_ensure_profile")); // first sign-in: create the Cape Cycle profile
    return { user_id: u.id, email: u.email, profile }; },
  async signIn(email){
    ok(await sb.auth.signInWithOtp({ email: String(email).trim(), options: { emailRedirectTo: location.origin + location.pathname } }));
    return { instant: false };
  },
  async signOut(){ await sb.auth.signOut(); },
  async updateProfile(p){ const u = await requireUser();
    return ok(await sb.from("cc_profiles").update({ display_name: p.display_name, town: p.town, bio: p.bio }).eq("id", u.id).select().single()); },

  async listListings({ category, q, type, sort, status = "active", sellerId, limit } = {}){
    let qy = sb.from("cc_listings").select(`*, ${SELLER}`);
    if (sellerId) qy = qy.eq("seller_id", sellerId);
    else if (status === "active") qy = qy.eq("status", "active").or(`type.eq.fixed,ends_at.gt.${new Date().toISOString()}`);
    if (category && category !== "all") qy = qy.eq("category", category);
    if (type === "auction" || type === "fixed") qy = qy.eq("type", type);
    if (type === "free") qy = qy.eq("type", "fixed").eq("price", 0);
    if (q) qy = qy.or(`title.ilike.%${q.replace(/[%,()]/g, " ")}%,description.ilike.%${q.replace(/[%,()]/g, " ")}%`);
    if (sort === "ending") qy = qy.order("ends_at", { ascending: true, nullsFirst: false });
    else if (sort === "price_low") qy = qy.order("price", { ascending: true });
    else qy = qy.order("created_at", { ascending: false });
    return ok(await qy.limit(limit || 60));
  },
  async getListing(id){
    const l = ok(await sb.from("cc_listings").select(`*, ${SELLER}, cause:cc_causes(*)`).eq("id", id).maybeSingle()); if (!l) return null;
    l.bids = ok(await sb.from("cc_bids").select("*, bidder:cc_profiles(id,display_name)").eq("listing_id", id).order("amount", { ascending: false }));
    return l;
  },
  async createListing(d){ const u = await requireUser(); const isAuction = d.type === "auction";
    const photos = await uploadPhotos(u.id, d.photos);
    return ok(await sb.from("cc_listings").insert({ title: d.title, description: d.description, category: d.category, condition: d.condition,
      type: isAuction ? "auction" : "fixed", pickup_town: d.pickup_town, shipping_available: !!d.shipping_available, shipping_note: d.shipping_note || null,
      photos, est_weight_lbs: d.est_weight_lbs || null, cause_id: d.cause_id || null,
      start_price: isAuction ? Number(d.start_price) : null, reserve: isAuction && d.reserve ? Number(d.reserve) : null,
      price: d.price === "" || d.price == null ? null : Number(d.price),
      ends_at: isAuction ? new Date(Date.now() + Number(d.duration_hours || 72) * 3600e3).toISOString() : null }).select().single());
  },
  async placeBid(listingId, amount){ await requireUser();
    const before = ok(await sb.from("cc_listings").select("ends_at").eq("id", listingId).single());
    const listing = ok(await sb.rpc("cc_place_bid", { p_listing: listingId, p_amount: Number(amount) }));
    return { listing, extended: Date.parse(listing.ends_at) > Date.parse(before.ends_at) };
  },
  async buyNow(listingId){ await requireUser(); return ok(await sb.rpc("cc_buy_now", { p_listing: listingId })); },

  async listWanted(){
    const posts = ok(await sb.from("cc_wanted_posts").select("*, user:cc_profiles(id,display_name,town)").eq("status", "open").order("created_at", { ascending: false }));
    const resp = (await me()) ? ok(await sb.from("cc_wanted_responses").select("*, user:cc_profiles(id,display_name)")) : [];
    return posts.map(w => ({ ...w, responses: resp.filter(r => r.wanted_id === w.id), response_count: w.response_count || 0 }));
  },
  async createWanted(d){ await requireUser();
    return ok(await sb.from("cc_wanted_posts").insert({ title: d.title, details: d.details, category: d.category, max_budget: d.max_budget || null, town: d.town }).select().single()); },
  async respondWanted(wantedId, message){ await requireUser();
    return ok(await sb.from("cc_wanted_responses").insert({ wanted_id: wantedId, message }).select().single()); },

  async listCauses(){ return ok(await sb.from("cc_causes").select("*").order("name")); },
  async createDonation(d){ const u = await requireUser();
    const photos = await uploadPhotos(u.id, d.photos);
    const listing = await api.createListing({ title: (d.mode === "free" ? "Free: " : "") + d.item_title,
      description: (d.description || "") + (d.mode === "free" ? "\n\nFree to a good home." : "\n\nAll proceeds go to the chosen cause."),
      category: d.category, condition: d.condition, type: "fixed", price: d.mode === "free" ? 0 : Number(d.suggested_price || 10),
      pickup_town: d.pickup_town, photos, est_weight_lbs: d.est_weight_lbs, cause_id: d.mode === "proceeds" ? d.cause_id : null });
    const donation = ok(await sb.from("cc_donations").insert({ mode: d.mode, cause_id: d.mode === "proceeds" ? d.cause_id : null, item_title: d.item_title,
      description: d.description, category: d.category, condition: d.condition, pickup_town: d.pickup_town, est_weight_lbs: d.est_weight_lbs || null,
      suggested_price: d.suggested_price || null, contact_email: d.contact_email || u.email, photos, listing_id: listing.id, status: "listed" }).select().single());
    return { donation, listing };
  },
  async myDonations(){ return ok(await sb.from("cc_donations").select("*").order("created_at", { ascending: false })); },

  async getProfile(id){
    const p = ok(await sb.from("cc_profiles").select("*").eq("id", id).maybeSingle()); if (!p) return null;
    p.ratings = ok(await sb.from("cc_ratings").select("*, rater:cc_profiles!cc_ratings_rater_id_fkey(id,display_name)").eq("ratee_id", id).order("created_at", { ascending: false }));
    p.avg_rating = p.ratings.length ? p.ratings.reduce((s, r) => s + r.stars, 0) / p.ratings.length : null;
    return p;
  },
  async rateUser(rateeId, stars, comment){ await requireUser(); ok(await sb.from("cc_ratings").insert({ ratee_id: rateeId, stars: Number(stars), comment })); },
  async impact(){ const r = ok(await sb.from("cc_impact_totals").select("*").single()); return { ...r, example: false }; },
  async reset(){},
  onAuthChange(cb){ sb.auth.onAuthStateChange(() => cb()); },
};
