import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import Lock from "lucide-react-native/icons/lock";
import Pause from "lucide-react-native/icons/pause";
import Play from "lucide-react-native/icons/play";
import SkipBack from "lucide-react-native/icons/skip-back";
import SkipForward from "lucide-react-native/icons/skip-forward";
import { ActivityIndicator, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton } from "@/components/app-button";
import { FailureText } from "@/components/failure-text";
import { RundownChangeStatus } from "@/components/rundown-change-status";
import { RundownResetConfirmation } from "@/components/rundown-reset-confirmation";
import { RundownUnlock } from "@/components/rundown-unlock";
import { StageMessageCard } from "@/components/stage-message-card";
import { TransportButton } from "@/components/transport-button";
import { RunChatPane } from "@/components/run-chat-pane";
import { OfflineBanner } from "@/components/offline-banner";
import { LiveShowTab } from "@/app/live-show";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useRundownChange } from "@/hooks/use-rundown-change";
import { useRundownRelay } from "@/hooks/use-rundown-relay";
import { useScreenFocus } from "@/hooks/use-screen-polling";
import { authClient } from "@/lib/auth-client";
import * as Haptics from "@/lib/haptics";
import {
  commandMobileRundownChange,
  getMobileRundown,
  getMobileShowWorkspace,
  type MobileRundown,
  type MobileShowWorkspace,
  type RundownItem,
} from "@/lib/mobile-api";
import { timerElapsed } from "@/lib/rundown-state";
import { clock, driftLabel, plannedStarts, runView, type RunView } from "@/lib/run-state";
import { formatServiceTime } from "@/lib/service-time";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

type Pane = "cues" | "notes" | "crew";
const ARM_MS = 3_000;
/** How long the connection may be down before the banner appears; brief blips stay quiet. */
const BANNER_DELAY_MS = 4_000;
const mono = "monospace";

/**
 * The Run tab. Native rundowns get the redesigned operator screen; an OnTime-driven
 * workspace keeps the live workspace view, which knows how to read OnTime.
 */
export function RunTab() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { organization, data: bootstrap, error: bootstrapError, refetch } = useMobileBootstrap();
  const { data: session } = authClient.useSession();
  const canView = bootstrap?.identity.permissions.includes("show:view") === true;
  const focused = useScreenFocus();
  const workspace = useQuery({
    queryKey: ["mobile-show-workspace", organization?.id],
    queryFn: () => getMobileShowWorkspace(organization!.id),
    enabled: Boolean(organization?.id && canView),
    refetchInterval: focused ? 15_000 : false,
  });

  if (!organization || (!bootstrap && !bootstrapError)) return <Centered><ActivityIndicator color={colors.textMuted} /></Centered>;
  if (!bootstrap) {
    return (
      <Centered>
        <FailureText accessibilityRole="alert" style={styles.failure}>ShowPilot could not be opened.</FailureText>
        <AppButton label="Try again" variant="secondary" onPress={() => void refetch()} />
      </Centered>
    );
  }
  if (!canView) {
    return <Centered><Text style={styles.quiet}>Your role does not include the live show. Ask a production manager for show access.</Text></Centered>;
  }
  if (workspace.isPending) return <Centered><ActivityIndicator color={colors.textMuted} /></Centered>;
  if (!workspace.data) {
    return (
      <Centered>
        <FailureText accessibilityRole="alert" style={styles.failure}>The live show could not load.</FailureText>
        <AppButton label="Try again" variant="secondary" onPress={() => void workspace.refetch()} />
      </Centered>
    );
  }
  if (workspace.data.runtime.kind !== "native") return <LiveShowTab />;
  const show = workspace.data.runtime.show;
  if (!show) {
    return (
      <Centered>
        <Text style={styles.emptyTitle}>No show is scheduled</Text>
        <Text style={styles.quiet}>Shows you create appear here when they are next up.</Text>
        <AppButton label="Open Shows" variant="secondary" onPress={() => router.push("/(app)/shows")} />
      </Centered>
    );
  }
  return <RunLoader showId={show.id} orgId={organization.id} userId={session?.user.id ?? ""} crew={workspace.data.crew} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  return <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}><View style={styles.centered}>{children}</View></SafeAreaView>;
}

