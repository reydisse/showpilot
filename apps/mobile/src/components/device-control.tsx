import { FailureText } from "@/components/failure-text";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Zap from "lucide-react-native/icons/zap";
import * as Haptics from "@/lib/haptics";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { ConfirmSheet } from "@/components/app-sheet";
import { DeviceCockpit } from "@/components/device-cockpit";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { controlMobileDevice, getMobileDeviceControlState, getMobileDevices, type MobileDevice, type MobileDeviceAction } from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

const mono = "monospace";
type ActionValues = Record<string, number | boolean | string>;
type ActionDraftValues = Record<string, string | boolean>;

export type DeviceStatus = "CONNECTED" | "NOT CONNECTED" | "OFFLINE";

/** Bridge offline (or the device disabled) reads OFFLINE; otherwise connected or not. */
export function deviceStatus(device: Pick<MobileDevice, "enabled" | "connected">, bridgeOnline: boolean): DeviceStatus {
  if (!bridgeOnline || !device.enabled) return "OFFLINE";
  return device.connected ? "CONNECTED" : "NOT CONNECTED";
}

export function StatusDot({ status }: { status: DeviceStatus }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  return (
    <View style={styles.statusRow} accessibilityLabel={status.toLowerCase()}>
      <View style={[styles.dot, { backgroundColor: status === "CONNECTED" ? colors.green : colors.textFaint }]} />
      <Text style={[styles.statusText, status === "CONNECTED" && styles.statusTextOn]}>{status}</Text>
    </View>
  );
}

function initialValues(action: MobileDeviceAction): ActionDraftValues {
  return Object.fromEntries(action.params.map((param) => {
    const value = param.default ?? (param.type === "boolean" ? false : param.type === "number" ? param.min ?? 0 : param.options?.[0]?.value ?? "");
    return [param.id, param.type === "boolean" ? Boolean(value) : String(value)];
  }));
}

function parseValues(action: MobileDeviceAction, drafts: ActionDraftValues): { values: ActionValues } | { error: string } {
  const values: ActionValues = {};
  for (const param of action.params) {
    const draft = drafts[param.id];
    if (param.type === "boolean") {
      values[param.id] = Boolean(draft);
      continue;
    }
    if (param.type === "string" || param.type === "select") {
      const text = typeof draft === "string" ? draft.trim() : "";
      if (!text) return { error: `${param.label} is required.` };
      if (param.type === "select" && !param.options?.some((option) => option.value === text)) return { error: `Choose a valid ${param.label.toLowerCase()}.` };
      values[param.id] = text;
      continue;
    }
    const number = typeof draft === "string" && draft.trim() ? Number(draft) : Number.NaN;
    if (!Number.isFinite(number)) return { error: `${param.label} must be a number.` };
    if (param.min !== undefined && number < param.min) return { error: `${param.label} cannot be below ${param.min}.` };
    if (param.max !== undefined && number > param.max) return { error: `${param.label} cannot be above ${param.max}.` };
    values[param.id] = number;
  }
  return { values };
}

