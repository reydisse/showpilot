import { router, type Tabs } from "expo-router";
import Bell from "lucide-react-native/icons/bell";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import LayoutGrid from "lucide-react-native/icons/layout-grid";
import MessagesSquare from "lucide-react-native/icons/messages-square";
import RadioTower from "lucide-react-native/icons/radio-tower";
import Settings from "lucide-react-native/icons/settings";
import { useState, type ComponentProps, type ComponentType } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BrandMark } from "@/components/brand-mark";
import { WorkspaceSheet } from "@/components/workspace-sheet";
import type { MoreTileSpec } from "@/components/more-tile";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useToolGroups } from "@/hooks/use-tool-groups";
import { authClient } from "@/lib/auth-client";
import { useWorkspace } from "@/providers/workspace-provider";
import { roleLabel } from "@/lib/role-label";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

/** The props expo-router hands a custom tab bar. */
export type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

type Icon = ComponentType<{ color: string; size: number; strokeWidth?: number }>;

export const SIDEBAR_WIDTH = 264;
export const RAIL_WIDTH = 76;

interface Badges {
  chat?: string | number;
  inbox?: string | number;
}

interface NavItem {
  key: string;
  icon: Icon;
  title: string;
  badge?: string | number;
  active: boolean;
  onPress: () => void;
}

/**
 * The iPad shell. Landscape gets the full 264 sidebar; portrait, and Run in landscape,
 * get the 76 rail. Tapping the logo on the rail opens the full sidebar as a drawer.
 */
