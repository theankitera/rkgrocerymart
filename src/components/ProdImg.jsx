import { useState } from 'react';

export const ProdImg=({src,alt,style,className='',eager=false})=>{
  // Error sirf usi photo ke liye yaad rakho jo fail hui thi: detail gallery
  // mein slide/unit badalne par src badal jaata hai, lekin purana boolean
  // error chipka rehta tha — ek tooti photo ke baad baaki sahi photos par
  // bhi "Photo nahi hai" dikhta rehta tha.
  const [errSrc,setErrSrc]=useState(null);
  // #33 fix: emoji fallback ki jagah saaf "Photo nahi hai" placeholder
  if(!src||errSrc===src) return <div className={`w-full h-full flex flex-col items-center justify-center gap-1 ${className}`} style={{...style,background:'var(--photo-bg,#FFFFFF)'}}><span className="text-2xl" aria-hidden="true">🖼️</span><span className="text-[10px] font-semibold font-poppins" style={{color:'var(--muted)'}}>Photo nahi hai</span></div>;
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
  return <img src={src} alt={alt||''} width={600} height={600} draggable={false} loading={eager?'eager':'lazy'} fetchPriority={eager?'high':undefined} decoding="async" style={{boxSizing:'border-box',padding:'3%',background:'var(--photo-bg,#FFFFFF)',...style}} className={`w-full h-full object-contain ${className}`} onError={()=>setErrSrc(src)}/>;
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
export const SafeImg=({src,fallbackSrc,fallback=null,draggable=false,decoding='async',...props})=>{
  // stage usi src ke liye hai: 0=asal image, 1=fallbackSrc, 2=fallback node.
  // src badle to stage apne aap 0 (nayi image phir try hogi); dono fail hon
  // to stage 2 par rukta hai — asal/fallback ke beech loop nahi banta.
  const [err,setErr]=useState({src:null,stage:0});
  const stage=err.src===src?err.stage:0;
  if(!src||stage>=2)return fallback;
  if(stage===1){
    if(!fallbackSrc||fallbackSrc===src)return fallback;
    return <img src={fallbackSrc} draggable={draggable} decoding={decoding} {...props} onError={()=>setErr({src,stage:2})}/>;
  }
  return <img src={src} draggable={draggable} decoding={decoding} {...props} onError={()=>setErr({src,stage:fallbackSrc&&fallbackSrc!==src?1:2})}/>;
};
