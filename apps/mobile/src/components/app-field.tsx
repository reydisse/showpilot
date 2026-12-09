import { forwardRef, useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { FailureText } from "@/components/failure-text";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

type AppFieldProps = TextInputProps & {
  label: string;
  error?: string;
};

export const AppField = forwardRef<TextInput, AppFieldProps>(function AppField(
  { label, error, style, onFocus, onBlur, ...props },
  ref,
) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const readOnly = props.editable === false;
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        autoCapitalize="none"
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.text}
        onFocus={(event) => { setFocused(true); onFocus?.(event); }}
        onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        style={[styles.input, focused && styles.inputFocus, readOnly && styles.inputReadOnly, error && styles.inputError, style]}
        {...props}
      />
      {error ? <FailureText accessibilityRole="alert" style={styles.error}>{error}</FailureText> : null}
    </View>
  );
});

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  group: { gap: 8 },
  label: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "500" },
  input: {
    minHeight: 52,
    borderRadius: radii.medium,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.stageRaised,
    color: colors.text,
    fontFamily,
    fontSize: 16,
    paddingHorizontal: 15,
  },
  // Kit states: focus is an ink border, read-only is dashed, error is red with a 13px message.
  inputFocus: { borderColor: colors.text },
  inputReadOnly: { borderStyle: "dashed", color: colors.textMuted },
  inputError: { borderColor: colors.red },
  error: { color: colors.red, fontFamily, fontSize: 13 },
}));
