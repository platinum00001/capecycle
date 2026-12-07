# Cape Cycle

A local and online marketplace for used goods in Falmouth and the Upper Cape: timed auctions with a soft close, Buy-It-Now, a Wanted board, donations (free to a good home, or proceeds to a local cause), local pickup by default with optional shipping, ratings, and a landfill-impact counter.

**Live preview:** https://platinum00001.github.io/capecycle/

Static site (HTML/CSS/vanilla JS modules, no build step), hosted free on GitHub Pages, with a Supabase backend ready to switch on.

## Modes
| Mode | When | Data |
|---|---|---|
| **Demo** (current) | `js/config.js` has empty `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Seeded sample listings, all marked **Example**, in the browser's `localStorage`. Sign-in is instant (no email is sent). |
| **Live** | URL + publishable/anon key filled in | Supabase Postgres + Auth (email magic link) + Storage (`listing-photos`). Bid rules are enforced server-side. |

Demo mode runs the same bid rules in `js/data-demo.js` (bid must beat the current bid plus the increment, must arrive before `ends_at`, sellers can't bid on their own items, a bid in the last 2 minutes pushes the end to 2 minutes after that bid).

## Going live with Supabase
1. Free a slot or create a project named `cape-cycle`. The free plan allows 2 active projects.
2. Apply `supabase/migrations/20261206000000_cape_cycle_init.sql`, then `supabase/seed.sql` (example causes; replace them with confirmed partners).
3. Auth: turn on the Email provider (magic link). Set the Site URL and redirect URL to the live site.
4. Optional: enable `pg_cron` and schedule `select private.close_ended_auctions()` every minute.
5. Put the project URL and **publishable/anon key** in `js/config.js`. Never use the service_role key.
6. Run Supabase advisors (`get_advisors` / `supabase db advisors`).

### Schema
`profiles`, `causes`, `listings` (type `auction|fixed`, `status`, `ends_at`, `reserve`, `price`, `start_price`, bid state), `bids`, `wanted_posts`, `wanted_responses`, `donations`, `ratings`, the `impact_totals` view, the `wanted_response_counts` view, and the `listing-photos` storage bucket. RLS is on for every table.
- `public.place_bid(p_listing, p_amount)` is an RPC. A `BEFORE INSERT` trigger on `bids` (`private.bids_before_insert`) locks the listing row and enforces the rules, including the 2-minute soft close.
- `public.buy_now(p_listing)` handles Buy-It-Now and free claims. On auctions it only works while the current bid is still below the Buy-It-Now price.
- `private.listings_guard` stops clients from forging `current_bid`, `bid_count`, the high bidder, the buyer or a sale, and locks the end time, start price and reserve once bids exist.
- Wanted responses are visible only to the poster and the responder. Everyone else sees a count.
- Donations are visible only to the donor.

### Tests
- `supabase/tests/run_pglite.mjs` runs the migration and `test_bidding.sql` on embedded Postgres (PGlite) with stub auth and storage schemas: `npm i @electric-sql/pglite && node supabase/tests/run_pglite.mjs`.
- `tests/e2e.mjs` is a headless-Chrome run through all the core flows in demo mode: `npm i puppeteer-core && node tests/e2e.mjs https://platinum00001.github.io/capecycle/`.

## Payments (Square, not live yet)
Checkout spots show **"Pay via Square: coming soon"** and buyers arrange payment with the seller. To plug Square in:
- **Quickest:** create a Square Payment Link (Square Dashboard → Online Checkout → Payment links) for each item. Add `listing id → link` to `CONFIG.SQUARE_CHECKOUT_LINKS` and the winning buyer sees a **Pay with Square** button.
- **Automated:** a Supabase Edge Function calls Square's Checkout API (`POST /v2/online-checkout/payment-links`) with the final price, writes the link onto the listing, and a Square webhook (`payment.updated`) marks it paid. The Square access token stays in Edge Function secrets, never in the frontend. Fees (10% auction / 8% fixed) can be taken as the app fee once Square OAuth onboarding for sellers is set up, or settled with sellers manually at first.

## Fees (launch)
10% auction commission and 8% fixed price, charged only when an item sells. No fee on free items or on sales whose proceeds go to a cause.
