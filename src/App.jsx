import { useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { Search, ShoppingCart, User, Download, Home, ShoppingBag, SlidersHorizontal, X, Zap, Leaf, BadgePercent, ShieldCheck, Package, Headphones, Send, MessageCircle, ChevronLeft, ChevronRight, Store, Users, Star, Truck, Clock, MapPin, Wallet, RotateCcw, FileText, Lock, Mail, HelpCircle, CheckCircle2, ScrollText } from 'lucide-react';
import { supabase } from './lib/supabaseClient';
import { TICKER, calcDiscount, catEmoji, cardDisplayStock, cardDisplayPrice, cardDisplayUnit, expandPackCards, packImageUrl, ariaPackName } from './lib/helpers';
import { openAppDownload } from './lib/appDownload';
import { ADMIN_ONLY_ROLES, canSeeAdminOnly, setAdminOnlyAccess, onAdminAccessChange, visibleProducts, isAdminOnlyProduct } from './lib/adminAccess';
import { useCategories, useBanners, useProducts, useSearch, useHomeSections, useHomepageConfig, useReviews, useAdStrips, useShopSettings, DEFAULT_HOMEPAGE_SECTIONS } from './hooks/dataHooks';
import { SkelCard, SkelBanner } from './components/Skeletons';
import { PCard } from './components/PCard';
import { SafeImg } from './components/ProdImg';
import { ProductDetail } from './components/ProductDetail';
import { CheckoutForm } from './components/CheckoutForm';
import AuthModal from './components/AuthModal';

// Toast ki sr-only ghoshna se sajawati emoji hatao: dikhai dene wale pill
// mein emoji theek hai, lekin live region wahi text padhta tha isliye
// screen reader har toast ke aakhir mein 'shopping cart' / 'red heart' /
// 'folded hands' bhi bolta tha — matlab text mein pehle se hai, emoji
// sirf dikhawa hai (button/badge wale emoji aria-hidden karne wala hi
// pattern). Sirf ghoshna badalti hai, pill bilkul waisa hi; ₹/ank/#
// Extended_Pictographic mein nahi aate, isliye daam/ginti surakshit hain.
// Data Saver / reduced-data customer: banner aur ad strip ka auto-ghumna
// band — auto-scroll lazy photo ko screen par laakar load karwata tha,
// matlab jo photo customer ne maangi hi nahi uska data bhi kharch hota
// tha. Manual swipe/dot/arrow bilkul waisa hi chalega, sirf khud-ghumna
// rukega (reduced-motion wala hi niyam). Chrome Android par Save-Data
// navigator.connection.saveData se aata hai, kuch browser/OS
// prefers-reduced-data media se — dono jaancho.
const prefersReducedData=()=>{
  try{
    if(window.matchMedia?.('(prefers-reduced-data: reduce)').matches)return true;
    return navigator.connection?.saveData===true;
  }catch(e){return false;}
};

const toastAnnouncement=msg=>{
  const t=msg.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,'').replace(/\s{2,}/g,' ').replace(/\s+([!?.:,])/g,'$1').trim();
  return t||msg;
};

// ── Universal CategoryRail (MobileCatRow + CategoryGrid ka merge) ───────────
// Ek hi component DO jagah (Module 13 pattern — module-level stable type, App
// re-render par scroll position reset nahi hoti):
//   • Home page  → premium header (icon badge + title + View All pill) + image-first rounded cards
//   • Shop page (mobile) → active category highlight, chhota rounded card, bina header
// Design: Blinkit-style image-first tiles — rounded-square card jisme category
// ka real image poora bhar jata hai (clean object-cover) + neeche chhota bold
// label. Hover par image zoom + card lift. Active category pink ring se highlight.
// Scroll affordance: ◀ ▶ arrow buttons + right-edge fade SIRF tab dikhte hain
// jab rail actually scrollable ho (scrollWidth > clientWidth) — boundary par
// auto-hide. Pehle users ko pata hi nahi tha ki rail scroll hoti hai; ab fade/
// arrows se discoverability — saari 16 categories explore hongi.
function CategoryRail({cats,catsLoading,catEmoji,onClick,activeCatId=null,heading=null,onSeeAll=null,tileClass='w-16 md:w-20',labelClass='text-[10px] md:text-xs leading-tight',fadeColor='var(--page-bg)'}){
  const ref=useRef(null);
  const [canLeft,setCanLeft]=useState(false);
  const [canRight,setCanRight]=useState(false);
  const update=useCallback(()=>{
    const el=ref.current;
    if(!el)return;
    setCanLeft(el.scrollLeft>4);
    setCanRight(el.scrollLeft<el.scrollWidth-el.clientWidth-4);
  },[]);
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    update();
    const ro=new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',update);
    return()=>{ro.disconnect();el.removeEventListener('scroll',update);window.removeEventListener('resize',update);};
  },[update]);
  // Cats load hone / loading state badalne par dobara measure (scrollWidth tabhi
  // settle hota hai jab tiles render ho jate hain).
  useEffect(()=>{update();},[cats.length,catsLoading,update]);
  // JS ka behavior:'smooth' CSS ke reduced-motion scroll-behavior:auto ko
  // override kar deta hai — motion kam rakhe customer ke liye rail turant
  // (auto) khiske, ghisat kar nahi. Banner/account tab wala hi niyam.
  const scrollBy=dir=>ref.current?.scrollBy({left:dir*250,behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  // Rail scrollable ho to dono arrow hamesha rakho: kinare wala gayab hone par
  // keyboard focus body par gir jaata tha (Agli categories dabakar aakhir tak
  // pahunchte hi button DOM se hat jaata tha). Kinare par aria-disabled +
  // faded, click guard se scroll nahi hota — gallery/AdStrip/pagination wala
  // hi pattern. Rail scrollable hi na ho to dono chhupana sahi hai.
  const scrollable=canLeft||canRight;
  const arrow=(dir,enabled,edge)=>{
    if(!scrollable)return null;
    return(
      <button onClick={()=>{if(enabled)scrollBy(dir);}} aria-label={dir<0?'Pichli categories':'Agli categories'}
        aria-disabled={!enabled||undefined}
        className={`absolute top-1/2 -translate-y-1/2 z-10 w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center shadow-md transition-transform after:absolute after:content-[''] after:-inset-1 md:after:-inset-0.5 ${enabled?'hover:scale-110 active:scale-90':'opacity-40 cursor-default'} ${edge}`}
        style={{background:'var(--card-bg)',color:'var(--primary)',border:'1px solid var(--border)'}}>
        {dir<0?'◀':'▶'}
      </button>
    );
  };
  return(
    <div>
      {heading&&(
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{background:'linear-gradient(135deg,var(--primary),var(--primary-dark))',boxShadow:'0 4px 12px rgba(211,47,47,0.35)'}}>
              <span className="text-lg md:text-xl" aria-hidden="true">🛍️</span>
            </div>
            <h2 className="text-base md:text-xl font-extrabold font-poppins truncate leading-tight" style={{color:'var(--dark)'}}>{heading}</h2>
          </div>
          {onSeeAll&&(
            // Naam mein heading bhi: home par har rail ka 'See All' aur
            // categories ka 'View All' ek jaisa naam rakhta tha — screen-
            // reader customer button-list/Tab mein nahi jaan paata tha
            // kaunsa button kis section ka hai (ad strip/account row wala
            // hi pattern). Dikhai dene wala text naam ki shuruaat mein hai
            // taaki voice-control bhi chale.
            <button onClick={onSeeAll} aria-label={`View All — ${heading}`}
              className="flex-shrink-0 text-xs md:text-sm font-bold font-poppins flex items-center gap-1 px-3 md:px-4 py-1.5 md:py-2 rounded-full transition-all hover:scale-105 active:scale-95"
              style={{background:'var(--primary-light)',color:'var(--primary)'}}>
              View All <span className="text-[10px] md:text-xs" aria-hidden="true">→</span>
            </button>
          )}
        </div>
      )}
      <div className="relative">
        {arrow(-1,canLeft,'left-0 md:-ml-3')}
        <div ref={ref} className="flex flex-nowrap gap-3 md:gap-4 overflow-x-auto pb-1 snap-x scrollbar-hide" aria-busy={catsLoading||undefined}>
          {catsLoading&&<span className="sr-only" role="status" aria-live="polite">Categories load ho rahi hain…</span>}
          {catsLoading
            ?[...Array(8)].map((_,i)=>(
              <div key={i} aria-hidden="true" className={`flex-shrink-0 ${tileClass} flex flex-col items-center gap-1.5`}>
                <div className="w-full aspect-square rounded-2xl animate-pulse" style={{background:'var(--light)'}}/>
                <div className="h-4 w-14 rounded-full animate-pulse" style={{background:'var(--light)'}}/>
              </div>
            ))
            :cats.map(c=>{
              const active=activeCatId===c.id;
              // aria-current, aria-pressed nahi: category ek single-select
              // filter hai, toggle nahi — chuni category ko dobara dabane
              // se wo band nahi hoti, isliye 'pressed/not pressed' jhooth
              // bolta tha. Home par activeCatId null hai (click shop par
              // le jaata hai), wahan koi current nahi banta; mobile shop
              // rail par chuni category 'current' announce hogi.
              return(
                <button key={c.id} type="button" onClick={()=>onClick(c.id)} title={c.name} aria-current={active?'true':undefined}
                  className={`flex-shrink-0 ${tileClass} snap-start flex flex-col items-center gap-1.5 group outline-none rounded-2xl focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2`}>
                  {/* Blinkit-style image-first rounded card */}
                  <div className="relative w-full aspect-square rounded-2xl overflow-hidden transition-all duration-200 group-active:scale-95 group-hover:-translate-y-1 group-hover:shadow-lg"
                    style={{background:'var(--light)',border:'1.5px solid color-mix(in srgb,var(--dark) 38%,var(--border))',boxShadow:active?'0 0 0 2.5px var(--primary), 0 4px 14px rgba(211,47,47,0.25)':'0 2px 10px rgba(0,0,0,0.06)',transition:'box-shadow 0.2s ease, transform 0.2s ease'}}>
                    <SafeImg src={c.display_image||c.image_url} alt="" width={400} height={400} thumbWidth={400} loading="lazy" decoding="async"
                           className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                           fallback={<div className="w-full h-full flex items-center justify-center text-3xl md:text-4xl group-hover:scale-110 transition-transform duration-300"
                             style={{background:'var(--primary-light)'}} aria-hidden="true">{catEmoji(c)}</div>}/>
                    {/* active ring overlay */}
                    {active&&<div className="absolute inset-0 pointer-events-none" style={{boxShadow:'inset 0 0 0 3px var(--primary)',borderRadius:16}}/>}
                  </div>
                  <span className={`${labelClass} font-poppins text-center leading-tight max-w-full font-semibold`}
                    style={{color:'var(--dark)'}}>{c.admin_only===true&&<><span aria-hidden="true">🔒 </span><span className="sr-only">(sirf admin ke liye) </span></>}{c.name}</span>
                </button>
              );
            })
          }
        </div>
        {canRight&&<div className="pointer-events-none absolute inset-y-0 right-0 w-8 md:w-12 rounded-r-2xl" style={{background:`linear-gradient(90deg,transparent,${fadeColor})`}}/>}
        {arrow(1,canRight,'right-0 md:-mr-3')}
      </div>
    </div>
  );
}

// ── Module 13: scroll-reset fix ─────────────────────────────
// These components were previously defined INSIDE App(). App re-renders every
// 4s (banner autoplay timer) and re-creates inner component types on every
// render — so React unmounted & remounted the whole homepage each time,
// wiping every horizontal section's scroll position back to 0 (swipe to item
// 5 → a few seconds later it snapped back to item 1). Moving them to module
// level (stable types, same pattern as FlashSale/WhyChooseUs) stops that
// remount. All state/handlers stay in App and come in as props.

const SORT_OPTIONS=[
  {v:'default',l:'Recommended'},
  {v:'price-low',l:'Price: Low to High'},
  {v:'price-high',l:'Price: High to Low'},
];

