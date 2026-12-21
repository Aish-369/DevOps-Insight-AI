import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, MessageCircle, Send, ShieldCheck, Search, Smile, Reply, Pencil, Trash2, Pin, PinOff, CheckCheck, Users, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import MissionModePicker from "../components/MissionModePicker";
import { readActiveWorkspaceId } from "../lib/workspaceSelection.js";
import { TEAM_CHAT_HISTORY_LIMIT, mergeRecentMessages, toChronologicalMessages } from "../lib/teamChatMessages";
import "./IncidentChatPage.css";

type TeamMessage = { id:string; team_id:string; sender_id:string; body:string; created_at:string; reply_to_message_id:string|null; edited_at:string|null; deleted_at:string|null; pinned_at:string|null; pinned_by:string|null };
type Reaction = { id:string; message_id:string; user_id:string; emoji:string };
type ReadReceipt = { user_id:string; last_read_at:string };
const MESSAGE_LIMIT=4000;
const EMOJIS=["😀","😂","😍","👍","❤️","🎉","🔥","🙏","👏","🤔","🚀","😢","😮","💯","✅","👀"];
const REACTIONS=["👍","❤️","😂","🎉","🚀","👀"];
function displayTime(value:string){const date=new Date(value);return Number.isNaN(date.getTime())?"Time unavailable":date.toLocaleString([],{dateStyle:"medium",timeStyle:"short"});}
export default function TeamChatPage(){
  const [userId,setUserId]=useState(""); const [teamId,setTeamId]=useState(""); const [teamName,setTeamName]=useState("Workspace");
  const [messages,setMessages]=useState<TeamMessage[]>([]); const [reactions,setReactions]=useState<Reaction[]>([]); const [receipts,setReceipts]=useState<ReadReceipt[]>([]);
  const [draft,setDraft]=useState(""); const [loading,setLoading]=useState(true); const [sending,setSending]=useState(false); const [error,setError]=useState(""); const [realtimeStatus,setRealtimeStatus]=useState("CONNECTING");
  const [replyTo,setReplyTo]=useState<TeamMessage|null>(null); const [editing,setEditing]=useState<TeamMessage|null>(null); const [showEmoji,setShowEmoji]=useState(false);
  const [search,setSearch]=useState(""); const [typingUsers,setTypingUsers]=useState<string[]>([]); const [onlineUsers,setOnlineUsers]=useState<string[]>([]);
  const listRef=useRef<HTMLDivElement|null>(null); const chatChannel=useRef<ReturnType<typeof supabase.channel>|null>(null); const typingTimer=useRef<ReturnType<typeof setTimeout>|null>(null); const typingExpiryTimers=useRef(new Map<string,ReturnType<typeof setTimeout>>()); const messageIdsRef=useRef<string[]>([]);
  const loadMessages=useCallback(async(id:string)=>{const {data,error:queryError}=await supabase.from("team_messages").select("id,team_id,sender_id,body,created_at,reply_to_message_id,edited_at,deleted_at,pinned_at,pinned_by").eq("team_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(TEAM_CHAT_HISTORY_LIMIT);if(queryError)throw queryError;const loaded=toChronologicalMessages((data??[]) as TeamMessage[]);messageIdsRef.current=loaded.map(message=>message.id);setMessages(loaded);return loaded;},[]);
  const loadExtras=useCallback(async(id:string,messageIds:string[])=>{const [r,rr]=await Promise.all([messageIds.length?supabase.from("team_message_reactions").select("id,message_id,user_id,emoji").eq("team_id",id).in("message_id",messageIds):Promise.resolve({data:[],error:null}),supabase.from("team_message_reads").select("user_id,last_read_at").eq("team_id",id).order("last_read_at",{ascending:false}).limit(1000)]);if(!r.error)setReactions((r.data??[]) as Reaction[]);if(!rr.error)setReceipts((rr.data??[]) as ReadReceipt[]);},[]);
  useEffect(()=>{const typingTimersForEffect=typingExpiryTimers.current;let active=true;let channel:ReturnType<typeof supabase.channel>|null=null;
    async function initialize(){setLoading(true);setError("");try{
      const {data:authData,error:authError}=await supabase.auth.getUser();if(authError||!authData.user)throw new Error("Please sign in to open team chat.");if(!active)return;setUserId(authData.user.id);
      const {data:memberships,error:membershipError}=await supabase.from("team_members").select("team_id,joined_at,teams(name)").eq("user_id",authData.user.id).order("joined_at",{ascending:true});if(membershipError)throw membershipError;
      const preferred=readActiveWorkspaceId(authData.user.id);const membership=(memberships??[]).find(item=>item.team_id===preferred)??memberships?.[0];if(!membership)throw new Error("You are not a member of a workspace yet. Create or join a workspace to use team chat.");
      const id=membership.team_id;const related=Array.isArray(membership.teams)?membership.teams[0]:membership.teams;if(!active)return;setTeamId(id);setTeamName(related?.name??"Workspace");
      channel=supabase.channel("team-chat-"+id,{config:{private:true,presence:{key:authData.user.id},broadcast:{self:false}}})
        .on("postgres_changes",{event:"*",schema:"public",table:"team_messages",filter:"team_id=eq."+id},payload=>{if(!active)return;if(payload.eventType==="INSERT"||payload.eventType==="UPDATE")setMessages(cur=>mergeRecentMessages(cur,payload.new as TeamMessage));else if(payload.eventType==="DELETE")setMessages(cur=>cur.filter(m=>m.id!==(payload.old as TeamMessage).id));})
        .on("postgres_changes",{event:"*",schema:"public",table:"team_message_reactions",filter:"team_id=eq."+id},()=>{void loadExtras(id,messageIdsRef.current);})
        .on("postgres_changes",{event:"*",schema:"public",table:"team_message_reads",filter:"team_id=eq."+id},()=>{void loadExtras(id,messageIdsRef.current);})
        .on("broadcast",{event:"typing"},payload=>{const who=String(payload.payload?.user_id??"");if(who&&who!==authData.user.id){const existingTimer=typingExpiryTimers.current.get(who);if(existingTimer)clearTimeout(existingTimer);setTypingUsers(cur=>cur.includes(who)?cur:[...cur,who]);const expiryTimer=setTimeout(()=>{typingExpiryTimers.current.delete(who);setTypingUsers(cur=>cur.filter(x=>x!==who));},2500);typingExpiryTimers.current.set(who,expiryTimer);}})
        .on("presence",{event:"sync"},()=>{const state=channel?.presenceState()??{};setOnlineUsers(Object.keys(state).filter(x=>x!==authData.user.id));})
        .subscribe(async status=>{if(!active)return;setRealtimeStatus(status);if(status==="SUBSCRIBED"){chatChannel.current=channel;await channel?.track({user_id:authData.user.id,online_at:new Date().toISOString()});const loaded=await loadMessages(id);await loadExtras(id,loaded.map(message=>message.id));}});
    }catch(e){if(active)setError(e instanceof Error?e.message:"Unable to open team chat.");}finally{if(active)setLoading(false);}}
    void initialize();return()=>{active=false;chatChannel.current=null;if(typingTimer.current)clearTimeout(typingTimer.current);typingTimer.current=null;for(const timer of typingTimersForEffect.values())clearTimeout(timer);typingTimersForEffect.clear();if(channel)void supabase.removeChannel(channel);};
  },[loadMessages,loadExtras]);
  useEffect(()=>{messageIdsRef.current=messages.map(message=>message.id);},[messages]);
  const visibleMessages=useMemo(()=>messages.filter(m=>!m.deleted_at&&(!search.trim()||m.body.toLowerCase().includes(search.toLowerCase()))),[messages,search]);
  const pinned=visibleMessages.filter(m=>m.pinned_at);
  const unreadCount=messages.filter(m=>m.sender_id!==userId&&new Date(m.created_at).getTime()>Math.max(0,...receipts.filter(r=>r.user_id===userId).map(r=>new Date(r.last_read_at).getTime()))).length;
  useEffect(()=>{if(!teamId||!userId||!messages.length)return;const latest=messages[messages.length-1];void supabase.from("team_message_reads").upsert({team_id:teamId,user_id:userId,last_read_at:latest.created_at},{onConflict:"team_id,user_id"});},[teamId,userId,messages]);
  async function sendMessage(event:FormEvent<HTMLFormElement>){event.preventDefault();const body=draft.trim();if(!body||body.length>MESSAGE_LIMIT||sending||!teamId||!userId)return;setSending(true);setError("");try{
    if(editing){const {error:e}=await supabase.from("team_messages").update({body,edited_at:new Date().toISOString()}).eq("id",editing.id).eq("sender_id",userId);if(e)throw e;setMessages(cur=>cur.map(m=>m.id===editing.id?{...m,body,edited_at:new Date().toISOString()}:m));}
    else{const {data,error:e}=await supabase.from("team_messages").insert({team_id:teamId,sender_id:userId,body,reply_to_message_id:replyTo?.id??null}).select("id,team_id,sender_id,body,created_at,reply_to_message_id,edited_at,deleted_at,pinned_at,pinned_by").single();if(e)throw e;setMessages(cur=>mergeRecentMessages(cur,data as TeamMessage));}
    setDraft("");setReplyTo(null);setEditing(null);setShowEmoji(false);
  }catch(e){setError(e instanceof Error?e.message:"Message could not be sent.");}finally{setSending(false);}}
  async function toggleReaction(messageId:string,emoji:string){if(!userId)return;const existing=reactions.find(r=>r.message_id===messageId&&r.user_id===userId&&r.emoji===emoji);const result=existing?await supabase.from("team_message_reactions").delete().eq("id",existing.id):await supabase.from("team_message_reactions").insert({message_id:messageId,team_id:teamId,user_id:userId,emoji});if(result.error)setError(result.error.message);else await loadExtras(teamId,messageIdsRef.current);}
  async function removeMessage(message:TeamMessage){if(!window.confirm("Delete this message?"))return;const {error:e}=await supabase.from("team_messages").delete().eq("id",message.id).eq("sender_id",userId);if(e)setError(e.message);else setMessages(cur=>cur.filter(m=>m.id!==message.id));}
  async function togglePin(message:TeamMessage){const pinnedAt=message.pinned_at?null:new Date().toISOString();const {error:e}=await supabase.from("team_messages").update({pinned_at:pinnedAt,pinned_by:pinnedAt?userId:null}).eq("id",message.id).eq("sender_id",userId);if(e)setError(e.message);else setMessages(cur=>cur.map(m=>m.id===message.id?{...m,pinned_at:pinnedAt,pinned_by:pinnedAt?userId:null}:m));}
  function onDraftChange(value:string){setDraft(value);if(!teamId||!userId||typingTimer.current)return;typingTimer.current=setTimeout(()=>{typingTimer.current=null;void chatChannel.current?.send({type:"broadcast",event:"typing",payload:{user_id:userId}});},500);}
  function startEdit(message:TeamMessage){setEditing(message);setReplyTo(null);setDraft(message.body);}
  function startReply(message:TeamMessage){setReplyTo(message);setEditing(null);}
  return <main className="platform-page platform-wide incident-chat-page">
    <header className="platform-header"><div><p className="platform-eyebrow">DEVOPS INSIGHT AI / WORKSPACE</p><h1>Team chat</h1><p>Stay connected with your workspace team, anytime.</p></div><Link to="/dashboard"><ArrowLeft size={16}/> Back to workspace</Link></header>
    {loading?<section className="platform-card"><p role="status">Opening team chat…</p></section>:error&&!teamId?<section className="platform-card"><p className="platform-error" role="alert">{error}</p><Link className="incident-back-link" to="/teams">Open workspaces</Link></section>:
    <><section className="platform-card incident-context"><div><span className="platform-status">Workspace conversation</span><h2>{teamName}</h2><p>General chat · Available anytime</p></div><div className="incident-context-actions"><span className="incident-secure-note"><ShieldCheck size={14}/> Workspace members only</span><span className="incident-secure-note"><Users size={14}/> {onlineUsers.length+1} online</span></div></section>
    <section className="platform-card incident-chat-card" aria-label="Workspace team conversation">
      <div className="incident-chat-heading"><div><h2><MessageCircle size={19}/> Team conversation</h2><p>Talk with your workspace members about anything.</p></div><div className="incident-chat-tools"><label className="incident-search"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search messages…" aria-label="Search messages"/></label><span className={"incident-connection "+(realtimeStatus==="SUBSCRIBED"?"connected":"")}><span aria-hidden="true"/>{realtimeStatus==="SUBSCRIBED"?"Live":"Reconnecting"}</span></div></div>
      {unreadCount>0&&<div className="incident-unread"><CheckCheck size={14}/>{unreadCount} unread messages</div>}
      {pinned.length>0&&<div className="incident-pinned"><Pin size={14}/><strong>Pinned:</strong> {pinned.map(m=>m.body).join(" · ")}</div>}
      <div className="incident-message-list" ref={listRef} aria-live="polite" aria-relevant="additions">
        {visibleMessages.length===0?<div className="incident-empty"><MessageCircle size={26}/><strong>{search?"No matching messages":"Start the team conversation"}</strong><p>{search?"Try another search term.":"Share updates, ask questions, or coordinate work with your team."}</p></div>:
        visibleMessages.map(message=>{const own=message.sender_id===userId;const reply=message.reply_to_message_id?messages.find(m=>m.id===message.reply_to_message_id):null;const grouped=REACTIONS.map(emoji=>({emoji,count:reactions.filter(r=>r.message_id===message.id&&r.emoji===emoji).length,mine:reactions.some(r=>r.message_id===message.id&&r.user_id===userId&&r.emoji===emoji)})).filter(x=>x.count>0);return <article className={"incident-message "+(own?"own":"")} key={message.id}>
          {reply&&<div className="incident-reply-quote">↳ {reply.body}</div>}
          <div className="incident-message-meta"><strong>{own?"You":"Teammate "+message.sender_id.slice(0,8)}</strong><time dateTime={message.created_at}>{displayTime(message.created_at)}</time>{message.edited_at&&<small>edited</small>}</div>
          <p>{message.body}</p>
          <div className="incident-message-actions"><button type="button" onClick={()=>startReply(message)} aria-label="Reply"><Reply size={13}/></button>{own&&<><button type="button" onClick={()=>startEdit(message)} aria-label="Edit"><Pencil size={13}/></button><button type="button" onClick={()=>void removeMessage(message)} aria-label="Delete"><Trash2 size={13}/></button><button type="button" onClick={()=>void togglePin(message)} aria-label={message.pinned_at?"Unpin":"Pin"}>{message.pinned_at?<PinOff size={13}/>:<Pin size={13}/>}</button></>}</div>
          <div className="incident-reactions">{grouped.map(g=><button type="button" key={g.emoji} className={g.mine?"selected":""} onClick={()=>void toggleReaction(message.id,g.emoji)}>{g.emoji} {g.count}</button>)}<div className="incident-reaction-add">{REACTIONS.map(emoji=><button type="button" key={emoji} onClick={()=>void toggleReaction(message.id,emoji)} aria-label={"React "+emoji}>{emoji}</button>)}</div></div>{own&&receipts.some(r=>r.user_id!==userId&&new Date(r.last_read_at).getTime()>=new Date(message.created_at).getTime())&&<small className="incident-seen">Seen by teammate</small>}
        </article>;})}
      </div>
      {typingUsers.length>0&&<p className="incident-typing" aria-live="polite">A teammate is typing…</p>}
      {error&&<p className="platform-error" role="alert">{error}</p>}
      <form className="incident-composer" onSubmit={sendMessage}>
        {(replyTo||editing)&&<div className="incident-compose-context"><span>{editing?"Editing message": "Replying to "+(replyTo?.sender_id===userId?"yourself":"teammate")}</span><button type="button" onClick={()=>{setReplyTo(null);setEditing(null);setDraft("");}} aria-label="Cancel"><X size={14}/></button></div>}
        <MissionModePicker onSelect={(phrase)=>setDraft(current=>current?current+" "+phrase:phrase)} disabled={sending}/>
        <label className="sr-only" htmlFor="team-chat-message">Write a message</label><textarea id="team-chat-message" value={draft} onChange={e=>onDraftChange(e.target.value)} maxLength={MESSAGE_LIMIT} rows={3} placeholder="Write a message to your team…" disabled={sending}/>
        {showEmoji&&<div className="incident-emoji-picker">{EMOJIS.map(emoji=><button type="button" key={emoji} onClick={()=>setDraft(v=>v+emoji)}>{emoji}</button>)}</div>}
        <div className="incident-composer-footer"><div className="incident-composer-tools"><button type="button" onClick={()=>setShowEmoji(v=>!v)} aria-label="Add emoji"><Smile size={16}/> Emoji</button><span>{draft.length}/{MESSAGE_LIMIT}</span></div><button type="submit" disabled={sending||!draft.trim()||draft.length>MESSAGE_LIMIT}><Send size={15}/>{sending?(editing?"Saving…":"Sending…"):(editing?"Save changes":"Send message")}</button></div>
      </form>
    </section></>}
  </main>;
}
