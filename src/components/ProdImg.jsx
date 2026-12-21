import { useState } from 'react';
import { cloudinaryThumb } from '../lib/cloudinaryThumb';

// thumbWidth: Cloudinary photo ki chhoti copy maangne ke liye (card par
// ~170px dikhne wali photo poori 1200×1200 utarti thi). Default 480 card
// ke retina size ke liye kaafi hai; detail ki badi photo caller 1080
// deta hai, thumbnail 160. Thumb fail ho to asal photo ek baar try hoti
// hai, woh bhi fail ho tabhi placeholder — photo kabhi bina wajah gayab
// nahi hogi. Non-Cloudinary URL par helper kuch nahi badalta.
export const ProdImg=({src,alt,style,className='',eager=false,thumbWidth=480})=>{
  // Error sirf usi photo ke liye yaad rakho jo fail hui thi: detail gallery
  // mein slide/unit badalne par src badal jaata hai, lekin purana boolean
  // error chipka rehta tha — ek tooti photo ke baad baaki sahi photos par
  // bhi "Photo nahi hai" dikhta rehta tha. Stage: 0=thumb, 1=asal photo,
  // 2=placeholder.
  const [err,setErr]=useState({src:null,stage:0});
  const stage=err.src===src?err.stage:0;
  const thumb=cloudinaryThumb(src,thumbWidth);
  // #33 fix: emoji fallback ki jagah saaf "Photo nahi hai" placeholder
  if(!src||stage>=2) return <div className={`w-full h-full flex flex-col items-center justify-center gap-1 ${className}`} style={{...style,background:'var(--photo-bg,#FFFFFF)'}}><span className="text-2xl" aria-hidden="true">🖼️</span><span className="text-[10px] font-semibold font-poppins" style={{color:'var(--muted)'}}>Photo nahi hai</span></div>;
  // eager sirf product-detail ki main photo ke liye: wo page ki sabse badi
  // dikhai dene wali image hai, lazy rakhne se photo der se aati thi.
  // Cards/thumbnails lazy hi rehte hain taaki list tez khule.
  // draggable={false}: desktop par detail gallery ka mouse drag-swipe
  // (ProductDetail ke onMouseDown/onMouseUp) native image-drag se mar
  // jaata tha — photo pakadkar kheenchne par browser ghost image utha
  // leta tha, mouseup container ko milta hi nahi tha, isliye swipe se
  // photo kabhi badalti hi nahi thi (arrow/thumbnail hi chalte the).
  // Card photo par bhi wahi ghost click-drag mein aata tha. Photo
  // kheenchkar kahin le jaana dukaan mein koi kaam ka nahi.
  return <img src={stage===0?thumb:src} alt={alt||''} width={600} height={600} draggable={false} loading={eager?'eager':'lazy'} fetchPriority={eager?'high':undefined} decoding="async" style={{boxSizing:'border-box',padding:'3%',background:'var(--photo-bg,#FFFFFF)',...style}} className={`w-full h-full object-contain ${className}`} onError={()=>setErr({src,stage:stage===0&&thumb!==src?1:2})}/>;
};

// Product photo ke alawa wali images (category/banner/ad/logo/cart thumb)
// ke liye: Admin ki di image URL toot jaaye (file delete/rename, host down)
// to browser ka toota-image icon + alt text dikhta tha, jabki bina image
// ke liye har jagah saaf fallback (emoji/gradient/placeholder) pehle se
// bana hai. Ab load fail par wahi fallback dikhta hai; logo jaisi jagah
// fallbackSrc (default RK logo) ek baar try hota hai, woh bhi fail ho to
// fallback (null = kuch nahi) — kabhi toota icon nahi. Error usi src ke
// liye yaad rehta hai, src badle (nayi settings/category) to nayi image
// phir try hoti hai.
// draggable default false: category rail/ad strip ko desktop par mouse se
// kheenchne par native ghost image uth jaati thi aur click-drag scroll/
// click mar jaata tha (ProdImg/banner par ye pehle se band tha, baaki
// category/ad/logo/cart/wishlist/avatar photo bachi thi). Dukaan ki photo
// kheenchkar kahin le jaana koi kaam ka nahi; chahiye ho to caller
// draggable={true} de sakta hai.
// decoding default async: zyadatar caller ye dete the, lekin logo/avatar
// wali jagah bachi thi — badi photo decode hote samay page ka baaki kaam
// (scroll/tap) ek pal atak sakta tha. ProdImg par ye pehle se hai.
// Caller chahe to decoding khud de sakta hai.
// thumbWidth opt-in hai: caller jitni badi photo dikhata hai uske hisaab
// se width de (cart 128, category 400, banner 1200) to Cloudinary chhoti
// copy bhejta hai; na de to asal URL hi jaata hai. Thumb fail ho to asal
// photo, phir fallbackSrc, phir fallback node — kram yahi rehta hai.
export const SafeImg=({src,fallbackSrc,fallback=null,draggable=false,decoding='async',thumbWidth,...props})=>{
  // stage usi src ke liye hai: sequence [thumb, asal, fallbackSrc] mein
  // index; src badle to stage apne aap 0 (nayi image phir try hogi);
  // sequence khatm ho to fallback node par rukta hai — loop nahi banta.
  // src hi na ho to pehle jaisa seedha fallback (fallbackSrc try nahi).
  const [err,setErr]=useState({src:null,stage:0});
  const stage=err.src===src?err.stage:0;
  if(!src)return fallback;
  const thumb=thumbWidth?cloudinaryThumb(src,thumbWidth):src;
  const seq=[thumb];
  if(thumb!==src)seq.push(src);
  if(fallbackSrc&&!seq.includes(fallbackSrc))seq.push(fallbackSrc);
  if(stage>=seq.length)return fallback;
  return <img src={seq[stage]} draggable={draggable} decoding={decoding} {...props} onError={()=>setErr({src,stage:stage+1})}/>;
};
