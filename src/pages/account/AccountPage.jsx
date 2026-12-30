import { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useShopSettings } from '../../hooks/dataHooks';
import { uploadToCloudinary } from '../../lib/cloudinary';
import { cardDisplayUnit, cardDisplayStock, expandPackCards, packImageUrl, normalizePhone, phoneInputValue, isValidPersonName, isValidPlaceText } from '../../lib/helpers';
import { SafeImg } from '../../components/ProdImg';
import { ADMIN_ONLY_ROLES, canSeeAdminOnly, isAdminOnlyProduct, isPetiProduct } from '../../lib/adminAccess';

// Web push VAPID public key (browser-safe) — push.js ise read karta hai.
// Public key hi yahan aata hai; private key sirf server-side (Vercel env) hoti hai.
window.__RK_PUSH_VAPID__ = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
import {
  Home, Package, MapPin, User, Heart, Bell, Star, Settings as SettingsIcon,
  ChevronLeft, ChevronRight, X, Camera, LogOut, Sun, Moon, Copy, Share2, ShoppingCart,
} from 'lucide-react';

/* ══════════════════════════════════════════════════════════
   AccountPage (Module 9: Tailwind restyle — layout only)
   ALL state, handlers, Supabase calls, and window.RKProfile /
   window.RKCart / window.RKOrders bridges below are UNCHANGED
   from before. Only markup/classnames changed to match the new
   design (rk-grocery-website AccountLayout: gradient hero +
   desktop sidebar / mobile tab strip).

   Protected classnames/ids KEPT exactly as-is (see risk analysis):
     .bottom-nav, #toastEl
   (account.css keeps every other old class too — nothing was
   deleted — but this file itself no longer references them.)
══════════════════════════════════════════════════════════ */

// Touch-capable devices (phone/tablet/touchscreen laptop): Chrome :hover ko
// last-tapped element par chipka deta hai — sidebar me har tap par ek aur pill
// chhoot jati thi. html.has-touch par CSS hover-pill disable kar deta hai
// (account.css); pure-mouse desktop par hover rehta hai.
if ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) {
  document.documentElement.classList.add('has-touch');
}

/* ─── helpers (unchanged) ─────────────────── */
// Toast ki sr-only ghoshna se sajawati emoji hatao (App.jsx wala hi
// pattern): yahan dikhai dene wala pill hi pehle live region tha, isliye
// screen reader har toast ke saath 'shopping cart' / 'cross mark' /
// 'delivery truck' bhi bolta tha — bahari location JS ke toast mein bhi
// (❌/✅/🚚). Ab pill aria-hidden hai aur ghoshna alag sr-only region se
// hoti hai; pill ka text MutationObserver se padhkar saaf karke wahan
// rakha jaata hai, taaki bahari JS ka textContent wala toast bhi bina
// emoji announce ho. ₹/ank/# Extended_Pictographic mein nahi aate,
// daam/ginti surakshit. Zero-width space bhi hatao — dobara ghoshna ke
// liye observer apna baari-baari wala lagata hai.
const toastAnnouncement = msg => {
  const t = msg.replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u200B]/gu, '').replace(/\s{2,}/g, ' ').replace(/\s+([!?.:,])/g, '$1').trim();
  return t || msg.replace(/\u200B/g, '');
};
// Bug fix: DB se amount/date missing ya galat format mein ho to account page
// par '₹NaN', 'Invalid Date', '1 Jan 1970' (new Date(null) epoch hai) ya
// 'undefined NaN' (profile fallback mein created_at hota hi nahi) dikhta tha.
// Ab aisi value par '—' / khaali dikhega; sahi value par display bilkul waisa hi.
const fmt      = n => (n==null||n===''||!Number.isFinite(Number(n))) ? '—' : '₹' + Number(n).toLocaleString('en-IN');
// Bug fix: order/notification ka samay aur 'Member since' device ke timezone
// mein dikhta tha — device UTC/kisi aur timezone par ho ya ghadi galat set ho
// to order ka samay dukaan ke IST samay se alag dikhta tha (support/delivery
// se baat mein confusion), aur mahine ke kinare par Member-since mahina bhi
// galat ho jaata tha. Ab dono Asia/Kolkata par bante hain; IST device par
// display bilkul waisa hi hai.
const fmtTime  = d => { const dt=d?new Date(d):null; return (dt&&!Number.isNaN(dt.getTime())) ? dt.toLocaleString('en-IN', { timeZone:'Asia/Kolkata', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) : ''; };
const memberSince = d => { const dt=d?new Date(d):null; return (dt&&!Number.isNaN(dt.getTime())) ? new Intl.DateTimeFormat('en-IN', { timeZone:'Asia/Kolkata', month:'short', year:'numeric' }).format(dt) : '—'; };
const loyaltyLevel = n => {
  if (n>=50) return { icon:'🥇', label:'Gold Member' };
  if (n>=20) return { icon:'🥈', label:'Silver Member' };
  if (n>=5)  return { icon:'🥉', label:'Bronze Member' };
  return { icon:'🌱', label:'New Member' };
};
const statusLabel = s => ({ pending:'Pending', confirmed:'Confirmed', packed:'Pack ho gaya', out_for_delivery:'Out for Delivery', delivered:'Delivered', cancelled:'Cancelled', returned:'Wapas', pending_payment:'Payment baaki' }[s]||s);
const notifColor  = t => ({ offer:'var(--tint-pink-bg)', order:'var(--tint-blue-bg)', delivery:'var(--tint-purple-bg)', stock:'var(--tint-neutral-bg)', system:'var(--tint-neutral-bg)' }[t]||'var(--tint-neutral-bg)');
const notifIcon   = t => ({ offer:'🎁', order:'📦', delivery:'🚴', stock:'📢', system:'ℹ️' }[t]||'🔔');
// A11y: aria-modal modal ke andar Tab focus trap (cart drawer/AuthModal
// jaisa) — order-detail aur Change Password modal mein Escape/scroll-lock
// tha lekin Tab aakhiri button ke baad peeche wali page par nikal jaata
// tha, keyboard customer overlay ke peeche ghumta rehta tha.
const trapTabKey = (e, el) => {
  if (!el) return;
  const f = [...el.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')]
    .filter(n => !n.disabled && n.getClientRects().length);
  if (!f.length) return;
  if (!el.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? f[f.length-1] : f[0]).focus(); }
  else if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length-1].focus(); }
  else if (!e.shiftKey && document.activeElement === f[f.length-1]) { e.preventDefault(); f[0].focus(); }
};
/* ─── Back button par sabse upar wala modal band ───────────
   Shop page par ye bandobast aa gaya tha (login/cart/filter/detail),
   lekin Account page ke modal (order detail, confirm, Change
   Password) sirf React state the — history mein inki entry thi hi
   nahi, isliye modal khula ho aur customer Android/browser Back
   dabaa de to woh seedha Account page se bahar / pichli site par
   chala jaata tha, jabki har badi dukaan-app mein Back pehle khula
   modal band karta hai. Har khule modal ke liye history mein ek
   entry (wahi URL, state mein us modal ki pehchan) judti hai; Back
   par popstate sabse upar wala modal band karta hai — confirm
   order-detail ke upar khula ho to pehla Back sirf confirm band
   karega (cancel jaisa, promise false), dusra order detail.
   Modal button/Esc/backdrop se band ho to uski entry history.go se
   kha li jaati hai taaki agla Back khaali na jaaye, aur Forward
   dabakar band modal ki entry par aane par wapas laut aata hai
   (neeche wala modal galti se band nahi hota — pehchan se pata
   chalta hai ki ye entry ab kisi khule modal ki nahi hai). */
const backStack = [];
let backSeq = 0;
let backSuppress = 0;
let backListening = false;
function onBackPop(e) {
  if (backSuppress > 0) { backSuppress -= 1; return; }
  const landedId = e.state && e.state.rkBackId;
  if (landedId && !backStack.some(en => en.id === landedId)) {
    // Forward dabakar band ho chuke modal ki entry par aaye hain —
    // wapas laut jao, warna ye entry khaali padi rehti aur agla
    // Back bina kuch band kiye khaali jaata.
    backSuppress += 1;
    try { window.history.go(-1); } catch (err) { backSuppress -= 1; }
    return;
  }
  // Browser ne ek entry kha li hai; sabse upar wala modal band karo.
  // Uske effect-cleanup ko entry stack mein nahi milegi, isliye woh
  // dobara history.go nahi karega.
  const top = backStack.pop();
  if (top) top.close();
}
function useBackLayer(open, close) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const entry = { id: ++backSeq, close: () => closeRef.current() };
    backStack.push(entry);
    try {
      window.history.pushState({ ...(window.history.state || {}), rkBackId: entry.id }, '',
        window.location.pathname + window.location.search + window.location.hash);
    } catch (e) { /* history band ho to modal pehle jaisa hi chalega */ }
    if (!backListening) { backListening = true; window.addEventListener('popstate', onBackPop); }
    return () => {
      const i = backStack.indexOf(entry);
      if (i < 0) return; // Back ne pehle hi band kar diya tha
      backStack.splice(i, 1);
      backSuppress += 1;
      try { window.history.go(-1); } catch (e) { backSuppress -= 1; }
    };
  }, [open]);
}
/* ─── Confirm modal (native confirm() ka badal) ───────────
   Pehle order cancel / address delete / logout par browser ka
   window.confirm() chalta tha — bina brand style ke, screen reader
   ko dialog ka koi naam/title nahi sunta tha, aur kuch mobile
   browsers par confirm dabne par hi page atak jaata tha. Ab Change
   Password modal wala hi pattern: Escape/backdrop = cancel, Tab
   trap, peeche ki scroll band, focus surakshit Cancel button par
   shuru hota hai aur band hone par wapas usi button par jaata hai
   jahan se khula tha (native confirm bhi waisa hi karta tha).
   useConfirm promise deta hai taaki purane confirm() wale flow
   bilkul waisi hi rahein (haan = true, cancel = false). */
let confirmSeq = 0;
function ConfirmModal({ title, message, confirmLabel='Haan, Pakka', cancelLabel='Cancel', onConfirm, onClose }) {
  const ref = useRef(null);
  const cancelBtnRef = useRef(null);
  const [uid] = useState(() => ++confirmSeq);
  const titleId = `acc-confirm-title-${uid}`;
  const msgId = `acc-confirm-msg-${uid}`;
  // Back dabane par confirm cancel jaisa band ho (promise false).
  useBackLayer(true, onClose);
  // Capture phase + stopPropagation: neeche khula order-detail modal
  // apna Escape/Tab handler bhi chalata tha — bina iske Escape dabane
  // par dono band ho jaate the aur Tab focus order modal mein ghumta
  // tha. Confirm sabse upar hai, isliye iske key pehle yahi sambhalta hai.
  useEffect(()=>{
    const h=e=>{
      if(e.key==='Escape'){ e.stopPropagation(); onClose(); }
      else if(e.key==='Tab'){ trapTabKey(e,ref.current); e.stopPropagation(); }
    };
    window.addEventListener('keydown',h,true);
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    cancelBtnRef.current?.focus();
    return ()=>{window.removeEventListener('keydown',h,true);document.body.style.overflow=prev;};
  },[onClose]);

  return (
    <div ref={ref} className="fixed inset-0 z-[95] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={message?msgId:undefined} onClick={onClose}
      style={{ background:'rgba(0,0,0,0.5)' }}>
      <div className="rounded-t-2xl md:rounded-2xl w-full max-w-sm p-5" style={{ background:'var(--card-bg)' }} onClick={e=>e.stopPropagation()}>
        <h2 id={titleId} className="text-sm font-extrabold font-poppins m-0 mb-2" style={{ color:'var(--dark)' }}>{title}</h2>
        {message&&<p id={msgId} className="text-[13px] font-poppins leading-relaxed m-0 mb-4" style={{ color:'var(--muted)' }}>{message}</p>}
        <div className="grid grid-cols-2 gap-2.5">
          <button ref={cancelBtnRef} onClick={onClose} className="w-full font-bold font-poppins rounded-xl py-3 text-sm focus-visible:ring-2 focus-visible:ring-[var(--primary)]" style={btnSecondaryStyle}>{cancelLabel}</button>
          <button onClick={onConfirm} className="w-full text-white font-extrabold font-poppins rounded-xl py-3 text-sm focus-visible:ring-2 focus-visible:ring-[var(--primary)]" style={btnPrimaryStyle}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
function useConfirm() {
  const [opts, setOpts] = useState(null);
  const resolverRef = useRef(null);
  const returnFocusRef = useRef(null);
  function ask(o) {
    returnFocusRef.current = document.activeElement;
    return new Promise(res => { resolverRef.current = res; setOpts(o); });
  }
  function done(v) {
    if (resolverRef.current) { const r = resolverRef.current; resolverRef.current = null; r(v); }
    setOpts(null);
    const t = returnFocusRef.current;
    returnFocusRef.current = null;
    if (t && t.isConnected && typeof t.focus === 'function') requestAnimationFrame(()=>t.focus());
  }
  const modal = opts ? <ConfirmModal {...opts} onConfirm={()=>done(true)} onClose={()=>done(false)}/> : null;
  return [ask, modal];
}

const addrIcon    = l => { const s=(l||'').toLowerCase(); if(s.includes('home')) return '🏠'; if(s.includes('office')||s.includes('work')) return '🏢'; return '📍'; };
// Bottom-nav cart badge bhi shop drawer jaisa visibleCart par bane:
// purane guest cart mein sirf chhupi admin-only line padi ho to badge
// count/total (aria-label mein ₹ bhi) dikha deta tha jabki drawer
// "Cart khali hai!" bolta tha. Role access is page par set nahi hota,
// isliye yahan admin-only line badge mein nahi ginti (wishlist wala
// hi niyam); shop par role login ko sab waisa hi dikhta hai.
const visibleCartItems = items => (canSeeAdminOnly() ? (items||[]) : (items||[]).filter(i=>!i.admin_only));

const TABS = [
  { id:'overview',      icon:Home,        label:'Overview' },
  { id:'orders',        icon:Package,     label:'Orders' },
  { id:'addresses',     icon:MapPin,      label:'Addresses' },
  { id:'profile',       icon:User,        label:'Profile' },
  { id:'wishlist',      icon:Heart,       label:'Wishlist' },
  { id:'notifications', icon:Bell,        label:'Alerts' },
  { id:'rewards',       icon:Star,        label:'Rewards' },
  { id:'settings',      icon:SettingsIcon,label:'Settings' },
];

/* ─── shared presentational helpers (Tailwind + CSS-var tokens,
       same convention as CheckoutForm.jsx / App.jsx) ─────────── */
const cardWrap  = "rounded-2xl mb-3.5 overflow-hidden";
const cardStyle = { background:'var(--card-bg)', boxShadow:'0 2px 10px rgba(0,0,0,0.05)', border:'1px solid var(--border)' };
// outline-none ke saath focus-visible ring zaroor: warna keyboard user ko
// pata hi nahi chalta focus kis field par hai (checkout/auth wala hi pattern).
const inputCls  = "w-full rounded-xl px-3.5 py-2.5 text-[15px] font-poppins outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]";
const inputStyle= { background:'var(--light)', border:'1.5px solid var(--border)', color:'var(--dark)' };
const labelCls  = "text-[10px] font-bold font-poppins uppercase tracking-wide block mb-1.5";
const btnPrimaryStyle   = { background:'linear-gradient(135deg, var(--primary), var(--primary-dark))', boxShadow:'0 4px 16px rgba(211,47,47,0.3)' };
const btnSecondaryStyle = { background:'var(--light)', color:'var(--gray)', border:'1.5px solid var(--border)' };
const btnDangerStyle    = { background:'var(--tint-red-bg)', color:'var(--red)', border:'1.5px solid var(--tint-red-border)' };
// Product ka primary image (dataHooks.js jaisa hi logic): is_default first, warna sort_order se pehli
const primaryImgOf = p => {
  const imgs = (p?.product_images || []).slice().sort((a, b) => a.sort_order - b.sort_order);
  return (imgs.find(i => i.is_default) || imgs[0])?.image_url || null;
};

function Card({ title, icon, action, children, noBody }) {
  return (
    <div className={cardWrap} style={cardStyle}>
      {title && (
        <>
          <div className="flex items-center justify-between px-4 md:px-5 py-3.5">
            {/* Card title asal h2 hai: account page par pehle ek bhi
                heading nahi thi, isliye screen-reader customer heading
                navigation (H key) se Recent Orders/Wishlist/Addresses
                jaise section tak seedha ja hi nahi sakta tha — poora
                page shuru se sunna padta tha. m-0 isliye ki Tailwind
                preflight band hai aur browser ka default h2 margin
                layout badal deta; classes wahi hain, dikhna waisa hi. */}
            <h2 className="flex items-center gap-2 text-sm font-extrabold font-poppins m-0" style={{color:'var(--dark)'}}>
              {icon && <span className="text-base leading-none" aria-hidden="true">{icon}</span>} {title}
            </h2>
            {action}
          </div>
          <div className="h-px" style={{background:'var(--border)'}}/>
        </>
      )}
      {noBody ? children : <div className="p-4 md:p-5">{children}</div>}
    </div>
  );
}

// disabled ki jagah aria-disabled: keyboard se dabate hi button disabled
// hone par focus body par gir jaata tha aur kaam pura hone par bhi wapas
// nahi aata tha. Har caller ke paas apna guard hai jo beech mein dobara
// click rokta hai — Mark All (markAllBusyRef/markBusyRef), Add All
// (addAllBusyRef/addBusyRef), Add New (addrBusyRef, onClick mein check).
function CardActionBtn({ onClick, children, disabled, busy, dataAttr, ariaLabel }) {
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel} aria-disabled={!!disabled} aria-busy={!!busy} {...(dataAttr?{[dataAttr]:true}:{})}
      className={`relative after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 text-[11px] font-bold font-poppins px-3 py-1.5 min-h-8 rounded-full transition-colors ${disabled?'opacity-60':''}`}
      style={{background:'var(--primary-light)', color:'var(--primary)'}}>
      {children}
    </button>
  );
}

function EmptyState({ icon, title, sub, cta, onCta, ctaDisabled }) {
  return (
    <div className="text-center py-10 px-5">
      <div className="text-5xl mb-2.5" aria-hidden="true">{icon}</div>
      <div className="text-sm font-bold font-poppins" style={{color:'var(--dark)'}}>{title}</div>
      <div className="text-xs font-poppins mt-1" style={{color:'var(--muted)'}}>{sub}</div>
      {cta && (
        <button onClick={onCta} aria-disabled={!!ctaDisabled}
          className={`mt-4 inline-flex items-center gap-1 text-white rounded-full px-5 py-2.5 text-xs font-bold font-poppins ${ctaDisabled?'opacity-60':''}`}
          style={{background:'var(--primary)'}}>{cta}</button>
      )}
    </div>
  );
}

// Section load fail ho to jhootha "koi ... nahi" empty mat dikhao —
// sachcha load-error + dobara try (page reload se saari jaankari fresh).
function LoadErrorState({ title }) {
  return <EmptyState icon="⚠️" title={title} sub="Internet check karke dobara try karein" cta="Dobara try karein" onCta={()=>window.location.reload()}/>;
}

function Badge({ status }) {
  const map = {
    pending:          ['var(--badge-yellow-bg)','var(--badge-yellow-text)'],
    confirmed:        ['var(--badge-blue-bg)','var(--badge-blue-text)'],
    packed:           ['var(--badge-blue-bg)','var(--badge-blue-text)'],
    out_for_delivery: ['var(--badge-purple-bg)','var(--badge-purple-text)'],
    delivered:        ['var(--badge-green-bg)','var(--badge-green-text)'],
    cancelled:        ['var(--badge-red-bg)','var(--badge-red-text)'],
    returned:         ['var(--badge-red-bg)','var(--badge-red-text)'],
    pending_payment:  ['var(--badge-yellow-bg)','var(--badge-yellow-text)'],
  };
  const [bg,text] = map[status]||['var(--light)','var(--gray)'];
  return <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-extrabold font-poppins tracking-wide mt-1" style={{background:bg,color:text}}>{statusLabel(status)}</span>;
}

function Toggle({ on, onClick, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label||'Toggle'} aria-disabled={!!disabled}
      className={`w-[46px] h-[32px] rounded-full relative cursor-pointer flex-shrink-0 transition-colors duration-300 border-0 p-0 ${disabled?'opacity-60 cursor-not-allowed':''}`} style={{background:on?'var(--primary)':'#CBD5E1'}} onClick={onClick}>
      <span className="w-5 h-5 bg-white rounded-full absolute top-[6px] transition-all duration-300" style={{left:on?'23px':'3px', boxShadow:'0 1px 4px rgba(0,0,0,0.2)'}}/>
    </button>
  );
}

/* ─── Overview Tab ────────────────────────── */
function OverviewTab({ state, switchTab }) {
  const p = state.profile;
  const totalOrders = state.orders.length;
  const recentOrders = state.orders.slice(0,3);

  return (
    <>
      <Card title="Recent Orders" icon="📦" action={<CardActionBtn onClick={()=>switchTab('orders')} ariaLabel="View All — Recent Orders">View All</CardActionBtn>} noBody>
        {recentOrders.length
          ? recentOrders.map(o=><OrderRow key={o.id} o={o} onClick={()=>switchTab('orders')} ariaLabel={`Order ${o.order_number} — orders mein dekhein`}/>)
          : state.loadErrors?.orders
            ? <LoadErrorState title="Orders load nahi hue"/>
            : <EmptyState icon="🛒" title="Koi order nahi abhi tak" sub="Apna pehla order place karo!" cta={<>Shop Now <span aria-hidden="true">→</span></>} onCta={()=>window.location.href='index.html'}/>}
      </Card>

      <Card title="Quick Actions" icon="⚡">
        <div className="grid grid-cols-2 gap-2.5">
          {[
            {i:'🛍️',t:'Shop Now',     s:'Browse products',    fn:()=>window.location.href='index.html'},
            {i:'📍',t:'Add Address',  s:'Save delivery spot', fn:()=>switchTab('addresses')},
            {i:'❤️',t:'My Wishlist',  s:'Saved products',     fn:()=>switchTab('wishlist')},
            {i:'🎁',t:'Refer & Earn', s:'Get ₹30 cashback',   fn:()=>switchTab('rewards')},
          ].map(a=>(
            <button type="button" key={a.t} onClick={a.fn} className="rounded-xl p-3.5 cursor-pointer transition-all hover:-translate-y-0.5 text-left w-full"
              style={{background:'var(--light)', border:'1.5px solid var(--border)'}}>
              <div className="text-2xl mb-1.5" aria-hidden="true">{a.i}</div>
              <div className="text-xs font-extrabold font-poppins" style={{color:'var(--dark)'}}>{a.t}</div>
              <div className="text-[10px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{a.s}</div>
            </button>
          ))}
        </div>
      </Card>
    </>
  );
}

