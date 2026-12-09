import { FailureText } from "@/components/failure-text";
import { ScheduleProviderSheet } from "@/components/schedule-provider-sheet";
import { useScheduleProviderDraft } from "@/hooks/use-schedule-provider";
import { usePersonalResponses } from "@/hooks/use-personal-responses";
import { PersonalResponseProgress } from "@/components/personal-response-progress";
import type { ResponseSelection } from "@/lib/personal-response-recovery";
import { ShowManagementSheet } from "@/components/show-management-sheet";
import { useShowManagementDrafts } from "@/hooks/use-show-management";
import { showDraftFromSnapshot, type ShowManagementDraft } from "@/lib/show-management-recovery";
import { ShowCreationSheet } from "@/components/show-creation-sheet";
import { useShowCreationDrafts } from "@/hooks/use-show-creation";
import type { ShowCreationDraft } from "@/lib/show-creation-recovery";
import { useTeamDrafts } from "@/hooks/use-mobile-team";
import type { TeamDraft } from "@/lib/team-recovery";
import { useAssignmentDrafts } from "@/hooks/use-mobile-assignment";
import type { AssignmentDraft } from "@/lib/assignment-recovery";
import { AppButton } from "@/components/app-button";
import { useMobileCopy } from "@/hooks/use-mobile-copy";
import { ScheduleCopyProgress } from "@/components/schedule-copy-progress";
import type { CopyTeamSelection } from "@/lib/copy-recovery";
import { useMobileReminders, reminderSlot } from "@/hooks/use-mobile-reminders";
import { ScheduleReminderProgress } from "@/components/schedule-reminder-progress";
import type { ReminderTarget } from "@/lib/reminder-recovery";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Boxes from "lucide-react-native/icons/boxes";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import CircleCheck from "lucide-react-native/icons/circle-check";
import Bell from "lucide-react-native/icons/bell";
import Copy from "lucide-react-native/icons/copy";
import Pencil from "lucide-react-native/icons/pencil";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import Trash2 from "lucide-react-native/icons/trash-2";
import UserPlus from "lucide-react-native/icons/user-plus";
import UsersRound from "lucide-react-native/icons/users-round";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Clock3 from "lucide-react-native/icons/clock-3";
import MapPin from "lucide-react-native/icons/map-pin";
import Plus from "lucide-react-native/icons/plus";
import Settings2 from "lucide-react-native/icons/settings-2";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Alert, FlatList, useWindowDimensions, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  ScheduleAssignmentSheet,
  ScheduleInventorySheet,
  ScheduleTeamSheet,
} from "@/components/schedule-sheets";
import { Page } from "@/components/page";
import { LoadingView } from "@/components/loading-view";
import { authClient } from "@/lib/auth-client";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import {
  commandMobileInventory,
  commandMobileAssignment,
  readMobileAssignment,
  copyMobileScheduleTeam,
  getMobileSchedule,
  sendMobileScheduleReminders,
  respondToMobileAssignment,
  type MobileSchedule,
} from "@/lib/mobile-api";
import { formatServiceTime, getServiceDateForTimeZone, isServiceDate, serviceWallTimeInput } from "@/lib/service-time";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

type Service = MobileSchedule["services"][number];
type Assignment = MobileSchedule["assignments"][number];
type EditorState =
  | { kind: "showManagement"; initial: ShowManagementDraft }
  | { kind: "createShow"; initial: ShowCreationDraft }
  | { kind: "assignment"; initial: AssignmentDraft }
  | { kind: "team"; initial: TeamDraft }
  | { kind: "provider" }
  | { kind: "inventory" }
  | null;

