import { FailureText } from "@/components/failure-text";
import { ShowCreationSheet } from "@/components/show-creation-sheet";
import { useShowCreationDrafts } from "@/hooks/use-show-creation";
import { authClient } from "@/lib/auth-client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import ClipboardList from "lucide-react-native/icons/clipboard-list";
import Pencil from "lucide-react-native/icons/pencil";
import RadioTower from "lucide-react-native/icons/radio-tower";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Redirect, router } from "expo-router";
import { Page } from "@/components/page";
import { formatShowDay, ShowCard, ShowCardSkeleton } from "@/components/show-card";
import { TransportButton } from "@/components/transport-button";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { getMobileRundown, type MobileBootstrap } from "@/lib/mobile-api";
import { clock, driftLabel, plannedStarts, runView } from "@/lib/run-state";
import { timerElapsed } from "@/lib/rundown-state";
import { formatServiceTime, getServiceDateForTimeZone } from "@/lib/service-time";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

type Show = MobileBootstrap["shows"][number];
const SPLIT_MIN_WIDTH = 900;

/**
 * Shows: upcoming and live shows. Phone opens a show's rundown; wide screens (iPad) show
 * a list beside a detail pane. New show is the one yellow action.
 */
export default function ShowsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { organization, data, isPending, error, refetch } = useMobileBootstrap();
  const [creating, setCreating] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const timeZone = data?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const canCreate = Boolean(data?.identity.permissions.includes("schedule:manage"));
  const { data: session } = authClient.useSession();
  const scope = { orgId: organization?.id ?? "", userId: session?.user.id ?? "" };
  const drafts = useShowCreationDrafts(scope);
  if (!organization) return <Redirect href="/organizations" />;

  // The page's own sidebar takes 264 on iPad, so split once the content area is wide.
  const split = width >= SPLIT_MIN_WIDTH;
  const shows = data?.shows ?? [];
  const selected = shows.find((show) => show.id === selectedId) ?? shows[0] ?? null;

  async function refreshShows() {
    setManualRefreshing(true);
    try {
      await refetch();
    } finally {
      setManualRefreshing(false);
    }
  }

  const openShow = (show: Show) => {
    if (split) setSelectedId(show.id);
    else router.push({ pathname: "/show/[showId]", params: { showId: show.id } });
  };

  const list = (
    <FlatList
      style={split ? styles.listColumn : undefined}
      contentContainerStyle={styles.list}
      data={shows}
      initialNumToRender={10}
      keyExtractor={(show) => show.id}
      ListHeaderComponent={
        <View style={styles.listHeader}>
          {drafts[0] ? (
            <Pressable accessibilityRole="button" onPress={() => setCreating(true)} style={({ pressed }) => [styles.draft, pressed && styles.pressed]}>
              <Pencil color={colors.textMuted} size={16} />
              <View style={styles.draftCopy}>
                <Text numberOfLines={2} style={styles.draftTitle}>Resume show: {drafts[0].name || "Untitled show"} ({drafts[0].serviceDate})</Text>
                <Text style={styles.draftMeta}>Unsent draft · kept for this app session</Text>
              </View>
              <ChevronRight color={colors.textFaint} size={18} />
            </Pressable>
          ) : null}
          {isPending && !data ? <><ShowCardSkeleton /><ShowCardSkeleton /><ShowCardSkeleton /></> : null}
          {error ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>Couldn’t load shows</Text>
              <FailureText accessibilityRole="alert" style={styles.error}>{error.message}</FailureText>
              <Pressable accessibilityRole="button" onPress={() => void refetch()} style={styles.retryButton}><Text style={styles.retry}>Tap to retry</Text></Pressable>
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={data && !isPending ? (
        <Text style={styles.empty}>
          {canCreate ? "No upcoming shows. Tap New show to schedule the first one." : "There are no upcoming shows in this workspace."}
        </Text>
      ) : null}
      maxToRenderPerBatch={10}
      onRefresh={() => void refreshShows()}
      refreshing={manualRefreshing}
      renderItem={({ item: show }) => (
        <ShowCard show={show} timeZone={timeZone} selected={split && show.id === selected?.id} onPress={() => openShow(show)} />
      )}
      windowSize={7}
    />
  );

  return (
    <Page
      eyebrow={organization.name.toUpperCase()}
      title="Shows"
      scroll={false}
      maxWidth={split ? 2000 : undefined}
      action={canCreate ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={drafts[0] ? "Resume show draft" : "Create show"}
          onPress={() => setCreating(true)}
          style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
        >
          <Text style={styles.addText}>New show</Text>
        </Pressable>
      ) : null}
    >
      {split ? (
        <View style={styles.split}>
          {list}
          <View style={styles.detailColumn}>
            {selected ? <ShowDetail key={selected.id} show={selected} timeZone={timeZone} orgId={organization.id} orgName={organization.name} userId={scope.userId} /> : null}
          </View>
        </View>
      ) : list}
      {creating && session ? <ShowCreationSheet key={`${scope.userId}:${scope.orgId}`} {...scope}
        initial={drafts[0] ?? { serviceDate: getServiceDateForTimeZone(timeZone), timeZone, name: "", startTime: "", callTime: "", location: "", source: { kind: "blank" } }}
        onClose={() => setCreating(false)} /> : null}
    </Page>
  );
}