function OrderRow({ o, onClick, onReorder, ariaLabel, dialogExpanded }) {
  // A11y: row click se order khulta hai, isliye keyboard (Enter/Space) se bhi
  // khule. Andar "Buy Again" button hai, isliye asli <button> nahi ban sakta
  // (button ke andar button invalid) — role="button" + key handler. Key event
  // sirf row par hi lage, Buy Again par nahi (target check).
  // A11y: Orders tab mein row order-detail dialog kholti hai, isliye wahan
  // aria-haspopup/aria-expanded bhi (App.jsx ke Filters/Cart trigger jaisa);
  // overview mein row sirf tab badalti hai, wahan dialogExpanded nahi aata.
  const keyProps = onClick ? {
    role:'button', tabIndex:0,
    ...(dialogExpanded!==undefined?{'aria-haspopup':'dialog','aria-expanded':dialogExpanded}:{}),
    'aria-label': ariaLabel || `Order ${o.order_number} details dekhein`,
    onKeyDown:e=>{ if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){ e.preventDefault(); onClick(); } },
  } : {};
  return (
    <div onClick={onClick} {...keyProps} data-order-row className={`flex gap-3 items-start px-4 md:px-5 py-3.5 transition-colors last:border-b-0 ${onClick?'cursor-pointer':''}`} style={{borderBottom:'1px solid var(--border)'}}>
      <div className="w-11 h-11 rounded-xl flex items-center justify-center text-xl flex-shrink-0" style={{background:'var(--light)', border:'1.5px solid var(--border)'}} aria-hidden="true">🛒</div>
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-extrabold font-poppins" style={{color:'var(--dark)'}}>{o.order_number}</div>
        <div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{o.delivery_name||''}{o.delivery_city?` • ${o.delivery_city}`:''}</div>
        <div className="text-[10px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{fmtTime(o.created_at)}</div>
      </div>
      <div className="text-right flex-shrink-0">
        <div className="text-sm font-extrabold font-poppins" style={{color:'var(--dark)'}}>{fmt(o.final_amount)}</div>
        <Badge status={o.status}/>
        {o.status==='delivered'&&onReorder&&(
          <button onClick={e=>{e.stopPropagation();onReorder(o.id);}} aria-label={`Buy Again — order ${o.order_number} phir se order karein`}
            className="mt-2 text-white text-[10px] font-bold font-poppins rounded-md px-2.5 py-1.5 min-h-8" style={{background:'var(--primary)'}}><span aria-hidden="true">🔁</span> Buy Again</button>
        )}
      </div>
    </div>
  );
}