/** One adapter action: its fields, then Send now, which reads the values back in a sheet first. */
function ActionCard({ action, connected, busy, onExecute }: {
  action: MobileDeviceAction;
  connected: boolean;
  busy: boolean;
  onExecute: (action: MobileDeviceAction, params: ActionValues) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const [drafts, setDrafts] = useState<ActionDraftValues>(() => initialValues(action));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [review, setReview] = useState<ActionValues | null>(null);
  const update = (id: string, value: string | boolean) => {
    setValidationError(null);
    setDrafts((current) => ({ ...current, [id]: value }));
  };
  const execute = () => {
    const parsed = parseValues(action, drafts);
    if ("error" in parsed) {
      setValidationError(parsed.error);
      return;
    }
    setReview(parsed.values);
  };

  return (
    <View style={styles.actionCard}>
      <View style={styles.actionHeader}>
        <View style={styles.tile}><Zap color={colors.textMuted} size={18} /></View>
        <View style={styles.flex}><Text style={styles.actionName}>{action.label}</Text><Text style={styles.help}>{action.category}</Text></View>
      </View>
      {action.params.map((param) => (
        <View key={param.id} style={styles.param}>
          <View style={styles.paramLabelRow}><Text style={styles.fieldLabel}>{param.label}</Text>{param.type === "number" && param.min !== undefined && param.max !== undefined ? <Text style={styles.range}>{param.min}–{param.max}</Text> : null}</View>
          {param.type === "boolean" ? (
            <Switch accessibilityLabel={param.label} disabled={!connected || busy} onValueChange={(value) => update(param.id, value)} thumbColor={colors.stage} trackColor={{ false: colors.border, true: colors.text }} ios_backgroundColor={colors.border} value={Boolean(drafts[param.id])} />
          ) : param.type === "select" ? (
            <View accessibilityLabel={param.label} style={styles.choiceList}>{param.options?.map((option) => {
              const selected = drafts[param.id] === option.value;
              return <Pressable accessibilityRole="button" accessibilityState={{ selected }} disabled={!connected || busy} key={option.value} onPress={() => update(param.id, option.value)} style={[styles.choice, selected && styles.choiceSelected]}><Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{option.label}</Text></Pressable>;
            })}</View>
          ) : (
            <TextInput accessibilityLabel={param.label} editable={connected && !busy} keyboardType={param.type === "number" ? "decimal-pad" : "default"} onChangeText={(value) => update(param.id, value)} selectTextOnFocus style={[styles.input, validationError && styles.inputError]} value={String(drafts[param.id])} />
          )}
        </View>
      ))}
      {validationError ? <FailureText accessibilityRole="alert" style={styles.validationError}>{validationError}</FailureText> : null}
      <AppButton disabled={!connected || busy} label={busy ? "Sending…" : connected ? "Send now" : "Connect device first"} accessibilityLabel={`Send ${action.label}`} onPress={execute} />
      <ConfirmSheet
        visible={Boolean(review)}
        title={`Send ${action.label}?`}
        body="This changes live venue equipment immediately. Confirm the values before sending."
        confirmLabel="Send now"
        tone="primary"
        onCancel={() => setReview(null)}
        onConfirm={() => {
          const values = review;
          setReview(null);
          if (values) onExecute(action, values);
        }}
      >
        {review ? action.params.map((param) => (
          <View key={param.id} style={styles.readBack}>
            <Text style={styles.readBackLabel}>{param.label}</Text>
            <Text style={styles.readBackValue}>{typeof review[param.id] === "boolean" ? (review[param.id] ? "On" : "Off") : String(review[param.id])}</Text>
          </View>
        )) : null}
      </ConfirmSheet>
    </View>
  );
}

/** Devices, control state and the connect / command mutations for one device. */
export function useDeviceControl(orgId: string | undefined, deviceId: string) {
  const queryClient = useQueryClient();
  const pollingInterval = useScreenPollingInterval(5_000);
  const query = useQuery({
    queryKey: ["mobile-devices", orgId],
    queryFn: () => getMobileDevices(orgId!),
    enabled: Boolean(orgId),
    refetchInterval: pollingInterval,
  });
  const device = useMemo(() => query.data?.devices.find((candidate) => candidate.id === deviceId), [deviceId, query.data]);
  const controlState = useQuery({
    queryKey: ["mobile-device-control", orgId, deviceId],
    queryFn: () => getMobileDeviceControlState({ orgId: orgId!, deviceId }),
    enabled: Boolean(orgId && deviceId && device?.enabled),
    refetchInterval: pollingInterval,
  });
  const connected = controlState.data?.connected ?? device?.connected ?? false;
  const connection = useMutation({
    mutationFn: (operation: "connect" | "disconnect") => controlMobileDevice({ orgId: orgId!, deviceId, operation }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile-devices", orgId] }),
        queryClient.invalidateQueries({ queryKey: ["mobile-device-control", orgId, deviceId] }),
      ]);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Device connection failed", error.message),
  });
  const command = useMutation({
    mutationFn: ({ action, params }: { action: MobileDeviceAction; params: ActionValues }) => controlMobileDevice({ orgId: orgId!, deviceId, operation: "action", actionId: action.id, params }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-device-control", orgId, deviceId] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Command failed", error.message),
  });
  return { query, device, controlState, connected, connection, command };
}

export type DeviceControl = ReturnType<typeof useDeviceControl>;

