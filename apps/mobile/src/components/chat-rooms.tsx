import CalendarDays from "lucide-react-native/icons/calendar-days";
import Hash from "lucide-react-native/icons/hash";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { MobileChatMember } from "@/lib/mobile-api";
import { roleLabel } from "@/lib/role-label";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

export function directMessageRoomId(firstUserId: string, secondUserId: string) {
  return `dm:${[firstUserId, secondUserId].sort().join(":")}`;
}

/**
 * The rooms list: Production Chat and Planning Room, then direct messages.
 * DM rows show the person's name and role only; the members API has no previews.
 */
export function ChatRooms({ members, currentUserId, selectedRoomId, onOpen }: {
  members: MobileChatMember[];
  currentUserId: string | undefined;
  selectedRoomId?: string | null;
  onOpen: (roomId: string) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const people = members.filter((member) => member.userId !== currentUserId);
  const rooms = [
    { id: "production", name: "Production Chat", detail: "Live crew channel", icon: Hash },
    { id: "planning", name: "Planning Room", detail: null, icon: CalendarDays },
  ];
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.label}>ROOMS</Text>
      {rooms.map((room) => {
        const Icon = room.icon;
        const selected = selectedRoomId === room.id;
        return (
          <Pressable key={room.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onOpen(room.id)} style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && styles.pressed]}>
            <View style={styles.roomIcon}><Icon color={colors.textMuted} size={18} /></View>
            <View style={styles.copy}>
              <Text numberOfLines={1} style={styles.name}>{room.name}</Text>
              {room.detail ? <Text numberOfLines={1} style={styles.detail}>{room.detail}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      {people.length ? <Text style={[styles.label, styles.labelGap]}>DIRECT MESSAGES</Text> : null}
      {people.map((member) => {
        const roomId = currentUserId ? directMessageRoomId(currentUserId, member.userId) : "";
        const selected = selectedRoomId === roomId;
        return (
          <Pressable key={member.userId} accessibilityRole="button" accessibilityState={{ selected }} disabled={!currentUserId} onPress={() => onOpen(roomId)} style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && styles.pressed]}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials(member.name)}</Text></View>
            <View style={styles.copy}>
              <Text numberOfLines={1} style={styles.name}>{member.name}</Text>
              {member.role ? <Text numberOfLines={1} style={styles.detail}>{roleLabel(member.role)}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  content: { paddingBottom: spacing.large },
  label: { color: colors.textMuted, fontFamily: "monospace", fontSize: 12, letterSpacing: 1, paddingVertical: 10 },
  labelGap: { marginTop: 14 },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: 4 },
  rowSelected: { backgroundColor: colors.panel, borderRadius: radii.small },
  pressed: { opacity: 0.75 },
  roomIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.panel },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  detail: { color: colors.textMuted, fontFamily, fontSize: 13 },
}));