function RunLoader({ showId, orgId, userId, crew }: { showId: string; orgId: string; userId: string; crew: MobileShowWorkspace["crew"] }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const query = useQuery({
    queryKey: ["mobile-rundown", orgId, showId, userId],
    networkMode: "always",
    retry: false,
    queryFn: () => getMobileRundown(orgId, showId),
    enabled: Boolean(userId),
  });
  if (query.isPending) return <Centered><ActivityIndicator color={colors.textMuted} /></Centered>;
  if (!query.data) {
    return (
      <Centered>
        <FailureText accessibilityRole="alert" style={styles.failure}>{query.error?.message ?? "The show is unavailable."}</FailureText>
        <AppButton label="Try again" variant="secondary" onPress={() => void query.refetch()} />
      </Centered>
    );
  }
  return <RunScreen key={`${userId}:${orgId}:${query.data.show.id}:${query.data.pinAccess}`} detail={query.data} orgId={orgId} userId={userId} crew={crew} />;
}

function RunScreen({ detail, orgId, userId, crew }: { detail: MobileRundown; orgId: string; userId: string; crew: MobileShowWorkspace["crew"] }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const client = useQueryClient();
  const relay = useRundownRelay(orgId, detail.show.serviceDate, detail.show.id);
  const sameRoom = relay.showId === detail.show.id && relay.serviceDate === detail.show.serviceDate;
  const hasRelayState = sameRoom && relay.initialized;
  const items = hasRelayState ? relay.items : detail.items;
  const timer = hasRelayState ? relay.timer : detail.timer;
  const liveReady = relay.status === "connected" && relay.hydrated && sameRoom;
  const canUseLiveRelay = detail.canEdit || detail.canControl;
  const controlsEnabled = detail.canControl && liveReady && relay.unconfirmedCount === 0;
  const showTitle = relay.serviceName ?? (detail.show.name.trim() || "Untitled show");
  const seeded = useRef(false);

  // Same seeding rule as the rundown screen: an empty room takes the loaded show once.
  useEffect(() => {
    if (!relay.hydrated || seeded.current) return;
    if (sameRoom && !relay.initialized && canUseLiveRelay) {
      seeded.current = true;
      relay.seedState(detail.items, detail.timer, {
        serviceName: detail.show.name,
        scheduledStartTime: detail.show.scheduledStartTime,
        scheduledCallTime: detail.show.scheduledCallTime,
        location: detail.show.location,
      });
    } else if (sameRoom && (relay.initialized || !canUseLiveRelay)) {
      seeded.current = true;
    }
  }, [canUseLiveRelay, detail, relay, sameRoom]);

  const [elapsed, setElapsed] = useState(() => timerElapsed(timer));
  useEffect(() => {
    const tick = () => setElapsed(timerElapsed(timer));
    tick();
    if (!liveReady || timer.playback !== "play") return;
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [timer, liveReady]);
  const showStart = relay.scheduledStartTime === undefined ? detail.show.scheduledStartTime : relay.scheduledStartTime;
  const view = runView(items, timer, elapsed, { showStart });
  const starts = plannedStarts(items, showStart);

  // The reconnecting banner waits a few seconds so a brief blip stays quiet.
  const [showBanner, setShowBanner] = useState(false);
  useEffect(() => {
    if (liveReady) {
      setShowBanner(false);
      return;
    }
    const wait = setTimeout(() => setShowBanner(true), BANNER_DELAY_MS);
    return () => clearTimeout(wait);
  }, [liveReady]);

  const changes = useRundownChange({ orgId, userId, showId: detail.show.id, serviceDate: detail.show.serviceDate }, {
    active: detail.canControl && liveReady,
    send: commandMobileRundownChange,
    refresh: async (signal) => {
      await client.invalidateQueries({ queryKey: ["mobile-rundown", orgId, detail.show.id, userId] }, { throwOnError: true });
      if (signal.aborted) throw new Error("Rundown refresh cancelled.");
    },
  });
  const canReset = controlsEnabled && !changes.attempt;
  const [resetOpen, setResetOpen] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);
  const [pane, setPane] = useState<Pane>("cues");
  const [sidePane, setSidePane] = useState<"chat" | "notes" | "crew">("chat");
  const { width, height } = useWindowDimensions();
  const operator = width >= 1000 && width > height;

  async function command(action: string, payload?: Record<string, unknown>) {
    if (!controlsEnabled) return;
    await Haptics.selectionAsync();
    relay.sendCommand(action, payload);
  }

  const dateLabel = formatShowDate(detail.show.serviceDate);
  const subtitle = view.current ? `${dateLabel} · Cue ${view.position} of ${view.total}` : `${dateLabel} · ${view.total} cues`;
  const notesCount = items.filter((item) => item.type !== "header" && item.notes.trim()).length;
  const onlineCrew = crew.filter((member) => member.isOnline).length;

  const headerBlock = (
    <>
        <View style={styles.offline}><OfflineBanner /></View>
      <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text numberOfLines={1} style={styles.showTitle} accessibilityRole="header">{showTitle}</Text>
            <Text numberOfLines={1} style={styles.showMeta}>{subtitle}</Text>
          </View>
          <ConnectionPill status={!liveReady ? (hasRelayState ? "lastknown" : "reconnecting") : view.phase === "playing" ? "live" : view.phase === "paused" ? "paused" : "standby"} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open the full rundown"
            hitSlop={8}
            onPress={() => router.push({ pathname: "/show/[showId]", params: { showId: detail.show.id } })}
            style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}
          >
            <Ellipsis color={colors.textMuted} size={20} />
          </Pressable>
        </View>

        {showBanner ? (
          <View style={styles.banner} accessibilityRole="alert">
            <Text style={styles.bannerText}>{hasRelayState ? "Showing the last known state. Controls are locked until the connection returns." : "Connecting to the live show…"}</Text>
            <Pressable accessibilityRole="button" onPress={relay.retryConnection} hitSlop={8}><Text style={styles.bannerAction}>Retry</Text></Pressable>
          </View>
        ) : null}
        {relay.commandError ? (
          <View style={styles.banner}>
            <FailureText accessibilityRole="alert" style={styles.bannerText}>{relay.commandError}</FailureText>
            <Pressable accessibilityRole="button" onPress={relay.dismissCommandError} hitSlop={8}><Text style={styles.bannerAction}>Dismiss</Text></Pressable>
          </View>
        ) : null}
    </>
  );
  const dock = (
      <View style={styles.dock}>
        {detail.canControl ? (
          <Transport
            view={view}
            enabled={controlsEnabled}
            onCommand={(action, payload) => void command(action, payload)}
            onStop={() => setStopOpen(true)}
            onReset={() => setResetOpen(true)}
            resetEnabled={canReset && view.phase !== "playing"}
          />
        ) : (
          <View style={styles.lockNote}>
            <Lock color={colors.textFaint} size={16} />
            <Text style={styles.lockText}>View only. You can follow the show; running it needs rundown control.</Text>
          </View>
        )}
      </View>
  );
  const sheets = (
    <>
      {resetOpen ? (
        <RundownResetConfirmation title={showTitle} count={items.length} revision={relay.revision} playing={timer.playback === "play"} active={canReset} onClose={() => setResetOpen(false)} onConfirm={(revision) => {
          if (!canReset || revision !== relay.revision || timer.playback === "play") return;
          changes.confirm({ action: "reset" }, revision, showTitle);
          setResetOpen(false);
        }} />
      ) : null}
      <ConfirmSheet
        visible={stopOpen}
        title="Stop the show?"
        body={view.current ? `“${view.current.title}” stops and the timer returns to standby. Crew screens show standby too.` : "The timer returns to standby."}
        confirmLabel="Stop show"
        onCancel={() => setStopOpen(false)}
        onConfirm={() => {
          setStopOpen(false);
          void command("timer-stop");
        }}
      />
    </>
  );
  const scope = { orgId, userId, showId: detail.show.id, serviceDate: detail.show.serviceDate };

  // iPad on a stand: rundown | timer and transport | chat, notes and crew.
  if (operator) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        {headerBlock}
        <View style={styles.operator}>
          <View style={styles.operatorLeft}>
            <View style={styles.operatorHead}>
              <Text style={styles.operatorHeadTitle}>Rundown</Text>
              <Text style={styles.showMeta}>{view.total} cues · {clock(items.filter((item) => item.type !== "header").reduce((sum, item) => sum + item.duration, 0))}</Text>
            </View>
            <FlatList data={items} keyExtractor={(item) => item.id} renderItem={({ item }) => <CueRow item={item} view={view} start={starts.get(item.id)} timeZone={detail.timeZone} />} />
          </View>
          <View style={styles.operatorCenter}>
            <ScrollView contentContainerStyle={styles.operatorNow}>
              <NowBlock view={view} />
              {view.current && view.next ? (
                <View style={styles.upNext}>
                  <Text style={styles.upNextLabel}>UP NEXT</Text>
                  <View style={styles.cueCopy}>
                    <Text numberOfLines={1} style={styles.cueTitle}>{view.next.title}</Text>
                    {view.next.assignee ? <Text numberOfLines={1} style={styles.cueOwner}>{view.next.assignee}</Text> : null}
                  </View>
                  <Text style={styles.cueDuration}>{clock(view.next.duration)}</Text>
                </View>
              ) : null}
              <RundownChangeStatus state={changes} active={detail.canControl && liveReady} revision={relay.revision} itemIds={items.map((item) => item.id)} />
              <RundownUnlock userId={userId} orgId={orgId} showId={detail.show.id} pinAccess={detail.pinAccess} />
            </ScrollView>
            {dock}
          </View>
          <View style={styles.operatorRight}>
            <View style={styles.paneRow} accessibilityRole="tablist">
              <PaneTab label="Chat" active={sidePane === "chat"} onPress={() => setSidePane("chat")} />
              <PaneTab label="Notes" count={notesCount || undefined} active={sidePane === "notes"} onPress={() => setSidePane("notes")} />
              <PaneTab label="Crew" count={onlineCrew || undefined} active={sidePane === "crew"} onPress={() => setSidePane("crew")} />
            </View>
            {sidePane === "chat" ? <RunChatPane orgId={orgId} userId={userId} /> : (
              <ScrollView>
                {sidePane === "notes" ? <NotesPane view={view} items={items} scope={scope} canWrite={canUseLiveRelay} ready={liveReady} revision={relay.revision} message={relay.stageMessage} /> : <CrewPane crew={crew} />}
              </ScrollView>
            )}
          </View>
        </View>
        {sheets}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      {headerBlock}
      <FlatList
        style={styles.flex}
        contentContainerStyle={styles.listContent}
        data={pane === "cues" ? items : []}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={(
          <View style={styles.top}>
            <NowBlock view={view} />
            <View style={styles.paneRow} accessibilityRole="tablist">
              <PaneTab label="Cues" count={view.total} active={pane === "cues"} onPress={() => setPane("cues")} />
              <PaneTab label="Notes" count={notesCount || undefined} active={pane === "notes"} onPress={() => setPane("notes")} />
              <PaneTab label="Crew" count={onlineCrew || undefined} active={pane === "crew"} onPress={() => setPane("crew")} />
            </View>
            <RundownChangeStatus state={changes} active={detail.canControl && liveReady} revision={relay.revision} itemIds={items.map((item) => item.id)} />
            <RundownUnlock userId={userId} orgId={orgId} showId={detail.show.id} pinAccess={detail.pinAccess} />
          </View>
        )}
        renderItem={({ item }) => <CueRow item={item} view={view} start={starts.get(item.id)} timeZone={detail.timeZone} />}
        ListEmptyComponent={pane === "cues" ? (
          <Text style={styles.quietPad}>This show has no rundown items yet.</Text>
        ) : pane === "notes" ? (
          <NotesPane view={view} items={items} scope={{ orgId, userId, showId: detail.show.id, serviceDate: detail.show.serviceDate }} canWrite={canUseLiveRelay} ready={liveReady} revision={relay.revision} message={relay.stageMessage} />
        ) : (
          <CrewPane crew={crew} />
        )}
      />

      {dock}
      {sheets}
    </SafeAreaView>
  );
}

