import { plainFailure } from "@showpilot/shared/ui-feedback";
import { useQuery } from "@tanstack/react-query";
import { Redirect, router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { LoadingView } from "@/components/loading-view";
import { AppTag } from "@/components/app-tag";
import { OperationsError } from "@/components/operations-ui";
import { QuietActivity } from "@/components/quiet-activity";
import { Page } from "@/components/page";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { getMobileStreaming, readMobileDestinationControl } from "@/lib/mobile-api";
import { runMobileOperation } from "@/lib/request-deadline";
import { authClient } from "@/lib/auth-client";
import { destinationStatusLabels } from "@/lib/destination-status";
import { createThemedStyles, fontFamily } from "@/theme/tokens";

export default function StreamScreen() {
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  if (organizationPending || sessionPending) return <LoadingView label="Opening stream health…" />;
  if (!organization || !session) return <Redirect href="/organizations" />;
  return <StreamWorkspace key={`${session.user.id}:${organization.id}`} orgId={organization.id} userId={session.user.id} />;
}
function StreamWorkspace(scope: { orgId: string; userId: string }) {
  const styles = useStyles(), foregroundInterval = useScreenPollingInterval(5_000);
  const pollingInterval = (query: { state: { status: string } }) => query.state.status === "error" ? false : foregroundInterval;
  const inputs = useQuery({ queryKey: ["mobile-streaming", scope.userId, scope.orgId], queryFn: ({ signal }) => getMobileStreaming(scope.orgId, signal), enabled: foregroundInterval !== false, retry: false, networkMode: "always", refetchInterval: pollingInterval });
  const outputs = useQuery({ queryKey: ["mobile-destination-control", scope.userId, scope.orgId], queryFn: ({ signal }) => runMobileOperation(async child => {
    const data = await readMobileDestinationControl(scope, child.signal);
    if (data.orgId !== scope.orgId || data.userId !== scope.userId) throw new Error("Destination status belongs to a different workspace or account.");
    return data;
  }, signal, 10_000), enabled: foregroundInterval !== false, retry: false, networkMode: "always", refetchInterval: pollingInterval });
  const active = inputs.data?.inputs.filter(input => input.status === "connected" || input.status === "streaming").length ?? 0;
  return <Page backTo="/operations" backLabel="Back to More" eyebrow="LIVE SIGNAL" title="Stream Health" onRefresh={() => { void inputs.refetch(); void outputs.refetch(); }}>
    {inputs.isPending ? <QuietActivity /> : null}
    {inputs.isError ? <><OperationsError message={inputs.data ? "Input details could not be updated." : "Input health could not load. Retry to check the live inputs."} /><AppButton label="Retry stream inputs" variant="secondary" loading={inputs.isFetching} onPress={() => void inputs.refetch()} /></> : null}
    {inputs.data ? <>
      <View style={styles.sectionRow}><Text style={styles.label}>LIVE INPUTS</Text><Text style={styles.count}>{active}/{inputs.data.inputs.length} active</Text></View>
      {inputs.data.inputs.length ? inputs.data.inputs.map(input => {
        const live = input.status === "connected" || input.status === "streaming";
        return <View key={input.id} style={styles.row}>
          <View style={styles.flex}>
            <Text style={styles.title}>{input.name}</Text>
            <Text style={styles.detail}>{input.error ? plainFailure(input.error, "Input details could not be loaded.") : `${input.srtUrl ? "RTMP + SRT" : "RTMP"} ingest · provider ${input.providerStatus ?? "pending"}`}</Text>
          </View>
          <AppTag label={input.status.charAt(0).toUpperCase() + input.status.slice(1)} tone={input.error ? "danger" : live ? "ok" : "neutral"} />
        </View>;
      }) : <View style={styles.empty}><Text style={styles.emptyTitle}>No live input is configured.</Text><Text style={styles.detail}>Add one from the web streaming controls before the show.</Text></View>}
    </> : null}
    {outputs.isPending ? <QuietActivity /> : null}
    {outputs.isError ? <><OperationsError message={outputs.data ? "Destinations could not be updated." : "Destination status could not load. Retry to check distribution."} /><AppButton label="Retry destination status" variant="secondary" loading={outputs.isFetching} onPress={() => void outputs.refetch()} /></> : null}
    {outputs.data ? <>
      <View style={styles.sectionRow}><Text style={styles.label}>DESTINATIONS</Text><Text style={styles.count}>{outputs.data.destinations.filter(destination => destination.selected).length} selected</Text></View>
      <Text style={styles.detail}>An enabled provider output does not prove that the encoder is sending a live input.</Text>
      {outputs.data.destinations.length ? outputs.data.destinations.map(destination => <View key={destination.id} style={styles.row}>
        <View style={styles.flex}>
          <Text style={styles.title}>{destination.name}</Text>
          <Text style={styles.detail}>{destination.selected ? "Selected for Go Live" : "Not selected"}</Text>
          {destination.error ? <OperationsError message={destination.error} /> : null}
        </View>
        <AppTag label={destinationStatusLabels[destination.status]} tone={destination.status === "unknown" || destination.status === "unconfirmed" || destination.status === "missing" ? "warn" : destination.status === "enabled" ? "ok" : "neutral"} />
      </View>) : <View style={styles.empty}><Text style={styles.detail}>No streaming destinations are configured.</Text></View>}
      {outputs.data.destinations.some(destination => destination.status === "unknown") ? <AppButton label="Retry provider status" variant="secondary" loading={outputs.isFetching} onPress={() => void outputs.refetch()} /> : null}
    </> : null}
    <AppButton label="Manage destinations" variant="secondary" onPress={() => router.push("/multi-platform")} />
  </Page>;
}
const useStyles = createThemedStyles(colors => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  label: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  count: { color: colors.textFaint, fontFamily, fontSize: 13 },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingVertical: 10 },
  title: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  detail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  empty: { alignItems: "center", gap: 6, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: 20 },
  emptyTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
}));
