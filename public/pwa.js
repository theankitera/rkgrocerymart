/* ============================================
   RK GROCERY MART — PWA.JS
   Service worker registration, install prompt,
   iOS "Add to Home Screen" fallback, and the
   update-available banner. Include pwa.css +
   this file on every page (after auth.js if
   present — fully independent of it either way).
   ============================================ */
(function () {
  "use strict";

  if (window.__RK_PWA_INITIALIZED__) return;
  window.__RK_PWA_INITIALIZED__ = true;

  var DISMISS_KEY = "rk_pwa_install_dismissed_until";
  var DISMISS_DAYS = 7;

  // ── tiny DOM helper ──
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  function isStandalone() {
    // Manifest ka display_override pehle "window-controls-overlay"
    // rakhta hai, isliye desktop par install ki hui app usi mode mein
    // khulti hai aur "(display-mode: standalone)" wahan match hi nahi
    // hota — sirf standalone dekhne par install ki hui app ke andar bhi
    // install banner/Get App wala raasta zinda rehta tha. Dono mode
    // manifest mein hain, isliye dono ko installed maano. Aam browser
    // tab mein dono match nahi hote, isliye wahan kuch nahi badalta.
    return (
      window.matchMedia(
        "(display-mode: standalone), (display-mode: window-controls-overlay)"
      ).matches || window.navigator.standalone === true
    );
  }

  function isIOS() {
    // iPadOS 13+ par Safari apne ko Mac batata hai (userAgent mein
    // "Macintosh", "iPad" nahi) — sirf userAgent wali jaanch par iPad
    // customer ko install banner kabhi aata hi nahi tha, aur Get App
    // dabane par use "Browser menu (⋮)" wala galat hint milta tha
    // (Safari mein ⋮ menu hota hi nahi; sahi raasta Share → Add to
    // Home Screen hai, jo neeche wali iOS sheet batati hai). Asal Mac
    // par touch points 0/1 hote hain, iPad par 5 — isliye MacIntel +
    // maxTouchPoints>1 ko bhi iOS maano. iPhone/purane iPad par
    // userAgent wali jaanch bilkul waisi hi chalti hai.
    var nav = window.navigator;
    return (
      (/iphone|ipad|ipod/i.test(nav.userAgent) && !window.MSStream) ||
      (nav.platform === "MacIntel" && nav.maxTouchPoints > 1)
    );
  }

  function isDismissed() {
    try {
      var until = parseInt(localStorage.getItem(DISMISS_KEY) || "0", 10);
      return Date.now() < until;
    } catch (e) {
      return false;
    }
  }

  function dismissForDays(days) {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + days * 24 * 60 * 60 * 1000));
    } catch (e) {}
  }

  // Update/install banner achanak DOM mein aa jaate the, koi live region
  // nahi tha — screen-reader customer ko pata hi nahi chalta tha ki naya
  // version ya install option aaya hai. Banner par hi role=status lagana
  // kaafi nahi (content ke saath DOM mein aane wala live region aksar
  // announce nahi hota), isliye pehle se khaali sr-only live region rakho
  // aur uska text baad mein badlo. Banner modal nahi hain, isliye focus
  // bilkul nahi chheen-te.
  function announce(message) {
    var region = document.getElementById("rkPwaAnnouncer");
    if (!region) {
      region = el("div", "");
      region.id = "rkPwaAnnouncer";
      region.setAttribute("role", "status");
      region.setAttribute("aria-live", "polite");
      region.style.cssText =
        "position:absolute;width:1px;height:1px;overflow:hidden;" +
        "clip:rect(0 0 0 0);white-space:nowrap;";
      document.body.appendChild(region);
    }
    region.textContent = "";
    setTimeout(function () {
      region.textContent = message;
    }, 50);
  }

  /* ========== SERVICE WORKER REGISTRATION ========== */
  var waitingWorker = null;
  // Reload sirf tab jab customer ne ISI tab mein "Refresh Karein" dabaya
  // ho. Pehle har controllerchange par page reload ho jaata tha: pehli
  // baar site khulne par service worker ke clients.claim() se bhi, aur
  // dusri tab mein Refresh dabane par is tab mein bhi — checkout par
  // address/coupon bharte customer ka page bina bole reload hokar form
  // saaf kar deta tha, "Baad mein" dabane ke baad bhi.
  var updateRequested = false;

  function showUpdateBanner() {
    if (document.getElementById("rkPwaUpdateBanner")) return;
    var banner = el(
      "div",
      "rk-pwa-update-banner",
      '<span><span aria-hidden="true">🔄</span> Naya version available hai</span>' +
        '<button class="rk-pwa-btn" id="rkPwaUpdateBtn">Refresh Karein</button>' +
        '<button class="rk-pwa-btn-ghost" id="rkPwaDismissBtn" aria-label="Baad mein">✕</button>'
    );
    banner.id = "rkPwaUpdateBanner";
    document.body.insertBefore(banner, document.body.firstChild);
    requestAnimationFrame(function () {
      banner.classList.add("rk-pwa-show");
    });
    document.getElementById("rkPwaUpdateBtn").addEventListener("click", function () {
      if (waitingWorker) {
        updateRequested = true;
        waitingWorker.postMessage("SKIP_WAITING");
      }
    });
    document.getElementById("rkPwaDismissBtn").addEventListener("click", function () {
      banner.remove();
    });
    announce("Naya version available hai. Refresh Karein button se update karein.");
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker
      .register("/service-worker.js")
      .then(function (reg) {
        // A worker already controls the page AND a new one is waiting —
        // covers the case where the update happened while this tab was
        // closed/backgrounded.
        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting;
          showUpdateBanner();
        }

        reg.addEventListener("updatefound", function () {
          var newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", function () {
            if (
              newWorker.state === "installed" &&
              navigator.serviceWorker.controller // i.e. not the very first install
            ) {
              waitingWorker = newWorker;
              showUpdateBanner();
            }
          });
        });

        // Check for an update whenever the tab regains focus, and every
        // few minutes while open — browsers only check on hard navigation
        // by default, this catches updates sooner.
        // reg.update() offline par reject hota hai — bina catch ke har
        // focus/5-minute par unhandled rejection aata tha.
        // 5-minute wala timer tab chhupa hone par bhi chalta tha, aur
        // offline/Data Saver par bhi network par service-worker file
        // jaanchta tha — chhupe tab mein update banner dikh bhi nahi
        // sakta, aur Data Saver wale customer ka bina-maanga data
        // kharch hota tha. Ab in haalaton mein jaanch rukti hai; tab
        // wapas dikhte hi neeche wala visibilitychange turant jaanch
        // kar deta hai, aur aam navigation par browser ki apni
        // update-jaanch waise hi chalti hai, isliye naya version
        // chhoot-ta nahi.
        function checkUpdate() {
          if (document.hidden || navigator.onLine === false) return;
          try {
            if (
              (navigator.connection && navigator.connection.saveData) ||
              (window.matchMedia &&
                window.matchMedia("(prefers-reduced-data: reduce)").matches)
            ) return;
          } catch (e) { /* jaanch fail ho to aam jaanch chalegi */ }
          try {
            var u = reg.update();
            if (u && u.catch) u.catch(function () {});
          } catch (e) { /* ignore */ }
        }
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") checkUpdate();
        });
        setInterval(checkUpdate, 5 * 60 * 1000);
      })
      .catch(function (err) {
        console.warn("[RKPWA] Service worker register failed:", err);
      });

    // Jab naya worker control le, page ek baar reload karo taaki fresh
    // assets aayein — lekin sirf tab jab customer ne isi tab mein
    // Refresh dabaya ho (upar updateRequested wala note). Dusri tab ka
    // update ya pehla install is tab ko reload nahi karega; naya version
    // agle navigation/refresh par apne aap aa jaayega.
    var reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!updateRequested || reloaded) return;
      reloaded = true;
      window.location.reload();
    });
  }

  /* ========== INSTALL PROMPT (Android/Chrome/Edge) ========== */
  var deferredPrompt = null;

  function showInstallBanner() {
    if (isStandalone() || isDismissed()) return;
    if (document.getElementById("rkPwaInstallBanner")) return;

    var banner = el(
      "div",
      "rk-pwa-install-banner",
      '<div class="rk-pwa-install-icon" aria-hidden="true">🛒</div>' +
        '<div class="rk-pwa-install-text">' +
        '<p class="rk-pwa-install-title">RK Grocery Mart App Install Karein</p>' +
        '<p class="rk-pwa-install-sub">Fast loading, offline access, home screen icon</p>' +
        "</div>" +
        '<div class="rk-pwa-install-actions">' +
        '<button class="rk-pwa-btn rk-pwa-btn-ghost" id="rkPwaInstallLater">Baad Mein</button>' +
        '<button class="rk-pwa-btn rk-pwa-btn-primary" id="rkPwaInstallNow">Install</button>' +
        "</div>"
    );
    banner.id = "rkPwaInstallBanner";
    document.body.appendChild(banner);

    // Mobile par actual sticky header ki height le kar banner uske theek
    // neeche rakho. Pehle ".header" class dhoondhi jaati thi, lekin unified
    // header ke baad woh class bachi hi nahi (home/support par <header>
    // element hai, account par data-rk-header wala topnav) — isliye naap
    // kabhi milta hi nahi tha aur banner pwa.css ke fixed 116px par atka
    // rehta tha: home par woh sticky header (~120px, search box samet) ke
    // neeche wale hisse ko dhaankta tha, aur support/account par header
    // (~58–64px) se ~50px neeche hawa mein latka dikhta tha. Header hi na
    // ho (auth/email-verified) to banner upar 12px par aayega, beech card
    // par nahi. Phone ghumane/resize par header ki height badal sakti hai,
    // isliye jagah dobara naap lo (desktop par CSS wala --header-h rule
    // hi chalta hai, inline top wahan saaf kar do).
    function positionInstallBanner() {
      var b = document.getElementById("rkPwaInstallBanner");
      if (!b) return;
      if (window.innerWidth >= 768) {
        b.style.top = "";
        return;
      }
      var header = document.querySelector("[data-rk-header], header");
      b.style.top = header ? (header.offsetHeight + 6) + "px" : "12px";
    }
    positionInstallBanner();
    if (!window.__RK_PWA_BANNER_RESIZE__) {
      window.__RK_PWA_BANNER_RESIZE__ = true;
      window.addEventListener("resize", positionInstallBanner);
    }

    requestAnimationFrame(function () {
      banner.classList.add("rk-pwa-show");
    });

    document.getElementById("rkPwaInstallLater").addEventListener("click", function () {
      dismissForDays(DISMISS_DAYS);
      hideInstallBanner();
    });
    document.getElementById("rkPwaInstallNow").addEventListener("click", function () {
      hideInstallBanner();
      if (isIOS()) {
        showIOSSheet();
        return;
      }
      if (!deferredPrompt) return;
      // beforeinstallprompt event sirf EK baar use hota hai — prompt()
      // se pehle hi reference saaf karo, warna dusri baar (banner ya
      // Get App button) wahi consumed event phir chalane par error
      // aata hai aur button dead lagta hai.
      var dp = deferredPrompt;
      deferredPrompt = null;
      try {
        var shown = dp.prompt();
        if (shown && shown.catch) shown.catch(function () {});
      } catch (e) { /* consumed prompt — chup-chaap chhodo */ }
    });
    announce("RK Grocery Mart App Install Karein. Install ya Baad Mein button chunein.");
  }

  function hideInstallBanner() {
    var b = document.getElementById("rkPwaInstallBanner");
    if (!b) return;
    b.classList.remove("rk-pwa-show");
    setTimeout(function () {
      b.remove();
    }, 320);
  }

  function showIOSSheet() {
    if (document.getElementById("rkPwaIosSheet")) return;
    // Sheet poori screen par modal jaisi khulti thi lekin role=dialog,
    // Escape, backdrop-click aur focus ka kuch nahi tha — keyboard/
    // screen-reader customer ko na dialog ka pata chalta tha, na band
    // karne ka aasan tareeka, aur Tab peeche ke page mein ghumta rehta
    // tha. Ab dialog semantics + Escape/backdrop se band + focus andar
    // (ek hi button hai, Tab wahi rukta hai) aur band hone par focus
    // wapas usi jagah jahan se sheet khuli thi.
    var previouslyFocused = document.activeElement;
    var sheet = el(
      "div",
      "rk-pwa-ios-sheet",
      '<div class="rk-pwa-ios-card" role="dialog" aria-modal="true" ' +
        'aria-labelledby="rkPwaIosTitle">' +
        '<h3 id="rkPwaIosTitle">Home Screen Par Add Karein</h3>' +
        '<p>Safari ke Share button <strong aria-hidden="true">⬆️</strong> par tap karein, phir ' +
        '<strong>"Add to Home Screen"</strong> chunein.</p>' +
        '<button class="rk-pwa-btn rk-pwa-btn-primary" id="rkPwaIosClose">Samajh Gaya</button>' +
        "</div>"
    );
    sheet.id = "rkPwaIosSheet";
    document.body.appendChild(sheet);
    requestAnimationFrame(function () {
      sheet.classList.add("rk-pwa-show");
    });
    var closeBtn = document.getElementById("rkPwaIosClose");
    function closeSheet() {
      document.removeEventListener("keydown", onKeydown, true);
      sheet.classList.remove("rk-pwa-show");
      setTimeout(function () {
        sheet.remove();
      }, 250);
      dismissForDays(DISMISS_DAYS);
      if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
    }
    function onKeydown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSheet();
      } else if (e.key === "Tab") {
        // Ek hi focusable button hai — Tab ko dialog ke andar hi rakho.
        e.preventDefault();
        closeBtn.focus();
      }
    }
    document.addEventListener("keydown", onKeydown, true);
    sheet.addEventListener("click", function (e) {
      if (e.target === sheet) closeSheet();
    });
    closeBtn.addEventListener("click", closeSheet);
    closeBtn.focus();
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    showInstallBanner();
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    hideInstallBanner();
    try { localStorage.removeItem(DISMISS_KEY); } catch (e) {}
  });

  // iOS never fires beforeinstallprompt — show our own banner after a
  // short delay if it's iOS Safari and not already installed/dismissed.
  function maybeShowIOSPrompt() {
    if (isIOS() && !isStandalone() && !isDismissed()) {
      setTimeout(showInstallBanner, 2500);
    }
  }

  /* ========== OFFLINE / ONLINE BANNER ========== */
  // Page khula ho aur beech mein net chala jaaye to customer ko koi
  // ishara nahi milta tha — offline.html sirf naye navigation par
  // aata hai. Khule page par Add/checkout dabane par ajeeb error ya
  // atki hui haalat dikhti thi aur customer samajhta tha site kharab
  // hai. Ab net jaate hi neeche ek pill banner aata hai ("Internet
  // band hai"), wapas aane par "Internet wapas aa gaya" dikhakar
  // khud hat jaata hai. Banner par tap nahi hota (pointer-events
  // none, CSS mein) isliye neeche ka button/nav kabhi nahi rukta,
  // aur screen-reader ko wahi announce() wala live region sunata
  // hai. offline.html par ye nahi lagta — wahan page khud yahi
  // baat bol raha hai.
  var netBannerTimer = null;
  var netWasOffline = false;
  function showNetBanner(online) {
    if (/offline\.html$/.test(window.location.pathname)) return;
    var banner = document.getElementById("rkPwaNetBanner");
    if (!banner) {
      banner = el("div", "rk-pwa-net-banner");
      banner.id = "rkPwaNetBanner";
      banner.setAttribute("aria-hidden", "true");
      document.body.appendChild(banner);
    }
    if (netBannerTimer) {
      clearTimeout(netBannerTimer);
      netBannerTimer = null;
    }
    banner.innerHTML = online
      ? '<span aria-hidden="true">✅</span> Internet wapas aa gaya'
      : '<span aria-hidden="true">📴</span> Internet band hai — connection wapas aate hi sab chalega';
    banner.classList.toggle("rk-pwa-net-online", !!online);
    // Dobara animation ke liye ek frame ruk kar show lagao.
    banner.classList.remove("rk-pwa-show");
    requestAnimationFrame(function () {
      banner.classList.add("rk-pwa-show");
    });
    announce(
      online
        ? "Internet wapas aa gaya."
        : "Internet band hai. Connection wapas aate hi sab chalega."
    );
    if (online) {
      netBannerTimer = setTimeout(function () {
        banner.classList.remove("rk-pwa-show");
        netBannerTimer = setTimeout(function () {
          banner.remove();
          netBannerTimer = null;
        }, 320);
      }, 3000);
    }
  }
  window.addEventListener("offline", function () {
    netWasOffline = true;
    showNetBanner(false);
  });
  window.addEventListener("online", function () {
    // Bina offline hue aaya online event (kuch browser page khulte
    // hi bhej dete hain) par "wapas aa gaya" bolna galat hoga.
    if (!netWasOffline) return;
    netWasOffline = false;
    showNetBanner(true);
  });
  // Page pehle se offline haalat mein khula ho (cache se) to bhi
  // banner dikhe; body abhi na bana ho to load par.
  if (navigator.onLine === false) {
    netWasOffline = true;
    if (document.body) showNetBanner(false);
    else
      window.addEventListener("load", function () {
        if (navigator.onLine === false) showNetBanner(false);
      });
  }

  /* ========== PUBLIC API ========== */
  window.RKPWA = {
    // returns true if a prompt/sheet was actually shown
    promptInstall: function () {
      if (deferredPrompt) {
        // Ek-baari event hai: pehle reference saaf karo taaki dusra
        // Get App tap consumed prompt par error na de — us par caller
        // (appDownload.js) ko false milega aur wo Add-to-Home-Screen
        // hint dikha dega. Install banner bhi hatao, warna uska
        // Install button bina prompt ke dead reh jaata tha.
        var dp = deferredPrompt;
        deferredPrompt = null;
        hideInstallBanner();
        try {
          var shown = dp.prompt();
          if (shown && shown.catch) shown.catch(function () {});
        } catch (e) {
          return false;
        }
        return true;
      }
      if (isIOS()) {
        showIOSSheet();
        return true;
      }
      return false;
    },
    isStandalone: isStandalone,
  };
  // alias for index.html compatibility
  window.RKPwa = window.RKPWA;

  /* ========== BOOT ========== */
  window.addEventListener("load", function () {
    registerSW();
    maybeShowIOSPrompt();
  });
})();
