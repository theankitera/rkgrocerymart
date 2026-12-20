import { useState, useRef, useEffect } from 'react';
import { X, Mail, Lock, Eye, EyeOff, User as UserIcon, Phone, Loader2 } from 'lucide-react';
import { supabase, setRememberPreference } from '../lib/supabaseClient';
import { GoogleIcon, FacebookIcon, useSocialProviders, SOCIAL_DISABLED_MSG, signInWithProvider } from '../lib/socialAuth.jsx';
import { normalizePhone } from '../lib/helpers';

// ── Auth Modal (Module 7) ──────────────────────────────────────────────
// This REPLACES the primary login/signup entry point inside the SPA
// (header "Login" button, bottom-nav "Login"/"Account", and the
// "Login & Checkout" gate) with an in-place overlay instead of a full
// navigation to login.html/signup.html.
//
// IMPORTANT — backend untouched: every Supabase call here
// (signInWithPassword / signUp) and every validation rule / friendly
// error message is copied as-is from the original src/pages/auth/
// LoginPage.jsx and SignupPage.jsx. Only the layout changed from a
// full standalone page to a compact modal. The rk-grocery-website
// design reference's AuthModal uses a MOCKED phone+OTP flow — this app's
// real backend is email+password Supabase Auth, so that mock flow was
// NOT ported; the real auth mechanism was kept and only re-skinned.
//
// login.html / signup.html / forgot-password.html / reset-password.html
// are left fully intact and still work as direct-link fallbacks (e.g.
// account.html redirects unauthenticated visitors to login.html, and
// password-reset emails link to reset-password.html) — this module does
// not remove them, it only stops the SPA from navigating to them for the
// common in-app case.
//
// Once supabase.auth.signInWithPassword / signUp resolves with a session,
// the EXISTING onAuthStateChange listener in App.jsx (unchanged) picks up
// the new session and sets `user` — this modal just closes itself and lets
// that existing effect (incl. the rk_redirect→checkout logic) do the rest.

