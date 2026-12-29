// Admin-only products (products.admin_only) — customer ko bilkul na dikhe,
// sirf super_admin/admin/manager role wale shop login ko dikhe (kharid
// price wala hi gate). Asal raksha database RLS hai (customer ko row
// milegi hi nahi); ye client filter dusri parat hai — RLS kabhi dheeli
// pad jaaye ya purana cache pada ho to bhi chhupa product screen par
// na aaye. Access App.jsx ka role check set karta hai; badalte hi event
// jaata hai taaki saare product hooks list taaza kar lein (login par
// chhupe product aayein, logout/customer login par turant hatein).
export const ADMIN_ONLY_ROLES=['super_admin','admin','manager'];
export const ADMIN_ACCESS_EVENT='rk-admin-access-change';

export function canSeeAdminOnly(){
  return typeof window!=='undefined'&&window.__rkCanSeeAdminOnly===true;
}

export function setAdminOnlyAccess(allowed){
  if(typeof window==='undefined')return;
  const next=allowed===true;
  if(window.__rkCanSeeAdminOnly===next)return;
  window.__rkCanSeeAdminOnly=next;
  try{window.dispatchEvent(new CustomEvent(ADMIN_ACCESS_EVENT,{detail:{allowed:next}}));}catch(_){}
}

export function onAdminAccessChange(cb){
  if(typeof window==='undefined')return()=>{};
  const handler=e=>cb(e.detail?.allowed===true);
  window.addEventListener(ADMIN_ACCESS_EVENT,handler);
  return()=>window.removeEventListener(ADMIN_ACCESS_EVENT,handler);
}

export const isAdminOnlyProduct=p=>!!p&&p.admin_only===true;

// Role wala login ho to list waisi hi; warna admin_only product hata do.
// Column abhi DB mein na ho to admin_only undefined rahega — kuch nahi
// hatega, purana behaviour bilkul waisa hi (select '*' isliye rakha hai).
// Peti/box product Inactive rakhe jaate hain taaki graahak ko na dikhein,
// par admin login par shop mein hi dikhne chahiye (kharid price ki tarah).
export const isPetiProduct=p=>!!p&&/\b(peti|box)\b/i.test(p.name||'');
export function visibleProducts(list){
  const arr=Array.isArray(list)?list:[];
  if(canSeeAdminOnly())return arr
    .filter(p=>p.is_active!==false||isAdminOnlyProduct(p)||isPetiProduct(p))
    .map(p=>(p.is_active===false&&(isAdminOnlyProduct(p)||isPetiProduct(p)))?{...p,admin_only:true}:p);
  return arr.filter(p=>p.is_active!==false&&!isAdminOnlyProduct(p));
}

export const isAdminOnlyCategory=c=>!!c&&c.admin_only===true;

// Category bhi admin-only ho sakti hai (jaise Pan Masala) — customer ko
// category hi na dikhe. Wahi niyam: role wala login ho to sab, warna
// admin_only category hata do. Column na ho to kuch nahi hatega.
export function visibleCategories(list){
  const arr=Array.isArray(list)?list:[];
  if(canSeeAdminOnly())return arr;
  return arr.filter(c=>!isAdminOnlyCategory(c));
}
