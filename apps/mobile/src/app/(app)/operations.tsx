import AlertTriangle from "lucide-react-native/icons/triangle-alert";
import Cable from "lucide-react-native/icons/cable";
import ListChecks from "lucide-react-native/icons/list-checks";
import UserCheck from "lucide-react-native/icons/user-check";
import UserCog from "lucide-react-native/icons/user-cog";
import UserRound from "lucide-react-native/icons/user-round";
import UsersRound from "lucide-react-native/icons/users-round";
import Clock4 from "lucide-react-native/icons/clock-4";
import ClipboardList from "lucide-react-native/icons/clipboard-list";
import Package from "lucide-react-native/icons/package";
import Radio from "lucide-react-native/icons/radio";
import Share2 from "lucide-react-native/icons/share-2";
import Captions from "lucide-react-native/icons/captions";
import FileChart from "lucide-react-native/icons/file-chart-column-increasing";
import Wrench from "lucide-react-native/icons/wrench";
import AudioLines from "lucide-react-native/icons/audio-lines";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import CircleCheck from "lucide-react-native/icons/circle-check";
import Gauge from "lucide-react-native/icons/gauge";
import KeyRound from "lucide-react-native/icons/key-round";
import ListVideo from "lucide-react-native/icons/list-video";
import Settings from "lucide-react-native/icons/settings";
import { router, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MoreGroup, type MoreTileSpec } from "@/components/more-tile";
import { Page } from "@/components/page";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { authClient } from "@/lib/auth-client";
import { createThemedStyles, fontFamily, radii, useAppTheme } from "@/theme/tokens";

