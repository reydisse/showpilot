import Check from "lucide-react-native/icons/check";
import { StyleSheet, View } from "react-native";
import { createThemedStyles, useAppTheme } from "@/theme/tokens";

/**
 * The kit checkbox: a 28 box. Done is a green fill because it is a status, not an action.
 * Pass `tone="ink"` where the box is a choice rather than a status (draft suggestions).
 */
export function AppCheckbox({ checked, tone = "ok" }: { checked: boolean; tone?: "ok" | "ink" }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const fill = tone === "ok" ? colors.green : colors.text;
  return (
    <View style={[styles.box, checked && { backgroundColor: fill, borderColor: fill }]}>
      {checked ? <Check color={colors.black} size={18} strokeWidth={3} /> : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  box: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 7, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.stageRaised },
}));
