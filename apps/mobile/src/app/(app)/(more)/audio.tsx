import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Search from "lucide-react-native/icons/search";
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { AppField } from "@/components/app-field";
import { AppSheet } from "@/components/app-sheet";
import { LoadingView } from "@/components/loading-view";
import { OperationsEmpty, OperationsError } from "@/components/operations-ui";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { createMobileAudioAssignment, getMobileAudio, removeMobileAudioAssignment, updateMobileAudioAssignment, type MobileAudioAssignment, type MobileAudioWrite } from "@/lib/mobile-api";
import { formatServiceTime } from "@/lib/service-time";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

const emptyDraft = { channel: "1", label: "", micType: "wireless-handheld", micModel: "", notes: "", gainDb: "", phantom: false, muted: false, group: "vocals", mixerConsole: "", mixerChannel: "", mixerChannelType: "input" };

export default function AudioScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const queryClient = useQueryClient();
  const { organization, data: bootstrap } = useMobileBootstrap();
  const orgId = organization?.id;
  const [showId, setShowId] = useState<string>();
  const [editing, setEditing] = useState<MobileAudioAssignment | "new" | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [baseline, setBaseline] = useState(emptyDraft);
  const { width, height } = useWindowDimensions();
  const [error, setError] = useState("");
  const [showPickerOpen, setShowPickerOpen] = useState(false);
  const [showSearch, setShowSearch] = useState("");
  const query = useQuery({ queryKey: ["mobile-audio", orgId, showId], queryFn: () => getMobileAudio(orgId!, showId), enabled: Boolean(orgId) });
  useEffect(() => { if (!showId && query.data?.show?.id) setShowId(query.data.show.id); }, [query.data?.show?.id, showId]);
  const mutation = useMutation({
    mutationFn: async (input: { kind: "save"; id?: string; value: MobileAudioWrite } | { kind: "remove"; id: string }) => input.kind === "remove" ? removeMobileAudioAssignment({ orgId: orgId!, id: input.id }) : input.id ? updateMobileAudioAssignment({ ...input.value, id: input.id }) : createMobileAudioAssignment(input.value),
    onSuccess: async () => { setEditing(null); setDraft(emptyDraft); setBaseline(emptyDraft); setError(""); await queryClient.invalidateQueries({ queryKey: ["mobile-audio", orgId] }); },
    onError: (cause) => setError(cause instanceof Error ? cause.message : "Audio assignment update failed."),
  });
  if (!orgId || query.isPending) return <LoadingView label="Opening audio plan…" />;
  const draftFor = (assignment: MobileAudioAssignment) => ({ channel: String(assignment.channel), label: assignment.label, micType: assignment.micType, micModel: assignment.micModel, notes: assignment.notes, gainDb: assignment.gainDb === null ? "" : String(assignment.gainDb), phantom: assignment.phantom, muted: assignment.muted, group: assignment.group, mixerConsole: assignment.mixerConsole, mixerChannel: assignment.mixerChannel === null ? "" : String(assignment.mixerChannel), mixerChannelType: assignment.mixerChannelType });
  const dirty = editing !== null && JSON.stringify(draft) !== JSON.stringify(baseline);
  // Leaving an input with edits asks first, whether that is another channel, a new input or closing.
  const guard = (apply: () => void) => {
    if (!dirty) return apply();
    Alert.alert("Discard unsaved input changes?", "Your edits to this input have not been saved.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: apply },
    ]);
  };
  const beginEdit = (assignment: MobileAudioAssignment) => guard(() => { const next = draftFor(assignment); setEditing(assignment); setDraft(next); setBaseline(next); setError(""); });
  const beginNew = () => guard(() => { const next = { ...emptyDraft, channel: String((query.data?.assignments.at(-1)?.channel ?? 0) + 1) }; setEditing("new"); setDraft(next); setBaseline(next); setError(""); });
  const closeEditor = () => guard(() => { setEditing(null); setDraft(emptyDraft); setBaseline(emptyDraft); setError(""); });
  const save = () => {
    const targetShowId = showId ?? query.data?.show?.id;
    const channel = Number(draft.channel);
    const gainDb = draft.gainDb ? Number(draft.gainDb) : null;
    const mixerChannel = draft.mixerChannel ? Number(draft.mixerChannel) : null;
    if (!targetShowId || !Number.isInteger(channel) || channel < 1 || channel > 512) { setError("Choose a show and enter a channel from 1 to 512."); return; }
    if ((gainDb !== null && (!Number.isFinite(gainDb) || gainDb < -200 || gainDb > 200)) || (mixerChannel !== null && (!Number.isInteger(mixerChannel) || mixerChannel < 0 || mixerChannel > 10_000))) {
      setError("Gain must be from -200 to 200 dB and mixer channel must be a whole number.");
      return;
    }
    mutation.mutate({ kind: "save", id: editing === "new" || editing === null ? undefined : editing.id, value: { orgId, showId: targetShowId, channel, label: draft.label, micType: draft.micType, micModel: draft.micModel, notes: draft.notes, gainDb, phantom: draft.phantom, muted: draft.muted, group: draft.group, mixerConsole: draft.mixerConsole, mixerChannel, mixerChannelType: draft.mixerChannelType } });
  };
  const selectShow = (nextShowId: string) => {
    const apply = () => {
      setEditing(null);
      setDraft(emptyDraft);
      setBaseline(emptyDraft);
      setError("");
      setShowId(nextShowId);
      setShowPickerOpen(false);
    };
    if (!editing) {
      apply();
      return;
    }
    Alert.alert(
      "Discard unsaved input changes?",
      "Your current input draft belongs to this show.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard and switch", style: "destructive", onPress: apply },
      ],
    );
  };
  const normalizedShowSearch = showSearch.trim().toLowerCase();
  const visibleShows = (query.data?.shows ?? []).filter((show) => !normalizedShowSearch
    || `${show.name} ${show.serviceDate} ${show.scheduledStartTime ?? ""}`.toLowerCase().includes(normalizedShowSearch));
  const selectedShow = query.data?.show;
  const split = width >= 1000 && width > height;
  const editor = editing ? (
    <View style={styles.editor}>
      <View style={styles.pair}><View style={styles.flex}><AppField label="Channel" value={draft.channel} onChangeText={(channel) => setDraft({ ...draft, channel })} keyboardType="number-pad" style={styles.mono} /></View><View style={styles.flex2}><AppField label="Label" value={draft.label} onChangeText={(label) => setDraft({ ...draft, label })} /></View></View>
      <AppField label="Group" value={draft.group} onChangeText={(group) => setDraft({ ...draft, group: group.toLowerCase() })} />
      <Text style={styles.hint}>vocals, band, playback, sfx, other</Text>
      <AppField label="Mic type" value={draft.micType} onChangeText={(micType) => setDraft({ ...draft, micType: micType.toLowerCase() })} />
      <Text style={styles.hint}>wireless-handheld, lav, wired…</Text>
      <AppField label="Mic model" value={draft.micModel} onChangeText={(micModel) => setDraft({ ...draft, micModel })} />
      <View style={styles.pair}><View style={styles.flex}><AppField label="Gain dB" value={draft.gainDb} onChangeText={(gainDb) => setDraft({ ...draft, gainDb })} keyboardType="numbers-and-punctuation" style={styles.mono} /></View><View style={styles.flex}><AppField label="Mixer channel" value={draft.mixerChannel} onChangeText={(mixerChannel) => setDraft({ ...draft, mixerChannel })} keyboardType="number-pad" style={styles.mono} /></View></View>
      <AppField label="Mixer console" value={draft.mixerConsole} onChangeText={(mixerConsole) => setDraft({ ...draft, mixerConsole })} />
      <AppField label="Notes" value={draft.notes} onChangeText={(notes) => setDraft({ ...draft, notes })} multiline style={styles.notes} />
      <View style={styles.toggleRow}><Text style={styles.toggleLabel}>Phantom power (48V)</Text><Switch accessibilityLabel="Phantom power (48V)" value={draft.phantom} onValueChange={(phantom) => setDraft({ ...draft, phantom })} thumbColor={colors.stage} trackColor={{ false: colors.border, true: colors.text }} ios_backgroundColor={colors.border} /></View>
      <View style={styles.toggleRow}><Text style={styles.toggleLabel}>Muted</Text><Switch accessibilityLabel="Muted" value={draft.muted} onValueChange={(muted) => setDraft({ ...draft, muted })} thumbColor={colors.stage} trackColor={{ false: colors.border, true: colors.text }} ios_backgroundColor={colors.border} /></View>
      {error ? <OperationsError message={error} /> : null}
      <View style={styles.editorActions}>
        {editing !== "new" ? <Pressable accessibilityRole="button" accessibilityLabel={`Delete channel ${editing.channel}`} onPress={() => Alert.alert("Delete audio input?", `Permanently remove channel ${editing.channel}, “${editing.label}”?`, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => mutation.mutate({ kind: "remove", id: editing.id }) }])} style={styles.ghost}><Text style={styles.ghostText}>Delete input</Text></Pressable>
          : <Pressable accessibilityRole="button" onPress={closeEditor} style={styles.ghost}><Text style={styles.ghostText}>Cancel</Text></Pressable>}
        <AppButton label="Save input" loading={mutation.isPending} disabled={!draft.label.trim()} onPress={save} style={styles.save} />
      </View>
    </View>
  ) : null;

  const table = (
    <View>
      <View style={styles.tableTitle}><Text style={styles.label}>INPUT LIST{selectedShow ? ` · ${(selectedShow.name || selectedShow.serviceDate).toUpperCase()}` : ""}</Text><Text style={styles.label}>{query.data?.assignments.length ?? 0}</Text></View>
      {query.data?.assignments.length ? <View style={styles.tableHead}><Text style={[styles.colHead, styles.colCh]}>CH</Text><Text style={[styles.colHead, styles.flex]}>INPUT</Text><Text style={styles.colHead}>GAIN · 48V · MUTE</Text></View> : null}
      {query.data?.assignments.length ? query.data.assignments.map((assignment) => {
        const active = editing !== null && editing !== "new" && editing.id === assignment.id;
        return <Pressable key={assignment.id} accessibilityRole="button" accessibilityLabel={`Channel ${assignment.channel}, ${assignment.label}${assignment.muted ? ", muted" : ""}${assignment.phantom ? ", 48 volt on" : ""}. Edit`} accessibilityState={{ selected: active }} onPress={() => beginEdit(assignment)} style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.pressed]}>
          {active ? <View style={styles.rule} /> : null}
          <Text style={[styles.ch, styles.colCh]}>{assignment.channel}</Text>
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.inputLabel}>{assignment.label}</Text>
            <Text numberOfLines={1} style={styles.meta}>{[assignment.group, assignment.micType, assignment.mixerConsole && `${assignment.mixerConsole} ${assignment.mixerChannel ?? ""}`].filter(Boolean).join(" · ")}</Text>
          </View>
          <Text style={styles.gain}>{assignment.gainDb === null ? "—" : `${assignment.gainDb}`}</Text>
          <Text style={[styles.cell, assignment.phantom && styles.cellOn]}>48V</Text>
          <Text style={[styles.cell, assignment.muted && styles.cellMuted]}>{assignment.muted ? "Muted" : "On"}</Text>
        </Pressable>;
      }) : <View style={styles.empty}><Text style={styles.meta}>No audio inputs are assigned to this show.</Text></View>}
    </View>
  );

  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow="PATCH AND INPUTS" title="Audio" refreshing={query.isRefetching} onRefresh={() => void query.refetch()} maxWidth={split ? 2000 : undefined}
      action={<View style={styles.headerActions}>
        <AppButton label="Change show" variant="secondary" onPress={() => setShowPickerOpen(true)} style={styles.headerButton} />
        {query.data?.show && !split ? <AppButton label="Add" onPress={beginNew} style={styles.headerButton} /> : null}
      </View>}>
      {query.error ? <OperationsError message={query.error.message} /> : null}
      {selectedShow ? <Text style={styles.meta}>{selectedShow.serviceDate} · {formatServiceTime(selectedShow.scheduledStartTime ?? null, bootstrap?.timeZone ?? "UTC")} · {query.data?.assignments.length ?? 0} patched inputs · {query.data?.mixers.length ?? 0} mixer devices</Text> : <Text style={styles.meta}>Choose a show to begin patching inputs.</Text>}
      {split ? (
        <View style={styles.split}>
          <View style={styles.flex}>{table}</View>
          <View style={styles.pane}>
            <Text style={styles.label}>{editing ? "TAP A CHANNEL TO EDIT" : "INPUT EDITOR"}</Text>
            <Text style={styles.paneTitle}>{editing === "new" ? "New input" : editing ? `Channel ${editing.channel}` : "Choose a channel"}</Text>
            {editor ?? <><Text style={styles.meta}>Tap a channel to edit its patch, gain, power, or mute state.</Text>{query.data?.show ? <AppButton label="Add input" variant="secondary" onPress={beginNew} /> : null}</>}
          </View>
        </View>
      ) : table}
      {!split ? (
        <AppSheet visible={Boolean(editing)} title={editing === "new" ? "Add input" : editing ? `Edit channel ${editing.channel}` : ""} onClose={closeEditor} dismissable={!mutation.isPending}>
          {editor}
        </AppSheet>
      ) : null}
      <AppSheet visible={showPickerOpen} title="Choose a show" body="Each show keeps its own input list." onClose={() => setShowPickerOpen(false)}>
        <View style={styles.searchRow}><Search color={colors.textFaint} size={18} /><TextInput accessibilityLabel="Search shows" onChangeText={setShowSearch} placeholder="Search title or date" placeholderTextColor={colors.textFaint} style={styles.searchInput} value={showSearch} /></View>
        {visibleShows.length ? visibleShows.map((item) => {
          const selected = item.id === selectedShow?.id;
          return <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => selectShow(item.id)} style={[styles.showChoice, selected && styles.showChoiceSelected]}><Text style={styles.inputLabel}>{item.name || "Untitled show"}</Text><Text style={styles.meta}>{item.serviceDate} · {formatServiceTime(item.scheduledStartTime ?? null, bootstrap?.timeZone ?? "UTC")}</Text></Pressable>;
        }) : <OperationsEmpty>No shows match this search.</OperationsEmpty>}
      </AppSheet>
    </Page>
  );
}
const useStyles = createThemedStyles((colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  flex2: { flex: 2, minWidth: 0 },
  pressed: { opacity: 0.7 },
  headerActions: { flexDirection: "row", gap: 8 },
  headerButton: { minHeight: 44, paddingHorizontal: 14 },
  mono: { fontFamily: "monospace" },
  label: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  meta: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  hint: { marginTop: -4, color: colors.textFaint, fontFamily, fontSize: 13 },
  tableTitle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10 },
  tableHead: { flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.borderSoft, paddingBottom: 8 },
  colHead: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13 },
  colCh: { width: 36 },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingVertical: 8 },
  rowActive: { backgroundColor: colors.panel, marginHorizontal: -spacing.medium, paddingHorizontal: spacing.medium },
  rule: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.text },
  ch: { color: colors.text, fontFamily: "monospace", fontSize: 17 },
  inputLabel: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  gain: { minWidth: 44, color: colors.text, fontFamily: "monospace", fontSize: 15, textAlign: "right" },
  cell: { minWidth: 52, overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: colors.borderSoft, color: colors.textFaint, fontFamily: "monospace", fontSize: 13, textAlign: "center", paddingVertical: 4 },
  cellOn: { borderColor: colors.text, color: colors.text },
  cellMuted: { borderColor: colors.redBorder, color: colors.red },
  empty: { alignItems: "center", borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: 20 },
  split: { flexDirection: "row", gap: spacing.large },
  pane: { width: 360, gap: 10, borderLeftWidth: 1, borderLeftColor: colors.borderSoft, paddingLeft: spacing.large },
  paneTitle: { color: colors.text, fontFamily, fontSize: 24, fontWeight: "700" },
  editor: { gap: 12 },
  pair: { flexDirection: "row", gap: 10 },
  notes: { minHeight: 88, paddingTop: 13, textAlignVertical: "top" },
  toggleRow: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  toggleLabel: { color: colors.text, fontFamily, fontSize: 15 },
  editorActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  save: { flex: 1 },
  ghost: { minHeight: 48, flex: 1, alignItems: "center", justifyContent: "center" },
  ghostText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  searchRow: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 9, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stage, paddingHorizontal: 12 },
  searchInput: { flex: 1, color: colors.text, fontFamily, fontSize: 15, paddingVertical: 10 },
  showChoice: { gap: 2, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 12 },
  showChoiceSelected: { borderColor: colors.text, backgroundColor: colors.panel },
}));