function HeroBanner({banners,bannersLoading,bannerIdx,setBannerIdx,wrapRef,heroRef,handleBannerClick}){
  // Bahari link_url wala banner nayi tab kholta hai (handleBannerClick) —
  // screen reader ko button ke naam mein hi ye bata do, warna customer
  // bina jaane site se bahar chala jaata hai. Apni site/category wala
  // banner andar hi rehta hai, uspar ye notice nahi lagta.
  const opensNewTab=b=>{const link=(b?.link_url||'').trim();if(!/^https?:\/\//i.test(link))return false;try{return new URL(link).hostname!==window.location.hostname;}catch(e){return true;}};
  if(!bannersLoading&&banners.length===0)return null;
  return(
    <div ref={heroRef} className="relative rounded-2xl overflow-hidden h-40 md:h-64" aria-busy={bannersLoading||undefined}>
      {bannersLoading&&<span className="sr-only" role="status" aria-live="polite">Banner load ho rahe hain…</span>}
      <div ref={wrapRef} className="flex h-full overflow-x-auto snap-x snap-mandatory scrollbar-hide">
        {bannersLoading
          ?<SkelBanner/>
          :banners.map((b,bi)=>(
            /* Sirf dikh rahi slide keyboard/screen-reader ke liye hai: baaki
               slides ke Shop Now button bhi Tab order mein the — Tab dabate
               hi browser chhupe slide ko scroll karke laata tha, dot/index
               peeche reh jaata tha, aur screen reader saare banner ek ke
               baad ek padhta tha chahe dikh ek hi raha ho. Ab ghair-active
               slide aria-hidden + button tabIndex -1 (AdStrip clone wala hi
               pattern); mouse/touch click aur dot se badalna waisa hi.
               Dot ke naam mein banner title bhi hai taaki screen-reader
               customer ko pata chale kis banner par ja raha hai. */
            <div key={b.id} aria-hidden={bi!==bannerIdx||undefined}
              className="relative w-full h-full flex-shrink-0 snap-start snap-always cursor-pointer"
              style={{background:b.bg_gradient||'linear-gradient(135deg,#7F1D1D,#B91C1C)'}}
              onClick={()=>handleBannerClick(b)}>
              {/* Poora slide mouse/touch se clickable hai, lekin role=button nahi:
                  andar asli button pehle se hai — nested interactive screen reader
                  aur keyboard dono ko uljha deta tha (ek hi kaam ke do tab stop).
                  Keyboard/SR ke liye neeche wala button hi ekmatra control hai. */}
              {/* Pehla banner home ki sabse badi upar dikhne wali photo (LCP) hai —
                  eager ke saath fetchPriority high bhi, warna browser use baaki
                  resources ke barabar priority deta tha aur banner der se bharta
                  tha (product-detail main photo par ye pehle se hai, sirf banner
                  bacha tha). draggable false: desktop par banner pakadkar
                  kheenchne par native ghost image swipe ko maar deta tha,
                  ProdImg wala hi kaaran. Dikhna bilkul waisa hi. */}
              {b.image_url&&<SafeImg src={b.image_url} alt="" width={1200} height={360} thumbWidth={1200} loading={bi===0?'eager':'lazy'} fetchPriority={bi===0?'high':undefined} decoding="async" draggable={false} className="absolute inset-0 w-full h-full object-cover opacity-70"/>}
              {/* Fix #5 (preserved): decorative emoji only when there's no real banner image */}
              {!b.image_url&&<div className="absolute right-2 bottom-2 text-6xl opacity-20" aria-hidden="true">🛒</div>}
              {/* NOTE: gradient overlay div par max-w-md NAHI lagana — woh inset-0 ke
                  saath conflict karke overlay ko sirf left 448px tak cap kar deta tha,
                  jisse large devices par ek vertical seam ban jaata tha (mobile par
                  width < 448px isliye kabhi dikhta nahi tha). Width cap ab andar ke
                  text wrapper par hai, gradient poore banner par uniform rahega. */}
              <div className="absolute inset-0 p-4 md:p-10 flex flex-col justify-end md:justify-center"
                style={{background:'linear-gradient(0deg, rgba(0,0,0,0.55), transparent 60%)'}}>
                <div className="w-full max-w-md">
                  {(/off|offer|discount|%|sale|deal|free|bachat|chhoot/i.test((b.title||'')+' '+(b.subtitle||'')))&&<span className="inline-block bg-white/20 text-white text-[10px] md:text-xs font-bold font-poppins px-2 py-1 rounded-lg mb-1 w-fit">LIMITED OFFER</span>}
                  <p className="text-white font-bold text-base md:text-3xl font-poppins leading-tight">{b.title}</p>
                  {b.subtitle&&<p className="text-white/80 text-xs md:text-base mt-0.5">{b.subtitle}</p>}
                  <button type="button" tabIndex={bi===bannerIdx?0:-1} aria-label={`${b.button_text||'Shop Now'}${b.title?': '+b.title:''}${opensNewTab(b)?' (nayi tab mein khulega)':''}`} onClick={e=>{e.stopPropagation();handleBannerClick(b);}}
                    className="mt-2 md:mt-4 inline-flex w-fit items-center gap-1 bg-white text-charcoal text-xs md:text-sm font-bold font-poppins px-3 py-1.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80">
                    {b.button_text||'Shop Now'} →
                  </button>
                </div>
              </div>
            </div>
          ))
        }
      </div>
      {banners.length>1&&(
        <div className="absolute bottom-3 right-4 flex">
          {banners.map((b,i)=>(
            /* Tap area: dot sirf 6px ka hai, pehle button bhi ~14px hi tha —
               mobile par banner badalne ke liye dot par ungli theek se padti
               hi nahi thi. Padding se tap area ~26x30px hai, -my-2 se layout
               height pehle jitni hi rehti hai isliye dot apni jagah se hilta
               nahi aur banner ki height/text par koi asar nahi. */
            <button key={i} type="button" aria-label={`Banner ${i+1} dikhayein${b.title?': '+b.title:''}`} aria-current={i===bannerIdx?'true':undefined} onClick={()=>setBannerIdx(i)}
              className="px-2.5 py-3 -my-2 flex items-center justify-center bg-transparent rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80">
              <span className={`block h-1.5 rounded-full transition-all ${i===bannerIdx?'w-5 bg-white':'w-1.5 bg-white/50'}`}/>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}



// 🔤 MultiColorName — Blinkit-jaisa multicolor shop name: words alternate
// colors me (default pink/red — header jaisa). Dark surfaces par alag
// pair pass kar sakte hain (footer: yellow/white — red gradient background
// par red word gayab ho jata). Text size/typography parent ke classes se
// hi aati hai — yeh sirf color split karta hai.
function MultiColorName({name,colors=['var(--accent-pink)','var(--primary)']}){
  const words=String(name||'').trim().split(/\s+/).filter(Boolean);
  return(
    <>
      {words.map((w,i)=>(
        <span key={i} style={{color:colors[i%colors.length]}}>
          {i>0?' ':''}{w}
        </span>
      ))}
    </>
  );
}

// 🎯 AdStripSection — homepage builder ki "Ad Images" strips.
// • Large devices (md+): 3 images ek saath (width bhar ke, flush) + dono
//   side circular arrows.
// • Small devices: ek time par EK puri ad center me + dono taraf halki
//   peek (aage/piche ad ki jhalak) — user ko pata chalta hai ki strip
//   aage-piche chalti hai aur ads limited hain.
// • Motion: right→left EK-EK karke (step by step) chalta hai; last ad par
//   pahunch kar wapas left→right EK HI animation me pura sweep hota hai
//   (sab ek sath) — isse saaf pata chalta hai ki strip aage-piche chal rahi
//   hai aur ads limited hain. Koi invisible/seamless reset nahi.
// • Har strip instance STAGGERED time par chalta hai (alag start delay +
//   alag speed) — saari strips ek saath sync hokar nahi chalti, warna poora
//   page ek saath hilta hua lagta tha.
// • Hover par pause, prefers-reduced-motion par auto-scroll band.
// Har image click karne par category ya product khulta hai.

// Module-level counter: strips ke stagger ke liye har instance ka unique
// sequence number (App re-render par stable rehta hai).
let AD_STRIP_SEQ=0;

function AdStripSection({strip,onAdClick,cats=[]}){
  const imgs=strip.images||[];
  const n=imgs.length;
  const seqRef=useRef(null);
  if(seqRef.current===null)seqRef.current=AD_STRIP_SEQ++;
  const GAP=12;   // do cards ke beech ka gap
  const PEEK=18;  // mobile: dono taraf itni si jhalak dikhe
  const wrapRef=useRef(null);
  const pausedRef=useRef(false);
  // Keyboard focus alag ref mein: hover/touch wala pausedRef mouse-leave ya
  // touch-end par false ho jaata hai, lekin Tab se ad/arrow par focus ho to
  // strip chalte rehne se focused ad clip se bahar khisak jaati thi aur
  // keyboard customer ko pata hi nahi chalta tha focus kahan hai. Focus
  // strip ke andar rahe tab tak auto-scroll ruka rahe (banner jaisa).
  const focusPausedRef=useRef(false);
  const posRef=useRef(0);
  // md (768px) = large-device cut. Breakpoint switch par visible window
  // 3 ↔ 1 ho jati hai aur position initial par reset.
  const [md,setMd]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(min-width:768px)').matches);
  const [W,setW]=useState(0);
  const [pos,setPos]=useState(0);
  const [tdur,setTdur]=useState(700); // transition: step vs full return sweep
  useEffect(()=>{
    const mq=window.matchMedia('(min-width:768px)');
    const apply=()=>{setMd(mq.matches);posRef.current=0;setTdur(700);setPos(0);};
    mq.addEventListener('change',apply);
    return()=>mq.removeEventListener('change',apply);
  },[]);
  // Container width naap lo — layout sab PX me calculate hota hai (edges
  // exact flush + dono taraf symmetric peek). useLayoutEffect + initial
  // getBoundingClientRect → first paint se pehle width mil jati hai,
  // isliye koi blank flash nahi dikhta.
  useLayoutEffect(()=>{
    const el=wrapRef.current;
    if(!el)return;
    setW(el.getBoundingClientRect().width);
    const ro=new ResizeObserver(entries=>setW(entries[0].contentRect.width));
    ro.observe(el);
    return()=>ro.disconnect();
  },[n]);
  const visible=md?3:1;
  const canScroll=n>visible;
  const maxPos=canScroll?n-visible:0;
  // Layout maths (sab px me):
  //  • static row (scroll nahi chahiye): saari cards evenly, flush.
  //  • md: 3 cards poori width bhar dete hain (inset 0, clone 0).
  //  • mobile: center card + dono taraf PEEK px jhalak — dono taraf ke
  //    neighbour ko edge tak fill karne ke liye start/end par 1-1 clone.
  const ready=W>4;
  const slotCount=Math.max(n,1);
  const cardW=Math.max(0,!canScroll
    ?(W-(slotCount-1)*GAP)/slotCount
    :md?(W-2*GAP)/3
       :W-2*(GAP+PEEK));
  const step=cardW+GAP;              // ek card + uska aage ka gap
  const inset=canScroll&&!md?GAP+PEEK:0;
  const clones=canScroll&&!md?1:0;
  const shift=ready?inset-(pos+clones)*step:0;
  // Images kam ho jayein (ya breakpoint badle) to position clamp.
  useEffect(()=>{
    if(posRef.current>maxPos){posRef.current=maxPos;setPos(maxPos);}
    if(posRef.current<0){posRef.current=0;setPos(0);}
  },[maxPos]);
  // Auto-scroll = right→left ek-ek karke + last ad par EK BAR ME puri
  // left→right sweep + stagger. Har strip alag delay aur alag speed se
  // start hota hai (seq) — saari strips ek saath sync nahi chalti.
  useEffect(()=>{
    if(!canScroll)return;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    if(prefersReducedData())return;
    const seq=seqRef.current||0;
    const delay=(seq%5)*1200;        // strips aage-piche start hon
    const dur=3500+(seq%3)*500;      // strips ka step-time bhi thoda alag
    let iv=null;
    const boot=setTimeout(()=>{
      iv=setInterval(()=>{
        // Tab chhupa ho to strip aage mat badhao — warna wapas aane par
        // ad kahin aur pahuncha milta tha aur transition ek jhatke mein
        // chalti thi. Hero banner jaisa hi hidden guard.
        if(pausedRef.current||focusPausedRef.current||document.hidden)return;
        // Last ad par ho to step nahi — ek hi animation me pos 0 par wapas
        // (poori list left→right ek sath), warna ek-ek step aage.
        const sweep=posRef.current>=maxPos;
        // Sweep duration distance ke hisaab se (thoda tez, par dikhe bhi).
        const sweepDur=Math.min(1500,Math.max(700,350*maxPos));
        const np=sweep?0:posRef.current+1;
        setTdur(sweep?sweepDur:700);
        posRef.current=np;
        setPos(np);
      },dur);
    },delay);
    return()=>{clearTimeout(boot);if(iv!==null)clearInterval(iv);};
  },[canScroll,maxPos]);
  // Manual arrows — user ko dono taraf ek-ek karke chalana hai; auto
  // sequence wahin se continue hota hai jahan user chhoda.
  const stepBy=dir=>{
    if(!canScroll)return;
    const np=Math.max(0,Math.min(maxPos,posRef.current+dir));
    posRef.current=np;
    setTdur(700);
    setPos(np);
  };
  if(n===0)return null;
  // Track: [start clones] + originals + [end clones] — mobile peeks ke
  // liye dono taraf ek-1 neighbour chahiye (start/end par blank na aaye).
  const track=[];
  for(let i=n-clones;i<n;i++)track.push({img:imgs[i],i,clone:true});
  for(let i=0;i<n;i++)track.push({img:imgs[i],i,clone:false});
  for(let i=0;i<clones;i++)track.push({img:imgs[i],i,clone:true});
  // onTouchCancel zaroori hai: scroll/call se touch radd ho to onTouchEnd
  // aata hi nahi — pausedRef true reh jaata tha aur strip ka auto-scroll
  // hamesha ke liye ruk jaata tha. Arrows sirf md+ par (upar wala design):
  // mobile par woh peek wali jhalak ke upar aa jaate the.
  // Button ka naam har ad par ek jaisa tha (sirf strip ka title) —
  // screen-reader customer Tab karte hue nahi jaan paata tha kaunsi ad
  // kis category/product par le jayegi, galat ad khul sakti thi (account
  // list ke row button wala hi pattern). Ab naam mein destination
  // (category ka naam cats se, product ke liye 'product') aur ad ki
  // position hai. Dikhna aur click bilkul waisa hi.
  const adLabel=(img,i)=>{
    const base=strip.title||'Ad image';
    const pos=n>1?`, ad ${i+1} of ${n}`:'';
    if(img.link_type==='category'&&img.link_value){
      const c=(cats||[]).find(x=>String(x.id)===String(img.link_value));
      return `${base} — ${c?c.name+' category':'category'} dekhein${pos}`;
    }
    if(img.link_type==='product'&&img.link_value)return `${base} — product dekhein${pos}`;
    return `${base}${pos}`;
  };
  return(
    <div className="relative" onMouseEnter={()=>{pausedRef.current=true;}}
      onMouseLeave={()=>{pausedRef.current=false;}}
      onTouchStart={()=>{pausedRef.current=true;}}
      onTouchEnd={()=>{pausedRef.current=false;}}
      onTouchCancel={()=>{pausedRef.current=false;}}
      onFocus={()=>{focusPausedRef.current=true;}}
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))focusPausedRef.current=false;}}>
      <div ref={wrapRef} className="overflow-hidden">
        <div className="flex" style={{transform:`translateX(${shift}px)`,
          transition:ready?`transform ${tdur}ms var(--ease-standard)`:'none',
          visibility:ready?'visible':'hidden'}}>
          {track.map(({img,i,clone})=>(
            <div key={`${clone?'c':'o'}-${i}`} aria-hidden={clone||undefined}
              className="h-24 md:h-32 shrink-0 grow-0"
              style={{flexBasis:`${step}px`,paddingRight:GAP}}>
              <button type="button" onClick={()=>onAdClick(img)} aria-label={adLabel(img,i)}
                tabIndex={clone?-1:0}
                className="w-full h-full rounded-2xl overflow-hidden group text-left"
                style={{border:'1.5px solid var(--border)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)'}}>
                <SafeImg src={img.image_url} alt="" thumbWidth={640} loading="lazy" decoding="async"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                  fallback={<div className="w-full h-full flex items-center justify-center text-2xl" style={{background:'var(--light)'}} aria-hidden="true">🖼️</div>}/>
              </button>
            </div>
          ))}
        </div>
      </div>
      {/* Arrows — sirf large devices (md+) par, dono side (screenshot jaisa).
          Clip container ke BAHAR sibling hain isliye edge par overlay hote
          hain, overflow-hidden se clip nahi hote. Sirf tab dikhte hain jab
          actually scroll ho (n > visible). */}
      {canScroll&&(
        <>
          {/* Kinare par arrow pehle bhi active dikhta tha lekin stepBy clamp
              se click chup-chaap no-op tha — customer ko pata hi nahi chalta
              tha strip khatm ho gayi. Gallery wala hi pattern: disabled ki
              jagah aria-disabled (keyboard focus body par na gire) + faded,
              hover/active scale bhi sirf chalu arrow par. */}
          <button type="button" aria-label="Pichli ad" aria-disabled={pos<=0} onClick={()=>stepBy(-1)}
            className={`hidden md:flex absolute left-1 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full items-center justify-center shadow-md transition after:absolute after:content-[''] after:-inset-1 ${pos<=0?'opacity-40':'hover:scale-110 active:scale-90'}`}
            style={{background:'var(--card-bg)',color:'var(--text)',border:'1px solid var(--border)'}}>
            <ChevronLeft aria-hidden="true" size={18}/>
          </button>
          <button type="button" aria-label="Agli ad" aria-disabled={pos>=maxPos} onClick={()=>stepBy(1)}
            className={`hidden md:flex absolute right-1 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full items-center justify-center shadow-md transition after:absolute after:content-[''] after:-inset-1 ${pos>=maxPos?'opacity-40':'hover:scale-110 active:scale-90'}`}
            style={{background:'var(--card-bg)',color:'var(--text)',border:'1px solid var(--border)'}}>
            <ChevronRight aria-hidden="true" size={18}/>
          </button>
        </>
      )}
    </div>
  );
}

// 💎 TitlePill — category naam ke text ke around PREMIUM designer pill:
// layered gradient (theme-aware) + glass shine (diagonal white overlay) +
// soft glow + inner highlight + subtle border. Sirf text ka background,
// layout kuch nahi badalta. Module-level (Module 13 pattern).
function TitlePill({children, icon}){
  return(
    <span className="title-pill inline-block rounded-full font-extrabold font-poppins text-sm md:text-lg text-white leading-tight px-4 py-1.5 md:px-5 md:py-2"
      style={{
        background:'linear-gradient(115deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 45%, rgba(255,255,255,0) 100%), linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%)',
        border:'1px solid rgba(255,255,255,0.18)',
        textShadow:'0 1px 3px rgba(0,0,0,0.22)',
        letterSpacing:'0.01em',
      }}>
      {icon&&<span className="mr-1.5 align-[-1px]" aria-hidden="true">{icon}</span>}
      {children}
      <span className="title-pill-shine" aria-hidden="true"/>
    </span>
  );
}

// Category section titles: titlePill ho to sirf TITLE TEXT ke around designer
// gradient pill (baki layout bilkul same — See All right, products neeche).
function ProductRail({title,titleText,loading,products,onSeeAll,cart,addToCart,updQty,onDetail,titlePill,titleIcon,wishlistIds,onWishlist,variant,subtitle}){
  const railRef=useRef(null);const [railProg,setRailProg]=useState(0);
  const onRailScroll=()=>{const el=railRef.current;if(!el)return;const max=el.scrollWidth-el.clientWidth;setRailProg(max>0?Math.min(1,el.scrollLeft/max):0);};
  const railBy=d=>railRef.current?.scrollBy({left:d*320,behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  if(!loading&&(!products||products.length===0))return null;
  // Multi-pack: rail ke har product ke saare pack alag card (home category
  // rails, Today's Deals, Featured, Best Sellers, New Arrivals sab yahi
  // rail use karte hain). Pehle se expanded list par helper kuch nahi badalta.
  const cards=expandPackCards(products||[]);
  const band=variant==='deals'?{background:'linear-gradient(120deg,#FFF3E0,#FFE0B2)',border:'1.5px solid #FFCC80'}:variant==='featured'?{background:'linear-gradient(120deg,#FFF8E1,#FFECB3)',border:'1.5px solid #FFE082'}:null;
  const maxOff=cards.reduce((m,c)=>Math.max(m,Number(c.discount)||0),0);
  return(
    <div className={band?'rounded-3xl p-3 md:p-5':''} style={band||undefined}>
      <div className="flex items-center justify-between mb-3 gap-2">
        {titlePill
          ?<h2><TitlePill icon={titleIcon}>{title}</TitlePill></h2>
          :<h2 className="text-base md:text-xl font-bold font-poppins" style={{color:'var(--dark)'}}>{title}</h2>}
        {variant&&!loading&&cards.length>0&&<span className="hidden sm:inline-block text-[11px] md:text-xs font-bold font-poppins px-2.5 py-1 rounded-full text-white" style={{background:variant==='deals'?'#E65100':'#F9A825'}}>{variant==='deals'&&maxOff>0?`Sabse zyada ${maxOff}% OFF`:`${cards.length} khaas product`}</span>}
        {/* Naam mein rail ka title bhi (CategoryRail View All wala hi
            kaaran): har rail par sirf 'See All' sunta tha, kis section
            ke products khulenge ye pata nahi chalta tha. Title aksar emoji
            wala JSX hai, isliye saaf naam alag titleText se aata hai. */}
        <button onClick={onSeeAll} aria-label={`See All — ${titleText||(typeof title==='string'?title:'products')}`} className="text-xs md:text-sm font-semibold font-poppins flex items-center gap-0.5" style={{color:'var(--primary)'}}>See All <span aria-hidden="true">→</span></button>
      </div>
      {subtitle&&<p className="text-[11px] md:text-xs font-poppins -mt-1.5 mb-3" style={{color:'var(--gray)'}}>{subtitle}</p>}
      {/* Skeleton aria-hidden hain — loading mein sr-only status na ho to
          heading ke baad screen reader ko khaali section milta tha (shop grid
          par aria-busy pehle se tha, rails reh gaye the) */}
      <div ref={railRef} onScroll={onRailScroll} className="flex gap-3 md:gap-4 overflow-x-auto pb-1 snap-x scrollbar-hide" aria-busy={(loading||!products)||undefined}>
        {(loading||!products)&&<span className="sr-only" role="status" aria-live="polite">{title} load ho rahe hain…</span>}
        {loading||!products
          ?[...Array(4)].map((_,i)=><div key={i} className="flex-shrink-0 w-36 md:w-44 snap-start"><SkelCard/></div>)
          :<>{cards.map(p=>(
            <div key={p._cardKey||p.id} className="flex-shrink-0 w-36 md:w-44 snap-start">
              <PCard p={p} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>
            </div>
          ))}
          {variant&&<button onClick={onSeeAll} aria-label={`See All — ${titleText||'products'}`} className="flex-shrink-0 w-28 md:w-36 snap-start rounded-2xl flex flex-col items-center justify-center gap-1 font-bold font-poppins text-sm" style={{background:'var(--primary-dark)',color:'#fff',minHeight:180}}><span className="text-2xl" aria-hidden="true">→</span>See All<span className="text-[10px] font-semibold opacity-90">Saare dekho</span></button>}</>
        }
      </div>
      {variant&&!loading&&cards.length>2&&<div className="flex items-center gap-2 mt-2.5"><button onClick={()=>railBy(-1)} aria-label={`${titleText||'Products'} peeche`} className="w-7 h-7 rounded-full bg-white font-bold shadow" style={{color:'var(--primary-dark)'}}>‹</button><div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{background:'rgba(0,0,0,0.12)'}} aria-hidden="true"><div className="h-full rounded-full transition-all" style={{width:`${18+railProg*82}%`,background:'var(--primary)'}}/></div><button onClick={()=>railBy(1)} aria-label={`${titleText||'Products'} aage`} className="w-7 h-7 rounded-full bg-white font-bold shadow" style={{color:'var(--primary-dark)'}}>›</button></div>}
    </div>
  );
}

function DesktopSidebar({allCats,activeCatId,catEmoji,onPick,counts}){
  return(
    // Asal nav landmark + h2: pehle sidebar plain div tha aur 'Categories'
    // title bhi plain div — screen-reader customer landmark/heading
    // navigation se category list tak seedha ja hi nahi sakta tha
    // (account/auth page wali hi kami). mt-0 isliye ki Tailwind
    // preflight band hai aur browser ka default h2 upar-margin layout
    // badal deta — classes wahi, dikhna bilkul waisa hi.
    <nav aria-label="Categories" className="sticky rounded-2xl p-3 mr-4 my-4 flex-shrink-0 overscroll-contain"
      style={{width:200,background:'var(--card-bg)',top:'var(--header-h)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)',maxHeight:'calc(100dvh - var(--header-h) - 20px)',overflowY:'auto'}}>
      <h2 className="text-[11px] font-bold font-poppins uppercase tracking-wide pb-2 mb-1.5 mt-0" style={{color:'var(--gray)',borderBottom:'1.5px solid color-mix(in srgb,var(--dark) 38%,var(--border))'}}>Categories</h2>
      {allCats.map(c=>{
        const active=activeCatId===c.id;
        return(
          // Asal <button>: pehle div role="button" tha — keyboard par
          // Space dabane se page scroll hone ka risk handler se rukta
          // tha lekin button wali pehchan (form/voice-control/SR
          // button-list) nahi milti thi. Global CSS button outline
          // band karti hai, isliye focus-visible ring yahi diya hai
          // (category rail wala hi pattern). Dikhna waisa hi — w-full
          // + text-left div wali chaudaai/alignment ke liye.
          // aria-current, aria-pressed nahi: category single-select filter
          // hai, toggle nahi — chuni category dobara dabane se band nahi
          // hoti. Naam mein count badge bhi: aria-label content ko
          // override karta hai, isliye badge ki ginti screen reader ko
          // kabhi sunai hi nahi deti thi.
          <button key={c.id} type="button" aria-label={`${c.name}${c.admin_only===true?' (sirf admin ke liye)':''}${counts&&typeof counts[c.id]==='number'?`, ${counts[c.id]} products`:''}`} aria-current={active?'true':undefined} onClick={()=>onPick(c.id)}
            className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-xl cursor-pointer text-[13px] font-semibold font-poppins active:scale-[0.97] hover:bg-black/[0.03] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
            style={{color:active?'var(--primary)':'var(--dark)',background:active?'var(--primary-light)':'transparent'}}>
            <SafeImg src={c.display_image||c.image_url} alt="" width={28} height={28} thumbWidth={96} loading="lazy" decoding="async" className="w-7 h-7 rounded-lg object-cover flex-shrink-0"
              fallback={<div className="w-7 h-7 rounded-lg flex items-center justify-center text-base flex-shrink-0" style={{background:'var(--primary-light)'}} aria-hidden="true">{catEmoji(c)}</div>}/>
            <span className="truncate flex-1">{c.admin_only===true&&<span aria-hidden="true">🔒 </span>}{c.name}</span>
            {counts&&typeof counts[c.id]==='number'&&(
              <span className="text-[10px] font-bold font-poppins rounded-full px-1.5 py-0.5 flex-shrink-0" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>{counts[c.id]}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

// '08:00' jaise 24h time ko '8:00 AM' mein badlo (footer timings). Module level
// par hai kyunki Footer App ke bahar define hai — App ke andar hota to Footer
// ko dikhta hi nahi (wahi blank-page bug tha).
// Admin settings se aaya time sahi 24h format/range mein na ho (jaise '8 AM'
// ya '99:99') to use jaisa hai waisa mat dikhao — null do, taaki caller bina
// time wala text dikhaye. Pehle fmtT raw value aur shortH null deta tha,
// isliye footer/info page par 'subah null se raat null' ban sakta tha.
const parseT=t=>{ const m=String(t||'').match(/^(\d{1,2}):(\d{2})/); if(!m) return null; const h=+m[1],min=+m[2]; return (h<=23&&min<=59)?{h,min}:null; };
const fmtT=t=>{ const p=parseT(t); if(!p) return null; const ap=p.h>=12?'PM':'AM'; return (p.h%12||12)+':'+String(p.min).padStart(2,'0')+' '+ap; };
// '08:00' -> '8', '05:30' -> '5:30', '00:00' -> '12' — Hindi 'subah 5:30 se
// raat 12' jaise text ke liye. Minutes girane se 5:30 wala time 'subah 5'
// dikhta tha (galat). Settings na mile to koi hardcoded time nahi dikhana —
// hoursRange null deta hai aur text bina time ke banta hai.
const shortH=t=>{ const p=parseT(t); if(!p) return null; const h=p.h%12||12; return p.min===0?String(h):h+':'+String(p.min).padStart(2,'0'); };
const hoursRange=s=>{ const a=shortH(s?.open_time),b=shortH(s?.close_time); return (a&&b)?`subah ${a} se raat ${b}`:null; };
// Delivery charge display Admin settings (delivery_radius/delivery_charge) se —
// wahi tier rule jo delivery-radius.js checkout par lagata hai: 0–5 km FREE,
// uske baad radius tak delivery_charge. Settings na mile to koi number nahi.
const deliveryChargeText=s=>{
  const radius=Number(s?.delivery_radius),charge=Number(s?.delivery_charge);
  if(!(radius>0)||Number.isNaN(charge)) return 'Distance ke hisaab se';
  if(radius<=5) return `0–${radius} km FREE`;
  return `0–5 km FREE, 5–${radius} km ${charge>0?`₹${charge}`:'FREE'}`;
};
// Footer/info pages par phone/email sirf text the — mobile par tap karke
// call/mail nahi hota tha, number haath se type karna padta tha (support
// page par tel link pehle se hai). Contact Admin settings se aata hai;
// sahi 10-digit number na ho to link nahi banta, text jaisa hai waisa.
function PhoneLink({contact,children}){
  let d=String(contact||'').replace(/\D/g,'');
  if(d.length===12&&d.startsWith('91'))d=d.slice(2);
  else if(d.length===11&&d.startsWith('0'))d=d.slice(1);
  if(d.length!==10)return <>{children}</>;
  return <a href={`tel:+91${d}`} style={{color:'inherit',textDecoration:'underline',textUnderlineOffset:2}}>{children}</a>;
}
function EmailLink({children}){
  return <a href="mailto:support@rkgrocerymart.com" style={{color:'inherit',textDecoration:'underline',textUnderlineOffset:2}}>{children}</a>;
}
function Footer({shopSettings,onNav}){
  const s=shopSettings;
  const socials=[
    s.social_facebook&&{href:s.social_facebook,icon:'📘',label:'Facebook'},
    s.social_instagram&&{href:s.social_instagram,icon:'📸',label:'Instagram'},
    s.social_whatsapp&&{href:s.social_whatsapp,icon:'💬',label:'WhatsApp'},
    s.social_youtube&&{href:s.social_youtube,icon:'▶️',label:'YouTube'},
  ].filter(Boolean);
  const legal=[{k:'about',l:'About Us'},{k:'privacy',l:'Privacy Policy'},{k:'terms',l:'Terms'},{k:'shipping',l:'Shipping'},{k:'support',l:'Help & Support'}];
  return(
    // footer element: pehle div tha, screen reader ko page ka footer
    // landmark/semantics nahi milta tha. Class/style wahi, dikhne mein same.
    <footer className="text-center font-poppins px-5 py-6 md:px-6 md:py-8 rounded-none md:rounded-2xl mb-0 md:mb-4"
      style={{background:`linear-gradient(135deg, var(--primary), var(--primary-dark))`,color:'rgba(255,255,255,0.85)',fontSize:'0.78rem',lineHeight:2}}>
      <div className="flex items-center justify-center gap-2.5" style={{marginBottom:8}}>
        <SafeImg src={s.logo_url||'/icons/rk-logo.svg'} fallbackSrc="/icons/rk-logo.svg" alt="" width={38} height={38} thumbWidth={128} style={{width:38,height:38,borderRadius:12}}/>
        <div className="text-left">
          <div className="text-white font-extrabold font-poppins" style={{fontSize:'1.15rem',lineHeight:1.1}}>{s.shop_name||'RK Grocery Mart'}</div>
          <div className="text-white/75 font-poppins font-bold" style={{fontSize:'0.7rem'}}>{s.footer_text||'Delivery in 5 minutes'}</div>
        </div>
      </div>
      <div className="flex items-center justify-center gap-4 flex-wrap" style={{margin:'8px 0'}}>
        <span className="flex items-center gap-1"><span aria-hidden="true">⚡</span><span className="text-xs">Fast delivery</span></span>
        <span className="flex items-center gap-1"><span aria-hidden="true">🌿</span><span className="text-xs">Aapke mohalle ki dukaan</span></span>
      </div>
      {s.contact&&<div><span aria-hidden="true">📞</span> Call/WhatsApp: <PhoneLink contact={s.contact}>{s.contact}</PhoneLink></div>}
      {(fmtT(s.open_time)&&fmtT(s.close_time))&&<div><span aria-hidden="true">⏰</span> {fmtT(s.open_time)} – {fmtT(s.close_time)}</div>}
      {socials.length>0&&(
        <div className="flex items-center justify-center gap-3" style={{margin:'6px 0'}}>
          {socials.map(x=>(
            <a key={x.label} href={x.href} target="_blank" rel="noopener noreferrer" aria-label={`${x.label} (nayi tab mein khulega)`}
              style={{color:'#fff',background:'rgba(255,255,255,0.14)',width:34,height:34,borderRadius:'50%',display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:'0.95rem'}}><span aria-hidden="true">{x.icon}</span></a>
          ))}
        </div>
      )}
      {/* nav landmark: legal links plain div mein the — screen-reader
          customer landmark navigation se seedha in links tak ja hi
          nahi sakta tha, category sidebar/account nav wali hi kami.
          Class/style wahi, dikhna bilkul waisa hi. */}
      <nav aria-label="Footer" className="flex items-center justify-center gap-3 flex-wrap" style={{margin:'6px 0'}}>
        {legal.map(x=>x.k==='support'
          ?<a key={x.k} href="support.html" style={{color:'#fff',textDecoration:'underline'}}>{x.l}</a>
          :<button key={x.k} onClick={()=>onNav(x.k)} style={{color:'#fff',textDecoration:'underline',background:'none'}}>{x.l}</button>)}
      </nav>
      <a href="support.html"
        style={{display:'inline-flex',alignItems:'center',gap:7,color:'#fff',background:'rgba(255,255,255,0.16)',padding:'9px 20px',borderRadius:50,fontWeight:700,fontSize:'.78rem',textDecoration:'none',marginTop:10,transition:'transform .15s'}}>
        <MessageCircle aria-hidden="true" size={15}/> Help &amp; Support — RK Mart Assistant
      </a>
      <div style={{marginTop:8,opacity:0.7}}>© {new Date().getFullYear()} {s.shop_name||'RK Grocery Mart'} — {s.footer_text||'Delivery in 5 minutes'}</div>
    </footer>
  );
}

function HomeContent({homepageSections,banners,bannersLoading,bannerIdx,setBannerIdx,bannerWrapRef,bannerHeroRef,handleBannerClick,homeSections,homeLoading,cart,addToCart,updQty,onDetail,cats,catsLoading,catEmoji,sectionProds,sectionProdsReady,sectionProdsError,onRetrySectionProds,featLoading,featuredProds,dbReviews,dbReviewStats,reviewsLoading,shopSettings,showToast,setPage,onSeeAllShop,onPickCategory,wishlistIds,onWishlist,adStrips,onAdClick}){
  return(
    <div className="max-w-site mx-auto px-2 md:px-8 pt-4 pb-6 md:pb-8">
      {/* Admin Homepage Builder: sections configured order mein + sirf enabled walay */}
      {(() => {
        // Hook ab saare rows (enabled + disabled) deta hai — yahan rendering ke
        // liye sirf enabled sections filter karo. ownCatIds ko saare rows se
        // banao taaki hidden category ko aggregate fallback mein dobara na dikhaye.
        const ordered=(homepageSections.length?homepageSections:DEFAULT_HOMEPAGE_SECTIONS).filter(s=>typeof s==='string'||s?.enabled!==false);
        // Category Sections: har category ka apna Section Order row hota hai
        // (admin drag karke kahin bhi rakh sakta hai — ad strips categories ke
        // beech bhi). ownCatIds = jinke apne row hain (hidden wale bhi).
        // Aggregate entry sirf un categories ko dikhati hai jinka apna row NAHI
        // bana (nayi category banne par turant dikhti hai, jab tak admin "Sync
        // Categories" na dabaye).
        const ownCatIds=new Set((homepageSections||[]).filter(s=>typeof s==='object'&&s?.key==='category_sections'&&s?.category_id).map(s=>s.category_id));
        const catRail=(c)=>{
          const items=sectionProds[c.id];
          // Heading ka 🔒 sajawat hai, asal matlab 'sirf admin ke liye' hai —
          // raw emoji string mein screen reader sirf 'locked' bolta tha aur
          // matlab gayab tha (category rail/sidebar par ye pehle se sahi
          // hai, sirf ye do home heading bache the). Dikhna bilkul waisa hi.
          const catTitle=c.admin_only===true
            ?<><span aria-hidden="true">🔒 </span><span className="sr-only">(sirf admin ke liye) </span>{c.name}</>
            :c.name;
          if(sectionProdsReady&&(!items||items.length===0)){
            return(
              <div key={c.id}>
                <h2 className="mb-3"><TitlePill>{catTitle}</TitlePill></h2>
                <div className="rounded-2xl p-5 text-center" style={{background:'var(--card-bg)'}}>
                  {sectionProdsError
                    ?<>
                      <p className="text-xs font-poppins" style={{color:'var(--gray)'}}>Products load nahi hue — internet check karke dobara try karein</p>
                      <button onClick={onRetrySectionProds} className="text-xs font-bold font-poppins mt-3 px-4 py-2 rounded-xl text-white" style={{background:'var(--primary-dark)'}}>Dobara try karein</button>
                    </>
                    :<p className="text-xs font-poppins" style={{color:'var(--gray)'}}>Is category ke products jald aa rahe hain <span aria-hidden="true">🛒</span></p>}
                </div>
              </div>
            );
          }
          return(
            <ProductRail key={c.id} title={catTitle} titleText={`${c.name}${c.admin_only===true?' (sirf admin ke liye)':''}`} loading={!sectionProdsReady} products={items}
              onSeeAll={()=>onPickCategory(c.id)} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail}
              titlePill wishlistIds={wishlistIds} onWishlist={onWishlist}/>
          );
        };
        const sectionsMap = {
          hero: <HeroBanner banners={banners} bannersLoading={bannersLoading} bannerIdx={bannerIdx} setBannerIdx={setBannerIdx} wrapRef={bannerWrapRef} heroRef={bannerHeroRef} handleBannerClick={handleBannerClick}/>,
          flash_sale: <FlashSale prods={homeSections.flash} loading={homeLoading} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>,
          today_deals: <ProductRail variant="deals" subtitle="Aaj ki sabse tagadi bachat — daam kam, stock seemit!" title={<><span aria-hidden="true">🔥</span> Today's Deals</>} titleText="Today's Deals" loading={homeLoading} products={homeSections.deals} onSeeAll={onSeeAllShop} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>,
          categories: <CategoryRail heading="Shop by Category" cats={cats} catsLoading={catsLoading} catEmoji={catEmoji} onClick={onPickCategory} onSeeAll={onSeeAllShop} tileClass="w-20 md:w-24"/>,
          featured: <ProductRail variant="featured" subtitle="Dukaan ke chune hue khaas product, aapke liye" title={<><span aria-hidden="true">⭐</span> Featured Products</>} titleText="Featured Products" loading={featLoading} products={featuredProds} onSeeAll={onSeeAllShop} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>,
          best_sellers: <ProductRail title={<><span aria-hidden="true">🏆</span> Best Sellers</>} titleText="Best Sellers" loading={homeLoading} products={homeSections.bestSellers} onSeeAll={onSeeAllShop} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>,
          new_arrivals: <ProductRail title={<><span aria-hidden="true">✨</span> New Arrivals</>} titleText="New Arrivals" loading={homeLoading} products={homeSections.newArrivals} onSeeAll={onSeeAllShop} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>,
          // Aggregate fallback: sirf wo categories jinka apna Section Order row
          // NAHI hai (nayi categories — admin sync na karne tak yahan dikhti hain).
          category_sections: cats.filter(c=>!ownCatIds.has(c.id)).map(catRail),

          why_choose_us: <WhyChooseUs productCount={sectionProdsReady?Object.values(sectionProds).reduce((s,l)=>s+(l||[]).length,0):0} catCount={cats.length} s={shopSettings}/>,
          reviews: <CustomerReviews reviews={dbReviews} reviewStats={dbReviewStats} loading={reviewsLoading}/>,
          download_app: <DownloadApp onInstall={()=>openAppDownload(showToast)}/>,
          newsletter: <Newsletter showToast={showToast}/>,
          how_it_works: (
            <div className="rounded-2xl p-5 md:p-6" style={{background:'var(--card-bg)'}}>
              <div className="font-extrabold font-poppins text-sm md:text-base" style={{color:'var(--dark)'}}>How It Works</div>
              <div className="grid grid-cols-3 gap-3 md:gap-6 mt-4">
                {[{i:'📱',t:'Open the app',s:'Search what you need'},{i:'🛒',t:'Place an order',s:'Add items to cart & checkout'},{i:'🚴',t:'Get fast delivery',s:'Delivered in 20-55 minutes'}].map((h,i)=>(
                  <div key={i} className="text-center">
                    <div className="text-2xl md:text-3xl mb-1.5" aria-hidden="true">{h.i}</div>
                    <div className="font-bold font-poppins text-xs md:text-sm" style={{color:'var(--dark)'}}>{h.t}</div>
                    <div className="text-[10px] md:text-xs font-poppins mt-0.5" style={{color:'var(--gray)'}}>{h.s}</div>
                  </div>
                ))}
              </div>
            </div>
          ),
        };
        let firstSection=true;
        const out=[];
        // Ad strips ab Section Order ke andar hi hain (homepage_sections me
        // section_key='ad_strip' + ad_strip_id) — isliye yahan position-based
        // interleave nahi, seedha order ke hisaab se render hota hai. Admin
        // Section Order list me drag karke upar-niche kar sakta hai.
        ordered.forEach((sec)=>{
          const key=typeof sec==='string'?sec:sec?.key;
          const stripId=typeof sec==='object'?(sec?.ad_strip_id||null):null;
          const catId=typeof sec==='object'?(sec?.category_id||null):null;
          if(key==='ad_strip'){
            const strip=(adStrips||[]).find(s=>s.id===stripId);
            if(strip){
              const cls=firstSection?'':'mt-6 md:mt-8';
              firstSection=false;
              out.push(<div key={`ad-${strip.id}`} className={cls}><AdStripSection strip={strip} onAdClick={onAdClick} cats={cats}/></div>);
            }
            return;
          }
          // Per-category section: sirf us category ka rail (Section Order me
          // har category ka apna row hota hai — ad strips categories ke beech bhi)
          if(key==='category_sections'&&catId){
            const c=cats.find(x=>x.id===catId);
            if(c){
              const cls=firstSection?'':'mt-6 md:mt-8';
              firstSection=false;
              out.push(<div key={`cat-${c.id}`} className={cls}>{catRail(c)}</div>);
            }
            return;
          }
          const el=sectionsMap[key];
          if(!el)return;
          const items=Array.isArray(el)?el:[el];
          items.forEach((item,idx)=>{
            const cls=firstSection?'':'mt-6 md:mt-8 empty:hidden';
            firstSection=false;
            out.push(<div key={`${key}-${idx}`} className={cls}>{item}</div>);
          });
        });
        return out;
      })()}

      <div className="mt-6 md:mt-8"><Footer shopSettings={shopSettings} onNav={setPage}/></div>
    </div>
  );
}

function DesktopShop({allCats,activeCatId,catEmoji,catCounts,visibleShopProds,shopIsLoading,shopError,onRetryShop,isSearchActive,searchTotal,searchCardTotal,searchHasMore,searchLimit,onSearchMore,shopTotal,inStockOnly,setInStockOnly,search,sortBy,setSortBy,cart,addToCart,updQty,onDetail,totalPages,shopPage,setShopPage,onSidebarPick,onShowAll,wishlistIds,onWishlist}){
  const prods=visibleShopProds;
  const isLoading=shopIsLoading;
  const activeCatName=allCats.find(c=>c.id===activeCatId)?.name||'All Products';
  const countLabel=isLoading?'Loading…':(shopError&&prods.length===0?'Products load nahi hue':(inStockOnly?`${isSearchActive?searchTotal:shopTotal} in stock`:`${isSearchActive?searchTotal:shopTotal} Products`));
  return(
    <div className="flex items-start max-w-site mx-auto px-4 md:px-7">
      <DesktopSidebar allCats={allCats} activeCatId={activeCatId} catEmoji={catEmoji} counts={catCounts} onPick={onSidebarPick}/>
      <div className="flex-1 min-w-0 py-4">
        <div className="rounded-2xl p-4 md:p-5" style={{background:'var(--card-bg)'}}>
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <div className="min-w-0">
              <div className="font-extrabold font-poppins text-sm" style={{color:'var(--dark)'}} role="status" aria-live="polite">{countLabel}</div>
              <div className="text-xs font-poppins truncate" style={{color:'var(--gray)'}}>{activeCatName}{search?` • "${search}"`:''}</div>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <select value={sortBy} onChange={e=>setSortBy(e.target.value)} aria-label="Sort products"
                className="text-xs font-poppins font-semibold rounded-xl px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                style={{border:'1.5px solid var(--border)',background:'var(--page-bg)',color:'var(--dark)'}}>
                {SORT_OPTIONS.map(o=><option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
              <label className="flex items-center gap-1.5 text-xs font-semibold font-poppins cursor-pointer select-none" style={{color:'var(--dark)'}}>
                <input type="checkbox" checked={inStockOnly} onChange={e=>setInStockOnly(e.target.checked)} style={{accentColor:'var(--primary)',width:15,height:15}}/>
                In stock only
              </label>
            </div>
          </div>
          {isLoading
            ?<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4" aria-busy="true" aria-label="Products load ho rahe hain"><span className="sr-only" role="status" aria-live="polite">Products load ho rahe hain…</span>{[...Array(8)].map((_,i)=><SkelCard key={i}/>)}</div>
            :prods.length===0
              ?shopError
                ?<div className="text-center py-16">
                  <div style={{fontSize:'3rem'}} aria-hidden="true">📡</div>
                  <p className="mt-2.5 font-semibold font-poppins text-sm" style={{color:'var(--gray)'}}>Products load nahi hue — internet check karke dobara try karein</p>
                  <button onClick={onRetryShop} className="text-xs font-bold font-poppins mt-3 px-4 py-2 rounded-xl text-white" style={{background:'var(--primary-dark)'}}>Dobara try karein</button>
                </div>
                :<div className="text-center py-16">
                  <div style={{fontSize:'3rem'}} aria-hidden="true">🔍</div>
                  <p className="mt-2.5 font-semibold font-poppins text-sm" style={{color:'var(--gray)'}}>"{search||activeCatName}" mein koi product nahi mila</p>
                  {/* Khaali search/category par aage ka raasta yahi mile —
                      pehle sirf message tha, customer ko khud header ka ✕
                      ya sidebar ki All category dhoondhni padti thi. */}
                  {(search||activeCatId!=='all')&&<div><button onClick={onShowAll} className="text-xs font-bold font-poppins mt-3 px-4 py-2 rounded-xl text-white" style={{background:'var(--primary-dark)'}}>Saare products dekhein</button></div>}
                  {inStockOnly&&<div><button onClick={()=>setInStockOnly(false)} className="text-xs font-bold font-poppins mt-2" style={{color:'var(--primary)'}}>"In stock only" filter hataayein</button></div>}
                </div>
              :<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">{prods.map(p=><PCard key={p._cardKey||p.id} p={p} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>)}</div>
          }
          {/* Aakhiri "Aur results" click par button DOM se hat jaata tha —
              keyboard focus body par gir jaata tha aur customer ko phir
              shuru se Tab karna padta tha; pagination/gallery wala hi
              pattern: ek baar load-more chala ho (limit 40 se aage) to
              button rehta hai, saare results aa jaane par aria-disabled
              + faded "Saare results dikh rahe hain". */}
          {isSearchActive&&(searchHasMore||searchLimit>40)&&(
            <div className="flex justify-center mt-6">
              <button onClick={()=>{if(searchHasMore)onSearchMore();}} aria-disabled={!searchHasMore} className={`text-xs font-bold font-poppins px-4 py-2.5 rounded-xl ${searchHasMore?'':'opacity-40'}`} style={{border:'1.5px solid var(--primary-dark)',color:'var(--primary-dark)',background:'transparent',minHeight:40}}>{searchHasMore?<><span aria-hidden="true">⬇️</span> Aur results dikhayein ({prods.length} of {searchCardTotal})</>:<><span aria-hidden="true">✅</span> Saare results dikh rahe hain ({prods.length} of {searchCardTotal})</>}</button>
            </div>
          )}
          {/* Ek-akshar search par list useProducts se aati hai (search hook
              2+ akshar par chalta hai) — pagination wahan bhi dikhe, warna
              pehle 24 ke aage ke products tak pahuncha hi nahi ja sakta tha. */}
          {/* Pichhla/Agla kinare par DOM se gayab ho jaata tha — layout
              shift hota tha aur keyboard se aakhri page par pahunchte hi
              button hatne se focus body par gir jaata tha. Gallery/AdStrip
              wala pattern: button hamesha, kinare par aria-disabled+faded. */}
          {/* Pagination asal nav landmark (desktop+mobile dono): plain
              div mein tha — screen-reader customer landmark navigation
              se seedha page buttons tak ja hi nahi sakta tha, footer/
              category nav wali hi kami. Ellipsis sirf dikhawa hai, isliye
              aria-hidden. Class wahi, dikhna bilkul waisa hi. */}
          {!isSearchActive&&totalPages>1&&(
            <nav aria-label="Products pages" className="flex justify-center items-center flex-wrap gap-2 mt-6">
              <button onClick={()=>{if(shopPage>1)setShopPage(p=>p-1);}} aria-label="Pichhla page" aria-disabled={shopPage<=1} className={`relative w-8 h-8 rounded-lg font-bold font-poppins text-sm flex items-center justify-center after:absolute after:content-[''] after:-inset-1 ${shopPage<=1?'opacity-40':''}`} style={{border:'1.5px solid var(--border)',background:'transparent',color:'var(--dark)'}}>←</button>
              {pageWindow(totalPages,shopPage).map((p,i)=>p==='…' ? (
                  <span aria-hidden="true" key={'e'+i} className="w-8 h-8 flex items-center justify-center text-[13px] font-bold" style={{color:'var(--gray)'}}>…</span>
                ) : (
                  <button key={p} onClick={()=>setShopPage(p)} aria-label={`Page ${p}`} aria-current={shopPage===p?'page':undefined}
                    className="relative w-8 h-8 rounded-lg text-[13px] font-bold font-poppins flex items-center justify-center after:absolute after:content-[''] after:-inset-1"
                    style={{border:`1.5px solid ${shopPage===p?'var(--primary)':'var(--border)'}`,background:shopPage===p?'var(--primary-dark)':'transparent',color:shopPage===p?'#fff':'var(--gray)'}}>
                    {p}
                  </button>
                ))}
              <button onClick={()=>{if(shopPage<totalPages)setShopPage(p=>p+1);}} aria-label="Agla page" aria-disabled={shopPage>=totalPages} className={`relative w-8 h-8 rounded-lg font-bold font-poppins text-sm text-white flex items-center justify-center after:absolute after:content-[''] after:-inset-1 ${shopPage>=totalPages?'opacity-40':''}`} style={{border:'1.5px solid var(--primary-dark)',background:'var(--primary-dark)'}}>→</button>
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Module 12: Premium homepage sections ────────────────────
// All standalone (stable component types, like CategoryRail) so their
// internal timers/state never remount when App re-renders.

// Countdown dukaan ke din (Asia/Kolkata) ki aadhi raat tak — pehle device
// ke timezone ki aadhi raat tak ginta tha, isliye device UTC ya kisi aur
// timezone par ho (ya ghadi galat set ho) to "Aaj raat 12 baje tak" ke
// neeche galat bacha samay dikhta tha, jabki coupon expiry jaisi baaki
// taareekh-jaanch pehle se IST par hai. IST mein DST nahi hota, isliye
// UTC+5:30 ka seedha hisaab sahi hai; IST device par samay bilkul waisa hi.
const msToIstMidnight=()=>{const DAY=864e5,ist=Date.now()+198e5;return DAY-(ist%DAY);};
function useCountdownToMidnight(){
  const [left,setLeft]=useState(msToIstMidnight);
  useEffect(()=>{
    // Tab chhupa ho to har-second tick bekaar hai (koi dekh hi nahi raha);
    // wapas aate hi turant sahi samay, isliye dikhne mein koi farq nahi.
    const tick=()=>{if(!document.hidden)setLeft(msToIstMidnight());};
    const t=setInterval(tick,1000);
    document.addEventListener('visibilitychange',tick);
    return()=>{clearInterval(t);document.removeEventListener('visibilitychange',tick);};
  },[]);
  return left;
}

// Countdown apne alag component mein: pehle iski har-second wali state
// FlashSale mein thi, isliye har second poori product rail (saare PCard,
// bina memo ke) dobara render hoti thi — kamzor phone par home scroll
// ke beech ye bojh padta tha. Ab sirf ye teen chip render hote hain.
function FlashCountdown(){
  const left=useCountdownToMidnight();
  const pad=n=>String(n).padStart(2,'0');
  const h=Math.floor(left/3.6e6),m=Math.floor(left%3.6e6/6e4),s=Math.floor(left%6e4/1e3);
  const chips=[{v:h,l:'Hours'},{v:m,l:'Min'},{v:s,l:'Sec'}];
  // aria-label children ko override karta hai, isliye bacha samay label
  // mein hi hai (second nahi — SR chatter na ho; role=timer ka
  // aria-live default off hai, har second announce nahi hoga)
  return(
      <div className="flex items-center gap-1.5" role="timer" aria-label={`Flash sale khatm hone mein ${h} ghante ${m} minute baaki`}>
        <span className="text-white/90 text-[10px] md:text-xs font-bold font-poppins mr-1">Aaj raat 12 baje tak</span>
        {chips.map(t=>(
          <div key={t.l} className="flex flex-col items-center bg-white/15 backdrop-blur rounded-xl px-2 py-1 md:px-3 md:py-1.5 min-w-[50px]">
            <span className="text-white font-black font-poppins text-sm md:text-lg tabular-nums">{pad(t.v)}</span>
            <span className="text-white/90 text-[8px] md:text-[9px] font-poppins uppercase tracking-wide">{t.l}</span>
          </div>
        ))}
      </div>
  );
}

// ⚡ Flash Sale — real discounted products from useHomeSections, countdown to midnight
function FlashSale({prods,loading,cart,addToCart,updQty,onDetail,wishlistIds,onWishlist}){
  if(!loading&&prods.length===0)return null;
  return(
    <div className="rounded-3xl p-4 md:p-6"
      style={{background:'linear-gradient(120deg,#7F1D1D,#D32F2F 55%,#B71C1C)',boxShadow:'0 10px 30px rgba(183,28,28,0.35)'}}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-xl md:text-2xl animate-pulse" aria-hidden="true">⚡</span>
          <h2 className="text-white font-extrabold font-poppins text-base md:text-xl">Flash Sale</h2>
          <span className="hidden sm:inline-block text-white/90 text-xs font-poppins">Roz naye deals!</span>
          {!loading&&prods.length>0&&<span className="text-[11px] md:text-xs font-black font-poppins px-2.5 py-1 rounded-full" style={{background:'#FFD54F',color:'#7F1D1D'}}>{Math.max(...prods.map(x=>Number(x.discount)||0))}% tak OFF</span>}
        </div>
        <FlashCountdown/>
      </div>
      <div className="flex gap-3 md:gap-4 overflow-x-auto pb-1 mt-4 snap-x scrollbar-hide" aria-busy={loading||undefined}>
        {loading&&<span className="sr-only" role="status" aria-live="polite">Flash Sale products load ho rahe hain…</span>}
        {loading
          ?[...Array(4)].map((_,i)=><div key={i} className="flex-shrink-0 w-36 md:w-44 snap-start"><SkelCard/></div>)
          :expandPackCards(prods).map(p=>(
            <div key={p._cardKey||p.id} className="flex-shrink-0 w-36 md:w-44 snap-start">
              <PCard p={p} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={onDetail} wishlistIds={wishlistIds} onWishlist={onWishlist}/>
            </div>
          ))
        }
      </div>
    </div>
  );
}

// 💚 Why Choose Us — static premium feature grid (product/category count real data se)
function WhyChooseUs({productCount=0,catCount=0,s}){
  const feats=[
    {icon:Zap,title:'Lightning Delivery',desc:'20-55 minute mein order aapke ghar tak'},
    {icon:Leaf,title:'Fresh & Natural',desc:'Roz subah mandi se fresh fruits-sabziyan'},
    {icon:BadgePercent,title:'Best Prices',desc:'Market se saste — daily deals & coupons'},
    {icon:ShieldCheck,title:'100% Safe Payments',desc:'Online payment (Razorpay) + COD — secure checkout'},
    {icon:Package,title:'Wide Selection',desc:productCount>0?`${productCount}+ products, ${catCount>0?catCount+' categories':''} — sab kuch ek jagah`:'Sab kuch ek jagah — grocery, dairy, snacks'},
    {icon:Headphones,title:'Help & Support',desc:hoursRange(s)?`${hoursRange(s).replace(/^s/,'S')} — call, WhatsApp ya RK Mart Assistant chat`:'Call, WhatsApp ya RK Mart Assistant chat se madad milegi'},
  ];
  return(
    <div>
      <h2 className="text-base md:text-xl font-bold font-poppins" style={{color:'var(--dark)'}}>Why Choose <span style={{color:'var(--primary)'}}>RK Grocery Mart?</span></h2>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4 mt-4">
        {feats.map(f=>{
          const Icon=f.icon;
          return(
            <div key={f.title} className="rounded-2xl p-4 md:p-5 transition-transform hover:-translate-y-1"
              style={{background:'var(--card-bg)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)'}}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{background:'var(--primary-light)'}}>
                <Icon aria-hidden="true" size={20} style={{color:'var(--primary)'}}/>
              </div>
              <div className="mt-2.5 font-bold font-poppins text-xs md:text-sm" style={{color:'var(--dark)'}}>{f.title}</div>
              <div className="mt-0.5 text-[10px] md:text-xs font-poppins leading-snug" style={{color:'var(--gray)'}}>{f.desc}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ⭐ Customer Reviews — admin-approved reviews (reviews table) only.
// Loading mein jhootha "koi review nahi" mat dikhao (useReviews ka
// loading pehle phenk diya jaata tha) aur admin_reply home card par bhi
// dikhao — data aata tha, map bhi hota tha, render hi nahi hota tha
// (product detail par pehle se dikhta hai, wahi pattern).
// #4 fix: fake fallback reviews hata diye — koi approved review nahi hai to
// khaali state dikhta hai (nakli review dikhana galat hai).
function CustomerReviews({reviews=[],reviewStats=null,loading=false}){
  // Heading ka average/count kul approved reviews par bane (reviewStats),
  // sirf dikh rahe naye 12 par nahi; stats na mile to purana list hisaab.
  const realAvg = reviewStats?.avg ?? (reviews.length
    ? (reviews.reduce((s,r)=>s+(Number(r.rating)||0),0)/reviews.length).toFixed(1)
    : null);
  const totalLabel = reviewStats ? `${reviewStats.total}${reviewStats.capped?'+':''}` : `${reviews.length}`;
  // Admin ke Reviews page par APPROVED reviews hi yahan aate hain.
  const list=reviews.map(r=>({name:r.customer_name||'Customer',place:'Admin-approved ✓',stars:Math.max(1,Math.min(5,r.rating||5)),text:r.comment||'',reply:r.admin_reply}));
  if(!reviews.length){
    return(
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base md:text-xl font-bold font-poppins" style={{color:'var(--dark)'}}>Kya Kehte Hain <span style={{color:'var(--primary)'}}>Hamare Customers?</span></h2>
        </div>
        <div className="rounded-2xl p-5 text-center text-sm font-poppins" style={{background:'var(--card-bg)',color:'var(--muted)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)'}} role={loading?'status':undefined} aria-live={loading?'polite':undefined}>
          {loading
            ?<>Reviews load ho rahe hain…</>
            :<><span aria-hidden="true">⭐</span> Abhi tak koi review nahi hai — pehla order karein aur apna experience share karein!</>}
        </div>
      </div>
    );
  }
  const band=variant==='deals'?{background:'linear-gradient(120deg,#FFF3E0,#FFE0B2)',border:'1.5px solid #FFCC80'}:variant==='featured'?{background:'linear-gradient(120deg,#FFF8E1,#FFECB3)',border:'1.5px solid #FFE082'}:null;
  const maxOff=cards.reduce((m,c)=>Math.max(m,Number(c.discount)||0),0);
  return(
    <div className={band?'rounded-3xl p-3 md:p-5':''} style={band||undefined}>
      <div className="flex items-center justify-between mb-3 gap-2">
        <h2 className="text-base md:text-xl font-bold font-poppins" style={{color:'var(--dark)'}}>Kya Kehte Hain <span style={{color:'var(--primary)'}}>Hamare Customers?</span></h2>
        {realAvg&&(
          <span className="flex items-center gap-1 text-[10px] md:text-xs font-bold font-poppins px-2 md:px-3 py-1 md:py-1.5 rounded-full" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}><span aria-hidden="true">⭐</span> {realAvg}/5<span className="hidden sm:inline"> average ({totalLabel} reviews)</span><span className="sm:hidden"> ({totalLabel})</span></span>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {list.map((r,idx)=>(
          <div key={r.name+idx} className="rounded-2xl p-4 md:p-5" style={{background:'var(--card-bg)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)'}}>
            <div className="text-[#B45309] text-sm tracking-tight" role="img" aria-label={`5 mein se ${r.stars} star rating`}>{"★★★★★".slice(0,r.stars)}{"☆".repeat(5-r.stars)}</div>
            <p className="mt-2.5 text-xs md:text-[13px] font-poppins leading-relaxed" style={{color:'var(--text)'}}>“{r.text}”</p>
            {r.reply&&(
              <div className="rounded-xl px-3 py-2.5 mt-2.5" style={{background:'var(--primary-light)'}}>
                <p className="text-[10px] font-bold font-poppins" style={{color:'var(--primary-dark)'}}><span aria-hidden="true">🛡️</span> Store ka reply:</p>
                <p className="text-xs font-poppins mt-0.5" style={{color:'var(--text)'}}>{r.reply}</p>
              </div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white" style={{background:'linear-gradient(135deg,var(--primary),var(--accent-pink))'}}>{r.name[0]}</div>
              <div>
                <div className="text-xs font-bold font-poppins" style={{color:'var(--dark)'}}>{r.name}</div>
                <div className="text-[10px] font-poppins" style={{color:'var(--gray)'}}>{r.place}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// 📱 Download App — PWA install CTA
function DownloadApp({onInstall}){
  return(
    <div className="rounded-3xl p-5 md:p-8 flex flex-col md:flex-row items-center gap-5 md:gap-8"
      style={{background:'linear-gradient(135deg,#D32F2F,#B71C1C)'}}>
      <div className="flex-1 text-center md:text-left">
        <h2 className="text-white font-extrabold font-poppins text-lg md:text-2xl">App Install Karein <span aria-hidden="true">📱</span></h2>
        <p className="text-white/80 text-xs md:text-sm font-poppins mt-1.5 leading-relaxed">Fast loading aur home screen se ek-tap shopping — bilkul free!</p>
        <ul className="mt-3 space-y-1.5 text-left inline-block">
          {['Lightning-fast loading','Weekly app-exclusive offers','1-tap reorder & notifications'].map(t=>(
            <li key={t} className="flex items-center gap-2 text-white/90 text-xs md:text-[13px] font-poppins"><span className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center text-[9px]" aria-hidden="true">✓</span>{t}</li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2.5 justify-center md:justify-start">
          <button onClick={onInstall} className="flex items-center gap-2 bg-white text-[#B71C1C] font-extrabold font-poppins text-xs md:text-sm px-4 md:px-5 py-2.5 rounded-xl shadow-lg hover:scale-[1.03] active:scale-95 transition-transform">
            <Download aria-hidden="true" size={16}/> Install App
          </button>
          <span className="text-white/70 text-[10px] md:text-xs font-poppins self-center">Free • Home screen par 1-tap install</span>
        </div>
      </div>
      <div className="text-7xl md:text-8xl select-none" aria-hidden="true">🛒</div>
    </div>
  );
}

// 📬 Newsletter — real subscribe (newsletter_subscribers table; pehle sirf toast tha)
function Newsletter({showToast}){
  const [email,setEmail]=useState('');
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false); // double-submit guard — state update render ke baad lagta hai
  const [err,setErr]=useState('');
  const submit=async e=>{
    e.preventDefault();
    if(busyRef.current)return;
    // Email hamesha chhote aksharon mein save karo: unique check bade/
    // chhote akshar alag maan sakta hai, isliye "A@x.com" ke baad
    // "a@x.com" dobara subscribe hokar duplicate row bana sakta tha
    // aur offers do baar jaate the. Ek hi roop se duplicate pakda jaata hai.
    const em=email.trim().toLowerCase();
    // Regex poori string par anchored rakho: pehle /\S+@\S+\.\S+/ bina
    // anchor ke tha, isliye "mera email a@b.com hai" ya "a b@c.com"
    // jaisi entry bhi beech ke hisse par match karke pass ho jaati thi
    // aur poori galat string newsletter_subscribers mein save ho jaati
    // thi — offers kabhi pahunchte hi nahi the, customer ko success
    // toast mil jaata tha. Ab shuru-aakhir bandha hai, dohra @/dohra
    // dot/aakhir mein comma ya dot bhi reject hota hai; sahi email
    // (first.last+tag@gmail.com, a@b.co.in) waisa hi pass hota hai.
    if(!em||!/^[^\s@.]+(\.[^\s@.]+)*@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/.test(em)){setErr(<>Sahi email daalein <span aria-hidden="true">🙏</span></>);document.getElementById('newsletter-email')?.focus();return;}
    // Guard click ke saath hi lagao: sirf busy state par bharosa karne se
    // tez doosra submit (Enter + click) render se pehle purana false dekh
    // kar doosra insert bhej deta tha — ek safal, doosra unique-error par
    // 'pehle se subscribed' toast dekar safalta wala message daba deta tha.
    busyRef.current=true;
    setErr('');
    setBusy(true);
    try{
      const {error}=await supabase.from('newsletter_subscribers').insert({email:em});
      if(error&&error.code==='23505'){showToast('Ye email pehle se subscribed hai ✅');setEmail('');}
      else if(error){showToast('Subscribe nahi hua — dobara try karein 🙏');}
      else{showToast('Subscribe ho gaye! Offers aapke inbox mein 🎉');setEmail('');}
    }catch(_){showToast('Subscribe nahi hua — dobara try karein 🙏');}
    busyRef.current=false;
    setBusy(false);
  };
  return(
    <div className="rounded-3xl p-5 md:p-8 text-center" style={{background:'var(--primary-light)'}}>
      <h2 className="font-extrabold font-poppins text-base md:text-xl" style={{color:'var(--primary-dark)'}}>Weekly Offers &amp; Deals <span aria-hidden="true">📬</span></h2>
      <p className="text-xs md:text-sm font-poppins mt-1" style={{color:'var(--gray)'}}>Register karein — har hafte naye coupons aur flash sale alerts seedha inbox mein.</p>
      <form onSubmit={submit} noValidate className="mt-4 flex flex-col sm:flex-row gap-2.5 max-w-md mx-auto">
        {/* Subscribe chalte samay input band: dheema insert pura hone par
            setEmail('') beech mein likha doosra email mita deta tha, aur
            success toast us naye email par lagta tha jo subscribe hua hi nahi.
            readOnly/aria-disabled (disabled nahi): Enter ya keyboard se
            Subscribe dabate hi input/button disabled hokar focus body par
            gir jaata tha aur kaam pura hone par bhi wapas nahi aata tha —
            keyboard customer ko page ke upar se Tab phir shuru karna padta
            tha. readOnly likhna rokta hai lekin focus bana rehta hai;
            double-submit guard busyRef mein pehle se hai. */}
        <input id="newsletter-email" maxLength={254} type="email" name="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" enterKeyHint="send" value={email} readOnly={busy} aria-busy={busy||undefined} onChange={e=>{setEmail(e.target.value);if(err)setErr('');}} placeholder="aapka@email.com" aria-label="Newsletter email" aria-invalid={err?true:undefined} aria-describedby={err?'newsletter-email-error':undefined}
          className={`flex-1 rounded-xl px-4 py-3 text-sm font-poppins outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${busy?'opacity-60':''}`}
          style={{border:'1.5px solid var(--border)',background:'var(--card-bg)',color:'var(--dark)'}}/>
        <button type="submit" aria-disabled={busy} className={`text-white font-bold font-poppins text-sm rounded-xl px-5 py-3 flex items-center justify-center gap-2 ${busy?'opacity-60 cursor-not-allowed':''}`}
          style={{background:'linear-gradient(135deg,var(--primary),var(--primary-dark))'}}>
          <Send aria-hidden="true" size={15}/> {busy?'Subscribe ho raha hai…':'Subscribe'}
        </button>
      </form>
      {err&&<p id="newsletter-email-error" role="alert" className="text-xs font-bold font-poppins mt-2" style={{color:'var(--red)'}}>{err}</p>}
    </div>
  );
}

// ── InfoPage building blocks ─────────────────────────────────
function IHead({icon:Icon,children}){
  return(
    <h2 className="flex items-center gap-2 font-extrabold font-poppins text-sm md:text-base mt-7 mb-2 first:mt-0" style={{color:'var(--dark)'}}>
      {Icon&&<span aria-hidden="true" className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{background:'var(--primary-light)'}}><Icon size={15} style={{color:'var(--primary)'}}/></span>}
      <span>{children}</span>
    </h2>
  );
}
function IP({children}){
  return <p className="text-[13px] md:text-sm font-poppins leading-relaxed mb-2.5" style={{color:'var(--text)'}}>{children}</p>;
}
function IBullets({items}){
  return(
    <ul className="my-2 space-y-1.5">
      {items.map((it,i)=>(
        <li key={i} className="flex gap-2.5 text-[13px] md:text-sm font-poppins leading-relaxed" style={{color:'var(--text)'}}>
          <span aria-hidden="true" className="mt-1 w-4 h-4 rounded-full flex-shrink-0 flex items-center justify-center text-[9px] font-bold" style={{background:'var(--primary-dark)',color:'#fff'}}>✓</span>
          <span dangerouslySetInnerHTML={{__html:it}}/>
        </li>
      ))}
    </ul>
  );
}
function IFeatures({items}){
  return(
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-4">
      {items.map(x=>(
        <div key={x.t} className="rounded-2xl p-4" style={{background:'var(--page-bg)',border:'1px solid var(--border)'}}>
          <div aria-hidden="true" className="w-9 h-9 rounded-xl flex items-center justify-center text-lg mb-2" style={{background:'var(--primary-light)'}}>{x.e}</div>
          <div className="font-bold font-poppins text-[13px] md:text-sm" style={{color:'var(--dark)'}}>{x.t}</div>
          <div className="font-poppins text-[11px] md:text-xs leading-snug mt-0.5" style={{color:'var(--gray)'}}>{x.d}</div>
        </div>
      ))}
    </div>
  );
}
function IStats({items}){
  return(
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 my-4">
      {items.map(x=>(
        <div key={x.l} className="rounded-2xl p-3.5 text-center" style={{background:'var(--page-bg)',border:'1px solid var(--border)'}}>
          <div className="font-extrabold font-poppins text-lg md:text-xl" style={{color:'var(--primary)'}}>{x.v}</div>
          <div className="text-[10px] md:text-xs font-poppins font-medium mt-0.5" style={{color:'var(--gray)'}}>{x.l}</div>
        </div>
      ))}
    </div>
  );
}
function ITable({head,rows}){
  return(
    <div className="rounded-2xl overflow-hidden my-3" style={{border:'1px solid var(--border)'}}>
      <div className="grid grid-cols-3 text-[11px] md:text-xs font-bold font-poppins" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>
        {head.map(h=><div key={h} className="px-3 py-2.5">{h}</div>)}
      </div>
      {rows.map((r,i)=>(
        <div key={i} className="grid grid-cols-3 text-[11px] md:text-[13px] font-poppins" style={{borderTop:'1px solid var(--border)',background:'var(--card-bg)',color:'var(--text)'}}>
          {r.map((c,j)=><div key={j} className="px-3 py-2.5">{c}</div>)}
        </div>
      ))}
    </div>
  );
}
function ICall({title,children,icon:Icon=HelpCircle}){
  return(
    <div className="rounded-2xl p-4 mt-4 flex gap-3" style={{background:'var(--primary-light)',border:'1px solid var(--border)'}}>
      <span aria-hidden="true" className="w-8 h-8 rounded-xl flex-shrink-0 flex items-center justify-center" style={{background:'var(--primary-dark)'}}><Icon size={16} color="#fff"/></span>
      <div>
        <div className="font-bold font-poppins text-xs md:text-sm" style={{color:'var(--primary-dark)'}}>{title}</div>
        <div className="font-poppins text-[12px] md:text-[13px] leading-relaxed mt-0.5" style={{color:'var(--text)'}}>{children}</div>
      </div>
    </div>
  );
}

// ── Default page content (admin shop_settings se override hota hai) ──
function AboutBody({s,pc,cc}){
  return(
    <div>
      <IP><strong style={{color:'var(--dark)'}}>RK Grocery Mart</strong> ek modern online grocery store hai jahan mahine bhar ke phal-sabzi se lekar roz ki dairy, rashan, snacks aur ghar ki zaroori cheezein ek hi jagah milti hain — seedha aapke darwaze par. Hum maante hain grocery shopping kabhi boring nahi honi chahiye: na lambi line, na bhaari bag, na expiry date ki chinta.</IP>
      <IP>Hamari shuruaat 2024 mein ek chhoti si local grocery dukaan se hui, aur aaj ye hazaaron parivaaron ki mahine bhar ki aadat ban chuki hai. Roz hazaaron orders deliver karke hum sirf groceries nahi bhejte — hum bharosa bhejte hain, jo har fresh item, har time par delivery aur har sahi price ke saath aur mazboot hota hai.</IP>

      <IHead icon={Store}>Hamari Kahani</IHead>
      <IP>Sabki tarah hamari shuruaat bhi ek chhoti si problem se hui: mohalle ki dukaan jaldi band ho jaati thi, bazaar jaane ka time kabhi milta nahi tha, aur jo mil jaata uski quality check karne ka mauka hi nahi milta tha. RK Grocery Mart isi problem ko solve karne ke liye bana.</IP>
      <IP>Humne tay kiya ki technology sirf bade shehron ke liye nahi honi chahiye — har mohalle ka parivaar iska haqdaar hai. Aaj hamara platform aapko sirf fast delivery nahi deta, balki <strong style={{color:'var(--dark)'}}>apni mohalle wali dukaan ka bharosa</strong> deta hai, bas ek tap ki doori par.</IP>

      <IHead icon={Star}>Hum Kis Baat Par Khade Hain</IHead>
      <IFeatures items={[
        {e:'🌿',t:'100% Fresh Promise',d:'Sabzi, phal aur dairy roz fresh — kharab item 24 ghante ke andar free replace.'},
        {e:'🏷️',t:'Sahi Aur Saaf Pricing',d:'Jo price dikhta hai wahi dete hain — koi hidden charge nahi, last minute par koi surprise nahi.'},
        {e:'⚡',t:'Bijli Jaisi Fast Delivery',d:(fmtT(s?.open_time)&&fmtT(s?.close_time))?`${fmtT(s.open_time)} se ${fmtT(s.close_time)} tak — aapka order 20–55 minute mein aapke darwaze par.`:'Aapka order 20–55 minute mein aapke darwaze par.'},
      ]}/>

      <IHead icon={Users}>Parivaar Humein Kyun Pasand Karte Hain</IHead>
      <IBullets items={[
        '<strong style="color:var(--dark)">Har ghar ke liye poori dukaan</strong> — '+(pc>0?pc+'+ products':'roz ke products')+(cc>0?', '+cc+' categories mein':', har category mein')+': fresh phal-sabzi, dairy aur ande, rashan (aata, chawal, daal), snacks, beverages, chocolates, personal care, home cleaning aur baby care.',
        '<strong style="color:var(--dark)">Har order par quality check</strong> — pack karne se pehle hamari team har item ki expiry date, packaging aur freshness check karti hai.',
        '<strong style="color:var(--dark)">Local vendors ka saath</strong> — jahan ho sake hum local kisaano aur distributors se lete hain, taaki aapko zyada fresh mile aur unhe sahi daam.',
        '<strong style="color:var(--dark)">Aasaan payment</strong> — Razorpay se online payment (UPI, cards, net banking) ya Cash on Delivery — jo aapke liye aasaan ho.',
        `<strong style="color:var(--dark)">RK Mart Assistant support</strong> — ek chat assistant${hoursRange(s)?' ('+hoursRange(s)+')':''} jo order status, product aur offer ke sawaalon ka turant jawab deta hai.`, 
      ]}/>

      <IHead icon={Zap}>Numbers Mein</IHead>
      <IStats items={[
        {v:(pc>0?pc+'+':'—'),l:'Products'},
        {v:(cc>0?String(cc):'—'),l:'Categories'},
        {v:'20-55 min',l:'Avg. Delivery'},
        {v:(fmtT(s?.open_time)&&fmtT(s?.close_time))?`${fmtT(s.open_time)}–${fmtT(s.close_time)}`:'Roz',l:'Roz Khula'},
      ]}/>

      <IHead icon={ShieldCheck}>Hamara Vaada</IHead>
      <IBullets items={[
        'Har order par freshness guarantee — pasand na aaye? 24 ghante ke andar replacement ya poora refund.',
        'Delivery charge ka kabhi surprise nahi — order confirm hone se pehle saare charges saaf dikhte hain.',
        'Aapka data sirf aapke orders process karne ke liye use hota hai — kabhi becha nahi jaata (detail: Privacy Policy).',
        `Koi bhi dikkat ho, hum available hain${hoursRange(s)?' '+hoursRange(s):''} — WhatsApp, call ya email, jo aapke liye aasaan ho.`, 
      ]}/>

      <ICall title="Humse Baat Karein" icon={MessageCircle}>
        Koi sawaal, feedback ya suggestion? Hamari team ko aapse sunna achha lagega. {s?.contact?<><span aria-hidden="true">📞</span> <PhoneLink contact={s.contact}><strong>+91 {String(s.contact).replace(/(\d{5})(\d{5})/,'$1 $2')}</strong></PhoneLink> · </>:null}<span aria-hidden="true">📧</span> <EmailLink><strong>support@rkgrocerymart.com</strong></EmailLink> · ya RK Mart Assistant se seedha chat karein <a href="support.html" style={{color:'var(--primary)',fontWeight:700,textDecoration:'underline'}}>Help &amp; Support</a> page par.
      </ICall>
    </div>
  );
}

function PrivacyBody({s}){
  return(
    <div>
      <IP><strong style={{color:'var(--dark)'}}>RK Grocery Mart</strong> ("hum", "hamara") aapki privacy ko seriously leta hai. Ye Privacy Policy samjhati hai ki jab aap hamari site ya app use karte hain to hum kaunsi jaankari lete hain, use kaise use karte hain aur use kaise surakshit rakhte hain. Ye policy har visitor, customer aur vendor par lagu hoti hai.</IP>

      <IHead icon={Lock}>1. Hum Kaunsi Jaankari Lete Hain</IHead>
      <IBullets items={[
        '<strong style="color:var(--dark)">Account details</strong> — naam, mobile number, email address aur delivery address (jab aap sign up karte hain ya order karte hain).',
        '<strong style="color:var(--dark)">Order ki jaankari</strong> — aapne kya order kiya, order ki value, delivery slot, order history aur aapki pasand.',
        '<strong style="color:var(--dark)">Payment details</strong> — hum sirf payment ka status aur reference number store karte hain. Card number, CVV ya UPI PIN kabhi hamare servers par store nahi hote — payment bharosemand third-party payment gateways se hota hai.',
        '<strong style="color:var(--dark)">Technical data</strong> — device type, browser, IP address, app version aur crash logs (performance behtar karne ke liye).',
        '<strong style="color:var(--dark)">Baat-cheet</strong> — WhatsApp, call, email ya chat (RK Mart Assistant) par hamare saath hui aapki baatein, taaki hum aapki history yaad rakhkar behtar seva de saken.',
      ]}/>

      <IHead icon={FileText}>2. Jaankari Ka Use Kaise Hota Hai</IHead>
      <IBullets items={[
        'Aapke orders process aur deliver karne, aur unke status ki khabar dene ke liye.',
        'Payment verify karne, refund process karne aur invoice dene ke liye.',
        'Aapka account banane, login chalane aur fraud ya bina-ijazat activity rokne ke liye.',
        'Customer support ke liye — taaki shikayat ya refund request par hum aapka record dekh saken.',
        'Offers, coupons aur naye deals aapki pasand ke hisaab se dikhane ke liye (aap kabhi bhi inbox se opt out kar sakte hain).',
        'Analytics se site/app ki performance, safety aur asaan istemal behtar karne ke liye.',
        'Kanooni zimmedariyan nibhane ke liye (jaise tax ya consumer law).',
      ]}/>

      <IHead icon={Wallet}>3. Payment Ki Suraksha</IHead>
      <IP>Har payment encrypted (SSL/TLS) hota hai aur PCI-DSS compliant payment partners se process hota hai. Hum aapke card ki details na store karte hain, na dekh sakte hain. Payment Razorpay se hota hai; hum sirf transaction reference store karte hain.</IP>

      <IHead icon={ShieldCheck}>4. Cookies Aur Local Storage</IHead>
      <IP>Hum cookies aur browser local storage ka use aapka login session, cart ki cheezein, theme pasand (dark/light) aur aapki location/area yaad rakhne ke liye karte hain. Aap browser settings se cookies block kar sakte hain, lekin aisa karne se cart, login aur checkout jaise features kaam karna band kar sakte hain.</IP>

      <IHead icon={Users}>5. Jaankari Kiske Saath Share Hoti Hai</IHead>
      <IP>Hum aapki jaankari sirf in seemit halaton mein share karte hain:</IP>
      <IBullets items={[
        '<strong style="color:var(--dark)">Delivery partners</strong> — sirf naam, address aur phone number, taaki order deliver ho sake.',
        '<strong style="color:var(--dark)">Payment gateways</strong> — aapka payment process karne ke liye.',
        '<strong style="color:var(--dark)">Analytics aur hosting</strong> — service behtar karne ke liye, anonymized data ke saath.',
        '<strong style="color:var(--dark)">Kanooni</strong> — agar court order ya kanooni process se jaankari maangi jaye.',
      ]}/>
      <IP>Hum aapki jaankari <strong style={{color:'var(--dark)'}}>kabhi bechte nahi</strong>, na spam ke liye third parties ko dete hain.</IP>

      <IHead icon={Clock}>6. Data Kitne Samay Tak Rakha Jata Hai</IHead>
      <IP>Order aur transaction records utne samay tak rakhe jate hain jitna tax/compliance ke liye zaroori hai (aam taur par 5 saal tak). Jab aap apna account delete karte hain, to aapki personal details 30 din ke andar deactivate ya delete kar di jati hain (un records ko chhodkar jinhe kanoonan rakhna zaroori hai).</IP>

      <IHead icon={CheckCircle2}>7. Aapke Adhikar</IHead>
      <IBullets items={[
        'Hamare paas maujood aapki jaankari ki copy maangna.',
        'Galat details sahi karwana.',
        'Apna account aur usse judi personal data delete karwana.',
        'Marketing emails/SMS se opt out karna.',
        'Kisi bhi request ke liye: email <strong style="color:var(--dark)">support@rkgrocerymart.com</strong> — hum 7 working days ke andar jawab dete hain.',
      ]}/>

      <IHead icon={ShieldCheck}>8. Bachchon Ki Privacy</IHead>
      <IP>Hamari services 18 saal se kam umar ke bachchon ke liye nahi hain. Hum jaan-bujhkar bachchon se jaankari nahi lete. Agar aapko lagta hai ki galti se kisi bachche ki jaankari hamare paas aa gayi hai, to humein batayein — hum use turant delete kar denge.</IP>

      <IHead icon={FileText}>9. Is Policy Mein Badlav</IHead>
      <IP>Hum samay-samay par ye policy update kar sakte hain. Bade badlavon ke liye hum site par saaf notice ya SMS se aapko batayenge. Service use karte rehne ka matlab hai ki aap updated policy se sehmat hain.</IP>

      <ICall title="Privacy Ko Lekar Sawaal" icon={Mail}>
        Apne data ko dekhna, sahi karwana ya delete karwana hai? <span aria-hidden="true">📧</span> Humein email karein <EmailLink><strong>support@rkgrocerymart.com</strong></EmailLink>{s?.contact?<> ya call karein <span aria-hidden="true">📞</span> <PhoneLink contact={s.contact}><strong>+91 {String(s.contact).replace(/(\d{5})(\d{5})/,'$1 $2')}</strong></PhoneLink></>:null}. Hum aapki request ka jawab 7 working days ke andar denge.
      </ICall>
    </div>
  );
}

function TermsBody({s}){
  return(
    <div>
      <IP>Ye Terms &amp; Conditions ("Terms") <strong style={{color:'var(--dark)'}}>RK Grocery Mart</strong> website, app aur services ke istemal par lagu hote hain. Site use karke ya order karke aap in Terms se sehmat hote hain. Agar aap sehmat nahi hain, to kripya site ya service ka istemal na karein.</IP>

      <IHead icon={Users}>1. Account &amp; Registration</IHead>
      <IBullets items={[
        'Order karne ke liye sahi mobile number aur delivery address dena zaroori hai.',
        'Aapka account sirf aapke personal istemal ke liye hai — login details baantna ya account kisi aur ko dena allowed nahi hai.',
        'Apne account par hone wali har activity ki zimmedari aapki hai. Koi shak wali activity dikhe to turant humein bataayein.',
        'Galat ya gumrah karne wali jaankari (naam, number, address) dene par order cancel ho sakta hai.',
      ]}/>

      <IHead icon={Store}>2. Products &amp; Availability</IHead>
      <IBullets items={[
        'Hamari product photos sirf dikhane ke liye hain — asal packing ya brand ka look thoda alag ho sakta hai (weight/quantity hamesha wahi hogi jo aapne order ki hai).',
        'Fresh items (sabzi, phal, dairy) ki availability season aur roz ke stock par nirbhar karti hai. Koi item stock mein na ho to hum uska badla (substitute) ya refund dete hain — aapko pehle bataaya jaata hai.',
        'Stock ki dikkat, price ki galti ya fraud ke shak par hum koi bhi order cancel kar sakte hain — aisi haalat mein poora refund milta hai.',
      ]}/>

      <IHead icon={Wallet}>3. Pricing &amp; Payment</IHead>
      <IBullets items={[
        'Saari prices Indian Rupees (₹) mein hain aur jahan lagu hai, GST shamil hai.',
        'Order confirm hote hi price pakki ho jaati hai. Price ki galti ki wajah se cancel hue orders ka poora refund milta hai.',
        'Payment ke tareeke: Razorpay se online payment (UPI, debit/credit cards, net banking) aur Cash on Delivery (COD).',
        'COD orders ke liye kripya exact change taiyaar rakhein — delivery partner ke paas change hona pakka nahi hai.',
        'Coupon/discount offers ki apni shartein hoti hain aur ye hamesha ek saath istemal nahi ho sakte.',
      ]}/>

      <IHead icon={CheckCircle2}>4. Order Confirmation &amp; Cancellation</IHead>
      <IBullets items={[
        'Order karte hi aapko confirmation mil jaata hai — lekin order tabhi pakka hota hai jab hum stock check karke use accept kar lein.',
        'Delivery se pehle kabhi bhi aap bina kisi charge ke order cancel kar sakte hain — poora refund, koi fees nahi.',
        'Refund aam taur par 3-5 working days mein usi payment method mein aa jaata hai jisse payment kiya tha (aapke bank par nirbhar karta hai).',
        'Baar-baar order cancel karne ya fake order karne par account par pabandi lag sakti hai.',
      ]}/>

      <IHead icon={Truck}>5. Delivery</IHead>
      <IBullets items={[
        'Orders usi din deliver hote hain, aam taur par 20–55 minute ke andar — sahi samay aapke area aur bheed wale samay par nirbhar karta hai.',
        'Bataaya gaya samay sirf ek andaaza (ETA) hai, guarantee nahi — traffic, mausam ya bheed ki wajah se der ho sakti hai.',
        'Ghar par koi na ho to delivery partner aapko call karega; 2 koshishon ke baad order wapas ho jaata hai aur refund process ho jaata hai.',
        'Delivery charges aur free-delivery ki seema <a href="index.html#shipping" style="color:var(--primary);font-weight:700;text-decoration:underline">Delivery &amp; Shipping</a> page par di gayi hai.',
      ]}/>

      <IHead icon={RotateCcw}>6. Returns, Refunds &amp; Replacements</IHead>
      <IBullets items={[
        '<strong style="color:var(--dark)">Freshness guarantee:</strong> koi sabzi, phal ya dairy item kharaab ya milaawati lage to delivery ke 24 ghante ke andar photo bhej dein — 100% replacement ya refund.',
        '<strong style="color:var(--dark)">Galat/chhoota item:</strong> hum sahi item turant pahunchaate hain ya uski keemat refund kar dete hain.',
        '<strong style="color:var(--dark)">Sealed personal care &amp; baby products:</strong> bina istemal, seal band haalat mein 7 din ke andar return ho sakte hain.',
        'Kuch items return nahi hote: jaldi kharaab hone wale fresh items (agar quality theek hai), khule hue personal care items, dawaaiyaan aur innerwear.',
        'Refund replacement ke roop mein ya usi payment method mein milta hai — jo aap chunein.',
      ]}/>

      <IHead icon={ShieldCheck}>7. Sahi Istemal (Acceptable Use)</IHead>
      <IBullets items={[
        'Site/app ka istemal kisi gair-kanooni, dhokha-dhadi wale ya dusron ko nuksaan pahunchaane wale kaam ke liye na karein.',
        'Bina permission automated bots, scraping ya data nikaalna sakhti se mana hai.',
        'Reviews asli khareed par aadharit hone chahiye — fake reviews par kaarwaai ho sakti hai.',
        'Hamare logos, content ya branding ka bina likhit permission istemal allowed nahi hai.',
      ]}/>

      <IHead icon={ScrollText}>8. Intellectual Property</IHead>
      <IP>Is site ka saara content — naam, logo, design, images, product descriptions, code aur graphics — RK Grocery Mart ki property hai ya humein license par mila hai. Bina likhit permission ise copy karna, badalna ya aage baantna sakhti se mana hai.</IP>

      <IHead icon={ShieldCheck}>9. Zimmedari Ki Seema (Limitation of Liability)</IHead>
      <IBullets items={[
        'Hum site aur services "jaisi hain" (as is) usi roop mein dete hain — ye guarantee nahi hai ki ye hamesha bina ruke ya bina galti ke chalengi.',
        'Hamari zyada se zyada zimmedari hamesha usi khaas order ki keemat tak seemit rahegi jo aapne us order ke liye di thi.',
        'Hum apratyaksh, aakasmik ya parinaamswaroop hue nuksaan (jaise business loss ya data loss) ke zimmedar nahi hain.',
        'Kuch cheezein hamare bas mein nahi hoti: network band hona, prakritik aapda, hadtaal ya sarkari pabandiyaan — aisi haalat mein der ke liye hum zimmedar nahi hain, lekin aapka paisa hamare paas hamesha surakshit hai.',
      ]}/>

      <IHead icon={FileText}>10. Account Band Karna (Termination)</IHead>
      <IP>Agar aap in Terms ko todte hain to hum bina notice diye aapka account aur orders rok ya band kar sakte hain. Aap bhi kabhi bhi apna account delete kar sakte hain (baaki orders ya refunds pehle nipta diye jaayenge).</IP>

      <IHead icon={FileText}>11. Kanoon &amp; Vivaad (Governing Law)</IHead>
      <IP>Ye Terms Bharat ke kanoonon ke adheen hain. Koi vivaad ho to pehle dostana baatcheet se suljhane ki koshish hogi — humein <EmailLink><strong style={{color:'var(--dark)'}}>support@rkgrocerymart.com</strong></EmailLink> par sampark karein. Samjhota na ho to vivaad sambandhit Bharatiya adalaton ke adhikar-kshetra mein jaayega.</IP>

      <IHead icon={FileText}>12. Terms Mein Badlaav</IHead>
      <IP>Hum in Terms ko kabhi bhi update kar sakte hain. Naye badlaav site par publish hote hi lagu ho jaate hain. "Last updated" date dekhkar aap hamesha latest version check kar sakte hain. Site ka istemal jaari rakhne ka matlab hai ki aap updated Terms se sehmat hain.</IP>

      <ICall title="In Terms Ke Baare Mein Sawaal Hai?" icon={HelpCircle}>
        Koi sawaal ho to order karne se pehle pooch lein — humein samjhane mein khushi hogi. {s?.contact?<><span aria-hidden="true">📞</span> <PhoneLink contact={s.contact}><strong>+91 {String(s.contact).replace(/(\d{5})(\d{5})/,'$1 $2')}</strong></PhoneLink> · </>:null}<span aria-hidden="true">📧</span> <EmailLink><strong>support@rkgrocerymart.com</strong></EmailLink> · ya hamare <a href="support.html" style={{color:'var(--primary)',fontWeight:700,textDecoration:'underline'}}>Help &amp; Support</a> page par.
      </ICall>
    </div>
  );
}

function ShippingBody({s}){
  return(
    <div>
      <IP>RK Grocery Mart par hum chahte hain ki aapka saaman <strong style={{color:'var(--dark)'}}>samay par, surakshit aur bilkul fresh</strong> pahunche. Is page par hamari poori delivery policy saaf-saaf samjhai gayi hai — charges se lekar tracking tak, sab kuch.</IP>

      <IHead icon={Truck}>Ek Nazar Mein Delivery</IHead>
      <ITable
        head={['Service','Details','Charges']}
        rows={[
          [<><span aria-hidden="true">⏱️</span> Standard Delivery</>,(fmtT(s?.open_time)&&fmtT(s?.close_time))?`20–55 minute (avg.), ${fmtT(s.open_time)} – ${fmtT(s.close_time)}`:'20–55 minute (avg.)',deliveryChargeText(s)],
          [<><span aria-hidden="true">🛒</span> Minimum order</>,s?.min_order?`₹${s.min_order} se kam ka order nahi liya jaata`:'Minimum order checkout par dikh jaayega',s?.min_order?`₹${s.min_order}`:'—'],
          [<><span aria-hidden="true">📍</span> Delivery area</>,Number(s?.delivery_radius)>0?`Dukaan se ${s.delivery_radius} km ke andar`:'Delivery area checkout par pata chalega','Distance ke hisaab se'],
          [<><span aria-hidden="true">⏰</span> Delivery time</>,'Order karne ke baad aam taur par 20–55 minute','Same-day delivery'],
        ]}
      />
      <p className="text-[11px] font-poppins" style={{color:'var(--gray)'}}>Note: Charges aapke area, order value aur chal rahe offers par nirbhar kar sakte hain. Final amount checkout par saaf dikh jaata hai — koi chhupa charge nahi.</p>

      <IHead icon={Clock}>Order Kaise Taiyaar Hota Hai</IHead>
      <IBullets items={[
        '<strong style="color:var(--dark)">Step 1 — Order karein:</strong> aap cart se order confirm karte hain aur payment ya COD chunte hain.',
        '<strong style="color:var(--dark)">Step 2 — Smart picking:</strong> hamari trained team har item ki expiry date, batch aur freshness check karke chunti hai.',
        '<strong style="color:var(--dark)">Step 3 — Quality check &amp; packing:</strong> order dobara check hota hai aur surakshit/insulated packing mein band hota hai (dairy aur frozen items alag se sambhale jaate hain).',
        '<strong style="color:var(--dark)">Step 4 — Raaste mein:</strong> delivery partner tay hota hai — aapko live status aur rider ki jaankari milti rehti hai.',
        '<strong style="color:var(--dark)">Step 5 — Delivered:</strong> order OTP ya haatho-haath delivery ke saath aapke darwaze par pahunchta hai. Invoice SMS/email se bheja jaata hai.',
      ]}/>

      <IHead icon={MapPin}>Delivery Areas &amp; Slots</IHead>
      <IBullets items={[
        'Hum apne poore service area mein delivery karte hain — check karne ke liye checkout par apna PIN code/area daalein.',
        'Delivery aam taur par order karne ke 20–55 minute ke andar ho jaati hai.',
        'Bheed wale samay (shaam 6-9 baje aur weekends) mein thodi der ho sakti hai — hum pehle se bata dete hain.',
        'Naye area mein shift ho rahe hain? WhatsApp par message karein — agar aapka area abhi list mein nahi hai to hum use jald jodne ki koshish karenge.',
      ]}/>

      <IHead icon={Star}>Order Tracking</IHead>
      <IBullets items={[
        'Order confirm hote hi confirmation SMS/WhatsApp aa jaata hai.',
        'Picking → packed → out for delivery → delivered — har step par notification milta hai.',
        'Der ho rahi hai? Seedha <a href="support.html" style="color:var(--primary);font-weight:700;text-decoration:underline">Help &amp; Support</a> par jaakar RK Mart Assistant se live status poochhein, ya humein call kar lein.',
      ]}/>

      <IHead icon={ShieldCheck}>Agar Delivery Na Ho Paaye</IHead>
      <IBullets items={[
        'Delivery partner pehle aapko call karega — apne slot ke samay phone par uplabdh rahein.',
        'Agar ghar par koi na ho to partner dobara koshish karega (usi slot mein ya agle slot mein).',
        'Agar 2 koshishon ke baad bhi delivery na ho to order cancel ho jaata hai aur <strong style="color:var(--dark)">poora refund 3-5 working days mein</strong> mil jaata hai.',
        'Aap delivery se pehle khud bhi bina kisi charge ke order cancel kar sakte hain.',
      ]}/>

      <IHead icon={Leaf}>Freshness &amp; Badlaav</IHead>
      <IBullets items={[
        'Fresh items (sabzi, phal, dairy) aapke order ke samay ya usse pehle chune jaate hain — cold chain poori tarah bana rehta hai.',
        'Agar koi item stock mein na ho to hum <strong style="color:var(--dark)">pehle aapko batate hain</strong> — aap badle mein dusra item le sakte hain, item chhod sakte hain ya refund le sakte hain.',
        'Agar koi item pasand na aaye (quality, packaging, expiry), delivery ke <strong style="color:var(--dark)">24 ghante</strong> ke andar bata dein — turant replacement ya poora refund.',
      ]}/>

      <IHead icon={Clock}>Der Kab Ho Sakti Hai</IHead>
      <IBullets items={[
        'Barsaat, tez baarish, traffic jam ya raasta band hona.',
        'Tyoharon ka season ya weekend ki bheed (zyada orders).',
        'Kharab mausam ya sthaniya hadtaal/bandh.',
        'Galat address ya phone number par sampark na hona.',
      ]}/>
      <IP>Aisi sthiti mein hum SMS/WhatsApp se update dete hain aur haalaat theek hote hi aapka order priority par deliver hota hai. Zyada der ho to aap refund bhi le sakte hain — koi sawaal nahi poochha jaayega.</IP>

      <IHead icon={Wallet}>Cancellation &amp; Refund Policy</IHead>
      <IBullets items={[
        'Delivery se pehle cancel: <strong style="color:var(--dark)">poora refund</strong>, koi charge nahi.',
        'Aadhi delivery: aap sirf mile hue items ke paise dete hain, baaki turant refund ho jaata hai.',
        'Refund ka tareeka: wahi payment method (online orders ke liye Razorpay) — COD orders ke liye bank transfer.',
        'Refund ka samay: <strong style="color:var(--dark)">3-5 working days</strong>.',
      ]}/>

      <ICall title="Delivery Mein Madad Chahiye?" icon={Truck}>
        Order status, address badlaav — kuch bhi. {s?.contact?<><span aria-hidden="true">📞</span> <PhoneLink contact={s.contact}><strong>+91 {String(s.contact).replace(/(\d{5})(\d{5})/,'$1 $2')}</strong></PhoneLink> · </>:null}<span aria-hidden="true">📧</span> <EmailLink><strong>support@rkgrocerymart.com</strong></EmailLink> · ya kuch bhi poochhein{hoursRange(s)?' ('+hoursRange(s)+')':''} <a href="support.html" style={{color:'var(--primary)',fontWeight:700,textDecoration:'underline'}}>RK Mart Assistant chat</a> par.
      </ICall>
    </div>
  );
}

// ℹ️ Static pages (About / Privacy / Terms / Shipping) — content admin
// shop_settings (about_text / privacy_policy / terms_text / shipping_rules)
// se aaye to wahi dikhega, warna neeche diya gaya rich default content.
const LEGAL_TABS=[{k:'about',l:'About Us'},{k:'privacy',l:'Privacy Policy'},{k:'terms',l:'Terms & Conditions'},{k:'shipping',l:'Delivery & Shipping'}];
function InfoPage({title,subtitle,body,fallback,onNav,activeKey,children}){
  return(
    <div className="max-w-site mx-auto px-4 md:px-8 py-6 md:py-8">
      <button onClick={()=>onNav&&onNav('home')} aria-label="Back to home"
        className="inline-flex items-center gap-1.5 mb-4 text-xs md:text-sm font-poppins font-bold rounded-xl px-3.5 py-2 transition-transform active:scale-95"
        style={{background:'var(--card-bg)',color:'var(--primary-dark)',border:'1px solid var(--border)'}}>
        <ChevronLeft aria-hidden="true" size={15}/> Back to Home
      </button>

      {/* Legal tabs — in pages ke beech quick switching */}
      <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-3 mb-1 -mx-1 px-1" style={{scrollbarWidth:'none'}}>
        {LEGAL_TABS.map(t=>(
          <button key={t.k} onClick={()=>onNav&&onNav(t.k)} aria-current={activeKey===t.k?'page':undefined}
            className="whitespace-nowrap rounded-full px-4 py-2 text-[11px] md:text-xs font-poppins font-bold transition-all"
            style={activeKey===t.k
              ?{background:'var(--primary-dark)',color:'#fff',boxShadow:'0 4px 12px rgba(0,0,0,0.12)'}
              :{background:'var(--card-bg)',color:'var(--text)',border:'1px solid var(--border)'}}>
            {t.l}
          </button>
        ))}
      </div>

      <div className="rounded-3xl p-5 md:p-10 mt-2" style={{background:'var(--card-bg)',boxShadow:'0 2px 10px rgba(0,0,0,0.06)'}}>
        <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 mb-3 text-[10px] md:text-xs font-bold font-poppins uppercase tracking-wide"
          style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>
          RK Grocery Mart · Official
        </div>
        <h1 className="font-extrabold font-poppins text-xl md:text-3xl leading-tight" style={{color:'var(--dark)'}}>{title}</h1>
        {subtitle&&<p className="text-xs md:text-sm font-poppins mt-1.5 mb-5 leading-relaxed" style={{color:'var(--gray)'}}>{subtitle}</p>}
        <div className="mt-5 pt-6" style={{borderTop:'1px solid var(--border)'}}>
          {body
            ?<div className="text-sm font-poppins leading-relaxed whitespace-pre-wrap" style={{color:'var(--text)'}}>{body}</div>
            :fallback}
        </div>
        <div className="mt-8 pt-4 text-[11px] font-poppins leading-relaxed" style={{borderTop:'1px solid var(--border)',color:'var(--gray)'}}>
          Last updated: 19 October 2026 · This page may be updated from time to time — by continuing, you accept the latest version.
        </div>
      </div>

      {children}
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────
// #32 fix: compact windowed pagination — [1, 2, …, p-1, p, p+1, …, N-1, N]
function pageWindow(total,current){
  if(total<=7) return Array.from({length:total},(_,i)=>i+1);
  const keep=new Set([1,2,total-1,total,current-1,current,current+1]);
  const arr=[...keep].filter(p=>p>=1&&p<=total).sort((a,b)=>a-b);
  const out=[]; let prev=0;
  for(const p of arr){ if(p-prev>1) out.push('…'); out.push(p); prev=p; }
  return out;
}

export default function App(){
  const [page,setPage]=useState('home');
  const [cart,setCart]=useState([]);
  const [cartOpen,setCartOpen]=useState(false);
  const [activeCatId,setActiveCatId]=useState('all');
  const [search,setSearch]=useState('');
  const [toast,setToast]=useState('');
  const [bannerIdx,setBannerIdx]=useState(0);
  const bannerWrapRef=useRef(null);
  const bannerHeroRef=useRef(null);
  const [success,setSuccess]=useState(null);
  const [user,setUser]=useState(null);
  // Abhi screen par kis account hai — dheeme wishlist/price-alert toggle
  // ka result logout ya dusre account ke login ke BAAD aaye to purane
  // account ka heart/bell guest/dusre account ki screen par na lage.
  const currentUidRef=useRef(null);
  useEffect(()=>{currentUidRef.current=user?.uid||null;},[user]);
  const [detailProduct,setDetailProduct]=useState(null);
  // Detail page kahan se khula tha — "Wapas Jao" hamesha shop bhejta tha,
  // home ke Flash Sale/Featured card se aaya customer bhi purani
  // category/search wale shop par pahunch jaata tha. Origin page + uski
  // scroll position yaad rakho; related product kholne par origin nahi
  // badalta, taaki back asal list par hi le jaye.
  const [detailFrom,setDetailFrom]=useState('shop');
  const detailScrollRef=useRef(null);
  const detailBackRef=useRef(false);
  // Ad-strip product dheema load ho raha ho aur customer tab tak doosri
  // ad dabaa de ya home se kahin aur chala jaaye, to purana load baad mein
  // aakar use kheench kar purane product ke detail par le jaata tha.
  // Sirf sabse nayi ad tap ka result lage, aur woh bhi tab jab customer
  // abhi usi page par ho jahan se tap hua tha.
  const adClickSeqRef=useRef(0);
  const pageRef=useRef(page);
  useEffect(()=>{pageRef.current=page;},[page]);
  const [shopPage,setShopPage]=useState(1);
  // Search results screen par 40-40 karke (hook poori list deta hai) —
  // nayi search par wapas 40 se shuru.
  const [searchLimit,setSearchLimit]=useState(40);
  // Module 4: listing-page in-stock filter. Bina search ke ye useProducts
  // mein poori list par lagta hai (page/total/pagination sahi rahen);
  // search ke dauraan sortFilterProds client-side list ko filter karta hai.
  // Sorting bhi useProducts mein hoti hai, poori list par — price sort card
  // par dikhne wale default pack ke daam se, baaki server order se.
  const [sortBy,setSortBy]=useState('default');
  const [inStockOnly,setInStockOnly]=useState(false);
  // Filter badalne par pehle page par wapas — warna aakhiri page par
  // filter lagane se filtered list chhoti hokar khaali page dikhta tha.
  const toggleInStockOnly=(v)=>{setInStockOnly(v);setShopPage(1);};
  // Sort badalne par bhi pehle page par wapas — page 3 par "Price: Low to
  // High" chunne se sabse saste products page 1 par chale jaate the aur
  // user beech wali list dekh kar samajhta tha sort kaam nahi kar raha.
  const changeSort=(v)=>{setSortBy(v);setShopPage(1);};
  const [filterDrawerOpen,setFilterDrawerOpen]=useState(false);
  // Drawer/sheet focus management ke refs (neeche effect dekho).
  const cartCloseRef=useRef(null);
  const filterCloseRef=useRef(null);
  const cartDrawerRef=useRef(null);
  const filterSheetRef=useRef(null);
  const drawerPrevFocusRef=useRef(null);
  // Cart drawer mein keyboard se minus@1 ya Save for Later dabane par woh
  // line (aur uspar rakha focus wala button) DOM se hat jaata tha — focus
  // body par gir jaata tha aur Tab modal ke peeche wali page par ghumta
  // tha. Sirf keyboard click (detail===0) par hatne wali line ka index
  // yaad rakho; line hat jaaye aur focus sach mein khoya ho (body par ho)
  // to usi jagah wali agli line ke minus par, warna pichli line par,
  // cart khaali ho to band button par focus bhejo. Save for Later ka
  // network insert dheema ho sakta hai isliye pending 15s tak rehta hai;
  // beech mein customer kahin aur focus le jaaye to focus nahi chheente.
  const cartPendingFocusRef=useRef(null);
  const cartPendingTimerRef=useRef(null);
  const queueCartFocus=(key,index,e)=>{
    if(e.detail!==0)return;
    cartPendingFocusRef.current={key,index};
    clearTimeout(cartPendingTimerRef.current);
    cartPendingTimerRef.current=setTimeout(()=>{cartPendingFocusRef.current=null;},15000);
  };
  useEffect(()=>()=>clearTimeout(cartPendingTimerRef.current),[]);
  // Search clear (✕) button search khaali hote hi unmount ho jaata hai, isliye
  // keyboard focus body par gir jaata tha. Clear ke baad focus wapas usi
  // search input par bhejo (desktop/mobile alag input hain).
  const desktopSearchRef=useRef(null);
  const mobileSearchRef=useRef(null);
  const clearSearch=(inputRef)=>{setSearch('');setShopPage(1);inputRef.current?.focus();};
  // Search aur category ek-doosre ko kaatte hain: category chunne par search
  // saaf hoti hai, lekin search type karne par category waisi hi rehti thi.
  // 1 akshar par list category ke andar rehti thi (useProducts category
  // leta hai), dusre akshar par list global searchResults par chali jaati
  // thi — header/highlight phir bhi wahi category dikhata tha, count bhi
  // global ka tha. Customer ko lagta tha woh Dairy mein hai, list mein
  // doosri category ke product aa rahe the. Ab search likhte hi category
  // 'all' ho jaati hai — search hamesha poori dukaan mein, header/highlight
  // bhi wahi bolta hai. Search khaali karne par category wapas nahi aati
  // (category dobara chunne par search saaf hone wala niyam waisa hi hai).
  const onSearchChange=(value)=>{setSearch(value);setSearchLimit(40);if(value.trim())setActiveCatId('all');setPage('shop');setShopPage(1);};
  const sortFilterProds=(list)=>{
    // Multi-pack: pehle har pack ka alag card banao, phir filter/sort
    // pack-card par lage — warna "In stock only" mein khatm pack ka card
    // aa jaata tha aur kharidne layak pack wala product chhup jaata tha.
    // (Search results pehle se expanded hain; helper unhe dobara nahi badalta.
    // Bina search ke in-stock/price-sort wala raasta useProducts ke andar
    // bhi yahi expansion karke page kaatta hai.)
    const cards=expandPackCards(list);
    const out=inStockOnly?cards.filter(p=>!(cardDisplayStock(p)<=0)):cards;
    // Search ke dauraan list client-side aati hai (relevance order) aur
    // server sort lagu nahi hota tha — "Price: Low to High" chunne par bhi
    // order nahi badalta tha. Search results poori list hain (pagination
    // nahi), isliye yahin card par dikhne wale pack ke daam se sort karo.
    // Bina search ke yahi price sort useProducts poori list par karta hai.
    if(search.trim().length>1&&(sortBy==='price-low'||sortBy==='price-high')){
      return [...out].sort((a,b)=>sortBy==='price-low'
        ?cardDisplayPrice(a)-cardDisplayPrice(b)
        :cardDisplayPrice(b)-cardDisplayPrice(a));
    }
    return out;
  };
  // Manifest ka display_override pehle window-controls-overlay hai,
  // isliye desktop par install ki hui app standalone mode mein khulti
  // hi nahi — sirf standalone dekhne par install ki hui app ke andar
  // bhi header/bottom-nav mein Get App button dikhta rehta tha.
  const isPWA = window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches || window.navigator.standalone === true || document.referrer.includes('android-app://');
  const [theme,setTheme]=useState(()=>{
    try{const s=localStorage.getItem('rk_theme');if(s==='dark'||s==='light')return s;}catch(e){}
    return window.matchMedia?.('(prefers-color-scheme:dark)').matches?'dark':'light';
  });
  // Theme toggle Account → Settings mein hai (alag page/tab). Do tab
  // khule hon to wahan dark/light badalne par ye tab purane theme par
  // atka rehta tha — aur neeche wala effect shopSettings badalne par
  // apni purani theme localStorage par wapas likh kar dusre tab ki
  // nayi pasand mita bhi sakta tha. storage event sirf dusre tab mein
  // chalta hai, isliye yahan sirf sunna hai, likhna nahi.
  useEffect(()=>{
    const onStorage=e=>{
      if(e.key==='rk_theme'&&(e.newValue==='dark'||e.newValue==='light'))setTheme(e.newValue);
    };
    window.addEventListener('storage',onStorage);
    return()=>window.removeEventListener('storage',onStorage);
  },[]);

  // Pages where the search field should not auto-redirect away from the current flow
  const SEARCH_LOCKED_PAGES=['checkout','detail','success'];
  const searchDisabled=SEARCH_LOCKED_PAGES.includes(page);

  // Header height measurement (fix #10): keep desktop sidebar's sticky offset in sync
  // with the *actual* rendered header height instead of a hardcoded 80px, so a wrapped
  // ticker or taller header never gets overlapped by the sidebar.
  const desktopHeaderRef=useRef(null);
  useLayoutEffect(()=>{
    const el=desktopHeaderRef.current;
    if(!el)return;
    const setVar=()=>document.documentElement.style.setProperty('--header-h',(el.offsetHeight+8)+'px');
    setVar();
    const ro=new ResizeObserver(setVar);
    ro.observe(el);
    return()=>ro.disconnect();
  },[]);

  // Data hooks
  const {cats,loading:catsLoading}=useCategories();
  const {banners,loading:bannersLoading}=useBanners();
  // Bug fix #4: only let the search hook run while the search UI is actually active/visible
  const {results:searchResults,loading:searchLoading,error:searchFetchError,refetch:refetchSearch}=useSearch(search,!searchDisabled);

  // #34 fix: locked pages (checkout/detail/success) par search clear karna
  // band kar diya — useSearch pehle se gated hai (locked pages par query run
  // nahi hoti) aur input wahan disabled hai. User ka likha search waapas
  // aane par intact rehta hai.

  // Page change par window ko TOP par le jao. Home se "Shop by Category" ke
  // kisi tile par tap karne par (user neeche scroll kiya hua tha) shop page
  // khul jata tha, lekin scroll position wahi rehne se products on-screen
  // nahi dikhte the — ab har page switch par top se shuru hota hai.
  useEffect(()=>{
    window.scrollTo({top:0,left:0,behavior:'auto'});
  },[page]);

  // Shop pagination par page badalne par bhi top par le jao — pagination
  // buttons list ke neeche hain, isliye page 2/3 click karne par user
  // neeche hi reh jaata tha aur naye products upar dikhte hi nahi the
  // (upar wala effect sirf `page` badalne par chalta hai, shopPage par
  // nahi). Category/search se shopPage 1 par reset hone par bhi top sahi
  // jagah hai.
  useEffect(()=>{
    window.scrollTo({top:0,left:0,behavior:'auto'});
  },[shopPage]);

  // Detail se "Wapas Jao" dabakar aane par origin page ki wahi scroll
  // position wapas (upar wala top-scroll effect pehle chalta hai, ye
  // uske baad restore karta hai). Logo/bottom-nav/checkout se jaane par
  // restore nahi — purani position saaf kar do, warna baad mein
  // home/shop khulte hi achanak beech mein scroll ho jayega.
  useEffect(()=>{
    const saved=detailScrollRef.current;
    if(!saved||page==='detail')return;
    detailScrollRef.current=null;
    const viaBack=detailBackRef.current;
    detailBackRef.current=false;
    if(!viaBack||saved.page!==page)return;
    const raf=requestAnimationFrame(()=>window.scrollTo({top:saved.y,left:0,behavior:'auto'}));
    return()=>cancelAnimationFrame(raf);
  },[page]);

  // Fix: account.html bottom-nav ke "Shop" link (index.html#shop) ab kaam
  // karta hai — hash routing. Home par aane par #shop hash ho to shop page
  // khul jata hai (pehle ye hash ignore hota tha, hamesha home state).
  useEffect(()=>{
    const applyHash=()=>{
      const h=window.location.hash;
      if(h==='#shop'){setPage('shop');setActiveCatId('all');setSearch('');setShopPage(1);}
      if(h==='#cart'){
        setCartOpen(true);
        // #cart ek baar ka deep-link hai (PWA shortcut / account bottom-nav):
        // cart kholkar hash URL se hata do, warna cart band karke refresh
        // karne par band kiya hua cart dobara khul jaayega (?action=cart
        // ke liye neeche yahi safai pehle se hai, hash wala reh gaya tha).
        // #shop/legal hash page ki pehchan hai, woh jaisa hai waisa rehta hai.
        try{window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);}catch(e){}
      }
      // Legal/info pages bhi deep-link ho sakte hain (index.html#about etc.)
      const legalHash=h.replace('#','');
      if(['about','privacy','terms','shipping'].includes(legalHash)) setPage(legalHash);
      // Khaali/#home hash matlab home — pehle kuch nahi hota tha, isliye
      // #about se home aakar refresh karne par phir About khul jaata tha.
      if(h===''||h==='#home') setPage('home');
    };
    applyHash();
    // PWA Cart shortcut purane installed manifest se ?action=cart par aata
    // hai — pehle ye parameter padha hi nahi jaata tha, isliye shortcut
    // cart ki jagah home kholta tha. Cart kholkar parameter URL se hata
    // do, warna refresh par band kiya hua cart dobara khul jayega.
    try{
      const url=new URL(window.location.href);
      if(url.searchParams.get('action')==='cart'){
        setCartOpen(true);
        url.searchParams.delete('action');
        window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
      }
      // ?q=<naam> product share-link hai (ProductDetail ka Share button):
      // khulte hi shop search mein wahi product dikhe — pehle ye parameter
      // padha hi nahi jaata tha, share link home kholta tha aur dusre bande
      // ko naam phir se search karna padta tha. Search input ki 100-akshar
      // seema yahan bhi hai. Parameter URL se hata do (action=cart jaisa
      // hi), warna refresh par customer ki badli hui search phir purani
      // share wali par laut jaayegi.
      const q=url.searchParams.get('q');
      if(q!==null){
        const query=q.trim().slice(0,100);
        if(query){setSearch(query);setActiveCatId('all');setPage('shop');setShopPage(1);}
        url.searchParams.delete('q');
        window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
      }
    }catch(e){}
    window.addEventListener('hashchange',applyHash);
    return()=>window.removeEventListener('hashchange',applyHash);
  },[]);

  // In-app navigation par hash bhi sync karo — pehle hash sirf padha
  // jaata tha, likha kabhi nahi: #about se home aane par URL mein
  // #about reh jaata tha (refresh par phir About), aur footer se
  // Privacy kholne par URL waisa hi rehta tha (refresh par home).
  // Sirf hash-routed page (home/shop/legal) sync hote hain; detail/
  // checkout/success par hash jaisa hai waisa rehta hai. replaceState
  // hai isliye hashchange loop ya history spam nahi banta. Pehla run
  // chhodo taaki deep-link (#about/#shop) wala page pehle set ho jaaye.
  const hashSyncFirstRef=useRef(true);
  useEffect(()=>{
    if(hashSyncFirstRef.current){hashSyncFirstRef.current=false;return;}
    const target=page==='home'?'':(['shop','about','privacy','terms','shipping'].includes(page)?'#'+page:null);
    if(target===null||window.location.hash===target)return;
    try{window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search+target);}catch(e){}
  },[page]);

  // Esc se cart drawer / filter sheet band karo (keyboard users ke liye).
  // Tab bhi drawer/sheet ke andar hi ghume (focus trap, AuthModal jaisa) —
  // dono aria-modal hain lekin Tab aakhiri button ke baad peeche wali page
  // par nikal jaata tha, keyboard customer overlay ke peeche ghumta rehta
  // tha aur focus dikhta bhi nahi tha.
  useEffect(()=>{
    if(!cartOpen&&!filterDrawerOpen)return;
    const h=e=>{
      if(e.key==='Escape'){setCartOpen(false);setFilterDrawerOpen(false);return;}
      if(e.key!=='Tab')return;
      const el=cartOpen?cartDrawerRef.current:filterSheetRef.current;
      if(!el)return;
      const f=[...el.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')].filter(n=>!n.disabled&&n.offsetParent!==null);
      if(!f.length)return;
      if(!el.contains(document.activeElement)){e.preventDefault();(e.shiftKey?f[f.length-1]:f[0]).focus();}
      else if(e.shiftKey&&document.activeElement===f[0]){e.preventDefault();f[f.length-1].focus();}
      else if(!e.shiftKey&&document.activeElement===f[f.length-1]){e.preventDefault();f[0].focus();}
    };
    window.addEventListener('keydown',h);
    return()=>window.removeEventListener('keydown',h);
  },[cartOpen,filterDrawerOpen]);

  // Drawer/sheet khula ho to peeche ki page scroll na ho (mobile par
  // drawer scroll karte-karte background page bhi hil jaati thi).
  useEffect(()=>{
    if(!cartOpen&&!filterDrawerOpen)return;
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.body.style.overflow=prev;};
  },[cartOpen,filterDrawerOpen]);

  // A11y: cart drawer / filter sheet khulte hi keyboard focus uske band
  // button par le jao (warna focus peeche wali page par reh jaata tha aur
  // Tab dabane par user overlay ke peeche ghumta rehta tha). Band hone par
  // focus wapas usi button par jahan se khola tha.
  useEffect(()=>{
    if(cartOpen||filterDrawerOpen){
      if(!drawerPrevFocusRef.current)drawerPrevFocusRef.current=document.activeElement;
      const btn=cartOpen?cartCloseRef.current:filterCloseRef.current;
      if(btn)btn.focus();
    }else if(drawerPrevFocusRef.current){
      const prev=drawerPrevFocusRef.current;
      drawerPrevFocusRef.current=null;
      if(prev&&typeof prev.focus==='function')prev.focus();
    }
  },[cartOpen,filterDrawerOpen]);

  // Upar wale queueCartFocus ka doosra hissa: hatayi gayi line cart se
  // ja chuki ho aur focus body par gira ho tabhi focus drawer ke andar
  // wapas lao (mouse/touch ya beech mein khud focus badalne par nahi).
  useEffect(()=>{
    const pending=cartPendingFocusRef.current;
    if(!pending||!cartOpen)return;
    if(cart.some(i=>(i.k||i.id)===pending.key))return;
    cartPendingFocusRef.current=null;
    clearTimeout(cartPendingTimerRef.current);
    if(document.activeElement&&document.activeElement!==document.body)return;
    const minusBtns=document.querySelectorAll('[data-cart-minus]');
    const target=minusBtns[Math.min(pending.index,minusBtns.length-1)]||cartCloseRef.current;
    if(target)target.focus();
  },[cart,cartOpen]);

  // Shop products (filtered)
  const shopOpts={
    categoryId:activeCatId==='all'?null:activeCatId,
    // 1-akshar search par useProducts ko search mat bhejo: isSearchActive
    // (>1) band rehta hai isliye list useProducts se aati hai, aur uski
    // or()/ilike query fail hokar "Products load nahi hue" dikha deti thi
    // (live par "a" search par pakka reproduce hua; 2+ akshar par search
    // hook ki list aati hai aur ye error chhupa rehta tha). 1 akshar par
    // aam shop list hi dikhe, dusra akshar type hote hi search chalega.
    search:search.trim().length>1?search:'',
    page:shopPage,pageSize:24,
    sort:sortBy,
    // Search active ho to list searchResults se aati hai aur wahi filter
    // hoti hai — useProducts ko full-list fetch par mat bhejo.
    inStockOnly:inStockOnly&&search.trim().length<=1,
  };
  const {products:shopProds,loading:shopLoading,error:shopFetchError,total:shopTotal,productTotal:shopProductTotal,totalPages,refetch:refetchShop}=useProducts(shopOpts);

  // Module 4: shared derived state for the listing page (desktop + mobile
  // both read from this so sort/filter/search logic isn't duplicated).
  const isSearchActive=search.trim().length>1;
  const rawShopProds=isSearchActive?searchResults:shopProds;
  const shopIsLoading=isSearchActive?searchLoading:shopLoading;
  // Search active ho to list search hook se aati hai — useProducts ka error
  // wahan mat dikhao, warna sahi search results ke saath galat message aayega.
  // Search index load fail ho to wahi sachcha error + Dobara try dikhao,
  // "koi product nahi mila" nahi. Results maujood hon (realtime refetch
  // fail) to error chhupao — list sahi hai, sirf taaza nahi.
  const shopError=isSearchActive
    ?searchFetchError&&searchResults.length===0
    :shopFetchError&&shopProds.length===0;
  const retryShop=isSearchActive?refetchSearch:refetchShop;
  // Sort/filter poori search list par, phir screen ke liye kaato — warna
  // price sort sirf pehle 40 par lagta tha aur sasta product kat sakta tha.
  const sortedShopProds=sortFilterProds(rawShopProds);
  // Header "X products / X in stock" asal products ginata hai, pack-
  // cards nahi — cards ginne par split multi-pack product search/
  // sort/filter mein kai baar gin jaata tha aur ginti kul products
  // se zyada dikh sakti thi. Filter-sheet "N results" aur load-more
  // cards hi gin-te hain, woh screen par dikhne wale results hain.
  const searchProductTotal=new Set(sortedShopProds.map(p=>p.id)).size;
  const visibleShopProds=isSearchActive?sortedShopProds.slice(0,searchLimit):sortedShopProds;
  const searchHasMore=isSearchActive&&sortedShopProds.length>searchLimit;
  // Customer aakhiri page par ho aur realtime refetch mein products kam
  // ho jaayein (admin ne kuch band kiye / stock filter mein khatm hue) to
  // woh page ab hai hi nahi — khaali list par jhootha "Koi product nahi
  // mila" dikhta tha, aur total ek page ka reh jaaye to pagination bhi
  // gayab hokar customer wahi atka rehta tha. Safal load ke baad page ko
  // asal aakhiri page par le aao; loading/error par purane total se
  // faisla mat karo.
  useEffect(()=>{
    if(!shopLoading&&!shopFetchError&&totalPages>=1&&shopPage>totalPages)setShopPage(totalPages);
  },[shopLoading,shopFetchError,totalPages,shopPage]);

  // Featured products for home
  const {products:featuredProds,loading:featLoading}=useProducts({featured:true,pageSize:8});

  // Module 12: premium homepage sections (flash sale / deals / best sellers / new arrivals)
  const {sections:homeSections,loading:homeLoading}=useHomeSections();
  // Admin Homepage Builder: section order/visibility + approved reviews + live shop settings
  const {sections:homepageSections}=useHomepageConfig();
  const {reviews:dbReviews,reviewStats:dbReviewStats,loading:reviewsLoading}=useReviews();
  const {strips:adStrips}=useAdStrips();
  const {settings:shopSettings}=useShopSettings();

  // Browser tab ka title page ke saath badle — pehle SPA ke har page
  // (Shop/Checkout/Product/info) par ek hi home wala title rehta tha, isliye
  // kai tab khule hon to kaun sa tab kya hai pata nahi chalta tha aur screen
  // reader bhi page badalne par purana hi naam sunata tha.
  useEffect(()=>{
    const brand=shopSettings.shop_name||'RK Grocery Mart';
    const titles={
      home:`${brand} - Online Grocery Delivery`,
      shop:search.trim()?`"${search.trim()}" ke results — ${brand}`:`Shop — ${brand}`,
      detail:detailProduct?.name?`${detailProduct.name} — ${brand}`:`Product — ${brand}`,
      checkout:`Checkout — ${brand}`,
      success:`Order ho gaya — ${brand}`,
      about:`About Us — ${brand}`,
      privacy:`Privacy Policy — ${brand}`,
      terms:`Terms & Conditions — ${brand}`,
      shipping:`Delivery & Shipping — ${brand}`,
    };
    document.title=titles[page]||titles.home;
  },[page,detailProduct,search,shopSettings.shop_name]);

  // Ad strip image click → category ya product par redirect
  const handleAdClick=async (img)=>{
    const seq=++adClickSeqRef.current;
    const fromPage=page;
    if(img.link_type==='category'&&img.link_value){
      // Category Admin mein band/delete ho chuki ho to purani ad usee par
      // le jaati thi — shop mein woh category sidebar mein hai hi nahi aur
      // list khaali/ajeeb dikhti thi. Cats load ho chuki hon aur id unmein
      // na mile to saaf batao aur saare products dikhao. Cats abhi load na
      // hui hon (khaali) to purana raasta hi rakho, galat "band hai" na bolo.
      if(cats.length&&!cats.some(c=>String(c.id)===String(img.link_value))){
        showToast('Ye category ab available nahi hai 🙏');
        setActiveCatId('all');
      }else setActiveCatId(img.link_value);
      setSearch('');
      setShopPage(1);
      setPage('shop');
      window.scrollTo(0,0);
    }else if(img.link_type==='product'&&img.link_value){
      try{
        // is_active filter zaroori: Admin ne product band kar diya ho lekin
        // purani ad strip abhi bhi usi par point kare to detail khul jaata
        // tha aur band product cart mein bhi ja sakta tha (baaki har jagah
        // sirf active product dikhte hain).
        const {data,error}=await supabase.from('products')
          .select('*,categories(id,name,slug),product_images(id,image_url,is_default,sort_order)')
          .eq('id',img.link_value).eq('is_active',true).maybeSingle();
        if(seq!==adClickSeqRef.current||pageRef.current!==fromPage)return;
        if(error)showToast('Product khul nahi paya — dobara try karein 🙏');
        else if(!data||(isAdminOnlyProduct(data)&&!canSeeAdminOnly()))showToast('Ye product ab available nahi hai 🙏');
        if(data&&!(isAdminOnlyProduct(data)&&!canSeeAdminOnly())){
          const imgs=(data.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);
          // Ad strip home par hai — back bhi home par hi jaye (openDetail jaisa)
          if(page!=='detail'){const from=(page==='home'||page==='shop')?page:'shop';setDetailFrom(from);detailScrollRef.current={page:from,y:window.scrollY};}
          setDetailProduct({...data,discount:calcDiscount(data.selling_price,data.original_price),images:imgs,primary_image:(imgs.find(i=>i.is_default)||imgs[0])?.image_url||null});
          setPage('detail');
          window.scrollTo(0,0);
        }
      }catch(_){if(seq===adClickSeqRef.current&&pageRef.current===fromPage)showToast('Product khul nahi paya — dobara try karein 🙏');}
    }
  };

  // Section products per category — SABHI categories + har category ke SABHI
  // products (pehle sirf 6 cats × 8 items dikhte the). Ek hi query me saare
  // active products lo aur client-side category_id se group karo (16 alag
  // queries ki jagah 1) — home page par scroll karte hi har category ka pura
  // section apne saare products ke saath dikhta hai.
  const [sectionProds,setSectionProds]=useState({});
  // Ready flag: query complete hone par true — iske bina 0-products wali category
  // par `items` undefined rehta aur rail hamesha skeleton dikhati thi. Ab ready
  // hone par undefined/[] dono ko empty state milta hai.
  const [sectionProdsReady,setSectionProdsReady]=useState(false);
  // Fetch kabhi safal hi na hua ho aur retry bhi khatm ho jaayein to error
  // flag — rail jhootha "products jald aa rahe hain" nahi bolegi, sachcha
  // load-error + Dobara try dikhega (useProducts/useSearch jaisa niyam).
  const [sectionProdsError,setSectionProdsError]=useState(false);
  const [sectionRetryTick,setSectionRetryTick]=useState(0);
  const [adminAccessTick,setAdminAccessTick]=useState(0);
  useEffect(()=>onAdminAccessChange(()=>setAdminAccessTick(t=>t+1)),[]);
  // Logout/customer login par admin-only category list se hat jaati hai —
  // wahi category chuni hui ho to 'All' par wapas, warna khaali page aur
  // header mein chhupa naam atka rehta.
  useEffect(()=>{
    if(catsLoading||!cats.length)return;
    if(activeCatId!=='all'&&!cats.some(c=>String(c.id)===String(activeCatId)))setActiveCatId('all');
  },[cats,catsLoading,activeCatId]);
  const sectionLoadedRef=useRef(false);
  useEffect(()=>{
    if(!cats.length)return;
    let cancelled=false;
    let retryTimer=null;
    let debounceTimer=null;
    // Realtime refetch aur dheema pehla/retry fetch race kar sakte hain —
    // purana result baad mein aakar naye daam/stock ko overwrite kar deta
    // tha. Sirf sabse naye load ka result lagega (dataHooks jaisa guard);
    // retry usi load ki agli koshish hai, isliye wahi seq rakhta hai.
    let loadSeq=0;
    const load=async(attempt,seq=++loadSeq)=>{
      if(seq!==loadSeq)return;
      clearTimeout(retryTimer);
      // limit(1000): PostgREST/Supabase ka default cap — catalog 1000
      // se zyada ho to yahan pagination chahiye (aaj ~153 products hain).
      let data=null;
      try{
        const res=await supabase.from('products')
          .select('*,product_images(image_url,is_default,sort_order)')
          .eq('is_active',true)
          .order('is_featured',{ascending:false})
          .order('created_at',{ascending:false})
          .limit(1000);
        // Error check hi nahi tha — fetch fail par data null hokar saari
        // category rails khaali ("jald aa rahe hain") aur sidebar counts 0
        // ho jaate the, aur koi retry bhi nahi tha (effect sirf cats
        // badalne par chalta hai). Ab error/exception par seemit retry
        // (2s/5s/15s, useShopSettings jaisa); maujooda sectionProds
        // kabhi mit-ta nahi.
        if(res.error)throw res.error;
        data=res.data;
      }catch(e){
        if(cancelled||seq!==loadSeq)return;
        const delays=[2000,5000,15000];
        if(attempt<delays.length){retryTimer=setTimeout(()=>load(attempt+1,seq),delays[attempt]);return;}
        if(!sectionLoadedRef.current){setSectionProdsError(true);setSectionProdsReady(true);}
        return;
      }
      if(cancelled||seq!==loadSeq)return;
      const map={};
      // Category rails + sidebar counts: admin_only customer ko nahi.
      for(const pr of visibleProducts(data||[])){
        // BUG FIX: images sorted by sort_order; primary_image = admin ka ⭐ DEFAULT
        // (is_default flag) — dataHooks.js jaisa hi shape. Default nahi hai to
        // pehli sorted image fallback.
        const imgs=(pr.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);
        const enriched={
          ...pr,
          discount:calcDiscount(pr.selling_price,pr.original_price),
          // `images` array + primary_image dono — ProductDetail gallery/thumbnails
          // aur cards ke liye (dataHooks.js jaisa hi shape).
          images:imgs,
          primary_image:(imgs.find(i=>i.is_default)||imgs[0])?.image_url||null,
        };
        if(!map[pr.category_id])map[pr.category_id]=[];
        map[pr.category_id].push(enriched);
      }
      sectionLoadedRef.current=true;
      setSectionProds(map);
      setSectionProdsError(false);
      setSectionProdsReady(true);
    };
    load(0);
    // Home category rails + sidebar counts hi ekmatra product list thi
    // jismein realtime nahi tha (shop/featured/search sab useProducts/
    // useSearchIndex se taaza hote hain) — Admin daam/stock badle, product
    // band kare ya photo badle to khula home purana daam/stock dikhata
    // rehta tha, refresh tak. Ab products/product_images badlaav par
    // chup-chaap taaza padh lete hain; maujooda rails tab tak bane rehte
    // hain (skeleton flash nahi), error par bhi wahi rehte hain. Bulk
    // edit ke kai event ek hi refetch mein simat jaayein, isliye 800ms
    // debounce hai. Channel naam har effect-mount par alag hai taaki
    // purana channel reuse hokar subscribe ke baad .on() wala crash na ho.
    const ch=supabase.channel(`section-prods-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'products'},()=>{clearTimeout(debounceTimer);debounceTimer=setTimeout(()=>load(0),800);})
      .on('postgres_changes',{event:'*',schema:'public',table:'product_images'},()=>{clearTimeout(debounceTimer);debounceTimer=setTimeout(()=>load(0),800);})
      .subscribe();
    return()=>{cancelled=true;clearTimeout(retryTimer);clearTimeout(debounceTimer);supabase.removeChannel(ch);};
  },[cats,sectionRetryTick,adminAccessTick]);
  const retrySectionProds=()=>{setSectionProdsError(false);setSectionProdsReady(false);setSectionRetryTick(t=>t+1);};

  // Access jaate hi (logout/customer login) khula admin-only detail band
  // karo aur cart ki chhupi lines hatao — snapshot naam/daam screen par
  // na bane rahe. Flag wali line turant, bina-flag wali (DB cart) product
  // jaanch se: customer ko RLS se woh row milegi hi nahi, isliye na mili
  // line bhi unavailable hi hai.
  const hadAdminAccessRef=useRef(false);
  useEffect(()=>{
    // Sirf access JAANE par purge karo — page khulte samay session/role
    // check abhi chala hi nahi hota, tab admin ke cart ki chhupi line
    // galti se hat jaati.
    if(canSeeAdminOnly()){hadAdminAccessRef.current=true;return;}
    if(!hadAdminAccessRef.current)return;
    hadAdminAccessRef.current=false;
    if(detailProduct&&isAdminOnlyProduct(detailProduct)){setDetailProduct(null);setPage(detailFrom);}
    const lines=window.RKCart?window.RKCart.getCart():[];
    if(!lines.length)return;
    let cancelled=false;
    (async()=>{
      const flagged=lines.filter(i=>i.admin_only);
      for(const i of flagged){ if(window.RKCart)await window.RKCart.removeFromCart(i.id,i.k||i.id); }
      const rest=lines.filter(i=>!i.admin_only);
      if(!rest.length||cancelled)return;
      try{
        const ids=[...new Set(rest.map(i=>i.id))];
        const {data,error}=await supabase.from('products').select('*').in('id',ids);
        if(error||cancelled)return;
        const visibleIds=new Set(visibleProducts(data||[]).map(p=>String(p.id)));
        for(const i of rest){
          if(!visibleIds.has(String(i.id))&&window.RKCart)await window.RKCart.removeFromCart(i.id,i.k||i.id);
        }
      }catch(_){/* network fail par cart waisa hi — checkout server rokega */}
    })();
    return()=>{cancelled=true;};
  },[adminAccessTick]);

  // Desktop sidebar category counts — sectionProds (home ke liye pehle se ek
  // hi query me loaded) se derived, koi EXTRA query nahi. Sirf ACTIVE products
  // count hote hain (jo customers ko dikhte hain). 'all' = total.
  // sectionProdsReady gate: load hone tak keys undefined rehti hain → badge
  // hidden (0 ka flash nahi aata), ready hone par real count aa jata hai.
  const catCounts={};
  // Load fail (error) par counts mat banao — sidebar mein jhoothe 0 badge
  // dikhte the jabki data aaya hi nahi tha; badge hidden hi sahi hai.
  if(sectionProdsReady&&!sectionProdsError){
    // 'all' sirf jaani-pehchani categories ka jod nahi — inactive ya bina
    // category wale active products bhi All Products list mein dikhte hain,
    // isliye sidebar ka All badge aur About page ka product count shop ke
    // asal total se kam aa jaata tha. Saare sectionProds ginno.
    catCounts.all=Object.values(sectionProds).reduce((n,list)=>n+list.length,0);
    for(const c of cats){catCounts[c.id]=(sectionProds[c.id]||[]).length;}
  }

  // Admin realtime mein banner band kar de aur customer aakhiri slide par
  // ho to bannerIdx nayi list se bahar reh jaata tha — koi dot active
  // nahi dikhta tha, scroll-sync wala child milta hi nahi tha, aur
  // reduced-motion wale customer ke liye auto-advance bhi nahi chalta
  // isliye index kabhi theek hi nahi hota tha. List chhoti ho to index
  // asal aakhiri slide par aa jaaye.
  useEffect(()=>{
    if(bannerIdx>=banners.length)setBannerIdx(Math.max(0,banners.length-1));
  },[banners.length,bannerIdx]);

  // Auto-advance: har 4s next slide. Lekin jab user touch/swipe kar raha ho to interval
  // PAUSE ho jaata hai (warna JS smooth-scroll user ke haath se ladta hai aur carousel
  // bhaag ke aakhri slide tak chala jaata hai). touchend par fresh interval shuru.
  // #24 fix: hover/focus par bhi pause; reduced-motion pasand karne wale user ke
  // liye auto-rotate band.
  useEffect(()=>{
    if(!banners.length)return;
    if(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    if(prefersReducedData())return;
    let t=setInterval(()=>setBannerIdx(i=>(i+1)%banners.length),4000);
    // Pause region poora hero hai, sirf scroll container nahi: dots uske
    // bahar overlay hain, isliye dot par hover/focus/touch par pause nahi
    // lagta tha (balki banner button se dot par focus jaate hi resume ho
    // jaata tha) aur slide dot-focus ke neeche se khisak jaati thi.
    // Scroll-sync ab bhi bannerWrapRef par hi hai, woh nahi badla.
    const el=bannerHeroRef.current||bannerWrapRef.current;
    // Pause ki wajahen alag-alag ginno: pehle koi bhi ek resume (mouse bahar,
    // touch khatm, focus bahar) auto-rotate phir chala deta tha chahe dusri
    // wajah abhi bhi maujood ho — jaise keyboard focus banner button par ho
    // aur mouse bahar chala jaaye to slide focus ke neeche se khisak jaati thi.
    // Ab interval tabhi phir chalta hai jab saari wajahen hat jaayein.
    const pauseReasons=new Set();
    const pause=(reason)=>{pauseReasons.add(reason);clearInterval(t);};
    const resume=(reason)=>{pauseReasons.delete(reason);if(pauseReasons.size)return;clearInterval(t);t=setInterval(()=>setBannerIdx(i=>(i+1)%banners.length),4000);};
    const onTouchStart=()=>pause('touch');
    const onTouchEnd=()=>resume('touch');
    const onMouseEnter=()=>pause('hover');
    const onMouseLeave=()=>resume('hover');
    const onFocusIn=()=>pause('focus');
    // Focus carousel ke andar hi dusre button par jaaye to pause bana rahe.
    const onFocusOut=(e)=>{if(el&&e.relatedTarget&&el.contains(e.relatedTarget))return;resume('focus');};
    // Tab chhupa ho (dusra tab/app) to auto-rotate pause: interval
    // throttled hokar bhi chalta rehta tha, isliye wapas aane par slide
    // kahin aur pahuncha milta tha aur scroll-sync smooth-scroll karke
    // use dikhata tha. Wapas dikhne par wahin se fresh 4s chalega.
    const onVisibility=()=>{if(document.hidden)pause('hidden');else resume('hidden');};
    document.addEventListener('visibilitychange',onVisibility);
    if(document.hidden)pause('hidden');
    if(el){
      el.addEventListener('touchstart',onTouchStart,{passive:true});
      el.addEventListener('touchend',onTouchEnd,{passive:true});
      el.addEventListener('touchcancel',onTouchEnd,{passive:true});
      el.addEventListener('mouseenter',onMouseEnter);
      el.addEventListener('mouseleave',onMouseLeave);
      el.addEventListener('focusin',onFocusIn);
      el.addEventListener('focusout',onFocusOut);
    }
    return()=>{clearInterval(t);document.removeEventListener('visibilitychange',onVisibility);if(el){el.removeEventListener('touchstart',onTouchStart);el.removeEventListener('touchend',onTouchEnd);el.removeEventListener('touchcancel',onTouchEnd);el.removeEventListener('mouseenter',onMouseEnter);el.removeEventListener('mouseleave',onMouseLeave);el.removeEventListener('focusin',onFocusIn);el.removeEventListener('focusout',onFocusOut);}};
  },[banners.length]);

  // Keep carousel scroll position in sync with bannerIdx (fixes auto-rotate not scrolling).
  // Frontend-only fix: scrollIntoView() used to scroll the *whole page* vertically back up
  // to bring an off-screen banner into view every 4s. Scoping the scroll to just this
  // container (scrollTo on el, not scrollIntoView on the child) stops that page-jump bug.
  useEffect(()=>{
    const el=bannerWrapRef.current;
    const child=el&&el.children[bannerIdx];
    if(!el||!child)return;
    // Auto-rotate reduced-motion par band hai, lekin dot tap/swipe-sync par
    // ye effect phir bhi smooth ghisatta tha (JS behavior CSS rule ko
    // override karta hai) — unke liye turant (auto) pahunche.
    el.scrollTo({left:child.offsetLeft,behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  },[bannerIdx]);

  // Frontend-only fix: when the user manually swipes the banner carousel, detect which
  // card is now closest to the scroll position and sync bannerIdx to it. This makes the
  // 4-second auto-rotate continue from where the user actually swiped to, instead of
  // jumping from a stale index. Debounced so it only fires once scrolling settles.
  const bannerScrollTimer=useRef(null);
  useEffect(()=>{
    const el=bannerWrapRef.current;
    if(!el)return;
    const onScroll=()=>{
      clearTimeout(bannerScrollTimer.current);
      bannerScrollTimer.current=setTimeout(()=>{
        const children=Array.from(el.children);
        if(!children.length)return;
        let closest=0,minDist=Infinity;
        children.forEach((c,i)=>{
          const dist=Math.abs(c.offsetLeft-el.scrollLeft);
          if(dist<minDist){minDist=dist;closest=i;}
        });
        setBannerIdx(closest);
      },60);
    };
    el.addEventListener('scroll',onScroll,{passive:true});
    return()=>{el.removeEventListener('scroll',onScroll);clearTimeout(bannerScrollTimer.current);};
  },[banners.length]);

  useEffect(()=>{
    // Dusre tab ne theme badal di ho aur storage event kisi wajah se
    // chhoot gaya ho to purani theme wapas mat likho — stored pasand
    // hi sach hai, use apna lo (effect nayi theme par dobara chalega).
    try{
      const s=localStorage.getItem('rk_theme');
      if((s==='dark'||s==='light')&&s!==theme){setTheme(s);return;}
      if(s!==theme)localStorage.setItem('rk_theme',theme);
    }catch(e){}
    document.documentElement.setAttribute('data-theme',theme);
    // Admin Settings se theme color (agar set ho to) site accent par apply karo
    if(shopSettings.theme_color&&/^#[0-9a-fA-F]{6}$/.test(shopSettings.theme_color)){
      document.documentElement.style.setProperty('--primary',shopSettings.theme_color);
    }
    const m=document.querySelector('meta[name="theme-color"]');
    if(m)m.setAttribute('content',theme==='dark'?'#0F1521':(shopSettings.theme_color||'#D32F2F'));
  },[theme,shopSettings.theme_color]);

  // Admin Settings → Branding favicon — initial load par /js/favicon.js khud
  // apply kar chuka hota hai; ye effect REALTIME update ke liye hai: admin ne
  // favicon save kiya → customer ke khule tab me turant icon badal jata hai.
  useEffect(()=>{
    if(typeof window.RKSetFavicon==='function')window.RKSetFavicon(shopSettings.favicon_url||'');
  },[shopSettings.favicon_url]);

  useEffect(()=>{
    if(window.RKCart)window.RKCart.init();
    // Kharid price + admin-only product sirf super_admin/admin/manager ko
    // dikhe, customer ko nahi. Seq guard: account tez badle to purane
    // admin ka dheema check naye customer login par access na de de.
    let accessSeq=0;
    let accessUid=null;
    const checkCostAccess=async(authUser)=>{
      const seq=++accessSeq;
      // Token refresh par wahi user dobara aata hai — access band karke
      // cart purge/detail band mat karo. Sirf account badle par band karo;
      // role hat gaya ho to neeche allowed=false par band ho jayega.
      if(accessUid!==authUser.id){
        accessUid=authUser.id;
        window.__rkCanSeeCost=false;
        setAdminOnlyAccess(false);
      }
      try{
        const metaRole=authUser.app_metadata?.role;
        let allowed=ADMIN_ONLY_ROLES.includes(metaRole);
        if(!allowed){
          const {data}=await supabase.from('admin_team').select('role,is_active').eq('user_id',authUser.id).maybeSingle();
          allowed=!!(data&&data.is_active&&ADMIN_ONLY_ROLES.includes(data.role));
        }
        if(seq!==accessSeq)return;
        if(!allowed){window.__rkCanSeeCost=false;setAdminOnlyAccess(false);}
        if(allowed){
          window.__rkCanSeeCost=true;
          setAdminOnlyAccess(true);
          // Kharid price admin-only table se (RLS: sirf manager/admin)
          const {data:costs}=await supabase.from('product_unit_costs').select('product_id,unit_label,cost_price');
          window.__rkUnitCosts=Object.fromEntries((costs||[]).map(c=>[`${c.product_id}::${c.unit_label}`,c.cost_price]));
          setUser(u=>u?{...u}:u);
        }
      }catch(_){/* customer hi rahega */}
    };
    supabase.auth.getSession().then(({data:{session}})=>{
      if(session?.user){
        const meta=session.user.user_metadata;
        const u={uid:session.user.id,email:session.user.email,name:meta?.name||session.user.email.split('@')[0]};
        setUser(u);
        if(window.RKCart)window.RKCart.setUser(u);
        if(window.RKProfile)window.RKProfile.loadProfile(session.user.id);
        checkCostAccess(session.user);
      }
    });
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_,session)=>{
      if(session?.user){
        const meta=session.user.user_metadata;
        const u={uid:session.user.id,email:session.user.email,name:meta?.name||session.user.email.split('@')[0]};
        setUser(u);
        if(window.RKCart)window.RKCart.setUser(u);
        checkCostAccess(session.user);
      } else {accessSeq++;accessUid=null;setUser(null);window.__rkCanSeeCost=false;setAdminOnlyAccess(false);if(window.RKCart)window.RKCart.setUser(null);}
    });
    return()=>subscription.unsubscribe();
  },[]);



  useEffect(()=>{
    if(!window.RKCart)return;
    return window.RKCart.onCartChange(c=>setCart(c));
  },[]);

  useEffect(()=>{
    if(user){let r=null;try{r=sessionStorage.getItem('rk_redirect');}catch(e){}if(r==='checkout'){try{sessionStorage.removeItem('rk_redirect');}catch(e){}setPage('checkout');}}
  },[user]);

  const toastTimer=useRef(null);
  // toastSeq: ek hi message dobara aaye (jaise 'Ye product ab available
  // nahi hai' do baar) to live region ka text badalta hi nahi tha aur
  // screen reader dusri baar chup reh jaata tha — customer ko lagta tha
  // tap ka koi asar hi nahi hua. Har toast par seq badhta hai aur
  // sr-only announcement mein baari-baari zero-width space judta hai,
  // isliye text har baar badla hua milta hai aur announcement dobara
  // hoti hai. Dikhai dene wala pill bilkul waisa hi hai.
  const [toastSeq,setToastSeq]=useState(0);
  const showToast=(msg,ms=2200)=>{setToast(msg);setToastSeq(n=>n+1);clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),ms);};
  // V4.1: dark-mode toggle moved to Account → Settings → Appearance (see
  // AccountPage.jsx SettingsTab). The main page keeps the saved theme applied
  // via the useEffect above, but no longer shows the header switch.

  // Build a quick id → product lookup across everything we've already fetched, so the
  // cart drawer (and anywhere else) can resolve a live stock_quantity for stock-guarding.
  const productById=useRef({});
  useEffect(()=>{
    const all=[...shopProds,...featuredProds,...Object.values(sectionProds).flat()];
    all.forEach(p=>{ if(p&&p.id) productById.current[p.id]=p; });
  },[shopProds,featuredProds,sectionProds]);

  // Khula product detail bhi taaza rakho — lists (shop/search/featured/
  // home rails) realtime se taaza ho jaati thi lekin detailProduct khulte
  // samay ka snapshot tha: Admin daam badle, stock khatm ho ya photo
  // badle to khula detail purana daam/stock dikhata rehta tha aur
  // customer purane daam par add karne ki koshish karta tha. Ab kisi
  // taaza list mein wahi product mile to detail usi se badal jaata hai.
  // _cardKey/_searchUnit purane wale hi rehte hain taaki ProductDetail
  // remount na ho — chuna pack, photo slide aur review draft bane
  // rehte hain. List mein na mile (dusra page/category) to kuch nahi
  // badalta; gayab hona band hone ka saboot nahi hai.
  useEffect(()=>{
    if(page!=='detail'||!detailProduct)return;
    const all=[...shopProds,...searchResults,...featuredProds,...Object.values(sectionProds).flat()];
    const same=all.filter(p=>p&&String(p.id)===String(detailProduct.id));
    if(!same.length)return;
    const fresh=(detailProduct._cardKey&&same.find(p=>p._cardKey===detailProduct._cardKey))
      ||same.find(p=>(p._searchUnit||'')===(detailProduct._searchUnit||''))
      ||same[0];
    const pick=p=>JSON.stringify([p.name,p.selling_price,p.original_price,p.stock_quantity,p.unit_value,p.primary_image,p.units||null,p.images||null,p.description||null]);
    if(pick(fresh)===pick(detailProduct))return;
    setDetailProduct({...fresh,_cardKey:detailProduct._cardKey,_searchUnit:detailProduct._searchUnit});
  },[page,detailProduct,shopProds,searchResults,featuredProds,sectionProds]);

  const addToCart=p=>{
    // Admin-only product customer ke cart mein kabhi na jaye (purana
    // card/cache pada ho tab bhi) — role wala login hi add kar sakta hai.
    if(isAdminOnlyProduct(p)&&!canSeeAdminOnly()){showToast('Ye product ab available nahi hai 🙏');return;}
    // Multi-unit (2026-08): PDP unit-selector se aane par p._variant + p.selling_price/
    // p.unit_value us selected variant ke hote hain. k = line key (variant ke saath).
    const variant=p._variant||null;
    const k=variant?`${p.id}::${variant}`:p.id;
    if(window.RKCart)window.RKCart.addToCart({id:p.id,k,name:p.name,price:p.selling_price,unit:p.unit_value,image:p.primary_image,e:p.emoji||null,cat:p.categories?.name||null,old:p.original_price||null,variant,admin_only:isAdminOnlyProduct(p)||undefined});
    else setCart(prev=>{const ex=prev.find(i=>(i.k||i.id)===k);return ex?prev.map(i=>(i.k||i.id)===k?{...i,qty:i.qty+1,name:p.name,price:p.selling_price,unit:p.unit_value,image:p.primary_image||i.image,e:p.emoji||i.e,cat:p.categories?.name||i.cat,old:p.original_price||null}:i):[...prev,{id:p.id,k,name:p.name,price:p.selling_price,unit:p.unit_value,image:p.primary_image,e:p.emoji||null,cat:p.categories?.name||null,old:p.original_price||null,variant,qty:1}];});
    showToast(`${p.name} cart mein add hua! 🛒`);
  };

  // ── Wishlist (heart on every product card) ─────────────────────────
  // Logged-in user ki wishlist rows Supabase 'wishlist' table se load hoti
  // hain (user_id ke andar). Guest ke liye heart tap par login modal khulta
  // hai — guest wishlist localStorage ('rk_guest_wishlist') mein rehti hai
  // aur login par DB mein merge ho jaati hai. toggleWishlist() optimistic
  // nahi hai — DB ke baad
  // state update hoti hai, taaki Account → Wishlist aur cards hamesha sync
  // rahein.
  const [wishlist,setWishlist]=useState([]);
  // Double-tap guard ref Set mein (state nahi): state update render ke baad
  // lagta hai, isliye tez doosra tap purana false dekh kar doosra insert/
  // delete bhej deta tha — duplicate wishlist row ya galat toast. Per-
  // product guard hai, dusre product ka heart is dauraan bhi chalega.
  const wishlistBusyRef=useRef(new Set());
  // Guest→DB merge ek samay par ek hi baar per user: getSession,
  // onAuthStateChange aur cost-access wala setUser({..u}) teeno naya user
  // object banate hain, isliye wishlist effect login par kai baar chalta
  // hai. cancelled flag sirf setWishlist rokta tha, insert nahi — do
  // saath chalte merge ek hi guest item ki duplicate wishlist rows bana
  // dete the. Guard lage merge ke dauraan doosra run insert chhod deta
  // hai; guest items pending rows mein dikhte rehte hain.
  const wishlistMergeBusyRef=useRef(new Set());
  // State mein abhi kiski rows hain ('guest' ya user uid) — load fail par
  // usi user/guest ki maujooda rows rakhein, dusre account ki na dikhayein.
  const wishlistOwnerRef=useRef('guest');
  const wishlistLoadErrorUidRef=useRef(null);
  // #18 fix: guest wishlist localStorage mein (login zaroori nahi)
  const loadGuestWishlist=()=>{
    try{ const g=JSON.parse(localStorage.getItem('rk_guest_wishlist')||'[]'); return Array.isArray(g)?g.filter(id=>id):[]; }catch{ return []; }
  };
  // Do tab khule hon to guest wishlist sync nahi hoti thi: ek tab mein
  // heart joda/hataya, dusre tab ke hearts purane bane rehte the, aur
  // dusre tab mein heart dabate hi uski purani list localStorage par
  // likh jaati thi — pehle tab wala badlaav mit jaata tha (cart wala
  // hi mudda). storage event par guest tab taazi list padh leta hai;
  // event sirf dusre tab mein chalta hai isliye dobara save nahi hota.
  // Logged-in wishlist DB se chalti hai, wahan ye raasta band hai —
  // dusre tab ke login-merge ka localStorage saaf hona DB hearts ko
  // nahi chhuega. key===null matlab dusre tab ne poora storage saaf
  // kiya, tab guest list khaali hi sach hai.
  useEffect(()=>{
    if(user)return;
    const onStorage=e=>{
      if(e.key!==null&&e.key!=='rk_guest_wishlist')return;
      const ids=e.key===null?[]:loadGuestWishlist();
      setWishlist(l=>{
        const cur=l.map(w=>w.product_id);
        return cur.length===ids.length&&cur.every((id,i)=>id===ids[i])?l:ids.map(id=>({product_id:id}));
      });
    };
    window.addEventListener('storage',onStorage);
    return()=>window.removeEventListener('storage',onStorage);
  },[user]);
  useEffect(()=>{
    if(!user){wishlistOwnerRef.current='guest';wishlistLoadErrorUidRef.current=null;setWishlist(loadGuestWishlist().map(id=>({product_id:id})));return;}
    let cancelled=false;
    (async()=>{
      // Exception (network throw/abort) par pehle catch hi nahi tha —
      // unhandled rejection aata tha, toast bhi nahi, aur account badalne
      // par pichhle account ke hearts screen par bane rehte the (error
      // wala raasta unhe guest hearts se badal deta hai). Price-alerts
      // ki tarah exception ko bhi load-fail maano.
      let data,error;
      try{({data,error}=await supabase.from('wishlist').select('*').eq('user_id',user.uid).order('created_at',{ascending:false}));}
      catch{error={};}
      if(cancelled)return;
      if(error){
        // Load fail ko khaali wishlist mat mano: hearts gayab ho jaate the aur
        // guest merge bina jaane pehle se DB mein maujood items dobara insert
        // karne ki koshish karta tha (duplicate/error). Maujooda rows rakho;
        // state dusre account ki ho to sirf guest hearts dikhao. Toast ek
        // baar per user (auth refresh par effect dobara chalta hai).
        if(wishlistOwnerRef.current!==user.uid&&wishlistOwnerRef.current!=='guest'){
          wishlistOwnerRef.current='guest';
          setWishlist(loadGuestWishlist().map(id=>({product_id:id})));
        }
        if(wishlistLoadErrorUidRef.current!==user.uid){
          wishlistLoadErrorUidRef.current=user.uid;
          showToast('Wishlist load nahi hui — internet check karke page refresh karein');
        }
        return;
      }
      wishlistLoadErrorUidRef.current=null;
      let rows=data||[];
      // Guest wishlist (localStorage) ko login par DB mein merge karo
      const guest=loadGuestWishlist();
      if(guest.length){
        const have=new Set(rows.map(r=>r.product_id));
        const fresh=guest.filter(id=>!have.has(id));
        if(fresh.length&&!wishlistMergeBusyRef.current.has(user.uid)){
          wishlistMergeBusyRef.current.add(user.uid);
          try{
          // BUG FIX: products table me primary_image column hai hi nahi (wo
          // product_images se client par banta hai) — purana select har baar
          // 400 deta tha, isliye guest wishlist login par DB me merge hi nahi
          // hoti thi (localStorage kabhi clear nahi, har login par retry).
          // Snapshot bhi toggleWishlist jaisa card wala (admin default) pack
          // ka — main product ka daam lene se wishlist daam aur Add par cart
          // pack/daam alag ho jaate the; unit bhi ab save hota hai.
          // Merge ke dono await par bhi exception guard: throw ho jaaye to
          // poora effect ruk jaata tha — DB wishlist state mein aati hi
          // nahi thi aur guest hearts bhi pending rows mein nahi dikhte
          // the. Fail par prods/ins khaali rakho; neeche pending wala
          // raasta guest items dikha deta hai aur localStorage bana rehta
          // hai, taaki agle login par merge dobara try ho.
          let prods=null;
          try{({data:prods}=await supabase.from('products').select('*,categories(name),product_images(image_url,is_default,sort_order)').in('id',fresh));}catch{prods=null;}
          const toInsert=visibleProducts(prods||[]).map(p=>{
            const pack=cardDisplayUnit(p);
            const imgs=(p.product_images||[]).slice().sort((a,b)=>a.sort_order-b.sort_order);
            const primary=(imgs.find(i=>i.is_default)||imgs[0])?.image_url||null;
            return {user_id:user.uid,product_id:p.id,name:(pack&&pack.title)||p.name,unit:pack?pack.label:p.unit_value,price:pack?(pack.price??p.selling_price):p.selling_price,emoji:null,category:p.categories?.name||null,image:(pack&&pack.image_url)||primary};
          });
          if(toInsert.length){
            let ins=null,error=null;
            try{({data:ins,error}=await supabase.from('wishlist').insert(toInsert).select());}catch{error={};}
            if(!error&&ins&&ins.length){ rows=[...ins,...rows]; try{ localStorage.removeItem('rk_guest_wishlist'); }catch{} }
          }
          }finally{ wishlistMergeBusyRef.current.delete(user.uid); }
        }else if(!fresh.length){ try{ localStorage.removeItem('rk_guest_wishlist'); }catch{} }
        // Merge save nahi ho paya to guest items state mein dikhte rahein (id-less rows)
        const mergedIds=new Set(rows.map(r=>r.product_id));
        const pending=guest.filter(id=>!mergedIds.has(id)).map(id=>({product_id:id}));
        if(pending.length) rows=[...pending,...rows];
      }
      if(!cancelled){wishlistOwnerRef.current=user.uid;setWishlist(rows);}
    })();
    return()=>{cancelled=true;};
  },[user]);
  const wishlistIds=new Set(wishlist.map(w=>w.product_id));
  const toggleWishlist=async p=>{
    if(!user){
      // #18 fix: guest wishlist localStorage mein (login zaroori nahi)
      const g=loadGuestWishlist();
      if(g.includes(p.id)){
        // Storage fail (private mode/quota) par jhootha success mat bolo:
        // state badal jaata tha lekin refresh par item wapas aa jaata tha.
        try{ localStorage.setItem('rk_guest_wishlist',JSON.stringify(g.filter(id=>id!==p.id))); }
        catch{ showToast('Wishlist update save nahi hua — browser storage check karke dobara try karein'); return; }
        setWishlist(l=>l.filter(w=>w.product_id!==p.id));
        showToast('Wishlist se hata diya 💔');
      }else{
        try{ localStorage.setItem('rk_guest_wishlist',JSON.stringify([...g,p.id])); }
        catch{ showToast('Wishlist save nahi hui — browser storage check karke dobara try karein'); return; }
        setWishlist(l=>[...l,{product_id:p.id}]);
        showToast(`${p.name} wishlist mein add ho gaya ❤️`);
      }
      return;
    }
    if(wishlistBusyRef.current.has(p.id))return;
    const uid=user.uid;
    wishlistBusyRef.current.add(p.id);
    try{
      const existing=wishlist.find(w=>w.product_id===p.id);
      if(existing&&!existing.id){
        // Id-less pending row do haalat mein banti hai: (1) guest merge DB
        // mein save nahi ho paya — item sirf localStorage mein hai;
        // (2) login par effect ke do run saath chale — pehle run ne merge
        // karke DB row bana di aur guest list saaf kar di, doosre run ne
        // merge-busy dekh kar insert chhoda aur pending row state mein
        // daal di, asal DB row state mein aayi hi nahi. Doosri haalat mein
        // sirf local se hatane par DB row bachi rehti thi aur refresh par
        // item wishlist mein wapas aa jaata tha. Isliye local ke saath
        // product_id se DB delete bhi bhejo — pehli haalat mein DB mein
        // row hai hi nahi, delete khaali chalega, koi nuksaan nahi.
        // Kram: pehle local (fail ho to kuch nahi badla), phir DB (fail
        // ho to pending row state mein rehti hai, dobara tap par retry
        // hoga), aakhir mein state.
        const g=loadGuestWishlist().filter(id=>id!==p.id);
        try{ localStorage.setItem('rk_guest_wishlist',JSON.stringify(g)); }
        catch{ showToast('Wishlist update save nahi hua — browser storage check karke dobara try karein'); return; }
        const {error}=await supabase.from('wishlist').delete().eq('product_id',p.id).eq('user_id',uid);
        if(currentUidRef.current!==uid)return; // account badal gaya — purana result nayi screen par nahi
        if(error){showToast('Wishlist update nahi hua — dobara try karein');return;}
        setWishlist(l=>l.filter(w=>w.product_id!==p.id));
        showToast('Wishlist se hata diya 💔');
        return;
      }
      if(existing){
        const {error}=await supabase.from('wishlist').delete().eq('id',existing.id).eq('user_id',uid);
        if(currentUidRef.current!==uid)return; // account badal gaya — purana result nayi screen par nahi
        if(!error){setWishlist(l=>l.filter(w=>w.id!==existing.id));showToast('Wishlist se hata diya 💔');}
        else showToast('Wishlist update nahi hua — dobara try karein');
      }else{
        // .select() zaroori: insert ke baad REAL DB id chahiye (delete/state sync
        // ke liye). Pehle 'tmp-' id use karte the — delete par DB me match nahi
        // hota tha aur heart remove nahi hota tha.
        // Snapshot usi pack ka jis card par heart dabaa — main product ya
        // default pack ka daam/unit lene se wishlist me dikhne wala daam aur
        // us pack ke Add par cart me jaane wala pack/daam alag ho jaate the.
        // (Account → Wishlist me fresh data se har pack ka alag card banta
        // hai; snapshot sirf fresh load se pehle/fail par dikhta hai.)
        const pack=cardDisplayUnit(p);
        const {data,error}=await supabase.from('wishlist').insert({
          user_id:uid,product_id:p.id,name:(pack&&pack.title)||p.name,
          unit:pack?pack.label:p.unit_value,
          price:pack?(pack.price??p.selling_price):p.selling_price,
          emoji:null,category:p.categories?.name||null,
          // Wishlist rows me pack ki bind photo, warna product ka image
          // (Account → Wishlist me dikhe)
          image:packImageUrl(p,pack),
        }).select();
        if(currentUidRef.current!==uid)return;
        if(!error&&data&&data[0]){setWishlist(l=>[...l,data[0]]);showToast(`${p.name} wishlist mein add ho gaya ❤️`);}
        else showToast('Wishlist update nahi hua — dobara try karein');
      }
    }catch{
      // Network exception par pehle chup-chaap kuch nahi hota tha.
      if(currentUidRef.current===uid)showToast('Wishlist update nahi hua — internet check karke dobara try karein');
    }finally{wishlistBusyRef.current.delete(p.id);}
  };

  // ── Price-drop / back-in-stock alerts (🔔) ──────────────────────────────
  // price_alerts table (user_id, product_id) + DB trigger notify_price_alerts:
  // admin price kam kare ya stock 0->>0 ho to notifications table me insert.
  const [priceAlerts,setPriceAlerts]=useState([]);
  // Wishlist jaisa per-product double-tap guard: bina iske tez doosra tap
  // purani has value par doosra insert/delete bhejta tha (on karne ke
  // turant baad off wala tap bhi insert hi bhej kar alert ON chhod deta tha).
  const alertBusyRef=useRef(new Set());
  const priceAlertsOwnerRef=useRef(null);
  const priceAlertsLoadErrorUidRef=useRef(null);
  useEffect(()=>{
    if(!user){priceAlertsOwnerRef.current=null;priceAlertsLoadErrorUidRef.current=null;setPriceAlerts([]);return;}
    let cancelled=false;
    (async()=>{
      let data,error;
      try{({data,error}=await supabase.from('price_alerts').select('product_id').eq('user_id',user.uid));}
      catch{error={};} // network exception bhi load-fail hai — chup-chaap khaali bell mat dikhao
      if(cancelled)return;
      if(error){
        // Load fail par bell state khaali mat karo — pehle se lage alerts
        // band dikhte the. Usi user ki maujooda state rakho, dusre account
        // ki ho to saaf karo; toast ek baar per user.
        if(priceAlertsOwnerRef.current!==user.uid){priceAlertsOwnerRef.current=null;setPriceAlerts([]);}
        if(priceAlertsLoadErrorUidRef.current!==user.uid){
          priceAlertsLoadErrorUidRef.current=user.uid;
          showToast('Price alerts load nahi hue — internet check karke page refresh karein');
        }
        return;
      }
      priceAlertsLoadErrorUidRef.current=null;
      priceAlertsOwnerRef.current=user.uid;
      setPriceAlerts((data||[]).map(d=>d.product_id));
    })();
    return()=>{cancelled=true;};
  },[user]);
  // Logged-in wishlist + price-alerts dusre tab/phone se badle jaayein to
  // khula tab purane hearts/bell dikhata rehta tha — customer ko lagta tha
  // alert/heart laga hi nahi, aur purani haalat par tap karne se ulta
  // kaam ho jaata tha (dusre tab mein lagaya alert yahan tap par band).
  // Guest cart/wishlist/theme cross-tab sync pehle se hai; DB wali ye do
  // list storage event se nahi aati, isliye tab wapas dikhne par (60
  // second se zyada purani haalat ho tabhi) chup-chaap taaza padh lete
  // hain. Error par maujooda haalat hi rehti hai, koi toast nahi; toggle
  // ya guest-merge chalte samay refetch nahi hota taaki aadha kaam na
  // mite, aur DB mein save na hue pending guest hearts bane rehte hain.
  useEffect(()=>{
    if(!user)return;
    let last=Date.now();
    let cancelled=false;
    const onVisible=async()=>{
      if(document.visibilityState!=='visible')return;
      const now=Date.now();
      if(now-last<60000)return;
      last=now;
      const uid=user.uid;
      if(!wishlistBusyRef.current.size&&!wishlistMergeBusyRef.current.size){
        try{
          const {data,error}=await supabase.from('wishlist').select('*').eq('user_id',uid).order('created_at',{ascending:false});
          if(!cancelled&&!error&&currentUidRef.current===uid){
            const rows=data||[];
            wishlistOwnerRef.current=uid;
            setWishlist(l=>{
              const ids=new Set(rows.map(r=>r.product_id));
              const pending=l.filter(w=>!w.id&&!ids.has(w.product_id));
              const next=[...pending,...rows];
              const same=l.length===next.length&&l.every((w,i)=>w.product_id===next[i].product_id&&(w.id||null)===(next[i].id||null));
              return same?l:next;
            });
          }
        }catch{/* chup-chaap: purani haalat bani rehti hai */}
      }
      if(!alertBusyRef.current.size){
        try{
          const {data,error}=await supabase.from('price_alerts').select('product_id').eq('user_id',uid);
          if(!cancelled&&!error&&currentUidRef.current===uid){
            priceAlertsOwnerRef.current=uid;
            const ids=(data||[]).map(d=>d.product_id);
            setPriceAlerts(l=>l.length===ids.length&&l.every(id=>ids.includes(id))?l:ids);
          }
        }catch{/* chup-chaap: purani haalat bani rehti hai */}
      }
    };
    document.addEventListener('visibilitychange',onVisible);
    return()=>{cancelled=true;document.removeEventListener('visibilitychange',onVisible);};
  },[user]);
  const toggleAlert=async p=>{
    if(!user){openLogin();showToast('Price alerts ke liye login karein 🔐');return;}
    const id=p.id||p;
    if(alertBusyRef.current.has(id))return;
    alertBusyRef.current.add(id);
    const uid=user.uid;
    const has=priceAlerts.includes(id);
    try{
    if(has){
      const {error}=await supabase.from('price_alerts').delete().eq('user_id',uid).eq('product_id',id);
      if(currentUidRef.current!==uid)return; // account badal gaya — purana bell result nayi screen par nahi
      if(!error){priceAlertsOwnerRef.current=uid;setPriceAlerts(l=>l.filter(x=>x!==id));showToast('Price alert band — hata diya 🔕');}
      else showToast('Alert update nahi hua — dobara try karein');
    }else{
      const {error}=await supabase.from('price_alerts').insert({user_id:uid,product_id:id});
      if(currentUidRef.current!==uid)return;
      if(!error){priceAlertsOwnerRef.current=uid;setPriceAlerts(l=>l.includes(id)?l:[...l,id]);showToast('Price drop / back-in-stock par notify karenge 🔔');}
      // 23505 = pehle se alert hai (double-tap race) — state sync karo, fail mat mano
      else if(error&&error.code==='23505'){priceAlertsOwnerRef.current=uid;setPriceAlerts(l=>l.includes(id)?l:[...l,id]);showToast('Price drop / back-in-stock par notify karenge 🔔');}
      else showToast('Alert update nahi hua — dobara try karein');
    }
    }catch{if(currentUidRef.current===uid)showToast('Alert update nahi hua — internet check karke dobara try karein');}
    finally{alertBusyRef.current.delete(id);}
  };

  // ── Save for Later (cart drawer): item cart se nikal kar wishlist me ──
  const saveForLater=async item=>{
    // Double-tap guard hi nahi tha — logged-in insert chalte samay item
    // cart mein hi rehta hai aur button chalu rehta hai, isliye doosra
    // tap doosra wishlist insert bhej kar duplicate row bana deta tha
    // (heart toggle wala hi masla). Wahi per-product ref guard yahan bhi
    // hai, taaki heart aur Save for Later ek saath bhi duplicate na
    // banayein; dusre product ka save is dauraan bhi chalega. Ek hi
    // product ke dusre pack ka tap is dauraan rukega — woh pack cart
    // mein rahega, customer phir tap kar sakta hai.
    if(wishlistBusyRef.current.has(item.id))return;
    wishlistBusyRef.current.add(item.id);
    // BUG FIX: try/catch nahi tha — wishlist insert ya cart remove par
    // network exception aaye to chup-chaap kuch nahi hota tha, customer ko
    // pata hi nahi chalta tha ki save fail hua. Guest localStorage fail
    // (quota/private mode) par bhi success toast aakar item cart se nikal
    // jaata tha aur refresh par wishlist se gayab ho jaata tha.
    let saved=false;
    const uid=user?.uid||null;
    try{
    if(!user){
      // #18 fix: guest ke liye wishlist localStorage mein
      const g=loadGuestWishlist();
      if(!g.includes(item.id)){
        try{ localStorage.setItem('rk_guest_wishlist',JSON.stringify([...g,item.id])); }
        catch{ showToast('Wishlist mein save nahi hua — item cart mein hi hai, dobara try karein'); return; }
        setWishlist(l=>l.some(w=>w.product_id===item.id)?l:[...l,{product_id:item.id}]);
      }
      saved=true;
      if(window.RKCart)await window.RKCart.removeFromCart(item.id,item.k||item.id);
      showToast('Cart se nikal kar wishlist mein save ho gaya 🔖');
      return;
    }
    const existing=wishlist.find(w=>w.product_id===item.id);
    if(existing){
      saved=true;
      if(window.RKCart)await window.RKCart.removeFromCart(item.id,item.k||item.id);
      showToast('Cart se nikal kar wishlist mein save ho gaya 🔖');
      return;
    }
    const {data,error}=await supabase.from('wishlist').insert({
      user_id:uid,product_id:item.id,name:item.name,unit:item.unit,
      price:item.price,emoji:item.e||null,category:item.cat||null,
      // Save for Later se wishlist me jane par image bhi store karo
      image:item.image||null,
    }).select();
    // Account badal gaya (logout/dusra login) to purana result nayi screen
    // par mat lagao aur naye account ke cart se wahi item mat hatao —
    // wishlist save purane account mein ho chuka hai, uska cart item
    // agle login par existing-wishlist raaste se nikal jaayega.
    if(currentUidRef.current!==uid)return;
    if(!error&&data&&data[0]){
      saved=true;
      setWishlist(l=>l.some(w=>w.product_id===item.id)?l:[...l,data[0]]);
      if(window.RKCart)await window.RKCart.removeFromCart(item.id,item.k||item.id);
      showToast('Cart se nikal kar wishlist mein save ho gaya 🔖');
    }else{
      showToast('Wishlist mein save nahi hua — dobara try karein');
    }
    }catch{
      if(uid&&currentUidRef.current!==uid)return; // purane account ka toast nayi screen par nahi
      showToast(saved
        ?'Wishlist mein save ho gaya, lekin cart se nikalna confirm nahi hua — page refresh karke check karein'
        :'Wishlist mein save nahi hua — internet check karke dobara try karein');
    }finally{wishlistBusyRef.current.delete(item.id);}
  };

  // Frontend-only stock guard: prevents qty from exceeding available stock when known.
  // Bug fix #1: when no explicit stockLimit is passed (as from the cart drawer's '+'
  // button), fall back to looking up the known stock_quantity for that product id so the
  // same guard applies everywhere quantity can be changed, not just on product cards/PDP.
  const updQty=(id,d,stockLimit,k)=>{
    const key=k||id;
    // Multi-unit: line key me variant ho to us variant ka stock limit (taaki
    // create_order ke variant stock check ke saath consistent rahe).
    let varStock;
    if(key&&String(key).includes('::')){
      const variant=String(key).split('::')[1];
      const prod=productById.current[id];
      if(prod&&Array.isArray(prod.units)){
        const u=prod.units.find(x=>x.label===variant);
        varStock=typeof u?.stock==='number'?u.stock:undefined;
      }
    }
    const limit=typeof stockLimit==='number'?stockLimit:(typeof varStock==='number'?varStock:productById.current[id]?.stock_quantity);
    if(d>0&&typeof limit==='number'){
      const existing=cart.find(i=>(i.k||i.id)===key);
      if(existing&&existing.qty>=limit){
        showToast(`Sirf ${limit} stock mein hai`);
        return;
      }
    }
    if(window.RKCart)window.RKCart.updateQuantity(id,d,key);
    else setCart(prev=>prev.map(i=>(i.k||i.id)===key?{...i,qty:i.qty+d}:i).filter(i=>i.qty>0));
  };

  // Flag wali chhupi cart line customer ko drawer/checkout/ginti kahin
  // na dikhe (purana guest cart pada ho tab bhi); role wale ko sab dikhe.
  const visibleCart=canSeeAdminOnly()?cart:cart.filter(i=>!i.admin_only);
  const total=visibleCart.reduce((s,i)=>s+(i.price||0)*(i.qty||1),0);
  const count=visibleCart.reduce((s,i)=>s+(i.qty||1),0);

  // Module 7: auth is now an in-place modal instead of a full navigation to
  // login.html/signup.html. `rk_redirect` sessionStorage + the existing
  // `useEffect(()=>{...},[user])` above (unchanged) still does the actual
  // "land on checkout after login" redirect once `user` updates via the
  // existing onAuthStateChange listener — this just decides when to show it.
  const [authModal,setAuthModal]=useState(null); // null | 'login' | 'signup'
  const openLogin=()=>setAuthModal('login');
  const openLoginForCheckout=()=>{try{sessionStorage.setItem('rk_redirect','checkout');}catch(e){/* storage band ho to bhi login modal khule */}setAuthModal('login');};

  // Keyboard shortcut: Ctrl/Cmd+K ya '/' dabane par search box par focus
  // (desktop customer ko har baar mouse se search dhoondhna padta tha —
  // badi dukaanon wala ye aam shortcut yahan tha hi nahi). Kisi input/
  // textarea/select/contentEditable mein type karte waqt (assistant chat,
  // coupon, naam-pata sab) shortcut bilkul nahi chalega taaki likha hua
  // kaam na bigde; cart/filter/login overlay khula ho ya checkout/detail
  // jaisi search-locked page ho tab bhi nahi. Dikh raha wala hi input
  // chuna jaata hai (desktop/mobile dono DOM mein hain, ek chhupa hota
  // hai), aur purana search likha ho to select ho jaata hai taaki seedha
  // naya naam type ho sake.
  useEffect(()=>{
    if(searchDisabled||cartOpen||filterDrawerOpen||authModal)return;
    const h=e=>{
      const isK=(e.ctrlKey||e.metaKey)&&!e.altKey&&String(e.key).toLowerCase()==='k';
      const isSlash=e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey;
      if(!isK&&!isSlash)return;
      const t=e.target;
      const tag=t&&t.tagName;
      const inSearch=t===desktopSearchRef.current||t===mobileSearchRef.current;
      if(!inSearch&&(t?.isContentEditable||tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'))return;
      const input=[desktopSearchRef.current,mobileSearchRef.current].find(el=>el&&el.getClientRects().length);
      if(!input)return;
      e.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener('keydown',h);
    return()=>window.removeEventListener('keydown',h);
  },[searchDisabled,cartOpen,filterDrawerOpen,authModal]);

  const goToCheckout=()=>{setCartOpen(false);if(user)setPage('checkout');else openLoginForCheckout();};

  // Android/browser Back button: overlay (login modal, cart drawer,
  // filter sheet) ya product detail khula ho to Back dabane par customer
  // seedha site se bahar / pichli site par chala jaata tha, kyunki ye
  // sab sirf React state the — history mein inki koi entry thi hi nahi.
  // Har khuli parat ke liye history mein ek entry (wahi URL) jod do:
  // Back dabane par browser woh entry khaata hai aur popstate par sabse
  // upar wali parat band ho jaati hai (login > cart > filter > detail,
  // screen par upar dikhne ka wahi kram). Parat screen ke button/Esc se
  // band ho to uski entry history.go se kha lo, warna agla Back khaali
  // jaata; us go ka popstate suppress hota hai. Cart se guest-checkout
  // par login khulna parat-badlaav hai (ginti wahi), entry wahi rehti
  // hai. Detail ke andar related product khulne par bhi ginti wahi —
  // Back asal list par le jaata hai, "Wapas Jao" jaisa hi. Checkout/
  // success par ye nahi lagta (form/order ki haalat Back se na bigde).
  // Har entry ki apni pehchan (rkBackId) hai, Account page jaisi:
  // detail+cart khula ho, cart button se band karke customer Forward
  // dabaa de to woh band cart ki entry par aa jaata tha aur pehchan
  // na hone se handler use Back samajhkar khula detail bhi band kar
  // deta tha. Ab jis entry par pahunche uski pehchan zinda entryon
  // mein na ho to woh Forward hai — wapas laut jao, parat band nahi.
  const backPushedRef=useRef(0);
  const backSuppressRef=useRef(0);
  const backSeqRef=useRef(0);
  const backIdsRef=useRef([]);
  const backOpenRef=useRef({auth:false,cart:false,filter:false,detail:false,detailFrom:'shop'});
  const backLayers=(authModal?1:0)+(cartOpen?1:0)+(filterDrawerOpen?1:0)+(page==='detail'?1:0);
  useEffect(()=>{
    backOpenRef.current={auth:!!authModal,cart:cartOpen,filter:filterDrawerOpen,detail:page==='detail',detailFrom};
    if(backLayers>backPushedRef.current){
      try{
        for(let i=backPushedRef.current;i<backLayers;i++){
          const id=++backSeqRef.current;
          window.history.pushState({...(window.history.state||{}),rkBack:1,rkBackId:id},'',window.location.pathname+window.location.search+window.location.hash);
          backIdsRef.current.push(id);
        }
        backPushedRef.current=backLayers;
      }catch(e){/* history band ho to overlay pehle jaisa hi chalega */}
    }else if(backLayers<backPushedRef.current){
      const n=backPushedRef.current-backLayers;
      backPushedRef.current=backLayers;
      backIdsRef.current.length=Math.max(0,backIdsRef.current.length-n);
      backSuppressRef.current+=1;
      try{window.history.go(-n);}catch(e){backSuppressRef.current-=1;}
    }
  },[backLayers,authModal,cartOpen,filterDrawerOpen,page,detailFrom]);
  useEffect(()=>{
    const h=e=>{
      if(backSuppressRef.current>0){backSuppressRef.current-=1;return;}
      const o=backOpenRef.current;
      const open=(o.auth?1:0)+(o.cart?1:0)+(o.filter?1:0)+(o.detail?1:0);
      const landId=e.state?e.state.rkBackId:null;
      if(landId!=null&&!backIdsRef.current.includes(landId)){
        // Forward dabakar band ho chuki parat ki entry par aaye hain —
        // wapas laut jao, khuli parat band mat karo. Warna woh entry
        // khaali padi rehti aur agla Back bina kuch band kiye khaali
        // jaata, ya khula detail/cart galti se band ho jaata.
        backSuppressRef.current+=1;
        try{window.history.go(-1);}catch(err){backSuppressRef.current-=1;}
        return;
      }
      if(open===0){
        // Purani (bina-pehchan wali) band entry par Forward se aaye
        // hon to bhi wapas laut jao.
        if(e.state&&e.state.rkBack){
          backSuppressRef.current+=1;
          try{window.history.go(-1);}catch(err){backSuppressRef.current-=1;}
        }
        return;
      }
      // Browser ne ek entry kha li hai; manager effect ko dobara go
      // na karna pade isliye ginti yahin ghata do.
      backPushedRef.current=Math.max(0,backPushedRef.current-1);
      backIdsRef.current.pop();
      if(o.auth)setAuthModal(null);
      else if(o.cart)setCartOpen(false);
      else if(o.filter)setFilterDrawerOpen(false);
      else if(o.detail){detailBackRef.current=true;setPage(o.detailFrom);}
    };
    window.addEventListener('popstate',h);
    return()=>window.removeEventListener('popstate',h);
  },[]);

  const openDetail=p=>{
    if(isAdminOnlyProduct(p)&&!canSeeAdminOnly()){showToast('Ye product ab available nahi hai 🙏');return;}
    // Sirf pehli baar origin yaad karo — detail ke andar related product
    // kholne par origin/scroll wahi purani list ka rahe.
    if(page!=='detail'){const from=(page==='home'||page==='shop')?page:'shop';setDetailFrom(from);detailScrollRef.current={page:from,y:window.scrollY};}
    setDetailProduct(p);setPage('detail');
  };

  // Home ke generic "See All" (Deals/Featured/Best Sellers/New Arrivals/
  // categories) saare products dikhane ke liye hain — pehle sirf
  // setPage('shop') hota tha, isliye purani category/search lagi reh jaati
  // thi (jaise "milk" search karke home aao, phir See All dabao to shop
  // mein phir wahi milk results, saare products nahi). #shop hash wala
  // hi niyam: category All, search saaf, page 1.
  const goShopAll=()=>{setActiveCatId('all');setSearch('');setShopPage(1);setPage('shop');};

  // "All" virtual category
  const allCats=[{id:'all',name:'All',image_url:null,icon_emoji:'🛍️',slug:'all'},...cats];

  // BUG FIX: admin ke Banners page mein "Link URL" field save hota tha, par customer
  // site par banner click hamesha generic "shop" page kholta tha — link_url kabhi
  // padha hi nahi jaata tha. Ab is_url ko resolve karte hain:
  //  • "/category/<slug>"  → us category ke products dikhao
  //  • pura URL (http/https) → naye tab mein wahi page kholo
  //  • blank ya unresolved  → fallback: generic shop page
  const handleBannerClick=useCallback((b)=>{
    const link=(b?.link_url||'').trim();
    if(!link){setActiveCatId('all');setSearch('');setPage('shop');setShopPage(1);return;}
    // Admin aksar apni hi site ka poora URL paste kar deta hai
    // (https://rkgrocerymart.vercel.app/category/dairy) — pehle wo naye
    // tab mein poori site dobara kholta tha. Apni site ka URL ho to uska
    // path nikaal kar andar hi resolve karo; bahari URL pehle jaisa naya tab.
    let path=link;
    if(/^https?:\/\//i.test(link)){
      try{
        const u=new URL(link);
        // noreferrer bhi: bahari site ko hamare page ka pata (Referer)
        // na mile — footer social link aur assistant WhatsApp link par
        // ye pehle se tha, sirf banner wala rasta bacha tha.
        if(u.hostname!==window.location.hostname){window.open(link,'_blank','noopener,noreferrer');return;}
        path=u.pathname;
      }catch(e){window.open(link,'_blank','noopener,noreferrer');return;}
    }
    // Query/hash wala link ("/category/dairy?ref=banner") aur bade akshar
    // wala slug ("/category/Dairy") pehle match hi nahi hota tha aur banner
    // generic shop khol deta tha. Ab path ka pehla hissa, case-insensitive
    // slug, aur slug na ho to category ke naam se bhi match hota hai.
    const catMatch=path.match(/^\/?category\/([^/?#]+)\/?(?:[?#].*)?$/i);
    if(catMatch){
      let key=catMatch[1];
      try{key=decodeURIComponent(key);}catch(e){/* kharab encoding — jaisa hai waisa */}
      const norm=s=>String(s||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
      const found=norm(key)?cats.find(c=>String(c.id)===key||norm(c.slug)===norm(key)||norm(c.name)===norm(key)):null;
      if(found){setActiveCatId(found.id);setPage('shop');setShopPage(1);setSearch('');return;}
    }
    // Unrecognised path — safe fallback so the click never feels broken.
    // Generic shop hai, isliye purani category/search saaf (See All jaisa).
    setActiveCatId('all');setSearch('');setPage('shop');setShopPage(1);
  },[cats]);

  // HeroBanner & CategoryRail → hoisted to module level (Module 13: scroll-reset fix).

  // ProductRail & DesktopSidebar → hoisted to module level (Module 13).

  // Footer & HomeContent → hoisted to module level (Module 13).

  // DesktopShop → hoisted to module level (Module 13).

  // rk-min-h-screen (tailwind.css): mobile address bar ke saath asal height, purane browser par 100vh fallback.
  return(
    <div className="rk-min-h-screen" style={{background:'var(--page-bg)'}}>
      {/* A11y skip link: keyboard/screen-reader user Tab dabate hi header
          paar karke seedha main content par ja sake (sirf focus par dikhta
          hai, .rk-skip-link CSS tailwind.css mein hai). */}
      <a href="#main-content" className="rk-skip-link">Seedha main content par jayein</a>
      {/* ── HEADER (Module 2: unified Tailwind header, same look on mobile+desktop
           as the new design — replaces the old separate desktop-header/.header
           blocks). All state/handlers below are UNCHANGED from before: setPage,
           showToast, search/setSearch/setShopPage, isPWA, user,
           openLogin (Module 7: opens AuthModal in place of the old goLogin
           full-page nav), setCartOpen, count. desktopHeaderRef stays attached so the
           --header-h ResizeObserver (used by the desktop sidebar's sticky
           offset) keeps working. */}
      <header className="sticky top-0 z-50" ref={desktopHeaderRef}
        style={{background:'var(--card-bg)',boxShadow:'0 2px 12px rgba(0,0,0,0.06)'}}>
        <div className="max-w-site mx-auto px-4 md:px-8 pt-3 md:pt-4 pb-3">
          <div className="flex items-center justify-between gap-3 md:gap-6">
            {/* Logo + location */}
            <div className="min-w-0">
              {/* aria-label isliye: bina iske button ka naam content se banta hai — shop naam ke saath neeche wali tagline ("Delivery in 5 minutes") bhi naam mein ghus jaati thi, screen reader poora naam+tagline bolta tha aur voice-control se "RK Grocery Mart" bolkar dabana mushkil hota tha. Ab naam sirf shop naam + home hai; dikhna bilkul waisa hi. */}
              <button onClick={()=>setPage('home')} aria-label={`${shopSettings.shop_name||'RK Grocery Mart'} — home`} className="relative flex items-center gap-2 text-left after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 md:after:inset-y-0" style={{background:'none'}}>
                <SafeImg src={shopSettings.logo_url||'/icons/rk-logo.svg'} fallbackSrc="/icons/rk-logo.svg" alt="" width={36} height={36} thumbWidth={128} className="w-9 h-9 md:w-10 md:h-10 rounded-xl flex-shrink-0"/>
                <span className="flex flex-col min-w-0">
                  <span className="text-[13px] sm:text-base md:text-lg font-extrabold font-poppins leading-none truncate" style={{color:'var(--dark)'}}><MultiColorName name={shopSettings.shop_name||'RK Grocery Mart'}/></span>
                  <span className="text-[8px] sm:text-[9px] md:text-[10px] font-poppins font-extrabold mt-0.5 truncate" style={{color:'var(--dark)'}}>{shopSettings.footer_text||(<><span>Delivery in </span><span style={{color:'var(--primary)',fontWeight:900}}>5 minutes</span></>)}</span>
                </span>
              </button>
            </div>

            {/* Search — desktop only, center (mobile gets a full-width row below).
                Input par outline-none hai aur box par focus ka koi nishan nahi tha —
                keyboard se Tab karke aane par pata hi nahi chalta tha search chuna
                gaya hai. Ab dono (desktop+mobile) box par focus-within ring hai,
                baaki inputs wala hi brand red. Bina focus ke dikhna bilkul waisa hi. */}
            <div className="hidden md:block flex-1 max-w-xl mx-auto">
              <div className="search-box w-full flex items-center gap-3 rounded-2xl p-2.5 focus-within:ring-2 focus-within:ring-[var(--primary)]"
                style={{background:'var(--light)',border:'1.5px solid color-mix(in srgb,var(--dark) 38%,var(--border))',opacity:searchDisabled?0.5:1}}>
                <Search aria-hidden="true" size={18} style={{color:'var(--gray)'}} className="flex-shrink-0"/>
                <input type="search" maxLength={100} ref={desktopSearchRef} name="search" enterKeyHint="search" aria-label="Products search karein" aria-keyshortcuts="Control+K Meta+K" title="Search (Ctrl+K)" placeholder="Search groceries, snacks, dairy..." value={search} readOnly={searchDisabled}
                  spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
                  onClick={()=>{if(searchDisabled)showToast('Pehle yeh kaam poora karein 🙏');}}
                  onKeyDown={e=>{if(e.key==='Escape'&&search&&!searchDisabled){e.preventDefault();clearSearch(desktopSearchRef);}}}
                  onChange={e=>onSearchChange(e.target.value)}
                  className="search-input flex-1 bg-transparent text-sm font-poppins outline-none" style={{color:'var(--dark)'}}/>
                {search&&!searchDisabled&&<button type="button" aria-label="Search saaf karein" onClick={()=>clearSearch(desktopSearchRef)} className="relative flex-shrink-0 flex items-center justify-center min-w-8 min-h-8 -my-1 rounded-full after:absolute after:content-[''] after:-inset-1" style={{color:'#A0AEC0',background:'none'}}><span aria-hidden="true">✕</span></button>}
              </div>
            </div>

            {/* Right actions */}
            <div className="flex items-center gap-2 flex-shrink-0">
              {!isPWA&&(
                <button onClick={()=>openAppDownload(showToast)}
                  className="relative hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold font-poppins whitespace-nowrap after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0"
                  style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>
                  <Download aria-hidden="true" size={14}/> Get App
                </button>
              )}

              {/* Cart total header/bottom-nav par bhi drawer wala hi round number: decimal daam par bina round ke float kachra (₹79.99×3 = ₹239.96999999999997) dikhta tha aur drawer ke ₹240 se alag bhi tha. */}
              <button onClick={()=>setCartOpen(true)} aria-haspopup="dialog" aria-expanded={cartOpen} aria-label={count?`Cart, ${count} items, ₹${total.toFixed(0)}`:'Cart is empty'}
                className="relative flex items-center gap-1.5 px-3 h-9 rounded-xl text-white font-poppins font-bold text-sm after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0"
                style={{background:`linear-gradient(135deg, var(--primary), var(--primary-dark))`, boxShadow:'0 4px 12px rgba(211,47,47,0.3)',color:'var(--on-primary)'}}>
                <ShoppingCart aria-hidden="true" size={17}/>
                <span className="hidden md:inline">Cart</span>
                {count>0&&<span className="hidden lg:inline text-[10px] font-semibold opacity-90 border-l border-white/25 pl-1.5">₹{total.toFixed(0)}</span>}
                {count>0&&<span className="absolute -top-1.5 -right-1.5 w-4 h-4 text-[9px] font-bold rounded-full flex items-center justify-center font-poppins" style={{background:'var(--accent-pink)',color:'#fff'}}>{count>9?'9+':count}</span>}
              </button>

              {user?
                <button onClick={()=>window.location.href='account.html'} aria-label="Account"
                  className="relative flex items-center gap-1.5 h-9 px-2.5 rounded-xl font-poppins font-bold text-xs after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0"
                  style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>
                  <User aria-hidden="true" size={16}/> <span className="max-w-[64px] truncate">{user.name.split(' ')[0]}</span>
                </button>
                :<button onClick={openLogin} aria-haspopup="dialog" aria-expanded={!!authModal} className="relative flex items-center gap-1.5 h-9 px-3 rounded-xl font-poppins font-bold text-xs text-white after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0"
                  style={{background:'var(--primary-dark)'}}>
                  <User aria-hidden="true" size={16}/> Login
                </button>
              }
            </div>
          </div>

          {/* Mobile search — full width row below logo/actions */}
          <div className="md:hidden w-full mt-3">
            <div className="search-box w-full flex items-center gap-3 rounded-2xl p-3 focus-within:ring-2 focus-within:ring-[var(--primary)]"
              style={{background:'var(--light)',border:'1.5px solid color-mix(in srgb,var(--dark) 38%,var(--border))',opacity:searchDisabled?0.5:1}}>
              <Search aria-hidden="true" size={16} style={{color:'var(--gray)'}} className="flex-shrink-0"/>
              <input type="search" maxLength={100} ref={mobileSearchRef} name="search" enterKeyHint="search" aria-label="Products search karein" aria-keyshortcuts="Control+K Meta+K" title="Search (Ctrl+K)" placeholder="Search groceries, snacks, dairy..." value={search} readOnly={searchDisabled}
                spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
                onClick={()=>{if(searchDisabled)showToast('Pehle yeh kaam poora karein 🙏');}}
                onKeyDown={e=>{if(e.key==='Escape'&&search&&!searchDisabled){e.preventDefault();clearSearch(mobileSearchRef);}}}
                onChange={e=>onSearchChange(e.target.value)}
                className="search-input flex-1 bg-transparent text-sm font-poppins outline-none" style={{color:'var(--dark)',fontSize:16}}/>
              {search&&!searchDisabled&&<button type="button" aria-label="Search saaf karein" onClick={()=>clearSearch(mobileSearchRef)} className="relative flex-shrink-0 flex items-center justify-center min-w-9 min-h-9 -my-1.5 rounded-full after:absolute after:content-[''] after:-inset-1" style={{color:'#A0AEC0',background:'none'}}><span aria-hidden="true">✕</span></button>}
            </div>
          </div>
        </div>
      </header>
      {/* Ticker */}
      <div className="ticker">
        <div className="ticker-track">
          {(()=>{
            const items=shopSettings.announcement
              ?[shopSettings.announcement,shopSettings.announcement]
              :[...TICKER,...TICKER]
                .map(t=>t.includes('{min_order}')
                  ?(shopSettings.min_order?t.replace('{min_order}',shopSettings.min_order):null)
                  :t)
                .filter(Boolean);
            // Dusri copy sirf loop ke liye hai — screen reader use dobara na padhe.
            // Separator '✦' kuch fonts mein box (toota glyph) dikhta tha, isliye '•'.
            const half=items.length/2;
            return items.map((t,i)=><span key={i} className="ticker-item" aria-hidden={i>=half||undefined}><span aria-hidden="true">• </span>{t}</span>);
          })()}
        </div>
      </div>

      {/* A quiet service-proof strip gives shoppers the reassurance they need
          before browsing, without competing with the promotional ticker. */}
      <div style={{background:'var(--card-bg)',borderBottom:'1px solid var(--border)'}}>
        <div className="max-w-site mx-auto px-2 md:px-8 py-2 flex items-center justify-center gap-x-2 md:gap-x-7 flex-nowrap text-[9px] md:text-[11px] font-semibold font-poppins" style={{color:'var(--gray)'}}>
          <span className="flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden="true">⚡</span> Fast local delivery</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden="true">🥬</span> Freshness checked</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap"><ShieldCheck aria-hidden="true" size={13} style={{color:'var(--primary)'}}/> Secure payments</span>
        </div>
      </div>

      <main className="page-pad" id="main-content" tabIndex={-1}>
        {/* A11y: single document h1 — screen readers ke liye page ka main heading
             (logo button visual heading hai; h1 visually hidden rahta hai).
             Info pages (About/Privacy/Terms/Shipping) aur product detail ka apna
             visible h1 hai, wahan ye hidden h1 duplicate ho jaata tha — sirf
             bina-h1 wale pages (home/shop/checkout/success) par dikhao. */}
        {!['about','privacy','terms','shipping'].includes(page)&&!(page==='detail'&&detailProduct)&&(
          <h1 className="sr-only">{shopSettings.shop_name||'RK Grocery Mart'} — online grocery store</h1>
        )}

        {/* ── HOME (Module 3: single unified Tailwind homepage, no more
             separate mobile/desktop markup — see HomeContent above) ── */}
        {page==='home'&&<HomeContent
          homepageSections={homepageSections}
          banners={banners} bannersLoading={bannersLoading}
          bannerIdx={bannerIdx} setBannerIdx={setBannerIdx}
          bannerWrapRef={bannerWrapRef} bannerHeroRef={bannerHeroRef} handleBannerClick={handleBannerClick}
          homeSections={homeSections} homeLoading={homeLoading}
          cart={cart} addToCart={addToCart} updQty={updQty} onDetail={openDetail}
          cats={cats} catsLoading={catsLoading} catEmoji={catEmoji}
          sectionProds={sectionProds} sectionProdsReady={sectionProdsReady} sectionProdsError={sectionProdsError} onRetrySectionProds={retrySectionProds} featLoading={featLoading} featuredProds={featuredProds}
          dbReviews={dbReviews} dbReviewStats={dbReviewStats} reviewsLoading={reviewsLoading} shopSettings={shopSettings} showToast={showToast}
          setPage={setPage} onSeeAllShop={goShopAll}
          onPickCategory={(id)=>{setActiveCatId(id);setPage('shop');setShopPage(1);setSearch('');}}
          wishlistIds={wishlistIds} onWishlist={toggleWishlist}
          adStrips={adStrips} onAdClick={handleAdClick}
        />}
        {page==='about'&&<InfoPage title="About Us" activeKey="about" onNav={setPage}
          subtitle="Hamari kahani, hamara mission aur har order ke saath nibhaye jaane wale vaade."
          body={shopSettings.about_text} fallback={<AboutBody s={shopSettings} pc={catCounts.all||0} cc={cats.length}/>}>
          <div className="mt-6 md:mt-8"><Footer shopSettings={shopSettings} onNav={setPage}/></div>
        </InfoPage>}
        {page==='privacy'&&<InfoPage title="Privacy Policy" activeKey="privacy" onNav={setPage}
          subtitle="Aapki jaankari hamari zimmedari hai — hum kya lete hain, kaise use karte hain aur kaise surakshit rakhte hain."
          body={shopSettings.privacy_policy} fallback={<PrivacyBody s={shopSettings}/>}>
          <div className="mt-6 md:mt-8"><Footer shopSettings={shopSettings} onNav={setPage}/></div>
        </InfoPage>}
        {page==='terms'&&<InfoPage title="Terms & Conditions" activeKey="terms" onNav={setPage}
          subtitle="Orders, payments, delivery aur returns — RK Grocery Mart se shopping ke saare niyam, saaf-saaf."
          body={shopSettings.terms_text} fallback={<TermsBody s={shopSettings}/>}>
          <div className="mt-6 md:mt-8"><Footer shopSettings={shopSettings} onNav={setPage}/></div>
        </InfoPage>}
        {page==='shipping'&&<InfoPage title="Delivery & Shipping" activeKey="shipping" onNav={setPage}
          subtitle="Delivery ka samay, charges, tracking aur refund — sab kuch saaf-saaf samjhaya gaya hai."
          body={shopSettings.shipping_rules} fallback={<ShippingBody s={shopSettings}/>}>
          <div className="mt-6 md:mt-8"><Footer shopSettings={shopSettings} onNav={setPage}/></div>
        </InfoPage>}

        {/* ── SHOP ── */}
        {page==='shop'&&(
          <>
            <div className="d-view"><DesktopShop
              allCats={allCats} activeCatId={activeCatId} catEmoji={catEmoji} catCounts={catCounts}
              visibleShopProds={visibleShopProds} shopIsLoading={shopIsLoading} shopError={shopError} onRetryShop={retryShop}
              isSearchActive={isSearchActive} searchTotal={searchProductTotal} searchCardTotal={sortedShopProds.length} searchHasMore={searchHasMore} searchLimit={searchLimit} onSearchMore={()=>setSearchLimit(l=>l+40)} shopTotal={shopProductTotal}
              inStockOnly={inStockOnly} setInStockOnly={toggleInStockOnly} search={search}
              sortBy={sortBy} setSortBy={changeSort}
              cart={cart} addToCart={addToCart} updQty={updQty} onDetail={openDetail}
              totalPages={totalPages} shopPage={shopPage} setShopPage={setShopPage}
              onSidebarPick={(id)=>{setActiveCatId(id);setShopPage(1);setSearch('');}}
              onShowAll={()=>{setActiveCatId('all');clearSearch(desktopSearchRef);}}
              wishlistIds={wishlistIds} onWishlist={toggleWishlist}
            /></div>
            <div className="m-view">
              <div className="px-2 pt-3" style={{background:'var(--card-bg)'}}>
                {/* BUG FIX: labelClass me line-clamp-1 tha — "Dairy Products & Milk"
                    jaise lambi category names cut ho jaate the (… dikhta tha). Ab koi
                    clamp nahi — naam pura wrap hokar dikhta hai, user ko koi problem nahi. */}
                <CategoryRail cats={allCats} catsLoading={catsLoading} activeCatId={activeCatId} catEmoji={catEmoji} fadeColor="var(--card-bg)" tileClass="w-[68px]" labelClass="text-[10px] leading-tight" onClick={id=>{setActiveCatId(id);setShopPage(1);setSearch('');}}/>
              </div>
              <div className="px-2 pt-3 pb-2" style={{background:'var(--card-bg)'}}>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="min-w-0">
                    <div className="font-extrabold font-poppins text-sm" style={{color:'var(--dark)'}} role="status" aria-live="polite">
                      {shopIsLoading?'Loading…':(shopError&&visibleShopProds.length===0?'Products load nahi hue':(inStockOnly?`${isSearchActive?searchProductTotal:shopProductTotal} in stock`:`${isSearchActive?searchProductTotal:shopProductTotal} products`))}
                    </div>
                    <div className="text-[11px] font-poppins truncate" style={{color:'var(--gray)'}}>{allCats.find(c=>c.id===activeCatId)?.name||'All'}{search?` • "${search}"`:''}</div>
                  </div>
                  <button onClick={()=>setFilterDrawerOpen(true)} aria-haspopup="dialog" aria-expanded={filterDrawerOpen}
                    className="flex-shrink-0 flex items-center gap-1.5 text-xs font-bold font-poppins rounded-xl px-3 py-2"
                    style={{border:'1.5px solid var(--border)',background:(sortBy!=='default'||inStockOnly)?'var(--primary-light)':'transparent',color:(sortBy!=='default'||inStockOnly)?'var(--primary-dark)':'var(--dark)'}}>
                    <SlidersHorizontal aria-hidden="true" size={14}/> Filters
                  </button>
                </div>
                {shopIsLoading
                  ?<div className="grid grid-cols-2 gap-2.5" aria-busy="true" aria-label="Products load ho rahe hain"><span className="sr-only" role="status" aria-live="polite">Products load ho rahe hain…</span>{[...Array(6)].map((_,i)=><SkelCard key={i}/>)}</div>
                  :<>
                    {visibleShopProds.length>0
                      ?<div className="grid grid-cols-2 gap-2.5">
                        {visibleShopProds.map(p=><PCard key={p._cardKey||p.id} p={p} cart={cart} addToCart={addToCart} updQty={updQty} onDetail={openDetail} wishlistIds={wishlistIds} onWishlist={toggleWishlist}/>)}
                      </div>
                      :shopError
                        ?<div className="text-center py-10">
                          <div style={{fontSize:'3rem'}} aria-hidden="true">📡</div>
                          <p className="mt-2 text-[0.88rem] font-semibold font-poppins" style={{color:'var(--gray)'}}>Products load nahi hue — internet check karke dobara try karein</p>
                          <button onClick={retryShop} className="text-xs font-bold font-poppins mt-3 px-4 py-2 rounded-xl text-white" style={{background:'var(--primary-dark)'}}>Dobara try karein</button>
                        </div>
                        :<div className="text-center py-10">
                          <div style={{fontSize:'3rem'}} aria-hidden="true">🔍</div>
                          <p className="mt-2 text-[0.88rem] font-semibold font-poppins" style={{color:'var(--gray)'}}>Koi product nahi mila</p>
                          {(search||activeCatId!=='all')&&<div><button onClick={()=>{setActiveCatId('all');clearSearch(mobileSearchRef);}} className="text-xs font-bold font-poppins mt-3 px-4 py-2 rounded-xl text-white" style={{background:'var(--primary-dark)'}}>Saare products dekhein</button></div>}
                          {inStockOnly&&<div><button onClick={()=>toggleInStockOnly(false)} className="text-xs font-bold font-poppins mt-2" style={{color:'var(--primary)'}}>"In stock only" filter hataayein</button></div>}
                        </div>
                    }
                  </>
                }
                {/* Desktop wala hi niyam: aakhiri click par button gayab
                    nahi hoga, faded aria-disabled "Saare results" dikhega
                    taaki keyboard focus body par na gire. */}
                {isSearchActive&&(searchHasMore||searchLimit>40)&&(
                  <div className="flex justify-center py-3">
                    <button onClick={()=>{if(searchHasMore)setSearchLimit(l=>l+40);}} aria-disabled={!searchHasMore} className={`text-xs font-bold font-poppins px-4 py-2.5 rounded-xl ${searchHasMore?'':'opacity-40'}`} style={{border:'1.5px solid var(--primary-dark)',color:'var(--primary-dark)',background:'transparent',minHeight:40}}>{searchHasMore?<><span aria-hidden="true">⬇️</span> Aur results dikhayein ({visibleShopProds.length} of {sortedShopProds.length})</>:<><span aria-hidden="true">✅</span> Saare results dikh rahe hain ({visibleShopProds.length} of {sortedShopProds.length})</>}</button>
                  </div>
                )}
                {/* Ek-akshar search par bhi pagination (desktop jaisa hi niyam) */}
                {!isSearchActive&&totalPages>1&&(
                  <nav aria-label="Products pages" className="flex justify-center items-center flex-wrap gap-1.5 py-3">
                    <button onClick={()=>{if(shopPage>1)setShopPage(p=>p-1);}} aria-label="Pichhla page" aria-disabled={shopPage<=1} className={`relative px-3 py-2 rounded-lg font-bold font-poppins text-sm after:absolute after:content-[''] after:-inset-y-1 after:-inset-x-[3px] ${shopPage<=1?'opacity-40':''}`} style={{border:'1.5px solid var(--border)',background:'transparent',color:'var(--dark)'}}>←</button>
                    {pageWindow(totalPages,shopPage).map((p,i)=>p==='…' ? (
                      <span aria-hidden="true" key={'e'+i} className="px-1 text-sm font-bold" style={{color:'var(--gray)'}}>…</span>
                    ) : (
                      <button key={p} onClick={()=>setShopPage(p)} aria-label={`Page ${p}`} aria-current={shopPage===p?'page':undefined} className="relative w-9 h-9 rounded-lg text-[13px] font-bold font-poppins flex items-center justify-center after:absolute after:content-[''] after:-inset-y-1 after:-inset-x-[3px]" style={{border:`1.5px solid ${shopPage===p?'var(--primary)':'var(--border)'}`,background:shopPage===p?'var(--primary-dark)':'transparent',color:shopPage===p?'#fff':'var(--gray)'}}>{p}</button>
                    ))}
                    <button onClick={()=>{if(shopPage<totalPages)setShopPage(p=>p+1);}} aria-label="Agla page" aria-disabled={shopPage>=totalPages} className={`relative px-3 py-2 rounded-lg font-bold font-poppins text-sm text-white after:absolute after:content-[''] after:-inset-y-1 after:-inset-x-[3px] ${shopPage>=totalPages?'opacity-40':''}`} style={{border:'1.5px solid var(--primary-dark)',background:'var(--primary-dark)'}}>→</button>
                  </nav>
                )}
              </div>
            </div>
            <style>{`.d-view{display:none}.m-view{display:block}@media(min-width:768px){.d-view{display:block}.m-view{display:none}}`}</style>

            {/* Mobile filter/sort bottom sheet (Module 4).
                Dialog kholne wale button (Filters, header/bottom-nav/checkout
                Cart) par aria-haspopup="dialog" + aria-expanded hai — pehle
                screen reader sirf "Filters/Cart button" bolta tha, ye nahi ki
                dabane par dialog khulega; assistant FAQ par aria-expanded
                pattern pehle se tha, ye trigger reh gaye the. */}
            {filterDrawerOpen&&(
              <div ref={filterSheetRef} className="fixed inset-0 z-[1010] flex items-end md:hidden" role="dialog" aria-modal="true" aria-labelledby="filter-sheet-title" onClick={()=>setFilterDrawerOpen(false)}>
                <div className="absolute inset-0" style={{background:'rgba(0,0,0,0.4)'}}/>
                <div className="relative w-full rounded-t-2xl p-4 overscroll-contain" style={{background:'var(--card-bg)',maxHeight:'80dvh',overflowY:'auto'}} onClick={e=>e.stopPropagation()}>
                  <div className="flex items-center justify-between mb-4">
                    <h2 id="filter-sheet-title" className="text-sm font-bold font-poppins m-0" style={{color:'var(--dark)'}}>Filters &amp; Sort</h2>
                    <button ref={filterCloseRef} onClick={()=>setFilterDrawerOpen(false)} aria-label="Band karein" className="relative w-9 h-9 rounded-full flex items-center justify-center after:absolute after:content-[''] after:-inset-1"><X aria-hidden="true" size={20} style={{color:'var(--gray)'}}/></button>
                  </div>
                  <div className="mb-5">
                    <div id="filter-sort-label" className="text-xs font-bold font-poppins mb-2 uppercase tracking-wide" style={{color:'var(--gray)'}}>Sort by</div>
                    {/* Radiogroup: sort ek-hi-chuna-jaata-hai wala chunav hai,
                        alag-alag toggle button nahi (pack chips/star rating
                        wala hi pattern; desktop par native select pehle se
                        sahi hai) — screen reader ab "Price: Low to High,
                        radio button, 2 of 3, checked" bolta hai. Roving
                        tabindex: Tab se sirf chuna hua sort aata hai, baaki
                        Arrow/Home/End se. */}
                    <div className="flex flex-col gap-1.5" role="radiogroup" aria-labelledby="filter-sort-label">
                      {SORT_OPTIONS.map((o,i)=>(
                        <button key={o.v} type="button" role="radio" aria-checked={sortBy===o.v} tabIndex={sortBy===o.v?0:-1} onClick={()=>changeSort(o.v)}
                          onKeyDown={(e)=>{
                            const keys=['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'];
                            if(!keys.includes(e.key))return;
                            e.preventDefault();
                            let n=i;
                            if(e.key==='Home')n=0;
                            else if(e.key==='End')n=SORT_OPTIONS.length-1;
                            else{const d=(e.key==='ArrowRight'||e.key==='ArrowDown')?1:-1;n=(i+d+SORT_OPTIONS.length)%SORT_OPTIONS.length;}
                            changeSort(SORT_OPTIONS[n].v);
                            const grp=e.currentTarget.closest('[role="radiogroup"]');
                            const btn=grp&&grp.children[n];
                            if(btn)btn.focus();
                          }}
                          className="text-left text-sm font-poppins px-3 py-2.5 rounded-xl"
                          style={{background:sortBy===o.v?'var(--primary-light)':'transparent',color:sortBy===o.v?'var(--primary-dark)':'var(--dark)',fontWeight:sortBy===o.v?700:500}}>
                          {o.l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-poppins cursor-pointer mb-6" style={{color:'var(--dark)'}}>
                    <input type="checkbox" checked={inStockOnly} onChange={e=>toggleInStockOnly(e.target.checked)} style={{accentColor:'var(--primary)',width:16,height:16}}/>
                    In stock only
                  </label>
                  {/* aria-live: sort/in-stock badalne par results count
                      screen reader ko announce hoga — pehle count sirf
                      neeche wale button ke text mein badalta tha, SR
                      customer ko filter lagne ka asar pata hi nahi
                      chalta tha. */}
                  <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{isSearchActive?sortedShopProds.length:shopTotal} results milenge</span>
                  <button onClick={()=>setFilterDrawerOpen(false)}
                    className="w-full text-white font-bold font-poppins py-3 rounded-xl" style={{background:'var(--primary-dark)'}}>
                    {isSearchActive?sortedShopProds.length:shopTotal} results dikhayein
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── PRODUCT DETAIL ── */}
        {page==='detail'&&detailProduct&&(
          <ProductDetail key={detailProduct._cardKey||`${detailProduct.id}::${detailProduct._searchUnit||''}`} product={detailProduct} cart={cart} addToCart={addToCart} updQty={updQty} onBack={()=>{detailBackRef.current=true;setPage(detailFrom);}} onDetail={openDetail} wishlistIds={wishlistIds} onWishlist={toggleWishlist} priceAlerts={priceAlerts} onToggleAlert={toggleAlert} openLogin={openLogin}/>
        )}

        {/* ── CHECKOUT ── */}
        {page==='checkout'&&(
          <div className="checkout-page">
            <button className="pdp-back" style={{marginBottom:6}} onClick={()=>setCartOpen(true)} aria-haspopup="dialog" aria-expanded={cartOpen}><span aria-hidden="true">🛒</span> Cart Dekhein</button>
            <h2><span aria-hidden="true">🚚</span> Checkout</h2>
            {/* Cart khaali ho to checkout form mat dikhao — "Cart Dekhein"
                drawer se saare item hata kar band karne par khaali summary
                ke saath sirf delivery charge wala Total aur chalu Order
                button dikhta tha, item add karne ka raasta bhi nahi tha. */}
            {visibleCart.length===0
              ?<div className="text-center py-10">
                <div className="text-5xl" aria-hidden="true">🛒</div>
                <p className="mt-3 text-sm font-bold font-poppins" style={{color:'var(--gray)'}}>Cart khali hai — pehle kuch item add karein.</p>
                <button className="home-btn" onClick={goShopAll}>Shop par jao</button>
              </div>
              :<CheckoutForm cart={visibleCart} total={total} showToast={showToast} user={user}
                onSuccess={(id,pay,adminReview)=>{setSuccess({id,pay,adminReview:!!adminReview});setPage('success');}}/>}
          </div>
        )}

        {/* ── SUCCESS ── */}
        {page==='success'&&success&&(
          <div className="success-page">
            <div className="success-anim" aria-hidden="true">🎉</div>
            <h2>Order Place Ho Gaya!</h2>
            <div className="order-pill">Order #{success.id}</div>
            <p>{success.pay==='cod'?<><span aria-hidden="true">💵</span> Delivery par cash dena</>:success.pay==='razorpay'?<><span aria-hidden="true">💳</span> Online payment successful — order confirm ho gaya!</>:<><span aria-hidden="true">⏳</span> Payment verify ho rahi hai — 10-15 min mein confirm ho jayega</>}</p>
            {!success.adminReview&&<p><span aria-hidden="true">⏰</span> 20–55 minute mein delivery hogi</p>}
            {success.adminReview&&<p style={{color:'var(--accent-pink)',fontWeight:700}}><span aria-hidden="true">⚠️</span> Aapka address hamari delivery range se bahar hai — order admin verification ke baad confirm hoga. Hum jald call karke batayenge.</p>}
            <p className="text-[12px] mt-3" style={{color:'var(--muted)'}}>Live status ke liye neeche Track Order dabayein — order aage badhte hi update hoga.</p>
            <div className="flex gap-2.5 mt-4 justify-center">
              <button className="home-btn" style={{margin:0}} onClick={()=>{setSuccess(null);setPage('home');}}><span aria-hidden="true">🏠</span> Home Par Jao</button>
              <a className="home-btn" style={{margin:0,textDecoration:'none',display:'inline-flex',alignItems:'center',gap:6}}
                href="account.html?tab=orders" onClick={()=>{setSuccess(null);}}><span aria-hidden="true">📦</span> Track Order</a>
            </div>
          </div>
        )}
      </main>

      {/* ── CART DRAWER (Module 6: Tailwind restyle) ──
           NOTE: ".drawer-bg" and ".cart-drawer" class names are KEPT — their
           CSS (position:fixed, the bottom-sheet slideUp animation, z-index
           stacking above the bottom-nav, dark-mode background) already
           works and isn't worth re-deriving in Tailwind. ".total-row" is
           ALSO kept exactly — checkout-location-react.js does
           `querySelectorAll('.total-row')` to inject a delivery-charge line
           above it once a location is picked, so removing/renaming it would
           silently break that. Only the inner item markup/colors changed. ── */}
      {cartOpen&&(
        <>
          <div className="drawer-bg" onClick={()=>setCartOpen(false)}/>
          <div ref={cartDrawerRef} className="cart-drawer flex flex-col" role="dialog" aria-modal="true" aria-labelledby="cart-drawer-title" style={{background:'var(--card-bg)'}}>
            <div className="w-10 h-1 rounded-full mx-auto mt-3 flex-shrink-0" style={{background:'var(--border)'}}/>
            <div className="flex items-center justify-between px-5 pt-3 pb-2.5 flex-shrink-0" style={{borderBottom:'1px solid var(--border)'}}>
              <h2 id="cart-drawer-title" className="font-extrabold font-poppins text-base m-0" style={{color:'var(--dark)'}}><span aria-hidden="true">🛒</span> Mera Cart ({count} items)</h2>
              <button ref={cartCloseRef} aria-label="Cart band karein" onClick={()=>setCartOpen(false)}
                className="relative w-9 h-9 rounded-full flex items-center justify-center text-lg after:absolute after:content-[''] after:-inset-1" style={{color:'var(--gray)'}}>✕</button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-3">
              {visibleCart.length===0
                ?<div className="text-center py-10">
                  <div className="text-5xl animate-bounce" aria-hidden="true">🛒</div>
                  <p className="mt-3 text-sm font-bold font-poppins" style={{color:'var(--gray)'}}>Cart khali hai!</p>
                  {/* Checkout wale khaali-cart guard jaisa hi Shop button —
                      drawer khaali ho to sirf ✕ band karna hi raasta tha. */}
                  <button className="home-btn" onClick={()=>{setCartOpen(false);goShopAll();}}>Shop par jao</button>
                </div>
                :visibleCart.map((i,idx)=>{
                  // Bug fix #1 (preserved): resolve a known stock_quantity for this cart
                  // line so the '+' button here respects the same stock ceiling as the
                  // product card / PDP.
                  // Multi-unit: line ka variant hain to us variant ka stock use karo
                  // (product-level stock se nahi — create_order bhi variant stock check
                  // karta hai, dono consistent rahein).
                  const prod=productById.current[i.id];
                  const varStock=i.variant&&prod&&Array.isArray(prod.units)
                    ?(prod.units.find(u=>u.label===i.variant)?.stock)
                    :undefined;
                  const knownStock=typeof varStock==='number'?varStock:prod?.stock_quantity;
                  const atMax=typeof knownStock==='number'&&i.qty>=knownStock;
                  return(
                    <div key={i.k||i.id} className="flex items-center gap-3 py-2.5" style={{borderBottom:'1px solid var(--border)'}}>
                      <SafeImg src={i.image} alt="" width={44} height={44} thumbWidth={128} loading="lazy" decoding="async" className="w-11 h-11 rounded-xl object-contain flex-shrink-0" style={{background:'var(--photo-bg,#FFFFFF)',boxSizing:'border-box',padding:2}}
                        fallback={<div className="w-11 h-11 rounded-xl flex items-center justify-center text-2xl flex-shrink-0" style={{background:'var(--light)'}} aria-hidden="true">🛒</div>}/>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold font-poppins truncate" style={{color:'var(--dark)'}}>{i.name} <span className="font-normal" style={{color:'var(--gray)',fontSize:'0.7rem'}}>({i.unit})</span>{i.admin_only&&<span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-md align-middle" style={{background:'rgba(16,32,39,0.92)',color:'#fff'}}><span aria-hidden="true">🔒</span> Sirf Admin</span>}</div>
                        <div className="text-xs font-poppins font-semibold mt-0.5" style={{color:'var(--primary)'}}>₹{i.price} × {i.qty} = <b>₹{(i.price*i.qty).toFixed(0)}</b></div>
                        {atMax&&<div className="text-[10px] font-poppins font-semibold mt-0.5" style={{color:'var(--red)'}}>Sirf {knownStock} stock mein hai</div>}
                        <button onClick={e=>{queueCartFocus(i.k||i.id,idx,e);saveForLater(i);}} aria-label={`${ariaPackName(i.name,i.unit)} baad ke liye save karein`} className="relative text-[10px] font-semibold font-poppins mt-1 flex items-center gap-0.5 rounded-md px-2 py-1 transition-colors after:absolute after:content-[''] after:-inset-y-1.5 after:inset-x-0" style={{color:'var(--gray)',background:'var(--light)',border:'1px solid var(--border)'}}><span aria-hidden="true">🔖</span> Save for Later</button>
                      </div>
                      <div className="flex items-center rounded-lg flex-shrink-0" style={{border:'1.5px solid var(--primary)'}}>
                        <button data-cart-minus aria-label={`${ariaPackName(i.name,i.unit)} ki quantity kam karein`} onClick={e=>{if(i.qty<=1)queueCartFocus(i.k||i.id,idx,e);updQty(i.id,-1,null,i.k||i.id);}}
                          className="relative w-9 h-9 rounded-l-[7px] flex items-center justify-center text-white font-bold after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0" style={{background:'var(--primary-dark)'}}>−</button>
                        {/* aria-live: +/- par nayi quantity screen reader
                            ko sunai de (PCard jaisa hi); dikhne mein
                            number waisa hi. */}
                        <span aria-live="polite" aria-atomic="true" className="w-6 text-center text-xs font-bold font-poppins" style={{color:'var(--dark)'}}><span className="sr-only">{ariaPackName(i.name,i.unit)} quantity </span>{i.qty}</span>
                        {/* disabled ki jagah aria-disabled: stock-max par button
                            disabled hote hi uspar rakha keyboard focus body
                            par gir jaata tha. Click guard (!atMax) waisa hi. */}
                        <button aria-label={`${ariaPackName(i.name,i.unit)} ki quantity badhayein`} aria-disabled={!!atMax} onClick={()=>!atMax&&updQty(i.id,1,knownStock,i.k||i.id)}
                          className={`relative w-9 h-9 rounded-r-[7px] flex items-center justify-center text-white font-bold after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 ${atMax?'opacity-40':''}`} style={{background:'var(--primary-dark)'}}>+</button>
                      </div>
                    </div>
                  );
                })
              }
            </div>
            {/* Footer bhi visibleCart par: sirf chhupi admin-only line
                padi ho to upar "Cart khali hai!" ke saath Total ₹0 +
                Checkout button dikhta tha aur khaali checkout khulta tha. */}
            {visibleCart.length>0&&(
              <div className="px-5 flex-shrink-0" style={{borderTop:'1.5px solid var(--border)',paddingTop:14,paddingBottom:'calc(env(safe-area-inset-bottom,0px) + 16px)'}}>
                {!user&&
                  <div className="flex items-center gap-2 rounded-xl px-2.5 py-2 mb-2.5 text-xs font-semibold font-poppins" style={{background:'var(--tint-yellow-bg)',border:'1px solid var(--tint-yellow-border)',color:'var(--tint-yellow-text)'}}>
                    <span><span aria-hidden="true">🔐</span> Checkout se pehle login zaroori hai</span>
                  </div>
                }
                <div className="total-row font-poppins" style={{color:'var(--dark)'}}><span>Total</span><span style={{color:'var(--primary)'}}>₹{total.toFixed(0)}</span></div>
                {/* Screen-reader: quantity +/- par sirf quantity announce
                    hoti thi, naya total aur minimum-order poora hua ya
                    kitna aur chahiye ye chup-chaap badal jaata tha. Ye
                    sr-only status total/min-order badalte hi announce
                    karega; dikhna bilkul waisa hi. */}
                <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{`Cart total ₹${total.toFixed(0)}.${shopSettings.min_order!=null?(total>=shopSettings.min_order?` Minimum order ₹${shopSettings.min_order} poora ho gaya.`:` Minimum order ₹${shopSettings.min_order} hai — ₹${(shopSettings.min_order-total).toFixed(0)} aur add karein.`):''}`}</span>
                <div className="mt-2 text-[11px] leading-relaxed" style={{color:'var(--muted)'}}>
                  <span aria-hidden="true">🚚</span> Delivery: {deliveryChargeText(shopSettings)} — final charge checkout par aapke location se pata chalega.
                </div>
                {shopSettings.min_order!=null && total < shopSettings.min_order && <div id="cart-min-order-note" className="mt-1 text-[11px] font-bold" style={{color:'var(--accent-pink)'}}><span aria-hidden="true">⚠️</span> Minimum order ₹{shopSettings.min_order} hai — ₹{(shopSettings.min_order-total).toFixed(0)} aur add karein.</div>}
                {shopSettings.min_order!=null && total >= shopSettings.min_order && <div className="mt-1 text-[11px] font-bold" style={{color:'var(--primary-dark)'}}><span aria-hidden="true">✅</span> Minimum order ₹{shopSettings.min_order} poora ho gaya.</div>}
                {/* disabled ki jagah aria-disabled: minimum order se kam par
                    button disabled hone se keyboard/screen-reader customer
                    uspar pahunch hi nahi paata tha aur wajah bhi nahi milti
                    thi. Guard wahi hai — kam par checkout nahi khulta,
                    sirf wajah ka toast dikhta hai. */}
                <button aria-haspopup={!user?'dialog':undefined} aria-expanded={!user?!!authModal:undefined} aria-disabled={shopSettings.min_order!=null && total < shopSettings.min_order}
                  aria-describedby={(shopSettings.min_order!=null && total < shopSettings.min_order)?'cart-min-order-note':undefined}
                  onClick={()=>{if(shopSettings.min_order!=null && total < shopSettings.min_order){showToast(`Minimum order ₹${shopSettings.min_order} hai — ₹${(shopSettings.min_order-total).toFixed(0)} aur add karein 🙏`);return;}goToCheckout();}}
                  className={`w-full text-white font-extrabold font-poppins rounded-2xl py-3.5 text-sm ${(shopSettings.min_order!=null && total < shopSettings.min_order)?'cursor-not-allowed':''}`}
                  style={{background:'linear-gradient(135deg, var(--primary), var(--primary-dark))',boxShadow:'0 6px 16px rgba(211,47,47,0.35)',color:'var(--on-primary)',opacity:(shopSettings.min_order!=null && total < shopSettings.min_order)?0.55:1}}>
                  {user?<>Checkout — ₹{total.toFixed(0)} <span aria-hidden="true">→</span></>:<>Login &amp; Checkout <span aria-hidden="true">→</span></>}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── BOTTOM NAV (Module 2: Tailwind + lucide restyle) ──
           NOTE: the outer element KEEPS the "bottom-nav" class — ananya-ai.js
           does `querySelector('.bottom-nav')` to position the chat widget
           above it, so this class name must never be removed. */}
      {/* Landmark: pehle sirf div tha — screen-reader ki landmark list mein
          bottom navigation dikhta hi nahi tha (account page par nav pehle
          se hai). Class wahi hai, CSS class par hi hai, dikhne mein same. */}
      <nav className="bottom-nav flex" aria-label="Main navigation" style={{background:'var(--card-bg)'}}>
        {/* Asal <button>: pehle paanchon div role="button" the — SR/voice-control
            ko button pehchan nahi milti thi, Space/Enter haath ke handler par tha.
            Global CSS button outline band karti hai, isliye focus-visible ring
            inset diya hai (nav ke andar hi rahe). Dikhna waisa hi. */}
        {[
          {id:'home',icon:Home,l:'Home'},
          {id:'shop',icon:ShoppingBag,l:'Shop'},
        ].map(n=>{
          const Icon=n.icon;const active=page===n.id;
          return(
            <button key={n.id} type="button" aria-label={n.l} aria-current={active?'page':undefined} className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]"
              onClick={()=>setPage(n.id)}>
              <Icon aria-hidden="true" size={21} strokeWidth={active?2.5:1.8} style={{color:active?'var(--primary)':'var(--gray)'}}/>
              <span className="text-[10px] font-medium font-poppins" style={{color:active?'var(--primary)':'var(--gray)'}}>{n.l}</span>
            </button>
          );
        })}
        <button type="button" className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]" aria-label="Help"
          onClick={()=>window.location.href='support.html'}>
          <Headphones aria-hidden="true" size={21} strokeWidth={1.8} style={{color:'var(--gray)'}}/>
          <span className="text-[10px] font-medium font-poppins" style={{color:'var(--gray)'}}>Help</span>
        </button>
        {!isPWA&&(
          <button type="button" className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]" aria-label="Get App" onClick={()=>openAppDownload(showToast)}>
            <Download aria-hidden="true" size={21} strokeWidth={1.8} style={{color:'var(--primary)'}}/>
            <span className="text-[10px] font-bold font-poppins" style={{color:'var(--primary)'}}>Get App</span>
          </button>
        )}
        <button type="button" className="relative flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]" aria-haspopup="dialog" aria-expanded={cartOpen} aria-label={count?`Cart, ${count} items, ₹${total.toFixed(0)}`:'Cart is empty'} onClick={()=>setCartOpen(true)}>
          {count>0&&<span className="absolute top-1 right-1/4 w-4 h-4 text-[9px] font-bold rounded-full flex items-center justify-center font-poppins" style={{background:'var(--accent-pink)',color:'#fff'}}>{count>9?'9+':count}</span>}
          <ShoppingCart aria-hidden="true" size={21} strokeWidth={cartOpen?2.5:1.8} style={{color:cartOpen?'var(--primary)':'var(--gray)'}}/>
          <span className="text-[10px] font-medium font-poppins" style={{color:cartOpen?'var(--primary)':'var(--gray)'}}>Cart</span>
        </button>
        <button type="button" className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]" aria-haspopup={!user?'dialog':undefined} aria-expanded={!user?!!authModal:undefined} aria-label={user?'Account':'Login'}
          onClick={()=>{if(user)window.location.href='account.html';else openLogin();}}>
          <User aria-hidden="true" size={21} strokeWidth={1.8} style={{color:'var(--gray)'}}/>
          <span className="text-[10px] font-medium font-poppins" style={{color:'var(--gray)'}}>{user?'Account':'Login'}</span>
        </button>
      </nav>

      {/* Toast: dikhai dene wala pill aria-hidden hai aur asal announcement
          hamesha-mounted sr-only live region se hoti hai — conditional render
          wala live region (content ke saath DOM mein aana) screen reader par
          aksar announce hi nahi hota tha. */}
      {toast&&<div className="toast" aria-hidden="true">{toast}</div>}
      <div className="sr-only" role="status" aria-live="polite">{toast?(toastSeq%2?toastAnnouncement(toast)+'\u200B':toastAnnouncement(toast)):''}</div>

      {/* ── AUTH MODAL (Module 7) ── */}        {authModal&&(
          <AuthModal mode={authModal} onClose={()=>setAuthModal(null)} onSwitchMode={m=>setAuthModal(m)}/>
        )}
    </div>
  );
}