function NowBlock({ view }: { view: RunView }) {
  const styles = useStyles();
  const toneStyle = view.tone === "overtime" ? styles.overtime : view.tone === "attention" ? styles.attention : null;
  const eyebrow = view.phase === "standby" ? "STANDBY" : ["NOW", view.section?.toUpperCase()].filter(Boolean).join(" · ");
  return (
    <View style={[styles.now, view.tone === "overtime" && styles.nowOvertime, view.tone === "attention" && styles.nowAttention]}>
      <View style={styles.eyebrowRow}>
        <Text numberOfLines={1} style={styles.nowEyebrow}>{eyebrow}</Text>
        {view.tone === "attention" ? <Text style={[styles.toneTag, styles.attention]}>ATTENTION</Text> : null}
        {view.tone === "overtime" ? <Text style={[styles.toneTag, styles.overtime]}>OVERTIME</Text> : null}
      </View>
      <Text numberOfLines={2} style={styles.nowTitle}>{view.current?.title ?? view.next?.title ?? "Nothing scheduled"}</Text>
      {(view.current ?? view.next)?.assignee ? <Text numberOfLines={1} style={styles.nowOwner}>{(view.current ?? view.next)!.assignee}</Text> : null}
      <Text
        testID="run-timer"
        accessibilityLabel={view.current ? `${clock(view.remainingMs)} remaining` : "Standby"}
        adjustsFontSizeToFit
        numberOfLines={1}
        style={[styles.timer, toneStyle]}
      >
        {view.current ? clock(view.remainingMs) : clock(view.next?.duration ?? 0)}
      </Text>
      <Text style={styles.timerCaption}>
        {view.current ? <>remaining of <Text style={styles.timerCaptionStrong}>{clock(view.durationMs)}</Text></> : view.next ? "Ready to start" : ""}
      </Text>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, view.tone === "overtime" && styles.fillOvertime, view.tone === "attention" && styles.fillAttention, { width: `${Math.round(view.progress * 100)}%` }]} />
      </View>
      <View style={styles.stats}>
        <Stat label="Elapsed" value={view.current ? clock(view.elapsedMs) : "—"} />
        <Stat label="Ends" value={view.current ? endsAt(view.remainingMs) : "—"} />
        <Stat label="Schedule" value={driftLabel(view.driftMs)} tone={view.driftMs !== null && view.driftMs >= 15_000 ? "attention" : undefined} />
      </View>
    </View>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "attention" }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text numberOfLines={1} style={[styles.statValue, tone === "attention" && styles.attention]}>{value}</Text>
    </View>
  );
}