/* ─── Orders Tab ──────────────────────────── */
function OrdersTab({ state, showToast, setState }) {
  const [modal, setModal] = useState(null);
  const orderModalRef = useRef(null);
  // Back dabane par order-detail modal band ho, page se bahar nahi.
  useBackLayer(!!modal, () => setModal(null));
  // A11y: order-detail modal Escape se band ho (baaki modals jaisa).
  // Modal khula ho to peeche ki page scroll na ho (AuthModal/cart drawer
  // jaisa) — mobile par modal scroll karte-karte background hil jaata tha.
  useEffect(()=>{
    if(!modal)return;
    const h=e=>{if(e.key==='Escape')setModal(null);else if(e.key==='Tab')trapTabKey(e,orderModalRef.current);};
    window.addEventListener('keydown',h);
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{window.removeEventListener('keydown',h);document.body.style.overflow=prev;};
  },[modal]);
  const [orderLimit,setOrderLimit]=useState(25);
  const [loadingMore,setLoadingMore]=useState(false);
  const [cancelling,setCancelling]=useState(false);
  const reorderingRef=useRef(false);
  const viewOrderSeqRef=useRef(0);
  // Load More/Cancel ke guard sirf state mein the — state update render
  // ke baad lagta hai, isliye tez doosra tap purana false dekh kar doosra
  // fetch/cancel bhej deta tha (cancel par doosra confirm bhi khul sakta
  // tha). Ref guard tap ke saath hi lagta hai; busy UI disabled waisa hi.
  const loadingMoreRef=useRef(false);
  const cancellingRef=useRef(false);
  // Order Cancel keyboard se dabane par cancel chalte hi button disabled
  // ho jaata tha aur focus modal ke peeche body par gir jaata tha; safalta
  // par button DOM se hatne par bhi wahi hota tha. Ab aria-disabled hai
  // (double-cancel guard cancellingRef pehle se hai) aur keyboard safalta
  // par focus Close button par jaata hai, sirf tab jab focus khoya ho.
  const cancelKeyboardRef=useRef(false);
  // Order cancel ka confirm ab apne modal mein (native confirm() hata) —
  // upar wale ConfirmModal/useConfirm dekho.
  const [askConfirm, confirmModal] = useConfirm();
  function focusOrderCloseIfKeyboard(){
    if(!cancelKeyboardRef.current)return;
    cancelKeyboardRef.current=false;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(document.activeElement===document.body)
        document.querySelector('[data-order-modal-close]')?.focus();
    }));
  }
  // "Aur orders dikhayein" keyboard se dabane par load ke dauraan button
  // disabled hote hi focus body par gir jaata tha, aur aakhiri page par
  // button DOM se hatne par bhi wahi hota tha. Ab button aria-disabled
  // hai (double-load guard loadingMoreRef pehle se hai), aur aakhiri
  // page par sirf keyboard click par focus pehli nayi order row par
  // (koi nayi row na aayi ho to aakhiri row par) jaata hai.
  const ordersListRef=useRef(null);
  const pendingRowFocusRef=useRef(null);
  useEffect(()=>{
    if(pendingRowFocusRef.current==null)return;
    const rows=ordersListRef.current?.querySelectorAll('[data-order-row]');
    const idx=pendingRowFocusRef.current;
    pendingRowFocusRef.current=null;
    if(rows?.length)rows[Math.min(idx,rows.length-1)]?.focus();
  },[state.orders.length]);

  async function loadMoreOrders(e){
    if(loadingMoreRef.current)return;
    const keyboardClick=e?.detail===0;
    const prevLen=state.orders.length;
    // Tab badalne par OrdersTab unmount hota hai aur orderLimit 25 par
    // reset ho jaata hai, lekin parent ke state.orders mein load kiye
    // hue saare orders rehte hain — limit(orderLimit+25) tab peeche
    // chala jaata tha aur dikh rahe orders list se gayab ho jaate the.
    // Limit hamesha asal loaded count se aage rakho.
    const nextLimit=Math.max(orderLimit,prevLen)+25;
    loadingMoreRef.current=true;
    setLoadingMore(true);
    try{
      const {data,error}=await supabase.from('orders').select('*').neq('status','pending_payment').eq('user_id',state.user?.id).order('created_at',{ascending:false}).limit(nextLimit);
      // Fetch fail par pehle kuch hota hi nahi tha — button chup-chaap wapas
      // aa jaata tha, customer ko lagta tha aur orders hain hi nahi.
      if(error||!data){ showToast('Aur orders load nahi hue — internet check karke dobara try karein'); return; }
      if(setState)setState(prev=>({...prev,orders:data}));
      setOrderLimit(nextLimit);
      const total=state.orderStats?.total;
      if(keyboardClick&&(data.length<nextLimit||(total!=null&&data.length>=total))){
        pendingRowFocusRef.current=prevLen;
        // Nayi row aayi hi na ho to length badlegi nahi aur effect chalega
        // nahi — pending atka na rahe, warna baad ka orders change focus
        // chheen lega.
        setTimeout(()=>{
          if(pendingRowFocusRef.current==null)return;
          pendingRowFocusRef.current=null;
          const rows=ordersListRef.current?.querySelectorAll('[data-order-row]');
          if(rows?.length)rows[rows.length-1]?.focus();
        },150);
      }
    }catch(_){
      showToast('Aur orders load nahi hue — internet check karke dobara try karein');
    }finally{ loadingMoreRef.current=false; setLoadingMore(false); }
  }

  async function viewOrder(o) {
    // List page khule hue der ho gayi ho to o.status purana ho sakta hai —
    // store ne beech mein pack/out-for-delivery kar diya ho tab bhi modal
    // purana status aur Cancel button dikhata tha. Fresh order row laakar
    // wahi dikhao; fetch fail ho to list wala hi rahega.
    // Exception (network throw/abort) par pehle try/catch hi nahi tha —
    // order tap karne par modal chup-chaap khulta hi nahi tha, koi
    // message bhi nahi aata tha. Aur ek order dheema load ho raha ho
    // aur customer dusra order khol le, to pehle wala baad mein aakar
    // dusre ke modal ko purane order se badal deta tha. Ab sirf sabse
    // nayi tap ka result lagta hai, exception par sachcha toast aata hai.
    const seq=++viewOrderSeqRef.current;
    let items, itemsError, fresh;
    try{
      [{ data: items, error: itemsError }, { data: fresh }] = await Promise.all([
        supabase.from('order_items').select('*').eq('order_id', o.id),
        supabase.from('orders').select('*').eq('id', o.id).eq('user_id', state.user?.id).maybeSingle(),
      ]);
    }catch(_){
      if(seq===viewOrderSeqRef.current) showToast('Order details load nahi hue — internet check karke dobara try karein');
      return;
    }
    if(seq!==viewOrderSeqRef.current) return;
    const ord = fresh || o;
    if (fresh && setState) setState(prev=>({...prev,orders:prev.orders.map(x=>x.id===ord.id?{...x,...fresh}:x)}));
    // 'packed' status timeline mein tha hi nahi — pack ho chuke order par
    // curIdx -1 aata tha aur saare step "Awaited" dikhte the, Order Placed
    // bhi (badge sahi "Pack ho gaya" bolta tha, timeline ulta).
    const statuses = ['pending','confirmed','packed','out_for_delivery','delivered'];
    const curIdx   = statuses.indexOf(ord.status);
    const tlSteps  = [
      { icon:'✅', label:'Order Placed',    sub:fmtTime(ord.created_at) },
      { icon:'🏪', label:'Confirmed',        sub:'Store ne accept kiya' },
      { icon:'📦', label:'Pack ho gaya',     sub:'Order pack ho gaya hai' },
      { icon:'🚴', label:'Out for Delivery', sub:'Delivery boy on the way' },
      { icon:'🎉', label:'Delivered',        sub:'Order deliver ho gaya' },
    ];
    // Items fetch fail par pehle khaali list dikhti thi — lagta tha order
    // mein kuch tha hi nahi. Ab sachcha error + dobara try dikhta hai.
    setModal({ o:ord, items:items||[], itemsError:!!itemsError, tlSteps, curIdx });
  }

  async function reorder(orderId) {
    if (!window.RKOrders) { showToast('Buy Again abhi nahi chala — dobara try karein'); return; }
    // Double-tap par dusra reorder pehle ke upar quantity aur badha deta tha
    // (stock cap tak) — guard click ke saath hi lagao.
    if (reorderingRef.current) return;
    reorderingRef.current=true;
    let redirecting=false;
    try {
      // Asal added count dekho — saare item band/stock-khatm hon to pehle bhi
      // "add ho gaye" bolkar khaali cart ke saath home bhej deta tha.
      // Fetch fail (res.error) ko stock-khatm mat bolo.
      const res = await window.RKOrders.reorder(orderId);
      if (res?.error) { showToast('Buy Again nahi chala — internet check karke dobara try karein'); return; }
      const added = res?.added || 0, skipped = res?.skipped || 0;
      if (added > 0) {
        showToast(skipped ? `${added} items cart mein add ho gaye, ${skipped} item stock mein nahi mila 🛒` : 'Items cart mein add ho gaye! 🛒');
        // Redirect 1.6s baad hota hai lekin guard finally mein turant
        // chhoot jaata tha — us beech doosra Buy Again tap poore order ki
        // quantity phir badha deta tha. Safalta par guard redirect tak
        // laga rakho; page kisi wajah se na jaaye to 4s baad chhod do
        // taaki button hamesha ke liye atka na rahe.
        redirecting=true;
        setTimeout(()=>window.location.href='index.html',1600);
        setTimeout(()=>{ reorderingRef.current=false; },4000);
      } else {
        showToast('Is order ke items ab stock mein nahi hain');
      }
    } catch (_) {
      showToast('Buy Again nahi chala — internet check karke dobara try karein');
    } finally {
      if (!redirecting) reorderingRef.current=false;
    }
  }

  async function cancelOrder(o){
    if(cancellingRef.current)return;
    cancellingRef.current=true;
    // COD par paise diye hi nahi hote — refund ka vaada galat tha.
    const isCod=o.payment_method==='cod';
    const confirmed = await askConfirm({
      title:'Order Cancel Karein',
      message:isCod?'Kya aap ye order cancel karna chahte hain?':'Kya aap ye order cancel karna chahte hain? Paise wapas mil jayenge (refund 3-5 working days).',
      confirmLabel:'Haan, Order Cancel Karo',
    });
    if(!confirmed){cancellingRef.current=false;cancelKeyboardRef.current=false;return;}
    setCancelling(true);
    // Exception (network throw/abort) par pehle try/catch hi nahi tha —
    // setCancelling(false) kabhi chalta hi nahi tha, isliye button hamesha
    // "Cancel ho raha hai..." par atka rehta tha aur koi message bhi nahi
    // aata tha. Ab exception par bhi sachcha toast aur finally mein button
    // wapas chalu. Cancel ki shartein bilkul waisi hi hain.
    try{
      // Sirf pending/confirmed order hi cancel ho — screen purani ho aur store
      // ne beech mein pack/out-for-delivery kar diya ho to bina is shart ke
      // woh order bhi cancel ho jaata tha. Koi row update na ho = status
      // aage badh chuka hai; fresh status laakar screen par wahi dikhao.
      const {data,error}=await supabase.from('orders').update({status:'cancelled'})
        .eq('id',o.id).eq('user_id',state.user?.id)
        .in('status',['pending','confirmed'])
        .select('id,status');
      if(error){showToast('Order cancel nahi hua — dobara try karein.');return;}
      if(!data||!data.length){
        // Fresh status laana fail ho jaye to jhootha "store ne aage badha
        // diya" mat bolo — asal wajah pata hi nahi, sachcha message do.
        let fresh=null;
        try{
          const {data:f,error:freshError}=await supabase.from('orders').select('*').eq('id',o.id).eq('user_id',state.user?.id).maybeSingle();
          if(freshError)throw freshError;
          fresh=f;
        }catch(_){
          showToast('Order ka status confirm nahi hua — internet check karke dobara try karein.');
          return;
        }
        if(fresh){
          if(setState)setState(prev=>({...prev,orders:prev.orders.map(x=>x.id===o.id?{...x,...fresh}:x)}));
          const statuses=['pending','confirmed','packed','out_for_delivery','delivered'];
          // Cancel dheema ho aur customer modal band karke doosra order khol
          // le, to purane order ka result naye modal ko badal deta tha — sirf
          // wahi order khula ho tabhi modal update karo (neeche bhi waisa hi).
          setModal(m=>m&&m.o.id===o.id?{...m,o:fresh,curIdx:statuses.indexOf(fresh.status)}:m);
          focusOrderCloseIfKeyboard();
          showToast('Ye order ab cancel nahi ho sakta — store ne ise aage badha diya hai.');
        }else{
          showToast('Ye order ab cancel nahi ho sakta.');
        }
        return;
      }
      if(setState)setState(prev=>({...prev,orders:prev.orders.map(x=>x.id===o.id?{...x,status:'cancelled'}:x)}));
      setModal(m=>m&&m.o.id===o.id?{...m,o:{...m.o,status:'cancelled'}}:m);
      focusOrderCloseIfKeyboard();
      showToast(isCod?'Order cancel ho gaya.':'Order cancel ho gaya. Refund 3-5 working days mein milega.');
    }catch(_){
      showToast('Order cancel nahi hua — dobara try karein.');
    }finally{
      cancellingRef.current=false;
      setCancelling(false);
    }
  }

  return (
    <>
      <Card title={state.loadErrors?.orders&&state.orderStats?.total==null?'My Orders':`My Orders (${state.orderStats?.total ?? state.orders.length})`} icon="📦" noBody>
        {state.orders.length
          ? <div ref={ordersListRef}>{state.orders.map(o=><OrderRow key={o.id} o={o} onClick={()=>viewOrder(o)} onReorder={reorder} dialogExpanded={modal?.o.id===o.id}/>)}</div>
          : state.loadErrors?.orders
            ? <LoadErrorState title="Orders load nahi hue"/>
            : <EmptyState icon="📦" title="Koi order nahi mila" sub="Pehla order place karo!" cta={<>Shop Now <span aria-hidden="true">→</span></>} onCta={()=>window.location.href='index.html'}/>}
      </Card>
      {state.orders.length>=orderLimit&&(state.orderStats?.total==null||state.orders.length<state.orderStats.total)&&(
        <div className="text-center mt-3">
          <button onClick={loadMoreOrders} aria-disabled={loadingMore} aria-busy={loadingMore}
            className="text-[13px] font-bold font-poppins px-5 py-2.5 rounded-xl min-h-10"
            style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>
            {loadingMore?<><span aria-hidden="true">⏳</span> Load ho raha hai...</>:<><span aria-hidden="true">⬇️</span> Aur orders dikhayein</>}
          </button>
        </div>
      )}

      {modal && (
        <div ref={orderModalRef} className="fixed inset-0 z-[90] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="acc-order-modal-title" onClick={()=>setModal(null)}>
          <div className="absolute inset-0" style={{background:'rgba(15,23,42,0.55)'}}/>
          <div onClick={e=>e.stopPropagation()} className="relative w-full md:w-[520px] max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-2xl md:rounded-2xl" style={{background:'var(--card-bg)'}}>
            <div className="flex items-center justify-between px-5 py-4 sticky top-0 z-10" style={{background:'var(--card-bg)', borderBottom:'1px solid var(--border)'}}>
              <h2 id="acc-order-modal-title" className="text-sm font-extrabold font-poppins m-0" style={{color:'var(--dark)'}}>Order {modal.o.order_number}</h2>
              <button onClick={()=>setModal(null)} aria-label="Band karein" className="relative w-8 h-8 rounded-full flex items-center justify-center after:absolute after:content-[''] after:-inset-1" style={{background:'var(--light)', color:'var(--gray)'}}><X aria-hidden="true" size={16}/></button>
            </div>
            <div className="p-5">
              <div className="flex justify-between items-center mb-4">
                <div>
                  <div className="text-[11px] font-poppins mb-0.5" style={{color:'var(--muted)'}}>Total Amount</div>
                  <div className="text-xl font-black font-poppins" style={{color:'var(--primary)'}}>{fmt(modal.o.final_amount)}</div>
                </div>
                <Badge status={modal.o.status}/>
              </div>

              <div className="flex items-center justify-between mb-2.5">
                <div className="text-[11px] font-bold font-poppins uppercase tracking-wide" style={{color:'var(--muted)'}}>Order Status</div>
                {modal.o.updated_at&&<div className="text-[10px] font-poppins" style={{color:'var(--muted)'}}>Last update: {fmtTime(modal.o.updated_at)}</div>}
              </div>
              {(modal.o.status==='cancelled'||modal.o.status==='returned')
                ? <div className="rounded-xl p-3.5 mb-5 text-center text-[13px] font-bold font-poppins" style={{background:'var(--tint-red-bg)',color:'var(--tint-red-text)',border:'1.5px solid var(--tint-red-border)'}}>{modal.o.status==='returned'?<><span aria-hidden="true">↩️</span> Ye order wapas (return) ho gaya hai.</>:(modal.o.payment_method==='cod'?<><span aria-hidden="true">❌</span> Ye order cancel kar diya gaya hai.</>:<><span aria-hidden="true">❌</span> Ye order cancel kar diya gaya hai. Refund 3-5 working days mein milega.</>)}</div>
                : <div className="mb-5">
                {modal.tlSteps.map((step,i)=>{
                  let cls = i<modal.curIdx?'done':i===modal.curIdx?'active':'waiting';
                  if (modal.o.status==='cancelled') cls='waiting';
                  const dotStyle = cls==='done'?{background:'var(--primary-light)',color:'var(--primary)'}
                    :cls==='active'?{background:'var(--primary)',color:'#fff',boxShadow:'0 0 0 4px rgba(211,47,47,0.2)'}
                    :{background:'var(--light)',color:'var(--muted)'};
                  return (
                    // aria-current="step" + sr-only sthiti: done/active/
                    // waiting pehle sirf dot ke rang aur label ke halke/
                    // gehre rang se dikhta tha — screen-reader customer
                    // ko paanchon label ek jaise sunte the, order abhi
                    // kis step par hai aur kaun se step poore ho gaye,
                    // ye pata hi nahi chalta tha (waiting par sirf
                    // 'Awaited' se andaza lagta tha, done vs current
                    // bilkul alag nahi hota tha). Ab current step par
                    // aria-current hai aur har label ke saath sr-only
                    // sthiti hai. Dikhna bilkul waisa hi.
                    <div key={i} className="flex gap-3 mb-2.5" aria-current={cls==='active'?'step':undefined}>
                      <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm flex-shrink-0" style={dotStyle} aria-hidden="true">{step.icon}</div>
                      <div className="pt-1">
                        <div className="text-[13px] font-bold font-poppins" style={{color:cls==='waiting'?'var(--muted)':'var(--dark)'}}>{step.label}<span className="sr-only">{cls==='done'?' — poora ho gaya':cls==='active'?' — order abhi yahan hai':' — baaki hai'}</span></div>
                        <div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{cls!=='waiting'?step.sub:'Awaited'}</div>
                      </div>
                    </div>
                  );
                })}
              </div>}

              <div className="h-px mb-4" style={{background:'var(--border)'}}/>
              <div className="text-[11px] font-bold font-poppins uppercase tracking-wide mb-2.5" style={{color:'var(--muted)'}}>Items Ordered</div>
              {modal.itemsError&&(
                <div className="rounded-xl p-3.5 mb-2 text-center" style={{background:'var(--tint-red-bg)',border:'1.5px solid var(--tint-red-border)'}}>
                  <div className="text-[13px] font-bold font-poppins mb-2" style={{color:'var(--tint-red-text)'}}>Items load nahi hue — internet check karein</div>
                  <button onClick={()=>viewOrder(modal.o)} className="text-[12px] font-bold font-poppins px-4 py-2 rounded-lg min-h-9" style={{background:'var(--primary-light)',color:'var(--primary-dark)'}}>Dobara try karein</button>
                </div>
              )}
              {modal.items.map(it=>(
                <div key={it.id} className="flex items-center justify-between py-2.5 last:border-b-0" style={{borderBottom:'1px solid var(--border)'}}>
                  <div className="flex gap-2.5 items-center">
                    <span className="text-2xl" aria-hidden="true">{it.emoji||'🛒'}</span>
                    <div><div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}>{it.name}</div><div className="text-[11px] font-poppins" style={{color:'var(--muted)'}}>{it.unit} × {it.qty}</div></div>
                  </div>
                  <div className="text-sm font-extrabold font-poppins" style={{color:'var(--dark)'}}>{fmt(it.line_total)}</div>
                </div>
              ))}

              <div className="h-px my-3.5" style={{background:'var(--border)'}}/>
              <div className="text-[11px] font-bold font-poppins uppercase tracking-wide mb-2.5" style={{color:'var(--muted)'}}>Delivery To</div>
              <div className="text-[13px] font-poppins leading-relaxed" style={{color:'var(--text)'}}>
                <b>{modal.o.delivery_name}</b><br/>
                <span aria-hidden="true">📞</span> {modal.o.delivery_phone}<br/>
                <span aria-hidden="true">📍</span> {modal.o.delivery_line1}{modal.o.delivery_line2?', '+modal.o.delivery_line2:''}, {modal.o.delivery_city}{modal.o.delivery_pincode?' - '+modal.o.delivery_pincode:''}
              </div>

              <div className="grid grid-cols-2 gap-2.5 mt-5">
                {modal.o.status==='delivered'
                  ? <button className="w-full text-white font-extrabold font-poppins rounded-xl py-3 text-sm" style={btnPrimaryStyle} onClick={()=>{reorder(modal.o.id);setModal(null);}}><span aria-hidden="true">🔁</span> Reorder</button>
                  : (modal.o.status==='pending'||modal.o.status==='confirmed')
                    ? <button className={`w-full font-extrabold font-poppins rounded-xl py-3 text-sm ${cancelling?'opacity-60 cursor-not-allowed':''}`} style={btnDangerStyle} aria-disabled={cancelling} aria-busy={cancelling} onClick={e=>{cancelKeyboardRef.current=e.detail===0;cancelOrder(modal.o);}}>{cancelling?<><span aria-hidden="true">⏳</span> Cancel ho raha hai...</>:<><span aria-hidden="true">❌</span> Order Cancel Karein</>}</button>
                    : <div/>}
                <button data-order-modal-close className="w-full font-bold font-poppins rounded-xl py-3 text-sm" style={btnSecondaryStyle} onClick={()=>setModal(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmModal}
    </>
  );
}

/* ─── Addresses Tab ───────────────────────── */
// Address form draft isi tab ke sessionStorage mein, account se bandha:
// checkout ke naye-address form ka draft pichhle run mein bach gaya tha,
// lekin Account page ka Add/Edit form sirf React state tha — pura pata
// type karke reload, galti se Back, ya dusra tab kholkar wapas aane par
// bhara form gayab ho jaata tha. Ab wahi form (Edit ho to usi address
// ke saath) wapas khula milta hai. Save/Cancel par draft saaf, tab band
// = draft khatm, dusre account ka draft kabhi nahi dikhta. Sirf form
// wale field bachte hain (Edit par aaye DB ke baaki field nahi), har
// field ki seema input wali hi, kharab data par form band hi rehta hai.
const ACC_ADDR_DRAFT_KEY = 'rk_acc_addr_draft';
function sanitizeAccAddrForm(v) {
  if (!v || typeof v !== 'object') return null;
  const str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
  const form = {
    label: str(v.label, 40),
    line1: str(v.line1, 200),
    line2: str(v.line2, 200),
    city: str(v.city, 60),
    pincode: str(v.pincode, 20).replace(/\D/g, '').slice(0, 6),
    is_default: v.is_default === true,
  };
  if (typeof v.id === 'string' && v.id) form.id = v.id;
  else if (typeof v.id === 'number' && Number.isFinite(v.id)) form.id = v.id;
  const hasContent = form.id != null || form.label.trim() || form.line1.trim() || form.line2.trim() || form.city.trim() || form.pincode.trim();
  return hasContent ? form : null;
}
function AddressesTab({ state, setState, showToast }) {
  const [form, setForm] = useState(null); // null = hidden, {} = new, {id,...} = edit
  const accUid = state.user?.id || null;
  const accFormRef = useRef(form); accFormRef.current = form;
  const accDraftOwnerRef = useRef(null); // form abhi kis account ka hai
  const accDraftRestoredRef = useRef(false);
  useEffect(() => {
    if (accDraftRestoredRef.current || !accUid) return; // auth load ka intezaar
    accDraftRestoredRef.current = true;
    accDraftOwnerRef.current = accUid;
    let d = null;
    try { d = JSON.parse(sessionStorage.getItem(ACC_ADDR_DRAFT_KEY) || 'null'); } catch (e) { /* kharab data — form band hi rahega */ }
    if (!d || typeof d !== 'object') return;
    if (d.uid !== accUid) {
      try { sessionStorage.removeItem(ACC_ADDR_DRAFT_KEY); } catch (e) {}
      return;
    }
    if (accFormRef.current) return; // customer pehle hi form khol chuka hai
    const draft = sanitizeAccAddrForm(d.form);
    if (draft) setForm(draft);
  }, [accUid]);
  useEffect(() => {
    if (!accDraftRestoredRef.current || !accUid) return;
    // Form purane account ka hai aur account badal chuka hai — purana
    // pata naye account ke draft mein mat likho; neeche wala effect
    // form+draft saaf karke owner badal deta hai.
    if (accDraftOwnerRef.current && accDraftOwnerRef.current !== accUid) return;
    accDraftOwnerRef.current = accUid;
    try {
      const clean = sanitizeAccAddrForm(form);
      if (clean) sessionStorage.setItem(ACC_ADDR_DRAFT_KEY, JSON.stringify({ uid: accUid, form: clean }));
      else sessionStorage.removeItem(ACC_ADDR_DRAFT_KEY);
    } catch (e) { /* storage band ho to draft sirf state mein rahega */ }
  }, [form, accUid]);
  useEffect(() => {
    if (!accUid || !accDraftOwnerRef.current || accDraftOwnerRef.current === accUid) return;
    accDraftOwnerRef.current = accUid;
    setForm(null);
    try { sessionStorage.removeItem(ACC_ADDR_DRAFT_KEY); } catch (e) {}
  }, [accUid]);
  const [addrErrField, setAddrErrField] = useState(''); // kis field ki galti hai (aria-invalid ke liye)
  const [addrBusy, setAddrBusy] = useState(false); // save/delete/default double-click guard (UI disabled ke liye)
  // Asli guard ref mein: state update render ke baad lagta hai, isliye tez
  // doosra tap purana false dekh kar doosra save/delete/default bhej deta
  // tha — naya address do baar insert hokar duplicate ban sakta tha.
  // Ref click ke saath hi lagta hai; teeno kaam ek hi guard share karte hain.
  const addrBusyRef = useRef(false);
  // Address delete ka confirm ab apne modal mein (native confirm() hata).
  const [askConfirm, confirmModal] = useConfirm();
  // Save chalte samay form editable tha — dheema save pura hone par
  // setForm(null) beech mein kiye sudhaar mita deta tha, aur customer
  // doosra address Edit/Add khol le to woh naya form band ho jaata tha.
  // Isliye busy rehne tak form ke inputs/Edit/Add/Cancel band rehte hain.

  // Reload fail ho to purani list hi rehti hai — pehle error check hi nahi
  // tha, isliye save/delete/default ke baad success toast aa jaata tha lekin
  // list purani dikhti thi (naya address gayab lagta tha, duplicate ka risk;
  // delete hua address dikhta rehta tha). Ab fail loadErrors mein yaad
  // rehta hai (upar banner + Dobara try) aur caller ko sach pata chalta hai.
  async function reloadAddrs() {
    try {
      const {data,error}=await supabase.from('addresses').select('*').eq('user_id',state.user.id).order('is_default',{ascending:false});
      if (error||!data) throw error||new Error('addresses reload fail');
      setState(s=>({...s,addresses:data,loadErrors:{...s.loadErrors,addresses:false}}));
      return true;
    } catch(err) {
      setState(s=>({...s,loadErrors:{...s.loadErrors,addresses:true}}));
      return false;
    }
  }

  // Keyboard se dabane (detail===0) par kaam pura hone ke baad focus
  // wapas rakho: Save/Delete/Set Default safalta par button DOM se hat
  // jaata hai aur focus body par gir jaata tha — Tab page ke upar se
  // phir shuru karna padta tha. Sirf tab jab focus sach mein body par
  // gira ho, beech mein Tab karne par focus nahi chheenta.
  function focusAddrAfter(idx) {
    setTimeout(()=>{
      if (document.activeElement && document.activeElement!==document.body) return;
      const edits=document.querySelectorAll('[data-addr-edit]');
      const target=(idx!=null&&edits.length)?edits[Math.min(idx,edits.length-1)]:document.querySelector('[data-addr-add]');
      target?.focus();
    },50);
  }

  async function saveAddr(e) {
    const keyboard = e?.detail===0;
    if (addrBusyRef.current) return;
    addrBusyRef.current = true;
    const line1 = form.line1?.trim();
    const line2 = form.line2?.trim();
    const city  = form.city?.trim();
    const pin   = form.pincode?.trim();
    // Bharatiya PIN 0 se shuru nahi hota (pehla ank 1-9) — checkout jaisa
    // hi niyam: 000000/012345 jaisa galat pincode address mein save nahi hoga.
    const badField = !line1?'line1':!isValidPlaceText(line2)?'line2':!isValidPlaceText(city)?'city':!/^[1-9]\d{5}$/.test(pin)?'pincode':'';
    if (badField) { addrBusyRef.current = false; setAddrErrField(badField); showToast('Address, landmark, city aur 6-digit pincode zaroori hai!'); document.getElementById({line1:'acc-addr-line1',line2:'acc-addr-line2',city:'acc-addr-city',pincode:'acc-addr-pin'}[badField])?.focus(); return; }
    setAddrErrField('');
    const payload = { label:form.label||'Home', line1, line2, city, pincode:pin, is_default:!!form.is_default, id:form.id||undefined };
    setAddrBusy(true);
    try {
      let saved;
      if (window.RKProfile) {
        // RKProfile maujood ho to usi ka result final hai. Pehle null (fail)
        // aane par neeche wala fallback dobara insert/update kar deta tha —
        // pehla save server par ho chuka ho lekin jawab kho gaya ho to
        // duplicate address ban jaata tha, aur stale edit par fallback pehle
        // asal default unset karke phir fail hota tha (zero default).
        saved = await window.RKProfile.saveAddress(state.user.id, payload);
      } else {
        // Fallback sirf RKProfile script na load hui ho tab. Pehle address
        // save confirm karo, phir baaki ka default hatao (profile.js jaisa
        // kram) — ulta kram save fail par zero default chhod deta tha.
        const {id:addrId,...fields}=payload;
        if (addrId) { const {data,error}=await supabase.from('addresses').update(fields).eq('id',addrId).eq('user_id',state.user.id).select().single(); if (!error) saved=data; }
        else { const {data,error}=await supabase.from('addresses').insert({...fields,user_id:state.user.id}).select().single(); if (!error) saved=data; }
        if (saved&&payload.is_default) {
          const unsetOthers=()=>supabase.from('addresses').update({is_default:false}).eq('user_id',state.user.id).neq('id',saved.id);
          let {error:unsetErr}=await unsetOthers();
          if (unsetErr) ({error:unsetErr}=await unsetOthers());
          // Address sach mein save hai, isliye saved hi rakho — fail bolne
          // par user dobara save karke duplicate bana dega.
          if (unsetErr) console.error('[Account] saveAddr (unset others):',unsetErr.message);
        } else if (saved) {
          // profile.js jaisa hi invariant: pehla address default tick bina
          // save ho, akela default edit karke toggle band ho, ya purane
          // data mein koi default na ho to account bina DEFAULT ke reh
          // jaata tha. Save confirm hone ke baad dekho — default hai to
          // kuch mat chhedo, na ho to yahi address default bane. Fail par
          // ek retry, phir bhi fail ho to saved hi rakho (duplicate risk).
          const ensureDefault=async()=>{
            const {data:defaults,error:defaultErr}=await supabase.from('addresses').select('id').eq('user_id',state.user.id).eq('is_default',true).limit(1);
            if (defaultErr) throw defaultErr;
            if (defaults&&defaults.length) return null;
            const {data:promoted,error:promoteErr}=await supabase.from('addresses').update({is_default:true}).eq('id',saved.id).eq('user_id',state.user.id).select().single();
            if (promoteErr) throw promoteErr;
            return promoted;
          };
          try { const promoted=await ensureDefault(); if (promoted) saved=promoted; }
          catch(e) {
            try { const promoted=await ensureDefault(); if (promoted) saved=promoted; }
            catch(e2) { console.error('[Account] saveAddr (ensure default):',e2&&e2.message); }
          }
        }
      }
      if (saved) {
        const reloaded = await reloadAddrs();
        setForm(null);
        if (keyboard) focusAddrAfter(null);
        showToast(reloaded
          ? 'Address save ho gaya! 📍'
          : 'Address save ho gaya, lekin list refresh nahi hui — page dobara load karke check karein, dobara save mat karein');
      } else {
        // List DB se fresh: save asal mein ho chuka ho to user use dekh kar
        // dobara save (duplicate) nahi karega. Reload bhi fail ho to list
        // purani hai — "list check karo" bolna jhooth hoga.
        const reloaded = await reloadAddrs();
        showToast(reloaded
          ? 'Address save nahi hua — list check karke dobara try karein'
          : 'Address save confirm nahi hua aur list bhi refresh nahi hui — page dobara load karke check karein, phir hi dobara save karein');
      }
    } catch(err) {
      const reloaded = await reloadAddrs();
      showToast(reloaded
        ? 'Address save nahi hua — list check karke dobara try karein'
        : 'Address save confirm nahi hua aur list bhi refresh nahi hui — page dobara load karke check karein, phir hi dobara save karein');
    } finally { addrBusyRef.current = false; setAddrBusy(false); }
  }

  async function deleteAddr(id, idx, e) {
    const keyboard = e?.detail===0;
    if (addrBusyRef.current) return;
    addrBusyRef.current = true;
    const confirmed = await askConfirm({
      title:'Address Delete Karein',
      message:'Yeh address delete karein? Ye wapas nahi aayega.',
      confirmLabel:'Haan, Delete Karo',
    });
    if (!confirmed) { addrBusyRef.current = false; return; }
    setAddrBusy(true);
    try {
      // Pehle result dekhe bina hi local list se hata kar success toast
      // jaata tha — DB delete fail ho to address reload par wapas aa
      // jaata tha. Default delete hone par RKProfile doosre address ko
      // default banata hai, isliye success par list DB se fresh laao
      // (warna DEFAULT badge reload tak kahin nahi dikhta tha).
      let ok;
      if (window.RKProfile) ok = await window.RKProfile.deleteAddress(state.user.id, id);
      else {
        const {data,error}=await supabase.from('addresses').delete().eq('id',id).eq('user_id',state.user.id).select('is_default');
        ok=!error&&data&&data.length>0;
        // Fallback mein bhi profile.js jaisa promote: default delete ho to
        // sabse naya bacha address default bane, warna account bina
        // DEFAULT ke reh jaata tha. Delete ho chuka hai, isliye promote
        // fail ho to bhi ok sachcha (true) hi rehta hai, sirf log hota hai.
        if (ok&&data[0].is_default) {
          try {
            const {data:remaining,error:remErr}=await supabase.from('addresses').select('id').eq('user_id',state.user.id).order('created_at',{ascending:false}).limit(1);
            if (remErr) console.error('[Account] deleteAddr (remaining):',remErr.message);
            else if (remaining&&remaining.length) {
              const {error:promoteErr}=await supabase.from('addresses').update({is_default:true}).eq('id',remaining[0].id).eq('user_id',state.user.id);
              if (promoteErr) console.error('[Account] deleteAddr (promote):',promoteErr.message);
            }
          } catch(e) { console.error('[Account] deleteAddr (promote):',e&&e.message); }
        }
      }
      // Fail par bhi list DB se fresh: address doosri tab se pehle hi delete
      // ho chuka ho to purani list mein wo dikhta rehta tha aur har retry
      // phir fail hota tha. Reload fail ho to list purani hai — toast mein
      // saaf bolo, warna delete hua address dikhne par user confuse hoga.
      const reloaded = await reloadAddrs();
      // Jo address Edit form mein khula tha wahi delete ho gaya ho to
      // form band karo — warna uska draft reload par wapas khulkar
      // delete hue address ko save karne ki koshish karwata.
      if (ok && accFormRef.current?.id === id) { setForm(null); setAddrErrField(''); }
      if (keyboard && ok) focusAddrAfter(idx);
      showToast(ok
        ? (reloaded?'Address delete ho gaya!':'Address delete ho gaya, lekin list refresh nahi hui — page dobara load karke check karein')
        : (reloaded?'Address delete nahi hua — dobara try karein':'Address delete confirm nahi hua aur list bhi refresh nahi hui — page dobara load karke check karein'));
    } catch(err) {
      const reloaded = await reloadAddrs();
      showToast(reloaded
        ? 'Address delete nahi hua — list check karke dobara try karein'
        : 'Address delete confirm nahi hua aur list bhi refresh nahi hui — page dobara load karke check karein');
    } finally { addrBusyRef.current = false; setAddrBusy(false); }
  }

  async function setDefault(id, idx, e) {
    const keyboard = e?.detail===0;
    if (addrBusyRef.current) return;
    addrBusyRef.current = true;
    setAddrBusy(true);
    try {
      let ok;
      if (window.RKProfile) ok = await window.RKProfile.setDefaultAddress(state.user.id, id);
      else {
        // .select() + row check: stale id par 0-row update bhi error=null
        // deta tha, phir unset asal default hata deta tha (zero default).
        const {data,error}=await supabase.from('addresses').update({is_default:true}).eq('id',id).eq('user_id',state.user.id).select('id');
        if (!error&&data&&data.length) { const {error:e2}=await supabase.from('addresses').update({is_default:false}).eq('user_id',state.user.id).neq('id',id); ok=!e2; }
        else ok=false;
      }
      const reloaded = await reloadAddrs();
      if (keyboard && ok) focusAddrAfter(idx);
      showToast(ok
        ? (reloaded?'Default address set ho gaya! ✅':'Default address set ho gaya, lekin list refresh nahi hui — page dobara load karke check karein')
        : (reloaded?'Default set nahi hua — dobara try karein':'Default set confirm nahi hua aur list bhi refresh nahi hui — page dobara load karke check karein'));
    } catch(err) {
      const reloaded = await reloadAddrs();
      showToast(reloaded
        ? 'Default set nahi hua — list check karke dobara try karein'
        : 'Default set confirm nahi hua aur list bhi refresh nahi hui — page dobara load karke check karein');
    } finally { addrBusyRef.current = false; setAddrBusy(false); }
  }

  const f = form||{};
  const upd = v => setForm(s=>({...s,...v}));

  return (
    <>
      <Card title={state.loadErrors?.addresses?'Saved Addresses':`Saved Addresses (${state.addresses.length})`} icon="📍" action={<CardActionBtn dataAttr="data-addr-add" onClick={()=>{ if(!addrBusyRef.current){ setForm({}); setAddrErrField(''); } }} disabled={addrBusy}>+ Add New</CardActionBtn>} noBody>
        {state.addresses.length
          ? state.addresses.map((a,idx)=>(
            <div key={a.id} className="flex gap-3 items-start px-4 md:px-5 py-3.5 last:border-b-0" style={{borderBottom:'1px solid var(--border)'}}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center text-base flex-shrink-0" style={{background:'var(--primary-light)'}} aria-hidden="true">{addrIcon(a.label)}</div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="text-[13px] font-extrabold font-poppins" style={{color:'var(--dark)'}}>{a.label}</span>
                  {a.is_default&&<span className="text-white text-[9px] font-extrabold font-poppins px-1.5 py-0.5 rounded-full" style={{background:'var(--primary)'}}>DEFAULT</span>}
                </div>
                <div className="text-[11px] font-poppins leading-snug" style={{color:'var(--gray)'}}>{a.line1}{a.line2?', '+a.line2:''}<br/>{a.city}{a.pincode?' - '+a.pincode:''}</div>
                <div className="flex gap-1.5 mt-2 flex-wrap">
                  <button data-addr-edit onClick={()=>{ if(!addrBusyRef.current){ setForm({...a}); setAddrErrField(''); } }} aria-label={`Edit — ${a.label||'Saved'} address`} aria-disabled={addrBusy} className={`relative after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 text-[11px] font-bold font-poppins px-2.5 py-1 min-h-8 rounded-md ${addrBusy?'opacity-60':''}`} style={{background:'var(--tint-blue-bg)',color:'var(--tint-blue-text)'}}><span aria-hidden="true">✏️</span> Edit</button>
                  <button onClick={e=>deleteAddr(a.id,idx,e)} aria-label={`Delete — ${a.label||'Saved'} address`} aria-disabled={addrBusy} aria-busy={addrBusy} className={`relative after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 text-[11px] font-bold font-poppins px-2.5 py-1 min-h-8 rounded-md ${addrBusy?'opacity-60':''}`} style={{background:'var(--tint-red-bg)',color:'var(--red)'}}><span aria-hidden="true">🗑️</span> Delete</button>
                  {!a.is_default&&<button onClick={e=>setDefault(a.id,idx,e)} aria-label={`Set Default — ${a.label||'Saved'} address`} aria-disabled={addrBusy} aria-busy={addrBusy} className={`relative after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 text-[11px] font-bold font-poppins px-2.5 py-1 min-h-8 rounded-md ${addrBusy?'opacity-60':''}`} style={{background:'var(--primary-light)',color:'var(--primary)'}}><span aria-hidden="true">✓</span> Set Default</button>}
                </div>
              </div>
            </div>
          ))
          : state.loadErrors?.addresses
            ? <LoadErrorState title="Addresses load nahi hue"/>
            : <EmptyState icon="📍" title="Koi address nahi" sub="Delivery ke liye address add karo" cta="+ Add Address" onCta={()=>{ if(!addrBusyRef.current){ setForm({}); setAddrErrField(''); } }} ctaDisabled={addrBusy}/>}
      </Card>

      {form!==null && (
        <Card title={f.id?<><span aria-hidden="true">✏️</span> Edit Address</>:<><span aria-hidden="true">➕</span> New Address</>}>
          <div className="mb-3">
            {/* Label asal mein input se juda hai (htmlFor+id, baaki
                field jaisa): pehle label par click karne se field
                focus hi nahi hota tha aur aria-label "Address label"
                dikhai dene wale "Label" se alag tha — voice-control
                se "Label" bolkar field chuna nahi ja sakta tha. */}
            <label className={labelCls} htmlFor="acc-addr-label" style={{color:'var(--gray)'}}>Label</label>
            <input id="acc-addr-label" maxLength={40} className={inputCls} style={inputStyle} name="address-label" autoComplete="off" enterKeyHint="next" placeholder="e.g. Home / Office" readOnly={addrBusy} value={f.label||''} onChange={e=>upd({label:e.target.value})}/>
          </div>
          <div className="mb-3">
            <label className={labelCls} htmlFor="acc-addr-line1" style={{color:'var(--gray)'}}>Address Line 1 *</label>
            <input id="acc-addr-line1" maxLength={200} className={inputCls} style={inputStyle} name="address-line1" autoComplete="address-line1" enterKeyHint="next" placeholder="House no., Street name" readOnly={addrBusy} value={f.line1||''} aria-invalid={addrErrField==='line1'?true:undefined} aria-describedby={addrErrField==='line1'?'acc-addr-form-error':undefined} onChange={e=>{upd({line1:e.target.value});if(addrErrField==='line1')setAddrErrField('');}} required/>
          </div>
          <div className="mb-3">
            <label className={labelCls} htmlFor="acc-addr-line2" style={{color:'var(--gray)'}}>Address Line 2 (Landmark) *</label>
            <input id="acc-addr-line2" maxLength={200} className={inputCls} style={inputStyle} name="address-line2" autoComplete="address-line2" enterKeyHint="next" placeholder="Mohalla, Landmark" readOnly={addrBusy} value={f.line2||''} aria-invalid={addrErrField==='line2'?true:undefined} aria-describedby={addrErrField==='line2'?'acc-addr-form-error':undefined} onChange={e=>{upd({line2:e.target.value});if(addrErrField==='line2')setAddrErrField('');}} required/>
          </div>
          <div className="grid grid-cols-2 gap-2.5 mb-3">
            <div>
              <label className={labelCls} htmlFor="acc-addr-city" style={{color:'var(--gray)'}}>City *</label>
              <input id="acc-addr-city" maxLength={60} className={inputCls} style={inputStyle} name="city" autoComplete="address-level2" enterKeyHint="next" autoCapitalize="words" readOnly={addrBusy} value={f.city||''} aria-invalid={addrErrField==='city'?true:undefined} aria-describedby={addrErrField==='city'?'acc-addr-form-error':undefined} onChange={e=>{upd({city:e.target.value});if(addrErrField==='city')setAddrErrField('');}} required/>
            </div>
            <div>
              <label className={labelCls} htmlFor="acc-addr-pin" style={{color:'var(--gray)'}}>Pincode *</label>
              <input id="acc-addr-pin" className={inputCls} style={inputStyle} name="postal-code" autoComplete="postal-code" inputMode="numeric" enterKeyHint="done" placeholder="6-digit pincode" type="tel" readOnly={addrBusy} value={f.pincode||''} maxLength={6} aria-invalid={addrErrField==='pincode'?true:undefined} aria-describedby={addrErrField==='pincode'?'acc-addr-form-error':undefined} onChange={e=>{upd({pincode:e.target.value.replace(/\D/g,'').slice(0,6)});if(addrErrField==='pincode')setAddrErrField('');}} required/>
            </div>
          </div>
          {addrErrField&&<div id="acc-addr-form-error" className="text-[11px] font-poppins font-semibold -mt-1 mb-3" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> {addrErrField==='line1'?'Pura pata zaroori hai':addrErrField==='line2'?'Sahi landmark daalein — sirf ank/symbol nahi chalega':addrErrField==='city'?'Sahi city daalein — sirf ank/symbol nahi chalega':'Sahi 6-digit pincode daalein'}</div>}
          <div className="flex items-center gap-2.5 mb-4">
            <Toggle on={!!f.is_default} disabled={addrBusy} label="Set as default delivery address" onClick={()=>{ if(!addrBusyRef.current) upd({is_default:!f.is_default}); }}/>
            <span className="text-[13px] font-semibold font-poppins" style={{color:'var(--text)'}}>Set as default delivery address</span>
          </div>
          <button className={`w-full text-white font-extrabold font-poppins rounded-xl py-3 text-sm ${addrBusy?'opacity-60':''}`} style={btnPrimaryStyle} onClick={saveAddr} aria-disabled={addrBusy} aria-busy={addrBusy}>{addrBusy?<><span aria-hidden="true">⏳</span> Saving...</>:<><span aria-hidden="true">💾</span> Save Address</>}</button>
          <div className="h-2.5"/>
          <button className={`w-full font-bold font-poppins rounded-xl py-3 text-sm ${addrBusy?'opacity-60':''}`} style={btnSecondaryStyle} aria-disabled={addrBusy} onClick={e=>{ if(addrBusyRef.current) return; setForm(null); setAddrErrField(''); if(e.detail===0) focusAddrAfter(null); }}>Cancel</button>
        </Card>
      )}

      {confirmModal}
    </>
  );
}

/* ─── Profile Tab ─────────────────────────── */
function ProfileTab({ state, setState, showToast }) {
  const [name, setName]    = useState(state.profile?.name||'');
  const [phone, setPhone]  = useState(normalizePhone(state.profile?.phone));
  const [preview, setPreview] = useState(null);
  const [file, setFile]    = useState(null);
  const [saving, setSaving]= useState(false);
  // Save chalte samay naam/phone/photo badalna mumkin tha — dheema save
  // pura hone par safalta ka toast naye sudhaar par bhi lag jaata tha
  // (jo save hue hi nahi), aur beech mein chuni nayi photo setFile(null)
  // se mit jaati thi. Busy rehne tak inputs band rehte hain.
  const [errField, setErrField] = useState(''); // 'name' | 'phone' (aria-invalid ke liye)
  const avatarPickRef = useRef(0);
  // Save guard sirf state (saving) mein tha — state update render ke baad
  // lagta hai, isliye tez doosra tap purana false dekh kar photo upload +
  // profile upsert do baar bhej deta tha. Ref guard click ke saath hi
  // lagta hai; state sirf disabled dikhane ke liye hai.
  const savingRef = useRef(false);

  const p = state.profile||{};

  // Profile load fail hua ho to form metadata/ghost values se bhara hota hai —
  // Save dabane par asal naam/phone/photo khaali values se overwrite ho
  // jaate. Isliye load-error dikhao, edit tabhi jab asal profile aaya ho.
  if (state.loadErrors?.profile) return (
    <Card title="Edit Profile" icon="👤" noBody>
      <LoadErrorState title="Profile load nahi hua"/>
    </Card>
  );

  function previewAvatar(e) {
    // Save chalte samay nayi photo chuni jaaye to safalta par setFile(null)
    // use mita deta tha (upar wala note) — isliye beech mein photo badlav
    // rukta hai, lekin input disabled nahi hai (focus bana rehta hai).
    if (savingRef.current) { e.target.value=''; showToast('Profile save ho raha hai — photo thodi der mein chunein'); return; }
    const f = e.target.files[0]; if (!f) return;
    if (!f.type.startsWith('image/')) { showToast('Sirf photo file (JPG/PNG) chunein!'); e.target.value=''; return; }
    if (f.size > 2*1024*1024) { showToast('Photo 2MB se chhoti honi chahiye!'); e.target.value=''; return; }
    // Do photo jaldi-jaldi chunein to pehli ka dheema read baad mein
    // aakar preview pehli photo ka dikha deta tha, jabki Save dusri
    // photo upload karta tha. Sirf sabse nayi chuni photo ka preview
    // lage; read fail ho to file bhi hatao taaki bina dekhi photo
    // chup-chaap save na ho jaaye.
    const pick = ++avatarPickRef.current;
    setFile(f);
    const r = new FileReader();
    r.onload = ev => { if (avatarPickRef.current === pick) setPreview(ev.target.result); };
    r.onerror = r.onabort = () => {
      if (avatarPickRef.current !== pick) return;
      setFile(null); setPreview(null);
      const inp = document.getElementById('avatarInput'); if (inp) inp.value = '';
      showToast('Photo padh nahi paaye — dobara chunein');
    };
    try { r.readAsDataURL(f); } catch (err) { r.onerror(); }
  }

  async function saveProfile() {
    if (savingRef.current) return; // double-tap par photo/profile do baar save na ho
    savingRef.current = true;
    if (!isValidPersonName(name)) { savingRef.current=false; setErrField('name'); showToast(name.trim()?'Sahi naam daalein — sirf ank/symbol nahi chalega!':'Naam zaroori hai!'); document.getElementById('acc-profile-name')?.focus(); return; }
    const phone10 = normalizePhone(phone);
    if (phone.trim() && !/^[6-9]\d{9}$/.test(phone10)) { savingRef.current=false; setErrField('phone'); showToast('Sahi 10-digit mobile number daalein!'); document.getElementById('acc-profile-phone')?.focus(); return; }
    setErrField('');
    setSaving(true);
    let avatar_url = p.avatar_url||null;
    // Photo upload fail ho to naam/phone save ho sakta hai, lekin aakhir mein
    // sirf "Profile update ho gaya" bolne se user samajhta tha nayi photo bhi
    // save ho gayi — jabki purani photo hi rehti thi. Fail yaad rakho aur
    // final message mein saaf batao; file rakho taaki dobara try ho sake.
    let photoFailed=false;
    if (file) {
      try {
        const { url, error: upErr } = await uploadToCloudinary(file, `myshop/avatars/${state.user.id}`);
        if (upErr || !url) photoFailed=true;
        else avatar_url = url;
      } catch(err) { photoFailed=true; }
    }
    let updated=null;
    try {
      if (window.RKProfile) updated=await window.RKProfile.updateProfile(state.user.id,{name:name.trim(),phone:phone10,avatar_url});
      if (!updated) {
        const {data,error}=await supabase.from('profiles').upsert({id:state.user.id,name:name.trim(),phone:phone10,avatar_url,email:state.user.email,updated_at:new Date().toISOString()}).select().single();
        if (error) showToast('⚠️ Save error: '+error.message); else updated=data;
      }
    } catch(err) { showToast('⚠️ Error: '+(err.message||err)); }
    savingRef.current=false;
    setSaving(false);
    if (updated) {
      setState(s=>({...s,profile:updated}));
      if (photoFailed) showToast('Profile save ho gaya, lekin photo upload nahi hua — photo dobara chunein ya Save dobara dabayein ⚠️');
      else {
        // Save ho chuki photo state mein reh jaaye to agle Save par wahi
        // photo bina wajah dobara upload hoti thi.
        if (file) { setFile(null); setPreview(null); const inp=document.getElementById('avatarInput'); if (inp) inp.value=''; }
        showToast('Profile update ho gaya! ✅');
      }
    } else if (photoFailed) showToast('⚠️ Photo upload fail — profile bhi save nahi hua, dobara try karein');
  }

  return (
    <Card title="Edit Profile" icon="👤">
      {/* File input pehle display:none (hidden) tha — keyboard/screen-reader
          user photo change kar hi nahi sakta tha (focus kabhi aata hi nahi).
          Ab sr-only hai (focusable, dikhai nahi deta) aur label se pehle hai
          taaki account.css ka :focus-visible + label ring kaam kare. */}
      {/* Save ke dauran disabled hone se keyboard Tab ispar aata hi nahi tha
          aur label click chup-chaap kuch nahi karta tha. Ab aria-disabled
          hai — click par picker nahi khulta, wajah toast mein milti hai,
          focus bana rehta hai. previewAvatar mein bhi wahi guard hai. */}
      <input type="file" id="avatarInput" accept="image/*" className="sr-only" aria-disabled={saving} aria-busy={saving} onClick={e=>{ if (savingRef.current) { e.preventDefault(); showToast('Profile save ho raha hai — photo thodi der mein chunein'); } }} onChange={previewAvatar}/>
      <label htmlFor="avatarInput" className="block rounded-2xl">
        <div className={`flex items-center gap-3.5 rounded-2xl p-4 mb-4 transition-colors ${saving?'opacity-60 cursor-not-allowed':'cursor-pointer'}`} style={{background:'var(--light)', border:'1.5px solid var(--border)'}}>
          <div className="w-16 h-16 rounded-full flex items-center justify-center text-3xl overflow-hidden flex-shrink-0" style={{background:'var(--primary-light)', border:'3px solid var(--primary)'}}>
            {preview ? <img src={preview} alt="" draggable={false} className="w-full h-full object-cover rounded-full"/> : <SafeImg src={p.avatar_url} alt="" className="w-full h-full object-cover rounded-full" fallback={<span aria-hidden="true">{p.name?p.name[0].toUpperCase():'👤'}</span>}/>}
          </div>
          <div>
            <div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}><span aria-hidden="true">📷</span> Photo Change Karo</div>
            <div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>JPG, PNG • Max 2MB</div>
          </div>
        </div>
      </label>

      <div className="mb-3">
        <label className={labelCls} htmlFor="acc-profile-name" style={{color:'var(--gray)'}}>Full Name *</label>
        <input id="acc-profile-name" maxLength={80} className={inputCls} style={inputStyle} name="name" autoComplete="name" enterKeyHint="next" autoCapitalize="words" readOnly={saving} value={name} aria-invalid={errField==='name'?true:undefined} aria-describedby={errField==='name'?'acc-profile-name-error':undefined} onChange={e=>{setName(e.target.value);if(errField==='name')setErrField('');}} placeholder="Aapka naam" required/>
        {errField==='name'&&<div id="acc-profile-name-error" className="text-[11px] font-poppins font-semibold mt-1" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> {name.trim()?'Sahi naam daalein — sirf ank/symbol nahi chalega':'Naam zaroori hai'}</div>}
      </div>
      <div className="mb-3">
        <label className={labelCls} htmlFor="acc-profile-email" style={{color:'var(--gray)'}}>Email</label>
        <input id="acc-profile-email" className={inputCls} style={{...inputStyle, background:'var(--light)', color:'var(--gray)', cursor:'not-allowed'}} name="email" autoComplete="email" type="email" value={p.email||''} readOnly placeholder="Email"/>
      </div>
      <div className="mb-3">
        <label className={labelCls} htmlFor="acc-profile-phone" style={{color:'var(--gray)'}}>Phone Number</label>
        <input id="acc-profile-phone" className={inputCls} style={inputStyle} name="phone" autoComplete="tel-national" inputMode="numeric" enterKeyHint="done" readOnly={saving} value={phone} aria-invalid={errField==='phone'?true:undefined} aria-describedby={errField==='phone'?'acc-profile-phone-error':undefined} onChange={e=>{setPhone(phoneInputValue(e.target.value));if(errField==='phone')setErrField('');}} placeholder="10-digit mobile" type="tel" maxLength={15}/>
        {errField==='phone'&&<div id="acc-profile-phone-error" className="text-[11px] font-poppins font-semibold mt-1" style={{color:'var(--red)'}} role="alert"><span aria-hidden="true">⚠️</span> Sahi 10-digit mobile number daalein (jaise 9876543210)</div>}
      </div>
      <div className="rounded-xl px-3.5 py-3 text-[12px] font-poppins leading-relaxed mb-3.5" style={{background:'var(--tint-neutral-bg)', border:'1.5px solid var(--tint-neutral-border)', color:'var(--tint-neutral-text)'}}>
        <span aria-hidden="true">📅</span> Member since: <b>{memberSince(p.created_at||state.user?.created_at)}</b>
        &nbsp;•&nbsp; <span aria-hidden="true">🆔</span> ID: <span className="text-[10px] opacity-60">{state.user?.id?.slice(0,8)}…</span>
      </div>
      {/* Keyboard se Save dabate hi disabled hone par focus body par gir jaata tha aur save ke baad wapas nahi aata tha. Ab aria-disabled hai — double-save guard savingRef mein pehle se hai, naam/phone inputs readOnly hain taaki beech mein badlav na ho lekin focus bana rahe. */}
      <button className={`w-full text-white font-extrabold font-poppins rounded-xl py-3 text-sm ${saving?'opacity-60':''}`} style={btnPrimaryStyle} onClick={saveProfile} aria-disabled={saving} aria-busy={saving}>{saving?<><span aria-hidden="true">⏳</span> Saving...</>:<><span aria-hidden="true">💾</span> Profile Save Karo</>}</button>
    </Card>
  );
}

