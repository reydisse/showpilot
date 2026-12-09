import { useState } from "react";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { StyleSheet } from "react-native";
import { AppButton } from "@/components/app-button";
import { DeviceControlBody, useDeviceControl } from "@/components/device-control";
import { DeviceEditor, useRemoveDevice } from "@/components/device-editor";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { createThemedStyles } from "@/theme/tokens";

/** One device's cockpit (phone, and iPad portrait). iPad landscape shows it beside the Devices list. */
export default function DeviceControlScreen() {
  const styles = useStyles();
  const { deviceId } = useLocalSearchParams<{ deviceId: string }>();
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const control = useDeviceControl(organization?.id, deviceId);
  const [editing, setEditing] = useState(false);
  const removeDevice = useRemoveDevice(organization?.id, () => router.replace("/devices"));

  if (organizationPending) return <LoadingView label="Opening device…" />;
  if (!organization) return <Redirect href="/organizations" />;
  const device = control.device;

  return (
    <Page
      backTo="/devices"
      backLabel="Back to devices"
      eyebrow="EQUIPMENT"
      title={device?.name ?? "Device"}
      action={device && control.query.data ? <AppButton label="Edit device" variant="secondary" onPress={() => setEditing(true)} style={styles.headerButton} /> : null}
    >
      <DeviceControlBody control={control} />
      {editing && device && control.query.data ? (
        <DeviceEditor adapters={control.query.data.adapters} device={device} orgId={organization.id} onClose={() => setEditing(false)} onRemove={(target) => { setEditing(false); removeDevice(target); }} />
      ) : null}
    </Page>
  );
}

const useStyles = createThemedStyles(() => StyleSheet.create({
  headerButton: { minHeight: 44, paddingHorizontal: 16 },
}));
