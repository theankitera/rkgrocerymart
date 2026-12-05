export const goLogin=()=>{ window.location.href='login.html'; };
export const goLoginForCheckout=()=>{ sessionStorage.setItem('rk_redirect','checkout'); window.location.href='login.html'; };

// {min_order} App.jsx mein Admin settings se bharta hai — hardcoded nahi
export const TICKER=['🎉 Aaj ke fresh deals — roz naye offers!','⚡ Fast delivery — 20-55 minute!','🛒 Minimum order sirf ₹{min_order}!','📱 Online payment aur COD accepted!','🥚 Farm fresh ande daily!','🍦 Ice cream aur cold drinks — thanda swaad!','🧹 Ghar ki safai ka poora saaman!'];

// ── Utility ──────────────────────────────────────────────
export const calcDiscount=(sp,op)=>op&&op>sp?Math.round((1-sp/op)*100):null;

// Card par dikhne wala pack: search wala pack, warna admin ka default pack,
// warna pehla pack. Sirf tab jab 2+ pack hon (ek pack = main product hi hai).
// PCard, "In stock only" filter aur home sections sab yahi use karte hain,
// taaki filter/home-section main product ke stock se faisla na kare jabki
// card kisi aur pack ka stock dikha raha ho (in-stock list mein Out of
// Stock card aa jaata tha, aur kharidne layak pack wala card chhup jaata tha).
export const cardDisplayUnit=(p)=>{
  const units=(p&&Array.isArray(p.units)&&p.units.length>1)?p.units:null;
  if(!units)return null;
  return units.find(u=>u&&p._searchUnit&&u.label===p._searchUnit)||units.find(u=>u&&u.default)||units[0]||null;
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
