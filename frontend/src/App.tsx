import { useEffect, useState } from "react";
import { ShieldCheck, Fingerprint, CreditCard, Gauge, Building2, ArrowRight, Check, LockKeyhole, Menu, X, LayoutDashboard, LogOut, CircleAlert, Clock3, ExternalLink } from "lucide-react";

const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://localhost:4000/api");
type Step = "aadhaar" | "pan" | "cibil" | "bank";
const steps: {id:Step; title:string; sub:string; Icon:any}[] = [
  {id:"aadhaar",title:"Aadhaar verification",sub:"Confirm your identity securely",Icon:Fingerprint},
  {id:"pan",title:"PAN verification",sub:"Validate your tax identity",Icon:CreditCard},
  {id:"cibil",title:"Credit profile",sub:"Check your credit information",Icon:Gauge},
  {id:"bank",title:"Bank verification",sub:"Confirm your bank account",Icon:Building2}
];
const token = () => localStorage.getItem("sm_token");
async function request(path:string, options:RequestInit={}) {
  const res = await fetch(`${API}${path}`, { ...options, headers: { "content-type":"application/json", ...(token()?{authorization:`Bearer ${token()}`} : {}), ...options.headers } });
  const data = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error || "Request failed");
  return data;
}
export default function App(){
  const [page,setPage]=useState<"home"|"admin">("home");
  const [step,setStep]=useState<Step>("aadhaar");
  const [appId,setAppId]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [consent,setConsent]=useState(false);
  const [form,setForm]=useState({email:"",password:"",aadhaarLast4:"",pan:"",fullName:"",dateOfBirth:"",bankAccountLast4:"",ifsc:""});
  const [admin,setAdmin]=useState(false);
  const [stats,setStats]=useState<any>(null);
  const [rows,setRows]=useState<any[]>([]);
  const [records,setRecords]=useState<any[]>([]);
  const [menu,setMenu]=useState(false);
  const [loginOpen,setLoginOpen]=useState(false);
  const [registerMode,setRegisterMode]=useState(false);
  const [mode,setMode]=useState("SIMULATED");

  async function ensureApplication(): Promise<string> {
    if (appId) return appId;
    if (token()) {
      const d = await request("/applications", { method: "POST", body: "{}" });
      setAppId(d.id);
      return d.id;
    }
    const g = await request("/applications/guest", { method: "POST", body: "{}" });
    localStorage.setItem("sm_token", g.token);
    setAppId(g.id);
    return g.id;
  }

  useEffect(()=>{
    request("/health").then(d=>{if(d?.mode==="live")setMode("SANDBOX");}).catch(()=>{});
    if(token()) {
      request("/auth/me").then(d=>{if(d.user.role==="ADMIN"){setAdmin(true);}}).catch(()=>localStorage.removeItem("sm_token"));
      request("/applications/me").then(async (apps:any[])=>{
        if(apps?.length){
          const latest=apps[0];
          setAppId(latest.id);
          setRecords(latest.verifications||[]);
          const params=new URLSearchParams(window.location.search);
          const dlSession=params.get("digilocker_session_id")||params.get("session_id")||localStorage.getItem("sm_dl_session");
          if(dlSession && !(latest.verifications||[]).some((v:any)=>v.type==="AADHAAR")){
            localStorage.removeItem("sm_dl_session");
            if(params.has("session_id")||params.has("digilocker_session_id")) window.history.replaceState({},"",window.location.pathname);
            try{
              const d=await request("/verifications/aadhaar",{method:"POST",body:JSON.stringify({applicationId:latest.id,consent:true,digilockerSessionId:dlSession})});
              setRecords(p=>[...p.filter(x=>x.type!=="AADHAAR"),d]);
              setMode(d.mode);
              setMessage(d.resultSummary);
            }catch(e:any){setError(e.message);}
          }
        }
      }).catch(()=>{});
    }
  },[]);

  const update=(k:string,v:string)=>setForm(p=>({...p,[k]:v}));
  async function start(){
    setBusy(true);setError("");
    try{
      await ensureApplication();
      setMessage("Your secure application is ready. Complete the steps below.");
      document.getElementById("verify")?.scrollIntoView({behavior:"smooth"});
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  }
  async function startDigilocker(){
    if(!consent){setError("Please provide consent before continuing.");return;}
    setBusy(true);setError("");setMessage("");
    try{
      const id=await ensureApplication();
      const d=await request("/verifications/aadhaar/digilocker/init",{method:"POST",body:JSON.stringify({applicationId:id,consent:true,redirectUrl:window.location.origin+window.location.pathname})});
      if(d.authorizationUrl && d.sessionId){
        localStorage.setItem("sm_dl_session",d.sessionId);
        window.location.href=d.authorizationUrl;
      }else{
        setError("DigiLocker did not return an authorization URL.");
      }
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  }
  async function verify(){
    if(!consent){setError("Please provide consent before continuing.");return;}
    setBusy(true);setError("");setMessage("");
    try{
      const id=await ensureApplication();
      const body:any={applicationId:id,consent:true};
      if(step==="aadhaar") body.aadhaarLast4=form.aadhaarLast4;
      if(step==="pan") Object.assign(body,{pan:form.pan.toUpperCase(),fullName:form.fullName,dateOfBirth:form.dateOfBirth});
      if(step==="bank") Object.assign(body, mode==="SANDBOX" ? {bankAccountNumber:form.bankAccountLast4,ifsc:form.ifsc.toUpperCase()} : {bankAccountLast4:form.bankAccountLast4,ifsc:form.ifsc.toUpperCase()});
      const d=await request(`/verifications/${step}`,{method:"POST",body:JSON.stringify(body)});
      setRecords(p=>[...p.filter(x=>x.type!==step.toUpperCase()),d]);
      setMode(d.mode);
      setMessage(d.resultSummary);
      const idx=steps.findIndex(s=>s.id===step);
      if(idx<3)setStep(steps[idx+1].id);
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  }
  async function login(){setBusy(true);setError("");try{const d=await request(registerMode?"/auth/register":"/auth/login",{method:"POST",body:JSON.stringify({email:form.email,password:form.password})});localStorage.setItem("sm_token",d.token);setAdmin(d.user.role==="ADMIN");setLoginOpen(false);if(d.user.role==="ADMIN"){setPage("admin");await loadAdmin();}else{const a=await request("/applications",{method:"POST",body:"{}"});setAppId(a.id);setPage("home");setMessage("Your secure application has been created.");}}catch(e:any){setError(e.message);}finally{setBusy(false);}}
  async function loadAdmin(){try{const [s,r]=await Promise.all([request("/admin/overview"),request("/admin/applications")]);setStats(s);setRows(r);}catch(e:any){setError(e.message);}}
  function logout(){localStorage.removeItem("sm_token");setAdmin(false);setPage("home");}
  const activeIndex=steps.findIndex(s=>s.id===step);
  const ActiveIcon=steps[activeIndex].Icon;
  const activeRecord=records.find(r=>r.type===step.toUpperCase());
  return <div className="app-shell">
    <header className="nav"><a className="brand" href="#" onClick={e=>{e.preventDefault();setPage("home")}}><span className="brand-mark">S</span><span>speed<span className="brand-light">money</span><small>VERIFICATION PORTAL</small></span></a><nav><a href="#process">How it works</a><a href="#security">Security</a>{admin&&<button className="nav-link" onClick={()=>{setPage("admin");loadAdmin()}}>Dashboard</button>}<button className="nav-cta" onClick={()=>{setRegisterMode(false);setLoginOpen(true)}}>Admin login <ArrowRight size={15}/></button></nav><button className="mobile-menu" onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button></header>
    {menu&&<div className="mobile-nav"><a href="#process">How it works</a><a href="#security">Security</a><button onClick={()=>setLoginOpen(true)}>Admin login</button></div>}
    {page==="home"? <main>
      <section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="pulse"></span> SIMPLE. SECURE. TRANSPARENT.</div><h1>Your financial journey,<br/><em>verified with care.</em></h1><p className="hero-desc">Complete your identity and account checks in one guided place. Follow each step, understand what is needed, and track your progress.</p><div className="hero-actions"><button className="primary" onClick={start} disabled={busy}>{busy?"Starting...":"Start verification"} <ArrowRight size={17}/></button><a className="text-link" href="#process">Explore the process <ArrowRight size={15}/></a></div><div className="trust-row"><span><ShieldCheck size={16}/> Consent-led process</span><span><LockKeyhole size={16}/> Protected information</span></div></div><div className="hero-card"><div className="card-top"><div><span className="tiny-label">APPLICATION JOURNEY</span><h3>Verification checklist</h3></div><span className="secure-tag"><ShieldCheck size={13}/> SECURE</span></div><div className="progress-track"><span style={{width:`${records.length*25}%`}}/></div><div className="progress-meta"><span>{records.length} of 4 completed</span><span>{records.length*25}%</span></div>{steps.map((s,i)=><div className={`journey-row ${records.some(r=>r.type===s.id.toUpperCase())?"done":""}`} key={s.id}><div className="step-icon"><s.Icon size={18}/></div><div className="step-copy"><b>{s.title}</b><small>{s.sub}</small></div><span className="step-state">{records.some(r=>r.type===s.id.toUpperCase())?<Check size={16}/>:i+1<=(activeIndex+1)?"NEXT":"WAIT"}</span></div>)}<div className="card-foot"><LockKeyhole size={14}/> Your information is handled with care</div></div></section>
      <section className="process-section" id="process"><div className="section-head"><span className="eyebrow">THE PROCESS</span><h2>Four checks. One clear journey.</h2><p>We guide you through each verification in the right order.</p></div><div className="process-grid">{steps.map((s,i)=><article className="process-card" key={s.id}><div className="process-number">0{i+1}</div><div className="process-icon"><s.Icon size={22}/></div><h3>{s.title}</h3><p>{s.sub}. Review the information requested and give your consent before proceeding.</p><span className="process-arrow"><ArrowRight size={17}/></span></article>)}</div></section>
      <section className="workspace" id="verify"><div className="workspace-intro"><span className="eyebrow">YOUR CHECKLIST</span><h2>Complete your verification</h2><p>Work through each step directly. {mode==="SANDBOX"?"Live Sandbox.co.in verification is active for Aadhaar (DigiLocker), PAN, and Bank.":"Demo responses are clearly labelled until approved sandbox providers are connected."}</p><div className="application-id">{appId?`APPLICATION ${appId.slice(-8).toUpperCase()}`:"READY TO START"}</div>{records.length>0&&<div className="results-list">{records.map((r:any)=><div className="result-card" key={r.id||r.type}><div className="result-head"><b>{r.type}</b><span className={`result-badge ${r.status==="VERIFIED"?"ok":"fail"}`}>{r.status} · {r.mode}</span></div><div className="result-meta"><span>Subject: {r.maskedSubject||"—"}</span>{r.providerRef&&<span>Ref: {r.providerRef}</span>}</div><p>{r.resultSummary}</p></div>)}</div>}</div><div className="verify-panel"><div className="step-tabs">{steps.map((s,i)=><button key={s.id} className={step===s.id?"selected":""} onClick={()=>setStep(s.id)}><span>{i+1}</span>{s.title}</button>)}</div><div className="form-area"><div className="form-title"><div className="process-icon"><ActiveIcon size={22}/></div><div><h3>{steps[activeIndex].title}</h3><p>{steps[activeIndex].sub}</p></div></div>{step==="aadhaar"&&(mode==="SANDBOX"?<><div className="info-box"><Fingerprint size={20}/><div><b>DigiLocker Aadhaar verification</b><p>You will be redirected to DigiLocker to authenticate with your Aadhaar OTP and share your verified Aadhaar details securely.</p></div></div></>:<><label>Aadhaar last four digits (demo only)</label><input maxLength={4} placeholder="••••" value={form.aadhaarLast4} onChange={e=>update("aadhaarLast4",e.target.value.replace(/\D/g,""))}/><p className="field-note">Never enter your full Aadhaar number or Aadhaar OTP on this demo page.</p></>)}{step==="pan"&&<><label>PAN number</label><input maxLength={10} placeholder="ABCDE1234F" value={form.pan} onChange={e=>update("pan",e.target.value.toUpperCase())}/><label>Full name</label><input placeholder="Name as per PAN" value={form.fullName} onChange={e=>update("fullName",e.target.value)}/><label>Date of birth</label><input type="date" value={form.dateOfBirth} onChange={e=>update("dateOfBirth",e.target.value)}/></>}{step==="cibil"&&<><div className="info-box"><Gauge size={20}/><div><b>Credit profile check</b><p>A real credit bureau check requires an authorized bureau/partner integration and explicit purpose-specific consent. Sandbox.co.in does not provide CIBIL APIs.</p></div></div><label>Full name (optional)</label><input placeholder="Your name" value={form.fullName} onChange={e=>update("fullName",e.target.value)}/><label>Date of birth (optional)</label><input type="date" value={form.dateOfBirth} onChange={e=>update("dateOfBirth",e.target.value)}/></>}{step==="bank"&&<><label>{mode==="SANDBOX"?"Bank account number":"Bank account last four digits"}</label><input maxLength={mode==="SANDBOX"?20:4} placeholder={mode==="SANDBOX"?"Account number":"••••"} value={form.bankAccountLast4} onChange={e=>update("bankAccountLast4",e.target.value.replace(/\D/g,""))}/><label>IFSC code</label><input maxLength={11} placeholder="ABCD0123456" value={form.ifsc} onChange={e=>update("ifsc",e.target.value.toUpperCase())}/><p className="field-note">Do not enter net-banking passwords, UPI PINs or OTPs.</p></> }<label className="consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to this {step.toUpperCase()} verification for this application.</label>{error&&<div className="error"><CircleAlert size={16}/>{error}</div>}{message&&<div className="success"><Check size={16}/>{message}</div>}{activeRecord&&<div className="result-card inline"><div className="result-head"><b>Latest {activeRecord.type} result</b><span className={`result-badge ${activeRecord.status==="VERIFIED"?"ok":"fail"}`}>{activeRecord.status} · {activeRecord.mode}</span></div><div className="result-meta"><span>Subject: {activeRecord.maskedSubject||"—"}</span>{activeRecord.providerRef&&<span>Ref: {activeRecord.providerRef}</span>}</div><p>{activeRecord.resultSummary}</p></div>}{step==="aadhaar"&&mode==="SANDBOX"?<button className="primary full" disabled={busy} onClick={startDigilocker}>{busy?"Connecting to DigiLocker...":"Verify with DigiLocker"}<ExternalLink size={16}/></button>:<button className="primary full" disabled={busy} onClick={verify}>{busy?"Processing...":`Submit ${steps[activeIndex].title}`}<ArrowRight size={16}/></button>}<p className="demo-caption"><Clock3 size={13}/> {mode==="SANDBOX"?"Connected to Sandbox.co.in provider mode.":"Results are marked simulated unless a provider sandbox is configured."}</p></div></div></section>
      <section className="security" id="security"><div><span className="eyebrow">SECURITY BY DESIGN</span><h2>Your trust is part of<br/>every step.</h2><p>SpeedMoney is designed around data minimisation, explicit consent and controlled access to verification outcomes.</p></div><div className="security-points"><div><ShieldCheck/><b>Consent first</b><span>Every check requires an explicit action.</span></div><div><LockKeyhole/><b>Minimal data</b><span>Never share OTPs, PINs or passwords.</span></div><div><LayoutDashboard/><b>Restricted results</b><span>Verification records are available only to authenticated users and admins.</span></div></div></section>
    </main>:<main className="admin-page"><div className="admin-head"><div><span className="eyebrow">OPERATIONS</span><h1>Admin overview</h1><p>Monitor applications and verification outcomes.</p></div><button className="outline" onClick={logout}><LogOut size={16}/> Sign out</button></div>{error&&<div className="error">{error}</div>}<div className="stats-grid">{[["Applications",stats?.applications??"—"],["Verified checks",stats?.verified??"—"],["Pending",stats?.pending??"—"],["Failed",stats?.failed??"—"]].map(([l,v])=><div className="stat" key={l}><span>{l}</span><strong>{v}</strong></div>)}</div><div className="table-wrap"><div className="table-title"><h2>Recent applications</h2><button className="outline" onClick={loadAdmin}>Refresh</button></div><table><thead><tr><th>Application</th><th>Customer</th><th>Created</th><th>Verification</th><th>Mode</th><th>Status</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>#{r.id.slice(-8)}</td><td>{r.user.email}</td><td>{new Date(r.createdAt).toLocaleDateString()}</td><td>{r.verifications.map((v:any)=>v.type).join(", ")||"Not started"}</td><td>{r.verifications.some((v:any)=>v.mode==="SIMULATED")?"SIMULATED":"SANDBOX"}</td><td><span className="status-pill">{r.verifications.length} checks</span></td></tr>)}</tbody></table>{!rows.length&&<p className="empty">No applications yet.</p>}</div></main>}
    <footer><div className="brand footer-brand"><span className="brand-mark">S</span><span>speed<span className="brand-light">money</span><small>VERIFICATION PORTAL</small></span></div><span>© 2026 SpeedMoney. Verification experience.</span><span>Privacy · Terms · Support</span></footer>
    {loginOpen&&<div className="modal-backdrop" onClick={()=>setLoginOpen(false)}><div className="modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setLoginOpen(false)}><X/></button><span className="eyebrow">RESTRICTED ACCESS</span><h2>{registerMode?"Create customer account":"Admin sign in"}</h2><p>{registerMode?"Create an account to start your verification journey.":"Sign in to review application and verification records."}</p><label>Email</label><input type="email" value={form.email} onChange={e=>update("email",e.target.value)} placeholder="admin@speedmoney.local"/><label>Password</label><input type="password" value={form.password} onChange={e=>update("password",e.target.value)} placeholder="Your admin password"/>{error&&<div className="error">{error}</div>}<button className="primary full" onClick={login} disabled={busy}>{busy?(registerMode?"Creating account...":"Signing in..."):(registerMode?"Create account":"Sign in")}<ArrowRight size={16}/></button><button className="switch-auth" onClick={()=>{setRegisterMode(!registerMode);setError("");}}>{registerMode?"Already have an account? Sign in":"Need a customer account? Create one"}</button></div></div>}
  </div>
}
