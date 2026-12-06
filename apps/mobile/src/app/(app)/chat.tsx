import { plainFailure } from "@showpilot/shared/ui-feedback";
import { FailureText } from "@/components/failure-text";
import { QuietActivity } from "@/components/quiet-activity";
import { attachmentDeadline } from "@showpilot/shared/chat-attachment-draft";
import { useChatAttachments } from "@/hooks/use-chat-attachments";
import { ChatAttachmentStatus } from "@/components/chat-attachment-status";
import { chatEditTime } from "@showpilot/shared/chat-mutation";
import { ChatMutationTrackedError } from "@showpilot/shared/chat-mutation-tracker";
import { ChatMutationStatus } from "@/components/chat-mutation-status";
import { ChatInvitationSheet } from "@/components/chat-invitation-sheet";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isEmojiReaction } from "@showpilot/shared";
import { useQuery } from "@tanstack/react-query";
import Check from "lucide-react-native/icons/check";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Plus from "lucide-react-native/icons/plus";
import SquarePen from "lucide-react-native/icons/square-pen";
import CornerUpLeft from "lucide-react-native/icons/corner-up-left";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import ImageIcon from "lucide-react-native/icons/image";
import Pencil from "lucide-react-native/icons/pencil";
import Send from "lucide-react-native/icons/send";
import Share2 from "lucide-react-native/icons/share-2";
import Trash2 from "lucide-react-native/icons/trash-2";
import X from "lucide-react-native/icons/x";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "@/lib/haptics";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ListRenderItem,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Page } from "@/components/page";
import { ChatRooms } from "@/components/chat-rooms";
import { roleLabel } from "@/lib/role-label";
import { timerElapsed } from "@/lib/rundown-state";
import { clock } from "@/lib/run-state";
import { ChatDeliveryStatus } from "@/components/chat-delivery-status";
import { LoadingView } from "@/components/loading-view";
import { useChatComposer } from "@/hooks/use-chat-composer";
import { useChatRelay, type MobileChatMessage } from "@/hooks/use-chat-relay";
import { useScreenFocus } from "@/hooks/use-screen-polling";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useRundownRelay } from "@/hooks/use-rundown-relay";
import { authClient } from "@/lib/auth-client";
import { getNativeCookieHeader } from "@/lib/auth-transport";
import { mobileChatReactionEmojis, type MobileChatReactionEmoji } from "@/lib/chat-history";
import { SHOWPILOT_URL } from "@/lib/env";
import {
  blockMobileUser,
  downloadMobileChatAttachment,
  getMobileChatMembers,
  getMobileContentSafety,
  getMobileRundown,
  reportMobileContent,
  type MobileChatAttachment,
  type MobileChatMember,
  type MobileRundown,
} from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";
import { AppButton } from "@/components/app-button";

const MESSAGE_GROUP_WINDOW_MS = 5 * 60 * 1000;

function readableChatText(text: string) {
  return text.replace(/<@([^|>]+)\|([^>]+)>/g, "@$2");
}

function directMessageRoom(firstUserId: string, secondUserId: string) {
  return `dm:${[firstUserId, secondUserId].sort().join(":")}`;
}

function messagesBelongToSameGroup(previous: MobileChatMessage | undefined, current: MobileChatMessage | undefined) {
  if (!previous || !current || previous.type !== "text" || current.type !== "text") return false;
  const sameSender = previous.senderId && current.senderId
    ? previous.senderId === current.senderId
    : previous.senderName === current.senderName;
  return sameSender
    && current.timestamp >= previous.timestamp
    && current.timestamp - previous.timestamp < MESSAGE_GROUP_WINDOW_MS;
}

function absoluteChatFileUrl(url: string) {
  return new URL(url, SHOWPILOT_URL).toString();
}

interface MessageCardProps {
  attachmentHeaders: Record<string, string>;
  currentUserId?: string;
  groupedWithNext: boolean;
  groupedWithPrevious: boolean;
  message: MobileChatMessage;
  own: boolean;
  seen: boolean;
  onLongPress: (message: MobileChatMessage) => void;
  onOpenAttachment: (attachment: NonNullable<MobileChatMessage["attachments"]>[number]) => void;
  onToggleReaction: (message: MobileChatMessage, emoji: MobileChatReactionEmoji) => void;
  onVote: (messageId: string, optionId: string, expectedOptionId: string | null) => void;
  mutationPending: boolean;
  avatarUrl?: string | null;
  onReply: (message: MobileChatMessage) => void;
}

