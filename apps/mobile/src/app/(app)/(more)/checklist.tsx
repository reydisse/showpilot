import { FailureText } from "@/components/failure-text";
import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/providers/workspace-provider";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Check from "lucide-react-native/icons/check";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import ListChecks from "lucide-react-native/icons/list-checks";
import X from "lucide-react-native/icons/x";
import Zap from "lucide-react-native/icons/zap";
import { Redirect, useLocalSearchParams } from "expo-router";
import * as Haptics from "@/lib/haptics";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { AppButton } from "@/components/app-button";
import { AppCheckbox } from "@/components/app-checkbox";
import { AppSheet } from "@/components/app-sheet";
import { LoadingView } from "@/components/loading-view";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { authClient } from "@/lib/auth-client";
import { formatServiceTime } from "@/lib/service-time";
import {
  addMobileChecklistItem,
  applyMobileChecklistDraft,
  getMobileChecklist,
  getMobileChecklistDraft,
  getMobileChecklistShows,
  removeMobileChecklistEntry,
  toggleMobileChecklistEntry,
  updateMobileChecklistCategory,
  type ChecklistDepartment,
  type MobileChecklist,
  type MobileChecklistEntry,
  type MobileChecklistSuggestion,
} from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

const mono = "monospace";
const departmentOrder = ["audio", "video", "lighting", "stream", "general"] as const;
const departmentLabels: Record<ChecklistDepartment, string> = {
  audio: "Audio",
  video: "Video",
  lighting: "Lighting",
  stream: "Stream",
  general: "General",
};

type ChecklistRow =
  | {
      kind: "heading";
      department: ChecklistDepartment;
      complete: number;
      total: number;
    }
  | { kind: "entry"; entry: MobileChecklistEntry };

type DepartmentFilter = "all" | ChecklistDepartment;

