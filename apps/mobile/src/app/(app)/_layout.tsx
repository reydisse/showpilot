import { useModuleEnabled } from "@/providers/workspace-provider";
import { useEffect, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import Bell from "lucide-react-native/icons/bell";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import LayoutGrid from "lucide-react-native/icons/layout-grid";
import RadioTower from "lucide-react-native/icons/radio-tower";
import MessagesSquare from "lucide-react-native/icons/messages-square";
import { Redirect, Tabs } from "expo-router";
import { AppSidebar, type BottomTabBarProps } from "@/components/app-sidebar";
import { LoadingView } from "@/components/loading-view";
import { useWindowDimensions } from "react-native";
import { SessionRecoveryView } from "@/components/session-recovery-view";
import { useNativePushRegistration } from "@/hooks/use-native-push-registration";
import { useMobileBootstrap } from "@/hooks/use-mobile-bootstrap";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { authClient } from "@/lib/auth-client";
import { getMobileChatUnread } from "@/lib/mobile-api";
import { fontFamily, useAppTheme } from "@/theme/tokens";

export default function AppLayout() {
  const chatEnabled = useModuleEnabled("chat");
  const { width, height } = useWindowDimensions();
  // iPad: a sidebar instead of the tab bar. Full in landscape; the rail in portrait and on Run.
  const tablet = Math.min(width, height) >= 700;
  const sidebarMode = (props: BottomTabBarProps): "full" | "rail" =>
    width > height && props.state.routes[props.state.index]?.name !== "index" ? "full" : "rail";
  const scheduleEnabled = useModuleEnabled("schedule");
  const { colors } = useAppTheme();
  const { data: session, isPending } = authClient.useSession();
  const {
    data: organization,
    error: organizationError,
    isPending: organizationPending,
    isRefetching: organizationRefetching,
    refetch: refetchOrganization,
  } = authClient.useActiveOrganization();
  const [organizationTimedOut, setOrganizationTimedOut] = useState(false);
  const [retryingOrganization, setRetryingOrganization] = useState(false);
  const { data: bootstrap } = useMobileBootstrap({ enabled: Boolean(session), poll: true });
  const unreadCount = bootstrap?.unreadNotifications ?? 0;
  const unreadBadge = unreadCount > 99 ? "99+" : unreadCount || undefined;
  const pollingInterval = useScreenPollingInterval(30_000);
  const { data: chatUnread } = useQuery({
    queryKey: ["mobile-chat-unread", session?.user.id, organization?.id],
    queryFn: () => getMobileChatUnread(organization!.id),
    enabled: Boolean(session && organization && bootstrap?.identity.permissions.includes("chat:access")),
    refetchInterval: pollingInterval,
  });
  const chatBadge = chatUnread?.unread
    ? chatUnread.unread > 99 ? "99+" : chatUnread.unread
    : undefined;
  useNativePushRegistration(organization?.id);

  useEffect(() => {
    if (organization || (!organizationPending && !organizationRefetching)) {
      setOrganizationTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setOrganizationTimedOut(true), 8_000);
    return () => clearTimeout(timer);
  }, [organization, organizationPending, organizationRefetching]);

  async function retryOrganization() {
    if (retryingOrganization) return;
    setRetryingOrganization(true);
    setOrganizationTimedOut(false);
    try {
      await refetchOrganization();
    } finally {
      setRetryingOrganization(false);
    }
  }

  // Background refreshes retain the mounted tab, scroll position and drafts.
  if (isPending || (!organization && organizationPending && !organizationTimedOut)) return <LoadingView />;
  if (!session) return <Redirect href="/sign-in" />;
  if (!organization && (organizationTimedOut || organizationError)) {
    return (
      <SessionRecoveryView error={organizationTimedOut ? "Workspace restore took too long. Check your connection and try again." : organizationError?.message} retrying={retryingOrganization} onRetry={() => void retryOrganization()} />
    );
  }
  if (!organization) return <Redirect href="/organizations" />;

  return (
    <Tabs
      tabBar={tablet ? (props) => <AppSidebar tabs={props} mode={sidebarMode(props)} badges={{ chat: chatBadge, inbox: unreadBadge }} /> : undefined}
      screenOptions={{
        tabBarPosition: tablet ? "left" : "bottom",
        headerShown: false,
        tabBarHideOnKeyboard: true,
        // Neutral active state: yellow stays the one primary action on each screen.
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: { backgroundColor: colors.stageRaised, borderTopColor: colors.borderSoft, height: 66, paddingTop: 6 },
        tabBarLabelStyle: { fontFamily, fontSize: 11, fontWeight: "600", paddingBottom: 6 },
        tabBarBadgeStyle: { backgroundColor: colors.text, color: colors.stage, fontFamily, fontSize: 11, fontWeight: "800" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Run", tabBarIcon: tabIcon(RadioTower) }} />
      <Tabs.Screen name="schedule" options={{ title: "Schedule", href: scheduleEnabled ? undefined : null, tabBarIcon: tabIcon(CalendarDays) }} />
      <Tabs.Screen
        name="chat"
        options={({ route }) => ({
          title: "Chat",
          href: chatEnabled ? undefined : null,
          tabBarBadge: chatBadge,
          tabBarIcon: tabIcon(MessagesSquare),
          // A phone thread hides the tab bar so the composer has room; the rooms list shows it.
          ...(!tablet && (route.params as { room?: string } | undefined)?.room ? { tabBarStyle: { display: "none" as const } } : {}),
        })}
      />
      <Tabs.Screen name="inbox" options={{ title: "Inbox", tabBarBadge: unreadBadge, tabBarIcon: tabIcon(Bell) }} />
      <Tabs.Screen name="operations" options={{ title: "More", tabBarIcon: tabIcon(LayoutGrid) }} />
      <Tabs.Screen name="shows" options={{ href: null }} />
      <Tabs.Screen name="profile" options={{ href: null }} />
    </Tabs>
  );
}

type TabIcon = ComponentType<{ color: string; size: number; strokeWidth?: number }>;

function tabIcon(Icon: TabIcon) {
  return function TabBarIcon({ color, size, focused }: { color: string; size: number; focused: boolean }) {
    return <Icon color={color} size={size - 2} strokeWidth={focused ? 2.2 : 1.8} />;
  };
}