const MessageCard = memo(function MessageCard({
  attachmentHeaders,
  currentUserId,
  groupedWithNext,
  groupedWithPrevious,
  message,
  own,
  seen,
  onLongPress,
  onOpenAttachment,
  onToggleReaction,
  onVote,
  mutationPending,
  avatarUrl,
  onReply,
}: MessageCardProps) {
  const styles = useStyles();
  const deleted = Boolean(message.deletedAt);
  const operational = message.type === "cue" || message.type === "alert";
  const showAvatar = !own && !operational && !groupedWithNext;
  const showSender = operational || (!own && !groupedWithPrevious);
  const showMeta = operational
    || !groupedWithNext
    || Boolean(message.editedAt || message.external || message.externalDelivery);
  const imageOnly = !deleted
    && !message.text.trim()
    && !message.replyTo
    && !message.poll
    && message.attachments?.length === 1
    && message.attachments[0]?.mimeType.startsWith("image/");
  const translateX = useRef(new Animated.Value(0)).current;
  const swipeResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => !deleted
      && gesture.dx > 10
      && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
    onPanResponderMove: (_event, gesture) => {
      translateX.setValue(Math.max(0, Math.min(72, gesture.dx)));
    },
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dx >= 54) {
        onReply(message);
        void Haptics.selectionAsync();
      }
      Animated.spring(translateX, { toValue: 0, damping: 18, stiffness: 240, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      Animated.spring(translateX, { toValue: 0, damping: 18, stiffness: 240, useNativeDriver: true }).start();
    },
  }), [deleted, message, onReply, translateX]);
  return (
    <View style={styles.swipeContainer}>
      <View style={styles.swipeReplyAction}><CornerUpLeft color={styles.swipeReplyIcon.color} size={21} /><Text style={styles.swipeReplyText}>Reply</Text></View>
      <Animated.View style={[styles.swipeSurface, { transform: [{ translateX }] }]} {...swipeResponder.panHandlers}>
      <Pressable
        accessible={false}
        accessibilityHint="Swipe right to reply. Hold for more message actions."
        accessibilityLabel={`${own ? "You" : message.senderName}: ${readableChatText(message.text) || "attachment"}`}
        delayLongPress={350}
        onLongPress={() => onLongPress(message)}
        style={[
          styles.messageRow,
          own && !operational && styles.messageRowOwn,
          operational && styles.messageRowOperational,
          groupedWithPrevious && !operational && styles.messageRowGrouped,
        ]}
      >
      {!own && !operational ? (showAvatar
        ? (avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImage} /> : <View style={styles.avatarBubble}><Text style={styles.avatarBubbleText}>{message.senderName.trim().slice(0, 1).toUpperCase() || "?"}</Text></View>)
        : <View style={styles.avatarSpacer} />) : null}
      <View style={[styles.messageColumn, own && !operational && styles.messageColumnOwn, operational && styles.messageColumnOperational]}>
        {showSender ? <Text numberOfLines={1} style={[styles.sender, operational && styles.senderOperational]}>{message.senderName}</Text> : null}
        <View style={[
          styles.messageBubble,
          own && !operational && styles.messageBubbleOwn,
          groupedWithPrevious && !own && !operational && styles.messageBubbleGroupedPrevious,
          groupedWithNext && !own && !operational && styles.messageBubbleGroupedNext,
          groupedWithPrevious && own && !operational && styles.messageBubbleOwnGroupedPrevious,
          groupedWithNext && own && !operational && styles.messageBubbleOwnGroupedNext,
          operational && styles.messageBubbleOperational,
          message.type === "alert" && styles.messageBubbleAlert,
          message.type === "cue" && styles.messageBubbleCue,
          imageOnly && styles.messageBubbleImageOnly,
        ]}>
        {operational ? <Text style={[styles.messageKindLabel, message.type === "alert" && styles.messageKindLabelAlert]}>{message.type}</Text> : null}
        {message.replyTo && !deleted ? (
          <View style={[styles.replyReference, own && !operational && styles.replyReferenceOwn]}>
            <Text numberOfLines={1} style={[styles.replySender, own && !operational && styles.replySenderOwn]}>{message.replyTo.senderName}</Text>
            <Text numberOfLines={1} style={[styles.replyText, own && !operational && styles.replyTextOwn]}>{readableChatText(message.replyTo.text) || "Attachment"}</Text>
          </View>
        ) : null}
        {deleted || message.text ? <Text style={[styles.messageText, own && !operational && styles.messageTextOwn, deleted && styles.deleted]}>{deleted ? "Message deleted" : readableChatText(message.text)}</Text> : null}
        {!deleted && message.attachments?.map((attachment) => {
        const isImage = attachment.mimeType.startsWith("image/");
        return (
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${attachment.name}`} key={attachment.id} onPress={() => onOpenAttachment(attachment)} style={[styles.attachment, own && styles.attachmentOwn, imageOnly && styles.attachmentImageOnly]}>
            {isImage ? (
              <View style={styles.attachmentImageFrame}>
                <Image
                  resizeMode="cover"
                  source={{ uri: absoluteChatFileUrl(attachment.url), headers: attachmentHeaders }}
                  style={styles.attachmentImage}
                />
                <View pointerEvents="none" style={styles.attachmentOpenBadge}><ImageIcon color={styles.attachmentOpenIcon.color} size={15} /></View>
              </View>
            ) : <ImageIcon color={styles.attachmentName.color} size={20} />}
            {!isImage ? <View style={styles.attachmentCopy}>
              <Text numberOfLines={1} style={[styles.attachmentName, own && styles.attachmentNameOwn]}>{attachment.name}</Text>
              <Text style={[styles.attachmentMeta, own && styles.attachmentMetaOwn]}>{Math.max(1, Math.ceil(attachment.size / 1024))} KB · Tap to open</Text>
            </View> : null}
          </Pressable>
        );
        })}
        {!deleted && message.poll ? (
        <View style={styles.poll}>
          <Text style={styles.pollQuestion}>{message.poll.question}</Text>
          {message.poll.options.map((option) => {
            const selected = Boolean(currentUserId && option.voterIds.includes(currentUserId));
            return (
              <Pressable accessibilityRole="button" disabled={mutationPending} accessibilityState={{ selected, disabled: mutationPending }} key={option.id} onPress={() => onVote(message.id, option.id, message.poll?.options.find(item => currentUserId && item.voterIds.includes(currentUserId))?.id ?? null)} style={[styles.pollOption, selected && styles.pollOptionSelected]}>
                <View style={[styles.pollCheck, selected && styles.pollCheckSelected]}>{selected ? <Check color={styles.pollCheckMark.color} size={11} strokeWidth={3} /> : null}</View>
                <Text style={styles.pollOptionText}>{option.text}</Text>
                <Text style={styles.pollCount}>{option.voterIds.length}</Text>
              </Pressable>
            );
          })}
        </View>
        ) : null}
        </View>
        {!deleted && message.reactions?.some((reaction) => reaction.userIds.length > 0) ? (
          <View style={styles.reactions}>
            {message.reactions.filter((reaction) => reaction.userIds.length > 0).map((reaction) => {
            const selected = Boolean(currentUserId && reaction.userIds.includes(currentUserId));
            return (
              <Pressable accessibilityRole="button" disabled={mutationPending} accessibilityState={{ selected, disabled: mutationPending }} key={reaction.emoji} onPress={() => onToggleReaction(message, reaction.emoji)} style={styles.reaction}>
                <Text style={[styles.reactionText, selected && styles.reactionTextSelected]}>{reaction.emoji} {reaction.userIds.length}</Text>
              </Pressable>
            );
            })}
          </View>
        ) : null}
        {showMeta || !deleted ? <View style={[styles.messageMeta, own && !operational && styles.messageMetaOwn]}>
          {showMeta ? <>
          {message.external ? <Text style={styles.gatewayBadge}>{message.external.platform}</Text> : null}
          <Text style={styles.time}>{new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
          {message.editedAt && !deleted ? <Text style={styles.edited}>edited</Text> : null}
          {own && seen ? <Text style={styles.seen}>Seen</Text> : null}
          </> : null}
          {!deleted ? <Pressable accessibilityRole="button" accessibilityLabel={`Message actions: ${readableChatText(message.text).slice(0, 80) || "attachment"}`} onPress={() => onLongPress(message)} style={styles.messageActions}><Ellipsis color={styles.time.color} size={20} /></Pressable> : null}
        </View> : null}

        {message.externalDelivery?.status === "failed" ? <Text style={styles.deliveryFailed}>Your message could not reach {message.externalDelivery.platform}.</Text> : null}
      </View>
      </Pressable>
      </Animated.View>
    </View>
  );
});

/** The Now-live strip: ties chat to the running show. Tapping it opens Run. */
function LiveChatStatus({ detail, orgId, onOpenRun }: { detail: MobileRundown; orgId: string; onOpenRun: () => void }) {
  const styles = useStyles();
  const relay = useRundownRelay(orgId, detail.show.serviceDate, detail.show.id);
  const sameRoom = relay.showId === detail.show.id && relay.serviceDate === detail.show.serviceDate;
  const hasRelayState = sameRoom && relay.initialized;
  const relayIsAuthoritative = relay.status === "connected" && relay.hydrated && hasRelayState;
  const timer = hasRelayState ? relay.timer : detail.timer;
  const items = hasRelayState ? relay.items : detail.items;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (timer.playback !== "play") return;
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, [timer.playback]);
  if (!relayIsAuthoritative) return relay.lastError ? <View style={{ gap: 8 }}>
    <FailureText accessibilityRole="alert" style={styles.error}>The show could not be updated.</FailureText>
    <AppButton label="Retry live connection" variant="secondary" onPress={relay.retryConnection} />
  </View> : null;
  if (timer.playback === "stop" || !timer.currentItemId) return null;
  const currentItem = items.find((item) => item.id === timer.currentItemId);
  if (!currentItem) return null;
  const remaining = timer.mode === "count-down" ? currentItem.duration - timerElapsed(timer, now) : timerElapsed(timer, now);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Rundown live: ${currentItem.title}, ${clock(remaining)}. Open Run`} onPress={onOpenRun} style={({ pressed }) => [styles.liveStatus, pressed && styles.pressed]}>
      <View style={styles.liveDot} />
      <View style={styles.liveCopy}>
        <Text style={styles.liveLabel}>{timer.playback === "pause" ? "Rundown paused" : "Rundown live"}</Text>
        <Text numberOfLines={1} style={styles.liveItem}>{currentItem.title}</Text>
      </View>
      <Text style={[styles.liveTimer, remaining < 0 && styles.liveTimerOver]}>{clock(remaining)}</Text>
      <ChevronRight color={styles.liveItem.color} size={18} />
    </Pressable>
  );
}

export default function ChatScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const router = useRouter();
  const viewport = useWindowDimensions();
  const isScreenFocused = useScreenFocus();
  const params = useLocalSearchParams<{ message?: string; room?: string }>();
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: session } = authClient.useSession();
  // Phone opens on the rooms list; a room param opens its thread. Wide screens show both.
  const wide = viewport.width >= 900;
  const roomParam = typeof params.room === "string" && params.room ? params.room : null;
  const showRoomsOnly = !roomParam && !wide;
  const requestedRoom = roomParam ?? "production";
  const roomParts = requestedRoom.split(":");
  const roomId = requestedRoom === "production" || requestedRoom === "planning"
    || (roomParts.length === 3 && roomParts[0] === "dm" && Boolean(roomParts[1]) && roomParts[1] < roomParts[2])
    ? requestedRoom
    : "production";
  const focusedMessageId = typeof params.message === "string" ? params.message : null;
  const relay = useChatRelay(organization?.id, roomId, session?.user.id);
  const mutationScope = JSON.stringify([session?.user.id, organization?.id, roomId]);
  const currentMutationScope = useRef(mutationScope); currentMutationScope.current = mutationScope;
  const [mutationError, setMutationError] = useState<{ scope: string; message: string; at: number } | null>(null);
  const mutationFailure = useCallback((error: unknown) => {
    if (currentMutationScope.current !== mutationScope) return;
    setMutationError(error instanceof ChatMutationTrackedError ? null : { scope: mutationScope, message: error instanceof Error ? error.message : "That change could not be made. Try again.", at: Date.now() });
  }, [mutationScope]);
  const blockedMessages = useMemo(() => new Set(relay.mutations.filter(item => item.state !== "settled" || item.result.cleanup !== "complete").map(item => item.command.messageId)), [relay.mutations]);
  const bootstrap = useMobileBootstrap();
  const openingShow = bootstrap.data?.shows[0];
  const canViewRundown = bootstrap.data?.identity.permissions.some((permission) => permission === "rundown:view" || permission === "rundown:control") ?? false;
  const liveRundownQuery = useQuery({
    queryKey: ["mobile-chat-live-rundown", organization?.id, openingShow?.id],
    queryFn: () => getMobileRundown(organization!.id, openingShow!.id),
    enabled: Boolean(organization?.id && openingShow?.id && canViewRundown),
    staleTime: 30_000,
  });
  const {
    deleteMessage,
    hydrated,
    markRead,
    messages,
    readReceipts,
    setReaction: mutateReaction,
    votePoll,
  } = relay;
  const membersQuery = useQuery({
    queryKey: ["mobile-chat-members", session?.user.id, organization?.id],
    queryFn: () => getMobileChatMembers(organization!.id, session!.user.id),
    enabled: Boolean(organization?.id && session?.user.id),
    staleTime: 60_000,
  });
  const safetyQuery = useQuery({
    queryKey: ["mobile-content-safety", organization?.id],
    queryFn: () => getMobileContentSafety(organization!.id),
    enabled: Boolean(organization?.id),
    staleTime: 60_000,
  });
  const composer = useChatComposer(session?.user.id, organization?.id, roomId);
  const { text, messageType, replyingTo, editing, pollQuestion, pollOptions, pollOpen } = composer.draft;
  const { setText, setMessageType, setReplyingTo, beginEdit, cancelEdit, setPollQuestion, setPollOptions, setPollOpen } = composer;
  const [previewAttachment, setPreviewAttachment] = useState<MobileChatAttachment | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<{ message: string; at: number } | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const previewGeneration = useRef(0);
  useEffect(() => {
    if (!previewAttachment || !previewLoading) return;
    const generation = previewGeneration.current;
    const timer = setTimeout(() => {
      if (previewGeneration.current !== generation) return;
      setPreviewLoading(false);
      setPreviewError({ message: "Opening the image timed out. Retry loading this image.", at: Date.now() });
    }, 20_000);
    return () => clearTimeout(timer);
  }, [previewAttachment, previewAttempt, previewLoading]);
  const attachments = useChatAttachments(session?.user.id, organization?.id, roomId);
  const attachment = attachments.ready[0];
  const [picker, setPicker] = useState<{ scope: string; kind: "photo" | "document"; busy: boolean; error?: string; at: number } | null>(null);
  const pickerController = useRef<AbortController | null>(null);
  const uploading = Boolean(picker?.scope === mutationScope && picker.busy) || attachments.work.length > 0;
  const pendingToolRef = useRef<"photo" | "document" | "poll" | null>(null);
  const attachmentContextRef = useRef(0);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [roomSearch, setRoomSearch] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [attachmentHeaders, setAttachmentHeaders] = useState<Record<string, string>>({});
  const [actionTarget, setActionTarget] = useState<MobileChatMessage | null>(null);
  const [reactionTarget, setReactionTarget] = useState<MobileChatMessage | null>(null);
  const [customReaction, setCustomReaction] = useState("");
  const [showLatestButton, setShowLatestButton] = useState(false);
  const listRef = useRef<FlatList<MobileChatMessage>>(null);
  const focusScrollDoneRef = useRef<string | null>(null);
  const stickToBottomRef = useRef(true);
  const userHasScrolledRef = useRef(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      attachmentContextRef.current += 1;
      previewGeneration.current += 1;
      pickerController.current?.abort();
      pickerController.current = null;
      pendingToolRef.current = null;
    };
  }, [session?.user.id, organization?.id, roomId]);
  useEffect(() => {
    let active = true;
    void getNativeCookieHeader().then((headers) => {
      if (active) setAttachmentHeaders(headers);
    });
    return () => {
      active = false;
    };
  }, []);
  const members = useMemo(() => membersQuery.data?.members ?? [], [membersQuery.data?.members]);
  const memberImageById = useMemo(
    () => new Map(members.map((member) => [member.userId, member.image])),
    [members],
  );
  const currentUserId = session?.user.id;
  const otherDmUserId = roomId.startsWith("dm:") ? roomParts.slice(1).find((userId) => userId !== currentUserId) : null;
  const dmMember = members.find((member) => member.userId === otherDmUserId);
  const roomTitle = roomId === "production" ? "Production Chat" : roomId === "planning" ? "Planning Room" : dmMember?.name ?? "Direct message";
  const memberSearchResults = useMemo(() => {
    const needle = roomSearch.trim().toLowerCase();
    return members.filter((member) => member.userId !== currentUserId
      && (!needle || member.name.toLowerCase().includes(needle) || member.role.toLowerCase().includes(needle)));
  }, [currentUserId, members, roomSearch]);
  const mentionNeedle = /(?:^|\s)@([^\s@]*)$/.exec(text)?.[1].toLowerCase() ?? null;
  const mentionResults = useMemo(() => {
    if (mentionNeedle === null) return [];
    return members.filter((member) => member.userId !== currentUserId && member.name.toLowerCase().includes(mentionNeedle)).slice(0, 5);
  }, [currentUserId, members, mentionNeedle]);
  const otherReadAt = useMemo(() => Math.max(0, ...Object.entries(readReceipts)
    .filter(([userId]) => userId !== currentUserId)
    .map(([, readAt]) => readAt)), [currentUserId, readReceipts]);
  const latestOwnMessageId = useMemo(() => messages.findLast((message) => message.senderId === currentUserId)?.id ?? null, [currentUserId, messages]);
  const visibleMessages = useMemo(() => {
    const blocked = new Set(safetyQuery.data?.blockedUserIds ?? []);
    return relay.messages.filter((message) => message.type !== "system" && (!message.senderId || !blocked.has(message.senderId)));
  }, [relay.messages, safetyQuery.data?.blockedUserIds]);
  // Offset zero is the newest message, so opening a long room needs no scroll.
  const displayMessages = useMemo(() => [...visibleMessages].reverse(), [visibleMessages]);

  useEffect(() => {
    focusScrollDoneRef.current = null;
    stickToBottomRef.current = true;
    userHasScrolledRef.current = false;
    setShowLatestButton(false);
    setToolsOpen(false);
    setActionTarget(null);
    setReactionTarget(null);
    setPreviewAttachment(null);
    setPreviewUri(null);
    setPreviewLoading(false);
    setShareOpen(false);
  }, [session?.user.id, organization?.id, roomId]);

  const setRelayTyping = relay.setTyping;
  useEffect(() => () => {
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    setRelayTyping(false);
  }, [setRelayTyping]);

  useEffect(() => {
    if (!focusedMessageId || focusScrollDoneRef.current === focusedMessageId) return;
    const index = displayMessages.findIndex((message) => message.id === focusedMessageId);
    if (index < 0) return;
    focusScrollDoneRef.current = focusedMessageId;
    stickToBottomRef.current = false;
    setShowLatestButton(index > 0);
    requestAnimationFrame(() => listRef.current?.scrollToIndex({ animated: true, index, viewPosition: 0.5 }));
  }, [displayMessages, focusedMessageId]);

  function updateText(value: string) {
    setText(value);
    relay.setTyping(Boolean(value.trim()));
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => relay.setTyping(false), 2_500);
  }

  async function submit() {
    if (!editing && (!attachments.draft || attachments.blocked || picker?.scope === mutationScope && picker.busy)) return;
    try {
      const sent = await composer.send("message", async snapshot => {
        if (snapshot.edit) {
          await relay.editMessage(snapshot.edit.target.id, snapshot.edit.text, chatEditTime(snapshot.edit.target));
          return;
        }
        const { text: submittedText, messageType: type, replyingTo: reply } = snapshot.message;
        const mentionedUserIds = members
          .filter((member) => new RegExp(`(^|\\s)@${member.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$|[.,!?])`, "i").test(submittedText))
          .map((member) => member.userId);
        if (!attachments.draft) throw new Error("Your message can't be sent yet. Your draft is saved — try again.");
        await attachments.draft.handoff(files => {
          const messageId = relay.send(submittedText, type, {
            mentionedUserIds,
            ...(reply ? { replyTo: { messageId: reply.id, senderName: reply.senderName, text: reply.text } } : {}),
            ...(files.length ? { attachments: files } : {}),
          });
          if (!messageId) throw new Error("Your message could not be sent. Your draft is still here — try sending again.");
        });
      });
      if (sent && currentMutationScope.current === mutationScope) {
        relay.setTyping(false);
        await Haptics.selectionAsync();
      }
    } catch (error) { mutationFailure(error); }
  }

  async function chooseFile(kind: "photo" | "document") {
    if (!attachments.draft || uploading || pickerController.current) return;
    const controller = new AbortController(); pickerController.current = controller;
    const context = attachmentContextRef.current;
    const current = () => !controller.signal.aborted && context === attachmentContextRef.current && currentMutationScope.current === mutationScope;
    setPicker({ scope: mutationScope, kind, busy: true, at: Date.now() });
    try {
      const source = await attachmentDeadline(async () => {
        if (kind === "photo") {
          const selected = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85 });
          if (selected.canceled) return null;
          const asset = selected.assets[0];
          return { uri: asset.uri, name: asset.fileName, mimeType: asset.mimeType, image: true };
        }
        const selected = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "text/plain", "text/csv", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"], copyToCacheDirectory: true, multiple: false, base64: false });
        if (selected.canceled) return null;
        const file = selected.assets[0]; return { uri: file.uri, name: file.name, mimeType: file.mimeType };
      }, controller, 60_000, "File selection timed out. Close the picker and choose the attachment again.");
      if (current() && source) attachments.draft.add(source, source.name ?? "Attachment");
    } catch (error) {
      if (context === attachmentContextRef.current && currentMutationScope.current === mutationScope) setPicker({ scope: mutationScope, kind, busy: false, error: error instanceof Error ? error.message : "The attachment could not be selected. Retry choosing it.", at: Date.now() });
    } finally {
      if (pickerController.current === controller) pickerController.current = null;
      if (context === attachmentContextRef.current && currentMutationScope.current === mutationScope) setPicker(previous => previous?.scope === mutationScope ? { ...previous, busy: false } : previous);
    }
  }
  const chooseAttachment = () => chooseFile("photo");
  const chooseDocument = () => chooseFile("document");

  function runPendingTool() {
    const tool = pendingToolRef.current;
    pendingToolRef.current = null;
    if (tool === "photo") void chooseAttachment();
    else if (tool === "document") void chooseDocument();
    else if (tool === "poll") setPollOpen(true);
  }

  function chooseTool(tool: "photo" | "document" | "poll") {
    if (pickerController.current || pendingToolRef.current || (tool !== "poll" && uploading)) return;
    pendingToolRef.current = tool;
    setToolsOpen(false);
    // iOS must finish dismissing the native modal before presenting a picker.
    // Web pickers need the original user gesture; Android has no onDismiss.
    if (Platform.OS !== "ios") runPendingTool();
  }

  const shareAttachment = useCallback(async (file: MobileChatAttachment) => {
    const context = attachmentContextRef.current;
    const controller = new AbortController();
    try {
      await attachmentDeadline(async () => {
        if (Platform.OS === "web") { await Linking.openURL(absoluteChatFileUrl(file.url)); return; }
        if (!await Sharing.isAvailableAsync()) throw new Error("File opening is not available on this device.");
        if (controller.signal.aborted || (currentMutationScope.current !== mutationScope || context !== attachmentContextRef.current)) return;
        const localUri = await downloadMobileChatAttachment(file, controller.signal);
        if (controller.signal.aborted || (currentMutationScope.current !== mutationScope || context !== attachmentContextRef.current)) return;
        await Sharing.shareAsync(localUri, { mimeType: file.mimeType, dialogTitle: file.name });
      }, controller, 60_000, "Opening the attachment timed out. Retry opening this file.");
    } catch (error) {
      if ((currentMutationScope.current === mutationScope && context === attachmentContextRef.current)) Alert.alert("Attachment not opened", error instanceof Error ? error.message : "Try opening it again.", [
        { text: "Close", style: "cancel" }, { text: "Retry", onPress: () => { if ((currentMutationScope.current === mutationScope && context === attachmentContextRef.current)) void shareAttachment(file); } },
      ]);
    }
  }, [mutationScope]);

  const openAttachment = useCallback((file: MobileChatAttachment) => {
    if (file.mimeType.startsWith("image/")) {
      setPreviewAttempt(++previewGeneration.current);
      setPreviewError(null);
      setPreviewAttachment(file);
      setPreviewUri(absoluteChatFileUrl(file.url));
      setPreviewLoading(true);
      return;
    }
    void shareAttachment(file);
  }, [shareAttachment]);

  async function sendPoll() {
    if (!pollQuestion.trim() || pollOptions.filter(option => option.trim()).length < 2) return;
    try {
      await composer.send("poll", snapshot => {
        const reply = snapshot.message.replyingTo;
        const messageId = relay.send("", "text", {
          ...(reply ? { replyTo: { messageId: reply.id, senderName: reply.senderName, text: reply.text } } : {}),
          poll: { question: snapshot.poll.question.trim(), options: snapshot.poll.options.map(option => option.trim()).filter(Boolean) },
        });
        if (!messageId) throw new Error("Your poll could not be sent. Your poll is still here — try sending again.");
      });
    } catch (error) { mutationFailure(error); }
  }

  function selectMention(member: MobileChatMember) {
    const atIndex = text.lastIndexOf("@");
    if (atIndex < 0) return;
    updateText(`${text.slice(0, atIndex)}@${member.name} `);
  }

  const openMessageActions = useCallback((message: MobileChatMessage) => {
    if (message.deletedAt) return;
    setActionTarget(message);
  }, []);

  const beginReply = useCallback((message: MobileChatMessage) => {
    setReplyingTo(message);
    setActionTarget(null);
  }, [setReplyingTo]);

  const confirmDelete = useCallback((message: MobileChatMessage) => {
    setActionTarget(null);
    Alert.alert("Delete message?", "The message will remain in the conversation as deleted.", [
      { text: "Keep message", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteMessage(message.id, chatEditTime(message)).catch(mutationFailure) },
    ]);
  }, [deleteMessage, mutationFailure]);

  const reportMessage = useCallback((message: MobileChatMessage) => {
    if (!organization) return;
    setActionTarget(null);
    const submit = (reason: "harassment" | "hate" | "sexual" | "violence" | "spam" | "other") => void reportMobileContent({
      orgId: organization.id,
      targetType: "chat-message",
      targetId: message.id,
      targetAuthorId: message.senderId,
      reason,
      details: message.text.slice(0, 500),
    }).then(() => Alert.alert("Report sent", "An organization administrator has been notified.")).catch((error: Error) => Alert.alert("Report not sent", error.message));
    Alert.alert("Report message", "Why are you reporting this message?", [
      { text: "Harassment", onPress: () => submit("harassment") },
      { text: "Hate or violence", onPress: () => submit("hate") },
      { text: "Spam or other", onPress: () => submit("spam") },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [organization]);

  const confirmBlock = useCallback((message: MobileChatMessage) => {
    if (!organization || !message.senderId) return;
    setActionTarget(null);
    Alert.alert(`Block ${message.senderName}?`, "Their messages will be hidden for you in this organization.", [
      { text: "Cancel", style: "cancel" },
      { text: "Block", style: "destructive", onPress: () => void blockMobileUser({ orgId: organization.id, blockedUserId: message.senderId! }).then(() => safetyQuery.refetch()).catch((error: Error) => Alert.alert("Person not blocked", error.message)) },
    ]);
  }, [organization, safetyQuery]);

  const toggleReaction = useCallback(async (message: MobileChatMessage, emoji: MobileChatReactionEmoji) => {
    // Recovery lives beside the composer. A picker must not cover the pending
    // state or its failure, and a late result must not close a newer picker.
    setReactionTarget(null);
    setCustomReaction("");
    try {
      await mutateReaction(message.id, emoji, !message.reactions?.some(reaction => reaction.emoji === emoji && session?.user.id && reaction.userIds.includes(session.user.id)));
    } catch (error) {
      mutationFailure(error);
    }
  }, [mutateReaction, mutationFailure, session?.user.id]);

  const openMessageAttachment = useCallback((file: MobileChatAttachment) => {
    void openAttachment(file);
  }, [openAttachment]);

  const toggleMessageReaction = useCallback((message: MobileChatMessage, emoji: MobileChatReactionEmoji) => {
    void toggleReaction(message, emoji);
  }, [toggleReaction]);

  const voteOnMessagePoll = useCallback((messageId: string, optionId: string, expectedOptionId: string | null) => {
    void votePoll(messageId, optionId, expectedOptionId).catch(mutationFailure);
  }, [votePoll, mutationFailure]);

  function trackScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!userHasScrolledRef.current || showRoomsOnly) return;
    const isAtBottom = event.nativeEvent.contentOffset.y < 96;
    stickToBottomRef.current = isAtBottom;
    setShowLatestButton(!isAtBottom);
    if (isAtBottom) {
      const latest = displayMessages[0]?.timestamp;
      if (latest) markRead(latest);
    }
  }

  function keepLatestMessageVisible() {
    if (!isScreenFocused || !hydrated || !currentUserId || (focusedMessageId && !userHasScrolledRef.current) || !stickToBottomRef.current) return;
    // Image/layout changes must not animate through history or move a reader
    // who has scrolled up. The latest edge always has a known offset.
    listRef.current?.scrollToOffset({ animated: false, offset: 0 });
  }

  const latestMessageTimestamp = displayMessages[0]?.timestamp;
  useEffect(() => {
    // The rooms list keeps Production connected in the background; only an open thread marks it read.
    if (showRoomsOnly || !isScreenFocused || !hydrated || !currentUserId || (focusedMessageId && !userHasScrolledRef.current) || !stickToBottomRef.current) return;
    if (latestMessageTimestamp !== undefined) markRead(latestMessageTimestamp);
  }, [currentUserId, focusedMessageId, hydrated, isScreenFocused, latestMessageTimestamp, markRead, showRoomsOnly]);

  const scrollToLatest = useCallback(() => {
    stickToBottomRef.current = true;
    userHasScrolledRef.current = true;
    setShowLatestButton(false);
    listRef.current?.scrollToOffset({ animated: true, offset: 0 });
    const latest = displayMessages[0]?.timestamp;
    if (latest) markRead(latest);
  }, [displayMessages, markRead]);

  const renderMessage = useCallback<ListRenderItem<MobileChatMessage>>(
    ({ index, item }) => (
      <View>
        <MessageCard
          attachmentHeaders={attachmentHeaders}
          avatarUrl={item.senderId ? memberImageById.get(item.senderId) : null}
          currentUserId={currentUserId}
          groupedWithNext={messagesBelongToSameGroup(item, displayMessages[index - 1])}
          groupedWithPrevious={messagesBelongToSameGroup(displayMessages[index + 1], item)}
          message={item}
          onLongPress={openMessageActions}
          onOpenAttachment={openMessageAttachment}
          onReply={beginReply}
          onToggleReaction={toggleMessageReaction}
          onVote={voteOnMessagePoll}
          mutationPending={blockedMessages.has(item.id)}
          own={item.senderId === currentUserId}
          seen={roomId.startsWith("dm:") && item.id === latestOwnMessageId && otherReadAt >= item.timestamp}
        />
      </View>
    ),
    [attachmentHeaders, beginReply, currentUserId, displayMessages, latestOwnMessageId, memberImageById, openMessageActions, openMessageAttachment, otherReadAt, roomId, toggleMessageReaction, voteOnMessagePoll, blockedMessages],
  );

  if (organizationPending) return <LoadingView label="Opening chat…" />;
  if (!organization) return <Redirect href="/organizations" />;

  const openRoom = (room: string) => router.setParams({ room, message: "" });
  const roomPicker = (
      <Modal animationType="slide" onRequestClose={() => setRoomPickerOpen(false)} transparent visible={roomPickerOpen}>
        <Pressable accessible={false} onPress={() => setRoomPickerOpen(false)} style={styles.modalBackdrop}>
          <Pressable accessible={false} onPress={() => undefined} style={styles.sheet}>
            <View style={styles.sheetHeader}><View><Text style={styles.sheetEyebrow}>NEW MESSAGE</Text><Text style={styles.sheetTitle}>Message someone</Text></View><Pressable accessibilityLabel="Close room picker" accessibilityRole="button" onPress={() => setRoomPickerOpen(false)}><X color={colors.textMuted} size={22} /></Pressable></View>
            <TextInput accessibilityLabel="Search chat members" value={roomSearch} onChangeText={setRoomSearch} placeholder="Search people or roles" placeholderTextColor={colors.textFaint} style={styles.sheetInput} />
            <ScrollView contentContainerStyle={styles.memberList} keyboardShouldPersistTaps="handled">
              {memberSearchResults.map((member) => {
                const memberRoom = directMessageRoom(currentUserId ?? "", member.userId);
                return <Pressable accessibilityRole="radio" accessibilityState={{ checked: roomId === memberRoom }} key={member.userId} onPress={() => { router.setParams({ room: memberRoom, message: "" }); setRoomPickerOpen(false); }} style={[styles.roomChoice, roomId === memberRoom && styles.roomChoiceActive]}><View style={styles.avatar}><Text style={styles.avatarText}>{member.name.slice(0, 1).toUpperCase()}</Text></View><View style={styles.roomChoiceCopy}><Text style={styles.roomChoiceName}>{member.name}</Text><Text style={styles.roomChoiceDetail}>{roleLabel(member.role)}</Text></View>{roomId === memberRoom ? <Check color={colors.amberText} size={18} /> : null}</Pressable>;
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
  );
  const roomSubtitle = roomId === "production" ? "Live crew channel" : roomId.startsWith("dm:") ? roleLabel(dmMember?.role) || null : null;
  const newMessageButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="New direct message" onPress={() => setRoomPickerOpen(true)} style={styles.shareButton}><SquarePen color={colors.textMuted} size={19} /></Pressable>
  );
  const roomsList = <ChatRooms members={members} currentUserId={currentUserId} selectedRoomId={wide ? roomId : null} onOpen={openRoom} />;

  if (showRoomsOnly) {
    return (
      <>
        <Page eyebrow={organization.name.toUpperCase()} title="Chat" scroll={false} action={newMessageButton}>
          {membersQuery.error ? <View><FailureText accessibilityRole="alert" style={styles.error}>{membersQuery.error.message}</FailureText><AppButton label="Retry chat members" variant="secondary" disabled={membersQuery.isFetching} onPress={() => void membersQuery.refetch()} /></View> : null}
          {roomsList}
        </Page>
        {roomPicker}
      </>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={0}>
      <Page scroll={false} maxWidth={wide ? 2000 : undefined} eyebrow={wide ? organization.name.toUpperCase() : undefined} title={wide ? "Chat" : undefined} action={wide ? newMessageButton : undefined}>
      <View style={wide ? styles.split : styles.flex}>
      {wide ? <View style={styles.roomsColumn}>{roomsList}</View> : null}
      <View style={[styles.flex, wide && styles.threadColumn]}>
        <View style={styles.roomHeader}>
            {!wide ? <Pressable accessibilityRole="button" accessibilityLabel="Back to rooms" hitSlop={8} onPress={() => openRoom("")} style={styles.backButton}><ChevronLeft color={colors.text} size={24} /></Pressable> : null}
            <View style={styles.roomCopy}>
              <Text numberOfLines={1} style={styles.roomTitle}>{roomTitle}</Text>
              {roomSubtitle ? <Text numberOfLines={1} style={styles.roomSubtitle}>{roomSubtitle}</Text> : null}
            </View>
            {membersQuery.data?.canInvite && !roomId.startsWith("dm:") ? <Pressable accessibilityRole="button" accessibilityLabel={roomId === "planning" ? "Share Planning Room" : "Invite guest crew"} onPress={() => setShareOpen(true)} style={styles.shareButton}><Share2 color={colors.textMuted} size={18} /></Pressable> : null}
        </View>
        {membersQuery.error ? <View><FailureText accessibilityRole="alert" style={styles.error}>{membersQuery.error.message}</FailureText><AppButton label="Retry chat members" variant="secondary" disabled={membersQuery.isFetching} onPress={() => void membersQuery.refetch()} /></View> : null}
        {relay.lastError ? <FailureText accessibilityRole="alert" style={styles.error}>{relay.lastError}</FailureText> : null}
        {relay.status !== "connected" || relay.lastError ? <AppButton label="Retry chat connection" variant="secondary" onPress={relay.retryConnection} /> : null}
        {relay.gatewayStatus.status === "error" ? <Text style={styles.error}>{plainFailure(relay.gatewayStatus.error ?? "", `Messages may not be reaching ${relay.gatewayStatus.platform ? relay.gatewayStatus.platform[0].toUpperCase() + relay.gatewayStatus.platform.slice(1) : ""}.`)}</Text> : null}
        {isScreenFocused && liveRundownQuery.data ? <LiveChatStatus detail={liveRundownQuery.data} orgId={organization.id} onOpenRun={() => router.navigate("/(app)")} /> : null}
        <View style={styles.listWrap}>
          <FlatList
            key={roomId}
            inverted
            ref={listRef}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            data={displayMessages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            initialNumToRender={18}
            maxToRenderPerBatch={12}
            windowSize={7}
            ListHeaderComponent={<ChatDeliveryStatus key={`${session?.user.id}:${organization.id}:${roomId}`} items={relay.outbox} connected={relay.status === "connected"} retry={relay.retryMessage} retryNotifications={relay.retryNotifications} discard={relay.discardMessage} />}
            ListFooterComponent={relay.hasOlder ? (<View>
              {relay.historyError ? <FailureText accessibilityRole="alert" style={styles.error}>{relay.historyError}</FailureText> : null}
              <Pressable accessibilityLabel="Load earlier messages" accessibilityRole="button" accessibilityState={{ busy: relay.loadingOlder, disabled: relay.loadingOlder || relay.status !== "connected" }} disabled={relay.loadingOlder || relay.status !== "connected"} onPress={() => void relay.loadOlder()} style={({ pressed }) => [styles.olderButton, pressed && styles.pressed]}>
                {relay.loadingOlder ? <QuietActivity /> : <Text style={styles.olderText}>{relay.status !== "connected" ? "Reconnect to load earlier messages" : relay.historyError ? "Retry loading earlier messages" : "Load earlier messages"}</Text>}
              </Pressable>
            </View>) : null}
            ListEmptyComponent={relay.outbox.length ? null : <Text style={styles.empty}>{relay.status === "connected" && relay.hydrated ? "No messages yet. Start the conversation." : relay.lastError ? "Chat history is unavailable. Retry the connection." : relay.status === "offline" ? "Chat is offline. Reconnect to load messages." : ""}</Text>}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onContentSizeChange={keepLatestMessageVisible}
            onLayout={keepLatestMessageVisible}
            onScroll={trackScroll}
            onScrollBeginDrag={() => { userHasScrolledRef.current = true; }}
            onScrollToIndexFailed={({ averageItemLength, index }) => {
              listRef.current?.scrollToOffset({ animated: false, offset: Math.max(0, averageItemLength * index) });
              setTimeout(() => listRef.current?.scrollToIndex({ animated: true, index, viewPosition: 0.08 }), 250);
            }}
            scrollEventThrottle={16}
          />
          {showLatestButton ? <Pressable accessibilityRole="button" accessibilityLabel="Jump to latest messages" onPress={scrollToLatest} style={({ pressed }) => [styles.latestButton, pressed && styles.pressed]}><ChevronDown color={colors.text} size={15} /><Text style={styles.latestButtonText}>Latest</Text></Pressable> : null}
        </View>
        {relay.typingUsers.filter((user) => user.userId !== currentUserId).length ? <Text style={styles.typing}>{relay.typingUsers.filter((user) => user.userId !== currentUserId).map((user) => user.name).join(", ")} typing…</Text> : null}
        <ChatMutationStatus items={relay.mutations} connected={relay.status === "connected"} retry={relay.retryMutation} dismiss={relay.dismissMutation} />
        {mutationError?.scope === mutationScope ? <View><FailureText accessibilityRole="alert" style={styles.error}>{mutationError.message}</FailureText></View> : null}
        {replyingTo || editing ? (
          <View style={styles.composerContext}>
            {editing ? <Pencil color={colors.amberText} size={15} /> : <CornerUpLeft color={colors.amberText} size={15} />}
            <View style={styles.composerContextCopy}><Text style={styles.composerContextTitle}>{editing ? "Editing message" : `Replying to ${replyingTo?.senderName}`}</Text><Text numberOfLines={1} style={styles.composerContextText}>{readableChatText((editing ?? replyingTo)?.text ?? "")}</Text></View>
            <Pressable accessibilityRole="button" style={styles.composerToolButton} accessibilityLabel="Cancel message action" onPress={() => { if (editing) cancelEdit(); else setReplyingTo(null); }}><X color={colors.textMuted} size={18} /></Pressable>
          </View>
        ) : null}
        {picker?.scope === mutationScope && picker.error ? <View><FailureText accessibilityRole="alert" style={styles.error}>{picker.error}</FailureText><Pressable accessibilityRole="button" accessibilityLabel="Retry choosing attachment" style={styles.toolRow} onPress={() => void chooseFile(picker.kind)}><Text style={styles.toolTitle}>Choose attachment again</Text></Pressable></View> : null}
        {!editing && <ChatAttachmentStatus items={attachments.work} retry={id => attachments.draft?.retry(id)} remove={id => attachments.draft?.remove(id)} />}
        {mentionResults.length ? <View style={styles.mentions}>{mentionResults.map((member) => <Pressable key={member.userId} onPress={() => selectMention(member)} style={styles.mention}><Text style={styles.mentionName}>@{member.name}</Text><Text style={styles.mentionRole}>{roleLabel(member.role)}</Text></Pressable>)}</View> : null}
        <View style={styles.composer}>
          {!editing ? <Pressable accessibilityRole="button" accessibilityLabel="Open message tools" onPress={() => setToolsOpen(true)} style={styles.composerToolButton}>{picker?.scope === mutationScope && picker.busy ? <ActivityIndicator color={colors.textMuted} size="small" /> : <Plus color={colors.text} size={20} />}</Pressable> : null}
          <View style={styles.inputPill}>
            {!editing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Message type: ${messageType === "text" ? "text" : messageType}. Tap to change`}
                onPress={() => setMessageType(messageType === "text" ? "cue" : messageType === "cue" ? "alert" : "text")}
                style={[styles.modeChip, messageType === "cue" && styles.modeChipCue, messageType === "alert" && styles.modeChipAlert]}
              >
                <Text style={[styles.modeChipText, messageType === "cue" && styles.modeChipTextCue, messageType === "alert" && styles.modeChipTextAlert]}>{messageType === "text" ? "Text" : messageType === "cue" ? "Cue" : "Alert"}</Text>
              </Pressable>
            ) : null}
            <TextInput accessibilityLabel={`Message ${roomTitle}`} multiline maxLength={4000} value={text} onChangeText={updateText} placeholder={relay.status !== "connected" ? "" : "Message"} placeholderTextColor={colors.textFaint} style={styles.input} />
          </View>
          {(() => {
            const disabled = (!text.trim() && !attachment) || (!editing && (attachments.blocked || Boolean(picker?.scope === mutationScope && picker.busy))) || Boolean(editing && blockedMessages.has(editing.id));
            return <Pressable accessibilityRole="button" accessibilityLabel={editing ? "Save edited message" : "Send message"} accessibilityState={{ disabled }} disabled={disabled} onPress={() => void submit()} style={({ pressed }) => [styles.send, !disabled && styles.sendReady, pressed && styles.pressed]}><Send color={disabled ? colors.textMuted : colors.black} size={19} /></Pressable>;
          })()}
        </View>
      </View>
      </View>
      </Page>

      <Modal animationType="fade" onRequestClose={() => setPreviewAttachment(null)} visible={Boolean(previewAttachment)}>
        <View style={styles.imageViewer}>
          <View style={styles.imageViewerHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close image" onPress={() => setPreviewAttachment(null)} style={styles.imageViewerButton}><X color={colors.text} size={23} /></Pressable>
            <View style={styles.imageViewerHeaderSpacer} />
            <Pressable accessibilityRole="button" accessibilityLabel="Share image" disabled={!previewAttachment || previewLoading} onPress={() => previewAttachment && void shareAttachment(previewAttachment)} style={styles.imageViewerButton}><Share2 color={colors.text} size={21} /></Pressable>
          </View>
          {previewLoading ? <View style={styles.imageViewerLoading}><ActivityIndicator color={colors.amber} size="large" /><QuietActivity /></View> : null}
          {previewError ? <View style={styles.imageViewerLoading}><FailureText accessibilityRole="alert" style={styles.imageViewerLoadingText}>{previewError.message}</FailureText><Pressable accessibilityRole="button" accessibilityLabel="Retry loading image" style={styles.imageViewerRetry} onPress={() => { setPreviewAttempt(++previewGeneration.current); setPreviewError(null); setPreviewLoading(true); }}><Text style={styles.imageViewerRetryText}>Retry loading image</Text></Pressable></View> : null}
          {previewUri && !previewError ? (
            <ScrollView
              bouncesZoom
              centerContent
              contentContainerStyle={styles.imageViewerCanvas}
              maximumZoomScale={4}
              minimumZoomScale={1}
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              style={styles.imageViewerScroll}
            >
              <Image
                key={previewAttempt}
                onError={() => {
                  if (previewAttempt !== previewGeneration.current) return;
                  setPreviewLoading(false);
                  setPreviewError({ message: "The image could not be loaded. Check your connection and retry.", at: Date.now() });
                }}
                onLoadEnd={() => { if (previewAttempt === previewGeneration.current) setPreviewLoading(false); }}
                resizeMode="contain"
                source={{ uri: previewUri, headers: attachmentHeaders }}
                style={{ width: viewport.width, height: Math.max(300, viewport.height - 92) }}
              />
            </ScrollView>
          ) : null}
        </View>
      </Modal>

      <Modal animationType="fade" onDismiss={runPendingTool} onRequestClose={() => setToolsOpen(false)} transparent visible={toolsOpen}>
        <Pressable accessible={false} onPress={() => setToolsOpen(false)} style={styles.modalBackdropCenter}>
          <Pressable accessible={false} onPress={() => undefined} style={styles.toolsSheet}>
            <View style={styles.toolsHeader}><View><Text style={styles.sheetEyebrow}>MESSAGE TOOLS</Text><Text style={styles.toolsTitle}>What are you sending?</Text></View><Pressable accessibilityLabel="Close message tools" onPress={() => setToolsOpen(false)}><X color={colors.textMuted} size={21} /></Pressable></View>
            <View style={styles.messageKinds}>{(["text", "cue", "alert"] as const).map((type) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: messageType === type }} key={type} onPress={() => setMessageType(type)} style={[styles.messageKind, messageType === type && styles.messageKindActive, type === "alert" && messageType === type && styles.messageKindAlert]}><Text style={[styles.messageKindText, messageType === type && styles.messageKindTextActive, type === "alert" && messageType === type && styles.messageKindTextAlert]}>{type === "text" ? "Message" : type}</Text></Pressable>)}</View>
            <View style={styles.toolsDivider} />
            <Pressable accessibilityRole="button" disabled={uploading} onPress={() => chooseTool("photo")} style={styles.toolRow}><View style={styles.toolIcon}><ImageIcon color={colors.amberText} size={19} /></View><View style={styles.toolCopy}><Text style={styles.toolTitle}>Photo</Text><Text style={styles.toolDetail}>Choose an image from your library</Text></View></Pressable>
            <Pressable accessibilityRole="button" disabled={uploading} onPress={() => chooseTool("document")} style={styles.toolRow}><View style={styles.toolIcon}><Text style={styles.toolIconText}>FILE</Text></View><View style={styles.toolCopy}><Text style={styles.toolTitle}>Document</Text><Text style={styles.toolDetail}>Attach a PDF, sheet, or document</Text></View></Pressable>
            <Pressable accessibilityRole="button" onPress={() => chooseTool("poll")} style={styles.toolRow}><View style={styles.toolIcon}><Text style={styles.toolIconText}>POLL</Text></View><View style={styles.toolCopy}><Text style={styles.toolTitle}>Quick poll</Text><Text style={styles.toolDetail}>Get a decision from the crew</Text></View></Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {roomPicker}

      {shareOpen && organization && currentUserId ? <ChatInvitationSheet key={`${currentUserId}:${organization.id}:${roomId}`} orgId={organization.id} userId={currentUserId} scope={roomId === "planning" ? "planning-chat" : "crew-chat"} members={members} membersLoading={membersQuery.isPending} membersError={membersQuery.error?.message ?? null} retryMembers={() => void membersQuery.refetch()} onClose={() => setShareOpen(false)} /> : null}

      <Modal animationType="fade" onRequestClose={() => setActionTarget(null)} transparent visible={Boolean(actionTarget)}>
        <Pressable onPress={() => setActionTarget(null)} style={styles.modalBackdropCenter}>
          <Pressable onPress={() => undefined} style={styles.actionSheet}>
            <Text style={styles.reactionPickerTitle}>Message actions</Text>
            <Pressable accessibilityRole="button" onPress={() => actionTarget && beginReply(actionTarget)} style={styles.actionButton}><CornerUpLeft color={colors.textMuted} size={17} /><Text style={styles.actionText}>Reply</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={Boolean(actionTarget && blockedMessages.has(actionTarget.id))} onPress={() => { setReactionTarget(actionTarget); setActionTarget(null); }} style={styles.actionButton}><Text style={styles.actionEmoji}>👍</Text><Text style={styles.actionText}>Add reaction</Text></Pressable>
            {actionTarget?.senderId && actionTarget.senderId !== currentUserId ? <>
              <Pressable onPress={() => actionTarget && reportMessage(actionTarget)} style={styles.actionButton}><Text style={styles.actionEmoji}>⚑</Text><Text style={styles.actionText}>Report message</Text></Pressable>
              {!actionTarget.external ? <Pressable onPress={() => actionTarget && confirmBlock(actionTarget)} style={styles.actionButton}><Text style={styles.actionEmoji}>🚫</Text><Text style={[styles.actionText, styles.actionDanger]}>Block {actionTarget.senderName}</Text></Pressable> : null}
            </> : null}
            {actionTarget?.senderId === currentUserId ? <>
              <Pressable accessibilityRole="button" disabled={Boolean(actionTarget && blockedMessages.has(actionTarget.id))} onPress={() => { if (actionTarget) { beginEdit(actionTarget); } setActionTarget(null); }} style={styles.actionButton}><Pencil color={colors.textMuted} size={17} /><Text style={styles.actionText}>Edit message</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={Boolean(actionTarget && blockedMessages.has(actionTarget.id))} onPress={() => { if (actionTarget) confirmDelete(actionTarget); }} style={styles.actionButton}><Trash2 color={colors.red} size={17} /><Text style={[styles.actionText, styles.actionDanger]}>Delete message</Text></Pressable>
            </> : null}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal animationType="fade" onRequestClose={() => setReactionTarget(null)} transparent visible={Boolean(reactionTarget)}>
        <Pressable onPress={() => setReactionTarget(null)} style={styles.modalBackdropCenter}>
          <Pressable onPress={() => undefined} style={styles.reactionPicker}>
            <Text style={styles.reactionPickerTitle}>React to message</Text>
            <ScrollView contentContainerStyle={styles.reactionPickerRow}>{mobileChatReactionEmojis.map((emoji) => <Pressable accessibilityRole="button" accessibilityLabel={`React ${emoji}`} disabled={Boolean(reactionTarget && blockedMessages.has(reactionTarget.id))} key={emoji} onPress={() => reactionTarget && void toggleReaction(reactionTarget, emoji)} style={styles.reactionPickerChoice}><Text style={styles.reactionPickerEmoji}>{emoji}</Text></Pressable>)}</ScrollView>
            <View style={styles.customReactionRow}>
              <TextInput accessibilityLabel="Type or paste any emoji" maxLength={32} onChangeText={setCustomReaction} placeholder="Any emoji" placeholderTextColor={colors.textFaint} style={styles.customReactionInput} value={customReaction} />
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: !isEmojiReaction(customReaction) || Boolean(reactionTarget && blockedMessages.has(reactionTarget.id)) }} disabled={!isEmojiReaction(customReaction) || Boolean(reactionTarget && blockedMessages.has(reactionTarget.id))} onPress={() => reactionTarget && void toggleReaction(reactionTarget, customReaction)} style={[styles.customReactionButton, !isEmojiReaction(customReaction) && styles.disabled]}><Text style={styles.customReactionButtonText}>Add</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal animationType="slide" onRequestClose={() => setPollOpen(false)} transparent visible={pollOpen}>
        <Pressable onPress={() => setPollOpen(false)} style={styles.modalBackdrop}>
          <Pressable onPress={() => undefined} style={styles.sheet}>
            <View style={styles.sheetHeader}><View><Text style={styles.sheetEyebrow}>QUICK POLL</Text><Text style={styles.sheetTitle}>Ask the crew</Text></View><Pressable accessibilityRole="button" style={styles.composerToolButton} accessibilityLabel="Close poll" onPress={() => setPollOpen(false)}><X color={colors.textMuted} size={22} /></Pressable></View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
            <Text style={styles.sheetLabel}>QUESTION</Text>
            <TextInput accessibilityLabel="Poll question" maxLength={240} value={pollQuestion} onChangeText={setPollQuestion} placeholder="What should the team decide?" placeholderTextColor={colors.textFaint} style={styles.sheetInput} />
            <Text style={styles.sheetLabel}>OPTIONS</Text>
            {pollOptions.map((option, index) => <TextInput key={index} accessibilityLabel={`Poll option ${index + 1}`} maxLength={120} value={option} onChangeText={(value) => setPollOptions((current) => current.map((item, optionIndex) => optionIndex === index ? value : item))} placeholder={`Option ${index + 1}`} placeholderTextColor={colors.textFaint} style={styles.sheetInput} />)}
            {pollOptions.length < 6 ? <Pressable accessibilityRole="button" onPress={() => setPollOptions((current) => [...current, ""])} style={styles.addOption}><Text style={styles.addOptionText}>+ Add option</Text></Pressable> : null}
            </ScrollView>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: !pollQuestion.trim() || pollOptions.filter((option) => option.trim()).length < 2 }} disabled={!pollQuestion.trim() || pollOptions.filter((option) => option.trim()).length < 2} onPress={sendPoll} style={[styles.pollSend, (!pollQuestion.trim() || pollOptions.filter((option) => option.trim()).length < 2) && styles.disabled]}><Text style={styles.pollSendText}>Send poll</Text></Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.stage },
  split: { flex: 1, flexDirection: "row", gap: spacing.large },
  roomsColumn: { width: 320 },
  threadColumn: { borderLeftWidth: 1, borderLeftColor: colors.borderSoft, paddingLeft: spacing.large },
  backButton: { width: 36, height: 44, alignItems: "flex-start", justifyContent: "center" },
  roomSubtitle: { color: colors.textMuted, fontFamily, fontSize: 13 },
  liveCopy: { flex: 1, minWidth: 0, gap: 1 },
  liveTimer: { color: colors.text, fontFamily: "monospace", fontSize: 17, fontWeight: "600" },
  liveTimerOver: { color: colors.red },
  inputPill: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, paddingLeft: 5 },
  modeChip: { minHeight: 32, justifyContent: "center", borderRadius: 16, backgroundColor: colors.panel, paddingHorizontal: 10 },
  modeChipCue: { backgroundColor: colors.amberSoft },
  modeChipAlert: { backgroundColor: colors.redSoft },
  modeChipText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  modeChipTextCue: { color: colors.amberText },
  modeChipTextAlert: { color: colors.red },
  sendReady: { borderColor: colors.amber, backgroundColor: colors.amber },
  roomHeader: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: colors.borderSoft, paddingBottom: 8 },
  roomCopy: { flex: 1, gap: 2 },
  roomTitle: { color: colors.text, fontFamily, fontSize: 18, fontWeight: "700" },
  connection: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  connected: { color: colors.green },
  shareButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 19, backgroundColor: colors.panelStrong },
  error: { color: colors.red, fontFamily, fontSize: 12, lineHeight: 18, paddingHorizontal: 12 },
  // Matches web LiveRundownBar: warm ground, fire border, fire label.
  liveStatus: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 8, borderRadius: radii.small, borderWidth: 1, borderColor: "rgba(255, 193, 7, 0.25)", backgroundColor: "#15130F", paddingHorizontal: 12 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.fire },
  liveLabel: { color: colors.fireText, fontFamily, fontSize: 13, fontWeight: "600" },
  liveItem: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  list: { flex: 1, marginHorizontal: -spacing.medium },
  listWrap: { flex: 1, position: "relative" },
  listContent: { flexGrow: 1, justifyContent: "flex-start", paddingTop: 8, paddingBottom: 12 },
  newMessagesDivider: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 14, marginVertical: 8 },
  newMessagesLine: { flex: 1, height: 1, backgroundColor: colors.amberBorder },
  newMessagesText: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "900", letterSpacing: 0.8 },
  latestButton: { position: "absolute", alignSelf: "center", bottom: 12, flexDirection: "row", alignItems: "center", gap: 5, minHeight: 34, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panelStrong, paddingHorizontal: 12 },
  latestButtonText: { color: colors.text, fontFamily, fontSize: 11, fontWeight: "800" },
  swipeContainer: { position: "relative", overflow: "hidden", backgroundColor: colors.stage },
  swipeReplyAction: { position: "absolute", left: 13, top: 0, bottom: 0, width: 48, alignItems: "center", justifyContent: "center", gap: 1 },
  swipeReplyIcon: { color: colors.amberText },
  swipeReplyText: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "700" },
  swipeSurface: { backgroundColor: colors.stage },
  messageRow: { width: "100%", flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 2 },
  messageRowOwn: { justifyContent: "flex-end" },
  messageRowOperational: { paddingTop: 10, paddingBottom: 2 },
  messageRowGrouped: { paddingTop: 2 },
  avatarBubble: { width: 30, height: 30, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: colors.panelStrong },
  avatarImage: { width: 30, height: 30, flexShrink: 0, borderRadius: 15 },
  avatarSpacer: { width: 30, flexShrink: 0 },
  avatarBubbleText: { color: colors.amberText, fontFamily, fontSize: 12, fontWeight: "900" },
  messageColumn: { minWidth: 0, maxWidth: "78%", alignItems: "flex-start", gap: 3 },
  messageColumnOwn: { alignItems: "flex-end" },
  messageColumnOperational: { width: "100%", maxWidth: "100%", alignItems: "stretch" },
  sender: { maxWidth: "100%", marginLeft: 11, color: colors.textMuted, fontFamily, fontSize: 11, fontWeight: "700" },
  senderOperational: { marginLeft: 10 },
  messageBubble: { minWidth: 46, maxWidth: "100%", flexShrink: 1, overflow: "hidden", gap: 6, borderRadius: 18, borderBottomLeftRadius: 5, backgroundColor: colors.panelStrong, paddingHorizontal: 13, paddingVertical: 9 },
  // Own messages are neutral: yellow is reserved for Send.
  messageBubbleOwn: { borderBottomLeftRadius: 18, borderBottomRightRadius: 5, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border },
  messageBubbleGroupedPrevious: { borderTopLeftRadius: 8 },
  messageBubbleGroupedNext: { borderBottomLeftRadius: 8 },
  messageBubbleOwnGroupedPrevious: { borderTopRightRadius: 8 },
  messageBubbleOwnGroupedNext: { borderBottomRightRadius: 8 },
  messageBubbleOperational: { width: "100%", borderRadius: 14, paddingHorizontal: 13, paddingVertical: 10 },
  messageBubbleAlert: { borderWidth: 1, borderColor: colors.red, backgroundColor: colors.redSoft },
  messageBubbleCue: { borderWidth: 1, borderColor: colors.amberBorder, backgroundColor: colors.amberSoft },
  messageBubbleImageOnly: { minWidth: 0, gap: 0, borderRadius: 14, backgroundColor: "transparent", paddingHorizontal: 0, paddingVertical: 0 },
  messageKindLabel: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "900", textTransform: "uppercase" },
  messageKindLabelAlert: { color: colors.red },
  messageKindLabelOwn: { color: colors.black },
  messageMeta: { minHeight: 14, flexDirection: "row", alignItems: "center", gap: 5, marginHorizontal: 9 },
  messageMetaOwn: { justifyContent: "flex-end" },
  messageActions: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  gatewayBadge: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "800", textTransform: "capitalize" },
  time: { color: colors.textFaint, fontFamily, fontSize: 11 },
  messageText: { color: colors.text, fontFamily, fontSize: 14, lineHeight: 20 },
  messageTextOwn: { color: colors.text },
  deleted: { color: colors.textFaint, fontStyle: "italic" },
  edited: { color: colors.textFaint, fontFamily, fontSize: 11, fontStyle: "italic" },
  seen: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "700" },
  replyReference: { gap: 1, borderLeftWidth: 3, borderLeftColor: colors.amber, backgroundColor: colors.stage, borderRadius: 7, paddingLeft: 8, paddingRight: 7, paddingVertical: 6 },
  replyReferenceOwn: { borderLeftColor: colors.black, backgroundColor: "rgba(0, 0, 0, 0.10)" },
  replySender: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "800" },
  replySenderOwn: { color: colors.black },
  replyText: { color: colors.textMuted, fontFamily, fontSize: 11, lineHeight: 14 },
  replyTextOwn: { color: colors.black },
  attachment: { width: 248, maxWidth: "100%", flexShrink: 1, overflow: "hidden", gap: 7, borderRadius: 12, backgroundColor: colors.stageRaised, padding: 5 },
  attachmentOwn: { backgroundColor: colors.stage },
  attachmentImageOnly: { borderRadius: 14, backgroundColor: "transparent", padding: 0 },
  attachmentImageFrame: { position: "relative", width: "100%", height: 148, maxHeight: 148, overflow: "hidden", borderRadius: 9, backgroundColor: colors.panelStrong },
  attachmentImage: { ...StyleSheet.absoluteFillObject, width: undefined, height: undefined, backgroundColor: colors.panelStrong },
  attachmentOpenBadge: { position: "absolute", right: 8, bottom: 8, width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: colors.overlay },
  attachmentOpenIcon: { color: colors.text },
  attachmentCopy: { minWidth: 0, flex: 1, gap: 2 },
  attachmentName: { color: colors.text, fontFamily, fontSize: 11, fontWeight: "700" },
  attachmentNameOwn: { color: colors.text },
  attachmentMeta: { color: colors.textFaint, fontFamily, fontSize: 11 },
  attachmentMetaOwn: { color: colors.textMuted },
  poll: { minWidth: 220, gap: 7, borderRadius: 12, backgroundColor: colors.stage, padding: 8 },
  pollQuestion: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "800" },
  pollOption: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10 },
  pollOptionSelected: { borderColor: colors.amberBorder, backgroundColor: colors.amberSoft },
  pollCheck: { width: 17, height: 17, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: colors.border },
  pollCheckSelected: { borderColor: colors.amber, backgroundColor: colors.amber },
  pollCheckMark: { color: colors.black },
  pollOptionText: { flex: 1, color: colors.text, fontFamily, fontSize: 11 },
  pollCount: { color: colors.textMuted, fontFamily, fontSize: 11, fontWeight: "800" },
  reactions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 },
  reaction: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: 8 },
  reactionTextSelected: { color: colors.amberText, fontWeight: "800" },
  reactionText: { color: colors.text, fontFamily, fontSize: 11 },
  deliveryPending: { maxWidth: 260, color: colors.textMuted, fontFamily, fontSize: 11 },
  deliveryFailed: { maxWidth: 260, color: colors.red, fontFamily, fontSize: 11, lineHeight: 15 },
  empty: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 20, textAlign: "center", marginVertical: 50 },
  olderButton: { alignSelf: "center", minHeight: 44, justifyContent: "center", borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 14, marginBottom: 8 },
  olderText: { color: colors.amberText, fontFamily, fontSize: 12, fontWeight: "800" },
  typing: { color: colors.textMuted, fontFamily, fontSize: 11, fontStyle: "italic", marginBottom: 4 },
  composerContext: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingHorizontal: 6, paddingVertical: 7 },
  composerContextCopy: { flex: 1, gap: 2 },
  composerContextTitle: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "800" },
  composerContextText: { color: colors.textMuted, fontFamily, fontSize: 11 },
  mentions: { maxHeight: 180, gap: 2, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, padding: 5 },
  mention: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.small, paddingHorizontal: 9 },
  mentionName: { flex: 1, color: colors.text, fontFamily, fontSize: 11, fontWeight: "800" },
  mentionRole: { color: colors.textMuted, fontFamily, fontSize: 11, textTransform: "uppercase" },
  typeChoice: { minHeight: 28, justifyContent: "center", borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 9 },
  typeChoiceActive: { borderColor: colors.amberBorder, backgroundColor: colors.amberSoft },
  typeChoiceText: { color: colors.textMuted, fontFamily, fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  typeChoiceTextActive: { color: colors.amberText },
  pollTool: { color: colors.textMuted, fontFamily, fontSize: 11, fontWeight: "900" },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginHorizontal: -4, borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingHorizontal: 4, paddingTop: 9 },
  composerToolButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 21, backgroundColor: colors.panelStrong },
  composerTypeBadge: { height: 30, alignSelf: "center", justifyContent: "center", borderRadius: radii.pill, borderWidth: 1, borderColor: colors.amberBorder, backgroundColor: colors.amberSoft, paddingHorizontal: 8 },
  composerTypeBadgeAlert: { borderColor: colors.red, backgroundColor: colors.redSoft },
  composerTypeBadgeText: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "900", textTransform: "uppercase" },
  composerTypeBadgeTextAlert: { color: colors.red },
  input: { flex: 1, maxHeight: 110, minHeight: 42, color: colors.text, fontFamily, fontSize: 15, lineHeight: 20, paddingHorizontal: 6, paddingVertical: 10 },
  send: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: "transparent" },
  imageViewer: { flex: 1, backgroundColor: colors.black },
  imageViewerHeader: { height: 72, flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 8, paddingBottom: 8, backgroundColor: colors.black },
  imageViewerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: colors.panelStrong },
  imageViewerHeaderSpacer: { flex: 1 },
  imageViewerScroll: { flex: 1 },
  imageViewerCanvas: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  imageViewerLoading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 20 },
  imageViewerLoadingText: { color: colors.white, fontFamily, fontSize: 13, textAlign: "center" },
  imageViewerRetry: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: 16, borderRadius: 10, backgroundColor: colors.panelStrong },
  imageViewerRetryText: { color: colors.text, fontFamily, fontSize: 14, fontWeight: "700" },
  disabled: { opacity: 0.38 },
  pressed: { opacity: 0.72 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  modalBackdropCenter: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.overlay, padding: spacing.large },
  sheet: { maxHeight: "88%", gap: 12, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.large, paddingBottom: spacing.large + 12 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sheetEyebrow: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "900", letterSpacing: 1.3 },
  sheetTitle: { color: colors.text, fontFamily, fontSize: 19, fontWeight: "900" },
  sheetLabel: { color: colors.textMuted, fontFamily, fontSize: 11, fontWeight: "900", letterSpacing: 1.1, marginTop: 4 },
  sheetInput: { minHeight: 44, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, color: colors.text, fontFamily, fontSize: 13, paddingHorizontal: 12 },
  roomChoice: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.panel, paddingHorizontal: 12 },
  roomChoiceActive: { borderColor: colors.amberBorder, backgroundColor: colors.amberSoft },
  roomChoiceCopy: { flex: 1, gap: 2 },
  roomChoiceName: { color: colors.text, fontFamily, fontSize: 12, fontWeight: "800" },
  roomChoiceDetail: { color: colors.textMuted, fontFamily, fontSize: 11, textTransform: "capitalize" },
  memberList: { gap: 6, paddingBottom: 12 },
  avatar: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: colors.amberSoft },
  avatarText: { color: colors.amberText, fontFamily, fontSize: 12, fontWeight: "900" },
  reactionPicker: { width: "100%", maxWidth: 360, gap: 14, borderRadius: radii.large, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.large },
  actionSheet: { width: "100%", maxWidth: 360, gap: 7, borderRadius: radii.large, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.large },
  actionButton: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radii.small, backgroundColor: colors.panel, paddingHorizontal: 12 },
  actionText: { color: colors.text, fontFamily, fontSize: 12, fontWeight: "800" },
  actionDanger: { color: colors.red },
  actionEmoji: { width: 17, textAlign: "center", fontSize: 15 },
  toolsSheet: { width: "100%", maxWidth: 380, gap: 8, borderRadius: radii.large, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.large },
  toolsHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 5 },
  toolsTitle: { color: colors.text, fontFamily, fontSize: 18, fontWeight: "900", letterSpacing: -0.2 },
  messageKinds: { flexDirection: "row", gap: 7 },
  messageKind: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  messageKindActive: { borderColor: colors.amberBorder, backgroundColor: colors.amberSoft },
  messageKindAlert: { borderColor: colors.red, backgroundColor: colors.redSoft },
  messageKindText: { color: colors.textMuted, fontFamily, fontSize: 11, fontWeight: "900", textTransform: "uppercase" },
  messageKindTextActive: { color: colors.amberText },
  messageKindTextAlert: { color: colors.red },
  toolsDivider: { height: 1, backgroundColor: colors.borderSoft, marginVertical: 4 },
  toolRow: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 11, borderRadius: radii.small, paddingHorizontal: 8 },
  toolIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.amberSoft },
  toolIconText: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "900" },
  toolCopy: { flex: 1, gap: 2 },
  toolTitle: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "800" },
  toolDetail: { color: colors.textMuted, fontFamily, fontSize: 11 },
  reactionPickerTitle: { color: colors.text, fontFamily, fontSize: 14, fontWeight: "900", textAlign: "center" },
  reactionPickerRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, maxHeight: 264 },
  reactionPickerChoice: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: colors.panel },
  reactionPickerEmoji: { fontSize: 23 },
  customReactionRow: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
  customReactionInput: { minHeight: 44, flex: 1, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, color: colors.text, fontFamily, fontSize: 14, paddingHorizontal: 12 },
  customReactionButton: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.amber, paddingHorizontal: 16 },
  customReactionButtonText: { color: colors.black, fontFamily, fontSize: 12, fontWeight: "900" },
  addOption: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  addOptionText: { color: colors.amberText, fontFamily, fontSize: 11, fontWeight: "800" },
  pollSend: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: radii.medium, backgroundColor: colors.amber },
  pollSendText: { color: colors.black, fontFamily, fontSize: 12, fontWeight: "900" },
}));
