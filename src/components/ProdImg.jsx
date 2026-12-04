import { useState } from 'react';

export const ProdImg=({src,alt,style,className='',eager=false})=>{
  const [err,setErr]=useState(false);
  // #33 fix: emoji fallback ki jagah saaf "Photo nahi hai" placeholder
  if(!src||err) return <div className={`w-full h-full flex flex-col items-center justify-center gap-1 ${className}`} style={{...style,background:'var(--light)'}}><span className="text-2xl" aria-hidden="true">🖼️</span><span className="text-[10px] font-semibold font-poppins" style={{color:'var(--muted)'}}>Photo nahi hai</span></div>;
  // eager sirf product-detail ki main photo ke liye: wo page ki sabse badi
  // dikhai dene wali image hai, lazy rakhne se photo der se aati thi.
  // Cards/thumbnails lazy hi rehte hain taaki list tez khule.
  return <img src={src} alt={alt||''} width={600} height={600} loading={eager?'eager':'lazy'} fetchPriority={eager?'high':undefined} decoding="async" style={style} className={`w-full h-full object-cover ${className}`} onError={()=>setErr(true)}/>;
};