/* ─── Wishlist Tab ────────────────────────── */
function WishlistTab({ state, setState, showToast, priceAlerts, toggleAlert }) {
  // Wishlist row purana snapshot hai (add karte waqt ka naam/daam/unit/photo) —
  // daam badal jaaye ya multi-unit product ho to dikhne wala daam aur Add par
  // cart me jaane wala (default pack ka) daam alag ho jaata tha, aur stock
  // khatm/band product bhi normal dikhta tha. Isliye fresh product laakar
  // card wala pack hi dikhao; fetch fail ho to snapshot hi rahega.
  const [fresh,setFresh]=useState({});
  // freshLoaded sirf boolean tha — wishlist badalne par (naya item judne
  // par) purana true rehta tha aur naye item ka fresh record na milne par
  // use jhootha "Ab available nahi hai" dikh jaata tha. Ab ye yaad rakho
  // ki fresh data kis wishKey ke liye aaya hai; unavailable sirf usi
  // key ke load hone ke baad bolo.
  const [freshLoadedKey,setFreshLoadedKey]=useState('');
  // Kharid badge sirf authorized role (super_admin/admin/manager) ko —
  // App.jsx wala hi gate (app_metadata role ya admin_team), asal raksha
  // product_unit_costs ki RLS hai. Customer ke liye costs hamesha null.
  const [unitCosts,setUnitCosts]=useState(null);
  useEffect(()=>{
    let alive=true;
    (async()=>{
      try{
        const authUser=state.user;
        if(!authUser)return;
        let allowed=ADMIN_ONLY_ROLES.includes(authUser.app_metadata?.role);
        if(!allowed){
          const {data}=await supabase.from('admin_team').select('role,is_active').eq('user_id',authUser.id).maybeSingle();
          allowed=!!(data&&data.is_active&&ADMIN_ONLY_ROLES.includes(data.role));
        }
        if(!allowed||!alive)return;
        const {data:costRows}=await supabase.from('product_unit_costs').select('product_id,unit_label,cost_price');
        if(alive&&costRows)setUnitCosts(Object.fromEntries(costRows.map(c=>[`${c.product_id}::${c.unit_label}`,c.cost_price])));
      }catch{/* customer hi rahega — badge nahi dikhega */}
    })();
    return()=>{alive=false;};
  },[state.user?.id]);
  const addAllBusyRef=useRef(false);
  const [addingAll,setAddingAll]=useState(false);
  // Single Add ka double-tap guard (Add All/Buy Again jaisa) — bina iske
  // do tez tap dono fetch karke stock-cap check purane cart par karte the
  // aur quantity 2 badh jaati thi, stock se zyada bhi ja sakti thi.
  const addBusyRef=useRef(new Set());
  const [addingKeys,setAddingKeys]=useState(()=>new Set());
  // Remove ka per-row guard — multi-pack product ke har pack row par
  // Remove button hai lekin DB row ek hi hai; guard bina dheeme delete
  // ke dauraan dusre pack row (ya wahi button dobara) tap karne par
  // dusra delete bhi jaata tha aur "hata diya" toast do baar aata tha.
  const removeBusyRef=useRef(new Set());
  const [removingIds,setRemovingIds]=useState(()=>new Set());
  const wishKey=state.wishlist.map(w=>w.product_id).filter(Boolean).join(',');
  useEffect(()=>{
    if(!wishKey){ setFresh({}); setFreshLoadedKey(''); return; }
    let alive=true;
    let retryTimer=null;
    // Pehla fetch fail ho jaye to pehle koi retry nahi tha aur exception
    // par unhandled rejection aata tha — purana snapshot daam/stock tab
    // khule rehne tak dikhta rehta tha chahe internet turant wapas aa
    // jaye. Ab error/exception par seemit retry (2s/5s/15s, dataHooks
    // jaisa); retry ke dauraan snapshot/maujooda fresh hi dikhta hai,
    // kuch mit-ta nahi.
    const load=async(attempt=0)=>{
      try{
        const {data,error}=await supabase.from('products').select('*,product_images(image_url,is_default,sort_order)').in('id',wishKey.split(','));
        if(error||!data)throw error||new Error('fresh wishlist load fail');
        if(!alive)return;
        const m={}; data.forEach(p=>{m[p.id]=p;});
        setFresh(m); setFreshLoadedKey(wishKey);
      }catch{
        if(!alive)return;
        const delays=[2000,5000,15000];
        if(attempt<delays.length)retryTimer=setTimeout(()=>load(attempt+1),delays[attempt]);
      }
    };
    load();
    return()=>{alive=false;clearTimeout(retryTimer);};
  },[wishKey]);
  // packLabel: jis pack-card par Add dabaa wahi pack cart mein jaye.
  async function addToCart(w,packLabel=null) {
    const busyKey=`${w.id}::${packLabel||''}`;
    // Add All chalte samay single Add mat chalne do (aur ulta bhi, neeche):
    // dono ke guard alag the, isliye dheeme fetch ke dauraan doosra raasta
    // bhi wahi pack add kar deta tha — Add All apna inCart snapshot fetch
    // se pehle leta hai aur single Add sirf stock cap dekhta hai, maujoodgi
    // nahi — quantity 2 ho jaati thi.
    if(addAllBusyRef.current||addBusyRef.current.has(busyKey))return;
    addBusyRef.current.add(busyKey);
    setAddingKeys(prev=>new Set(prev).add(busyKey));
    try{ await addToCartOnce(w,packLabel); }
    finally{
      addBusyRef.current.delete(busyKey);
      setAddingKeys(prev=>{const n=new Set(prev);n.delete(busyKey);return n;});
    }
  }
  async function addToCartOnce(w,packLabel=null) {
    if (!window.RKCart) return;
    // Wishlist snapshot me image nahi hoti — fresh product se primary image le lo
    // (taaki cart drawer me bhi product ka image dikhe, not 🛒 fallback).
    // Multi-pack: jis pack-card par Add dabaa wahi pack cart me jaye —
    // pehle hamesha default pack jaata tha. Ek hi pack ho to variant
    // nahi (card bhi tab main product hi add karta hai) — warna ek hi
    // product ki do alag cart line ban jaati thi.
    let data;
    try {
      const res=await supabase.from('products').select('*,product_images(image_url,is_default,sort_order)').eq('id',w.product_id).maybeSingle();
      // Fetch fail (network) ko product band mat bolo — pehle error check hi
      // nahi hota tha, data null mankar sahi product par bhi jhootha
      // "ab available nahi hai" aata tha (Add All mein ye fix pehle se hai).
      if(res.error){ showToast('Product add nahi hua — internet check karke dobara try karein'); return; }
      data=res.data;
    } catch {
      showToast('Product add nahi hua — internet check karke dobara try karein'); return;
    }
    if(!data||!data.is_active||(isAdminOnlyProduct(data)&&!canSeeAdminOnly())){ showToast('Ye product ab available nahi hai'); return; }
    const pack=cardDisplayUnit({...data,_searchUnit:packLabel});
    // Chuna pack product se hat chuka ho to chup-chaap dusra pack mat bhejo.
    if(packLabel&&(!pack||pack.label!==packLabel)){ showToast('Ye pack ab available nahi hai'); return; }
    const stock=cardDisplayStock({...data,_searchUnit:packLabel});
    if(stock<=0){ showToast('Ye pack stock mein nahi hai'); return; }
    const variant=pack?pack.label:null;
    // Cart mein pehle se stock jitna pada ho to Add dobara na badhaye —
    // RKCart.addToCart bina cap ke qty badha deta tha, phir checkout par
    // create_order stock se zyada qty reject kar deta tha (card/detail par
    // stepper ye rok pehle se lagata hai, wishlist Add par nahi tha).
    const lineKey=variant?`${w.product_id}::${variant}`:w.product_id;
    const inCartQty=(window.RKCart.getCart().find(i=>(i.k||i.id)===lineKey)||{}).qty||0;
    if(typeof stock==='number'&&inCartQty>=stock){ showToast(`Sirf ${stock} stock mein hai — cart mein pehle se utna hai`); return; }
    const unit=pack?pack.label:(data.unit_value||w.unit);
    const price=pack?(pack.price??data.selling_price):(data.selling_price??w.price);
    const image=packImageUrl({primary_image:primaryImgOf(data)},pack)||w.image;
    const name=(pack&&pack.title)||data.name||w.name;
    await window.RKCart.addToCart({id:w.product_id,k:variant?`${w.product_id}::${variant}`:w.product_id,name,unit,price,e:w.emoji,cat:w.category,image,variant,admin_only:isAdminOnlyProduct(data)||undefined});
    showToast(`${name} cart mein add! 🛒`);
  }
  async function addAll() {
    // Double-tap guard sabse pehle: dono tap fetch se pehle cart ki purani
    // list padh lete the, isliye har item do baar add hokar quantity 2 ho
    // jaati thi (addToCart maujooda line ki qty badhata hai).
    if (addAllBusyRef.current||addBusyRef.current.size||!window.RKCart||!state.wishlist.length) return;
    addAllBusyRef.current=true; setAddingAll(true);
    // added catch mein bhi chahiye — beech mein exception aaye to message
    // sachcha rahe ki kitne item cart mein ja chuke hain.
    let added=0;
    try {
    // Cart line key (k) se milao — sirf id se milane par multi-unit line
    // (id::label) kabhi match nahi hoti thi aur Add All dobara add karta tha.
    const inCart = window.RKCart.getCart().map(i=>i.k||i.id);
    // Buy Again ki tarah FRESH data use karo — stale price/inactive/OOS items
    // cart me mat daalo (checkout ka create_order reject kar deta).
    const ids = state.wishlist.map(w=>w.product_id);
    // product_images + units bhi le lo taaki cart me pack ki bandhi/default
    // image bhi jaye (drawer me dikhe). Add All har pack-card ko add karta
    // hai — wishlist me jo pack-cards dikh rahe hain, wahi saare.
    const {data:prods,error}=await supabase.from('products').select('*,product_images(image_url,is_default,sort_order)').in('id',ids);
    // Fetch fail (network) ko stock-khatm mat bolo — pehle error check hi
    // nahi hota tha, saare item skipped ginkar jhootha "stock mein nahi
    // hain" message aata tha jabki asal mein data aaya hi nahi tha.
    if(error){ showToast('Items add nahi hue — internet check karke dobara try karein'); return; }
    const fresh={}; (prods||[]).forEach(p=>{fresh[p.id]=p;});
    let skipped=0;
    for (const w of state.wishlist) {
      const f=fresh[w.product_id];
      if(!f||!f.is_active||(isAdminOnlyProduct(f)&&!canSeeAdminOnly())){ skipped++; continue; }
      for (const card of expandPackCards([f])) {
        const pack=cardDisplayUnit(card);
        const key=pack?`${f.id}::${pack.label}`:w.product_id;
        if(inCart.includes(key)) continue; // pehle se cart mein hai
        // Stock usi pack ka — sirf main stock dekhne se khatm pack cart me
        // jaata tha aur kharidne layak pack chhoot jaata tha.
        if(cardDisplayStock(card)<=0){ skipped++; continue; }
        const variant=pack?pack.label:null;
        await window.RKCart.addToCart({id:w.product_id,k:key,name:(pack&&pack.title)||f.name||w.name,unit:pack?pack.label:(f.unit_value||w.unit),price:pack?(pack.price??f.selling_price):(f.selling_price??w.price),e:w.emoji,cat:w.category,image:packImageUrl({primary_image:primaryImgOf(f)},pack),variant,admin_only:isAdminOnlyProduct(f)||undefined});
        added++;
      }
    }
    showToast(added?`${added} items cart mein add! 🛒`:(skipped?`${skipped} items stock mein nahi hain`:'Sab items pehle se cart mein hain ✅'));
    } catch {
      // Pehle try/finally hi tha, catch nahi — fetch par network exception
      // (throw/abort) aaye to button reset ho jaata tha lekin koi message
      // nahi aata tha, customer ko pata hi nahi chalta tha ki Add All fail
      // hua. Kuch item add ho chuke hon to woh bhi sachcha batao.
      showToast(added?`${added} items add ho gaye, baaki add nahi hue — cart check karke dobara try karein`:'Items add nahi hue — internet check karke dobara try karein');
    } finally {
      addAllBusyRef.current=false; setAddingAll(false);
    }
  }
  async function remove(w,ev) {
    if(removeBusyRef.current.has(w.id))return;
    removeBusyRef.current.add(w.id);
    setRemovingIds(prev=>new Set(prev).add(w.id));
    // Exception (network throw/abort) par pehle koi message hi nahi aata
    // tha — item screen par rehta tha aur customer ko pata hi nahi chalta
    // tha ki Remove fail hua. Error aur exception dono par sachcha toast.
    try {
      const {error}=await supabase.from('wishlist').delete().eq('id',w.id).eq('user_id',state.user.id);
      if (!error) { setState(s=>({...s,wishlist:s.wishlist.filter(x=>x.id!==w.id)})); showToast('Wishlist se hata diya');
        // Keyboard se Remove dabane par row DOM se hat jaati hai aur focus
        // body par gir jaata tha — agli wishlist row ke Add par le jao,
        // sirf tab jab focus ab bhi body par ho (beech mein Tab kiya ho to
        // focus mat chheeno). Mouse/touch (detail>0) par koi badlav nahi.
        if(ev&&ev.detail===0) setTimeout(()=>{ if(document.activeElement===document.body){ const n=document.querySelector('[data-wish-add]'); if(n)n.focus(); } },50);
      }
      else showToast('Wishlist se nahi hata — dobara try karein');
    } catch {
      showToast('Wishlist se nahi hata — dobara try karein');
    } finally {
      removeBusyRef.current.delete(w.id);
      setRemovingIds(prev=>{const n=new Set(prev);n.delete(w.id);return n;});
    }
  }
  return (
    <Card title={state.loadErrors?.wishlist?'My Wishlist':`My Wishlist (${state.wishlist.length})`} icon="❤️"
      action={state.wishlist.length>0&&<CardActionBtn onClick={addAll} disabled={addingAll||addingKeys.size>0} busy={addingAll}>{addingAll?<><span aria-hidden="true">⏳</span> Add ho raha hai…</>:<><span aria-hidden="true">🛒</span> Add All to Cart</>}</CardActionBtn>}
      noBody>
      {state.wishlist.length
        // Multi-pack: wishlist mein bhi har pack ka alag card — fresh product
        // mile to uske saare pack rows bante hain (wishlist DB row product
        // ki ek hi rehti hai; Remove/Alert product-level hi hain). Fresh
        // load se pehle/fail par snapshot wala ek row hi dikhta hai, aur
        // fresh load ke baad product na mile = hata diya gaya/band.
        ? state.wishlist.flatMap(w=>{
          const f=fresh[w.product_id];
          // Admin-only product role bina snapshot se bhi na dikhe —
          // fresh load ke baad naam/daam/photo sab chhupao, sirf
          // unavailable row rahe (Remove ke liye).
          if(f&&(isPetiProduct(f)||(isAdminOnlyProduct(f)&&!canSeeAdminOnly())))return [{w,f:null,card:null,hiddenAdmin:true}];
          if(f&&f.is_active)return expandPackCards([f]).map(card=>({w,f,card}));
          return [{w,f,card:null}];
        }).map(({w,f,card,hiddenAdmin})=>{
          const alerted=(priceAlerts||[]).includes(w.product_id);
          const pack=card?cardDisplayUnit(card):null;
          const dName=hiddenAdmin?'Ye product ab available nahi hai':((pack&&pack.title)||f?.name||w.name);
          const dUnit=hiddenAdmin?'':(pack?pack.label:(f?(f.unit_value||''):(w.unit||'')));
          const dPrice=hiddenAdmin?0:(pack?(pack.price??f.selling_price):(f?f.selling_price:w.price));
          const dMrp=pack?pack.mrp:f?.original_price;
          // Pack ki bandhi photo, warna product ki default/main photo —
          // snapshot photo dusre pack ki ho sakti hai, fresh row par nahi.
          const dImage=hiddenAdmin?null:(card?packImageUrl({primary_image:primaryImgOf(f)},pack):((f?primaryImgOf(f):null)||w.image));
          const unavailable=hiddenAdmin||(freshLoadedKey===wishKey&&wishKey!==''&&(!f||!f.is_active));
          const oos=!unavailable&&card&&cardDisplayStock(card)<=0;
          const costPrice=unitCosts?unitCosts[`${w.product_id}::${pack?pack.label:(f?.unit_value||w.unit||'1 pack')}`]:undefined;
          return (
            <div key={`${w.product_id}::${pack?pack.label:''}`} className="flex gap-3 items-center px-4 md:px-5 py-3.5 last:border-b-0" style={{borderBottom:'1px solid var(--border)'}}>
              <div className="w-[52px] h-[52px] rounded-xl flex items-center justify-center text-2xl flex-shrink-0 overflow-hidden" style={{background:'var(--light)', border:'1.5px solid var(--border)'}}>
                {<SafeImg src={dImage} alt="" thumbWidth={160} loading="lazy" decoding="async" className="w-full h-full object-contain" style={{background:'var(--photo-bg,#FFFFFF)',boxSizing:'border-box',padding:'3%'}} fallback={<span aria-hidden="true">{w.emoji||'🛒'}</span>}/>}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}>{dName}{f&&isAdminOnlyProduct(f)&&<span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-md align-middle" style={{background:'rgba(16,32,39,0.92)',color:'#fff'}}><span aria-hidden="true">🔒</span> Sirf Admin</span>}</div>
                <div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{dUnit}</div>
                {!hiddenAdmin&&<div className="text-sm font-extrabold font-poppins mt-0.5" style={{color:'var(--primary)'}}>₹{dPrice}{dMrp&&Number(dMrp)>Number(dPrice)&&<span className="text-[11px] font-semibold line-through ml-1.5" style={{color:'var(--muted)'}}><span className="sr-only">MRP </span>₹{dMrp}</span>}{costPrice!=null&&costPrice!==''&&<span className="text-[10px] font-bold ml-1.5 px-1.5 py-0.5 rounded-md whitespace-nowrap" style={{background:'rgba(255,243,205,0.95)',color:'#6d4c00'}}><span aria-hidden="true">🔐</span> Kharid ₹{costPrice}</span>}</div>}
                {(unavailable||oos)&&<div className="text-[11px] font-bold font-poppins mt-0.5" style={{color:'var(--red)'}}>{unavailable?'Ab available nahi hai':'Stock khatm hai'}</div>}
              </div>
              {/* Row ke teeno button ka naam sirf Add/Alert/Remove tha — har
                  product par ek jaisa, screen-reader customer ko Tab karte
                  hue pata hi nahi chalta tha kis product par hai (galat
                  product Remove ho sakta tha). Ab aria-label mein product
                  naam (+pack) hai; address ke Edit/Delete/Set Default aur
                  order ke Buy Again par bhi wahi niyam. Dikhna waisa hi. */}
              <div className="flex flex-col gap-1.5">
                <button type="button" data-wish-add onClick={()=>addToCart(w,pack?pack.label:null)} aria-label={`Add — ${dName}${dUnit?` (${dUnit})`:''} cart mein`} aria-disabled={addingAll||addingKeys.has(`${w.id}::${pack?pack.label:''}`)} aria-busy={addingKeys.has(`${w.id}::${pack?pack.label:''}`)} className={`relative after:absolute after:content-[''] after:-inset-y-[3px] after:inset-x-0 text-white text-[11px] font-bold font-poppins rounded-md px-3 py-1.5 min-h-8 ${(addingAll||addingKeys.has(`${w.id}::${pack?pack.label:''}`))?'opacity-60':''}`} style={{background:'var(--primary)'}}>{addingKeys.has(`${w.id}::${pack?pack.label:''}`)?<><span aria-hidden="true">⏳</span> Add…</>:<><span aria-hidden="true">🛒</span> Add</>}</button>
                <button onClick={()=>toggleAlert(w.product_id)} aria-pressed={!!alerted} aria-label={`${alerted?'On':'Alert'} — ${dName} ke liye price drop / back-in-stock alert${alerted?', band karne ke liye dabayein':''}`}
                  title={alerted?'Price alert hatao':'Price drop / back-in-stock alert set karo'}
                  className="relative after:absolute after:content-[''] after:-inset-y-[3px] after:inset-x-0 text-[11px] font-bold font-poppins rounded-md px-2.5 py-1"
                  style={alerted?{background:'var(--tint-yellow-bg)', color:'var(--tint-yellow-text)', border:'1px solid var(--tint-yellow-border)'}:{background:'var(--light)', color:'var(--gray)', border:'1px solid var(--border)'}}>
                  {alerted?<><span aria-hidden="true">🔔</span> On</>:<><span aria-hidden="true">🔔</span> Alert</>}
                </button>
                <button type="button" onClick={e=>remove(w,e)} aria-label={`Remove — ${dName} wishlist se`} aria-disabled={removingIds.has(w.id)} aria-busy={removingIds.has(w.id)} className={`relative after:absolute after:content-[''] after:-inset-y-[3px] after:inset-x-0 text-[11px] font-bold font-poppins rounded-md px-2.5 py-1 ${removingIds.has(w.id)?'opacity-60':''}`} style={{background:'var(--tint-red-bg)', color:'var(--red)'}}>{removingIds.has(w.id)?<><span aria-hidden="true">⏳</span> Hata rahe hain…</>:<><span aria-hidden="true">🗑️</span> Remove</>}</button>
              </div>
            </div>
          );
        })
        : state.loadErrors?.wishlist
          ? <LoadErrorState title="Wishlist load nahi hui"/>
          : <EmptyState icon="❤️" title="Wishlist khali hai" sub={<>Products par <span aria-hidden="true">❤️</span> tap karo</>} cta={<>Browse Products <span aria-hidden="true">→</span></>} onCta={()=>window.location.href='index.html'}/>}
    </Card>
  );
}

