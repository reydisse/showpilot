import { QuietActivity } from "@/components/quiet-activity";
import { useEffect, useState } from "react";
import { Redirect } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/app-button";
import { AppField } from "@/components/app-field";
import { ConfirmSheet } from "@/components/app-sheet";
import { LoadingView } from "@/components/loading-view";
import { OperationsError, OperationsPanel } from "@/components/operations-ui";
import { Page } from "@/components/page";
import { useScreenPollingInterval } from "@/hooks/use-screen-polling";
import { useGraphicControl, type GraphicReview } from "@/hooks/use-graphic-control";
import { authClient } from "@/lib/auth-client";
import { readMobileGraphicControl, writeMobileGraphicControl } from "@/lib/mobile-api";
import { createThemedStyles, fontFamily, radii } from "@/theme/tokens";

export default function LowerThirdsScreen() {
  const { data: organization, isPending: organizationPending } = authClient.useActiveOrganization();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  if (organizationPending || sessionPending) return <LoadingView label="Opening lower thirds…" />;
  if (!organization || !session) return <Redirect href="/organizations" />;
  return <GraphicsWorkspace key={`${session.user.id}:${organization.id}`} orgId={organization.id} userId={session.user.id} />;
}
function GraphicsWorkspace(scope: { orgId: string; userId: string }) {
  const styles = useStyles();
  const pollingInterval = useScreenPollingInterval(2_000);
  const control = useGraphicControl(scope, { enabled: pollingInterval !== false, pollingInterval, read: readMobileGraphicControl, send: writeMobileGraphicControl });
  const { state, draft, attempt } = control;
  const data = state.data;
  const [review, setReview] = useState<GraphicReview | "discard" | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { if (pollingInterval === false) setReview(null); }, [pollingInterval]);
  const save = () => {
    const next = control.prepareSave();
    if (!next || !control.matches(next)) return setError("Review the current graphic and check its name and title before saving.");
    setError("");
    if (next.operation.kind === "update" && data?.activeIds.includes(next.operation.id)) setReview(next);
    else control.confirm(next);
  };
  const title = review === "discard" ? "Discard this draft?" : review?.operation.kind === "hide" ? "Take this graphic off air?"
    : review?.operation.kind === "show" ? "Take this graphic live?" : review?.operation.kind === "clear" ? "Clear program graphics?"
    : review?.operation.kind === "delete" ? "Delete this graphic?" : "Change this live graphic?";
  const changed = review !== null && review !== "discard" && !control.matches(review);
  const kind = review && review !== "discard" ? review.operation.kind : null;
  // Decided (Rey): the confirm button says what it does. Take live is green (a live run action),
  // Take off air is neutral, Clear program and Delete are danger.
  const confirmLabel = review === "discard" ? "Confirm discard" : kind === "show" ? "Take live" : kind === "hide" ? "Take off air" : kind === "clear" ? "Clear program" : kind === "delete" ? "Delete template" : "Change live graphic";
  const confirmTone = review === "discard" || kind === "clear" || kind === "delete" ? "danger" : kind === "show" ? "go" : kind === "hide" ? "secondary" : "primary";
  const body = review === "discard" ? "This removes your unsaved draft from this session." : !review ? undefined : review.operation.kind === "clear" ? "Every program graphic will be taken off air." : review.operation.kind === "delete" ? `Permanently remove “${review.label}” from the library and take it off air if live?` : `“${review.label}” will change on the live program output.`;
  return <Page backTo="/operations" backLabel="Back to More" eyebrow="ON-AIR GRAPHICS" title="Lower Thirds" refreshing={state.isFetching} onRefresh={() => void state.refetch()}>
    {state.isPending ? <QuietActivity /> : null}
    {state.isError ? <><OperationsError message={data ? "Graphics could not be updated." : "Graphics could not load. Retry to check the library and live output."} /><AppButton label="Retry graphics" variant="secondary" loading={state.isFetching} onPress={() => void state.refetch()} /></> : null}
    {error ? <OperationsError message={error} /> : null}
    {data && !data.cloudEnabled ? <View style={styles.warnBox}><Text style={styles.warnTitle}>Cloud graphics are off</Text><Text style={styles.detail}>Enable them in organization settings before going live.</Text></View> : null}
    {data?.unknownProgram ? <View style={styles.warnBox} accessibilityRole="alert"><Text style={styles.warnTitle}>Program graphics unclear</Text><Text style={styles.detail}>Current program graphics could not be fully identified. Refresh, or review Clear program graphics to take them off air.</Text></View> : null}
    {attempt ? <OperationsPanel title="Graphics change" detail={attempt.label}>
      {attempt.kind === "pending" ? <QuietActivity /> : attempt.kind === "failed" ? <>
        <OperationsError message={attempt.message} /><AppButton label="Retry original request" variant="secondary" onPress={control.retry} /><AppButton label="Review current graphics" variant="secondary" onPress={control.review} />
        <Text style={styles.detail}>Review checks the original result and cancels it if it has not arrived. Your draft stays here.</Text>
      </> : <>
        {attempt.result.outcome === "applied" ? null : <Text style={styles.text}>{attempt.result.outcome === "conflict" ? "Graphics changed before this request arrived. Review the current state before trying again." : attempt.result.outcome === "expired" ? "The output request expired before it arrived. Review the current state before sending a new change." : "The request was cancelled before it arrived. Your draft is retained."}</Text>}
        {attempt.refresh === "done" ? <AppButton label="Dismiss result" variant="secondary" onPress={control.dismiss} /> : attempt.refresh === "pending" ? <QuietActivity /> : <><OperationsError message={attempt.message ?? "Refresh current graphics before continuing."} /><AppButton label="Retry graphics refresh" variant="secondary" onPress={control.refresh} /></>}
      </>}
    </OperationsPanel> : null}
    {data?.canTrigger && (data.activeIds.length > 0 || data.unknownProgram) ? <>
      <Text style={styles.label}>PROGRAM · {data.unknownProgram ? "state unknown" : `${data.activeIds.length} on air`}</Text>
      <AppButton label="Clear program graphics" variant="danger" disabled={!control.canStart} onPress={() => setReview(control.prepare("clear"))} />
    </> : null}
    {draft ? <OperationsPanel title={draft.base ? "Edit lower third" : "Create lower third"} detail="Your draft stays here when you leave this screen.">
      <AppField label="Template name" value={draft.content.name} editable={control.settled} onChangeText={name => control.change({ ...draft.content, name })} />
      <AppField label="Title" value={draft.content.title} editable={control.settled} onChangeText={title => control.change({ ...draft.content, title })} />
      <AppField label="Subtitle" value={draft.content.subtitle} editable={control.settled} onChangeText={subtitle => control.change({ ...draft.content, subtitle })} />
      {control.draftStale ? <><OperationsError message={control.draftCurrent ? "This graphic changed. Your draft is retained. Review the current saved text before choosing to replace it." : "This graphic is no longer in the library. Your draft is retained; it will not recreate a deleted graphic."} />{control.draftCurrent ? <><Text style={styles.text}>Current: {control.draftCurrent.name} · {control.draftCurrent.title} · {control.draftCurrent.subtitle}</Text><AppButton label="Use current revision" variant="secondary" disabled={!control.canStart} onPress={control.rebase} /></> : null}</> : null}
      <AppButton label="Save graphic" disabled={!control.canStart || !data?.canConfigure || control.draftStale || !draft.content.name.trim() || !draft.content.title.trim()} onPress={save} />
      <View style={styles.ghostRow}>
        <Ghost label="Discard draft" disabled={!control.settled} onPress={() => setReview("discard")} />
        {control.draftCurrent ? <Ghost label="Delete template" danger disabled={!control.canStart || !data?.canConfigure} onPress={() => setReview(control.prepare("delete", control.draftCurrent ?? undefined))} /> : null}
      </View>
    </OperationsPanel> : null}
    {data ? <>
      <View style={styles.sectionRow}>
        <Text style={[styles.label, styles.flex]}>GRAPHICS LIBRARY · {data.templates.length}</Text>
        {data.canConfigure && !draft ? <AppButton label="Add graphic" disabled={!control.canStart} onPress={() => control.edit()} style={styles.addButton} /> : null}
      </View>
      {data.templates.length ? data.templates.map(graphic => {
        const live = !data.unknownProgram && data.activeIds.includes(graphic.id);
        return <View key={graphic.id} style={styles.graphic}>
          <View style={styles.graphicTop}>
            <Text numberOfLines={1} style={[styles.title, styles.flex]}>{graphic.name}</Text>
            {live ? <Text style={styles.onAir}>ON AIR</Text> : data.unknownProgram ? <Text style={styles.detail}>State unknown</Text> : null}
          </View>
          <View style={[styles.preview, live && styles.previewLive]}>
            <Text style={styles.previewTitle}>{graphic.title}</Text>
            {graphic.subtitle ? <Text style={styles.detail}>{graphic.subtitle}</Text> : null}
          </View>
          <View style={styles.actions}>
            {data.canTrigger ? <AppButton label={live ? "Take off air" : "Take live"} variant={live ? "secondary" : "go"} disabled={!control.canStart || data.unknownProgram} onPress={() => setReview(control.prepare(live ? "hide" : "show", graphic))} style={styles.action} /> : null}
            {data.canConfigure ? <Ghost label="Edit" a11y={`Edit ${graphic.name}`} disabled={!control.canStart || !!draft} onPress={() => control.edit(graphic)} /> : null}
          </View>
        </View>;
      }) : <View style={styles.empty}><Text style={styles.text}>No lower-third templates are available.</Text></View>}
    </> : null}
    <ConfirmSheet visible={review !== null} title={title} body={body} cancelLabel={review === "discard" ? "Keep draft" : "Keep current graphics"} confirmLabel={confirmLabel} tone={confirmTone}
      disabled={changed || (review === "discard" && !control.settled)}
      onCancel={() => setReview(null)}
      onConfirm={() => {
        if (!review) return;
        if (review === "discard") control.discard(); else if (!control.confirm(review)) return;
        setReview(null); setError("");
      }}>
      {changed ? <OperationsError message="Graphics or permissions changed while this confirmation was open. Keep current graphics, review the latest state, and try again." /> : null}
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
  flex: { flex: 1, minWidth: 0 },
  text: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21 },
  title: { color: colors.text, fontFamily, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  detail: { color: colors.textMuted, fontFamily, fontSize: 13, lineHeight: 18 },
  label: { color: colors.textFaint, fontFamily: "monospace", fontSize: 13, letterSpacing: 1 },
  warnBox: { gap: 4, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.warn, backgroundColor: colors.warnSoft, padding: 12 },
  warnTitle: { color: colors.warn, fontFamily, fontSize: 15, fontWeight: "600" },
  sectionRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  addButton: { minHeight: 44, paddingHorizontal: 16 },
  graphic: { gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft, paddingBottom: 16 },
  graphicTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  onAir: { overflow: "hidden", borderRadius: 6, backgroundColor: colors.fire, color: colors.black, fontFamily: "monospace", fontSize: 13, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 8, paddingVertical: 2 },
  preview: { gap: 2, borderLeftWidth: 3, borderLeftColor: colors.border, borderRadius: radii.small, backgroundColor: colors.panel, paddingHorizontal: 12, paddingVertical: 10 },
  previewLive: { borderLeftColor: colors.fire },
  previewTitle: { color: colors.text, fontFamily, fontSize: 15, fontWeight: "600" },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  action: { flex: 1, minHeight: 48 },
  ghostRow: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  ghost: { minHeight: 44, minWidth: 88, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  ghostText: { color: colors.textMuted, fontFamily, fontSize: 15, fontWeight: "500" },
  ghostDanger: { color: colors.red },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.4 },
  empty: { alignItems: "center", borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, padding: 20 },
}));
