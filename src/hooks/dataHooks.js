import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { calcDiscount, cardDisplayStock, cardDisplayDiscount, cardDisplayPrice, expandPackCards } from '../lib/helpers';
import { visibleProducts, visibleCategories, onAdminAccessChange, canSeeAdminOnly, mergePetiUnits, isPetiProduct } from '../lib/adminAccess';

// Peti/bori/box rows sirf admin login par aati hain (RLS + inactive);
// unhe alag product nahi, parent item ke multi-unit mein merge karte
// hain. Graahak ke liye ye query chalti hi nahi.
export async function withPetiUnits(products){
  if(!canSeeAdminOnly()||!Array.isArray(products)||!products.length)return products;
  try{
    const {data,error}=await supabase.from('products')
      .select('*,product_images(id,image_url,is_default,sort_order)')
      .or('name.ilike.%peti%,name.ilike.%bori%,name.ilike.%box%')
      .limit(200);
    if(error||!data)return products;
    return mergePetiUnits(products,data.filter(isPetiProduct));
  }catch{return products;}
}

// ── Data Hooks ────────────────────────────────────────────
export function useCategories(){
  const [rawCats,setRawCats]=useState([]);
  const [,setAccessTick]=useState(0);
  const [loading,setLoading]=useState(true);
  const instanceId=useRef(Math.random().toString(36).slice(2)).current;
  const retryTimer=useRef(null);
  // Realtime refetch aur dheema pehla/retry fetch race kar sakte hain —
  // purana result baad mein aakar nayi categories ko overwrite kar deta
  // tha (admin ki band ki category wapas dikhti thi) aur loading bhi
  // pehle band ho jaati thi. Sirf sabse naye fetch ka result lagega.
  const fetchSeq=useRef(0);
  const fetch=useCallback(async(attempt=0)=>{
    const seq=++fetchSeq.current;
    // Pehla fetch fail ho jaye to pehle koi retry nahi tha — realtime sirf
    // DB change par chalta hai, isliye categories poore session khaali
    // rehti thi (aur unpar nirbhar category rails bhi kabhi nahi banti
    // thi), chahe internet turant wapas aa jaye. Exception par loading
    // hamesha true atka rehta tha. Ab error/exception par seemit retry
    // (2s/5s/15s, useShopSettings jaisa); maujooda categories kabhi
    // mit-ti nahi, retry ke dauraan pehla load skeleton hi dikhata hai.
    const tryNo=typeof attempt==='number'?attempt:0;
    try{
      const {data,error}=await supabase.from('categories').select('*,category_images(id,image_url,is_default,sort_order)').eq('is_active',true).order('sort_order');
      if(seq!==fetchSeq.current)return;
      if(error)throw error;
      clearTimeout(retryTimer.current);
      const enrichedCats=(data||[]).map(c=>{const imgs=(c.category_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);const defImg=imgs.find(i=>i.is_default)||imgs[0];return{...c,display_image:defImg?.image_url||c.image_url||null};});
      setRawCats(enrichedCats);setLoading(false);
    }catch{
      if(seq!==fetchSeq.current)return;
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
      }else setLoading(false);
    }
  },[]);
  useEffect(()=>{
    fetch();
    // Realtime callback payload bhejta hai — use attempt number mat samjho.
    const ch=supabase.channel(`cats-rt-${instanceId}`).on('postgres_changes',{event:'*',schema:'public',table:'categories'},()=>fetch()).subscribe();
    // Login/logout par category list taaza: role wale login ko admin-only
    // category RLS se tabhi milegi jab login ke baad dobara fetch ho;
    // logout par neeche wala filter turant chhupa deta hai.
    const offAccess=onAdminAccessChange(()=>{setAccessTick(t=>t+1);fetch();});
    return()=>{clearTimeout(retryTimer.current);supabase.removeChannel(ch);offAccess();};
  },[fetch]);
  // Client filter dusri parat hai (asal raksha RLS): customer ko admin-only
  // category home rail/sidebar/category page/count kahin na dikhe.
  const cats=visibleCategories(rawCats);
  return{cats,loading};
}

export function useBanners(){
  const [banners,setBanners]=useState([]);
  const [loading,setLoading]=useState(true);
  const instanceId=useRef(Math.random().toString(36).slice(2)).current;
  const retryTimer=useRef(null);
  const fetchSeq=useRef(0); // categories jaisa stale-fetch guard (upar dekho)
  const fetch=useCallback(async(attempt=0)=>{
    const seq=++fetchSeq.current;
    // Categories jaisa hi: pehla fetch fail ho to seemit retry (2s/5s/15s),
    // warna banners poore session gayab rehte the aur exception par
    // loading atka rehta tha. Maujooda banners kabhi mit-te nahi.
    const tryNo=typeof attempt==='number'?attempt:0;
    try{
      const {data,error}=await supabase.from('banners').select('*').eq('is_active',true).order('sort_order');
      if(seq!==fetchSeq.current)return;
      if(error)throw error;
      clearTimeout(retryTimer.current);
      setBanners(data||[]);setLoading(false);
    }catch{
      if(seq!==fetchSeq.current)return;
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
      }else setLoading(false);
    }
  },[]);
  useEffect(()=>{
    fetch();
    const ch=supabase.channel(`banners-rt-${instanceId}`).on('postgres_changes',{event:'*',schema:'public',table:'banners'},()=>fetch()).subscribe();
    return()=>{clearTimeout(retryTimer.current);supabase.removeChannel(ch);};
  },[fetch]);
  return{banners,loading};
}