function PaneTab({ label, count, active, onPress }: { label: string; count?: number; active: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.paneTab, active && styles.paneTabActive]}>
      <Text style={[styles.paneLabel, active && styles.paneLabelActive]}>{label}</Text>
      {count !== undefined ? <Text style={styles.paneCount}>{count}</Text> : null}
    </Pressable>
  );
}

function CueRow({ item, view, start, timeZone }: { item: RundownItem; view: RunView; start: number | undefined; timeZone: string }) {
  const styles = useStyles();
  if (item.type === "header") return <Text style={styles.sectionRow}>{item.title.toUpperCase()}</Text>;
  const live = item.id === view.current?.id;
  const next = item.id === view.next?.id;
  const done = item.status === "complete" && !live;
  return (
    <View style={[styles.cue, live && styles.cueLive]} accessibilityLabel={`${item.title}${live ? ", live now" : next ? ", next" : done ? ", done" : ""}`}>
      <View style={[styles.dot, live && styles.dotLive, done && styles.dotDone]} />
      <Text style={[styles.cueTime, live && styles.cueLiveText, done && styles.doneText]}>{start !== undefined ? formatServiceTime(new Date(start).toISOString(), timeZone).replace(/\s?[AP]M$/i, "") : "—"}</Text>
      <View style={styles.cueCopy}>
        <Text numberOfLines={1} style={[styles.cueTitle, live && styles.cueLiveText, done && styles.doneText]}>{item.title}</Text>
        {item.assignee ? <Text numberOfLines={1} style={styles.cueOwner}>{item.assignee}</Text> : null}
      </View>
      {next ? <Text style={styles.nextTag}>Next</Text> : null}
      <Text style={[styles.cueDuration, live && styles.cueLiveText, done && styles.doneText]}>{clock(item.duration)}</Text>
    </View>
  );
}

