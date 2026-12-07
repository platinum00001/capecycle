// EXAMPLE DATA for demo mode only. Every record is flagged is_example: true and labeled in the UI.
const COLORS = { furniture:"#c9a978", outdoor:"#7fc8b8", tools:"#9aa7b5", clothing:"#d8a7a0", collectibles:"#b8a1d1", household:"#e3c77a", other:"#a3c4a0" };
export function placeholder(emoji, cat, label){
  const bg = COLORS[cat] || "#e9dcc0";
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 300'><rect width='400' height='300' fill='${bg}'/><path d='M0 250c40-20 80-20 120 0s80 20 120 0 80-20 120 0 40 20 40 20V300H0z' fill='#ffffff55'/><text x='200' y='170' font-size='110' text-anchor='middle'>${emoji}</text><text x='200' y='280' font-family='sans-serif' font-size='16' fill='#14304f' text-anchor='middle'>${label||"Example photo"}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
const H = 3600e3, D = 24*H;
export function buildSeed(now){
  const profiles = [
    { id:"u-marla", display_name:"Marla K.", town:"Falmouth", bio:"Downsizing a 40-year beach house, one treasure at a time.", is_example:true, created_at:new Date(now-200*D).toISOString() },
    { id:"u-ted", display_name:"Ted's Workshop", town:"East Falmouth", bio:"Retired carpenter. Tools tested before listing.", is_example:true, created_at:new Date(now-150*D).toISOString() },
    { id:"u-priya", display_name:"Priya S.", town:"Woods Hole", bio:"Marine lab postdoc moving every few years.", is_example:true, created_at:new Date(now-90*D).toISOString() },
    { id:"u-dan", display_name:"Dan R.", town:"Mashpee", bio:"Always hunting for kayaks and old buoys.", is_example:true, created_at:new Date(now-60*D).toISOString() },
  ];
  const causes = [
    { id:"c-pantry", name:"Upper Cape food pantry", description:"Proceeds buy fresh food for local families.", town:"Falmouth", is_example:true },
    { id:"c-beach", name:"Beach & salt-marsh cleanup crew", description:"Gloves, bags and dumpster fees for volunteer cleanups.", town:"Falmouth", is_example:true },
    { id:"c-shelter", name:"Local animal shelter", description:"Food, beds and vet care for Cape animals.", town:"Bourne", is_example:true },
    { id:"c-school", name:"Falmouth schools PTO", description:"Classroom supplies and field trips.", town:"Falmouth", is_example:true },
  ];
  const L = (o) => ({ status:"active", photos:[placeholder(o.emoji,o.category)], shipping_available:false, is_example:true,
    current_bid:null, bid_count:0, high_bidder_id:null, reserve:null, price:null, start_price:null, cause_id:null,
    created_at:new Date(now - (o.age||2)*D).toISOString(), ...o });
  const listings = [
    L({ id:"l-1", seller_id:"u-marla", emoji:"🪑", title:"Pair of white Adirondack chairs", category:"furniture", condition:"good", type:"auction", start_price:40, reserve:60, ends_at:new Date(now+26*H).toISOString(), pickup_town:"Falmouth", est_weight_lbs:50, description:"Solid cedar, repainted last spring. A little weathering on the arms. Pickup near Main St." }),
    L({ id:"l-2", seller_id:"u-dan", emoji:"🛶", title:"10 ft sit-on-top kayak with paddle", category:"outdoor", condition:"good", type:"auction", start_price:120, price:275, ends_at:new Date(now+5*H).toISOString(), pickup_town:"Mashpee", est_weight_lbs:45, description:"Stable, great for Waquoit Bay. Paddle included. Buy It Now available." }),
    L({ id:"l-3", seller_id:"u-ted", emoji:"🪚", title:"Craftsman table saw, 10 in.", category:"tools", condition:"good", type:"fixed", price:150, pickup_town:"East Falmouth", est_weight_lbs:60, description:"Runs well, new blade. Fence is true. Cash or card at pickup." }),
    L({ id:"l-4", seller_id:"u-priya", emoji:"🧥", title:"Women's rain shell, size M (Patagonia)", category:"clothing", condition:"like_new", type:"fixed", price:65, pickup_town:"Woods Hole", shipping_available:true, shipping_note:"Ships USPS for about $8", est_weight_lbs:1, description:"Worn twice. Moving and can't take it." }),
    L({ id:"l-5", seller_id:"u-marla", emoji:"⚓", title:"Vintage brass ship's lantern", category:"collectibles", condition:"fair", type:"auction", start_price:30, ends_at:new Date(now+50*H).toISOString(), pickup_town:"Falmouth", shipping_available:true, shipping_note:"Can ship, buyer pays", est_weight_lbs:6, description:"From my grandfather's catboat. Patina, original glass." }),
    L({ id:"l-6", seller_id:"u-ted", emoji:"🧰", title:"Box of hand tools (planes, chisels, clamps)", category:"tools", condition:"good", type:"auction", start_price:25, ends_at:new Date(now+3*D).toISOString(), pickup_town:"East Falmouth", est_weight_lbs:30, description:"About 20 pieces. Some rust on the clamps." }),
    L({ id:"l-7", seller_id:"u-priya", emoji:"🍳", title:"Cast iron skillet set (3)", category:"household", condition:"good", type:"fixed", price:45, pickup_town:"Woods Hole", est_weight_lbs:15, description:"Seasoned and ready to cook." }),
    L({ id:"l-8", seller_id:"u-dan", emoji:"🏖️", title:"Beach cart with balloon wheels", category:"outdoor", condition:"like_new", type:"fixed", price:90, pickup_town:"Mashpee", est_weight_lbs:20, description:"Rolls over soft sand. Folds flat." }),
    L({ id:"l-9", seller_id:"u-marla", emoji:"🛋️", title:"Free: wicker loveseat (needs cushion)", category:"furniture", condition:"fair", type:"fixed", price:0, pickup_town:"Falmouth", est_weight_lbs:35, cause_id:null, description:"Free to a good home. Curbside pickup." }),
    L({ id:"l-10", seller_id:"u-ted", emoji:"🪜", title:"Aluminum extension ladder, 24 ft", category:"tools", condition:"good", type:"fixed", price:110, pickup_town:"East Falmouth", est_weight_lbs:40, status:"sold", sold_at:new Date(now-3*D).toISOString(), description:"Sold. Thanks Falmouth!" }),
    L({ id:"l-11", seller_id:"u-priya", emoji:"🚲", title:"Kids' bike, 20 in. (proceeds to food pantry)", category:"other", condition:"good", type:"fixed", price:40, pickup_town:"Woods Hole", est_weight_lbs:22, cause_id:"c-pantry", status:"sold", sold_at:new Date(now-6*D).toISOString(), description:"Donated. Proceeds went to the food pantry." }),
    L({ id:"l-12", seller_id:"u-dan", emoji:"🎣", title:"Surf rod and reel combo", category:"outdoor", condition:"good", type:"auction", start_price:35, ends_at:new Date(now+9*H).toISOString(), pickup_town:"Mashpee", est_weight_lbs:4, description:"Great for stripers off Menauhant." }),
  ];
  const bids = [
    { id:"b-1", listing_id:"l-1", bidder_id:"u-dan", amount:40, created_at:new Date(now-20*H).toISOString() },
    { id:"b-2", listing_id:"l-1", bidder_id:"u-priya", amount:45, created_at:new Date(now-10*H).toISOString() },
    { id:"b-3", listing_id:"l-2", bidder_id:"u-ted", amount:120, created_at:new Date(now-30*H).toISOString() },
    { id:"b-4", listing_id:"l-2", bidder_id:"u-marla", amount:130, created_at:new Date(now-4*H).toISOString() },
    { id:"b-5", listing_id:"l-5", bidder_id:"u-priya", amount:30, created_at:new Date(now-2*H).toISOString() },
  ];
  for (const b of bids){ const l = listings.find(x=>x.id===b.listing_id); l.current_bid=b.amount; l.bid_count++; l.high_bidder_id=b.bidder_id; }
  const wanted = [
    { id:"w-1", user_id:"u-dan", title:"Looking for a used Sunfish sailboat", details:"Any condition, trailer a plus. Will pick up anywhere on the Upper Cape.", category:"outdoor", max_budget:600, town:"Mashpee", status:"open", is_example:true, created_at:new Date(now-1*D).toISOString() },
    { id:"w-2", user_id:"u-priya", title:"Need a twin bed frame", details:"Simple wood or metal, by end of month.", category:"furniture", max_budget:80, town:"Woods Hole", status:"open", is_example:true, created_at:new Date(now-2*D).toISOString() },
    { id:"w-3", user_id:"u-marla", title:"Wanted: glass fishing floats / buoys", details:"Decorating a porch. Old and weathered is perfect.", category:"collectibles", max_budget:null, town:"Falmouth", status:"open", is_example:true, created_at:new Date(now-4*D).toISOString() },
  ];
  const responses = [
    { id:"r-1", wanted_id:"w-2", user_id:"u-ted", message:"I have a pine twin frame in the garage, $40. East Falmouth pickup.", created_at:new Date(now-1*D).toISOString() },
  ];
  const ratings = [
    { id:"rt-1", rater_id:"u-dan", ratee_id:"u-ted", listing_id:"l-10", stars:5, comment:"Ladder exactly as described. Easy pickup.", created_at:new Date(now-2*D).toISOString() },
    { id:"rt-2", rater_id:"u-priya", ratee_id:"u-marla", listing_id:null, stars:5, comment:"Friendly and on time.", created_at:new Date(now-12*D).toISOString() },
    { id:"rt-3", rater_id:"u-marla", ratee_id:"u-priya", listing_id:"l-11", stars:4, comment:"Smooth handoff.", created_at:new Date(now-5*D).toISOString() },
  ];
  return { version:1, profiles, causes, listings, bids, wanted, responses, donations:[], ratings, session:null };
}
