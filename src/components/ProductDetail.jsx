import { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, Star } from 'lucide-react';
import { ProdImg } from './ProdImg';
import { PCard } from './PCard';
import { SkelCard } from './Skeletons';
import { useProducts } from '../hooks/dataHooks';
import { supabase } from '../lib/supabaseClient';
import { calcDiscount, cardDisplayUnit, expandPackCards, packImageUrl, sortPacks, ariaPackName } from '../lib/helpers';

// ── Product Detail Page (Module 5: Tailwind restyle — same product-fetch,
//    add-to-cart, and stock-guard logic as before. Only new *data* usage is
//    "related products", which reuses the exact same useProducts(categoryId)
//    hook the Shop page already calls elsewhere — no new query shape. ──
// Gallery images build karta hai: sort_order se sorted, phir admin ka ⭐ DEFAULT
// image PEHLI position par (taaki overview me default image pehli dikhe — beech me
// nahi). Baaki images apne sorted order me hi rehti hain (thumbnails/swipe).
function buildGalleryImages(product){
  const imgs=product.images&&product.images.length
    ?[...product.images].sort((a,b)=>(a.sort_order||0)-(b.sort_order||0))
    :(product.primary_image?[{image_url:product.primary_image,is_default:true,sort_order:0}]:[]);
  if(imgs.length<2) return imgs;
  const defIdx=imgs.findIndex(i=>i.is_default);
  if(defIdx>0){
    const def=imgs.splice(defIdx,1)[0];
    imgs.unshift(def); // default ko front par
  }
  return imgs;
}

