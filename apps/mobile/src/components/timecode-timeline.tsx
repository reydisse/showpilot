import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  AUTOMATION_ACTIONS, cueTimingStatus, deviceCueSummary, isDeviceCue,
  nextAutomationEvent, orderedAutomationEvents, webhookCueSummary,
  type AutomationDeviceNames, type TimecodeCueOperation,
} from "@showpilot/shared";
import { AppButton } from "./app-button";
import { AppTag } from "./app-tag";
import { OperationsError } from "./operations-ui";
import { useCueChoices } from "../hooks/use-cue-choices";
import { getMobileDevices } from "../lib/mobile-api";
import type { MobileTimecodeEvent, MobileTimecodeState } from "../lib/timecode-contract";
import { timelineRowOpen, timelineTag, timelineTimecode } from "../lib/timecode-row";
import { createThemedStyles, fontFamily, radii, spacing } from "../theme/tokens";

const mono = "monospace";

type Props = {
  orgId: string; userId: string; events: MobileTimecodeEvent[]; state: MobileTimecodeState;
  connected: boolean; canEdit: boolean; onEdit: (id: string) => void;
  onControl: (operation: TimecodeCueOperation, id?: string) => void;
  /** Opens the Add automation event sheet; the one yellow action on this screen. */
  onAdd?: () => void; canAdd?: boolean; wide?: boolean;
};

/**
 * The automation timeline. The next cue is raised with a left rule; failed and disabled
 * cues show their recovery actions; any other cue shows its actions when tapped.
 * Actions only appear while this device has control.
 */
export function TimecodeTimeline({ orgId, userId, events, state, connected, canEdit, onEdit, onControl, onAdd, canAdd, wide }: Props) {
  const styles = useStyles();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const hasDevice = events.some(isDeviceCue);
  const devices = useCueChoices([userId, orgId, "timeline-device-names"], async signal => {
    const result = await getMobileDevices(orgId, signal);
    return result.devices.map(device => ({ id: device.id, label: device.name, enabled: device.enabled }));
  }, hasDevice);
  const names: AutomationDeviceNames = devices.isFetching ? { status: "loading" }
    : devices.error ? { status: "error", message: devices.error.message }
    : { status: "ready", value: devices.data ?? [] };
  const ordered = orderedAutomationEvents(events);
  const next = nextAutomationEvent(events, state.totalFrames);
  const canFire = canEdit && state.triggersEnabled;
  const add = onAdd ? <AppButton label="Add automation event" disabled={!canAdd} onPress={onAdd} style={wide ? styles.addWide : undefined} /> : null;

  return <View style={styles.wrap}>
    <View style={styles.header}>
      <Text style={styles.label}>AUTOMATION TIMELINE</Text>
      <Text style={styles.count}>{events.length} cue{events.length === 1 ? "" : "s"}{connected ? "" : " · last known"}</Text>
      {wide && events.length ? add : null}
    </View>
    {hasDevice && devices.error ? <View style={styles.group}>
      <OperationsError message={`Device names unavailable. ${devices.error.message}`} />
      <AppButton label="Retry device names" variant="secondary" disabled={devices.isFetching} onPress={() => void devices.refetch()} />
    </View> : null}
    {!events.length ? <View style={styles.empty}>
      <Text style={styles.emptyText}>No automation cues in this show.</Text>
      {add}
    </View> : null}
    {ordered.map(event => {
      const isNext = event.id === next?.id;
      const tag = timelineTag(event, cueTimingStatus(event, state.totalFrames), isNext);
      const open = canEdit && timelineRowOpen(event, isNext, selectedId === event.id);
      const device = deviceCueSummary(event, names);
      const webhook = webhookCueSummary(event);
      const action = AUTOMATION_ACTIONS.find(option => option.value === event.action)?.label ?? event.action;
      const failed = event.executionStatus === "failed";
      const busy = event.executionStatus === "dispatching";
      const fireLabel = failed ? "Fire again" : event.fired ? "Fire again" : "Fire now";
      const sendEarly = (event.leadMs ?? 0) + (event.deviceLatencyMs ?? 0);
      return <Pressable key={event.id} testID={`timeline-cue-${event.id}`} accessibilityRole="button"
        accessibilityLabel={`${timelineTimecode(event.triggerTimecode, state.format.dropFrame)} ${action}, ${event.label}. ${tag.label}`}
        disabled={!canEdit} onPress={() => setSelectedId(current => current === event.id ? null : event.id)}
        style={[styles.row, wide && styles.rowWide, isNext && styles.rowNext]}>
        {isNext ? <View style={styles.rule} /> : null}
        <Text style={[styles.time, wide && styles.timeWide, !event.enabled && styles.muted]}>{timelineTimecode(event.triggerTimecode, state.format.dropFrame)}</Text>
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text numberOfLines={2} style={[styles.title, (event.fired || event.executionStatus === "acknowledged") && !isNext && styles.titleDone, !event.enabled && styles.titleDisabled]}>{action}</Text>
            <AppTag label={tag.label} tone={tag.tone} />
          </View>
          <Text numberOfLines={2} style={styles.detail}>{[event.label, device?.target, webhook].filter(Boolean).join(" · ")}</Text>
          {open && device?.details ? <Text style={styles.detail}>{device.details}</Text> : null}
          {open && sendEarly > 0 ? <Text style={styles.detail}>Sends {sendEarly} ms early (cue lead {event.leadMs ?? 0} + device {event.deviceLatencyMs ?? 0})</Text> : null}
          {event.executionError ? <Text style={styles.error}>{event.executionError}</Text> : null}
          {open ? <View style={styles.actions}>
            {event.enabled && !event.skipped && !busy ? <AppButton label={fireLabel} accessibilityLabel={`${failed ? "Retry" : fireLabel} cue ${event.label}`} variant="secondary" disabled={!canFire} style={styles.fire}
              onPress={() => onControl(failed ? "retry" : event.fired ? "refire" : "fire", event.id)} /> : null}
            {!event.enabled ? <Ghost label="Enable" a11y={`Enable cue ${event.label}`} onPress={() => onControl("enable", event.id)} /> : null}
            {event.fired || event.skipped || failed ? <Ghost label="Re-arm" a11y={`Re-arm cue ${event.label}`} disabled={busy} onPress={() => onControl("rearm", event.id)} /> : null}
            <Ghost label="Edit" a11y={`Edit cue ${event.label}`} disabled={busy} onPress={() => onEdit(event.id)} />
            {event.enabled ? <Ghost label="Disable" a11y={`Disable cue ${event.label}`} onPress={() => onControl("disable", event.id)} /> : null}
            <Ghost label="Remove" a11y={`Remove cue ${event.label}`} disabled={busy} onPress={() => onControl("remove", event.id)} />
          </View> : null}
        </View>
      </Pressable>;
    })}
    {events.length ? <View style={styles.footer}>
      {canEdit ? <Ghost label="Re-arm all cues" a11y="Re-arm all cues" disabled={state.running || events.some(event => event.executionStatus === "dispatching")} onPress={() => onControl("reset")} /> : null}
      {wide ? null : add}
    </View> : null}
  </View>;
}

