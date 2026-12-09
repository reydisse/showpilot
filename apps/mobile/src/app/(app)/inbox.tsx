import { QuietActivity } from "@/components/quiet-activity";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ComponentType } from "react";
import AlertTriangle from "lucide-react-native/icons/triangle-alert";
import Bell from "lucide-react-native/icons/bell";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import Cable from "lucide-react-native/icons/cable";
import CheckCheck from "lucide-react-native/icons/check-check";
import CircleCheck from "lucide-react-native/icons/circle-check";
import FileText from "lucide-react-native/icons/file-text";
import Info from "lucide-react-native/icons/info";
import MessageSquareText from "lucide-react-native/icons/message-square-text";
import { Alert, Pressable, SectionList, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Redirect } from "expo-router";
import * as Haptics from "@/lib/haptics";
import { AppButton } from "@/components/app-button";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { groupInbox, inboxKind, inboxTime, inboxTone, type InboxKind, type InboxTone } from "@/lib/inbox-groups";
import {
  getMobileNotificationPage,
  markAllNotificationsRead,
  markNotificationRead,
  type MobileNotification,
} from "@/lib/mobile-api";
import { openNotificationDestination } from "@/lib/notification-destination";
import { notificationRoute } from "@/lib/notification-route";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme, type AppColors } from "@/theme/tokens";

type Icon = ComponentType<{ color: string; size: number }>;

const KIND_ICONS: Record<InboxKind, Icon> = {
  assignment: CalendarDays,
  duty: CalendarClock,
  incident: AlertTriangle,
  mention: MessageSquareText,
  notes: FileText,
  device: Cable,
  info: Info,
};

function iconFor(type: string): Icon {
  return type === "incident-resolved" ? CircleCheck : KIND_ICONS[inboxKind(type)];
}

const DESTINATIONS: Record<string, string> = {
  devices: "Devices",
  incidents: "Incidents",
  reports: "Reports",
  operations: "More",
  checklist: "Checklist",
  checkin: "Crew check-in",
  shows: "Shows",
  schedule: "Schedule",
  chat: "Chat",
  show: "Rundown",
};

/** iPad landscape: the list stays on the left and the opened notification sits beside it. */
const SPLIT_MIN_WIDTH = 1000;

function destinationLabel(actionUrl: string) {
  const route = notificationRoute(actionUrl);
  return route ? DESTINATIONS[route.screen] ?? "Inbox" : null;
}

function toneColors(tone: InboxTone, colors: AppColors) {
  if (tone === "danger") return { background: colors.redSoft, icon: colors.red };
  if (tone === "warn") return { background: colors.warnSoft, icon: colors.warn };
  if (tone === "ok") return { background: colors.greenSoft, icon: colors.green };
  return { background: colors.panel, icon: colors.textMuted };
}

/**
 * Inbox: assignments, mentions, incidents, duty and report requests for this person.
 * Unread is a raised row with an ink dot (no yellow). Phone opens the destination;
 * iPad landscape keeps the list and shows the opened notification beside it.
 */
