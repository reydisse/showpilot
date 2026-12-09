import { FailureText } from "@/components/failure-text";
import { StyleSheet } from "react-native";
import { AppButton } from "./app-button";
import { ConfirmSheet } from "./app-sheet";
import { createThemedStyles, fontFamily } from "@/theme/tokens";
import type { TimecodeClockDraft } from "../lib/timecode-clock-recovery";

export function TimecodeClockConfirmation({ review, showName, changed, active, onCancel, onReview, onConfirm }: {
  review: NonNullable<TimecodeClockDraft["review"]>; showName: string; changed: boolean; active: boolean;
  onCancel: () => void; onReview: () => void; onConfirm: () => void;
}) {
  const styles = useStyles();
  const { command } = review;
  const target = command.kind === "seek" ? [command.timecode.hours, command.timecode.minutes, command.timecode.seconds, command.timecode.frames].map(value => String(value).padStart(2, "0")).join(":")
    : `${command.format.frameRate} fps ${command.format.dropFrame.toUpperCase()}`;
  return <ConfirmSheet
    visible
    title={command.kind === "seek" ? "Change clock position?" : "Reformat timeline?"}
    body={command.kind === "seek" ? `${review.from} → ${target}. This changes the shared clock for every operator on ${showName}. Large jumps pause automation for review; fired cues stay fired.`
      : `${command.expected.format.frameRate} fps ${command.expected.format.dropFrame.toUpperCase()} → ${target} on ${showName}. Cue frame positions are recalculated. Automation pauses and fired cues stay fired.`}
    cancelLabel="Keep current clock"
    confirmLabel={command.kind === "seek" ? "Confirm clock change" : "Confirm reformat"}
    tone="primary"
    disabled={!active || changed}
    onCancel={onCancel}
    onConfirm={onConfirm}
  >
    {changed ? <><FailureText accessibilityRole="alert" style={styles.text}>The show, clock position or format changed. Review the current clock before confirming.</FailureText><AppButton label="Review current clock" variant="secondary" disabled={!active} onPress={onReview} /></> : null}
    {!active ? <FailureText accessibilityRole="alert" style={styles.text}>Connect, claim control and stop the source before confirming this change.</FailureText> : null}
  </ConfirmSheet>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  text: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
}));
