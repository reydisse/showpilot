import { FailureText } from "@/components/failure-text";
import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/providers/workspace-provider";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Redirect, router } from "expo-router";
import UsersRound from "lucide-react-native/icons/users-round";
import { SvgUri } from "react-native-svg";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { AppButton } from "@/components/app-button";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { SHOWPILOT_URL } from "@/lib/env";
import { getMobileShowBoard, type MobileCheckInMember } from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

function initials(name: string) {
  return (
    name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?"
  );
}

function crewPhotoUrl(value: string) {
  const candidate = value.trim();
  if (candidate.startsWith("/")) return `${SHOWPILOT_URL}${candidate}`;
  if (/^https:\/\//.test(candidate) || /^data:image\//.test(candidate)) return candidate;
  return null;
}

function formatVenueDate(now: Date, timeZone: string) {
  try {
    return new Intl.DateTimeFormat([], {
      timeZone,
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(now);
  } catch {
    return now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  }
}

function formatVenueClock(now: Date, timeZone: string, clockFormat: "12hr" | "24hr") {
  try {
    return new Intl.DateTimeFormat([], {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: clockFormat === "12hr",
    }).format(now);
  } catch {
    return now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: clockFormat === "12hr" });
  }
}

function CrewRow({ member }: { member: MobileCheckInMember }) {
  const styles = useStyles();
  const photoUrl = crewPhotoUrl(member.photoUrl);
  return (
    <View accessibilityLabel={`${member.name}, ${member.role || "Crew"}, ${member.isOnline ? "checked in" : "not checked in"}`} style={styles.crewRow}>
      {photoUrl ? (
        <Image accessibilityIgnoresInvertColors accessibilityLabel={`${member.name} profile photo`} source={{ uri: photoUrl }} style={styles.avatar} />
      ) : (
        <View style={styles.avatar}><Text style={styles.avatarInitials}>{initials(member.name)}</Text></View>
      )}
      <View style={styles.crewCopy}>
        <Text numberOfLines={1} style={styles.crewName}>{member.name}</Text>
        <Text numberOfLines={1} style={styles.crewRole}>{member.role || "Crew"}</Text>
      </View>
    </View>
  );
}

export default function ShowBoardScreen() {
  const workspaceTerms = useWorkspaceTerms();
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const [now, setNow] = useState(() => new Date());
  const pollingInterval = useScreenPollingInterval(3_000);
  const query = useQuery({
    queryKey: ["mobile-show-board", organization?.id],
    queryFn: () => getMobileShowBoard(organization!.id),
    enabled: Boolean(organization?.id),
    refetchInterval: pollingInterval,
  });
  const members = useMemo(() => query.data?.members ?? [], [query.data?.members]);
  const checkInUrl = organization ? `${SHOWPILOT_URL}/checkin/${encodeURIComponent(organization.slug)}` : "";
  const checkInQrUrl = organization ? `${SHOWPILOT_URL}/api/checkin-qr/${encodeURIComponent(organization.slug)}` : "";

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(interval);
  }, []);

  if (organizationPending) return <LoadingView label="Opening crew status…" />;
  if (!organization) return <Redirect href="/organizations" />;

  const clockFormat = query.data?.clockFormat ?? "12hr";
  const timeZone = query.data?.timeZone ?? "Africa/Accra";

  async function refreshBoard() {
    await query.refetch();
  }

  function shareCheckIn() {
    void Share.share({
      title: `${organization!.name} crew check-in`,
      message: `Check in for ${organization!.name}\n${checkInUrl}`,
      url: checkInUrl,
    }).catch(() => {
      Alert.alert("Could not share check-in", "The check-in link could not be shared. Try again.");
    });
  }

  const checkedIn = members.filter((member) => member.isOnline);
  const notCheckedIn = members.filter((member) => !member.isOnline);
  const wide = width >= 700;
  const column = (label: string, list: MobileCheckInMember[]) => (
    <View style={wide ? styles.flex : undefined}>
      <View style={styles.sectionRow}>
        <Text style={styles.sectionLabel}>{label}</Text>
        <Text style={styles.sectionCount}>{list.length}</Text>
      </View>
      {list.length ? list.map((member) => <CrewRow key={member.id} member={member} />) : <Text style={styles.sectionEmpty}>Nobody yet.</Text>}
    </View>
  );

  return (
    <Page
      backTo="/operations"
      backLabel="Back to More"
      eyebrow="LIVE CREW"
      title="Crew status"
      maxWidth={wide ? 2000 : undefined}
      onRefresh={() => void refreshBoard()}
      action={<AppButton label="Share" variant="secondary" onPress={shareCheckIn} style={styles.headerButton} />}
    >
      <View style={[styles.checkInCard, !wide && styles.checkInCardNarrow]}>
        <View accessibilityLabel="Crew check-in QR code" style={[styles.qrWrap, wide && styles.qrWrapWide]}><SvgUri height={wide ? 236 : 180} uri={checkInQrUrl} width={wide ? 236 : 180} /></View>
        <View style={styles.checkInCopy}>
          <Text style={styles.checkInEyebrow}>{workspaceCopy("Scan to serve", workspaceTerms).toUpperCase()}</Text>
          <Text style={styles.checkInTitle}>{organization.name}</Text>
          <Text style={styles.checkInHint}>Crew can scan this code with their camera and check in from any phone.</Text>
          <Text adjustsFontSizeToFit numberOfLines={1} style={styles.clock}>{formatVenueClock(now, timeZone, clockFormat)}</Text>
          <Text style={styles.date}>Venue clock · {formatVenueDate(now, timeZone)}</Text>
          <View style={styles.checkInActions}><AppButton label="Open check-in page" onPress={() => void Linking.openURL(checkInUrl)} style={styles.checkInAction} variant="secondary" /></View>
        </View>
      </View>
      {query.isPending ? <ActivityIndicator color={colors.textMuted} /> : null}
      {query.error ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Retry loading crew" onPress={() => void query.refetch()} style={styles.errorCard}><FailureText accessibilityRole="alert" style={styles.errorText}>Crew could not load.</FailureText><Text style={styles.retryText}>Tap to retry</Text></Pressable>
      ) : null}
      {!query.isPending && !query.error && members.length === 0 ? (
        <View style={styles.emptyCard}>
          <UsersRound color={colors.textFaint} size={28} />
          <Text style={styles.emptyTitle}>No crew members yet</Text>
          <Text style={styles.emptyCopy}>Add your crew and they will appear here automatically as they check in.</Text>
          <AppButton label="Open crew roster" variant="secondary" onPress={() => router.push("/team-crew")} />
        </View>
      ) : null}
      {members.length ? (
        <View style={[styles.columns, !wide && styles.columnsStacked]}>
          {column("CHECKED IN", checkedIn)}
          {column("NOT CHECKED IN", notCheckedIn)}
        </View>
      ) : null}
    </Page>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  headerButton: { minHeight: 44, paddingHorizontal: 16 },
  checkInCard: { flexDirection: "row", alignItems: "center", gap: spacing.large, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.large },
  checkInCardNarrow: { flexDirection: "column", alignItems: "stretch", padding: spacing.medium },
  qrWrap: { alignSelf: "center", borderRadius: 14, backgroundColor: colors.white, padding: 12 },
  qrWrapWide: { padding: 12 },
  checkInCopy: { flex: 1, minWidth: 0, gap: 6 },
  checkInEyebrow: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  checkInTitle: { color: colors.text, fontFamily, fontSize: 20, fontWeight: "700" },
  checkInHint: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21 },
  clock: { marginTop: 6, color: colors.text, fontFamily: "monospace", fontSize: 36, fontWeight: "600", fontVariant: ["tabular-nums"] },
  date: { color: colors.textMuted, fontFamily, fontSize: 13 },
  checkInActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  checkInAction: { flex: 1, minHeight: 44 },
  columns: { flexDirection: "row", gap: spacing.medium, marginTop: 8 },
  columnsStacked: { flexDirection: "column", gap: spacing.large },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 6 },
  sectionLabel: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  sectionCount: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13 },
  sectionEmpty: { color: colors.textMuted, fontFamily, fontSize: 15, paddingVertical: 12 },
  crewRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingVertical: 8 },
  avatar: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.panel },
  avatarInitials: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  crewCopy: { flex: 1, minWidth: 0, gap: 2 },
  crewName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  crewRole: { color: colors.textMuted, fontFamily, fontSize: 13 },
  errorCard: { gap: 4, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.redBorder, backgroundColor: colors.redSoft, padding: 12 },
  errorText: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 18 },
  retryText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  emptyCard: { alignItems: "center", gap: 11, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.xlarge },
  emptyTitle: { color: colors.text, fontFamily, fontSize: 17, fontWeight: "700" },
  emptyCopy: { maxWidth: 420, color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21, textAlign: "center" },
}));