function shiftServiceDate(date: string, days: number) {
  const parsed = new Date(`${date}T12:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export default function ScheduleScreen() {
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  if (organizationPending || sessionPending) return <LoadingView label="Opening schedule…" />;
  if (!organization || !session) return <Redirect href="/organizations" />;
  return <ScheduleWorkspace key={`${session.user.id}:${organization.id}`} orgId={organization.id} userId={session.user.id} />;
}
function ScheduleWorkspace({ orgId, userId }: { orgId: string; userId: string }) {
  const { data: session } = authClient.useSession();
  const { colors } = useAppTheme();
  const styles = useStyles();
  const params = useLocalSearchParams<{ date?: string; assignment?: string }>();
  const list = useRef<FlatList<Service>>(null);
  const { width, fontScale } = useWindowDimensions();
  const narrowHeader = width / fontScale < 400;
  const queryClient = useQueryClient();
  const assignmentDrafts = useAssignmentDrafts({ orgId, userId });
  const showManagementDrafts = useShowManagementDrafts({ orgId, userId });
  const showDrafts = useShowCreationDrafts({ orgId, userId });
  const teamDrafts = useTeamDrafts({ orgId, userId });
  const providerDraft = useScheduleProviderDraft({ orgId, userId });
  const [editor, setEditor] = useState<EditorState>(null);
  const [managing, setManaging] = useState(false);
  const [copyConfirmation, setCopyConfirmation] = useState<{ selection: CopyTeamSelection; label: string; count: number; again: boolean } | null>(null);
  const requestedDate = isServiceDate(params.date) ? params.date : undefined;
  const requestedAssignmentId = typeof params.assignment === "string" && params.assignment.length > 0 && params.assignment.length <= 64 ? params.assignment : undefined;
  const [selectedDate, setSelectedDate] = useState<string | undefined>(requestedDate);
  const [dateInput, setDateInput] = useState(requestedDate ?? "");
  const pollingInterval = useScreenPollingInterval(15_000);
  useEffect(() => { if (pollingInterval === false) setCopyConfirmation(null); }, [pollingInterval]);
  useEffect(() => {
    setSelectedDate(requestedDate);
    setDateInput(requestedDate ?? "");
  }, [requestedDate]);
  const query = useQuery({
    queryKey: ["mobile-schedule", orgId, selectedDate, requestedAssignmentId],
    queryFn: () => getMobileSchedule(orgId, { serviceDate: selectedDate, assignmentId: requestedAssignmentId }),
    enabled: Boolean(orgId),
    refetchInterval: pollingInterval,
  });
  const schedule = query.data;
  const focusedShowId = schedule?.assignments.find((assignment) => assignment.id === requestedAssignmentId)?.showId;
  const services = useMemo(() => {
    const rows = schedule?.services ?? [];
    if (!focusedShowId) return rows;
    return [...rows].sort((left, right) => Number(right.id === focusedShowId) - Number(left.id === focusedShowId));
  }, [focusedShowId, schedule?.services]);

  const reminders = useMobileReminders({ orgId, userId }, {
    enabled: pollingInterval !== false,
    send: sendMobileScheduleReminders,
    refresh: async (signal) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile-schedule", orgId] }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] }, { throwOnError: true }),
      ]);
      if (signal.aborted) throw new Error("Reminder view closed.");
    },
  });
  function startReminder(target: ReminderTarget, label: string) {
    reminders.start(target, label);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }
  const canSendReminder = (target: ReminderTarget) => Boolean(schedule?.canManage && schedule.provider.type === "native" && schedule.assignments.some(assignment =>
    (target.kind === "show" ? assignment.showId === target.id : assignment.id === target.id) && assignment.status === "assigned" && assignment.crewMemberId && assignment.responseWindow.status === "open"));

  function openShowManagement(service: Service, mode: "edit" | "delete") {
    setEditor({ kind: "showManagement", initial: showDraftFromSnapshot(mode, service, schedule?.timeZone ?? "UTC") });
  }

  function openShowCreation(inventoryId?: string) {
    const item = schedule?.inventory.find(item => item.id === inventoryId);
    const timeZone = schedule?.timeZone ?? "UTC";
    setEditor({ kind: "createShow", initial: showDrafts[0] ?? {
      serviceDate: selectedDate ?? getServiceDateForTimeZone(timeZone), timeZone,
      name: item?.name ?? "", startTime: item?.defaultStartTime ?? "", callTime: "", location: item?.location ?? "",
      source: item ? { kind: "inventory", id: item.id, name: item.name } : { kind: "blank" },
    } });
  }

  function openAssignment(service: Service, assignment: Assignment | null, remove = false) {
    const timeZone = schedule?.timeZone ?? "UTC";
    const initial: AssignmentDraft = {
      editorId: assignment ? `${remove ? "delete" : "edit"}:${assignment.id}` : `create:${service.id}`,
      mode: remove ? "delete" : assignment ? "edit" : "create",
      showName: service.name || "Untitled show",
      fields: { showId: service.id, serviceDate: service.serviceDate, timeZone,
        role: assignment?.role ?? "", department: assignment?.department ?? "Production", crewMemberId: assignment?.crewMemberId ?? null,
        callTime: assignment?.callTime ? /^([01]\d|2[0-3]):[0-5]\d$/.test(assignment.callTime) ? assignment.callTime : serviceWallTimeInput(assignment.callTime, timeZone) : "",
        notes: assignment?.notes ?? "" },
      base: assignment ? { id: assignment.id, revision: assignment.revision ?? null, status: assignment.status, crewMemberId: assignment.crewMemberId, responseNote: assignment.responseNote } : null,
    };
    setEditor({ kind: "assignment", initial });
  }

  function openTeam(service: Service) {
    setEditor({ kind: "team", initial: { showId: service.id, serviceDate: service.serviceDate, showName: service.name || "Untitled show", timeZone: schedule?.timeZone ?? "UTC", department: "", rows: [] } });
  }

  const copies = useMobileCopy({ orgId, userId }, {
    enabled: pollingInterval !== false,
    send: copyMobileScheduleTeam,
    refresh: async signal => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile-schedule", orgId] }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] }, { throwOnError: true }),
      ]);
      if (signal.aborted) throw new Error("Copy view closed.");
    },
  });
  function canCopyAgain(selection: CopyTeamSelection) {
    const target = schedule?.services.find(service => service.id === selection.showId && service.serviceDate === selection.serviceDate);
    const source = schedule?.services.find(service => service.id === selection.copyFromShowId && service.serviceDate === selection.copyFrom);
    return Boolean(schedule?.canManage && schedule.provider.type === "native" && target && source && target.crewTotal === 0 && source.crewTotal > 0 && !["running", "paused"].includes(target.status));
  }
  function copyTeam(service: Service, source: Service) {
    const selection = { showId: service.id, serviceDate: service.serviceDate, copyFromShowId: source.id, copyFrom: source.serviceDate };
    const label = `${source.name || "Previous show"} (${source.serviceDate}) → ${service.name || "This show"} (${service.serviceDate})`;
    setCopyConfirmation({ selection, label, count: source.crewTotal, again: false });
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }
  function copyAgain(slot: string) {
    const attempt = copies.work[slot];
    if (!attempt || !canCopyAgain(attempt.command)) return;
    const source = schedule?.services.find(service => service.id === attempt.command.copyFromShowId);
    setCopyConfirmation({ selection: attempt.command, label: attempt.label, count: source?.crewTotal ?? 0, again: true });
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }

  const responses = usePersonalResponses({ orgId, userId }, {
    enabled: pollingInterval !== false,
    send: respondToMobileAssignment,
    refresh: async signal => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile-schedule", orgId] }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap", userId, orgId] }, { throwOnError: true }),
      ]);
      if (signal.aborted) throw new Error("Response refresh cancelled.");
    },
  });
  function responseSelection(assignment: Assignment): ResponseSelection | null {
    if (!assignment.canRespond || !assignment.revision) return null;
    const showName = schedule?.services.find(show => show.id === assignment.showId)?.name;
    return { assignmentId: assignment.id, expectedRevision: assignment.revision, reviewedVersion: assignment.responseVersion,
      label: `${assignment.role} · ${showName || "Show"} (${assignment.serviceDate})${assignment.callTime ? ` · Call ${assignment.callTime}` : ""}` };
  }
  function respond(assignment: Assignment, response: "confirmed" | "declined") {
    const selection = responseSelection(assignment);
    if (!selection) return;
    if (response === "confirmed") responses.accept(selection); else responses.decline(selection);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }

  const canManage = Boolean(schedule?.canManage);
  const canManageAssignments = canManage && schedule?.provider.type === "native";
  const myEmail = session?.user.email?.toLowerCase() ?? null;
  const timeZone = schedule?.timeZone ?? "UTC";
  const split = width >= SPLIT_MIN_WIDTH;
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const selectedService = services.find((service) => service.id === selectedServiceId) ?? services[0] ?? null;
  function browse(date: string | undefined) {
    setSelectedDate(date);
    setDateInput(date ?? "");
    router.replace(date ? { pathname: "/schedule", params: { date } } : "/schedule");
  }
  const pageAction = (
    <View style={styles.pageActions}>
      {schedule?.canViewFull ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Show inventory" onPress={() => setEditor({ kind: "inventory" })} style={styles.secondaryAction}><Boxes color={colors.textMuted} size={18} /></Pressable>
      ) : null}
      {canManage ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Schedule settings" onPress={() => setEditor({ kind: "provider" })} style={styles.secondaryAction}><Settings2 color={colors.textMuted} size={18} /></Pressable>
      ) : null}
      {canManage && !managing ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Manage schedule" onPress={() => setManaging(true)} style={styles.secondaryAction}><SlidersHorizontal color={colors.textMuted} size={18} /></Pressable>
      ) : null}
      {canManage ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Create show" onPress={() => openShowCreation()} style={styles.addButton}><Plus color={colors.black} size={20} /></Pressable>
      ) : null}
    </View>
  );

  /** Manage mode (schedule:manage): the show's actions as one row of buttons. */
  function serviceActions(service: Service, index: number): ManageAction[] {
    const assignments = (schedule?.assignments ?? []).filter((assignment) => assignment.showId === service.id);
    const previousWithTeam = [...services.slice(0, index)].reverse().find((candidate) => candidate.crewTotal > 0);
    const reminderTarget = { kind: "show", id: service.id } as const;
    const actions: ManageAction[] = [{ label: "Edit", icon: Pencil, a11y: `Edit ${service.name || "show"}`, onPress: () => openShowManagement(service, "edit") }];
    if (canManageAssignments) {
      actions.push({ label: "Position", icon: UserPlus, a11y: "Add a position", onPress: () => openAssignment(service, null) });
      actions.push({ label: "Team", icon: UsersRound, a11y: "Build a team", onPress: () => openTeam(service) });
      if (assignments.length === 0 && previousWithTeam && !copies.work[service.id]) actions.push({ label: "Copy last team", icon: Copy, onPress: () => copyTeam(service, previousWithTeam) });
      if (canSendReminder(reminderTarget) && !reminders.work[reminderSlot(reminderTarget)]) actions.push({ label: "Remind", icon: Bell, a11y: "Remind everyone awaiting", onPress: () => startReminder(reminderTarget, `Reminders for ${service.name || "this show"}`) });
    }
    actions.push({ label: "Delete", icon: Trash2, a11y: `Delete ${service.name || "show"}`, danger: true, onPress: () => openShowManagement(service, "delete") });
    return actions;
  }

  /** Manage mode: Edit / Resend / Remove under each person or open position. */
  function assignmentActions(service: Service, assignment: Assignment): ManageAction[] {
    const target = { kind: "assignment", id: assignment.id } as const;
    const who = assignment.crewName ? `${assignment.crewName}, ${assignment.role}` : assignment.role;
    const actions: ManageAction[] = [{ label: "Edit", icon: Pencil, a11y: `Edit position ${who}`, onPress: () => openAssignment(service, assignment) }];
    if (canSendReminder(target) && !reminders.work[reminderSlot(target)]) actions.push({ label: "Resend", icon: Bell, a11y: `Resend invitation to ${who}`, onPress: () => startReminder(target, `${assignment.role} · ${assignment.crewName ?? "Crew"}`) });
    actions.push({ label: "Remove", icon: Trash2, a11y: `Remove position ${who}`, danger: true, onPress: () => openAssignment(service, assignment, true) });
    return actions;
  }

  const renderSection = (service: Service, index: number) => (
    <ServiceSection
      key={service.id}
      service={service}
      assignments={(schedule?.assignments ?? []).filter((assignment) => assignment.showId === service.id)}
      timeZone={timeZone}
      myEmail={myEmail}
      focused={focusedShowId === service.id}
      focusedAssignmentId={requestedAssignmentId}
      canManage={canManage}
      canManageAssignments={canManageAssignments}
      pending={(assignment) => pollingInterval === false || responses.blocked(assignment.id) || !assignment.revision}
      onRespond={respond}
      managing={managing}
      serviceActions={serviceActions(service, index)}
      assignmentActions={(assignment) => assignmentActions(service, assignment)}
    />
  );

  const manageBar = managing && canManage ? (
    <View style={styles.manageBar}>
      <SlidersHorizontal color={colors.textMuted} size={16} />
      <Text style={styles.manageLabel}>MANAGE · SCHEDULE:MANAGE</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Done managing" onPress={() => setManaging(false)} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
    </View>
  ) : null;

  const header = (
    <View style={styles.listHeader}>
      {manageBar}
      {schedule?.canViewFull ? (
        <View style={styles.dateBrowser}><Pressable accessibilityLabel="Previous day" disabled={!selectedDate} onPress={() => selectedDate && browse(shiftServiceDate(selectedDate, -1))} style={styles.dateArrow}><ChevronLeft color={selectedDate ? colors.textMuted : colors.textFaint} size={18} /></Pressable><TextInput accessibilityLabel="Schedule date" autoCapitalize="none" keyboardType="numbers-and-punctuation" maxLength={10} onChangeText={setDateInput} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textFaint} style={styles.dateInput} value={dateInput} /><Pressable accessibilityRole="button" onPress={() => isServiceDate(dateInput) ? browse(dateInput) : Alert.alert("Invalid date", "Enter the date as YYYY-MM-DD.")} style={styles.dateGo}><Text style={styles.dateGoText}>Go</Text></Pressable><Pressable accessibilityLabel="Next day" disabled={!selectedDate} onPress={() => selectedDate && browse(shiftServiceDate(selectedDate, 1))} style={styles.dateArrow}><ChevronRight color={selectedDate ? colors.textMuted : colors.textFaint} size={18} /></Pressable><Pressable accessibilityRole="button" onPress={() => browse(undefined)} style={styles.rangeButton}><Text style={styles.rangeButtonText}>Range</Text></Pressable></View>
      ) : null}
      {providerDraft ? <AppButton label="Resume source change" variant="secondary" onPress={() => setEditor({ kind: "provider" })} /> : null}
      {schedule && schedule.provider.type !== "native" ? (
        <>
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(schedule.provider.url).catch(() => Alert.alert("Could not open scheduling platform"))} style={styles.provider}><CalendarClock color={colors.text} size={18} /><View style={styles.providerCopy}><Text style={styles.providerTitle}>{schedule.provider.label || schedule.provider.type}</Text><Text numberOfLines={1} style={styles.providerUrl}>{schedule.provider.url}</Text></View><ChevronRight color={colors.textFaint} size={17} /></Pressable>
          <Text style={styles.quiet}>The crew plan for this workspace is kept in the linked platform. Open it to respond.</Text>
        </>
      ) : null}
      {copyConfirmation ? <View style={styles.copyConfirmation}>
        <Text style={styles.copyTitle}>Copy team and send invitations?</Text>
        <Text style={styles.copyMessage}>{copyConfirmation.label}</Text>
        <Text style={styles.copyMessage}>{copyConfirmation.count} positions will be copied. New invitations will be sent for assigned positions.{copyConfirmation.again ? " Earlier invitations may already have arrived." : ""}</Text>
        {!canCopyAgain(copyConfirmation.selection) ? <FailureText accessibilityRole="alert" style={styles.error}>The show selection changed or the destination is not empty and stopped. Cancel and review the schedule.</FailureText> : null}
        <AppButton disabled={!canCopyAgain(copyConfirmation.selection)} label="Copy and invite" onPress={() => {
          if (!canCopyAgain(copyConfirmation.selection)) return;
          if (copyConfirmation.again) copies.another(copyConfirmation.selection.showId);
          else copies.start(copyConfirmation.selection, copyConfirmation.label);
          setCopyConfirmation(null);
        }} />
        <AppButton variant="secondary" label="Cancel team copy" onPress={() => setCopyConfirmation(null)} />
      </View> : null}
      {/* Each progress list renders an empty wrapper when idle, which would leave gaps. */}
      {Object.keys(copies.work).length ? <ScheduleCopyProgress copies={copies} canCopyAgain={canCopyAgain} onCopyAgain={copyAgain} /> : null}
      {Object.keys(reminders.work).length ? <ScheduleReminderProgress reminders={reminders} canSendNew={canSendReminder} /> : null}
      {responses.drafts.length || Object.keys(responses.work).length ? <PersonalResponseProgress responses={responses} latest={id => { const row = schedule?.assignments.find(assignment => assignment.id === id); return row ? responseSelection(row) : null; }} /> : null}
      {showManagementDrafts.map(draft => <AppButton key={draft.showId} variant="secondary" label={`Resume ${draft.mode === "delete" ? "show deletion" : "show edit"}: ${draft.base.name || "Untitled show"} (${draft.base.serviceDate})`} onPress={() => setEditor({ kind: "showManagement", initial: draft })} />)}
      {showDrafts[0] ? <AppButton variant="secondary" label={`Resume show: ${showDrafts[0].name || "Untitled show"} (${showDrafts[0].serviceDate})`} onPress={() => openShowCreation()} /> : null}
      {teamDrafts.map(draft => <AppButton key={draft.showId} variant="secondary" label={`Resume team: ${draft.department || "New team"} · ${draft.showName} (${draft.serviceDate})`} onPress={() => setEditor({ kind: "team", initial: draft })} />)}
      {assignmentDrafts.map(draft => <AppButton key={draft.editorId} variant="secondary" label={`Resume ${draft.mode === "delete" ? "removal" : "assignment"}: ${draft.fields.role || "New position"} · ${draft.showName} (${draft.fields.serviceDate})`} onPress={() => setEditor({ kind: "assignment", initial: draft })} />) }
      {query.isPending ? <ScheduleSkeleton /> : null}
      {query.error ? (
        <View style={styles.errorCard}><FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText><AppButton variant="secondary" label="Tap to retry" onPress={() => void query.refetch()} /></View>
      ) : null}
    </View>
  );
  const empty = schedule && !query.isPending ? (
    <View style={styles.emptyState}>
      <Text style={styles.empty}>{canManageAssignments ? "No shows are scheduled in this range." : "No crew assignments published."}</Text>
      {canManage ? <AppButton label="Schedule the first show" onPress={() => openShowCreation()} /> : null}
    </View>
  ) : null;

  return (
    <Page action={narrowHeader ? undefined : pageAction} eyebrow="CREW PLAN" title="Schedule" scroll={false} maxWidth={split ? 2000 : undefined}>
      {narrowHeader ? pageAction : null}
      {split ? (
        <View style={styles.split}>
          <FlatList
            style={styles.servicesColumn}
            contentContainerStyle={styles.list}
            data={services}
            keyExtractor={(service) => service.id}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            onRefresh={() => void query.refetch()}
            refreshing={query.isRefetching}
            renderItem={({ item: service }) => (
              <ServiceListRow service={service} timeZone={timeZone} selected={service.id === selectedService?.id} onPress={() => setSelectedServiceId(service.id)} />
            )}
          />
          <ScrollView style={styles.detailColumn} contentContainerStyle={styles.list}>
            {selectedService ? renderSection(selectedService, services.indexOf(selectedService)) : null}
          </ScrollView>
        </View>
      ) : (
        <FlatList ref={list}
          contentContainerStyle={styles.list}
          data={services}
          initialNumToRender={4}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          keyExtractor={(service) => service.id}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          maxToRenderPerBatch={4}
          onRefresh={() => void query.refetch()}
          refreshing={query.isRefetching}
          renderItem={({ item: service, index }) => renderSection(service, index)}
          windowSize={7}
        />
      )}
      {editor?.kind === "showManagement" ? <ShowManagementSheet key={`${userId}:${orgId}:${editor.initial.showId}`} orgId={orgId} userId={userId} initial={editor.initial} onClose={() => setEditor(null)} /> : null}
      {editor?.kind === "createShow" ? <ShowCreationSheet key={`${userId}:${orgId}`} orgId={orgId} userId={userId} initial={editor.initial} inventory={schedule?.inventory} shows={schedule?.services} onClose={() => setEditor(null)} /> : null}
      {editor?.kind === "assignment" ? (
        <ScheduleAssignmentSheet key={`${userId}:${orgId}:${editor.initial.editorId}`} orgId={orgId} userId={userId} active={pollingInterval !== false} initial={editor.initial} crew={schedule?.crew ?? []} onClose={() => setEditor(null)} onCommand={commandMobileAssignment} onRead={readMobileAssignment} onRefresh={async signal => {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["mobile-schedule", orgId] }, { throwOnError: true }),
            queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] }, { throwOnError: true }),
          ]);
          if (signal.aborted) throw new Error("Assignment refresh cancelled.");
        }} />
      ) : null}
      {editor?.kind === "team" ? (
        <ScheduleTeamSheet key={`${userId}:${orgId}:${editor.initial.showId}`} orgId={orgId} userId={userId} initial={editor.initial} active={pollingInterval !== false} crew={schedule?.crew ?? []} onClose={() => setEditor(null)} onCommand={commandMobileAssignment} onRefresh={async signal => {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["mobile-schedule", orgId] }, { throwOnError: true }),
            queryClient.invalidateQueries({ queryKey: ["mobile-bootstrap"] }, { throwOnError: true }),
          ]);
          if (signal.aborted) throw new Error("Team refresh cancelled.");
        }} />
      ) : null}
      {editor?.kind === "provider" ? <ScheduleProviderSheet key={`${userId}:${orgId}`} orgId={orgId} userId={userId} onClose={() => setEditor(null)} /> : null}
      {editor?.kind === "inventory" && schedule ? (
        <ScheduleInventorySheet key={`${userId}:${orgId}`} orgId={orgId} userId={userId} active={pollingInterval !== false} onCommand={commandMobileInventory} onRefresh={async (signal) => {
          await queryClient.invalidateQueries({ queryKey: ["mobile-schedule", orgId] }, { throwOnError: true });
          if (signal.aborted) throw new Error("Inventory refresh cancelled.");
        }} archivedInventory={schedule.archivedInventory} canManage={schedule.canManage} inventory={schedule.inventory} onClose={() => setEditor(null)} onUse={(inventoryId) => openShowCreation(inventoryId)} savedTemplates={schedule.savedTemplates} />
      ) : null}
    </Page>
  );
}

const SPLIT_MIN_WIDTH = 900;

type Status = "confirmed" | "awaiting" | "declined" | "open" | "closed";

function statusOf(assignment: Assignment): Status {
  if (!assignment.crewMemberId) return "open";
  if (assignment.status === "confirmed") return "confirmed";
  if (assignment.status === "declined") return "declined";
  if (assignment.responseWindow.status === "closed") return "closed";
  return "awaiting";
}

const STATUS_LABEL: Record<Status, string> = { confirmed: "Confirmed", awaiting: "Awaiting", declined: "Declined", open: "Open", closed: "Closed" };

function callLabel(callTime: string, timeZone: string) {
  if (!callTime) return null;
  const wall = /^([01]\d|2[0-3]):[0-5]\d$/.test(callTime) ? callTime : serviceWallTimeInput(callTime, timeZone);
  return wall ? `Call ${wall.replace(/^0(\d)/, "$1")}` : null;
}

function dayLabel(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? serviceDate : date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

function tally(rows: Assignment[]) {
  const counts = { confirmed: 0, awaiting: 0, declined: 0, open: 0, closed: 0 };
  for (const row of rows) counts[statusOf(row)] += 1;
  return [
    counts.confirmed ? `${counts.confirmed} confirmed` : null,
    counts.awaiting ? `${counts.awaiting} awaiting` : null,
    counts.declined ? `${counts.declined} declined` : null,
    counts.closed ? `${counts.closed} closed` : null,
    counts.open ? `${counts.open} open` : null,
  ].filter(Boolean).join(" · ");
}

/**
 * One show on the schedule: its card, your own assignment pinned with one-tap Accept,
 * then the crew grouped by department. Person first, no admin clutter on the rows.
 */
function ServiceSection({ service, assignments, timeZone, myEmail, focused, focusedAssignmentId, canManageAssignments, pending, onRespond, managing, serviceActions, assignmentActions }: {
  service: Service;
  assignments: Assignment[];
  timeZone: string;
  myEmail: string | null;
  focused: boolean;
  focusedAssignmentId?: string;
  canManage: boolean;
  canManageAssignments: boolean;
  pending: (assignment: Assignment) => boolean;
  onRespond: (assignment: Assignment, response: "confirmed" | "declined") => void;
  managing: boolean;
  serviceActions: ManageAction[];
  assignmentActions: (assignment: Assignment) => ManageAction[];
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const isMine = (assignment: Assignment) => assignment.canRespond || Boolean(myEmail && assignment.crewEmail?.toLowerCase() === myEmail);
  const mine = assignments.filter(isMine);
  const departments = new Map<string, Assignment[]>();
  for (const assignment of assignments) {
    const key = assignment.department || "Crew";
    departments.set(key, [...(departments.get(key) ?? []), assignment]);
  }
  const starts = service.scheduledStartTime ? `Starts ${formatServiceTime(service.scheduledStartTime, timeZone)}` : null;
  const crewCall = service.scheduledCallTime ? `Crew call ${formatServiceTime(service.scheduledCallTime, timeZone)}` : null;
  return (
    <View style={styles.section}>
      <View style={[styles.serviceCard, focused && styles.focused]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open ${service.name || "show"} rundown`} onPress={() => router.push({ pathname: "/show/[showId]", params: { showId: service.id } })} style={styles.serviceBody}>
          <Text style={styles.serviceTitle}>{service.name || "Untitled show"}</Text>
          <View style={styles.meta}>
            <View style={styles.metaItem}><CalendarDays size={14} color={colors.textFaint} /><Text style={styles.metaText}>{dayLabel(service.serviceDate)}</Text></View>
            {starts || crewCall ? <View style={styles.metaItem}><Clock3 size={14} color={colors.textFaint} /><Text style={styles.metaText}>{[starts, crewCall].filter(Boolean).join(" · ")}</Text></View> : null}
            {service.location ? <View style={styles.metaItem}><MapPin size={14} color={colors.textFaint} /><Text numberOfLines={1} style={styles.metaText}>{service.location}</Text></View> : null}
          </View>
        </Pressable>
      </View>

      {mine.map((assignment) => <YourAssignment key={assignment.id} assignment={assignment} timeZone={timeZone} pending={pending(assignment)} onRespond={(response) => onRespond(assignment, response)} />)}

      {managing ? <ManageActions actions={serviceActions} /> : null}

      {assignments.length === 0 ? (
        <Text style={styles.noAssignments}>{canManageAssignments ? "No positions yet. Add an open position or build a team." : "No crew assignments published."}</Text>
      ) : [...departments].map(([department, rows]) => (
        <View key={department} style={styles.department}>
          <View style={styles.departmentHead}>
            <Text style={styles.departmentName}>{department.toUpperCase()}</Text>
            <Text style={styles.departmentTally}>{tally(rows)}</Text>
          </View>
          {rows.map((assignment) => (
            <View key={assignment.id} style={managing ? styles.managedRow : undefined}>
              <PersonRow
                assignment={assignment}
                timeZone={timeZone}
                you={isMine(assignment)}
                focused={assignment.id === focusedAssignmentId}
              />
              {managing && canManageAssignments ? <ManageActions actions={assignmentActions(assignment)} indent /> : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

type ManageAction = { label: string; icon: ComponentType<{ color: string; size: number }>; a11y?: string; danger?: boolean; onPress: () => void };

function ManageActions({ actions, indent }: { actions: ManageAction[]; indent?: boolean }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  return (
    <View style={[styles.manageRow, indent && styles.manageRowIndent]}>
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.a11y ?? action.label} onPress={action.onPress} style={({ pressed }) => [styles.manageButton, action.danger && styles.manageDanger, pressed && styles.pressed]}>
            <Icon color={action.danger ? colors.red : colors.text} size={16} />
            <Text style={[styles.manageText, action.danger && styles.manageTextDanger]}>{action.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function YourAssignment({ assignment, timeZone, pending, onRespond }: { assignment: Assignment; timeZone: string; pending: boolean; onRespond: (response: "confirmed" | "declined") => void }) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const status = statusOf(assignment);
  const canAnswer = assignment.canRespond && assignment.status === "assigned";
  const tag = canAnswer ? "Awaiting your reply" : STATUS_LABEL[status];
  return (
    <View style={styles.mine} accessibilityLabel={`Your assignment: ${assignment.role}, ${tag}`}>
      <View style={styles.mineHead}>
        <Text style={styles.mineEyebrow}>YOUR ASSIGNMENT</Text>
        <StatusTag status={status} label={tag} />
      </View>
      <Text style={styles.mineRole}>{assignment.role}</Text>
      <Text style={styles.mineMeta}>{[assignment.department, callLabel(assignment.callTime, timeZone)].filter(Boolean).join(" · ")}</Text>
      {assignment.notes ? <Text style={styles.mineNote}>{assignment.notes}</Text> : null}
      {canAnswer ? (
        <>
          <View style={styles.mineActions}>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: pending }} disabled={pending} onPress={() => onRespond("confirmed")} style={({ pressed }) => [styles.accept, pressed && styles.pressed, pending && styles.disabled]}><Text style={styles.acceptText}>Accept</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: pending }} disabled={pending} onPress={() => onRespond("declined")} style={({ pressed }) => [styles.decline, pressed && styles.pressed, pending && styles.disabled]}><Text style={styles.declineText}>Decline</Text></Pressable>
          </View>
          <Text style={styles.quiet}>Accept is one tap. Decline opens an optional note, then Confirm decline.</Text>
        </>
      ) : null}
      {status === "confirmed" ? <View style={styles.accepted}><CircleCheck color={colors.green} size={16} /><Text style={styles.acceptedText}>You accepted.</Text></View> : null}
      {assignment.responseNote ? (
        <View style={styles.responseBox}>
          <Text style={styles.responseLabel}>CREW RESPONSE</Text>
          <Text style={styles.responseText}>{assignment.responseNote}</Text>
        </View>
      ) : null}
      {status === "closed" ? <Text style={styles.quiet}>The response window closed when this show ended.</Text> : null}
    </View>
  );
}

function PersonRow({ assignment, timeZone, you, focused, onPress }: { assignment: Assignment; timeZone: string; you: boolean; focused: boolean; onPress?: () => void }) {
  const styles = useStyles();
  const status = statusOf(assignment);
  const open = status === "open";
  const name = open ? "Open position" : `${assignment.crewName ?? "Crew member"}${you ? " (you)" : ""}`;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={`${name}, ${assignment.role}, ${STATUS_LABEL[status]}`}
      accessibilityHint={onPress ? "Opens edit, resend and remove" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.person, (focused || you) && styles.personHighlight, pressed && styles.pressed]}
    >
      <View style={[styles.avatar, open && styles.avatarOpen]}>{open ? null : <Text style={styles.avatarText}>{initials(assignment.crewName ?? "")}</Text>}</View>
      <View style={styles.personCopy}>
        <Text numberOfLines={1} style={[styles.personName, open && styles.personOpen]}>{name}</Text>
        <Text numberOfLines={1} style={styles.personMeta}>{[assignment.role, callLabel(assignment.callTime, timeZone)].filter(Boolean).join(" · ")}</Text>
        {assignment.responseNote && !you ? <Text numberOfLines={2} style={styles.personNote}>“{assignment.responseNote}”</Text> : null}
      </View>
      <StatusTag status={status} />
    </Pressable>
  );
}

function StatusTag({ status, label }: { status: Status; label?: string }) {
  const styles = useStyles();
  return <Text style={[styles.tag, status === "confirmed" && styles.tagOk, status === "declined" && styles.tagDanger]}>{label ?? STATUS_LABEL[status]}</Text>;
}

function ServiceListRow({ service, timeZone, selected, onPress }: { service: Service; timeZone: string; selected: boolean; onPress: () => void }) {
  const styles = useStyles();
  const total = Math.max(service.crewTotal, 1);
  const confirmed = service.crewConfirmed / total;
  const open = service.crewOpen / total;
  const awaiting = Math.max(0, 1 - confirmed - open);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.serviceRow, selected && styles.serviceRowSelected]}>
      <Text numberOfLines={1} style={styles.serviceRowTitle}>{service.name || "Untitled show"}</Text>
      <Text style={styles.metaText}>{[dayLabel(service.serviceDate), service.scheduledCallTime ? `Call ${formatServiceTime(service.scheduledCallTime, timeZone)}` : null, service.scheduledStartTime ? formatServiceTime(service.scheduledStartTime, timeZone) : null].filter(Boolean).join(" · ")}</Text>
      {service.crewTotal ? (
        <>
          <View style={styles.bar}>
            <View style={[styles.barOk, { flex: confirmed }]} />
            <View style={[styles.barWait, { flex: awaiting }]} />
            <View style={[styles.barOpen, { flex: open }]} />
          </View>
          <Text style={styles.metaText}>{service.crewConfirmed} confirmed · {Math.max(0, service.crewTotal - service.crewConfirmed - service.crewOpen)} awaiting · {service.crewOpen} open</Text>
        </>
      ) : <Text style={styles.metaText}>No crew yet</Text>}
    </Pressable>
  );
}

