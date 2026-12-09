import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import * as Haptics from "@/lib/haptics";
import { AppButton } from "@/components/app-button";
import { AppSheet } from "@/components/app-sheet";
import {
  removeMobileDevice,
  createMobileDevice,
  updateMobileDevice,
  type MobileDevice,
  type MobileDeviceAdapter,
} from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

/** New device / Edit device as a sheet. Save device is the one yellow; Remove sits under it. */
export function DeviceEditor({ adapters, device, onClose, onRemove, orgId }: {
  adapters: MobileDeviceAdapter[];
  device: MobileDevice | null;
  onClose: () => void;
  onRemove?: (device: MobileDevice) => void;
  orgId: string;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const initialAdapterType = device?.adapterType ?? adapters[0]?.adapterType ?? "";
  const initialAdapter = adapters.find((candidate) => candidate.adapterType === initialAdapterType);
  const [adapterType, setAdapterType] = useState(initialAdapterType);
  const [name, setName] = useState(device?.name ?? adapters[0]?.displayName ?? "");
  const [enabled, setEnabled] = useState(device?.enabled ?? true);
  const [settings, setSettings] = useState<Record<string, string>>(() => Object.fromEntries(
    device
      ? device.configuration.map((field) => [field.key, field.value])
      : (initialAdapter?.fields ?? []).filter((field) => field.type === "select" && field.options[0]).map((field) => [field.key, field.options[0].value]),
  ));
  const adapter = adapters.find((candidate) => candidate.adapterType === adapterType);
  const configuration = device?.adapterType === adapterType ? device.configuration : adapter?.fields.map((field) => ({ ...field, value: "", secretConfigured: false })) ?? [];
  const mutation = useMutation({
    mutationFn: () => {
      if (!name.trim() || !adapterType) throw new Error("Enter a name and choose an adapter.");
      return device
        ? updateMobileDevice({ orgId, deviceId: device.id, name: name.trim(), adapterType, enabled, settings })
        : createMobileDevice({ orgId, name: name.trim(), adapterType, enabled, settings });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-devices", orgId] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onClose();
    },
    onError: (error) => Alert.alert("Device not saved", error.message),
  });

  function selectAdapter(next: MobileDeviceAdapter) {
    setAdapterType(next.adapterType);
    setSettings(Object.fromEntries(
      device?.adapterType === next.adapterType
        ? device.configuration.map((field) => [field.key, field.value])
        : next.fields.filter((field) => field.type === "select" && field.options[0]).map((field) => [field.key, field.options[0].value]),
    ));
    if (!device || name === adapter?.displayName) setName(next.displayName);
  }

  return (
    <AppSheet
      visible
      title={device ? "Edit device" : "New device"}
      body={device ? device.name : "Enter a name and choose an adapter."}
      dismissable={!mutation.isPending}
      onClose={onClose}
      footer={<>
        <AppButton label="Cancel" variant="secondary" disabled={mutation.isPending} onPress={onClose} />
        <AppButton disabled={mutation.isPending || !name.trim() || !adapterType} label={mutation.isPending ? "Saving device…" : "Save device"} loading={mutation.isPending} onPress={() => mutation.mutate()} />
      </>}
    >
      <Text style={styles.fieldLabel}>Device name</Text>
      <TextInput accessibilityLabel="Device name" maxLength={200} onChangeText={setName} placeholder="Main switcher" placeholderTextColor={colors.textFaint} style={styles.input} value={name} />
      <Text style={styles.heading}>ADAPTER</Text>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {adapters.map((candidate) => {
          const selected = adapterType === candidate.adapterType;
          return (
            <Pressable accessibilityRole="radio" accessibilityLabel={`${candidate.displayName}, ${candidate.category}, ${candidate.connectivity === "bridge-required" ? "Bridge" : "Network"}`} accessibilityState={{ checked: selected }} key={candidate.adapterType} onPress={() => selectAdapter(candidate)} style={[styles.chip, selected && styles.chipActive]}>
              <Text style={[styles.chipText, selected && styles.chipTextActive]}>{candidate.displayName}</Text>
            </Pressable>
          );
        })}
      </View>
      {adapter ? <Text style={styles.help}>{adapter.description} · {adapter.connectivity === "bridge-required" ? "Through the venue Bridge" : "Over the network"}</Text> : null}
      {configuration.map((field) => (
        <View key={field.key} style={styles.field}>
          <View style={styles.labelRow}><Text style={styles.fieldLabel}>{field.label}{field.required ? " *" : ""}</Text>{field.secretConfigured ? <Text style={styles.saved}>Saved</Text> : null}</View>
          {field.type === "select" ? (
            <View accessibilityRole="radiogroup" style={styles.chips}>
              {field.options.map((option) => {
                const selected = (settings[field.key] || field.value) === option.value;
                return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} key={option.value} onPress={() => setSettings((current) => ({ ...current, [field.key]: option.value }))} style={[styles.chip, selected && styles.chipActive]}><Text style={[styles.chipText, selected && styles.chipTextActive]}>{option.label}</Text></Pressable>;
              })}
            </View>
          ) : (
            <TextInput accessibilityLabel={field.label} keyboardType={field.type === "number" ? "number-pad" : "default"} maxLength={4096} onChangeText={(value) => setSettings((current) => ({ ...current, [field.key]: value }))} placeholder={field.secretConfigured ? "Saved — leave blank to keep" : field.placeholder || field.label} placeholderTextColor={colors.textFaint} secureTextEntry={field.type === "password"} style={[styles.input, field.type !== "password" && styles.mono]} value={settings[field.key] ?? field.value} />
          )}
        </View>
      ))}
      <View style={styles.toggleRow}>
        <View style={styles.flex}>
          <Text style={styles.toggleTitle}>Device enabled</Text>
          <Text style={styles.help}>Disabled devices remain configured but cannot receive commands.</Text>
        </View>
        <Switch accessibilityLabel="Device enabled" onValueChange={setEnabled} thumbColor={colors.stage} trackColor={{ false: colors.border, true: colors.text }} ios_backgroundColor={colors.border} value={enabled} />
      </View>
      {device && onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${device.name}`} onPress={() => onRemove(device)} style={styles.remove}>
          <Text style={styles.removeText}>Remove device</Text>
        </Pressable>
      ) : null}
    </AppSheet>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  heading: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1, marginTop: 4 },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  input: { minHeight: 48, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stage, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 12 },
  mono: { fontFamily: "monospace" },
  help: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, justifyContent: "center", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  chipActive: { borderColor: colors.text, backgroundColor: colors.panel },
  chipText: { color: colors.textMuted, fontFamily, fontSize: 15 },
  chipTextActive: { color: colors.text, fontWeight: "600" },
  field: { gap: 6 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  saved: { color: colors.green, fontFamily, fontSize: 13 },
  toggleRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12 },
  toggleTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  remove: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  removeText: { color: colors.red, fontFamily, fontSize: 15, fontWeight: "500" },
}));

/** Remove a device after a confirm; `onRemoved` runs once the list has refreshed. */
export function useRemoveDevice(orgId: string | undefined, onRemoved?: () => void) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (deviceId: string) => removeMobileDevice({ orgId: orgId!, deviceId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-devices", orgId] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onRemoved?.();
    },
    onError: (error) => Alert.alert("Device not removed", error.message),
  });
  return (device: MobileDevice) => {
    Alert.alert("Remove device?", `${device.name} and its configuration will be deleted permanently.`, [
      { text: "Keep device", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => mutation.mutate(device.id) },
    ]);
  };
}