function NotesPane({ view, items, scope, canWrite, ready, revision, message }: {
  view: RunView;
  items: RundownItem[];
  scope: { orgId: string; userId: string; showId: string; serviceDate: string };
  canWrite: boolean;
  ready: boolean;
  revision: number;
  message: string;
}) {
  const styles = useStyles();
  const focus = view.current ?? view.next;
  const others = items.filter((item) => item.type !== "header" && item.notes.trim() && item.id !== focus?.id);
  return (
    <View style={styles.notes}>
      {canWrite || message ? <StageMessageCard scope={scope} canWrite={canWrite} ready={ready} revision={revision} message={message} /> : null}
      {focus?.notes.trim() ? (
        <View style={styles.note}>
          <Text style={styles.noteLabel}>{view.current ? "NOW" : "NEXT"} · {focus.title}</Text>
          <Text style={styles.noteBody}>{focus.notes}</Text>
        </View>
      ) : null}
      {others.map((item) => (
        <View key={item.id} style={styles.note}>
          <Text style={styles.noteLabel}>{item.title}</Text>
          <Text style={styles.noteBody}>{item.notes}</Text>
        </View>
      ))}
      {!focus?.notes.trim() && others.length === 0 ? <Text style={styles.quietPad}>No cue notes for this show.</Text> : null}
    </View>
  );
}

