import { FailureText } from "@/components/failure-text";
import { QuietActivity } from "@/components/quiet-activity";
import { useTimecodeLyricsControls } from "@/hooks/use-timecode-lyrics-controls";
import { TimecodeCueEditor } from "@/components/timecode-cue-editor";
import { TimecodeCueFields } from "@/components/timecode-cue-fields";
import { useTimecodeCueEdit } from "@/hooks/use-timecode-cue-edit";
import { TimecodeTimeline } from "@/components/timecode-timeline";
import { TimecodeTransport } from "@/components/timecode-transport";
import { TimecodeCueConfirmation } from "@/components/timecode-cue-confirmation";
import { useTimecodeCueControls } from "@/hooks/use-timecode-cue-controls";
import { useTimecodeAutomationGate } from "@/hooks/use-timecode-automation-gate";
import { TimecodeClockConfirmation } from "@/components/timecode-clock-confirmation";
import { useTimecodeClockEdit } from "@/hooks/use-timecode-clock-edit";
import { useState, type ComponentType, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import RadioTower from "lucide-react-native/icons/radio-tower";
import WifiOff from "lucide-react-native/icons/wifi-off";
import Zap from "lucide-react-native/icons/zap";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { AppField } from "@/components/app-field";
import { AppSheet, ConfirmSheet } from "@/components/app-sheet";
import { LoadingView } from "@/components/loading-view";
import { OperationsEmpty, OperationsError } from "@/components/operations-ui";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useTimecodeCueSave } from "@/hooks/use-timecode-cue-save";
import { useTimecodeRelay } from "@/hooks/use-timecode-relay";
import { controlMobileTimecodeLyrics, controlMobileTimecodeCues, createMobileTimecodeCue, editMobileTimecodeCue, editMobileTimecodeClock, editMobileTimecodeAutomation, getMobileTimecode, getMobileTimecodeShows } from "@/lib/mobile-api";
import type { MobileTimecodeShow } from "@/lib/timecode-contract";
import { formatShowDay } from "@/components/show-card";
import { formatServiceTime } from "@/lib/service-time";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

type Icon = ComponentType<{ color: string; size: number }>;
type Layout = "phone" | "portrait" | "landscape";

const FORMATS = [{ frameRate: 24, dropFrame: "ndf" }, { frameRate: 25, dropFrame: "ndf" }, { frameRate: 29.97, dropFrame: "ndf" }, { frameRate: 29.97, dropFrame: "df" }, { frameRate: 30, dropFrame: "ndf" }] as const;

function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  if (Math.min(width, height) < 700) return "phone";
  return width >= 1000 && width > height ? "landscape" : "portrait";
}

export default function TimecodeScreen() {
  const bootstrap = useMobileBootstrap({ retry: false });
  if (bootstrap.organizationPending || bootstrap.organization && bootstrap.isPending)
    return <LoadingView label="Loading shows…" />;
  if (!bootstrap.organization || !bootstrap.data) return (
    <Page backTo="/operations" eyebrow="SMPTE RELAY" title="Timecode">
      <OperationsError message={bootstrap.error?.message ?? "Choose an organization before opening timecode."} />
      <AppButton label="Retry loading shows" variant="secondary" onPress={() => void bootstrap.refetch()} />
    </Page>
  );
  return <TimecodeShows key={`${bootstrap.organization.id}:${bootstrap.data.identity.userId}`} orgId={bootstrap.organization.id} actorId={bootstrap.data.identity.userId} />;
}

