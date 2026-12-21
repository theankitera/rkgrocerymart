// ── Cloudinary thumbnail URL helper ───────────────────────────────────────
// Product/category/banner photo Cloudinary par 1200×1200 jaisi badi file
// hai, lekin card par woh ~170px mein dikhti hai — har customer ke phone
// par poori badi photo (100KB+) utarti thi, isliye home list dheere
// bharti thi aur mobile data bhi barbaad hota tha. Ye helper sirf pakke
// Cloudinary upload URL par transformation lagata hai taaki Cloudinary
// khud chhoti, auto-quality/format (webp/avif) wali copy bheje — asal
// jaanch 2026-12-21: ek product photo 127KB se 17KB (w_480) ho gayi.
// Baaki har URL bilkul waisa hi wapas jaata hai jaisa aaya tha. Admin
// panel mein yahi helper pehle se hai (cloudinaryThumb.js), dono site
// ka vyavhaar ek jaisa rakha hai.
//
// Sirf ye shape badlega:
//   https://res.cloudinary.com/<cloud>/image/upload/v<digits>/<path>.jpg
//   → .../image/upload/c_limit,w_<width>,q_auto,f_auto/v<digits>/<path>.jpg
//
// In par haath NAHI lagega (unchanged wapas):
//   - pehle se transformation wala URL (upload/ ke baad v<digits> nahi hota)
//   - signed URL (upload/ ke baad s--...-- aata hai, v<digits> nahi)
//   - non-Cloudinary URL, ya http:// (sirf https://res.cloudinary.com)
//   - avif/gif/svg (sirf jpg/jpeg/png/webp) — gif animation, svg vector aur
//     avif ko chhedne se fayda nahi, nuksaan ho sakta hai
//   - bina version (v<digits>) wala ya extension bina wala URL
//   - width galat ho (0, negative, NaN, string) to bhi unchanged
//
// c_limit = original se bada kabhi nahi banega (upscale nahi), sirf
// width se zyada chaudi photo chhoti hogi. Query string (?...) ho to
// wo aakhir me waisi hi lagi rehti hai. Thumb load fail ho to caller
// (ProdImg/SafeImg) asal photo ek baar try karta hai.

const CLOUDINARY_UPLOAD_RE =
  /^(https:\/\/res\.cloudinary\.com\/[^/?#]+\/image\/upload\/)(v\d+\/[^?#]+\.(?:jpe?g|png|webp))([?#].*)?$/i;

export function cloudinaryThumb(src, width) {
  if (typeof src !== 'string' || !src) return src;
  // Sirf asal number width — '200' jaisi string ya true se w_1 ki 1px
  // thumb na bane. Callers hamesha number dete hain.
  if (typeof width !== 'number') return src;
  const w = Math.round(width);
  if (!Number.isFinite(w) || w <= 0) return src;
  const match = CLOUDINARY_UPLOAD_RE.exec(src);
  if (!match) return src;
  return `${match[1]}c_limit,w_${w},q_auto,f_auto/${match[2]}${match[3] || ''}`;
}

export default cloudinaryThumb;
