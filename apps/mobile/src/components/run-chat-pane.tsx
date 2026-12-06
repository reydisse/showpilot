import { router } from "expo-router";
import Plus from "lucide-react-native/icons/plus";
import Send from "lucide-react-native/icons/send";
import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ChatDeliveryStatus } from "@/components/chat-delivery-status";
import { useChatRelay, type MobileChatMessage } from "@/hooks/use-chat-relay";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

type Kind = "text" | "cue" | "alert";

/**
 * Production Chat beside the timer on iPad Run. A compact view: read the room and send
 * text, cues and alerts. Replies, reactions, polls and attachments open the full Chat tab.
 * It does not mark messages read, so the Chat badge still reflects what the operator missed.
 */
export function RunChatPane({ orgId, userId }: { orgId: string; userId: string }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const relay = useChatRelay(orgId, "production", userId);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("text");
  const messages = useMemo(() => [...relay.messages].filter((message) => message.type !== "system").reverse(), [relay.messages]);
  const ready = relay.status === "connected" && Boolean(text.trim());

  function send() {
    if (!ready) return;
    const id = relay.send(text.trim(), kind);
    if (id) {
      setText("");
      setKind("text");
    }
  }

  return (
    <View style={styles.pane}>
      <FlatList
        inverted
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={messages}
        keyExtractor={(message) => message.id}
        ListHeaderComponent={<ChatDeliveryStatus items={relay.outbox} connected={relay.status === "connected"} retry={relay.retryMessage} retryNotifications={relay.retryNotifications} discard={relay.discardMessage} />}
        ListEmptyComponent={<Text style={styles.empty}>{relay.status === "connected" && relay.hydrated ? "No messages yet. Start the conversation." : "Connecting to Production Chat…"}</Text>}
        renderItem={({ item }) => <Bubble message={item} own={item.senderId === userId} />}
      />
      <Pressable accessibilityRole="link" onPress={() => router.navigate({ pathname: "/chat", params: { room: "production" } })} style={styles.openFull}>
        <Text style={styles.openFullText}>Open full chat</Text>
      </Pressable>
      <View style={styles.composer}>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Chat for photos, files and polls" onPress={() => router.navigate({ pathname: "/chat", params: { room: "production" } })} style={styles.tool}><Plus color={colors.text} size={18} /></Pressable>
        <View style={styles.pill}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Message type: ${kind}. Tap to change`}
            onPress={() => setKind(kind === "text" ? "cue" : kind === "cue" ? "alert" : "text")}
            style={[styles.chip, kind === "cue" && styles.chipCue, kind === "alert" && styles.chipAlert]}
          >
            <Text style={[styles.chipText, kind === "cue" && styles.chipTextCue, kind === "alert" && styles.chipTextAlert]}>{kind === "text" ? "Text" : kind === "cue" ? "Cue" : "Alert"}</Text>
          </Pressable>
          <TextInput accessibilityLabel="Message Production Chat" value={text} onChangeText={setText} onSubmitEditing={send} placeholder="Message" placeholderTextColor={colors.textFaint} style={styles.input} returnKeyType="send" maxLength={4000} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={send} style={[styles.send, ready && styles.sendReady]}>
          <Send color={ready ? colors.black : colors.textMuted} size={17} />
        </Pressable>
      </View>
    </View>
  );
}

function Bubble({ message, own }: { message: MobileChatMessage; own: boolean }) {
  const styles = useStyles();
  const operational = message.type === "cue" || message.type === "alert";
  const deleted = Boolean(message.deletedAt);
  return (
    <View style={[styles.message, own && !operational && styles.messageOwn]}>
      {!own || operational ? <Text numberOfLines={1} style={styles.sender}>{message.senderName}</Text> : null}
      <View style={[styles.bubble, own && styles.bubbleOwn, message.type === "cue" && styles.bubbleCue, message.type === "alert" && styles.bubbleAlert]}>
        {operational ? <Text style={[styles.kind, message.type === "alert" && styles.kindAlert]}>{message.type.toUpperCase()}</Text> : null}
        <Text style={[styles.body, deleted && styles.deleted]}>{deleted ? "Message deleted" : message.text || (message.attachments?.length ? "Attachment" : message.poll ? `Poll: ${message.poll.question}` : "")}</Text>
      </View>
      <Text style={styles.time}>{new Date(message.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  pane: { flex: 1 },
  list: { flex: 1 },
  listContent: { gap: 12, paddingVertical: 12 },
  empty: { color: colors.textMuted, fontFamily, fontSize: 14, textAlign: "center", padding: 16 },
  message: { gap: 4, alignItems: "flex-start" },
  messageOwn: { alignItems: "flex-end" },
  sender: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  bubble: { maxWidth: "100%", gap: 4, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.panel, paddingHorizontal: 12, paddingVertical: 9 },
  bubbleOwn: { borderColor: colors.border },
  bubbleCue: { alignSelf: "stretch", borderColor: colors.amberBorder, backgroundColor: colors.amberSoft },
  bubbleAlert: { alignSelf: "stretch", borderColor: colors.redBorder, backgroundColor: colors.redSoft },
  kind: { color: colors.amberText, fontFamily: "monospace", fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  kindAlert: { color: colors.red },
  body: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
  deleted: { color: colors.textFaint, fontStyle: "italic" },
  time: { color: colors.textFaint, fontFamily, fontSize: 12 },
  openFull: { minHeight: 36, alignItems: "center", justifyContent: "center" },
  openFullText: { color: colors.textMuted, fontFamily, fontSize: 13, textDecorationLine: "underline" },
  composer: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: 10 },
  tool: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, borderWidth: 1, borderColor: colors.border },
  pill: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, paddingLeft: 5 },
  chip: { minHeight: 32, justifyContent: "center", borderRadius: 16, backgroundColor: colors.panel, paddingHorizontal: 10 },
  chipCue: { backgroundColor: colors.amberSoft },
  chipAlert: { backgroundColor: colors.redSoft },
  chipText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  chipTextCue: { color: colors.amberText },
  chipTextAlert: { color: colors.red },
  input: { flex: 1, minHeight: 42, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 4 },
  send: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, borderWidth: 1, borderColor: colors.border },
  sendReady: { borderColor: colors.amber, backgroundColor: colors.amber },
}));