// Search text ko PostgREST or()/ilike ke liye safe banao — `%`/`_` wildcard
// hain, `"` quoting todta hai, `,`/`(`/`)` or() parser todte hain.
export const sanitizeSearch=t=>String(t||'').replace(/["(),]/g,'').replace(/[%_\\]/g,'\\$&').trim();

export function useProducts(options={}){
  const {categoryId,featured,search,page=1,pageSize=24,sort,inStockOnly}=options;
  const [products,setProducts]=useState([]);
  const [loading,setLoading]=useState(true);
  const [total,setTotal]=useState(0);
  // Header ka "X Products / X in stock" asal products ginata hai;
  // total pagination/filter-sheet ke liye pack-cards ki ginti hai
  // (fullList mein) — dono ek hi number se bolne par sort/filter
  // badalte hi header ki ginti badal jaati thi (10 products par
  // "16 in stock"). Isliye productTotal alag rakha hai.
  const [productTotal,setProductTotal]=useState(0);
  const [error,setError]=useState(false);
  const instanceId=useRef(Math.random().toString(36).slice(2)).current;
  // BUG FIX: stale-response guard — search/category jaldi badalne par purana
  // (dheema) response naye response ko overwrite nahi karega (admin Products.jsx
  // jaisa hi pattern).
  const loadId=useRef(0);
  // Admin-only access badle (login/logout) to list taaza — role wale ko
  // chhupe product aayein, customer ko turant hatein.
  const [accessTick,setAccessTick]=useState(0);
  useEffect(()=>onAdminAccessChange(()=>setAccessTick(t=>t+1)),[]);
  // Aakhri safal fetch ke params — error par faisla isi se hota hai (neeche).
  const lastOkKey=useRef(null);
  const fetch=useCallback(async()=>{
    const fid=++loadId.current;
    const key=JSON.stringify([categoryId||null,!!featured,search||'',page,pageSize,sort||'',!!inStockOnly,accessTick]);
    setLoading(true);
    let q=supabase.from('products')
      .select('*,categories(id,name,slug),product_images(id,image_url,is_default,sort_order)',{count:'exact'});
    // Admin login par Inactive peti/box bhi aaye (visibleProducts chhaantega);
    // graahak ke liye sirf active, pehle jaisa hi.
    if(!canSeeAdminOnly())q=q.eq('is_active',true);
    // Price sort card par dikhne wale (default) pack ke daam se hona chahiye.
    // Server .order('selling_price') main product ka daam dekhta tha — default
    // pack chhota/sasta ho (jaise Mother Dairy 1/2L ₹38, main 1L zyada) to
    // "Price: Low to High" list mein dikhne wale daam order se bahar aate the.
    // Default pack units JSON ke andar hai, server uspar order nahi kar sakta;
    // isliye price sort par poori matching list (catalogue ~153) laakar
    // cardDisplayPrice se sort karke page ka hissa kaato. Baaki sort pehle
    // jaise server par hi rehte hain.
    const priceSort=sort==='price-low'||sort==='price-high';
    // "In stock only" bhi poori list par lagna chahiye — pehle ye sirf
    // current page (24) ko filter karta tha, isliye page aadha khaali
    // dikhta tha, total/pagination bina-filter wale rehte the aur aage
    // ke page par in-stock product hote hue bhi pehla page chhota
    // lagta tha. Stock card wale (default) pack ka hai, units JSON ke
    // andar — server filter nahi kar sakta, isliye price sort ki tarah
    // poori matching list laakar cardDisplayStock se filter karo.
    // Featured rail: sabse zyada discount wala product pehle dikhe (user
    // engage ho) — discount pack-card par banta hai, server order nahi kar
    // sakta, isliye poori featured list laakar client par kram lagao.
    const featuredDealSort=!!featured&&!categoryId&&!search;
    const fullList=priceSort||inStockOnly||featuredDealSort||canSeeAdminOnly();
    q=q.order('created_at',{ascending:false});
    if(categoryId&&categoryId!=='all') q=q.eq('category_id',categoryId);
    if(featured) q=q.eq('is_featured',true);
    const petiSearch=canSeeAdminOnly()&&/peti|bori|box/i.test(search||'');
    if(search&&sanitizeSearch(search).length>=1&&!petiSearch)
      // BUG FIX: double-quote wrap (PostgREST) — parentheses wale naam (e.g. "Adrak (Ginger)")
      // pehle or() parser ko tod dete the → product search me nahi aata tha.
      // sanitizeSearch: `%`/`_`/`"`/`,`/`(`/`)` se query tootne se bachao.
      q=q.or(`name.ilike."%${sanitizeSearch(search)}%",description.ilike."%${sanitizeSearch(search)}%",categories.name.ilike."%${sanitizeSearch(search)}%"`);
    const from=(page-1)*pageSize;
    q=fullList?q.limit(1000):q.range(from,from+pageSize-1);
    // Exception (network throw/abort) par pehle loading hamesha atka rehta
    // tha aur error/Dobara try kabhi aata hi nahi tha — baaki hooks ki
    // tarah exception ko bhi fetchError maano, neeche wala sachcha
    // error raasta hi chalega.
    let data=null,count=null,fetchError=null;
    try{({data,count,error:fetchError}=await q);}catch(e){fetchError=e;}
    if(fid!==loadId.current) return; // purana response — ignore
    if(fetchError){
      // Fetch fail par pehle data null hokar list khaali ho jaati thi aur
      // "Koi product nahi mila" dikhta tha, jabki asal mein network fail
      // hua tha. Wahi params dobara fetch hue hon (realtime refetch) to
      // maujooda list hi rakho; params badle hon to purani (galat
      // category/search wali) list mat dikhao — khaali + error flag, taaki
      // UI sachcha message aur Dobara try button dikha sake.
      if(key!==lastOkKey.current){setProducts([]);setTotal(0);setProductTotal(0);}
      setError(true);setLoading(false);return;
    }
    lastOkKey.current=key;setError(false);
    // RLS ke upar client filter: admin_only product customer ko kahin na
    // dikhe (category/featured/related sab yahi hook use karte hain).
    const visibleData=await withPetiUnits(visibleProducts(data||[]));
    const hiddenRemoved=(data||[]).length-visibleData.length;
    const enrichedAll=visibleData.map(p=>({
      ...p,
      discount:cardDisplayDiscount(p),
      images:(p.product_images||[]).sort((a,b)=>a.sort_order-b.sort_order),
      // primary_image = admin ka ⭐ DEFAULT image (is_default flag) — wahi image
      // home page cards + overview par dikhti hai. Default nahi hai to pehli
      // (sort_order se) image fallback.
      primary_image:(()=>{const imgs=(p.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);return(imgs.find(i=>i.is_default)||imgs[0])?.image_url||null;})(),
    }));
    if(fullList){
      // Multi-pack: filter/sort/page-kaat pack-cards par ho — pehle product
      // par hota tha, isliye "In stock only" mein khatm pack ka card aa
      // jaata tha, kharidne layak pack wala product chhup jaata tha aur
      // price sort default pack ke daam se hota tha jabki card dusre pack
      // ka daam dikhata tha. total bhi ab pack-cards ki ginti hai.
      let list=expandPackCards(petiSearch
        ?enrichedAll.filter(p=>{const words=String(search).toLowerCase().split(/\s+/).filter(w=>w&&!/^(peti|bori|box)$/.test(w));const nm=String(p.name||'').toLowerCase();return (Array.isArray(p.units)&&p.units.some(u=>u&&u.admin_only)&&words.every(w=>nm.includes(w)))||words.every(w=>nm.includes(w));})
        :enrichedAll);
      if(inStockOnly) list=list.filter(p=>!(cardDisplayStock(p)<=0));
      if(priceSort){
        // Barabar daam par created_at desc wala order bana rahe (stable sort).
        list=[...list].sort((a,b)=>sort==='price-low'
          ?cardDisplayPrice(a)-cardDisplayPrice(b)
          :cardDisplayPrice(b)-cardDisplayPrice(a));
      }
      if(featuredDealSort){
        // Stock wala pehle, phir sabse zyada % OFF, barabar par sasta pehle.
        // UI bilkul waisa hi — sirf product ka kram badla hai.
        list=[...list].sort((a,b)=>
          ((cardDisplayStock(b)>0)-(cardDisplayStock(a)>0))
          ||((b.discount||0)-(a.discount||0))
          ||(cardDisplayPrice(a)-cardDisplayPrice(b)));
      }
      setProducts(list.slice(from,from+pageSize));
      setTotal(list.length);
      setProductTotal(new Set(list.map(p=>p.id)).size);
    }else{
      setProducts(enrichedAll);
      const t=Math.max(0,(count||0)-hiddenRemoved);
      setTotal(t);setProductTotal(t);
    }
    setLoading(false);
  },[categoryId,featured,search,page,pageSize,sort,inStockOnly,accessTick]);
  useEffect(()=>{
    fetch();
   const ch=supabase.channel(`prods-rt-${instanceId}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'products'},fetch)
      .on('postgres_changes',{event:'*',schema:'public',table:'product_images'},fetch)
      .subscribe();
    return()=>supabase.removeChannel(ch);
  },[fetch]);
  return{products,loading,error,total,productTotal,totalPages:Math.ceil(total/pageSize),refetch:fetch};
}

// BUG FIX (Critical #1): Admin Settings page (UPI ID, shop name, contact, timings)
// pehle sirf DB mein save hota tha — customer site kabhi padhta hi nahi tha
// (UPI ID checkout mein hardcoded thi). Ye hook live shop_settings row deta hai,
// jise CheckoutForm aur baaki jagah use kiya ja sakta hai.
// Ab branding + social + footer + legal fields bhi isi se aate hain (admin Settings).
const SHOP_SETTINGS_DEFAULTS = {
  shop_name: 'RK Grocery Mart',
  contact: '',
  whatsapp: '',
  delivery_radius: 8,
  delivery_charge: 30,
  // Minimum order sirf Admin/Supabase se — hardcoded ₹499 default se settings
  // load hone se pehle (ya admin ne value badli ho to) galat minimum dikhta
  // tha aur cart/checkout usi par block ho jaata tha. Null rakho; UI minimum
  // tabhi dikhata/block karta hai jab asal value aa jaye, aur server-side
  // order validation hamesha asal minimum enforce karta hai.
  min_order: null,
  base_city: '',
  base_pincode: '',
  // Timing sirf Admin/Supabase se — hardcoded default se DB load se pehle
  // galat hours (8 AM–9 PM) flash hote the, asal timing 5:30 AM–12:00 AM hai.
  // Khali rakho; UI timing tabhi dikhata hai jab settings aa jayein.
  open_time: '',
  close_time: '',
  logo_url: '',
  favicon_url: '',
  theme_color: '',
  social_facebook: '',
  social_instagram: '',
  social_whatsapp: '',
  social_youtube: '',
  footer_text: '',
  about_text: '',
  privacy_policy: '',
  terms_text: '',
  shipping_rules: '',
  announcement: '',
};
export function useShopSettings(){
  const [settings,setSettings]=useState(SHOP_SETTINGS_DEFAULTS);
  // Realtime refetch aur dheema pehla/retry fetch race kar sakte hain —
  // purana result baad mein aakar admin ki nayi settings (min_order,
  // timing, delivery charge) ko purani value se overwrite kar deta tha.
  // Sirf sabse naye fetch ka result/retry/loading lagega.
  const fetchSeq=useRef(0);
  const [loading,setLoading]=useState(true);
  // BUG FIX: channel name per-mount unique hona zaroori hai — ye hook App.jsx aur
  // CheckoutForm.jsx DONO mein ek saath mount hota hai. Supabase same-topic channel
  // ko reuse karta hai, isliye static naam par 2nd hook .on() ko subscribe() ke baad
  // call karta tha → 'cannot add postgres_changes callbacks after subscribe()' crash.
  const instanceId=useRef(Math.random().toString(36).slice(2)).current;
  const retryTimer=useRef(null);
  const fetch=useCallback(async(attempt=0)=>{
    const seq=++fetchSeq.current;
    // Pehla fetch fail ho jaye to pehle koi retry nahi tha — realtime sirf
    // DB change par chalta hai, isliye min_order null, timing/contact khaali
    // aur delivery defaults poore session atke rehte the, chahe internet
    // turant wapas aa jaye. Ab error/exception par seemit retry (2s/5s/15s);
    // maujooda settings kabhi mit-ti nahi, aur row hi na ho (data null,
    // error nahi) to retry nahi — retry se row nahi banegi.
    const tryNo=typeof attempt==='number'?attempt:0;
    try{
    const {data,error}=await supabase.from('shop_settings').select('*').eq('id',1).maybeSingle();
    if(seq!==fetchSeq.current)return;
    if(error) throw error;
    clearTimeout(retryTimer.current);
    if(data){
      setSettings({
        ...SHOP_SETTINGS_DEFAULTS,
        shop_name:data.shop_name||SHOP_SETTINGS_DEFAULTS.shop_name,
        contact:data.contact||'',
        whatsapp:data.whatsapp||'',
        delivery_radius:data.delivery_radius??SHOP_SETTINGS_DEFAULTS.delivery_radius,
        delivery_charge:data.delivery_charge??SHOP_SETTINGS_DEFAULTS.delivery_charge,
        min_order:data.min_order??null,
        base_city:data.base_city||'',
        base_pincode:data.base_pincode||'',
        open_time:data.open_time||'',
        close_time:data.close_time||'',
        logo_url:data.logo_url||'',
        favicon_url:data.favicon_url||'',
        theme_color:data.theme_color||'',
        social_facebook:data.social_facebook||'',
        social_instagram:data.social_instagram||'',
        social_whatsapp:data.social_whatsapp||'',
        social_youtube:data.social_youtube||'',
        footer_text:data.footer_text||'',
        about_text:data.about_text||'',
        privacy_policy:data.privacy_policy||'',
        terms_text:data.terms_text||'',
        shipping_rules:data.shipping_rules||'',
        announcement:data.announcement||'',
      });
    }
    }catch{
      if(seq!==fetchSeq.current)return;
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
      }
    }
    if(seq===fetchSeq.current)setLoading(false);
  },[]);
  useEffect(()=>{
    fetch();
    // Realtime callback payload bhejta hai — use attempt number mat samjho.
    const ch=supabase.channel(`shop-settings-rt-${instanceId}`).on('postgres_changes',{event:'*',schema:'public',table:'shop_settings'},()=>fetch()).subscribe();
    return()=>{clearTimeout(retryTimer.current);supabase.removeChannel(ch);};
  },[fetch]);
  return{settings,loading};
}

// BUG FIX (Critical #3): Coupon validation hook — customer checkout mein pehle
// koi coupon code input hi nahi tha. Ye hook ek code ko coupons table ke against
// validate karta hai (active, expiry, min_order, usage_limit) aur discount value deta hai.
// Ab customer/product/category-specific targeting bhi check hota hai (admin Coupons page).
// `ctx` = { userId, productIds[] } — checkout se milta hai.
export function useCouponValidator(){
  const [checking,setChecking]=useState(false);
  const validate=useCallback(async(code,orderTotal,ctx={})=>{
    const clean=(code||'').trim().toUpperCase();
    if(!clean) return{valid:false,reason:'Coupon code daalein'};
    setChecking(true);
    try{
    const {data,error}=await supabase.from('coupons').select('*').eq('code',clean).eq('is_active',true).maybeSingle();
    // Network/DB fail par "code valid nahi hai" jhooth hai — data aaya hi
    // nahi. Sachcha internet-error do taaki customer sahi code ko galat
    // samajhkar chhod na de; networkError par checkout pehle se applied
    // coupon bhi nahi hatata.
    if(error) return{valid:false,networkError:true,reason:'Coupon check nahi ho paya — internet check karke dobara try karein'};
    if(!data) return{valid:false,reason:'Coupon code valid nahi hai'};
    // Expiry ki aaj ki taareekh device ke timezone se banti thi — assistant
    // (ananya-ai/chat API) Asia/Kolkata se faisla karta hai, isliye device
    // UTC/aage ke timezone par ho to assistant offer bolta tha lekin
    // checkout expire bol deta tha (ya ulta, expire coupon checkout par
    // chal jaata tha). Dukaan IST par hai — yahan bhi aaj ki taareekh
    // Asia/Kolkata mein banao, expiry wale din shaam tak valid rahe.
    const todayIST=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(data.expiry_date&&String(data.expiry_date).slice(0,10)<todayIST) return{valid:false,reason:'Coupon expire ho chuka hai'};
    if(data.usage_limit!=null&&(data.used_count||0)>=data.usage_limit) return{valid:false,reason:'Coupon ki usage limit khatam ho gayi'};
    if(data.min_order&&orderTotal<data.min_order) return{valid:false,reason:`Minimum order ₹${data.min_order} hona chahiye`};

    // ── Targeting (customer / product / category specific) ──
    const customerIds=data.customer_ids||[];
    if(customerIds.length){
      if(!ctx.userId||!customerIds.includes(ctx.userId)) return{valid:false,reason:'Ye coupon aapke account ke liye nahi hai'};
    }
    const productIds=ctx.productIds||[];
    const catIds=[];
    if((data.product_ids||[]).length||(data.category_ids||[]).length){
      if(!productIds.length) return{valid:false,reason:'Ye coupon specific products ke liye hai — cart mein kuch daalein'};
      if((data.category_ids||[]).length){
        const {data:prods,error:prodError}=await supabase.from('products').select('id,category_id').in('id',productIds);
        // Category fetch fail ho to catIds khaali rehkar coupon galat
        // reject ho jaata tha ("cart items par nahi chalta") jabki data
        // aaya hi nahi tha — sachcha internet-error do, coupon apply mat karo.
        if(prodError) return{valid:false,networkError:true,reason:'Coupon check nahi ho paya — internet check karke dobara try karein'};
        (prods||[]).forEach(p=>{if(p.category_id)catIds.push(p.category_id);});
      }
      const inProducts=(data.product_ids||[]).length?productIds.some(id=>(data.product_ids||[]).includes(id)):true;
      const inCats=(data.category_ids||[]).length?catIds.some(id=>(data.category_ids||[]).includes(id)):true;
      if(!inProducts||!inCats) return{valid:false,reason:'Ye coupon aapke cart ke items par nahi chalta'};
    }

    const discount=data.discount_type==='percent'?Math.round(orderTotal*(data.discount_value/100)):data.discount_value;
    // S-M3: percent discount ko admin-set max_discount se cap karo (display == charged)
    const finalDiscount=Math.min(discount,data.max_discount ?? Infinity,orderTotal);
    return{valid:true,code:data.code,discount:finalDiscount,coupon:data};
    }catch(e){
      // Exception par pehle checking hamesha true atka rehta tha aur
      // customer ko koi message hi nahi aata tha.
      return{valid:false,networkError:true,reason:'Coupon check nahi ho paya — internet check karke dobara try karein'};
    }finally{setChecking(false);}
  },[]);
  return{validate,checking};
}

// ── Homepage premium sections (Module 12) ──────────────────────────────
// Derives Flash Sale / Today's Deals / Best Sellers / New Arrivals from ONE
// products batch so the homepage never fans out into 4 parallel queries.
// Sections are computed client-side from REAL product data (discount from
// original vs selling price, stock, created_at) — no fake numbers anywhere.
export function useHomeSections(){
  const [sections,setSections]=useState({flash:[],deals:[],bestSellers:[],newArrivals:[]});
  const [loading,setLoading]=useState(true);
  const retryTimer=useRef(null);
  const [accessTick,setAccessTick]=useState(0);
  useEffect(()=>onAdminAccessChange(()=>setAccessTick(t=>t+1)),[]);
  const fetch=useCallback(async(attempt=0)=>{
    // Is hook mein realtime bhi nahi hai — pehla fetch fail ho to Flash
    // Sale/Deals/Best Sellers poore session khaali rehte the, chahe
    // internet turant wapas aa jaye. Seemit retry (2s/5s/15s); maujooda
    // sections kabhi mit-te nahi.
    const tryNo=typeof attempt==='number'?attempt:0;
    try{
      const {data,error}=await supabase.from('products')
        .select('*,categories(id,name,slug),product_images(id,image_url,is_default,sort_order)')
        .eq('is_active',true)
        .order('is_featured',{ascending:false})
        .order('created_at',{ascending:false})
        // Home sections (Flash Sale/Deals) sirf pehle 80 products se bante
        // the — purane discount wale products kabhi nahi aate the. 300 tak
        // poora catalogue (~153) aa jata hai; usse upar pagination chahiye.
        .limit(300);
      if(error)throw error;
      clearTimeout(retryTimer.current);
      // Flash Sale/Deals/Best Sellers/New Arrivals — admin_only customer ko nahi.
      const enriched=(await withPetiUnits(visibleProducts(data||[]))).map(p=>{
        const imgs=(p.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);
        return{
          ...p,
          // Flash/Deals ka discount card par dikhne wale (default) pack se —
          // main discount se bina-OFF-badge wala pack Deals mein aa jaata tha
          // aur discount wala default pack chhoot jaata tha.
          discount:cardDisplayDiscount(p),
          images:imgs,
          // primary_image = admin ka ⭐ DEFAULT image (is_default) — fallback imgs[0].
          primary_image:(imgs.find(i=>i.is_default)||imgs[0])?.image_url||null,
        };
      });
      // Multi-pack: sections pack-cards par banein — har pack ka apna
      // stock/discount (expandPackCards discount pack ka lagata hai), isliye
      // Flash/Deals mein sirf wahi pack aayega jo asal mein stock mein hai
      // aur jiska OFF hai; dusra pack apne card ke saath apni jagah lega.
      const packCards=expandPackCards(enriched);
      const inStock=packCards.filter(p=>cardDisplayStock(p)>0);
      // Flash Sale: admin ke is_flash_sale flag wale products (preferred);
      // agar koi flag nahi to purana behaviour — 20%+ discount wale.
      const flaggedFlash=inStock.filter(p=>p.is_flash_sale);
      const flashSource=flaggedFlash.length?flaggedFlash:inStock.filter(p=>p.discount>=20);
      const flaggedBest=inStock.filter(p=>p.is_bestseller||p.is_trending);
      const restBest=inStock.filter(p=>!p.is_bestseller&&!p.is_trending);
      // Kram: sabse zyada % OFF pehle; barabar % par zyada ₹ bachat wala
      // pehle. UI waisa hi, sirf product arrange hue hain.
      const dealOrder=(a,b)=>(b.discount-a.discount)
        ||((b.discount*cardDisplayPrice(b))-(a.discount*cardDisplayPrice(a)));
      setSections({
        flash:flashSource.sort(dealOrder).slice(0,8),
        deals:inStock.filter(p=>p.discount>0).sort(dealOrder).slice(0,8),
        bestSellers:flaggedBest.length?[...flaggedBest,...restBest].slice(0,8):inStock.slice(0,8),
        newArrivals:(packCards.some(p=>p.is_new_arrival)?packCards.filter(p=>p.is_new_arrival):packCards).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,8),
      });
      setLoading(false);
    }catch{
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
      }else setLoading(false);
    }
  },[]);
  useEffect(()=>{fetch();return()=>clearTimeout(retryTimer.current);},[fetch,accessTick]);
  return{sections,loading};
}

// ── Homepage Builder (Module: admin control) ─────────────────────────────
// Admin ka Homepage Builder page `homepage_sections` table se sections ka
// order/visibility control karta hai. Ye hook wahi config deta hai — agar
// table missing/empty ho to DEFAULT order (sab sections on) fallback hota hai,
// taaki site kabhi tooti na dikhe.
export const DEFAULT_HOMEPAGE_SECTIONS = [
  'hero','flash_sale','today_deals','categories','featured','best_sellers',
  'new_arrivals','category_sections','why_choose_us','reviews',
  'download_app','newsletter','how_it_works',
];
export function useHomepageConfig(){
  const [sections,setSections]=useState(DEFAULT_HOMEPAGE_SECTIONS);
  const [configured,setConfigured]=useState(false);
  const [loading,setLoading]=useState(true);
  const instanceId=useRef(Math.random().toString(36).slice(2)).current;
  // Ek baar asal config aa jaaye to baad ke fetch error par DEFAULT order
  // par mat giro — admin ke band kiye sections dobara dikhne lagte the.
  // Default fallback sirf pehle load ke liye hai (table missing/empty).
  const loadedRef=useRef(false);
  const retryTimer=useRef(null);
  const fetchSeq=useRef(0); // shop-settings jaisa stale-fetch guard (upar dekho)
  const fetch=useCallback(async(attempt=0)=>{
    const seq=++fetchSeq.current;
    // Pehla fetch fail ho jaye to pehle koi retry nahi tha — realtime sirf
    // DB change par chalta hai, isliye DEFAULT order poore session rehta
    // tha aur admin ke band kiye sections bhi dikhte the, chahe internet
    // turant wapas aa jaye. Ab error/exception par seemit retry
    // (2s/5s/15s); table khaali ho (error nahi) to retry nahi.
    const tryNo=typeof attempt==='number'?attempt:0;
    const scheduleRetry=()=>{
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
        return true;
      }
      return false;
    };
    try{
      // Saare rows (enabled + disabled) — taaki aggregate fallback ko pata ho ki
      // kis category ka apna row hai (disabled category ko fallback mein dobara
      // nahi dikhna chahiye). Rendering App.jsx me enabled filter karta hai.
      const {data,error}=await supabase.from('homepage_sections')
        .select('section_key,enabled,sort_order,ad_strip_id,category_id')
        .order('sort_order');
      if(seq!==fetchSeq.current)return;
      if(!error&&data&&data.length){
        clearTimeout(retryTimer.current);
        // Har section ab object hai (key + ad_strip_id + category_id + enabled) —
        // taaki Ad Strips aur HAR CATEGORY dono Section Order ke andar hi
        // position/visibility control ho sakein (admin har category ko alag se
        // drag karke kahin bhi rakh sakta hai — ad strips categories ke beech bhi).
        setSections(data.map(s=>({key:s.section_key,ad_strip_id:s.ad_strip_id||null,category_id:s.category_id||null,enabled:s.enabled!==false})));
        setConfigured(true);
        loadedRef.current=true;
      }else if(error){
        // Fetch fail — asal config aayi hi nahi. Pehle se load config ho
        // to wahi rakho; na ho to DEFAULT fallback dikhao, lekin retry
        // karo taaki admin ka asal order khud aa jaye.
        if(!loadedRef.current){
          setSections(DEFAULT_HOMEPAGE_SECTIONS);
          setConfigured(false);
        }
        if(scheduleRetry())return;
      }else{
        // Table khaali hai — ye asal jawab hai, retry se row nahi banegi.
        clearTimeout(retryTimer.current);
        setSections(DEFAULT_HOMEPAGE_SECTIONS);
        setConfigured(false);
      }
    }catch(_){
      if(seq!==fetchSeq.current)return;
      if(!loadedRef.current){
        setSections(DEFAULT_HOMEPAGE_SECTIONS);
        setConfigured(false);
      }
      if(scheduleRetry())return;
    }
    if(seq===fetchSeq.current)setLoading(false);
  },[]);
  useEffect(()=>{
    fetch();
    // Realtime callback payload bhejta hai — use attempt number mat samjho.
    const ch=supabase.channel(`homepage-sections-rt-${instanceId}`).on('postgres_changes',{event:'*',schema:'public',table:'homepage_sections'},()=>fetch()).subscribe();
    return()=>{clearTimeout(retryTimer.current);supabase.removeChannel(ch);};
  },[fetch]);
  return{sections,configured,loading};
}

// ── Customer Reviews (admin approved) ────────────────────────────────────
// Admin ke Reviews page par APPROVED reviews hi public dikhte hain.
export function useReviews(){
  const [reviews,setReviews]=useState([]);
  // Kul average/count ke liye alag halki stats query — list sirf naye 12
  // laati hai, heading ka average + "(N reviews)" unhi 12 par banta tha,
  // isliye 12 se zyada approved hon to dono galat dikhte the. Seedha
  // count:'exact' nahi lag sakta: woh admin-only product ke review bhi
  // gin lega jo customer ko dikhte hi nahi. Isliye rating-only rows
  // laakar wahi client filter lagta hai jo list par lagta hai.
  const [reviewStats,setReviewStats]=useState(null);
  const [loading,setLoading]=useState(true);
  const retryTimer=useRef(null);
  const fetch=useCallback(async(attempt=0)=>{
    // Is hook mein realtime nahi hai — pehla fetch fail ho to approved
    // reviews poore session gayab rehte the, chahe internet turant wapas
    // aa jaye. Seemit retry (2s/5s/15s); maujooda reviews kabhi mit-te nahi.
    const tryNo=typeof attempt==='number'?attempt:0;
    try{
      const {data,error}=await supabase.from('reviews')
        .select('customer_name,rating,comment,admin_reply,products(name)')
        .eq('status','approved')
        .order('created_at',{ascending:false})
        .limit(12);
      if(error)throw error;
      clearTimeout(retryTimer.current);
      // Admin-only (ya band) product ka review customer ko na dikhe —
      // RLS se products join null aata hai, wahi pehchan hai.
      setReviews((data||[]).filter(r=>r.products?.name));
      // Stats fail ho to list waisi hi rehti hai, heading purane
      // list-based average/count par girti hai — jhootha number nahi.
      try{
        const {data:rows,error:statsErr}=await supabase.from('reviews')
          .select('rating,products(name)')
          .eq('status','approved')
          .order('created_at',{ascending:false})
          .limit(1000);
        if(statsErr)throw statsErr;
        const visible=(rows||[]).filter(r=>r.products?.name);
        if(visible.length){
          setReviewStats({
            total:visible.length,
            // 1000 ki seema chhu gayi to kul isse zyada ho sakta hai —
            // heading "1000+ reviews" bolegi, pakka jhootha count nahi.
            capped:(rows||[]).length>=1000,
            avg:(visible.reduce((s,r)=>s+(Number(r.rating)||0),0)/visible.length).toFixed(1),
          });
        }else setReviewStats(null);
      }catch{ /* stats na mile to purana list-based hisaab */ }
    }catch{
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
        return;
      }
    }
    setLoading(false);
  },[]);
  useEffect(()=>{fetch();return()=>clearTimeout(retryTimer.current);},[fetch]);
  return{reviews,reviewStats,loading};
}

/* ── Homepage Ad Strips (mid-page auto-scrolling image strips, no text/dots) ── */
export function useAdStrips(){
  const [strips,setStrips]=useState([]);
  const [loading,setLoading]=useState(true);
  const retryTimer=useRef(null);
  const fetch=useCallback(async(attempt=0)=>{
    // Is hook mein realtime nahi hai — pehla fetch fail ho to ad strips
    // poore session gayab rehti thi, chahe internet turant wapas aa jaye.
    // Seemit retry (2s/5s/15s); maujooda strips kabhi mit-ti nahi.
    const tryNo=typeof attempt==='number'?attempt:0;
    try{
      const {data,error}=await supabase.from('homepage_ad_sections')
        .select('id,title,position,homepage_ad_images(id,image_url,link_type,link_value,sort_order,is_active)')
        .eq('is_active',true)
        .order('position',{ascending:true});
      if(error)throw error;
      clearTimeout(retryTimer.current);
      const out=(data||[])
        .map(s=>({
          ...s,
          // Admin Homepage Builder mein image Hide (is_active=false) karne
          // par bhi woh shop par dikhti rehti thi — sirf strip ka is_active
          // check hota tha, har image ka nahi. Purani row mein is_active
          // null ho to dikhao (sirf pakka false chhupao).
          images:(s.homepage_ad_images||[]).filter(img=>img.is_active!==false).sort((a,b)=>(a.sort_order||0)-(b.sort_order||0)),
        }))
        .filter(s=>s.images.length>0);
      setStrips(out);
    }catch{
      const delays=[2000,5000,15000];
      if(tryNo<delays.length){
        clearTimeout(retryTimer.current);
        retryTimer.current=setTimeout(()=>fetch(tryNo+1),delays[tryNo]);
        return;
      }
    }
    setLoading(false);
  },[]);
  useEffect(()=>{fetch();return()=>clearTimeout(retryTimer.current);},[fetch]);
  return{strips,loading,refetch:fetch};
}

// ── Search normalisation (Roman-Hindi spelling variants) ──────────────
// "aalu" likhne par "Aloo" milna chahiye: server-side ilike exact substring
// maangta hai, isliye "aalu" → 0 results aata tha. Dono taraf (query aur
// product naam) ko ek hi canonical form mein badlo: lambe vowels chhote
// (aa→a, ee→i, oo→u), double letters single. "aalu" aur "aloo" dono "alu"
// ban jate hain; "pyaaz"/"pyaz" dono "pyaz"; "ghee"/"ghi" dono "ghi".
// Devanagari mein search ("आलू", "दूध") pehle normalize mein poori mit
// jaati thi ([^a-z0-9] sab hata deta tha) — query khaali reh jaati thi aur
// khaali query par har product match karke pehle 40 card aa jaate the,
// matlab Hindi keyboard wala customer jo bhi likhe, use wahi list milti
// thi. Aam grocery shabd pehle Roman roop mein badlo (phir neeche wale
// niyam aur synonym map waise hi chalte hain), Devanagari ank (५००) bhi
// aam ank banein. Map mein na ho woh shabd hat jaata hai — baaki shabd
// (Roman ya map wale) search chala dete hain.
const DEVANAGARI_SEARCH_WORDS={
  'आलू':'aalu','प्याज':'pyaaz','प्याज़':'pyaaz','टमाटर':'tamatar','दूध':'doodh',
  'दही':'dahi','मक्खन':'makkhan','घी':'ghee','पनीर':'paneer','चीनी':'cheeni',
  'शक्कर':'shakkar','गुड़':'gur','नमक':'namak','आटा':'aata','मैदा':'maida',
  'चावल':'chawal','दाल':'dal','तेल':'tel','सरसों':'sarson','बेसन':'besan',
  'अंडा':'anda','अंडे':'anda','मुर्गी':'murgi','मछली':'machli','अदरक':'adrak',
  'लहसुन':'lahsun','मिर्च':'mirch','मिर्ची':'mirchi','हल्दी':'haldi',
  'धनिया':'dhania','जीरा':'jeera','चाय':'chai','कॉफी':'coffee','साबुन':'sabun',
  'केला':'kela','सेब':'seb','अंगूर':'angur','नींबू':'nimbu','फल':'phal',
  'सब्जी':'sabzi','सब्ज़ी':'sabzi','ब्रेड':'bread','बिस्कुट':'biscuit',
  'नमकीन':'namkeen','चॉकलेट':'chocolate','ग्राम':'gram','किलो':'kg',
  'लीटर':'litre','रुपये':'rupees','रुपया':'rupya','वाला':'wala','वाली':'wali',
  'वाले':'wale','का':'ka','की':'ki','के':'ke','में':'mein','है':'hai',
  'हैं':'hain','मिलेगा':'milega','मिलेगी':'milegi','भेजो':'bhejo','भेज':'bhej',
  'दिखाओ':'dikhao','लेना':'lena','मंगवाना':'mangwana','नमस्ते':'namaste',
  'भाई':'bhai','होगा':'hoga','करना':'karna','करो':'karo','बताइए':'bataiye',
  'कोई':'koi','कुछ':'kuch','एक':'ek','जाएगा':'jayega','आएगा':'aayega',
  'थोड़ा':'thoda','सारे':'saare','सब':'sab','कृपया':'kripya','ज़रा':'zara',
  'शुक्रिया':'shukriya',
  'चाहिए':'chahiye','और':'aur','सबसे':'sabse','सस्ता':'sasta','सस्ती':'sasti',
  'अच्छा':'acha','बढ़िया':'badhiya','महंगा':'mehenga',
};
export const normalizeSearchText=t=>String(t||'')
  .replace(/[०-९]/g,d=>'०१२३४५६७८९'.indexOf(d))
  .replace(/[\u0900-\u097F]+/g,w=>DEVANAGARI_SEARCH_WORDS[w]?` ${DEVANAGARI_SEARCH_WORDS[w]} `:' ')
  .toLowerCase()
  .replace(/aa/g,'a').replace(/ee/g,'i').replace(/oo/g,'u')
  // Sirf akshar double→single karo, ank nahi: pehle (.)\1+ se "100"→"10"
  // aur "500g"→"50g" ban jaata tha, isliye "10 wala doodh" ₹100 wale par
  // aur "50g" 500g pack par bhi match ho jaata tha (daam/pack tokens hay
  // mein hain). Ank jaise hain waise rahein.
  .replace(/([a-z])\1+/g,'$1')
  .replace(/[^a-z0-9]+/g,' ').trim();

// Hindi naam → English product naam. Catalogue mein "Amul Taaza Milk" hai,
// customer "doodh" likhta hai — bina synonym ke 0 results aata tha (live
// bug 2026-12-02; empty-state hint khud 'doodh' suggest karta tha).
// Keys AUR values dono normalizeSearchText ke baad wali form mein hain
// (doodh→dudh, cheeni→chini, aata→ata, jeera→jira; egg→eg, butter→buter,
// apple→aple) — haystack bhi normalized hai, isliye bina-normalize value
// kabhi match hi nahi karti thi ("anda" par Egg, "makhan" par Butter
// nahi milta tha). Assistant (api/chat.js) mein bhi yahi map hai.
const SEARCH_SYNONYMS={
  dudh:['milk'],namak:['salt'],chini:['sugar'],chawal:['rice'],
  tel:['oil'],ata:['flour'],maida:['flour'],dal:['lentil','pulses'],
  sabzi:['vegetable'],phal:['fruit'],fal:['fruit'],anda:['eg'],egs:['eg'],
  murgi:['chicken'],machli:['fish'],dahi:['curd','yogurt'],
  makhan:['buter'],adrak:['ginger'],lahsun:['garlic'],lehsun:['garlic'],
  mirchi:['chili','mirch'],mirch:['chili'],haldi:['turmeric'],
  chai:['tea'],sabun:['soap'],pyaz:['onion'],alu:['potato'],
  tamatar:['tomato'],kela:['banana'],seb:['aple'],angur:['grapes'],
  nimbu:['lemon'],dhaniya:['coriander','dhania'],jira:['cumin'],
  sarso:['mustard'],sarson:['mustard'],shakar:['sugar'],gur:['jaggery'],
  // Ulti disha bhi (Assistant map jaisa hi): catalogue mein kai product
  // Hindi naam se hain (Lahsun/Gajar/Kheera/Shimla Mirch/Lal Aloo/Pyaz/
  // Eastern Haldi/Dhania/Mirch Powder) — English naam (garlic/carrot/
  // cucumber/capsicum/potato/onion/turmeric/coriander) se search par
  // synonym ek-tarfa hone se 0 result aata tha. "dhaniya powder" par
  // bhi naam wala "dhania" nahi milta tha. Keys/values normalized
  // hain (carrot→carot, kheera→khira, apple→aple, butter→buter).
  milk:['dudh'],salt:['namak'],sugar:['chini','shakar'],
  rice:['chawal'],oil:['tel'],flour:['ata','maida'],
  lentil:['dal'],pulses:['dal'],vegetable:['sabzi'],
  fruit:['phal','fal'],chicken:['murgi'],fish:['machli'],
  curd:['dahi'],yogurt:['dahi'],buter:['makhan'],
  ginger:['adrak'],garlic:['lahsun','lehsun'],
  chili:['mirchi','mirch'],turmeric:['haldi'],tea:['chai'],
  soap:['sabun'],onion:['pyaz'],potato:['alu'],
  tomato:['tamatar'],banana:['kela'],aple:['seb'],
  grapes:['angur'],lemon:['nimbu'],
  coriander:['dhaniya','dhania'],cumin:['jira'],
  mustard:['sarso','sarson'],jaggery:['gur'],
  carot:['gajar'],gajar:['carot'],cucumber:['khira'],
  khira:['cucumber'],capsicum:['shimla'],shimla:['capsicum'],
  dhania:['dhaniya','coriander'],
};
// Number shabd Hindi/English/Hinglish: "das wala doodh", "ten rupees milk".
// Keys normalized form mein hain (teen→tin, chhe→che, unnis→unis,
// sattar→satar, assi→asi, three→thri) — query pehle normalize hoti hai,
// isliye asal spelling wali key kabhi milti hi nahi thi.
const NUMBER_WORDS={ek:'1',do:'2',tin:'3',char:'4',panch:'5',che:'6',chah:'6',sat:'7',ath:'8',nau:'9',das:'10',dus:'10',gyarah:'11',barah:'12',terah:'13',chaudah:'14',pandrah:'15',solah:'16',satrah:'17',atharah:'18',unis:'19',bis:'20',pachis:'25',tis:'30',chalis:'40',pachas:'50',sath:'60',satar:'70',asi:'80',nabey:'90',nabay:'90',sau:'100',one:'1',two:'2',thri:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8',nine:'9',ten:'10',twenty:'20',thirty:'30',forty:'40',fifty:'50',hundred:'100'};
// Filler shabd jo matlab nahi badalte: "10 wala doodh", "doodh ka packet"
const SEARCH_STOPWORDS=new Set(['wala','wali','wale','ka','ki','ke','me','mein','hai','chahiye','packet','pack','rs','rupees','rupaye','rupay','rupya','rupee','price','daam','dam','kitne','kitna','aur','and']);
// English plural/singular roop bhi group mein rakho: customer "eggs",
// "onions", "bananas", "tomatoes" likhta hai, catalogue mein naam
// singular hai (Egg/Onion/Banana/Tomato) — pehle exact bhi nahi milta
// tha aur substring bhi nahi ("egs"/"onions" haystack ke "eg"/"onion"
// ke andar nahi hote), isliye 0 result aata tha jabki singular par wahi
// product milta tha. Ulta bhi: naam plural ho ("Bananas") aur query
// singular, to exact miss hokar product exact-hit wali list se bahar
// reh jaata tha. Asal shabd hamesha pehle rehta hai, ye sirf extra
// vikalp hain — "chips"/"glass" jaise naam pehle jaise hi milte hain.
// Chhota kata roop (gas→ga) nahi jodte, warna substring raaste mein
// galat product aa sakte hain; ank wale token (500) bhi nahi chhedte.
const pluralVariants=w=>{
  if(!/^[a-z]{3,}$/.test(w))return[];
  const out=[];
  if(w.endsWith('ies')&&w.length>4)out.push(w.slice(0,-3)+'y');
  if(w.endsWith('es')&&w.length>4)out.push(w.slice(0,-2));
  if(w.endsWith('s')&&!w.endsWith('ss')&&w.length-1>=3)out.push(w.slice(0,-1));
  if(/[^aeiou]y$/.test(w))out.push(w.slice(0,-1)+'ies');
  if(!w.endsWith('s')){out.push(w+'s');if(/(o|x|ch|sh)$/.test(w))out.push(w+'es');}
  return out.filter(v=>v!==w&&v.length>=3);
};
// Synonym plural roop par bhi lage: "carrots"→"carots" ka kata roop
// "carot" hai, synonym wahi par hai — sirf asal shabd dekhne se
// "carrots/onions/potatoes" par Hindi-naam wala product miss hota tha.
const expandSearchWords=words=>words.map(w=>{const variants=pluralVariants(w);const syns=[w,...variants].flatMap(v=>SEARCH_SYNONYMS[v]||[]);return[w,...syns,...variants,...(NUMBER_WORDS[w]?[NUMBER_WORDS[w]]:[])];});

// Quantity/unit/container shabd (Assistant ke isQuantityToken jaisa hi):
// "1kg aata" (1kg pack hi na ho), "anda dozen", "tel bottle" aur
// "2 packet doodh" par ye shabd har-group-match tod dete the — aata
// gayab hokar sirf Tata Salt aata tha (ata "tata" ke andar substring
// hai) aur baaki par 0 result, jabki Assistant yahi shabd hata kar sahi
// product deta tha. Lekin pack/daam search ("5kg aata", "10 wala
// doodh") inhi shabdon se narrow hoti hai, isliye ye sirf dusre raaste
// mein hatte hain: pehle saare shabdon se exact match, na mile to
// quantity shabd hata kar exact, phir substring raaste. Naam mein ye
// shabd wala product (jaise bottle) pehle raaste se hi mil jaata hai.
// Set normalized form mein hai (bottle→botle).
const SEARCH_UNIT_WORDS=new Set(['kg','kilo','g','gm','gram','grams','ml','l','litre','liter','litres','cl','pc','pcs','piece','pieces','dozen','botle','box']);
const isSearchQuantityToken=w=>/^\d+(kg|kilo|g|gm|gram|grams|ml|l|litre|liter|litres|cl|pc|pcs|packet|pack)?$/.test(w)||SEARCH_UNIT_WORDS.has(w);

// Quality/daam wale modifier shabd product naam mein nahi hote —
// "sabse sasta tel", "best doodh", "acha aata" par ye har-group-match
// tod dete the aur 0 result aata tha, jabki asal cheez catalogue mein
// hai. Ye shabd sirf dusre raaste mein hatte hain: pehle saare shabdon
// se match (naam mein ye shabd wala product pehle jaisa hi milega),
// kuch na mile tabhi modifier hata kar dobara. "sasta/cheapest" ho to
// dusre raaste ke result sabse kam daam se shuru hote hain — customer
// ne wahi poochha tha. Set normalized form mein hai (offer→ofer,
// accha→acha).
const SEARCH_MODIFIER_WORDS=new Set(['sabse','sasta','sasti','saste','cheapest','cheap','best','badhiya','acha','mehenga','mehengi','premium','ofer','discount','quality','top']);
const SEARCH_CHEAPEST_WORDS=new Set(['sasta','sasti','saste','cheapest','cheap']);
// Baatcheet wale filler shabd bhi product naam mein nahi hote — customer
// search mein bhi poora vaakya likh deta hai ("ek doodh", "doodh milega",
// "bhai aata bhej do", "namaste tel dikhao") aur har-group-match tootkar
// 0 result aata tha, jabki asal cheez catalogue mein hai. Modifier jaisa
// hi dusra raasta: pehle saare shabdon se match (naam mein ye shabd wala
// product pehle jaisa hi milega), kuch na mile tabhi filler hata kar
// dobara. Set normalized form mein hai (hello→helo, aayega→ayega,
// saare→sare). "milega" akela ho to purana 0-result hi hai.
const SEARCH_FILLER_WORDS=new Set(['ek','hain','milega','milegi','milta','milti','bhej','bhejo','dikhao','dikha','lena','leni','mangwana','mangwa','namaste','bhai','helo','shukriya','thanks','thank','hoga','hogi','honge','karna','karo','kardo','chahie','chahta','chahti','bataiye','bataye','batana','kripya','zara','koi','kuch','jayega','ayega','lagega','sakte','sakta','sakti','raha','rahi','rahe','tha','thi','par','karke','thoda','sare','sab','do','de','le','kar','ho','kya','kyun','kaise','kab','kahan','konsa','konsi','kaun','mujhe','mera','meri','mere','aap','tum','please','plz']);
// Sabse chhota pack daam — "sasta" ka matlab customer ke liye wahi hai,
// default pack mehenga ho tab bhi chhota pack pehle aana chahiye.
const minPackPrice=p=>{
  const prices=(Array.isArray(p.units)&&p.units.length>1)
    ?p.units.map(u=>Number(u&&u.price)).filter(v=>Number.isFinite(v)&&v>0)
    :[];
  if(prices.length)return Math.min(...prices);
  const v=Number(p.selling_price);
  return Number.isFinite(v)&&v>0?v:Infinity;
};


// Pack label ke saare search roop: "2L" -> 2 l / 2l / 2 litre / 2000 ml,
// "1/2L" -> half litre / 500 ml, "1kg" -> 1 kg / 1000 g. Search me saari
// unit dikhni chahiye, sirf default nahi.
function packSearchTokens(label){
  const raw=String(label||'').toLowerCase().trim();
  if(!raw)return'';
  const out=new Set([raw,raw.replace(/\s+/g,'')]);
  const m=raw.replace(/\s+/g,'').match(/^(\d+(?:\.\d+)?|1\/2|1\/4)(ml|l|litre|liter|g|gram|kg|kilo)?$/);
  if(m){
    let n=m[1]==='1/2'?0.5:m[1]==='1/4'?0.25:Number(m[1]);
    const u=m[2]||'';
    const add=(a,b)=>{out.add(`${a} ${b}`);out.add(`${a}${b}`);};
    if(u==='l'||u==='litre'||u==='liter'){add(n,'l');add(n,'litre');add(n,'liter');add(Math.round(n*1000),'ml');if(n===0.5)out.add('half litre');}
    else if(u==='ml'){add(n,'ml');if(n>=1000)add(n/1000,'l');if(n===500)out.add('half litre');}
    else if(u==='kg'||u==='kilo'){add(n,'kg');add(Math.round(n*1000),'g');add(Math.round(n*1000),'gram');if(n===0.5)out.add('half kg');}
    else if(u==='g'||u==='gram'){add(n,'g');add(n,'gram');if(n>=1000)add(n/1000,'kg');if(n===500)out.add('half kg');}
    else add(n,'');
  }
  return [...out].join(' ');
}
function productPriceTokens(p){
  const prices=[p.selling_price,...(Array.isArray(p.units)?p.units.map(u=>u&&u.price):[])];
  return prices.filter(x=>x!=null&&x!=='').map(x=>`${Math.round(Number(x))} ${Math.round(Number(x))}rs`).join(' ');
}
function productPackTokens(p){
  const labels=[p.unit_value,...(Array.isArray(p.units)?p.units.map(u=>u&&u.label):[])];
  return labels.map(packSearchTokens).join(' ');
}

function enrichSearchProduct(p){
  return{
    ...p,
    discount:calcDiscount(p.selling_price,p.original_price),
    images:(p.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order),
    // primary_image = admin ka ⭐ DEFAULT image (is_default) — fallback imgs[0].
    primary_image:(()=>{const imgs=(p.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);return(imgs.find(i=>i.is_default)||imgs[0])?.image_url||null;})(),
  };
}

// Poori active catalogue ek baar fetch karke cache karo.
// ~153 products — ek query, har keystroke par server call nahi. Admin se
// product/category/image badle to realtime event cache invalidate kar deta
// hai, taaki bina page reload ke search mein naya naam/price/stock dikhe.
let searchIndexCache=null;
let searchIndexPromise=null;
let searchIndexGeneration=0;
function invalidateSearchIndex(){
  searchIndexCache=null;
  searchIndexPromise=null;
  searchIndexGeneration++;
}
function getSearchIndex(){
  if(searchIndexCache) return Promise.resolve(searchIndexCache);
  if(!searchIndexPromise){
    const generation=searchIndexGeneration;
    let sq=supabase.from('products')
      .select('*,categories(name),product_images(id,image_url,is_default,sort_order)');
    if(!canSeeAdminOnly())sq=sq.eq('is_active',true);
    searchIndexPromise=sq.order('created_at',{ascending:false}).limit(500)
      .then(({data,error})=>{
        if(error) throw error;
        const index=mergePetiUnits(visibleProducts(data||[]),data||[]).map(p=>({...enrichSearchProduct(p),_hay:normalizeSearchText(`${p.name||''} ${p.description||''} ${p.categories?.name||''} ${productPackTokens(p)} ${productPriceTokens(p)} ${(Array.isArray(p.units)?p.units.map(u=>u&&u.title||'').join(' '):'')}`)}));
        // Fetch chalte waqt realtime change aaya ho to purana response cache
        // mat karo; refresh wala naya search fresh index layega.
        if(generation===searchIndexGeneration){
          searchIndexCache=index;
          searchIndexPromise=null;
        }
        return index;
      })
      .catch(err=>{
        // Transient Supabase/network error ko empty catalogue ki tarah cache
        // mat karo — agla keystroke dobara try kar sakega. Error aage bhi
        // bhejo: pehle [] laut-ta tha, isliye search fail hone par bhi
        // "koi product nahi mila" dikhta tha jabki data aaya hi nahi tha.
        if(generation===searchIndexGeneration) searchIndexPromise=null;
        throw err;
      });
  }
  return searchIndexPromise;
}

export function useSearch(query,active){
  const [results,setResults]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  const [refreshTick,setRefreshTick]=useState(0);
  const timer=useRef(null);
  const loadId=useRef(0);
  // Aakhri safal search ki query — error par faisla isi se hota hai (neeche).
  const lastOkKey=useRef(null);
  const instanceId=useRef(Math.random().toString(36).slice(2)).current;

  useEffect(()=>{
    const refresh=()=>{
      invalidateSearchIndex();
      setRefreshTick(t=>t+1);
    };
    // Access badle to cache purana hai (customer cache mein chhupe product
    // nahi, admin cache mein hain) — invalidate karke dobara search chalao.
    const offAccess=onAdminAccessChange(refresh);
    const ch=supabase.channel(`search-index-rt-${instanceId}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'products'},refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'product_images'},refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'categories'},refresh)
      .subscribe();
    return()=>{offAccess();supabase.removeChannel(ch);};
  },[instanceId]);

  useEffect(()=>{
    const fid=++loadId.current;
    // Bug fix #4: don't run search queries at all when the search UI isn't active
    // (e.g. checkout/detail/success pages) — avoids needless background Supabase calls.
    if(!active||!query||query.trim().length<2){setResults([]);setLoading(false);setError(false);lastOkKey.current=null;return;}
    clearTimeout(timer.current);
    timer.current=setTimeout(async()=>{
      if(fid!==loadId.current) return;
      setLoading(true);
      const key=normalizeSearchText(query);
      // Sirf symbol ya map-se-bahar Devanagari wali query normalize hokar
      // khaali reh jaati hai — khaali shabd-list par every() har product
      // ko match kar deta tha, isliye "!!" ya anjaan Hindi shabd par bhi
      // saare product aa jaate the. Khaali matlab koi result nahi.
      if(!key){setResults([]);setError(false);setLoading(false);lastOkKey.current=null;return;}
      const rawWords=key.split(' ').filter(Boolean);
      const kept=rawWords.filter(w=>!SEARCH_STOPWORDS.has(w));
      const words=kept.length?kept:rawWords;
      let index;
      try{
        index=await getSearchIndex();
      }catch{
        if(fid!==loadId.current) return;
        // Search index load fail ho to "koi product nahi mila" mat bolo.
        // Wahi query dobara fetch hui ho (realtime refetch) to maujooda
        // results hi rakho; query badli ho to purani galat-query list ki
        // jagah khaali + error flag, taaki UI sachcha message aur Dobara
        // try button dikha sake (useProducts jaisa hi niyam).
        if(key!==lastOkKey.current) setResults([]);
        setError(true);setLoading(false);return;
      }
      if(fid!==loadId.current) return;
      // Har query-word haystack mein substring hona chahiye ("lal aloo" →
      // "Lal Aloo" milega, "Haldiram Aloo Bhujia" bhi; "aalu" → "Aloo" milega).
      // Lekin pehle exact-word match ko prathmikta do: "aalu" (→"alu") par
      // "Aluminium Foil" sirf substring ki wajah se aa jata tha. Exact-word
      // hits milen to wahi dikhao; na milen (aadha type kiya shabd) to
      // purana substring fallback chale.
      const matchExact=ws=>{const gs=expandSearchWords(ws);return index.filter(p=>{const hw=p._hay.split(' ');return gs.every(g=>g.some(w=>hw.includes(w)));});};
      const matchSubstring=ws=>{const gs=expandSearchWords(ws);return index.filter(p=>gs.every(g=>g.some(w=>p._hay.includes(w))));};
      const resolveHits=ws=>{
        // Quantity shabd hata kar dusra raasta (upar isSearchQuantityToken
        // dekho) — sirf tab jab kuch shabd bachein aur list asal mein
        // badli ho; "500g" ya "bottle" akela ho to purana raasta hi hai.
        const coreWords=ws.filter(w=>!isSearchQuantityToken(w));
        const hasCore=coreWords.length>0&&coreWords.length<ws.length;
        const exact=matchExact(ws);
        const coreExact=hasCore?matchExact(coreWords):[];
        // Quantity samet exact match par tabhi bharosa karo jab kisi hit
        // ke NAAM mein asal shabd bhi ho: haystack mein category naam bhi
        // hai, isliye "1kg aata" ka exact match sirf Tata Salt par atka
        // tha (category "Atta Rice Dal" + 1kg pack) aur asal aata bahar
        // reh jaata tha. Naam-match na ho to quantity hata wala result
        // lo; woh bhi khaali ho to purana exact hi rakho, kuch na khoye.
        const coreGroups=hasCore?expandSearchWords(coreWords):[];
        const exactTrusted=exact.length&&(!hasCore||exact.some(p=>{
          const nw=normalizeSearchText(p.name||'').split(' ');
          return coreGroups.every(g=>g.some(w=>nw.includes(w)));
        }));
        return exactTrusted?exact
          :coreExact.length?coreExact
          :exact.length?exact
          :(()=>{const sub=matchSubstring(ws);return sub.length||!hasCore?sub:matchSubstring(coreWords);})();
      };
      let hits=resolveHits(words);
      // Modifier wala dusra raasta (upar SEARCH_MODIFIER_WORDS dekho) —
      // sirf jab pehle raaste se kuch na mila ho aur modifier hatane par
      // asal shabd bachein; "sasta" akela ho to purana 0-result hi hai.
      if(!hits.length&&words.some(w=>SEARCH_MODIFIER_WORDS.has(w)||SEARCH_FILLER_WORDS.has(w))){
        const cleaned=words.filter(w=>!SEARCH_MODIFIER_WORDS.has(w)&&!SEARCH_FILLER_WORDS.has(w));
        if(cleaned.length){
          hits=resolveHits(cleaned);
          if(hits.length&&words.some(w=>SEARCH_CHEAPEST_WORDS.has(w))){
            hits=[...hits].sort((a,b)=>minPackPrice(a)-minPackPrice(b));
          }
        }
      }
      // Access beech mein gaya ho to purane index ke chhupe product bhi hatein.
      // Yahan 40 par mat kaato: pehle broad search (category naam/description
      // se 40 se zyada match) chupchaap kat jaati thi, header count kata hua
      // number bolta tha, price sort sirf kate hue hisse par lagta tha aur
      // baaki product tak pahunchne ka koi raasta nahi tha. Poori list App ko
      // do — screen par 40-40 karke "Aur results dikhayein" se badhta hai,
      // sort/filter poori list par lagta hai.
      hits=visibleProducts(hits);
      // Search par saare unit alag-alag card bankar aayein, har card apne
      // unit se bind photo/price ke saath — wahi shared expandPackCards
      // jo baaki har listing surface use karti hai.
      setResults(expandPackCards(hits.map(({_hay,...p})=>p)));
      lastOkKey.current=key;setError(false);
      setLoading(false);
    },350);
    return()=>clearTimeout(timer.current);
  },[query,active,refreshTick]);
  // Dobara try: index fetch fail par cache/promise saaf ho chuka hota hai,
  // isliye effect dobara chalana hi fresh fetch hai.
  const refetch=()=>{setLoading(true);setRefreshTick(t=>t+1);};
  return{results,loading,error,refetch};
}