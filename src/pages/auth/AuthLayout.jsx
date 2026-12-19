export default function AuthLayout({ children }) {
  return (
    <>
      <div className="auth-bg">
        <div className="grid-overlay"/>
        <div className="orb-3"/>
      </div>
      {/* Asal <main> landmark: shop/account/support/offline sab par main
          hai, sirf chaaron auth page (login/signup/forgot/reset) par koi
          landmark hi nahi tha — screen-reader customer landmark
          navigation se seedha form tak ja hi nahi sakta tha. Class wahi,
          auth.css class-selector hai, dikhna bilkul waisa hi. */}
      <main className="auth-page">
        <div className="auth-container">
          {children}
        </div>
      </main>
    </>
  );
}

export function BrandBar({ badge1, badge2 }) {
  return (
    <div className="brand-bar">
      <a href="index.html" className="brand-logo">
        <img src="/icons/rk-logo.svg" alt="" draggable={false} style={{width:46,height:46,borderRadius:14}}/>
        <div>
          <div className="brand-name">RK Grocery Mart</div>
          <div className="brand-tagline">Delivery in 5 minutes · ONLINE GROCERY</div>
        </div>
      </a>
      <div className="trust-badges">
        {/* Badge ka pehla hissa sajawati emoji hai — screen reader use
            naam se bolta tha ("locked Secure Reset"), matlab text mein
            pehle se hai. Sirf emoji aria-hidden, dikhna waisa hi. */}
        {[badge1, badge2].filter(Boolean).map((b, i) => {
          const sp = b.indexOf(' ');
          return sp > 0
            ? <div key={i} className="badge-item"><span aria-hidden="true">{b.slice(0, sp)}</span>{b.slice(sp)}</div>
            : <div key={i} className="badge-item">{b}</div>;
        })}
      </div>
    </div>
  );
}

// User-controlled text (jaise naam) ko HTML mein daalne se pehle escape
// karo — warna apne hi naam mein <script> likhkar self-XSS ho sakta hai.
export const escapeHtml = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

export function MsgBox({ type, html, id }) {
  if (!html) return null;
  return (
    <div id={id} className={`msg-box ${type}`} style={{display:'flex'}} role={type === 'error' ? 'alert' : 'status'}>
      <span className="msg-icon" aria-hidden="true">{type === 'error' ? '⚠️' : '✅'}</span>
      <span dangerouslySetInnerHTML={{__html: html}}/>
    </div>
  );
}

export function FeatureChips({ chips }) {
  return (
    <div className="features-row">
      {chips.map(c => (
        <div key={c.label} className="feat-chip">
          <span className="fc-icon" aria-hidden="true">{c.icon}</span> {c.label}
        </div>
      ))}
    </div>
  );
}
