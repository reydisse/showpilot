import { ActivityIndicator, Pressable, StyleSheet, Text, type PressableProps } from "react-native";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

type AppButtonProps = PressableProps & {
  label: string;
  loading?: boolean;
  variant?: "primary" | "secondary" | "danger" | "go" | "ghost" | "soft";
};

export function AppButton({ label, loading, variant = "primary", disabled, style, ...props }: AppButtonProps) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const inactive = disabled || loading;
  const progress = loading || /^(?:Waiting for|Checking|Confirming|Syncing|Reconnecting|Refreshing|Loading|Saving|Sending|Preparing|Opening|Working|Finishing|Applying|Deleting|Clearing|Updating|Retrying|Signing out)(?:\s|…|\.\.\.|$)/.test(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: progress }}
      disabled={inactive}
      style={(state) => [
        styles.base,
        styles[variant],
        state.pressed && styles.pressed,
        inactive && styles.disabled,
        typeof style === "function" ? style(state) : style,
      ]}
      {...props}
    >
      {progress ? (
        <ActivityIndicator color={variant === "primary" || variant === "go" ? colors.black : colors.text} />
      ) : (
        <Text style={[styles.label, (variant === "primary" || variant === "go") && styles.primaryLabel, variant === "danger" && styles.dangerLabel, variant === "ghost" && styles.ghostLabel, variant === "soft" && styles.softLabel]} maxFontSizeMultiplier={1.5}>{label}</Text>
      )}
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  base: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.medium,
    borderWidth: 1,
    paddingHorizontal: 18,
  },
  primary: { backgroundColor: colors.amber, borderColor: colors.amber },
  secondary: { backgroundColor: colors.panelStrong, borderColor: colors.border },
  danger: { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
  go: { backgroundColor: colors.green, borderColor: colors.green },
  ghost: { backgroundColor: "transparent", borderColor: "transparent" },
  // Soft: a recovery action (Retry) that should be noticed without being the primary.
  soft: { backgroundColor: colors.amberSoft, borderColor: colors.amberBorder },
  pressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.45 },
  label: { flexShrink: 1, color: colors.text, fontFamily, fontSize: 15, lineHeight: 20, fontWeight: "700", textAlign: "center" },
  primaryLabel: { color: colors.black },
  dangerLabel: { color: colors.red },
  ghostLabel: { color: colors.textMuted, fontWeight: "500" },
  softLabel: { color: colors.amberText },
}));
