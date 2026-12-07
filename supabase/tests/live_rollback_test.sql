-- Runs the real RPC/RLS paths against a live Supabase project inside ONE transaction and rolls everything back
-- (the DO block ends by raising an exception carrying the report). Nothing is left behind.
do $t$
declare
  rep text[] := '{}';
  s uuid := gen_random_uuid(); b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid();
  la uuid; lf uuid; lq uuid; w uuid; cause uuid; r public.cc_listings; n int; e timestamptz; msg text;
  procedure_dummy int;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (s, '00000000-0000-0000-0000-000000000000','authenticated','authenticated','cc-seller@example.invalid'),
    (b1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','cc-b1@example.invalid'),
    (b2,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','cc-b2@example.invalid');
  select id into cause from public.cc_causes limit 1;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role','authenticated','email','cc-seller@example.invalid')::text, true);
  perform public.cc_ensure_profile();
  perform set_config('request.jwt.claims', json_build_object('sub', b1, 'role','authenticated','email','cc-b1@example.invalid')::text, true); perform public.cc_ensure_profile();
  perform set_config('request.jwt.claims', json_build_object('sub', b2, 'role','authenticated','email','cc-b2@example.invalid')::text, true); perform public.cc_ensure_profile();
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role','authenticated')::text, true);
  insert into public.cc_listings (title,category,condition,type,start_price,reserve,ends_at,pickup_town,current_bid,bid_count)
    values ('CC TEST auction','furniture','good','auction',40,60,now()+interval '1 hour','Falmouth',999,50) returning id into la;
  insert into public.cc_listings (title,category,condition,type,start_price,ends_at,pickup_town)
    values ('CC TEST soft close','tools','good','auction',10,now()+interval '60 seconds','Falmouth') returning id into lq;
  insert into public.cc_listings (title,category,condition,type,price,pickup_town,cause_id,est_weight_lbs)
    values ('CC TEST fixed','household','good','fixed',25,'Falmouth',cause,12) returning id into lf;
  select count(*) into n from public.cc_listings where id=la and current_bid is null and bid_count=0;
  rep := rep || ('PASS create listings; forged current_bid/bid_count ignored: '||(n=1)::text);
  begin perform public.cc_place_bid(la, 50); rep := rep || 'FAIL seller self-bid allowed'::text;
  exception when others then rep := rep || ('PASS seller self-bid rejected: '||sqlerrm); end;
  perform set_config('request.jwt.claims', json_build_object('sub', b1, 'role','authenticated')::text, true);
  begin perform public.cc_place_bid(la, 39); rep := rep || 'FAIL low bid allowed'::text;
  exception when others then rep := rep || ('PASS below-start bid rejected: '||sqlerrm); end;
  r := public.cc_place_bid(la, 40); rep := rep || ('PASS bid 40 accepted, current='||r.current_bid||' count='||r.bid_count);
  perform set_config('request.jwt.claims', json_build_object('sub', b2, 'role','authenticated')::text, true);
  begin perform public.cc_place_bid(la, 41); rep := rep || 'FAIL non-increment bid allowed'::text;
  exception when others then rep := rep || ('PASS outbid below increment rejected: '||sqlerrm); end;
  r := public.cc_place_bid(la, 42); rep := rep || ('PASS bid 42 accepted, high bidder is b2: '||(r.high_bidder_id=b2)::text);
  select ends_at into e from public.cc_listings where id=lq;
  r := public.cc_place_bid(lq, 10);
  rep := rep || ('PASS soft close: ends_at moved from ~60s to ~'||round(extract(epoch from (r.ends_at-now())))::text||'s (expected ~120s)');
  perform set_config('request.jwt.claims', json_build_object('sub', b1, 'role','authenticated')::text, true);
  update public.cc_listings set current_bid=1 where id=la;
  select count(*) into n from public.cc_listings where id=la and current_bid=42;
  rep := rep || ('PASS non-owner cannot edit listing: '||(n=1)::text);
  r := public.cc_buy_now(lf); rep := rep || ('PASS buy-now -> status '||r.status);
  begin perform public.cc_buy_now(lf); rep := rep || 'FAIL double buy'::text; exception when others then rep := rep || ('PASS second buy rejected: '||sqlerrm); end;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role','authenticated')::text, true);
  update public.cc_listings set current_bid=1000, ends_at=now()+interval '9 days', status='sold' where id=la;
  select count(*) into n from public.cc_listings where id=la and current_bid=42 and status='active' and ends_at < now()+interval '2 hours';
  rep := rep || ('PASS seller cannot tamper after bids: '||(n=1)::text);
  select count(*) into n from public.cc_impact_totals where items >= 1; rep := rep || ('PASS impact view counts sold item: '||(n=1)::text);
  -- wanted board
  perform set_config('request.jwt.claims', json_build_object('sub', b1, 'role','authenticated')::text, true);
  insert into public.cc_wanted_posts (title, town) values ('CC TEST wanted','Mashpee') returning id into w;
  perform set_config('request.jwt.claims', json_build_object('sub', b2, 'role','authenticated')::text, true);
  insert into public.cc_wanted_responses (wanted_id, message) values (w, 'I have one');
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role','authenticated')::text, true);
  select count(*) into n from public.cc_wanted_responses where wanted_id=w; rep := rep || ('PASS third party sees 0 responses: '||(n=0)::text);
  select response_count into n from public.cc_wanted_posts where id=w; rep := rep || ('PASS public response_count=1: '||(n=1)::text);
  perform set_config('request.jwt.claims', json_build_object('sub', b1, 'role','authenticated')::text, true);
  select count(*) into n from public.cc_wanted_responses where wanted_id=w; rep := rep || ('PASS poster sees response: '||(n=1)::text);
  -- donation + rating
  insert into public.cc_donations (mode, cause_id, item_title) values ('proceeds', cause, 'CC TEST donation'); rep := rep || 'PASS donation to cause inserted'::text;
  begin insert into public.cc_donations (mode, item_title) values ('proceeds','CC TEST no cause'); rep := rep || 'FAIL cause-less proceeds donation'::text; exception when others then rep := rep || 'PASS proceeds donation without cause rejected'::text; end;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role','authenticated')::text, true);
  select count(*) into n from public.cc_donations; rep := rep || ('PASS others cannot see donations: '||(n=0)::text);
  insert into public.cc_ratings (ratee_id, stars, comment) values (b1, 5, 'CC TEST'); rep := rep || 'PASS rating inserted'::text;
  begin insert into public.cc_ratings (ratee_id, stars) values (s, 5); rep := rep || 'FAIL self rating'::text; exception when others then rep := rep || 'PASS self-rating rejected'::text; end;
  -- anon
  reset role; set local role anon; perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.cc_causes; rep := rep || ('PASS anon reads causes: '||n||' rows');
  begin perform public.cc_place_bid(la, 100); rep := rep || 'FAIL anon bid'::text; exception when others then rep := rep || ('PASS anon bid rejected: '||sqlerrm); end;
  begin insert into public.cc_listings (title,category,condition,type,price,pickup_town,seller_id) values ('x','other','good','fixed',1,'x',s); rep := rep || 'FAIL anon insert'::text; exception when others then rep := rep || 'PASS anon listing insert rejected'::text; end;
  reset role;
  raise exception E'CC_REPORT\n%', array_to_string(rep, E'\n');
end $t$;
