/**
 * push.js — Web Push subscription registration
 * RK Grocery Mart
 *
 * Service worker ke pass already `push` + `notificationclick` handlers hain —
 * bas koi subscription register nahi karta tha (isliye web push kabhi kaam
 * nahi karta tha). Ye module subscription bana kar push_subscriptions table
 * mein save karta hai (admin baad mein unhe push bhej sakta hai).
 *
 * Public API (window.RKPush):
 *   isSupported() → boolean
 *   subscribe()   → PushSubscription (permission + register + subscribe)
 *   save(userId)  → upsert into push_subscriptions (endpoint unique)
 *   unsave(userId)→ delete row + unsubscribe browser-side
 */
(function () {
  'use strict';

  // Vite ke VITE_VAPID_PUBLIC_KEY se inject hota hai (public key browser-safe)
  //
  // BUG FIX (load order): pehle ye line IIFE ke run-time par capture ho jaati
  // thi. account.html me /js/push.js classic script (parse-time, pehle) load
  // hota hai, jabki window.__RK_PUSH_VAPID__ deferred React module (AccountPage)
  // baad me set karta hai — isliye VAPID_KEY hamesha '' rehta tha, subscribe()
  // hamesha 'VAPID key missing' throw karta tha aur Settings ka notification
  // toggle hamesha error deta tha. Ab key LAZY padhi jaati hai — use ke waqt.
  function getVapidKey() { return window.__RK_PUSH_VAPID__ || ''; }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  function getDB() { return window.sb || window.supabase; }

  async function subscribeInternal() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('Push not supported in this browser');
    }
    const VAPID_KEY = getVapidKey();
    if (!VAPID_KEY) throw new Error('VAPID key missing — push setup nahi hua');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    let created = false;
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_KEY),
      });
      created = true;
    }
    return { sub, created };
  }

  async function subscribe() {
    return (await subscribeInternal()).sub;
  }

  async function save(userId) {
    const { sub, created } = await subscribeInternal();
    const db = getDB();
    try {
      if (!db) throw new Error('Supabase client missing');
      const { error } = await db.from('push_subscriptions').upsert({
        user_id: userId,
        endpoint: sub.endpoint,
        keys: (sub.toJSON() && sub.toJSON().keys) || {},
        updated_at: new Date().toISOString(),
      }, { onConflict: 'endpoint' });
      if (error) throw error;
    } catch (err) {
      // DB mein save nahi hua to nayi browser subscription bhi wapas lo —
      // warna reload par toggle ON dikhega lekin push kabhi aayega nahi
      // (server ke paas endpoint hi nahi hai). Pehle se maujood subscription
      // ko haath nahi lagate, wo kisi aur account ki ho sakti hai.
      if (created) { try { await sub.unsubscribe(); } catch (_) { /* ignore */ } }
      throw err;
    }
    return true;
  }

  async function unsave(userId) {
    const db = getDB();
    let sub = null;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) sub = await reg.pushManager.getSubscription();
    } catch (_) { /* ignore */ }
    if (sub) {
      // BUG FIX: Supabase query builder par .catch() hota hi nahi (sirf
      // .then hai) — pehle yahan .catch lagane se TypeError aata tha,
      // unsubscribe tak code pahunchta hi nahi tha aur notification band
      // karna hamesha fail hota tha. Ab delete sahi se await hota hai;
      // delete fail ho jaye tab bhi browser unsubscribe rukta nahi —
      // bachi hui stale row agle push par 404/410 se saaf ho jaati hai
      // (api/_notify.js).
      if (db) {
        try { await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); }
        catch (_) { /* stale row baad mein saaf hogi */ }
      }
      // Unsubscribe asal mein fail ho to jhootha success mat do — UI
      // toggle ON hi rahega aur user dobara try kar sakega.
      let ok = true;
      try { ok = await sub.unsubscribe(); } catch (_) { ok = false; }
      if (ok === false) throw new Error('Notification band nahi hua — dobara try karein');
    }
    return true;
  }

  window.RKPush = {
    isSupported: () => ('serviceWorker' in navigator && 'PushManager' in window && !!getVapidKey()),
    subscribe,
    save,
    unsave,
  };
})();
