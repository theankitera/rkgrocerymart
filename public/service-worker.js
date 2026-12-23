/* ============================================
   RK GROCERY MART — SERVICE WORKER

   BUG FIX (Info #13): CACHE_VERSION ab auto-bump ke liye ready hai.
   Build step ya Vercel deployment script se ye value inject kar sakte ho.

   OPTION A (Recommended) — Build script se inject karo:
     package.json script mein add karo:
       "prebuild": "node scripts/bump-sw-version.js"
     scripts/bump-sw-version.js mein:
       const fs = require('fs');
       const sw = fs.readFileSync('service-worker.js', 'utf8');
       const ts = Date.now();
       fs.writeFileSync('service-worker.js', sw.replace(/CACHE_VERSION = "v\d+[^"]*"/, `CACHE_VERSION = "v${ts}"`));

   OPTION B — Deploy hook (Vercel):
     Vercel settings > Git > Deploy Hooks se ek webhook banao,
     jo deployment ke baad is file ko rewrite kare.

   OPTION C (Manual — current) — Har deploy par neeche ki line mein
     version number manually badhao. Ye simple hai par bhoolne par
     users purana cached version dekhte rahenge.

   Ab current version:
   ============================================ */
"use strict";

// IndexedDB action queue (sync-cart replay) — page ke saath shared module
importScripts("/js/sync-queue.js");

