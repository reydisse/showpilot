import type { PropsWithChildren, ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton } from "@/components/app-button";
import { createThemedStyles, fontFamily, radii, spacing } from "@/theme/tokens";

/**
 * The kit's sheet: slides up from the bottom on a phone, a centred dialog on iPad.
 * Tapping the scrim closes it unless `dismissable` is false (for an in-flight action).
 */
export function AppSheet({ visible, title, body, onClose, dismissable = true, footer, children }: PropsWithChildren<{
  visible: boolean;
  title: string;
  body?: string;
  onClose: () => void;
  dismissable?: boolean;
  footer?: ReactNode;
}>) {
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const dialog = Math.min(width, height) >= 700;
  return (
    <Modal visible={visible} transparent animationType={dialog ? "fade" : "slide"} onRequestClose={dismissable ? onClose : () => undefined} supportedOrientations={["portrait", "landscape"]}>
      <View style={[styles.root, dialog && styles.rootDialog]}>
        <Pressable accessibilityLabel="Close" accessibilityRole="button" disabled={!dismissable} style={StyleSheet.absoluteFill} onPress={onClose} />
        <SafeAreaView edges={dialog ? [] : ["bottom"]} style={[styles.sheet, dialog && styles.dialog]}>
          {dialog ? null : <View style={styles.handle} />}
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} style={styles.scroll}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {body ? <Text style={styles.body}>{body}</Text> : null}
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export type ConfirmTone = "danger" | "go" | "primary" | "secondary";

/** A confirm: the safe choice on top, the action that changes something below it. */
export function ConfirmSheet({ visible, title, body, cancelLabel = "Cancel", confirmLabel, tone = "danger", disabled, loading, onCancel, onConfirm, children }: PropsWithChildren<{
  visible: boolean;
  title: string;
  body?: string;
  cancelLabel?: string;
  confirmLabel: string;
  tone?: ConfirmTone;
  disabled?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  return (
    <AppSheet
      visible={visible}
      title={title}
      body={body}
      onClose={onCancel}
      dismissable={!loading}
      footer={(
        <>
          <AppButton label={cancelLabel} variant="secondary" disabled={loading} onPress={onCancel} />
          <AppButton label={confirmLabel} variant={tone} loading={loading} disabled={disabled} onPress={onConfirm} />
        </>
      )}
    >
      {children}
    </AppSheet>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  rootDialog: { justifyContent: "center", alignItems: "center", padding: spacing.large },
  sheet: { maxHeight: "92%", borderTopLeftRadius: radii.large, borderTopRightRadius: radii.large, borderWidth: 1, borderBottomWidth: 0, borderColor: colors.border, backgroundColor: colors.stageRaised },
  dialog: { width: "100%", maxWidth: 520, borderRadius: radii.large, borderBottomWidth: 1 },
  handle: { alignSelf: "center", width: 36, height: 4, marginTop: 8, borderRadius: 2, backgroundColor: colors.border },
  scroll: { flexGrow: 0 },
  content: { gap: 12, padding: spacing.large, paddingBottom: spacing.medium },
  title: { color: colors.text, fontFamily, fontSize: 20, lineHeight: 26, fontWeight: "700" },
  body: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22 },
  footer: { gap: 10, paddingHorizontal: spacing.large, paddingBottom: spacing.large },
}));