function TimecodeShows({ orgId, actorId }: { orgId: string; actorId: string }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const [show, setShow] = useState<MobileTimecodeShow | null>(null);
  const query = useQuery({
    queryKey: ["mobile-timecode-shows", orgId, actorId],
    queryFn: () => getMobileTimecodeShows(orgId),
    retry: false,
  });
  const today = new Date().toISOString().slice(0, 10);
  // Upcoming shows first (soonest at the top), then past shows, most recent first.
  const shows = [...(query.data?.shows ?? [])].sort((left, right) => {
    const leftPast = left.serviceDate < today, rightPast = right.serviceDate < today;
    if (leftPast !== rightPast) return leftPast ? 1 : -1;
    return leftPast ? right.serviceDate.localeCompare(left.serviceDate) : left.serviceDate.localeCompare(right.serviceDate);
  });
  if (show) return <TimecodeShow key={`${show.id}:${show.serviceDate}`} orgId={orgId} actorId={actorId} show={show} onChangeShow={() => setShow(null)} />;
  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="SMPTE RELAY" title="Timecode" subtitle="Choose a show. Timecode and automation stay with the show you select." onRefresh={() => void query.refetch()}>
      {query.error ? <><OperationsError message={query.error.message} /><AppButton label="Retry loading shows" variant="secondary" disabled={query.isFetching} onPress={() => void query.refetch()} /></> : null}
      {query.isPending ? <QuietActivity /> : null}
      <View style={styles.showList}>
        {shows.map(item => (
          <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.name}, ${item.serviceDate}`} onPress={() => setShow(item)} style={({ pressed }) => [styles.showRow, pressed && styles.pressed]}>
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.showName}>{item.name || "Untitled show"}</Text>
              <Text style={styles.meta}>{formatShowDay(item.serviceDate)}{item.scheduledStartTime ? ` · ${formatServiceTime(item.scheduledStartTime, Intl.DateTimeFormat().resolvedOptions().timeZone)}` : ""}</Text>
            </View>
            <ChevronRight color={colors.textFaint} size={18} />
          </Pressable>
        ))}
      </View>
      {query.data?.shows.length === 0 ? <OperationsEmpty>Create a show before opening timecode.</OperationsEmpty> : null}
    </Page>
  );
}

function TimecodeShow({ orgId, actorId, show, onChangeShow }: { orgId: string; actorId: string; show: MobileTimecodeShow; onChangeShow: () => void }) {
  const [cueValid, setCueValid] = useState(false);
  const [adding, setAdding] = useState(false);
  const [clockOpen, setClockOpen] = useState(false);
  const styles = useStyles();
  const { colors } = useAppTheme();
  const layout = useLayout();
  const target = { showId: show.id, serviceDate: show.serviceDate };
  const query = useQuery({
    queryKey: ["mobile-timecode", orgId, actorId, show.id, show.serviceDate],
    queryFn: () => getMobileTimecode(orgId, target),
    retry: false,
  });
  const relay = useTimecodeRelay(orgId, query.data, target);
  const data = relay.state ? { state: relay.state, events: relay.events } : query.data;
  const connected = relay.status === "connected";

  const canControl = connected && relay.control === "yours" && !relay.pending;
  const clockEdit = useTimecodeClockEdit({ orgId, userId: actorId, ...target }, {
    active: true, canSend: canControl, state: data?.state, send: editMobileTimecodeClock,
    refresh: async signal => { if (!await relay.refresh() || signal.aborted) throw new Error("The current clock could not refresh. Retry its refresh."); },
  });
  const cueEdit = useTimecodeCueEdit({ orgId, userId: actorId, ...target }, {
    active: true, canSend: canControl && !clockEdit.locked, format: data?.state.format, events: data?.events ?? [], send: editMobileTimecodeCue,
    refresh: async signal => { if (!await relay.refresh() || signal.aborted) throw new Error("The edited timeline could not refresh. Retry the refresh."); },
  });
  const cueSave = useTimecodeCueSave({ orgId, userId: actorId, ...target }, {
    active: true, canSend: canControl && !clockEdit.locked && !cueEdit.locked, format: data?.state.format, send: createMobileTimecodeCue,
    refresh: async signal => {
      if (!await relay.refresh() || signal.aborted) throw new Error("This change needs attention.");
    },
  });
  const draft = cueSave.draft;
  const save = cueSave.attempt;
  const formatChanged = Boolean(draft.format && data && (draft.format.frameRate !== data.state.format.frameRate || draft.format.dropFrame !== data.state.format.dropFrame));
  const gate = useTimecodeAutomationGate({ orgId, userId: actorId, ...target }, {
    active: true, canSend: connected && relay.control === "yours",
    canResume: canControl && !cueSave.locked && !clockEdit.locked && !cueEdit.locked, state: data?.state, send: editMobileTimecodeAutomation,
    refresh: async signal => { if (!await relay.refresh() || signal.aborted) throw new Error("The current automation state could not refresh. Retry its refresh."); },
  });
  const cueControls = useTimecodeCueControls({ orgId, userId: actorId, ...target }, {
    active: true, canSend: canControl && !cueSave.locked && !clockEdit.locked && !gate.locked && !cueEdit.locked,
    state: data?.state, events: data?.events ?? [], send: controlMobileTimecodeCues,
    refresh: async signal => { if (!await relay.refresh() || signal.aborted) throw new Error("The current cues could not refresh. Retry their refresh."); },
  });
  // Lyrics are not previewed here (decided), but their in-flight work still locks the other controls.
  const lyricsControls = useTimecodeLyricsControls({ orgId, userId: actorId, ...target }, {
    active: true, canSend: canControl && !cueSave.locked && !clockEdit.locked && !gate.locked && !cueEdit.locked && !cueControls.locked,
    state: data?.state, send: controlMobileTimecodeLyrics,
    refresh: async signal => { if (!await relay.refresh() || signal.aborted) throw new Error("The current lyrics could not refresh. Retry the refresh."); },
  });
  const cueAttempt = cueControls.attempt;
  const canSaveEdit = canControl && !cueSave.locked && !clockEdit.locked && !gate.locked && !cueControls.locked && !lyricsControls.locked;
  const canEdit = canSaveEdit && !cueEdit.locked;
  const canAdd = canControl && !cueSave.locked && !cueEdit.locked && !gate.locked && !cueControls.locked && !clockEdit.locked && !lyricsControls.locked;
  const state = data?.state;
  const stopped = state ? !state.triggersEnabled : false;
  const paused = state ? state.triggersEnabled && state.automaticCuesEnabled === false : false;

  const controlDetail = !connected ? "Last known state. Live controls are unavailable until the show reconnects."
    : relay.control === "yours" ? "This device controls the selected show."
    : relay.control === "other" ? "Another operator controls this show. Ask them to release control."
    : "Viewing this show. Claim control to edit timecode and automation.";
  const controlButton = !connected
    ? <AppButton label="Retry live connection" variant="secondary" onPress={relay.retryConnection} style={styles.cardButton} />
    : relay.control === "yours"
      ? <AppButton label="Release control" variant="secondary" disabled={relay.isMaster || Boolean(relay.pending)} onPress={relay.releaseControl} style={styles.cardButton} />
      : <AppButton label="Claim control" variant="secondary" disabled={relay.control === "other" || Boolean(relay.pending)} onPress={relay.claimControl} style={styles.cardButton} />;
  const safetyDetail = !connected ? "Last known automation state. Reconnect to control this show."
    : stopped ? "Automation stopped. Manual and automatic cues are blocked."
    : paused ? "Automatic cues paused. Manual cue firing remains available."
    : "Automation enabled. Upcoming cues can fire.";
  const stacked = layout === "landscape";

  const control = <InfoCard icon={RadioTower} title="Control" detail={controlDetail} stacked={stacked || !connected}>{controlButton}</InfoCard>;
  const safety = <InfoCard icon={Zap} warn={stopped || paused} title="Automation safety" detail={safetyDetail} stacked>
    {layout === "landscape" ? <Text style={styles.cardNote}>Stops new cue dispatches. The clock and existing output continue; commands already sent cannot be recalled.</Text> : null}
    {stopped ? <AppButton label="Review resume automation" variant="secondary" disabled={!canEdit || !state?.automationRevision} onPress={() => gate.prepare("resume")} />
      : paused ? <AppButton label="Review automatic cues" variant="secondary" disabled={!canEdit || !state?.automationRevision} onPress={() => gate.prepare("resume-automatic")} /> : null}
  </InfoCard>;

  const notices = <>
    {!connected ? <View style={styles.warnBox} accessibilityRole="alert">
      <WifiOff color={colors.warn} size={18} />
      <View style={styles.flex}>
        <Text style={styles.warnTitle}>Showing the last known state</Text>
        <Text style={styles.warnText}>Live controls are unavailable until the show reconnects.</Text>
      </View>
    </View> : null}
    {query.error && !relay.state ? <OperationsError message={query.error.message} /> : null}
    {relay.lastError ? <OperationsError message={relay.lastError} /> : null}
    {relay.commandError ? <AppButton label="Dismiss command notice" variant="secondary" onPress={relay.dismissCommandError} /> : null}
    {state?.automationHold ? <OperationsError message={`Automation paused for review after the clock jumped from ${state.automationHold.from} to ${state.automationHold.to}.`} /> : null}
    {state?.incomingFormat ? <OperationsError message={`Input format needs review: ${state.incomingFormat.format.frameRate} fps ${state.incomingFormat.format.dropFrame.toUpperCase()}.`} /> : null}
    {cueEdit.error && !cueEdit.draft ? <OperationsError message={cueEdit.error} /> : null}
    {gate.error ? <OperationsError message={gate.error} /> : null}
    {clockEdit.error ? <OperationsError message={clockEdit.error} /> : null}
    {cueControls.error ? <OperationsError message={cueControls.error} /> : null}
    {cueSave.error && !adding ? <OperationsError message={cueSave.error} /> : null}
    {Object.entries(gate.work).map(([id, attempt]) => <Notice key={id} title={attempt.label}>
      {attempt.kind === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.noticeText}>{attempt.kind === "failed" ? attempt.message
        : attempt.result.outcome === "applied" ? "" : attempt.result.message ?? "The automation change was not applied."}</FailureText>}
      {attempt.kind === "failed" ? <AppButton label={`Retry original ${attempt.label.toLowerCase()}`} variant="secondary" disabled={!connected || relay.control !== "yours"} onPress={() => gate.retry(id)} /> : null}
      {attempt.kind === "confirmed" && attempt.refresh === "pending" ? <QuietActivity /> : null}
      {attempt.kind === "confirmed" && (attempt.refresh === "failed" || attempt.refresh === "idle") ? <><OperationsError message={attempt.message ?? "Refresh the current automation state."} /><AppButton label="Retry automation refresh" variant="secondary" disabled={!connected} onPress={() => gate.refresh(id)} /></> : null}
      {attempt.kind === "confirmed" && attempt.refresh === "done" ? <AppButton label="Continue with current automation" variant="secondary" onPress={() => gate.finish(id)} /> : null}
    </Notice>)}
    {clockEdit.attempt ? <Notice title={clockEdit.attempt.label}>
      {clockEdit.attempt.kind === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.noticeText}>{clockEdit.attempt.kind === "failed" ? clockEdit.attempt.message
        : clockEdit.attempt.result.outcome === "applied" ? "" : clockEdit.attempt.result.message ?? "The clock change was not applied."}</FailureText>}
      {clockEdit.attempt.kind === "failed" ? <AppButton label="Retry original clock change" variant="secondary" disabled={!canControl} onPress={clockEdit.retry} /> : null}
      {clockEdit.attempt.kind === "confirmed" && clockEdit.attempt.refresh === "pending" ? <QuietActivity /> : null}
      {clockEdit.attempt.kind === "confirmed" && (clockEdit.attempt.refresh === "failed" || clockEdit.attempt.refresh === "idle") ? <><OperationsError message={clockEdit.attempt.message ?? "Refresh the current clock before continuing."} /><AppButton label="Retry clock refresh" variant="secondary" disabled={!connected} onPress={clockEdit.refresh} /></> : null}
      {clockEdit.attempt.kind === "confirmed" && clockEdit.attempt.refresh === "done" ? <AppButton label="Continue with current clock" variant="secondary" onPress={clockEdit.finish} /> : null}
    </Notice> : null}
    {cueAttempt ? <Notice title={cueAttempt.label}>
      {cueAttempt.kind === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.noticeText}>{cueAttempt.kind === "failed" ? cueAttempt.message
        : cueAttempt.result.outcome !== "applied" ? cueAttempt.result.message ?? "The cue action was not applied." : ""}</FailureText>}
      {cueAttempt.kind === "failed" ? <AppButton label="Retry original cue action" variant="secondary" disabled={!canControl} onPress={cueControls.retry} /> : null}
      {cueAttempt.kind === "confirmed" && cueAttempt.refresh === "pending" ? <QuietActivity /> : null}
      {cueAttempt.kind === "confirmed" && (cueAttempt.refresh === "failed" || cueAttempt.refresh === "idle") ? <><OperationsError message={cueAttempt.message ?? "Refresh the current cues before continuing."} /><AppButton label="Retry cue action refresh" variant="secondary" disabled={!connected} onPress={cueControls.refresh} /></> : null}
      {cueAttempt.kind === "confirmed" && cueAttempt.refresh === "done" ? <AppButton label="Continue with current cues" variant="secondary" onPress={cueControls.finish} /> : null}
    </Notice> : null}
    {save && !adding ? <Notice title="Add automation event">
      {save.kind === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.noticeText}>{save.kind === "failed" ? save.message : save.result.outcome === "applied" ? "Cue saved. Refreshing or retrying this save will preserve later edits." : save.result.message ?? "Review the cue save result."}</FailureText>}
      {save.kind === "failed" ? <AppButton label="Retry original cue save" variant="secondary" disabled={!canControl} onPress={cueSave.retry} /> : null}
      {save.kind === "confirmed" && save.refresh === "pending" ? <QuietActivity /> : null}
      {save.kind === "confirmed" && (save.refresh === "failed" || save.refresh === "idle") ? <><OperationsError message={save.message ?? "The cue result is known. Refresh the current timeline before continuing."} /><AppButton label="Retry timeline refresh" variant="secondary" disabled={!connected} onPress={cueSave.refresh} /></> : null}
      {save.kind === "confirmed" && save.refresh === "done" ? <View style={styles.buttonRow}>
        <AppButton label="Done" variant="secondary" style={styles.flex} onPress={() => cueSave.finish(false)} />
        {save.result.outcome !== "applied" ? <AppButton label="Review retained draft" variant="secondary" style={styles.flex} onPress={() => { cueSave.finish(true); setAdding(true); }} /> : null}
      </View> : null}
    </Notice> : null}
  </>;

  const timeline = data ? <TimecodeTimeline orgId={orgId} userId={actorId} events={data.events} state={data.state} wide={layout === "landscape"}
    connected={connected} canEdit={canEdit} onEdit={cueEdit.begin} onControl={cueControls.prepare}
    onAdd={() => setAdding(true)} canAdd={canAdd && !save} /> : query.isPending ? <QuietActivity /> : null;

  const clockAndFormat = <View style={styles.disclosure}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: clockOpen }} onPress={() => setClockOpen(open => !open)} style={styles.disclosureHead}>
      <View style={styles.flex}>
        <Text style={styles.cardTitle}>Clock and format</Text>
        <Text style={styles.cardDetail}>Set the relay time or frame rate. The clock must be stopped.</Text>
      </View>
      {clockOpen ? <ChevronDown color={colors.textMuted} size={18} /> : <ChevronRight color={colors.textMuted} size={18} />}
    </Pressable>
    {clockOpen ? <View style={styles.disclosureBody}>
      <AppField label="Set timecode" value={clockEdit.draft.timecode} editable={!clockEdit.locked} onChangeText={clockEdit.update} autoCapitalize="characters" placeholder="00:00:00:00" />
      <AppButton label="Set relay time" variant="secondary" disabled={!canEdit || state?.running} onPress={() => clockEdit.prepare("seek")} />
      <Text style={styles.cardDetail}>Frame rate</Text>
      <View style={styles.formats}>
        {FORMATS.map((format) => {
          const selected = state?.format.frameRate === format.frameRate && state.format.dropFrame === format.dropFrame;
          return <Pressable key={`${format.frameRate}:${format.dropFrame}`} accessibilityRole="button" accessibilityState={{ selected, disabled: !canEdit || state?.running }}
            disabled={!canEdit || state?.running || selected} onPress={() => clockEdit.prepare("reformat", format)}
            style={[styles.format, selected && styles.formatSelected, (!canEdit || state?.running) && !selected && styles.disabled]}>
            <Text style={[styles.formatText, selected && styles.formatTextSelected]}>{`${format.frameRate} ${format.dropFrame.toUpperCase()}`}</Text>
          </Pressable>;
        })}
      </View>
    </View> : null}
  </View>;

  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="SMPTE RELAY" title="Timecode" onRefresh={relay.refresh}
      maxWidth={layout === "phone" ? undefined : 2000}
      action={<AppButton label="Change show" variant="secondary" disabled={relay.isMaster || Boolean(relay.pending)} onPress={onChangeShow} style={styles.headerButton} />}
      fixedHeader={<TimecodeTransport
        state={state} connected={connected} showName={show.name} serviceDate={show.serviceDate} layout={layout}
        canStart={Boolean(canEdit && !relay.isMaster && data && !data.state.running)} canStop={connected && relay.control === "yours"}
        starting={relay.starting} stopping={relay.stopping} stoppingAutomation={gate.stopping}
        onStart={relay.startFreerun} onStop={relay.stopFreerun} onStopAutomation={gate.stop} />}>
      {notices}
      {layout === "landscape" ? (
        <View style={styles.columns}>
          <View style={styles.flex}>{timeline}{clockAndFormat}</View>
          <View style={styles.side}>{control}{safety}</View>
        </View>
      ) : (
        <>
          {layout === "portrait" ? <View style={styles.pair}><View style={styles.flex}>{control}</View><View style={styles.flex}>{safety}</View></View> : <>{control}{safety}</>}
          {timeline}
          {clockAndFormat}
        </>
      )}
      {cueControls.review ? <TimecodeCueConfirmation review={cueControls.review} showName={show.name}
        changed={cueControls.changed} active={cueControls.canReview} error={cueControls.error} onCancel={cueControls.cancel}
        onReview={cueControls.reviewCurrent} onConfirm={cueControls.confirm} /> : null}
      {clockEdit.draft.review ? <TimecodeClockConfirmation review={clockEdit.draft.review} showName={show.name}
        changed={clockEdit.reviewChanged} active={clockEdit.canReview && !cueSave.locked} onCancel={clockEdit.cancel}
        onReview={clockEdit.reviewCurrent} onConfirm={clockEdit.confirm} /> : null}
      <ConfirmSheet visible={Boolean(gate.review)}
        title={gate.review?.command.operation === "resume" ? "Resume automation?" : "Resume automatic cues?"}
        body={gate.review ? `${show.name}. ${gate.review.reason} Cues resume from the current clock position. Crossed cues are not replayed and fired cues remain fired.` : undefined}
        cancelLabel="Keep automation paused" confirmLabel="Confirm resume" tone="go"
        disabled={!gate.canReview || gate.changed} onCancel={gate.cancel} onConfirm={gate.confirm}>
        {gate.review?.command.operation === "resume" && state?.automaticCuesEnabled === false ? <Text style={styles.noticeText}>Automatic cues remain paused until you resume them separately.</Text> : null}
        {gate.changed ? <><OperationsError message="Automation changed after review. Review its current state before confirming." /><AppButton label="Review current automation" variant="secondary" disabled={!gate.canReview} onPress={gate.reviewCurrent} /></> : null}
        {!gate.canReview ? <OperationsError message="Connect, claim control and resolve pending changes before confirming." /> : null}
      </ConfirmSheet>
      <TimecodeCueEditor scope={{ orgId, userId: actorId, showId: show.id }} editor={cueEdit} canSave={canSaveEdit} connected={connected} />
      <AppSheet visible={adding} title="Add automation event"
        body={draft.format ? `Cue time reviewed at ${draft.format.frameRate} fps ${draft.format.dropFrame.toUpperCase()}.` : "Events fire when the relay crosses the selected frame."}
        onClose={() => setAdding(false)}
        footer={<>
          <AppButton label="Cancel" variant="secondary" onPress={() => setAdding(false)} />
          <AppButton label="Add automation event" disabled={!canAdd || formatChanged || !cueValid} onPress={() => { cueSave.save(); setAdding(false); }} />
        </>}>
        {cueSave.error ? <OperationsError message={cueSave.error} /> : null}
        {formatChanged ? <><OperationsError message="The show's frame rate changed. Review the cue time before using the current format." /><AppButton label="Use current frame rate" variant="secondary" disabled={cueSave.locked} onPress={cueSave.reviewFormat} /></> : null}
        {!canControl ? <Text style={styles.noticeText}>Claim control of this show to add automation events.</Text> : null}
        <TimecodeCueFields scope={{ orgId, userId: actorId, showId: show.id }} draft={draft} update={cueSave.update} disabled={cueSave.locked || cueEdit.locked} onValid={setCueValid} />
        <Text style={styles.cardDetail}>Cue drafts stay with this show when you leave the screen.</Text>
      </AppSheet>
    </Page>
  );
}

function InfoCard({ icon: Icon, title, detail, warn, stacked, children }: { icon: Icon; title: string; detail: string; warn?: boolean; stacked?: boolean; children?: ReactNode }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  return <View style={styles.card}>
    <View style={styles.cardRow}>
      <View style={[styles.tile, warn && styles.tileWarn]}><Icon color={warn ? colors.warn : colors.textMuted} size={18} /></View>
      <View style={styles.flex}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardDetail}>{detail}</Text>
      </View>
      {!stacked && children ? <View style={styles.cardSideAction}>{children}</View> : null}
    </View>
    {stacked && children ? <View style={styles.cardActions}>{children}</View> : null}
  </View>;
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.notice}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{title}</Text>
    {children}
  </View>;
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  headerButton: { minHeight: 44 },
  showList: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft },
  showRow: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  showName: { color: colors.text, fontFamily, fontSize: 16, fontWeight: "600" },
  meta: { color: colors.textMuted, fontFamily, fontSize: 13, marginTop: 2 },
  card: { gap: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  cardRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  cardSideAction: { flexShrink: 0 },
  cardActions: { gap: 10 },
  cardButton: { minHeight: 44 },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  tileWarn: { backgroundColor: colors.warnSoft },
  cardTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  cardDetail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  cardNote: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  warnBox: { flexDirection: "row", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.warn, backgroundColor: colors.warnSoft, padding: 12 },
  warnTitle: { color: colors.warn, fontFamily, fontSize: 15, fontWeight: "600" },
  warnText: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  notice: { gap: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  noticeText: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
  buttonRow: { flexDirection: "row", gap: 8 },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: spacing.medium },
  side: { width: 340, gap: spacing.medium },
  pair: { flexDirection: "row", gap: spacing.medium },
  disclosure: { marginTop: spacing.medium, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised },
  disclosureHead: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, padding: spacing.medium },
  disclosureBody: { gap: 12, paddingHorizontal: spacing.medium, paddingBottom: spacing.medium },
  formats: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  format: { minHeight: 44, justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  formatSelected: { borderColor: colors.text, backgroundColor: colors.panel },
  formatText: { color: colors.textMuted, fontFamily: "monospace", fontSize: 13 },
  formatTextSelected: { color: colors.text },
}));