/** More: profile, then Show, Production, Tech and Team tools as tiles, then Settings. Route stays /operations. */
export default function MoreScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { data, organization } = useMobileBootstrap();
  const { data: session } = authClient.useSession();
  const permissions = new Set(data?.identity.permissions ?? []);
  const canIncidents = permissions.has("incidents:report") || permissions.has("incidents:access");
  const canDevices = permissions.has("devices:access");
  const canChecklist = permissions.has("checklist:view") || permissions.has("checklist:access");
  const canCheckIn = permissions.has("checkin:access");
  const canShowBoard = permissions.has("showboard:view");
  const canViewShow = permissions.has("show:view");
  const canManageMembers = permissions.has("settings:members");
  const canManageAccess = data?.accessAuthority?.canManage === true;
  const canTimecode = permissions.has("timecode:access");
  const canCueSheets = permissions.has("cuesheet:view") || permissions.has("cuesheet:edit") || permissions.has("cuesheet:add_notes");
  const canAssets = permissions.has("assets:view") || permissions.has("assets:manage");
  const canStream = permissions.has("stream_health:view") || permissions.has("stream_health:manage");
  const canMultiPlatform = permissions.has("streaming_suite:access") || permissions.has("stream_health:manage");
  const canLowerThirds = permissions.has("lowerthird:view") || permissions.has("lowerthird:trigger") || permissions.has("lowerthird:configure");
  const canProdManager = permissions.has("dashboard:pm");
  const canTechManager = permissions.has("dashboard:tm");
  const canReports = permissions.has("show:view");

  const liveShow = data?.shows.find((show) => show.status === "running" || show.status === "paused");
  const rundownShow = liveShow ?? data?.shows[0];
  const name = session?.user.name || session?.user.email || "Your profile";
  const role = data?.identity.role;
  const go = (href: Href) => () => router.push(href);

  const show: MoreTileSpec[] = [
    { key: "shows", icon: ListVideo, title: "Shows", module: "show", visible: true, onPress: go("/(app)/shows") },
    { key: "board", icon: UsersRound, title: "Crew status", module: "board", visible: canShowBoard, onPress: go("/show-board") },
    { key: "rundown", icon: ClipboardList, title: "Rundown", module: "show", visible: canViewShow && Boolean(rundownShow), onPress: () => rundownShow && router.push({ pathname: "/show/[showId]", params: { showId: rundownShow.id } }) },
    { key: "cues", icon: ListChecks, title: "Cue sheets", note: "Operator", module: "production", visible: canCueSheets, onPress: go("/cue-sheets") },
    { key: "reports", icon: FileChart, title: "Reports", module: "dashboards", visible: canReports, onPress: go("/reports") },
  ];
  const production: MoreTileSpec[] = [
    { key: "checklist", icon: CircleCheck, title: "Checklist", module: "production", visible: canChecklist, onPress: go("/checklist") },
    { key: "checkin", icon: UserCheck, title: "Crew check-in", module: "board", visible: canCheckIn, onPress: go("/checkin") },
    { key: "pm", icon: Gauge, title: "Prod Manager", module: "dashboards", visible: canProdManager, onPress: go("/prod-manager") },
    { key: "lower-thirds", icon: Captions, title: "Lower thirds", module: "lower_thirds", visible: canLowerThirds, onPress: go("/lower-thirds") },
  ];
  const tech: MoreTileSpec[] = [
    { key: "timecode", icon: Clock4, title: "Timecode", note: "Operator", module: "timecode", visible: canTimecode, onPress: go("/timecode") },
    { key: "incidents", icon: AlertTriangle, title: "Incidents", module: "production", visible: canIncidents, onPress: go("/incidents") },
    { key: "devices", icon: Cable, title: "Devices", note: "Operator", module: "dashboards", visible: canDevices, onPress: go("/devices") },
    { key: "assets", icon: Package, title: "Assets", module: "production", visible: canAssets, onPress: go("/asset-inventory") },
    { key: "stream", icon: Radio, title: "Stream health", module: "streaming", visible: canStream, onPress: go("/stream") },
    { key: "multi", icon: Share2, title: "Multi-platform", module: "streaming", visible: canMultiPlatform, onPress: go("/multi-platform") },
    { key: "audio", icon: AudioLines, title: "Audio", module: "dashboards", visible: canTechManager, onPress: go("/audio") },
    { key: "tm", icon: Wrench, title: "Tech Manager", module: "dashboards", visible: canTechManager, onPress: go("/tech-manager") },
  ];
  const team: MoreTileSpec[] = [
    { key: "members", icon: UserCog, title: "Members", module: "team", visible: canManageMembers, onPress: go("/team-members") },
    { key: "roster", icon: UserRound, title: "Crew roster", module: "team", visible: canManageMembers, onPress: go("/team-crew") },
    { key: "access", icon: KeyRound, title: "Access grants", module: "team", visible: canManageAccess, onPress: go("/team") },
  ];

  return (
    <Page eyebrow={organization?.name?.toUpperCase()} title="More">
      <View style={styles.stack}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name}. Profile and workspace`}
          onPress={go("/(app)/profile")}
          style={({ pressed }) => [styles.profile, pressed && styles.pressed]}
        >
          <View style={styles.avatar}><Text style={styles.initials}>{initials(name)}</Text></View>
          <View style={styles.profileCopy}>
            <Text numberOfLines={1} style={styles.profileName}>{name}</Text>
            <Text numberOfLines={1} style={styles.profileMeta}>{[role ? roleLabel(role) : null, organization?.name].filter(Boolean).join(" · ")}</Text>
          </View>
          <ChevronRight color={colors.textMuted} size={20} />
        </Pressable>
        <MoreGroup label="SHOW" tiles={show} />
        <MoreGroup label="PRODUCTION" tiles={production} />
        <MoreGroup label="TECH" tiles={tech} />
        <MoreGroup label="TEAM" tiles={team} />
        <Pressable
          accessibilityRole="button"
          onPress={go("/settings")}
          style={({ pressed }) => [styles.settings, pressed && styles.pressed]}
        >
          <Settings color={colors.textMuted} size={20} strokeWidth={1.8} />
          <Text style={styles.settingsLabel}>Settings</Text>
        </Pressable>
      </View>
    </Page>
  );
}

function initials(name: string) {
  return name.split(/[\s@]+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SP";
}

function roleLabel(role: string) {
  return role.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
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
  settings: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.small, paddingHorizontal: 14 },
  settingsLabel: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
}));