/* ─── Notifications Tab ───────────────────── */
function NotificationsTab({ state, setState, showToast }) {
  // Double-tap guard hi nahi tha: Mark All do baar tap karne par do update
  // aur do success toast jaate the, aur ek notification dheeme mark hote
  // samay Mark All dab jaaye to mark-all safal hone ke baad bhi purane
  // single mark ka fail toast aa sakta tha ("read mark nahi hua" jabki sab
  // read dikh rahe hain). Ab ref guard se ek samay par ya to single mark
  // chalega ya mark-all; dusri notification ka mark is dauraan bhi chalega.
  const markBusyRef=useRef(new Set());
  const [markingIds,setMarkingIds]=useState(()=>new Set());
  const markAllBusyRef=useRef(false);
  const [markingAll,setMarkingAll]=useState(false);
  async function markRead(n) {
    if (n.is_read||markAllBusyRef.current||markBusyRef.current.has(n.id)) return;
    markBusyRef.current.add(n.id);
    setMarkingIds(prev=>new Set(prev).add(n.id));
    // Update fail ho to screen par read mat dikhao — pehle error check hi
    // nahi tha, isliye fail hone par bhi notification read dikhta tha aur
    // reload par unread wapas aa jaata tha.
    // Exception par bhi wahi sachcha toast — pehle network throw par
    // chup-chaap kuch nahi hota tha, customer ko fail ka pata hi nahi chalta tha.
    try {
      const {error}=await supabase.from('notifications').update({is_read:true}).eq('id',n.id).eq('user_id',state.user.id);
      if (error) { showToast('Notification read mark nahi hua — dobara try karein'); return; }
    } catch {
      showToast('Notification read mark nahi hua — dobara try karein'); return;
    } finally {
      markBusyRef.current.delete(n.id);
      setMarkingIds(prev=>{const s=new Set(prev);s.delete(n.id);return s;});
    }
    setState(s=>({...s,notifications:s.notifications.map(x=>x.id===n.id?{...x,is_read:true}:x),
      notificationStats:s.notificationStats?{...s.notificationStats,unread:Math.max(0,s.notificationStats.unread-1)}:s.notificationStats}));
  }
  async function markAll(e) {
    if (markAllBusyRef.current||markBusyRef.current.size) return;
    // Keyboard click par safalta ke baad ye button DOM se hat jaata hai
    // (unread 0) aur focus body par gir jaata tha. Sirf tabhi pehli
    // notification par focus le jao jab focus ab bhi isi button par ho —
    // beech mein customer kahin aur Tab kar gaya ho to focus mat chheeno.
    const keyboardClick=e?.detail===0;
    const btn=e?.currentTarget;
    markAllBusyRef.current=true;
    setMarkingAll(true);
    try {
      const {error}=await supabase.from('notifications').update({is_read:true}).eq('user_id',state.user.id).eq('is_read',false);
      if (error) { showToast('Notifications read mark nahi hue — dobara try karein'); return; }
    } catch {
      showToast('Notifications read mark nahi hue — dobara try karein'); return;
    } finally {
      markAllBusyRef.current=false;
      setMarkingAll(false);
    }
    const refocus=keyboardClick&&btn&&document.activeElement===btn;
    setState(s=>({...s,notifications:s.notifications.map(n=>({...n,is_read:true})),
      notificationStats:s.notificationStats?{...s.notificationStats,unread:0}:s.notificationStats}));
    showToast('Sab notifications read mark ho gaye ✅');
    if(refocus) setTimeout(()=>{
      if(document.activeElement&&document.activeElement!==document.body) return;
      document.querySelector('[data-notif-row]')?.focus();
    },50);
  }
  // List sirf naye 30 ki hai — badge/Mark All kul unread par banein,
  // warna 30 se zyada unread hon to badge kam dikhta tha aur naye 30
  // read karne ke baad purane unread ke liye Mark All gayab ho jaata
  // tha (DB update waise bhi saare unread mark karta hai). Stats na
  // mile hon to purana list-based hisaab fallback hai.
  const loadedUnread = state.notifications.filter(n=>!n.is_read).length;
  const unreadCount = state.notificationStats?.unread ?? loadedUnread;
  const totalCount = state.notificationStats?.total ?? state.notifications.length;
  return (
    <Card
      title={<span className="flex items-center gap-2">Notifications {unreadCount>0&&<span className="min-w-5 h-5 px-1 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center" style={{background:'var(--red)'}}>{unreadCount>99?'99+':unreadCount}</span>}</span>}
      icon="🔔"
      action={unreadCount>0&&<CardActionBtn onClick={markAll} disabled={markingAll||markingIds.size>0} busy={markingAll}>{markingAll?<><span aria-hidden="true">⏳</span> Mark ho raha hai…</>:'Mark All Read'}</CardActionBtn>}
      noBody
    >
      {state.notifications.length
        ? state.notifications.map(n=>(
          // Keyboard se notification dabate hi markingIds se ye button
          // disabled ho jaata tha aur focus body par gir jaata tha; mark
          // pura hone par bhi wapas nahi aata tha, agli notification ke
          // liye Tab page ke upar se phir shuru karna padta tha. Ab
          // aria-disabled hai — double-mark guard markRead mein pehle se
          // hai (markBusyRef/markAllBusyRef), isliye beech mein dobara
          // dabane par bhi doosra update nahi jaata. Dikhna waisa hi.
          <button type="button" key={n.id} data-notif-row onClick={()=>markRead(n)} aria-disabled={markingAll||markingIds.has(n.id)} aria-busy={markingIds.has(n.id)} aria-label={`${n.title||'Notification'}${n.is_read?'':' (unread — read mark karein)'}`} className="flex gap-3 items-start px-4 md:px-5 py-3.5 cursor-pointer last:border-b-0 w-full text-left border-0" style={{borderBottom:'1px solid var(--border)', background:!n.is_read?'var(--primary-light)':'transparent'}}>
            <div className="w-10 h-10 rounded-xl flex items-center justify-center text-base flex-shrink-0" style={{background:notifColor(n.type)}} aria-hidden="true">{notifIcon(n.type)}</div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}>{n.title||'Notification'}</div>
              <div className="text-[11px] font-poppins mt-0.5 leading-relaxed" style={{color:'var(--gray)'}}>{n.message||''}</div>
              <div className="text-[10px] font-poppins mt-1" style={{color:'var(--muted)'}}>{fmtTime(n.created_at)}</div>
            </div>
            {!n.is_read?<div className="w-2 h-2 rounded-full mt-1.5 flex-shrink-0" style={{background:'var(--primary)'}}/>:<div className="w-2 h-2 rounded-full mt-1.5 flex-shrink-0" style={{background:'var(--border)'}}/>}
          </button>
        ))
        : state.loadErrors?.notifications
          ? <LoadErrorState title="Notifications load nahi hue"/>
          : <EmptyState icon="🔔" title="Koi notification nahi" sub="Offers aur order updates yahan dikhenge"/>}
      {totalCount>state.notifications.length&&(
        <div className="px-4 md:px-5 py-3 text-[11px] font-poppins text-center" style={{color:'var(--muted)',borderTop:'1px solid var(--border)'}}>
          Sabse naye {state.notifications.length} notifications dikh rahe hain — kul {totalCount} hain
        </div>
      )}
    </Card>
  );
}

