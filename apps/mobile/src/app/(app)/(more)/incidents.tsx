import { FailureText } from "@/components/failure-text";
import { workspaceCopy , isEmojiReaction, QUICK_REACTION_EMOJIS } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/providers/workspace-provider";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Archive from "lucide-react-native/icons/archive";
import MessageCirclePlus from "lucide-react-native/icons/message-circle-plus";
import Search from "lucide-react-native/icons/search";
import X from "lucide-react-native/icons/x";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "@/lib/haptics";
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton } from "@/components/app-button";
import { AppSheet, ConfirmSheet } from "@/components/app-sheet";
import { AppTag, type AppTagTone } from "@/components/app-tag";
import { Page } from "@/components/page";
import { LoadingView } from "@/components/loading-view";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { authClient } from "@/lib/auth-client";
import {
  addMobileIncidentComment,
  commandMobileIncident,
  getMobileIncidents,
  removeMobileIncident,
  reportMobileIncident,
  setMobileIncidentCommentReaction,
  updateMobileIncident,
  type MobileIncidentComment,
  type MobileIncidentReaction,
  type MobileIncidentReactionEmoji,
  type MobileIncidents,
} from "@/lib/mobile-api";
import { getServiceDateForTimeZone } from "@/lib/service-time";
import { createLocalRequestId } from "@/lib/request-id";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

const mono = "monospace";
const categories = ["audio", "video", "lighting", "network", "power", "software", "hardware", "stream", "other"] as const;
const severities = ["low", "medium", "high", "critical"] as const;
type IncidentFilter = "open" | "resolved" | "all";
type MobileIncident = MobileIncidents["incidents"][number];
const reactionEmojis: readonly MobileIncidentReactionEmoji[] = QUICK_REACTION_EMOJIS;

function isIncidentCategory(value: string): value is (typeof categories)[number] {
  return categories.some((category) => category === value.toLowerCase());
}

function isIncidentSeverity(value: string): value is (typeof severities)[number] {
  return severities.some((severity) => severity === value.toLowerCase());
}

const capitalize = (value: string) => value ? value[0].toUpperCase() + value.slice(1) : value;

/** critical/high → danger · medium → warn · low → neutral. */
function severityTone(severity: string): AppTagTone {
  const value = severity.toLowerCase();
  if (value === "critical" || value === "high") return "danger";
  if (value === "medium") return "warn";
  return "neutral";
}

