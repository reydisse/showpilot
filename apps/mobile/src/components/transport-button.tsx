import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

export type TransportTone = "go" | "primary" | "secondary" | "quiet" | "danger" | "armed";

/**
 * The Run transport. Green "go" is only for run actions (Start show, Next cue),
 * matching web. "armed" is the second tap of a two-tap action such as ±30s.
 */
export function TransportButton({ label, icon, tone = "secondary", size = "phone", disabled, iconOnly, onPress, accessibilityHint }: {
  label: string;
  icon?: ReactNode;
  tone?: TransportTone;
  size?: "phone" | "compact";
  disabled?: boolean;
  /** Show only the icon; the label still reaches screen readers. */
  iconOnly?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
}) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const textColor = tone === "go" || tone === "primary" ? colors.black : tone === "danger" ? colors.red : tone === "quiet" ? colors.textMuted : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        size === "compact" ? styles.compact : styles.phone,
        iconOnly && styles.iconOnly,
        styles[tone],
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {icon}
      {iconOnly ? null : (
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3} style={[styles.label, size === "compact" && styles.labelCompact, { color: textColor }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  base: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: radii.small, borderWidth: 1, paddingHorizontal: 12 },
  phone: { minHeight: 56, flex: 1 },
  compact: { minHeight: 44, flex: 1 },
  iconOnly: { flex: 0, width: 64 },
  go: { backgroundColor: colors.green, borderColor: colors.green },
  secondary: { backgroundColor: colors.panel, borderColor: colors.border },
  quiet: { backgroundColor: "transparent", borderColor: colors.border },
  danger: { backgroundColor: "transparent", borderColor: colors.redBorder },
  primary: { backgroundColor: colors.amber, borderColor: colors.amber },
  // Armed: the second tap of a two-tap action. An ink outline, so it reads as "confirm" not "go".
  armed: { backgroundColor: colors.panel, borderColor: colors.text, borderWidth: 2 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  label: { fontFamily, fontSize: 17, fontWeight: "700", flexShrink: 1 },
  labelCompact: { fontSize: 15, fontWeight: "600" },
}));
