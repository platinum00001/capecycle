// Cape Cycle configuration.
// Leave SUPABASE_URL / SUPABASE_ANON_KEY empty to run in DEMO MODE (data lives in this browser's localStorage).
// To go live: create the Supabase project, apply supabase/migrations/*.sql, then paste the project URL
// and the PUBLISHABLE / anon key here. Never put the service_role / secret key in this file.
export const CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  FEES: { auction: 0.10, fixed: 0.08 },   // launch fees: 10% auction commission, 8% fixed price
  SOFT_CLOSE_MINUTES: 2,                  // a bid in the last 2 minutes extends the auction to 2 minutes from the bid
  MA_SALES_TAX: 0.0625,
  CONTACT_EMAIL: "hello@capecycle.example", // placeholder until a domain is chosen
  // Square: paste per-listing Square checkout links here (listing id -> https://square.link/u/...) once live.
  SQUARE_CHECKOUT_LINKS: {}
};
export const CATEGORIES = [
  ["furniture","Furniture","🪑"],["outdoor","Outdoor / Beach","🏖️"],["tools","Tools","🛠️"],
  ["clothing","Clothing","👕"],["collectibles","Collectibles","🏺"],["household","Household","🏠"],["other","Other","📦"]
];
export const TOWNS = ["Falmouth","Woods Hole","East Falmouth","North Falmouth","West Falmouth","Teaticket","Waquoit","Mashpee","Bourne","Pocasset","Sandwich","Buzzards Bay"];
export const CONDITIONS = [["new","New / unused"],["like_new","Like new"],["good","Good"],["fair","Fair"],["for_parts","For parts / repair"]];