function clockTime(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function dayLabel(serviceDate: string) {
  const date = new Date(`${serviceDate}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? serviceDate : date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

/**
 * Incidents: Open / Resolved / All, each row with severity and status tags. Tapping opens
 * the incident: a sheet on the phone, beside the list on iPad landscape. Report incident is
 * the one yellow; Claim, Assign, Acknowledge and Resolve are neutral.
 */
export default function IncidentsScreen() {
  const workspaceTerms = useWorkspaceTerms();
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const router = useRouter();
  const params = useLocalSearchParams<{ incident?: string }>();
  const focusedIncidentId = typeof params.incident === "string" ? params.incident : null;
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: bootstrap } = useMobileBootstrap();
  const queryClient = useQueryClient();
  const [reporting, setReporting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<IncidentFilter>("open");
  const [search, setSearch] = useState("");
  const [assigningIncident, setAssigningIncident] = useState<MobileIncident | null>(null);
  const [category, setCategory] = useState<(typeof categories)[number]>("audio");
  const [severity, setSeverity] = useState<(typeof severities)[number]>("medium");
  const [description, setDescription] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolving, setResolving] = useState<MobileIncident | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const reportServiceDate = bootstrap?.timeZone
    ? getServiceDateForTimeZone(bootstrap.timeZone)
    : null;
  const pollingInterval = useScreenPollingInterval(20_000);
  const query = useQuery({ queryKey: ["mobile-incidents", organization?.id], queryFn: () => getMobileIncidents(organization!.id), enabled: Boolean(organization?.id), refetchInterval: pollingInterval });
  const mutation = useMutation({
    mutationFn: () => {
      if (editingId) {
        return updateMobileIncident({
          orgId: organization!.id,
          incidentId: editingId,
          category,
          severity,
          description,
        });
      }
      if (!reportServiceDate) throw new Error("ShowPilot is still loading the venue date.");
      return reportMobileIncident({
        orgId: organization!.id,
        category,
        severity,
        description,
        serviceDate: reportServiceDate,
      });
    },
    onSuccess: async () => {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDescription("");
      setReporting(false);
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ["mobile-incidents", organization?.id] });
    },
    onError: (error) => Alert.alert(editingId ? "Incident not saved" : "Incident not reported", error.message),
  });
  const commandMutation = useMutation({
    mutationFn: (input: {
      incidentId: string;
      action: "claim" | "assign" | "unassign" | "acknowledge" | "resolve";
      targetUserId?: string;
    }) => commandMobileIncident({ orgId: organization!.id, ...input }),
    onSuccess: async () => {
      setAssigningIncident(null);
      await queryClient.invalidateQueries({ queryKey: ["mobile-incidents", organization?.id] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Incident not updated", error.message),
  });
  const removeMutation = useMutation({
    mutationFn: (incidentId: string) => removeMobileIncident({ orgId: organization!.id, incidentId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-incidents", organization?.id] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Incident not removed", error.message),
  });
  const commentMutation = useMutation({
    mutationFn: (input: {
      incidentId: string;
      requestId: string;
      body: string;
      parentId?: string | null;
    }) => addMobileIncidentComment({ orgId: organization!.id, ...input }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-incidents", organization?.id] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error) => Alert.alert("Comment not posted", error.message),
  });
  const reactionMutation = useMutation({
    mutationFn: (input: {
      commentId: string;
      emoji: MobileIncidentReactionEmoji;
      active: boolean;
    }) =>
      setMobileIncidentCommentReaction({ orgId: organization!.id, ...input }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mobile-incidents", organization?.id] });
    },
    onError: (error) => Alert.alert("Reaction not saved", error.message),
  });
  const currentUserId = bootstrap?.identity.userId;
  const canAssignOthers = query.data?.canAssignResponders ?? false;
  const visibleIncidents = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (query.data?.incidents ?? []).filter((incident) => {
        if (incident.id !== focusedIncidentId && filter !== "all" && incident.status !== filter) return false;
        return (
          !needle
        || incident.description.toLowerCase().includes(needle)
        || incident.category.toLowerCase().includes(needle)
        || incident.reportedBy.toLowerCase().includes(needle)
        || incident.assignedName.toLowerCase().includes(needle)
        );
      })
      .sort((left, right) => left.id === focusedIncidentId ? -1 : right.id === focusedIncidentId ? 1 : 0,
      );
  }, [filter, focusedIncidentId, query.data?.incidents, search]);

  if (organizationPending) return <LoadingView label="Opening incidents…" />;
  if (!organization) return <Redirect href="/organizations" />;

  function startReport() {
    setEditingId(null);
    setCategory("audio");
    setSeverity("medium");
    setDescription("");
    setReporting(true);
  }

  function startEdit(incident: MobileIncident) {
    setEditingId(incident.id);
    const existingCategory = incident.category.toLowerCase();
    const existingSeverity = incident.severity.toLowerCase();
    setCategory(isIncidentCategory(existingCategory) ? existingCategory : "other");
    setSeverity(isIncidentSeverity(existingSeverity) ? existingSeverity : "medium");
    setDescription(incident.description);
    setReporting(true);
  }

  function confirmResolve(incident: MobileIncident) {
    setResolutionNote("");
    setResolving(incident);
  }

  async function resolve() {
    if (!resolving) return;
    const note = resolutionNote.trim();
    try {
      // A resolution note is posted as an update first, so it sits with the incident's history.
      if (note && query.data?.discussionEnabled) {
        await commentMutation.mutateAsync({ incidentId: resolving.id, requestId: createLocalRequestId(), body: note, parentId: null });
      }
      await commandMutation.mutateAsync({ incidentId: resolving.id, action: "resolve" });
      setResolving(null);
    } catch {
      // Each mutation presents its own actionable error.
    }
  }

  function confirmRemove(incident: MobileIncident) {
    Alert.alert("Delete incident?", "This permanently removes the incident record.", [
      { text: "Keep incident", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => removeMutation.mutate(incident.id) },
    ]);
  }

  const split = width >= 1000 && width > height;
  const counts = {
    open: query.data?.incidents.filter((incident) => incident.status === "open").length ?? 0,
    resolved: query.data?.incidents.filter((incident) => incident.status !== "open").length ?? 0,
    all: query.data?.incidents.length ?? 0,
  };
  const selected = visibleIncidents.find((incident) => incident.id === (selectedId ?? focusedIncidentId))
    ?? (split ? visibleIncidents[0] : undefined)
    ?? null;
  const detailOpen = !split && Boolean(selectedId);

  const detail = (incident: MobileIncident) => {
    const open = incident.status === "open";
    const assignedToMe = incident.assignedTo === currentUserId;
    const canManage = query.data?.canManage ?? false;
    const incidentComments = query.data?.comments.filter((comment) => comment.incidentId === incident.id) ?? [];
    return (
      <View style={styles.detail}>
        <View style={styles.tagRow}>
          <AppTag label={capitalize(incident.severity)} tone={severityTone(incident.severity)} />
          <AppTag label={open ? "Open" : "Resolved"} tone={open ? "strong" : "ok"} />
        </View>
        <Text style={styles.detailEyebrow}>{[incident.category.toUpperCase(), dayLabel(incident.serviceDate).toUpperCase(), clockTime(incident.timestamp)].filter(Boolean).join(" · ")}</Text>
        <Text style={styles.detailTitle}>{incident.description}</Text>
        <Text style={styles.meta}>
          Reported by {incident.reportedBy}{incident.assignedName ? ` · ${assignedToMe ? "Assigned to you" : incident.assignedName}` : " · Unassigned"}{incident.acknowledgedAt ? ` · acknowledged ${clockTime(incident.acknowledgedAt)}` : ""}
        </Text>
        {incident.resolvedBy ? <Text style={styles.meta}>Resolved by {incident.resolvedBy}{incident.resolvedAt ? ` · ${new Date(incident.resolvedAt).toLocaleString()}` : ""}</Text> : null}
        {canManage || canAssignOthers ? (
          <View style={styles.actions}>
            {canManage && open && !incident.assignedTo ? <AppButton label="Claim" variant="secondary" style={styles.action} disabled={commandMutation.isPending} onPress={() => commandMutation.mutate({ incidentId: incident.id, action: "claim" })} /> : null}
            {canManage && open && assignedToMe && !incident.acknowledgedAt ? <AppButton label="Acknowledge" variant="secondary" style={styles.action} disabled={commandMutation.isPending} onPress={() => commandMutation.mutate({ incidentId: incident.id, action: "acknowledge" })} /> : null}
            {canAssignOthers && open && !incident.assignedTo ? <AppButton label="Assign responder" variant="secondary" style={styles.action} onPress={() => setAssigningIncident(incident)} /> : null}
            {canManage && open ? <AppButton label="Resolve" variant="secondary" style={styles.action} onPress={() => confirmResolve(incident)} /> : null}
          </View>
        ) : null}
        {canManage || (canAssignOthers && open && incident.assignedTo) ? (
          <View style={styles.ghostRow}>
            {canAssignOthers && open && incident.assignedTo ? <Ghost label="Reassign" onPress={() => setAssigningIncident(incident)} /> : null}
            {canAssignOthers && open && incident.assignedTo ? <Ghost label="Return to unassigned queue" onPress={() => commandMutation.mutate({ incidentId: incident.id, action: "unassign" })} /> : null}
            {canManage ? <Ghost label="Edit incident" a11y={`Edit ${incident.category} incident`} onPress={() => startEdit(incident)} /> : null}
            {canManage ? <Ghost label="Delete" a11y={`Delete ${incident.category} incident`} danger onPress={() => confirmRemove(incident)} /> : null}
          </View>
        ) : null}
        <IncidentDiscussion
          alwaysOpen
          comments={incidentComments}
          currentUserId={currentUserId}
          enabled={query.data?.discussionEnabled ?? false}
          incident={incident}
          pending={commentMutation.isPending || reactionMutation.isPending}
          reactions={query.data?.reactions ?? []}
          onComment={async (input) => { await commentMutation.mutateAsync(input); }}
          onReaction={async (input) => { await reactionMutation.mutateAsync(input); }}
        />
      </View>
    );
  };

  const list = (
    <FlatList
      automaticallyAdjustKeyboardInsets
      style={split ? styles.listColumn : styles.listPhone}
      contentContainerStyle={styles.list}
      data={visibleIncidents}
      initialNumToRender={10}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      keyExtractor={(incident) => incident.id}
      ListHeaderComponent={
        <View style={styles.listHeader}>
          <View accessibilityRole="tablist" style={styles.segment}>
            {(["open", "resolved", "all"] as const).map((value) => (
              <Pressable accessibilityRole="tab" accessibilityState={{ selected: filter === value }} key={value} onPress={() => setFilter(value)} style={[styles.segmentItem, filter === value && styles.segmentItemActive]}>
                <Text style={[styles.segmentText, filter === value && styles.segmentTextActive]}>{capitalize(value)} <Text style={styles.segmentCount}>{counts[value]}</Text></Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.searchBox}>
            <Search color={colors.textFaint} size={17} />
            <TextInput accessibilityLabel="Search incident history" onChangeText={setSearch} placeholder="Search incidents, reporters, or owners" placeholderTextColor={colors.textFaint} style={styles.searchInput} value={search} />
            {search ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear incident search" hitSlop={8} onPress={() => setSearch("")}><X color={colors.textMuted} size={17} /></Pressable>
            ) : null}
          </View>
          {query.data?.historyEnabled ? (
            <Pressable accessibilityRole="button" onPress={() => router.push("/incidents-history")} style={styles.historyButton}><Archive color={colors.textMuted} size={15} /><Text style={styles.historyButtonText}>Full history</Text></Pressable>
          ) : null}
          {query.isPending ? (
            <ActivityIndicator color={colors.textMuted} />
          ) : null}
          {query.error ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Retry loading incidents" onPress={() => void query.refetch()} style={styles.retryButton}>
              <FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText>
              <Text style={styles.retryText}>Tap to retry</Text>
            </Pressable>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        query.data && !query.isPending ? (
          <Text style={styles.empty}>{search ? "No incidents match this search." : `No ${filter === "all" ? "" : `${filter} `}incidents.`}</Text>
        ) : null
      }
      maxToRenderPerBatch={10}
      onRefresh={() => void query.refetch()}
      refreshing={query.isRefetching}
      renderItem={({ item: incident }) => {
        const open = incident.status === "open";
        const active = split && selected?.id === incident.id;
        const comments = query.data?.comments.filter((comment) => comment.incidentId === incident.id).length ?? incident.commentCount;
        return (
          <Pressable accessibilityRole="button" accessibilityLabel={`${incident.severity} ${incident.category} incident, ${open ? "open" : "resolved"}: ${incident.description}`} accessibilityState={{ selected: active }}
            onPress={() => setSelectedId(incident.id)} style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.pressed]}>
            {active ? <View style={styles.rule} /> : null}
            <View style={styles.rowTop}>
              <AppTag label={capitalize(incident.severity)} tone={severityTone(incident.severity)} />
              <Text numberOfLines={1} style={styles.rowCategory}>{capitalize(incident.category)}</Text>
              <AppTag label={open ? "Open" : "Resolved"} tone={open ? "strong" : "ok"} />
            </View>
            <Text numberOfLines={2} style={styles.rowDescription}>{incident.description}</Text>
            <Text style={styles.meta}>{[`Reported by ${incident.reportedBy}`, clockTime(incident.timestamp), incident.assignedName ? `${incident.assignedName}${incident.acknowledgedAt ? " · acknowledged" : ""}` : "Unassigned", comments ? `${comments} ${comments === 1 ? "comment" : "comments"}` : null].filter(Boolean).join(" · ")}</Text>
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
      eyebrow="OPERATIONS LOG"
      title="Incidents"
      scroll={false}
      maxWidth={split ? 2000 : undefined}
      action={query.data?.canReport ? <AppButton label="Report incident" onPress={startReport} style={styles.headerButton} /> : null}
    >
      {split ? (
        <View style={styles.split}>
          {list}
          <ScrollView style={styles.flex} contentContainerStyle={styles.detailScroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {selected ? detail(selected) : <Text style={styles.empty}>Select an incident to see its details and updates.</Text>}
          </ScrollView>
        </View>
      ) : list}

      <Modal animationType="slide" presentationStyle="pageSheet" visible={detailOpen} onRequestClose={() => setSelectedId(null)}>
        <SafeAreaView edges={["bottom"]} style={styles.modalPage}>
          <View style={styles.modalBar}>
            <Text style={styles.modalEyebrow}>OPERATIONS LOG</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close incident" onPress={() => setSelectedId(null)} style={styles.closeButton}><X color={colors.text} size={22} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.detailScroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {selected ? detail(selected) : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <AppSheet
        visible={reporting}
        title={editingId ? "Edit incident" : "Report what happened"}
        body={editingId ? undefined : `${workspaceCopy("Service date", workspaceTerms)} ${reportServiceDate ? dayLabel(reportServiceDate) : ""}`}
        dismissable={!mutation.isPending}
        onClose={() => { setReporting(false); setEditingId(null); }}
        footer={<>
          <AppButton label="Cancel" variant="secondary" disabled={mutation.isPending} onPress={() => { setReporting(false); setEditingId(null); }} />
          <AppButton label={editingId ? "Save changes" : "Report incident"} loading={mutation.isPending} disabled={mutation.isPending || (!editingId && !reportServiceDate) || description.trim().length < 2} onPress={() => mutation.mutate()} />
        </>}
      >
        <Text style={styles.label}>CATEGORY</Text>
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {categories.map((value) => (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: category === value }} key={value} onPress={() => setCategory(value)} style={[styles.choice, category === value && styles.choiceActive]}><Text style={[styles.choiceText, category === value && styles.choiceTextActive]}>{capitalize(value)}</Text></Pressable>
          ))}
        </View>
        <Text style={styles.label}>SEVERITY</Text>
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {severities.map((value) => (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: severity === value }} key={value} onPress={() => setSeverity(value)} style={[styles.choice, severity === value && styles.choiceActive]}><Text style={[styles.choiceText, severity === value && styles.choiceTextActive]}>{capitalize(value)}</Text></Pressable>
          ))}
        </View>
        <Text style={styles.fieldLabel}>Description</Text>
        <TextInput accessibilityLabel="Incident description" multiline maxLength={2000} value={description} onChangeText={setDescription} placeholder="What failed, what is affected, and what has already been tried?" placeholderTextColor={colors.textFaint} style={styles.input} />
      </AppSheet>

      <ConfirmSheet
        visible={Boolean(resolving)}
        title="Resolve incident?"
        body="This moves the incident into history and records you as the resolver."
        cancelLabel="Keep open"
        confirmLabel="Resolve"
        tone="primary"
        loading={commandMutation.isPending || commentMutation.isPending}
        onCancel={() => setResolving(null)}
        onConfirm={() => void resolve()}
      >
        {query.data?.discussionEnabled ? <>
          <Text style={styles.fieldLabel}>Resolution note</Text>
          <TextInput accessibilityLabel="Resolution note" multiline maxLength={2000} value={resolutionNote} onChangeText={setResolutionNote} placeholder="Add a resolution note or follow-up…" placeholderTextColor={colors.textFaint} style={styles.input} />
        </> : null}
      </ConfirmSheet>

      <AppSheet visible={Boolean(assigningIncident)} title="Assign responder" body="Only people with incident management access appear here." dismissable={!commandMutation.isPending} onClose={() => setAssigningIncident(null)}>
        {assigningIncident?.assignedTo ? (
          <Pressable
            accessibilityRole="button"
            disabled={commandMutation.isPending}
            onPress={() => commandMutation.mutate({ incidentId: assigningIncident.id, action: "unassign" })}
            style={styles.responderChoice}
          >
            <Text style={styles.responderName}>Return to unassigned queue</Text>
            <Text style={styles.responderRole}>Remove the current owner</Text>
          </Pressable>
        ) : null}
        {query.data?.responders.map((responder) => {
          const current = responder.userId === assigningIncident?.assignedTo;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: commandMutation.isPending || current, selected: current }}
              key={responder.userId}
              disabled={commandMutation.isPending || current}
              onPress={() => assigningIncident && commandMutation.mutate({ incidentId: assigningIncident.id, action: "assign", targetUserId: responder.userId })}
              style={[styles.responderChoice, current && styles.responderChoiceActive]}
            >
              <Text style={styles.responderName}>{responder.name}</Text>
              <Text style={styles.responderRole}>{responder.role}{current ? " · Current owner" : ""}</Text>
            </Pressable>
          );
        })}
      </AppSheet>
    </Page>
  );
}

function Ghost({ label, a11y, danger, onPress }: { label: string; a11y?: string; danger?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y ?? label} onPress={onPress} style={({ pressed }) => [styles.ghost, pressed && styles.pressed]}>
      <Text style={[styles.ghostText, danger && styles.ghostDanger]}>{label}</Text>
    </Pressable>
  );
}

function IncidentDiscussion({
  alwaysOpen,
  comments,
  currentUserId,
  enabled,
  incident,
  pending,
  reactions,
  onComment,
  onReaction,
}: {
  alwaysOpen?: boolean;
  comments: MobileIncidentComment[];
  currentUserId?: string;
  enabled: boolean;
  incident: MobileIncident;
  pending: boolean;
  reactions: MobileIncidentReaction[];
  onComment: (input: {
    incidentId: string;
    requestId: string;
    body: string;
    parentId?: string | null;
  }) => Promise<void>;
  onReaction: (input: {
    commentId: string;
    emoji: MobileIncidentReactionEmoji;
    active: boolean;
  }) => Promise<void>;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [customReaction, setCustomReaction] = useState("");
  if (!enabled) return null;
  const open = alwaysOpen || expanded;
  const roots = comments.filter((comment) => !comment.parentId);

  async function submitComment() {
    const body = draft.trim();
    if (!body || pending) return;
    try {
      await onComment({
        incidentId: incident.id,
        requestId: createLocalRequestId(),
        body,
        parentId: replyTo,
      });
      setDraft("");
      setReplyTo(null);
    } catch {
      // The parent mutation presents the actionable error.
    }
  }

  function renderComment(comment: MobileIncidentComment, depth = 0): ReactNode {
    const commentReactions = reactions.filter((reaction) => reaction.targetId === comment.id);
    const children = comments.filter((candidate) => candidate.parentId === comment.id);
    const parent = comment.parentId ? comments.find((candidate) => candidate.id === comment.parentId) : null;
    return (
      <Fragment key={comment.id}>
        <View style={[styles.comment, depth > 0 && styles.commentReply]}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{initials(comment.authorName)}</Text></View>
          <View style={styles.commentCopy}>
            <Text style={styles.commentAuthor}>{comment.authorName} · {clockTime(comment.createdAt)}</Text>
            {parent ? <Text numberOfLines={1} style={styles.replyQuote}>Replying to {parent.authorName}: {parent.body}</Text> : null}
            <Text style={styles.commentBody}>{comment.body}</Text>
            <View style={styles.reactionRow}>
              {[...new Set(commentReactions.map((reaction) => reaction.emoji))].map((emoji) => {
                const emojiReactions = commentReactions.filter((reaction) => reaction.emoji === emoji);
                if (emojiReactions.length === 0) return null;
                const active = emojiReactions.some((reaction) => reaction.userId === currentUserId);
                return (
                  <Pressable
                    accessibilityLabel={`${active ? "Remove" : "Add"} ${emoji} reaction`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled: pending }}
                    disabled={pending}
                    key={emoji}
                    onPress={() => void onReaction({ commentId: comment.id, emoji, active: !active }).catch(() => undefined)}
                    style={[styles.reaction, active && styles.reactionActive]}
                  >
                    <Text style={styles.reactionText}>{emoji} {emojiReactions.length}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityLabel="Add reaction"
                accessibilityRole="button"
                onPress={() => setReactionPickerFor((current) => current === comment.id ? null : comment.id)}
                style={styles.reactionPickerButton}
              >
                <MessageCirclePlus color={colors.textMuted} size={16} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`Reply to ${comment.authorName}`} onPress={() => { setReplyTo(comment.id); setExpanded(true); }} style={styles.replyButton}>
                <Text style={styles.replyText}>Reply</Text>
              </Pressable>
            </View>
            {reactionPickerFor === comment.id ? (
              <View style={styles.reactionPicker}>
                <View style={styles.reactionPickerChoices}>{reactionEmojis.map((emoji) => {
                  const active = commentReactions.some((reaction) => reaction.emoji === emoji && reaction.userId === currentUserId);
                  return (
                    <Pressable
                      accessibilityLabel={`${active ? "Remove" : "Add"} ${emoji} reaction`}
                      accessibilityRole="button"
                      disabled={pending}
                      key={emoji}
                      onPress={() => {
                        setReactionPickerFor(null);
                        void onReaction({ commentId: comment.id, emoji, active: !active }).catch(() => undefined);
                      }}
                      style={[styles.reactionPickerChoice, active && styles.reactionActive]}
                    >
                      <Text style={styles.reactionPickerEmoji}>{emoji}</Text>
                    </Pressable>
                  );
                })}</View>
                <View style={styles.customReactionRow}>
                  <TextInput accessibilityLabel="Type or paste any emoji" maxLength={32} onChangeText={setCustomReaction} placeholder="Any emoji" placeholderTextColor={colors.textFaint} style={styles.customReactionInput} value={customReaction} />
                  <Pressable accessibilityRole="button" accessibilityState={{ disabled: pending || !isEmojiReaction(customReaction) }} disabled={pending || !isEmojiReaction(customReaction)} onPress={() => { const emoji = customReaction; setReactionPickerFor(null); setCustomReaction(""); void onReaction({ commentId: comment.id, emoji, active: !commentReactions.some((reaction) => reaction.emoji === emoji && reaction.userId === currentUserId) }).catch(() => undefined); }} style={[styles.customReactionButton, (pending || !isEmojiReaction(customReaction)) && styles.disabled]}><Text style={styles.customReactionButtonText}>Add</Text></Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </View>
        {children.map((child) => renderComment(child, depth + 1))}
      </Fragment>
    );
  }

  return (
    <View style={styles.discussion}>
      {alwaysOpen ? (
        <View style={styles.updatesHeader}>
          <Text style={styles.label}>UPDATES</Text>
          <Text style={styles.updatesCount}>{comments.length} {comments.length === 1 ? "comment" : "comments"}</Text>
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded((current) => !current)} style={styles.discussionToggle}>
          <Text style={styles.updatesCount}>{comments.length} {comments.length === 1 ? "comment" : "comments"}{incident.status === "resolved" ? " · resolution notes" : ""}</Text>
        </Pressable>
      )}
      {open ? (
        <View style={styles.discussionBody}>
          {roots.map((comment) => (
            <View key={comment.id} style={styles.thread}>
              {renderComment(comment)}
            </View>
          ))}
          {replyTo ? (
            <View style={styles.replyingBanner}>
              <Text style={styles.replyingText}>Replying in thread</Text>
              <Pressable accessibilityRole="button" onPress={() => setReplyTo(null)} style={styles.replyButton}><Text style={styles.replyText}>Cancel</Text></Pressable>
            </View>
          ) : null}
          <Text style={styles.fieldLabel}>{replyTo ? "Write a reply" : "Write an incident update"}</Text>
          <View style={styles.commentComposer}>
            <TextInput
              accessibilityLabel={replyTo ? "Write a reply" : "Write an incident update"}
              maxLength={2000}
              multiline
              onChangeText={setDraft}
              placeholder={incident.status === "resolved" ? "Add a resolution note or follow-up…" : replyTo ? "Write a reply…" : "Add an update…"}
              placeholderTextColor={colors.textFaint}
              style={styles.commentInput}
              value={draft}
            />
            <AppButton
              accessibilityLabel="Post comment"
              label={pending ? "Posting…" : "Post comment"}
              variant={draft.trim() ? "primary" : "secondary"}
              disabled={pending || !draft.trim()}
              onPress={() => void submitComment()}
              style={styles.postButton}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.4 },
  retryButton: { minHeight: 44, justifyContent: "center", alignItems: "center", gap: 4, padding: 8 },
  retryText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  headerButton: { minHeight: 44, paddingHorizontal: 16 },
  listPhone: { flex: 1, marginHorizontal: -spacing.medium },
  listColumn: { width: 400, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.borderSoft },
  list: { paddingBottom: spacing.large },
  listHeader: { gap: 12, paddingHorizontal: spacing.medium, paddingBottom: 12 },
  segment: { flexDirection: "row", gap: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: 4 },
  segmentItem: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  segmentItemActive: { backgroundColor: colors.surfaceActive },
  segmentText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  segmentTextActive: { color: colors.text, fontWeight: "600" },
  segmentCount: { color: colors.textFaint, fontFamily: mono, fontSize: 13 },
  searchBox: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 9, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, paddingHorizontal: 12 },
  searchInput: { flex: 1, color: colors.text, fontFamily, fontSize: 15 },
  historyButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  historyButtonText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  row: { gap: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 14 },
  rowActive: { backgroundColor: colors.panel },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowCategory: { flex: 1, color: colors.text, fontFamily, fontSize: 15, fontWeight: "700" },
  rowDescription: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21 },
  meta: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  split: { flex: 1, flexDirection: "row", marginHorizontal: -spacing.medium },
  detailScroll: { padding: spacing.large, paddingBottom: spacing.xlarge },
  detail: { gap: 12, maxWidth: 620 },
  tagRow: { flexDirection: "row", gap: 8 },
  detailEyebrow: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  detailTitle: { color: colors.text, fontFamily, fontSize: 20, lineHeight: 27, fontWeight: "700" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  action: { minHeight: 44, paddingHorizontal: 16 },
  ghostRow: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  ghost: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  ghostText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  ghostDanger: { color: colors.red },
  modalPage: { flex: 1, backgroundColor: colors.stage },
  modalBar: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: colors.borderSoft, paddingLeft: spacing.large, paddingRight: 8 },
  modalEyebrow: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  closeButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  label: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 },
  choiceActive: { borderColor: colors.text, backgroundColor: colors.panel },
  choiceText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  choiceTextActive: { color: colors.text },
  input: { minHeight: 96, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, color: colors.text, fontFamily, fontSize: 15, lineHeight: 21, padding: 12, textAlignVertical: "top" },
  discussion: { gap: 12, marginTop: 8 },
  updatesHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  updatesCount: { color: colors.textMuted, fontFamily, fontSize: 13 },
  discussionToggle: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7 },
  discussionBody: { gap: 12 },
  thread: { gap: 10 },
  comment: { flexDirection: "row", gap: 12 },
  commentReply: { marginLeft: 24 },
  avatar: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: colors.panel },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  commentCopy: { flex: 1, minWidth: 0, gap: 3 },
  commentAuthor: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  replyQuote: { color: colors.textFaint, fontFamily, fontSize: 13 },
  commentBody: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
  reactionRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 },
  reaction: { minHeight: 32, alignItems: "center", justifyContent: "center", borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8 },
  reactionActive: { borderColor: colors.text, backgroundColor: colors.panel },
  reactionText: { color: colors.textMuted, fontFamily, fontSize: 13 },
  reactionPickerButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  replyButton: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  replyText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "600" },
  reactionPicker: { gap: 7, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: 6 },
  reactionPickerChoices: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  reactionPickerChoice: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  reactionPickerEmoji: { fontSize: 18 },
  customReactionRow: { flexDirection: "row", alignItems: "center", gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 7 },
  customReactionInput: { minHeight: 40, flex: 1, borderRadius: 9, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 10 },
  customReactionButton: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 12 },
  customReactionButtonText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  replyingBanner: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingLeft: 12 },
  replyingText: { color: colors.textMuted, fontFamily, fontSize: 13 },
  commentComposer: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  commentInput: { minHeight: 48, maxHeight: 130, flex: 1, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, color: colors.text, fontFamily, fontSize: 15, lineHeight: 21, paddingHorizontal: 12, paddingVertical: 12, textAlignVertical: "top" },
  postButton: { minHeight: 48, paddingHorizontal: 16 },
  responderChoice: { minHeight: 56, justifyContent: "center", gap: 3, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
  responderChoiceActive: { borderColor: colors.text, backgroundColor: colors.panel },
  responderName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  responderRole: { color: colors.textMuted, fontFamily, fontSize: 13, textTransform: "capitalize" },
  error: { color: colors.red, fontFamily, fontSize: 13 },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, textAlign: "center", padding: spacing.large },
}));