export default function InboxScreen() {
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const queryClient = useQueryClient();
  const { organization, data, isPending, error, refetch } = useMobileBootstrap();
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [olderNotifications, setOlderNotifications] = useState<MobileNotification[]>([]);
  const [olderCursor, setOlderCursor] = useState<{ createdAt: string; id: string } | null>(null);
  const [paginationStarted, setPaginationStarted] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const organizationId = organization?.id;
  const unreadCount = data?.unreadNotifications ?? 0;
  const nextCursor = paginationStarted ? olderCursor : data?.notificationNextCursor ?? null;
  const split = width >= SPLIT_MIN_WIDTH && width > height;
  const visibleNotifications = [
    ...(data?.notifications ?? []),
    ...olderNotifications.filter((older) => !(data?.notifications ?? []).some((recent) => recent.id === older.id)),
  ];
  const sections = groupInbox(visibleNotifications).map((group) => ({ ...group, data: group.items }));
  const selected = split ? visibleNotifications.find((item) => item.id === selectedId) ?? null : null;
  useEffect(() => {
    setOlderNotifications([]);
    setOlderCursor(null);
    setPaginationStarted(false);
    setSelectedId(null);
  }, [organizationId]);
  if (!organizationId) return <Redirect href="/organizations" />;
  const activeOrganizationId: string = organizationId;

  async function markRead(id: string) {
    try {
      await markNotificationRead(activeOrganizationId, id);
      await Haptics.selectionAsync();
      await queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] });
    } catch (markError) {
      Alert.alert("Notification not marked read", markError instanceof Error ? markError.message : "Try again from the Inbox.");
    }
  }

  function openNotification(notification: MobileNotification) {
    const alreadyRead = Boolean(notification.readAt);
    if (split) setSelectedId(notification.id);
    else openNotificationDestination(notification.actionUrl);
    if (!alreadyRead) void markRead(notification.id);
  }

  async function markAllRead() {
    try {
      await markAllNotificationsRead(activeOrganizationId);
      await Haptics.selectionAsync();
      await queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] });
    } catch (markError) {
      Alert.alert("Notifications not updated", markError instanceof Error ? markError.message : "Try again in a moment.");
    }
  }

  async function refreshInbox() {
    setManualRefreshing(true);
    try {
      await refetch();
    } finally {
      setManualRefreshing(false);
    }
  }

  async function loadOlder() {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const result = await getMobileNotificationPage(activeOrganizationId, nextCursor);
      setOlderNotifications((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...result.notifications.filter((item) => !known.has(item.id))];
      });
      setOlderCursor(result.nextCursor);
      setPaginationStarted(true);
    } catch (pageError) {
      Alert.alert("Older notifications not loaded", pageError instanceof Error ? pageError.message : "Try again in a moment.");
    } finally {
      setLoadingOlder(false);
    }
  }

  const list = (
    <SectionList
      style={split ? styles.listColumn : styles.listPhone}
      contentContainerStyle={styles.list}
      sections={sections}
      stickySectionHeadersEnabled={false}
      initialNumToRender={12}
      keyExtractor={(notification) => notification.id}
      ListHeaderComponent={isPending || error ? (
        <View style={styles.listHeader}>
          {isPending ? <QuietActivity /> : null}
          {error ? <Text onPress={() => refetch()} style={styles.error}>{error.message} · Tap to retry</Text> : null}
        </View>
      ) : null}
      ListEmptyComponent={data && !isPending ? <InboxEmpty /> : null}
      ListFooterComponent={nextCursor ? (
        <View style={styles.footer}>
          <AppButton variant="secondary" label="Load older notifications" loading={loadingOlder} onPress={() => void loadOlder()} />
        </View>
      ) : null}
      renderSectionHeader={({ section }) => (
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          {section.key === sections[0]?.key && unreadCount > 0 ? <Text style={styles.sectionCount}>{unreadCount} unread</Text> : null}
        </View>
      )}
      maxToRenderPerBatch={12}
      onRefresh={() => void refreshInbox()}
      refreshing={manualRefreshing}
      renderItem={({ item }) => <NotificationRow notification={item} selected={selected?.id === item.id} onPress={() => openNotification(item)} />}
      windowSize={7}
    />
  );

  return (
    <Page
      eyebrow="ACTIVITY"
      title="Inbox"
      scroll={false}
      maxWidth={split ? 2000 : undefined}
      action={unreadCount > 0 ? <ReadAllButton onPress={markAllRead} /> : null}
    >
      {split ? (
        <View style={styles.split}>
          {list}
          <View style={styles.detailColumn}>
            {selected ? <InboxDetail notification={selected} /> : <InboxDetailEmpty hasItems={visibleNotifications.length > 0} />}
          </View>
        </View>
      ) : list}
    </Page>
  );
}

function ReadAllButton({ onPress }: { onPress: () => void }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Mark all notifications read" onPress={onPress} style={({ pressed }) => [styles.readAll, pressed && styles.pressed]}>
      <CheckCheck color={colors.text} size={18} />
      <Text style={styles.readAllText}>Read all</Text>
    </Pressable>
  );
}

function NotificationRow({ notification, selected, onPress }: { notification: MobileNotification; selected: boolean; onPress: () => void }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const read = Boolean(notification.readAt);
  const Icon = iconFor(notification.type);
  const tone = toneColors(inboxTone(notification), colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${read ? "Read" : "Unread"} notification: ${notification.title}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !read && styles.rowUnread, selected && styles.rowSelected, pressed && styles.pressed]}
    >
      {selected ? <View style={styles.selectedRule} /> : null}
      <View style={[styles.tile, { backgroundColor: tone.background }]}><Icon size={18} color={tone.icon} /></View>
      <View style={styles.copy}>
        <Text numberOfLines={1} style={[styles.title, read && styles.titleRead]}>{notification.title}</Text>
        {notification.message ? <Text numberOfLines={2} style={styles.message}>{notification.message}</Text> : null}
        <Text style={styles.time}>{inboxTime(notification.createdAt)}</Text>
      </View>
      {!read ? <View style={styles.dot} accessibilityElementsHidden /> : null}
    </Pressable>
  );
}

