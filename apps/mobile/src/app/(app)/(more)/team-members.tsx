import { QuietActivity } from "@/components/quiet-activity";
import { FailureText } from "@/components/failure-text";
import { invitationCommandSchema, invitationStatusText, invitationMutationOptions, type InvitationCommand } from "@/lib/invitation-recovery";
import { createLocalRequestUuid } from "@/lib/request-id";
import { useMemo, useState } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import Mail from "lucide-react-native/icons/mail";
import { Redirect } from "expo-router";
import * as Haptics from "@/lib/haptics";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { AppButton } from "@/components/app-button";
import { AppSheet } from "@/components/app-sheet";
import { AppTag } from "@/components/app-tag";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { authClient } from "@/lib/auth-client";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { SHOWPILOT_URL } from "@/lib/env";
import {
  cancelMobileTeamInvitation,
  getMobileTeamMembers,
  inviteMobileTeamMember,
  retryMobileTeamInvitation,
  type MobileOrganizationInvitation,
  type MobileTeamMembers,
  removeMobileTeamMember,
  resolveMobileAvatarUrl,
  updateMobileTeamMemberRole,
  type MobileOrganizationMember,
} from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

const roleDetails: Record<string, { label: string; description: string }> = {
  owner: { label: "Owner", description: "Full access, billing, and organization ownership" },
  admin: { label: "Admin", description: "Full system access except organization deletion" },
  td: { label: "Technical Director", description: "Admin-level technical leadership" },
  cd: { label: "Creative Director", description: "Admin-level creative leadership" },
  pd: { label: "Production Director", description: "Admin-level production leadership" },
  pm: { label: "Production Manager", description: "Production planning and show control" },
  tm: { label: "Tech Manager", description: "Technical systems and device operation" },
  sm: { label: "Stage Manager", description: "Stage, show, and rundown control" },
  stageManager: { label: "Stage Manager", description: "Stage, show, and rundown control" },
  member: { label: "Member", description: "Limited operator access" },
};