function getStrength(pw) {
  let s = 0;
  if (pw.length >= 6)  s++;
  if (pw.length >= 10) s++;
  if (/[A-Z]/.test(pw)) s++;
  if (/[0-9]/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}
const STR_COLORS = ['var(--border)','#E63946','#FF6B35','#FFB800','#1BA672','#0EA86A'];
const STR_LABELS = ['','Bahut kamzor','Kamzor','Theek hai','Achha','Bahut achha'];

function friendlyLogin(err) {
  const m = err?.message || '';
  if (m.includes('Invalid login credentials')) return 'Email ya password galat hai. Dobara try karein.';
  if (m.includes('Email not confirmed'))       return 'Pehle email verify karein. Inbox check karein.';
  if (m.includes('rate limit') || m.includes('Too many')) return 'Zyada try kiya. 1 minute baad dobara karein.';
  if (m.includes('network') || m.includes('fetch'))       return 'Network error. Internet check karein.';
  return m || 'Kuch error hua. Dobara try karein.';
}
function friendlySignup(err) {
  const m = err?.message || '';
  if (m.includes('User already registered') || m.includes('already registered'))
    return { text: 'Yeh email pehle se registered hai!', link: true };
  if (m.includes('Password should be')) return { text: 'Password kam se kam 6 characters ka hona chahiye.' };
  if (m.includes('rate limit') || m.includes('Too many')) return { text: 'Zyada try kiya. 1 minute baad dobara karein.' };
  return { text: m || 'Kuch error hua. Dobara try karein.' };
}

function FieldWrap({ icon: Icon, children }) {
  return (
    <div className="relative flex items-center">
      {/* Sajawati field icon: input ka aria-label matlab pehle se deta hai,
          bina aria-hidden ke kuch screen reader icon ko alag "image" bolte
          the (baaki sab lucide icon par ye pehle se hai). */}
      <Icon aria-hidden="true" size={16} className="absolute left-3 pointer-events-none" style={{ color: 'var(--gray)' }} />
      {children}
    </div>
  );
}
const inputCls = "w-full pl-9 pr-9 py-2.5 rounded-xl text-sm font-poppins outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]";
const inputStyle = { background: 'var(--light)', border: '1.5px solid var(--border)', color: 'var(--dark)' };

export default function AuthModal({ mode, onClose, onSwitchMode }) {
  // ── Login state ──
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw]     = useState(false);

  // ── Signup state ──
  const [firstName, setFirstName] = useState('');
  const [lastName,  setLastName]  = useState('');
  const [suEmail,   setSuEmail]   = useState('');
  const [suPassword,setSuPassword]= useState('');
  const [confirm,   setConfirm]   = useState('');
  const [phone,     setPhone]     = useState('');
  const [terms,     setTerms]     = useState(false);
  const [showPw1,   setShowPw1]   = useState(false);
  const [showPw2,   setShowPw2]   = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const strength = getStrength(suPassword);

  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState(null); // 'google' | 'facebook' | null
  const [error,   setError]   = useState(null); // string | {text,link}
  const [errField, setErrField] = useState(''); // kis field ki validation galti hai (aria-invalid ke liye)
  const fail = (field, msg) => { setErrField(field); setError(msg); };
  const [success, setSuccess] = useState('');
  const social = useSocialProviders();

  const isLogin = mode === 'login';

  async function handleLogin(e) {
    e?.preventDefault();
    setError(null); setSuccess(''); setErrField('');
    if (!email || !email.includes('@')) { fail('email', 'Sahi email address daalein!'); return; }
    if (!password)                       { fail('password', 'Password daalein!'); return; }
    // Fix: remember preference ab sach mein storage choose karta hai (dead rk_user key hata di)
    try { setRememberPreference(remember); } catch (e) {}
    setLoading(true);
    const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) {
      setError(friendlyLogin(err));
      setLoading(false);
      return;
    }
    setSuccess(<>Welcome back, {data.user?.user_metadata?.name || email.split('@')[0]}! <span aria-hidden="true">🎉</span></>);
    setLoading(false);
    setTimeout(() => onClose(), 700);
  }

  async function handleSignup(e) {
    e?.preventDefault();
    setError(null); setSuccess(''); setErrField('');
    if (!firstName.trim())              { fail('firstName', 'Pehla naam daalein!'); return; }
    if (!suEmail || !suEmail.includes('@')) { fail('suEmail', 'Sahi email daalein!'); return; }
    if (suPassword.length < 6)          { fail('suPassword', 'Password kam se kam 6 characters ka hona chahiye!'); return; }
    if (suPassword !== confirm)         { fail('confirm', 'Dono passwords match nahi kar rahe!'); return; }
    if (!terms)                         { fail('terms', 'Terms & Conditions accept karein!'); return; }
    const phone10 = normalizePhone(phone);
    if (phone.trim() && !/^[6-9]\d{9}$/.test(phone10)) { fail('phone', 'Sahi 10-digit mobile number daalein!'); return; }
    const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
    // Fix: referral link (?ref=CODE) user_metadata mein — DB trigger register karta hai
    const refCode = new URLSearchParams(window.location.search).get('ref') || '';
    setLoading(true);
    const { data, error: err } = await supabase.auth.signUp({
      email: suEmail, password: suPassword,
      options: {
        data: { name: fullName, ...(phone10 ? { phone: phone10 } : {}), ...(refCode.trim() ? { referral_code: refCode.trim().toUpperCase() } : {}) },
        emailRedirectTo: window.location.origin + '/email-verified.html',
      },
    });
    setLoading(false);
    if (err) { setError(friendlySignup(err)); return; }
    if (data.user && !data.session) { setEmailSent(true); return; }
    if (data.session) {
      setSuccess(<>Welcome {fullName}! Account ban gaya <span aria-hidden="true">🎉</span></>);
      setTimeout(() => onClose(), 700);
    }
  }

  // Social (OAuth) login/signup — browser redirect hoga, wapas aane par
  // App.jsx ka onAuthStateChange session utha lega (email flow jaisa hi).
  async function handleOAuth(provider) {
    setError(null); setSuccess(''); setErrField('');
    if (!social.ready) return; // preflight abhi chal raha hai
    if (!social[provider]) { setError(SOCIAL_DISABLED_MSG); return; }
    setSocialLoading(provider);
    const msg = await signInWithProvider(provider, window.location.origin + '/index.html');
    setSocialLoading(null);
    if (msg) setError(msg);
  }

  const switchTo = (m) => { setError(null); setSuccess(''); setErrField(''); setEmailSent(false); onSwitchMode(m); };

  // Scroll container ko mode change par top par le aao — signup form (lambi)
  // khulte hi user ko uski shuruaat dikhe, beech/bottom se nahi.
  const scrollRef = useRef(null);
  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: 0, left: 0 });
  }, [mode, emailSent]);

  // Esc se band karo; khulte hi pehle input par focus; Tab modal ke
  // andar hi ghume (focus trap) — keyboard users ke liye.
  useEffect(() => {
    const el = scrollRef.current;
    // Modal khula ho to peeche ki page scroll na ho.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // 'input,button' ek saath dhoondhne par document-order se pehla
    // match milta hai — modal mein sabse pehle Login/Signup tab button
    // hain, isliye focus hamesha Login tab par jaata tha (signup khulne
    // par bhi), pehle input par kabhi nahi. Input ko alag se pehle
    // dhoondho (login = email, signup = pehla naam); email-sent screen
    // par input nahi hota, wahan pehla button hi focus hoga.
    (el?.querySelector('input') || el?.querySelector('button'))?.focus();
    const h = e => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !el) return;
      const f = [...el.querySelectorAll('button,input,a[href],[tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled && n.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener('keydown', h);
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prevOverflow; };
  }, [mode]);

  return (
    <div className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.45)' }} role="dialog" aria-modal="true" aria-labelledby="auth-modal-title"
      onClick={onClose}>
      <div ref={scrollRef} className="w-full sm:max-w-sm max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl"
        style={{ background: 'var(--card-bg)' }} onClick={e => e.stopPropagation()}>

        {/* Login/Signup Tabs — signup hamesha ek tap door (mobile par bhi) */}
        <div className="grid grid-cols-2 gap-1.5 px-5 pt-4 pb-3 sticky top-0 z-10" style={{ background: 'var(--card-bg)', borderBottom: '1px solid var(--border)' }}>
          {/* aria-current: chuna hua view sirf rang/opacity se dikhta tha —
              screen reader ko pata hi nahi chalta tha ki abhi Login khula
              hai ya Signup (category filter wala hi pattern, toggle nahi
              hai kyunki dobara dabane se band nahi hota). Emoji sajawat
              hai, naam mein 'key Login' na aaye isliye aria-hidden. */}
          <button type="button" aria-current={isLogin?'true':undefined} onClick={() => switchTo('login')}
            className={`rounded-xl py-2 text-xs font-extrabold font-poppins transition-colors ${isLogin ? '' : 'opacity-60'}`}
            style={{ background: isLogin ? 'var(--primary-light)' : 'transparent', color: isLogin ? 'var(--primary-dark)' : 'var(--gray)' }}>
            <span aria-hidden="true">🔑</span> Login
          </button>
          <button type="button" aria-current={!isLogin?'true':undefined} onClick={() => switchTo('signup')}
            className={`rounded-xl py-2 text-xs font-extrabold font-poppins transition-colors ${!isLogin ? '' : 'opacity-60'}`}
            style={{ background: !isLogin ? 'var(--primary-light)' : 'transparent', color: !isLogin ? 'var(--primary-dark)' : 'var(--gray)' }}>
            <span aria-hidden="true">✨</span> Signup
          </button>
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg" style={{ background: 'var(--primary-light)' }} aria-hidden="true">
              {isLogin ? '🔑' : '✨'}
            </div>
            <h2 id="auth-modal-title" className="font-extrabold font-poppins text-sm m-0" style={{ color: 'var(--dark)' }}>
              {isLogin ? 'Wapas Aao!' : (emailSent ? 'Email Verify Karein!' : 'Account Banayein')}
            </h2>
          </div>
          <button onClick={onClose} aria-label="Band karein" className="relative w-8 h-8 rounded-full flex items-center justify-center after:absolute after:content-[''] after:-inset-1" style={{ color: 'var(--gray)' }}>
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        <div className="px-5 pt-4 pb-6">
          {error && (
            <div id="auth-modal-error" role="alert" className="flex items-start gap-2 rounded-xl px-3 py-2.5 mb-3 text-xs font-poppins font-semibold" style={{ background: 'var(--tint-red-bg)', color: 'var(--tint-red-text)' }}>
              <span aria-hidden="true">⚠️</span>
              <span>{typeof error === 'string' ? error : (
                <>{error.text} {error.link && <button type="button" onClick={() => switchTo('login')} className="underline font-bold">Login karein →</button>}</>
              )}</span>
            </div>
          )}
          {/* Success message ke aakhir wala sajawati emoji aria-hidden hai
              (setSuccess mein) — role=status ghoshna mein screen reader
              'party popper' bhi bolta tha, matlab text mein pehle se hai.
              Auth page (MsgBox html), newsletter error aur wishlist
              empty sub par bhi yahi. Dikhna bilkul waisa hi. */}
          {success && (
            <div role="status" className="flex items-center gap-2 rounded-xl px-3 py-2.5 mb-3 text-xs font-poppins font-semibold" style={{ background: 'var(--primary-light)', color: 'var(--primary-dark)' }}>
              <span aria-hidden="true">✅</span><span>{success}</span>
            </div>
          )}

          {/* ── LOGIN ── */}
          {isLogin && (
            <>
            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <button type="button" disabled={!!socialLoading || !social.ready} onClick={() => handleOAuth('google')}
                className="flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold font-poppins transition-all hover:-translate-y-px"
                style={{ background:'#fff', border:'1.5px solid var(--border)', color:'var(--dark)', opacity: (!social.ready || (socialLoading && socialLoading !== 'google')) ? .55 : 1, cursor: socialLoading ? 'wait' : 'pointer' }}>
                <GoogleIcon /> Google
              </button>
              <button type="button" disabled={!!socialLoading || !social.ready} onClick={() => handleOAuth('facebook')}
                className="flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold font-poppins transition-all hover:-translate-y-px"
                style={{ background:'#fff', border:'1.5px solid var(--border)', color:'var(--dark)', opacity: (!social.ready || (socialLoading && socialLoading !== 'facebook')) ? .55 : 1, cursor: socialLoading ? 'wait' : 'pointer' }}>
                <FacebookIcon /> Facebook
              </button>
            </div>
            <div className="flex items-center gap-3 mb-4">
              <div className="flex-1 h-px" style={{ background:'var(--border)' }} />
              <span className="text-[10px] font-poppins uppercase tracking-wide" style={{ color:'var(--gray)' }}>ya email se</span>
              <div className="flex-1 h-px" style={{ background:'var(--border)' }} />
            </div>
            <form onSubmit={handleLogin} className="space-y-3">
              <FieldWrap icon={Mail}>
                <input type="email" name="email" aria-label="Email address" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" placeholder="aapka@email.com"
                  value={email} onChange={e => { setEmail(e.target.value); if (errField==='email') setErrField(''); }} aria-invalid={errField==='email'?true:undefined} aria-describedby={errField==='email'?'auth-modal-error':undefined} className={inputCls} style={inputStyle} />
              </FieldWrap>
              <FieldWrap icon={Lock}>
                <input type={showPw ? 'text' : 'password'} name="password" aria-label="Password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" placeholder="Password"
                  value={password} onChange={e => { setPassword(e.target.value); if (errField==='password') setErrField(''); }} aria-invalid={errField==='password'?true:undefined} aria-describedby={errField==='password'?'auth-modal-error':undefined} className={inputCls} style={inputStyle} />
                <button type="button" aria-label={showPw ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw} onClick={() => setShowPw(v => !v)} className="absolute right-3" style={{ color: 'var(--gray)' }}>
                  {showPw ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
                </button>
              </FieldWrap>
              <div className="flex items-center justify-between text-xs font-poppins">
                <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--gray)' }}>
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                  Yaad rakhein
                </label>
                <a href="forgot-password.html" className="font-semibold" style={{ color: 'var(--primary)' }}>Bhool gaye?</a>
              </div>
              <button type="submit" disabled={loading}
                className="w-full text-white font-extrabold font-poppins rounded-2xl py-3 text-sm flex items-center justify-center gap-2"
                style={{ background: 'linear-gradient(135deg, var(--primary), var(--primary-dark))', color: 'var(--on-primary)' }}>
                {loading ? <><Loader2 aria-hidden="true" size={16} className="animate-spin" /> Ek second…</> : <><span aria-hidden="true">🔑</span> Login Karo</>}
              </button>
              <p className="text-center text-xs font-poppins" style={{ color: 'var(--gray)' }}>
                Naya account? <button type="button" onClick={() => switchTo('signup')} className="font-bold" style={{ color: 'var(--primary)' }}>Signup Karein →</button>
              </p>
            </form>
            </>
          )}

          {/* ── SIGNUP: email-sent confirmation ── */}
          {!isLogin && emailSent && (
            <div className="text-center py-2">
              <div className="text-4xl mb-3" aria-hidden="true">📧</div>
              <p className="text-sm font-poppins" style={{ color: 'var(--dark)' }}>
                <b>{suEmail}</b> par verification link bheja gaya hai.<br />Link pe click karke wapas login karein.
              </p>
              <button type="button" onClick={() => switchTo('login')}
                className="mt-4 w-full text-white font-extrabold font-poppins rounded-2xl py-3 text-sm"
                style={{ background: 'linear-gradient(135deg, var(--primary), var(--primary-dark))', color: 'var(--on-primary)' }}>
                <span aria-hidden="true">🔑</span> Login Karo →
              </button>
            </div>
          )}

          {/* ── SIGNUP: form ── */}
          {!isLogin && !emailSent && (
            <>
            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <button type="button" disabled={!!socialLoading || !social.ready} onClick={() => handleOAuth('google')}
                className="flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold font-poppins transition-all hover:-translate-y-px"
                style={{ background:'#fff', border:'1.5px solid var(--border)', color:'var(--dark)', opacity: (!social.ready || (socialLoading && socialLoading !== 'google')) ? .55 : 1, cursor: socialLoading ? 'wait' : 'pointer' }}>
                <GoogleIcon /> Google
              </button>
              <button type="button" disabled={!!socialLoading || !social.ready} onClick={() => handleOAuth('facebook')}
                className="flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold font-poppins transition-all hover:-translate-y-px"
                style={{ background:'#fff', border:'1.5px solid var(--border)', color:'var(--dark)', opacity: (!social.ready || (socialLoading && socialLoading !== 'facebook')) ? .55 : 1, cursor: socialLoading ? 'wait' : 'pointer' }}>
                <FacebookIcon /> Facebook
              </button>
            </div>
            <div className="flex items-center gap-3 mb-4">
              <div className="flex-1 h-px" style={{ background:'var(--border)' }} />
              <span className="text-[10px] font-poppins uppercase tracking-wide" style={{ color:'var(--gray)' }}>ya email se</span>
              <div className="flex-1 h-px" style={{ background:'var(--border)' }} />
            </div>
            <form onSubmit={handleSignup} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <FieldWrap icon={UserIcon}>
                  <input type="text" name="given-name" aria-label="Pehla naam" autoComplete="given-name" autoCapitalize="words" enterKeyHint="next" placeholder="Pehla naam"
                    value={firstName} onChange={e => { setFirstName(e.target.value); if (errField==='firstName') setErrField(''); }} aria-invalid={errField==='firstName'?true:undefined} aria-describedby={errField==='firstName'?'auth-modal-error':undefined} className={inputCls.replace('pr-9','pr-3')} style={inputStyle} />
                </FieldWrap>
                <FieldWrap icon={UserIcon}>
                  <input type="text" name="family-name" aria-label="Aakhri naam" autoComplete="family-name" autoCapitalize="words" enterKeyHint="next" placeholder="Aakhri naam"
                    value={lastName} onChange={e => setLastName(e.target.value)} className={inputCls.replace('pr-9','pr-3')} style={inputStyle} />
                </FieldWrap>
              </div>
              <FieldWrap icon={Mail}>
                <input type="email" name="email" aria-label="Email address" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" placeholder="aapka@email.com"
                  value={suEmail} onChange={e => { setSuEmail(e.target.value); if (errField==='suEmail') setErrField(''); }} aria-invalid={errField==='suEmail'?true:undefined} aria-describedby={errField==='suEmail'?'auth-modal-error':undefined} className={inputCls.replace('pr-9','pr-3')} style={inputStyle} />
              </FieldWrap>
              <div>
                <FieldWrap icon={Lock}>
                  <input type={showPw1 ? 'text' : 'password'} name="new-password" aria-label="Naya strong password" autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" placeholder="Naya strong password"
                    value={suPassword} onChange={e => { setSuPassword(e.target.value); if (errField==='suPassword') setErrField(''); }} aria-invalid={errField==='suPassword'?true:undefined} aria-describedby={errField==='suPassword'?'auth-modal-error':undefined} className={inputCls} style={inputStyle} />
                  <button type="button" aria-label={showPw1 ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw1} onClick={() => setShowPw1(v => !v)} className="absolute right-3" style={{ color: 'var(--gray)' }}>
                    {showPw1 ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
                  </button>
                </FieldWrap>
                {/* Strength bars sirf dikhawa hain (aria-hidden); asal
                    jaankari neeche wala label hai jo role=status se
                    strength badalte hi screen reader ko sunai deta hai —
                    pehle sirf rang/text badalta tha, SR customer ko
                    password kitna mazboot hai pata hi nahi chalta tha. */}
                {suPassword && (
                  <div className="flex gap-1 mt-1.5" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map(i => (
                      <div key={i} className="h-1 flex-1 rounded-full" style={{ background: i <= strength ? STR_COLORS[strength] : 'var(--border)' }} />
                    ))}
                  </div>
                )}
                {suPassword && <div role="status" aria-live="polite" aria-atomic="true" className="text-[10px] font-poppins font-semibold mt-1" style={{ color: STR_COLORS[strength] }}><span className="sr-only">Password strength: </span>{STR_LABELS[strength]}</div>}
              </div>
              <FieldWrap icon={Lock}>
                <input type={showPw2 ? 'text' : 'password'} name="confirm-password" aria-label="Password dobara" autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" placeholder="Password dobara"
                  value={confirm} onChange={e => { setConfirm(e.target.value); if (errField==='confirm') setErrField(''); }} aria-invalid={errField==='confirm'?true:undefined} aria-describedby={errField==='confirm'?'auth-modal-error':undefined} className={inputCls} style={inputStyle} />
                <button type="button" aria-label={showPw2 ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw2} onClick={() => setShowPw2(v => !v)} className="absolute right-3" style={{ color: 'var(--gray)' }}>
                  {showPw2 ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
                </button>
              </FieldWrap>
              <FieldWrap icon={Phone}>
                <input type="tel" name="phone" aria-label="Mobile number (optional)" inputMode="tel" autoComplete="tel" enterKeyHint="next" placeholder="Mobile (optional)"
                  value={phone} onChange={e => { setPhone(e.target.value); if (errField==='phone') setErrField(''); }} aria-invalid={errField==='phone'?true:undefined} aria-describedby={errField==='phone'?'auth-modal-error':undefined} className={inputCls.replace('pr-9','pr-3')} style={inputStyle} />
              </FieldWrap>
              <label className="flex items-start gap-2 cursor-pointer text-[11px] font-poppins" style={{ color: 'var(--gray)' }}>
                <input type="checkbox" checked={terms} onChange={e => { setTerms(e.target.checked); if (errField==='terms') setErrField(''); }} aria-invalid={errField==='terms'?true:undefined} aria-describedby={errField==='terms'?'auth-modal-error':undefined} className="mt-0.5" />
                <span>Main <a href="index.html#terms" style={{color:'var(--primary)',textDecoration:'underline'}}>Terms &amp; Conditions</a> aur <a href="index.html#privacy" style={{color:'var(--primary)',textDecoration:'underline'}}>Privacy Policy</a> se agree karta/karti hoon.</span>
              </label>
              <button type="submit" disabled={loading}
                className="w-full text-white font-extrabold font-poppins rounded-2xl py-3 text-sm flex items-center justify-center gap-2"
                style={{ background: 'linear-gradient(135deg, var(--primary), var(--primary-dark))', color: 'var(--on-primary)' }}>
                {loading ? <><Loader2 aria-hidden="true" size={16} className="animate-spin" /> Ek second…</> : <><span aria-hidden="true">🚀</span> Account Banao — Free!</>}
              </button>
              <p className="text-center text-xs font-poppins" style={{ color: 'var(--gray)' }}>
                Pehle se account hai? <button type="button" onClick={() => switchTo('login')} className="font-bold" style={{ color: 'var(--primary)' }}>Login Karein →</button>
              </p>
            </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
