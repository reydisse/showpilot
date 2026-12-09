import { router } from "expo-router";
import Check from "lucide-react-native/icons/check";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton } from "@/components/app-button";
import { FailureText } from "@/components/failure-text";
import { authClient } from "@/lib/auth-client";
import * as Haptics from "@/lib/haptics";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

/** Switch workspace: a bottom sheet. Run, Schedule and Chat follow the workspace you pick. */
export function WorkspaceSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { data: organizations, error } = authClient.useListOrganizations();
  const { data: active } = authClient.useActiveOrganization();
  const [choosing, setChoosing] = useState<string | null>(null);
  const [failure, setFailure] = useState("");

  async function choose(organizationId: string) {
    if (choosing) return;
    if (organizationId === active?.id) {
      onClose();
      return;
    }
    setFailure("");
    setChoosing(organizationId);
    try {
      const result = await authClient.organization.setActive({ organizationId });
      if (result.error) throw new Error(result.error.message || "The workspace could not be opened.");
      await Haptics.selectionAsync();
      onClose();
      router.replace("/(app)");
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : "ShowPilot could not be reached. Check your connection and try again.");
    } finally {
      setChoosing(null);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} supportedOrientations={["portrait", "landscape"]}>
      <Pressable accessibilityLabel="Close" style={[styles.scrim, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <SafeAreaView edges={["bottom"]} style={styles.sheet}>
        <Text style={styles.title} accessibilityRole="header">Switch workspace</Text>
        <Text style={styles.copy}>Run, Schedule and Chat follow the workspace you pick.</Text>
        <ScrollView style={styles.list}>
          {(organizations ?? []).map((organization) => {
            const selected = organization.id === active?.id;
            return (
              <Pressable key={organization.id} accessibilityRole="radio" accessibilityState={{ checked: selected, busy: choosing === organization.id }} disabled={Boolean(choosing)} onPress={() => void choose(organization.id)} style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && styles.pressed]}>
                <View style={styles.badge}><Text style={styles.badgeText}>{initials(organization.name)}</Text></View>
                <Text numberOfLines={1} style={styles.name}>{organization.name}</Text>
                {selected ? <Check color={colors.text} size={18} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
        {error ? <FailureText accessibilityRole="alert" style={styles.failure}>{error.message}</FailureText> : null}
        {failure ? <FailureText accessibilityRole="alert" style={styles.failure}>{failure}</FailureText> : null}
        <AppButton variant="secondary" label="Manage workspaces" onPress={() => { onClose(); router.push("/organizations"); }} />
        <AppButton variant="secondary" label="Cancel" onPress={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "W";
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  scrim: { flex: 1 },
  sheet: { maxHeight: "80%", gap: 12, borderTopLeftRadius: radii.large, borderTopRightRadius: radii.large, backgroundColor: colors.stageRaised, padding: spacing.large },
  title: { color: colors.text, fontFamily, fontSize: 20, fontWeight: "700" },
  copy: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21 },
  list: { flexGrow: 0 },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.small, paddingHorizontal: 12 },
  rowSelected: { backgroundColor: colors.panel, borderLeftWidth: 3, borderLeftColor: colors.text },
  pressed: { opacity: 0.75 },
  badge: { width: 36, height: 36, borderRadius: radii.small, alignItems: "center", justifyContent: "center", backgroundColor: colors.panel },
  badgeText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  name: { flex: 1, color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  failure: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 19 },
}));