/* ─── Rewards Tab ─────────────────────────── */
function RewardsTab({ state, showToast }) {
  // Poori history ke stats — latest 25 orders se points/loyalty/savings
  // kam dikhte the (Gold ke liye 50 delivered chahiye, list mein max 25).
  const deliveredCount = state.orderStats?.delivered ?? state.orders.filter(o=>o.status==='delivered').length;
  const savings        = state.orderStats?.savings ?? state.orders.reduce((s,o)=>s+(o.discount||0),0);
  // ── Real referral + points data (fix 2026-08-13: pehle sab frontend-only fake tha) ──
  const [refCode,setRefCode]      = useState(state.profile?.referral_code||'');
  const [referredCount,setReferredCount] = useState(0);
  const [bonusPts,setBonusPts]    = useState(0);
  const [redeemable,setRedeemable]= useState(null);
  const [loadFailed,setLoadFailed]= useState(false);
  const [reloadTick,setReloadTick]= useState(0);
  const ownerRef=useRef(null);
  useEffect(()=>{
    let active=true;
    (async()=>{
      if(!state.user){return;}
      const uid=state.user.id;
      // Dusre account par switch ho to purane account ke points/code
      // na dikhein; usi account ka refresh fail ho to maujooda numbers
      // rehte hain (neeche error check ke saath).
      if(ownerRef.current!==uid){
        ownerRef.current=uid;
        setRefCode(state.profile?.referral_code||'');
        setReferredCount(0); setBonusPts(0); setRedeemable(null); setLoadFailed(false);
      }
      const [rpcR,profR,refR,bonusR]=await Promise.allSettled([
        supabase.rpc('get_redeemable_points',{p_user_id:uid}),
        supabase.from('profiles').select('referral_code').eq('id',uid).single(),
        // Referral count sirf completed ka chahiye — saari rows laakar
        // ginne par server ki default row-seema (1000) se zyada referral
        // wala customer hamesha kata hua number dekhta tha. Count exact
        // (head) se kul completed seedha aata hai, rows aati hi nahi.
        // Bonus points ka jod rows se hi banta hai (aggregate band hai),
        // isliye wahan seema 10000 rakho — order-savings wala hi niyam —
        // warna 1000 se zyada bonus row par points chupchaap kam dikhte the.
        supabase.from('referrals').select('id',{count:'exact',head:true}).eq('referrer_id',uid).eq('status','completed'),
        supabase.from('reward_bonuses').select('points').eq('user_id',uid).limit(10000),
      ]);
      if(!active)return;
      // Promise fulfilled hone ka matlab data aaya nahi — supabase error
      // bhi fulfilled result mein aata hai. Error check bina network fail
      // par redeemable/referral/bonus sab jhootha 0 ho jaata tha.
      // Profile ka PGRST116 (row hi nahi) load-fail nahi hai.
      const profFailed=profR.status!=='fulfilled'||(!!profR.value.error&&profR.value.error.code!=='PGRST116');
      let failed=profFailed
        ||rpcR.status!=='fulfilled'||!!rpcR.value.error
        ||refR.status!=='fulfilled'||!!refR.value.error
        ||bonusR.status!=='fulfilled'||!!bonusR.value.error;
      if(rpcR.status==='fulfilled'&&!rpcR.value.error) setRedeemable(Number(rpcR.value.data)||0);
      // Referral code sirf tab generate karo jab profile mein pehle se koi
      // code na ho — warna har visit par naya code purana shared link
      // tod deta tha.
      const savedCode=profR.status==='fulfilled'?profR.value.data?.referral_code:null;
      if(savedCode){ setRefCode(savedCode); }
      else if(profR.status==='fulfilled' && !profR.value.error) {
        // Profile fetch fail hone par naya code mat banao — asal code
        // maujood ho sakta hai, sirf is baar data nahi aaya.
        try{
          const g=await supabase.rpc('generate_referral_code');
          if(!active)return;
          if(g.data&&!g.error) setRefCode(g.data); else failed=true;
        }catch{ if(!active)return; failed=true; }
      }
      if(refR.status==='fulfilled'&&!refR.value.error) setReferredCount(refR.value.count||0);
      if(bonusR.status==='fulfilled'&&!bonusR.value.error) setBonusPts((bonusR.value.data||[]).reduce((s,b)=>s+(b.points||0),0));
      if(active) setLoadFailed(failed);
    })();
    return()=>{active=false;};
  },[state.user,reloadTick]);
  // Total points = delivered×10 + referral bonuses (single source of truth)
  const pts            = deliveredCount*10 + bonusPts;
  const nextTarget     = deliveredCount<5?5:deliveredCount<20?20:50;
  const progress       = Math.min((deliveredCount/nextTarget)*100,100);
  const loyalty        = loyaltyLevel(deliveredCount);

  async function copy() {
    if (!refCode) { showToast('Referral code abhi taiyaar nahi hai — thodi der baad try karein'); return; }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(refCode);
      showToast('Code copy ho gaya! 📋');
    } catch {
      showToast('Code copy nahi hua — code ko dabakar khud copy karein');
    }
  }
  async function share() {
    if (!refCode) { showToast('Referral code abhi taiyaar nahi hai — thodi der baad try karein'); return; }
    const txt=`RK Grocery Mart par order karo!\nMera referral code: ${refCode}\nSignup karte waqt code daalein — dono ko ₹30 cashback 🎉\n${window.location.origin}/signup.html?ref=${refCode}`;
    if (navigator.share) {
      try { await navigator.share({title:'RK Grocery Mart',text:txt}); }
      catch (err) {
        // User ne share sheet band ki to koi error message nahi;
        // asal fail par WhatsApp wala rasta kholo.
        if (err?.name!=='AbortError') window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`,'_blank','noopener,noreferrer');
      }
    }
    // noopener/noreferrer: nayi tab ko is page par kabza (window.opener)
    // aur hamara pata (Referer) na mile — baaki sab bahari link par ye
    // pehle se tha, sirf referral share wala WhatsApp rasta bacha tha.
    else window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`,'_blank','noopener,noreferrer');
  }

  return (
    <>
      {loadFailed&&(
        <div role="alert" className="rounded-2xl p-4 mb-3.5 flex flex-wrap items-center gap-3" style={{background:'var(--tint-red-bg)', border:'1.5px solid var(--tint-red-border)'}}>
          <div className="flex-1 min-w-[200px] text-[13px] font-semibold font-poppins" style={{color:'var(--tint-red-text)'}}>
            <span aria-hidden="true">⚠️</span> Reward points/referral ki kuch jaankari load nahi hui — dikh rahe numbers adhoore ho sakte hain, iska matlab ye nahi ki points hain hi nahi.
          </div>
          <button onClick={()=>setReloadTick(t=>t+1)} className="text-white text-xs font-bold font-poppins rounded-full px-4 py-2 min-h-9" style={{background:'var(--primary)'}}>Dobara try karein</button>
        </div>
      )}
      <div className="rounded-2xl p-5 mb-3.5 relative overflow-hidden" style={{background:'linear-gradient(135deg,#7F1D1D,#B71C1C 55%,#D32F2F)', boxShadow:'0 8px 32px rgba(183,28,28,0.35)'}}>
        <div className="text-[11px] font-bold font-poppins uppercase tracking-wide mb-1" style={{color:'rgba(255,255,255,0.6)'}}>Your Points</div>
        <div className="text-4xl font-black font-poppins text-white" style={{letterSpacing:'-1px'}}>{pts}</div>
        <div className="text-xs font-semibold font-poppins mt-0.5" style={{color:'rgba(255,255,255,0.65)'}}>Total Reward Points</div>
        <div className="rounded-full h-[7px] mt-4" style={{background:'rgba(255,255,255,0.15)'}} role="progressbar" aria-label={`${loyalty.label} level progress`} aria-valuemin={0} aria-valuemax={nextTarget} aria-valuenow={Math.min(deliveredCount,nextTarget)} aria-valuetext={`${deliveredCount} of ${nextTarget} orders`}>
          <div aria-hidden="true" className="h-[7px] rounded-full transition-all duration-1000" style={{width:progress+'%', background:'linear-gradient(90deg,#F06292,#C2185B)'}}/>
        </div>
        <div className="flex justify-between text-[11px] font-poppins mt-1.5" style={{color:'rgba(255,255,255,0.6)'}}><span><span aria-hidden="true">{loyalty.icon}</span> {loyalty.label}</span><span>{deliveredCount}/{nextTarget} orders</span></div>
        <div className="flex gap-2 mt-4 flex-wrap">
          {[[deliveredCount,'Delivered'],[fmt(savings),'Total Saved'],[pts,'Points']].map(([val,lbl])=>(
            <div key={lbl} className="flex-1 rounded-xl p-3 text-center" style={{minWidth:72, background:'rgba(255,255,255,0.12)', border:'1px solid rgba(255,255,255,0.15)'}}>
              <div className="text-sm font-black font-poppins text-white">{val}</div>
              <div className="text-[10px] font-poppins mt-0.5" style={{color:'rgba(255,255,255,0.65)'}}>{lbl}</div>
            </div>
          ))}
        </div>
      </div>

      {redeemable!==null&&redeemable>0&&(
        <div className="rounded-2xl p-4 md:p-5 mb-3.5" style={{background:'linear-gradient(135deg,var(--tint-yellow-bg),var(--tint-yellow-border))', border:'1.5px solid var(--tint-yellow-border)'}}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-extrabold font-poppins" style={{color:'var(--tint-yellow-text)'}}><span aria-hidden="true">⭐</span> Redeemable Points</div>
              <div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--tint-yellow-text)'}}>{redeemable} pts = <b>₹{Math.floor(redeemable/10)}</b> discount</div>
            </div>
            <div className="text-2xl font-black font-poppins" style={{color:'var(--tint-yellow-text)'}}>{redeemable}</div>
          </div>
          <div className="text-[11px] font-poppins mt-2.5" style={{color:'var(--tint-yellow-text)'}}><span aria-hidden="true">💡</span> Ye aapke total points mein se woh hisse hain jo abhi checkout par use ho sakte hain — 100 points = ₹10 OFF (coupon ke saath bhi chalega)</div>
        </div>
      )}

      <div className="rounded-2xl p-4 md:p-5 mb-3.5" style={{background:'linear-gradient(135deg,var(--tint-red-bg),var(--tint-red-border))', border:'1.5px solid var(--tint-red-border)'}}>
        <div className="text-[13px] font-extrabold font-poppins" style={{color:'var(--tint-red-text)'}}><span aria-hidden="true">🎁</span> Dost ko refer karo, dono ko ₹30 cashback!</div>
        <div className="rounded-xl px-3.5 py-2.5 flex items-center justify-between my-3" style={{background:'var(--card-bg)',border:'1.5px dashed var(--tint-red-border)'}}>
          <span className="text-lg font-black font-poppins" style={{color:'var(--dark)', letterSpacing:refCode?'3px':'0'}}>{refCode||(loadFailed?'Code load nahi hua':'Code ban raha hai…')}</span>
          <button onClick={copy} aria-disabled={!refCode} className={`relative after:absolute after:content-[''] after:-inset-y-1 after:inset-x-0 text-white text-[11px] font-bold font-poppins rounded-md px-3 py-1.5 min-h-8 flex items-center gap-1 ${!refCode?'opacity-50':''}`} style={{background:'var(--primary)'}}><Copy aria-hidden="true" size={12}/> Copy</button>
        </div>
        <div className="text-[11px] font-poppins mb-1" style={{color:'var(--tint-red-text)'}}>
          {referredCount>0 ? <><span aria-hidden="true">🎉</span> {referredCount} dost refer kiye — pehla order confirm hote hi ₹30 milega</> : loadFailed ? 'Referral jaankari load nahi hui — upar se dobara try karein' : 'Abhi tak koi dost refer nahi hua — link share karo!'}
        </div>
        <div className="text-[11px] font-poppins mb-2.5" style={{color:'var(--tint-red-text)'}}>Dost signup karte waqt ye code daalein • dono ko pehla order confirm hone par ₹30 (300 pts)</div>
        <button onClick={share} aria-disabled={!refCode} className={`w-full text-white rounded-xl py-3 font-extrabold font-poppins text-sm flex items-center justify-center gap-1.5 ${!refCode?'opacity-50':''}`} style={{background:'linear-gradient(135deg,#D32F2F,#B71C1C)'}}><Share2 aria-hidden="true" size={15}/> WhatsApp Par Share Karo</button>
      </div>

      <Card title="Points Kaise Milenge?" icon="ℹ️">
        {[
          {i:'🛒',t:'Order Karo',  s:'Har delivered order = 10 points',        bg:'var(--tint-neutral-bg)'},
          {i:'👥',t:'Refer Karo',  s:'Dost ka pehla order confirm = ₹30 aapko + ₹30 dost ko',  bg:'var(--tint-blue-bg)'},
          {i:'⭐',t:'Redeem Karo', s:'100 points = ₹10 discount — checkout par apply karo', bg:'var(--tint-yellow-bg)'},
        ].map(r=>(
          <div key={r.t} className="flex gap-3 items-center py-2.5 last:border-b-0" style={{borderBottom:'1px solid var(--border)'}}>
            <div className="w-10 h-10 rounded-xl flex items-center justify-center text-base flex-shrink-0" style={{background:r.bg}} aria-hidden="true">{r.i}</div>
            <div><div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}>{r.t}</div><div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{r.s}</div></div>
          </div>
        ))}
      </Card>
    </>
  );
}

/* ─── Change Password Modal (in-app, fix 2026-08-13) ──────────
   Pehle "Change Password" forgot-password.html par redirect karta tha
   (reset link wala flow) — ab logged-in user seedha yahin se password
   update kar sakta hai via supabase.auth.updateUser({password}). */
function ChangePasswordModal({ onClose, showToast }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [errField, setErrField] = useState(''); // 'cur' | 'pw' | 'pw2' (aria-invalid ke liye)
  const pwModalRef = useRef(null);
  // Back dabane par password modal band ho (Escape/backdrop jaisa).
  useBackLayer(true, onClose);
  // A11y: password modal Escape se band ho (baaki modals jaisa).
  // Modal khula ho to peeche ki page scroll na ho (AuthModal/cart drawer
  // jaisa); modal ke andar apna scroll hai isliye chhoti screen/keyboard
  // par bhi submit button tak pahuncha ja sakta hai.
  useEffect(()=>{
    const h=e=>{if(e.key==='Escape')onClose();else if(e.key==='Tab')trapTabKey(e,pwModalRef.current);};
    window.addEventListener('keydown',h);
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{window.removeEventListener('keydown',h);document.body.style.overflow=prev;};
  },[onClose]);

  async function submit(e) {
    e?.preventDefault();
    setErr(''); setErrField('');
    if (!cur)          { setErrField('cur'); setErr('Current password daalein'); document.getElementById('acc-pw-current')?.focus(); return; }
    if (pw.length < 6) { setErrField('pw'); setErr('Naya password kam se kam 6 characters ka hona chahiye'); document.getElementById('acc-pw-new')?.focus(); return; }
    if (pw !== pw2)    { setErrField('pw2'); setErr('Dono password match nahi kar rahe'); document.getElementById('acc-pw-confirm')?.focus(); return; }
    setBusy(true);
    try {
      // Project me "current password required" setting ON hai — isliye
      // updateUser({ password, current_password }) dono bhejna zaroori hai
      // (nahi to server 'Current password required' error deta hai).
      const { error } = await supabase.auth.updateUser({ password: pw, current_password: cur });
      if (error) throw error;
      showToast('Password update ho gaya! ✅ Ab naya password use karein');
      onClose();
    } catch (e2) {
      const m = e2?.message || '';
      const code = e2?.code || '';
      if (code === 'current_password_mismatch' || m.includes('Current password')) {
        setErrField('cur'); setErr('Current password galat hai — sahi password daalein'); document.getElementById('acc-pw-current')?.focus();
      } else if (m.includes('recent login') || m.includes('session')) {
        setErr('Security ke liye dubara login karke try karein (session expiry). Forgot password link bhi use kar sakte hain.');
      } else {
        setErr(m || 'Password update nahi hua — dobara try karein');
      }
    } finally { setBusy(false); }
  }

  const inputStyle = { width:'100%', background:'var(--light)', border:'1.5px solid var(--border)', borderRadius:12, padding:'10px 12px', fontSize:13, fontFamily:'Poppins', color:'var(--dark)', outline:'none' };

  return (
    <div ref={pwModalRef} className="fixed inset-0 z-[95] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="acc-pw-modal-title" onClick={onClose}
      style={{ background:'rgba(0,0,0,0.5)' }}>
      <div className="bg-white rounded-t-2xl md:rounded-2xl w-full max-w-sm max-h-[92dvh] overflow-y-auto overscroll-contain p-5" style={{ background:'var(--card-bg)' }} onClick={e=>e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 id="acc-pw-modal-title" className="text-sm font-extrabold font-poppins m-0" style={{ color:'var(--dark)' }}><span aria-hidden="true">🔒</span> Change Password</h2>
          <button onClick={onClose} aria-label="Band karein" className="relative w-8 h-8 rounded-full flex items-center justify-center after:absolute after:content-[''] after:-inset-1" style={{ background:'var(--light)', color:'var(--gray)' }}><X aria-hidden="true" size={16}/></button>
        </div>
        <form onSubmit={submit}>
          <div className="mb-3">
            <label htmlFor="acc-pw-current" className="block text-[11px] font-bold font-poppins mb-1" style={{ color:'var(--muted)' }}>Current Password</label>
            <input id="acc-pw-current" className="focus-visible:ring-2 focus-visible:ring-[var(--primary)]" type={showPw ? 'text' : 'password'} value={cur} onChange={e=>{setCur(e.target.value);if(errField==='cur')setErrField('');}} name="current-password" enterKeyHint="next" aria-invalid={errField==='cur'?true:undefined} aria-describedby={errField==='cur'?'acc-pw-error':undefined} placeholder="Abhi wala password" style={inputStyle} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}/>
          </div>
          <div className="mb-3">
            <label htmlFor="acc-pw-new" className="block text-[11px] font-bold font-poppins mb-1" style={{ color:'var(--muted)' }}>Naya Password</label>
            <input id="acc-pw-new" className="focus-visible:ring-2 focus-visible:ring-[var(--primary)]" type={showPw ? 'text' : 'password'} value={pw} onChange={e=>{setPw(e.target.value);if(errField==='pw')setErrField('');}} name="new-password" enterKeyHint="next" aria-invalid={errField==='pw'?true:undefined} aria-describedby={errField==='pw'?'acc-pw-error':undefined} placeholder="Kam se kam 6 characters" style={inputStyle} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}/>
          </div>
          <div className="mb-3">
            <label htmlFor="acc-pw-confirm" className="block text-[11px] font-bold font-poppins mb-1" style={{ color:'var(--muted)' }}>Dobara Password</label>
            <input id="acc-pw-confirm" className="focus-visible:ring-2 focus-visible:ring-[var(--primary)]" type={showPw ? 'text' : 'password'} value={pw2} onChange={e=>{setPw2(e.target.value);if(errField==='pw2')setErrField('');}} name="confirm-password" enterKeyHint="go" aria-invalid={errField==='pw2'?true:undefined} aria-describedby={errField==='pw2'?'acc-pw-error':undefined} placeholder="Wahi password likhein" style={inputStyle} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}/>
          </div>
          <label className="flex items-center gap-2 mb-3 cursor-pointer" style={{ fontSize:12, color:'var(--muted)', fontFamily:'Poppins' }}>
            <input type="checkbox" checked={showPw} onChange={e=>setShowPw(e.target.checked)}/> Password dikhayein
          </label>
          {err && <div id="acc-pw-error" role="alert" className="text-[11px] font-poppins mb-3" style={{ color:'#DC2626' }}><span aria-hidden="true">⚠️</span> {err}</div>}
          <button type="submit" disabled={busy} className="w-full text-white font-extrabold font-poppins rounded-xl py-3 text-sm"
            style={{ background:'linear-gradient(135deg,var(--primary),var(--primary-dark))', opacity: busy?0.6:1 }}>
            {busy ? 'Update ho raha hai…' : 'Password Update Karo'}
          </button>
        </form>
      </div>
    </div>
  );
}

