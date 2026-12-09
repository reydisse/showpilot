import { mobileAccountIsLocked, mobileSignOutRecovery } from "@/lib/account-exit";
import { WorkspaceProvider } from "@/providers/workspace-provider";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LoadingView } from "@/components/loading-view";
import { SessionRecoveryView } from "@/components/session-recovery-view";
import { authClient } from "@/lib/auth-client";
import { AppProviders } from "@/providers/app-providers";
import { useAppTheme } from "@/theme/tokens";

export default function RootLayout() {
  return (
    <AppProviders>
      <WorkspaceProvider>
        <RootNavigator />
      </WorkspaceProvider>
    </AppProviders>
  );
}

function RootNavigator() {
  const { colors, statusBarStyle } = useAppTheme();
  const { data: storedSession, error, isPending, isRefetching, refetch } = authClient.useSession();
  const localExit = useSyncExternalStore(mobileSignOutRecovery.subscribe, mobileAccountIsLocked, () => false);
  const session = localExit ? null : storedSession;
  const [retrying, setRetrying] = useState(false);
  const [restoreTimedOut, setRestoreTimedOut] = useState(false);

  useEffect(() => {
    if (session || (!isPending && !isRefetching)) {
      setRestoreTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setRestoreTimedOut(true), 8_000);
    return () => clearTimeout(timer);
  }, [isPending, isRefetching, session]);

  async function retrySession() {
    if (retrying) return;
    setRetrying(true);
    try {
      await refetch();
    } finally {
      setRetrying(false);
    }
  }

  if (!localExit && !session && (isPending || isRefetching) && !restoreTimedOut) {
    return <LoadingView label="Restoring your session…" />;
  }
  if (!localExit && !session && restoreTimedOut) {
    return (
      <SessionRecoveryView error="Session restore took too long. Check your connection and try again." retrying={retrying} onRetry={() => void retrySession()} />
    );
  }
  if (!localExit && !session && error) {
    return (
      <SessionRecoveryView error={error.message} retrying={retrying} onRetry={() => void retrySession()} />
    );
  }

  return (
    <>
      <StatusBar style={statusBarStyle} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.stage },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.stage },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Protected guard={!session}>
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={Boolean(session)}>
          <Stack.Screen name="organizations" options={{ headerShown: false }} />
          <Stack.Screen name="(app)" options={{ headerShown: false }} />
          <Stack.Screen name="show/[showId]" options={{ headerShown: false }} />
          <Stack.Screen name="live-show" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
