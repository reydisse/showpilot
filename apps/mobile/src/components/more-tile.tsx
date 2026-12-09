import type { ModuleId } from "@showpilot/shared";
import type { ComponentType } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useWorkspace } from "@/providers/workspace-provider";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

type Icon = ComponentType<{ color: string; size: number; strokeWidth?: number }>;

/** A 60px tool tile on the More screen. */
export function MoreTile({ icon: Icon, title, note, onPress }: {
  icon: Icon;
  title: string;
  /** A short second line, e.g. "Operator" for operator-only tools. */
  note?: string;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={note ? `${title}, ${note}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <Icon color={colors.textMuted} size={20} strokeWidth={1.8} />
      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.title} maxFontSizeMultiplier={1.4}>{title}</Text>
        {note ? <Text numberOfLines={1} style={styles.note} maxFontSizeMultiplier={1.4}>{note}</Text> : null}
      </View>
    </Pressable>
  );
}

export interface MoreTileSpec {
  key: string;
  icon: Icon;
  title: string;
  note?: string;
  module?: ModuleId;
  /** Role or permission check; hidden tiles leave no gap. */
  visible: boolean;
  onPress: () => void;
}

/** A labelled group of tiles, two per row. Hidden tiles and tiles whose module is off are dropped before layout. */
export function MoreGroup({ label, tiles }: { label: string; tiles: MoreTileSpec[] }) {
  const styles = useStyles();
  const workspace = useWorkspace();
  const shown = tiles.filter((tile) => tile.visible && (!tile.module || workspace.modules.includes(tile.module)));
  if (shown.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text style={styles.label} accessibilityRole="header">{label}</Text>
      <View style={styles.grid}>
        {shown.map(({ key, visible: _visible, module: _module, ...tile }) => (
          <View key={key} style={styles.cell}><MoreTile {...tile} /></View>
        ))}
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  group: { gap: 10 },
  label: { color: colors.textFaint, fontFamily, fontSize: 12, fontWeight: "600", letterSpacing: 1.2 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -5, rowGap: 10 },
  cell: { width: "50%", paddingHorizontal: 5 },
  tile: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: radii.small,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.stageRaised,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.panel },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  note: { color: colors.textFaint, fontFamily, fontSize: 13 },
}));
