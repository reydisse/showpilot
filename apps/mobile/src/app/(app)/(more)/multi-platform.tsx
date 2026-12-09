import { QuietActivity } from "@/components/quiet-activity";
import { useEffect, useState } from "react";
import { Redirect, router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { AppField } from "@/components/app-field";
import { ConfirmSheet } from "@/components/app-sheet";
import { AppTag } from "@/components/app-tag";
import { LoadingView } from "@/components/loading-view";
import { OperationsError, OperationsPanel } from "@/components/operations-ui";
import { Page } from "@/components/page";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { useDestinationControl, type DestinationReview } from "@/hooks/use-destination-control";
import { authClient } from "@/lib/auth-client";
import { readMobileDestinationControl, writeMobileDestinationControl } from "@/lib/mobile-api";
import { createThemedStyles, fontFamily } from "@/theme/tokens";
import { destinationStatusLabels } from "@/lib/destination-status";
export default function MultiPlatformScreen() {
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  if (organizationPending || sessionPending) return <LoadingView label="Opening destinations…" />;
  if (!organization || !session) return <Redirect href="/organizations" />;
  return <DestinationWorkspace key={`${session.user.id}:${organization.id}`} orgId={organization.id} userId={session.user.id} />;
}
function DestinationWorkspace(scope: { orgId: string; userId: string }) {
  const styles = useStyles(), pollingInterval = useScreenPollingInterval(5_000);
  const control = useDestinationControl(scope, { enabled: pollingInterval !== false, pollingInterval, read: readMobileDestinationControl, send: writeMobileDestinationControl });
  const { state, draft, attempt } = control, data = state.data;
  const [review, setReview] = useState<DestinationReview | "discard" | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { if (pollingInterval === false) setReview(null); }, [pollingInterval]);
  const changed = review !== null && review !== "discard" && !control.matches(review);
  const retryable = attempt?.kind === "failed" || (attempt?.kind === "confirmed" && attempt.result.outcome === "unconfirmed");
  const recoveryReady = attempt?.kind === "failed" || (attempt?.kind === "confirmed" && attempt.refresh === "done");
  const reviewKind = review && review !== "discard" ? review.operation.kind : null;
  return <Page backTo="/operations" backLabel="Back to More" eyebrow="STREAM DESTINATIONS" title="Multi-Platform" onRefresh={() => void state.refetch()}
    action={data?.canManage && !draft ? <AppButton label="Add destination" disabled={!control.canStart} onPress={() => control.edit()} style={styles.headerButton} /> : undefined}>
    <Text style={styles.detail}>Select destinations for the next Go Live from the web streaming controls. Selecting one does not start a broadcast. Disconnecting a destination stops forwarding to it; your encoder keeps running.</Text>
    {state.isPending ? <QuietActivity /> : null}
    {state.isError ? <><OperationsError message={data ? "Destinations could not be updated." : "Destinations could not load. Retry to check their configuration and provider status."} /><AppButton label="Retry destinations" variant="secondary" loading={state.isFetching} onPress={() => void state.refetch()} /></> : null}
    {error ? <OperationsError message={error} /> : null}
    {attempt ? <OperationsPanel title="Destination change" detail={attempt.label}>
      {attempt.kind === "pending" ? <QuietActivity /> : retryable ? <>
        <OperationsError message={attempt.kind === "failed" ? attempt.message : attempt.kind === "confirmed" ? attempt.result.message ?? "This destination change needs attention." : "This change needs attention."} />
        <AppButton label="Retry original request" variant="secondary" disabled={!recoveryReady} onPress={control.retry} />
        <AppButton label="Review current result" variant="secondary" disabled={!recoveryReady} onPress={control.review} />
      </> : attempt.kind === "confirmed" && attempt.result.outcome !== "applied" ? <Text style={styles.text}>{attempt.result.outcome === "conflict" ? "The destination changed before this request arrived. Review the current values before trying again." : attempt.result.outcome === "expired" ? "The request expired before it was admitted. Review the current destination before sending a new change." : attempt.result.outcome === "superseded" ? "A newer output command replaced this request. Review the current provider status before continuing." : "The request was cancelled before it was admitted. Your draft is retained."}</Text> : null}
      {attempt.kind === "confirmed" ? attempt.refresh === "done" ? !retryable ? <AppButton label="Dismiss result" variant="secondary" onPress={control.dismiss} /> : null : attempt.refresh === "pending" ? <QuietActivity /> : <><OperationsError message={attempt.message ?? "Refresh current destinations before continuing."} /><AppButton label="Retry destination refresh" variant="secondary" onPress={control.refresh} /></> : null}
    </OperationsPanel> : null}
    {draft ? <OperationsPanel title={draft.base ? "Edit destination" : "Add destination"} detail="Stream keys stay hidden. This draft stays in the current app session when you leave the screen.">
      <AppField label="Name" maxLength={200} editable={control.settled} value={draft.fields.name} onChangeText={name => control.change({ ...draft.fields, name })} />
      <AppField label="Platform" maxLength={50} editable={control.settled} value={draft.fields.platform} onChangeText={platform => control.change({ ...draft.fields, platform: platform.toLowerCase() })} placeholder="youtube, facebook, twitch, custom" />
      <AppField label="RTMP URL" maxLength={500} editable={control.settled} value={draft.fields.rtmpUrl} onChangeText={rtmpUrl => control.change({ ...draft.fields, rtmpUrl })} autoCapitalize="none" autoCorrect={false} style={styles.mono} />
      <AppField label={draft.base ? "New stream key (blank keeps current)" : "Stream key"} maxLength={500} editable={control.settled} value={draft.fields.streamKey} onChangeText={streamKey => control.change({ ...draft.fields, streamKey })} secureTextEntry autoCorrect={false} />
      {control.draftStale ? <><OperationsError message={control.draftCurrent ? "This destination changed. Your draft is retained. Review the current saved values before replacing them." : "This destination was removed. Your draft is retained and will not recreate it."} />{control.draftCurrent ? <><Text style={styles.text}>Current: {control.draftCurrent.name} · {control.draftCurrent.platform} · {control.draftCurrent.rtmpUrl}</Text><AppButton label="Use current revision" variant="secondary" disabled={!control.canStart} onPress={control.rebase} /></> : null}</> : null}
      <Text style={styles.detail}>Disconnect the destination before changing its RTMP URL or stream key.</Text>
      <AppButton label="Save destination" disabled={!control.canStart || control.draftStale || !draft.fields.name.trim() || !draft.fields.platform.trim() || !/^rtmps?:\/\//i.test(draft.fields.rtmpUrl.trim()) || (!draft.base && !draft.fields.streamKey.trim())} onPress={() => {
        const next = control.prepareSave();
        if (!next || !control.confirm(next)) setError("Check the destination fields and review its current revision before saving."); else setError("");
      }} />
      <View style={styles.ghostRow}>
        <Ghost label="Discard draft" disabled={!control.settled} onPress={() => setReview("discard")} />
        {control.draftCurrent ? <Ghost label="Delete destination" danger disabled={!control.canStart} onPress={() => { if (control.draftCurrent) setReview(control.prepare("delete", control.draftCurrent)); }} /> : null}
      </View>
    </OperationsPanel> : null}
    {data ? <>
      <View style={styles.sectionRow}><Text style={styles.label}>DESTINATIONS</Text><Text style={styles.count}>{data.destinations.filter(destination => destination.selected).length} selected for Go Live</Text></View>
      {data.destinations.length ? data.destinations.map(destination => <View key={destination.id} style={styles.destination}>
        <View style={styles.destinationTop}>
          <View style={styles.flex}>
            <Text style={styles.title}>{destination.name}</Text>
            <Text style={styles.detail}>{destination.platform} · {destination.hasStreamKey ? "Key stored" : "Key missing"}</Text>
          </View>
          <AppTag label={destinationStatusLabels[destination.status]} tone={destination.status === "unknown" ? "warn" : destination.selected ? "ok" : "neutral"} />
        </View>
        <View style={styles.tagRow}>{destination.selected ? <AppTag label="Selected for Go Live" tone="strong" /> : <AppTag label="Not selected" />}</View>
        {destination.error ? <OperationsError message={destination.error} /> : null}
        {destination.status === "unknown" ? <AppButton label={`Retry status for ${destination.name}`} variant="secondary" loading={state.isFetching} onPress={() => void state.refetch()} /> : null}
        {data.canManage ? <View style={styles.actions}>
          {destination.selected || destination.status !== "none"
            ? <AppButton label="Disconnect" accessibilityLabel={`Disconnect ${destination.name}`} variant="secondary" disabled={!control.canStart} onPress={() => setReview(control.prepare("disable", destination))} style={styles.action} />
            : <AppButton label="Select" accessibilityLabel={`Select ${destination.name}`} variant="secondary" disabled={!control.canStart} onPress={() => { const next = control.prepare("select", destination); if (next) control.confirm(next); }} style={styles.action} />}
          <Ghost label="Edit" a11y={`Edit ${destination.name}`} disabled={!control.canStart || !!draft} onPress={() => control.edit(destination)} />
        </View> : null}
      </View>) : <View style={styles.empty}><Text style={styles.text}>No streaming destinations are configured.</Text></View>}
    </> : null}
    <AppButton label="Open Stream health" variant="secondary" onPress={() => router.push("/stream")} />
    <ConfirmSheet visible={review !== null}
      title={review === "discard" ? "Discard this draft?" : reviewKind === "delete" ? "Delete this destination?" : "Disconnect this destination?"}
      body={review === "discard" ? "This removes your unsaved destination fields and stream key from this app session." : !review ? undefined : review.operation.kind === "delete" ? `Disconnect and permanently remove “${review.label}”? Your encoder keeps running.` : `Stop forwarding to “${review.label}” and remove it from the next Go Live selection? Other destinations and your encoder keep running.`}
      cancelLabel={review === "discard" ? "Keep draft" : "Keep destination"}
      confirmLabel={review === "discard" ? "Confirm discard" : reviewKind === "delete" ? "Delete destination" : "Disconnect"}
      tone="danger"
      disabled={changed || (review === "discard" && !control.settled)}
      onCancel={() => setReview(null)}
      onConfirm={() => {
        if (!review) return;
        if (review === "discard") control.discard(); else if (!control.confirm(review)) return;
        setReview(null); setError("");
      }}>
      {changed ? <OperationsError message="The destination or permissions changed while this confirmation was open. Keep the destination, review the latest state, and try again." /> : null}
    </ConfirmSheet>
  </Page>;
}

function Ghost({ label, a11y, danger, disabled, onPress }: { label: string; a11y?: string; danger?: boolean; disabled?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return <Pressable accessibilityRole="button" accessibilityLabel={a11y ?? label} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.ghost, pressed && styles.pressed, disabled && styles.disabled]}>
    <Text style={[styles.ghostText, danger && styles.ghostDanger]}>{label}</Text>
  </Pressable>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  headerButton: { minHeight: 44, paddingHorizontal: 14 },
  text: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
  title: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  detail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: "monospace" },
  label: { flex: 1, color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  count: { color: colors.textFaint, fontFamily, fontSize: 13 },
  sectionRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  destination: { gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingVertical: 12 },
  destinationTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  tagRow: { flexDirection: "row", gap: 8 },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  action: { minHeight: 44, paddingHorizontal: 18 },
  ghostRow: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  ghost: { minHeight: 44, minWidth: 72, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  ghostText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  ghostDanger: { color: colors.red },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.4 },
  empty: { alignItems: "center", borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: 20 },
}));
