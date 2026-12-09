import { FailureText } from "@/components/failure-text";
import { plainFailure } from "@showpilot/shared/ui-feedback";
import type { PropsWithChildren, ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { createThemedStyles, fontFamily, radii, spacing } from "@/theme/tokens";

export function OperationsPanel({ title, detail, action, children }: PropsWithChildren<{ title: string; detail?: string; action?: ReactNode }>) {
  const styles = useStyles();
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <View style={styles.panelCopy}>
          <Text style={styles.panelTitle}>{title}</Text>
          {detail ? <Text style={styles.panelDetail}>{detail}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

export function OperationsStat({ label, value, tone = "default" }: { label: string; value: string | number; tone?: "default" | "good" | "warning" | "danger" }) {
  const styles = useStyles();
  const toneStyle = tone === "good" ? styles.goodStat : tone === "warning" ? styles.warningStat : tone === "danger" ? styles.dangerStat : undefined;
  return (
    <View style={[styles.stat, toneStyle]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export function OperationsRow({ title, detail, status, onPress }: { title: string; detail?: string; status?: string; onPress?: () => void }) {
  const styles = useStyles();
  const content = (
    <>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {status ? <Text style={styles.status}>{status}</Text> : null}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>{content}</Pressable>
  ) : <View style={styles.row}>{content}</View>;
}

export function OperationsEmpty({ children }: PropsWithChildren) {
  const styles = useStyles();
  return <Text style={styles.empty}>{children}</Text>;
}

export function OperationsError({ message }: { message: string }) {
  const styles = useStyles();
  return <FailureText accessibilityRole="alert" style={styles.error}>{plainFailure(message)}</FailureText>;
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  // The kit's card: 14 radius, 1px border, 15/600 title, 13 meta. No heavy weights, no yellow.
  panel: { gap: spacing.medium, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  panelHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  panelCopy: { flex: 1, minWidth: 0, gap: 3 },
  panelTitle: { flexShrink: 1, color: colors.text, fontFamily, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  panelDetail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  stat: { minWidth: 92, flex: 1, gap: 3, borderRadius: radii.medium, backgroundColor: colors.panel, padding: 13 },
  goodStat: { borderWidth: 1, borderColor: colors.greenBorder },
  warningStat: { borderWidth: 1, borderColor: colors.warn },
  dangerStat: { borderWidth: 1, borderColor: colors.redBorder },
  statValue: { flexShrink: 1, color: colors.text, fontFamily: "monospace", fontSize: 22, lineHeight: 28, fontWeight: "600" },
  statLabel: { flexShrink: 1, color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft, paddingVertical: 10 },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { flexShrink: 1, color: colors.text, fontFamily, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  rowDetail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  status: { flexShrink: 1, overflow: "hidden", borderRadius: 6, borderWidth: 1, borderColor: colors.border, color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18, paddingHorizontal: 8, paddingVertical: 2, textTransform: "capitalize" },
  pressed: { opacity: 0.65 },
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 21, textAlign: "center", paddingVertical: 18 },
  error: { borderRadius: radii.medium, borderWidth: 1, borderColor: colors.redBorder, backgroundColor: colors.redSoft, color: colors.red, fontFamily, fontSize: 13, lineHeight: 19, padding: 12 },
}));
