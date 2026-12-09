import { FailureText } from "@/components/failure-text";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Search from "lucide-react-native/icons/search";
import X from "lucide-react-native/icons/x";
import { Redirect } from "expo-router";
import * as Haptics from "@/lib/haptics";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { AppButton } from "@/components/app-button";
import { AppTag } from "@/components/app-tag";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import {
  getMobileCheckIn,
  setMobileCheckInStatus,
  type MobileCheckIn,
  type MobileCheckInMember,
} from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

export default function CheckInScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const [code, setCode] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [codeError, setCodeError] = useState("");
  const queryKey = ["mobile-checkin", organization?.id];
  const pollingInterval = useScreenPollingInterval(15_000);
  const query = useQuery({
    queryKey,
    queryFn: () => getMobileCheckIn(organization!.id),
    enabled: Boolean(organization?.id),
    refetchInterval: pollingInterval,
  });
  const members = useMemo(() => query.data?.members ?? [], [query.data?.members]);
  const selectedMember = selectedId ? members.find((member) => member.id === selectedId) ?? null : null;
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return members;
    return members.filter((member) =>
      member.name.toLowerCase().includes(term)
      || member.role.toLowerCase().includes(term)
      || member.memberId.toLowerCase().includes(term));
  }, [members, search]);
  const checkedInCount = members.filter((member) => member.isOnline).length;

  const statusMutation = useMutation({
    mutationFn: ({ member, checkedIn }: { member: MobileCheckInMember; checkedIn: boolean }) =>
      setMobileCheckInStatus({ orgId: organization!.id, memberId: member.id, checkedIn }),
    onSuccess: async ({ member }) => {
      queryClient.setQueryData<MobileCheckIn>(queryKey, (current) => current
        ? { members: current.members.map((candidate) => candidate.id === member.id ? member : candidate) }
        : current);
      setSelectedId(member.id);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
  });

  if (organizationPending) return <LoadingView label="Opening crew check-in…" />;
  if (!organization) return <Redirect href="/organizations" />;

  function findCode() {
    const normalized = code.trim().toLowerCase();
    const member = members.find((candidate) => candidate.memberId.trim().toLowerCase() === normalized);
    if (!member) {
      setSelectedId(null);
      setCodeError("No crew member matches that ID.");
      return;
    }
    setCode("");
    setCodeError("");
    setSelectedId(member.id);
  }

  function attendanceError(member: MobileCheckInMember) {
    const failed = statusMutation.variables;
    if (!statusMutation.error || failed?.member.id !== member.id) return null;
    return (
      <Pressable accessibilityRole="button" onPress={() => statusMutation.mutate(failed)} style={styles.retryButton}>
        <FailureText accessibilityRole="alert" style={styles.error}>Attendance could not be updated.</FailureText>
        <Text style={styles.retryText}>Tap to retry</Text>
      </Pressable>
    );
  }

  const browse = filtered;
  const header = (
    <View style={styles.headerContent}>
      {query.isPending ? <ActivityIndicator color={colors.textMuted} /> : null}
      {query.error ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Retry loading crew" onPress={() => void query.refetch()} style={styles.retryButton}>
          <FailureText accessibilityRole="alert" style={styles.error}>Crew could not load.</FailureText>
          <Text style={styles.retryText}>Tap to retry</Text>
        </Pressable>
      ) : null}

      {selectedMember ? (
        <View style={styles.resultCard}>
          <MemberIdentity member={selectedMember} stacked />
          <View style={styles.resultTag}><AppTag label={selectedMember.isOnline ? "Checked in" : "Currently out"} tone={selectedMember.isOnline ? "ok" : "neutral"} /></View>
          <AppButton
            label={statusMutation.isPending ? "Updating…" : selectedMember.isOnline ? "Check out" : "Check in"}
            variant={selectedMember.isOnline ? "secondary" : "primary"}
            disabled={statusMutation.isPending}
            onPress={() => statusMutation.mutate({ member: selectedMember, checkedIn: !selectedMember.isOnline })}
          />
          {attendanceError(selectedMember)}
          <Pressable accessibilityRole="button" onPress={() => setSelectedId(null)} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Use another ID</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.codeBlock}>
          <Text style={styles.help}>We’ll show the current status before you confirm, preventing accidental double check-ins.</Text>
          <Text style={styles.fieldLabel}>Crew member ID</Text>
          <TextInput
            accessibilityLabel="Crew member ID"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={128}
            onChangeText={(value) => { setCode(value.toUpperCase()); setCodeError(""); }}
            onSubmitEditing={findCode}
            placeholder="e.g. TD3917"
            placeholderTextColor={colors.textFaint}
            returnKeyType="search"
            style={[styles.codeInput, codeError ? styles.codeInputError : null]}
            value={code}
          />
          {codeError ? <FailureText accessibilityRole="alert" style={styles.fieldError}>{codeError}</FailureText> : null}
          <AppButton label="Find crew member" variant="secondary" disabled={!code.trim()} onPress={findCode} />
        </View>
      )}

      <View style={styles.browseHeader}>
        <Text style={styles.label}>BROWSE CREW</Text>
        <Text style={styles.count}>{checkedInCount} of {members.length} checked in</Text>
      </View>
      {members.length > 8 ? (
        <View style={styles.searchBox}>
          <Search color={colors.textFaint} size={18} />
          <TextInput
            accessibilityLabel="Search crew"
            autoCorrect={false}
            onChangeText={setSearch}
            placeholder="Search name, role, or member ID"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            value={search}
          />
          {search ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear crew search" hitSlop={10} onPress={() => setSearch("")}>
              <X color={colors.textMuted} size={18} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="CREW STATUS" title="Check-in" scroll={false}>
      <FlatList
        automaticallyAdjustKeyboardInsets
        style={styles.listView}
        contentContainerStyle={styles.list}
        data={browse}
        initialNumToRender={12}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(member) => member.id}
        ListEmptyComponent={query.data && !query.isPending
          ? <Text style={styles.empty}>{search ? "No crew members match your search." : "No crew members have been added."}</Text>
          : null}
        ListHeaderComponent={header}
        maxToRenderPerBatch={12}
        onRefresh={() => void query.refetch()}
        refreshing={query.isRefetching}
        renderItem={({ item: member }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${member.name}, ${member.isOnline ? "checked in" : "currently out"}. Review check-in`}
            accessibilityState={{ selected: member.id === selectedId }}
            onPress={() => { setCode(""); setCodeError(""); setSelectedId(member.id); }}
            style={({ pressed }) => [styles.memberRow, member.id === selectedId && styles.memberRowActive, pressed && styles.pressed]}
          >
            <MemberIdentity member={member} />
            <AppTag label={member.isOnline ? "Checked in" : "Currently out"} tone={member.isOnline ? "ok" : "neutral"} />
          </Pressable>
        )}
        windowSize={7}
      />
    </Page>
  );
}

function MemberIdentity({ member, stacked = false }: { member: MobileCheckInMember; stacked?: boolean }) {
  const styles = useStyles();
  return (
    <View style={stacked ? styles.identityStacked : styles.identity}>
      {member.photoUrl ? (
        <Image accessibilityLabel={`${member.name} profile photo`} source={{ uri: member.photoUrl }} style={stacked ? styles.avatarLarge : styles.avatar} />
      ) : (
        <View style={[styles.avatar, stacked && styles.avatarLarge]}>
          <Text style={styles.initials}>{initials(member.name)}</Text>
        </View>
      )}
      <View style={stacked ? styles.identityCopyStacked : styles.identityCopy}>
        <Text numberOfLines={1} style={[styles.memberName, stacked && styles.memberNameLarge]}>{member.name}</Text>
        <Text numberOfLines={1} style={styles.memberRole}>{member.role || "Crew"}{stacked ? ` · ID ${member.memberId}` : ""}</Text>
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  listView: { flex: 1, marginHorizontal: -spacing.medium },
  list: { paddingBottom: spacing.large },
  headerContent: { gap: spacing.medium, paddingHorizontal: spacing.medium, paddingBottom: 6 },
  pressed: { opacity: 0.7 },
  help: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22 },
  codeBlock: { gap: 10 },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  codeInput: { minHeight: 52, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.text, backgroundColor: colors.stageRaised, color: colors.text, fontFamily: "monospace", fontSize: 17, letterSpacing: 1, paddingHorizontal: 14 },
  codeInputError: { borderColor: colors.red },
  fieldError: { color: colors.red, fontFamily, fontSize: 13 },
  resultCard: { alignItems: "stretch", gap: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.large },
  resultTag: { alignItems: "center" },
  secondaryButton: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  secondaryButtonText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  browseHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  label: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  count: { color: colors.textFaint, fontFamily, fontSize: 13 },
  searchBox: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 9, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, paddingHorizontal: 12 },
  searchInput: { flex: 1, color: colors.text, fontFamily, fontSize: 15, paddingVertical: 10 },
  memberRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 8 },
  memberRowActive: { backgroundColor: colors.panel },
  identity: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  identityStacked: { alignItems: "center", gap: 10 },
  identityCopy: { flex: 1, minWidth: 0, gap: 2 },
  identityCopyStacked: { alignItems: "center", gap: 2 },
  avatar: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.panel },
  avatarLarge: { width: 56, height: 56, borderRadius: 28 },
  initials: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  memberName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  memberNameLarge: { fontSize: 20, fontWeight: "700" },
  memberRole: { color: colors.textMuted, fontFamily, fontSize: 13 },
  error: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 18, textAlign: "center" },
  retryButton: { minHeight: 44, justifyContent: "center", alignItems: "center", gap: 4, padding: 8 },
  retryText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, textAlign: "center", paddingVertical: spacing.xlarge },
}));
