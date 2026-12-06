import CalendarDays from "lucide-react-native/icons/calendar-days";
import Clock3 from "lucide-react-native/icons/clock-3";
import MapPin from "lucide-react-native/icons/map-pin";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MobileBootstrap } from "@/lib/mobile-api";
import { formatServiceTime } from "@/lib/service-time";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

type Show = MobileBootstrap["shows"][number];

function showLabel(show: Show) {
  return show.name.trim() || "Untitled show";
}

export function formatShowDay(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00`);
  if (Number.isNaN(date.valueOf())) return serviceDate;
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** One show in the Shows list: title, Live tag, date · time · venue, and its item count. */
export function ShowCard({ show, timeZone, selected, onPress }: { show: Show; timeZone: string; selected?: boolean; onPress?: () => void }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const live = show.status === "running" || show.status === "paused";
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={{ selected }}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.card, selected && styles.selected, pressed && styles.pressed]}
    >
      <View style={styles.topline}>
        <Text numberOfLines={2} style={styles.title}>{showLabel(show)}</Text>
        {live ? <Text style={styles.live}>{show.status === "paused" ? "Paused" : "Live"}</Text> : null}
      </View>
      <View style={styles.meta}>
        <View style={styles.metaItem}><CalendarDays size={14} color={colors.textFaint} /><Text style={styles.metaText}>{formatShowDay(show.serviceDate)}</Text></View>
        {show.scheduledStartTime ? <View style={styles.metaItem}><Clock3 size={14} color={colors.textFaint} /><Text style={styles.metaText}>{formatServiceTime(show.scheduledStartTime, timeZone)}</Text></View> : null}
        {show.location ? <View style={[styles.metaItem, styles.shrink]}><MapPin size={14} color={colors.textFaint} /><Text numberOfLines={1} style={[styles.metaText, styles.shrink]}>{show.location}</Text></View> : null}
      </View>
      <Text style={styles.items}>{show.itemCount} rundown {show.itemCount === 1 ? "item" : "items"}</Text>
    </Pressable>
  );
}

/** The loading placeholder in the card's shape. One calm skeleton, no spinner. */
export function ShowCardSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.card} accessibilityLabel="Loading shows">
      <View style={[styles.bar, { width: "55%", height: 16 }]} />
      <View style={[styles.bar, { width: "80%" }]} />
      <View style={[styles.bar, { width: "35%" }]} />
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  card: { gap: 10, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: spacing.medium },
  selected: { borderColor: colors.border, backgroundColor: colors.panel },
  pressed: { opacity: 0.8 },
  topline: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { flex: 1, color: colors.text, fontFamily, fontSize: 17, lineHeight: 22, fontWeight: "700" },
  live: { overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: colors.greenBorder, color: colors.green, fontFamily, fontSize: 13, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3 },
  meta: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  shrink: { flexShrink: 1 },
  metaText: { color: colors.textMuted, fontFamily, fontSize: 13 },
  items: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13 },
  bar: { height: 12, borderRadius: 4, backgroundColor: colors.panel },
}));