function formatShowDate(serviceDate: string) {
  const parsed = new Date(`${serviceDate}T12:00:00`);
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function startTime(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return "";
  return formatServiceTime(trimmed, Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function formatShowLabel(show: MobileChecklist["show"]) {
  const title = show.name.trim() || "Untitled show";
  const time = startTime(show.scheduledStartTime);
  return `${formatShowDate(show.serviceDate)} · ${time ? `${time} · ` : ""}${title}`;
}

function completedAtLabel(value: string | null) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * Checklist: a show card with progress, an Add row (the one yellow), then checks grouped
 * by department. Done is a green box; ⋯ changes the department or removes a check.
 * iPad landscape lists departments on the left and the checks in two columns.
 */
export default function ChecklistScreen() {
  const workspaceTerms = useWorkspaceTerms();
  const { colors } = useAppTheme();
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams<{ showId?: string | string[] }>();
  const requestedShowId = Array.isArray(params.showId) ? params.showId[0] : params.showId;
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: bootstrap, isPending: bootstrapPending } = useMobileBootstrap();
  const queryClient = useQueryClient();
  const [selectedShowId, setSelectedShowId] = useState(requestedShowId ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newCategory, setNewCategory] = useState<ChecklistDepartment>("general");
  const [categoryEntry, setCategoryEntry] = useState<MobileChecklistEntry | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [department, setDepartment] = useState<DepartmentFilter>("all");
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<Set<string>>(new Set());

  const queryKey = ["mobile-checklist", organization?.id, selectedShowId] as const;
  const pollingInterval = useScreenPollingInterval(20_000);
  const query = useQuery({
    queryKey,
    queryFn: () => getMobileChecklist(organization!.id, selectedShowId),
    enabled: Boolean(organization?.id && selectedShowId),
    refetchInterval: pollingInterval,
  });
  const showsQuery = useQuery({
    queryKey: ["mobile-checklist-shows", organization?.id],
    queryFn: () => getMobileChecklistShows(organization!.id),
    enabled: Boolean(organization?.id),
  });
  useEffect(() => {
    if (selectedShowId) return;
    const nextShowId = bootstrap?.shows[0]?.id ?? showsQuery.data?.[0]?.id;
    if (nextShowId) setSelectedShowId(nextShowId);
  }, [bootstrap?.shows, selectedShowId, showsQuery.data]);
  const draftQuery = useQuery({
    queryKey: ["mobile-checklist-draft", organization?.id, selectedShowId],
    queryFn: () => getMobileChecklistDraft(organization!.id, selectedShowId),
    enabled: Boolean(draftOpen && organization?.id && selectedShowId),
  });

  useEffect(() => {
    if (!draftQuery.data) return;
    setSelectedSuggestionIds(new Set(draftQuery.data.suggestions.map((suggestion) => suggestion.id)));
  }, [draftQuery.data]);

  async function refreshChecklist() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile-checklist", organization?.id] }),
      queryClient.invalidateQueries({ queryKey: ["mobile-checklist-draft", organization?.id, selectedShowId] }),
    ]);
  }

  const addMutation = useMutation({
    mutationFn: () => addMobileChecklistItem({
      orgId: organization!.id,
      showId: selectedShowId,
      label: newLabel.trim(),
      category: newCategory,
    }),
    onSuccess: async () => {
      setNewLabel("");
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refreshChecklist();
    },
    onError: (error) => Alert.alert("Item not added", error.message),
  });
  const toggleMutation = useMutation({
    mutationFn: (input: {
      entryId: string;
      checked: boolean;
      expectedRevision: number;
    }) =>
      toggleMobileChecklistEntry({
      orgId: organization!.id,
      ...input,
    }),
    onMutate: async ({ entryId, checked }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<MobileChecklist>(queryKey);
      queryClient.setQueryData<MobileChecklist>(queryKey, (current) =>
        current
          ? {
              ...current,
              entries: current.entries.map((entry) =>
                entry.id === entryId
                  ? {
                      ...entry,
                      checked,
                      checkedBy: checked
                        ? (bootstrap?.identity.name ?? null)
                        : null,
                      checkedAt: checked ? new Date().toISOString() : null,
                      revision: entry.revision + (entry.checked === checked ? 0 : 1),
                    }
                  : entry,
              ),
            }
          : current,
      );
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
      Alert.alert("Checklist not updated", error.message);
    },
    onSuccess: () => Haptics.selectionAsync(),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  const removeMutation = useMutation({
    mutationFn: (entryId: string) => removeMobileChecklistEntry({ orgId: organization!.id, entryId }),
    onSuccess: refreshChecklist,
    onError: (error) => Alert.alert("Item not removed", error.message),
  });
  const categoryMutation = useMutation({
    mutationFn: (input: { entryId: string; category: ChecklistDepartment }) =>
      updateMobileChecklistCategory({ orgId: organization!.id, ...input }),
    onSuccess: async () => {
      setCategoryEntry(null);
      await refreshChecklist();
    },
    onError: (error) => Alert.alert("Department not changed", error.message),
  });
  const applyMutation = useMutation({
    mutationFn: () => applyMobileChecklistDraft({
      orgId: organization!.id,
      showId: selectedShowId,
      suggestionIds: Array.from(selectedSuggestionIds),
    }),
    onSuccess: async ({ added }) => {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDraftOpen(false);
      await refreshChecklist();
      if (added === 0) Alert.alert("Checklist already current", "No new checks needed to be added.");
    },
    onError: (error) => Alert.alert("Checks not added", error.message),
  });

  const entries = useMemo(() => query.data?.entries ?? [], [query.data?.entries]);
  const groups = useMemo(() => departmentOrder.map((department) => ({
    department,
    entries: entries.filter((entry) => entry.category === department),
  })).filter((group) => group.entries.length > 0), [entries]);
  const rows = useMemo<ChecklistRow[]>(() => groups.flatMap((group) => [
    ...(groups.length > 1 ? [{
      kind: "heading" as const,
      department: group.department,
      complete: group.entries.filter((entry) => entry.checked).length,
      total: group.entries.length,
    }] : []),
    ...group.entries.map((entry) => ({ kind: "entry" as const, entry })),
  ]), [groups]);
  const completeCount = entries.filter((entry) => entry.checked).length;
  const progress = entries.length ? Math.round((completeCount / entries.length) * 100) : 0;
  const shows = query.data?.shows ?? showsQuery.data ?? bootstrap?.shows ?? [];
  const split = width >= 1000 && width > height;

  if (organizationPending || bootstrapPending || (!selectedShowId && showsQuery.isPending)) return <LoadingView label="Opening checklist…" />;
  if (!organization) return <Redirect href="/organizations" />;

  if (!selectedShowId) {
    return (
      <Page backTo="/operations" backLabel="Back to More" eyebrow="PRE-SHOW" title="Checklist">
        <View style={styles.emptyPanel}>
          <ListChecks color={colors.textFaint} size={28} />
          {showsQuery.error ? <FailureText accessibilityRole="alert" style={styles.emptyTitle}>Checklist history unavailable</FailureText> : <Text style={styles.emptyTitle}>No shows yet</Text>}
          <Text style={styles.emptyText}>{showsQuery.error ? "The show list could not be loaded. Try again." : "Create a show first, then its checklist will be available here."}</Text>
        </View>
      </Page>
    );
  }

  const canManage = query.data?.canManage === true;
  const show = query.data?.show;

  function selectShow(showId: string) {
    setPickerOpen(false);
    setSelectedShowId(showId);
  }

  function confirmRemove(entry: MobileChecklistEntry) {
    Alert.alert(
      "Remove checklist item?",
      workspaceCopy(
        "This removes it only from the selected service. The reusable template remains available to other services.",
        workspaceTerms,
      ),
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => removeMutation.mutate(entry.id) },
      ],
    );
  }

  function openMenu(entry: MobileChecklistEntry) {
    Alert.alert(entry.label, `${departmentLabels[entry.category]} department`, [
      { text: "Change department", onPress: () => setCategoryEntry(entry) },
      { text: "Remove from this show", style: "destructive", onPress: () => confirmRemove(entry) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  function addCheck() {
    if (newLabel.trim() && !addMutation.isPending) addMutation.mutate();
  }

  const renderEntry = (entry: MobileChecklistEntry) => {
    const actorTime = completedAtLabel(entry.checkedAt);
    const busy = toggleMutation.isPending && toggleMutation.variables?.entryId === entry.id;
    return (
      <View key={entry.id} style={styles.entry}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${entry.checked ? "Mark incomplete" : "Mark complete"}: ${entry.label}`}
          accessibilityState={{ checked: entry.checked, disabled: !canManage }}
          disabled={!canManage || busy}
          onPress={() => toggleMutation.mutate({ entryId: entry.id, checked: !entry.checked, expectedRevision: entry.revision })}
          style={({ pressed }) => [styles.entryMain, pressed && styles.pressed]}
        >
          <AppCheckbox checked={entry.checked} />
          <View style={styles.entryCopy}>
            <Text style={[styles.entryLabel, entry.checked && styles.entryLabelChecked]}>{entry.label}</Text>
            {entry.checked && entry.checkedBy ? (
              <Text numberOfLines={1} style={styles.entryMeta}>{entry.checkedBy}{actorTime ? ` · ${actorTime}` : ""}</Text>
            ) : null}
          </View>
        </Pressable>
        {canManage ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`More actions for ${entry.label}`} hitSlop={6} onPress={() => openMenu(entry)} style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}>
            <Ellipsis color={colors.textMuted} size={20} />
          </Pressable>
        ) : null}
      </View>
    );
  };

  const heading = (department: ChecklistDepartment, complete: number, total: number) => (
    <View key={`heading-${department}`} style={styles.groupHeading}>
      <Text style={styles.groupTitle}>{departmentLabels[department].toUpperCase()}</Text>
      <Text style={styles.groupCount}>{complete}/{total}</Text>
    </View>
  );

  const showCard = (
    <Pressable accessibilityRole="button" accessibilityLabel={`Choose show. ${show ? formatShowLabel(show) : ""}`} onPress={() => setPickerOpen(true)} style={({ pressed }) => [styles.showCard, pressed && styles.pressed]}>
      <View style={styles.showTop}>
        <Text numberOfLines={1} style={styles.showName}>{show ? show.name.trim() || "Untitled show" : "Choose a show"}</Text>
        <Text style={styles.showCount}>{completeCount} of {entries.length} done</Text>
      </View>
      <View style={styles.progressTrack} accessibilityLabel={`${progress}% complete`}><View style={[styles.progressFill, { width: `${progress}%` }]} /></View>
      <View style={styles.showTop}>
        <Text numberOfLines={1} style={styles.showMeta}>{show ? `${formatShowDate(show.serviceDate)}${startTime(show.scheduledStartTime) ? ` · ${startTime(show.scheduledStartTime)}` : ""}` : ""}</Text>
        <ChevronDown color={colors.textFaint} size={16} />
      </View>
    </Pressable>
  );

  const status = (
    <>
      {query.isPending ? <ActivityIndicator color={colors.textMuted} /> : null}
      {query.error ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Retry loading the checklist" onPress={() => void query.refetch()} style={styles.retryButton}>
          <FailureText accessibilityRole="alert" style={styles.error}>{query.error.message}</FailureText>
          <Text style={styles.retryText}>Tap to retry</Text>
        </Pressable>
      ) : null}
    </>
  );

  const addRow = canManage ? (
    <View style={styles.addBlock}>
      <Text style={styles.fieldLabel}>New checklist item</Text>
      <View style={styles.addRow}>
        <TextInput
          accessibilityLabel="New checklist item"
          maxLength={200}
          onChangeText={setNewLabel}
          onSubmitEditing={addCheck}
          placeholder="Camera check, line check, stream key…"
          placeholderTextColor={colors.textFaint}
          returnKeyType="done"
          style={styles.input}
          value={newLabel}
        />
        <AppButton label={addMutation.isPending ? "Adding…" : "Add"} accessibilityLabel="Add checklist item" disabled={addMutation.isPending || !newLabel.trim()} onPress={addCheck} style={styles.addButton} />
      </View>
      {newLabel.trim() ? (
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {departmentOrder.map((department) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={`${departmentLabels[department]} department`}
              accessibilityState={{ checked: newCategory === department }}
              key={department}
              onPress={() => setNewCategory(department)}
              style={[styles.choice, newCategory === department && styles.choiceActive]}
            >
              <Text style={[styles.choiceText, newCategory === department && styles.choiceTextActive]}>{departmentLabels[department]}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  ) : query.data ? (
    <Text style={styles.viewOnly}>View only · A producer can manage this checklist.</Text>
  ) : null;

  const empty = query.data && !query.isPending && entries.length === 0 ? (
    <View style={styles.emptyPanel}>
      <Text style={styles.emptyTitle}>No checks for this show</Text>
      <Text style={styles.emptyText}>{canManage ? "Add one above or generate a draft from the rundown." : "A producer has not added any checks yet."}</Text>
    </View>
  ) : null;

  const smart = canManage ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Generate checklist from rundown" onPress={() => setDraftOpen(true)} style={({ pressed }) => [styles.smartButton, pressed && styles.pressed]}>
      <Zap color={colors.text} size={17} />
      <Text style={styles.smartButtonText}>Smart</Text>
    </Pressable>
  ) : null;

  const visibleGroups = groups.filter((group) => department === "all" || group.department === department);
  const columns = [visibleGroups.filter((_, index) => index % 2 === 0), visibleGroups.filter((_, index) => index % 2 === 1)];

  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="PRE-SHOW" title="Checklist" scroll={false} maxWidth={split ? 2000 : undefined} action={split ? null : smart}>
      {split ? (
        <View style={styles.split}>
          <View style={styles.sideColumn}>
            {smart ? <View style={styles.sideAction}>{smart}</View> : null}
            {showCard}
            <View style={styles.departments}>
              {[{ key: "all" as const, label: "All departments", complete: completeCount, total: entries.length }, ...groups.map((group) => ({ key: group.department, label: departmentLabels[group.department], complete: group.entries.filter((entry) => entry.checked).length, total: group.entries.length }))].map((item) => (
                <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: department === item.key }} onPress={() => setDepartment(item.key)} style={[styles.departmentRow, department === item.key && styles.departmentRowActive]}>
                  {department === item.key ? <View style={styles.rule} /> : null}
                  <Text style={styles.departmentName}>{item.label}</Text>
                  <Text style={styles.groupCount}>{item.complete}/{item.total}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <ScrollView style={styles.flex} contentContainerStyle={styles.mainColumn} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <Text style={styles.groupTitle}>{department === "all" ? "ALL DEPARTMENTS" : departmentLabels[department].toUpperCase()}</Text>
            {status}
            {addRow}
            {empty}
            <View style={styles.columns}>
              {columns.map((column, index) => (
                <View key={index} style={styles.flex}>
                  {column.map((group) => (
                    <View key={group.department}>
                      {heading(group.department, group.entries.filter((entry) => entry.checked).length, group.entries.length)}
                      {group.entries.map(renderEntry)}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      ) : (
        <FlatList
          automaticallyAdjustKeyboardInsets
          style={styles.phoneList}
          contentContainerStyle={styles.list}
          data={rows}
          initialNumToRender={16}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          keyExtractor={(row) => row.kind === "heading" ? `heading-${row.department}` : row.entry.id}
          ListHeaderComponent={<View style={styles.headerContent}>{showCard}{status}{addRow}</View>}
          ListEmptyComponent={empty}
          maxToRenderPerBatch={14}
          onRefresh={() => void query.refetch()}
          refreshing={query.isRefetching && !query.isPending}
          renderItem={({ item: row }) => row.kind === "heading" ? heading(row.department, row.complete, row.total) : renderEntry(row.entry)}
          windowSize={7}
        />
      )}

      <AppSheet visible={pickerOpen} title="Choose a show" body={workspaceCopy("Each service keeps its own checklist.", workspaceTerms)} onClose={() => setPickerOpen(false)}>
        {shows.map((item) => (
          <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Select ${formatShowLabel(item)}`} accessibilityState={{ selected: item.id === selectedShowId }} onPress={() => selectShow(item.id)} style={[styles.option, item.id === selectedShowId && styles.optionActive]}>
            <View style={styles.flex}>
              <Text style={styles.optionTitle}>{item.name || "Untitled show"}</Text>
              <Text style={styles.optionMeta}>{formatShowDate(item.serviceDate)}{startTime(item.scheduledStartTime) ? ` · ${startTime(item.scheduledStartTime)}` : ""} · {item.status}</Text>
            </View>
            {item.id === selectedShowId ? <Check color={colors.text} size={18} /> : null}
          </Pressable>
        ))}
      </AppSheet>

      <AppSheet visible={Boolean(categoryEntry)} title="Choose department" body={categoryEntry?.label} dismissable={!categoryMutation.isPending} onClose={() => setCategoryEntry(null)}>
        <View accessibilityRole="radiogroup" style={styles.departmentList}>
          {departmentOrder.map((item) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={`${departmentLabels[item]} department`}
              accessibilityState={{ checked: categoryEntry?.category === item }}
              disabled={categoryMutation.isPending}
              key={item}
              onPress={() => categoryEntry && categoryMutation.mutate({ entryId: categoryEntry.id, category: item })}
              style={[styles.option, categoryEntry?.category === item && styles.optionActive]}
            >
              <Text style={[styles.optionTitle, styles.flex]}>{departmentLabels[item]}</Text>
              <View style={[styles.radio, categoryEntry?.category === item && styles.radioOn]}>{categoryEntry?.category === item ? <View style={styles.radioDot} /> : null}</View>
            </Pressable>
          ))}
        </View>
      </AppSheet>

      <Modal animationType="slide" onRequestClose={() => setDraftOpen(false)} presentationStyle="pageSheet" visible={draftOpen}>
        <View style={styles.modalPage}>
          <View style={styles.modalHeader}>
            <View style={styles.modalHeadingCopy}><Text style={styles.modalEyebrow}>RUNDOWN ANALYSIS</Text><Text style={styles.modalTitle}>Smart checklist draft</Text><Text style={styles.modalSubtitle}>Review every suggestion before adding it.</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close smart checklist" onPress={() => setDraftOpen(false)} style={styles.closeButton}><X color={colors.text} size={22} /></Pressable>
          </View>
          {draftQuery.isPending ? (
            <View style={styles.modalLoading}><ActivityIndicator color={colors.textMuted} size="large" /><Text style={styles.emptyText}>Analyzing rundown cues…</Text></View>
          ) : null}
          {draftQuery.error ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Retry the smart draft" onPress={() => void draftQuery.refetch()} style={styles.retryButton}>
              <FailureText accessibilityRole="alert" style={[styles.error, styles.modalError]}>{draftQuery.error.message}</FailureText>
              <Text style={styles.retryText}>Tap to retry</Text>
            </Pressable>
          ) : null}
          {draftQuery.data ? (
            <FlatList
              contentContainerStyle={styles.draftList}
              data={draftQuery.data.suggestions}
              keyExtractor={(item) => item.id}
              ListHeaderComponent={draftQuery.data.suggestions.length ? (
                <View style={styles.draftToolbar}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Select all suggestions" onPress={() => setSelectedSuggestionIds(new Set(draftQuery.data!.suggestions.map((suggestion) => suggestion.id)))} style={styles.toolbarButton}>
                    <Text style={styles.toolbarText}>Select all</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Clear all suggestions" onPress={() => setSelectedSuggestionIds(new Set())} style={styles.toolbarGhost}>
                    <Text style={styles.toolbarText}>Clear all</Text>
                  </Pressable>
                  <Text style={styles.draftCount}>{selectedSuggestionIds.size} of {draftQuery.data.suggestions.length} selected</Text>
                </View>
              ) : null}
              ListEmptyComponent={<View style={styles.emptyPanel}><Text style={styles.emptyTitle}>No new checks found</Text><Text style={styles.emptyText}>The matching checks may already be on this show.</Text></View>}
              renderItem={({ item }) => (
                <SuggestionRow suggestion={item} selected={selectedSuggestionIds.has(item.id)} onToggle={() => setSelectedSuggestionIds((current) => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })} />
              )}
            />
          ) : null}
          {draftQuery.data?.suggestions.length ? (
            <View style={styles.modalFooter}><AppButton label={applyMutation.isPending ? "Adding checks…" : `Add ${selectedSuggestionIds.size} ${selectedSuggestionIds.size === 1 ? "check" : "checks"}`} disabled={applyMutation.isPending || selectedSuggestionIds.size === 0} onPress={() => applyMutation.mutate()} /></View>
          ) : null}
        </View>
      </Modal>
    </Page>
  );
}

