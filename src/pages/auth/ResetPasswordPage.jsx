import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabaseClient';
import AuthLayout, { BrandBar, MsgBox, FeatureChips } from './AuthLayout.jsx';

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

export default function ResetPasswordPage() {
  // 'checking' | 'form' | 'invalid' | 'done'
  const [state,    setState]   = useState('checking');
  const [newPass,  setNewPass] = useState('');
  const [confirm,  setConfirm] = useState('');
  const [showPw1,  setShowPw1] = useState(false);
  const [showPw2,  setShowPw2] = useState(false);
  const [loading,  setLoading] = useState(false);
  const [error,    setError]   = useState('');
  const [errField, setErrField] = useState(''); // kis field ki validation galti hai (aria-invalid ke liye)
  const strength = getStrength(newPass);

  useEffect(() => {
    // Check if Supabase already embedded an error in the URL
    const qp = new URLSearchParams(window.location.search);
    const hp = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const errCode = qp.get('error_code') || hp.get('error_code') || qp.get('error') || hp.get('error');
    if (errCode) { setState('invalid'); return; }

    let resolved = false;

    // Primary: listen for PASSWORD_RECOVERY auth event (works for both PKCE + legacy flows)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && !resolved) {
        resolved = true;
        try { history.replaceState(null, '', window.location.pathname); } catch(e) {}
        setState('form');
      }
    });

    // Fallback: if event already fired, check session directly after grace period
    const timer = setTimeout(async () => {
      if (resolved) return;
      const looksLike = hp.get('type') === 'recovery' || hp.has('access_token') || qp.has('code');
      if (looksLike) {
        const { data } = await supabase.auth.getSession();
        if (data?.session) {
          resolved = true;
          try { history.replaceState(null, '', window.location.pathname); } catch(e) {}
          setState('form');
          return;
        }
      }
      setState('invalid');
    }, 6000);

    return () => { subscription?.unsubscribe(); clearTimeout(timer); };
  }, []);

  function friendly(err) {
    const m = err?.message || '';
    if (m.includes('Auth session missing') || m.includes('session missing'))
      return 'Reset link expire ho gaya ya pehle use ho chuka hai. Naya link mangwayein.';
    if (m.includes('Password should be')) return 'Password kam se kam 6 characters ka hona chahiye.';
    return m || 'Kuch error hua. Dobara try karein.';
  }

  async function handleNewPassword() {
    setError(''); setErrField('');
    if (newPass.length < 6) { setError('Password kam se kam 6 characters ka hona chahiye!'); setErrField('newPass'); return; }
    if (newPass !== confirm) { setError('Dono passwords match nahi kar rahe!'); setErrField('confirm'); return; }
    setLoading(true);
    const { error: err } = await supabase.auth.updateUser({ password: newPass });
    if (err) { setError(friendly(err)); setLoading(false); return; }
    // Kill the recovery session immediately so link can't be reused
    await supabase.auth.signOut();
    setLoading(false);
    setState('done');
    setTimeout(() => { window.location.href = 'login.html'; }, 2000);
  }

  return (
    <AuthLayout>
      <BrandBar badge1="🔒 Secure Reset" badge2="🔑 Set New Password"/>

      <div className="glass-card">
        {state === 'checking' && (
          <>
            <div className="card-head">
              <div className="head-icon" aria-hidden="true">🔍</div>
              <h1 className="card-title">Link Verify Ho Raha Hai</h1>
              <div className="card-subtitle">Ek second ruko, hum aapka reset link check kar rahe hain…</div>
            </div>
            <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:16,padding:'22px 4px 8px'}}>
              <div style={{width:42,height:42,borderRadius:'50%',border:'3px solid rgba(148,163,184,0.25)',
                borderTopColor:'var(--primary)',animation:'rk-spin 0.8s linear infinite'}}/>
            </div>
          </>
        )}

        {state === 'invalid' && (
          <>
            <div className="card-head" style={{textAlign:'center'}}>
              <div style={{fontSize:'2.4rem',lineHeight:1,marginBottom:6}} aria-hidden="true">⚠️</div>
              <h1 className="card-title">Link Expired Ya Invalid Hai</h1>
              <div className="card-subtitle">
                Yeh reset link kaam nahi kar raha — ho sakta hai ye 1 ghante se purana ho,
                pehle use ho chuka ho, ya kisi purane email se khula ho.
              </div>
            </div>
            <button className="submit-btn" onClick={() => window.location.href = 'forgot-password.html'}>
              <span aria-hidden="true">🔄</span> Naya Link Mangwayein →
            </button>
          </>
        )}

        {state === 'form' && (
          <>
            <div className="card-head">
              <div className="head-icon" aria-hidden="true">🔑</div>
              <h1 className="card-title">Naya Password Set Karein</h1>
              <div className="card-subtitle">Apna naya strong password chunein</div>
            </div>

            {error && <MsgBox type="error" html={error} id="auth-error"/>}

            <form onSubmit={e => { e.preventDefault(); handleNewPassword(); }}>
            <div className="field-group">
              <label className="field-label" htmlFor="rp-pass1"><span aria-hidden="true">🔒</span> Naya Password</label>
              <div className="field-wrap">
                <span className="field-icon" aria-hidden="true">🔐</span>
                <input className="field-input" type={showPw1 ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" id="rp-pass1" name="newPassword"
                  placeholder="Naya strong password" value={newPass} aria-invalid={errField==='newPass'?true:undefined} aria-describedby={errField==='newPass'?'auth-error':undefined} onChange={e => { setNewPass(e.target.value); if (errField==='newPass') setErrField(''); }}
                  style={{paddingRight:44}}/>
                <button className="pass-toggle" type="button" aria-label={showPw1 ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw1} onClick={() => setShowPw1(v => !v)}>
                  <span aria-hidden="true">{showPw1 ? '🙈' : '👁️'}</span>
                </button>
              </div>
              {newPass && (
                <>
                  <div className="strength-bar-wrap" style={{marginTop:7}} aria-hidden="true">
                    {[1,2,3,4,5].map(i => (
                      <div key={i} className="strength-seg"
                        style={{background: i <= strength ? STR_COLORS[strength] : '#E2E8F0'}}/>
                    ))}
                  </div>
                  <div className="strength-label" role="status" aria-live="polite" aria-atomic="true" style={{color: STR_COLORS[strength]}}><span style={{position:'absolute',width:1,height:1,padding:0,margin:-1,overflow:'hidden',clip:'rect(0,0,0,0)',whiteSpace:'nowrap',border:0}}>Password strength: </span>{STR_LABELS[strength]}</div>
                </>
              )}
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="rp-pass2"><span aria-hidden="true">✅</span> Password Confirm</label>
              <div className="field-wrap">
                <span className="field-icon" aria-hidden="true">✅</span>
                <input className="field-input" type={showPw2 ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} id="rp-pass2" name="confirmPassword" enterKeyHint="go"
                  placeholder="Wahi password dobara" value={confirm} aria-invalid={errField==='confirm'?true:undefined} aria-describedby={errField==='confirm'?'auth-error':undefined} onChange={e => { setConfirm(e.target.value); if (errField==='confirm') setErrField(''); }}
                  style={{paddingRight:44}}/>
                <button className="pass-toggle" type="button" aria-label={showPw2 ? 'Password chhupayein' : 'Password dikhayein'} aria-pressed={showPw2} onClick={() => setShowPw2(v => !v)}>
                  <span aria-hidden="true">{showPw2 ? '🙈' : '👁️'}</span>
                </button>
              </div>
            </div>

            <button className="submit-btn" type="submit" disabled={loading}>
              {loading ? <><span className="spinner" aria-hidden="true"/> Ek second…</> : <><span aria-hidden="true">✅</span> Password Update Karo</>}
            </button>
            </form>
            <div className="secure-badge"><span aria-hidden="true">🔒</span> Supabase secure update • Link sirf ek baar use hota hai</div>
          </>
        )}

        {state === 'done' && (
          <>
            <div style={{display:'flex',justifyContent:'center',padding:'6px 0 2px'}}>
              <div style={{width:64,height:64,borderRadius:'50%',background:'var(--primary)',
                display:'flex',alignItems:'center',justifyContent:'center',fontSize:'2rem',
                animation:'rk-pop 0.4s cubic-bezier(.34,1.56,.64,1)'}} aria-hidden="true">✅</div>
            </div>
            <div className="card-head" style={{textAlign:'center',marginTop:10}}>
              <h1 className="card-title">Password Update Ho Gaya! <span aria-hidden="true">🎉</span></h1>
              <div className="card-subtitle">Login page par redirect ho rahe hain…</div>
            </div>
          </>
        )}
      </div>

      <div className="bottom-link">
        <a href="login.html" className="back-link">← Login Page Par Wapas Jao</a>
      </div>

      <FeatureChips chips={[
        {icon:'🔒',label:'Secure reset'},
        {icon:'🔁',label:'One-time link'},
        {icon:'📱',label:'Mobile + Desktop'},
      ]}/>

      <style>{`@keyframes rk-spin{to{transform:rotate(360deg)}} @keyframes rk-pop{from{transform:scale(0);opacity:0}to{transform:scale(1);opacity:1}}`}</style>
    </AuthLayout>
  );
}
