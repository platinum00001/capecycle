# Cape Cycle

A local and online marketplace for used goods in Falmouth and the Upper Cape: timed auctions with a soft close, Buy-It-Now, a Wanted board, donations (free to a good home, or proceeds to a local cause), local pickup by default with optional shipping, ratings, and a landfill-impact counter.

**Live preview:** https://platinum00001.github.io/capecycle/

Static site (HTML/CSS/vanilla JS modules, no build step), hosted free on GitHub Pages, with a Supabase backend (shared `james-sites` project, `cc_` namespace).

## Live configuration (current)
- **Backend:** the existing `james-sites` Supabase project (`oiousqgzqcjanikglkxl`, https://oiousqgzqcjanikglkxl.supabase.co). It is shared with other sites, so **every Cape Cycle object is namespaced**: tables/views/functions are `public.cc_*`, internal functions live in the unexposed schema `capecycle_private`, the storage bucket is `cape-cycle-photos` (storage policies are named `capecycle: ...`). Nothing existing was altered, and there is deliberately **no trigger on `auth.users`** (profiles are created on first sign-in by `cc_ensure_profile()`).
- **Frontend:** `js/config.js` holds the project URL and the **publishable** key (`sb_publishable_...`). Never put the service_role/secret key there. Set both values to `""` to fall back to demo mode (sample data in `localStorage`).
- **Auth:** email magic link with the PKCE flow. The session is stored under the key `capecycle-auth`.
- **Causes** are 4 placeholder rows named "(example)". Replace them with confirmed partners (`cc_causes`).
- **Auction closing:** bids and soft-close are enforced in the database. The UI treats auctions past `ends_at` as ended. To also flip `status` to `sold`/`ended` automatically, enable `pg_cron` and schedule `select capecycle_private.close_ended_auctions()` every minute (not enabled, because this project is shared).

### Manual steps in the Supabase dashboard (Authentication → URL Configuration)
1. Add `https://platinum00001.github.io/capecycle/` to **Redirect URLs** (otherwise magic links fall back to the project's Site URL).
2. Free-plan email limits: the built-in SMTP only sends to addresses of your Supabase org members and is rate limited (about 2 emails/hour). Before public launch, set a custom SMTP sender (Authentication → SMTP Settings) such as Resend, Brevo or a Gmail app password.

### Schema
`cc_profiles`, `cc_causes`, `cc_listings` (type `auction|fixed`, `status`, `ends_at`, `reserve`, `price`, `start_price`, bid state), `cc_bids`, `cc_wanted_posts`, `cc_wanted_responses`, `cc_donations`, `cc_ratings`, the `cc_impact_totals` view, and the `cape-cycle-photos` bucket. RLS is on for every table, with column-level grants.
- `cc_place_bid(p_listing, p_amount)` is the bid RPC. A `BEFORE INSERT` trigger on `cc_bids` locks the listing row and enforces: auction only, active, before `ends_at`, not the seller, at least the minimum next bid. A bid landing in the last 2 minutes pushes `ends_at` to now + 2 minutes.
- `cc_buy_now(p_listing)` handles Buy-It-Now and free claims (auctions only while the current bid is under the Buy-It-Now price).
- `capecycle_private.listings_guard` stops clients forging `current_bid`, `bid_count`, the high bidder, the buyer or a sale, and locks the end time, start price and reserve once bids exist.
- Wanted replies are visible only to the poster and the responder; everyone sees `response_count` (kept by a trigger). Donations are visible only to the donor.

### Tests
- `supabase/tests/run_pglite.mjs`: the migration plus `test_bidding.sql` on embedded Postgres (PGlite) with stub auth/storage schemas.
- `supabase/tests/live_rollback_test.sql`: the same rules against the real project, run in one transaction that always rolls back (it leaves no data behind).
- `tests/e2e.mjs`: headless Chrome through every core flow in demo mode (`CONFIG` keys blank).
- `tests/e2e-live.mjs`: live-mode smoke test (DB reads, magic-link wiring with a mocked email request).
`npm i @electric-sql/pglite puppeteer-core` first.

## Demo mode
With empty `SUPABASE_URL`/`SUPABASE_ANON_KEY` the site shows an orange banner and uses seeded sample listings marked **Example** in `localStorage`; sign-in is instant and no email is sent. The same bid rules run in `js/data-demo.js`.

## Payments (Square, not live yet)
Checkout spots show **"Pay via Square: coming soon"** and buyers arrange payment with the seller. To plug Square in:
- **Quickest:** create a Square Payment Link (Square Dashboard → Online Checkout → Payment links) for each item. Add `listing id → link` to `CONFIG.SQUARE_CHECKOUT_LINKS` and the winning buyer sees a **Pay with Square** button.
- **Automated:** a Supabase Edge Function calls Square's Checkout API (`POST /v2/online-checkout/payment-links`) with the final price, writes the link onto the listing, and a Square webhook (`payment.updated`) marks it paid. The Square access token stays in Edge Function secrets, never in the frontend. Fees (10% auction / 8% fixed) can be taken as the app fee once Square OAuth onboarding for sellers is set up, or settled with sellers manually at first.

## Fees (launch)
10% auction commission and 8% fixed price, charged only when an item sells. No fee on free items or on sales whose proceeds go to a cause.
