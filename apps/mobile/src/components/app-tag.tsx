import { StyleSheet, Text } from "react-native";
import { createThemedStyles, fontFamily, useAppTheme } from "@/theme/tokens";

export type AppTagTone = "neutral" | "ok" | "warn" | "danger" | "strong";

/** The kit's status tag: a 1px outline and coloured text. Never a filled chip. */
export function AppTag({ label, tone = "neutral" }: { label: string; tone?: AppTagTone }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const color = tone === "ok" ? colors.green : tone === "warn" ? colors.warn : tone === "danger" ? colors.red : tone === "strong" ? colors.text : colors.textMuted;
  const border = tone === "ok" ? colors.greenBorder : tone === "warn" ? colors.warn : tone === "danger" ? colors.redBorder : tone === "strong" ? colors.text : colors.border;
  return <Text numberOfLines={1} style={[styles.tag, { color, borderColor: border }]}>{label}</Text>;
}

const useStyles = createThemedStyles(() => StyleSheet.create({
  tag: { alignSelf: "flex-start", overflow: "hidden", borderRadius: 6, borderWidth: 1, fontFamily, fontSize: 13, lineHeight: 18, fontWeight: "500", paddingHorizontal: 8, paddingVertical: 2 },
}));
