import ChevronRight from "lucide-react-native/icons/chevron-right";
import LayoutGrid from "lucide-react-native/icons/layout-grid";
import Settings from "lucide-react-native/icons/settings";
import { router, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MoreGroup } from "@/components/more-tile";
import { WorkspaceSheet } from "@/components/workspace-sheet";
import { useState } from "react";
import { useToolGroups } from "@/hooks/use-tool-groups";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { authClient } from "@/lib/auth-client";
import { roleLabel } from "@/lib/role-label";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

/** More: profile, then Show, Production, Tech and Team tools as tiles, then Settings. Route stays /operations. */
export default function MoreScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { data, organization } = useMobileBootstrap();
  const { data: session } = authClient.useSession();
  const { data: organizations } = authClient.useListOrganizations();
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const tools = useToolGroups();
  const name = session?.user.name || session?.user.email || "Your profile";
  const role = data?.identity.role;
  const go = (href: Href) => () => router.push(href);

  return (
    <Page eyebrow={organization?.name?.toUpperCase()} title="More">
      <View style={styles.stack}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name}. Profile and workspace`}
          onPress={go("/profile")}
          style={({ pressed }) => [styles.profile, pressed && styles.pressed]}
        >
          <View style={styles.avatar}><Text style={styles.initials}>{initials(name)}</Text></View>
          <View style={styles.profileCopy}>
            <Text numberOfLines={1} style={styles.profileName}>{name}</Text>
            <Text numberOfLines={1} style={styles.profileMeta}>{[role ? roleLabel(role) : null, organization?.name].filter(Boolean).join(" · ")}</Text>
          </View>
          <ChevronRight color={colors.textMuted} size={20} />
        </Pressable>
        {(organizations?.length ?? 0) > 1 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Workspace ${organization?.name ?? ""}. Switch workspace`} onPress={() => setWorkspaceOpen(true)} style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
            <Text style={styles.switchLabel}>Switch workspace</Text>
            <ChevronRight color={colors.textMuted} size={18} />
          </Pressable>
        ) : null}
        <MoreGroup label="SHOW" tiles={tools.show} />
        <MoreGroup label="PRODUCTION" tiles={tools.production} />
        <MoreGroup label="TECH" tiles={tools.tech} />
        <MoreGroup label="TEAM" tiles={tools.team} />
        <Pressable accessibilityRole="button" accessibilityLabel="All tools. Every tool your role can open" onPress={go("/all-tools")} style={({ pressed }) => [styles.allTools, pressed && styles.pressed]}>
          <View style={styles.allToolsIcon}><LayoutGrid color={colors.textMuted} size={18} strokeWidth={1.8} /></View>
          <View style={styles.profileCopy}>
            <Text style={styles.profileName}>All tools</Text>
            <Text style={styles.profileMeta}>Every tool your role can open, in one list</Text>
          </View>
          <ChevronRight color={colors.textMuted} size={18} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={go("/settings")}
          style={({ pressed }) => [styles.settings, pressed && styles.pressed]}
        >
          <Settings color={colors.textMuted} size={20} strokeWidth={1.8} />
          <Text style={styles.settingsLabel}>Settings</Text>
        </Pressable>
      </View>
      <WorkspaceSheet visible={workspaceOpen} onClose={() => setWorkspaceOpen(false)} />
    </Page>
  );
}

function initials(name: string) {
  return name.split(/[\s@]+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SP";
}


const useStyles = createThemedStyles((colors) => StyleSheet.create({
  stack: { gap: 24 },
  profile: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.stageRaised, paddingHorizontal: 12, paddingVertical: 10 },
  pressed: { backgroundColor: colors.panel },
  avatar: { width: 36, height: 36, borderRadius: radii.pill, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  initials: { color: colors.textMuted, fontFamily, fontSize: 13, fontWeight: "700" },
  profileCopy: { flex: 1, minWidth: 0, gap: 2 },
  profileName: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  profileMeta: { color: colors.textMuted, fontFamily, fontSize: 13 },
  switchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: -12, borderRadius: radii.small, paddingHorizontal: 12 },
  switchLabel: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  allTools: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, marginTop: -8, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.borderSoft, paddingHorizontal: 12, paddingVertical: 10 },
  allToolsIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radii.small, backgroundColor: colors.panel },
  settings: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.small, paddingHorizontal: 14 },
  settingsLabel: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
}));
