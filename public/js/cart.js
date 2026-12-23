/**
 * cart.js — RK Grocery Mart
 * Guest (localStorage) + Logged-in (Supabase) + Merge on login
 *
 * BUG FIX (High #6): Cart merge race condition fixed.
 * Pehle setUser() mein mergeGuestCart() ke baad dobara dbLoad() call hota
 * tha. Network slow ho to dbLoad() merge se pehle resolve ho jaata tha aur
 * merged items overwrite ho jaate the — user ka cart empty dikh sakta tha.
 * Ab mergeGuestCart() ke baad _cart ko wahi rehne dete hain.
 */
(function () {
  'use strict';

  const LS_KEY = 'rk_cart_v1';
  const getDB = () => window.sb;

  const listeners = [];
  function notify(cart) { listeners.forEach(fn => fn([...cart])); }

  let _cart = [];
  let _userId = null;
  // setUser/init ka seq: dheema cart load (mergeGuestCart) logout ya dusre
  // account ke login ke BAAD pura ho to purane account ka cart screen par
  // wapas aa jaata tha — guest ko dikhta tha, aur guest ke add localStorage
  // mein jaakar agle login par dusre account ke DB cart mein merge ho
  // jaate the. Sirf sabse nayi setUser/init call ka result lagega.
  let _loadSeq = 0;

  // Logged-in DB writes ek ke baad ek, usi kram mein jis kram mein customer
  // ne action kiya. Pehle _persist (add/qty) fire-and-forget tha aur
  // remove/clear apna delete seedha bhej dete the — dheeme network par add
  // ke turant baad remove/clear karne se delete pehle land ho jaata tha aur
  // peeche wala upsert hataya hua item DB mein dobara bana deta tha (refresh
  // par cart mein wapas). Buy Again loop ke concurrent qty upsert bhi purani
  // qty baad mein likh sakte the. Ab har write is chain mein lagta hai;
  // ek fail ho jaaye to bhi agla chalta hai. Chain ke andar ke task dobara
  // chain mein nahi lagte (deadlock nahi hota).
  let _writeChain = Promise.resolve();
  function _enqueueWrite(task) {
    const run = _writeChain.then(task, task);
    _writeChain = run.then(() => {}, () => {});
    return run;
  }

  // Multi-unit (2026-08): ek hi product ke alag units alag cart lines hain.
  // Line key = product.id (single-unit) ya product.id + '::' + variant label.
  function lineKey(item) {
    if (item && item.k) return item.k;
    if (item && item.variant) return item.id + '::' + item.variant;
    return item ? String(item.id) : '';
  }

  function lsSave(cart) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(cart)); } catch (_) {}
  }
  function lsLoad() {
    // Kharab/purana saved data (non-array, null item, NaN qty/price) waisa hi
    // _cart mein jaata tha — notify() ka spread crash ho jaata tha ya
    // count/total NaN ban jaata tha, aur cart tab tak atka rehta tha jab tak
    // customer khud browser storage saaf na kare. Ab sirf sahi lines aati
    // hain; kharab line chhod di jaati hai, daam/qty guess nahi hota.
    try {
      const parsed = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(item => {
        if (!item || typeof item !== 'object') return false;
        if (item.id === null || item.id === undefined || item.id === '') return false;
        const qty = Math.floor(Number(item.qty));
        const price = Number(item.price);
        if (!Number.isFinite(qty) || qty < 1) return false;
        if (!Number.isFinite(price) || price < 0) return false;
        item.qty = qty;
        item.price = price;
        return true;
      });
    } catch (_) { return []; }
  }
  function lsClear() {
    try { localStorage.removeItem(LS_KEY); } catch (_) {}
  }

  async function dbLoad(userId) {
    // Network exception (throw/abort) par pehle ye function reject ho jaata
    // tha — mergeGuestCart/setUser/init tak throw jaata, notify() kabhi
    // chalta hi nahi tha aur cart badge/drawer khaali dikhta tha, guest
    // localStorage items bhi screen par nahi aate the. Ab exception bhi
    // wahi null (load-fail) raasta leta hai jo error object leta hai.
    let data, error;
    try {
      ({ data, error } = await getDB()
        .from('cart_items').select('*').eq('user_id', userId));
    } catch (e) { console.error('[RKCart] dbLoad:', e && e.message); return null; }
    // BUG FIX: error par [] return karna "DB cart khaali hai" jaisa lagta
    // tha — mergeGuestCart guest items ko khaali list par merge karke
    // localStorage saaf kar deta tha, chahe DB write fail hi kyun na hua
    // ho, aur asal DB items bhi screen se gayab ho jaate the. Ab error
    // par null, taaki caller asal khaali cart aur fail mein farq kare.
    if (error) { console.error('[RKCart] dbLoad:', error.message); return null; }
    return (data || []).map(r => ({
      id: r.product_id, name: r.name, unit: r.unit,
      price: r.price, old: r.old_price, e: r.emoji,
      cat: r.category, bg: r.bg_color, qty: r.qty,
      // BUG FIX (2026-08): cart drawer me product image refresh ke baad bhi
      // dikhe — pehle image DB me store nahi hoti thi, isliye logged-in cart
      // DB se load hote hi image gayab ho jati thi.
      image: r.image || null,
      // Multi-unit (2026-08): variant = products.units[].label; line key usi
      // par alag banta hai taaki 1/2kg aur 1kg ek saath cart me reh sakein.
      variant: r.variant || '',
      k: r.variant ? r.product_id + '::' + r.variant : r.product_id,
    }));
  }

  async function dbUpsert(userId, item) {
    // Exception par throw ki jagah error return karo, taaki caller ka
    // _isNetworkError check + offline queue wala raasta chal sake —
    // pehle throw par queue bhi nahi hota tha aur remove/clear mein
    // notify() ruk jaane se UI purana cart dikhata rehta tha.
    let error;
    try {
    ({ error } = await getDB().from('cart_items').upsert({
      user_id: userId, product_id: item.id, name: item.name,
      unit: item.unit, price: item.price, old_price: item.old || null,
      emoji: item.e, category: item.cat, bg_color: item.bg || null,
      qty: item.qty, image: item.image || null,
      variant: item.variant || '',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,product_id,variant' }));
    } catch (e) { error = e; }
    if (error) console.error('[RKCart] dbUpsert:', error.message);
    return error || null; // null = success
  }

  async function dbDelete(userId, productId, variant) {
    let error;
    try {
      ({ error } = await getDB().from('cart_items').delete()
        .eq('user_id', userId).eq('product_id', productId).eq('variant', variant || ''));
    } catch (e) { error = e; }
    if (error) console.error('[RKCart] dbDelete:', error.message);
    return error || null; // null = success
  }

  async function dbClear(userId) {
    let error;
    try {
      ({ error } = await getDB().from('cart_items').delete().eq('user_id', userId));
    } catch (e) { error = e; }
    if (error) console.error('[RKCart] dbClear:', error.message);
    return error || null; // null = success
  }

  // Network drop = queue karo; baaki errors (RLS/validation) ko kabhi retry
  // mat karo — wo permanently fail honge aur queue ko rot karte rahenge.
  function _isNetworkError(err) {
    if (!err) return false;
    const m = String(err.message || '').toLowerCase();
    return m.includes('fetch') || m.includes('network') || m.includes('networkerror') ||
           m.includes('failed to fetch') || m.includes('typeerror') || m.includes('load failed');
  }

  /* ── BACKGROUND SYNC (offline cart replay) ──────────────────────────
   * Logged-in user offline ho to DB write fail hota hai — action ko
   * IndexedDB queue (sync-queue.js) mein daal do. Online hote hi:
   *   1. page 'online' event par flushQueue() — turant replay
   *   2. service worker 'sync-cart' background sync — replay (browser level)
   * Dono idempotent hain (upsert same data / delete / clear), isliye
   * concurrent replay safe hai.
   */
  async function _getSessionToken(expectedUid) {
    try {
      const { data: { session } } = await getDB().auth.getSession();
      // Token usi account ka ho jiske liye action queue ho raha hai —
      // account badal chuka ho to naye account ke token ke saath purana
      // action queue mat karo (replay RLS par fail hota / galat lagta).
      if (expectedUid && session?.user?.id !== expectedUid) return null;
      return session?.access_token || null;
    } catch (_) { return null; }
  }

  async function _registerSync() {
    try {
      if (!('serviceWorker' in navigator) || !('SyncManager' in window)) return;
      const reg = await navigator.serviceWorker.ready;
      await reg.sync.register('sync-cart');
    } catch (_) { /* unsupported/denied — page flush fallback handle kar leta hai */ }
  }

  async function _queueAction(action) {
    try {
      if (!window.RKSyncQueue) return;
      const token = await _getSessionToken(action.userId || _userId);
      if (!token) return; // bina token replay possible nahi — session refresh par dobara try
      // Action jis account ke liye bana tha wahi userId rakho — dheema
      // write pura hote-hote logout/dusra login ho jaaye to purana
      // queued upsert/delete naye account ke naam par replay ho jaata tha.
      await window.RKSyncQueue.enqueue('sync-cart', { ...action, userId: action.userId || _userId, token });
      await _registerSync();
    } catch (e) { console.warn('[RKCart] queue:', e.message); }
  }


  // BUG FIX: online DB write safal ho jaaye to usi user ke purane queued
  // actions stale ho jaate hain — unhe queue se hatao, warna agla flush/SW
  // replay unhe dobara chala dega: hataya hua item purane queued upsert se
  // cart mein wapas aa jaata tha, dobara joda item purane queued delete se
  // mit jaata tha, aur purana queued clear naye items samet poora cart saaf
  // kar deta tha. productId null = clear safal, user ke saare queued actions
  // stale. Warna sirf usi product+variant ke upsert/delete aur queued clear
  // stale hain (clear ke baad ka koi bhi safal write clear ko purana karta hai).
  async function _dropStaleQueued(userId, productId, variant) {
    try {
      if (!window.RKSyncQueue) return;
      const entries = await window.RKSyncQueue.list('sync-cart');
      for (const entry of entries) {
        const q = entry.payload || {};
        if (q.userId !== userId) continue;
        let stale = false;
        if (productId == null || q.type === 'clear') stale = true;
        else {
          const qPid = q.type === 'upsert' ? (q.item && q.item.id) : q.productId;
          const qVar = q.type === 'upsert' ? ((q.item && q.item.variant) || '') : (q.variant || '');
          stale = String(qPid) === String(productId) && qVar === (variant || '');
        }
        if (stale) await window.RKSyncQueue.remove(entry.id);
      }
    } catch (e) { console.warn('[RKCart] drop-stale:', e.message); }
  }

  // Queue mein baaki actions ko page se hi replay (browsers bina background
  // sync ke bhi kaam karein + turant sync ke liye). Replay bhi write chain
  // se guzarta hai — warna purana queued upsert customer ke taaze
  // remove/clear ke baad land karke hataya item wapas bana sakta tha, aur
  // chain mein pehle laga safal write apne stale queued actions pehle hata
  // deta hai, phir flush baaki replay karta hai.
  function flushQueue() { return _enqueueWrite(_flushQueueNow); }
  async function _flushQueueNow() {
    try {
      if (!window.RKSyncQueue) return;
      const entries = await window.RKSyncQueue.list('sync-cart');
      if (!entries.length) return;
      const { data: { session } } = await getDB().auth.getSession();
      if (!session?.user) return;
      for (const entry of entries) {
        const p = entry.payload || {};
        if (p.userId !== session.user.id) continue;
        let ok = false;
        if (p.type === 'upsert' && p.item) ok = !(await dbUpsert(p.userId, p.item));
        else if (p.type === 'delete') ok = !(await dbDelete(p.userId, p.productId, p.variant || ''));
        else if (p.type === 'clear') ok = !(await dbClear(p.userId));
        if (ok) await window.RKSyncQueue.remove(entry.id);
      }
      await _registerSync();
    } catch (e) { console.warn('[RKCart] flush:', e.message); }
  }

  window.addEventListener('online', () => { flushQueue(); _registerSync(); });

  // Do tab khule hon to guest cart dono mein ek jaisa rahe. Pehle har tab
  // apni purani _cart copy rakhta tha: ek tab mein joda item dusre tab
  // mein dikhta hi nahi tha, aur dusre tab mein kuch jodte hi lsSave uski
  // purani copy se pehle tab wala item localStorage se mita deta tha —
  // customer ko item gayab milta tha. 'storage' event sirf dusre tab mein
  // chalta hai (jis tab ne likha usmein nahi), isliye yahan dobara save
  // nahi karte. Logged-in cart DB se chalta hai, isliye wahan ye raasta
  // band hai — dusre tab ke logout/merge ka lsClear logged-in tab ka
  // cart nahi chhuega. e.key null = poora storage saaf hua.
  window.addEventListener('storage', (e) => {
    if (_userId) return;
    if (e.key !== null && e.key !== LS_KEY) return;
    const fresh = lsLoad();
    if (JSON.stringify(fresh) === JSON.stringify(_cart)) return;
    _cart = fresh;
    notify(_cart);
  });

  /**
   * BUG FIX (High #6): mergeGuestCart ab merged result return karta hai.
   * Pehle ye function sirf DB mein save karta tha, return kuch nahi karta tha.
   * setUser() phir separate dbLoad() karta tha jo race condition create karta tha.
   * Ab mergeGuestCart() hi final merged cart return karta hai — no extra dbLoad needed.
   */
  // Merge (dbLoad + upserts) dheema ho sakta hai aur usi beech customer
  // add/remove/qty/clear kar sakta hai — woh action _cart mein lagta hai
  // aur uska DB write chain mein jaata hai, lekin merge pura hote hi
  // setUser/init _cart = merged kar deta tha, isliye beech wala action
  // screen se mit jaata tha (joda item gayab, hataya item wapas) aur
  // merge ke upsert chain wale write ke baad land hokar DB mein bhi
  // purani qty chhod sakte the. Ab merge shuru hone par _cart ka
  // snapshot banta hai; return se pehle beech ke badlav (nayi line,
  // qty ka farq, hati line) merged par lagte hain aur unhi lines ka
  // taaza write chain mein jaata hai — merge ke upsert ho chuke hote
  // hain, isliye ye write aakhir mein land hokar DB bhi sahi karta hai.
  // Ye hissa synchronous hai (write sirf queue hota hai, await nahi),
  // isliye snapshot aur _cart = result ke beech koi naya action
  // ghuskar phir mit nahi sakta. Beech mein kuch na badla ho to
  // merged bilkul waisa hi rehta hai, koi extra write nahi jaata.
  function _reconcileMerge(userId, mergedList, cartAtStart) {
    const cur = new Map(_cart.map(i => [lineKey(i), { ...i }]));
    const result = mergedList.map(i => ({ ...i }));
    const touched = [];
    for (const [k, curLine] of cur) {
      const before = cartAtStart.get(k);
      const idx = result.findIndex(i => lineKey(i) === k);
      if (!before) {
        // Merge ke dauraan jodi line: merged mein wahi product DB/guest
        // se pehle se ho to uski qty par jodi qty badhao, warna line jodo.
        if (idx > -1) {
          result[idx] = { ...result[idx], ...curLine, qty: result[idx].qty + curLine.qty };
          touched.push({ type: 'upsert', item: { ...result[idx] } });
        } else {
          result.push({ ...curLine });
          touched.push({ type: 'upsert', item: { ...curLine } });
        }
      } else if (curLine.qty !== before.qty) {
        if (idx > -1) {
          const qty = result[idx].qty + (curLine.qty - before.qty);
          if (qty <= 0) { touched.push({ type: 'delete', item: result[idx] }); result.splice(idx, 1); }
          else { result[idx] = { ...result[idx], ...curLine, qty }; touched.push({ type: 'upsert', item: { ...result[idx] } }); }
        } else if (curLine.qty > before.qty) {
          const line = { ...curLine, qty: curLine.qty - before.qty };
          result.push(line);
          touched.push({ type: 'upsert', item: { ...line } });
        }
      }
    }
    for (const k of cartAtStart.keys()) {
      if (cur.has(k)) continue;
      // Merge ke dauraan hati line (remove/clear/qty-0): merged se bhi hatao.
      const idx = result.findIndex(i => lineKey(i) === k);
      if (idx > -1) { touched.push({ type: 'delete', item: result[idx] }); result.splice(idx, 1); }
    }
    for (const t of touched) {
      const item = t.item, variant = item.variant || '';
      _enqueueWrite(async () => {
        if (navigator.onLine) {
          const err = t.type === 'upsert' ? await dbUpsert(userId, item) : await dbDelete(userId, item.id, variant);
          if (err && _isNetworkError(err)) await _queueAction(t.type === 'upsert' ? { type: 'upsert', userId, item } : { type: 'delete', userId, productId: item.id, variant });
          else if (!err) await _dropStaleQueued(userId, item.id, variant);
        } else {
          await _queueAction(t.type === 'upsert' ? { type: 'upsert', userId, item } : { type: 'delete', userId, productId: item.id, variant });
        }
      });
    }
    return result;
  }

  // Poora merge bhi write chain se guzarta hai: warna merge ke dauraan
  // kiye add ka upsert merge ke dbLoad se pehle DB mein land ho sakta
  // tha — phir merged mein woh line pehle se hoti aur _reconcileMerge
  // ka delta use do baar gin deta tha (qty ek zyada), aur add ka
  // upsert DB ki badi qty ko chhoti guest qty se overwrite bhi kar
  // deta tha. Chain mein merge pehle, beech wale action ke write uske
  // baad, aur reconcile ka taaza write sabse aakhir mein land hota
  // hai. Merge ke andar chain mein dobara kuch await nahi hota
  // (reconcile write sirf queue hota hai), isliye deadlock nahi hai.
  function mergeGuestCart(userId, isCurrent) {
    return _enqueueWrite(() => _mergeGuestCartNow(userId, isCurrent));
  }

  async function _mergeGuestCartNow(userId, isCurrent) {
    // Snapshot aur lsLoad ke beech await nahi hai — beech wala action
    // dono mein se kisi ek mein hi gina jayega, do baar nahi.
    const cartAtStart = new Map(_cart.map(i => [lineKey(i), { ...i }]));
    const guestItems = lsLoad();

    // BUG FIX (2026-08): offline hone par DB read/write fail hoga — guest
    // items ko localStorage se mat hatana aur DB write queue kar do. Online
    // hote hi sync replay karega aur agla init proper merge karega.
    if (!navigator.onLine) {
      if (guestItems.length) {
        for (const g of guestItems) await _queueAction({ type: 'upsert', userId, item: g });
      }
      return _reconcileMerge(userId, guestItems, cartAtStart);
    }

    const dbItems = await dbLoad(userId);

    // DB load fail (network/server): guest cart localStorage mein rehne do
    // aur upsert queue kar do — online/reload par asal merge hoga. Pehle
    // fail ko khaali DB mankar guest items merge + LS clear ho jaata tha,
    // isliye save na hue items hamesha ke liye gayab ho sakte the.
    if (dbItems === null) {
      if (guestItems.length) {
        for (const g of guestItems) await _queueAction({ type: 'upsert', userId, item: g });
      }
      return _reconcileMerge(userId, guestItems, cartAtStart);
    }

    if (!guestItems.length) return _reconcileMerge(userId, dbItems, cartAtStart); // kuch merge nahi, bas DB items + beech ke badlav

    const merged = [...dbItems];
    for (const g of guestItems) {
      // lineKey se merge — multi-unit me alag variants alag lines rehti hain
      const existing = merged.find(i => lineKey(i) === lineKey(g));
      if (existing) {
        existing.qty = Math.max(existing.qty, g.qty);
      } else {
        merged.push(g);
      }
    }

    // Save merged back to Supabase. Koi upsert fail ho to guest cart
    // localStorage mein rehne do (agla login/reload dobara merge karega,
    // max-qty wala merge idempotent hai) aur network fail queue kar do —
    // pehle bina check lsClear() ho jaata tha, save na hue guest items
    // hamesha ke liye gayab ho sakte the.
    let allSaved = true;
    for (const item of merged) {
      const err = await dbUpsert(userId, item);
      if (err) {
        allSaved = false;
        if (_isNetworkError(err)) await _queueAction({ type: 'upsert', userId, item });
      } else {
        await _dropStaleQueued(userId, item.id, item.variant || '');
      }
    }

    // Stale merge (beech mein logout/dusra login ho gaya) localStorage
    // saaf na kare — logout ke baad guest ne jo joda wo mit jaata tha.
    // Guest items LS mein reh jaayein to wahi user dobara login par
    // max-qty merge idempotent hai, duplicate nahi banta.
    if (allSaved && (!isCurrent || isCurrent())) lsClear();
    return _reconcileMerge(userId, merged, cartAtStart); // return karo, dobara load mat karo
  }

  async function setUser(user) {
    const seq = ++_loadSeq;
    if (user && user.uid) {
      _userId = user.uid;
      // BUG FIX (High #6): mergeGuestCart ka result seedha use karo.
      // Pehle: await mergeGuestCart(); _cart = await dbLoad(); ← race condition
      // Ab:    _cart = await mergeGuestCart(); ← single source of truth
      const merged = await mergeGuestCart(_userId, () => seq === _loadSeq);
      if (seq !== _loadSeq) return; // beech mein logout/dusra login — purana cart mat lagao
      _cart = merged;
      notify(_cart);
    } else {
      // BUG FIX: asal logout par logged-in cart ko guest localStorage mein
      // copy mat karo. Pehle _cart LS mein save hokar guest cart ban jaata
      // tha — usi phone par doosra customer login kare to pehle wale ka
      // cart uske DB cart mein merge ho jaata tha, aur guest ko bhi pehle
      // wale ke items dikhte the. Logged-in cart DB mein surakshit hai,
      // wahi user dobara login kare to mergeGuestCart wapas le aayega.
      // _userId null ho (page load par guest session) to guest cart jaisa
      // hai waisa load karo — use saaf mat karo.
      if (_userId) {
        lsClear();
        _cart = [];
      } else {
        _cart = lsLoad();
      }
      _userId = null;
      notify(_cart);
    }
  }

  async function init() {
    const seq = ++_loadSeq;
    // getSession exception par pehle init reject ho jaata tha aur guest
    // cart bhi screen par nahi aata tha — ab guest cart load karke notify.
    let session = null;
    try { ({ data: { session } } = await getDB().auth.getSession()); }
    catch (_) { session = null; }
    // init dheema ho aur beech mein setUser (login/logout) chal gaya ho to
    // init ka purana result naye cart ko overwrite na kare.
    if (seq !== _loadSeq) { flushQueue(); return; }
    if (session?.user) {
      _userId = session.user.id;
      // Same fix here
      const merged = await mergeGuestCart(_userId, () => seq === _loadSeq);
      if (seq !== _loadSeq) { flushQueue(); return; }
      _cart = merged;
    } else {
      _cart = lsLoad();
    }
    notify(_cart);
    // Pending queued actions ko replay karo (SW sync ke alawa — turant + fallback)
    flushQueue();
  }

  async function addToCart(product) {
    const k = lineKey(product);
    const idx = _cart.findIndex(i => lineKey(i) === k);
    if (idx > -1) {
      // Caller hamesha fresh catalogue data bhejta hai (card/wishlist/
      // Buy Again — reorder to DB se fresh price laata hi isliye hai ki
      // daam stale na ho), lekin pehle sirf qty badhta tha: cart mein
      // padi purani line ka purana daam/naam/photo hi total mein rehta
      // tha, card par naya daam dikhne ke baad bhi. Ab diye gaye fresh
      // field line par lagte hain; jo field caller ne bheja hi nahi
      // (wishlist 'old' nahi bhejta) woh purana hi rehta hai.
      const line = _cart[idx];
      line.qty += 1;
      const price = Number(product.price);
      if (Number.isFinite(price) && price >= 0) line.price = price;
      for (const f of ['name', 'unit', 'image', 'cat', 'e', 'bg']) {
        if (product[f] != null) line[f] = product[f];
      }
      if ('old' in product) line.old = product.old;
    } else {
      _cart = [..._cart, { ...product, k, qty: 1 }];
    }
    _persist(_userId ? _cart.find(i => lineKey(i) === k) : null, product.id);
    notify(_cart);
  }

  async function removeFromCart(productId, k) {
    const key = k || lineKey({ id: productId });
    const item = _cart.find(i => lineKey(i) === key);
    const variant = item && item.variant ? item.variant : '';
    // uid abhi pakdo — dheema dbDelete pura hote-hote account badal jaaye
    // to queue/drop-stale naye account ke naam par na jaaye.
    const uid = _userId;
    _cart = _cart.filter(i => lineKey(i) !== key);
    // Screen ko turant khabar do — pehle notify DB delete (aur usse
    // pehle chain mein lage dheeme writes) ke baad hota tha, isliye
    // logged-in customer ko hataya item drawer/badge/total mein kai
    // second dikhta rehta tha aur woh dobara-dobara dabata tha.
    // add/qty pehle se turant notify karte hain. DB ka kram waisa hi.
    notify(_cart);
    if (uid) {
      // Write chain se — isse pehle laga dheema add/qty upsert pehle land
      // hoga, delete uske baad, taaki hataya item DB mein wapas na bane.
      await _enqueueWrite(async () => {
        if (navigator.onLine) {
          const err = await dbDelete(uid, productId, variant);
          if (err && _isNetworkError(err)) await _queueAction({ type: 'delete', userId: uid, productId, variant });
          else if (!err) await _dropStaleQueued(uid, productId, variant);
        } else {
          await _queueAction({ type: 'delete', userId: uid, productId, variant });
        }
      });
    } else { lsSave(_cart); }
    notify(_cart);
  }

  async function updateQuantity(productId, delta, k) {
    const key = k || productId;
    const idx = _cart.findIndex(i => lineKey(i) === key);
    if (idx === -1) return;
    _cart[idx].qty += delta;
    if (_cart[idx].qty <= 0) { await removeFromCart(productId, key); return; }
    _persist(_cart[idx], productId);
    notify(_cart);
  }

  async function clearCart() {
    const uid = _userId; // dheema dbClear ke beech account badle to queue purane account ki hi rahe
    _cart = [];
    notify(_cart); // remove wala hi kaaran — badge/drawer turant saaf dikhe, DB clear chain mein baad mein land hoga
    if (uid) {
      // Write chain se — pehle lage dheeme upsert pehle land honge, clear
      // unke baad, taaki order ke baad saaf kiya cart DB mein wapas na bane.
      await _enqueueWrite(async () => {
        if (navigator.onLine) {
          const err = await dbClear(uid);
          if (err && _isNetworkError(err)) await _queueAction({ type: 'clear', userId: uid });
          else if (!err) await _dropStaleQueued(uid, null);
        } else {
          await _queueAction({ type: 'clear', userId: uid });
        }
      });
    } else { lsClear(); }
    notify(_cart);
  }

  async function _persist(item, productId) {
    const uid = _userId; // dheema upsert/delete ke beech account badle to queue purane account ki hi rahe
    if (uid) {
      // Item ka snapshot abhi lo — asal line object baad ke add/qty se
      // badalta rehta hai; chain mein laga purana write usi haalat ko
      // likhe jis haalat par customer ne action kiya tha, aur baad wala
      // write uske upar taazi haalat likhega. Kram chain pakka karta hai.
      const snap = item ? { ...item } : null;
      return _enqueueWrite(async () => {
        if (navigator.onLine) {
          if (snap) {
            const err = await dbUpsert(uid, snap);
            if (err && _isNetworkError(err)) await _queueAction({ type: 'upsert', userId: uid, item: snap });
            else if (!err) await _dropStaleQueued(uid, snap.id, snap.variant || '');
          } else {
            const err = await dbDelete(uid, productId, '');
            if (err && _isNetworkError(err)) await _queueAction({ type: 'delete', userId: uid, productId, variant: '' });
            else if (!err) await _dropStaleQueued(uid, productId, '');
          }
        } else {
          if (snap) await _queueAction({ type: 'upsert', userId: uid, item: snap });
          else await _queueAction({ type: 'delete', userId: uid, productId, variant: '' });
        }
      });
    } else {
      lsSave(_cart);
    }
  }

  function getCart()  { return [..._cart]; }
  function getCount() { return _cart.reduce((s, i) => s + i.qty, 0); }
  function getTotal() { return _cart.reduce((s, i) => s + i.price * i.qty, 0); }

  function onCartChange(fn) {
    listeners.push(fn);
    fn([..._cart]);
    return () => { const i = listeners.indexOf(fn); if (i > -1) listeners.splice(i, 1); };
  }

  window.RKCart = {
    init, setUser, addToCart, removeFromCart,
    updateQuantity, clearCart, getCart, getCount, getTotal, onCartChange,
  };

})();