function InboxEmpty() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <Bell size={24} color={colors.textFaint} />
      <Text style={styles.emptyTitle}>All quiet</Text>
      <Text style={styles.muted}>New assignments, mentions, alerts, and show activity will appear here.</Text>
    </View>
  );
}

function InboxDetailEmpty({ hasItems }: { hasItems: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.detailEmpty}>
      <Text style={styles.muted}>{hasItems ? "Select a notification to open it here." : "Nothing to open yet."}</Text>
    </View>
  );
}

/** iPad landscape: the opened notification, with a way through to where it points. */
function InboxDetail({ notification }: { notification: MobileNotification }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const Icon = iconFor(notification.type);
  const tone = toneColors(inboxTone(notification), colors);
  const destination = destinationLabel(notification.actionUrl);
  const created = new Date(notification.createdAt);
  return (
    <View style={styles.detail}>
      <View style={styles.detailStrip}>
        <Icon size={14} color={colors.textFaint} />
        <Text style={styles.detailStripText}>Opened from Inbox{destination ? ` · ${destination}` : ""}</Text>
      </View>
      <View style={styles.detailBody}>
        <View style={[styles.detailTile, { backgroundColor: tone.background }]}><Icon size={22} color={tone.icon} /></View>
        <Text style={styles.detailTitle}>{notification.title}</Text>
        {notification.message ? <Text style={styles.detailMessage}>{notification.message}</Text> : null}
        <Text style={styles.time}>{Number.isNaN(created.valueOf()) ? "" : created.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</Text>
        {destination ? (
          <View style={styles.detailAction}>
            <AppButton variant="secondary" label={`Open ${destination}`} onPress={() => openNotificationDestination(notification.actionUrl)} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  pressed: { opacity: 0.72 },
  readAll: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 14 },
  readAllText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  listPhone: { flex: 1, marginHorizontal: -spacing.medium },
  listColumn: { width: 420, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.borderSoft },
  list: { paddingBottom: spacing.large },
  listHeader: { gap: 10, paddingHorizontal: spacing.medium, paddingBottom: 8 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.medium, paddingTop: 14, paddingBottom: 8 },
  sectionTitle: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  sectionCount: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13 },
  row: { minHeight: 72, flexDirection: "row", alignItems: "flex-start", gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 14 },
  rowUnread: { backgroundColor: colors.stageRaised },
  rowSelected: { backgroundColor: colors.surfaceActive },
  selectedRule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  tile: { width: 36, height: 36, borderRadius: radii.small, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  title: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  titleRead: { color: colors.textMuted, fontWeight: "500" },
  message: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  time: { color: colors.textFaint, fontFamily, fontSize: 13 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: colors.text },
  footer: { padding: spacing.medium },
  empty: { alignItems: "center", gap: 10, margin: spacing.medium, borderRadius: radii.medium, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.xlarge },
  emptyTitle: { color: colors.text, fontFamily, fontSize: 16, fontWeight: "700" },
  muted: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21, textAlign: "center" },
  error: { color: colors.red, fontFamily, fontSize: 13 },
  split: { flex: 1, flexDirection: "row", marginHorizontal: -spacing.medium },
  detailColumn: { flex: 1, minWidth: 0 },
  detailEmpty: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.large },
  detail: { flex: 1 },
  detailStrip: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.large },
  detailStripText: { color: colors.textFaint, fontFamily, fontSize: 13 },
  detailBody: { gap: 12, padding: spacing.large, maxWidth: 560 },
  detailTile: { width: 48, height: 48, borderRadius: radii.medium, alignItems: "center", justifyContent: "center" },
  detailTitle: { color: colors.text, fontFamily, fontSize: 24, lineHeight: 30, fontWeight: "700" },
  detailMessage: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22 },
  detailAction: { marginTop: 8, alignSelf: "flex-start", minWidth: 220 },
}));
