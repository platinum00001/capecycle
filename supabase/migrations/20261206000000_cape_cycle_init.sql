-- Cape Cycle: initial schema, RLS, bidding rules, storage.
-- Apply to a fresh Supabase project (SQL editor, `supabase db push`, or MCP apply_migration).
-- Auth: email magic link (enable Email provider; set Site URL + redirect URL to the live site).

create schema if not exists capecycle_private;

-- ---------- helpers ----------
create or replace function public.cc_bid_increment(cur numeric)
returns numeric language sql immutable set search_path = '' as $$
  select case when cur < 25 then 1 when cur < 100 then 2 when cur < 500 then 5 else 10 end::numeric
$$;

-- ---------- profiles ----------
create table public.cc_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Neighbor' check (char_length(display_name) between 1 and 60),
  town text,
  bio text check (char_length(bio) <= 500),
  created_at timestamptz not null default now()
);

-- Profiles are created on first sign-in by public.cc_ensure_profile() (called by the site).
-- We deliberately do NOT add a trigger on auth.users: this project is shared with other apps.
create or replace function public.cc_ensure_profile()
returns public.cc_profiles language plpgsql security invoker set search_path = '' as $$
declare r public.cc_profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.cc_profiles (id, display_name)
  values (auth.uid(), coalesce(nullif(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), ''), 'Neighbor'))
  on conflict (id) do nothing;
  select * into r from public.cc_profiles where id = auth.uid();
  return r;
end $$;

-- ---------- causes ----------
create table public.cc_causes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  town text,
  url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- listings ----------
create table public.cc_listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null default auth.uid() references public.cc_profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  description text check (char_length(description) <= 4000),
  category text not null check (category in ('furniture','outdoor','tools','clothing','collectibles','household','other')),
  condition text not null check (condition in ('new','like_new','good','fair','for_parts')),
  type text not null check (type in ('auction','fixed')),
  status text not null default 'active' check (status in ('draft','active','sold','ended','cancelled')),
  price numeric(10,2) check (price >= 0),            -- fixed price, or optional Buy-It-Now on an auction
  start_price numeric(10,2) check (start_price >= 1),
  reserve numeric(10,2) check (reserve >= 0),
  current_bid numeric(10,2),
  bid_count int not null default 0,
  high_bidder_id uuid references public.cc_profiles(id),
  buyer_id uuid references public.cc_profiles(id),
  sold_at timestamptz,
  ends_at timestamptz,
  pickup_town text not null,
  shipping_available boolean not null default false,
  shipping_note text,
  photos text[] not null default '{}',               -- public URLs in the cape-cycle-photos bucket
  est_weight_lbs numeric(8,1) check (est_weight_lbs >= 0),
  cause_id uuid references public.cc_causes(id),        -- set when proceeds go to a local cause
  created_at timestamptz not null default now(),
  constraint auction_fields check (type <> 'auction' or (start_price is not null and ends_at is not null)),
  constraint fixed_fields check (type <> 'fixed' or price is not null)
);
create index cc_listings_active_idx on public.cc_listings (status, category, ends_at);
create index cc_listings_seller_idx on public.cc_listings (seller_id);
create index cc_listings_cause_idx on public.cc_listings (cause_id);
create index cc_listings_high_bidder_idx on public.cc_listings (high_bidder_id);
create index cc_listings_buyer_idx on public.cc_listings (buyer_id);

-- Server owns bid state: sellers cannot seed current_bid/bid_count/high bidder or a sale on insert,
-- and cannot rewrite them (or ends_at/prices once bids exist) on update.
create or replace function capecycle_private.listings_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.current_bid := null; new.bid_count := 0; new.high_bidder_id := null;
    new.buyer_id := null; new.sold_at := null; new.created_at := now();
    if new.status not in ('draft','active') then new.status := 'active'; end if;
    if new.type = 'auction' and new.ends_at > now() + interval '14 days' then
      raise exception 'Auctions can run at most 14 days';
    end if;
  elsif current_user in ('anon', 'authenticated') then  -- client updates; server functions run as owner and skip this
    new.current_bid := old.current_bid; new.bid_count := old.bid_count; new.high_bidder_id := old.high_bidder_id;
    new.buyer_id := old.buyer_id; new.sold_at := old.sold_at; new.seller_id := old.seller_id; new.type := old.type;
    if new.status = 'sold' and old.status <> 'sold' then new.status := old.status; end if;
    if old.bid_count > 0 then
      new.ends_at := old.ends_at; new.start_price := old.start_price; new.reserve := old.reserve;
    end if;
  end if;
  return new;
