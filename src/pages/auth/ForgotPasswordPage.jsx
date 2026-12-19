import { useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import AuthLayout, { BrandBar, MsgBox, FeatureChips } from './AuthLayout.jsx';

export default function ForgotPasswordPage() {
  const [email,   setEmail]   = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [errField, setErrField] = useState(''); // kis field ki validation galti hai (aria-invalid ke liye)
  const [sent,    setSent]    = useState(false);
  const [resending, setResending] = useState(false);
  const [resent,    setResent]    = useState(false);

  function friendly(err) {
    const m = err?.message || '';
    if (m.includes('rate limit') || m.includes('Too many')) return 'Zyada try kiya. 1 minute baad dobara karein.';
    if (m.includes('network') || m.includes('fetch'))       return 'Network error. Internet check karein.';
    return m || 'Kuch error hua. Dobara try karein.';
  }

  async function handleReset() {
    setError(''); setErrField('');
    if (!email || !email.includes('@')) { setError('Sahi email address daalein!'); setErrField('email'); return; }
    setLoading(true);
    const redirectUrl = window.location.origin + '/reset-password.html';
    const { error: err } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl });
    setLoading(false);
    if (err) { setError(friendly(err)); return; }
    setSent(true);
  }

  async function resendLink() {
    if (resending) return; // double-click par do reset email na jayein
    setResending(true); setError('');
    const redirectUrl = window.location.origin + '/reset-password.html';
    const { error: err } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl });
    setResending(false);
    if (err) { setError(friendly(err)); return; }
    setResent(true);
    setTimeout(() => setResent(false), 4000);
  }

  return (
    <AuthLayout>
      <BrandBar badge1="🔒 Secure Reset" badge2="📧 Email Link"/>

      <div className="glass-card">
        {!sent ? (
          <>
            <div className="card-head">
              <div className="head-icon" aria-hidden="true">🔓</div>
              <h1 className="card-title">Password Reset</h1>
              <div className="card-subtitle">Apna registered email daalein.<br/>Hum ek reset link bhej denge.</div>
            </div>

            <div className="info-strip">
              <span className="is-icon" aria-hidden="true">💡</span>
              <span>Reset link sirf <b>1 ghante</b> tak valid rahega. Email aate hi turant click karein!</span>
            </div>

            {error && <MsgBox type="error" html={error} id="auth-error"/>}

            <form onSubmit={e => { e.preventDefault(); handleReset(); }}>
            <div className="field-group">
              <label className="field-label" htmlFor="forgot-email"><span aria-hidden="true">📧</span> Registered Email</label>
              <div className="field-wrap">
                <span className="field-icon" aria-hidden="true">✉️</span>
                <input className="field-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} name="email" id="forgot-email" enterKeyHint="send" aria-label="Registered Email"
                  placeholder="aapka@email.com" value={email} aria-invalid={errField==='email'?true:undefined} aria-describedby={errField==='email'?'auth-error':undefined} onChange={e => { setEmail(e.target.value); if (errField==='email') setErrField(''); }}/>
              </div>
            </div>

            <button className="submit-btn" type="submit" disabled={loading}>
              {loading ? <><span className="spinner" aria-hidden="true"/> Ek second…</> : <><span aria-hidden="true">📧</span> Reset Link Bhejo</>}
            </button>
            </form>

            <div className="secure-badge"><span aria-hidden="true">🔒</span> Secure link • 1 ghante mein expire hota hai</div>
          </>
        ) : (
          <div className="email-sent-wrap">
            <div className="email-sent-icon" aria-hidden="true">📬</div>
            <h1 className="email-sent-title">Link Bhej Diya!</h1>
            <div className="email-sent-body">
              <b>{email}</b> par ek password reset link bheja gaya hai.<br/><br/>
              Link pe click karein → naya password set karein → wapas login karein.<br/>
              <span style={{color:'#94A3B8',fontSize:'.72rem'}}>Spam folder bhi zaroor check karein.</span>
            </div>
            <div className="email-badge"><span aria-hidden="true">📩</span> 1 ghante mein expire hoga</div>
            <button className="submit-btn" onClick={() => window.location.href = 'login.html'} style={{marginTop:8}}>
              <span aria-hidden="true">🔑</span> Login Karein →
            </button>
            {/* Resend error yahin dikhe — pehle MsgBox sirf email-form wale view mein tha,
                isliye resend fail (rate limit/network) hone par user ko kuch dikhta hi nahi tha. */}
            {error && <MsgBox type="error" html={error} id="auth-error"/>}
            <div style={{marginTop:14}}>
              <button
                type="button"
                disabled={resending}
                style={{fontSize:'.74rem',color:'var(--primary)',fontWeight:700,cursor:resending?'wait':'pointer',background:'none',border:'none',padding:'6px 4px',fontFamily:'inherit'}}
                onClick={resendLink}
              >
                {resending ? <><span aria-hidden="true">⏳</span> Bhej rahe hain…</> : resent ? <><span aria-hidden="true">✅</span> Dobara bheja gaya!</> : <><span aria-hidden="true">🔄</span> Email nahi aaya? Dobara bhejo</>}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="bottom-link">
        <a href="login.html" className="back-link">← Login Page Par Wapas Jao</a>
      </div>

      <FeatureChips chips={[
        {icon:'🔒',label:'Secure reset'},
        {icon:'⏱️',label:'1 ghante valid'},
        {icon:'📧',label:'Email link'},
      ]}/>
    </AuthLayout>
  );
}
