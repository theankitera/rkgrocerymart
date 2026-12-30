export const goLogin=()=>{ window.location.href='login.html'; };
export const goLoginForCheckout=()=>{ try{ sessionStorage.setItem('rk_redirect','checkout'); }catch(e){/* storage band ho to bhi login page khule */} window.location.href='login.html'; };

// {min_order} App.jsx mein Admin settings se bharta hai — hardcoded nahi
export const TICKER=['🎉 Aaj ke fresh deals — roz naye offers!','⚡ Fast delivery — 20-55 minute!','🛒 Minimum order sirf ₹{min_order}!','📱 Online payment aur COD accepted!','🥚 Farm fresh ande daily!','🍦 Ice cream aur cold drinks — thanda swaad!','🧹 Ghar ki safai ka poora saaman!'];

// ── Utility ──────────────────────────────────────────────
export const calcDiscount=(sp,op)=>op&&op>sp?Math.round((1-sp/op)*100):null;

// Card par dikhne wala pack: card ke saath bandha pack (_searchUnit —
// expandPackCards har pack-card par yahi lagata hai), warna admin ka
// default pack, warna pehla pack. Sirf tab jab 2+ pack hon (ek pack =
// main product hi hai). PCard, ProductDetail ki shuruaati pack-chunav,
// "In stock only" filter aur home sections sab yahi use karte hain,
// taaki filter/home-section main product ke stock se faisla na kare jabki
// card kisi aur pack ka stock dikha raha ho (in-stock list mein Out of
// Stock card aa jaata tha, aur kharidne layak pack wala card chhup jaata tha).
export const cardDisplayUnit=(p)=>{
  const all=(p&&Array.isArray(p.units))?p.units.filter(u=>u&&u.label):[];
  // Peti/bori admin_only unit sirf detail ke multi-unit chip mein hai —
  // card par kabhi nahi, search se bhi card usi ka nahi banta.
  const units=all.filter(u=>!u.admin_only);
  if(all.length<2||!units.length)return null;
  return units.find(u=>p._searchUnit&&u.label===p._searchUnit)||units.find(u=>u.default)||units[0]||null;
};
// Multi-pack listing niyam (user, 2026-12-09): jis product ke 2+ pack
// hain, uska HAR pack har customer listing jagah (home sections, category/
// shop, search, Flash Sale/deals, featured/bestseller/new arrivals,
// related, wishlist) alag card dikhe — pehle sirf default pack ka ek card
// banta tha (search mein hi saare pack aate the). Ye ek shared helper har
// surface par product-list ko pack-cards mein badalta hai: har card par
// _searchUnit=pack label (PCard/detail usi pack ka title/daam/MRP/stock/
// photo/kharid dikhate hain, click par detail mein wahi pack selected
// khulta hai) aur _cardKey pack-wise unique. discount bhi usi pack ka —
// Flash/Deals ka faisla pack ke OFF se ho, main product ke nahi.
// Single-pack/no-unit product bilkul waisa hi rehta hai. Pehle se expand
// hua card (_searchUnit kisi pack se milta ho) dobara expand nahi hota —
// isliye search results aur pehle se expanded home sections par ye helper
// dobara lagana surakshit hai. Admin mein product ek hi rehta hai, ye
// sirf dikhne wale card badhata hai, data duplicate nahi karta.
// Split niyam (user, 2026-12-11; sudhaar 2026-12-30): Admin ke
// Multi-Unit mein "Split" checkbox hai. Tick = har pack ka alag card
// listing par; untick = ek hi card (default pack), baaki pack detail
// ke andar choose hon. Flag units[].split mein save hota hai; saved
// na ho to default tick (alag card) — Wheel 1kg/500g jaise kg pack
// bhi search aur har jagah alag-alag aayein. Sirf peti/bori/box
// (admin_only unit) alag card kabhi nahi banta, wo detail ke
// multi-unit chip mein hi rehta hai.
export const isSplitCards=(p)=>{
  const units=(p&&Array.isArray(p.units))?p.units.filter(u=>u&&u.label&&!u.admin_only):[];
  if(units.length<2)return false;
  const saved=units.find(u=>typeof u.split==='boolean');
  if(saved)return saved.split;
  return true;
};
// Pack series order (user, 2026-12-11): pack hamesha chhote se bade
// series mein dikhein — 12g (₹5) → 20g (₹10) → 50g → 100g → 200g →
// 500g. Pehle main/default pack (100g) pehle aata tha, series bigdi thi.
// Label se size parse karo: g/kg (1/2kg=500g, 1/4kg=250g), ml/L
// (1/2 L=500ml), pcs. Parse na ho ya alag-alag naap hon to daam ke
// hisab se chhota→bada. Sirf dikhne ka order badalta hai — default pack
// selection (cardDisplayUnit) aur clicked/search pack waisa hi rehta hai.
export const packSizeValue=(label)=>{
  const s=String(label||'').toLowerCase().replace(/½/g,'1/2').replace(/¼/g,'1/4').replace(/¾/g,'3/4').trim();
  const m=s.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(kg|kilogram|g|gm|gram|grams|mg|ml|l|litre|liter|litres|liters|cl|pcs|pc|piece|pieces)?/)
    ||s.match(/(\d+(?:\.\d+)?)\s*(kg|kilogram|g|gm|gram|grams|mg|ml|l|litre|liter|litres|liters|cl|pcs|pc|piece|pieces)\b/);
  if(!m)return null;
  let qty,unit;
  if(m.length===4&&m[2]&&/^\d/.test(m[2])){qty=Number(m[1])/Number(m[2]);unit=m[3];}
  else{qty=Number(m[1]);unit=m[2];}
  if(!Number.isFinite(qty)||qty<=0||!unit)return null;
  if(unit==='kg'||unit==='kilogram')return{dim:'g',val:qty*1000};
  if(unit==='g'||unit==='gm'||unit==='gram'||unit==='grams')return{dim:'g',val:qty};
  if(unit==='mg')return{dim:'g',val:qty/1000};
  if(unit==='l'||unit.startsWith('lit'))return{dim:'ml',val:qty*1000};
  if(unit==='ml')return{dim:'ml',val:qty};
  if(unit==='cl')return{dim:'ml',val:qty*10};
  return{dim:'pcs',val:qty};
};
export const sortPacks=(units)=>{
  if(!Array.isArray(units))return units;
  return units.map((u,i)=>({u,i})).sort((a,b)=>{
    const adm=(a.u&&a.u.admin_only?1:0)-(b.u&&b.u.admin_only?1:0);
    if(adm)return adm;
    const sa=packSizeValue(a.u&&a.u.label),sb=packSizeValue(b.u&&b.u.label);
    if(sa&&sb&&sa.dim===sb.dim&&sa.val!==sb.val)return sa.val-sb.val;
    const pa=Number(a.u&&a.u.price),pb=Number(b.u&&b.u.price);
    if(Number.isFinite(pa)&&Number.isFinite(pb)&&pa!==pb)return pa-pb;
    return a.i-b.i;
  }).map(x=>x.u);
};
export const expandPackCards=(list)=>{
  if(!Array.isArray(list))return[];
  return list.flatMap(p=>{
    const units=(p&&Array.isArray(p.units))?p.units.filter(u=>u&&u.label&&!u.admin_only):[];
    if(units.length<2)return[p];
    if(!isSplitCards(p))return[p];
    if(p._searchUnit&&units.some(u=>u.label===p._searchUnit))return[p];
    return sortPacks(units).map(u=>({...p,_searchUnit:u.label,_cardKey:`${p.id}::${u.label}`,discount:calcDiscount(u.price,u.mrp)}));
  });
};
// Pack ki photo: pack se bandhi image (units[].image_url) ho to wahi,
// warna product ki default/main image. Card, detail aur cart teeno yahi
// niyam rakhein — bina bandhi photo wala pack dusre pack ki photo na dikhaye.
export const packImageUrl=(p,u)=>(u&&u.image_url)||p?.primary_image||null;
// Screen-reader label ke liye naam + pack size: split-pack cards, detail
// stepper aur cart lines mein ek hi naam ke kai pack hote hain — label mein
// size na ho to button-list se chalne wala customer galat pack add/kam kar
// sakta tha (dikhne mein size alag se chhapa hai, label use override karta
// hai). Naam mein size pehle se ho (pack title) to dobara nahi jodte.
export const ariaPackName=(name,unit)=>{
  const n=String(name||'Product').trim()||'Product';
  const u=String(unit||'').trim();
  if(!u)return n;
  const norm=s=>s.toLowerCase().replace(/\s+/g,'');
  return norm(n).includes(norm(u))?n:`${n} (${u})`;
};
export const cardDisplayStock=(p)=>{
  const u=cardDisplayUnit(p);
  return u?(typeof u.stock==='number'?u.stock:p.stock_quantity):p?.stock_quantity;
};
// Card par dikhne wala daam aur % OFF bhi usi pack se — search sort aur
// home Flash/Deals pehle main product ke daam/discount se faisla karte the,
// isliye bina discount wala default pack Deals mein aa jaata tha (card par
// koi OFF badge nahi) aur discount wala pack chhoot jaata tha.
export const cardDisplayPrice=(p)=>{
  const u=cardDisplayUnit(p);
  const v=(u&&u.price!=null)?u.price:p?.selling_price;
  const n=Number(v);
  return Number.isFinite(n)?n:0;
};
export const cardDisplayDiscount=(p)=>{
  const u=cardDisplayUnit(p);
  return u?calcDiscount(u.price,u.mrp):calcDiscount(p?.selling_price,p?.original_price);
};