end $$;
create trigger cc_listings_guard before insert or update on public.cc_listings
  for each row execute function capecycle_private.listings_guard();

-- ---------- bids ----------
create table public.cc_bids (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.cc_listings(id) on delete cascade,
  bidder_id uuid not null default auth.uid() references public.cc_profiles(id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index cc_bids_listing_idx on public.cc_bids (listing_id, amount desc);
create index cc_bids_bidder_idx on public.cc_bids (bidder_id);

-- Enforces: auction only, active, before ends_at, not the seller, >= minimum next bid.
-- Soft close: a bid landing in the last 2 minutes pushes ends_at to now() + 2 minutes.
-- SECURITY DEFINER (in the unexposed capecycle_private schema) so it can update the seller's listing row.
create or replace function capecycle_private.bids_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l public.cc_listings%rowtype;
  min_next numeric;
begin
  if auth.uid() is null or new.bidder_id is distinct from auth.uid() then
    raise exception 'Sign in to bid';
  end if;
  select * into l from public.cc_listings where id = new.listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if l.type <> 'auction' then raise exception 'This listing is not an auction'; end if;
  if l.status <> 'active' then raise exception 'This auction is closed'; end if;
  if now() >= l.ends_at then raise exception 'This auction has ended'; end if;
  if new.bidder_id = l.seller_id then raise exception 'You cannot bid on your own listing'; end if;
  min_next := case when l.current_bid is null then l.start_price
                   else l.current_bid + public.cc_bid_increment(l.current_bid) end;
  if new.amount < min_next then raise exception 'Bid must be at least %', min_next; end if;
  new.created_at := now();
  update public.cc_listings
     set current_bid = new.amount,
         bid_count = bid_count + 1,
         high_bidder_id = new.bidder_id,
         ends_at = greatest(l.ends_at, now() + interval '2 minutes')
   where id = l.id;
  return new;
end $$;
create trigger cc_bids_before_insert before insert on public.cc_bids
  for each row execute function capecycle_private.bids_before_insert();

-- RPC the site calls: supabase.rpc('cc_place_bid', { p_listing, p_amount }). Invoker rights; the trigger enforces the rules.
create or replace function public.cc_place_bid(p_listing uuid, p_amount numeric)
returns public.cc_listings language plpgsql security invoker set search_path = '' as $$
declare r public.cc_listings;
begin
  insert into public.cc_bids (listing_id, bidder_id, amount) values (p_listing, auth.uid(), p_amount);
  select * into r from public.cc_listings where id = p_listing;
  return r;
end $$;

-- Buy-It-Now / claim a fixed-price item. Marks it sold to the caller; payment is arranged (Square link) afterwards.
create or replace function capecycle_private.buy_now(p_listing uuid)
returns public.cc_listings language plpgsql security definer set search_path = '' as $$
declare l public.cc_listings%rowtype; r public.cc_listings;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into l from public.cc_listings where id = p_listing for update;
  if not found or l.status <> 'active' then raise exception 'No longer available'; end if;
  if l.seller_id = auth.uid() then raise exception 'That is your listing'; end if;
  if l.price is null then raise exception 'No Buy-It-Now price'; end if;
  if l.type = 'auction' and (now() >= l.ends_at or coalesce(l.current_bid, 0) >= l.price) then
    raise exception 'Buy-It-Now is no longer available';
  end if;
  update public.cc_listings set status = 'sold', buyer_id = auth.uid(), sold_at = now() where id = p_listing returning * into r;
  return r;
end $$;
create or replace function public.cc_buy_now(p_listing uuid)
returns public.cc_listings language sql security invoker set search_path = '' as $$
  select * from capecycle_private.buy_now(p_listing)
$$;

-- Close finished auctions (run from pg_cron every minute, or call on page view). Marks sold to high bidder if reserve met.
create or replace function capecycle_private.close_ended_auctions()
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.cc_listings
     set status = case when bid_count > 0 and current_bid >= coalesce(reserve, 0) then 'sold' else 'ended' end,
         buyer_id = case when bid_count > 0 and current_bid >= coalesce(reserve, 0) then high_bidder_id else null end,
         sold_at = case when bid_count > 0 and current_bid >= coalesce(reserve, 0) then ends_at else null end
   where type = 'auction' and status = 'active' and ends_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;
-- Optional (enable the pg_cron extension first):
-- select cron.schedule('close-auctions', '* * * * *', 'select capecycle_private.close_ended_auctions()');

-- ---------- wanted board ----------
create table public.cc_wanted_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.cc_profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  details text check (char_length(details) <= 2000),
  category text check (category in ('furniture','outdoor','tools','clothing','collectibles','household','other')),
  max_budget numeric(10,2) check (max_budget >= 0),
  town text,
  status text not null default 'open' check (status in ('open','filled','closed')),
  response_count int not null default 0,
  created_at timestamptz not null default now()
);
create index cc_wanted_user_idx on public.cc_wanted_posts (user_id);

create table public.cc_wanted_responses (
  id uuid primary key default gen_random_uuid(),
  wanted_id uuid not null references public.cc_wanted_posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.cc_profiles(id) on delete cascade,
  listing_id uuid references public.cc_listings(id) on delete set null,
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index cc_wanted_responses_wanted_idx on public.cc_wanted_responses (wanted_id);
create index cc_wanted_responses_user_idx on public.cc_wanted_responses (user_id);
create index cc_wanted_responses_listing_idx on public.cc_wanted_responses (listing_id);

-- public response counts without exposing messages: maintained by a trigger
create or replace function capecycle_private.wanted_count()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.cc_wanted_posts set response_count = response_count + 1 where id = new.wanted_id;
  else
    update public.cc_wanted_posts set response_count = greatest(response_count - 1, 0) where id = old.wanted_id;
  end if;
  return null;
end $$;
create trigger cc_wanted_count after insert or delete on public.cc_wanted_responses
  for each row execute function capecycle_private.wanted_count();

-- ---------- donations ----------
create table public.cc_donations (
  id uuid primary key default gen_random_uuid(),
  donor_id uuid not null default auth.uid() references public.cc_profiles(id) on delete cascade,
  mode text not null check (mode in ('free','proceeds')),
  cause_id uuid references public.cc_causes(id),
  item_title text not null check (char_length(item_title) between 3 and 120),
  description text,
  category text check (category in ('furniture','outdoor','tools','clothing','collectibles','household','other')),
  condition text check (condition in ('new','like_new','good','fair','for_parts')),
  pickup_town text,
  est_weight_lbs numeric(8,1),
  suggested_price numeric(10,2),
  contact_email text,
  photos text[] not null default '{}',
  listing_id uuid references public.cc_listings(id) on delete set null,
  status text not null default 'submitted' check (status in ('submitted','listed','picked_up','completed','declined')),
  created_at timestamptz not null default now(),
  constraint cause_required check (mode <> 'proceeds' or cause_id is not null)
);
create index cc_donations_donor_idx on public.cc_donations (donor_id);
create index cc_donations_cause_idx on public.cc_donations (cause_id);
create index cc_donations_listing_idx on public.cc_donations (listing_id);

-- ---------- ratings ----------
create table public.cc_ratings (
  id uuid primary key default gen_random_uuid(),
  rater_id uuid not null default auth.uid() references public.cc_profiles(id) on delete cascade,
  ratee_id uuid not null references public.cc_profiles(id) on delete cascade,
  listing_id uuid references public.cc_listings(id) on delete set null,
  stars int not null check (stars between 1 and 5),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  constraint no_self_rating check (rater_id <> ratee_id),
  unique (rater_id, ratee_id, listing_id)
);
create index cc_ratings_ratee_idx on public.cc_ratings (ratee_id);
create index cc_ratings_listing_idx on public.cc_ratings (listing_id);

-- ---------- impact counter ----------
create or replace view public.cc_impact_totals with (security_invoker = true) as
  select count(*)::int as items,
         coalesce(round(sum(est_weight_lbs)), 0)::int as lbs,
         coalesce(sum(case when cause_id is not null then coalesce(current_bid, price) end), 0)::numeric as to_causes
    from public.cc_listings
   where status = 'sold';

-- ---------- RLS ----------
alter table public.cc_profiles enable row level security;
alter table public.cc_causes enable row level security;
alter table public.cc_listings enable row level security;
alter table public.cc_bids enable row level security;
alter table public.cc_wanted_posts enable row level security;
alter table public.cc_wanted_responses enable row level security;
alter table public.cc_donations enable row level security;
alter table public.cc_ratings enable row level security;

create policy "profiles readable" on public.cc_profiles for select to anon, authenticated using (true);
create policy "create own profile" on public.cc_profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "update own profile" on public.cc_profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "causes readable" on public.cc_causes for select to anon, authenticated using (active);
-- causes are managed by admins in the dashboard (service role); no client writes.

create policy "listings readable" on public.cc_listings for select to anon, authenticated using (status <> 'draft' or seller_id = (select auth.uid()));
create policy "create own listing" on public.cc_listings for insert to authenticated with check (seller_id = (select auth.uid()));
create policy "edit own listing" on public.cc_listings for update to authenticated
  using (seller_id = (select auth.uid())) with check (seller_id = (select auth.uid()));
create policy "delete own unbid listing" on public.cc_listings for delete to authenticated
  using (seller_id = (select auth.uid()) and bid_count = 0);

create policy "bids readable" on public.cc_bids for select to anon, authenticated using (true);
create policy "place own bid" on public.cc_bids for insert to authenticated with check (bidder_id = (select auth.uid()));
-- no update/delete policies: bids are final.

create policy "wanted readable" on public.cc_wanted_posts for select to anon, authenticated using (true);
create policy "post wanted" on public.cc_wanted_posts for insert to authenticated with check (user_id = (select auth.uid()));
create policy "edit own wanted" on public.cc_wanted_posts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own wanted" on public.cc_wanted_posts for delete to authenticated using (user_id = (select auth.uid()));

create policy "responses visible to poster and responder" on public.cc_wanted_responses for select to authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.cc_wanted_posts w where w.id = wanted_id and w.user_id = (select auth.uid())));
create policy "respond to wanted" on public.cc_wanted_responses for insert to authenticated with check (user_id = (select auth.uid()));
create policy "delete own response" on public.cc_wanted_responses for delete to authenticated using (user_id = (select auth.uid()));

