/* ============================================
   sync-queue.js — IndexedDB action queue
   (Page + Service Worker dono use karte hain)

   Page:  <script src="/js/sync-queue.js">  →  window.RKSyncQueue
   SW:    importScripts('/js/sync-queue.js') →  self.RKSyncQueue

   Use: offline hone par cart actions (upsert/delete/clear) yahan queue
   hote hain, online hote hi background sync (sync-cart) inhe replay
   karta hai. IndexedDB origin-scoped hai — localStorage ki tarah SW bhi
   ise padh sakta hai (page ke against nahi).
   ============================================ */
(function (root) {
  "use strict";

  var DB_NAME = "rk-sync";
  var DB_VERSION = 1;
  var STORE = "queue";
  var MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 din se purane entries auto-drop

  function open() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var store = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
          store.createIndex("byTag", "tag", { unique: false });
        }
      };
      req.onsuccess = function () {
        var db = req.result;
        // Dusra tab/SW naya version maange to ye connection use block na kare
        db.onversionchange = function () { db.close(); };
        resolve(db);
      };
      req.onerror = function () { reject(req.error); };
      // BUG FIX: onblocked nahi tha — dusri khuli connection upgrade roke to
      // promise kabhi settle hi nahi hota tha, aur cart.js ke await wale
      // raaste (queue/drop-stale/flush) hamesha atke rehte the. Ab reject
      // hota hai; saare caller try/catch mein hain, agla mauka phir try karega.
      req.onblocked = function () { reject(new Error("IndexedDB blocked")); };
    });
  }

  // Har kaam ke baad connection band karo — pehle har open() ek connection
  // khula chhod deta tha, jo aage ke version upgrade ko block kar sakta tha.
  function withDb(work) {
    return open().then(function (db) {
      return work(db).then(
        function (value) { db.close(); return value; },
        function (err) { db.close(); throw err; }
      );
    });
  }

  // BUG FIX: transactions mein onabort nahi tha — abort par (bina error
  // event ke) promise hang ho jaata tha. Ab abort bhi reject karta hai.
  function txFail(tx, reject) {
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error || new Error("IndexedDB transaction aborted")); };
  }

  function enqueue(tag, payload) {
    return withDb(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readwrite");
        var store = tx.objectStore(STORE);
        // Purge stale entries (queue growth bounded rakho)
        var purge = store.openCursor();
        purge.onsuccess = function () {
          var cursor = purge.result;
          if (cursor) {
            if (cursor.value.ts && Date.now() - cursor.value.ts > MAX_AGE_MS) cursor.delete();
            cursor["continue"]();
          }
        };
        store.add({ tag: tag, payload: payload, ts: Date.now() });
        tx.oncomplete = function () { resolve(); };
        txFail(tx, reject);
      });
    });
  }

  function list(tag) {
    return withDb(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readonly");
        var store = tx.objectStore(STORE);
        var req = store.index("byTag").getAll(tag);
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
        tx.onabort = function () { reject(tx.error || new Error("IndexedDB transaction aborted")); };
      });
    });
  }

  function remove(id) {
    return withDb(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = function () { resolve(); };
        txFail(tx, reject);
      });
    });
  }

  function update(id, patch) {
    return withDb(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readwrite");
        var store = tx.objectStore(STORE);
        var getReq = store.get(id);
        getReq.onsuccess = function () {
          var rec = getReq.result;
          if (rec) {
            rec.payload = Object.assign({}, rec.payload, patch);
            store.put(rec);
          }
        };
        tx.oncomplete = function () { resolve(); };
        txFail(tx, reject);
      });
    });
  }

  root.RKSyncQueue = {
    enqueue: enqueue,
    list: list,
    remove: remove,
    update: update,
  };
})(typeof self !== "undefined" ? self : this);
