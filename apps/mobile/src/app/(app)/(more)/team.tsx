import { QuietActivity } from "@/components/quiet-activity";
import { FailureText } from "@/components/failure-text";
import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/providers/workspace-provider";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import Clock3 from "lucide-react-native/icons/clock-3";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import { Redirect, useNavigation } from "expo-router";
import { createLocalRequestUuid } from "@/lib/request-id";
import { accessCommandSchema, accessMutationOptions } from "@/lib/access-recovery";
import * as Haptics from "@/lib/haptics";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { AppButton } from "@/components/app-button";
import { AppSheet } from "@/components/app-sheet";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import {
  getMobileTeamAccess,
  grantMobileTeamAccess,
  resolveMobileAvatarUrl,
  revokeMobileTeamAccess,
  retryMobileAccessNotice,
  type MobileTeamAccessGrant,
} from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

const roleLabels: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  td: "Technical Director",
  cd: "Creative Director",
  pd: "Production Director",
  pm: "Production Manager",
  tm: "Tech Manager",
  sm: "Stage Manager",
  stageManager: "Stage Manager",
  member: "Member",
};

function formatDate(value: string) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function weekLabel(start: string, endExclusive: string) {
  const end = new Date(`${endExclusive}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return `${formatDate(start)} to ${formatDate(end.toISOString().slice(0, 10))}`;
}

function grantEndLabel(endExclusive: string) {
  const end = new Date(`${endExclusive}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return formatDate(end.toISOString().slice(0, 10));
}

export default function TeamScreen() {
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  if (organizationPending || sessionPending) return <LoadingView label="Opening team access…" />;
  if (!organization || !session) return <Redirect href="/organizations" />;
  return <AccessWorkspace key={`${organization.id}:${session.user.id}`} orgId={organization.id} userId={session.user.id} />;
}
function AccessWorkspace({ orgId, userId }: { orgId: string; userId: string }) {
  const workspaceTerms = useWorkspaceTerms();
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const [grantOpen, setGrantOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState("");
  const [capabilityId, setCapabilityId] = useState("");
  const [duration, setDuration] = useState<"this-week" | "until-revoked">("this-week");
  const [reason, setReason] = useState("");
  const [hasDraft, setHasDraft] = useState(false);
  const [reviewedWeek, setReviewedWeek] = useState<{ weekStart: string; weekEndExclusive: string } | null>(null);
  const [notice, setNotice] = useState("");
  const navigation = useNavigation();
  const allowLeave = useRef(false);
  const queryKey = ["mobile-team-access", orgId, userId];
  const pollingInterval = useScreenPollingInterval(15_000);
  const query = useQuery({
    queryKey,
    queryFn: () => getMobileTeamAccess(orgId),
    networkMode: "always",
    refetchInterval: pollingInterval,
  });
  const eligibleMembers = useMemo(
    () => query.data?.members.filter((member) => member.userId !== query.data.currentUserId) ?? [],
    [query.data],
  );
  const capabilityById = useMemo(
    () => new Map(query.data?.capabilities.map((capability) => [capability.id, capability]) ?? []),
    [query.data?.capabilities],
  );
  const memberById = useMemo(
    () => new Map(query.data?.members.map((member) => [member.userId, member]) ?? []),
    [query.data?.members],
  );

  const commandKey = ["access-command", orgId, userId];
  const history = useMutationState({ filters: { mutationKey: commandKey, exact: true }, select: mutation => ({ status: mutation.state.status, command: accessCommandSchema.safeParse(mutation.state.variables), error: mutation.state.error }) });
  const latest = history.at(-1);
  const unfinished = latest && (latest.status === "pending" || latest.status === "error") ? latest : null;
  const locked = !!unfinished || !query.data || !!query.error;
  const mutation = useMutation(accessMutationOptions({
    key: commandKey, client: queryClient,
    execute: command => command.kind === "grant" ? grantMobileTeamAccess(command) : command.kind === "revoke" ? revokeMobileTeamAccess(command) : retryMobileAccessNotice(command),
    confirmed: (result, command) => {
      if (command.kind === "grant") { setGrantOpen(false); setHasDraft(false); setReason(""); }
      setNotice(`${result.kind === "revoke" ? "Access revoked." : result.state === "active" ? "Access granted." : "The saved grant is no longer active. Retrying did not restore it."} ${result.notification === "pending" ? "Member notification pending. Retry it below." : result.notification === "created" ? "Member notification created." : "Outdated notification skipped."}`);
      void queryClient.invalidateQueries({ queryKey });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
  }));
  useEffect(() => navigation.addListener("beforeRemove", event => {
    if (allowLeave.current || !hasDraft) return;
    event.preventDefault();
    Alert.alert("Leave access?", "Your unsaved draft will be discarded. Unconfirmed requests keep their exact retry controls when you return.", [
      { text: "Stay", style: "cancel" }, { text: "Leave", style: "destructive", onPress: () => { allowLeave.current = true; navigation.dispatch(event.data.action); } },
    ]);
  }), [navigation, hasDraft]);
  function review() {
    Alert.alert("Review stored access?", "The request may already have saved. Refresh before discarding its exact retry. A request still in progress may finish later.", [
      { text: "Keep retry", style: "cancel" }, { text: "Review access", onPress: () => { void query.refetch().then(result => {
        if (result.isError) return;
        const cache = queryClient.getMutationCache();
        for (const failed of cache.findAll({ mutationKey: commandKey, exact: true, status: "error" })) cache.remove(failed);
      }); } },
    ]);
  }
  function save() {
    if (locked) return;
    const parsed = accessCommandSchema.safeParse({ kind: "grant", orgId, requestId: createLocalRequestUuid(), userId: targetUserId, capability: capabilityId, duration, reason, expectedWeekStart: reviewedWeek?.weekStart });
    if (!parsed.success) { Alert.alert("Review access", "Choose a member, capability and duty week before saving."); return; }
    mutation.mutate(parsed.data);
  }
  function discard() {
    if (locked) return;
    Alert.alert("Discard access draft?", "Your unsaved choices will be removed.", [ { text: "Keep draft", style: "cancel" }, { text: "Discard", style: "destructive", onPress: () => { setGrantOpen(false); setHasDraft(false); setReason(""); } } ]);
  }

  function openGrantForm() {
    if (locked) return;
    if (!hasDraft) {
      setTargetUserId(eligibleMembers[0]?.userId ?? "");
      setCapabilityId(query.data?.capabilities[0]?.id ?? "");
      setDuration("this-week"); setReason("");
      if (query.data) setReviewedWeek(query.data.authority);
      setHasDraft(true);
    }
    setGrantOpen(true);
  }

  function confirmRevoke(grant: MobileTeamAccessGrant) {
    if (locked || !query.data) return;
    const command = accessCommandSchema.parse({ kind: "revoke", orgId, grantId: grant.id, requestId: createLocalRequestUuid(), expectedWeekStart: query.data.authority.weekStart });
    const member = memberById.get(grant.userId);
    const capability = capabilityById.get(grant.capability);
    Alert.alert(
      "Revoke access?",
      `${member?.user.name ?? "This member"} will lose ${capability?.label ?? grant.capability} access immediately.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Revoke", style: "destructive", onPress: () => mutation.mutate(command) },
      ],
    );
  }

  const authority = query.data?.authority;
  const canManage = authority?.canManage === true;

  const wide = width >= 700;
  const grantForm = (
    <>
      {unfinished && <FailureText accessibilityRole="alert" style={styles.error}>This access change needs attention.</FailureText>}
      {reviewedWeek && <Text style={styles.muted}>Reviewed duty week: {weekLabel(reviewedWeek.weekStart, reviewedWeek.weekEndExclusive)}</Text>}
      {reviewedWeek && authority?.weekStart !== reviewedWeek.weekStart && <FailureText accessibilityRole="alert" style={styles.error}>The duty week changed. Discard this draft and review a new grant.</FailureText>}
      <Text style={styles.label}>MEMBER</Text>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {eligibleMembers.map((member) => (
          <Pressable disabled={locked} accessibilityRole="radio" accessibilityLabel={`${member.user.name}, ${roleLabels[member.role] ?? member.role}`} accessibilityState={{ checked: targetUserId === member.userId }} key={member.userId} onPress={() => setTargetUserId(member.userId)} style={[styles.chip, targetUserId === member.userId && styles.chipActive]}>
            <Text style={[styles.chipText, targetUserId === member.userId && styles.chipTextActive]}>{member.user.name}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>CAPABILITY</Text>
      <View accessibilityRole="radiogroup" style={[styles.cards, wide && styles.cardsWide]}>
        {query.data?.capabilities.map((capability) => {
          const selected = capabilityId === capability.id;
          return (
            <Pressable disabled={locked} accessibilityRole="radio" accessibilityState={{ checked: selected }} key={capability.id} onPress={() => setCapabilityId(capability.id)} style={[styles.radioCard, wide && styles.radioCardWide, selected && styles.radioCardActive]}>
              <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.radioDot} /> : null}</View>
              <View style={styles.flex}>
                <Text style={styles.choiceTitle}>{capability.label}</Text>
                <Text style={styles.muted}>{capability.description}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {authority?.kind === "permanent" ? (
        <>
          <Text style={styles.label}>DURATION</Text>
          <View style={styles.durationRow} accessibilityRole="radiogroup">
            <Pressable disabled={locked} accessibilityRole="radio" accessibilityState={{ checked: duration === "this-week" }} onPress={() => setDuration("this-week")} style={[styles.durationChoice, duration === "this-week" && styles.chipActive]}><Text style={[styles.chipText, duration === "this-week" && styles.chipTextActive]}>This duty week</Text></Pressable>
            <Pressable disabled={locked} accessibilityRole="radio" accessibilityState={{ checked: duration === "until-revoked" }} onPress={() => setDuration("until-revoked")} style={[styles.durationChoice, duration === "until-revoked" && styles.chipActive]}><Text style={[styles.chipText, duration === "until-revoked" && styles.chipTextActive]}>Until revoked</Text></Pressable>
          </View>
        </>
      ) : <Text style={styles.muted}>Grants from the on-duty Tech Manager last for this duty week only.</Text>}
      <Text style={styles.fieldLabel}>Reason · optional</Text>
      <TextInput
        editable={!locked}
        accessibilityLabel="Reason for access grant"
        maxLength={240}
        onChangeText={setReason}
        placeholder={workspaceCopy("Covering rundown for Sunday service", workspaceTerms)}
        placeholderTextColor={colors.textFaint}
        style={styles.reasonInput}
        value={reason}
      />
    </>
  );

  return (
    <Page
      backTo="/operations"
      backLabel="Back to More"
      eyebrow="TEAM CONTROL"
      title="Access grants"
      scroll={false}
      action={canManage ? (
        <Pressable accessibilityRole="button" disabled={locked} onPress={openGrantForm} style={({ pressed }) => [styles.grantButton, pressed && styles.pressed, locked && styles.disabled]}>
          <Text style={styles.grantButtonText}>{hasDraft ? "Resume draft" : "Grant"}</Text>
        </Pressable>
      ) : null}
    >
      <FlatList
        style={styles.listView}
        contentContainerStyle={styles.list}
        data={query.data?.grants ?? []}
        initialNumToRender={10}
        keyExtractor={(grant) => grant.id}
        ListHeaderComponent={
          <View style={styles.headerContent}>
            {query.isPending ? <ActivityIndicator color={colors.textMuted} /> : null}
            {query.error ? (
              <View><FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText><AppButton label="Retry access refresh" variant="secondary" onPress={() => void query.refetch()} /></View>
            ) : null}
            {unfinished && <View style={styles.notice}>{unfinished.status === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.error}>{`Access request unconfirmed. ${unfinished.error instanceof Error ? unfinished.error.message : "Retry the same request."}`}</FailureText>}
              {unfinished.status === "error" && <><AppButton label="Retry access change" variant="secondary" onPress={() => { if (unfinished.command.success) mutation.mutate(unfinished.command.data); }} /><AppButton label="Review stored access" variant="secondary" onPress={review} /></>}
            </View>}
            {!!notice && <FailureText accessibilityRole="alert" style={styles.muted}>{notice}</FailureText>}
            {query.data?.notices.map(item => <View key={item.requestId} style={styles.notice}><Text style={styles.muted}>{item.message}</Text><AppButton label="Retry member notification" variant="secondary" disabled={locked} onPress={() => mutation.mutate({ kind: "notice", orgId, requestId: item.requestId })} /></View>)}
            {authority ? (
              <View style={styles.authorityCard}>
                <View style={[styles.tile, canManage && styles.tileOk]}>
                  {authority.kind === "on-duty-tm" ? <Clock3 color={colors.green} size={18} /> : <ShieldCheck color={canManage ? colors.green : colors.textFaint} size={18} />}
                </View>
                <View style={styles.flex}>
                  <Text style={styles.choiceTitle}>
                    {authority.kind === "permanent" ? "Permanent access authority" : authority.kind === "on-duty-tm" ? "On-duty TM authority" : "No grant authority"}
                  </Text>
                  <Text style={styles.muted}>
                    {authority.kind === "permanent"
                      ? "You can grant weekly or ongoing operational access and revoke active grants."
                      : authority.kind === "on-duty-tm"
                        ? `You can manage access for this duty week, ${weekLabel(authority.weekStart, authority.weekEndExclusive)}.`
                        : "Read only. Owners, Admins, and the on-duty Tech Manager can manage temporary access."}
                  </Text>
                </View>
              </View>
            ) : null}
            <Text style={styles.label}>ACTIVE GRANTS · {query.data?.grants.length ?? 0}</Text>
          </View>
        }
        ListEmptyComponent={query.data && !query.isPending ? (
          <View style={styles.emptyCard}>
            <Text style={styles.choiceTitle}>No custom access is active</Text>
            <Text style={[styles.muted, styles.center]}>Members are using only the permissions included with their normal roles.</Text>
          </View>
        ) : null}
        maxToRenderPerBatch={10}
        onRefresh={() => void query.refetch()}
        refreshing={query.isRefetching}
        renderItem={({ item: grant }) => {
          const member = memberById.get(grant.userId);
          const capability = capabilityById.get(grant.capability);
          const avatar = resolveMobileAvatarUrl(member?.user.image);
          return (
            <View style={styles.grantRow}>
              {avatar ? <Image source={{ uri: avatar }} style={styles.avatar} /> : <View style={styles.avatar}><Text style={styles.avatarText}>{initials(member?.user.name ?? "?")}</Text></View>}
              <View style={styles.flex}>
                <Text numberOfLines={1} style={styles.choiceTitle}>{member?.user.name ?? "Organization member"}</Text>
                <Text style={styles.muted}>{capability?.label ?? grant.capability} · {grant.expiresOn ? `Active through ${grantEndLabel(grant.expiresOn)}` : "Active until revoked"}</Text>
                <Text style={styles.faint}>Granted by {grant.grantedBy.name}{grant.reason ? ` · ${grant.reason}` : ""}</Text>
              </View>
              {grant.canRevoke ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Revoke ${capability?.label ?? "access"} for ${member?.user.name ?? "this member"}`} disabled={locked} onPress={() => confirmRevoke(grant)} style={styles.revokeButton}>
                  <Text style={styles.revokeText}>Revoke</Text>
                </Pressable>
              ) : null}
            </View>
          );
        }}
        windowSize={7}
      />

      <AppSheet
        visible={grantOpen}
        title="Grant operational access"
        body="The member keeps their normal role."
        onClose={() => setGrantOpen(false)}
        footer={<>
          <AppButton label="Grant access" disabled={locked || !targetUserId || !capabilityId} onPress={save} />
          <AppButton label="Discard draft" variant="secondary" disabled={locked} onPress={discard} />
        </>}
      >
        {grantForm}
      </AppSheet>
    </Page>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  center: { textAlign: "center" },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  listView: { flex: 1, marginHorizontal: -spacing.medium },
  list: { paddingBottom: spacing.large },
  headerContent: { gap: spacing.medium, paddingHorizontal: spacing.medium, paddingBottom: 6 },
  grantButton: { minHeight: 44, flexDirection: "row", alignItems: "center", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 16 },
  grantButtonText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  notice: { gap: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  authorityCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  tileOk: { backgroundColor: colors.greenSoft },
  label: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1, marginTop: 4 },
  grantRow: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 10 },
  avatar: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.panel },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  choiceTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  muted: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  faint: { color: colors.textFaint, fontFamily, fontSize: 13, lineHeight: 18 },
  revokeButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  revokeText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  emptyCard: { alignItems: "center", gap: 6, margin: spacing.medium, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  error: { color: colors.red, fontFamily, fontSize: 13, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, justifyContent: "center", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 },
  chipActive: { borderColor: colors.text, backgroundColor: colors.panel },
  chipText: { color: colors.textMuted, fontFamily, fontSize: 15 },
  chipTextActive: { color: colors.text, fontWeight: "600" },
  cards: { gap: 8 },
  cardsWide: { flexDirection: "row", flexWrap: "wrap" },
  radioCard: { minHeight: 56, flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 12 },
  radioCardWide: { width: "48.8%" },
  radioCardActive: { borderColor: colors.text, backgroundColor: colors.panel },
  radio: { width: 22, height: 22, marginTop: 1, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: 1.5, borderColor: colors.border },
  radioOn: { borderColor: colors.text },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.text },
  durationRow: { flexDirection: "row", gap: 8 },
  durationChoice: { minHeight: 48, flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8 },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  reasonInput: { minHeight: 48, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stage, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 12 },
}));
