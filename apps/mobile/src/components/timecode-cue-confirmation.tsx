import { FailureText } from "@/components/failure-text";
import { StyleSheet } from "react-native";
import { AppButton } from "./app-button";
import { ConfirmSheet, type ConfirmTone } from "./app-sheet";
import { createThemedStyles, fontFamily } from "@/theme/tokens";
import { cueControlLabels, type MobileCueControlReview } from "../lib/timecode-cue-control-recovery";

/** Firing is a run action (green); removing or disabling stops a cue (danger); the rest are neutral. */
function toneFor(operation: MobileCueControlReview["command"]["operation"]): ConfirmTone {
  if (operation === "fire" || operation === "retry" || operation === "refire") return "go";
  if (operation === "remove" || operation === "disable") return "danger";
  return "secondary";
}

export function TimecodeCueConfirmation({ review, showName, changed, active, error, onCancel, onReview, onConfirm }: {
  review: MobileCueControlReview; showName: string; changed: boolean; active: boolean; error: string | null;
  onCancel: () => void; onReview: () => void; onConfirm: () => void;
}) {
  const styles = useStyles();
  const label = cueControlLabels[review.command.operation];
  return <ConfirmSheet
    visible
    title={`${label}?`}
    body={`${review.label} · ${showName}. ${review.detail}`}
    cancelLabel="Keep current cues"
    confirmLabel={label}
    tone={toneFor(review.command.operation)}
    disabled={!active || changed}
    onCancel={onCancel}
    onConfirm={onConfirm}
  >
    {changed ? <><FailureText accessibilityRole="alert" style={styles.text}>The cue, timeline, clock or automation state changed. Review the current state before confirming.</FailureText><AppButton label="Review current cues" variant="secondary" disabled={!active} onPress={onReview} /></> : null}
    {error ? <FailureText accessibilityRole="alert" style={styles.text}>{error}</FailureText> : null}
    {!active ? <FailureText accessibilityRole="alert" style={styles.text}>Connect and claim control before confirming.</FailureText> : null}
  </ConfirmSheet>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  text: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
}));
