import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabaseClient';
import AuthLayout, { BrandBar, MsgBox, FeatureChips, escapeHtml } from './AuthLayout.jsx';
import { GoogleIcon, FacebookIcon, useSocialProviders, SOCIAL_DISABLED_MSG, signInWithProvider } from '../../lib/socialAuth.jsx';
import { normalizePhone } from '../../lib/helpers';

function getStrength(pw) {
  let s = 0;
  if (pw.length >= 6)  s++;
  if (pw.length >= 10) s++;
  if (/[A-Z]/.test(pw)) s++;
  if (/[0-9]/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}
const STR_COLORS = ['#E2E8F0','#E63946','#FF6B35','#FFB800','#1BA672','#0EA86A'];
const STR_LABELS = ['','Bahut kamzor','Kamzor','Theek hai','Achha','Bahut achha'];

export default function SignupPage() {
  const [firstName, setFirstName] = useState('');
  const [lastName,  setLastName]  = useState('');
  const [email,     setEmail]     = useState('');
  const [password,  setPassword]  = useState('');
  const [confirm,   setConfirm]   = useState('');
  const [phone,     setPhone]     = useState('');
  const [terms,     setTerms]     = useState(false);
  const [showPw1,   setShowPw1]   = useState(false);
  const [showPw2,   setShowPw2]   = useState(false);
  const [loading,   setLoading]   = useState(false);
  const [socialLoading, setSocialLoading] = useState(null); // 'google' | 'facebook' | null
  const [error,     setError]     = useState('');
  const [errField,  setErrField]  = useState(''); // kis field ki validation galti hai (aria-invalid ke liye)
  const [success,   setSuccess]   = useState('');
  const social = useSocialProviders();
  const [emailSent, setEmailSent] = useState(false);
  const strength = getStrength(password);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) window.location.href = 'index.html';
    });
  }, []);

  function friendly(err) {
    const m = err?.message || '';
    if (m.includes('User already registered') || m.includes('already registered'))
      return 'Yeh email pehle se registered hai! <a href="login.html">Login karein →</a>';
    if (m.includes('Password should be')) return 'Password kam se kam 6 characters ka hona chahiye.';
    if (m.includes('rate limit') || m.includes('Too many')) return 'Zyada try kiya. 1 minute baad dobara karein.';
    return m || 'Kuch error hua. Dobara try karein.';
  }

  async function handleSignup() {
    setError(''); setSuccess(''); setErrField('');
    if (!firstName.trim())          { setError('Pehla naam daalein!'); setErrField('firstName'); return; }
    if (!email || !email.includes('@')) { setError('Sahi email daalein!'); setErrField('email'); return; }
    if (password.length < 6)        { setError('Password kam se kam 6 characters ka hona chahiye!'); setErrField('password'); return; }
    if (password !== confirm)       { setError('Dono passwords match nahi kar rahe!'); setErrField('confirm'); return; }
    if (!terms)                     { setError('Terms & Conditions accept karein!'); setErrField('terms'); return; }
    const phone10 = normalizePhone(phone);
    if (phone.trim() && !/^[6-9]\d{9}$/.test(phone10)) { setError('Sahi 10-digit mobile number daalein!'); setErrField('phone'); return; }
    const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
    // Fix: referral link (?ref=CODE) se aaya code user_metadata mein — DB trigger
    // signup par hi referral register kar deta hai (real referral system).
    const refCode = new URLSearchParams(window.location.search).get('ref') || '';
    setLoading(true);
    const { data, error: err } = await supabase.auth.signUp({
      email, password,
      options: {
        data: { name: fullName, ...(phone10 ? { phone: phone10 } : {}), ...(refCode.trim() ? { referral_code: refCode.trim().toUpperCase() } : {}) },
        emailRedirectTo: window.location.origin + '/email-verified.html',
      },
    });
    setLoading(false);
    if (err) { setError(friendly(err)); return; }
    if (data.user && !data.session) { setEmailSent(true); return; }
    if (data.session) {
      setSuccess(`Welcome <b>${escapeHtml(fullName)}</b>! Account ban gaya <span aria-hidden="true">🎉</span> Redirect ho rahe hain…`);
      setTimeout(() => { window.location.href = 'index.html'; }, 1200);
    }
  }

  // Social (OAuth) signup — pehli baar login par account khud ban jayega.
  async function handleOAuth(provider) {
    setError(''); setSuccess(''); setErrField('');
    if (!social.ready) return; // preflight abhi chal raha hai
    if (!social[provider]) { setError(SOCIAL_DISABLED_MSG); return; }
    setSocialLoading(provider);
    const msg = await signInWithProvider(provider, window.location.origin + '/index.html');
    setSocialLoading(null);
    if (msg) setError(msg);
  }

  if (emailSent) {
    return (
      <AuthLayout>
        <BrandBar badge1="🎁 Roz naye deals" badge2="⚡ Free signup"/>
        <div className="glass-card">
          <div className="email-sent-wrap">
            <div className="email-sent-icon" aria-hidden="true">📧</div>
            <h1 className="email-sent-title">Email Verify Karein!</h1>
            <div className="email-sent-body">
              <b>{email}</b> par ek verification link bheja gaya hai.<br/>
              Link pe click karein, phir wapas aayein aur login karein.
            </div>
            <div className="email-badge"><span aria-hidden="true">📩</span> Inbox check karein (Spam bhi)</div>
            <button className="submit-btn" onClick={() => window.location.href = 'login.html'}>
              <span aria-hidden="true">🔑</span> Login Karo →
            </button>
          </div>
        </div>
        <div className="bottom-link">
          Pehle se account hai? <a href="login.html"><span aria-hidden="true">🔑</span> Login Karein →</a>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <BrandBar badge1="🎁 Roz naye deals" badge2="⚡ Free signup"/>

      <div className="illus-strip">
        {[['🥭','Fruits'],['🧈','Dairy'],['🫙','Masale'],['🍞','Bread'],['🥚','Eggs']].map(([e,l]) => (
          <div key={l} className="illus-item"><div className="illus-emoji" aria-hidden="true">{e}</div><div className="illus-label">{l}</div></div>
        ))}
      </div>

      <div className="glass-card">
        <div className="card-head">
          <div className="head-icon" aria-hidden="true">✨</div>
          <h1 className="card-title">Account Banayein</h1>
          <div className="card-subtitle">Bilkul free • 30 seconds mein ready<br/>Jaldi order karo — 20-55 minute delivery</div>
        </div>

        <div className="delivery-badge">
          <div className="db-icon" aria-hidden="true">🚴</div>
          <div>
            <div className="db-title">20–55 Minute Delivery!</div>
            <div className="db-sub">Signup karo, order karo — hum ghar pahuncha denge</div>
          </div>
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
        <div className="social-note">Google ya Facebook se 1-tap signup • Koi password nahi chahiye</div>

        <div className="divider">
          <div className="divider-line"/><div className="divider-text">ya email se</div><div className="divider-line"/>
        </div>

        {error   && <MsgBox type="error"   html={error} id="auth-error"/>}
        {success && <MsgBox type="success" html={success}/>}

        <form onSubmit={e => { e.preventDefault(); handleSignup(); }}>
        <div className="field-row" style={{marginBottom:14}}>
          <div className="field-group" style={{marginBottom:0}}>
            <label className="field-label" htmlFor="su-first"><span aria-hidden="true">👤</span> Pehla Naam</label>
            <div className="field-wrap">
              <span className="field-icon" aria-hidden="true">🧑</span>
              <input className="field-input" type="text" autoComplete="given-name" autoCapitalize="words" enterKeyHint="next" id="su-first" name="firstName" placeholder="Rahul"
                value={firstName} aria-invalid={errField==='firstName'?true:undefined} aria-describedby={errField==='firstName'?'auth-error':undefined} onChange={e => { setFirstName(e.target.value); if (errField==='firstName') setErrField(''); }}/>
            </div>
          </div>
          <div className="field-group" style={{marginBottom:0}}>
            <label className="field-label" htmlFor="su-last"><span aria-hidden="true">👤</span> Aakhri Naam</label>
            <div className="field-wrap">
              <span className="field-icon" aria-hidden="true">🧑</span>
              <input className="field-input" type="text" autoComplete="family-name" autoCapitalize="words" enterKeyHint="next" id="su-last" name="lastName" placeholder="Gupta"
                value={lastName} onChange={e => setLastName(e.target.value)}/>
            </div>
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="su-email"><span aria-hidden="true">📧</span> Email Address</label>
          <div className="field-wrap">
            <span className="field-icon" aria-hidden="true">✉️</span>
            <input className="field-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" id="su-email" name="email"
              placeholder="aapka@email.com" value={email} aria-invalid={errField==='email'?true:undefined} aria-describedby={errField==='email'?'auth-error':undefined} onChange={e => { setEmail(e.target.value); if (errField==='email') setErrField(''); }}/>
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="su-pass1"><span aria-hidden="true">🔒</span> Password</label>
          <div className="field-wrap">
            <span className="field-icon" aria-hidden="true">🔐</span>
            <input className="field-input" type={showPw1 ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" id="su-pass1" name="password"
              placeholder="Naya strong password" value={password} aria-invalid={errField==='password'?true:undefined} aria-describedby={errField==='password'?'auth-error':undefined} onChange={e => { setPassword(e.target.value); if (errField==='password') setErrField(''); }}
              style={{paddingRight:44}}/>
            <button className="pass-toggle" type="button" aria-label={showPw1 ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw1} onClick={() => setShowPw1(v => !v)}>
              <span aria-hidden="true">{showPw1 ? '🙈' : '👁️'}</span>
            </button>
          </div>
          {password && (
            <div className="strength-bar-wrap" style={{marginTop:7}} aria-hidden="true">
              {[1,2,3,4,5].map(i => (
                <div key={i} className="strength-seg"
                  style={{background: i <= strength ? STR_COLORS[strength] : '#E2E8F0'}}/>
              ))}
            </div>
          )}
          {password && (
            <div className="strength-label" role="status" aria-live="polite" aria-atomic="true" style={{color: STR_COLORS[strength]}}>
              <span style={{position:'absolute',width:1,height:1,padding:0,margin:-1,overflow:'hidden',clip:'rect(0,0,0,0)',whiteSpace:'nowrap',border:0}}>Password strength: </span>{STR_LABELS[strength]}
            </div>
          )}
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="su-pass2"><span aria-hidden="true">🔒</span> Password Confirm</label>
          <div className="field-wrap">
            <span className="field-icon" aria-hidden="true">✅</span>
            <input className="field-input" type={showPw2 ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" id="su-pass2" name="confirmPassword"
              placeholder="Wahi password dobara" value={confirm} aria-invalid={errField==='confirm'?true:undefined} aria-describedby={errField==='confirm'?'auth-error':undefined} onChange={e => { setConfirm(e.target.value); if (errField==='confirm') setErrField(''); }}
              style={{paddingRight:44}}/>
            <button className="pass-toggle" type="button" aria-label={showPw2 ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw2} onClick={() => setShowPw2(v => !v)}>
              <span aria-hidden="true">{showPw2 ? '🙈' : '👁️'}</span>
            </button>
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="su-phone"><span aria-hidden="true">📱</span> Mobile Number <span style={{fontSize:'.62rem',color:'#64748B',fontWeight:400}}>(optional)</span></label>
          <div className="field-wrap">
            <span className="field-icon" aria-hidden="true">📞</span>
            <input className="field-input" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" id="su-phone" name="phone"
              placeholder="9876543210" value={phone} aria-invalid={errField==='phone'?true:undefined} aria-describedby={errField==='phone'?'auth-error':undefined} onChange={e => { setPhone(e.target.value); if (errField==='phone') setErrField(''); }}/>
          </div>
        </div>

        <label className="check-row" style={{cursor:'pointer'}}>
          <input type="checkbox" className="check-box" checked={terms} aria-invalid={errField==='terms'?true:undefined} aria-describedby={errField==='terms'?'auth-error':undefined} onChange={e => { setTerms(e.target.checked); if (errField==='terms') setErrField(''); }}/>
          <span className="check-label">
            Main <a href="index.html#terms">Terms &amp; Conditions</a> aur{' '}
            <a href="index.html#privacy">Privacy Policy</a>{' '}
            se agree karta/karti hoon. WhatsApp updates bhi chahiye.
          </span>
        </label>

        <button className="submit-btn" type="submit" disabled={loading}>
          {loading ? <><span className="spinner" aria-hidden="true"/> Ek second…</> : <><span aria-hidden="true">🚀</span> Account Banao — Free!</>}
        </button>
        </form>

        <div className="secure-badge"><span aria-hidden="true">🔒</span> 256-bit SSL • Supabase Auth • Data safe hai</div>
      </div>

      <div className="bottom-link">
        Pehle se account hai? <a href="login.html"><span aria-hidden="true">🔑</span> Login Karein →</a>
      </div>

      <FeatureChips chips={[
        {icon:'🚴',label:'20-55 minute delivery'},
        {icon:'🚀',label:'Fast delivery'},
        {icon:'💳',label:'Online payment + COD'},
        {icon:'🛡️',label:'100% safe'},
      ]}/>
    </AuthLayout>
  );
}
