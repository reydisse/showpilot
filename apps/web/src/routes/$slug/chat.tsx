import { connectionLabel } from "@/lib/connection-state";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ChatShareDialog } from "@/components/chat/ChatShareDialog";
import { QrCode, Users, Link2, LockKeyhole, Wifi, MessageSquare, UserRoundPlus, CalendarDays, Hash, Search, UserCheck } from "lucide-react";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { ChatPassRevocation } from "@/components/chat/ChatPassRevocation";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { useChat } from "@/hooks/useChat";
import { getOrgSettings } from "@/lib/settings";
import { getChatMembers } from "@/lib/chat-collaboration";
import { useRundownSync } from "@/hooks/useRundownSync";
import { getRundownOpeningDate } from "@/lib/rundown";
import { getTodayDateString } from "@/lib/utils";
import { ROLE_META, normalizeRole } from "@/lib/permissions";
import { tmEyebrow, tmLink, tmSecondary } from "@/components/dashboard/tm-a";

function roleLabel(role: string) {
  const normalized = normalizeRole(role);
  return normalized ? ROLE_META[normalized]?.label ?? role : role;
}

function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

export const Route = createFileRoute("/$slug/chat")({
  validateSearch: (search: Record<string, unknown>) => ({ room: typeof search.room === "string" ? search.room : "production", message: typeof search.message === "string" ? search.message : undefined }),
  pendingComponent: () => <PageSkeleton />,
  loader: async ({ context }) => {
    const { withPermission } = await import("@/lib/route-permissions");
    await withPermission(context.role, "chat:access", context.slug, context.orgId);
    const [members, settings] = await Promise.all([
      getChatMembers({ data: { orgId: context.orgId } }),
      getOrgSettings({ data: { orgId: context.orgId } }),
    ]);
    const opening = await getRundownOpeningDate({ data: { orgId: context.orgId, today: getTodayDateString(settings["org-timezone"]) } });
    return { orgId: context.orgId, slug: context.slug, userId: context.user.id, userName: context.user.name, userRole: context.role, members, showId: opening.showId, serviceDate: opening.serviceDate };
  },
  component: ChatPage,
});