function roleLabel(role: string) {
  return roleDetails[role]?.label ?? role;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function TeamMembersScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");
  const [editingMember, setEditingMember] = useState<MobileOrganizationMember | null>(null);
  const { width, height } = useWindowDimensions();
  const split = width >= 1000 && width > height;
  const queryKey = ["mobile-team-members", organization?.id];
  const pollingInterval = useScreenPollingInterval(15_000);
  const query = useQuery({
    queryKey,
    networkMode: "always",
    queryFn: () => getMobileTeamMembers(organization!.id),
    enabled: Boolean(organization?.id),
    refetchInterval: pollingInterval,
  });
  const memberById = useMemo(
    () => new Map(query.data?.members.map((member) => [member.id, member]) ?? []),
    [query.data?.members],
  );

  const invitationMutationKey = ["team-invitation-command", organization?.id, query.data?.currentUserId];
  const history = useMutationState({ filters: { mutationKey: invitationMutationKey, exact: true }, select: mutation => ({
    status: mutation.state.status, command: invitationCommandSchema.safeParse(mutation.state.variables), error: mutation.state.error,
  }) });
  const latest = history.at(-1);
  const unfinished = latest && (latest.status === "pending" || latest.status === "error") ? latest : null;
  const invitationLocked = !!unfinished || !query.data || !!query.error;
  const inviteMutation = useMutation(invitationMutationOptions({
    key: invitationMutationKey, client: queryClient,
    execute: (command: InvitationCommand) => command.kind === "invite" ? inviteMobileTeamMember(command) : retryMobileTeamInvitation(command),
    confirmed: invitation => {
      setInviteOpen(false); setEmail(""); setInviteRole("member");
      queryClient.setQueryData<MobileTeamMembers>(queryKey, previous => previous ? { ...previous,
        invitations: [invitation, ...previous.invitations.filter(row => row.id !== invitation.id)].filter(row => row.status === "pending"),
      } : previous);
      void queryClient.invalidateQueries({ queryKey });
      Alert.alert("Invitation confirmed", `${invitation.email}: ${invitationStatusText(invitation)}`);
    },
  }));
  const reviewInvitation = () => Alert.alert("Review stored invitations?", "The previous request may already have saved. Refresh invitations before discarding its exact retry. A running request may still finish later.", [
    { text: "Keep retry", style: "cancel" }, { text: "Review invitations", onPress: () => {
      void query.refetch().then(result => {
        if (result.isError) return;
        const cache = queryClient.getMutationCache();
        for (const failed of cache.findAll({ mutationKey: invitationMutationKey, exact: true, status: "error" })) cache.remove(failed);
      });
    } },
  ]);
  const sendAgain = (invitation: MobileOrganizationInvitation) => {
    if (invitationLocked || !invitation.role || invitation.delivery.state === "sending") return;
    const command: InvitationCommand = { kind: "invite", orgId: organization!.id, email: invitation.email, role: invitation.role,
      requestId: createLocalRequestUuid(), resend: { invitationId: invitation.id, previousDeliveryId: invitation.delivery.id } };
    Alert.alert("Send another email?", `${invitation.email} may already have received an earlier email. This reuses the same invitation and renews it for 48 hours.`, [
      { text: "Keep invitation", style: "cancel" }, { text: "Send again", onPress: () => inviteMutation.mutate(command) },
    ]);
  };
  const shareInvitation = async (invitation: MobileOrganizationInvitation) => {
    try { await Share.share({ message: `Join ${organization?.name ?? "our team"} on ShowPilot: ${SHOWPILOT_URL}/invite/${encodeURIComponent(invitation.id)}` }); }
    catch (error) { Alert.alert("Link not shared", error instanceof Error ? error.message : "Retry sharing this invitation link."); }
  };
  const cancelMutation = useMutation({
    mutationFn: (invitationId: string) => cancelMobileTeamInvitation({ orgId: organization!.id, invitationId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Invitation not cancelled", error.message),
  });
  const roleMutation = useMutation({
    mutationFn: (input: { memberId: string; role: string }) => updateMobileTeamMemberRole({
      orgId: organization!.id,
      ...input,
    }),
    onSuccess: async () => {
      setEditingMember(null);
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Role not changed", error.message),
  });
  const removeMutation = useMutation({
    mutationFn: (memberId: string) => removeMobileTeamMember({ orgId: organization!.id, memberId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Member not removed", error.message),
  });

  if (organizationPending) return <LoadingView label="Opening team members…" />;
  if (!organization) return <Redirect href="/organizations" />;

  function confirmCancel(invitationId: string, invitationEmail: string) {
    Alert.alert("Cancel invitation?", `${invitationEmail} will no longer be able to use this invite.`, [
      { text: "Keep invitation", style: "cancel" },
      { text: "Cancel invite", style: "destructive", onPress: () => cancelMutation.mutate(invitationId) },
    ]);
  }

  function confirmRoleChange(member: MobileOrganizationMember, role: string) {
    Alert.alert("Change role?", `${member.user.name} will become ${roleLabel(role)}. This changes what they can access and control in this organization.`, [
      { text: "Keep current role", style: "cancel" },
      { text: "Change role", onPress: () => roleMutation.mutate({ memberId: member.id, role }) },
    ]);
  }

  function confirmRemove(memberId: string) {
    const member = memberById.get(memberId);
    Alert.alert(
      "Remove member?",
      `${member?.user.name ?? "This member"} will lose access to this organization and its data.`,
      [
        { text: "Keep member", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => removeMutation.mutate(memberId) },
      ],
    );
  }

  const pendingCount = query.data?.invitations.length ?? 0;
  const currentUserId = query.data?.currentUserId;
  const selectedMember = editingMember;

  const roleChoices = (member: MobileOrganizationMember) => (
    <View accessibilityRole="radiogroup" style={styles.choices}>
      {(query.data?.assignableRoles ?? []).map((role) => (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: member.role === role }}
          key={role}
          disabled={roleMutation.isPending || member.role === role}
          onPress={() => editingMember && confirmRoleChange(editingMember, role)}
          style={[styles.radioCard, member.role === role && styles.radioCardActive]}
        >
          <View style={[styles.radio, member.role === role && styles.radioOn]}>{member.role === role ? <View style={styles.radioDot} /> : null}</View>
          <View style={styles.flex}>
            <Text style={styles.choiceTitle}>{roleLabel(role)}</Text>
            <Text style={styles.choiceDescription}>{roleDetails[role]?.description ?? "Organization role"}</Text>
          </View>
          {roleMutation.isPending && roleMutation.variables?.role === role ? <ActivityIndicator color={colors.textMuted} /> : null}
        </Pressable>
      ))}
    </View>
  );

  const memberPanel = (member: MobileOrganizationMember) => (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>CHANGE MEMBER ROLE</Text>
      <Text style={styles.panelTitle}>{member.user.name}</Text>
      <Text style={styles.memberMeta}>{member.user.email} · Owner is never offered as a role.</Text>
      {roleChoices(member)}
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${member.user.name}`} disabled={removeMutation.isPending} onPress={() => confirmRemove(member.id)} style={styles.ghost}>
        <Text style={styles.ghostDanger}>Remove from workspace</Text>
      </Pressable>
    </View>
  );

  const list = (
    <FlatList
      style={split ? styles.listColumn : styles.listPhone}
      contentContainerStyle={styles.list}
      data={query.data?.members ?? []}
      initialNumToRender={12}
      keyExtractor={(member) => member.id}
      ListHeaderComponent={(
        <View style={styles.headerContent}>
          <Text style={styles.intro}>Invite sign-in users, assign their base role, or remove their workspace access.</Text>
          {query.isPending ? <ActivityIndicator color={colors.textMuted} /> : null}
          {query.error ? <View><FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText><AppButton label="Retry team refresh" variant="secondary" onPress={() => void query.refetch()} /></View> : null}
          {unfinished && <View style={styles.notice}>
            {unfinished.status === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.memberMeta}>{`The invitation request was not confirmed. ${unfinished.error instanceof Error ? unfinished.error.message : "Retry the same request to check its result."}`}</FailureText>}
            {unfinished.status === "error" && unfinished.command.success && <AppButton label="Retry invitation request" variant="secondary" onPress={() => { if (unfinished.command.success) inviteMutation.mutate(unfinished.command.data); }} />}
            {unfinished.status === "error" && <AppButton label="Review stored invitations" variant="secondary" onPress={reviewInvitation} />}
          </View>}
          {pendingCount > 0 ? (
            <View style={styles.pendingSection}>
              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>PENDING INVITATIONS · {pendingCount}</Text>
              </View>
              {query.data?.invitations.map((invitation) => (
                <View key={invitation.id} style={styles.invitation}>
                  <View style={styles.invitationTop}>
                    <View style={styles.tile}><Mail color={colors.textMuted} size={17} /></View>
                    <View style={styles.flex}>
                      <Text numberOfLines={1} style={styles.memberName}>{invitation.email}</Text>
                      <Text style={styles.memberMeta}>{roleLabel(invitation.role ?? "member")} · Expires {formatDate(invitation.expiresAt)} · {invitationStatusText(invitation)}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Cancel invitation for ${invitation.email}`} disabled={cancelMutation.isPending || invitationLocked} hitSlop={6} onPress={() => confirmCancel(invitation.id, invitation.email)} style={styles.smallGhost}>
                      <Text style={styles.ghostText}>Cancel invite</Text>
                    </Pressable>
                  </View>
                  <View style={styles.invitationActions}>
                    <Pressable accessibilityRole="button" onPress={() => void shareInvitation(invitation)} style={styles.smallGhost}><Text style={styles.ghostText}>Share link</Text></Pressable>
                    {invitation.delivery.retryable && invitation.delivery.id ? <Pressable accessibilityRole="button" disabled={invitationLocked} onPress={() => { if (invitation.delivery.id) inviteMutation.mutate({ kind: "retry", orgId: organization.id, invitationId: invitation.id, deliveryId: invitation.delivery.id }); }} style={styles.smallGhost}><Text style={styles.ghostText}>Retry email</Text></Pressable> : null}
                    <Pressable accessibilityRole="button" disabled={invitationLocked || invitation.delivery.state === "sending"} onPress={() => sendAgain(invitation)} style={styles.smallGhost}><Text style={styles.ghostText}>Send again</Text></Pressable>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>MEMBERS · {query.data?.members.length ?? 0}</Text>
          </View>
        </View>
      )}
      ListEmptyComponent={query.data && !query.isPending ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No members found</Text>
          <Text style={styles.memberMeta}>Invite the people who need to sign in to this workspace.</Text>
        </View>
      ) : null}
      maxToRenderPerBatch={12}
      onRefresh={() => void query.refetch()}
      refreshing={query.isRefetching}
      renderItem={({ item: member }) => {
        const avatar = resolveMobileAvatarUrl(member.user.image);
        const isOwner = member.role === "owner";
        const active = split && selectedMember?.id === member.id;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${member.user.name}, ${roleLabel(member.role)}${isOwner ? "" : ". Change role or remove"}`}
            accessibilityState={{ selected: active, disabled: isOwner }}
            disabled={isOwner}
            onPress={() => setEditingMember(member)}
            style={({ pressed }) => [styles.memberRow, active && styles.memberRowActive, pressed && styles.pressed]}
          >
            {active ? <View style={styles.rule} /> : null}
            {avatar ? <Image source={{ uri: avatar }} style={styles.avatar} /> : (
              <View style={styles.avatar}><Text style={styles.avatarText}>{initials(member.user.name)}</Text></View>
            )}
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.memberName}>{member.user.name}</Text>
              <Text numberOfLines={1} style={styles.memberMeta}>{member.user.email}{member.userId === currentUserId ? " · You" : ""}</Text>
            </View>
            <AppTag label={roleLabel(member.role)} tone={isOwner ? "strong" : "neutral"} />
          </Pressable>
        );
      }}
      windowSize={7}
    />
  );

  return (
    <Page
      backTo="/operations"
      backLabel="Back to More"
      eyebrow="TEAM CONTROL"
      title="Workspace members"
      scroll={false}
      maxWidth={split ? 2000 : undefined}
      action={(
        <Pressable accessibilityRole="button" accessibilityLabel="Invite a member" onPress={() => setInviteOpen(true)} style={({ pressed }) => [styles.inviteButton, pressed && styles.pressed]}>
          <Text style={styles.inviteButtonText}>Invite</Text>
        </Pressable>
      )}
    >
      {split ? (
        <View style={styles.split}>
          {list}
          <ScrollView style={styles.flex} contentContainerStyle={styles.paneScroll}>
            {selectedMember && selectedMember.role !== "owner" ? memberPanel(selectedMember) : <Text style={styles.intro}>Choose a member to change their role or remove them.</Text>}
          </ScrollView>
        </View>
      ) : list}

      <AppSheet
        visible={inviteOpen}
        title="Invite a member"
        body="Create an invitation and check its email status."
        onClose={() => setInviteOpen(false)}
        footer={<>
          <AppButton label="Cancel" variant="secondary" onPress={() => setInviteOpen(false)} />
          <AppButton
            label="Create invitation"
            loading={inviteMutation.isPending}
            disabled={invitationLocked || !email.trim() || !inviteRole}
            onPress={() => inviteMutation.mutate({ kind: "invite", orgId: organization.id, email: email.trim().toLowerCase(), role: inviteRole, requestId: createLocalRequestUuid() })}
          />
        </>}
      >
        {unfinished && <View>{unfinished.status === "pending" ? <QuietActivity /> : <FailureText accessibilityRole="alert" style={styles.error}>{"This invitation needs attention."}</FailureText>}
          {unfinished.status === "error" && unfinished.command.success && <AppButton label="Retry invitation request" variant="secondary" onPress={() => { if (unfinished.command.success) inviteMutation.mutate(unfinished.command.data); }} />}
        </View>}
        <Text style={styles.fieldLabel}>Member email</Text>
        <TextInput
          accessibilityLabel="Member email"
          autoCapitalize="none"
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          editable={!invitationLocked}
          onChangeText={setEmail}
          placeholder="team@example.com"
          placeholderTextColor={colors.textFaint}
          style={styles.input}
          value={email}
        />
        <Text style={styles.sectionTitle}>ROLE</Text>
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {(query.data?.assignableRoles ?? []).map((role) => (
            <Pressable key={role} accessibilityRole="radio" accessibilityState={{ checked: inviteRole === role }} disabled={invitationLocked} onPress={() => setInviteRole(role)} style={[styles.radioCard, inviteRole === role && styles.radioCardActive]}>
              <View style={[styles.radio, inviteRole === role && styles.radioOn]}>{inviteRole === role ? <View style={styles.radioDot} /> : null}</View>
              <View style={styles.flex}>
                <Text style={styles.choiceTitle}>{roleLabel(role)}</Text>
                <Text style={styles.choiceDescription}>{roleDetails[role]?.description ?? "Organization role"}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </AppSheet>

      <AppSheet visible={!split && Boolean(editingMember)} title="Change member role" body={editingMember ? `${editingMember.user.name} · ${editingMember.user.email}` : undefined} onClose={() => setEditingMember(null)} dismissable={!roleMutation.isPending}>
        {editingMember ? roleChoices(editingMember) : null}
        {editingMember ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${editingMember.user.name}`} disabled={removeMutation.isPending} onPress={() => { const target = editingMember; setEditingMember(null); confirmRemove(target.id); }} style={styles.ghost}><Text style={styles.ghostDanger}>Remove from workspace</Text></Pressable> : null}
      </AppSheet>
    </Page>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.7 },
  listPhone: { flex: 1, marginHorizontal: -spacing.medium },
  listColumn: { width: 470, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.borderSoft },
  list: { paddingBottom: spacing.large },
  headerContent: { gap: spacing.medium, paddingHorizontal: spacing.medium, paddingBottom: 4 },
  intro: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21 },
  inviteButton: { minHeight: 44, flexDirection: "row", alignItems: "center", borderRadius: radii.medium, backgroundColor: colors.amber, paddingHorizontal: 18 },
  inviteButtonText: { color: colors.black, fontFamily, fontSize: 15, fontWeight: "700" },
  notice: { gap: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  pendingSection: { gap: 4 },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  sectionTitle: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  invitation: { gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingVertical: 10 },
  invitationTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  invitationActions: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingLeft: 48 },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  memberRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 8 },
  memberRowActive: { backgroundColor: colors.panel },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  avatar: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.panel },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  memberName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  memberMeta: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  smallGhost: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  ghost: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  ghostText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  ghostDanger: { color: colors.red, fontFamily, fontSize: 15, fontWeight: "500" },
  emptyCard: { alignItems: "center", gap: 6, margin: spacing.medium, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  emptyTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  error: { color: colors.red, fontFamily, fontSize: 13, textAlign: "center" },
  split: { flex: 1, flexDirection: "row", marginHorizontal: -spacing.medium },
  paneScroll: { padding: spacing.large },
  panel: { gap: 12 },
  panelTitle: { color: colors.text, fontFamily, fontSize: 24, fontWeight: "700" },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  input: { minHeight: 48, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stage, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 12 },
  choices: { gap: 8 },
  radioCard: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
  radioCardActive: { borderColor: colors.text, backgroundColor: colors.panel },
  radio: { width: 22, height: 22, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: 1.5, borderColor: colors.border },
  radioOn: { borderColor: colors.text },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.text },
  choiceTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  choiceDescription: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
}));
