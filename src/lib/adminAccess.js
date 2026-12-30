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
export const isPetiProduct=p=>!!p&&/\b(peti|bori|box)\b/i.test(p.name||'');
// Peti/bori/box alag product bankar kahin na dikhe (user 2026-12-30):
// search, list, category, home — har jagah sirf usi item ke multi-unit
// ke andar, woh bhi sirf admin login par. Isliye visibleProducts peti
// row ko har listing se hata deta hai; mergePetiUnits use parent item
// ke units mein admin_only chip bankar jodta hai. Data DB mein alag
// Inactive/admin row hi rehta hai, isliye graahak ko API se bhi nahi
// milta (kharid jaisi raksha) — parent ke public units JSON mein peti
// kabhi save nahi hota, merge sirf admin ke browser mein hota hai.
export function visibleProducts(list){
  const arr=Array.isArray(list)?list:[];
  if(canSeeAdminOnly())return arr
    .filter(p=>!isPetiProduct(p)&&(p.is_active!==false||isAdminOnlyProduct(p)))
    .map(p=>(p.is_active===false&&isAdminOnlyProduct(p))?{...p,admin_only:true}:p);
  return arr.filter(p=>p.is_active!==false&&!isAdminOnlyProduct(p)&&!isPetiProduct(p));
}

