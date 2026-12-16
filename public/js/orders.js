/**
 * orders.js — RK Grocery Mart
 * Order creation, history, details, reorder (Supabase)
 *
 * BUG FIXES in this version:
 *  [Critical #2] UPI payment_status ab "paid" nahi hota order create hone par.
 *                Pehle UPI select karte hi status 'paid' set hota tha — bina verification ke.
 *                Ab initial status hamesha 'pending' hai. Sirf admin approve karne par 'paid' hoga.
 *  [Critical #3] Blocked customer check — createOrder ke start mein user block check hota hai.
 *  [High #4]     Order number collision fix — 6-digit random + timestamp component.
 *  [High #5]     Reorder fresh prices fetch karta hai DB se, purane saved prices nahi.
 *  [Medium #10]  Coupon used_count increment — order place hone par coupon use count badhta hai.
 *  [S-M4, 2026-11-29] Legacy direct-insert path HATA DIYA — order SIRF create_order()
 *                RPC se banta hai (server-side prices/coupon/stock/min-order check);
 *                blocked-check fail-closed hai; stock/coupon sirf server-side badalte hain.
 */
(function () {
  'use strict';

  const getDB = () => window.sb;

  // S-M4: _genOrderNumber hata diya — order number ab SIRF server-side
  // create_order() RPC banata hai (legacy path ke saath ye helper bhi gaya).

  // BUG FIX (Critical #3): Check if user is blocked before allowing order.
  // S-M4 FAIL-CLOSED: DB read fail ho (network/RLS) to throw karo — caller
  // (createOrder/createDraft) is error ko pakad kar order rok deta hai.
  // Sirf 'no rows' (PGRST116 = profile nahi) not-blocked hai.
  async function _checkUserBlocked(userId) {
    if (!userId) return false; // guest orders allowed
    const { data, error } = await getDB()
      .from('profiles')
      .select('is_blocked')
      .eq('id', userId)
      .single();
    if (error && error.code !== 'PGRST116') throw new Error('blocked-check failed');
    return data?.is_blocked === true;
  }

  // S-M4: _incrementCouponUsage hata diya — coupon used_count ab SIRF server-side
  // create_order() RPC badhata hai (legacy path ke saath ye client helper bhi gaya).

  // S-M4: _decrementStock hata diya — stock ab SIRF server-side create_order()
  // RPC (ya finalize_paid_order) kam karta hai. Client-side read-then-write
  // fallback race-prone tha (do orders ek saath stock negative kar sakte the).

  // S-M4: _legacyCreateOrder HATA DIYA (2026-11-29) — ye direct-insert path
  // client ke total/discount se order banata tha, bina server-side
  // price-recompute / coupon-validate / stock-check / min-order-check ke.
  // Ab create_order RPC missing ho to order FAIL hota hai (saaf error ke saath)
  // — bina check ke order kabhi nahi banta.

  /**
   * createOrder — REAL order (COD / Razorpay).
   * (Razorpay flow ke liye createDraft() use hota hai — neeche.)
   * SECURITY (audit follow-up, 2026-08-09): ab order SIRF create_order() RPC se
   * banta hai — server-side DB selling_price se subtotal recompute hota hai aur
   * coupon server-side validate hota hai. Client cart total/price tamper karne
   * par order reject ho jaata hai. (Pehle client direct orders/order_items
   * insert karta tha jisse koi bhi ₹1 ka order bana sakta tha.)
   *
   * @param {string|null} userId   null = guest order
   * @param {{
   *   cart, total, address, paymentMethod,
   *   promoCode?, discount?, latitude?, longitude?,
   *   distance_km?, delivery_charge?, delivery_status?,
   *   maps_link?, maps_nav_link?, location_accuracy?
   * }} opts
   * @returns {{ orderId, orderNumber } | null}
   */
  async function createOrder(userId, opts) {
    const { cart, address, paymentMethod, promoCode = null } = opts;

    if (!cart?.length) { console.error('[RKOrders] createOrder: empty cart'); return null; }

    // BUG FIX (Critical #3): Block check before anything else.
    // S-M4 fail-closed: blocked-check error par order roko (null = generic error).
    let isBlocked = false;
    try {
      isBlocked = await _checkUserBlocked(userId);
    } catch (e) {
      console.error('[RKOrders] createOrder: blocked check failed:', e.message);
      return null;
    }
    if (isBlocked) {
      console.warn('[RKOrders] createOrder: user is blocked');
      return { blocked: true }; // caller should show error to user
    }

    try {
      // SECURITY: server-side verified order creation (prices/coupon/stock sab DB side)
      const { data, error } = await getDB().rpc('create_order', {
        p_user_id        : userId || null,
        p_cart           : cart.map(i => ({ id: i.id, qty: i.qty, e: i.e || null, unit: i.unit || i.variant || null })),
        p_address        : {
          name    : address.name,
          phone   : address.phone,
          line1   : address.line1,
          line2   : address.line2 || '',
          // City kabhi hardcoded mat bharo — pehle khaali city par 'Prayagraj'
          // chala jaata tha (galat sheher order par). Checkout adhoora
          // address pehle hi rokta hai; yahan jo aaya wahi jaayega.
          city    : address.city || '',
          pincode : address.pincode || '',
        },
        p_payment_method : paymentMethod,
        p_promo_code     : promoCode || null,
        p_latitude       : opts.latitude ?? null,
        p_longitude      : opts.longitude ?? null,
        p_distance_km    : opts.distance_km ?? null,
        p_delivery_charge: opts.delivery_charge || 0,
        p_delivery_status: opts.delivery_status || 'unknown',
        p_maps_link      : opts.maps_link || null,
        p_maps_nav_link  : opts.maps_nav_link || null,
        p_location_accuracy: opts.location_accuracy ?? null,
        p_rewards_points : opts.rewardsPoints || 0,
      });

      if (error) {
        // S-M4: RPC missing hone par bhi legacy path NAHI chalega — bina server
        // validation ke order kabhi na bane. Saaf error wapas do.
        if (String(error.code) === '42883' || String(error.code) === 'PGRST202') {
          console.error('[RKOrders] create_order RPC missing — order blocked, run migration');
          return { error: 'Order system update pending hai — thodi der baad try karein.' };
        }
        // Server-side validation failed (price tamper, coupon invalid, stock,
        // minimum order...) — server ka message user ko dikhao (prefix hata kar).
        console.error('[RKOrders] createOrder (rpc):', error.message);
        return { error: String(error.message || '').replace(/^create_order:\s*/, '') || 'Order place nahi ho paya.' };
      }

      // Server-side computed amounts bhi return karo — caller (CheckoutForm)
      // inhe use karke client display ko server total se sync kar sakta hai
      // (DB price badal gayi ho to display mismatch na ho).
      return {
        orderId     : data.order_id,
        orderNumber : data.order_number,
        subtotal    : data.subtotal,
        discount    : data.discount,
        finalAmount : data.final_amount,
      };
    } catch (e) {
      console.error('[RKOrders] createOrder (rpc exception):', e.message);
      return null;
    }
  }

  /**
   * createDraft — Razorpay (online payment) ke liye DRAFT order.
   *
   * STATE MACHINE (supabase/migrations/20261018_payment_lifecycle.sql):
   *   status='pending_payment', payment_status='pending' → ye asar mein order
   *   NAHI hai: stock cut nahi hota, coupon use nahi hota, reward points burn
   *   nahi hote, cart clear nahi hota. Payment SUCCESS hone par hi server
   *   (finalize_paid_order — ACID transaction) ye sab karta hai.
   *
   * Payment cancel/fail hone par order row draft hi rehti hai (customer
   * history se hide) — retry par wahi draft reuse hota hai, duplicate rows nahi.
   *
   * @returns {{orderId, orderNumber, finalAmount, ...} | {migrationRequired:true} | null}
   */
  async function createDraft(userId, opts) {
    const { cart, address, paymentMethod = 'razorpay', promoCode = null } = opts;
    if (!cart?.length) { console.error('[RKOrders] createDraft: empty cart'); return null; }
    if (!userId) { console.error('[RKOrders] createDraft: login required'); return null; }

    // S-M4 fail-closed: blocked-check error par draft roko (null = generic error).
    let isBlocked = false;
    try {
      isBlocked = await _checkUserBlocked(userId);
    } catch (e) {
      console.error('[RKOrders] createDraft: blocked check failed:', e.message);
      return null;
    }
    if (isBlocked) { console.warn('[RKOrders] createDraft: user is blocked'); return { blocked: true }; }

    try {
      const { data, error } = await getDB().rpc('create_order_draft', {
        p_user_id        : userId,
        p_cart           : cart.map(i => ({ id: i.id, qty: i.qty, e: i.e || null, unit: i.unit || i.variant || null })),
        p_address        : {
          name    : address.name,
          phone   : address.phone,
          line1   : address.line1,
          line2   : address.line2 || '',
          // City kabhi hardcoded mat bharo — pehle khaali city par 'Prayagraj'
          // chala jaata tha (galat sheher order par). Checkout adhoora
          // address pehle hi rokta hai; yahan jo aaya wahi jaayega.
          city    : address.city || '',
          pincode : address.pincode || '',
        },
        p_payment_method : paymentMethod,
        p_promo_code     : promoCode || null,
        p_latitude       : opts.latitude ?? null,
        p_longitude      : opts.longitude ?? null,
        p_distance_km    : opts.distance_km ?? null,
        p_delivery_charge: opts.delivery_charge || 0,
        p_delivery_status: opts.delivery_status || 'unknown',
        p_maps_link      : opts.maps_link || null,
        p_maps_nav_link  : opts.maps_nav_link || null,
        p_location_accuracy: opts.location_accuracy ?? null,
        p_rewards_points : opts.rewardsPoints || 0,
      });

      if (error) {
        // Migration pending hai (function abhi DB me nahi) — fallback createOrder
        // BILKUL nahi chalayenge (wahi to stock-cut bug tha). Clear error do.
        if (String(error.code) === '42883' || String(error.code) === 'PGRST202') {
          console.error('[RKOrders] create_order_draft RPC missing — run supabase/migrations/20261018_payment_lifecycle.sql');
          return { migrationRequired: true };
        }
        console.error('[RKOrders] createDraft (rpc):', error.message);
        return { error: String(error.message || '').replace(/^create_order_draft:\s*/, '').replace(/^create_order:\s*/, '') || 'Order save nahi hua.' };
      }

      return {
        orderId      : data.order_id,
        orderNumber  : data.order_number,
        subtotal     : Number(data.subtotal),
        discount     : Number(data.discount),
        finalAmount  : Number(data.final_amount), // SERVER total — Razorpay amount isi se banna chahiye
        draft        : true,
      };
    } catch (e) {
      console.error('[RKOrders] createDraft (exception):', e.message);
      return null;
    }
  }

  async function loadOrderHistory(userId, limit = 20) {
    if (!userId) return [];
    const { data, error } = await getDB()
      .from('orders')
      // pending_payment drafts = abhi asli order nahi (payment pending) —
      // history me dikhakar customer confuse mat karo.
      .select('id, order_number, status, payment_method, final_amount, created_at')
      .neq('status', 'pending_payment')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) { console.error('[RKOrders] loadOrderHistory:', error.message); return []; }
    return data || [];
  }

  async function getOrderDetails(orderId) {
    if (!orderId) return null;
    const { data: order, error: oErr } = await getDB()
      .from('orders').select('*').eq('id', orderId).single();
    // Fetch fail ko khaali order mat mano — caller (reorder) isey stock-khatm
    // samajhkar jhootha "items stock mein nahi hain" bol deta tha.
    if (oErr) { console.error('[RKOrders] getOrderDetails:', oErr.message); return { error: true }; }
    const { data: items, error: iErr } = await getDB()
      .from('order_items').select('*').eq('order_id', orderId);
    if (iErr) { console.error('[RKOrders] getOrderDetails (items):', iErr.message); return { error: true }; }
    return { ...order, items: items || [] };
  }

  /**
   * Reorder / Buy Again — merge mode (modern grocery app pattern):
   * - Pehle clearCart() hota tha (user ka poora cart delete). Ab MERGE hota
   *   hai — existing cart items preserve, missing items add hote hain.
   * - Fresh price + is_active + stock_quantity DB se fetch (price kabhi stale
   *   nahi — BUG FIX High #5 preserved).
   * - Inactive / out-of-stock products skip, qty stock se capped.
   */
  async function reorder(orderId) {
    let order;
    try { order = await getOrderDetails(orderId); }
    catch (e) { console.error('[RKOrders] reorder:', e?.message); return { products: [], added: 0, skipped: 0, error: true }; }
    if (order?.error) return { products: [], added: 0, skipped: 0, error: true };
    if (!order?.items?.length) return { products: [], added: 0, skipped: 0 };

    const productIds = order.items.map(i => i.product_id).filter(Boolean);

    // Fetch current prices + stock from products table
    let freshPrices = {};
    if (productIds.length) {
      let freshProducts, freshError;
      try {
        ({ data: freshProducts, error: freshError } = await getDB()
          .from('products')
          .select('*,product_images(image_url,is_default,sort_order)')
          .in('id', productIds));
      } catch (e) { freshError = e; }
      // Fresh fetch fail par har item unavailable mankar jhootha stock
      // message aata tha — data aaya hi nahi, kuch add bhi mat karo.
      if (freshError) { console.error('[RKOrders] reorder (products):', freshError.message); return { products: [], added: 0, skipped: 0, error: true }; }

      (freshProducts || []).forEach(p => { freshPrices[p.id] = p; });
    }

    const products = order.items.map(i => {
      const fresh = freshPrices[i.product_id];
      // Multi-unit: saved order unit (i.unit) agar product ke units me match kare
      // to us variant ki fresh price/stock use karo — warna product-level default.
      // Sirf 2+ pack hon tabhi variant mana jaata hai (card/detail/wishlist ka
      // yahi niyam hai): ek hi pack ho to woh main product hi hai, variant line
      // (id::label) banane se card se add ki gayi line (sirf id) se alag dusri
      // cart line ban jaati thi aur card par quantity bhi nahi dikhti thi.
      const savedUnit = i.unit || '';
      const units = (fresh && Array.isArray(fresh.units))
        ? fresh.units.filter(u => u && u.label)
        : [];
      const unitMatch = units.length > 1
        ? units.find(u => String(u.label || '') === savedUnit)
        : null;
      const stock = unitMatch
        ? (typeof unitMatch.stock === 'number' ? unitMatch.stock : (fresh?.stock_quantity ?? 0))
        : (fresh ? (fresh.stock_quantity ?? 0) : 0);
      // Primary image (is_default first, warna sort_order) — cart drawer me image dikhe
      const imgs = (fresh?.product_images || []).slice().sort((a, b) => a.sort_order - b.sort_order);
      const img = (imgs.find(x => x.is_default) || imgs[0])?.image_url || null;
      return {
        id   : i.product_id,
        // Pack ka bind title/photo (card/detail jaisa) — warna cart mein
        // dusre pack ka naam/photo dikhta tha.
        name : (unitMatch && unitMatch.title) || fresh?.name || i.name,
        unit : unitMatch ? unitMatch.label : (fresh?.unit_value || i.unit),
        variant: unitMatch ? unitMatch.label : null,
        // Use fresh price — fall back to saved price only if product no longer in DB
        price: unitMatch ? unitMatch.price : (fresh?.selling_price ?? i.price),
        // Pack ka MRP na ho to main pack ka MRP mat lo (card/detail jaisa
        // niyam) — warna reorder par cart mein jhoothi/ulti bachat aati thi.
        old  : unitMatch ? (unitMatch.mrp ?? unitMatch.price ?? i.price ?? null) : (fresh?.original_price ?? i.old_price),
        e    : i.emoji,
        cat  : i.category,
        image: (unitMatch && unitMatch.image_url) || img,
        qty  : i.qty || 1,
        admin_only: !!(fresh && fresh.admin_only === true) || undefined,
        // Deleted/inactive/OOS/admin-only (role bina) = unavailable
        _unavailable: !fresh || !fresh.is_active || stock <= 0 ||
          (fresh.admin_only === true && window.__rkCanSeeAdminOnly !== true),
        _stock: stock,
      };
    });

    // Asal mein kitna add hua, caller ko batao — pehle caller bina dekhe
    // "Items cart mein add ho gaye!" bol deta tha, saare item band/khatm
    // hon tab bhi, aur home bhej deta tha khaali cart ke saath.
    let added = 0, skipped = 0;
    if (window.RKCart) {
      // Stock cap cart mein pehle se padi quantity ke upar lage — pehle
      // sirf order ki qty cap hoti thi, isliye cart mein pehle se stock
      // jitna pada ho to Buy Again uske upar aur jod deta tha aur
      // checkout par create_order stock se zyada qty reject karta tha.
      const inCartQty = {};
      const existing = window.RKCart.getCart ? window.RKCart.getCart() : [];
      for (const i of existing) {
        const key = i.k || (i.variant ? i.id + '::' + i.variant : i.id);
        inCartQty[key] = (inCartQty[key] || 0) + (i.qty || 1);
      }
      for (const p of products) {
        if (p._unavailable) { skipped++; continue; } // deleted / inactive / out-of-stock
        const key = p.variant ? p.id + '::' + p.variant : p.id;
        const room = Math.max(0, p._stock - (inCartQty[key] || 0));
        const qty = Math.min(p.qty, room);
        if (qty <= 0) { skipped++; continue; } // cart mein pehle se stock jitna hai
        // Partial qty (order 5, room 2) par kam hue 3 bhi skipped mein
        // gino — warna toast sirf "Items cart mein add ho gaye!" bolta
        // tha aur customer ko kam add hone ka pata hi nahi chalta tha.
        if (qty < p.qty) skipped += p.qty - qty;
        const { _unavailable, _stock, ...clean } = p; // helper props cart item me mat le jao
        for (let q = 0; q < qty; q++) {
          await window.RKCart.addToCart({ ...clean, k: key });
        }
        inCartQty[key] = (inCartQty[key] || 0) + qty;
        added += qty;
      }
    } else {
      skipped = products.length;
    }

    return { products, added, skipped };
  }

  window.RKOrders = {
    createOrder,
    createDraft,
    loadOrderHistory,
    getOrderDetails,
    reorder,
  };

})();