function ScheduleSkeleton() {
  const styles = useStyles();
  return (
    <View accessibilityLabel="Opening schedule…" style={styles.section}>
      <View style={styles.skeletonCard}><View style={[styles.skeletonBar, { width: "50%" }]} /><View style={[styles.skeletonBar, { width: "80%" }]} /></View>
      <View style={styles.skeletonCard}><View style={[styles.skeletonBar, { width: "40%" }]} /><View style={[styles.skeletonBar, { width: "60%", height: 40 }]} /></View>
      {[0, 1, 2].map((key) => <View key={key} style={styles.skeletonRow}><View style={styles.skeletonDot} /><View style={[styles.skeletonBar, { width: "55%" }]} /></View>)}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  copyConfirmation: { gap: 12, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radii.medium, backgroundColor: colors.panel },
  copyTitle: { color: colors.text, fontFamily, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  copyMessage: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 20 },
  pageActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  addButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.amber },
  secondaryAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  list: { gap: 18, paddingBottom: spacing.large },
  listHeader: { gap: spacing.medium },
  split: { flex: 1, flexDirection: "row", gap: spacing.large },
  servicesColumn: { width: 340, flexGrow: 0 },
  detailColumn: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: colors.borderSoft, paddingLeft: spacing.large },
  dateBrowser: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: 4 },
  dateArrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small },
  dateInput: { minWidth: 94, flex: 1, color: colors.text, fontFamily: "monospace", fontSize: 14, textAlign: "center", paddingHorizontal: 4 },
  dateGo: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel, paddingHorizontal: 12 },
  dateGoText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  rangeButton: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10 },
  rangeButtonText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "600" },
  provider: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: 12 },
  providerCopy: { flex: 1, minWidth: 0, gap: 2 },
  providerTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600", textTransform: "capitalize" },
  providerUrl: { color: colors.textMuted, fontFamily, fontSize: 13 },
  quiet: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 19 },
  errorCard: { gap: 10, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.redBorder, backgroundColor: colors.redSoft, padding: spacing.medium },
  error: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 19 },
  emptyState: { gap: 12, borderRadius: radii.medium, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.45 },

  section: { gap: 12 },
  serviceCard: { flexDirection: "row", alignItems: "flex-start", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised },
  focused: { borderColor: colors.border, backgroundColor: colors.panel },
  serviceBody: { flex: 1, minWidth: 0, gap: 8, padding: spacing.medium },
  serviceTitle: { color: colors.text, fontFamily, fontSize: 18, fontWeight: "700" },
  menuButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center", marginTop: 4, marginRight: 4 },
  manageBar: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 8 },
  manageLabel: { flex: 1, color: colors.textMuted, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  doneButton: { minHeight: 44, justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 16 },
  doneText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  manageRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 8 },
  manageRowIndent: { paddingLeft: 52, paddingTop: 0, paddingBottom: 12 },
  managedRow: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  manageButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 14 },
  manageDanger: { borderColor: colors.redBorder, backgroundColor: colors.redSoft },
  manageText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "500" },
  manageTextDanger: { color: colors.red },
  meta: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  metaText: { flexShrink: 1, color: colors.textMuted, fontFamily, fontSize: 13 },

  mine: { gap: 6, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, padding: spacing.medium },
  mineHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  mineEyebrow: { color: colors.textMuted, fontFamily: "monospace", fontSize: 12, letterSpacing: 1 },
  mineRole: { color: colors.text, fontFamily, fontSize: 18, fontWeight: "700" },
  mineMeta: { color: colors.textMuted, fontFamily, fontSize: 15 },
  mineNote: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 19 },
  mineActions: { flexDirection: "row", gap: 10, marginTop: 8 },
  accept: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.green },
  acceptText: { color: colors.black, fontFamily, fontSize: 16, fontWeight: "700" },
  decline: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised },
  declineText: { color: colors.text, fontFamily, fontSize: 16, fontWeight: "600" },
  accepted: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  acceptedText: { color: colors.green, fontFamily, fontSize: 15, fontWeight: "600" },
  responseBox: { gap: 4, marginTop: 6, borderRadius: radii.small, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: 12 },
  responseLabel: { color: colors.textFaint, fontFamily: "monospace", fontSize: 12, letterSpacing: 1 },
  responseText: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },

  noAssignments: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22, borderRadius: radii.medium, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.medium },
  department: { gap: 0 },
  departmentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 8 },
  departmentName: { color: colors.textMuted, fontFamily: "monospace", fontSize: 12, letterSpacing: 1 },
  departmentTally: { flexShrink: 1, color: colors.textMuted, fontFamily, fontSize: 13, textAlign: "right" },
  person: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft },
  personHighlight: { backgroundColor: colors.stageRaised, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: radii.small },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.panel },
  avatarOpen: { backgroundColor: "transparent", borderWidth: 1, borderStyle: "dashed", borderColor: colors.textFaint },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  personCopy: { flex: 1, minWidth: 0, gap: 2 },
  personName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  personOpen: { color: colors.textMuted, fontWeight: "500" },
  personMeta: { color: colors.textMuted, fontFamily, fontSize: 13 },
  personNote: { color: colors.textMuted, fontFamily, fontSize: 13, fontStyle: "italic" },
  tag: { overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: colors.border, color: colors.text, fontFamily, fontSize: 13, fontWeight: "500", paddingHorizontal: 8, paddingVertical: 3 },
  tagOk: { borderColor: colors.greenBorder, color: colors.green },
  tagDanger: { borderColor: colors.redBorder, color: colors.red },

  serviceRow: { gap: 6, borderRadius: radii.small, padding: 14, borderWidth: 1, borderColor: "transparent" },
  serviceRowSelected: { borderColor: colors.borderSoft, backgroundColor: colors.panel },
  serviceRowTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  bar: { height: 4, flexDirection: "row", gap: 2, marginTop: 4, borderRadius: 2, overflow: "hidden" },
  barOk: { backgroundColor: colors.green },
  barWait: { backgroundColor: colors.textFaint },
  barOpen: { backgroundColor: colors.border },

  skeletonCard: { gap: 10, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: spacing.medium },
  skeletonBar: { height: 12, borderRadius: 4, backgroundColor: colors.panel },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  skeletonDot: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.panel },
}));
