\set ON_ERROR_STOP 0
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','seller@x.com'),
 ('00000000-0000-0000-0000-00000000000b','bidder1@x.com'),
 ('00000000-0000-0000-0000-00000000000c','bidder2@x.com');
select count(*) as profiles_created from public.profiles;
\i supabase/seed.sql
-- act as seller
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into public.listings (id,title,category,condition,type,start_price,ends_at,pickup_town,current_bid,bid_count)
 values ('11111111-1111-1111-1111-111111111111','Adirondack chairs','furniture','good','auction',40, now()+interval '1 hour','Falmouth', 999, 50);
select 'seed-tamper blocked' as t, current_bid is null and bid_count=0 as ok from public.listings;
insert into public.listings (id,title,category,condition,type,start_price,ends_at,pickup_town)
 values ('22222222-2222-2222-2222-222222222222','Lantern','collectibles','fair','auction',30, now()+interval '60 seconds','Falmouth');
insert into public.listings (id,title,category,condition,type,price,pickup_town)
 values ('33333333-3333-3333-3333-333333333333','Table saw','tools','good','fixed',150,'East Falmouth');
select 'seller self-bid (expect error)'; select public.place_bid('11111111-1111-1111-1111-111111111111', 50);
-- bidder 1
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
select 'below start (expect error)'; select public.place_bid('11111111-1111-1111-1111-111111111111', 39);
select 'valid 40' , current_bid, bid_count from public.place_bid('11111111-1111-1111-1111-111111111111', 40);
with x as (update public.listings set current_bid=1 where id='11111111-1111-1111-1111-111111111111' returning 1) select 'bidder edit listing (expect 0 rows)', count(*) from x;
-- bidder 2
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
select 'too low 41 (expect error, min 42)'; select public.place_bid('11111111-1111-1111-1111-111111111111', 41);
select 'valid 42', current_bid, bid_count from public.place_bid('11111111-1111-1111-1111-111111111111', 42);
select 'soft close: ends in <2 min before bid' as t, ends_at < now()+interval '2 minutes' as before from public.listings where id='22222222-2222-2222-2222-222222222222';
select 'soft close after bid', ends_at >= now()+interval '119 seconds' as extended from public.place_bid('22222222-2222-2222-2222-222222222222', 30);
select 'buy now', status, buyer_id is not null from public.buy_now('33333333-3333-3333-3333-333333333333');
select 'buy again (expect error)'; select public.buy_now('33333333-3333-3333-3333-333333333333');
-- seller can't tamper after bids
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
update public.listings set current_bid=1000, ends_at=now()+interval '9 days', status='sold' where id='11111111-1111-1111-1111-111111111111';
select 'seller tamper blocked', current_bid=42 and status='active' and ends_at < now()+interval '2 hours' as ok from public.listings where id='11111111-1111-1111-1111-111111111111';
-- wanted + responses privacy
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
insert into public.wanted_posts (id,title,town) values ('44444444-4444-4444-4444-444444444444','Need a Sunfish','Mashpee');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
insert into public.wanted_responses (wanted_id,message) values ('44444444-4444-4444-4444-444444444444','I have one');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
select 'third party sees responses (expect 0)', count(*) from public.wanted_responses;
select 'counts view', response_count from public.wanted_response_counts;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
select 'poster sees responses (expect 1)', count(*) from public.wanted_responses;
-- donations
insert into public.donations (mode,cause_id,item_title) select 'proceeds', id, 'Kids bike' from public.causes limit 1;
select 'proceeds w/o cause (expect error)'; insert into public.donations (mode,item_title) values ('proceeds','Lamp');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
select 'others donations hidden (expect 0)', count(*) from public.donations;
-- ratings
insert into public.ratings (ratee_id, stars, comment) values ('00000000-0000-0000-0000-00000000000b',5,'Great');
select 'self rating (expect error)'; insert into public.ratings (ratee_id, stars) values ('00000000-0000-0000-0000-00000000000a',5);
select 'impact', * from public.impact_totals;
-- anon
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select 'anon reads listings', count(*) from public.listings;
select 'anon bid (expect error)'; select public.place_bid('11111111-1111-1111-1111-111111111111', 100);
reset role;
select 'close ended', private.close_ended_auctions();