function ChatPage() {
  const { orgId, userId, userName, userRole, members, showId, serviceDate } = Route.useLoaderData();
  const { room: requestedRoom, message: focusedMessageId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const roomId = requestedRoom;
  const dmUserIds = roomId.startsWith("dm:") ? roomId.split(":").slice(1) : [];
  const isOwnDm = dmUserIds.length === 2 && dmUserIds[0] < dmUserIds[1] && dmUserIds.includes(userId);
  const dmMember = isOwnDm ? members.find(member => dmUserIds.includes(member.userId) && member.userId !== userId) : undefined;
  const roomAvailable = roomId === "production" || roomId === "planning" || Boolean(dmMember);
  const roomTitle = roomId === "planning" ? "Planning Room" : dmMember ? dmMember.name : roomId === "production" ? "Production Chat" : "Conversation unavailable";
  const roomSubtitle = roomId === "planning" ? "Plan together before the show" : dmMember ? `Direct message · ${roleLabel(dmMember.role)}` : "Crew channel";
  const { mutations, retryMutation, dismissMutation, notifications, retryNotifications, messages, sendMessage, attachmentDraft, composer, editMessage, deleteMessage, votePoll, setReaction, connectionStatus, connectionUpdatedAt, retryConnection, unreadCount, typingUsers, setTyping, readReceipts, gatewayStatus, hydrated, markRead, hasOlderMessages, loadingOlderMessages, olderMessagesError, loadOlderMessages, retryQueuedMessage, cancelQueuedMessage } = useChat({ orgId: roomAvailable ? orgId : "", roomId, isVisible: true, senderName: userName, senderRole: userRole, currentUserId: userId });
  const rundown = useRundownSync(orgId, serviceDate, showId);
  const liveItem = rundown.timer.playback === "play"
    ? rundown.items.find((item) => item.id === rundown.timer.currentItemId)?.title ?? null
    : null;
  const [shareOpen, setShareOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [planningShareOpen, setPlanningShareOpen] = useState(false);
  const [revokedToken, setRevokedToken] = useState<string | null>(null);
  const canInvite = ["owner", "admin", "td", "pd", "pm", "sm", "stageManager", "tm"].includes(userRole);
  const openRoom = (nextRoom: string) => void navigate({ search: { room: nextRoom, message: undefined } });
  const directRoomFor = (otherUserId: string) => `dm:${[userId, otherUserId].sort().join(":")}`;
  const visibleMembers = members.filter((member) => member.userId !== userId && member.name.toLowerCase().includes(memberSearch.toLowerCase()));
  const openPlanningShare = () => setPlanningShareOpen(true);

  return (
    <div className="schedule-a relative grid h-full min-h-0 overflow-hidden bg-board-bg lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="flex min-h-0 min-w-0 flex-col border-[var(--sa-border)] lg:border-r">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--sa-border)] p-2 lg:hidden">
          {canInvite && <ChatPassRevocation orgId={orgId} onRevoked={setRevokedToken} />}
          <div className="flex items-center gap-2 lg:hidden">
            <select value={roomId} onChange={(event) => openRoom(event.target.value)} aria-label="Switch chat room" className="min-h-11 max-w-44 rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface)] px-2.5 py-2 text-[13px] font-medium text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500">
              {!roomAvailable && <option value={roomId}>Conversation unavailable</option>}
              <optgroup label="Rooms">
                <option value="production">Production Chat</option>
                <option value="planning">Planning Room</option>
              </optgroup>
              <optgroup label="Direct messages">
                {members.filter(member => member.userId !== userId).map(member => <option key={member.userId} value={directRoomFor(member.userId)}>{member.name}</option>)}
              </optgroup>
            </select>
            {canInvite && roomId === "production" ? <button onClick={() => setShareOpen(true)} aria-label="Invite guest crew" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text" title="Invite guest crew"><Users className="h-4 w-4" /></button> : null}
            {canInvite && roomId === "planning" ? <button onClick={openPlanningShare} aria-label="Share Planning Room" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text" title="Share Planning Room"><UserCheck className="h-4 w-4" /></button> : null}
          </div>
        </div>
        {!roomAvailable ? <div role="alert" className="m-5 flex flex-col items-start gap-3 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] p-5">
          <h1 className="text-[17px] font-semibold text-board-text">Conversation unavailable</h1>
          <p className="text-[13px] text-[var(--sa-ink-2)]">This room does not exist or is not available to your account.</p>
          <button onClick={() => openRoom("production")} className={tmSecondary}>Open Production Chat</button>
        </div> : <ChatPanel
          key={`${orgId}:${roomId}`}
          messages={messages}
          connectionStatus={connectionStatus}
          unreadCount={unreadCount}
          onSendMessage={sendMessage}
          attachmentDraft={attachmentDraft} composer={composer}
          gatewayStatus={gatewayStatus}
          hydrated={hydrated} connectionUpdatedAt={connectionUpdatedAt} onReconnect={retryConnection}
          onReadThrough={markRead}
          hasOlderMessages={hasOlderMessages}
          loadingOlderMessages={loadingOlderMessages}
          olderMessagesError={olderMessagesError}
          onLoadOlderMessages={loadOlderMessages}
          mutations={mutations} onRetryMutation={retryMutation} onDismissMutation={dismissMutation}
          notifications={notifications} onRetryNotifications={retryNotifications}
          onRetryQueuedMessage={retryQueuedMessage}
          onCancelQueuedMessage={cancelQueuedMessage}
          onEditMessage={editMessage}
          onDeleteMessage={deleteMessage}
          onVotePoll={votePoll}
          onSetReaction={setReaction}
          mentionMembers={members.filter((member) => member.userId !== userId)}
          focusedMessageId={focusedMessageId}
          currentUserName={userName}
          currentUserId={userId}
          title={roomTitle}
          subtitle={roomSubtitle}
          typingUsers={typingUsers}
          onTypingChange={setTyping}
          seenThrough={dmMember ? readReceipts[dmMember.userId] : undefined}
          className="min-h-0 flex-1"
          liveStatus={liveItem}

        />}
      </div>

      <aside className="hidden min-h-0 overflow-y-auto bg-[var(--sa-surface)] lg:block">
        <div className="border-b border-[var(--sa-border)] px-5 py-4"><h2 className="text-[15px] font-semibold text-board-text">Room details</h2><p className="mt-0.5 truncate text-xs text-[var(--sa-ink-2)]">{roomTitle}</p></div>
        <div className="flex flex-col gap-6 p-5">
          <section>
            <p className={tmEyebrow}>Rooms</p>
            <div className="mt-2 flex flex-col gap-1">
              <button onClick={() => openRoom("production")} aria-current={roomId === "production" ? "page" : undefined} className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg border px-2.5 text-left text-[13px] max-lg:min-h-11 ${roomId === "production" ? "border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] font-semibold text-board-text" : "border-transparent text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text"}`}><Hash className="h-3.5 w-3.5" />Production Chat</button>
              <button onClick={() => openRoom("planning")} aria-current={roomId === "planning" ? "page" : undefined} className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg border px-2.5 text-left text-[13px] max-lg:min-h-11 ${roomId === "planning" ? "border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] font-semibold text-board-text" : "border-transparent text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text"}`}><CalendarDays className="h-3.5 w-3.5" /><span className="min-w-0 flex-1">Planning Room</span></button>
            </div>
          </section>
          <section>
            <div className="flex items-center justify-between"><p className={tmEyebrow}>Direct messages</p><MessageSquare aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)]" /></div>
            <div className="relative mt-2"><Search aria-hidden="true" className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sa-ink-3)]" /><input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} aria-label="Find a teammate" placeholder="Find a teammate" className="h-9 w-full rounded-lg border border-[var(--sa-border-strong)] bg-board-bg pl-8 pr-2 text-[13px] text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11" /></div>
            <div className="mt-2 flex flex-col gap-0.5">{visibleMembers.map((member) => { const dmRoom = directRoomFor(member.userId); return <button key={member.userId} onClick={() => openRoom(dmRoom)} aria-current={roomId === dmRoom ? "page" : undefined} className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${roomId === dmRoom ? "bg-[var(--sa-surface-2)]" : "hover:bg-[var(--sa-surface-2)]"}`}><span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-3)] text-[10px] font-semibold text-[var(--sa-ink-2)]">{initialsOf(member.name)}</span><span className="min-w-0"><span className="block truncate text-[13px] font-medium text-board-text">{member.name}</span><span className="block truncate text-[11px] text-[var(--sa-ink-3)]">{roleLabel(member.role)}</span></span></button>; })}{visibleMembers.length === 0 && <p className="py-2 text-xs text-[var(--sa-ink-2)]">{memberSearch ? "No teammates match your search." : "No other teammates yet."}</p>}</div>
          </section>
          <section>
            <p className={tmEyebrow}>Room access</p>
            <div className="mt-3 flex gap-3"><div aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--sa-ok)]/30 bg-[var(--sa-ok)]/10 text-[var(--sa-ok)]"><LockKeyhole className="h-3.5 w-3.5" /></div><div><p className="text-[13px] font-medium text-board-text">{dmMember ? "Private to both participants" : roomAvailable ? "Workspace chat access" : "Room unavailable"}</p><p className="mt-0.5 text-xs leading-[1.45] text-[var(--sa-ink-2)]">{dmMember ? `Only you and ${dmMember.name} can open this conversation.` : roomAvailable ? "Members with chat access can open this room directly." : "Choose a room or teammate to continue."}</p></div></div>
          </section>
          {roomId === "production" && <section>
            <div className="flex items-center justify-between"><p className={tmEyebrow}>Guest crew</p><UserRoundPlus aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)]" /></div>
            <p className="mt-2 text-xs leading-[1.45] text-[var(--sa-ink-2)]">Bring temporary operators into this room with an expiring QR pass.</p>
            {canInvite && <div className="mt-3 flex flex-col items-start gap-2">
              <button onClick={() => setShareOpen(true)} className={tmSecondary}><QrCode className="h-3.5 w-3.5" />Invite crew</button>
              <ChatPassRevocation orgId={orgId} onRevoked={setRevokedToken} triggerClassName={tmLink} />
            </div>}
          </section>}
          {roomId === "planning" && canInvite && <section>
            <div className="flex items-center justify-between"><p className={tmEyebrow}>Targeted access</p><UserCheck aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)]" /></div>
            <p className="mt-2 text-xs leading-[1.45] text-[var(--sa-ink-2)]">Send selected members an expiring link that opens this Planning Room.</p>
            <div className="mt-3 flex flex-col items-start gap-2">
              <button onClick={openPlanningShare} className={tmSecondary}><Link2 className="h-3.5 w-3.5" />Share with members</button>
              <ChatPassRevocation orgId={orgId} onRevoked={setRevokedToken} triggerClassName={tmLink} />
            </div>
          </section>}
          <section>
            <p className={tmEyebrow}>Connection</p>
            <div className="mt-3 flex items-center gap-2.5"><Wifi aria-hidden="true" className={`h-4 w-4 ${connectionStatus === "connected" ? "text-[var(--sa-ok)]" : "text-[var(--sa-ink-3)]"}`} /><div><p className="text-[13px] font-medium text-board-text">{connectionLabel[connectionStatus]}</p><p className="text-xs text-[var(--sa-ink-2)]">{roomId !== "production" || gatewayStatus.platform === null ? "ShowPilot Chat" : `ShowPilot Chat · ${gatewayStatus.platform} synced`}</p></div></div>
          </section>
          {roomId === "production" && <div className="rounded-xl border border-[var(--sa-border)] bg-board-bg/40 p-3.5"><MessageSquare aria-hidden="true" className="h-4 w-4 text-[var(--sa-ink-2)]" /><p className="mt-2 text-[13px] font-semibold text-board-text">One room for the whole production</p><p className="mt-1 text-xs leading-[1.45] text-[var(--sa-ink-2)]">Messages, cues and urgent alerts stay together during the show.</p></div>}
        </div>
      </aside>

      {canInvite && <>
        <ChatShareDialog key={`${orgId}:crew`} orgId={orgId} scope="crew-chat" members={members} open={shareOpen} onOpenChange={setShareOpen} revokedToken={revokedToken} />
        <ChatShareDialog key={`${orgId}:planning`} orgId={orgId} scope="planning-chat" members={members.filter(member => member.userId !== userId)} open={planningShareOpen} onOpenChange={setPlanningShareOpen} revokedToken={revokedToken} />
      </>}

    </div>
  );
}