create policy "own donations" on public.cc_donations for select to authenticated using (donor_id = (select auth.uid()));
create policy "submit donation" on public.cc_donations for insert to authenticated with check (donor_id = (select auth.uid()));
create policy "update own donation" on public.cc_donations for update to authenticated
  using (donor_id = (select auth.uid())) with check (donor_id = (select auth.uid()));

create policy "ratings readable" on public.cc_ratings for select to anon, authenticated using (true);
create policy "rate others" on public.cc_ratings for insert to authenticated with check (rater_id = (select auth.uid()) and rater_id <> ratee_id);

-- ---------- grants (Data API exposure) ----------
-- Reset anything the project's default privileges handed out, then grant only what the site needs.
revoke all on public.cc_profiles, public.cc_causes, public.cc_listings, public.cc_bids, public.cc_wanted_posts,
  public.cc_wanted_responses, public.cc_donations, public.cc_ratings, public.cc_impact_totals from anon, authenticated;
grant select on public.cc_profiles, public.cc_causes, public.cc_listings, public.cc_bids, public.cc_wanted_posts, public.cc_ratings, public.cc_impact_totals to anon, authenticated;
grant insert (id, display_name) on public.cc_profiles to authenticated;
grant update (display_name, town, bio) on public.cc_profiles to authenticated;
grant insert, update, delete on public.cc_listings to authenticated;
grant insert on public.cc_bids to authenticated;
grant insert (title, details, category, max_budget, town) on public.cc_wanted_posts to authenticated;
grant update (title, details, category, max_budget, town, status) on public.cc_wanted_posts to authenticated;
grant delete on public.cc_wanted_posts to authenticated;
grant select, insert, delete on public.cc_wanted_responses to authenticated;
grant select, insert, update on public.cc_donations to authenticated;
grant insert on public.cc_ratings to authenticated;
grant usage on schema public to anon, authenticated;

