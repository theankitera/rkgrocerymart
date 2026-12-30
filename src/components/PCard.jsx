import { useEffect, useRef } from 'react';
import { ProdImg } from './ProdImg';
import { calcDiscount, cardDisplayUnit, cardDisplayStock, packImageUrl, isSplitCards, ariaPackName } from '../lib/helpers';

// ── Product Card (Module 3: Tailwind restyle — same props/logic as before) ──
// wishlistIds (Set of product ids already in wishlist) + onWishlist(p) toggle
// are optional — cards outside the store (none today) simply skip the heart.
export function PCard({p,cart,addToCart,updQty,onDetail,wishlistIds,onWishlist}){
  // Multi-pack: listing par har pack ka alag card aata hai (expandPackCards
  // _searchUnit me us card ka pack bandhta hai) — card usi pack ka title/
  // unit/daam/MRP/stock/photo/kharid dikhata hai, ADD/stepper usi pack ki
  // cart line (id::label) par chalta hai aur click par detail mein wahi
  // pack selected khulta hai. Bina _searchUnit ke (purana raasta) default
  // pack dikhta hai.
  const units=(p.units&&Array.isArray(p.units))?p.units.filter(u=>u&&u.label&&!u.admin_only):null;
  const first=cardDisplayUnit(p); // is card ka pack, warna default pack
  const lineKey=(first&&!first._main)?`${p.id}::${first.label}`:p.id;
  const inC=cart.find(i=>(i.k||i.id)===lineKey);
  const displayPrice=first?(first.price??p.selling_price):p.selling_price;
  const displayUnit=first?first.label:p.unit_value;
  const displayMrp=first?first.mrp:p.original_price;
  const displayStock=cardDisplayStock(p);
  // % OFF badge dikhne wale pack ke price/mrp se bane — p.discount main
  // product ka hai, default/search pack alag ho to badge galat % bolta tha
  // (pack ka mrp hi na ho to bhi badge dikhta tha).
  const disc=calcDiscount(displayPrice,displayMrp);
  const savings=displayMrp&&displayPrice&&Number(displayMrp)>Number(displayPrice)
    ?Math.round(Number(displayMrp)-Number(displayPrice)):0;
  const oos=displayStock<=0;
  const atMax=inC&&typeof displayStock==='number'&&inC.qty>=displayStock;
  const wished=wishlistIds&&wishlistIds.has(p.id);
  // ADD payload — selected variant ke saath (App.jsx addToCart _variant padhta hai)
  const boundImg=packImageUrl(p,first); // pack ki bandhi photo, warna product ki default/main photo
  const displayName=(first&&first.title)||p.name;
  const ariaName=ariaPackName(displayName,displayUnit);
  const costPrice=(typeof window!=='undefined'&&window.__rkUnitCosts)?window.__rkUnitCosts[`${p.id}::${first?first.label:(p.unit_value||'1 pack')}`]:undefined;
  const showCost=typeof window!=='undefined'&&window.__rkCanSeeCost&&costPrice!=null&&costPrice!=='';
  // Pack ka MRP na ho to cart line mein main pack ka MRP mat daalo — card
  // koi discount nahi dikhata, lekin purana payload p.original_price le
  // leta tha, isliye cart mein jhoothi (ya ulti) bachat record hoti thi.
  // MRP na ho to old = pack price hi hai, matlab bachat 0 — dikhne jaisa.
  const addPayload=(first&&!first._main)?{...p,_variant:first.label,selling_price:first.price??p.selling_price,unit_value:first.label,original_price:first.mrp??first.price??p.selling_price,stock_quantity:displayStock,primary_image:boundImg,name:displayName}:p;
  const openDetail=()=>onDetail&&onDetail(p);
  // Keyboard focus ADD ↔ stepper badalne par na khoye: ADD dabate hi woh
  // button DOM se hatkar stepper aa jaata tha (aur quantity 1 se kam karne
  // par ulta), isliye focus body par gir jaata tha aur keyboard customer ko
  // page ke shuru se Tab karke wapas aana padta tha. Sirf keyboard click
  // (detail===0) par naye control ko focus do — mouse/touch par focus
  // zabardasti nahi lagana. Add/remove kisi wajah se na ho to pending
  // 800ms mein saaf ho jaata hai, baad ka bahari cart change focus nahi
  // chheenega.
  const addBtnRef=useRef(null);
  const minusBtnRef=useRef(null);
  const plusBtnRef=useRef(null);
  const pendingFocusRef=useRef(null);
  const pendingTimerRef=useRef(null);
  const queueFocus=(target,e)=>{
    if(e.detail!==0)return;
    pendingFocusRef.current=target;
    clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current=setTimeout(()=>{pendingFocusRef.current=null;},800);
  };
  useEffect(()=>{
    const target=pendingFocusRef.current;
    if(!target)return;
    if(target==='stepper'&&inC){
      pendingFocusRef.current=null;
      clearTimeout(pendingTimerRef.current);
      (atMax?minusBtnRef.current:plusBtnRef.current)?.focus();
    }else if(target==='add'&&!inC){
      pendingFocusRef.current=null;
      clearTimeout(pendingTimerRef.current);
      addBtnRef.current?.focus();
    }
  },[inC,atMax]);
  useEffect(()=>()=>clearTimeout(pendingTimerRef.current),[]);
  return(
    // A11y: poora card role="button" nahi hai — uske andar wishlist/ADD/
    // stepper ke asli button hain, nested interactive se screen reader
    // ulajhta tha. Card mouse/touch se clickable rehta hai; keyboard/SR ke
    // liye neeche product-naam wala asli button detail kholta hai.
    <div
      className="product-card rounded-2xl overflow-hidden cursor-pointer flex flex-col h-full"
      style={{background:'var(--card-bg)',border:'1px solid var(--border)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)'}}
      onClick={openDetail}>
      {/* Fix: overflow-hidden — image apni natural aspect-ratio se container ko
          kheench kar non-square (144x151/144x199) na bana de. Iske bina 3:4
          portrait images se cards alag-size dikhte the + detail page par
          horizontal overflow hota tha. */}
      <div className="relative aspect-square overflow-hidden" style={{background:'var(--photo-bg,#FFFFFF)'}}>
        {/* Fix #7 (preserved): no discount tag on a card already covered by the out-of-stock overlay */}
        {disc&&!oos&&(
          <span className="absolute top-2 left-2 z-10 text-white text-[10px] font-bold font-poppins px-1.5 py-0.5 rounded-md"
            style={{background:'var(--red)'}}>{disc}% OFF</span>
        )}
        {oos&&(
          <div className="absolute inset-0 z-10 flex items-center justify-center text-xs font-bold font-poppins text-white"
            style={{background:'rgba(0,0,0,0.45)'}}>Out of Stock</div>
        )}
        {/* ❤️ Wishlist heart — top-right. Guest par login modal khulta hai
            (App.jsx me onWishlist decide karta hai). stopPropagation taaki
            card ka detail-open click na chale. Dikhne mein 32px, after
            pseudo se tap area 40px — photo/layout bilkul nahi hilta. */}
        {onWishlist&&(
          <button
            aria-label={wished?`${ariaName} wishlist se hatao`:`${ariaName} wishlist mein jodo`} aria-pressed={!!wished}
            onClick={e=>{e.stopPropagation();onWishlist(p);}}
            className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full flex items-center justify-center transition-transform active:scale-90 hover:scale-110 after:absolute after:content-[''] after:-inset-1"
            style={{
              background: wished?'var(--tint-red-bg)':'var(--card-bg)',
              border:'1px solid '+ (wished?'var(--tint-red-border)':'var(--border)'),
              boxShadow:'0 2px 8px rgba(0,0,0,0.14)',
              fontSize:16,lineHeight:1,
              color: wished?'var(--tint-red-text)':'var(--gray)',
            }}>
            {/* Emoji sirf sajawat hai — button ka aria-label + aria-pressed
                asal matlab batata hai, screen reader 'red heart' na padhe */}
            <span aria-hidden="true">{wished?'❤️':'🤍'}</span>
          </button>
        )}
        {/* Photo decorative hai — naam neeche button mein padha jaata hai */}
        <ProdImg src={boundImg} alt=""/>
        {!oos&&<span className="absolute bottom-2 left-2 text-[9px] font-bold font-poppins px-1.5 py-1 rounded-md"
          style={{background:'rgba(255,255,255,0.9)',color:'var(--primary-dark)',backdropFilter:'blur(6px)'}}><span aria-hidden="true">⚡</span> Fast delivery</span>}
        {/* Sirf Admin badge photo par overlay (kharid badge jaisa pattern) —
            card ki height/responsive bilkul nahi badalta; OFF badge ho to
            uske neeche, warna upar-left. Ye card sirf role wale ko dikhta
            hai (customer ko product hi nahi milta), badge pehchan ke liye. */}
        {p.admin_only===true&&<span className={`absolute ${disc&&!oos?'top-9':'top-2'} left-2 z-10 text-[9px] font-bold font-poppins px-1.5 py-1 rounded-md whitespace-nowrap`}
          style={{background:'rgba(16,32,39,0.92)',color:'#fff'}}><span aria-hidden="true">🔒</span> Sirf Admin</span>}
        {/* Kharid badge photo par overlay — card ki height/responsive bilkul nahi badalta */}
        {showCost&&<span className="absolute bottom-2 right-2 z-10 text-[9px] font-bold font-poppins px-1.5 py-1 rounded-md whitespace-nowrap"
          style={{background:'rgba(255,243,205,0.95)',color:'#6d4c00'}}><span aria-hidden="true">🔐</span> Kharid ₹{costPrice}</span>}
      </div>
      <div className="p-2.5 flex-1 flex flex-col">
        {/* Product naam asal h3 heading hai (section ke h2 ke neeche) —
            pehle plain span tha, screen-reader customer heading
            navigation se products ke beech ja hi nahi sakta tha, har
            card ek-ek karke sunna padta tha. Button heading ke andar
            hai (heading button ke andar invalid hota hai). m-0 isliye
            ki Tailwind preflight band hai aur browser ka default h3
            margin layout badal deta — classes wahi, dikhna waisa hi. */}
        <h3 className="m-0">
          <button type="button" aria-label={`${ariaName} details dekhein`}
            onClick={e=>{e.stopPropagation();openDetail();}}
            className="text-left w-full bg-transparent p-0 cursor-pointer">
            <span className="block text-xs font-semibold font-poppins line-clamp-2 leading-snug" style={{color:'var(--dark)'}}>{displayName}</span>
          </button>
        </h3>
        <div className="text-[10px] font-poppins mt-0.5" style={{color:'var(--gray)'}}>
          {displayUnit}
          {/* Split tick wale product ke alag cards par "2 sizes" badge nahi
              (user 2026-12-11) — har card khud ek size hai. Badge sirf
              untick wale ek card par, andar options hain ye batane ke liye. */}
          {units&&units.length>1&&!isSplitCards(p)&&<span className="ml-1.5 font-bold px-1.5 py-0.5 rounded-md" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>• {units.length} sizes</span>}
        </div>
        <div className="flex items-end justify-between mt-auto pt-2 gap-1">
          <div className="min-w-0">
            {/* Kata hua MRP sirf dikhne se samajh aata tha — screen reader
                do daam ek ke baad ek bolta tha, kaun sa MRP hai pata nahi
                chalta tha. sr-only "MRP" prefix se naam saaf hai; yahi
                pattern ProductDetail (pack chip/main/sticky bar) aur
                account wishlist par bhi hai. Dikhna bilkul waisa hi. */}
            {displayMrp&&Number(displayMrp)>Number(displayPrice)&&<div className="text-[10px] line-through font-poppins" style={{color:'var(--gray)'}}><span className="sr-only">MRP </span>₹{displayMrp}</div>}
            <div className="text-sm font-extrabold font-poppins" style={{color:'var(--dark)'}}>₹{displayPrice}</div>
          </div>
          {/* Cart mein qty ho aur stock 0 ho jaaye to bhi stepper dikhe —
              pehle poora control gayab ho jaata tha, qty kam/remove sirf
              cart drawer se hota tha. Plus atMax par band rehta hai,
              minus se kam/remove hota hai. ADD sirf stock hone par. */}
          {(inC||!oos)&&(!inC
            ?<button ref={addBtnRef} onClick={e=>{e.stopPropagation();queueFocus('stepper',e);addToCart(addPayload);}}
              aria-label={`${ariaName} cart mein add karein`}
              className="flex-shrink-0 text-[11px] font-bold font-poppins px-3 py-2 rounded-lg text-white transition-transform active:scale-95"
              style={{background:'var(--primary-dark)',minHeight:32}}>ADD</button>
            :<div className="flex-shrink-0 flex items-center gap-1 rounded-lg px-1 py-0.5" style={{background:'var(--primary-light)'}} onClick={e=>e.stopPropagation()}>
              {/* Tap area: button dikhne mein 24px hi hai (card ki chaudi
                  price ke saath bandhi hai, bada karne se daam wrap hota),
                  lekin after pseudo se ungli ka area ~28x40px hai — layout
                  bilkul nahi hilta. Upar-neeche ka hissa row ke padding
                  mein aata hai, bahar wala kinara pill ke andar hi hai. */}
              <button ref={minusBtnRef} aria-label={`${ariaName} ki quantity kam karein`} onClick={e=>{if(inC.qty<=1)queueFocus('add',e);updQty(p.id,-1,null,lineKey);}}
                className="relative w-6 h-6 flex items-center justify-center font-bold text-sm bg-transparent after:absolute after:content-[''] after:-inset-y-2 after:-left-1 after:right-0" style={{color:'var(--primary-dark)'}}>−</button>
              {/* aria-live: +/- dabane par nayi quantity screen reader ko
                  khud sunai de — pehle number chup-chaap badal jaata tha,
                  announcement sirf stock-max toast par hota tha. sr-only
                  naam isliye taaki sirf "2" ki jagah product ke saath
                  quantity samajh aaye; dikhne mein number waisa hi. */}
              <span aria-live="polite" aria-atomic="true" className="text-xs font-bold font-poppins w-3 text-center" style={{color:'var(--primary-dark)'}}><span className="sr-only">{ariaName} quantity </span>{inC.qty}</span>
              {/* disabled ki jagah aria-disabled: stock-max par button disabled
                  hote hi uspar rakha keyboard focus body par gir jaata tha.
                  Click guard (!atMax) pehle jaisa hi hai. */}
              <button ref={plusBtnRef} aria-label={`${ariaName} ki quantity badhayein`} aria-disabled={!!atMax} onClick={()=>!atMax&&updQty(p.id,1,displayStock,lineKey)}
                className={`relative w-6 h-6 flex items-center justify-center font-bold text-sm bg-transparent after:absolute after:content-[''] after:-inset-y-2 after:left-0 after:-right-1 ${atMax?'opacity-40':''}`} style={{color:'var(--primary-dark)'}}>+</button>
            </div>
          )}
        </div>
        {savings>0&&<div className="text-[10px] font-semibold font-poppins mt-1" style={{color:'var(--primary-dark)'}}>You save ₹{savings}</div>}
        {atMax&&!oos&&<div className="text-[10px] font-semibold font-poppins mt-1" style={{color:'var(--red)'}}>Sirf {displayStock} stock mein hai</div>}
      </div>
    </div>
  );
}