/* ─── Settings Tab ────────────────────────── */
function SettingsTab({ switchTab, user, showToast }) {
  const {settings:shopSettings}=useShopSettings();
  const [dark, setDark] = useState(document.documentElement.getAttribute('data-theme')==='dark');
  const [pwModal, setPwModal] = useState(false);
  // Logout ka confirm ab apne modal mein (native confirm() hata).
  const [askConfirm, confirmModal] = useConfirm();
  // ── Web push notifications toggle (real, fix 2026-08-13) ──
  const [notifOn, setNotifOn] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);
  // Busy guard sirf state mein tha aur Toggle ko disabled bhi nahi milta
  // tha — tez double-tap render se pehle purana false dekh kar do
  // save/unsave ek saath bhej deta tha. ON par ek save DB fail hokar nayi
  // browser subscription wapas le le aur dusra safal ho jaaye to toggle
  // ON dikhta tha lekin push aata hi nahi tha. Ref guard click ke saath
  // hi lagta hai; state sirf disabled dikhane ke liye hai.
  const notifBusyRef = useRef(false);
  useEffect(()=>{
    if(!window.RKPush||!user) return;
    (async()=>{
      try{
        if(typeof window.RKPush.isSupported==='function'&&!window.RKPush.isSupported()) return;
        const reg=await navigator.serviceWorker?.getRegistration();
        const sub=reg?await reg.pushManager.getSubscription():null;
        if(!sub) return;
        // Browser subscription hona hi kaafi nahi — push DB row ke
        // user_id par jaata hai. Ek hi phone par account badla ho to
        // row purane account ki rehti thi: toggle ON dikhta tha lekin
        // naye account ke push kabhi nahi aate the aur purane ke aate
        // rehte the. Permission pehle se granted hai (prompt nahi
        // aayega), isliye wahi save() upsert chala kar row current
        // user se sync karo; safal ho tabhi ON dikhao, fail par OFF
        // hi sach hai (customer khud ON karke dobara try kar sakta hai).
        await window.RKPush.save(user.id);
        setNotifOn(true);
      }catch(_){/* toggle OFF hi rahega — jhootha ON nahi */}
    })();
  },[user]);
  async function toggleNotif(){
    if(notifBusyRef.current)return;
    if(!window.RKPush){showToast('Notifications setup nahi hua — page refresh karein');return;}
    if(!user){showToast('Login zaroori hai 🔐');return;}
    notifBusyRef.current=true;
    setNotifBusy(true);
    try{
      if(!notifOn){
        if(Notification&&Notification.permission==='denied'){showToast('Browser mein notification band hai — settings se allow karein 🔕');return;}
        await window.RKPush.save(user.id);
        setNotifOn(true);
        showToast('Notifications on! Offers aur order updates milenge 🔔');
      }else{
        await window.RKPush.unsave(user.id);
        setNotifOn(false);
        showToast('Notifications band kar diye 🔕');
      }
    }catch(err){
      showToast('Notification update nahi hua — '+(err?.message||'error'));
    }finally{
      notifBusyRef.current=false;
      setNotifBusy(false);
    }
  }

  function toggleTheme() {
    const t = dark?'light':'dark';
    document.documentElement.setAttribute('data-theme',t);
    try { localStorage.setItem('rk_theme',t); } catch(e){}
    const m=document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content',t==='dark'?'#0F1521':'#D32F2F');
    setDark(!dark);
  }
  // Dusre tab (Account Settings) mein theme badle to ye tab bhi waisa
  // ho jaye — warna page purane rang par atka rehta tha aur yahan ka
  // switch ulta dikhta tha (ON matlab asal mein light). storage event
  // sirf dusre tab mein chalta hai, isliye dobara save nahi hota.
  useEffect(()=>{
    const onStorage=e=>{
      if(e.key!=='rk_theme'||(e.newValue!=='dark'&&e.newValue!=='light'))return;
      document.documentElement.setAttribute('data-theme',e.newValue);
      const m=document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content',e.newValue==='dark'?'#0F1521':'#D32F2F');
      setDark(e.newValue==='dark');
    };
    window.addEventListener('storage',onStorage);
    return()=>window.removeEventListener('storage',onStorage);
  },[]);

  async function logout() {
    const confirmed = await askConfirm({
      title:'Logout Karein',
      message:'Logout karna chahte hain?',
      confirmLabel:'Haan, Logout Karo',
    });
    if (!confirmed) return;
    await supabase.auth.signOut();
    window.location.href='index.html';
  }

  const rows = [
    {icon:'🔒',bg:'var(--tint-blue-bg)',label:'Change Password',   sub:'Password update karo',          fn:()=>setPwModal(true), dialog:true},
    {icon:'🔔',bg:'var(--tint-pink-bg)',label:'Notifications',     sub:'Offers aur updates manage karo', fn:()=>switchTab('notifications')},
    {icon:'👤',bg:'var(--tint-neutral-bg)',label:'Edit Profile',      sub:'Name, phone update karo',        fn:()=>switchTab('profile')},
    {icon:'📍',bg:'var(--tint-purple-bg)',label:'Manage Addresses',  sub:'Delivery addresses',             fn:()=>switchTab('addresses')},
    {icon:'⭐',bg:'var(--tint-yellow-bg)',label:'Rewards & Referral',sub:'Points aur cashback',            fn:()=>switchTab('rewards')},
    {icon:'📦',bg:'var(--tint-neutral-bg)',label:'Order History',     sub:'Purane orders dekhein',          fn:()=>switchTab('orders')},
    {icon:'💬',bg:'var(--tint-neutral-bg)',label:'Help & Support',    sub: shopSettings.open_time?`RK Mart Assistant — roz ${String(shopSettings.open_time).slice(0,5)}–${String(shopSettings.close_time||'').slice(0,5)}`:'RK Mart Assistant — Help & Support',      fn:()=>window.location.href='support.html'},
    {icon:'📱',bg:'var(--tint-neutral-bg)',label:'App Version',       sub:'v1.0.0 • RK Grocery Mart',        fn:null},
  ];

  return (
    <>
      <Card title="Settings" icon="⚙️" noBody>
        {rows.map(r=>{
          // A11y: action wali row asli <button> (keyboard se chale), bina
          // action wali (App Version) plain div hi rahe.
          const Row = r.fn ? 'button' : 'div';
          return (
          <Row key={r.label} {...(r.fn?{type:'button'}:{})} {...(r.dialog?{'aria-haspopup':'dialog','aria-expanded':pwModal}:{})} onClick={r.fn||undefined} className={`flex items-center justify-between px-4 md:px-5 py-3.5 last:border-b-0 w-full text-left border-0 bg-transparent ${r.fn?'cursor-pointer':''}`} style={{borderBottom:'1px solid var(--border)'}}>
            <div className="flex items-center gap-3">
              <div className="w-[38px] h-[38px] rounded-xl flex items-center justify-center text-base flex-shrink-0" style={{background:r.bg}} aria-hidden="true">{r.icon}</div>
              <div><div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}>{r.label}</div><div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{r.sub}</div></div>
            </div>
            {r.fn&&<ChevronRight aria-hidden="true" size={16} style={{color:'var(--muted)'}}/>}
          </Row>
          );
        })}
      </Card>

      <Card title="Payment Methods" icon="💳" noBody>
        {[{icon:'💵',bg:'var(--tint-neutral-bg)',name:'Cash on Delivery',sub:'Ghar pe cash dena'},{icon:'💳',bg:'var(--tint-blue-bg)',name:'Online Payment',sub:'Card / UPI / NetBanking'}].map(p=>(
          <div key={p.name} className="flex items-center gap-3 px-4 md:px-5 py-3.5 last:border-b-0" style={{borderBottom:'1px solid var(--border)'}}>
            <div className="w-11 h-11 rounded-xl flex items-center justify-center text-xl flex-shrink-0" style={{background:p.bg}} aria-hidden="true">{p.icon}</div>
            <div className="flex-1"><div className="text-[13px] font-bold font-poppins" style={{color:'var(--dark)'}}>{p.name}</div><div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>{p.sub}</div></div>
            <span className="text-[10px] font-extrabold font-poppins px-2.5 py-1 rounded-full" style={{background:'var(--primary-light)', color:'var(--primary)'}}>Active</span>
          </div>
        ))}
      </Card>

      <Card title="Appearance" icon="🌗">
        <div className="flex items-center gap-2.5">
          <Toggle on={dark} label="Dark mode" onClick={toggleTheme}/>
          <span className="text-[13px] font-semibold font-poppins flex items-center gap-1.5" style={{color:'var(--text)'}}>{dark?<Moon aria-hidden="true" size={14}/>:<Sun aria-hidden="true" size={14}/>} Dark Mode</span>
        </div>
      </Card>

      <Card title="Notifications" icon="🔔">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold font-poppins" style={{color:'var(--text)'}}>Web Push Notifications</div>
            <div className="text-[11px] font-poppins mt-0.5" style={{color:'var(--muted)'}}>Offers, price-drop aur order updates — browser mein</div>
          </div>
          <Toggle on={notifOn} label="Notifications" disabled={notifBusy} onClick={toggleNotif}/>
        </div>
      </Card>

      <Card>
        <button className="w-full font-extrabold font-poppins rounded-xl py-3 text-sm flex items-center justify-center gap-1.5" style={btnDangerStyle} onClick={logout}><LogOut aria-hidden="true" size={15}/> Logout</button>
      </Card>

      <div className="text-center text-[11px] leading-relaxed pt-2.5 pb-5" style={{color:'var(--muted)'}}>
        <span aria-hidden="true">🛒</span> RK Grocery Mart{shopSettings.base_city?` • ${shopSettings.base_city}`:''}<br/>
        {shopSettings.contact?<><span aria-hidden="true">📞</span> {shopSettings.contact} • </>:''}v1.0.0
      </div>

      {pwModal && <ChangePasswordModal onClose={()=>setPwModal(false)} showToast={showToast}/>}
      {confirmModal}
    </>
  );
}