/** The cockpit under a device's title: status, live feedback, controls, then connect / disconnect. */
export function DeviceControlBody({ control }: { control: DeviceControl }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { query, device, controlState, connected, connection, command } = control;
  if (query.isPending) return <ActivityIndicator color={colors.textMuted} />;
  if (query.error) return <FailureText accessibilityRole="alert" onPress={() => query.refetch()} style={styles.error}>{query.error.message}</FailureText>;
  if (!device || !device.enabled) return <Text style={styles.empty}>This device is disabled or missing.</Text>;

  const actions = controlState.data?.controls ?? device.controls;
  const bridgeOnline = controlState.data?.bridgeOnline ?? query.data?.bridge.online ?? false;
  const feedbacks = controlState.data?.feedbacks ?? [];
  const scalarFeedbacks = feedbacks.filter((feedback) => !(typeof feedback.value === "string" && feedback.value.trimStart().startsWith("[")));
  const status = deviceStatus({ enabled: device.enabled, connected }, bridgeOnline);
  const execute = (selectedAction: MobileDeviceAction, params: ActionValues) => command.mutate({ action: selectedAction, params });

  return (
    <View style={styles.body}>
      <View style={styles.topLine}>
        <StatusDot status={status} />
        <Text style={styles.adapter}>{device.adapterType}</Text>
      </View>
      {!bridgeOnline ? (
        <View style={styles.warnBox} accessibilityRole="alert">
          <Text style={styles.warnTitle}>Venue Bridge offline</Text>
          <Text style={styles.help}>Start the Bridge on a trusted venue computer before using remote controls.</Text>
        </View>
      ) : null}
      {controlState.error ? <FailureText accessibilityRole="alert" onPress={() => controlState.refetch()} style={styles.error}>{controlState.error.message}</FailureText> : null}
      {connected ? (
        <>
          {scalarFeedbacks.length ? (
            <>
              <View style={styles.sectionRow}><Text style={styles.section}>LIVE FEEDBACK</Text><Text style={styles.sectionCount}>{scalarFeedbacks.filter((feedback) => feedback.available).length}/{scalarFeedbacks.length}</Text></View>
              <View style={styles.feedbackGrid}>
                {scalarFeedbacks.map((feedback) => (
                  <View key={feedback.id} style={styles.feedbackCard}>
                    <Text numberOfLines={1} style={styles.feedbackLabel}>{feedback.label}</Text>
                    <Text numberOfLines={1} style={[styles.feedbackValue, !feedback.available && styles.feedbackWaiting]}>{feedback.available ? feedback.type === "boolean" ? feedback.value ? "On" : "Off" : String(feedback.value) : "Waiting"}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
          {actions.length ? (
            <DeviceCockpit actions={actions} busy={command.isPending} category={device.category} connected={connected} feedbacks={feedbacks} onExecute={execute}
              renderAdvancedAction={(action) => <ActionCard action={action} busy={command.isPending} connected={connected} onExecute={execute} />} />
          ) : <Text style={styles.empty}>This adapter did not return any controllable actions.</Text>}
          <AppButton label={connection.isPending ? "Disconnecting…" : "Disconnect device"} variant="secondary" loading={connection.isPending} onPress={() => connection.mutate("disconnect")} />
        </>
      ) : (
        <View style={styles.connectCard}>
          <Text style={styles.connectTitle}>Connect device first</Text>
          <Text style={styles.help}>Connect the device to load its controls.</Text>
          <AppButton disabled={!bridgeOnline || connection.isPending} label={connection.isPending ? "Connecting…" : bridgeOnline ? "Connect through venue Bridge" : "Venue Bridge is offline"} loading={connection.isPending} onPress={() => connection.mutate("connect")} />
        </View>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  body: { gap: spacing.medium },
  topLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  adapter: { color: colors.textFaint, fontFamily: mono, fontSize: 13 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: colors.textMuted, fontFamily: mono, fontSize: 13, letterSpacing: 0.5 },
  statusTextOn: { color: colors.text },
  warnBox: { gap: 4, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.warn, backgroundColor: colors.warnSoft, padding: 12 },
  warnTitle: { color: colors.warn, fontFamily, fontSize: 15, fontWeight: "600" },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  section: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  sectionCount: { color: colors.textFaint, fontFamily: mono, fontSize: 13 },
  feedbackGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  feedbackCard: { minWidth: 140, flexBasis: "47%", flexGrow: 1, gap: 4, borderRadius: radii.medium, backgroundColor: colors.panel, padding: 12 },
  feedbackLabel: { color: colors.textMuted, fontFamily, fontSize: 13 },
  feedbackValue: { color: colors.text, fontFamily: mono, fontSize: 17, fontWeight: "600" },
  feedbackWaiting: { color: colors.textFaint },
  actionCard: { gap: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  actionHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  actionName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  help: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  param: { gap: 6 },
  paramLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  range: { color: colors.textFaint, fontFamily: mono, fontSize: 13 },
  input: { minHeight: 48, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stage, color: colors.text, fontFamily: mono, fontSize: 15, paddingHorizontal: 12 },
  inputError: { borderColor: colors.red },
  choiceList: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { minHeight: 44, justifyContent: "center", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  choiceSelected: { borderColor: colors.text, backgroundColor: colors.panel },
  choiceText: { color: colors.textMuted, fontFamily, fontSize: 15 },
  choiceTextSelected: { color: colors.text, fontWeight: "600" },
  validationError: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 18 },
  readBack: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderRadius: radii.small, backgroundColor: colors.panel, paddingHorizontal: 12, paddingVertical: 10 },
  readBackLabel: { color: colors.textMuted, fontFamily, fontSize: 13 },
  readBackValue: { color: colors.text, fontFamily: mono, fontSize: 15 },
  connectCard: { alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  connectTitle: { color: colors.text, fontFamily, fontSize: 17, fontWeight: "700" },
  error: { color: colors.red, fontFamily, fontSize: 13 },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21 },
}));