// Peti kis parent item ki hai — naam ke niyam pehle (Maggi ke teen
// pack, Vim/Wheel/Ghadi ke size wale peti naam se hi pehchane jaate
// hain), phir aam token-milan. Parent na mile to peti kahin nahi
// dikhegi (alag card kabhi nahi) — Admin panel mein row waisi hi hai.
const PETI_PARENT_RULES=[
  [/parle/i,'Parle-G Biscuit'],
  [/maggi/i,'__MAGGI__'],
  [/amul\s*taaza/i,'Amul Taaza Toned Milk 200ml'],
  [/amul\s*dark\s*chocolate/i,'Amul Dark Chocolate 35g'],
  [/surf/i,'Surf Excel Sabun'],
  [/rin/i,'Rin Sabun'],
  [/vidisha/i,'Vidisha Sabun'],
  [/vim/i,'Vim Bar 200g'],
  [/wheel/i,'Wheel Active Detergent'],
  [/ghadi/i,'Ghadi Nirama'],
];
function petiParentName(peti){
  const name=String(peti&&peti.name||'');
  for(const [re,target] of PETI_PARENT_RULES){
    if(!re.test(name))continue;
    if(target==='__MAGGI__'){
      if(/₹\s*15|15\s*pack/i.test(name))return 'Maggi Noodles ₹15 Pack';
      if(/₹\s*5|5\s*pack/i.test(name))return 'Maggi Noodles ₹5 Pack';
      return 'Maggi Noodles';
    }
    return target;
  }
  return null;
}
const normName=s=>String(s||'').toLowerCase().replace(/[^a-z0-9₹]+/g,' ').trim();
function findPetiParent(products,peti){
  const target=petiParentName(peti);
  if(target){
    const hit=products.find(p=>normName(p.name)===normName(target));
    if(hit)return hit;
  }
  // Aam raasta: peti/box/bori/admin only/piece hatakar bache shabdon
  // ka sabse zyada milan wala active item.
  const words=new Set(normName(peti.name).split(' ').filter(w=>w&&!['peti','bori','box','admin','only','piece','pieces','pc','pcs','1'].includes(w)&&!/^\d+$/.test(w)));
  let best=null,bestScore=0;
  for(const p of products){
    if(isPetiProduct(p))continue;
    const pw=new Set(normName(p.name).split(' '));
    let score=0;for(const w of words)if(pw.has(w))score++;
    if(score>bestScore){bestScore=score;best=p;}
  }
  return bestScore>=2?best:null;
}
// Chip ka label peti ke naam se, pc ginti saaf dikhe (user
// 2026-12-30): "1 Peti — 144 pc 🔒", "1 Peti — 30 pc 🔒" jaisa.
// Ginti naam, unit_value ya description — jahan bhi "144 pc /
// 30 piece" likha ho wahan se lo; bracket ho ya na ho, chalega.
function petiPcCount(peti){
  const hay=`${peti.name||''} ${peti.unit_value||''} ${peti.description||''}`;
  const count=hay.match(/(\d+)\s*(?:pc|pcs|piece|pieces)\b/i)
    ||hay.match(/(?:peti|bori|box)\D{0,12}?(\d+)\s*(?:packets?|packs?)\b/i);
  return count?Number(count[1]):null;
}
function petiUnitLabel(peti){
  const name=String(peti.name||'');
  const kind=/\bbori\b/i.test(name)?'Bori':/\bbox\b/i.test(name)?'Box':'Peti';
  const count=petiPcCount(peti);
  const size=name.match(/(\d+(?:\.\d+)?\s*(?:kg|g|gm|ml|l))\s*(?:peti|bori|box)/i);
  const base=size?`${size[1].replace(/\s+/g,'')} ${kind}`:`1 ${kind}`;
  return count?`${base} — ${count} pc 🔒`:`${base} 🔒`;
}
// Chip par print MRP per pc dikhe, poori bori ka MRP nahi (user
// 2026-12-30, jaise Wheel 1kg print ₹93 tha). DB mein peti ka
// original_price poori peti ka hai (Maggi ₹15 peti ₹1,440), isliye
// pc ginti se bhaag dekar per pc print nikaalo. Kabhi original_price
// per pc hi bhara ho (poori peti ke selling rate se kam) to wahi
// print hai. Ginti na mile to parent ke usi size wale pack ka MRP.
// Sirf display badalta hai — selling rate/kharid data waisa hi.
function petiPrintMrpPerPc(peti,parent){
  const mrp=Number(peti.original_price??peti.selling_price);
  const price=Number(peti.selling_price);
  const count=petiPcCount(peti);
  if(Number.isFinite(mrp)&&mrp>0){
    if(count&&count>1&&mrp>=price)return Math.round((mrp/count)*100)/100;
    if(count&&count>1&&mrp<price)return mrp;
  }
  const size=String(peti.name||'').match(/(\d+(?:\.\d+)?\s*(?:kg|g|gm|ml|l))\s*(?:peti|bori|box)/i);
  const units=(parent&&Array.isArray(parent.units))?parent.units:[];
  const hit=size?units.find(u=>u&&u.label&&String(u.label).toLowerCase().replace(/\s+/g,'').includes(size[1].toLowerCase().replace(/\s+/g,''))):null;
  const pm=hit?Number(hit.mrp??hit.price):NaN;
  return Number.isFinite(pm)&&pm>0?pm:null;
}
export function mergePetiUnits(products,petiList){
  const arr=Array.isArray(products)?products:[];
  if(!canSeeAdminOnly()||!Array.isArray(petiList)||!petiList.length)return arr;
  const byParent=new Map();
  for(const peti of petiList){
    if(!isPetiProduct(peti))continue;
    const parent=findPetiParent(arr,peti);
    if(!parent)continue;
    if(!byParent.has(parent.id))byParent.set(parent.id,[]);
    const imgs=(peti.product_images||[]).slice().sort((a,b)=>(a.sort_order||0)-(b.sort_order||0));
    byParent.get(parent.id).push({
      label:petiUnitLabel(peti),
      title:String(peti.name||'').replace(/\s*admin only\s*$/i,'').trim(),
      price:peti.selling_price,
      mrp:peti.original_price??peti.selling_price,
      stock:typeof peti.stock_quantity==='number'?peti.stock_quantity:0,
      image_url:(imgs.find(i=>i.is_default)||imgs[0])?.image_url||peti.primary_image||null,
      admin_only:true,
      _printMrpPerPc:petiPrintMrpPerPc(peti,parent),
      _petiProductId:peti.id,
      _petiUnitLabel:peti.unit_value||'1 pack',
    });
  }
  if(!byParent.size)return arr;
  return arr.map(p=>{
    const extra=byParent.get(p.id);
    if(!extra||!extra.length)return p;
    const existing=(Array.isArray(p.units)?p.units:[]).filter(u=>u&&u.label&&!u.admin_only);
    // Parent ke apne units na hon to main pack upar wale fields se
    // banao (_main: cart line purani id wali hi rahe), phir peti chip.
    const base=existing.length?existing:[{
      label:p.unit_value||'1 pack',price:p.selling_price,
      mrp:p.original_price??p.selling_price,
      stock:typeof p.stock_quantity==='number'?p.stock_quantity:0,
      default:true,_main:true,
    }];
    const seen=new Set(base.map(u=>u.label));
    const add=extra.filter(u=>!seen.has(u.label));
    return add.length?{...p,units:[...base,...add]}:p;
  });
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