function CrewPane({ crew }: { crew: MobileShowWorkspace["crew"] }) {
  const styles = useStyles();
  if (crew.length === 0) return <Text style={styles.quietPad}>No crew is scheduled for this show.</Text>;
  const sorted = [...crew].sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || a.name.localeCompare(b.name));
  return (
    <View>
      {sorted.map((member) => (
        <View key={member.id} style={styles.crewRow}>
          {member.photoUrl ? <Image accessibilityIgnoresInvertColors source={{ uri: member.photoUrl }} style={styles.avatar} /> : (
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials(member.name)}</Text></View>
          )}
          <View style={styles.cueCopy}>
            <Text numberOfLines={1} style={styles.cueTitle}>{member.name}</Text>
            <Text numberOfLines={1} style={styles.cueOwner}>{member.role}</Text>
          </View>
          <Text style={[styles.crewStatus, member.isOnline && styles.crewOnline]}>{member.isOnline ? "Checked in" : "Not in"}</Text>
        </View>
      ))}
    </View>
  );
}

function Transport({ view, enabled, onCommand, onStop, onReset, resetEnabled }: {
  view: RunView;
  enabled: boolean;
  onCommand: (action: string, payload?: Record<string, unknown>) => void;
  onStop: () => void;
  onReset: () => void;
  resetEnabled: boolean;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const [armed, setArmed] = useState<-30 | 30 | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const disarm = setTimeout(() => setArmed(null), ARM_MS);
    return () => clearTimeout(disarm);
  }, [armed]);
  const standby = view.phase === "standby";
  const live = enabled && !standby && Boolean(view.current);

  function adjust(seconds: -30 | 30) {
    if (armed !== seconds) {
      setArmed(seconds);
      return;
    }
    setArmed(null);
    onCommand("timer-adjust", { deltaMs: seconds * 1000 });
  }

  return (
    <View style={styles.transport}>
      <View style={styles.transportRow}>
        <TransportButton label="Previous cue" iconOnly disabled={!live} onPress={() => onCommand("timer-prev")} icon={<SkipBack color={colors.text} size={22} />} />
        <TransportButton
          label={view.phase === "paused" ? "Resume" : "Pause"}
          disabled={!enabled || standby}
          onPress={() => onCommand(view.phase === "paused" ? "timer-resume" : "timer-pause")}
          icon={view.phase === "paused" ? <Play color={colors.text} size={20} /> : <Pause color={colors.text} size={20} />}
        />
        {standby ? (
          <TransportButton label="Start show" tone="go" disabled={!enabled || !view.next} onPress={() => view.next && onCommand("timer-start", { itemId: view.next.id })} icon={<Play color={colors.black} size={20} fill={colors.black} />} />
        ) : (
          <TransportButton label="Next cue" tone="go" disabled={!live} onPress={() => onCommand("timer-next")} icon={<SkipForward color={colors.black} size={20} />} />
        )}
      </View>
      <View style={styles.transportRow}>
        <TransportButton size="compact" label={armed === -30 ? "Tap again" : "−30s"} tone={armed === -30 ? "armed" : "quiet"} disabled={!live} onPress={() => adjust(-30)} accessibilityHint="Tap twice to take 30 seconds off" />
        <TransportButton size="compact" label={armed === 30 ? "Tap again" : "+30s"} tone={armed === 30 ? "armed" : "quiet"} disabled={!live} onPress={() => adjust(30)} accessibilityHint="Tap twice to add 30 seconds" />
        <TransportButton size="compact" label="Stop" tone="danger" disabled={!live} onPress={onStop} />
        <TransportButton size="compact" label="Reset" tone="quiet" disabled={!resetEnabled} onPress={onReset} />
      </View>
    </View>
  );
}