export function ProductDetail({product,cart,addToCart,updQty,onBack,onDetail,wishlistIds,onWishlist,priceAlerts,onToggleAlert,openLogin}){
  // BUG FIX: overview HAMESHA admin ke ⭐ DEFAULT image se start hoti hai —
  // buildGalleryImages default ko pehli position par rakhti hai (isliye selImg 0).
  // Example: 'लहसुन' ke 6 images hain, default sort position 3 par thi → pehle
  // beech wali dikhti thi. Ab default pehli dikhti hai, baaki sorted order me.
  const [selImg,setSelImg]=useState(0);
  // Multi-unit (2026-08): products.units = [{label,price,mrp,stock}]. Chips se
  // unit choose hota hai — selected unit ki price/stock/add-use hoti hai.
  // Sirf 2+ pack hon tabhi variant mana jaata hai (card/wishlist/assistant ka
  // yahi niyam hai): ek hi pack ho to woh main product hi hai, variant line
  // (id::label) banane se card se add ki gayi line (sirf id) se alag dusri
  // cart line ban jaati thi aur card par quantity bhi nahi dikhti thi.
  // Pack chips series mein (chhota→bada, user 2026-12-11); selected pack
  // clicked/default hi rehta hai, sirf chips ka order badalta hai.
  const units=(product.units&&Array.isArray(product.units)&&product.units.length>1)?sortPacks(product.units):null;
  // Clicked pack-card ka pack (_searchUnit) hi shuruaat mein selected —
  // cardDisplayUnit wahi pack deta hai jo card dikha raha tha; bina uske
  // (ad strip jaisa raasta) admin ka default pack. Baaki pack chips se
  // switch karke chune ja sakte hain.
  const [selUnit,setSelUnit]=useState(()=>{if(!units)return 0;const i=units.indexOf(cardDisplayUnit(product));return i>=0?i:0;});
  const sel=units&&units[selUnit]?units[selUnit]:null;
  const lineKey=(sel&&!sel._main)?`${product.id}::${sel.label}`:product.id;
  const inC=cart.find(i=>(i.k||i.id)===lineKey);
  const price=sel?(sel.price??product.selling_price):product.selling_price;
  const mrp=sel?sel.mrp:product.original_price;
  const unitLabel=sel?sel.label:product.unit_value;
  const ariaName=ariaPackName((sel&&sel.title)||product.name,unitLabel);
  const stockQty=sel?(typeof sel.stock==='number'?sel.stock:product.stock_quantity):product.stock_quantity;
  // % OFF badge selected pack ke price/mrp se bane — product.discount main
  // product ka hai, dusra pack chune par badge galat % bolta tha.
  const disc=calcDiscount(price,mrp);
  const oos=stockQty<=0;
  const atMax=inC&&typeof stockQty==='number'&&inC.qty>=stockQty;
  // Card wala hi niyam: bachat round karke dikhao — decimal daam par
  // bina round ke "Save ₹20.010000000000005" jaisa float kachra dikhta tha.
  const savings=mrp&&price&&Number(mrp)>Number(price)?Math.round(Number(mrp)-Number(price)):0;
  // Pack ka MRP na ho to cart line mein main pack ka MRP mat daalo (card
  // jaisa hi niyam) — detail koi discount nahi dikhata, purana payload
  // product.original_price lekar cart mein jhoothi/ulti bachat daal deta
  // tha. MRP na ho to old = pack price, bachat 0.
  const addPayload=(sel&&!sel._main)?{...product,_variant:sel.label,selling_price:sel.price??product.selling_price,unit_value:sel.label,original_price:sel.mrp??sel.price??product.selling_price,stock_quantity:stockQty,primary_image:packImageUrl(product,sel),name:sel.title||product.name,admin_only:(sel.admin_only||product.admin_only)||undefined}:product;
  const titleRef=useRef(null); // mount par focus yahan — neeche effect dekho
  const touchStartX=useRef(null);
  const touchStartY=useRef(null);
  const isDragging=useRef(false);

  // BUG FIX (safety net): kuch flows (purane data, kisi dusre page se click)
  // product.images nahi bhejte — sirf primary_image. Agar images khaali ho to
  // primary_image se ek single-image gallery bana do, taaki detail page par
  // kabhi bhi image missing na dikhe (🛒 placeholder). Default image front par.
  const galleryBase=buildGalleryImages(product);
  // Unit se bind photo gallery me na ho to jod do, taaki slide ho sake
  const boundUrls=(Array.isArray(product.units)?product.units:[]).map(u=>u&&u.image_url).filter(Boolean);
  const images=[...galleryBase,...boundUrls.filter(url=>!galleryBase.some(i=>i.image_url===url)).map((url,i)=>({image_url:url,sort_order:100+i}))];
  const mainSrc=images[selImg]?.image_url||null;
  // Pack badle (ya clicked pack ke saath detail khule) to photo bhi usi
  // pack ki bandhi photo par slide ho; bandhi photo na ho to product ki
  // default/main photo par wapas — pehle bina-photo wale pack par pichhle
  // pack ki bandhi photo hi dikhti rehti thi. Default photo gallery mein
  // pehli hai (buildGalleryImages); gallery hi na ho (sirf dusre packs ki
  // bandhi photos hon) to koi photo nahi — dusre pack ki photo fallback
  // nahi banti.
  useEffect(()=>{
    const url=packImageUrl(product,sel);
    const idx=url?images.findIndex(i=>i.image_url===url):-1;
    if(idx>=0)setSelImg(idx);
    else setSelImg(galleryBase.length?0:-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[selUnit]);
  const alerted=priceAlerts&&priceAlerts.includes(product.id);

  // 📤 Product share — khule product ko ghar-walon/WhatsApp par bhejne ka
  // raasta hi nahi tha; customer ko naam yaad karke batana padta tha aur
  // dusra banda phir search mein dhoondhta tha. Ab share sheet khulti hai
  // (na ho to link copy ho jaata hai), text mein chuna hua pack + usi ka
  // daam hai, aur link ?q=<naam> hai — khulte hi shop search mein wahi
  // product dikhta hai (App.jsx deep-link). Daam customer ko dikhne wala
  // hi hai, kharid kabhi nahi jaata.
  const [shareMsg,setShareMsg]=useState(null);
  const handleShare=async()=>{
    const displayName=(sel&&!sel.admin_only&&sel.title)||product.name;
    const text=(sel&&sel.admin_only)?`${product.name} — ₹${product.selling_price} mein RK Grocery Mart par!`:`${displayName}${unitLabel?` (${unitLabel})`:''} — ₹${price} mein RK Grocery Mart par!`;
    const url=`${window.location.origin}/?q=${encodeURIComponent(product.name)}`;
    if(navigator.share){
      try{await navigator.share({title:'RK Grocery Mart',text,url});setShareMsg(null);return;}
      catch(e){if(e&&e.name==='AbortError')return;/* share sheet fail — neeche copy wala raasta */}
    }
    try{
      if(!navigator.clipboard?.writeText)throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setShareMsg('Link copy ho gaya — jahan chahein bhej dein');
    }catch(e){
      setShareMsg('Copy nahi ho paya — product ka naam search karke bhej dein');
    }
  };

  // Component is remounted (via key={product.id} at the call site) whenever a
  // different product is opened — e.g. from "Related products" below — so
  // this just scrolls back to the top on that fresh mount.
  // A11y: sirf scroll kaafi nahi tha — card ka naam-button dabane par wo
  // unmount ho jaata hai aur keyboard focus <body> par gir jaata tha;
  // screen-reader customer ko naya product khula hi nahi pata chalta tha,
  // Tab dabakar poora header/nav ghoomna padta tha. Ab focus product naam
  // wale h1 par jaata hai (tabIndex -1, Tab order mein nahi aata) —
  // screen reader naam sunata hai, agla Tab gallery/back par. Mouse click
  // par dikhne mein koi farak nahi (heading par ring nahi aati).
  useEffect(()=>{ window.scrollTo(0,0); titleRef.current?.focus({preventScroll:true}); },[]);

  // Related products: same category, same useProducts() hook already used by
  // the Shop page — no new backend query shape, just a different call site.
  const {products:relatedRaw,loading:relatedLoading,error:relatedError,refetch:refetchRelated}=useProducts({categoryId:product.category_id,pageSize:9});
  const related=expandPackCards((relatedRaw||[]).filter(p=>p.id!==product.id).slice(0,8)); // related ke har product ke saare pack alag card

  // ── Customer Reviews (list + submit) ───────────────────────────────
  const [reviews,setReviews]=useState([]);
  const [rvTotal,setRvTotal]=useState(null); // kul approved reviews (list sirf naye 20)
  // Review draft isi tab ke sessionStorage mein, per-product: likha hua
  // review sirf React state tha — guest review likhkar bheje to login
  // modal khulta hai, wahan se "Bhool gaye?"/Terms par jaaye, galti se
  // Back dab jaaye (ab Back detail band karta hai), related product
  // khul jaaye ya page reload ho jaaye to poora likha review aur star
  // rating gayab ho jaata tha, dobara shuru se likhna padta tha. Ab
  // draft wapas aata hai; safal bhejne ya comment khaali karne par
  // draft saaf ho jaata hai. sessionStorage hai isliye tab band hote
  // hi draft bhi khatm — dusre customer ko nahi dikhta. Kharab/
  // purana data mile to chup-chaap khaali form, rating 1–5 mein bandha.
  const rvDraftKey=`rk_review_draft_${product.id}`;
  const [rvDraft]=useState(()=>{
    try{
      const d=JSON.parse(sessionStorage.getItem(rvDraftKey)||'null');
      if(d&&typeof d.comment==='string'&&d.comment){
        const r=Math.round(Number(d.rating));
        return {rating:r>=1&&r<=5?r:5,comment:d.comment.slice(0,1000)};
      }
    }catch(e){/* storage band/kharab — khaali form pehle jaisa */}
    return null;
  });
  const [rvRating,setRvRating]=useState(rvDraft?rvDraft.rating:5);
  const [rvComment,setRvComment]=useState(rvDraft?rvDraft.comment:'');
  useEffect(()=>{
    try{
      if(rvComment)sessionStorage.setItem(rvDraftKey,JSON.stringify({rating:rvRating,comment:rvComment.slice(0,1000)}));
      else sessionStorage.removeItem(rvDraftKey);
    }catch(e){/* storage band ho to draft sirf state mein rahega */}
  },[rvDraftKey,rvRating,rvComment]);
  const [rvSending,setRvSending]=useState(false);
  const rvBusyRef=useRef(false); // double-click guard — state update se pehle dusra click bhi ruk jaye
  const [rvMsg,setRvMsg]=useState(null); // {ok,text} — submit ka success/error feedback
  const [rvLoading,setRvLoading]=useState(true);
  const [rvLoadError,setRvLoadError]=useState(false);
  const rvLoadSeqRef=useRef(0);
  const loadReviews=useCallback(async (pid)=>{
    // Sirf sabse naye load ka result lage: Retry/submit-ke-baad wala reload
    // dheeme purane load se pehle pura ho jaaye to purana result nayi list
    // ko overwrite kar deta tha aur loading bhi pehle band ho jaati thi.
    const seq=++rvLoadSeqRef.current;
    setRvLoading(true);
    try{
      // count:'exact' — list naye 20 tak seemit hai, lekin heading mein
      // kul approved count dikhna chahiye; pehle 20 se zyada review hon
      // to bhi heading (20) hi bolti thi.
      const {data,error,count}=await supabase.from('reviews')
        .select('customer_name,rating,comment,admin_reply,created_at',{count:'exact'})
        .eq('product_id',pid).eq('status','approved')
        .order('created_at',{ascending:false}).limit(20);
      if(seq!==rvLoadSeqRef.current)return;
      // Load fail par jhootha "Abhi koi review nahi (0)" mat dikhao aur
      // pehle se dikh rahe reviews bhi mat mitao — error alag se batao.
      if(error){ setRvLoadError(true); return; }
      setReviews(data||[]);
      setRvTotal(typeof count==='number'?count:(data||[]).length);
      setRvLoadError(false);
    }catch(_){ if(seq===rvLoadSeqRef.current)setRvLoadError(true); }
    finally{ if(seq===rvLoadSeqRef.current)setRvLoading(false); }
  },[]);
  useEffect(()=>{ loadReviews(product.id); },[product.id,loadReviews]);

  const submitReview=async ()=>{
    // Guard sabse pehle: pehle rvSending session-check ke BAAD lagta tha,
    // isliye dheeme network par double-click se ek hi review do baar
    // insert ho jaata tha (admin ke paas duplicate pending reviews).
    if(rvBusyRef.current)return;
    const text=rvComment.trim();
    if(text.length<3){ setRvMsg({ok:false,text:'Kam se kam 3 akshar likhein, phir review bhejein.'}); return; }
    rvBusyRef.current=true;
    setRvSending(true);
    setRvMsg(null);
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.user){ setRvMsg({ok:false,text:'Review bhejne ke liye pehle login karein.'}); openLogin?.(); return; }
      const meta=session.user.user_metadata||{};
      const {error}=await supabase.from('reviews').insert({
        product_id:product.id,
        user_id:session.user.id,
        customer_name:meta.name||session.user.email?.split('@')[0]||'Customer',
        rating:rvRating,
        comment:text,
        status:'pending',
      });
      if(error){ setRvMsg({ok:false,text:'Review nahi bheja gaya — dobara try karein.'}); return; }
      setRvMsg({ok:true,text:'Dhanyavaad! Review bhej diya gaya — admin approval ke baad public dikhega.'});
      setRvComment(''); // draft bhi saaf — effect khaali comment par hata deta hai
      setTimeout(()=>loadReviews(product.id),2500);
    }catch(_){
      setRvMsg({ok:false,text:'Review nahi bheja gaya — dobara try karein.'});
    }finally{
      rvBusyRef.current=false;
      setRvSending(false);
    }
  };

  // Touch (mobile)
  function handleTouchStart(e){
    touchStartX.current=e.touches[0].clientX;
    touchStartY.current=e.touches[0].clientY;
  }
  function handleTouchEnd(e){
    if(touchStartX.current===null)return;
    const dx=e.changedTouches[0].clientX-touchStartX.current;
    const dy=e.changedTouches[0].clientY-touchStartY.current;
    if(Math.abs(dx)>Math.abs(dy)&&Math.abs(dx)>40){
      // selImg -1 ho sakta hai (selected pack ki photo nahi, sirf dusre
      // packs ki bandhi photos hain) — clamp bina prev -2 le jaata tha.
      if(dx<0&&selImg<images.length-1)setSelImg(s=>Math.min(images.length-1,s+1));
      else if(dx>0&&selImg>0)setSelImg(s=>Math.max(0,s-1));
    }
    touchStartX.current=null;touchStartY.current=null;
  }
  // Mouse (laptop/desktop)
  function handleMouseDown(e){
    touchStartX.current=e.clientX;
    touchStartY.current=e.clientY;
    isDragging.current=true;
  }
  function handleMouseUp(e){
    if(!isDragging.current)return;
    isDragging.current=false;
    if(touchStartX.current===null)return;
    const dx=e.clientX-touchStartX.current;
    const dy=e.clientY-touchStartY.current;
    if(Math.abs(dx)>Math.abs(dy)&&Math.abs(dx)>40){
      // selImg -1 ho sakta hai (selected pack ki photo nahi, sirf dusre
      // packs ki bandhi photos hain) — clamp bina prev -2 le jaata tha.
      if(dx<0&&selImg<images.length-1)setSelImg(s=>Math.min(images.length-1,s+1));
      else if(dx>0&&selImg>0)setSelImg(s=>Math.max(0,s-1));
    }
    touchStartX.current=null;touchStartY.current=null;
  }
  function handleMouseLeave(){
    isDragging.current=false;
    touchStartX.current=null;touchStartY.current=null;
  }

  // Component nahi, seedha JSX dene wala function: component render ke
  // andar define hone se har render par naya component type banta tha,
  // isliye quantity +/- dabate hi (ya review load jaise kisi re-render
  // par) stepper button DOM se hatkar dobara banta tha aur keyboard
  // focus kho jaata tha — keyboard se quantity do baar badhana ho to
  // har baar Tab karke wapas aana padta tha. Function call se element
  // type (div/button) wahi rehta hai, DOM node aur focus bane rehte hain.
  // Keyboard focus ADD <-> stepper badalne par na khoye (PCard/cart jaisa):
  // ADD dabate hi woh button DOM se hatkar stepper aa jaata tha, quantity
  // 1 se kam karne par ulta, aur stock-max par plus disabled hote hi focus
  // body par gir jaata tha. Sirf keyboard click (detail===0) par usi
  // variant (desktop/mobile — dono DOM mein hain, ek CSS se chhupa hai) ke
  // naye control ko focus do; mouse/touch par koi badlav nahi. Add/remove
  // na ho to pending 800ms mein saaf, bahari cart change focus nahi chheenega.
  const addBtnRefs=useRef({});
  const minusBtnRefs=useRef({});
  const plusBtnRefs=useRef({});
  const pendingFocusRef=useRef(null);
  const pendingTimerRef=useRef(null);
  const queueFocus=(target,variant,e)=>{
    if(e.detail!==0)return;
    pendingFocusRef.current={target,variant};
    clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current=setTimeout(()=>{pendingFocusRef.current=null;},800);
  };
  useEffect(()=>{
    const pending=pendingFocusRef.current;
    if(!pending)return;
    if(pending.target==='stepper'&&inC){
      pendingFocusRef.current=null;
      clearTimeout(pendingTimerRef.current);
      (atMax?minusBtnRefs.current[pending.variant]:plusBtnRefs.current[pending.variant])?.focus();
    }else if(pending.target==='add'&&!inC){
      pendingFocusRef.current=null;
      clearTimeout(pendingTimerRef.current);
      addBtnRefs.current[pending.variant]?.focus();
    }
  },[inC,atMax]);
  useEffect(()=>()=>clearTimeout(pendingTimerRef.current),[]);
  const renderAddToCartControl=(full,variant)=>(
    inC
      ?<div className={`flex items-center rounded-xl overflow-hidden flex-shrink-0 ${full?'flex-1':''}`} style={{border:'2px solid var(--primary)'}}>
        <button ref={el=>{minusBtnRefs.current[variant]=el;}} aria-label={`${ariaName} ki quantity kam karein`} onClick={e=>{if(inC.qty<=1)queueFocus('add',variant,e);updQty(product.id,-1,null,lineKey);}}
          className="w-11 h-11 flex items-center justify-center text-white flex-shrink-0" style={{background:'var(--primary-dark)'}}>
          <Minus aria-hidden="true" size={17}/>
        </button>
        {/* aria-live: +/- par nayi quantity screen reader ko sunai de
            (PCard/cart drawer jaisa hi). Desktop/mobile dono stepper
            mounted hain lekin ek display:none rehta hai, isliye
            announcement do baar nahi hoga. */}
        <span aria-live="polite" aria-atomic="true" className="flex-1 text-center font-extrabold font-poppins text-base" style={{color:'var(--dark)'}}><span className="sr-only">{ariaName} quantity </span>{inC.qty}</span>
        {/* disabled ki jagah aria-disabled: stock-max par disabled hote hi
            keyboard focus body par gir jaata tha. Click guard waisa hi. */}
        <button ref={el=>{plusBtnRefs.current[variant]=el;}} aria-label={`${ariaName} ki quantity badhayein`} aria-disabled={!!atMax} onClick={()=>!atMax&&updQty(product.id,1,stockQty,lineKey)}
          className={`w-11 h-11 flex items-center justify-center text-white flex-shrink-0 ${atMax?'opacity-40':''}`} style={{background:'var(--primary-dark)'}}>
          <Plus aria-hidden="true" size={17}/>
        </button>
      </div>
      :<button ref={el=>{addBtnRefs.current[variant]=el;}} onClick={e=>{queueFocus('stepper',variant,e);addToCart(addPayload);}}
        className={`font-bold font-poppins text-white rounded-xl px-6 py-3.5 flex items-center justify-center gap-2 ${full?'flex-1':''}`}
        style={{background:'linear-gradient(135deg, var(--primary), var(--primary-dark))',color:'var(--on-primary)'}}>
        <span aria-hidden="true">🛒</span> Cart Mein Add Karo
      </button>
  );

  return(
    // pb-32 (128px) mobile: sticky add-to-cart bar (bottom:70px+bar height)
    // 'Aapko Ye Bhi Pasand Aa Sakta Hai' ke aakhri cards ko kabhi na chhupaye.
    // Desktop (md): normal pb-8 — wahan sticky bar hidden hai.
    <div className="max-w-site mx-auto px-2 md:px-8 pt-4 pb-32 md:pb-8">
      <button onClick={onBack} className="relative flex items-center gap-1 text-sm font-poppins font-semibold mb-3 after:absolute after:content-[''] after:-inset-y-2.5 after:-inset-x-1" style={{color:'var(--gray)'}}>
        <ChevronLeft aria-hidden="true" size={16}/> Wapas Jao
      </button>

      <div className="grid md:grid-cols-2 gap-6 md:gap-10">
        {/* ── Gallery ── */}
        {/* Fix: grid child par min-w-0 (Tailwind default 'auto' nahi) — warna
            image ki intrinsic sizing grid track ko 440px tak kheench deti thi
            (grid 358px hota hua bhi), jisse detail page mobile par horizontal
            overflow hota tha aur poori page shrink ho jaati thi. */}
        <div className="min-w-0">
          <div className="relative aspect-square rounded-2xl overflow-hidden select-none"
            style={{background:'var(--photo-bg,#FFFFFF)',border:'1.5px solid var(--border)'}}
            onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}
            onMouseDown={handleMouseDown} onMouseUp={handleMouseUp} onMouseLeave={handleMouseLeave}>
            {/* Gallery image badalne par screen-reader ko koi feedback
                nahi milta tha — alt har image par sirf product naam tha
                aur arrow/thumbnail dabane ke baad kaunsi image khuli hai
                (kitni mein se kaunsi) pata hi nahi chalta tha. Ab alt mein
                position hai aur sr-only live region wahi announce karta
                hai; selImg -1 (pack photo na ho) par pehli position
                gin-te hain taaki 'image 0' na bole. Dikhna waisa hi. */}
            <ProdImg src={mainSrc} alt={images.length>1?`${product.name} — image ${Math.max(selImg,0)+1} of ${images.length}`:product.name} eager thumbWidth={1080} className={oos?'grayscale':''}/>
            {images.length>1&&<span className="sr-only" role="status" aria-live="polite">{product.name} image {Math.max(selImg,0)+1} of {images.length}</span>}
            {disc&&!oos&&(
              <span className="absolute top-3 left-3 text-white text-xs font-bold font-poppins px-2.5 py-1 rounded-lg" style={{background:'var(--red)'}}>{disc}% OFF</span>
            )}
            {oos&&(
              <div className="absolute inset-0 flex items-center justify-center" style={{background:'rgba(0,0,0,0.45)'}}>
                <span className="bg-white text-sm font-bold font-poppins px-3 py-1.5 rounded-lg" style={{color:'var(--dark)'}}>Out of Stock</span>
              </div>
            )}
            {images.length>1&&(<>
              {/* disabled ki jagah aria-disabled: kinare wali image par pahunchte
                  hi arrow disabled hokar keyboard focus body par gira deta tha.
                  Click guard waisa hi, dikhna bhi waisa hi (opacity-25). */}
              <button aria-label="Pichli image" aria-disabled={selImg<=0} onClick={()=>{if(selImg>0)setSelImg(s=>Math.max(0,s-1));}}
                className={`absolute top-1/2 left-2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-white after:absolute after:content-[''] after:-inset-1 ${selImg<=0?'opacity-25':''}`}
                style={{background:'rgba(0,0,0,0.45)'}}><ChevronLeft aria-hidden="true" size={18}/></button>
              <button aria-label="Agli image" aria-disabled={selImg>=images.length-1} onClick={()=>{if(selImg<images.length-1)setSelImg(s=>Math.min(images.length-1,s+1));}}
                className={`absolute top-1/2 right-2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-white after:absolute after:content-[''] after:-inset-1 ${selImg>=images.length-1?'opacity-25':''}`}
                style={{background:'rgba(0,0,0,0.45)'}}><ChevronRight aria-hidden="true" size={18}/></button>
            </>)}
          </div>

          {images.length>1&&(
            <div className="flex gap-2 mt-3 overflow-x-auto scrollbar-hide">
              {images.map((img,i)=>(
                <button key={img.id||i} onClick={()=>setSelImg(i)} aria-label={`${product.name} image ${i+1} of ${images.length}`} aria-current={selImg===i?'true':undefined}
                  className="w-14 h-14 rounded-xl overflow-hidden flex-shrink-0"
                  style={{border:`2px solid ${selImg===i?'var(--primary)':'var(--border)'}`}}>
                  {/* thumbnails: fixed h-14 + overflow-hidden — portrait images yahan bhi
                      container ko nahi kheench sakti */}
                  <div className="w-full h-full"><ProdImg src={img.image_url} alt="" thumbWidth={160}/></div>
                </button>
              ))}
            </div>
          )}

          {/* Trust badges — desktop only */}
          <div className="hidden md:grid grid-cols-3 gap-3 mt-6">
            {[{i:'⚡',t:'Fast delivery'},{i:'🌿',t:'100% Fresh guarantee'},{i:'↩️',t:'Easy returns'}].map((b,i)=>(
              <div key={i} className="flex flex-col items-center text-center gap-1.5 rounded-xl p-3" style={{background:'var(--card-bg)',border:'1px solid var(--border)'}}>
                <span className="text-lg" aria-hidden="true">{b.i}</span>
                <p className="text-[11px] font-poppins leading-tight" style={{color:'var(--gray)'}}>{b.t}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── Info ── */}
        <div className="min-w-0">
          {product.categories&&<div className="text-[11px] font-bold font-poppins uppercase tracking-wide mb-1.5" style={{color:'var(--primary)'}}>{product.categories.name}</div>}
          <h1 ref={titleRef} tabIndex={-1} className="text-xl md:text-2xl font-extrabold font-poppins leading-snug focus:outline-none" style={{color:'var(--dark)'}}>{(sel&&sel.title)||product.name}</h1>
          {product.admin_only===true&&<div className="mt-1.5"><span className="inline-block text-[10px] font-bold font-poppins px-2 py-1 rounded-md" style={{background:'rgba(16,32,39,0.92)',color:'#fff'}}><span aria-hidden="true">🔒</span> Sirf Admin — customer ko nahi dikhta</span></div>}
          <div className="text-xs font-poppins mt-1" style={{color:'var(--gray)'}}>{unitLabel}</div>
          {typeof window!=='undefined'&&window.__rkCanSeeCost&&window.__rkUnitCosts&&(()=>{const c=window.__rkUnitCosts[`${product.id}::${sel?sel.label:(product.unit_value||'1 pack')}`]??(sel&&sel._petiProductId?window.__rkUnitCosts[`${sel._petiProductId}::${sel._petiUnitLabel||'1 pack'}`]:undefined);return c!=null?<div className="text-xs font-bold font-poppins mt-1" style={{color:'#6d4c00'}}><span aria-hidden="true">🔐</span> Kharid price: ₹{c}</div>:null;})()}

          {/* Unit selector — multi-unit products ke liye chips */}
          {units&&units.length>1&&(
            <div className="mt-4">
              <div id="pdp-pack-label" className="text-xs font-bold font-poppins mb-2" style={{color:'var(--gray)'}}>Size / Pack chunein:</div>
              {/* Radiogroup: pack ek-hi-chuna-jaata-hai wala chunav hai, alag-alag
                  toggle button nahi — screen reader ab "radio button, 2 of 4,
                  checked" bolta hai. Roving tabindex: Tab se sirf chuna hua
                  pack aata hai, baaki Arrow keys se (neeche handler). */}
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="pdp-pack-label">
                {units.map((u,i)=>{
                  const uStock=typeof u.stock==='number'?u.stock:product.stock_quantity;
                  const active=i===selUnit;
                  const uOos=uStock<=0;
                  // aria-disabled (disabled nahi): out-of-stock pack keyboard
                  // Tab se bilkul skip ho jaata tha — keyboard/screen-reader
                  // customer ko pata hi nahi chalta tha ki ye size hai bhi
                  // aur uska daam kya hai. Ab focus hota hai aur "Out of
                  // stock" padha jaata hai; click guard selection rokta hai,
                  // isliye OOS pack chuna ab bhi nahi ja sakta.
                  return(
                    <button key={i} type="button" role="radio" aria-checked={active} tabIndex={active?0:-1} aria-disabled={uOos} onClick={()=>{if(!uOos)setSelUnit(i);}}
                      onKeyDown={(e)=>{
                        // Arrow/Home/End: agla uplabdh pack chuno + focus wahi
                        // le jao (radiogroup ka aam keyboard vyavhaar). OOS pack
                        // skip hote hain — click guard ki tarah chune nahi ja sakte.
                        const keys=['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'];
                        if(!keys.includes(e.key))return;
                        e.preventDefault();
                        const n=units.length;
                        const oos=(j)=>{const s=typeof units[j].stock==='number'?units[j].stock:product.stock_quantity;return s<=0;};
                        let j=i;
                        if(e.key==='Home'){j=0;while(j<n&&oos(j))j++;}
                        else if(e.key==='End'){j=n-1;while(j>=0&&oos(j))j--;}
                        else{const d=(e.key==='ArrowRight'||e.key==='ArrowDown')?1:-1;for(let k=0;k<n;k++){j=(j+d+n)%n;if(!oos(j))break;}}
                        if(j<0||j>=n||oos(j))return;
                        setSelUnit(j);
                        const grp=e.currentTarget.closest('[role="radiogroup"]');
                        const btn=grp&&grp.children[j];
                        if(btn)btn.focus();
                      }}
                      className={`rounded-xl px-3.5 py-2 text-left transition-all ${uOos?'opacity-45 cursor-not-allowed':''}`}
                      style={active
                        ?{background:'var(--primary-dark)',color:'#fff',boxShadow:'0 4px 12px rgba(211,47,47,0.3)'}
                        :{background:'var(--light)',color:'var(--dark)',border:'1.5px solid var(--border)'}}>
                      <div className="text-xs font-extrabold font-poppins">{u.label}</div>
                      <div className="text-[11px] font-bold font-poppins" style={{color:active?'rgba(255,255,255,0.9)':'var(--primary)'}}>
                        ₹{u.price}{!u.admin_only&&u.mrp&&u.mrp>u.price?<span className="line-through ml-1 font-normal" style={{color:active?'rgba(255,255,255,0.7)':'var(--gray)'}}><span className="sr-only">MRP </span>₹{u.mrp}</span>:null}
                      </div>
                      {/* Peti/bori chip (sirf admin) par poori detail ek saath
                          (user 2026-12-30): quantity label mein hai, yahan
                          print MRP per pc (jaise Wheel 1kg print ₹93 —
                          poori bori ka MRP nahi dikhana), stock aur kharid.
                          Kharid wahi surakshit product_unit_costs se, sirf
                          admin login par. */}
                      {u.admin_only&&(()=>{const c=(typeof window!=='undefined'&&window.__rkCanSeeCost&&window.__rkUnitCosts&&u._petiProductId)?window.__rkUnitCosts[`${u._petiProductId}::${u._petiUnitLabel||'1 pack'}`]:undefined;return(
                        <div className="text-[10px] font-bold font-poppins mt-0.5" style={{color:active?'rgba(255,255,255,0.85)':'var(--gray)'}}>
                          {u._printMrpPerPc!=null?<>Print MRP ₹{u._printMrpPerPc}/pc • </>:null}Stock {uStock}{c!=null&&c!==''?<> • <span aria-hidden="true">🔐</span> Kharid ₹{c}</>:null}
                        </div>);})()}
                      {uOos&&<div className="text-[9px] font-bold mt-0.5" style={{color:active?'rgba(255,255,255,0.85)':'var(--red)'}}>Out of stock</div>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-baseline gap-2 mt-4 flex-wrap">
            <span className="text-2xl md:text-3xl font-extrabold font-poppins" style={{color:'var(--dark)'}}>₹{price}</span>
            {!(sel&&sel.admin_only)&&mrp&&mrp>price&&(
              <>
                <span className="text-sm font-poppins line-through" style={{color:'var(--gray)'}}><span className="sr-only">MRP </span>₹{mrp}</span>
                {savings>0&&<span className="text-sm font-bold font-poppins" style={{color:'var(--primary)'}}>Save ₹{savings}</span>}
              </>
            )}
          </div>
          <p className="text-xs font-poppins mt-1" style={{color:'var(--gray)'}}>Sabhi taxes included</p>
          {/* Chuni hui peti/bori (sirf admin) ka print MRP per pc yahan
              bhi saaf — poori bori ka MRP kata hua upar nahi dikhana
              (user 2026-12-30, Wheel 1kg print ₹93 jaisa). */}
          {sel&&sel.admin_only&&<p className="text-xs font-bold font-poppins mt-1" style={{color:'var(--gray)'}}>{sel._printMrpPerPc!=null?<>Print MRP ₹{sel._printMrpPerPc}/pc • </>:null}Stock {stockQty}</p>}

          <div className="mt-3">
            {oos
              ?<span className="text-xs font-bold font-poppins" style={{color:'var(--red)'}}><span aria-hidden="true">⚠️</span> Out of Stock</span>
              :<span className="text-xs font-bold font-poppins" style={{color:'var(--primary)'}}><span aria-hidden="true">✓</span> In Stock ({stockQty} left)</span>
            }
            {/* Card wala hi sandesh: stock-max par + chup-chaap band hota
                tha, wajah kahin nahi dikhti thi (toast guard tak jaata hi
                nahi). oos par Out of Stock pehle se wajah hai. */}
            {atMax&&!oos&&<div role="status" className="text-xs font-bold font-poppins mt-1" style={{color:'var(--red)'}}>Sirf {stockQty} stock mein hai — saara cart mein hai</div>}
          </div>

          {/* ❤️ Wishlist heart — card par heart tha lekin khule product
              par nahi; wishlist ke liye wapas list mein card dhoondhna
              padta tha. Wahi toggleWishlist/aria pattern jo PCard ka hai. */}
          {onWishlist&&(
            <button onClick={()=>onWishlist(product)} aria-pressed={!!(wishlistIds&&wishlistIds.has(product.id))}
              aria-label={(wishlistIds&&wishlistIds.has(product.id))?`${ariaName} wishlist se hatao`:`${ariaName} wishlist mein jodo`}
              className="mt-3 mr-2 inline-flex items-center gap-1.5 text-xs font-bold font-poppins rounded-xl px-3.5 py-2 transition-colors"
              style={(wishlistIds&&wishlistIds.has(product.id))
                ?{background:'var(--tint-red-bg)',color:'var(--tint-red-text)',border:'1.5px solid var(--tint-red-border)'}
                :{background:'var(--light)',color:'var(--gray)',border:'1.5px solid var(--border)'}}>
              <span aria-hidden="true">{(wishlistIds&&wishlistIds.has(product.id))?'❤️':'🤍'}</span> {(wishlistIds&&wishlistIds.has(product.id))?'Wishlist mein hai':'Wishlist mein jodo'}
            </button>
          )}
          {/* 🔔 Price-drop / back-in-stock alert toggle (oos ho to bhi dikhta hai) */}
          {onToggleAlert&&(
            <button onClick={()=>onToggleAlert(product)} aria-pressed={!!alerted}
              className="mt-3 mr-2 inline-flex items-center gap-1.5 text-xs font-bold font-poppins rounded-xl px-3.5 py-2 transition-colors"
              style={alerted
                ?{background:'var(--tint-yellow-bg)',color:'var(--tint-yellow-text)',border:'1.5px solid var(--tint-yellow-border)'}
                :{background:'var(--light)',color:'var(--gray)',border:'1.5px solid var(--border)'}}>
              {alerted?<><span aria-hidden="true">🔔</span> Price alert ON — tap to hatao</>:<><span aria-hidden="true">🔔</span> Price drop par alert pao</>}
            </button>
          )}
          {/* 📤 Share — upar handleShare dekho; feedback role=status se
              screen reader ko bhi sunta hai. */}
          <button onClick={handleShare}
            aria-label={`${ariaName} share karein`}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold font-poppins rounded-xl px-3.5 py-2 transition-colors"
            style={{background:'var(--light)',color:'var(--gray)',border:'1.5px solid var(--border)'}}>
            <span aria-hidden="true">📤</span> Share karein
          </button>
          {shareMsg&&<div role="status" className="text-xs font-bold font-poppins mt-2" style={{color:'var(--primary)'}}>{shareMsg}</div>}

          {/* Add to cart — desktop inline. Cart mein qty ho aur stock 0
              ho jaaye to bhi stepper dikhe (plus atMax par band, minus se
              kam/remove) — pehle control gayab ho jaata tha. */}
          {(!oos||inC)&&(
            <div className="hidden md:flex items-center gap-3 mt-6">
              {renderAddToCartControl(true,'desktop')}
            </div>
          )}

          {product.description&&(
            <div className="mt-6 pt-6" style={{borderTop:'1px solid var(--border)'}}>
              <h2 className="text-sm font-bold font-poppins mt-0 mb-2" style={{color:'var(--dark)'}}>Product Description</h2>
              <p className="text-sm font-poppins leading-relaxed" style={{color:'var(--gray)'}}>{product.description}</p>
            </div>
          )}

          {/* ── Customer Reviews ── */}
          <div className="mt-6 pt-6" style={{borderTop:'1px solid var(--border)'}}>
            <h2 className="text-sm font-bold font-poppins mt-0 mb-1" style={{color:'var(--dark)'}}>
              <span aria-hidden="true">⭐</span> Customer Reviews {(!rvLoading&&!rvLoadError||reviews.length>0)&&<span style={{color:'var(--gray)',fontWeight:600}}>({rvTotal??reviews.length})</span>}
            </h2>

            {/* Submit form (login required) */}
            <div className="rounded-2xl p-4 mt-3" style={{background:'var(--light)',border:'1.5px solid var(--border)'}}>
              <p className="text-xs font-bold font-poppins mb-2" style={{color:'var(--dark)'}}>Apna review likhein:</p>
              {/* Radiogroup: star rating ek-hi-chuna-jaata-hai wala chunav hai,
                  alag-alag toggle button nahi (pack chips wala hi pattern) —
                  screen reader ab "3 star rating, radio button, 3 of 5,
                  checked" bolta hai. Roving tabindex: Tab se sirf chuna hua
                  star aata hai, baaki Arrow/Home/End se. */}
              <div className="flex items-center gap-1 mb-2" role="radiogroup" aria-label="Star rating chunein">
                {[1,2,3,4,5].map(s=>(
                  <button key={s} type="button" role="radio" aria-checked={s===rvRating} tabIndex={s===rvRating?0:-1} aria-disabled={rvSending} onClick={()=>{if(!rvSending)setRvRating(s);}} aria-label={`${s} star rating`}
                    onKeyDown={(e)=>{
                      const keys=['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'];
                      if(!keys.includes(e.key)||rvSending)return;
                      e.preventDefault();
                      let n=s;
                      if(e.key==='Home')n=1;
                      else if(e.key==='End')n=5;
                      else{const d=(e.key==='ArrowRight'||e.key==='ArrowDown')?1:-1;n=((s-1+d+5)%5)+1;}
                      setRvRating(n);
                      const grp=e.currentTarget.closest('[role="radiogroup"]');
                      const btn=grp&&grp.children[n-1];
                      if(btn)btn.focus();
                    }}
                    className={`p-1 transition-transform ${rvSending?'opacity-60 cursor-not-allowed':'hover:scale-125 active:scale-90'}`}>
                    <Star aria-hidden="true" size={20} style={{color:s<=rvRating?'#B45309':'var(--border)',fill:s<=rvRating?'#B45309':'transparent'}}/>
                  </button>
                ))}
                <span className="text-xs font-poppins ml-2" style={{color:'var(--gray)'}}>{rvRating}/5</span>
              </div>
              {/* Review bhejte samay stars/textarea band: dheema insert pura
                  hone par setRvComment('') beech ke sudhaar mita deta tha aur
                  success message nayi rating/comment par lagta tha jo bheji
                  hi nahi gayi thi. */}
              {/* readOnly (disabled nahi): bhejte samay badlav ab bhi rukta
                  hai, lekin keyboard focus textarea par bana rehta hai —
                  disabled hone par focus body par gir jaata tha. */}
              {/* maxLength 1000: pehle lambai ki koi seema nahi thi — galti se
                  poora page/lafz paste ho jaaye to wohi vishaal text seedha
                  reviews table aur admin approval list mein jaata tha, aur
                  approve hone par product page par bhi waisa hi dikhta.
                  Assistant chat par 800 ki seema pehle se hai, review bacha
                  tha. Seema ke paas (800+) hint mein ginti dikhti hai taaki
                  kata hua aakhri hissa chup-chaap gayab na lage. */}
              <textarea value={rvComment} readOnly={rvSending} aria-busy={rvSending} onChange={e=>{setRvComment(e.target.value);if(rvMsg)setRvMsg(null);}} rows={2} maxLength={1000} name="review" aria-label="Apna review likhein" aria-describedby="review-comment-hint"
                placeholder="Product ka experience share karein…"
                className={`w-full rounded-xl px-3 py-2.5 text-sm font-poppins outline-none resize-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${rvSending?'opacity-60':''}`}
                style={{border:'1.5px solid var(--border)',background:'var(--card-bg)',color:'var(--dark)'}}/>
              {/* aria-disabled (disabled nahi): keyboard se Review Bhejein dabate hi
                  rvSending se button disabled ho jaata tha aur focus body par gir
                  jaata tha; success par comment clear hone se button disabled hi
                  rehta tha, focus kabhi wapas aata hi nahi tha. Guard submitReview
                  mein pehle se hai (busy ref + 3-akshar check message ke saath). */}
              <button onClick={submitReview} aria-disabled={rvSending||rvComment.trim().length<3}
                className={`mt-2.5 text-white text-xs font-bold font-poppins rounded-xl px-4 py-2.5 transition-transform ${rvSending||rvComment.trim().length<3?'opacity-50':'hover:scale-[1.02] active:scale-95'}`}
                style={{background:'linear-gradient(135deg,var(--primary),var(--primary-dark))',color:'var(--on-primary)'}}>
                {rvSending?'Bhej rahe hain…':<><span aria-hidden="true">📨</span> Review Bhejein</>}
              </button>
              {rvMsg&&<p id="review-submit-msg" role={rvMsg.ok?'status':'alert'} className="text-xs font-poppins font-semibold rounded-xl px-3 py-2.5 mt-2.5" style={rvMsg.ok?{background:'var(--primary-light)',color:'var(--primary-dark)'}:{background:'var(--tint-red-bg)',color:'var(--tint-red-text)'}}><span aria-hidden="true">{rvMsg.ok?'✅ ':'⚠️ '}</span>{rvMsg.text}</p>}
              <p id="review-comment-hint" className="text-[10px] font-poppins mt-1.5" style={{color:'var(--gray)'}}>
                {rvComment.trim().length<3?'Kam se kam 3 akshar likhein — phir Review Bhejein button chalega. ':''}{rvComment.length>=800?`${rvComment.length}/1000 akshar. `:''}Review admin approval ke baad public dikhta hai.
              </p>
            </div>

            {/* List */}
            {reviews.length
              ?reviews.map((r,i)=>(
                <div key={i} className="pt-4 mt-4" style={{borderTop:'1px solid var(--border)'}}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold font-poppins" style={{color:'var(--dark)'}}>{r.customer_name||'Customer'}</span>
                    <span className="text-[#B45309] text-xs tracking-tight" role="img" aria-label={`5 mein se ${Math.max(1,Math.min(5,r.rating||5))} star rating`}>{"★★★★★".slice(0,Math.max(1,Math.min(5,r.rating||5)))}{"☆".repeat(5-Math.max(1,Math.min(5,r.rating||5)))}</span>
                  </div>
                  <p className="text-sm font-poppins leading-relaxed mt-1.5" style={{color:'var(--text)'}}>{r.comment}</p>
                  {r.admin_reply&&(
                    <div className="rounded-xl px-3 py-2.5 mt-2" style={{background:'var(--primary-light)'}}>
                      <p className="text-[10px] font-bold font-poppins" style={{color:'var(--primary-dark)'}}><span aria-hidden="true">🛡️</span> Store ka reply:</p>
                      <p className="text-xs font-poppins mt-0.5" style={{color:'var(--text)'}}>{r.admin_reply}</p>
                    </div>
                  )}
                </div>
              ))
              :rvLoading
              ?<p className="text-xs font-poppins text-center mt-4" style={{color:'var(--gray)'}} role="status" aria-live="polite">Reviews load ho rahe hain…</p>
              :rvLoadError
              ?<div className="text-center mt-4">
                <p className="text-xs font-poppins" style={{color:'var(--gray)'}}>Reviews load nahi hue — internet check karke dobara try karein.</p>
                <button type="button" onClick={()=>loadReviews(product.id)} className="mt-2 text-xs font-bold font-poppins rounded-xl px-4 py-2" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>Dobara try karein</button>
              </div>
              :<p className="text-xs font-poppins text-center mt-4" style={{color:'var(--gray)'}}>Abhi koi review nahi — pehle aap likhein! <span aria-hidden="true">✍️</span></p>
            }
            {rvTotal!=null&&reviews.length>0&&rvTotal>reviews.length&&(
              <p className="text-[11px] font-poppins text-center mt-4" style={{color:'var(--gray)'}}>Sabse naye {reviews.length} reviews dikh rahe hain — kul {rvTotal} reviews hain.</p>
            )}
          </div>
        </div>
      </div>

      {/* ── Related products ──
          Fetch fail par pehle poora section chup-chaap gayab ho jaata tha —
          customer ko pata hi nahi chalta tha ki related products load hi
          nahi hue, aur retry ka koi raasta nahi tha. Ab error par sachcha
          message + Dobara try button; maujooda related list ho to wahi
          dikhti rehti hai (useProducts error par list mitaata nahi). */}
      {(relatedLoading||related.length>0||relatedError)&&(
        <div className="mt-10 pt-6" style={{borderTop:'1px solid var(--border)'}}>
          <h2 className="text-base font-bold font-poppins mt-0 mb-4" style={{color:'var(--dark)'}}>Aapko Ye Bhi Pasand Aa Sakta Hai</h2>
          {relatedLoading
            ?<div className="flex gap-3 md:gap-4 overflow-x-auto pb-1 snap-x scrollbar-hide" aria-busy="true">
              <span className="sr-only" role="status" aria-live="polite">Related products load ho rahe hain…</span>
              {[...Array(4)].map((_,i)=><div key={i} className="flex-shrink-0 w-36 md:w-44 snap-start"><SkelCard/></div>)}
            </div>
            :related.length>0
            ?<div className="flex gap-3 md:gap-4 overflow-x-auto pb-1 snap-x scrollbar-hide">
              {related.map(p=>(
                <div key={p._cardKey||p.id} className="flex-shrink-0 w-36 md:w-44 snap-start min-w-0">
                  <PCard p={p} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>
                </div>
              ))}
            </div>
            :<div className="text-center">
              <p className="text-xs font-poppins" style={{color:'var(--gray)'}}>Related products load nahi hue — internet check karke dobara try karein.</p>
              <button type="button" onClick={()=>refetchRelated()} className="mt-2 text-xs font-bold font-poppins rounded-xl px-4 py-2" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>Dobara try karein</button>
            </div>
          }
        </div>
      )}

      {/* ── Sticky add-to-cart bar (mobile) — offset above the fixed bottom-nav,
           same "70px + safe-area" clearance the old .pdp-add-section used. ── */}
      {(!oos||inC)&&(
        <div className="md:hidden fixed left-0 right-0 z-[900] flex items-center gap-3 px-4 py-3"
          style={{background:'var(--card-bg)',borderTop:'1px solid var(--border)',bottom:'max(70px, calc(70px + env(safe-area-inset-bottom, 0px)))',boxShadow:'0 -4px 16px rgba(0,0,0,0.08)'}}>
          {renderAddToCartControl(true,'mobile')}
          <div className="text-right flex-shrink-0">
            <div className="font-extrabold font-poppins text-base" style={{color:'var(--primary)'}}>₹{price}</div>
            {!(sel&&sel.admin_only)&&mrp&&mrp>price&&
              <div className="text-[10px] font-poppins line-through" style={{color:'var(--gray)'}}><span className="sr-only">MRP </span>₹{mrp}</div>}
            {atMax&&!oos&&<div role="status" className="text-[10px] font-bold font-poppins" style={{color:'var(--red)'}}>Sirf {stockQty} stock mein hai</div>}
          </div>
        </div>
      )}
    </div>
  );
}
