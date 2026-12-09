import { FailureText } from "@/components/failure-text";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Cable from "lucide-react-native/icons/cable";
import Search from "lucide-react-native/icons/search";
import X from "lucide-react-native/icons/x";
import { Redirect, router } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { DeviceControlBody, deviceStatus, StatusDot, useDeviceControl } from "@/components/device-control";
import { DeviceEditor, useRemoveDevice } from "@/components/device-editor";
import { Page } from "@/components/page";
import { LoadingView } from "@/components/loading-view";
import { authClient } from "@/lib/auth-client";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { getMobileDevices, type MobileDevice } from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

/**
 * Devices: Bridge status, search, then equipment with a status dot. Add device is the one
 * yellow on the phone. iPad landscape keeps the list at 400 and the cockpit beside it.
 */
export default function DevicesScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<MobileDevice | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pollingInterval = useScreenPollingInterval(10_000);
  const query = useQuery({ queryKey: ["mobile-devices", organization?.id], queryFn: () => getMobileDevices(organization!.id), enabled: Boolean(organization?.id), refetchInterval: pollingInterval });
  const removeDevice = useRemoveDevice(organization?.id, () => setSelectedId(null));
  const devices = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (query.data?.devices ?? []).filter((device) => !needle || `${device.name} ${device.category} ${device.adapterType}`.toLowerCase().includes(needle));
  }, [query.data?.devices, search]);
  const split = width >= 1000 && width > height;
  const bridgeOnline = query.data?.bridge.online ?? false;
  const selected = split ? devices.find((device) => device.id === selectedId) ?? devices.find((device) => device.enabled) ?? null : null;
  if (organizationPending) return <LoadingView label="Opening devices…" />;
  if (!organization) return <Redirect href="/organizations" />;

  function openEditor(device: MobileDevice | null) {
    setEditingDevice(device);
    setEditorOpen(true);
  }

  function openDevice(device: MobileDevice) {
    if (!device.enabled) return openEditor(device);
    if (split) setSelectedId(device.id);
    else router.push({ pathname: "/device/[deviceId]", params: { deviceId: device.id } });
  }

  const adapterName = (device: MobileDevice) => query.data?.adapters.find((adapter) => adapter.adapterType === device.adapterType)?.displayName ?? device.adapterType ?? "Native adapter";
  const connectivity = (device: MobileDevice) => query.data?.adapters.find((adapter) => adapter.adapterType === device.adapterType)?.connectivity === "bridge-required" ? "Bridge" : "Network";

  const list = (
    <FlatList
      style={split ? styles.listColumn : styles.listPhone}
      contentContainerStyle={styles.list}
      data={devices}
      initialNumToRender={10}
      keyExtractor={(device) => device.id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={(
        <View style={styles.listHeader}>
          {query.data ? (bridgeOnline ? (
            <View style={styles.bridgeCard}>
              <View style={[styles.dot, styles.dotOn]} />
              <View style={styles.flex}>
                <Text style={styles.bridgeTitle}>Venue Bridge online</Text>
                <Text style={styles.help}>{`${query.data.bridge.version ? `Version ${query.data.bridge.version} · ` : ""}${query.data.bridge.deviceCount} connected ${query.data.bridge.deviceCount === 1 ? "device" : "devices"}${query.data.bridge.uptime !== null ? ` · Up ${Math.max(1, Math.floor(query.data.bridge.uptime / 60))} min` : ""}`}</Text>
              </View>
            </View>
          ) : (
            <View style={styles.warnBox} accessibilityRole="alert">
              <Text style={styles.warnTitle}>Venue Bridge offline</Text>
              <Text style={styles.help}>Start the Bridge on a trusted venue computer before using remote controls.</Text>
            </View>
          )) : null}
          <Text style={styles.fieldLabel}>Search devices</Text>
          <View style={styles.searchBox}><Search color={colors.textFaint} size={16} /><TextInput accessibilityLabel="Search devices" onChangeText={setSearch} placeholder="Search devices or adapters" placeholderTextColor={colors.textFaint} style={styles.searchInput} value={search} />{search ? <Pressable accessibilityRole="button" accessibilityLabel="Clear device search" hitSlop={8} onPress={() => setSearch("")}><X color={colors.textMuted} size={17} /></Pressable> : null}</View>
          {query.isPending ? <ActivityIndicator color={colors.textMuted} /> : null}
          {query.error ? <Pressable accessibilityRole="button" accessibilityLabel="Retry loading devices" onPress={() => void query.refetch()} style={styles.retryButton}>
              <FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText>
              <Text style={styles.retryText}>Tap to retry</Text>
            </Pressable> : null}
          {query.data?.devices.length ? (
            <View style={styles.sectionRow}><Text style={styles.section}>EQUIPMENT</Text><Text style={styles.sectionCount}>{query.data.devices.length} configured · {query.data.devices.filter((device) => device.connected).length} connected</Text></View>
          ) : null}
        </View>
      )}
      ListEmptyComponent={query.data && !query.isPending ? <View style={styles.emptyState}><Text style={styles.empty}>{search ? "No devices match this search." : "No devices are configured for this workspace."}</Text>{!search ? <AppButton label="Add the first device" onPress={() => openEditor(null)} variant="secondary" /> : null}</View> : null}
      maxToRenderPerBatch={10}
      onRefresh={() => void query.refetch()}
      refreshing={query.isRefetching}
      renderItem={({ item: device }) => {
        const active = selected?.id === device.id;
        return (
          <Pressable accessibilityRole="button" accessibilityLabel={`${device.name}. ${deviceStatus(device, bridgeOnline).toLowerCase()}. ${device.enabled ? "Open controls" : "Edit device"}`} accessibilityState={{ selected: active }}
            onPress={() => openDevice(device)} onLongPress={() => openEditor(device)}
            style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.pressed]}>
            {active ? <View style={styles.rule} /> : null}
            <View style={styles.tile}><Cable color={device.enabled ? colors.textMuted : colors.textFaint} size={18} /></View>
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.name}>{device.name}</Text>
              <Text numberOfLines={2} style={styles.help}>{adapterName(device)} · {device.enabled ? connectivity(device) : "Disabled"}</Text>
            </View>
            <StatusDot status={deviceStatus(device, bridgeOnline)} />
          </Pressable>
        );
      }}
      windowSize={7}
    />
  );

  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="VENUE EQUIPMENT" title="Devices" scroll={false} maxWidth={split ? 2000 : undefined}
      action={<AppButton label="Add device" variant={split ? "secondary" : "primary"} onPress={() => openEditor(null)} style={styles.headerButton} />}>
      {split ? (
        <View style={styles.split}>
          {list}
          <View style={styles.flex}>
            {selected ? <DevicePane key={selected.id} orgId={organization.id} deviceId={selected.id} onEdit={() => openEditor(selected)} /> : <Text style={styles.paneEmpty}>Choose a device to open its controls.</Text>}
          </View>
        </View>
      ) : list}
      {editorOpen && query.data ? <DeviceEditor adapters={query.data.adapters} device={editingDevice} key={editingDevice?.id ?? "new"} onClose={() => setEditorOpen(false)} onRemove={(target) => { setEditorOpen(false); removeDevice(target); }} orgId={organization.id} /> : null}
    </Page>
  );
}

