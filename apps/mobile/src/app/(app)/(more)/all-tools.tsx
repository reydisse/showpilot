import ChevronRight from "lucide-react-native/icons/chevron-right";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { MoreTileSpec } from "@/components/more-tile";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useToolGroups } from "@/hooks/use-tool-groups";
import { useWorkspace } from "@/providers/workspace-provider";
import { createThemedStyles, fontFamily, radii, spacing, useAppTheme } from "@/theme/tokens";

/** One line each, shortened from the More descriptions. */
const DESCRIPTIONS: Record<string, string> = {
  board: "Live crew status and check-in QR",
  checklist: "Prepare each department",
  checkin: "Check crew in by ID or name",
  cues: "Department columns on the rundown",
  reports: "Outcomes, handoffs, notes",
  pm: "Show readiness at a glance",
  incidents: "Report and follow to resolution",
  timecode: "SMPTE relay and automation",
  devices: "Venue and Bridge equipment",
  audio: "Input list, patch, gain",
  stream: "Live inputs and destinations",
  multi: "RTMP destinations",
  "lower-thirds": "Graphics on air",
  assets: "Production equipment",
  tm: "Tech readiness at a glance",
  roster: "Production identities",
  members: "Invites and roles",
  access: "Weekly or ongoing access",
};

const GROUPS: { label: string; keys: string[] }[] = [
  { label: "SHOW", keys: ["board", "checklist", "checkin", "cues", "reports", "pm"] },
  { label: "LIVE", keys: ["incidents", "timecode"] },
  { label: "TECH", keys: ["devices", "audio", "stream", "multi", "lower-thirds", "assets", "tm"] },
  { label: "TEAM", keys: ["roster", "members", "access"] },
];

/** Every native tool this role can open, in one list. Phone rows; iPad three-column cards. */
export default function AllToolsScreen() {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { organization } = useMobileBootstrap();
  const workspace = useWorkspace();
  const tools = useToolGroups();
  const all = [...tools.show, ...tools.production, ...tools.tech, ...tools.team];
  const enabled = (spec: MoreTileSpec) => spec.visible && (!spec.module || workspace.modules.includes(spec.module));
  const groups = GROUPS.map((group) => ({
    label: group.label,
    items: group.keys.map((key) => all.find((spec) => spec.key === key)).filter((spec): spec is MoreTileSpec => Boolean(spec && enabled(spec))),
  })).filter((group) => group.items.length > 0);
  const columns = width >= 1000 ? 3 : width >= 700 ? 2 : 1;

  return (
    <Page backTo="/operations" backLabel="Back to More" eyebrow={organization?.name?.toUpperCase()} title="All tools" maxWidth={columns > 1 ? 2000 : undefined}>
      {groups.length === 0 ? <Text style={styles.empty}>No tools are available for your role in this workspace.</Text> : null}
      {groups.map((group) => (
        <View key={group.label} style={styles.group}>
          <Text style={styles.label}>{group.label}</Text>
          <View style={columns > 1 ? styles.grid : styles.list}>
            {group.items.map((spec) => (
              <ToolRow key={spec.key} spec={spec} card={columns > 1} width={columns > 1 ? `${100 / columns - 1}%` : undefined} />
            ))}
          </View>
        </View>
      ))}
    </Page>
  );
}

function ToolRow({ spec, card, width }: { spec: MoreTileSpec; card: boolean; width?: `${number}%` }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const Icon = spec.icon;
  const description = DESCRIPTIONS[spec.key];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={description ? `${spec.title}. ${description}` : spec.title}
      onPress={spec.onPress}
      style={({ pressed }) => [card ? styles.card : styles.row, width ? { width } : null, pressed && styles.pressed]}
    >
      <View style={styles.tile}><Icon color={colors.textMuted} size={18} strokeWidth={1.8} /></View>
      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.title}>{spec.title}</Text>
        {description ? <Text numberOfLines={2} style={styles.detail}>{description}</Text> : null}
      </View>
      <ChevronRight color={colors.textMuted} size={18} />
    </Pressable>
  );
}

const useStyles = createThemedStyles((colors) => StyleSheet.create({
  empty: { color: colors.textMuted, fontFamily, fontSize: 15, lineHeight: 22 },
  group: { gap: 10, marginTop: 8 },
  label: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  list: { marginHorizontal: -spacing.medium, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSoft },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingHorizontal: spacing.medium, paddingVertical: 10 },
  card: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, borderRadius: radii.large, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.stageRaised, padding: spacing.medium },
  pressed: { opacity: 0.7 },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  detail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
}));
