import { QuietActivity } from "@/components/quiet-activity";
import { useState, type ComponentType } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Building2 from "lucide-react-native/icons/building-2";
import Camera from "lucide-react-native/icons/camera";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import Settings2 from "lucide-react-native/icons/settings-2";
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import * as Haptics from "@/lib/haptics";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { AppButton } from "@/components/app-button";
import { ConfirmSheet } from "@/components/app-sheet";
import { AppTag } from "@/components/app-tag";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { roleLabel } from "@/lib/role-label";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { resolveMobileAvatarUrl, uploadMobileAvatar } from "@/lib/mobile-api";
import { exitMobileAccount } from "@/lib/account-exit";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

export default function ProfileScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { data: session, refetch: refetchSession } = authClient.useSession();
  const { data: organization } = authClient.useActiveOrganization();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const { data } = useMobileBootstrap();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const name = nameDraft ?? session?.user.name ?? "";
  const resolvedAvatarUrl = resolveMobileAvatarUrl(session?.user.image);
  const avatarUrl = resolvedAvatarUrl && resolvedAvatarUrl !== failedAvatarUrl
    ? resolvedAvatarUrl
    : null;

  async function saveName() {
    const clean = name.trim();
    if (!clean || clean === session?.user.name) return;
    setSavingName(true);
    try {
      const result = await authClient.updateUser({ name: clean });
      if (result.error) throw new Error(result.error.message || "Name could not be saved.");
      await refetchSession();
      setNameDraft(null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      Alert.alert("Profile not saved", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSavingName(false);
    }
  }

  async function chooseAvatar() {
    setSavingAvatar(true);
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 1,
      });
      if (selection.canceled) return;
      const processed = await ImageManipulator.manipulateAsync(
        selection.assets[0].uri,
        [{ resize: { width: 640, height: 640 } }],
        { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG },
      );
      const uploaded = await uploadMobileAvatar(processed.uri);
      const result = await authClient.updateUser({ image: uploaded.url });
      if (result.error) throw new Error(result.error.message || "Photo could not be saved.");
      setFailedAvatarUrl(null);
      await refetchSession();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      Alert.alert("Photo not saved", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSavingAvatar(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      exitMobileAccount(queryClient, organization?.id);
      router.replace("/sign-in");
      void Haptics.selectionAsync();
    } catch (error) {
      Alert.alert("Could not sign out", error instanceof Error ? error.message : "Check your connection and try again.");
    } finally {
      setSigningOut(false);
    }
  }

  const role = data?.identity.role;
  const nameUnchanged = !name.trim() || name.trim() === session?.user.name;
  const displayName = session?.user.name || "ShowPilot user";
  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="YOUR ACCOUNT" title="Profile" maxWidth={720}>
      <View style={styles.identity}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" accessibilityState={{ busy: savingAvatar }} disabled={savingAvatar} onPress={chooseAvatar} style={({ pressed }) => [styles.avatar, pressed && styles.pressed, savingAvatar && styles.disabled]}>
          {avatarUrl ? <Image source={{ uri: avatarUrl }} onError={() => setFailedAvatarUrl(avatarUrl)} style={styles.avatarImage} /> : <Text style={styles.initials}>{initials(displayName)}</Text>}
          <View style={styles.cameraBadge}><Camera size={11} color={colors.text} /></View>
        </Pressable>
        <View style={styles.identityCopy}>
          <Text style={styles.name}>{displayName}</Text>
          <Text numberOfLines={1} style={styles.email}>{session?.user.email}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={session?.user.emailVerified ? "Account verification details" : "Verify your email"} onPress={() => router.push("/settings")} style={styles.tagButton}>
            <AppTag label={session?.user.emailVerified ? "Verified account" : "Verify your email"} tone={session?.user.emailVerified ? "ok" : "warn"} />
          </Pressable>
        </View>
      </View>
      {savingAvatar ? <QuietActivity label="Preparing and saving your photo…" /> : null}
      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Display name</Text>
        <TextInput accessibilityLabel="Display name" autoCapitalize="words" maxLength={80} value={name} onChangeText={setNameDraft} onSubmitEditing={saveName} placeholder="Your name" placeholderTextColor={colors.textFaint} returnKeyType="done" style={styles.nameInput} />
        <AppButton label={savingName ? "Saving…" : "Save display name"} loading={savingName} disabled={savingName || nameUnchanged} onPress={saveName} />
      </View>
      <Text style={styles.label}>WORKSPACE</Text>
      <View style={styles.group}>
        <Row icon={Building2} title={organization?.name || "No workspace selected"} detail={role ? roleLabel(role) : "Workspace"} onPress={() => router.push("/organizations")} />
        <Row icon={RefreshCw} title="Switch workspace" detail="Move to another organization" onPress={() => router.push("/organizations")} last />
      </View>
      <View style={styles.group}>
        <Row icon={Settings2} title="App settings" detail="Notifications, security, and about" onPress={() => router.push("/settings")} last />
      </View>
      <AppButton label="Sign out" loading={signingOut} variant="secondary" onPress={() => setConfirmSignOut(true)} />
      <ConfirmSheet visible={confirmSignOut} title="Sign out?" body="You will need to sign in again to see your shows, schedule and chat on this device."
        cancelLabel="Stay signed in" confirmLabel="Sign out" tone="danger" loading={signingOut}
        onCancel={() => setConfirmSignOut(false)} onConfirm={() => { setConfirmSignOut(false); void signOut(); }} />
    </Page>
  );
}

function Row({ icon: Icon, title, detail, onPress, last }: { icon: ComponentType<{ color: string; size: number }>; title: string; detail: string; onPress: () => void; last?: boolean }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${detail}`} onPress={onPress} style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]}>
      <View style={styles.tile}><Icon size={18} color={colors.textMuted} /></View>
      <View style={styles.rowCopy}><Text numberOfLines={1} style={styles.rowTitle}>{title}</Text><Text numberOfLines={1} style={styles.rowDetail}>{detail}</Text></View>
      <ChevronRight size={18} color={colors.textMuted} />
    </Pressable>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SP";
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: colors.panel },
  avatarImage: { width: 56, height: 56, borderRadius: 28 },
  initials: { color: colors.textMuted, fontFamily, fontSize: 17, fontWeight: "700" },
  cameraBadge: { position: "absolute", right: -2, bottom: -2, width: 22, height: 22, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: 2, borderColor: colors.stage, backgroundColor: colors.panelStrong },
  identityCopy: { flex: 1, minWidth: 0, gap: 3 },
  name: { color: colors.text, fontFamily, fontSize: 20, fontWeight: "700" },
  email: { color: colors.textMuted, fontFamily, fontSize: 13 },
  tagButton: { minHeight: 32, justifyContent: "center", alignSelf: "flex-start" },
  field: { gap: 8, marginTop: 4 },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  nameInput: { minHeight: 48, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 14 },
  label: { marginTop: 8, color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  group: { overflow: "hidden", borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.medium, paddingVertical: 10 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  rowDetail: { color: colors.textMuted, fontFamily, fontSize: 13 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.38 },
}));
