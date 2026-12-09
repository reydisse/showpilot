import { QuietActivity } from "@/components/quiet-activity";
import { FailureText } from "@/components/failure-text";
import { draftChanged, parseRundownDuration } from "@/lib/rundown-item-draft";
import X from "lucide-react-native/icons/x";
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { AppButton } from "@/components/app-button";
import { AppField } from "@/components/app-field";
import { ConfirmSheet } from "@/components/app-sheet";
import { Page } from "@/components/page";
import type { RundownItem } from "@/lib/mobile-api";
import type { useRundownItemEditor } from "../hooks/use-rundown-item-editor";
import { RundownItemRecovery } from "./rundown-item-recovery";
import {
  createThemedStyles,
  fontFamily,
  radii,
  spacing,
  useAppTheme,
} from "@/theme/tokens";

const ITEM_TYPES = [
  ["segment", "Segment"],
  ["song", "Song"],
  ["header", "Section"],
  ["prayer", "Prayer"],
  ["announcement", "Announcement"],
  ["offering", "Offering"],
  ["custom", "Custom"],
] as const;

export { parseRundownDuration } from "@/lib/rundown-item-draft";

export function RundownItemSheet({
  index,
  item,
  itemCount,
  currentItem,
  currentItemId,
  revision,
  canEdit,
  onClose,
  onDelete,
  state,
  items,
  serviceDate,
  docked = false,
  subtitle,
}: {
  index: number;
  item: RundownItem | null;
  itemCount: number;
  currentItem: RundownItem | null;
  currentItemId: string | null;
  revision: number;
  canEdit: boolean;
  onClose: () => void;
  onDelete: (item: RundownItem, revision: number) => void;
  state: ReturnType<typeof useRundownItemEditor>;
  items: RundownItem[];
  serviceDate: string;
  /** iPad landscape: a 460 inspector beside the list instead of a page sheet. */
  docked?: boolean;
  subtitle?: string;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const draft = state.draft;
  const fields = draft?.fields;
  const {
    title = "",
    type = "segment",
    duration = "5:00",
    assignee = "",
    cue = "",
    notes = "",
    hardStop = false,
  } = fields ?? {};
  const setTitle = (title: string) => state.setFields({ title });
  const setType = (type: RundownItem["type"]) => state.setFields({ type });
  const setDuration = (duration: string) => state.setFields({ duration });
  const setAssignee = (assignee: string) => state.setFields({ assignee });
  const setCue = (cue: string) => state.setFields({ cue });
  const setNotes = (notes: string) => state.setFields({ notes });
  const setHardStop = (hardStop: boolean) => state.setFields({ hardStop });
  const locked = !!state.attempt;
  const reviewed =
    !!draft &&
    draft.base.revision === revision &&
    draft.base.serviceDate === serviceDate;
  const [removal, setRemoval] = useState<{
    item: RundownItem;
    revision: number;
    active: boolean;
  } | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  function reviewRemoval() {
    if (canEdit && !locked && currentItem)
      setRemoval({
        item: currentItem,
        revision,
        active: currentItem.id === currentItemId,
      });
  }
  const durationMs = parseRundownDuration(duration);
  const valid =
    title.trim().length > 0 && (type === "header" || durationMs !== null);

  const saveDisabled = !valid || !canEdit || locked || !reviewed || Boolean(removal);
  // Cancel only asks when there is something to lose (approved proposal). An in-flight
  // save keeps its draft so the recovery controls are still there when you come back.
  function requestClose() {
    if (locked) return onClose();
    if (draft && draftChanged(draft)) return setConfirmDiscard(true);
    state.discard();
    onClose();
  }
  const discardSheet = (
    <ConfirmSheet
      visible={confirmDiscard}
      title={item ? "Discard unsaved changes?" : "Discard this new item?"}
      body={item ? `Your edits to “${item.title}” have not been saved.` : `“${title.trim() || "This item"}” has not been added to the show.`}
      cancelLabel="Keep editing"
      confirmLabel={item ? "Discard changes" : "Discard item"}
      tone="danger"
      onCancel={() => setConfirmDiscard(false)}
      onConfirm={() => {
        setConfirmDiscard(false);
        state.discard();
        onClose();
      }}
    />
  );
  const scroll = (
          <ScrollView
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <AppField
              editable={!locked}
              autoCapitalize="sentences"
              label="Title"
              maxLength={500}
              onChangeText={setTitle}
              placeholder="Welcome and opening"
              value={title}
            />
            <View style={styles.group}>
              <Text style={styles.label}>Item type</Text>
              <View accessibilityRole="radiogroup" style={styles.typeGrid}>
                {ITEM_TYPES.map(([value, label]) => {
                  const selected = type === value;
                  return (
                    <Pressable
                      accessibilityRole="radio"
                      aria-checked={selected}
                      disabled={locked}
                      accessibilityState={{
                        checked: selected,
                        disabled: locked,
                      }}
                      key={value}
                      onPress={() => setType(value)}
                      style={[
                        styles.typeChoice,
                        selected && styles.typeChoiceActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.typeText,
                          selected && styles.typeTextActive,
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            {type !== "header" ? (
              <AppField
                editable={!locked}
                autoCapitalize="none"
                error={
                  duration && durationMs === null
                    ? "Use minutes, M:SS, or H:MM:SS."
                    : undefined
                }
                keyboardType="numbers-and-punctuation"
                label="Assigned duration"
                maxLength={10}
                onChangeText={setDuration}
                placeholder="5:00"
                value={duration}
              />
            ) : null}
            <AppField
              editable={!locked}
              autoCapitalize="words"
              label="Assignee"
              maxLength={500}
              onChangeText={setAssignee}
              placeholder="Host or department"
              value={assignee}
            />
            <AppField
              editable={!locked}
              autoCapitalize="characters"
              label="Cue"
              maxLength={2_000}
              onChangeText={setCue}
              placeholder="GO when music resolves"
              value={cue}
            />
            <AppField
              editable={!locked}
              autoCapitalize="sentences"
              label="Notes"
              maxLength={20_000}
              multiline
              onChangeText={setNotes}
              placeholder="Operator notes visible with this item"
              style={styles.notesInput}
              value={notes}
            />
            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text style={styles.switchTitle}>Hard stop</Text>
                <Text style={styles.switchHint}>
                  Flag this item as a timing boundary.
                </Text>
              </View>
              <Switch
                disabled={locked}
                accessibilityLabel="Hard stop"
                onValueChange={setHardStop}
                thumbColor={colors.text}
                trackColor={{ false: colors.border, true: "#F5A524" }}
                value={hardStop}
              />
            </View>
            {item ? (
              <View style={styles.itemActions}>
                <Pressable
                  accessibilityLabel="Move rundown item up"
                  accessibilityRole="button"
                  disabled={
                    !canEdit ||
                    locked ||
                    !reviewed ||
                    Boolean(removal) ||
                    index <= 0
                  }
                  onPress={() => state.submit("up")}
                  style={[
                    styles.itemAction,
                    (!canEdit ||
                      locked ||
                      !reviewed ||
                      Boolean(removal) ||
                      index <= 0) &&
                      styles.disabled,
                  ]}
                >
                  <Text style={styles.itemActionText}>Move up</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="Move rundown item down"
                  accessibilityRole="button"
                  disabled={
                    !canEdit ||
                    locked ||
                    !reviewed ||
                    Boolean(removal) ||
                    index >= itemCount - 1
                  }
                  onPress={() => state.submit("down")}
                  style={[
                    styles.itemAction,
                    (!canEdit ||
                      locked ||
                      !reviewed ||
                      Boolean(removal) ||
                      index >= itemCount - 1) &&
                      styles.disabled,
                  ]}
                >
                  <Text style={styles.itemActionText}>Move down</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="Delete rundown item"
                  accessibilityRole="button"
                  disabled={!canEdit || locked || !currentItem}
                  onPress={reviewRemoval}
                  style={[
                    styles.itemAction,
                    styles.deleteAction,
                    (!canEdit || locked || !currentItem) && styles.disabled,
                  ]}
                >
                  <Text style={[styles.itemActionText, styles.deleteText]}>
                    Delete
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {removal ? (
              <View style={styles.group}>
                <Text style={styles.switchTitle}>
                  Remove “{removal.item.title}” from this show?
                </Text>
                <Text style={styles.switchHint}>
                  {removal.active
                    ? "This is the current item. Removing it stops its timer for all operators. Undo restores the item but does not restart it."
                    : "This removes only this item for all operators. Undo is available briefly after removal."}
                </Text>
                <Text style={styles.switchHint}>
                  Removing the item discards the unsaved fields in this editor.
                </Text>
                {!currentItem ? (
                  <FailureText accessibilityRole="alert" style={styles.deleteText}>
                    This item is no longer in the rundown.
                  </FailureText>
                ) : revision !== removal.revision ? (
                  <>
                    <FailureText accessibilityRole="alert" style={styles.deleteText}>
                      The rundown changed. Review the current item before
                      removing it.
                    </FailureText>
                    <AppButton
                      label="Review current item"
                      variant="secondary"
                      disabled={!canEdit}
                      onPress={reviewRemoval}
                    />
                  </>
                ) : null}
                {!canEdit ? (
                  <FailureText accessibilityRole="alert" style={styles.deleteText}>
                    Reconnect with editing access before removing an item.
                  </FailureText>
                ) : null}
                <AppButton
                  label="Keep item"
                  variant="secondary"
                  onPress={() => setRemoval(null)}
                />
                <AppButton
                  label="Confirm item removal"
                  variant="danger"
                  disabled={
                    !canEdit ||
                    locked ||
                    !currentItem ||
                    revision !== removal.revision
                  }
                  onPress={() => {
                    if (
                      !canEdit ||
                      locked ||
                      !currentItem ||
                      revision !== removal.revision
                    )
                      return;
                    onDelete(removal.item, removal.revision);
                    setRemoval(null);
                  }}
                />
              </View>
            ) : null}
            <RundownItemRecovery
              state={state}
              revision={revision}
              serviceDate={serviceDate}
              items={items}
              canEdit={canEdit}
              onClose={onClose}
            />
          </ScrollView>
  );

  if (docked) {
    return (
      <View style={styles.dock}>
        <View style={styles.dockHeader}>
          <View style={styles.dockCopy}>
            <Text numberOfLines={1} style={styles.dockTitle}>{item ? "Edit item" : "New item"}</Text>
            {subtitle ? <Text numberOfLines={1} style={styles.dockSubtitle}>{subtitle}</Text> : null}
          </View>
          {state.attempt?.kind === "pending" ? <QuietActivity /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Close the item editor" hitSlop={8} onPress={requestClose} style={styles.dockClose}>
            <X color={colors.textMuted} size={20} />
          </Pressable>
        </View>
        <View style={styles.dockBody}>{scroll}</View>
        <View style={styles.dockFooter}>
          <AppButton label="Cancel" variant="secondary" onPress={requestClose} style={styles.flex} />
          <AppButton label={state.attempt?.kind === "pending" ? "Saving…" : item ? "Save item" : "Add item"} disabled={saveDisabled} onPress={() => state.submit()} style={styles.flex} />
        </View>
        {discardSheet}
      </View>
    );
  }

  return (
    <Modal
      animationType="slide"
      onRequestClose={requestClose}
      presentationStyle="pageSheet"
      visible
    >
      <Page scroll={false}>
        <View
          style={{ flex: 1, width: "100%", maxWidth: 680, alignSelf: "center" }}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityLabel="Cancel and close the item editor"
              accessibilityRole="button"
              onPress={requestClose}
              style={styles.headerSide}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <View style={styles.headerCopy}>
              <Text numberOfLines={1} style={styles.heading}>{item ? "Edit item" : "New item"}</Text>
              {state.attempt?.kind === "pending" ? <QuietActivity /> : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item ? "Save item" : "Add item"}
              accessibilityState={{ disabled: !valid || !canEdit || locked || !reviewed || Boolean(removal), busy: state.attempt?.kind === "pending" }}
              disabled={!valid || !canEdit || locked || !reviewed || Boolean(removal)}
              onPress={() => state.submit()}
              style={[styles.save, (!valid || !canEdit || locked || !reviewed || Boolean(removal)) && styles.disabled]}
            >
              <Text style={styles.saveText}>{state.attempt?.kind === "pending" ? "Saving…" : item ? "Save" : "Add"}</Text>
            </Pressable>
          </View>
          {scroll}
        </View>
      </Page>
      {discardSheet}
    </Modal>
  );
}

const useStyles = createThemedStyles((colors) =>
  StyleSheet.create({
    header: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingBottom: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSoft,
    },
    flex: { flex: 1 },
    dock: { width: 460, borderLeftWidth: 1, borderLeftColor: colors.borderSoft, backgroundColor: colors.stage },
    dockHeader: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 10 },
    dockCopy: { flex: 1, minWidth: 0, gap: 2 },
    dockBody: { flex: 1, paddingHorizontal: spacing.medium },
    dockTitle: { color: colors.text, fontFamily, fontSize: 17, fontWeight: "700" },
    dockSubtitle: { color: colors.textMuted, fontFamily, fontSize: 13 },
    dockClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    dockFooter: { flexDirection: "row", gap: 10, borderTopWidth: 1, borderTopColor: colors.borderSoft, padding: spacing.medium },
    headerSide: { minWidth: 64, minHeight: 44, justifyContent: "center" },
    cancelText: { color: colors.textMuted, fontFamily, fontSize: 15 },
    headerCopy: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
    heading: { color: colors.text, fontFamily, fontSize: 17, fontWeight: "700" },
    save: { minWidth: 64, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.amber, paddingHorizontal: 16 },
    saveText: { color: colors.black, fontFamily, fontSize: 15, fontWeight: "700" },
    content: {
      gap: spacing.large,
      paddingVertical: spacing.large,
      paddingBottom: 60,
    },
    group: { gap: 8 },
    label: {
      color: colors.textMuted,
      fontFamily,
      fontSize: 13,
      fontWeight: "600",
    },
    typeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    typeChoice: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.panel,
      paddingHorizontal: 13,
    },
    // Neutral selection keeps yellow for Save.
    typeChoiceActive: {
      borderColor: colors.text,
      backgroundColor: colors.text,
    },
    typeText: {
      color: colors.textMuted,
      fontFamily,
      fontSize: 15,
      fontWeight: "500",
    },
    typeTextActive: { color: colors.stage },
    notesInput: { minHeight: 110, paddingTop: 14, textAlignVertical: "top" },
    switchRow: {
      minHeight: 68,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      borderRadius: radii.medium,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.panel,
      padding: 14,
    },
    switchCopy: { flex: 1, minWidth: 0, gap: 4 },
    switchTitle: {
      color: colors.text,
      fontFamily,
      fontSize: 14,
      fontWeight: "700",
    },
    switchHint: {
      color: colors.textMuted,
      fontFamily,
      fontSize: 12,
      lineHeight: 17,
    },
    itemActions: { flexDirection: "row", gap: 8 },
    itemAction: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      borderRadius: radii.medium,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.panel,
    },
    itemActionText: {
      color: colors.text,
      fontFamily,
      fontSize: 15,
      fontWeight: "600",
    },
    deleteAction: {
      borderColor: colors.redBorder,
      backgroundColor: "transparent",
    },
    deleteText: { color: colors.red },
    disabled: { opacity: 0.35 },
  }),
);
