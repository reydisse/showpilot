import OctagonPause from "lucide-react-native/icons/octagon-pause";
import Play from "lucide-react-native/icons/play";
import Square from "lucide-react-native/icons/square";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ConfirmSheet } from "./app-sheet";
import { TransportButton } from "./transport-button";
import type { MobileTimecodeState } from "../lib/timecode-contract";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "../theme/tokens";

const mono = "monospace";

type Props = {
  state?: MobileTimecodeState; connected: boolean; canStart: boolean; canStop: boolean;
  starting: boolean; stopping: boolean; stoppingAutomation: boolean;
  onStart: () => void; onStop: () => void; onStopAutomation: () => void;
  showName: string; serviceDate: string; layout?: "phone" | "portrait" | "landscape";
};

const SOURCE_LABELS: Record<MobileTimecodeState["source"], string> = {
  "internal-freerun": "Internal freerun",
  "internal-rundown": "Internal rundown",
  mtc: "MTC",
  "ltc-bridge": "LTC (Bridge)",
  network: "Network",
};

export function signalPill(state: MobileTimecodeState | undefined, connected: boolean): { label: string; tone: "ok" | "muted" | "danger" } {
  const running = state?.running ? "Running" : "Stopped";
  if (!connected) return { label: `Last known · ${running}`, tone: "muted" };
  const status = state?.signal?.status;
  if (status === "timecode-lost") return { label: "Timecode lost", tone: "danger" };
  if (status === "timecode-stalled") return { label: "Timecode stalled", tone: "danger" };
  if (status === "format-mismatch") return { label: "Format mismatch", tone: "danger" };
  return { label: running, tone: state?.running ? "ok" : "muted" };
}

export function automationLabel(state?: MobileTimecodeState) {
  if (!state) return "Automation state unavailable";
  if (!state.triggersEnabled) return "Automation stopped";
  if (state.automaticCuesEnabled === false) return "Automatic cues paused";
  return "Automation enabled";
}

function formatDay(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00`);
  if (Number.isNaN(date.valueOf())) return serviceDate;
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

/**
 * The clock hero: show, big clock, signal / source / format pills, and the transport.
 * Start freerun and Stop share one slot so the live control is never ambiguous.
 * Stop asks first, like Stop on Run; Start does not.
 */
export function TimecodeTransport({ state, connected, canStart, canStop, starting, stopping, stoppingAutomation, onStart, onStop, onStopAutomation, showName, serviceDate, layout = "phone" }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const [confirmStop, setConfirmStop] = useState(false);
  const signal = signalPill(state, connected);
  const dot = signal.tone === "ok" ? colors.green : signal.tone === "danger" ? colors.red : colors.textFaint;
  const wide = layout === "landscape";
  const clockSize = layout === "landscape" ? 64 : layout === "portrait" ? 52 : 40;
  const running = Boolean(state?.running);
  const lastFeed = state?.signal?.lastFeedAt && (state.source === "ltc-bridge" || state.source === "mtc") && signal.tone === "danger"
    ? `${state.source === "mtc" ? "MTC" : "LTC"} last frame ${Math.max(0, Math.round((Date.now() - state.signal.lastFeedAt) / 1000))} s ago`
    : null;

  const transport = (
    <View style={[styles.buttons, wide && styles.buttonsWide]}>
      {running ? (
        <TransportButton label={stopping ? "Stopping…" : "Stop"} tone="secondary" icon={<Square color={colors.text} size={20} />} disabled={!canStop || stopping} onPress={() => setConfirmStop(true)} />
      ) : (
        <TransportButton label={starting ? "Starting…" : "Start freerun"} tone="go" icon={<Play color={colors.black} size={20} />} disabled={!canStart || starting} onPress={onStart} />
      )}
      <TransportButton label={stoppingAutomation ? "Stopping…" : "Stop automation"} tone="danger" icon={<OctagonPause color={colors.red} size={20} />} disabled={!canStop || stoppingAutomation || state?.triggersEnabled === false} onPress={onStopAutomation} />
    </View>
  );

  return (
    <View style={[styles.card, wide && styles.cardWide]} testID="timecode-transport">
      <View style={[styles.main, wide && styles.mainWide]}>
        <Text numberOfLines={2} style={styles.show}>{`${showName} · ${formatDay(serviceDate)}`.toUpperCase()}</Text>
        <Text accessibilityLabel={`Timecode ${state?.display ?? "unavailable"}`} adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.clock, { fontSize: clockSize, lineHeight: clockSize * 1.15 }]}>{state?.display ?? "--:--:--:--"}</Text>
        <View style={styles.pills}>
          <View style={styles.pill} accessibilityLabel={`Signal: ${signal.label}`}>
            <View style={[styles.dot, { backgroundColor: dot }]} />
            <Text style={styles.pillText}>{signal.label}</Text>
          </View>
          {state ? <Text style={styles.pill}>{SOURCE_LABELS[state.source]}</Text> : null}
          {state ? <Text style={styles.pill}>{`${state.format.frameRate} fps · ${state.format.dropFrame.toUpperCase()}`}</Text> : null}
          {wide ? <Text style={styles.pill}>{automationLabel(state)}</Text> : null}
        </View>
        {lastFeed ? <Text style={styles.meta}>{lastFeed}</Text> : null}
        {wide ? null : transport}
      </View>
      {wide ? <View style={styles.side}>{transport}</View> : null}
      <ConfirmSheet
        visible={confirmStop}
        title="Stop freerun?"
        body={`The clock stops at ${state?.display ?? "its current position"}. Cues scheduled for later will not fire until freerun starts again.`}
        cancelLabel="Keep running"
        confirmLabel="Stop freerun"
        tone="danger"
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => {
          setConfirmStop(false);
          onStop();
        }}
      />
    </View>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  card: { gap: 12, marginHorizontal: spacing.medium, marginBottom: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  cardWide: { flexDirection: "row", alignItems: "center", gap: spacing.large, padding: spacing.large },
  main: { minWidth: 0, gap: 10 },
  mainWide: { flex: 1 },
  side: { width: 240 },
  show: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  clock: { color: colors.text, fontFamily: mono, fontWeight: "600", fontVariant: ["tabular-nums"] },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 6, overflow: "hidden", borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, color: colors.textMuted, fontFamily, fontSize: 13, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { color: colors.textMuted, fontFamily, fontSize: 13 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  meta: { color: colors.textMuted, fontFamily, fontSize: 13 },
  buttons: { flexDirection: "row", gap: 10, marginTop: 2 },
  // Two 72 iPad transport buttons; the children are flex: 1, so the column needs a height.
  buttonsWide: { flexDirection: "column", height: 154 },
}));