function ConnectionPill({ status }: { status: "live" | "paused" | "standby" | "lastknown" | "reconnecting" }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const label = { live: "Live", paused: "Paused", standby: "Standby", lastknown: "Last known", reconnecting: "Connecting" }[status];
  const dot = status === "live" ? colors.green : status === "paused" ? colors.amber : colors.textFaint;
  return (
    <View style={styles.pill} accessibilityLabel={`Show status: ${label}`}>
      <View style={[styles.pillDot, { backgroundColor: dot }]} />
      <Text style={styles.pillText}>{label}</Text>
    </View>
  );
}

function ConfirmSheet({ visible, title, body, confirmLabel, onCancel, onConfirm }: {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const styles = useStyles();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable accessibilityLabel="Cancel" style={styles.scrim} onPress={onCancel} />
      <SafeAreaView edges={["bottom"]} style={styles.sheet}>
        <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
        <Text style={styles.sheetBody}>{body}</Text>
        <View style={styles.sheetActions}>
          <AppButton label="Cancel" variant="secondary" onPress={onCancel} style={styles.flex} />
          <AppButton label={confirmLabel} variant="danger" onPress={onConfirm} style={styles.flex} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function formatShowDate(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00`);
  if (Number.isNaN(date.valueOf())) return serviceDate;
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

function endsAt(remainingMs: number) {
  return new Date(Date.now() + Math.max(0, remainingMs)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M$/i, "");
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SP";
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.stage },
  flex: { flex: 1 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: spacing.large },
  pressed: { opacity: 0.6 },
  failure: { color: colors.red, fontFamily, fontSize: 15, fontWeight: "600", textAlign: "center" },
  quiet: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22, textAlign: "center" },
  quietPad: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22, paddingHorizontal: spacing.medium, paddingVertical: spacing.large },
  emptyTitle: { color: colors.text, fontFamily, fontSize: 20, fontWeight: "700" },

  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing.medium, paddingTop: 8, paddingBottom: 6 },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  showTitle: { color: colors.text, fontFamily, fontSize: 18, fontWeight: "700" },
  showMeta: { color: colors.textMuted, fontFamily, fontSize: 13 },
  headerAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  pill: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 7, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  pillDot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },

  banner: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: spacing.medium, marginBottom: 6, borderRadius: radii.small, borderWidth: 1, borderColor: colors.amberBorder, backgroundColor: colors.amberSoft, paddingHorizontal: 12, paddingVertical: 10 },
  bannerText: { flex: 1, color: colors.text, fontFamily, fontSize: 13, lineHeight: 18 },
  bannerAction: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "700", textDecorationLine: "underline" },

  listContent: { paddingBottom: spacing.medium },
  top: { gap: 14, paddingHorizontal: spacing.medium, paddingBottom: 6 },
  now: { gap: 4, borderRadius: radii.medium, paddingVertical: 6 },
  nowAttention: { backgroundColor: "rgba(245, 165, 36, 0.06)" },
  nowOvertime: { backgroundColor: colors.redSoft },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  nowEyebrow: { flexShrink: 1, color: colors.fireText, fontFamily: mono, fontSize: 13, fontWeight: "600", letterSpacing: 1 },
  toneTag: { fontFamily: mono, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  nowTitle: { color: colors.text, fontFamily, fontSize: 22, lineHeight: 28, fontWeight: "700" },
  nowOwner: { color: colors.textMuted, fontFamily, fontSize: 15 },
  timer: { marginTop: 4, color: colors.text, fontFamily: mono, fontSize: 92, lineHeight: 100, fontWeight: "700", letterSpacing: -3 },
  attention: { color: "#F5A524" },
  overtime: { color: colors.red },
  timerCaption: { color: colors.textMuted, fontFamily, fontSize: 13 },
  timerCaptionStrong: { color: colors.text, fontFamily: mono, fontWeight: "600" },
  progressTrack: { height: 4, marginTop: 14, borderRadius: 2, backgroundColor: colors.panel, overflow: "hidden" },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: colors.text },
  fillAttention: { backgroundColor: "#F5A524" },
  fillOvertime: { backgroundColor: colors.red },
  stats: { flexDirection: "row", marginTop: 16 },
  stat: { flex: 1, gap: 4 },
  statLabel: { color: colors.textMuted, fontFamily, fontSize: 13 },
  statValue: { color: colors.text, fontFamily: mono, fontSize: 17, fontWeight: "600" },

  paneRow: { flexDirection: "row", gap: 4, borderRadius: radii.small, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: 4 },
  paneTab: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 8 },
  paneTabActive: { backgroundColor: colors.surfaceActive },
  paneLabel: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  paneLabelActive: { color: colors.text, fontWeight: "600" },
  paneCount: { color: colors.textFaint, fontFamily: mono, fontSize: 13 },

  sectionRow: { color: colors.textFaint, fontFamily: mono, fontSize: 12, letterSpacing: 1, paddingHorizontal: spacing.medium, paddingTop: 16, paddingBottom: 6 },
  cue: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.medium, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  cueLive: { backgroundColor: "rgba(255, 193, 7, 0.10)", borderLeftWidth: 2, borderLeftColor: colors.fire, paddingLeft: spacing.medium - 2 },
  cueLiveText: { color: colors.fireText },
  doneText: { color: colors.textFaint },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: colors.textFaint },
  dotLive: { borderColor: colors.fire, backgroundColor: colors.fire },
  dotDone: { borderColor: colors.textFaint, backgroundColor: colors.textFaint },
  cueTime: { width: 44, color: colors.textMuted, fontFamily: mono, fontSize: 13 },
  cueCopy: { flex: 1, minWidth: 0, gap: 2 },
  cueTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  cueOwner: { color: colors.textMuted, fontFamily, fontSize: 13 },
  nextTag: { overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: colors.textMuted, color: colors.text, fontFamily, fontSize: 13, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3 },
  cueDuration: { color: colors.text, fontFamily: mono, fontSize: 13 },

  notes: { gap: 12, paddingHorizontal: spacing.medium, paddingTop: 4 },
  note: { gap: 6, borderRadius: radii.small, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: 14 },
  noteLabel: { color: colors.textFaint, fontFamily: mono, fontSize: 12, letterSpacing: 0.6 },
  noteBody: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 22 },

  crewRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.medium, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.panel },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  crewStatus: { color: colors.textFaint, fontFamily, fontSize: 13 },
  crewOnline: { color: colors.green },

  offline: { paddingHorizontal: spacing.medium },
  operator: { flex: 1, flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.borderSoft },
  operatorLeft: { width: 340, borderRightWidth: 1, borderRightColor: colors.borderSoft },
  operatorHead: { gap: 2, padding: spacing.medium, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  operatorHeadTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "700" },
  operatorCenter: { flex: 1, minWidth: 0 },
  operatorNow: { gap: 16, padding: spacing.large },
  operatorRight: { width: 320, gap: 10, borderLeftWidth: 1, borderLeftColor: colors.borderSoft, padding: 12 },
  upNext: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 14, borderRadius: radii.small, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, paddingHorizontal: 16 },
  upNextLabel: { color: colors.textMuted, fontFamily: mono, fontSize: 12, letterSpacing: 1 },
  dock: { borderTopWidth: 1, borderTopColor: colors.borderSoft, backgroundColor: colors.stage, paddingHorizontal: spacing.medium, paddingTop: 12, paddingBottom: 10 },
  transport: { gap: 8 },
  transportRow: { flexDirection: "row", gap: 8 },
  lockNote: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radii.small, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, paddingHorizontal: 14 },
  lockText: { flex: 1, color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },

  scrim: { flex: 1, backgroundColor: colors.overlay },
  sheet: { gap: 12, borderTopLeftRadius: radii.large, borderTopRightRadius: radii.large, backgroundColor: colors.stageRaised, padding: spacing.large },
  sheetTitle: { color: colors.text, fontFamily, fontSize: 20, fontWeight: "700" },
  sheetBody: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22 },
  sheetActions: { flexDirection: "row", gap: 10, marginTop: 8 },
}));