function SuggestionRow({ suggestion, selected, onToggle }: {
  suggestion: MobileChecklistSuggestion;
  selected: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={`${selected ? "Remove" : "Add"} suggestion: ${suggestion.label}`} accessibilityState={{ checked: selected }} onPress={onToggle} style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
      <AppCheckbox checked={selected} />
      <View style={styles.entryCopy}>
        <Text style={styles.entryLabel}>{suggestion.label}</Text>
        <Text style={styles.entryMeta}>{departmentLabels[suggestion.category]} · {suggestion.reason}{suggestion.sourceItemIds.length ? ` Matched ${suggestion.sourceItemIds.length} rundown ${suggestion.sourceItemIds.length === 1 ? "item" : "items"}.` : ""}</Text>
        {suggestion.existingTemplateId ? <Text style={styles.existingTemplate}>Existing template</Text> : null}
      </View>
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  retryButton: { minHeight: 44, justifyContent: "center", alignItems: "center", gap: 4, padding: 8 },
  retryText: { color: colors.text, fontFamily, fontSize: 13, fontWeight: "600" },
  smartButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 14 },
  smartButtonText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  phoneList: { marginHorizontal: -spacing.medium },
  list: { paddingBottom: spacing.large },
  headerContent: { gap: spacing.medium, paddingHorizontal: spacing.medium, paddingBottom: 4 },
  showCard: { gap: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  showTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  showName: { flex: 1, color: colors.text, fontFamily, fontSize: 16, fontWeight: "700" },
  showCount: { color: colors.textMuted, fontFamily, fontSize: 13 },
  showMeta: { flex: 1, color: colors.textMuted, fontFamily, fontSize: 13 },
  progressTrack: { height: 4, overflow: "hidden", borderRadius: 2, backgroundColor: colors.panelStrong },
  progressFill: { height: "100%", borderRadius: 2, backgroundColor: colors.green },
  addBlock: { gap: 8 },
  fieldLabel: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  addRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, minHeight: 48, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, color: colors.text, fontFamily, fontSize: 15, paddingHorizontal: 13 },
  addButton: { minHeight: 48, paddingHorizontal: 20 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  choiceActive: { borderColor: colors.text, backgroundColor: colors.panel },
  choiceText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  choiceTextActive: { color: colors.text },
  viewOnly: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  groupHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.medium, paddingTop: 18, paddingBottom: 6 },
  groupTitle: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  groupCount: { color: colors.textFaint, fontFamily: mono, fontSize: 13 },
  entry: { minHeight: 56, flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingLeft: spacing.medium, paddingRight: 6 },
  entryMain: { flex: 1, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 8 },
  entryCopy: { minWidth: 0, flex: 1, gap: 2 },
  entryLabel: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 20 },
  entryLabelChecked: { color: colors.textMuted },
  entryMeta: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  menuButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  emptyPanel: { alignItems: "center", gap: 8, margin: spacing.medium, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: spacing.large },
  emptyTitle: { color: colors.text, fontFamily, fontSize: 16, fontWeight: "700", textAlign: "center" },
  emptyText: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 19, textAlign: "center" },
  error: { color: colors.red, fontFamily, fontSize: 13, lineHeight: 18, textAlign: "center" },
  split: { flex: 1, flexDirection: "row", marginHorizontal: -spacing.medium },
  sideColumn: { width: 340, gap: spacing.medium, borderRightWidth: 1, borderRightColor: colors.borderSoft, paddingHorizontal: spacing.medium },
  sideAction: { alignItems: "flex-start" },
  departments: { marginHorizontal: -spacing.medium, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft },
  departmentRow: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium },
  departmentRowActive: { backgroundColor: colors.panel },
  departmentName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  mainColumn: { gap: spacing.medium, padding: spacing.medium, paddingBottom: spacing.xlarge },
  columns: { flexDirection: "row", gap: spacing.medium, marginHorizontal: -spacing.medium },
  option: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
  optionActive: { borderColor: colors.text, backgroundColor: colors.panel },
  optionTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  optionMeta: { color: colors.textMuted, fontFamily, fontSize: 13, marginTop: 2 },
  departmentList: { gap: 8 },
  radio: { width: 22, height: 22, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: 1.5, borderColor: colors.border },
  radioOn: { borderColor: colors.text },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.text },
  modalPage: { flex: 1, backgroundColor: colors.stage },
  modalHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.borderSoft, padding: spacing.large },
  modalHeadingCopy: { minWidth: 0, flex: 1, gap: 4 },
  modalEyebrow: { color: colors.textFaint, fontFamily: mono, fontSize: 13, letterSpacing: 1 },
  modalTitle: { color: colors.text, fontFamily, fontSize: 24, fontWeight: "700" },
  modalSubtitle: { color: colors.textMuted, fontFamily, fontSize: 15 },
  closeButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.medium },
  modalLoading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  modalError: { margin: spacing.large },
  draftList: { paddingBottom: spacing.xlarge },
  draftToolbar: { flexDirection: "row", alignItems: "center", gap: 8, padding: spacing.medium },
  toolbarButton: { minHeight: 44, justifyContent: "center", borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 14 },
  toolbarGhost: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  toolbarText: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "500" },
  draftCount: { flex: 1, textAlign: "right", color: colors.textMuted, fontFamily, fontSize: 13 },
  suggestion: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 10 },
  existingTemplate: { color: colors.green, fontFamily, fontSize: 13 },
  modalFooter: { borderTopWidth: 1, borderTopColor: colors.borderSoft, backgroundColor: colors.stageRaised, padding: spacing.large },
}));
