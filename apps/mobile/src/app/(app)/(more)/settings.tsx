import { FailureText } from "@/components/failure-text";
import { QuietActivity } from "@/components/quiet-activity";
import { preferenceMutationSnapshot, preferenceMutationOptions } from "@/lib/notification-preference-recovery";
import { createLocalRequestUuid } from "@/lib/request-id";
import { WorkspaceSettings } from "@/components/workspace-settings";
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NotificationCategory, NotificationPreference } from "@showpilot/shared";
import Constants from "expo-constants";
import { Redirect, useFocusEffect } from "expo-router";
import BellRing from "lucide-react-native/icons/bell-ring";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import MessagesSquare from "lucide-react-native/icons/messages-square";
import Shield from "lucide-react-native/icons/shield";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import ExternalLink from "lucide-react-native/icons/external-link";
import FileText from "lucide-react-native/icons/file-text";
import KeyRound from "lucide-react-native/icons/key-round";
import LifeBuoy from "lucide-react-native/icons/life-buoy";
import Server from "lucide-react-native/icons/server";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import Smartphone from "lucide-react-native/icons/smartphone";
import Trash2 from "lucide-react-native/icons/trash-2";
import { ActivityIndicator, Alert, AppState, Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { AppTag } from "@/components/app-tag";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { SHOWPILOT_URL } from "@/lib/env";
import {
  getMobileNotificationPreferences,
  saveMobilePushToken,
  updateMobileNotificationPreference,
} from "@/lib/mobile-api";
import {
  enableNativeNotifications,
  getNativeNotificationPermissionState,
  isNativePushConfigured,
  type NativeNotificationPermissionState,
} from "@/lib/native-notifications";
import {
  createThemedStyles,
  fontFamily,
  radii,
  spacing,
  useAppTheme,
} from "@/theme/tokens";

const notificationCategoryCopy: Record<NotificationCategory, { label: string; description: string }> = {
  schedule: { label: "Schedule", description: "Assignments, reminders, confirmations, and declines" },
  incidents: { label: "Incidents", description: "New issues, assignments, comments, and status changes" },
  chat: { label: "Chat", description: "Direct messages, mentions, invitations, and reactions" },
  reports: { label: "Post-show reports", description: "Requests to add production and technical notes" },
  system: { label: "Admin and safety", description: "Workspace administration and content-safety reviews" },
};

const CATEGORY_ICONS: Partial<Record<NotificationCategory, ComponentType<{ color: string; size: number }>>> = {
  schedule: CalendarDays,
  incidents: TriangleAlert,
  chat: MessagesSquare,
  reports: FileText,
  system: Shield,
};

function notificationStatusCopy(state: NativeNotificationPermissionState | null) {
  if (!state || state.status === "unsupported") return null;
  if (state.status === "granted") {
    return { label: "Permission on", detail: "ShowPilot is allowed to send alerts to this device." };
  }
  if (state.status === "denied") {
    return { label: "Blocked", detail: "ShowPilot alerts are turned off in this device’s settings." };
  }
  return { label: "Not set up", detail: "Turn on alerts for assignments, mentions, and live operations." };
}

export default function SettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { data: session, isPending, refetch: refetchSession } = authClient.useSession();
  const { data: organization } = authClient.useActiveOrganization();
  const [permission, setPermission] = useState<NativeNotificationPermissionState | null>(null);
  const [updatingNotifications, setUpdatingNotifications] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);
  const appVersion = Constants.expoConfig?.version ?? "development";
  const pushConfigured = isNativePushConfigured();
  const platformLabel = Platform.OS === "ios" ? "iOS" : Platform.OS === "android" ? "Android" : "Web";
  const apiLabel = SHOWPILOT_URL.replace(/^https?:\/\//, "");
  const notificationCopy = pushConfigured ? notificationStatusCopy(permission) : null;
  const preferenceQueryKey = ["mobile-notification-preferences", organization?.id, session?.user.id] as const;
  const notificationPreferences = useQuery({
    queryKey: preferenceQueryKey,
    queryFn: () => getMobileNotificationPreferences(organization!.id),
    enabled: Boolean(organization?.id && session?.user.id),
    retry: false, networkMode: "always",
    staleTime: 60_000,
  });

  const preferenceMutationKey = ["notification-preference-change", organization?.id, session?.user.id];
  const preferenceHistory = useMutationState({ filters: { mutationKey: preferenceMutationKey, exact: true }, select: entry => preferenceMutationSnapshot(entry.state) });
  const preferenceLatest = preferenceHistory.at(-1);
  const preferenceUnfinished = preferenceLatest && (preferenceLatest.status === "pending" || preferenceLatest.status === "error") ? preferenceLatest : null;
  const preferenceMutation = useMutation(preferenceMutationOptions({
    key: preferenceMutationKey, client: queryClient, execute: updateMobileNotificationPreference,
    confirmed: async result => {
      await queryClient.cancelQueries({ queryKey: preferenceQueryKey, exact: true });
      queryClient.setQueryData(preferenceQueryKey, result.preferences);
      void queryClient.invalidateQueries({ queryKey: preferenceQueryKey, exact: true });
    },
  }));
  const preferenceLocked = !!preferenceUnfinished || notificationPreferences.isFetching || notificationPreferences.isError || !notificationPreferences.data;

  const refreshPermission = useCallback(async () => {
    setPermission(await getNativeNotificationPermissionState());
  }, []);

  useFocusEffect(useCallback(() => {
    void refreshPermission();
    void refetchSession({ query: { disableCookieCache: true } });
  }, [refreshPermission, refetchSession]));

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshPermission();
    });
    return () => subscription.remove();
  }, [refreshPermission]);

  async function sendVerificationEmail() {
    if (!session?.user.email) return;
    setSendingVerification(true);
    try {
      const result = await authClient.sendVerificationEmail({ email: session.user.email, callbackURL: "/verify-email" });
      if (result.error) throw new Error(result.error.message || "Please try again.");
      Alert.alert("Check your email", `Open the verification link sent to ${session.user.email}, then return to ShowPilot.`);
    } catch (error) {
      Alert.alert("Email not sent", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSendingVerification(false);
    }
  }

  async function configureNotifications() {
    if (permission?.status === "denied" && !permission.canAskAgain) {
      await Linking.openSettings();
      return;
    }

    setUpdatingNotifications(true);
    try {
      const result = await enableNativeNotifications();
      const nativePlatform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : null;
      if (result.token && organization?.id && nativePlatform) {
        await saveMobilePushToken(organization.id, result.token, nativePlatform);
      }
      await refreshPermission();
      Alert.alert("Notifications are ready", "This device can receive ShowPilot assignments, mentions, and operational alerts.");
    } catch (caught) {
      await refreshPermission();
      Alert.alert("Notifications not enabled", caught instanceof Error ? caught.message : "Please try again.");
    } finally {
      setUpdatingNotifications(false);
    }
  }

  function setNotificationPreference(current: NotificationPreference, enabled: boolean) {
    if (!organization?.id || !session?.user.id || preferenceLocked || queryClient.getMutationCache().findAll({ mutationKey: preferenceMutationKey, exact: true }).some(entry => entry.state.status === "pending")) return;
    preferenceMutation.mutate({ orgId: organization.id, category: current.category, deviceAlerts: enabled, expectedDeviceAlerts: current.deviceAlerts, requestId: createLocalRequestUuid() });
  }

  async function openExternal(path: string) {
    try {
      await Linking.openURL(`${SHOWPILOT_URL}${path}`);
    } catch {
      Alert.alert("Could not open this page", "Check your connection and try again.");
    }
  }

  if (isPending) return <LoadingView label="Loading settings…" />;
  if (!session) return <Redirect href="/sign-in" />;

  const granted = permission?.status === "granted";
  const blocked = permission?.status === "denied";
  return (
    <Page backTo="/profile" backLabel="Back to profile" eyebrow="YOUR APP" title="Settings" maxWidth={720}>
      <SettingsSection title="NOTIFICATIONS">
        {notificationCopy ? (
          <View style={styles.card}>
            <View style={styles.cardRow}>
              <View style={[styles.tile, granted && styles.tileOk]}><BellRing size={18} color={granted ? colors.green : colors.textMuted} /></View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{granted ? "Notifications are ready" : blocked ? "Notifications are off" : "Turn on notifications"}</Text>
                <Text style={styles.rowDetail}>{notificationCopy.detail}</Text>
              </View>
              <AppTag label={notificationCopy.label} tone={granted ? "ok" : blocked ? "danger" : "neutral"} />
            </View>
            {permission?.status === "undetermined" || permission?.status === "denied" ? (
              <AppButton
                label={permission.status === "denied" && !permission.canAskAgain ? "Open device settings" : "Turn on notifications"}
                loading={updatingNotifications}
                variant="secondary"
                onPress={configureNotifications}
              />
            ) : null}
          </View>
        ) : null}
        <Text style={styles.note}>Everything stays in your inbox. These alert choices apply across your connected devices.</Text>
      </SettingsSection>

      <SettingsSection title="DEVICE ALERTS">
        {preferenceUnfinished?.status === "pending" ? <QuietActivity /> : null}
        {preferenceUnfinished?.status === "error" ? <View style={styles.stack}>
          <FailureText accessibilityRole="alert" style={styles.preferenceError}>Your alert change needs attention. {preferenceUnfinished.error instanceof Error ? preferenceUnfinished.error.message : "Try again."}</FailureText>
          <AppButton label="Retry preference save" variant="secondary" onPress={() => { if (preferenceUnfinished.command) preferenceMutation.mutate(preferenceUnfinished.command); }} />
        </View> : null}
        {!preferenceUnfinished && preferenceLatest?.receipt ? <FailureText accessibilityRole="alert" style={styles.note}>{preferenceLatest.receipt.outcome === "applied" ? "Alert choice saved." : preferenceLatest.receipt.outcome === "conflict" ? "This choice changed elsewhere. Review the saved choice before changing it again." : "Your alert preference was changed elsewhere."}</FailureText> : null}
        <View style={styles.group}>
          {notificationPreferences.isPending ? (
            <View style={styles.loading}><ActivityIndicator color={colors.textMuted} /></View>
          ) : notificationPreferences.isError ? (
            <Pressable accessibilityRole="button" onPress={() => void notificationPreferences.refetch()} style={styles.loading}>
              <Text style={styles.preferenceError}>Could not load notification choices. Tap to retry.</Text>
            </Pressable>
          ) : (
            notificationPreferences.data?.map((item, index, list) => {
              const copy = notificationCategoryCopy[item.category];
              const Icon = CATEGORY_ICONS[item.category] ?? BellRing;
              return (
                <View key={item.category} style={[styles.row, index < list.length - 1 && styles.rowDivider]}>
                  <View style={styles.tile}><Icon size={18} color={colors.textMuted} /></View>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{copy.label}</Text>
                    <Text style={styles.rowDetail}>{copy.description}</Text>
                  </View>
                  <Switch
                    accessibilityLabel={`${copy.label} device alerts`}
                    disabled={preferenceLocked}
                    hitSlop={8}
                    onValueChange={(value) => void setNotificationPreference(item, value)}
                    thumbColor={colors.stage}
                    trackColor={{ false: colors.border, true: colors.text }}
                    ios_backgroundColor={colors.border}
                    value={item.deviceAlerts}
                  />
                </View>
              );
            })
          )}
        </View>
      </SettingsSection>

      <SettingsSection title="ACCOUNT & SECURITY">
        <View style={styles.group}>
          <SettingsLink icon={<KeyRound size={18} color={colors.textMuted} />} title="Change password" description={`Send a secure reset link to ${session.user.email}`} onPress={() => openExternal("/forgot-password")} />
          <View style={[styles.row, styles.rowDivider]}>
            <View style={styles.tile}><ShieldCheck size={18} color={session.user.emailVerified ? colors.green : colors.warn} /></View>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>Email verification</Text>
              <Text style={styles.rowDetail}>{session.user.emailVerified ? "Your email address is verified." : "Verification still required"}</Text>
            </View>
            <AppTag label={session.user.emailVerified ? "Verified" : "Not verified"} tone={session.user.emailVerified ? "ok" : "warn"} />
          </View>
          <SettingsLink icon={<Trash2 size={18} color={colors.red} />} title="Delete account" danger description="Permanently remove your ShowPilot account and personal data" onPress={() => openExternal("/delete-account")} last />
        </View>
        {!session.user.emailVerified ? (
          <AppButton label="Send verification email" loading={sendingVerification} onPress={sendVerificationEmail} variant="secondary" />
        ) : null}
        <Text style={styles.note}>Security changes open on ShowPilot’s secure account pages.</Text>
      </SettingsSection>

      <SettingsSection title="WORKSPACE">
        <WorkspaceSettings />
      </SettingsSection>

      <SettingsSection title="LEGAL">
        <View style={styles.group}>
          <SettingsLink icon={<LifeBuoy size={18} color={colors.textMuted} />} title="Support" onPress={() => openExternal("/support")} />
          <SettingsLink icon={<FileText size={18} color={colors.textMuted} />} title="Terms of Service" onPress={() => openExternal("/terms")} />
          <SettingsLink icon={<ShieldCheck size={18} color={colors.textMuted} />} title="Privacy Policy" onPress={() => openExternal("/privacy")} last />
        </View>
      </SettingsSection>

      <SettingsSection title="ABOUT">
        <View style={styles.group}>
          <AboutRow icon={<Smartphone size={17} color={colors.textFaint} />} label="App" value={`ShowPilot ${appVersion} · ${platformLabel}`} />
          <AboutRow icon={<Server size={17} color={colors.textFaint} />} label="Service" value={apiLabel} last />
        </View>
      </SettingsSection>
    </Page>
  );
}

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function SettingsLink({ icon, title, description, danger, last, onPress }: {
  icon: ReactNode;
  title: string;
  description?: string;
  danger?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]}>
      <View style={styles.tile}>{icon}</View>
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, danger && styles.danger]}>{title}</Text>
        {description ? <Text style={styles.rowDetail}>{description}</Text> : null}
      </View>
      <ExternalLink size={16} color={colors.textFaint} />
    </Pressable>
  );
}

function AboutRow({ icon, label, value, last }: {
  icon: ReactNode;
  label: string;
  value: string;
  last?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.aboutRow, !last && styles.rowDivider]}>
      {icon}
      <Text style={styles.aboutLabel}>{label}</Text>
      <Text selectable style={styles.aboutValue}>{value}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  stack: { gap: 8 },
  section: { gap: 10, marginTop: 6 },
  sectionTitle: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  card: { gap: spacing.medium, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  cardRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  group: { overflow: "hidden", borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.medium, paddingVertical: 12 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  tileOk: { backgroundColor: colors.greenSoft },
  rowTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  rowDetail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  danger: { color: colors.red },
  note: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  loading: { minHeight: 72, alignItems: "center", justifyContent: "center", padding: spacing.medium },
  preferenceError: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 19, textAlign: "center" },
  aboutRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing.medium },
  aboutLabel: { color: colors.textMuted, fontFamily, fontSize: 13 },
  aboutValue: { flex: 1, color: colors.text, fontFamily, fontSize: 13, textAlign: "right" },
  pressed: { opacity: 0.72 },
}));
