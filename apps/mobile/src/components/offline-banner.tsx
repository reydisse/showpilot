import { onlineManager } from "@tanstack/react-query";
import WifiOff from "lucide-react-native/icons/wifi-off";
import { useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

export function useOnline() {
  return useSyncExternalStore(onlineManager.subscribe.bind(onlineManager), () => onlineManager.isOnline(), () => true);
}

/** One calm banner under the header while the device is offline. No spinners. */
export function OfflineBanner() {
  const online = useOnline();
  const { colors } = useAppTheme();
  const styles = useStyles();
  if (online) return null;
  return (
    <View accessibilityRole="alert" style={styles.banner}>
      <WifiOff color={colors.amberText} size={18} />
      <View style={styles.copy}>
        <Text style={styles.title}>You’re offline</Text>
        <Text style={styles.body}>Showing the last saved data. Run controls lock until you reconnect; chat messages wait to send.</Text>
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  banner: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: radii.small, borderWidth: 1, borderColor: colors.amberBorder, backgroundColor: colors.amberSoft, padding: 12 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  body: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
}));