export function AppSidebar({ tabs, mode, badges }: { tabs: BottomTabBarProps; mode: "full" | "rail"; badges: Badges }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const styles = useStyles();
  const { colors } = useAppTheme();
  const items = useNavItems(tabs, badges, () => setDrawerOpen(false));
  return (
    <>
      <SidebarBody items={items} mode={mode} onLogo={mode === "rail" ? () => setDrawerOpen(true) : undefined} />
      <Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)} supportedOrientations={["portrait", "landscape"]}>
        <View style={styles.drawerRoot}>
          <SidebarBody items={items} mode="full" />
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={[styles.scrim, { backgroundColor: colors.overlay }]} onPress={() => setDrawerOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

/** Which More-stack routes light up each sidebar tool. */
const TOOL_ROUTES: Record<string, string[]> = {
  board: ["show-board"],
  rundown: ["show/[showId]"],
  cues: ["cue-sheets"],
  checklist: ["checklist"],
  checkin: ["checkin"],
  timecode: ["timecode"],
  incidents: ["incidents", "incidents-history"],
  devices: ["devices", "device/[deviceId]"],
};

/** Sidebar rev 4: main destinations, Production, Tech, then All tools for everything else. */
const SIDEBAR_GROUPS: { label: string; keys: string[] }[] = [
  { label: "PRODUCTION", keys: ["rundown", "cues", "checklist", "checkin"] },
  { label: "TECH", keys: ["timecode", "incidents", "devices"] },
];

function activeRoutes(tabs: BottomTabBarProps) {
  const route = tabs.state.routes[tabs.state.index];
  const nested = route?.state as { index?: number; routes?: { name: string }[] } | undefined;
  const inner = route?.name === "(more)" ? nested?.routes?.[nested.index ?? 0]?.name ?? "operations" : null;
  return { tab: route?.name, inner };
}

function useNavItems(tabs: BottomTabBarProps, badges: Badges, after: () => void) {
  const workspace = useWorkspace();
  const tools = useToolGroups();
  const { tab: activeRoute, inner } = activeRoutes(tabs);
  const go = (name: string) => () => {
    after();
    tabs.navigation.navigate(name);
  };
  const enabled = (spec: MoreTileSpec) => spec.visible && (!spec.module || workspace.modules.includes(spec.module));
  const all = [...tools.show, ...tools.production, ...tools.tech, ...tools.team];
  const tool = (spec: MoreTileSpec): NavItem => ({
    key: spec.key,
    icon: spec.icon,
    title: spec.title,
    active: spec.key === "shows" ? activeRoute === "shows" : Boolean(inner && TOOL_ROUTES[spec.key]?.includes(inner)),
    onPress: () => {
      after();
      if (spec.key === "shows") tabs.navigation.navigate("shows");
      else spec.onPress();
    },
  });
  const find = (key: string) => all.find((spec) => spec.key === key && enabled(spec));
  const main: NavItem[] = [
    { key: "run", icon: RadioTower, title: "Run", active: activeRoute === "index", onPress: go("index") },
    ...[find("shows")].filter((spec): spec is MoreTileSpec => Boolean(spec)).map(tool),
    ...(workspace.modules.includes("schedule") ? [{ key: "schedule", icon: CalendarDays, title: "Schedule", active: activeRoute === "schedule", onPress: go("schedule") }] : []),
    ...[find("board")].filter((spec): spec is MoreTileSpec => Boolean(spec)).map(tool),
    ...(workspace.modules.includes("chat") ? [{ key: "chat", icon: MessagesSquare, title: "Chat", badge: badges.chat, active: activeRoute === "chat", onPress: go("chat") }] : []),
    { key: "inbox", icon: Bell, title: "Inbox", badge: badges.inbox, active: activeRoute === "inbox", onPress: go("inbox") },
  ];
  const groups = SIDEBAR_GROUPS.map((group) => ({
    label: group.label,
    items: group.keys.map(find).filter((spec): spec is MoreTileSpec => Boolean(spec)).map(tool),
  })).filter((group) => group.items.length > 0);
  // All tools lights up on More and on every tool the sidebar does not list by name.
  // Profile and Settings are reached from the footer, so they light nothing.
  const listed = new Set([...Object.values(TOOL_ROUTES).flat(), "profile", "settings"]);
  const more: NavItem = { key: "more", icon: LayoutGrid, title: "All tools", active: Boolean(inner && !listed.has(inner)), onPress: () => {
    after();
    router.navigate("/all-tools");
  } };
  return { main, groups, more };
}

function SidebarBody({ items, mode, onLogo }: { items: ReturnType<typeof useNavItems>; mode: "full" | "rail"; onLogo?: () => void }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { organization, data } = useMobileBootstrap();
  const { data: session } = authClient.useSession();
  const rail = mode === "rail";
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const name = session?.user.name || session?.user.email || "Profile";
  return (
    <SafeAreaView edges={["top", "bottom", "left"]} style={[styles.sidebar, { width: rail ? RAIL_WIDTH : SIDEBAR_WIDTH }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onLogo ? "Open menu" : "ShowPilot"}
        disabled={!onLogo}
        onPress={onLogo}
        style={[styles.brand, rail && styles.brandRail]}
      >
        <BrandMark size={22} />
        {rail ? null : <Text style={styles.brandText}>ShowPilot</Text>}
      </Pressable>
      {rail ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={`Workspace ${organization?.name ?? ""}. Switch workspace`} onPress={() => setWorkspaceOpen(true)} style={({ pressed }) => [styles.workspace, pressed && styles.pressed]}>
          <Text numberOfLines={1} style={styles.workspaceText}>{organization?.name ?? "Workspace"}</Text>
          <ChevronRight color={colors.textMuted} size={16} />
        </Pressable>
      )}
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {items.main.map((item) => <Row key={item.key} item={item} rail={rail} />)}
        {items.groups.map((group) => (
          <View key={group.label} style={styles.group}>
            {rail ? <View style={styles.divider} /> : <Text style={styles.groupLabel}>{group.label}</Text>}
            {group.items.map((item) => <Row key={item.key} item={item} rail={rail} />)}
          </View>
        ))}
        <View style={styles.group}>
          {rail ? <View style={styles.divider} /> : null}
          <Row item={items.more} rail={rail} />
        </View>
      </ScrollView>
      <View style={[styles.footer, rail && styles.footerRail]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}. Profile`} onPress={() => router.push("/profile")} style={[styles.person, rail && styles.personRail]}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{initials(name)}</Text></View>
          {rail ? null : (
            <View style={styles.personCopy}>
              <Text numberOfLines={1} style={styles.personName}>{name}</Text>
              {data?.identity.role ? <Text numberOfLines={1} style={styles.personRole}>{roleLabel(data.identity.role)}</Text> : null}
            </View>
          )}
        </Pressable>
        {rail ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={8} onPress={() => router.push("/settings")} style={styles.gear}>
            <Settings color={colors.textMuted} size={18} />
          </Pressable>
        )}
      </View>
      <WorkspaceSheet visible={workspaceOpen} onClose={() => setWorkspaceOpen(false)} />
    </SafeAreaView>
  );
}

function Row({ item, rail }: { item: NavItem; rail: boolean }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const Icon = item.icon;
  const color = item.active ? colors.text : colors.textMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.badge ? `${item.title}, ${item.badge} unread` : item.title}
      accessibilityState={{ selected: item.active }}
      onPress={item.onPress}
      style={({ pressed }) => [styles.row, rail && styles.rowRail, item.active && styles.rowActive, pressed && styles.pressed]}
    >
      <View>
        <Icon color={color} size={20} strokeWidth={item.active ? 2.1 : 1.8} />
        {rail && item.badge ? <Text numberOfLines={1} style={[styles.badge, styles.badgeDot]}>{item.badge}</Text> : null}
      </View>
      {rail ? null : <Text numberOfLines={1} style={[styles.rowText, item.active && styles.rowTextActive]}>{item.title}</Text>}
      {!rail && item.badge ? <Text style={styles.badge}>{item.badge}</Text> : null}
    </Pressable>
  );
}

function initials(name: string) {
  return name.split(/[\s@]+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SP";
}


const useStyles = createThemedStyles((colors) => StyleSheet.create({
  sidebar: { height: "100%", backgroundColor: colors.stageRaised, borderRightWidth: 1, borderRightColor: colors.borderSoft },
  drawerRoot: { flex: 1, flexDirection: "row" },
  scrim: { flex: 1 },
  pressed: { opacity: 0.7 },
  brand: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16 },
  brandRail: { justifyContent: "center", paddingHorizontal: 0 },
  brandText: { color: colors.text, fontFamily, fontSize: 17, fontWeight: "700" },
  workspace: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginHorizontal: 12, marginBottom: 8, borderRadius: radii.small, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, paddingHorizontal: 12 },
  workspaceText: { flex: 1, color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  scroll: { paddingHorizontal: 12, paddingBottom: 12, gap: 2 },
  group: { marginTop: 14, gap: 2 },
  groupLabel: { color: colors.textFaint, fontFamily: "monospace", fontSize: 12, letterSpacing: 1, paddingHorizontal: 12, paddingBottom: 6 },
  divider: { height: 1, marginHorizontal: 8, marginBottom: 10, backgroundColor: colors.borderSoft },
  row: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.small, paddingHorizontal: 12 },
  rowRail: { justifyContent: "center", paddingHorizontal: 0, minHeight: 48 },
  rowActive: { backgroundColor: colors.surfaceActive },
  rowText: { flex: 1, color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  rowTextActive: { color: colors.text, fontWeight: "600" },
  badge: { minWidth: 22, overflow: "hidden", borderRadius: 11, backgroundColor: colors.text, color: colors.stage, fontFamily, fontSize: 12, fontWeight: "800", textAlign: "center", paddingHorizontal: 6, paddingVertical: 2 },
  badgeDot: { position: "absolute", top: -9, right: -16, minWidth: 20, fontSize: 11, paddingHorizontal: 5, paddingVertical: 1 },
  footer: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: colors.borderSoft, marginHorizontal: 12, paddingVertical: 10 },
  footerRail: { justifyContent: "center", marginHorizontal: 8 },
  personRail: { flex: 0, justifyContent: "center" },
  person: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  avatarText: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  personCopy: { flex: 1, minWidth: 0 },
  personName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  personRole: { color: colors.textMuted, fontFamily, fontSize: 13 },
  gear: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
}));
