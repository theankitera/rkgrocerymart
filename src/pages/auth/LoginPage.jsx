import { useState, useEffect } from 'react';
import { supabase, setRememberPreference } from '../../lib/supabaseClient';
import AuthLayout, { BrandBar, MsgBox, FeatureChips, escapeHtml } from './AuthLayout.jsx';
import { GoogleIcon, FacebookIcon, useSocialProviders, SOCIAL_DISABLED_MSG, signInWithProvider } from '../../lib/socialAuth.jsx';

export default function LoginPage() {
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw]     = useState(false);
  const [loading, setLoading]   = useState(false);
  const [socialLoading, setSocialLoading] = useState(null); // 'google' | 'facebook' | null
  const [error, setError]       = useState('');
  const [errField, setErrField] = useState(''); // kis field ki validation galti hai (aria-invalid ke liye)
  const [success, setSuccess]   = useState('');
  const [productCount, setProductCount] = useState(null);
  const social = useSocialProviders();

  // Honest marketing: "150+ products" hardcode nahi — real active product count
  // se chip banati hai (fail hone par bina number ke label dikhta hai).
  useEffect(() => {
    // Ginti mein admin-only product na aaye (customer ko woh dikhte hi
    // nahi) — column abhi na ho to purani count query par gir jao.
    supabase.from('products').select('id,admin_only').eq('is_active', true).limit(1000)
      .then(({ data, error }) => {
        if (!error && Array.isArray(data)) {
          setProductCount(data.filter(p => p.admin_only !== true).length);
          return;
        }
        supabase.from('products').select('id', { count: 'exact', head: true }).eq('is_active', true)
          .then(({ count }) => setProductCount(count));
      });
  }, []);

  // V4.1: support page redirects here with ?next=support.html so the user lands
  // back on the chat after logging in (default stays index.html).
  // SECURITY (open-redirect fix): sirf relative paths allow — ?next=https://evil.com
  // ya //evil.com se login ke baad bahar redirect nahi hoga (phishing risk bnd).
  const _nextRaw = new URLSearchParams(window.location.search).get('next') || 'index.html';
  // SECURITY (open-redirect fix): sirf relative paths allow — ?next=https://evil.com
  // ya //evil.com se login ke baad bahar redirect nahi hoga (phishing risk bnd).
  // 'account.html' jaise bare relative paths bhi allow hain — account.html par
  // login ke baad wapas account page par land hota hai (destination lost nahi).
  const next = (!_nextRaw.includes('://') && !_nextRaw.startsWith('//') && !_nextRaw.startsWith('\\')) ? _nextRaw : 'index.html';

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) window.location.href = next;
    });
  }, []);

  function friendly(err) {
    const m = err?.message || '';
    if (m.includes('Invalid login credentials')) return 'Email ya password galat hai. Dobara try karein.';
    if (m.includes('Email not confirmed'))       return 'Pehle email verify karein. Inbox check karein.';
    if (m.includes('rate limit') || m.includes('Too many')) return 'Zyada try kiya. 1 minute baad dobara karein.';
    if (m.includes('network') || m.includes('fetch'))       return 'Network error. Internet check karein.';
    return m || 'Kuch error hua. Dobara try karein.';
  }

  async function handleLogin(e) {
    e?.preventDefault();
    setError(''); setSuccess(''); setErrField('');
    if (!email || !email.includes('@')) { setError('Sahi email address daalein!'); setErrField('email'); return; }
    if (!password)                       { setError('Password daalein!'); setErrField('password'); return; }
    // Fix: remember preference ab sach mein storage choose karta hai (dead rk_user key hata di)
    try { setRememberPreference(remember); } catch(e) {}
    setLoading(true);
    const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) {
      setError(friendly(err));
      setLoading(false);
      return;
    }
    setSuccess(`Welcome back, <b>${escapeHtml(data.user?.user_metadata?.name || email.split('@')[0])}</b>! <span aria-hidden="true">🎉</span> Redirect ho rahe hain…`);
    setLoading(false);
    setTimeout(() => { window.location.href = next; }, 1200);
  }

  // Social (OAuth) login — browser redirect hoga, wapas aane par App.jsx ka
  // onAuthStateChange session utha lega (email login jaisa hi flow).
  async function handleOAuth(provider) {
    setError(''); setSuccess(''); setErrField('');
    if (!social.ready) return; // preflight abhi chal raha hai — raw error page se bachne ke liye ruko
    if (!social[provider]) { setError(SOCIAL_DISABLED_MSG); return; }
    setSocialLoading(provider);
    // new URL() — next '/support.html' ho ya 'index.html', dono sahi resolve hote hain
    const msg = await signInWithProvider(provider, new URL(next, window.location.origin).href);
    setSocialLoading(null);
    if (msg) setError(msg);
  }

  return (
    <AuthLayout>
      <BrandBar badge1="⚡ Fast delivery" badge2="🔒 100% Secure"/>

      <div className="illus-strip">
        {[['🥦','Sabzi'],['🥛','Dairy'],['🌾','Atta'],['🍿','Snacks'],['🥤','Drinks']].map(([e,l]) => (
          <div key={l} className="illus-item"><div className="illus-emoji" aria-hidden="true">{e}</div><div className="illus-label">{l}</div></div>
        ))}
      </div>

      <div className="glass-card">
        <div className="card-head">
          <div className="head-icon" aria-hidden="true">🔑</div>
          <h1 className="card-title">Wapas Aao!</h1>
          <div className="card-subtitle">Apne account mein login karein<br/>aur grocery order karo</div>
        </div>

        <div className="social-grid">
          <button className="social-btn" onClick={() => handleOAuth('google')} disabled={!!socialLoading || !social.ready}
            style={{ opacity: (!social.ready || (socialLoading && socialLoading !== 'google')) ? .55 : 1, cursor: socialLoading ? 'wait' : 'pointer' }}>
            <span className="social-icon"><GoogleIcon/></span> Google
          </button>
          <button className="social-btn" onClick={() => handleOAuth('facebook')} disabled={!!socialLoading || !social.ready}
            style={{ opacity: (!social.ready || (socialLoading && socialLoading !== 'facebook')) ? .55 : 1, cursor: socialLoading ? 'wait' : 'pointer' }}>
            <span className="social-icon"><FacebookIcon/></span> Facebook
          </button>
        </div>
        <div className="social-note">Google ya Facebook se 1-tap login • Koi password nahi chahiye</div>

        <div className="divider">
          <div className="divider-line"/><div className="divider-text">ya email se</div><div className="divider-line"/>
        </div>

        {error   && <MsgBox type="error"   html={error} id="auth-error"/>}
        {success && <MsgBox type="success" html={success}/>}

        <form onSubmit={handleLogin}>
        <div className="field-group">
          <label className="field-label" htmlFor="login-email"><span aria-hidden="true">📧</span> Email Address</label>
          <div className="field-wrap">
            <span className="field-icon" aria-hidden="true">✉️</span>
            <input className="field-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" id="login-email" name="email"
              placeholder="aapka@email.com" value={email} aria-invalid={errField==='email'?true:undefined} aria-describedby={errField==='email'?'auth-error':undefined} onChange={e => { setEmail(e.target.value); if (errField==='email') setErrField(''); }}/>
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="login-password"><span aria-hidden="true">🔒</span> Password</label>
          <div className="field-wrap">
            <span className="field-icon" aria-hidden="true">🔐</span>
            <input className="field-input" type={showPw ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} id="login-password" name="password" enterKeyHint="go"
              placeholder="Apna password daalein" value={password} aria-invalid={errField==='password'?true:undefined} aria-describedby={errField==='password'?'auth-error':undefined} onChange={e => { setPassword(e.target.value); if (errField==='password') setErrField(''); }} style={{paddingRight:44}}/>
            <button className="pass-toggle" type="button" aria-label={showPw ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw} onClick={() => setShowPw(v => !v)}>
              <span aria-hidden="true">{showPw ? '🙈' : '👁️'}</span>
            </button>
          </div>
        </div>

        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:18,marginTop:-2}}>
          <label className="check-row" style={{marginBottom:0,cursor:'pointer'}}>
            <input type="checkbox" className="check-box" checked={remember} onChange={e => setRemember(e.target.checked)}/>
            <span className="check-label" style={{fontSize:'.74rem',color:'#64748B'}}>Yaad rakhein (30 din)</span>
          </label>
          <div className="forgot-link" style={{margin:0}}>
            <a href="forgot-password.html"><span aria-hidden="true">🔄</span> Bhool gaye?</a>
          </div>
        </div>

        <button className="submit-btn" type="submit" disabled={loading}>
          {loading ? <><span className="spinner" aria-hidden="true"/> Ek second…</> : <><span aria-hidden="true">🔑</span> Login Karo</>}
        </button>
        </form>

        <div className="secure-badge"><span aria-hidden="true">🔒</span> 256-bit SSL encrypted • Supabase Auth</div>
      </div>

      <div className="bottom-link">
        Naya account? <a href="signup.html"><span aria-hidden="true">✨</span> Abhi Signup Karein →</a>
      </div>

      <FeatureChips chips={[
        {icon:'🚀',label:'Fast delivery'},
        {icon:'💳',label:'Online payment + COD'},
        {icon:'🛡️',label:'Secure login'},
        {icon:'📦',label:productCount ? `${productCount}+ products` : 'Fresh groceries'},
      ]}/>
    </AuthLayout>
  );
}
