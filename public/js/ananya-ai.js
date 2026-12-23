/*!
 * RK MART ASSISTANT - Smart Shopping Assistant
 * RK Grocery Mart
 * Version: 5.3 — Groq free-models AI + Supabase Product Search Backend
 * UI untouched. Local intents stay instant; unmatched queries now route
 * through /api/chat (Groq free models, with Supabase product lookups first).
 * Coupons kabhi hardcode nahi hote — Admin jo coupon set karta hai, RK Mart Assistant
 * live database se wahi dikhati hai (loadLiveCoupons).
 */
(function () {
  'use strict';

  // Admin Settings mein Contact aur WhatsApp alag-alag number hain —
  // dono ko 10-digit roop mein normalize karo (91/0 prefix hata kar),
  // taaki wa.me link aur dikhne wala number hamesha sahi bane.
  function phone10(v) {
    let d = String(v || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return d.length > 10 ? d.slice(-10) : d;
  }
  function fmtPhone(v) {
    const d = phone10(v);
    return d ? '+91 ' + d.replace(/(\d{5})(\d{5})/, '$1 $2') : '';
  }

  const CONFIG = {
    storeName:      'RK Grocery Mart',
    whatsappNumber: '916393196765',
    supabaseUrl:    'https://fheewnarnocdzcvvshrj.supabase.co',
    supabaseKey:    'sb_publishable_u5a41INjYZJ81r7QGCiLaQ_B3PxsTm9',

    storeInfo: {
      timings:   'Roz: subah 5:30 – raat 12:00 (5:30 AM – 12:00 AM)',
      phone:     '+91 63931 96765',
      whatsapp:  '6393196765',
      address:   'RK Grocery Mart, Uttar Pradesh, India',
      email:     'support@rkgrocerymart.com',
      // Delivery area/charge bhi sirf Admin settings se sync hota hai —
      // settings na aayein to hardcoded km/₹ mat bolo.
      delivery:  'same-day delivery hoti hai — delivery area aur charge checkout par dikh jayega',
      // Minimum order sirf Admin/Supabase settings se (loadLiveSettings sync
      // karta hai) — settings na aayein to hardcoded number mat bolo.
      minOrder:  'minimum order checkout par dikh jayega',
      freeDeliv: 'Delivery charge doori ke hisaab se checkout par dikh jayega',
      payment:   'Cash on Delivery ya Online Payment via Razorpay (UPI, cards, net banking uske andar)',
      returns:   'Fresh items: 24 ghante | Packaged: 7 din',
      firstOffer:'Abhi koi active offer nahi hai — naye offers ke liye bane rahiye!',
      appOffer:  'App install karo aur weekly special offers paao!',
    },

    faqs: [
      { q: 'Store timings kya hain?',
        a: '🕐 Hamare store ke timings:\nRoz: subah 5:30 – raat 12:00 (5:30 AM – 12:00 AM)\n\nOnline order kabhi bhi place kar sakte hain — delivery subah 5:30 se raat 12 ke beech hoti hai! 😊' },
      { q: 'Delivery kitni door tak hoti hai?',
        a: '🚚 Hum same-day delivery karte hain — delivery area aur charge checkout par dikh jayega.\n\n⏱️ Delivery time: 20–55 minute\n📦 Order track kar sakte hain account mein.' },
      { q: 'Kaunse payment methods accepted hain?',
        a: '💳 Hum ye payment methods accept karte hain:\n\n• Cash on Delivery (COD)\n• Online Payment via Razorpay — uske andar UPI, debit/credit cards aur net banking' },
      { q: 'Return policy kya hai?',
        a: '↩️ Return Policy:\n\n🥦 Fresh items (sabzi, fruits, dairy): 24 ghante\n📦 Packaged goods: 7 din\n\nReturn ke liye WhatsApp par contact karein order ID ke saath.' },
      { q: 'Order track kaise karein?',
        a: '🛒 Order track karne ke 2 tarike:\n\n1️⃣ Account → Orders section mein jaayein\n2️⃣ WhatsApp par order ID share karein\n\nHum jaldi update denge! 😊' },
      { q: 'Koi discount ya offer hai?',
        a: '🎉 Current Offers:\n\nAbhi koi active offer nahi hai — naye offers ke liye bane rahiye!\n📱 App install karo — weekly special offers' },
      { q: 'Minimum order kya hai?',
        a: '📦 Delivery ke liye minimum order checkout par dikh jayega.\n\nIn-store shopping ke liye koi minimum nahi.' },
      { q: 'Organic products available hain?',
        a: '🌿 Website ke search mein "organic" likhkar dekhein — jo product asal mein available hoga wahi apne daam aur stock ke saath dikhega. Koi alag Organic category/filter nahi hai, isliye bina search kiye main availability ka daava nahi karti.' },
    ],

    infoCards: [
      { icon: '🕐', title: 'Store Timings',  body: 'Roz: 5:30 AM – 12:00 AM' },
      { icon: '🚚', title: 'Delivery',        body: 'Same-day delivery\nCharge checkout par dikhega' },
      { icon: '💳', title: 'Payment Methods', body: 'COD · Online Payment\n(Razorpay)' },
      { icon: '↩️', title: 'Return Policy',   body: 'Fresh items: 24 hours\nPackaged goods: 7 days' },
      { icon: '📞', title: 'Contact',         body: '+91 63931 96765\n(WhatsApp available)' },
      { icon: '🎁', title: 'Current Offer',   body: 'Abhi koi active offer nahi hai' },
    ],

    intents: [
      {
        // Bare 'time'/'band'/'khula' keys nahi: "delivery kitna time
        // lagega" timing reply par rukta tha (delivery wala jawab aata
        // hi nahi tha), "band gobhi milegi" (sabzi) aur "khula tel
        // milega" (khula = loose) product sawaal bhi timings par ruk
        // jaate the. Asli timing sawaal timing/open/close/kab khula/
        // kab band/band hai/khula hai se pehle jaisa hi chalta hai.
        keys: ['timing','open','close','kab khula','kab band','band kab','khula kab','band hai','khula hai','khuli hai','schedule','hour'],
        // S-M6: hardcoded timings nahi — s.timings (live shop_settings se sync) se banao
        reply: ({ storeInfo: s }) =>
          `🕐 *Store Timings:*\n\n📅 ${s.timings}\n\nOnline order kabhi bhi place kar sakte hain — delivery ${s.timings.replace(/^Roz: /, '')} ke beech hoti hai! 😊`,
      },
      {
        // 'ghar'/'home'/'door' akele keys nahi: "doodh ghar bhej do" jaise
        // product vaakya bhi delivery-info reply par ruk jaate the aur
        // backend product search chalta hi nahi tha. Asli delivery sawaal
        // mein delivery/deliver shabd hota hi hai ("ghar tak delivery
        // hogi?", "home delivery hai?") — woh pehle jaise hi chalta hai.
        keys: ['deliver','delivery','ship','kitna time','courier'],
        // "cash on delivery hai kya"/"COD chalega" payment sawaal hai —
        // delivery intent pehle aata hai isliye use payment intent ko
        // jaane do, warna COD poochhne par delivery-area jawab aata tha.
        skipWhen: msg => /\bcod\b|\bcash\b|payment|\bupi\b|\bcard\b/.test(msg),
        reply: ({ storeInfo: s }) =>
          `🚚 *Delivery Info:*\n\n📍 Area: ${s.delivery}\n✅ ${s.freeDeliv}\n⏱️ Time: 20–55 minute\n\nOrder place karne ke baad track kar sakte hain account mein!`,
      },
      {
        // Bare 'paise' key nahi: "doodh kitne paise ka hai" product-daam
        // sawaal payment reply par ruk jaata tha. 'cod' joda — pehle COD
        // poochhne par koi local jawab hi nahi banta tha.
        keys: ['payment','pay','upi','gpay','google pay','cash','card','cod','paytm','phonepe','online pay'],
        reply: ({ storeInfo: s }) =>
          `💳 *Payment Methods:*\n\n✅ Cash on Delivery (COD)\n✅ Online Payment via Razorpay — uske andar UPI, debit/credit cards aur net banking\n\nOnline payment safe hai — Razorpay PCI-DSS compliant gateway use karta hai! 😊`,
      },
      {
        keys: ['return','refund','wapas','vapas','exchange','damage','toot','kharab'],
        reply: ({ storeInfo: s }) =>
          `↩️ *Return Policy:*\n\n🥦 Fresh items: 24 ghante ke andar\n📦 Packaged goods: 7 din ke andar\n\nReturn ke liye WhatsApp par order ID bhejein:\n📲 ${fmtPhone(s.whatsapp || s.phone)}`,
      },
      {
        // Bare 'help' key nahi: "doodh chahiye help karo" product sawaal
        // contact reply par ruk jaata tha. Asli contact sawaal contact/
        // phone/number/helpline/support se pehle jaisa hi chalta hai.
        keys: ['contact','phone','call','number','email','helpline','support','help chahiye'],
        reply: ({ storeInfo: s }) =>
          `📞 *Contact Us:*\n\n📱 Phone: ${s.phone}\n💬 WhatsApp: ${fmtPhone(s.whatsapp || s.phone)}\n📧 Email: ${s.email}\n📍 ${s.address}\n\nHum ${s.timings.replace(/^Roz: /, '')} available hain! 😊`,
      },
      {
        // 'shop'/'store'/'place'/'area' akele keys nahi: "shop par aata
        // hai kya" jaise product sawaal address reply par ruk jaate the.
        // Bare 'kahan'/'where' bhi nahi: "doodh kahan milega"/"aata
        // kahan hai" product sawaal address reply par ruk jaate the.
        // Asli address sawaal address/location/map ya "shop/store/
        // dukaan kahan" se pehle jaisa hi chalta hai.
        keys: ['address','location','map','shop kahan','store kahan','dukaan kahan','market kahan','where is the shop','where is the store'],
        reply: ({ storeInfo: s }) =>
          `📍 *Store Location:*\n\n${s.address}\n\nDirections ke liye WhatsApp par message karein — hum map share karenge! 🗺️`,
      },
      {
        keys: ['order','track','status','kahan hai','mera order','my order','order id'],
        // Order STATUS poochha (mera order / status / order id) to backend (API)
        // ko jaane do — wahi asli order status batata hai. Sirf "order track
        // kaise karein" jaisa how-to sawaal local reply se jawaab paaye.
        // Sirf track/how-to sawaal local reply paaye. Product wala vaakya
        // ("order karna hai, aata ka price batao", "doodh order karna
        // hai") backend product search ko jaaye — backend mein ye fix
        // pehle se hai lekin local intent use wahan pahunchne hi nahi
        // deta tha. Cancel wala sawaal neeche wale cancel intent ko
        // jaaye ("order cancel kaise karein" par track reply aata tha).
        skipWhen: msg => /mera order|my order|order id|kahan hai|status|rk-\d|cancel|karna|place|price|rate|daam|kitne|chahiye|milega|milti|bhej|minimum|min order/i.test(msg),
        reply: () =>
          `🛒 *Order Track Kaise Karein:*\n\n1️⃣ Website pe login karein\n2️⃣ Account → "My Orders" mein jaayein\n3️⃣ Order ID click karein\n\nYa WhatsApp par order ID bhejein — hum status batayenge! 📦`,
      },
      {
        keys: ['discount','offer','coupon','sale','promo','cashback','deal','off','scheme'],
        reply: ({ storeInfo: s }) =>
          `🎉 *Current Offers:*\n\n${s.firstOffer}\n📱 ${s.appOffer}\n\nCheckout pe code apply karein!`,
      },
      {
        keys: ['minimum','min order','kitna order','minimum order'],
        reply: ({ storeInfo: s }) =>
          `📦 *Minimum Order:*\n\nDelivery ke liye: ${s.minOrder}\nIn-store: Koi minimum nahi!\n\n💡 ${s.freeDeliv} ✅`,
      },
      {
        // 'fresh'/'natural'/'healthy' keys nahi: "fresh doodh hai kya",
        // "fresh sabzi milegi" jaise product sawaal organic reply par ruk
        // jaate the, asal product/daam kabhi milta hi nahi tha. Catalogue
        // mein koi Organic category/filter bhi nahi hai, isliye purana
        // "haan available hain, Organic category mein dekho" daava jhootha
        // tha — ab sirf search ka raasta batao, availability ka daava nahi.
        keys: ['organic','pesticide free','jaivik'],
        reply: () =>
          `🌿 *Organic Products:*\n\nWebsite ke search mein "organic" likhkar dekho — jo product asal mein available hoga wahi apne daam aur stock ke saath dikhega. Koi alag Organic category/filter nahi hai, isliye bina search kiye main availability ka daava nahi karti. 🛒`,
      },
      {
        keys: ['tum kaun','tumhara naam','tera naam','aap kaun','who are you','your name','apna naam','tum ho kaun','naam kya hai'],
        reply: () =>
          `Mera naam RK Mart Assistant hai! 🌸\n\nMain RK Grocery Mart ki AI shopping assistant hoon — products, prices, orders aur delivery ke baare mein madad kar sakti hoon.\n\nKya poochna chahte hain? 😊`,
      },
      {
        keys: ['price','rate','cost','kitne ka','kitna','mahenga','sasta','cheap'],
        genericOnly: true, // product ka naam ho to sawaal backend (API) ko jaaye — generic pricing reply nahi
        reply: () =>
          `💰 *Pricing:*\n\nHamare prices market rate par hain — kabhi kabhi usse bhi saste!\n\n🛒 Products browse karne ke liye home page par jaayein.\n\n💡 Offers check karo — aur bhi savings milegi! 🎉`,
      },
      {
        keys: ['account','login','signup','password','register','registration','profile'],
        reply: () =>
          `👤 *Account Help:*\n\nLogin/Signup: Website ke top-right corner mein\nPassword bhool gaye: Login page par "Forgot Password"\nProfile update: Account → Profile section\n\nKoi issue? WhatsApp karein! 📲`,
      },
      {
        keys: ['cart','wishlist','basket','add to cart','remove'],
        reply: () =>
          `🛒 *Cart & Wishlist:*\n\nCart: Top-right basket icon\nWishlist: Product page par ❤️ icon tap karein\n\nCart items automatically save hote hain! ✅`,
      },
      {
        keys: ['cancel','cancel order','order cancel'],
        reply: ({ storeInfo: s }) =>
          `❌ *Order Cancel:*\n\nOrder cancel karne ke liye:\n1️⃣ Account → My Orders mein jaayein\n2️⃣ Order select karein\n3️⃣ "Cancel" button click karein\n\nYa turant WhatsApp karein: ${fmtPhone(s.whatsapp || s.phone)} 📲`,
      },
      {
        // Bare 'app' key nahi: "app par aata milega" jaise product sawaal
        // install reply par ruk jaate the. Asli install sawaal mein
        // install/download/mobile app hota hai — woh waisa hi chalta hai.
        // Bare 'download' key nahi: "bill download karna hai" jaise
        // sawaal app-install reply par ruk jaate the. App wala download
        // "app download"/"download app" se pehle jaisa hi chalta hai.
        keys: ['pwa','install','mobile app','app download','download app','downloading app'],
        reply: () =>
          `📱 *App Install Karo:*\n\n1️⃣ Chrome mein website open karo\n2️⃣ Menu (⋮) → "Add to Home Screen"\n3️⃣ Install tap karo\n\nBilkul FREE hai — no Play Store needed! ✅\n\n🎁 App users ko weekly special offers milte hain!`,
      },
      {
        keys: ['namaste','hello','hi','hey','helo','namaskar','good morning','good evening','salam'],
        shortOnly: true, // lambi shopping list mein greeting nahi — backend ko jaane do
        reply: () =>
          `Namaste! 🙏😊\n\nMain RK Mart Assistant hoon — RK Grocery Mart ki smart assistant.\n\nMain in topics mein help kar sakti hoon:\n🚚 Delivery · 💳 Payment · ↩️ Returns\n🎁 Offers · 📞 Contact · 🛒 Orders\n\nKya poochna chahte hain? 😊`,
      },
      {
        // 'achha' HATAYA: Hinglish mein ye quality wala shabd hai —
        // "achha aata milega kya" par thanks reply chal jaata tha aur
        // product sawaal backend tak jaata hi nahi tha (tata wala hi sabak).
        keys: ['thanks','thank you','shukriya','dhanyawad','theek hai','ok','okay'],
        shortOnly: true,
        reply: () =>
          `Bahut bahut shukriya! 🙏😊\n\nKoi aur sawaal ho toh zaroor poochein.\n\nRK Grocery Mart mein aapka swagat hai! 🌸`,
      },
      {
        // 'tata' HATAYA: Tata Salt/Tata Tea jaise brand naam par goodbye
        // chala jata tha ("tata salt chahiye" par "Alvida!" jawab aata tha).
        keys: ['bye','goodbye','alvida','baad mein','later'],
        shortOnly: true,
        reply: () =>
          `Alvida! 👋😊\n\nRK Grocery Mart par aate rahein.\n\nKoi zaroorat ho toh main hamesha yahaan hoon! 🌸`,
      },
    ],
  };

  /* ══════════════════════════════════════════
     STATE
  ══════════════════════════════════════════ */
  const state = {
    isOpen:        false,
    activeTab:     'chat',
    messages:      [],
    sessionId:     null,
    userId:        null,
    accessToken:   null,
    isTyping:      false,
    unread:        0,
    supabase:      null,
    initialized:   false,
    historyLoaded: false,
    // Chat ready-state: widget pehle ban jaata hai, Supabase/session/
    // history baad mein load hota hai. Us beech bheja pehla message
    // saveMessage mein chup-chaap gir jaata tha (supabase/sessionId
    // null) aur history naye message ke NEECHE aa jaati thi. sendMessage
    // in promises ka intezaar karta hai (timeout ke saath).
    readyPromise:   null,
    resolveReady:   null,
    historyPromise: null,
    realtimeChannel: null,
    pendingController: null,
    lastFailedText: null,
    // FEATURE: login-required chat — user ka naam/photo (profile se) yahan
    // cache hote hain taaki har apne message ke saath dikhaya ja sake.
    userName:      null,
    userAvatar:    null,
  };


  /* ══════════════════════════════════════════
     CHAT DRAFT — likha hua message isi tab ke
     sessionStorage mein, account se bandha.
     Lamba sawaal type karke page reload ho jaaye,
     galti se Back dab jaaye ya support page se
     home hokar wapas aaye to poora likha message
     gayab ho jaata tha aur shuru se type karna
     padta tha (review/address draft jaisa hi).
     Bhej dene ya khaali karne par draft saaf;
     tab band hote hi draft khatm; dusre account
     ka draft kabhi nahi dikhta — mismatch par
     saaf ho jaata hai. Guest ka koi draft nahi
     banta (chat login-gate ke peeche hai).
  ══════════════════════════════════════════ */
  function saveChatDraft(text) {
    try {
      if (!state.userId) return;
      if (text) sessionStorage.setItem('rk_chat_draft', JSON.stringify({ uid: state.userId, text: String(text).slice(0, 800) }));
      else sessionStorage.removeItem('rk_chat_draft');
    } catch (e) { /* storage band — pehle jaisa bartav */ }
  }
  function clearChatDraft() {
    try { sessionStorage.removeItem('rk_chat_draft'); } catch (e) { /* storage optional */ }
  }
  function restoreChatDraft() {
    const input = document.getElementById('ananya-input');
    if (!input || !state.userId || input.value) return;
    let d = null;
    try { d = JSON.parse(sessionStorage.getItem('rk_chat_draft') || 'null'); } catch (e) { /* kharab data — khaali box */ }
    if (!d || d.uid !== state.userId || typeof d.text !== 'string' || !d.text) {
      if (d) clearChatDraft();
      return;
    }
    input.value = d.text.slice(0, 800);
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 100) + 'px';
  }

  /* ══════════════════════════════════════════
     THEME
  ══════════════════════════════════════════ */
  function applyTheme() {
    const isDark = window.matchMedia('(prefers-color-scheme:dark)').matches;
    const el = document.getElementById('ananya-widget');
    if (el) el.setAttribute('data-ananya-theme', isDark ? 'dark' : 'light');
  }
  // Purane Safari (<=13) par addEventListener nahi hota — top-level unguarded
  // call poora script kill kar deti thi (widget hi mount nahi hota tha).
  try {
    const mq = window.matchMedia('(prefers-color-scheme:dark)');
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', applyTheme);
    else if (typeof mq.addListener === 'function') mq.addListener(applyTheme);
  } catch (e) { /* theme change live-update optional hai */ }

  /* ══════════════════════════════════════════
     MOBILE KEYBOARD / VIEWPORT FIX
     dvh does not shrink when the on-screen keyboard opens, so on
     mobile the widget kept its full height while the visible area
     shrank — pushing the input box + send button behind the
     keyboard. We track the real visible height with the
     visualViewport API (falls back gracefully where unsupported)
     and write it to a CSS var the mobile media query consumes.
  ══════════════════════════════════════════ */
  function setupViewportFix() {
    const vv = window.visualViewport;
    if (!vv) return;

    const setHeight = () => {
      document.documentElement.style.setProperty('--ananya-vh', vv.height + 'px');
    };

    setHeight();
    vv.addEventListener('resize', setHeight);
    vv.addEventListener('scroll', setHeight);
  }

  /* ══════════════════════════════════════════
     SYNC SESSION DETECTION
     Supabase-js ka default storage key format:
     `sb-${projectRef}-auth-token` (projectRef = supabase URL ka pehla
     hostname part). src/lib/supabaseClient.js isi default key ke andar
     session save karta hai. Yahan hum localStorage se session ko
     SYNCHRONOUSLY padhte hain (bina async/CDN load ke) taaki logged-in
     user ko login-gate kabhi flash na ho — pehli paint se hi pata ho ki
     user logged in hai. Async initSupabase() baad mein hi ise refresh/
     validate karta hai.
  ══════════════════════════════════════════ */
  function getStoredSessionSync() {
    try {
      const host = CONFIG.supabaseUrl.replace(/^https?:\/\//, '').split('.')[0];
      const key = `sb-${host}-auth-token`;
      // BUG FIX (login-gate loop): React login (LoginPage/AuthModal) by-default
      // session ko sessionStorage me rakhta hai ("Yaad rakhein" unchecked =
      // rk_remember==='0' → supabaseClient.js pickStorage()). Pehle yahan sirf
      // localStorage padha jaata tha — isliye logged-in user ko bhi gate dikhta
      // tha aur chat kabhi khulti nahi thi. Ab dono storages check hoti hain.
      const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (!raw) return null;
      const data = JSON.parse(raw);
      // supabase-js v2 session object: { access_token, refresh_token, expires_at, user }
      if (data && data.access_token && data.user) return data;
      return null;
    } catch (e) {
      return null;
    }
  }

  /* ══════════════════════════════════════════
     SUPABASE
  ══════════════════════════════════════════ */
  async function initSupabase() {
    try {
      // BUG FIX: pehle ye widget hamesha ek NAYA, isolated Supabase client
      // banata tha (apne alag storageKey 'ananya-widget-auth' ke saath).
      // Ek naye client ko site ke real login session ke baare mein KABHI pata
      // nahi chal sakta — wo session toh window.sb (src/lib/supabaseClient.js)
      // ki storage mein hota hai. Isi wajah se state.userId hamesha null
      // rehta tha aur logged-in customer bhi admin panel mein "Guest User"
      // dikhta tha — sirf naye visitors ke liye nahi, HAR customer ke liye.
      //
      // Fix: site ka already-authenticated shared client (window.sb, jise
      // src/lib/supabaseClient.js banata/expose karta hai) reuse karo — isse
      // (a) real login session turant mil jaata hai, aur (b) "Multiple
      // GoTrueClient instances" warning bhi nahi aati kyunki ye same
      // instance hai, koi duplicate nahi.
      if (window.sb) {
        state.supabase = window.sb;
      } else {
        // Fallback: React app load nahi hua is page par (e.g. support.html,
        // offline.html) — apna khud ka client banao agar CDN library available
        // hai. IMPORTANT: custom storageKey use NAHI karte — site ke asli login
        // session (src/lib/supabaseClient.js default storage key ke andar) ko
        // detect karne ke liye wahi default storage chahiye. Pehle yahan
        // 'ananya-widget-auth' lagaya tha, isliye support.html par logged-in
        // user ko bhi hamesha guest/gate dikhta tha.
        const SB = window.supabase || window.supabaseJs;
        if (SB && typeof SB.createClient === 'function' && CONFIG.supabaseUrl !== 'YOUR_SUPABASE_URL') {
          // BUG FIX (login-gate loop): support.html par React app nahi hota, to
          // widget apna client banata tha — lekin bina storage option ke us client
          // ka default storage SIRF localStorage tha. Login "Yaad rakhein" off
          // (default) karne par session sessionStorage me jata hai → client ko
          // session milta hi nahi → getSession() null → gate wapas. Ab ek dual
          // storage adapter lagaya hai jo localStorage me na mile to
          // sessionStorage se session padh leta hai.
          const dualStorage = {
            getItem(k) {
              const v = localStorage.getItem(k);
              return v !== null ? v : sessionStorage.getItem(k);
            },
            setItem(k, v) { localStorage.setItem(k, v); },
            removeItem(k) { localStorage.removeItem(k); sessionStorage.removeItem(k); },
          };
          state.supabase = SB.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
            auth: { storage: dualStorage, persistSession: true, autoRefreshToken: true },
          });
        }
      }

      if (state.supabase) {
        let session = null;
        try {
          const res = await state.supabase.auth.getSession();
          session = res?.data?.session || null;
        } catch (e) { /* auth optional */ }
        // IMPORTANT: session nahi mila to userId/accessToken CLEAR karo.
        // getStoredSessionSync() ne localStorage se userId pehle se set kar
        // diya hoga — agar wo session expired/revoked hai aur async check
        // kuch nahi deta, to stale userId ke saath gate galat chhupa rehta.
        // Async check hi authoritative hai: login-gate sirf tabhi hatna
        // chahiye jab real session confirm ho.
        const prevUid = state.userId;
        if (session?.user) {
          state.userId = session.user.id;
          state.accessToken = session.access_token;
        } else {
          state.userId = null;
          state.accessToken = null;
        }
        // Stored session se wapas aaya draft sirf usi account ka hai —
        // authoritative check mein account badla ya session invalid
        // nikla to draft aur box dono saaf, purana message kisi aur
        // ko (ya guest ko) na dikhe.
        if (prevUid && prevUid !== state.userId) {
          clearChatDraft();
          const draftInput = document.getElementById('ananya-input');
          if (draftInput) { draftInput.value = ''; draftInput.style.height = 'auto'; }
        }
      }
    } catch (e) { /* supabase optional */ }
    // M34: shop settings live lao — admin phone/timings/delivery badle to
    // chatbot + support page khud update ho jayein (koi hardcoded fallback
    // nahi; fail ho to upar wale sahi static values hi rehte hain).
    loadShopSettings();
    loadLiveCoupons();
  }

  // Widget pehle ban chuka ho to rendered FAQ/Store-Info/WhatsApp banner
  // bhi CONFIG se refresh karo — loadShopSettings sirf CONFIG badalta tha,
  // isliye delivery/minimum-order/contact/timing ke live Admin values
  // chat jawab mein to aate the lekin FAQ tab aur Store Info cards mein
  // purani static values hi dikhti rehti thi (coupon ke liye ye refresh
  // pehle se tha, settings ke liye nahi).
  function refreshRenderedStoreInfo() {
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    document.querySelectorAll('.ananya-faq-item').forEach(item => {
      const f = CONFIG.faqs[Number(item.getAttribute('data-idx'))];
      const a = item.querySelector('.ananya-faq-a');
      if (f && a) a.innerHTML = esc(f.a).replace(/\n/g, '<br>');
    });
    document.querySelectorAll('.ananya-info-card').forEach(cEl => {
      const t = cEl.querySelector('strong');
      const card = t && CONFIG.infoCards.find((c) => c.title === t.textContent.trim());
      const p = cEl.querySelector('p');
      if (card && p) p.innerHTML = esc(card.body).replace(/\n/g, '<br>');
    });
    document.querySelectorAll('.ananya-whatsapp-banner').forEach(banner => {
      banner.href = 'https://wa.me/' + CONFIG.whatsappNumber + '?text=Namaste! RK Grocery Mart se help chahiye.';
      if (!banner.classList.contains('ananya-whatsapp-banner-inline')) {
        const span = banner.querySelector('.ananya-whatsapp-text span');
        if (span) span.textContent = fmtPhone(CONFIG.storeInfo.whatsapp || CONFIG.storeInfo.phone) + ' par connect karein';
      }
    });
  }

  // Shop settings (id=1) padhkar storeInfo + support-page contact update karo.
  async function loadShopSettings(attempt) {
    attempt = attempt || 0;
    try {
      if (!state.supabase) return;
      const { data, error } = await state.supabase.from('shop_settings')
        .select('contact,whatsapp,open_time,close_time,delivery_radius,delivery_charge,min_order')
        .eq('id', 1).maybeSingle();
      // Pehla fetch fail ho to seemit retry — warna assistant/support page
      // poora session purani static timing/contact/min-order par atka
      // rehta tha chahe internet turant wapas aa jaye. Row hi na ho to
      // retry nahi (woh asal khaali state hai).
      if (error) throw error;
      if (!data) return;
      const s = CONFIG.storeInfo;
      const fmtT = (t) => { if (!t) return ''; const p = String(t).split(':'); let h = +p[0]; const m = p[1] || '00'; const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m + ' ' + ap; };
      // Day-part (subah/dopahar/shaam/raat) — close_time raat 12 (00:00) ho to "raat" aaye, "dopahar" nahi.
      const dayPart = (t) => { const h = +String(t || '').split(':')[0]; return (h >= 20 || h < 5) ? 'raat' : h < 12 ? 'subah' : h < 17 ? 'dopahar' : 'shaam'; };
      const fmtPh = (c) => c ? '+91 ' + String(c).replace(/(\d{5})(\d{5})/, '$1 $2') : '';
      // Contact (call) aur WhatsApp Admin mein alag field hain — pehle
      // WhatsApp par bhi contact number hi chala jaata tha, isliye Admin
      // ka WhatsApp number badalne ka koi asar nahi padta tha. WhatsApp
      // khaali ho to contact hi WhatsApp mana jayega.
      const contact10 = phone10(data.contact);
      const wa10 = phone10(data.whatsapp) || contact10;
      if (contact10) {
        s.phone = fmtPh(contact10);
        const cl = document.getElementById('sp-call-link'); if (cl) cl.href = 'tel:+91' + contact10;
        const cln = document.getElementById('sp-call-num'); if (cln) cln.textContent = fmtPh(contact10);
      }
      if (wa10) {
        s.whatsapp = wa10;
        CONFIG.whatsappNumber = '91' + wa10;
        const wa = document.getElementById('sp-wa-link'); if (wa) wa.href = 'https://wa.me/91' + wa10 + '?text=Namaste!%20RK%20Grocery%20Mart%20se%20help%20chahiye.';
        const wan = document.getElementById('sp-wa-num'); if (wan) wan.textContent = fmtPh(wa10);
        const awn = document.getElementById('sp-area-wa-num'); if (awn) awn.textContent = fmtPh(wa10);
      }
      if (contact10 || wa10) {
        const cc = CONFIG.infoCards.find((c) => c.title === 'Contact');
        if (cc) cc.body = (contact10 && wa10 && contact10 !== wa10)
          ? fmtPh(contact10) + '\nWhatsApp: ' + fmtPh(wa10)
          : fmtPh(contact10 || wa10) + '\n(WhatsApp available)';
      }
      if (data.open_time && data.close_time) {
        s.timings = 'Roz: ' + dayPart(data.open_time) + ' ' + data.open_time.slice(0, 5) + ' – ' + dayPart(data.close_time) + ' ' + data.close_time.slice(0, 5) + ' (' + fmtT(data.open_time) + ' – ' + fmtT(data.close_time) + ')';
        const hl = document.getElementById('sp-hours-line');
        if (hl) hl.textContent = 'Kuch bhi poochhein — products, prices, orders, delivery ya offers. RK Mart Assistant se kabhi bhi pooch sakte hain — human support ' + dayPart(data.open_time) + ' ' + data.open_time.slice(0, 5) + ' se ' + dayPart(data.close_time) + ' ' + data.close_time.slice(0, 5) + ' (' + fmtT(data.open_time) + ' – ' + fmtT(data.close_time) + ').';
        const hShort = fmtT(data.open_time) + ' – ' + fmtT(data.close_time);
        const setT = (id, txt) => { const n = document.getElementById(id); if (n) n.textContent = txt; };
        setT('sp-hours-faq', 'Jawab nahi mila? Upar wale chat box mein RK Mart Assistant se seedha poochhein — RK Mart Assistant se kabhi bhi pooch sakte hain; human support ' + dayPart(data.open_time) + ' ' + data.open_time.slice(0, 5) + ' se ' + dayPart(data.close_time) + ' ' + data.close_time.slice(0, 5) + ' (' + hShort + ').');
        setT('sp-hours-chat', 'RK Mart Assistant chat: kabhi bhi (turant jawab).');
        setT('sp-hours-daily', 'Roz ' + hShort);
        setT('sp-hours-chat2', 'Chat — kabhi bhi');
        setT('sp-hours-phone', 'Phone aur WhatsApp support: roz ' + hShort + '.');
        const fq = CONFIG.faqs.find((f) => /timing/i.test(f.q));
        if (fq) fq.a = '🕐 Hamare store ke timings:\n' + s.timings + '\n\nOnline order kabhi bhi place kar sakte hain — delivery ' + s.timings.replace(/^Roz: /, '') + ' ke beech hoti hai! 😊';
        const tc = CONFIG.infoCards.find((c) => c.title === 'Store Timings');
        if (tc) tc.body = 'Roz: ' + fmtT(data.open_time) + ' – ' + fmtT(data.close_time);
      }
      const dRadius = Number(data.delivery_radius);
      if (dRadius > 0) {
        // Wahi tier rule jo checkout/App lagata hai: 0–5 km FREE, uske baad
        // radius tak Admin ka delivery_charge. Charge settings mein na ho
        // to koi ₹ number mat bolo (hardcoded ₹30 fallback nahi).
        const dCharge = data.delivery_charge != null ? Number(data.delivery_charge) : NaN;
        if (dRadius <= 5) s.freeDeliv = '0–' + dRadius + ' km FREE delivery';
        else if (!Number.isNaN(dCharge)) s.freeDeliv = '0–5 km FREE delivery, 5–' + dRadius + ' km ' + (dCharge > 0 ? '₹' + dCharge : 'FREE');
        s.delivery = dRadius + ' km ke andar same-day delivery hoti hai (' + s.freeDeliv + ')';
        const fq = CONFIG.faqs.find((f) => /delivery kitni door/i.test(f.q));
        if (fq) fq.a = '🚚 Hum ' + dRadius + ' km ke andar same-day delivery karte hain.\n\n✅ ' + s.freeDeliv + '\n⏱️ Delivery time: 20–55 minute\n📦 Order track kar sakte hain account mein.';
        const dc = CONFIG.infoCards.find((c) => c.title === 'Delivery');
        if (dc) dc.body = 'Same-day within ' + dRadius + ' km\n' + s.freeDeliv;
      }
      // Minimum order + delivery charge Admin settings se — support page FAQ
      // aur assistant ka jawab dono live values dikhayein. Settings load na
      // hon to minimum ka koi hardcoded number nahi bolte (checkout par
      // asal value dikhti hai).
      const minOrder = Number(data.min_order);
      if (minOrder > 0) {
        s.minOrder = '₹' + minOrder + ' minimum order delivery ke liye';
        const mf = CONFIG.faqs.find((f) => /minimum order/i.test(f.q));
        if (mf) mf.a = '📦 Delivery ke liye minimum order ₹' + minOrder + ' hai.\n\nIn-store shopping ke liye koi minimum nahi.\n\n💡 Tip: ' + s.freeDeliv + '!';
      }
      const spFaq = document.getElementById('sp-delivery-faq');
      if (spFaq && (minOrder > 0 || data.delivery_charge != null)) {
        const radius = Number(data.delivery_radius);
        const charge = Number(data.delivery_charge);
        let chargeText = '';
        if (data.delivery_charge != null && !Number.isNaN(charge)) {
          if (radius > 5) chargeText = 'Delivery charge doori par hai — dukaan se 0–5 km tak bilkul FREE, 5–' + radius + ' km par ' + (charge > 0 ? '₹' + charge : 'bilkul FREE') + '. ';
          else if (radius > 0) chargeText = 'Delivery charge doori par hai — dukaan se 0–' + radius + ' km tak bilkul FREE. ';
          else chargeText = 'Delivery charge ' + (charge > 0 ? '₹' + charge : 'bilkul FREE') + ' hai. ';
        }
        const minText = minOrder > 0 ? 'Minimum order ₹' + minOrder + ' hai, usse kam ka order nahi hota, aur koi handling fee nahi hai. ' : '';
        if (chargeText || minText) {
          spFaq.textContent = chargeText + minText + 'Payment se pehle final amount hamesha dikh jaata hai — koi chhupa charge kabhi nahi hota.';
        }
      }
      refreshRenderedStoreInfo();
    } catch (e) {
      /* settings optional — static values rehte hain, lekin seemit retry */
      if (attempt < 3) setTimeout(() => loadShopSettings(attempt + 1), [2000, 5000, 15000][attempt]);
    }
  }

  // Live coupons (Admin se set hote hain) — RK Mart Assistant sirf wahi offers bataye
  // jo database mein active hain. Koi coupon na ho to "koi offer nahi"
  // dikhao; code mein kabhi coupon hardcode mat karo. Widget banne se pehle
  // chale to CONFIG update hota hai; baad mein chale to rendered FAQ/card
  // bhi update hote hain.
  async function loadLiveCoupons(attempt) {
    attempt = attempt || 0;
    try {
      const sb = state.supabase || _getClient();
      if (!sb) return;
      // Aaj ki taareekh IST mein: toISOString() UTC deta hai, isliye raat
      // 12 baje ke baad bhi subah 5:30 tak kal expire hua coupon assistant
      // live offer bolta rehta tha, jabki checkout use reject kar deta tha.
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const { data, error } = await sb.from('coupons')
        .select('code,discount_type,discount_value,min_order,expiry_date,description,usage_limit,used_count,customer_ids,product_ids,category_ids')
        .eq('is_active', true).order('created_at', { ascending: false }).limit(20);
      // Error check zaroori: pehle network fail par data null hokar
      // jhootha "koi active offer nahi" dikh jaata tha — aur dusri call
      // (initSupabase) fail ho to pehle se load live coupon bhi mit
      // jaata tha. Ab fail par maujooda offer rehta hai + seemit retry.
      if (error) throw error;
      // Sirf wahi offer dikhao jo checkout par asal mein chalega: expiry ke
      // alawa usage-limit khatm wala aur customer/product/category targeted
      // coupon bhi hatao — woh code sabko dikhane par checkout reject kar
      // deta tha. Limit 20 isliye taaki upar ke expired/targeted coupon ke
      // peeche wala valid coupon filter ke baad bhi mil jaye.
      const live = (data || []).filter(c => c.code
        && (!c.expiry_date || c.expiry_date >= today)
        && !(c.usage_limit != null && (c.used_count || 0) >= c.usage_limit)
        && !(c.customer_ids || []).length
        && !(c.product_ids || []).length
        && !(c.category_ids || []).length).slice(0, 5);
      const s = CONFIG.storeInfo;
      let offerText, cardBody;
      if (!live.length) {
        offerText = 'Abhi koi active offer nahi hai — naye offers ke liye bane rahiye!';
        cardBody = 'Abhi koi active offer nahi hai';
      } else {
        const fmt = (c) => {
          const disc = c.discount_type === 'flat' ? `Flat ₹${c.discount_value} OFF` : `${c.discount_value}% OFF`;
          const min = c.min_order ? ` (min order ₹${c.min_order})` : '';
          return `🆕 ${c.code} — ${disc}${min}`;
        };
        offerText = live.map(fmt).join('\n');
        cardBody = live.map(c => `${c.code} — ${c.discount_type === 'flat' ? 'Flat ₹' + c.discount_value + ' OFF' : c.discount_value + '% OFF'}`).join('\n');
      }
      s.firstOffer = offerText;
      const fq = CONFIG.faqs.find((f) => /discount|offer/i.test(f.q));
      if (fq) fq.a = '🎉 Current Offers:\n\n' + offerText + '\n📱 App install karo — weekly special offers' + (live.length ? '\n\nOffer use karne ke liye checkout pe apply karein!' : '');
      const card = CONFIG.infoCards.find((c) => c.title === 'Current Offer');
      if (card) card.body = cardBody;
      // Widget already bana hua ho to rendered FAQ/card bhi update karo.
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      document.querySelectorAll('.ananya-faq-item').forEach(item => {
        const q = item.querySelector('.ananya-faq-q');
        if (q && /discount|offer/i.test(q.textContent || '')) {
          const a = item.querySelector('.ananya-faq-a');
          if (a && fq) a.innerHTML = esc(fq.a).replace(/\n/g, '<br>');
        }
      });
      document.querySelectorAll('.ananya-info-card').forEach(cEl => {
        const t = cEl.querySelector('strong');
        if (t && t.textContent.trim() === 'Current Offer') {
          const p = cEl.querySelector('p');
          if (p) p.innerHTML = esc(cardBody).replace(/\n/g, '<br>');
        }
      });
    } catch (e) {
      /* coupons optional — maujooda offer rehta hai, seemit retry */
      if (attempt < 3) setTimeout(() => loadLiveCoupons(attempt + 1), [2000, 5000, 15000][attempt]);
    }
  }

  async function getOrCreateSession() {
    // Storage band/blocked ho (private mode, cookies off) to getItem/setItem
    // throw karta hai — pehle woh exception init() tak jaata tha aur uske
    // baad wale subscribeToAdminReplies/history/auto-open kabhi chalte hi
    // nahi the. Ab storage fail par session id sirf memory mein rehta hai,
    // chat is page par normal chalti hai.
    try { state.sessionId = localStorage.getItem('ananya-session-id'); } catch (e) { state.sessionId = null; }
    if (!state.sessionId) {
      state.sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem('ananya-session-id', state.sessionId); } catch (e) { /* memory-only session */ }
    }
    if (state.supabase) {
      try {
        // BUG FIX (Medium #11): pehle display_name kabhi set nahi hota tha jab
        // session banta tha, isliye logged-in customer bhi admin ke Support/Ai
        // page par hamesha "Guest User" dikhta tha. Ab agar user logged in hai,
        // unka naam (profiles.name, ya auth metadata full_name, ya email) bhejte hain.
        let displayName = null;
        let avatarUrl = null;
        if (state.userId) {
          try {
            const { data: profile } = await state.supabase.from('profiles').select('name,avatar_url').eq('id', state.userId).maybeSingle();
            displayName = profile?.name || null;
            avatarUrl = profile?.avatar_url || null;
          } catch (e) { /* profiles table optional */ }
          if (!displayName) {
            try {
              const { data: userRes } = await state.supabase.auth.getUser();
              displayName = userRes?.user?.user_metadata?.full_name || userRes?.user?.email || null;
            } catch (e) { /* auth optional */ }
          }
        }
        // Cache locally so appendMessage() can show the user's own DP next
        // to every message they send in this widget session.
        state.userName = displayName || null;
        state.userAvatar = avatarUrl || null;
        await state.supabase.from('ananya_chat_sessions').upsert({
          id: state.sessionId,
          user_id: state.userId || null,
          display_name: displayName || 'Guest User',
          page_url: window.location.pathname,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'id' });
      } catch (e) { /* optional */ }
    }
  }

  async function saveMessage(role, text) {
    if (!state.supabase || !state.sessionId) return;
    try {
      await state.supabase.from('ananya_chat_messages').insert({
        session_id: state.sessionId,
        role,
        content: text,
        created_at: new Date().toISOString(),
      });
    } catch (e) { /* optional */ }
    try {
      const sessionPatch = {
        last_message: text.slice(0, 100),
        updated_at: new Date().toISOString(),
      };
      // BUG FIX: `unread` column session banate waqt sirf 0 par set hota tha
      // aur kabhi increment nahi hota tha, isliye admin panel ka "Unread"
      // filter/badge kabhi kaam hi nahi karta tha. Ab customer ('user' role)
      // ka message aane par unread ko +1 karte hain (admin ke reply / open
      // karne par Support.jsx already ise 0 par reset kar deta hai).
      if (role === 'user') {
        try {
          const { data: current } = await state.supabase
            .from('ananya_chat_sessions')
            .select('unread')
            .eq('id', state.sessionId)
            .maybeSingle();
          sessionPatch.unread = (current?.unread || 0) + 1;
        } catch (e) { /* best-effort */ }
      }
      await state.supabase.from('ananya_chat_sessions').update(sessionPatch).eq('id', state.sessionId);
    } catch (e) { /* optional */ }
  }

  async function loadHistory() {
    if (!state.supabase || !state.sessionId) return [];
    try {
      // Sabse naye 50 lo, phir kram ulta karke purane-se-naya karo:
      // pehle ascending+limit(50) sabse PURANE 50 deta tha — 50 se
      // zyada message wali chat dobara kholne par haal ki baat-cheet
      // aur admin ke naye jawab gayab dikhte the, chat reset jaisi
      // lagti thi. 50 ya kam par dikhna bilkul waisa hi.
      const { data } = await state.supabase
        .from('ananya_chat_messages')
        .select('*')
        .eq('session_id', state.sessionId)
        .order('created_at', { ascending: false })
        .limit(50);
      return (data || []).slice().reverse();
    } catch (e) {
      return [];
    }
  }

  /* ══════════════════════════════════════════
     REALTIME — pick up admin replies live
     This is what makes an admin's reply (typed
     in the admin panel) show up here without a
     page refresh.
  ══════════════════════════════════════════ */
  function subscribeToAdminReplies() {
    if (!state.supabase || !state.sessionId) return;
    if (state.realtimeChannel) {
      try { state.supabase.removeChannel(state.realtimeChannel); } catch (e) {}
      state.realtimeChannel = null;
    }
    state.realtimeChannel = state.supabase
      .channel('ananya-widget-' + state.sessionId)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'ananya_chat_messages',
        filter: `session_id=eq.${state.sessionId}`,
      }, payload => {
        const m = payload.new;
        // Only render messages that came from outside this tab (the admin).
        // Our own user/bot messages are already appended locally the
        // moment they're sent, so re-rendering them here would duplicate.
        if (m.role === 'admin') {
          appendMessage('bot', m.content, { senderLabel: '🛡️ Support Agent', createdAt: m.created_at, live: true });
        }
      })
      .subscribe();
  }

  /* ══════════════════════════════════════════
     SMART FREE AI
  ══════════════════════════════════════════ */
  // Har single-word key poore shabd ke roop mein match karo (aam suffix
  // s/es/ing/ed/er/ation aadi ke saath, taaki timings/offers/tracking/
  // cancelled/installation pehle jaise hi chalein) — substring match se
  // product naam ke andar chhupa key policy reply chala deta tha:
  // "cashew" mein 'cash' aur "cardamom" mein 'card' (payment reply),
  // "carton" mein 'cart' (cart reply), "cashback" mein 'cash' (offers
  // ki jagah payment reply), "wholesale" mein 'sale' (offers reply),
  // "chahiye"/"nahi" mein 'hi' (greeting). Phrase keys ("kab khula",
  // "google pay") pehle jaise substring se match karte hain.
  function keyMatches(msg, k) {
    if (k.includes(' ')) return msg.includes(k);
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const suffix = '(?:s|es|ies|d|ed|ing|er|ers|est|ly|tion|ation|lation|led|ling|ping|ped|a|i|e)?';
    if (new RegExp('\\b' + esc + suffix + '\\b').test(msg)) return true;
    // 'close'->closing, 'remove'->removing, 'price'->pricing jaise
    // aakhiri 'e' girne wale roop bhi pehle jaise hi chalein.
    if (k.endsWith('e')) {
      return new RegExp('\\b' + esc.slice(0, -1) + '(?:ing|ation)\\b').test(msg);
    }
    return false;
  }

  // Pricing intent sirf GENERIC sawaal par chale ("price kya hai"). Product
  // ka naam ho ("aalu ka price") to sawaal backend ko jaaye, wahi exact
  // price batata hai. Price-words + filler hatane ke baad koi matlab ka
  // shabd bache to product-specific samjho.
  const PRICE_WORDS = ['price', 'rate', 'cost', 'kitne ka', 'kitna', 'mahenga', 'sasta', 'cheap'];
  const FILLER_WORDS = new Set(['kya', 'hai', 'ka', 'ki', 'ke', 'mein', 'me', 'ko', 'kaun', 'batao', 'bataiye', 'bata', 'mujhe', 'chahiye', 'hain', 'ho', 'tum', 'aap', 'kaisa', 'se', 'aur', 'ya', 'please', 'the', 'is']);
  function hasExtraWord(msg) {
    let m = msg;
    for (const w of PRICE_WORDS) m = m.split(w).join(' ');
    return m.replace(/[^a-z\s]/g, ' ').split(/\s+/)
      .filter(w => w.length >= 3 && !FILLER_WORDS.has(w)).length > 0;
  }

  function getSmartReply(userMsg) {
    const msg = userMsg.toLowerCase().trim();
    // Social intents (greeting/thanks/goodbye) sirf CHHOTE message par.
    // Lambi shopping list ("i need fortune oil and tata salt 1 kg...")
    // mein ye galti se chal jate the — aisi list backend (API) ko jaaye.
    const wordCount = msg.split(/\s+/).filter(Boolean).length;
    const shoppingSignal = /\d|\b(need|chahiye|kg|gram|litre|liter|packet|price|rate|bhej|dedo|milega|milegi|milti|milta)\b/.test(msg);
    for (const intent of CONFIG.intents) {
      if (intent.keys.some(k => keyMatches(msg, k))) {
        if (intent.genericOnly && hasExtraWord(msg)) continue; // product-specific — backend ko jaane do
        if (intent.skipWhen && intent.skipWhen(msg)) continue; // e.g. order status — backend ko jaane do
        if (intent.shortOnly && (wordCount > 6 || shoppingSignal)) continue; // shopping list — backend ko jaane do
        return intent.reply(CONFIG);
      }
    }
    return null; // no confident local match — caller should ask the AI backend
  }

  function getOfflineFallbackReply(userMsg) {
    const msg = userMsg.toLowerCase().trim();
    if (/ky[ao]|kaise|kab|kahan|kitna|kaun/.test(msg)) {
      return `Hmm, mujhe exactly samajh nahi aaya 🤔\n\nKya aap in topics mein se kuch pooch rahe hain?\n\n🕐 Timings  🚚 Delivery  💳 Payment\n↩️ Returns  📞 Contact  🎁 Offers\n\nYa seedha WhatsApp karein — hum help karenge! 😊`;
    }
    return `Mujhe is sawaal ka exact jawab abhi nahi pata 😊\n\nMain in topics mein help kar sakti hoon:\n🕐 Store Timings\n🚚 Delivery Info\n💳 Payment Methods\n↩️ Return Policy\n🎁 Offers & Discounts\n📞 Contact Us\n\nYa seedha hamare WhatsApp par poochein:\n📲 ${fmtPhone(CONFIG.storeInfo.whatsapp || CONFIG.storeInfo.phone)}`;
  }

  /* ══════════════════════════════════════════
     BACKEND AI — /api/chat (Groq free models + Supabase)
     Only called when no local intent matches,
     so store-policy FAQs stay instant & free —
     this keeps Groq usage to the queries that
     actually need it (products, open-ended Qs).
  ══════════════════════════════════════════ */
  async function fetchBackendReply(text) {
    if (state.pendingController) {
      try { state.pendingController.abort(); } catch (e) {}
    }
    const controller = new AbortController();
    state.pendingController = controller;
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const history = state.messages.slice(-12).map(m => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text,
      }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          sessionId: state.sessionId,
          accessToken: state.accessToken,
          history,
        }),
        signal: controller.signal,
      });

      const data = await res.json().catch(() => null);

      if (!res.ok && !data?.reply) {
        throw new Error('Backend error: ' + res.status);
      }

      return { ok: true, reply: data.reply || getOfflineFallbackReply(text) };
    } catch (err) {
      const isAbort = err && err.name === 'AbortError';
      return {
        ok: false,
        reply: isAbort
          ? 'Jawab dene mein thoda zyada time lag raha hai ⏳\n\nKripya dobara try karein.'
          : 'Sorry, abhi connect nahi ho pa raha 🙏\n\nKripya thodi der mein dobara try karein, ya WhatsApp par poochein.',
      };
    } finally {
      clearTimeout(timeoutId);
      if (state.pendingController === controller) state.pendingController = null;
    }
  }

  /* ══════════════════════════════════════════
     RENDER HELPERS
  ══════════════════════════════════════════ */
  function timeStr(value) {
    // History restore par asal created_at do — bina value ke abhi ka
    // samay (live message). Pehle restore hue saare purane message
    // par page khulne ka time chipak jaata tha, admin ka kal wala
    // jawab bhi abhi aaya hua lagta tha. Aaj se purana ho to date
    // bhi dikhao, warna kal 9pm aur aaj 9pm ek jaise lagenge.
    // Galat date par khaali rakho, jhootha 'abhi' mat dikhao.
    const d = value ? new Date(value) : new Date();
    if (isNaN(d.getTime())) return '';
    const time = d.toLocaleTimeString('en-IN', {
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear()
      && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return time;
    const date = d.toLocaleDateString('en-IN', {
      day: 'numeric', month: 'short',
      ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
    });
    return `${date}, ${time}`;
  }

  // FEATURE: har user message ke saath uska DP dikhana — logged-in
  // customer ka profile photo (ya naam ka pehla letter, fallback ke roop
  // mein) modern chat apps (Intercom/Crisp) jaisa hi feel deta hai.
  function userInitial() {
    const src = state.userName || '';
    const ch = src.trim().charAt(0);
    return ch ? ch.toUpperCase() : '🙂';
  }

  function buildUserAvatarEl() {
    const av = document.createElement('div');
    av.className = 'ananya-msg-avatar user-avatar';
    // Avatar sirf sajawat hai (bot avatar/typing avatar par ye pehle
    // se hai): messages role=log live region mein hain, isliye bina
    // aria-hidden ke har apne message ke saath screen reader photo
    // ka alt naam, ya naam ka pehla akshar, ya '🙂' bhi bolta tha.
    av.setAttribute('aria-hidden', 'true');
    if (state.userAvatar) {
      const img = document.createElement('img');
      img.src = state.userAvatar;
      img.alt = '';
      av.appendChild(img);
    } else {
      av.textContent = userInitial();
    }
    return av;
  }

  function appendMessage(role, text, opts) {
    opts = opts || {};
    const container = document.getElementById('ananya-msgs');
    if (!container) return;

    const msgDiv = document.createElement('div');
    msgDiv.className = `ananya-msg ${role}`;

    if (role === 'bot') {
      const nameEl = document.createElement('div');
      nameEl.className = 'ananya-sender-name';
      // Sender naam ke aage ka emoji sirf sajawat hai — screen reader
      // 'cherry blossom RK Mart Assistant' na padhe, isliye emoji
      // aria-hidden span mein aur naam alag text mein rakho.
      const senderLabel = opts.senderLabel || '🌸 RK Mart Assistant';
      const senderMatch = senderLabel.match(/^(\p{Extended_Pictographic}\uFE0F?)\s+(.*)$/u);
      if (senderMatch) {
        const iconEl = document.createElement('span');
        iconEl.setAttribute('aria-hidden', 'true');
        iconEl.textContent = senderMatch[1];
        nameEl.appendChild(iconEl);
        nameEl.appendChild(document.createTextNode(' ' + senderMatch[2]));
      } else {
        nameEl.textContent = senderLabel;
      }
      msgDiv.appendChild(nameEl);
    }

    const content = document.createElement('div');
    content.className = 'ananya-msg-content';

    const bubble = document.createElement('div');
    bubble.className = 'ananya-bubble';
    bubble.style.whiteSpace = 'pre-wrap';
    bubble.textContent = text;
    content.appendChild(bubble);

    const meta = document.createElement('div');
    meta.className = 'ananya-msg-meta';

    const timeEl = document.createElement('span');
    timeEl.className = 'ananya-msg-time';
    timeEl.textContent = timeStr(opts.createdAt);
    meta.appendChild(timeEl);

    if (role === 'user') {
      const ticks = document.createElement('span');
      ticks.className = 'ananya-ticks';
      ticks.setAttribute('aria-hidden', 'true');
      ticks.textContent = '✓';
      meta.appendChild(ticks);
      const ticksSr = document.createElement('span');
      ticksSr.className = 'an-sr-only';
      ticksSr.textContent = 'Bheja gaya';
      meta.appendChild(ticksSr);
      setTimeout(() => {
        ticks.textContent = '✓✓';
        ticks.classList.add('seen');
        ticksSr.textContent = 'Dekha gaya';
      }, 1200);
    }

    content.appendChild(meta);

    if (role === 'user') {
      // Row layout: bubble+meta on the left, the user's own DP on the right.
      const row = document.createElement('div');
      row.className = 'ananya-msg-user-row';
      row.appendChild(content);
      row.appendChild(buildUserAvatarEl());
      msgDiv.appendChild(row);
    } else {
      msgDiv.appendChild(content);
    }

    container.appendChild(msgDiv);
    container.scrollTop = container.scrollHeight;

    state.messages.push({ role, text, time: Date.now() });

    // Unread sirf LIVE naye jawab par (admin realtime / bot reply) aur
    // sirf tab jab woh dikh nahi raha ho. Widget inline hai — isOpen
    // hamesha true rehta hai, isliye FAQ/Store Info tab par hote hue
    // aaya admin reply pehle chup-chaap chat panel mein gir jaata tha,
    // customer ko pata hi nahi chalta tha. History/welcome live nahi
    // hain, woh unread nahi badhate.
    if (role === 'bot' && opts.live && (!state.isOpen || state.activeTab !== 'chat')) {
      state.unread++;
      updateBadge();
    }
  }

  function showTyping() {
    removeTyping();
    const container = document.getElementById('ananya-msgs');
    if (!container) return;
    const el = document.createElement('div');
    el.id = 'ananya-typing-indicator';
    el.className = 'ananya-typing';
    el.innerHTML = `
      <span class="an-sr-only">RK Mart Assistant jawab likh raha hai…</span>
      <div class="ananya-msg-avatar" aria-hidden="true">🌸</div>
      <div class="ananya-typing-bubble" aria-hidden="true">
        <div class="ananya-typing-dot"></div>
        <div class="ananya-typing-dot"></div>
        <div class="ananya-typing-dot"></div>
      </div>`;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
  }

  function removeTyping() {
    document.getElementById('ananya-typing-indicator')?.remove();
  }

  function updateBadge() {
    const label = state.unread > 9 ? '9+' : String(state.unread);
    const badge = document.getElementById('ananya-badge');
    if (badge) {
      if (state.unread > 0) {
        badge.textContent = label;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
    // Chat tab wala badge: FAQ/Info tab par hote hue aaye naye jawab
    // ka sanket yahi deta hai (floating trigger ab hai hi nahi).
    const tabBadge = document.getElementById('ananya-tab-badge');
    if (tabBadge) {
      tabBadge.textContent = label;
      tabBadge.classList.toggle('hidden', state.unread === 0);
    }
    const chatTab = document.getElementById('ananya-tab-chat');
    if (chatTab) {
      if (state.unread > 0) chatTab.setAttribute('aria-label', `Chat, ${state.unread} naye message`);
      else chatTab.removeAttribute('aria-label');
    }
  }

  /* ══════════════════════════════════════════
     SEND MESSAGE
  ══════════════════════════════════════════ */
  async function sendMessage(text) {
    text = (text || '').trim();
    if (!text || state.isTyping) return;
    // FEATURE: guests bina login ke chat nahi kar sakte — UI already gate
    // dikhata hai, ye sirf extra safety hai (direct AnanyaAI.send() calls ke liye).
    if (!state.userId) { applyAuthGate(); return; }
    const rawText = text;
    if (text.length > 800) text = text.slice(0, 800);

    // Input sirf tabhi saaf karo jab bheja gaya text wahi ho jo input mein
    // tha. Retry button (ya AnanyaAI.send) purana failed message dobara
    // bhejta hai — pehle woh input mein likha naya draft bhi mita deta tha.
    const input = document.getElementById('ananya-input');
    if (input && input.value.trim() === rawText) { input.value = ''; input.style.height = 'auto'; clearChatDraft(); }

    document.querySelector('.ananya-retry-row')?.remove();

    // Ready-state ka intezaar: session/history load hone se pehle bheja
    // message DB mein save nahi hota tha aur history uske neeche aa
    // jaati thi. Typing dikhakar ruko (zyada se zyada 10s — uske baad
    // purana raasta, chat atki nahi rahegi), phir bubble + save.
    if (state.readyPromise || state.historyPromise) {
      state.isTyping = true;
      showTyping();
      try {
        await Promise.race([
          Promise.all([state.readyPromise, state.historyPromise].filter(Boolean)),
          new Promise(r => setTimeout(r, 10000)),
        ]);
      } catch (e) { /* ready fail par bhi message bhejna hai */ }
      removeTyping();
      state.isTyping = false;
      // Intezaar ke dauraan session invalid nikla ho to gate dikhao,
      // message bina login ke aage mat bhejo.
      if (!state.userId) { applyAuthGate(); return; }
    }

    appendMessage('user', text);
    saveMessage('user', text);

    state.isTyping = true;
    showTyping();

    let reply;
    let failed = false;

    const localReply = getSmartReply(text);
    if (localReply) {
      await new Promise(r => setTimeout(r, 500 + Math.random() * 400));
      reply = localReply;
    } else {
      const result = await fetchBackendReply(text);
      reply = result.reply;
      failed = !result.ok;
    }

    removeTyping();
    state.isTyping = false;

    appendMessage('bot', reply, { live: true });
    saveMessage('assistant', reply);

    if (failed) {
      state.lastFailedText = text;
      showRetryRow();
    }

    if (state.messages.filter(m => m.role === 'user').length >= 3
        && !document.querySelector('.ananya-whatsapp-banner-inline')) {
      showWhatsappBanner();
    }
  }

  function showRetryRow() {
    const container = document.getElementById('ananya-msgs');
    if (!container) return;
    const row = document.createElement('div');
    row.className = 'ananya-retry-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ananya-retry-btn';
    btn.innerHTML = '<span aria-hidden="true">🔄</span> Retry';
    btn.addEventListener('click', () => {
      row.remove();
      if (state.lastFailedText) sendMessage(state.lastFailedText);
    });
    row.appendChild(btn);
    container.appendChild(row);
    container.scrollTop = container.scrollHeight;
  }

  function showWhatsappBanner() {
    const container = document.getElementById('ananya-msgs');
    if (!container) return;
    const banner = document.createElement('a');
    banner.className = 'ananya-whatsapp-banner ananya-whatsapp-banner-inline';
    banner.href = `https://wa.me/${CONFIG.whatsappNumber}?text=Namaste! RK Grocery Mart se help chahiye.`;
    banner.target = '_blank';
    banner.rel = 'noopener noreferrer';
    banner.innerHTML = `
      <span class="ananya-whatsapp-icon" aria-hidden="true">💬</span>
      <div class="ananya-whatsapp-text">
        <strong>Human se baat karein?</strong>
        <span>WhatsApp par seedha connect karein <span class="an-sr-only">(nayi tab mein khulega)</span></span>
      </div>
      <span class="ananya-whatsapp-arrow" aria-hidden="true">→</span>`;
    container.appendChild(banner);
    container.scrollTop = container.scrollHeight;
  }

  /* ══════════════════════════════════════════
     BUILD HTML WIDGET
  ══════════════════════════════════════════ */
  function buildWidget() {
    // V4.1 — Support-page-only widget: the floating round button is gone from
    // every page (modern shopping sites access support from a support page).
    // The chat now lives EMBEDDED on support.html inside #ananya-inline. If
    // that container is missing on any page, we simply don't mount anything.
    const inlineHost = document.getElementById('ananya-inline');
    if (!inlineHost) return;

    // Pehla render bhi escape karo: syncShopInfo() widget banne se pehle
    // live coupon code CONFIG.faqs/infoCards mein daal deta hai, aur woh
    // Admin/DB se aata hai — bina escape ke coupon code mein likha HTML
    // support page par asal markup ban jaata tha (baad wala refresh raasta
    // pehle se esc() karta hai, sirf ye pehla render reh gaya tha).
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const faqHTML = CONFIG.faqs.map((f, i) => `
      <div class="ananya-faq-item" data-idx="${i}">
        <button type="button" class="ananya-faq-q" id="ananya-faq-q-${i}" aria-expanded="false" aria-controls="ananya-faq-a-${i}">${esc(f.q)}<span class="faq-icon" aria-hidden="true">+</span></button>
        <div class="ananya-faq-a" id="ananya-faq-a-${i}" role="region" aria-labelledby="ananya-faq-q-${i}">${esc(f.a).replace(/\n/g, '<br>')}</div>
      </div>`).join('');

    const infoHTML = CONFIG.infoCards.map(c => `
      <div class="ananya-info-card">
        <div class="ananya-info-card-icon" aria-hidden="true">${esc(c.icon)}</div>
        <div class="ananya-info-card-body">
          <strong>${esc(c.title)}</strong>
          <p>${esc(c.body).replace(/\n/g, '<br>')}</p>
        </div>
      </div>`).join('');

    const widget = document.createElement('div');
    widget.id = 'ananya-widget';
    widget.setAttribute('role', 'dialog');
    widget.setAttribute('aria-label', 'RK Mart Assistant Chat');
    widget.innerHTML = `
      <div class="ananya-header">
        <div class="ananya-header-avatar" aria-hidden="true">🌸</div>
        <div class="ananya-header-info">
          <div class="ananya-header-name">RK Mart Assistant</div>
          <div class="ananya-header-status">Online · Shopping Assistant</div>
        </div>
        <div class="ananya-header-actions">
          <button class="ananya-header-btn" id="ananya-close-btn" title="Close" aria-label="Close"><span aria-hidden="true">✕</span></button>
        </div>
      </div>

      <div class="ananya-tabs" role="tablist">
        <button type="button" class="ananya-tab active" data-tab="chat" role="tab" id="ananya-tab-chat" aria-selected="true" aria-controls="ananya-panel-chat">
          <span class="tab-icon" aria-hidden="true">💬</span>Chat<span class="ananya-tab-badge hidden" id="ananya-tab-badge" aria-hidden="true"></span>
        </button>
        <button type="button" class="ananya-tab" data-tab="faq" role="tab" id="ananya-tab-faq" aria-selected="false" aria-controls="ananya-panel-faq" tabindex="-1">
          <span class="tab-icon" aria-hidden="true">❓</span>FAQ
        </button>
        <button type="button" class="ananya-tab" data-tab="info" role="tab" id="ananya-tab-info" aria-selected="false" aria-controls="ananya-panel-info" tabindex="-1">
          <span class="tab-icon" aria-hidden="true">ℹ️</span>Store Info
        </button>
      </div>

      <div class="ananya-panel active" data-panel="chat" role="tabpanel" id="ananya-panel-chat" aria-labelledby="ananya-tab-chat">
        <div class="ananya-messages" id="ananya-msgs" role="log" aria-live="polite" aria-atomic="false" aria-label="Chat messages"></div>
        <div class="ananya-login-gate" id="ananya-login-gate">
          <div class="ananya-login-gate-icon" aria-hidden="true">🔒</div>
          <div class="ananya-login-gate-title">Chat karne ke liye login karein</div>
          <div class="ananya-login-gate-sub">Apne naam aur photo ke saath baat karein — bina login chat available nahi hai.</div>
          <button type="button" class="ananya-login-gate-btn" id="ananya-login-gate-btn"><span aria-hidden="true">👤</span> Login / Signup</button>
        </div>
        <div class="ananya-input-area">
          <div class="ananya-input-row">
            <!-- enterkeyhint=send: Enter dabane par message jaata hai (neeche
                 keydown handler), lekin mobile keyboard par aam Enter wala
                 nishan dikhta tha — customer ko pata hi nahi chalta tha ki
                 wahi button bhejega bhi, woh alag se send button dhoondhta
                 tha. Search/newsletter/coupon input par ye hint pehle se
                 hai, sirf assistant ka message box bacha tha. -->
            <textarea
              id="ananya-input"
              class="ananya-input"
              placeholder="Message..."
              rows="1"
              maxlength="800"
              enterkeyhint="send"
              aria-label="Message input"
            ></textarea>
            <button class="ananya-send-btn" id="ananya-send-btn" aria-label="Send">
              <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <line x1="22" y1="2" x2="11" y2="13"></line>
                <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div class="ananya-panel" data-panel="faq" role="tabpanel" id="ananya-panel-faq" aria-labelledby="ananya-tab-faq">
        <div class="ananya-faq-list">${faqHTML}</div>
      </div>

      <div class="ananya-panel" data-panel="info" role="tabpanel" id="ananya-panel-info" aria-labelledby="ananya-tab-info">
        <div class="ananya-info-panel">${infoHTML}</div>
        <a class="ananya-whatsapp-banner"
           href="https://wa.me/${CONFIG.whatsappNumber}?text=Namaste! RK Grocery Mart se help chahiye."
           target="_blank" rel="noopener noreferrer"
           style="margin:0 12px 12px; display:flex;">
          <span class="ananya-whatsapp-icon" aria-hidden="true">💬</span>
          <div class="ananya-whatsapp-text">
            <strong>WhatsApp Support</strong>
            <span>${fmtPhone(CONFIG.storeInfo.whatsapp || CONFIG.storeInfo.phone)} par connect karein <span class="an-sr-only">(nayi tab mein khulega)</span></span>
          </div>
          <span class="ananya-whatsapp-arrow" aria-hidden="true">→</span>
        </a>
      </div>`;

    inlineHost.appendChild(widget);
    widget.classList.add('ananya-open', 'ananya-inline-mode');
    state.isOpen = true;
  }

  /* ══════════════════════════════════════════
     LOGIN GATE — chat sirf logged-in users ke
     liye. FAQ/Store Info tabs guests ke liye
     bhi khule rehte hain.
  ══════════════════════════════════════════ */
  function applyAuthGate() {
    const widget = document.getElementById('ananya-widget');
    if (!widget) return;
    widget.classList.toggle('ananya-guest', !state.userId);
  }

  function goToLoginFromWidget() {
    try { localStorage.setItem('ananya-reopen', '1'); } catch (e) { /* storage optional */ }
    // Inline (support page) mode: come back to support.html after login.
    const next = document.getElementById('ananya-inline') ? 'support.html' : '';
    window.location.href = next ? 'login.html?next=' + next : 'login.html';
  }

  /* ══════════════════════════════════════════
     EVENTS
  ══════════════════════════════════════════ */
  function bindEvents() {
    // BUG FIX: buildWidget() inline host (#ananya-inline) na milne par early
    // return karta hai — isliye yahan bhi same guard zaroori hai. Pehle is
    // guard ke bina offline.html jaise pages par bindEvents() null elements
    // par addEventListener kar ke crash karta tha.
    if (!document.getElementById('ananya-inline')) return;
    const trigger = document.getElementById('ananya-trigger');
    if (trigger) trigger.addEventListener('click', toggleWidget);
    // Inline (support page) mode: ✕ ka matlab chat band karke main page
    // (shopping) par wapas jaana hai. Pehle ✕ sirf 'ananya-open' class hatata
    // tha, par inline-mode CSS us class ke visual effect ko override kar deti
    // hai — isliye ✕ par kuch nahi hota tha aur user wapas nahi ja paata tha.
    // Redirect yahan button handler mein rakha hai (closeWidget mein nahi)
    // taaki AnanyaAI.close() API se support page kabhi accidentally na khule.
    document.getElementById('ananya-close-btn').addEventListener('click', () => {
      if (document.getElementById('ananya-inline')) {
        window.location.href = 'index.html';
        return;
      }
      closeWidget();
    });
    document.getElementById('ananya-login-gate-btn')?.addEventListener('click', goToLoginFromWidget);

    document.addEventListener('click', e => {
      const w = document.getElementById('ananya-widget');
      const t = document.getElementById('ananya-trigger');
      if (state.isOpen && w && t && !w.contains(e.target) && !t.contains(e.target)) {
        closeWidget();
      }
    });

    document.querySelectorAll('.ananya-tab').forEach(tab => {
      tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });
    // A11y: tabs role="tab" hain, isliye keyboard par tabs wala hi
    // bartav hona chahiye — ArrowLeft/ArrowRight se agla-pichhla tab
    // (kinare par ghum kar), Home/End se pehla/aakhiri. Focus naye tab
    // par jaata hai aur wahi select bhi ho jaata hai (click jaisa).
    // Roving tabindex switchTab mein hai: Tab key se sirf selected tab
    // par aate hain, teeno par nahi rukna padta.
    document.querySelector('.ananya-tabs')?.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const tabs = [...document.querySelectorAll('.ananya-tab')];
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const next = e.key === 'Home' ? tabs[0]
        : e.key === 'End' ? tabs[tabs.length - 1]
        : tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      switchTab(next.dataset.tab);
      next.focus();
    });

    document.getElementById('ananya-send-btn').addEventListener('click', () => {
      sendMessage(document.getElementById('ananya-input').value);
    });

    document.getElementById('ananya-input').addEventListener('keydown', e => {
      // Hindi/IME keyboard par shabd chunte samay (composition) Enter dabane
      // se pehle aadha-bana message hi bhej jaata tha — woh Enter shabd pakka
      // karne ke liye tha, bhejne ke liye nahi. Composition ke dauraan Enter
      // ko keyboard ke liye chhod do; composition khatm hone ke baad wala
      // Enter pehle ki tarah bhejega. (keyCode 229 kuch purane browser/IME
      // ka composition sanket hai.) Upar textarea par maxlength=800 bhi hai:
      // backend ki seema 800 akshar hai aur sendMessage usse lamba message
      // chup-chaap kaat deta tha — bacha hua hissa input saaf hone par
      // hamesha ke liye gayab ho jaata tha, customer ko pata hi nahi chalta
      // tha ki poora message gaya hi nahi. Ab 800 se aage type/paste hi
      // nahi hota, jo dikhta hai wahi jaata hai.
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        sendMessage(e.target.value);
      }
    });

    document.getElementById('ananya-input').addEventListener('input', function () {
      this.style.height = 'auto';
      this.style.height = Math.min(this.scrollHeight, 100) + 'px';
      saveChatDraft(this.value);
    });
    // Reload/Back/support-se-wapas par likha message wapas (stored
    // session ka uid yahan tak set ho chuka hota hai; authoritative
    // check baad mein account badle to upar draft saaf kar deta hai).
    restoreChatDraft();

    document.querySelectorAll('.ananya-faq-item').forEach(item => {
      item.querySelector('.ananya-faq-q').addEventListener('click', () => {
        const isOpen = item.classList.contains('open');
        document.querySelectorAll('.ananya-faq-item').forEach(i => {
          i.classList.remove('open');
          i.querySelector('.ananya-faq-q')?.setAttribute('aria-expanded', 'false');
        });
        if (!isOpen) {
          item.classList.add('open');
          item.querySelector('.ananya-faq-q')?.setAttribute('aria-expanded', 'true');
        }
      });
    });

    document.addEventListener('keydown', e => {
      // Inline (support page) mode: Escape koi floating panel band nahi karta.
      if (e.key === 'Escape' && state.isOpen && !document.getElementById('ananya-inline')) closeWidget();
    });
  }

  /* ══════════════════════════════════════════
     OPEN / CLOSE / TABS
  ══════════════════════════════════════════ */
  function openWidget() {
    state.isOpen = true;
    document.getElementById('ananya-widget').classList.add('ananya-open');
    const trig = document.getElementById('ananya-trigger');
    if (trig) { trig.classList.add('ananya-trigger-hidden'); trig.setAttribute('aria-expanded', 'true'); }
    document.querySelector('.ananya-trigger-label')?.classList.remove('show');
    state.unread = 0;
    updateBadge();

    // Mobile: bottom nav ko hide karo taaki input box show ho (inline mode skip)
    if (!document.getElementById('ananya-inline') && window.innerWidth <= 480) {
      var bnav = document.querySelector('.bottom-nav');
      if (bnav) bnav.style.display = 'none';
      document.body.style.overflow = 'hidden';
    }

    // Guests dekhte hain sirf login-gate (koi history load karne ki zaroorat nahi).
    if (!state.historyLoaded && state.userId) {
      state.historyLoaded = true;
      state.historyPromise = loadInitialConversation()
        .then(() => { state.historyPromise = null; });
    }

    setTimeout(() => document.getElementById('ananya-input')?.focus(), 420);
  }

  function closeWidget() {
    state.isOpen = false;
    document.getElementById('ananya-widget').classList.remove('ananya-open');
    const trig = document.getElementById('ananya-trigger');
    if (trig) { trig.classList.remove('ananya-trigger-hidden'); trig.setAttribute('aria-expanded', 'false'); }

    // Mobile: bottom nav wapas dikhao (inline mode skip)
    if (!document.getElementById('ananya-inline') && window.innerWidth <= 480) {
      var bnav = document.querySelector('.bottom-nav');
      if (bnav) bnav.style.display = '';
      document.body.style.overflow = '';
    }
  }

  function toggleWidget() { state.isOpen ? closeWidget() : openWidget(); }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.ananya-tab').forEach(t => {
      const selected = t.dataset.tab === tabName;
      t.classList.toggle('active', selected);
      t.setAttribute('aria-selected', selected ? 'true' : 'false');
      t.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll('.ananya-panel').forEach(p =>
      p.classList.toggle('active', p.dataset.panel === tabName));
    // Chat tab khulte hi naye jawab dikh jaate hain — unread saaf.
    if (tabName === 'chat' && state.unread > 0) {
      state.unread = 0;
      updateBadge();
    }
  }

  /* ══════════════════════════════════════════
     INITIAL CONVERSATION
  ══════════════════════════════════════════ */
  async function loadInitialConversation() {
    const history = await loadHistory();

    if (history.length > 0) {
      // Purani history restore karte waqt live region band rakho — warna
      // screen reader saare purane messages ek-ek karke bol dega. Naye
      // messages (jawab/admin reply) ke liye wapas polite kar dete hain.
      const msgsEl = document.getElementById('ananya-msgs');
      if (msgsEl) msgsEl.setAttribute('aria-live', 'off');
      history.forEach(m => appendMessage(
        m.role === 'assistant' ? 'bot' : m.role === 'admin' ? 'bot' : 'user',
        m.content,
        m.role === 'admin'
          ? { senderLabel: '🛡️ Support Agent', createdAt: m.created_at }
          : { createdAt: m.created_at }
      ));
      if (msgsEl) msgsEl.setAttribute('aria-live', 'polite');
      return;
    }

    showTyping();
    await new Promise(r => setTimeout(r, 1000 + Math.random() * 600));
    removeTyping();

    const welcome =
      `Namaste 👋\n\nMain RK Mart Assistant hoon.\n\nRK Grocery Mart ki smart shopping assistant. 🌸\n\nMain products, orders, delivery aur support mein aapki madad kar sakti hoon.\n\nAaj main aapki kaise madad kar sakti hoon?`;
    // Welcome sirf display hai, DB mein save NAHI karte — warna har naye
    // session par admin support list mein bina baatcheet wala session
    // last_message=welcome ke saath bhar jata tha. Asal baatcheet user ke
    // pehle message se save hoti hai. Typing delay ke dauraan user ne khud
    // message bhej diya ho to welcome baad mein ghusakar order na bigaadein.
    if (state.messages.length === 0) appendMessage('bot', welcome);
  }

  function loadSupabaseLib() {
    return new Promise(resolve => {
      if (window.supabase) { resolve(); return; }
      const existing = document.querySelector('script[data-ananya-supabase]');
      if (existing) {
        existing.addEventListener('load', resolve);
        existing.addEventListener('error', resolve);
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
      s.setAttribute('data-ananya-supabase', '1');
      s.onload = resolve;
      s.onerror = resolve;
      document.head.appendChild(s);
    });
  }

  /* ══════════════════════════════════════════
     INIT
  ══════════════════════════════════════════ */
  // BUG FIX (Critical #2): Admin Ai.jsx page ka "Disable AI Assistant" toggle
  // shop_settings.ai_enabled set karta tha, par customer site ka chatbot widget
  // ise kabhi check hi nahi karta tha — disable karne par bhi chatbot chalta rehta tha.
  // Ab init() shuru hone se pehle ye flag check karte hain. Agar table/column missing
  // ho (migration na chali ho) to fail-open karte hain — widget normally dikhega.
  // CDN UMD (window.supabase) sirf createClient deta hai, instance nahi —
  // isliye .from() se pehle ye resolve helper use karo (support.html case).
  function _getClient() {
    const direct = window.sb || window.supabase || window.supabaseJs;
    if (direct && typeof direct.from === 'function') return direct;
    const SB = window.supabase || window.supabaseJs;
    if (SB && typeof SB.createClient === 'function' && CONFIG.supabaseUrl && CONFIG.supabaseUrl !== 'YOUR_SUPABASE_URL') {
      return SB.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
    }
    return null;
  }

  async function isAiEnabled() {
    try {
      const SB = _getClient();
      if (!SB) return true;
      const { data, error } = await SB.from('shop_settings').select('ai_enabled').eq('id', 1).maybeSingle();
      if (error || !data) return true; // fail open
      return data.ai_enabled !== false;
    } catch (e) {
      return true; // fail open
    }
  }

  // BUG FIX (related to Critical #1): store timings/contact hardcoded the yahan —
  // admin Settings mein "Store Opening/Closing Time" badalne ka koi asar nahi padta tha.
  // Best-effort sync: agar shop_settings row mil jaye to CONFIG.storeInfo update kar dete hain.
  async function syncShopInfo() {
    try {
      const SB = _getClient();
      if (!SB) return;
      const { data } = await SB.from('shop_settings').select('shop_name,contact,whatsapp,open_time,close_time').eq('id', 1).maybeSingle();
      if (!data) return;
      if (data.open_time && data.close_time) {
        // S-M6: "Daily: 05:30 – 12:00" raw 24h overwrite HATAO — loadShopSettings
        // wala ek hi format rakho ("Roz: subah … – dopahar … (12h – 12h)"), taaki
        // contact intent ka .replace(/^Roz: /, '') bhi kaam kare.
        const fmtT = (t) => { if (!t) return ''; const p = String(t).split(':'); let h = +p[0]; const m = p[1] || '00'; const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m + ' ' + ap; };
        // Day-part (subah/dopahar/shaam/raat) — close_time raat 12 (00:00) ho to "raat" aaye, "dopahar" nahi.
        const dayPart = (t) => { const h = +String(t || '').split(':')[0]; return (h >= 20 || h < 5) ? 'raat' : h < 12 ? 'subah' : h < 17 ? 'dopahar' : 'shaam'; };
        CONFIG.storeInfo.timings = 'Roz: ' + dayPart(data.open_time) + ' ' + data.open_time.slice(0, 5) + ' – ' + dayPart(data.close_time) + ' ' + data.close_time.slice(0, 5) + ' (' + fmtT(data.open_time) + ' – ' + fmtT(data.close_time) + ')';
      }
      if (data.shop_name) CONFIG.storeName = data.shop_name;
      // Call aur WhatsApp alag number (Admin Settings) — phone formatted,
      // WhatsApp 10-digit se '91' jodkar (wa.me ko country code chahiye;
      // pehle admin ka 10-digit number bina 91 ke chala jaata tha aur
      // baad mein loadShopSettings use contact se overwrite kar deta tha).
      const contact10 = phone10(data.contact);
      const wa10 = phone10(data.whatsapp) || contact10;
      if (contact10) CONFIG.storeInfo.phone = fmtPhone(contact10);
      if (wa10) { CONFIG.whatsappNumber = '91' + wa10; CONFIG.storeInfo.whatsapp = wa10; }
      if (contact10 || wa10) {
        const cc = CONFIG.infoCards.find((c) => c.title === 'Contact');
        if (cc) cc.body = (contact10 && wa10 && contact10 !== wa10)
          ? fmtPhone(contact10) + '\nWhatsApp: ' + fmtPhone(wa10)
          : fmtPhone(contact10 || wa10) + '\n(WhatsApp available)';
      }
    } catch (e) { /* best-effort only */ }
    // Coupons bhi live lao (widget banne se pehle — taaki pehli paint se hi
    // sahi offer dikhe).
    await loadLiveCoupons();
  }

  async function init() {
    if (state.initialized) return;
    const enabled = await isAiEnabled();
    if (!enabled) {
      // Admin ne assistant band kiya hai — floating widget mount mat karo.
      // Lekin support page (inline mode) par mobile CSS header/contact/FAQ
      // sab chhupa kar sirf #ananya-inline ko 100vh deta hai, isliye wahan
      // khaali safed screen aa jaati thi — na WhatsApp, na call, na home.
      // Inline box mein chhota fallback dikhao (number Admin settings se
      // sync karke, taaki badla hua number bhi sahi aaye).
      const inlineBox = document.getElementById('ananya-inline');
      if (inlineBox) {
        await syncShopInfo();
        const wa = CONFIG.whatsappNumber;
        const phone = CONFIG.storeInfo.phone;
        inlineBox.innerHTML =
          '<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px 22px;text-align:center;font-family:inherit">' +
          '<div style="font-size:44px" aria-hidden="true">💬</div>' +
          '<p style="margin:0;font-size:17px;font-weight:800">RK Mart Assistant abhi band hai</p>' +
          '<p style="margin:0;font-size:14px;line-height:1.55;opacity:.75">Koi baat nahi — WhatsApp ya call par humse seedha baat karein, hum madad karenge.</p>' +
          '<a href="https://wa.me/' + wa + '?text=Namaste!%20RK%20Grocery%20Mart%20se%20help%20chahiye." target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#D32F2F;color:#fff;font-weight:800;font-size:14px;text-decoration:none"><span aria-hidden="true">💬</span> WhatsApp karein <span class="an-sr-only">(nayi tab mein khulega)</span></a>' +
          '<a href="tel:+91' + phone10(phone) + '" style="font-size:14px;font-weight:700;color:#D32F2F;text-decoration:none"><span aria-hidden="true">📞</span> Call karein: ' + phone + '</a>' +
          '<a href="index.html" style="font-size:13px;font-weight:600;opacity:.7;text-decoration:none"><span aria-hidden="true">🏠</span> Home par wapas jayein</a>' +
          '</div>';
      }
      return;
    }
    state.initialized = true;
    await syncShopInfo();

    // Pehli paint se hi sahi auth state: localStorage session ko synchronously
    // padho (async CDN/auth check ka wait kiye bina) — isse logged-in user ko
    // login-gate kabhi nahi dikhega, aur logout user ko turant gate milega.
    const storedSession = getStoredSessionSync();
    if (storedSession) {
      state.userId = storedSession.user.id || null;
      state.accessToken = storedSession.access_token || null;
    }

    // Widget bante hi customer type kar sakta hai, lekin Supabase/
    // session/history abhi load ho raha hota hai — sendMessage is
    // promise ka intezaar karega taaki pehla message save ho aur
    // history uske upar hi aaye.
    state.readyPromise = new Promise(r => { state.resolveReady = r; });

    buildWidget();
    bindEvents();
    applyTheme();
    setupViewportFix();
    applyAuthGate();

    try {
      await loadSupabaseLib();
      await initSupabase();
      if (state.userId) {
        await getOrCreateSession();
        subscribeToAdminReplies();
      }
      applyAuthGate();

      // Inline (support page) mode: panel pehle se khula hai, openWidget()
      // kabhi call nahi hota — isliye history/welcome yahin load karo, warna
      // logged-in user ko hamesha khaali chat dikhta tha. Guests ko sirf
      // login-gate dikhta hai, unke liye kuch load nahi karna.
      if (document.getElementById('ananya-inline') && state.userId && !state.historyLoaded) {
        state.historyLoaded = true;
        state.historyPromise = loadInitialConversation()
          .then(() => { state.historyPromise = null; });
        await state.historyPromise;
      }
    } finally {
      // Kuch bhi fail ho, intezaar kar raha send atka na rahe.
      if (state.resolveReady) state.resolveReady();
      state.readyPromise = null;
      state.resolveReady = null;
    }

    // Floating-mode behaviours (auto-open after login / first visit) only make
    // sense when the widget has a floating trigger. In inline (support page)
    // mode the panel is already open, so skip them entirely.
    if (!document.getElementById('ananya-inline')) {
      // Agar user login karke wapas laut aaya hai (login gate ke "Login" button
      // se), aur ab logged in hai, to chat widget khud-ba-khud khol dete hain.
      if (state.userId) {
        try {
          if (localStorage.getItem('ananya-reopen')) {
            localStorage.removeItem('ananya-reopen');
            setTimeout(() => { if (!state.isOpen) openWidget(); }, 400);
          }
        } catch (e) { /* storage optional */ }
      }

      setTimeout(() => {
        if (!state.isOpen) {
          const lbl = document.querySelector('.ananya-trigger-label');
          if (lbl) {
            lbl.classList.add('show');
            setTimeout(() => lbl.classList.remove('show'), 4000);
          }
        }
      }, 3000);

      try {
        if (!localStorage.getItem('ananya-visited')) {
          localStorage.setItem('ananya-visited', '1');
          setTimeout(() => { if (!state.isOpen) openWidget(); }, 6000);
        }
      } catch (e) { /* storage band ho to auto-open mat karo, har load par khulta rahega */ }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.AnanyaAI = {
    open: openWidget,
    close: closeWidget,
    toggle: toggleWidget,
    send: sendMessage,
  };

})();