// ── Category emoji fallback resolver ──────────────────────
// Priority: image_url (handled by caller) → category's own icon_emoji (from DB) → generic 🛒
export const catEmoji=c=>(c&&c.icon_emoji)?c.icon_emoji:'🛒';

// Mobile number ek hi roop mein: log aksar +91 / 0 prefix ya beech mein
// space ke saath likhte/paste karte hain ("+91 98765 43210") — pehle ye
// sahi number bhi "Sahi 10-digit mobile number daalein" par ruk jaata tha,
// aur checkout par paste karne se pehle 10 ank (9198765432) kat kar galat
// number validation pass kar leta tha. Ab prefix/space hatakar asal
// 10-digit number banta hai; save/order mein wahi jaata hai.
export const normalizePhone=(v)=>{
  let d=String(v||'').replace(/\D/g,'');
  // 91 prefix 11 ank par bhi hatao: checkout/profile input controlled hai,
  // isliye 91 haath se type karne par 10 ank pure hote hi number kat jaata
  // tha (9198765432) aur aage ke ank ghuste hi nahi the — galat number
  // validation pass karke order/profile mein chala jaata tha. Paste par
  // 12 ank ek saath aate the isliye woh raasta pehle se theek tha; type
  // karne par 11va ank hi batata hai ki shuru ke 91 prefix hain (10 ank
  // wala asal 91-se-shuru mobile waisa hi rehta hai). 091 wala 13-ank
  // paste bhi yahi parivaar hai.
  if(d.length===13&&d.startsWith('091'))d=d.slice(3);
  else if((d.length===12||d.length===11)&&d.startsWith('91'))d=d.slice(2);
  else if(d.length===11&&d.startsWith('0'))d=d.slice(1);
  return d;
};
// Type/paste karte samay ke liye: poora +91/0 wala number ek saath aaye to
// prefix hat jaye, 10 se zyada ank na badhein.
export const phoneInputValue=(v)=>normalizePhone(v).slice(0,10);

// Naam mein kam se kam ek akshar hona chahiye (Latin ya Devanagari, koi bhi
// bhasha) — checkout/profile par naam jaanch sirf khaali-na-hona dekhti thi,
// isliye "123" ya "..." jaisa naam bhi pass hokar order/profile mein chala
// jaata tha aur delivery par pehchan hi nahi banti thi. Mobile/pincode/
// email par sakht jaanch pehle se hai, naam par ye reh gayi thi. Asal naam
// (Ankit, अंकित, A. Kumar, Md. Salim) bilkul waise hi pass hote hain.
export const isValidPersonName=(v)=>/\p{L}/u.test(String(v||''));
// City/landmark mein bhi kam se kam ek akshar zaroori hai — address jaanch
// sirf khaali-na-hona dekhti thi, isliye city="123" ya landmark="..." bhi
// save hokar order ke saath chala jaata tha aur delivery wala jagah pehchan
// hi nahi paata tha. Line1 (makaan no.) par ye jaanch nahi hai kyunki wahan
// sirf number wala pata ho sakta hai. Asal city/landmark (Jaunpur, जौनपुर,
// "Bus Stand ke paas", "NH-31 ke paas") bilkul waise hi pass hote hain.
export const isValidPlaceText=isValidPersonName;