function Ghost({ label, a11y, disabled, onPress }: { label: string; a11y: string; disabled?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return <Pressable accessibilityRole="button" accessibilityLabel={a11y} disabled={disabled} hitSlop={4} onPress={onPress}
    style={({ pressed }) => [styles.ghost, pressed && styles.pressed, disabled && styles.disabled]}>
    <Text style={styles.ghostText}>{label}</Text>
  </Pressable>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  wrap: { gap: 0 },
  group: { gap: 8, paddingVertical: 8 },
  header: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  label: { flex: 1, color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  count: { color: colors.textFaint, fontFamily, fontSize: 13 },
  addWide: { minHeight: 44 },
  empty: { alignItems: "center", gap: 14, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  emptyText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600", textAlign: "center" },
  row: { gap: 6, marginHorizontal: -spacing.medium, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 14 },
  rowWide: { flexDirection: "row", gap: 16 },
  rowNext: { backgroundColor: colors.panel },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  time: { color: colors.text, fontFamily: mono, fontSize: 15, fontVariant: ["tabular-nums"] },
  timeWide: { width: 112, paddingTop: 2 },
  muted: { color: colors.textFaint },
  body: { flex: 1, minWidth: 0, gap: 4 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  title: { flex: 1, color: colors.text, fontFamily, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  titleDone: { color: colors.textMuted },
  titleDisabled: { color: colors.textFaint, textDecorationLine: "line-through" },
  detail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  error: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, marginTop: 6 },
  fire: { minHeight: 44, marginRight: 4 },
  ghost: { minHeight: 44, justifyContent: "center", borderRadius: radii.small, paddingHorizontal: 12 },
  ghostText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "500" },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.4 },
  footer: { gap: 12, paddingTop: 14 },
}));
