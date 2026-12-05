import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, MessageCircle, Send, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { readActiveWorkspaceId } from "../lib/workspaceSelection.js";
import "./IncidentChatPage.css";

type TeamMessage = { id:string; team_id:string; sender_id:string; body:string; created_at:string };
const MESSAGE_LIMIT=4000;
function mergeMessages(current:TeamMessage[],incoming:TeamMessage){
  if(current.some((message)=>message.id===incoming.id)) return current;
  return [...current,incoming].sort((a,b)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime());
}
function displayTime(value:string){
  const date=new Date(value);
  return Number.isNaN(date.getTime())?"Time unavailable":date.toLocaleString([],{dateStyle:"medium",timeStyle:"short"});
}
export default function TeamChatPage(){
  const [userId,setUserId]=useState("");
  const [teamId,setTeamId]=useState("");
  const [teamName,setTeamName]=useState("Workspace");
  const [messages,setMessages]=useState<TeamMessage[]>([]);
  const [draft,setDraft]=useState("");
  const [loading,setLoading]=useState(true);
  const [sending,setSending]=useState(false);
  const [error,setError]=useState("");
  const [realtimeStatus,setRealtimeStatus]=useState("CONNECTING");

  const loadMessages=useCallback(async(id:string)=>{
    const {data,error:queryError}=await supabase.from("team_messages")
      .select("id,team_id,sender_id,body,created_at").eq("team_id",id)
      .order("created_at",{ascending:true}).limit(100);
    if(queryError) throw queryError;
    setMessages((data??[]) as TeamMessage[]);
  },[]);

  useEffect(()=>{
    let active=true;
    let channel:ReturnType<typeof supabase.channel>|null=null;
    async function initialize(){
      setLoading(true);setError("");
      try{
        const {data:authData,error:authError}=await supabase.auth.getUser();
        if(authError||!authData.user) throw new Error("Please sign in to open team chat.");
        if(!active)return;
        setUserId(authData.user.id);
        const {data:memberships,error:membershipError}=await supabase.from("team_members")
          .select("team_id,joined_at,teams(name)").eq("user_id",authData.user.id)
          .order("joined_at",{ascending:true});
        if(membershipError) throw membershipError;
        const preferredTeamId=readActiveWorkspaceId(authData.user.id);
        const membership=(memberships??[]).find(item=>item.team_id===preferredTeamId)??memberships?.[0];

        if(!membership) throw new Error("You are not a member of a workspace yet. Create or join a workspace to use team chat.");
        const id=membership.team_id;
        const related=Array.isArray(membership.teams)?membership.teams[0]:membership.teams;
        if(!active)return;
        setTeamId(id);setTeamName(related?.name??"Workspace");
        channel=supabase.channel("team-chat-"+id).on("postgres_changes",{
          event:"INSERT",schema:"public",table:"team_messages",filter:"team_id=eq."+id
        },(payload)=>{
          const incoming=payload.new as TeamMessage;
          if(active&&incoming.team_id===id)setMessages(current=>mergeMessages(current,incoming));
        }).subscribe((status)=>{
          if(!active)return;
          setRealtimeStatus(status);
          if(status==="SUBSCRIBED") void loadMessages(id).catch((loadError:unknown)=>{
            if(active)setError(loadError instanceof Error?loadError.message:"Unable to load chat history.");
          });
        });
      }catch(loadError){
        if(active)setError(loadError instanceof Error?loadError.message:"Unable to open team chat.");
      }finally{if(active)setLoading(false);}
    }
    void initialize();
    return()=>{active=false;if(channel)void supabase.removeChannel(channel);};
  },[loadMessages]);

  async function sendMessage(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const body=draft.trim();
    if(!body||body.length>MESSAGE_LIMIT||sending||!teamId||!userId)return;
    setSending(true);setError("");
    try{
      const {data,error:insertError}=await supabase.from("team_messages")
        .insert({team_id:teamId,sender_id:userId,body})
        .select("id,team_id,sender_id,body,created_at").single();
      if(insertError)throw insertError;
      setMessages(current=>mergeMessages(current,data as TeamMessage));setDraft("");
    }catch(sendError){
      setError(sendError instanceof Error?sendError.message:"Message could not be sent.");
    }finally{setSending(false);}
  }

  return <main className="platform-page platform-wide incident-chat-page">
    <header className="platform-header"><div><p className="platform-eyebrow">DEVOPS INSIGHT AI / WORKSPACE</p>
      <h1>Team chat</h1><p>Stay connected with your workspace team, anytime.</p></div>
      <Link to="/dashboard"><ArrowLeft size={16}/> Back to workspace</Link></header>
    {loading?<section className="platform-card"><p role="status">Opening team chat…</p></section>:
      error&&!teamId?<section className="platform-card"><p className="platform-error" role="alert">{error}</p><Link className="incident-back-link" to="/teams">Open workspaces</Link></section>:
      <><section className="platform-card incident-context"><div><span className="platform-status">Workspace conversation</span>
        <h2>{teamName}</h2><p>General chat · Available anytime</p></div><span className="incident-secure-note"><ShieldCheck size={14}/> Workspace members only</span></section>
      <section className="platform-card incident-chat-card" aria-label="Workspace team conversation">
        <div className="incident-chat-heading"><div><h2><MessageCircle size={19}/> Team conversation</h2><p>Talk with your workspace members about anything.</p></div>
          <span className={"incident-connection "+(realtimeStatus==="SUBSCRIBED"?"connected":"")}><span aria-hidden="true"/>{realtimeStatus==="SUBSCRIBED"?"Live":"Reconnecting"}</span></div>
        <div className="incident-message-list" aria-live="polite" aria-relevant="additions">
          {messages.length===0?<div className="incident-empty"><MessageCircle size={26}/><strong>Start the team conversation</strong><p>Share updates, ask questions, or coordinate work with your team.</p></div>:
          messages.map(message=>{const own=message.sender_id===userId;return <article className={"incident-message "+(own?"own":"")} key={message.id}>
            <div className="incident-message-meta"><strong>{own?"You":"Teammate "+message.sender_id.slice(0,8)}</strong><time dateTime={message.created_at}>{displayTime(message.created_at)}</time></div>
            <p>{message.body}</p></article>;})}
        </div>
        {error&&<p className="platform-error" role="alert">{error}</p>}
        <form className="incident-composer" onSubmit={sendMessage}><label className="sr-only" htmlFor="team-chat-message">Write a message</label>
          <textarea id="team-chat-message" value={draft} onChange={e=>setDraft(e.target.value)} maxLength={MESSAGE_LIMIT} rows={3}
            placeholder="Write a message to your team…" disabled={sending}/>
          <div className="incident-composer-footer"><span>{draft.length}/{MESSAGE_LIMIT}</span>
            <button type="submit" disabled={sending||!draft.trim()||draft.length>MESSAGE_LIMIT}><Send size={15}/>{sending?"Sending…":"Send message"}</button></div>
        </form></section></>}
  </main>;
}