/** iPad landscape: the selected device's cockpit beside the list. Send now is the yellow here. */
function DevicePane({ orgId, deviceId, onEdit }: { orgId: string; deviceId: string; onEdit: () => void }) {
  const styles = useStyles();
  const control = useDeviceControl(orgId, deviceId);
  return (
    <ScrollView contentContainerStyle={styles.pane} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.paneHeader}>
        <View style={styles.flex}>
          <Text style={styles.paneEyebrow}>EQUIPMENT</Text>
          <Text numberOfLines={2} style={styles.paneTitle}>{control.device?.name ?? "Device"}</Text>
        </View>
        <AppButton label="Edit device" variant="secondary" onPress={onEdit} style={styles.headerButton} />
      </View>
      <DeviceControlBody control={control} />
    </ScrollView>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.7 },
  retryButton: { minHeight: 44, justifyContent: "center", alignItems: "center", gap: 4, padding: 8 },
  retryText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  headerButton: { minHeight: 44, paddingHorizontal: 16 },
  listPhone: { flex: 1, marginHorizontal: -spacing.medium },
  listColumn: { width: 400, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.borderSoft },
  list: { paddingBottom: spacing.large },
  listHeader: { gap: 10, paddingHorizontal: spacing.medium, paddingBottom: 4 },
  bridgeCard: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, paddingHorizontal: spacing.medium, paddingVertical: 10 },
  bridgeTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "500" },
  warnBox: { gap: 4, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.warn, backgroundColor: colors.warnSoft, padding: 12 },
  warnTitle: { color: colors.warn, fontFamily, fontSize: 15, fontWeight: "600" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textFaint },
  dotOn: { backgroundColor: colors.green },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500", marginTop: 4 },
  searchBox: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, paddingHorizontal: 12 },
  searchInput: { flex: 1, color: colors.text, fontFamily, fontSize: 15 },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  section: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  sectionCount: { color: colors.textFaint, fontFamily, fontSize: 13 },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 10 },
  rowActive: { backgroundColor: colors.panel },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  name: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  help: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  error: { color: colors.red, fontFamily, fontSize: 13 },
  emptyState: { gap: 12, alignItems: "center", padding: spacing.large },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, textAlign: "center" },
  split: { flex: 1, flexDirection: "row", marginHorizontal: -spacing.medium },
  pane: { gap: spacing.medium, padding: spacing.large },
  paneHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  paneEyebrow: { color: colors.textMuted, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  paneTitle: { color: colors.text, fontFamily, fontSize: 24, fontWeight: "800" },
  paneEmpty: { color: colors.textMuted, fontFamily, fontSize: 15, textAlign: "center", padding: spacing.large },
}));