/* ─── Main AccountPage ────────────────────── */
export default function AccountPage() {
  const urlTab = new URLSearchParams(window.location.search).get('tab');
  const VALID  = TABS.map(t=>t.id);
  const [activeTab, setActiveTab] = useState(VALID.includes(urlTab)?urlTab:'overview');
  // Browser tab ka title account tab ke saath badle (home wala hi niyam):
  // pehle Orders/Addresses/Wishlist sab par ek hi 'My Account' title
  // rehta tha, isliye kai tab khule hon to kaun sa tab kya hai pata nahi
  // chalta tha aur screen reader bhi tab badalne par purana naam sunata
  // tha. Overview par asal static title waisa hi rehta hai.
  useEffect(()=>{
    const label=TABS.find(t=>t.id===activeTab)?.label;
    document.title=(!label||activeTab==='overview')?'My Account — RK Grocery Mart':`${label} — RK Grocery Mart`;
  },[activeTab]);
  // Price-alert double-tap guard (per-product ref Set): bina iske tez
  // doosra tap purani has value par doosra insert/delete bhejta tha —
  // on ke turant baad off wala tap bhi insert bhej kar alert ON chhod deta tha.
  const alertBusyRef = useRef(new Set());
  const [loading, setLoading]     = useState(true);
  // Session check hi exception de de (network/storage throw) to pehle
  // loading spinner hamesha atka rehta tha — na message, na retry.
  const [loadFailed, setLoadFailed] = useState(false);
  const [toast, setToast]         = useState('');
  const [state, setState]         = useState({
    user:null, profile:null,
    orders:[], orderStats:null, addresses:[], wishlist:[], notifications:[], notificationStats:null, priceAlerts:[],
    loadErrors:{}, // kis section ka load fail hua — khaali list ko jhootha empty na bolo
    cartCount:0, cartTotal:0,
  });
  // Visibility refetch (neeche) ko loaded orders ki ginti chahiye taaki
  // "Aur orders dikhayein" se load hue orders refetch mein gayab na hon.
  const ordersLenRef = useRef(0);
  ordersLenRef.current = state.orders.length;

  // Purana timer clear kiye bina har toast apna timer lagata tha — doosra
  // toast pehle ke 2.6s pure hote hi gayab ho jaata tha, chahe wo abhi
  // aaya ho (jaise "list refresh nahi hui, dobara save mat karein" jaisa
  // zaroori message padhne se pehle hi mit jaata tha). App.jsx jaisa hi
  // timer ref rakho, naya toast purana timer radd kar de.
  const toastTimerRef = useRef(null);
  // toastSeq: App.jsx jaisa hi — ek hi message dobara aaye to live
  // region ka text na badalne se screen reader dusri baar chup reh
  // jaata tha. Har toast par seq badhta hai aur text mein baari-baari
  // zero-width space judta hai, announcement har baar hoti hai.
  const [toastSeq, setToastSeq] = useState(0);
  function showToast(msg) {
    setToast(msg);
    setToastSeq(n=>n+1);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(()=>setToast(''),2600);
  }
  // Dikhai dene wala pill aria-hidden hai; ghoshna sr-only region se.
  // Pill ka text observer se padho taaki React ke toast ke saath-saath
  // checkout-location.js / account-location-patch.js ka textContent wala
  // toast bhi announce ho (wo React state ko chhoote hi nahi). Sr region
  // mein seedha DOM likho, state nahi — state badalne par re-render
  // bahari JS ke lagaye display/text ko chhoo sakta tha. Ek hi message
  // dobara aaye to baari-baari zero-width space se region har baar
  // badla milega (beech mein saaf hua ho to khaali se badlaav hi kaafi).
  const toastElRef = useRef(null);
  const toastSrRef = useRef(null);
  const toastSrSeqRef = useRef(0);
  useEffect(() => {
    const el = toastElRef.current, sr = toastSrRef.current;
    if (!el || !sr || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver(() => {
      const clean = toastAnnouncement(el.textContent || '');
      if (!clean) { sr.textContent = ''; return; }
      toastSrSeqRef.current += 1;
      sr.textContent = clean + (toastSrSeqRef.current % 2 ? '\u200B' : '');
    });
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    return () => obs.disconnect();
    // loading/loadFailed par nirbhar: pehle render mein loading screen
    // hoti hai, pill DOM mein hota hi nahi — khaali [] wala effect refs
    // null paakar kabhi observer lagata hi nahi. Main UI aate hi ye
    // dobara chalega aur tab refs milenge.
  }, [loading, loadFailed]);

  function switchTab(tab) {
    setActiveTab(tab);
    // URL ka ?tab= bhi sync karo (home hash wala hi niyam): tab sirf
    // khulte samay padha jaata tha, isliye ?tab=addresses se aakar
    // Wishlist kholne par refresh phir Addresses par le jaata tha aur
    // bina param ke refresh Overview par gira deta tha. replaceState
    // se history spam nahi; baaki param/hash waisa hi.
    try{
      const u=new URL(window.location.href);
      if(tab==='overview')u.searchParams.delete('tab');else u.searchParams.set('tab',tab);
      window.history.replaceState(null,'',u);
    }catch(e){}
    // JS ka behavior:'smooth' account.css ke reduced-motion
    // scroll-behavior:auto ko override kar deta hai — motion kam rakhe
    // customer ke liye tab badalte hi page turant (auto) upar jaye.
    window.scrollTo({top:0,behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }

  useEffect(()=>{
    (async()=>{
      let session=null;
      try{
        ({data:{session}}=await supabase.auth.getSession());
      }catch{
        // Exception ka matlab logout nahi hai — login par mat bhejo,
        // sachcha load-error + Dobara try dikhao (neeche).
        setLoadFailed(true); setLoading(false); return;
      }
      // Fix (re-audit 2026-08-13): login ke baad wapas account par aaye — pehle
      // plain 'login.html' redirect hota tha aur user index.html par land hota tha.
      if (!session?.user) { window.location.href='login.html?next=account.html'; return; }
      const user = session.user;
      // FIX: account.html par App.jsx (RKCart.init caller) nahi chalta — isliye
      // RKCart guest mode me rehta tha aur wishlist→cart (Add / Add All) items
      // localStorage me jaate the, DB me nahi. Yahan user ko RKCart se bind
      // karte hain → guest cart merge + saare ops seedha user ke DB cart par.
      if (window.RKCart?.setUser) { window.RKCart.setUser({uid:user.id,email:user.email,name:user.user_metadata?.name}).catch(()=>{}); }

      const [profileR,ordersR,statsR,addrR,wishR,notifR,alertR] = await Promise.allSettled([        (async()=>{ // Fix: .single() 0-rows par HTTP 406 (PGRST116) aata tha. Ab maybeSingle
          // + insert fallback — purane users (bina trigger ke signup) ke liye bhi
          // profile row ban jaati hai, ghost profile nahi rehta.
          // Error check zaroori hai: pehle select fail (network) par data null
          // mankar metadata naam + khaali phone/avatar se upsert chal jaata
          // tha — profile asal mein maujood ho to woh overwrite ho jaati thi,
          // aur upsert fail ho to ghost profile bina warning dikhta tha.
          const { data, error } = await supabase.from('profiles').select('*').eq('id',user.id).maybeSingle();
          if (error) throw error;
          if (data) return data;
          const meta = user.user_metadata||{};
          const insert = { id:user.id, name:meta.name||user.email.split('@')[0], email:user.email, phone:meta.phone||'', avatar_url:null, created_at:user.created_at, updated_at:new Date().toISOString() };
          const { data: created, error: createError } = await supabase.from('profiles').upsert(insert).select().maybeSingle();
          if (createError) throw createError;
          if (!created) throw new Error('profile create fail');
          return created;
        })(),
        // pending_payment drafts = payment pending (asli order nahi) — history me hide
        (async()=>{ const {data,error}=await supabase.from('orders').select('*').neq('status','pending_payment').eq('user_id',user.id).order('created_at',{ascending:false}).limit(25); if(error)throw error; return data||[]; })(),
        // Stats poori history se, sirf latest 25 se nahi — pehle hero ka
        // Orders count, loyalty level (Gold = 50 delivered), Rewards points
        // aur Total Saved sab usi 25-order list se bante the: 60 delivered
        // wala customer bhi 25 orders / Silver / 250 pts dekhta tha, aur
        // "Aur orders dikhayein" dabane ke baad number achanak badh jaate
        // the. Count exact (head) se, savings sirf discount column se.
        (async()=>{
          const [totR,delR,discR]=await Promise.all([
            supabase.from('orders').select('id',{count:'exact',head:true}).neq('status','pending_payment').eq('user_id',user.id),
            supabase.from('orders').select('id',{count:'exact',head:true}).eq('status','delivered').eq('user_id',user.id),
            supabase.from('orders').select('discount').neq('status','pending_payment').eq('user_id',user.id).limit(10000),
          ]);
          if(totR.error||delR.error) return null;
          return {total:totR.count||0,delivered:delR.count||0,savings:discR.error?null:(discR.data||[]).reduce((s,o)=>s+(o.discount||0),0)};
        })(),
        (async()=>{ if(window.RKProfile?.loadAddresses){ const addrs=await window.RKProfile.loadAddresses(user.id); if(addrs==null)throw new Error('addresses load fail'); return addrs; } const {data,error}=await supabase.from('addresses').select('*').eq('user_id',user.id).order('is_default',{ascending:false}); if(error)throw error; return data||[]; })(),
        (async()=>{ const {data,error}=await supabase.from('wishlist').select('*').eq('user_id',user.id).order('created_at',{ascending:false}); if(error)throw error; return data||[]; })(),
        // List naye 30 tak seemit hai, lekin badge/Mark All ke liye kul
        // aur kul-unread count bhi chahiye — count query bhi user_id
        // filter par hi hai (apni hi rows). Count fail ho to list waisi
        // hi dikhti hai, stats null = list-based fallback.
        (async()=>{
          const [listR,totR,unreadR]=await Promise.all([
            supabase.from('notifications').select('*').eq('user_id',user.id).order('created_at',{ascending:false}).limit(30),
            supabase.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',user.id),
            supabase.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',user.id).eq('is_read',false),
          ]);
          if(listR.error)throw listR.error;
          const items=listR.data||[];
          const stats=(totR.error||unreadR.error)?null:{total:totR.count??items.length,unread:unreadR.count??items.filter(n=>!n.is_read).length};
          return {items,stats};
        })(),
        (async()=>{ const {data,error}=await supabase.from('price_alerts').select('product_id').eq('user_id',user.id); if(error)throw error; return (data||[]).map(d=>d.product_id); })(),
      ]);

      setState({
        user,
        profile:      profileR.status==='fulfilled'?profileR.value:{id:user.id,name:user.user_metadata?.name||user.email.split('@')[0],email:user.email},
        orders:       ordersR.status==='fulfilled'?ordersR.value:[],
        orderStats:   statsR.status==='fulfilled'?statsR.value:null,
        addresses:    addrR.status==='fulfilled'?addrR.value:[],
        wishlist:     wishR.status==='fulfilled'?wishR.value:[],
        notifications:notifR.status==='fulfilled'?notifR.value.items:[],
        notificationStats:notifR.status==='fulfilled'?notifR.value.stats:null,
        priceAlerts:  alertR.status==='fulfilled'?alertR.value:[],
        // Load fail ko khaali list se alag yaad rakho — warna network fail
        // par "Koi order/address nahi", "Wishlist khali hai" jaisa jhootha
        // empty dikhta tha jabki data asal mein ho sakta tha.
        loadErrors: {
          profile: profileR.status==='rejected',
          orders: ordersR.status==='rejected',
          addresses: addrR.status==='rejected',
          wishlist: wishR.status==='rejected',
          notifications: notifR.status==='rejected',
          priceAlerts: alertR.status==='rejected',
        },
        cartCount:    window.RKCart?visibleCartItems(window.RKCart.getCart()).reduce((sum,i)=>sum+i.qty,0):0,
        cartTotal:    window.RKCart?visibleCartItems(window.RKCart.getCart()).reduce((sum,i)=>sum+i.price*i.qty,0):0,
      });
      setLoading(false);
    })();
  },[]);

  // Bottom-nav Cart badge live rakho: pehle cartCount sirf page-load par ek
  // baar padha jata tha (setUser merge / wishlist se add ke baad stale).
  // onCartChange turant current cart deta hai aur har change par fire hota hai.
  useEffect(()=>{
    if (!window.RKCart?.onCartChange) return;
    return window.RKCart.onCartChange(items=>{
      const visible=visibleCartItems(items);
      setState(s=>({...s,
        cartCount: visible.reduce((sum,i)=>sum+i.qty,0),
        cartTotal: visible.reduce((sum,i)=>sum+i.price*i.qty,0),
      }));
    });
  },[]);

  // Account page ki haalat sirf load par taaza hoti thi — tab khula chhod
  // kar customer phone par order de de, dukaan order pack/deliver kar de,
  // dusre tab mein wishlist/alert badal de ya nayi notification aa jaaye,
  // to wapas aane par bhi purana status/count/hearts dikhte rehte the
  // (home par ye visibility pattern pehle se hai, account bacha tha).
  // Ab tab wapas dikhne par, haalat 60 second se zyada purani ho tabhi,
  // orders+stats, wishlist, notifications+stats aur price-alerts
  // chup-chaap DB se taaza padh liye jaate hain. Error par maujooda
  // haalat bani rehti hai, toast nahi; alert toggle chalte samay alerts
  // refetch nahi hote; load-more se aaye orders ki ginti bani rehti hai;
  // wahi haalat dobara aaye to state nahi badalti. Pehla load kisi
  // section ka fail hua ho to safal refetch uska load-error bhi hata
  // deta hai. Profile/address yahan nahi hain — woh customer khud yahin
  // edit karta hai, refetch aadhi edit ko nahi chhoona chahiye.
  const accountUid = state.user?.id;
  useEffect(()=>{
    if(!accountUid)return;
    let last=Date.now();
    let cancelled=false;
    const onVisible=async()=>{
      if(document.visibilityState!=='visible')return;
      const now=Date.now();
      if(now-last<60000)return;
      last=now;
      const uid=accountUid;
      const orderLimit=Math.max(25,ordersLenRef.current);
      const [ordersR,statsR,wishR,notifR,alertR]=await Promise.allSettled([
        (async()=>{ const {data,error}=await supabase.from('orders').select('*').neq('status','pending_payment').eq('user_id',uid).order('created_at',{ascending:false}).limit(orderLimit); if(error)throw error; return data||[]; })(),
        (async()=>{
          const [totR,delR,discR]=await Promise.all([
            supabase.from('orders').select('id',{count:'exact',head:true}).neq('status','pending_payment').eq('user_id',uid),
            supabase.from('orders').select('id',{count:'exact',head:true}).eq('status','delivered').eq('user_id',uid),
            supabase.from('orders').select('discount').neq('status','pending_payment').eq('user_id',uid).limit(10000),
          ]);
          if(totR.error||delR.error) return null;
          return {total:totR.count||0,delivered:delR.count||0,savings:discR.error?null:(discR.data||[]).reduce((s,o)=>s+(o.discount||0),0)};
        })(),
        (async()=>{ const {data,error}=await supabase.from('wishlist').select('*').eq('user_id',uid).order('created_at',{ascending:false}); if(error)throw error; return data||[]; })(),
        (async()=>{
          const [listR,totR,unreadR]=await Promise.all([
            supabase.from('notifications').select('*').eq('user_id',uid).order('created_at',{ascending:false}).limit(30),
            supabase.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',uid),
            supabase.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',uid).eq('is_read',false),
          ]);
          if(listR.error)throw listR.error;
          const items=listR.data||[];
          const stats=(totR.error||unreadR.error)?null:{total:totR.count??items.length,unread:unreadR.count??items.filter(n=>!n.is_read).length};
          return {items,stats};
        })(),
        (async()=>{
          if(alertBusyRef.current.size) return null;
          const {data,error}=await supabase.from('price_alerts').select('product_id').eq('user_id',uid);
          if(error)throw error;
          return (data||[]).map(d=>d.product_id);
        })(),
      ]);
      if(cancelled)return;
      setState(s=>{
        if(s.user?.id!==uid)return s;
        let next=s;
        const patch=(p)=>{ next={...next,...p}; };
        if(ordersR.status==='fulfilled'){
          const rows=ordersR.value;
          const same=s.orders.length===rows.length&&s.orders.every((o,i)=>o.id===rows[i].id&&o.status===rows[i].status&&(o.updated_at||null)===(rows[i].updated_at||null)&&o.final_amount===rows[i].final_amount);
          if(!same)patch({orders:rows});
          if(s.loadErrors?.orders)patch({loadErrors:{...next.loadErrors,orders:false}});
        }
        if(statsR.status==='fulfilled'&&statsR.value){
          const v=statsR.value,cur=s.orderStats;
          if(!cur||cur.total!==v.total||cur.delivered!==v.delivered||cur.savings!==v.savings)patch({orderStats:v});
        }
        if(wishR.status==='fulfilled'){
          const rows=wishR.value;
          const same=s.wishlist.length===rows.length&&s.wishlist.every((w,i)=>w.id===rows[i].id&&w.product_id===rows[i].product_id);
          if(!same)patch({wishlist:rows});
          if(s.loadErrors?.wishlist)patch({loadErrors:{...next.loadErrors,wishlist:false}});
        }
        if(notifR.status==='fulfilled'){
          const {items,stats}=notifR.value;
          const same=s.notifications.length===items.length&&s.notifications.every((n,i)=>n.id===items[i].id&&!!n.is_read===!!items[i].is_read);
          if(!same)patch({notifications:items});
          const cur=s.notificationStats;
          if(stats&&(!cur||cur.total!==stats.total||cur.unread!==stats.unread))patch({notificationStats:stats});
          if(s.loadErrors?.notifications)patch({loadErrors:{...next.loadErrors,notifications:false}});
        }
        if(alertR.status==='fulfilled'&&alertR.value){
          const ids=alertR.value;
          const same=s.priceAlerts.length===ids.length&&s.priceAlerts.every(id=>ids.includes(id));
          if(!same)patch({priceAlerts:ids});
          if(s.loadErrors?.priceAlerts)patch({loadErrors:{...next.loadErrors,priceAlerts:false}});
        }
        return next;
      });
    };
    document.addEventListener('visibilitychange',onVisible);
    return()=>{cancelled=true;document.removeEventListener('visibilitychange',onVisible);};
  },[accountUid]);

  if (loading) return (
    /* role=status: pehle screen-reader customer ko account khulte hi
       khaali page sunta tha — loading text announce hi nahi hota tha
       (load-fail par role=alert pehle se tha, loading reh gaya tha).
       Spinner sajawati hai, aria-hidden. */
    <div className="flex flex-col items-center justify-center gap-3.5 rk-min-h-screen" style={{background:'var(--page-bg)'}} role="status" aria-live="polite">
      <div className="w-12 h-12 rounded-full animate-spin" style={{border:'4px solid var(--primary-light)', borderTopColor:'var(--primary)'}} aria-hidden="true"/>
      <div className="text-sm font-semibold font-poppins" style={{color:'var(--muted)'}}>Loading your account…</div>
    </div>
  );

  if (loadFailed) return (
    <div className="flex flex-col items-center justify-center gap-3.5 px-6 text-center rk-min-h-screen" style={{background:'var(--page-bg)'}} role="alert">
      <div className="text-4xl" aria-hidden="true">⚠️</div>
      <div className="text-sm font-semibold font-poppins" style={{color:'var(--dark)'}}>Account load nahi hua — internet check karke dobara try karein.</div>
      <button onClick={()=>window.location.reload()} className="text-white text-sm font-bold font-poppins rounded-full px-5 py-2.5 min-h-11" style={{background:'var(--primary)'}}>Dobara try karein</button>
      <a href="index.html" className="text-sm font-semibold font-poppins" style={{color:'var(--primary-dark)'}}>Home par jayein</a>
    </div>
  );

  async function toggleAlert(productId) {
    if (!state.user) return;
    if (alertBusyRef.current.has(productId)) return;
    alertBusyRef.current.add(productId);
    const has = state.priceAlerts.includes(productId);
    // Exception (network throw/abort) par pehle koi message hi nahi aata
    // tha — alert on/off hua ya nahi, customer ko pata hi nahi chalta tha.
    try {
      if (has) {
        const {error}=await supabase.from('price_alerts').delete().eq('user_id',state.user.id).eq('product_id',productId);
        if (!error) { setState(s=>({...s,priceAlerts:s.priceAlerts.filter(x=>x!==productId)})); showToast('Price alert band — hata diya 🔕'); }
        else showToast('Alert update nahi hua — dobara try karein');
      } else {
        const {error}=await supabase.from('price_alerts').insert({user_id:state.user.id,product_id:productId});
        // Double-tap race mein dusra insert 23505 deta hai aur pehla state
        // mein productId jod chuka hota hai — dobara jodne se duplicate
        // entry ban jaati thi, isliye append se pehle includes check.
        const addAlert=()=>setState(s=>s.priceAlerts.includes(productId)?s:{...s,priceAlerts:[...s.priceAlerts,productId]});
        if (!error) { addAlert(); showToast('Price drop / back-in-stock par notify karenge 🔔'); }
        // 23505 = pehle se alert hai (double-tap race) — state sync karo, fail mat mano
        else if (error&&error.code==='23505') { addAlert(); showToast('Price drop / back-in-stock par notify karenge 🔔'); }
        else showToast('Alert update nahi hua — dobara try karein');
      }
    } catch {
      showToast('Alert update nahi hua — dobara try karein');
    } finally {
      alertBusyRef.current.delete(productId);
    }
  }

  const tabProps = { state, setState, showToast, switchTab, priceAlerts:state.priceAlerts, toggleAlert };
  const failedSections = [
    state.loadErrors?.profile&&'Profile',
    state.loadErrors?.orders&&'Orders',
    state.loadErrors?.addresses&&'Addresses',
    state.loadErrors?.wishlist&&'Wishlist',
    state.loadErrors?.notifications&&'Notifications',
    state.loadErrors?.priceAlerts&&'Price alerts',
  ].filter(Boolean);
  const p = state.profile;
  // Poori history ke stats (orderStats); query fail ho to loaded list se
  // purana hisaab — number kabhi khaali nahi dikhega.
  const totalOrders = state.orderStats?.total ?? state.orders.length;
  const deliveredCount = state.orderStats?.delivered ?? state.orders.filter(o=>o.status==='delivered').length;
  const savings = state.orderStats?.savings ?? state.orders.reduce((s,o)=>s+(o.discount||0),0);
  const loyalty = loyaltyLevel(deliveredCount);

  return (
    <div className="rk-min-h-screen" style={{background:'var(--page-bg)'}}>
      {/* A11y skip link (home jaisa): keyboard/screen-reader user ko har
          baar topnav + hero + saare tab buttons Tab karke paar na karna
          pade — pehla Tab seedha main content par le jaata hai.
          .rk-skip-link CSS tailwind.css mein hai (account page wahi
          import karta hai). */}
      <a href="#main-content" className="rk-skip-link">Seedha main content par jayein</a>
      {/* Topnav — data-rk-header: pwa.js install banner ko is sticky
          topnav ke theek neeche rakhta hai (home/support par <header>
          element se naap mil jaata hai, yahan topnav div hai). */}
      <div data-rk-header="true" className="sticky top-0 z-[200] flex items-center gap-2.5 px-4 h-[58px] backdrop-blur-md" style={{background:'var(--card-bg)', borderBottom:'1px solid var(--border)', opacity:0.98}}>
        <button onClick={()=>window.location.href='index.html'} aria-label="Back" className="relative w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 after:absolute after:content-[''] after:-inset-1" style={{background:'var(--light)', border:'1.5px solid var(--border)', color:'var(--gray)'}}>
          <ChevronLeft aria-hidden="true" size={18}/>
        </button>
        {/* Page ka h1: pehle account page par koi heading hi nahi thi
            (upar Card wala note dekhein). m-0 — preflight band hai,
            default h1 margin/size layout badal deta; dikhna waisa hi. */}
        <h1 className="text-sm font-extrabold font-poppins flex-1 m-0" style={{color:'var(--dark)'}}>My Account</h1>
        <a href="index.html" className="flex items-center gap-2 text-lg font-black font-poppins" style={{color:'var(--primary)'}}>
          <SafeImg src="/icons/rk-logo.svg" alt="" style={{width:30,height:30,borderRadius:9}}/> RK Grocery Mart
        </a>
      </div>

      <div className="max-w-site mx-auto px-4 md:px-8 py-4 md:py-6 pb-28 md:pb-10">
        {/* Hero */}
        <div className="rounded-2xl p-5 md:p-6 relative overflow-hidden" style={{background:'linear-gradient(135deg,#7F1D1D 0%,#B71C1C 35%,#D32F2F 80%,#EF5350 100%)', boxShadow:'0 8px 32px rgba(127,29,29,0.35)'}}>
          <div className="absolute rounded-full pointer-events-none" style={{right:-50,top:-50,width:200,height:200,background:'rgba(255,255,255,0.06)'}}/>
          <div className="absolute rounded-full pointer-events-none" style={{right:40,bottom:-70,width:240,height:240,background:'rgba(255,255,255,0.04)'}}/>
          <div className="flex items-center gap-3.5 md:gap-4 relative z-[1]">
            <div className="relative flex-shrink-0">
              <div className="w-16 h-16 md:w-20 md:h-20 rounded-full flex items-center justify-center text-2xl md:text-3xl font-bold font-poppins overflow-hidden" style={{background:'rgba(255,255,255,0.2)', border:'3px solid rgba(255,255,255,0.5)', boxShadow:'0 4px 16px rgba(0,0,0,0.2)'}}>
                {<SafeImg src={p?.avatar_url} alt="" thumbWidth={128} className="w-full h-full object-cover" fallback={<span aria-hidden="true">{p?.name?p.name[0].toUpperCase():'👤'}</span>}/>}
              </div>
              <button onClick={()=>switchTab('profile')} aria-label="Change photo" className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full flex items-center justify-center after:absolute after:content-[''] after:-inset-1" style={{background:'var(--orange)', border:'2px solid rgba(255,255,255,0.9)', boxShadow:'0 2px 6px rgba(0,0,0,0.15)'}}>
                <Camera aria-hidden="true" size={14} className="text-white"/>
              </button>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold font-poppins uppercase tracking-wide" style={{color:'rgba(255,255,255,0.65)'}}><span aria-hidden="true">👋</span> Namaste,</div>
              <div className="text-xl md:text-2xl font-black font-poppins text-white truncate" style={{letterSpacing:'-.4px'}}>{p?.name||'User'}</div>
              <div className="text-xs font-poppins truncate mt-0.5" style={{color:'rgba(255,255,255,0.7)'}}>{p?.email||''}</div>
              <div className="inline-flex items-center gap-1 rounded-full px-3 py-1 mt-2" style={{background:'#FFFFFF', border:'1.5px solid rgba(255,255,255,0.9)', boxShadow:'0 2px 8px rgba(0,0,0,0.15)'}}>
                <span className="text-[11px] font-extrabold font-poppins" style={{color:'#B71C1C'}}><span aria-hidden="true">{loyalty.icon}</span> {loyalty.label}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 md:gap-3 mt-5 relative z-[1]">
            {[[state.loadErrors?.orders&&!state.orderStats?'—':totalOrders,'Orders'],[state.loadErrors?.orders&&state.orderStats?.savings==null?'—':fmt(savings),'Saved'],[memberSince(p?.created_at||state.user?.created_at),'Member Since']].map(([val,lbl])=>(
              <div key={lbl} className="rounded-xl p-2.5 md:p-3 text-center backdrop-blur-sm" style={{background:'rgba(255,255,255,0.12)', border:'1px solid rgba(255,255,255,0.15)'}}>
                <div className="text-sm md:text-base font-black font-poppins text-white" style={{letterSpacing:'-.5px'}}>{val}</div>
                <div className="text-[10px] font-poppins mt-0.5" style={{color:'rgba(255,255,255,0.65)'}}>{lbl}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-[220px_1fr] gap-5 md:gap-6 mt-5">
          {/* Desktop sidebar */}
          <aside className="hidden md:block">
            {/* Teeno nav ko naam: bina aria-label screen reader landmark list mein
              teeno ko ek jaisa "navigation" bolta tha — customer ko pata hi
              nahi chalta tha account sections wala hai ya neeche wala main
              navigation (shop home ke bottom-nav par label pehle se hai). */}
            <nav aria-label="Account sections" className="rounded-2xl p-2 sticky top-24" style={{background:'var(--card-bg)', boxShadow:'0 2px 12px rgba(0,0,0,0.06)', border:'1px solid var(--border)'}}>
              {TABS.map(t=>{
                const Icon=t.icon; const active=activeTab===t.id;
                return (
                  <button key={t.id} onClick={()=>switchTab(t.id)} aria-current={active?'page':undefined}
                    className="acct-side-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-poppins font-semibold transition-colors"
                    style={active?{background:'var(--primary-light)',color:'var(--primary)'}:{}}>
                    <Icon aria-hidden="true" size={17}/> {t.label}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Mobile tab strip */}
          <nav aria-label="Account sections" className="md:hidden -mx-4 px-4 flex items-center gap-2 overflow-x-auto overscroll-x-contain pb-1" style={{scrollbarWidth:'none'}}>
            {TABS.map(t=>{
              const Icon=t.icon; const active=activeTab===t.id;
              return (
                <button key={t.id} onClick={()=>switchTab(t.id)} aria-current={active?'page':undefined}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-poppins font-bold whitespace-nowrap flex-shrink-0 transition-colors"
                  style={active?{background:'var(--primary)',color:'#fff'}:{background:'var(--card-bg)',color:'var(--dark)',border:'1px solid var(--border)'}}>
                  <Icon aria-hidden="true" size={14}/> {t.label}
                </button>
              );
            })}
          </nav>

          <main className="min-w-0" id="main-content" tabIndex={-1}>
            {failedSections.length>0&&(
              <div role="alert" className="rounded-2xl p-4 mb-3.5 flex flex-wrap items-center gap-3" style={{background:'var(--tint-red-bg)', border:'1.5px solid var(--tint-red-border)'}}>
                <div className="flex-1 min-w-[200px] text-[13px] font-semibold font-poppins" style={{color:'var(--tint-red-text)'}}>
                  <span aria-hidden="true">⚠️</span> Kuch jaankari load nahi hui ({failedSections.join(', ')}) — internet check karke dobara try karein. Khaali list ka matlab ye nahi ki data hai hi nahi.
                </div>
                <button onClick={()=>window.location.reload()} className="text-white text-xs font-bold font-poppins rounded-full px-4 py-2 min-h-9" style={{background:'var(--primary)'}}>Dobara try karein</button>
              </div>
            )}
            {activeTab==='overview'      && <OverviewTab {...tabProps}/>}
            {activeTab==='orders'        && <OrdersTab {...tabProps}/>}
            {activeTab==='addresses'     && <AddressesTab {...tabProps}/>}
            {activeTab==='profile'       && <ProfileTab {...tabProps}/>}
            {activeTab==='wishlist'      && <WishlistTab {...tabProps}/>}
            {activeTab==='notifications' && <NotificationsTab {...tabProps}/>}
            {activeTab==='rewards'       && <RewardsTab {...tabProps}/>}
            {activeTab==='settings'      && <SettingsTab {...tabProps} user={state.user}/>}
          </main>
        </div>
      </div>

      {/* Mobile bottom nav — KEEPS the "bottom-nav" class (ananya-ai.js
          does querySelector('.bottom-nav') to position the chat widget). */}
      <nav aria-label="Main navigation" className="bottom-nav md:hidden" style={{background:'var(--card-bg)'}}>
        {/* Fix: index.html#shop / #cart ab App.jsx hash-routing se kaam karte hain (pehle dead links the) */}
        <a href="index.html" className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5" style={{color:'var(--gray)'}}><Home aria-hidden="true" size={20} strokeWidth={1.8}/><span className="text-[10px] font-medium font-poppins">Home</span></a>
        <a href="index.html#shop" className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5" style={{color:'var(--gray)'}}><Package aria-hidden="true" size={20} strokeWidth={1.8}/><span className="text-[10px] font-medium font-poppins">Shop</span></a>
        {/* Cart total yahan bhi shop header/drawer wala round number:
            decimal daam par bina round ke screen reader ko
            ₹239.96999999999997 sunai deta tha (79.99×3), shop par ₹240. */}
        <a href="index.html#cart" aria-label={state.cartCount?`Cart, ${state.cartCount} items, ₹${state.cartTotal.toFixed(0)}`:'Cart is empty'} className="relative flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5" style={{color:'var(--gray)'}}>{state.cartCount>0&&<span aria-hidden="true" className="absolute top-1 right-1/4 w-4 h-4 text-[9px] font-bold rounded-full flex items-center justify-center font-poppins" style={{background:'var(--accent-pink)',color:'#fff'}}>{state.cartCount>9?'9+':state.cartCount}</span>}<ShoppingCart aria-hidden="true" size={20} strokeWidth={1.8}/><span className="text-[10px] font-medium font-poppins">Cart</span></a>
        <a href="account.html" aria-current="page" className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5" style={{color:'var(--primary)'}}><User aria-hidden="true" size={20} strokeWidth={2.5}/><span className="text-[10px] font-bold font-poppins">Account</span></a>
      </nav>

      {/* Toast — KEEPS id="toastEl" (checkout-location.js / account-location-patch.js
          look up this exact id). Dikhai dene wala pill aria-hidden hai aur
          ghoshna neeche wale sr-only live region se hoti hai (observer pill
          ka text saaf karke wahan rakhta hai) — pehle pill hi live region
          tha, isliye toast ke emoji bhi screen reader bolta tha. */}
      <div id="toastEl" ref={toastElRef} aria-hidden="true" className="fixed left-1/2 z-[999] px-5 py-2.5 rounded-full text-sm font-semibold font-poppins text-white whitespace-nowrap max-w-[88vw] overflow-hidden text-ellipsis"
        style={{
          bottom:'calc(88px + env(safe-area-inset-bottom,0px))',
          transform:'translateX(-50%)',
          background:'#0F172A',
          boxShadow:'0 8px 32px rgba(0,0,0,0.25)',
          display:toast?'block':'none',
        }}>
        {toast?(toastSeq%2?toast+'\u200B':toast):''}
      </div>
      <div ref={toastSrRef} role="status" aria-live="polite" className="sr-only"></div>
    </div>
  );
}
