import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Camera, CheckCircle2, LockKeyhole, Mail, Save, ShieldCheck, UserRound } from "lucide-react";
import { getErrorMessage } from "../lib/errorMessage";
import { isValidEmailAddress } from "../lib/teamPermissions.js";
import { supabase } from "../lib/supabase";
import "./AccountSettingsPage.css";

function initials(name: string, email: string) {
  const source = name.trim() || email.split("@")[0] || "Developer";
  return source.split(/[\\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "D";
}
function validAvatarUrl(value: string) {
  if (!value.trim()) return true;
  try { return new URL(value.trim()).protocol === "https:"; } catch { return false; }
}
export default function AccountSettingsPage() {
  const [email,setEmail]=useState(""); const [newEmail,setNewEmail]=useState("");
  const [fullName,setFullName]=useState(""); const [avatarUrl,setAvatarUrl]=useState("");
  const [newPassword,setNewPassword]=useState(""); const [confirmPassword,setConfirmPassword]=useState("");
  const [loading,setLoading]=useState(true); const [savingProfile,setSavingProfile]=useState(false);
  const [savingEmail,setSavingEmail]=useState(false); const [savingPassword,setSavingPassword]=useState(false);
  const [pageError,setPageError]=useState(""); const [profileMessage,setProfileMessage]=useState("");
  const [emailMessage,setEmailMessage]=useState(""); const [passwordMessage,setPasswordMessage]=useState("");
  const [profileError,setProfileError]=useState(""); const [emailError,setEmailError]=useState("");
  const [passwordError,setPasswordError]=useState(""); const [avatarFailed,setAvatarFailed]=useState(false);
  useEffect(()=>{let active=true;void supabase.auth.getUser().then(({data,error})=>{
    if(error)throw error;if(!data.user)throw new Error("Your session has expired. Sign in again.");
    if(active){const meta=data.user.user_metadata??{};setEmail(data.user.email??"");setNewEmail(data.user.email??"");
      setFullName(typeof meta.full_name==="string"?meta.full_name:"");setAvatarUrl(typeof meta.avatar_url==="string"?meta.avatar_url:"");}
  }).catch((error:unknown)=>{if(active)setPageError(getErrorMessage(error,"Unable to load your account."));})
    .finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
  async function saveProfile(event:FormEvent<HTMLFormElement>){event.preventDefault();setProfileError("");setProfileMessage("");
    const name=fullName.trim();if(!name||name.length>80){setProfileError("Enter a name between 1 and 80 characters.");return;}
    if(!validAvatarUrl(avatarUrl)){setProfileError("Profile photo URL must be a valid HTTPS link.");return;}
    setSavingProfile(true);try{const{error}=await supabase.auth.updateUser({data:{full_name:name,avatar_url:avatarUrl.trim()||null}});
      if(error)throw error;setFullName(name);setAvatarUrl(avatarUrl.trim());setAvatarFailed(false);setProfileMessage("Your profile has been saved.");
    }catch(error:unknown){setProfileError(getErrorMessage(error,"Unable to save your profile."));}finally{setSavingProfile(false);}}
  async function saveEmail(event:FormEvent<HTMLFormElement>){event.preventDefault();setEmailError("");setEmailMessage("");const candidate=newEmail.trim();
    if(!isValidEmailAddress(candidate)){setEmailError("Enter a valid email address.");return;}
    if(candidate.toLowerCase()===email.toLowerCase()){setEmailError("Enter a different email address.");return;}
    setSavingEmail(true);try{const{error}=await supabase.auth.updateUser({email:candidate});if(error)throw error;
      setEmailMessage("Email change requested. Complete the confirmation steps sent by Supabase before using the new address.");
    }catch(error:unknown){setEmailError(getErrorMessage(error,"Unable to request an email change. Please try again."));}finally{setSavingEmail(false);}}
  async function savePassword(event:FormEvent<HTMLFormElement>){event.preventDefault();setPasswordError("");setPasswordMessage("");
    if(newPassword.length<12){setPasswordError("Use at least 12 characters for your new password.");return;}
    if(newPassword!==confirmPassword){setPasswordError("Passwords do not match.");return;}
    setSavingPassword(true);try{const{error}=await supabase.auth.updateUser({password:newPassword});if(error)throw error;
      setNewPassword("");setConfirmPassword("");setPasswordMessage("Your password has been updated.");
    }catch(error:unknown){setPasswordError(getErrorMessage(error,"Unable to update your password. You may need to sign in again."));}finally{setSavingPassword(false);}}
  return <main className="account-settings-page"><div className="account-settings-shell">
    <header className="account-settings-header"><Link to="/dashboard" className="account-back-link"><ArrowLeft size={16}/> Back to workspace</Link>
      <p className="account-settings-eyebrow">PERSONAL WORKSPACE</p><h1>Account settings</h1><p>Manage your profile and keep your sign-in details secure.</p></header>
    {loading?<section className="account-settings-card"><p role="status">Loading account details…</p></section>:
    pageError?<section className="account-settings-card"><p className="account-form-error" role="alert">{pageError}</p></section>:<>
      <section className="account-settings-card"><div className="account-section-heading"><span className="account-section-icon"><UserRound size={19}/></span><div><h2>Profile information</h2><p>Your name and profile image shown around the workspace.</p></div></div>
        <form onSubmit={saveProfile} className="account-settings-form"><div className="account-profile-preview">{avatarUrl&&!avatarFailed?<img src={avatarUrl} alt="Profile preview" onError={()=>setAvatarFailed(true)}/>:<span>{initials(fullName,email)}</span>}<div><strong>{fullName.trim()||"Your name"}</strong><small>{email}</small></div></div>
          <label htmlFor="profile-name">Display name</label><input id="profile-name" value={fullName} onChange={e=>setFullName(e.target.value)} maxLength={80} autoComplete="name" placeholder="Your full name" required/>
          <label htmlFor="profile-avatar">Profile photo URL</label><div className="account-avatar-input"><Camera size={17}/><input id="profile-avatar" type="url" value={avatarUrl} onChange={e=>{setAvatarUrl(e.target.value);setAvatarFailed(false);}} placeholder="https://example.com/your-photo.jpg"/></div>
          <p className="account-field-hint">Use a direct HTTPS image link. Leave blank to use your initials.</p>
          {profileError&&<p className="account-form-error" role="alert">{profileError}</p>}{profileMessage&&<p className="account-form-success" role="status"><CheckCircle2 size={15}/>{profileMessage}</p>}
          <button type="submit" disabled={savingProfile}><Save size={16}/>{savingProfile?"Saving…":"Save profile"}</button></form></section>
      <section className="account-settings-card"><div className="account-section-heading"><span className="account-section-icon"><Mail size={19}/></span><div><h2>Email address</h2><p>Update the email address used to sign in.</p></div></div>
        <form onSubmit={saveEmail} className="account-settings-form"><label htmlFor="current-email">Current email</label><input id="current-email" type="email" value={email} readOnly disabled/>
          <label htmlFor="new-email">New email address</label><input id="new-email" type="email" autoComplete="email" maxLength={254} required value={newEmail} onChange={e=>setNewEmail(e.target.value)}/>
          {emailError&&<p className="account-form-error" role="alert">{emailError}</p>}{emailMessage&&<p className="account-form-success" role="status"><CheckCircle2 size={15}/>{emailMessage}</p>}
          <button type="submit" disabled={savingEmail}>{savingEmail?"Submitting…":"Request email change"}</button></form></section>
      <section className="account-settings-card"><div className="account-section-heading"><span className="account-section-icon"><LockKeyhole size={19}/></span><div><h2>Password & security</h2><p>Choose a strong password to protect your account.</p></div></div>
        <form onSubmit={savePassword} className="account-settings-form"><label htmlFor="settings-new-password">New password</label><input id="settings-new-password" type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/>
          <label htmlFor="settings-confirm-password">Confirm new password</label><input id="settings-confirm-password" type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/>
          <p className="account-field-hint"><ShieldCheck size={14}/> Use at least 12 characters. Never share your password.</p>
          {passwordError&&<p className="account-form-error" role="alert">{passwordError}</p>}{passwordMessage&&<p className="account-form-success" role="status"><CheckCircle2 size={15}/>{passwordMessage}</p>}
          <button type="submit" disabled={savingPassword}>{savingPassword?"Updating…":"Update password"}</button></form></section>
    </>}
  </div></main>;
}