// BUG FIX (Info #13): Version string ab comments mein clearly marked hai.
// Har deploy par yahan ka number badhao agar OPTION C use kar rahe ho.
const CACHE_VERSION = "v1795704550861"; // ← 2026-08-13: fixes bundle (auth.css precache fix, offline page cleanup, etc.)
const CACHE_NAME = `rk-cache-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";

// Supabase REST replay ke liye (page ke against nahi — SW khud call karta hai)
const SUPABASE_URL = "https://fheewnarnocdzcvvshrj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_u5a41INjYZJ81r7QGCiLaQ_B3PxsTm9";

// offline.html jo kuch load karta hai woh sab yahan hona chahiye —
// pwa.js (update/install banner) aur favicon-32 pehle precache mein
// the hi nahi, isliye pehli baar aaya customer net jaane par offline
// page par bina banner aur bina tab-icon ke reh jaata tha (doosri
// baar wale ke paas stale-while-revalidate se cache ho jaata tha).
// pwa.js ka URL page par "/pwa.js?v=1" hai aur caches.match query
// samet milata hai, isliye precache mein bhi wahi poora URL hai.
const PRECACHE_URLS = [
  "/offline.html",
  "/manifest.json",
  "/css/auth.css",
  "/pwa.css",
  "/pwa.js?v=1",
  "/icons/favicon-32.png",
  // offline.html ab manifest/apple-touch-icon/favicon-16/ico bhi load
  // karta hai (manifest upar pehle se hai) — ye teeno bhi precache mein,
  // warna pehli baar aaya customer offline page se home-screen par
  // jode to icon net bina milta hi nahi.
  "/icons/apple-touch-icon.png",
  "/icons/favicon-16.png",
  "/icons/favicon.ico",
  "/icons/app-logo.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/rk-logo.svg",
  "/js/analytics.js",
  "/js/sync-queue.js",
  "/js/cart.js",
  "/js/orders.js",
  "/js/payment.js",
  "/js/profile.js",
];

// ── INSTALL ───────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)))
    )
  );
  // NOTE: skipWaiting() deliberately NOT called here.
  // pwa.js "Update available" banner user ko control deta hai.
});

// ── ACTIVATE — clean up old cache versions ────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Navigation Preload: page khulne par browser network request
      // service worker ke jaagne ke saath-saath hi bhej deta hai —
      // pehle worker boot hone tak request ruki rehti thi, isliye
      // har navigation par utni der faltu lagti thi (network-first
      // raasta waisa hi hai, sirf request pehle shuru ho jaati hai).
      // Jahan support nahi (Safari/Firefox ke kuch version) wahan
      // ye hissa chup-chaap chhod diya jaata hai.
      if (self.registration.navigationPreload) {
        try { await self.registration.navigationPreload.enable(); } catch (e) {}
      }
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("rk-cache-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      );
    })()
  );
  self.clients.claim();
});

// Page se force-activate trigger
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

// ── FETCH ──────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Supabase calls aur non-GET kabhi intercept nahi karo
  if (
    req.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    url.hostname.endsWith("supabase.co") ||
    url.hostname.endsWith("supabase.in")
  ) {
    return;
  }

  // Cross-origin (CDN, fonts) pass through
  if (url.origin !== self.location.origin) return;

  // Page navigations: network-first → cache → offline
  if (req.mode === "navigate") {
    event.respondWith(
      // Preload response mile to wahi istemal karo (request worker
      // jaagne se pehle hi chal padi thi); na mile ya fail ho to
      // aam fetch — bartav bilkul pehle jaisa.
      Promise.resolve()
        .then(() => event.preloadResponse)
        // Preload fail ho to seedha cache/offline par mat giro —
        // aam fetch ek baar aur koshish kare, woh bhi fail ho tabhi
        // neeche wala cache/offline raasta chalega.
        .catch(() => null)
        .then((preload) => preload || fetch(req))
        .then((res) => {
          // Sirf HTTP 200 navigation hi cache karo — 404/500 error page
          // cache ho gaya to user ko baar-baar wahi dikhega.
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) => cached || caches.match(OFFLINE_URL))
        )
    );
    return;
  }

  // Static assets: stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// ── PUSH NOTIFICATIONS ─────────────────────────
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = {};
  try { payload = event.data.json(); }
  catch (e) { payload = { title: "RK Grocery Mart", body: event.data.text() }; }
  // Kharab payload (null/string/number) par payload.title padhte hi exception
  // aata tha aur notification dikhta hi nahi tha — object na ho to default lo.
  if (!payload || typeof payload !== "object") payload = {};

  const title = payload.title || "RK Grocery Mart";
  const body = payload.body || "";
  // tag: ek hi khabar dobara aa jaaye (payment verify + webhook dono
  // ek saath notify kar dein) to phone par dusra notification jamne
  // aur dobara vibrate hone ke bajaye pehla hi chup-chaap badal
  // jaata hai (renotify default false). Body mein order number hota
  // hai, isliye alag order ki khabar ka tag alag banta hai aur woh
  // dabti nahi. Server aage kabhi apna tag bheje to wahi chalega.
  const tag = (typeof payload.tag === "string" && payload.tag)
    ? payload.tag.slice(0, 120)
    : `rk-${title}-${body}`.slice(0, 200);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-96.png",
      vibrate: [200, 100, 200],
      tag,
      data: payload.url || "/index.html",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Notification ke data wala URL sirf apni site ka ho tabhi khule —
  // bahari URL aa jaaye (galat/kharab payload) to click customer ko
  // dusri site par le jaata tha, kyunki neeche wala openWindow bina
  // jaanch ke wahi URL kholta tha. Bahari/galat URL par home khulta hai.
  let url = "/index.html";
  try {
    const parsed = new URL(event.notification.data || "/index.html", self.location.origin);
    if (parsed.origin === self.location.origin) url = parsed.href;
  } catch (e) { /* galat URL — home hi khulega */ }
  event.waitUntil((async () => {
    // Site pehle se khuli ho to naya tab mat kholo — wahi tab focus karke
    // notification wale page par le jao (har tap par duplicate tab banta tha).
    try {
      const target = new URL(url, self.location.origin);
      if (target.origin === self.location.origin) {
        const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const win of wins) {
          if (new URL(win.url).origin !== self.location.origin) continue;
          if (win.url !== target.href) {
            try { await win.navigate(target.href); } catch (e) { /* navigate na ho to focus hi sahi */ }
          }
          try { return await win.focus(); } catch (e) { break; }
        }
      }
    } catch (e) { /* kuch bhi fail ho to neeche naya window khulega */ }
    return self.clients.openWindow(url);
  })());
});

// ── BACKGROUND SYNC (offline cart actions replay) ────────────────────
// cart.js offline hone par upsert/delete/clear actions ko IndexedDB queue
// (RKSyncQueue, tag: 'sync-cart') mein daalta hai aur sync register karta
// hai. Connection wapas aate hi browser ye event fire karta hai — yahan
// queue ko Supabase REST se replay karte hain (SW khud fetch karta hai,
// isliye page ke supabase client ki zaroorat nahi).
//
// Idempotent: upsert (merge-duplicates), delete, clear — page ka flushQueue
// bhi concurrently chal sakta hai, koi harm nahi.
async function replayCartSync() {
  try {
    if (!self.RKSyncQueue) return;
    const entries = await self.RKSyncQueue.list("sync-cart");
    if (!entries.length) return;

    for (const entry of entries) {
      const p = entry.payload || {};
      if (!p.token || !p.userId) {
        await self.RKSyncQueue.remove(entry.id); // replay impossible — drop
        continue;
      }
      const headers = {
        apikey: SUPABASE_ANON_KEY,
        Authorization: "Bearer " + p.token,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      };
      let res;
      try {
        if (p.type === "upsert" && p.item) {
          const it = p.item;
          res = await fetch(
            SUPABASE_URL + "/rest/v1/cart_items?on_conflict=user_id,product_id,variant",
            {
              method: "POST",
              headers: Object.assign({}, headers, { Prefer: "resolution=merge-duplicates,return=minimal" }),
              body: JSON.stringify([{
                user_id: p.userId,
                product_id: it.id,
                name: it.name,
                unit: it.unit,
                price: it.price,
                old_price: it.old || null,
                emoji: it.e,
                category: it.cat,
                bg_color: it.bg || null,
                qty: it.qty,
                image: it.image || null,
                variant: it.variant || "",
                updated_at: new Date().toISOString(),
              }]),
            }
          );
        } else if (p.type === "delete") {
          const q = new URLSearchParams({
            user_id: "eq." + p.userId,
            product_id: "eq." + p.productId,
            variant: "eq." + (p.variant || ""),
          });
          res = await fetch(SUPABASE_URL + "/rest/v1/cart_items?" + q.toString(), {
            method: "DELETE",
            headers: headers,
          });
        } else if (p.type === "clear") {
          res = await fetch(SUPABASE_URL + "/rest/v1/cart_items?user_id=eq." + p.userId, {
            method: "DELETE",
            headers: headers,
          });
        } else {
          await self.RKSyncQueue.remove(entry.id); // unknown type — drop
          continue;
        }

        if (res && res.ok) {
          await self.RKSyncQueue.remove(entry.id);
        } else if (res && (res.status === 401 || res.status === 403)) {
          // Token expire — drop nahi karte: page ka flushQueue fresh token ke
          // saath handle karega. Bas zyada retries par drop (queue bounded).
          const attempts = (p.attempts || 0) + 1;
          if (attempts > 5) await self.RKSyncQueue.remove(entry.id);
          else await self.RKSyncQueue.update(entry.id, { attempts: attempts });
        }
        // Network error / other 4xx: queue mein rehne do — next sync retry karega
      } catch (e) {
        // network failure — queue mein rehne do
      }
    }
  } catch (e) {
    console.warn("[RKSW] sync-cart:", e.message);
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "sync-cart") {
    event.waitUntil(replayCartSync());
  }
});
