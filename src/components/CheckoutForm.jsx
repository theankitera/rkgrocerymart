import { useState, useEffect, useRef } from 'react';
import { useCouponValidator, useShopSettings } from '../hooks/dataHooks';
import { supabase } from '../lib/supabaseClient';
import { normalizePhone, phoneInputValue, isValidPersonName, isValidPlaceText } from '../lib/helpers';
import { SafeImg } from './ProdImg';

/* ══════════════════════════════════════════════════════════
   CheckoutForm (Module 8: Tailwind restyle)
   ALL state, handlers, validation rules, and backend calls below are
   UNCHANGED from before — window.RKProfile / window.RKOrders /
   window.RKPayment / window.RKLocation / window.RKDelivery / window.RKCart
   are called exactly as they were. Only markup/classnames changed.

   Protected classnames/ids KEPT exactly as-is (see risk analysis):
     .co-card, .co-card-title, .addr-card, .addr-add-btn, .place-order-btn,
     #addr-line1, #addr-city, #addr-pin
   checkout-location-react.js's DOM-injection path is NOT loaded on this
   page (see index.html comment near the script tags — it was superseded
   by the GPS logic already built directly into this component below), but
   these classes/ids are kept anyway since they're cheap to keep and other
   code (or a future re-enable) may still expect them.
══════════════════════════════════════════════════════════ */
export function CheckoutForm({cart,total:cartTotal,showToast,onSuccess,user,onLocationResolved}){
  const [pay,setPay]=useState('');
  const {settings:shopSettings}=useShopSettings();
  const [f,setF]=useState({name:user?.name||'',phone:''});
  const [addresses,setAddresses]=useState([]);
  const [loadingAddrs,setLoadingAddrs]=useState(true);
  const [addrLoadError,setAddrLoadError]=useState(false);
  const [addrReload,setAddrReload]=useState(0);
  const [selectedAddrId,setSelectedAddrId]=useState(null);
  // Radio group (saved address / payment) ka keyboard bartav native radio
  // jaisa: Tab group mein ek baar (roving tabindex neeche), Arrow/Home/End
  // se agla-pichhla option select hokar focus wahi jaata hai. Select wahi
  // purana onClick chalata hai, isliye address/payment logic bilkul waisa hi.
  const radioArrowKeys=e=>{
    const keys=['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'];
    if(!keys.includes(e.key))return false;
    const group=e.currentTarget.closest('[role="radiogroup"]');
    const radios=group?[...group.querySelectorAll('[role="radio"]')]:[];
    const idx=radios.indexOf(e.currentTarget);
    if(idx<0||radios.length<2)return false;
    e.preventDefault();
    const next=e.key==='Home'?0:e.key==='End'?radios.length-1
      :(idx+((e.key==='ArrowDown'||e.key==='ArrowRight')?1:-1)+radios.length)%radios.length;
    radios[next].focus();
    radios[next].click();
    return true;
  };
  const [showNewForm,setShowNewForm]=useState(false);
  const [newAddr,setNewAddr]=useState({label:'Home',line1:'',line2:'',city:'',pincode:'',is_default:false});
  const [savingAddr,setSavingAddr]=useState(false);
  const savingAddrRef=useRef(false); // double-tap guard — state update se pehle dusra tap bhi ruk jaye
  const [phoneTouched,setPhoneTouched]=useState(false);
  const [nameTouched,setNameTouched]=useState(false);
  const [addrErrField,setAddrErrField]=useState(''); // naye address mein kis field ki galti hai (aria-invalid ke liye)
  const [placing,setPlacing]=useState(false);
  // Order Summary mein 4 se zyada item hon to baaki sirf '+N more items'
  // dikhte the — customer order place karne se pehle poori list/daam
  // dekh hi nahi sakta tha. Ab wahi line button hai: tap par saare
  // item khul jaate hain, dobara tap par wapas 4. Cart/total ka hisaab
  // bilkul waisa hi, sirf dikhna badla hai.
  const [showAllItems,setShowAllItems]=useState(false);
  const [orderError,setOrderError]=useState('');
  // ── Razorpay online payment (server-side order + signature verify) ──
  const [rzpBusy,setRzpBusy]=useState(false);
  // VITE_RAZORPAY_KEY_ID = public key id (browser-safe). Secret sirf server par.
  const RZP_KEY_ID=import.meta.env.VITE_RAZORPAY_KEY_ID||'';
  // Retry par duplicate order na bane — pehli baar create hua order reuse karo.
  // Cart/amount badalne par ref invalidate ho jaata hai taaki purana (galat)
  // pending order dobara use na ho.
  const rzpOrderRef=useRef(null);
  // Draft reuse key = amount + address + location — in me se kuch bhi badle to
  // purana (stale address wala) draft reuse NAHI hoga, naya draft banega.
  const rzpKeyRef=useRef('');
  // Razorpay handler success hone ke baad modal apne aap band hota hai —
  // uske baad ondismiss fired to fake "cancelled" mark na ho jaye.
  const rzpPaidRef=useRef(false);
  // Razorpay script ka load promise — preload aur Pay click dono ek hi
  // load share karein, do script tag na banein. Fail ho to saaf ho
  // jaata hai taaki Pay par dobara try ho sake.
  const rzpScriptRef=useRef(null);
  // Address load ek baar safal hua ya nahi + naya-address form mein kuch
  // type hua hai ya nahi — retry ke jawab par ye decide karte hain ki
  // maujooda list/selection/form chhedna hai ya nahi.
  const addrsLoadedRef=useRef(false);
  const newAddrRef=useRef(newAddr);newAddrRef.current=newAddr;
  // Dheema address-save pura hone tak account badal sakta hai — purane
  // account ka saved address naye account ki list/selection mein na aaye.
  const userUidRef=useRef(user?.uid||null);userUidRef.current=user?.uid||null;
  // Naya-address draft isi tab ke sessionStorage mein: pura pata type
  // karke page reload ho jaaye, galti se Back dab jaaye ya browser
  // tab band-khol de to bhara hua form gayab ho jaata tha aur customer
  // ko shuru se type karna padta tha (mobile par sabse lamba form yahi
  // hai). Ab draft wapas aa jaata hai aur form khula milta hai. Draft
  // account se bandha hai: dusre account ke login par purana draft
  // saaf ho jaata hai, guest ka draft login par usi ka maana jaata hai
  // (form bhi waisa hi bacha rehta hai). Address save ho jaane ya form
  // khaali karne par draft saaf; tab band hote hi draft khatm isliye
  // dusre customer ko nahi dikhta. Kharab/purana data mile to khaali
  // form, har field ki seema input wali hi.
  const addrDraftOwnerRef=useRef(user?.uid||null); // form abhi kis account ka hai
  const addrDraftRestoredRef=useRef(false);
  useEffect(()=>{
    if(addrDraftRestoredRef.current)return;
    const uid=user?.uid||null;
    let d=null;
    try{d=JSON.parse(sessionStorage.getItem('rk_addr_draft')||'null');}catch(e){/* storage band/kharab — khaali form pehle jaisa */}
    if(!d||typeof d!=='object'){addrDraftRestoredRef.current=true;return;}
    // Draft kisi account ka hai aur abhi guest dikh raha hai — auth load
    // ho raha ho sakta hai, sahi account aane tak intezaar karo.
    if(d.uid&&!uid)return;
    addrDraftRestoredRef.current=true;
    if(d.uid&&uid&&d.uid!==uid){
      try{sessionStorage.removeItem('rk_addr_draft');}catch(e){}
      return;
    }
    const typed=newAddrRef.current;
    if(typed.line1.trim()||typed.line2.trim()||typed.city.trim()||typed.pincode.trim())return;
    const str=(v,n)=>typeof v==='string'?v.slice(0,n):'';
    const draft={label:str(d.label,40)||'Home',line1:str(d.line1,200),line2:str(d.line2,200),city:str(d.city,60),pincode:str(d.pincode,20).replace(/\D/g,'').slice(0,6),is_default:d.is_default===true};
    if(!draft.line1.trim()&&!draft.line2.trim()&&!draft.city.trim()&&!draft.pincode.trim())return;
    addrDraftOwnerRef.current=uid;
    setNewAddr(draft);
    setShowNewForm(true);
  },[user]);
  useEffect(()=>{
    const uid=user?.uid||null;
    // Form purane account ka hai aur account badal chuka hai (ya logout
    // ho raha hai) — purana pata naye/guest draft mein mat likho.
    // Neeche wala account-badlaav effect form saaf karke owner badal
    // deta hai, tab khaali form draft bhi saaf kar deta hai.
    if(addrDraftOwnerRef.current&&addrDraftOwnerRef.current!==uid)return;
    if(!addrDraftOwnerRef.current)addrDraftOwnerRef.current=uid;
    try{
      if(newAddr.line1.trim()||newAddr.line2.trim()||newAddr.city.trim()||newAddr.pincode.trim()){
        sessionStorage.setItem('rk_addr_draft',JSON.stringify({uid,...newAddr}));
      }else sessionStorage.removeItem('rk_addr_draft');
    }catch(e){/* storage band ho to draft sirf state mein rahega */}
  },[newAddr,user]);
  useEffect(()=>{rzpOrderRef.current=null;rzpKeyRef.current='';rzpPaidRef.current=false;},[cart]);
  // GPS / delivery-radius state — GPS stays OPTIONAL. If the user denies or
  // it fails, checkout still works with the manually-entered/saved address.
  // It only auto-triggers (asks for permission) once an address is on screen.
  const [locState,setLocState]=useState('idle'); // idle | loading | success | denied | error
  const [deliveryInfo,setDeliveryInfo]=useState(null);
  const locBusyRef=useRef(false); // double-tap guard — state update se pehle dusra tap bhi ruk jaye
  // BUG FIX (Critical #3): Coupon code input — pehle checkout mein ye field tha hi nahi,
  // isliye admin ke banaye coupons kabhi customer use nahi kar paata tha.
  const {validate:validateCoupon,checking:couponChecking}=useCouponValidator();
  const [couponCode,setCouponCode]=useState('');
  const couponCodeRef=useRef(couponCode);couponCodeRef.current=couponCode;
  const [appliedCoupon,setAppliedCoupon]=useState(null); // {code,type,value,max,min}
  const appliedCouponRef=useRef(appliedCoupon);appliedCouponRef.current=appliedCoupon;
  const [couponError,setCouponError]=useState('');
  // Coupon draft isi tab ke sessionStorage mein, account se bandha:
  // coupon apply karke customer item jodne shop par wapas jaaye, page
  // reload ho jaaye ya galti se Back dab jaaye to applied discount
  // chup-chaap gayab ho jaata tha aur woh poora daam de sakta tha;
  // likha hua code bhi gayab ho jaata tha. Ab code + applied haalat
  // checkout phir khulne par wapas aa jaati hai (below-min/target
  // wale niyam aur server ki aakhri jaanch bilkul waisi hi). Remove
  // karne, code khaali karne, account badalne/logout aur order safal
  // hone par draft saaf; tab band hote hi draft khatm isliye dusre
  // customer ko nahi dikhta. Dusre account ka draft kabhi nahi
  // dikhta, guest ka draft login par usi ka maana jaata hai, kharab
  // data par khaali coupon.
  const couponDraftOwnerRef=useRef(user?.uid||null);
  const couponDraftRestoredRef=useRef(false);
  const clearCouponDraft=()=>{try{sessionStorage.removeItem('rk_coupon_draft');}catch(e){/* storage band — draft sirf state mein tha */}};
  useEffect(()=>{
    if(couponDraftRestoredRef.current)return;
    const uid=user?.uid||null;
    let d=null;
    try{d=JSON.parse(sessionStorage.getItem('rk_coupon_draft')||'null');}catch(e){/* storage band/kharab — khaali coupon pehle jaisa */}
    if(!d||typeof d!=='object'){couponDraftRestoredRef.current=true;return;}
    // Draft kisi account ka hai aur abhi guest dikh raha hai — auth load
    // ho raha ho sakta hai, sahi account aane tak intezaar karo.
    if(d.uid&&!uid)return;
    couponDraftRestoredRef.current=true;
    if(d.uid&&uid&&d.uid!==uid){clearCouponDraft();return;}
    if(couponCodeRef.current.trim()||appliedCouponRef.current)return;
    const code=typeof d.code==='string'?d.code.trim().toUpperCase().slice(0,64):'';
    const a=d.applied&&typeof d.applied==='object'?d.applied:null;
    const num=v=>{if(v==null||v==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null;};
    const ids=v=>Array.isArray(v)?v.filter(x=>typeof x==='string'&&x).slice(0,200).map(x=>x.slice(0,64)):[];
    const aCode=a&&typeof a.code==='string'?a.code.trim().toUpperCase().slice(0,64):'';
    const aValue=a?num(a.value):null;
    if(a&&aCode&&(a.type==='percent'||a.type==='flat')&&aValue>0&&(a.type!=='percent'||aValue<=100)){
      couponDraftOwnerRef.current=uid;
      setCouponCode(aCode);
      setAppliedCoupon({code:aCode,type:a.type,value:aValue,max:num(a.max),min:num(a.min),productIds:ids(a.productIds),customerIds:ids(a.customerIds),categoryIds:ids(a.categoryIds)});
    }else if(code){
      couponDraftOwnerRef.current=uid;
      setCouponCode(code);
    }
  },[user]);
  useEffect(()=>{
    if(!couponDraftRestoredRef.current)return;
    const uid=user?.uid||null;
    // Coupon purane account ka hai aur account badal chuka hai — purana
    // coupon naye/guest draft mein mat likho. Neeche wala
    // account-badlaav effect state+draft saaf karke owner badal deta hai.
    if(couponDraftOwnerRef.current&&couponDraftOwnerRef.current!==uid)return;
    if(!couponDraftOwnerRef.current)couponDraftOwnerRef.current=uid;
    try{
      if(appliedCoupon||couponCode.trim())sessionStorage.setItem('rk_coupon_draft',JSON.stringify({uid,code:couponCode.slice(0,64),applied:appliedCoupon}));
      else sessionStorage.removeItem('rk_coupon_draft');
    }catch(e){/* storage band ho to draft sirf state mein rahega */}
  },[couponCode,appliedCoupon,user]);
  // Category-specific coupon ki cart-se-match haalat: {key,ok} — key =
  // coupon code + cart ke product ids. Cart badle to key badal jaati hai
  // aur neeche wala effect category dobara jaanchta hai.
  const [couponCatState,setCouponCatState]=useState({key:'',ok:true});
  const couponBusyRef=useRef(false); // double-tap guard — checking state update se pehle dusra tap bhi ruk jaye
  // ── Reward points redeem: 100 pts = ₹10 (server-side create_order RPC validate karta hai) ──
  // Balance usi user ke saath bandha hai jiska load hua tha — account badalne
  // par purane user ke points naye ko na dikhein. error alag yaad rehta hai
  // taaki load fail par balance jhootha 0 na lage (neeche effect dekho).
  const [rewardState,setRewardState]=useState({uid:null,balance:0,error:false});
  const [rewardReload,setRewardReload]=useState(0);
  const rewardBalance=(user&&rewardState.uid===user.uid)?rewardState.balance:0;   // redeemable points (server-computed)
  const rewardLoadError=!!(user&&rewardState.uid===user.uid&&rewardState.error);
  const [rewardApplied,setRewardApplied]=useState(0);   // user ne kitne points apply kiye
  const rewardAppliedRef=useRef(rewardApplied);rewardAppliedRef.current=rewardApplied;
  // Reward draft isi tab ke sessionStorage mein, account se bandha:
  // coupon ki tarah apply kiye points bhi sirf React state the —
  // points apply karke customer item jodne shop par wapas jaaye,
  // page reload ho jaaye ya galti se Back dab jaaye to applied
  // points chup-chaap gayab ho jaate the aur woh bina discount ke
  // poora daam de sakta tha. Ab points checkout phir khulne par
  // wapas lag jaate hain, lekin sirf tab jab usi account ka balance
  // safal load ho chuka ho aur is order par utne points asal mein
  // lag sakte hon — load fail ya chhote cart par draft bacha rehta
  // hai, galat discount kabhi nahi dikhta; server ki aakhri jaanch
  // bilkul waisi hi. Points 0/Clear, account badlaav/logout aur
  // order safal (COD + Razorpay dono) par draft saaf; tab band
  // hote hi draft khatm isliye dusre customer ko nahi dikhta.
  // Dusre account ka draft kabhi nahi lagta, kharab data par 0.
  const rewardDraftOwnerRef=useRef(user?.uid||null);
  const rewardDraftRestoredRef=useRef(false);
  const clearRewardDraft=()=>{try{sessionStorage.removeItem('rk_reward_draft');}catch(e){/* storage band — draft sirf state mein tha */}};
  // Coupon apply ke baad bhi cart badal sakta hai (checkout par "Cart
  // Dekhein" drawer se qty) — discount purane total par atka rehta tha:
  // percent coupon galat ₹ deta tha, aur total coupon ke min_order se
  // neeche jaane par bhi code server ko jaata tha (order reject ho sakta
  // tha). Ab discount har render par asal cartTotal se banta hai
  // (validator wala hi formula + cap), min se neeche ho to discount 0
  // aur promoCode server ko nahi jaata.
  const couponBelowMin=!!(appliedCoupon&&appliedCoupon.min&&cartTotal<appliedCoupon.min);
  // Product/account-specific coupon apply ke baad bhi cart drawer se woh
  // item hat sakta hai ya account badal sakta hai — pehle discount aur
  // promo code phir bhi order ke saath jaate the, jabki validator ne
  // coupon usi item/account ke liye diya tha (server reject kar sakta
  // tha ya galat discount lag sakta tha). Min-order ki tarah ab aisi
  // haalat mein discount 0 aur promo code server ko nahi jaata; wahi
  // item/account wapas aaye to coupon apne aap phir chal jaata hai.
  // Category-specific coupon bhi yahi niyam rakhta hai: cart line mein
  // category id nahi hoti (sirf naam), isliye cart ke product ids badalne
  // par validator wali hi jaanch (products.category_id) dobara chalti hai
  // — category ka item hat jaaye to discount 0 aur promo code server ko
  // nahi jaata, item wapas aaye to coupon apne aap phir chal jaata hai.
  // Jaanch chalte samay (key match nahi) purani haalat rehti hai; network
  // fail par coupon galat sabit nahi hota, isliye discount nahi hat-ta
  // (server aakhri faisla karta hai, pehle jaisa hi).
  const couponCartKey=appliedCoupon?appliedCoupon.code+'|'+[...new Set(cart.map(i=>i.id))].sort().join(','):'';
  const couponCatLost=!!(appliedCoupon&&(appliedCoupon.categoryIds||[]).length
    &&couponCatState.key===couponCartKey&&!couponCatState.ok);
  useEffect(()=>{
    if(!appliedCoupon||!(appliedCoupon.categoryIds||[]).length)return;
    if(couponCatState.key===couponCartKey)return;
    const ids=[...new Set(cart.map(i=>i.id))];
    if(!ids.length){setCouponCatState({key:couponCartKey,ok:false});return;}
    let active=true;
    (async()=>{
      try{
        const {data,error}=await supabase.from('products').select('id,category_id').in('id',ids);
        if(!active)return;
        if(error){setCouponCatState({key:couponCartKey,ok:true});return;}
        const ok=(data||[]).some(pr=>pr.category_id&&appliedCoupon.categoryIds.includes(pr.category_id));
        setCouponCatState({key:couponCartKey,ok});
      }catch(e){ if(active)setCouponCatState({key:couponCartKey,ok:true}); }
    })();
    return()=>{active=false;};
  },[appliedCoupon,couponCartKey,couponCatState.key,cart]);
  const couponTargetLost=!!(appliedCoupon&&(
    ((appliedCoupon.productIds||[]).length&&!cart.some(i=>(appliedCoupon.productIds||[]).includes(i.id)))||
    ((appliedCoupon.customerIds||[]).length&&(!user||!(appliedCoupon.customerIds||[]).includes(user.uid)))||
    couponCatLost
  ));
  const couponDiscount=!appliedCoupon||couponBelowMin||couponTargetLost?0:Math.min(
    appliedCoupon.type==='percent'?Math.round(cartTotal*(appliedCoupon.value/100)):appliedCoupon.value,
    appliedCoupon.max??Infinity,cartTotal);
  const promoCode=appliedCoupon&&!couponBelowMin&&!couponTargetLost?appliedCoupon.code:null;
  const rewardDiscount=Math.floor(rewardApplied/10);    // 100 pts = ₹10
  const discount=couponDiscount+rewardDiscount;
  // Is order par max kitne points use ho sakte hain (subtotal − coupon tak) —
  // server bhi yahi cap karta hai, taaki chhote order par saare points na burn hon.
  const maxRewardPts=Math.min(rewardBalance,Math.max(0,Math.floor((cartTotal-couponDiscount)*10)));
  // Stepper/Apply All sirf 100 ke step mein points lagata hai, isliye
  // dikhaya jaane wala max bhi wahi ho jo asal mein lag sakta hai —
  // pehle 199 pts par header '199 pts = ₹19' bolta tha lekin sirf
  // 100 pts (₹10) hi lag sakte the, jhootha vaada lagta tha.
  const usableRewardPts=Math.floor(maxRewardPts/100)*100;
  // Cart/coupon badalne par applied points naye usable max se zyada na
  // rahein aur 100 ke multiple mein hi rahein (clamp pehle 150 jaisi
  // beech ki value bhej deta tha jo stepper se kabhi banti hi nahi).
  useEffect(()=>{setRewardApplied(prev=>Math.min(Math.floor(prev/100)*100,usableRewardPts));},[usableRewardPts]);
  useEffect(()=>{
    if(rewardDraftRestoredRef.current)return;
    const uid=user?.uid||null;
    // Draft account-bandha hai — guest dikh raha ho to auth load ka
    // intezaar karo, sahi account aane par hi faisla hoga.
    if(!uid)return;
    let d=null;
    try{d=JSON.parse(sessionStorage.getItem('rk_reward_draft')||'null');}catch(e){/* storage band/kharab — 0 points pehle jaisa */}
    if(!d||typeof d!=='object'||d.uid!==uid){
      if(d)clearRewardDraft();
      rewardDraftOwnerRef.current=uid;
      rewardDraftRestoredRef.current=true;
      return;
    }
    // Balance abhi load nahi hua ya load fail hai — draft bachaye
    // rakho, Dobara try safal hone par points tab lagenge.
    if(rewardState.uid!==uid||rewardState.error)return;
    // Is order par abhi koi point lag hi nahi sakta (chhota cart ya
    // balance 100 se kam) — cart badhne par draft phir jaancha
    // jaayega, tab tak draft saaf mat karo.
    if(usableRewardPts<100)return;
    rewardDraftOwnerRef.current=uid;
    rewardDraftRestoredRef.current=true;
    // Customer ne khud points laga diye hon to unki pasand overwrite
    // mat karo (balance load se pehle stepper chalta hi nahi, phir bhi).
    if(rewardAppliedRef.current>0)return;
    const pts=Number(d.points);
    const clean=Number.isFinite(pts)&&pts>0?Math.min(Math.floor(pts/100)*100,10000000):0;
    if(clean>0)setRewardApplied(Math.min(clean,usableRewardPts));
    else clearRewardDraft();
  },[user,rewardState,usableRewardPts]);
  useEffect(()=>{
    if(!rewardDraftRestoredRef.current)return;
    const uid=user?.uid||null;
    if(!uid)return;
    // Points purane account ke hain aur account badal chuka hai —
    // purane points naye account ke draft mein mat likho. Neeche
    // wala account-badlaav effect state+draft saaf kar deta hai.
    if(rewardDraftOwnerRef.current&&rewardDraftOwnerRef.current!==uid)return;
    rewardDraftOwnerRef.current=uid;
    try{
      if(rewardApplied>0)sessionStorage.setItem('rk_reward_draft',JSON.stringify({uid,points:rewardApplied}));
      else sessionStorage.removeItem('rk_reward_draft');
    }catch(e){/* storage band ho to draft sirf state mein rahega */}
  },[rewardApplied,user]);
  useEffect(()=>{
    let active=true;
    (async()=>{
      if(!user){setRewardApplied(0);return;}
      try{
        const {data,error}=await supabase.rpc('get_redeemable_points',{p_user_id:user.uid});
        if(error)throw error;
        if(active)setRewardState({uid:user.uid,balance:Number(data)||0,error:false});
      }catch(e){
        // Load fail par pehle data null mankar balance 0 ho jaata tha aur
        // poora Reward Points section chup-chaap gayab ho jaata tha —
        // customer ko lagta tha points hain hi nahi. Ab usi user ka
        // pehle se load balance/applied points rehte hain, sachcha error
        // + Dobara try dikhta hai; dusre account ka balance nahi dikhta.
        if(active)setRewardState(prev=>prev.uid===user.uid?{...prev,error:true}:{uid:user.uid,balance:0,error:true});
      }
    })();
    return()=>{active=false;};
  },[user,rewardReload]);
  const handleApplyCoupon=async(fromKeyboard)=>{
    // Guard ref mein: couponChecking state update render ke baad lagta
    // hai, isliye tez doosra tap (ya Enter+click) purana false dekh kar
    // doosra validate bhej deta tha — pehla pura hote hi checking false
    // ho jaata tha jabki doosra abhi chal raha hota tha, aur dono ke
    // toast/error ek-doosre ko daba sakte the.
    if(couponBusyRef.current)return;
    if(!couponCode.trim()){setCouponError('Pehle coupon code likhein, phir Apply dabayein');return;}
    couponBusyRef.current=true;
    try{
    setCouponError('');
    const codeAtStart=couponCode.trim().toUpperCase();
    const uidAtStart=user?.uid||null;
    const result=await validateCoupon(couponCode,cartTotal,{userId:user?.uid,productIds:cart.map(i=>i.id)});
    // Check ke dauraan input editable hai — customer code badal de to
    // purane code ka result/error naye code par lag jaata tha (galat
    // coupon apply ya sahi code ke neeche purani error). Account badal
    // jaaye to purane account ke liye validate hua coupon nayi screen
    // par apply ho jaata tha. Dono haal mein purana result chhodo.
    if((userUidRef.current||null)!==uidAtStart)return;
    if(couponCodeRef.current.trim().toUpperCase()!==codeAtStart){showToast('Coupon code badal gaya — naye code par Apply dabayein');return;}
    // Network fail par pehle se applied coupon mat hatao — code galat
    // sabit nahi hua, sirf check nahi ho paya. Asal invalid par hi hatao.
    if(!result.valid){setCouponError(result.reason);if(!result.networkError)setAppliedCoupon(null);return;}
    setAppliedCoupon({code:result.code,type:result.coupon?.discount_type,value:Number(result.coupon?.discount_value)||0,max:result.coupon?.max_discount??null,min:result.coupon?.min_order??null,productIds:result.coupon?.product_ids||[],customerIds:result.coupon?.customer_ids||[],categoryIds:result.coupon?.category_ids||[]});
    // Validator ne isi cart par category match pakka kiya hai — wahi
    // haalat yaad rakho taaki apply hote hi dobara jaanch/flicker na ho.
    setCouponCatState({key:result.code+'|'+[...new Set(cart.map(i=>i.id))].sort().join(','),ok:true});
    // Validator discount ko cartTotal par cap karta hai — decimal daam
    // par flat coupon cart se bada ho to result.discount float kachra
    // (₹239.96999999999997) ban jaata tha, jabki neeche banner aur
    // Order Summary wahi discount toFixed(0) se ₹240 dikhate hain.
    // Toast bhi wahi round number bolega; hisaab bilkul waisa hi.
    showToast(`✅ Coupon applied — ₹${Number(result.discount).toFixed(0)} OFF`);
    // Keyboard se Apply/Enter par safalta mein Apply button DOM se hat
    // jaata hai aur focus body par gir jaata tha. Sirf tab jab focus
    // body par gira ho, coupon hatane wale button par le jaao.
    if(fromKeyboard)requestAnimationFrame(()=>{if(document.activeElement===document.body)document.querySelector('[data-coupon-remove]')?.focus();});
    }finally{couponBusyRef.current=false;}
  };
  const handleRemoveCoupon=(fromKeyboard)=>{setAppliedCoupon(null);setCouponCode('');setCouponError('');
    // Keyboard se ✕ dabane par button DOM se hat jaata hai aur focus body
    // par gir jaata tha — naya coupon likhne ke liye Tab phir se ghumana
    // padta tha. Apply wala hi niyam: sirf keyboard par, aur focus body
    // par gira ho tabhi, wapas coupon input par le jaao. Mouse/touch par
    // focus nahi le jaate taaki mobile keyboard apne aap na khule.
    if(fromKeyboard)requestAnimationFrame(()=>{if(document.activeElement===document.body)document.querySelector('[data-coupon-input]')?.focus();});
  };
  // Checkout khula rehte account badal jaaye (logout ya dusra login) to
  // purane account ka naam/phone, saved address list/selection, bhara
  // naya-address form, coupon aur reward points screen par reh jaate
  // the — naya account purane address par order kar sakta tha aur
  // purani jaankari naye ko dikhti thi. Sirf asal uid badalne par ye
  // account-bandhi haalat saaf hoti hai; same-uid retry/token refresh
  // par kuch nahi chhedta, aur guest se login par customer ka type
  // kiya naam/phone/address form bacha rehta hai (wo usi ka hai).
  // Address/profile dobara load neeche wala effect khud karta hai.
  const prevUidRef=useRef(user?.uid||null);
  useEffect(()=>{
    const prevUid=prevUidRef.current;
    const uid=user?.uid||null;
    prevUidRef.current=uid;
    if(!prevUid||prevUid===uid)return;
    setF({name:user?.name||'',phone:''});
    setPhoneTouched(false);setNameTouched(false);
    setAddresses([]);setSelectedAddrId(null);
    setLoadingAddrs(true);setAddrLoadError(false);addrsLoadedRef.current=false;
    setShowNewForm(false);
    setNewAddr({label:'Home',line1:'',line2:'',city:'',pincode:'',is_default:false});
    addrDraftOwnerRef.current=uid;addrDraftRestoredRef.current=false;
    setAddrErrField('');
    setAppliedCoupon(null);setCouponCode('');setCouponError('');
    clearCouponDraft();couponDraftOwnerRef.current=uid;couponDraftRestoredRef.current=false;
    setCouponCatState({key:'',ok:true});
    setRewardApplied(0);setRewardState({uid:null,balance:0,error:false});
    clearRewardDraft();rewardDraftOwnerRef.current=uid;rewardDraftRestoredRef.current=false;
    setOrderError('');
    rzpOrderRef.current=null;rzpKeyRef.current='';rzpPaidRef.current=false;
  },[user]);
  const deliveryCharge=(deliveryInfo&&deliveryInfo.available)?deliveryInfo.charge:(shopSettings.delivery_charge ?? 30);
  const finalAmount=Math.max(0,cartTotal-discount+deliveryCharge);
  useEffect(()=>{
    let active=true;
    (async()=>{
      if(!user){setShowNewForm(true);setLoadingAddrs(false);return;}
      if(!window.RKProfile){setAddrLoadError(true);if(!addrsLoadedRef.current)setShowNewForm(true);setLoadingAddrs(false);return;}
      try{
        // allSettled: profile fail ho to bhi saved addresses na rukein.
        const [addrRes,profileRes]=await Promise.allSettled([window.RKProfile.loadAddresses(user.uid),window.RKProfile.loadProfile(user.uid)]);
        if(!active)return;
        const profile=profileRes.status==='fulfilled'?profileRes.value:null;
        setF(prev=>({name:prev.name||profile?.name||'',phone:prev.phone||normalizePhone(profile?.phone)||''}));
        const addrs=addrRes.status==='fulfilled'?addrRes.value:null;
        // loadAddresses error par null deta hai ([] nahi) — pehle checkout
        // use khaali list mankar saved addresses gayab karke naya form khol
        // deta tha, bina bataye ki load fail hua; customer duplicate address
        // bana sakta tha. Ab sachcha error + Dobara try dikhta hai, maujooda
        // list/selection rehti hai, naya form sirf pehle load par fallback hai.
        if(addrs==null){setAddrLoadError(true);if(!addrsLoadedRef.current)setShowNewForm(true);return;}
        addrsLoadedRef.current=true;
        setAddrLoadError(false);
        setAddresses(addrs);
        const def=addrs.find(a=>a.is_default)||addrs[0];
        // Retry safal ho aur customer naya address type kar chuka ho to uska
        // form/selection mat badlo — saved list upar aa hi gayi hai.
        const typed=newAddrRef.current;
        const formTyped=!!(typed.line1.trim()||typed.line2.trim()||typed.city.trim()||typed.pincode.trim());
        if(formTyped)return;
        // Bug fix: explicitly close the new-address form when a saved address is found.
        // Previously only the "no address" branch touched showNewForm, so if it had
        // been set true on an earlier run, the form stayed open even after a saved
        // address loaded — showing both the address card and the empty form together.
        if(def){setSelectedAddrId(def.id);setShowNewForm(false);}else setShowNewForm(true);
      }catch(err){if(active){setAddrLoadError(true);if(!addrsLoadedRef.current)setShowNewForm(true);}}
      finally{if(active)setLoadingAddrs(false);}
    })();
    return()=>{active=false;};
  },[user,addrReload]);

  // ── GPS: optional, best-effort delivery-distance check ──────────────
  // Never blocks checkout. If denied/unsupported/failed, user proceeds
  // with their saved/manual address exactly as before.
  const handleUseLocation=async()=>{
    if(!window.RKLocation||!window.RKDelivery){return;}
    // Guard ref mein: locState state update render ke baad lagta hai,
    // isliye tez doosra tap purana state dekh kar doosra GPS fetch bhej
    // deta tha — ek safal aur doosra fail ho to fail wala baad mein
    // aakar safal location mita deta tha.
    if(locBusyRef.current)return;
    locBusyRef.current=true;
    const prevInfo=deliveryInfo;
    setLocState('loading');
    try{
      // BUG FIX: admin ke Settings page se delivery radius/charge load hone ka wait
      // karte hain taaki hamesha latest values use ho, hardcoded values nahi.
      if(window.RKDelivery.ready)await window.RKDelivery.ready;
      const pos=await window.RKLocation.getCurrentPosition(!!prevInfo);
      const info=window.RKDelivery.calculate(pos.lat,pos.lng);
      setDeliveryInfo({...info,lat:pos.lat,lng:pos.lng});
      setLocState('success');
      // Bubble the resolved distance up to the header (App level). This never
      // triggers GPS itself — it only reacts to checkout's own optional fetch.
      if(onLocationResolved)onLocationResolved(info.distanceKm);
    }catch(err){
      // Refresh fail par pehle se detected location mat mitao: GPS timeout
      // se purani location galat sabit nahi hoti. Pehle deliveryInfo null
      // ho jaata tha — free/distance wala charge fallback charge par
      // chala jaata tha, out-of-range wala admin-verify note gayab ho
      // jaata tha aur order ke saath location bhi nahi jaati thi. Ab
      // purani location rehti hai aur toast sach batata hai. Pehli baar
      // fail ho (koi purani location nahi) to purana denied/error raasta.
      if(prevInfo){
        setLocState('success');
        showToast('Location refresh nahi hua — purani detected location hi use ho rahi hai');
      }else{
        setLocState(err && err.code===1?'denied':'error');
        setDeliveryInfo(null);
      }
    }finally{
      locBusyRef.current=false;
    }
  };

  // (GPS auto-trigger hata diya gaya hai — permission sirf "Use Current
  // Location" button dabane par manga jata hai.)

  const phone10=normalizePhone(f.phone);
  const isPhoneValid=/^[6-9]\d{9}$/.test(phone10);
  const selectedAddr=addresses.find(a=>a.id===selectedAddrId)||null;
  const saveNewAddress=async(fromKeyboard)=>{
    // Guard ref mein: savingAddr state update render ke baad lagta hai,
    // isliye tez doosra tap purana false dekh kar doosra save bhej deta
    // tha aur naya address duplicate insert ho jaata tha (saveAddress
    // bina id ke hamesha insert karta hai, dedupe nahi hai).
    if(savingAddrRef.current)return;
    // Bharatiya PIN 0 se shuru nahi hota (pehla ank 1-9) — pehle 000000/
    // 012345 jaisa galat pincode bhi 6-ank jaanch pass karke address mein
    // save ho jaata tha aur order ke saath chala jaata tha. Mobile par
    // [6-9] wali jaanch pehle se hai, pincode par ye reh gayi thi.
    const badField=!newAddr.line1.trim()?'line1':!isValidPlaceText(newAddr.line2)?'line2':!isValidPlaceText(newAddr.city)?'city':!/^[1-9]\d{5}$/.test(newAddr.pincode.trim())?'pincode':'';
    if(badField){setAddrErrField(badField);showToast('Address, landmark, city aur 6-digit pincode zaroori hai!');document.getElementById({line1:'addr-line1',line2:'addr-line2',city:'addr-city',pincode:'addr-pin'}[badField])?.focus();return;}
    setAddrErrField('');
    if(!window.RKProfile||!user){showToast('Login zaroori hai!');return;}
    savingAddrRef.current=true;
    setSavingAddr(true);
    const uid=user.uid;
    const snapshot=newAddr;
    try{
      const saved=await window.RKProfile.saveAddress(uid,snapshot);
      // Save dheema ho aur beech mein logout/dusra login ho jaaye to
      // purana address naye account ki screen par select na ho (DB mein
      // wo purane account ke paas hi rehta hai).
      if(userUidRef.current!==uid)return;
      if(saved){
        setAddresses(prev=>prev.some(a=>a.id===saved.id)?prev:[...(snapshot.is_default?prev.map(a=>({...a,is_default:false})):prev),saved]);
        // Save ke dauraan form mein sudhaar type ho gaya ho to use
        // saaf karke purana (galat) address select mat karo — badla
        // hua form khula rehta hai taaki customer use save kar sake.
        if(newAddrRef.current!==snapshot){showToast('Address save ho gaya, lekin form ke naye badlaav abhi save nahi hue — dobara Save karein.');return;}
        setSelectedAddrId(saved.id);setShowNewForm(false);if(fromKeyboard)requestAnimationFrame(()=>{if(document.activeElement===document.body)document.querySelector('[data-co-addr-add]')?.focus();});setNewAddr({label:'Home',line1:'',line2:'',city:'',pincode:'',is_default:false});showToast('Address save ho gaya! 📍');
      }
      else showToast('Address save nahi hua.');
    }catch(err){if(userUidRef.current===uid)showToast('Error! Dobara try karo.');}
    finally{savingAddrRef.current=false;setSavingAddr(false);}
  };
  // Razorpay checkout script ko ek baar load karo (cache karke).
  // Pehle script sirf Pay dabane par load hota tha — DNS+TLS+download
  // ka poora intezaar payment window khulne se pehle lagta tha, dheeme
  // net par customer ko button atka hua lagta tha. Ab Razorpay chunte
  // hi (neeche wala effect) script peeche load ho jaata hai; Pay par
  // wahi promise milta hai. COD chunne par script load hi nahi hota.
  // Payment ka asal flow (draft/order/verify) bilkul waisa hi hai.
  const loadRazorpayScript=()=>{
    if(window.Razorpay)return Promise.resolve();
    if(rzpScriptRef.current)return rzpScriptRef.current;
    rzpScriptRef.current=new Promise((resolve,reject)=>{
      const s=document.createElement('script');
      s.src='https://checkout.razorpay.com/v1/checkout.js';
      s.onload=()=>resolve();
      s.onerror=()=>{rzpScriptRef.current=null;reject(new Error('Razorpay script load nahi hua'));};
      document.head.appendChild(s);
    });
    return rzpScriptRef.current;
  };
  // Razorpay select hote hi script preload — fail ho to chup raho,
  // Pay dabane par asal load phir try hoga aur error wahi dikhega.
  useEffect(()=>{if(pay==='razorpay')loadRazorpayScript().catch(()=>{});},[pay]);
  const handleRazorpayOrder=async(addressPayload,locationPayload)=>{
    setRzpBusy(true);
    setOrderError('');
    try{
      if(!RZP_KEY_ID){setOrderError('⚠️ Online payment abhi setup nahi hua — COD chunein.');setRzpBusy(false);return;}
      // Guest/session expired hone par order record ke bina payment na ho (paisa waste)
      if(!user){setOrderError('⚠️ Online payment ke liye login zaroori hai. Pehle login karein.');setRzpBusy(false);return;}
      await loadRazorpayScript();
      // ── 1) DRAFT order (status='pending_payment') — SIRF pehli baar.
      //    createDraft: stock/coupon/rewards par KUCH bhi nahi chalta — sab
      //    payment SUCCESS par server ka finalize_paid_order() ACID txn me
      //    karta hai. Cancel/fail = draft rehta hai (history se hide), retry
      //    par wahi draft reuse hota hai → duplicate rows nahi.
      // Pehle se bana draft sirf tabhi reuse karo jab amount bilkul same ho
      // (cart ya delivery charge badal gaya ho to naya draft banao).
      const wantKey=JSON.stringify([Math.round(finalAmount*100),addressPayload,locationPayload]);
      let result=(rzpKeyRef.current===wantKey)?rzpOrderRef.current:null;
      if(!result){
        result=await window.RKOrders.createDraft(user.uid,{cart,cartTotal,address:addressPayload,paymentMethod:'razorpay',promoCode,discount,rewardsPoints:rewardApplied,...locationPayload});
        if(!result){setRzpBusy(false);setOrderError('⚠️ Order save nahi hua. Kripya dobara try karein.');return;}
        if(result.migrationRequired){setRzpBusy(false);setOrderError('⚠️ Payment system update pending — thodi der baad try karein ya COD chunein.');return;}
        if(result.blocked){setRzpBusy(false);setOrderError('⚠️ Aapka account blocked hai — admin se sampark karein.');return;}
        // S-M4: server validation error (jaise "Minimum order ₹499 hai") user ko dikhao.
        if(result.error){setRzpBusy(false);setOrderError('⚠️ '+result.error);return;}
        // Razorpay ka amount HAMESHA server ke final_amount se (client display
        // se nahi) — 1-rupee rounding mismatch par payment reject na ho.
        const serverPaise=Math.round(Number(result.finalAmount)*100);
        rzpOrderRef.current={orderId:result.orderId,orderNumber:result.orderNumber,serverPaise};
        rzpKeyRef.current=wantKey;
      }
      const {orderId,orderNumber}=result;
      // Fresh draft: server ka final_amount; reused draft: pehle save kiya hua serverPaise.
      const payPaise=(typeof result.serverPaise==='number')
        ? result.serverPaise
        : Math.round(Number(result.finalAmount||finalAmount)*100);
      // 2) Server se Razorpay order banao (secret server par hai)
      // S-M7: caller auth — session ho to token bhejo; guest ho to null bhejo
      // (server guest draft ko bina auth ke allow karta hai, logged-in draft
      // par bina token ke 403 deta hai). Yahan fail-closed mat karo — guest
      // checkout toot jayega.
      const { data: { session } } = await supabase.auth.getSession();
      const accessToken = session?.access_token || null;
      const r=await fetch('/api/razorpay-order',{
        method:'POST',headers:{'Content-Type':'application/json'},
        // orderId server ko bhi bhejo — server DB ke final_amount se amount
        // verify karta hai aur DRAFT state guard lagata hai (paid/non-draft
        // order par dobara payment initiate hi nahi hoga)
        body:JSON.stringify({amount:payPaise,receipt:orderNumber,orderId,accessToken,notes:{orderNumber,orderId:orderId||''}}),
      });
      const o=await r.json().catch(()=>({}));
      if(!r.ok||!o.orderId){setRzpBusy(false);setOrderError(o.error?'⚠️ '+o.error:'⚠️ Online payment shuru nahi hua — thodi der baad try karein ya COD chunein.');return;}
      const rzpOrderId=o.orderId;
      // handler ke baad modal dismiss ho — fake "cancel" na mark ho jaye
      rzpPaidRef.current=false;
      // 3) Razorpay checkout kholo
      const rzp=new window.Razorpay({
        key:o.keyId||RZP_KEY_ID,
        amount:o.amount,
        currency:o.currency||'INR',
        name:'RK Grocery Mart',
        description:`Order ${orderNumber}`,
        order_id:rzpOrderId,
        handler:async(resp)=>{
          // 4) Signature server par verify karo — sirf tabhi order PAID hoga
          rzpPaidRef.current=true;
          const v=await fetch('/api/razorpay-verify',{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({
              orderId,orderNumber,
              razorpay_order_id:resp.razorpay_order_id,
              razorpay_payment_id:resp.razorpay_payment_id,
              razorpay_signature:resp.razorpay_signature,
              amount:payPaise/100,
              userId:user?.uid||null,
              customer_name:f.name.trim(),
              mobile:phone10,
            }),
          });
          const vr=await v.json().catch(()=>({}));
          if(vr.verified){
            // Cart sirf VERIFIED payment ke baad clear hota hai (pehle nahi)
            rzpOrderRef.current=null;rzpKeyRef.current='';
            if(window.RKCart)window.RKCart.clearCart();
            clearCouponDraft();clearRewardDraft();
            setRzpBusy(false);
            onSuccess(orderNumber,'razorpay',locationPayload.admin_review_needed);
          } else {
            // Payment capture ho chuka hai par verify fail — webhook Razorpay se
            // order ko khud confirm kar dega (tab tak draft pending_payment hai,
            // koi asli order nahi bana). User ko galat success dikhana theek nahi.
            rzpOrderRef.current=null;rzpKeyRef.current='';
            setRzpBusy(false);
            setOrderError('⚠️ Payment mila hai, confirm hone mein 1-2 min — order history me check karein.');
          }
        },
        modal:{
          ondismiss:()=>{
            if(rzpPaidRef.current)return; // payment ho chuki — cancel mat mark karo
            setRzpBusy(false);
            // Server par draft ko 'cancelled' mark karo (state machine) —
            // stock/coupon/rewards par koi asar nahi, retry par draft reuse hoga.
            fetch('/api/razorpay-failed',{method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({orderId,razorpay_order_id:rzpOrderId,reason:'User dismissed payment window',event:'cancelled'})}).catch(()=>{});
            showToast('Payment window band hua — order save nahi hua, dobara try kar sakte hain');
          },
        },
        theme:{color:'#D32F2F'},
        prefill:{name:f.name.trim(),contact:phone10,email:user?.email||''},
      });
      rzp.on('payment.failed',(resp)=>{
        if(rzpPaidRef.current)return;
        setRzpBusy(false);
        setOrderError('⚠️ Payment fail hui — kripya dobara try karein ya COD chunein.');
        // DB me draft ko 'failed' mark karo (paid order par kabhi downgrade nahi hota)
        fetch('/api/razorpay-failed',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({orderId,razorpay_order_id:rzpOrderId,
            reason:resp?.error?.description||resp?.error?.reason||'Payment failed',
            event:'failed'})}).catch(()=>{});
      });
      rzp.open();
    }catch(err){
      console.error('[CheckoutForm] razorpay:',err?.message||err);
      setRzpBusy(false);
      setOrderError('⚠️ Online payment mein error — dobara try karein ya COD chunein.');
    }
  };
  const handlePlaceOrder=async()=>{
    // Session checkout ke beech mein expire ho to bina save hue order ka
    // fake success screen kabhi na dikhe — pehle hi login mango.
    if(!user){showToast('Order place karne ke liye pehle login karein!');return;}
    setPhoneTouched(true);
    setNameTouched(true);
    setOrderError('');
    // Naam/phone par focus pehle se jaata tha, payment/address par sirf
    // toast aata tha — lambi checkout page par customer ko khud dhoondhna
    // padta tha galti kahan hai, keyboard/screen-reader par focus Order
    // button par hi atka rehta tha. Ab teeno par wahi focus pattern.
    if(!isValidPersonName(f.name)){showToast(f.name.trim()?'Sahi naam daalein — sirf ank/symbol nahi chalega!':'Naam zaroori hai!');document.getElementById('co-name')?.focus();return;}
    if(!isPhoneValid){showToast('Sahi 10-digit mobile number daalein!');document.getElementById('co-phone')?.focus();return;}
    if(!pay){showToast('Payment method chunein!');document.querySelector('[data-co-pay]')?.focus();return;}
    // Naya-address form khula ho aur usmein kuch bhara ho to order roko:
    // pehle handlePlaceOrder sirf selectedAddr dekhta tha, isliye customer
    // naya (Office) address bharkar Save dabaye bina Order Confirm daba de
    // to order chup-chaap purane selected (Home) address par chala jaata
    // tha aur bhara hua naya address order mein jaata hi nahi tha. Khaali
    // form ya sirf label badla ho to block nahi — purana selected address
    // hi iraada maana jaayega, pehle jaisa hi.
    if(showNewForm&&[newAddr.line1,newAddr.line2,newAddr.city,newAddr.pincode].some(v=>v.trim())){
      showToast('Naya address pehle Save karein — ya Cancel karke purana address use karein.');
      document.querySelector('[data-co-addr-save]')?.focus();
      return;
    }
    if(!selectedAddr){showToast('Delivery address chunein ya add karein!');(document.querySelector('[data-co-addr-option]')||document.querySelector('[data-co-addr-add]'))?.focus();return;}
    // Purana saved address (validation se pehle ka) city/pincode bina ya
    // galat ho sakta hai — checkout use dobara check hi nahi karta tha,
    // isliye order khaali city ke saath jaata tha aur orders.js uski jagah
    // hardcoded 'Prayagraj' bhar deta tha (galat sheher order par chhap
    // jaata tha, delivery wala ulajhta tha). Ab adhoora address order
    // rokta hai aur naya-address form khul jaata hai taaki customer sahi
    // address save karke aage badhe. Sahi saved address bilkul waisa hi
    // chalta hai; landmark (line2) khaali ho to block nahi — woh vaikalpik hai.
    if(!String(selectedAddr.line1||'').trim()||!isValidPlaceText(selectedAddr.city)||!/^[1-9]\d{5}$/.test(String(selectedAddr.pincode||'').trim())){
      showToast('Selected address adhoora hai (city/pincode sahi nahi) — naya address add karke order karein.');
      setShowNewForm(true);
      requestAnimationFrame(()=>document.getElementById('addr-line1')?.focus());
      return;
    }
    // Minimum sirf Admin settings se; value na aayi ho to hardcoded number par
    // block mat karo — server order validation asal minimum enforce karta hai
    // aur uska error user ko dikh jaata hai.
    if(shopSettings.min_order!=null && finalAmount < shopSettings.min_order){showToast(`Minimum order ₹${shopSettings.min_order} hai — ₹${(shopSettings.min_order-finalAmount).toFixed(0)} aur add karein.`);return;}
    const addressPayload={name:f.name.trim(),phone:phone10,line1:selectedAddr.line1,line2:selectedAddr.line2||'',city:selectedAddr.city||'',pincode:selectedAddr.pincode||''};
    // GPS is optional and never blocks checkout. If it resolved and the
    // location looks out of the normal delivery range, we don't stop the
    // order — we just flag it so the admin can verify and accept/reject.
    // Delivery charge hamesha bhejo — GPS deny ho to upar wala fallback
    // (shopSettings.delivery_charge, ₹30) warna draft/RPC mein charge 0 aa
    // jata hai: screen par ₹30 dikhta, par charge/record mein ₹0 — dukaan
    // ko nuksaan + dikhaya gaya total aur liya gaya amount alag ho jate.
    let locationPayload={delivery_charge:deliveryCharge,delivery_status:'unknown'};
    if(deliveryInfo){
      const validation=window.RKDelivery.validate(deliveryInfo.lat,deliveryInfo.lng);
      locationPayload={
        ...locationPayload,
        latitude:deliveryInfo.lat,longitude:deliveryInfo.lng,distance_km:deliveryInfo.distanceKm,
        // delivery_charge bhi store karo — server-side cartTotal verify (razorpay-order)
        // isi order row se delivery fee add karta hai, warna fee wale orders reject ho jaate
        delivery_charge:deliveryInfo.charge||0,
        delivery_status:deliveryInfo.tier.id,admin_review_needed:!validation.valid,
      };
      if(!validation.valid){
        showToast('📍 Aapka address delivery range se bahar hai — admin verify karke confirm karega.',4500);
      }
    }
    if(pay==='razorpay'){
      return handleRazorpayOrder(addressPayload,locationPayload);
    }
    if(pay==='cod'){
      setPlacing(true);
      try{
        let result=null;
        if(window.RKOrders&&user)result=await window.RKOrders.createOrder(user.uid,{cart,cartTotal,address:addressPayload,paymentMethod:pay,promoCode,discount,rewardsPoints:rewardApplied,...locationPayload});
        // Order save nahi hua to kabhi success mat dikhao — na random
        // number, na cart clear. User dobara try karega.
        if(!result){
          setPlacing(false);
          setOrderError('⚠️ Order save nahi hua. Kripya dobara try karein ya thodi der baad try karein.');
          showToast('Order place nahi ho saka, dobara try karein');
          return;
        }
        // S-M4: blocked user ko kabhi success mat dikhao (pehle yahan blocked
        // check hi nahi tha — blocked user ko undefined order number ke saath
        // success screen milta). Server validation error bhi yahin dikhao
        // (jaise "Minimum order ₹499 hai").
        if(result.blocked){setPlacing(false);setOrderError('⚠️ Aapka account blocked hai — admin se sampark karein.');return;}
        if(result.error){setPlacing(false);setOrderError('⚠️ '+result.error);return;}
        const orderNumber=result.orderNumber;
        setPlacing(false);
        if(window.RKCart)window.RKCart.clearCart();
        clearCouponDraft();clearRewardDraft();
        onSuccess(orderNumber,'cod',locationPayload.admin_review_needed);
      }catch(err){
        setPlacing(false);
        setOrderError('⚠️ Kuch galat ho gaya. Kripya dobara try karein.');
        showToast('Order place nahi ho saka');
      }
      return;
    }
    // UPI-QR/UTR verification flow hata diya gaya — ab sirf Razorpay + COD.
    setOrderError('⚠️ Payment method sahi nahi hai — dobara chunein.');
  };

  // Shared Tailwind field styles (kept purely presentational — no ids/classes
  // that any external script depends on are touched here).
  const cardCls="rounded-2xl p-4 mb-3.5";
  const cardStyle={background:'var(--card-bg)',boxShadow:'0 2px 10px rgba(0,0,0,0.05)'};
  const inputCls="w-full mt-1 mb-3 px-3.5 py-2.5 rounded-xl text-sm font-poppins outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]";
  const inputStyle={background:'var(--light)',border:'1.5px solid var(--border)',color:'var(--dark)'};
  const labelCls="text-xs font-semibold font-poppins block";

  return(
    <>
      <div className={`co-card ${cardCls}`} style={cardStyle}>
        <h3 className="co-card-title font-extrabold font-poppins text-sm mt-0 mb-2.5" style={{color:'var(--dark)'}}><span aria-hidden="true">📋</span> Order Summary</h3>
        {cart.slice(0,showAllItems?cart.length:4).map(i=>(
          // Key line key (k) se — ek hi product ke do pack (500ml + 1L) ki
          // alag cart line hoti hain, sirf id key par dono ki key ek ho
          // jaati thi. Unit bhi dikhao (cart drawer jaisa) taaki dono pack
          // summary mein alag pehchane jaayein.
          <div key={i.k||i.id} className="osi flex justify-between items-center gap-2 text-xs font-poppins py-1" style={{color:'var(--dark)'}}>
            <span className="flex items-center gap-2 min-w-0">
              <SafeImg src={i.image} alt="" width={32} height={32} thumbWidth={96} loading="lazy" decoding="async" className="w-8 h-8 rounded-lg object-contain flex-shrink-0" style={{background:'var(--photo-bg,#FFFFFF)',boxSizing:'border-box',padding:2}}
                fallback={<div className="w-8 h-8 rounded-lg flex items-center justify-center text-base flex-shrink-0" style={{background:'var(--light)'}} aria-hidden="true">🛒</div>}/>
              <span className="truncate">{i.name}{i.unit?<span style={{color:'var(--gray)'}}> ({i.unit})</span>:null} ×{i.qty}</span>
            </span>
            <span className="flex-shrink-0"><b>₹{(i.price*i.qty).toFixed(0)}</b></span>
          </div>
        ))}
        {cart.length>4&&<button type="button" aria-expanded={showAllItems} onClick={()=>setShowAllItems(v=>!v)} className="text-[11px] font-bold font-poppins" style={{color:'var(--primary-dark)',background:'none',border:'none',cursor:'pointer',padding:'6px 0',minHeight:40}}>{showAllItems?'Kam dikhayein ▴':`+${cart.length-4} more items — saare dikhayein ▾`}</button>}
        {/* BUG FIX (Critical #3): coupon code input — admin ke banaye coupons ab yahan se apply ho sakte hain */}
        <div className="mt-2.5 pt-2 " style={{borderTop:'1px dashed var(--border)'}}>
          {!appliedCoupon?(
            <div className="flex gap-2">
              <input className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs font-poppins outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]" style={inputStyle} placeholder="Coupon code" maxLength={64} name="coupon" data-coupon-input autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="go" aria-label="Coupon code" aria-invalid={couponError?true:undefined} aria-describedby={couponError?'co-coupon-error':undefined} value={couponCode} onChange={e=>{setCouponCode(e.target.value.toUpperCase());setCouponError('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();handleApplyCoupon(true);}}}/>
              <button type="button" className="addr-add-btn px-3.5 rounded-xl text-xs font-bold font-poppins flex-shrink-0" style={{background:'var(--primary-light)',color:'var(--primary-dark)',width:'auto',flexShrink:0}} aria-disabled={couponChecking||!couponCode.trim()} aria-busy={couponChecking} onClick={e=>handleApplyCoupon(e.detail===0)}>{couponChecking?'...':'Apply'}</button>
            </div>
          ):(
            <div className="flex justify-between items-center rounded-xl px-3 py-2 text-xs font-poppins" style={{background:'var(--light)'}}>
              <span>{couponTargetLost
                ?<><span aria-hidden="true">🎟️</span> <b>{appliedCoupon.code}</b> — ye coupon ab is cart/account par nahi chalta, abhi discount nahi laga</>
                :couponBelowMin
                ?<><span aria-hidden="true">🎟️</span> <b>{appliedCoupon.code}</b> — ye coupon ₹{appliedCoupon.min} ya zyada ke order par chalega, abhi discount nahi laga</>
                :<><span aria-hidden="true">🎟️</span> <b>{appliedCoupon.code}</b> applied — ₹{couponDiscount.toFixed(0)} OFF</>}</span>
              <button type="button" data-coupon-remove aria-label="Coupon hatayein" onClick={e=>handleRemoveCoupon(e.detail===0)} style={{background:'none',border:'none',color:'var(--gray)',cursor:'pointer',padding:'6px 10px',minHeight:40,minWidth:40,margin:'-4px -6px -4px 4px',flexShrink:0}}>✕</button>
            </div>
          )}
          {couponError&&<div id="co-coupon-error" className="text-[11px] font-poppins font-semibold mt-1" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> {couponError}</div>}
        </div>
        {/* Reward points redeem — 100 pts = ₹10 (server-side validated) */}
        {user&&usableRewardPts>=100&&(
          <div className="mt-2 pt-2" style={{borderTop:'1px dashed var(--border)'}}>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-bold font-poppins uppercase tracking-wide" style={{color:'var(--gray)'}}><span aria-hidden="true">⭐</span> Reward Points</span>
              <span className="text-[11px] font-poppins font-bold" style={{color:'var(--tint-yellow-text)'}}>{usableRewardPts} pts = ₹{Math.floor(usableRewardPts/10)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" aria-disabled={rewardApplied<=0} onClick={()=>{if(rewardApplied>0)setRewardApplied(a=>Math.max(0,a-100));}} aria-label="Points kam karo"
                className={`relative w-9 h-9 rounded-lg font-black text-base after:absolute after:content-[''] after:-inset-1 ${rewardApplied<=0?'opacity-30':''}`} style={{background:'var(--light)',color:'var(--primary-dark)',border:'1.5px solid var(--border)'}}>−</button>
              {/* aria-live: points +/- ya Apply All/Clear par kitne points
                  lage ye screen-reader ko announce hi nahi hota tha —
                  sirf total badalta sunta tha, points ki ginti andaze se
                  lagani padti thi (cart quantity wala hi pattern). */}
              <div aria-live="polite" aria-atomic="true" className="flex-1 text-center text-xs font-extrabold font-poppins rounded-lg py-2" style={{background:'var(--light)',color:'var(--dark)'}}>
                {rewardApplied>0?<><span className="sr-only">Apply kiye gaye reward points </span>{rewardApplied} pts (−₹{rewardDiscount})</>:<><span className="sr-only">Koi reward points apply nahi hain — </span>Apply points karo</>}
              </div>
              <button type="button" aria-disabled={rewardApplied+100>usableRewardPts} onClick={()=>{if(rewardApplied+100<=usableRewardPts)setRewardApplied(a=>Math.min(usableRewardPts,a+100));}} aria-label="Points badhao"
                className={`relative w-9 h-9 rounded-lg font-black text-base after:absolute after:content-[''] after:-inset-1 ${rewardApplied+100>usableRewardPts?'opacity-30':''}`} style={{background:'var(--light)',color:'var(--primary-dark)',border:'1.5px solid var(--border)'}}>+</button>
              {/* Stepper se kuch points lage hon to bhi 'Apply All' bacha rahe —
                  pehle rewardApplied>0 par button 'Clear' ban jaata tha, saare
                  points ek tap mein lagane ka raasta hi nahi bachta tha. */}
              <button type="button" onClick={()=>setRewardApplied(rewardApplied>=usableRewardPts?0:usableRewardPts)}
                className="px-3 py-2 rounded-lg text-[11px] font-bold font-poppins" style={{background:'var(--tint-yellow-bg)',color:'var(--tint-yellow-text)',border:'1px solid var(--tint-yellow-border)',minHeight:40,marginTop:-2,marginBottom:-2}}>
                {rewardApplied>=usableRewardPts?'Clear':'Apply All'}
              </button>
            </div>
            <div className="text-[10px] font-poppins mt-1" style={{color:'var(--muted)'}}>100 points = ₹10 discount • Is order par max {usableRewardPts} pts use ho sakte hain</div>
          </div>
        )}
        {rewardLoadError&&(
          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] font-poppins font-semibold" style={{background:'var(--light)',color:'var(--red)'}} role="alert">
            <span><span aria-hidden="true">⚠️</span> Reward points load nahi hue — internet check karein.</span>
            <button type="button" onClick={()=>setRewardReload(n=>n+1)} className="flex-shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold font-poppins" style={{background:'var(--primary-light)',color:'var(--primary-dark)',border:'none',cursor:'pointer',minHeight:40,marginTop:-4,marginBottom:-4}}>Dobara try karein</button>
          </div>
        )}
        <div className="mt-2 text-xs font-poppins" style={{color:'var(--gray)'}}>
          <div className="flex justify-between"><span>Subtotal</span><span>₹{cartTotal.toFixed(0)}</span></div>
          {couponDiscount>0&&<div className="flex justify-between" style={{color:'var(--primary)'}}><span>Coupon Discount</span><span>−₹{couponDiscount.toFixed(0)}</span></div>}
          {rewardDiscount>0&&<div className="flex justify-between" style={{color:'var(--tint-yellow-text)'}}><span><span aria-hidden="true">⭐</span> Reward Discount</span><span>−₹{rewardDiscount.toFixed(0)}</span></div>}
          {deliveryCharge>0&&<div className="flex justify-between"><span>Delivery Charge</span><span>₹{deliveryCharge.toFixed(0)}</span></div>}
        </div>
        <div className="flex justify-between font-extrabold font-poppins text-sm mt-2 pt-2" style={{borderTop:'1px solid var(--border)'}}>
          <span>Total</span><span style={{color:'var(--primary)'}}>₹{finalAmount.toFixed(0)}</span>
        </div>
        {shopSettings.min_order!=null && finalAmount < shopSettings.min_order && <div className="text-[11px] font-bold font-poppins mt-1.5" style={{color:'var(--accent-pink)'}}><span aria-hidden="true">⚠️</span> Minimum order ₹{shopSettings.min_order} hai — ₹{(shopSettings.min_order-finalAmount).toFixed(0)} aur add karein.</div>}
        {/* Screen-reader: coupon/points/delivery charge badalne par
            total chup-chaap badal jaata tha, announce nahi hota tha.
            Ye sr-only status naya total (aur minimum-order kam ho to
            kitna aur chahiye) announce karega; dikhna waisa hi. */}
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{`Total ₹${finalAmount.toFixed(0)}.${shopSettings.min_order!=null&&finalAmount<shopSettings.min_order?` Minimum order ₹${shopSettings.min_order} hai — ₹${(shopSettings.min_order-finalAmount).toFixed(0)} aur add karein.`:''}`}</span>
      </div>

      <div className={`co-card ${cardCls}`} style={cardStyle}>
        <h3 className="co-card-title font-extrabold font-poppins text-sm mt-0 mb-2.5" style={{color:'var(--dark)'}}><span aria-hidden="true">🙋</span> Contact Details</h3>
        {/* maxLength seema (naam 80, label 40, pata 200, city 60): pehle koi seema nahi thi, galti se vishaal paste seedha order/address database aur admin list mein jaata tha. Seema aam naam-pate se kahin badi hai, purana lamba pata value mein waisa hi rehta hai. */}
        <label className={labelCls} htmlFor="co-name" style={{color:'var(--gray)'}}>Aapka naam *</label>
        <input id="co-name" maxLength={80} name="name" autoComplete="name" enterKeyHint="next" autoCapitalize="words" className={inputCls} style={inputStyle} placeholder="Aapka naam *" value={f.name} aria-invalid={nameTouched&&!isValidPersonName(f.name)?true:undefined} aria-describedby={nameTouched&&!isValidPersonName(f.name)?'co-name-error':undefined} onChange={e=>setF({...f,name:e.target.value})} onBlur={()=>setNameTouched(true)} required/>
        {nameTouched&&!isValidPersonName(f.name)&&<div id="co-name-error" className="text-[11px] font-poppins font-semibold -mt-2 mb-3" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> {f.name.trim()?'Sahi naam daalein — sirf ank/symbol nahi chalega':'Naam zaroori hai'}</div>}
        <label className={labelCls} htmlFor="co-phone" style={{color:'var(--gray)'}}>Mobile number *</label>
        <input id="co-phone" name="phone" autoComplete="tel-national" enterKeyHint="next" className={inputCls} style={inputStyle} type="tel" inputMode="numeric" maxLength="15" placeholder="10-digit mobile number *" value={f.phone} aria-invalid={phoneTouched&&!isPhoneValid?true:undefined} aria-describedby={phoneTouched&&!isPhoneValid?'co-phone-error':undefined} onChange={e=>setF({...f,phone:phoneInputValue(e.target.value)})} onBlur={()=>setPhoneTouched(true)} required/>
        {phoneTouched&&!isPhoneValid&&<div id="co-phone-error" className="text-[11px] font-poppins font-semibold -mt-2" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> Sahi 10-digit mobile number daalein (jaise 9876543210)</div>}
      </div>

      <div className={`co-card ${cardCls}`} style={cardStyle}>
        <h3 className="co-card-title font-extrabold font-poppins text-sm mt-0 mb-2.5" style={{color:'var(--dark)'}}><span aria-hidden="true">📍</span> Delivery Address</h3>
        {/* Location ka result (charge/distance/ETA ya range se bahar) card
            mein chup-chaap aa jaata tha — screen-reader customer ko pata
            hi nahi chalta tha, sirf button ka naam badalta tha. Ye
            hamesha-mounted sr-only live region wahi summary announce
            karta hai; card par role=status lagana kaafi nahi hota kyunki
            content ke saath DOM mein aane wala live region aksar
            announce hi nahi hota (toast wala sabak). */}
        <span className="sr-only" role="status" aria-live="polite">{deliveryInfo?`Location detect hua. ${deliveryInfo.label}. ${deliveryInfo.available?`Delivery charge ${deliveryInfo.charge===0?'FREE':'₹'+deliveryInfo.charge}. Distance ${deliveryInfo.distanceKm<1?Math.round(deliveryInfo.distanceKm*1000)+' meter':deliveryInfo.distanceKm.toFixed(1)+' km'}. ETA ${deliveryInfo.eta}.`:'Hum is location par deliver nahi karte.'}`:locState==='denied'?'Location access nahi mila — address manually bharein.':locState==='error'?'Location detect nahi hua — address manually bharein ya dobara try karein.':''}</span>
        {(selectedAddrId||showNewForm)&&(
          <div className="mb-2.5">
            <button type="button" aria-disabled={locState==='loading'} aria-busy={locState==='loading'} onClick={handleUseLocation}
              className="w-full text-left rounded-xl px-3.5 py-2.5 text-xs font-bold font-poppins"
              style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>
              {locState==='loading'?<><span aria-hidden="true">⏳</span> Location detect ho rahi hai…</>
                :locState==='success'?<><span aria-hidden="true">✅</span> Location Detected — Tap to refresh</>
                :locState==='denied'?<><span aria-hidden="true">🔓</span> Retry Location Access</>
                :locState==='error'?<><span aria-hidden="true">⚠️</span> Retry Location</>
                :<><span aria-hidden="true">📍</span> Use Current Location</>}
            </button>
            {deliveryInfo&&(
              <div className="rounded-xl p-3 mt-2" style={{background:'var(--light)',border:'1px solid var(--border)'}}>
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl" aria-hidden="true">{deliveryInfo.emoji}</span>
                  <div className="min-w-0">
                    <div className="font-bold font-poppins text-xs" style={{color:'var(--dark)'}}>{deliveryInfo.label}</div>
                    {deliveryInfo.available
                      ?<div className="text-[11px] font-poppins" style={{color:'var(--gray)'}}>Delivery charge: {deliveryInfo.charge===0?<span style={{color:'var(--primary)',fontWeight:700}}>FREE</span>:<span style={{fontWeight:700}}>₹{deliveryInfo.charge}</span>}</div>
                      :<div className="text-[11px] font-poppins font-semibold" style={{color:'var(--red)'}}>Hum is location par deliver nahi karte.</div>}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-2.5">
                  <div>
                    <div className="text-[10px] font-poppins" style={{color:'var(--gray)'}}><span aria-hidden="true">📍</span> Distance</div>
                    <div className="text-xs font-bold font-poppins" style={{color:'var(--dark)'}}>{deliveryInfo.distanceKm<1?Math.round(deliveryInfo.distanceKm*1000)+' m':deliveryInfo.distanceKm.toFixed(1)+' km'}</div>
                  </div>
                  {deliveryInfo.available&&<>
                    <div>
                      <div className="text-[10px] font-poppins" style={{color:'var(--gray)'}}><span aria-hidden="true">💰</span> Delivery</div>
                      <div className="text-xs font-bold font-poppins" style={{color:'var(--dark)'}}>{deliveryInfo.charge===0?'FREE':'₹'+deliveryInfo.charge}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-poppins" style={{color:'var(--gray)'}}><span aria-hidden="true">⏱️</span> ETA</div>
                      <div className="text-xs font-bold font-poppins" style={{color:'var(--dark)'}}>{deliveryInfo.eta}</div>
                    </div>
                  </>}
                </div>
                {!deliveryInfo.available&&(
                  <div className="text-[11px] font-poppins font-semibold mt-2" style={{color:'var(--red)'}}>
                    <span aria-hidden="true">❌</span> Sorry, aapka location hamari {shopSettings.delivery_radius||8} km delivery range se bahar hai.
                    <br/>{shopSettings.base_city?`Abhi hum sirf ${shopSettings.base_city} aur aas-paas ke areas mein deliver karte hain.`:'Abhi hum sirf apne delivery area mein deliver karte hain.'}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {loadingAddrs?<div className="text-xs font-poppins py-2" style={{color:'var(--gray)'}} role="status" aria-live="polite">Addresses load ho rahe hain…</div>
          :<>
            {addrLoadError&&(
              <div className="rounded-xl p-3 mb-2" role="alert" style={{border:'1.5px solid var(--red)',background:'var(--primary-light)'}}>
                <div className="text-xs font-poppins font-semibold" style={{color:'var(--dark)'}}><span aria-hidden="true">⚠️</span> Saved addresses load nahi hue — internet check karke dobara try karein. Chahein to naya address bhi add kar sakte hain.</div>
                <button className="addr-add-btn rounded-xl px-4 py-2 text-xs font-bold font-poppins mt-2 min-h-10" style={{background:'var(--primary-dark)',color:'#fff'}} onClick={()=>{if(!addresses.length)setLoadingAddrs(true);setAddrReload(n=>n+1);}}>Dobara try karein</button>
              </div>
            )}
            {addresses.length>0&&<div role="radiogroup" aria-label="Saved address chunein">
            {addresses.map((a,i)=>(
              <div key={a.id} data-co-addr-option onClick={()=>{setSelectedAddrId(a.id);setShowNewForm(false);}} role="radio" aria-checked={selectedAddrId===a.id} tabIndex={selectedAddrId===a.id||(!addresses.some(x=>x.id===selectedAddrId)&&i===0)?0:-1} onKeyDown={e=>{if(radioArrowKeys(e))return;if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedAddrId(a.id);setShowNewForm(false);}}}
                className="addr-card rounded-xl p-3 mb-2 cursor-pointer"
                style={{border:`1.5px solid ${selectedAddrId===a.id?'var(--primary)':'var(--border)'}`,background:selectedAddrId===a.id?'var(--primary-light)':'transparent'}}>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold font-poppins" style={{color:'var(--dark)'}}>{a.label}</span>
                  {a.is_default&&<span className="text-[9px] font-extrabold font-poppins px-1.5 py-0.5 rounded" style={{background:'var(--primary-dark)',color:'#fff'}}>DEFAULT</span>}
                </div>
                <div className="text-xs font-poppins mt-0.5" style={{color:'var(--gray)'}}>{a.line1}{a.line2?', '+a.line2:''}<br/>{a.city}{a.pincode?' - '+a.pincode:''}</div>
              </div>
            ))}
            </div>}
            {!showNewForm&&<button className="addr-add-btn w-full text-center rounded-xl py-2.5 text-xs font-bold font-poppins" style={{border:'1.5px dashed var(--border)',color:'var(--primary)'}} data-co-addr-add onClick={()=>setShowNewForm(true)}>+ Naya Address Add Karo</button>}
          </>
        }
        {showNewForm&&(
          <div className="rounded-xl p-3 mt-1.5" style={{border:'1.5px dashed var(--border)'}}>
            <label className={labelCls} htmlFor="addr-label" style={{color:'var(--gray)'}}>Label</label>
            <input id="addr-label" maxLength={40} name="address-label" autoComplete="off" enterKeyHint="next" className={inputCls} style={inputStyle} placeholder="Label (Home/Office)" value={newAddr.label} onChange={e=>setNewAddr({...newAddr,label:e.target.value})}/>
            <label className={labelCls} htmlFor="addr-line1" style={{color:'var(--gray)'}}>Pura pata *</label>
            <input id="addr-line1" maxLength={200} name="address-line1" autoComplete="address-line1" enterKeyHint="next" className={inputCls} style={inputStyle} placeholder="Ghar ka pura pata, gali, makaan no. *" value={newAddr.line1} aria-invalid={addrErrField==='line1'?true:undefined} aria-describedby={addrErrField==='line1'?'addr-form-error':undefined} onChange={e=>{setNewAddr({...newAddr,line1:e.target.value});if(addrErrField==='line1')setAddrErrField('');}} required/>
            <label className={labelCls} htmlFor="addr-line2" style={{color:'var(--gray)'}}>Landmark *</label>
            <input id="addr-line2" maxLength={200} name="address-line2" autoComplete="address-line2" enterKeyHint="next" className={inputCls} style={inputStyle} placeholder="Mohalla / Landmark *" value={newAddr.line2} aria-invalid={addrErrField==='line2'?true:undefined} aria-describedby={addrErrField==='line2'?'addr-form-error':undefined} onChange={e=>{setNewAddr({...newAddr,line2:e.target.value});if(addrErrField==='line2')setAddrErrField('');}} required/>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={labelCls} htmlFor="addr-city" style={{color:'var(--gray)'}}>City *</label>
                <input id="addr-city" maxLength={60} name="city" autoComplete="address-level2" enterKeyHint="next" autoCapitalize="words" className={inputCls} style={inputStyle} placeholder="City *" value={newAddr.city} aria-invalid={addrErrField==='city'?true:undefined} aria-describedby={addrErrField==='city'?'addr-form-error':undefined} onChange={e=>{setNewAddr({...newAddr,city:e.target.value});if(addrErrField==='city')setAddrErrField('');}} required/>
              </div>
              <div>
                <label className={labelCls} htmlFor="addr-pin" style={{color:'var(--gray)'}}>Pincode *</label>
                <input id="addr-pin" name="postal-code" autoComplete="postal-code" inputMode="numeric" maxLength="6" enterKeyHint="done" className={inputCls} style={inputStyle} placeholder="Pincode *" value={newAddr.pincode} aria-invalid={addrErrField==='pincode'?true:undefined} aria-describedby={addrErrField==='pincode'?'addr-form-error':undefined} onChange={e=>{setNewAddr({...newAddr,pincode:e.target.value.replace(/\D/g,'').slice(0,6)});if(addrErrField==='pincode')setAddrErrField('');}} required/>
              </div>
            </div>
            {addrErrField&&<div id="addr-form-error" className="text-[11px] font-poppins font-semibold mb-2" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> {addrErrField==='line1'?'Pura pata zaroori hai':addrErrField==='line2'?'Sahi landmark daalein — sirf ank/symbol nahi chalega':addrErrField==='city'?'Sahi city daalein — sirf ank/symbol nahi chalega':'Sahi 6-digit pincode daalein'}</div>}
            <button className="addr-add-btn w-full rounded-xl py-2.5 text-xs font-bold font-poppins text-white" data-co-addr-save aria-disabled={savingAddr} aria-busy={savingAddr} onClick={e=>saveNewAddress(e.detail===0)} style={{background:'var(--primary-dark)'}}>{savingAddr?'Saving…':<><span aria-hidden="true">💾</span> Address Save Karke Use Karo</>}</button>
            {addresses.length>0&&<button className="addr-add-btn w-full rounded-xl py-2.5 text-xs font-bold font-poppins mt-1.5" style={{color:'var(--gray)'}} aria-disabled={savingAddr} onClick={e=>{if(savingAddrRef.current)return;setShowNewForm(false);if(e.detail===0)requestAnimationFrame(()=>{if(document.activeElement===document.body)document.querySelector('[data-co-addr-add]')?.focus();});}}>Cancel</button>}
          </div>
        )}
        {/* Polish fix: removed target="_blank" — opening a new tab for a simple address-manage
            link felt jarring on mobile. It now navigates in the same tab/flow. */}
        <a href="account.html?tab=addresses" rel="noopener" className="block text-center text-xs font-bold font-poppins mt-2.5" style={{color:'var(--primary)'}}><span aria-hidden="true">✏️</span> Saare Addresses Manage Karo <span aria-hidden="true">→</span></a>
      </div>

      <div className={`co-card ${cardCls}`} style={cardStyle}>
        <h3 className="co-card-title font-extrabold font-poppins text-sm mt-0 mb-2.5" style={{color:'var(--dark)'}}><span aria-hidden="true">💳</span> Payment Method</h3>
        <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Payment method">
          <div data-co-pay onClick={()=>setPay('razorpay')} role="radio" aria-checked={pay==='razorpay'} tabIndex={pay==='cod'?-1:0} onKeyDown={e=>{if(radioArrowKeys(e))return;if(e.key==='Enter'||e.key===' '){e.preventDefault();setPay('razorpay');}}} className="rounded-xl p-3 text-center cursor-pointer"
            style={{border:`1.5px solid ${pay==='razorpay'?'var(--primary)':'var(--border)'}`,background:pay==='razorpay'?'var(--primary-light)':'transparent'}}>
            <div className="text-2xl" aria-hidden="true">💳</div>
            <div className="text-xs font-bold font-poppins mt-1" style={{color:'var(--dark)'}}>Online Payment</div>
            <div className="text-[10px] font-poppins" style={{color:'var(--gray)'}}>Card / UPI / NetBanking</div>
          </div>
          <div onClick={()=>setPay('cod')} role="radio" aria-checked={pay==='cod'} tabIndex={pay==='cod'?0:-1} onKeyDown={e=>{if(radioArrowKeys(e))return;if(e.key==='Enter'||e.key===' '){e.preventDefault();setPay('cod');}}} className="rounded-xl p-3 text-center cursor-pointer"
            style={{border:`1.5px solid ${pay==='cod'?'var(--primary)':'var(--border)'}`,background:pay==='cod'?'var(--primary-light)':'transparent'}}>
            <div className="text-2xl" aria-hidden="true">💵</div>
            <div className="text-xs font-bold font-poppins mt-1" style={{color:'var(--dark)'}}>Cash on Delivery</div>
            <div className="text-[10px] font-poppins" style={{color:'var(--gray)'}}>Ghar pe cash dena</div>
          </div>
        </div>
        {pay==='razorpay'&&(
          <div className="flex items-center gap-2 rounded-xl px-3 py-2.5 mt-2.5 text-[11px] font-poppins font-semibold" style={{background:'var(--tint-blue-bg)',color:'var(--tint-blue-text)',border:'1px solid var(--tint-blue-border)'}}>
            <span aria-hidden="true">🔒</span> Online payment Razorpay se — UPI, cards, netbanking. Payment confirm hote hi order confirm hoga.
          </div>
        )}
      </div>

      {orderError&&<div className="rounded-xl px-3.5 py-2.5 mb-3 text-xs font-poppins font-semibold" role="alert" style={{background:'var(--tint-red-bg)',color:'var(--tint-red-text)'}}><span aria-hidden="true">⚠️</span> {orderError.replace(/^⚠️\s*/,'')}</div>}
      {deliveryInfo&&!deliveryInfo.available&&(
        <div className="rounded-xl px-3.5 py-2.5 mb-3 text-xs font-poppins font-semibold" role="status" style={{background:'var(--tint-yellow-bg)',color:'var(--tint-yellow-text)'}}>
          <span aria-hidden="true">📍</span> Aapka location hamari normal delivery area ({shopSettings.delivery_radius||8} km) se bahar lag raha hai.
          Aap order place kar sakte hain — admin location verify karke order confirm ya cancel karega.
        </div>
      )}
      <button className="place-order-btn w-full text-white font-extrabold font-poppins rounded-2xl py-3.5 text-sm"
        style={{background:'linear-gradient(135deg, var(--primary), var(--primary-dark))',boxShadow:'0 6px 16px rgba(211,47,47,0.35)',color:'var(--on-primary)'}}
        disabled={placing||rzpBusy} onClick={handlePlaceOrder}>
        {placing||rzpBusy?<><span aria-hidden="true">⏳</span> Process Ho Raha Hai...</>:(!pay?<><span aria-hidden="true">💳</span> Payment Method Chunein — ₹{finalAmount.toFixed(0)}</>:pay==='razorpay'?<><span aria-hidden="true">💳</span> Pay Now — ₹{finalAmount.toFixed(0)}</>:<><span aria-hidden="true">📲</span> Order Confirm Karein — ₹{finalAmount.toFixed(0)}</>)} <span aria-hidden="true">→</span>
      </button>
    </>
  );
}