-- functions: lock down, then grant only what the site calls
revoke execute on all functions in schema capecycle_private from public, anon, authenticated;
grant usage on schema capecycle_private to authenticated;
grant execute on function capecycle_private.buy_now(uuid) to authenticated;
revoke execute on function public.cc_place_bid(uuid, numeric), public.cc_buy_now(uuid), public.cc_ensure_profile(), public.cc_bid_increment(numeric) from public, anon;
grant execute on function public.cc_place_bid(uuid, numeric), public.cc_buy_now(uuid), public.cc_ensure_profile(), public.cc_bid_increment(numeric) to authenticated;

-- ---------- storage: listing photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cape-cycle-photos', 'cape-cycle-photos', true, 5242880, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;

-- uploads go to listing-photos/<auth.uid()>/<file>
create policy "capecycle: upload own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'cape-cycle-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "capecycle: read photos" on storage.objects for select to anon, authenticated
  using (bucket_id = 'cape-cycle-photos');
create policy "capecycle: update own photos" on storage.objects for update to authenticated
  using (bucket_id = 'cape-cycle-photos' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'cape-cycle-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "capecycle: delete own photos" on storage.objects for delete to authenticated
  using (bucket_id = 'cape-cycle-photos' and owner_id = (select auth.uid())::text);