/** iPad detail: the show at a glance, with Open Run (when live) and Open rundown. */
function ShowDetail({ show, timeZone, orgId, orgName, userId }: { show: Show; timeZone: string; orgId: string; orgName: string; userId: string }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const live = show.status === "running" || show.status === "paused";
  const pollingInterval = useScreenPollingInterval(15_000);
  const query = useQuery({
    queryKey: ["mobile-rundown", orgId, show.id, userId],
    networkMode: "always",
    retry: false,
    queryFn: () => getMobileRundown(orgId, show.id),
    enabled: Boolean(userId),
    refetchInterval: live ? pollingInterval : false,
  });
  const detail = query.data;
  const items = detail?.items ?? [];
  const cues = items.filter((item) => item.type !== "header");
  const plannedMs = cues.reduce((sum, item) => sum + item.duration, 0);
  const startMs = show.scheduledStartTime ? Date.parse(show.scheduledStartTime) : NaN;
  const view = detail ? runView(items, detail.timer, timerElapsed(detail.timer), { showStart: show.scheduledStartTime }) : null;
  const starts = plannedStarts(items, show.scheduledStartTime);
  const running = view ? [view.current, view.next].filter((item): item is NonNullable<typeof item> => Boolean(item)) : [];
  const time = (ms: number | undefined) => ms === undefined || !Number.isFinite(ms) ? "—" : formatServiceTime(new Date(ms).toISOString(), timeZone).replace(/\s?[AP]M$/i, "");

  return (
    <ScrollView contentContainerStyle={styles.detail}>
      <Text style={styles.detailEyebrow}>{[formatShowDay(show.serviceDate).toUpperCase(), show.scheduledStartTime ? formatServiceTime(show.scheduledStartTime, timeZone) : null].filter(Boolean).join(" · ")}</Text>
      <Text style={styles.detailTitle} accessibilityRole="header">{show.name.trim() || "Untitled show"}</Text>
      <View style={styles.stats}>
        <Stat label="Cues" value={detail ? String(cues.length) : "—"} />
        <Stat label="Planned" value={detail ? clock(plannedMs) : "—"} />
        <Stat label="Ends" value={detail && Number.isFinite(startMs) ? time(startMs + plannedMs) : "—"} />
        <Stat label="Schedule" value={live && view ? driftLabel(view.driftMs) : "—"} warn={live && view?.driftMs !== null && (view?.driftMs ?? 0) >= 15_000} />
      </View>
      <View style={styles.actions}>
        {live ? <TransportButton label="Open Run" tone="go" onPress={() => router.navigate("/(app)")} icon={<RadioTower color={colors.black} size={20} />} /> : null}
        <TransportButton label="Open rundown" onPress={() => router.push({ pathname: "/show/[showId]", params: { showId: show.id } })} icon={<ClipboardList color={colors.text} size={20} />} />
      </View>
      {live && running.length ? (
        <View style={styles.running}>
          <Text style={styles.runningLabel}>RUNNING NOW</Text>
          {running.map((item) => {
            const isLive = item.id === view?.current?.id;
            return (
              <View key={item.id} style={[styles.runRow, isLive && styles.runRowLive]}>
                <View style={[styles.dot, isLive && styles.dotLive]} />
                <Text style={[styles.runTime, isLive && styles.liveText]}>{time(starts.get(item.id))}</Text>
                <View style={styles.runCopy}>
                  <Text numberOfLines={1} style={[styles.runTitle, isLive && styles.liveText]}>{item.title}</Text>
                  {item.assignee ? <Text numberOfLines={1} style={styles.runOwner}>{item.assignee}</Text> : null}
                </View>
                {!isLive ? <Text style={styles.nextTag}>Next</Text> : null}
                <Text style={styles.runDuration}>{clock(item.duration)}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {query.error && !detail ? <FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText> : null}
      <View style={styles.facts}>
        {show.location ? <Fact label="Venue" value={show.location} /> : null}
        <Fact label="Workspace" value={orgName} />
      </View>
    </ScrollView>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text numberOfLines={1} style={[styles.statValue, warn && styles.warn]}>{value}</Text>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const mono = "monospace";

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  addButton: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.amber, paddingHorizontal: 16 },
  addText: { color: colors.black, fontFamily, fontSize: 15, fontWeight: "700" },
  pressed: { opacity: 0.75 },
  list: { gap: 10, paddingBottom: spacing.large },
  listHeader: { gap: 10 },
  draft: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
  draftCopy: { flex: 1, minWidth: 0, gap: 2 },
  draftTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  draftMeta: { color: colors.textMuted, fontFamily, fontSize: 13 },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22, borderRadius: radii.medium, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  errorCard: { gap: 8, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.redBorder, backgroundColor: colors.redSoft, padding: spacing.medium },
  errorTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "700" },
  error: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 19 },
  retryButton: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border },
  retry: { color: colors.text, fontFamily, fontSize: 14, fontWeight: "600" },

  split: { flex: 1, flexDirection: "row", gap: spacing.large },
  listColumn: { width: 380, flexGrow: 0 },
  detailColumn: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: colors.borderSoft, paddingLeft: spacing.large },
  detail: { gap: 18, paddingBottom: spacing.large },
  detailEyebrow: { color: colors.textMuted, fontFamily: mono, fontSize: 13, letterSpacing: 0.6 },
  detailTitle: { marginTop: -10, color: colors.text, fontFamily, fontSize: 28, fontWeight: "700" },
  stats: { flexDirection: "row", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: spacing.medium },
  stat: { flex: 1, gap: 4 },
  statLabel: { color: colors.textMuted, fontFamily, fontSize: 13 },
  statValue: { color: colors.text, fontFamily: mono, fontSize: 17, fontWeight: "600" },
  warn: { color: "#F5A524" },
  actions: { flexDirection: "row", gap: 10 },
  running: { overflow: "hidden", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised },
  runningLabel: { color: colors.textFaint, fontFamily: mono, fontSize: 12, letterSpacing: 1, padding: spacing.medium, paddingBottom: 8 },
  runRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.medium, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft },
  runRowLive: { backgroundColor: "rgba(255, 193, 7, 0.10)", borderLeftWidth: 2, borderLeftColor: colors.fire, paddingLeft: spacing.medium - 2 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: colors.textMuted },
  dotLive: { borderColor: colors.fire, backgroundColor: colors.fire },
  runTime: { width: 44, color: colors.textMuted, fontFamily: mono, fontSize: 13 },
  liveText: { color: colors.fireText },
  runCopy: { flex: 1, minWidth: 0, gap: 2 },
  runTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  runOwner: { color: colors.textMuted, fontFamily, fontSize: 13 },
  nextTag: { overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: colors.textMuted, color: colors.text, fontFamily, fontSize: 13, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3 },
  runDuration: { color: colors.text, fontFamily: mono, fontSize: 13 },
  facts: { gap: 10 },
  fact: { flexDirection: "row", gap: spacing.medium },
  factLabel: { width: 140, color: colors.textMuted, fontFamily, fontSize: 13 },
  factValue: { flex: 1, color: colors.text, fontFamily, fontSize: 15 },
}));
