import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { ProPresenterOutputControl } from "@/components/rundown/ProPresenterOutputControl";
import { NotificationPreferences } from "@/components/settings/NotificationPreferences";
import { TimezoneSetting } from "@/components/settings/TimezoneSetting";
import { SettingsTeamInvitations } from "@/components/admin/SettingsTeamInvitations";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { useSettingsReturnTo } from "@/components/layout/AppShell";
import { CredentialSettingInput } from "@/components/settings/CredentialSettingInput";
import type { CredentialChange } from "@/lib/credential-fields";
import { BridgeTargetSettings } from "@/components/settings/BridgeTargetSettings";
import { DesktopShowSetup } from "@/components/settings/DesktopShowSetup";
import { BridgeInstallationSettings } from "@/components/settings/BridgeInstallationSettings";
import { ConfidenceSection } from "@/components/settings/ConfidenceSection";
import { CONFIDENCE_LAYOUT_KEY } from "@/lib/confidence-layout";
import { WorkspaceSettings } from "@/components/workspace/WorkspaceSettings";
import { createFileRoute, useRouter, useBlocker } from "@tanstack/react-router";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { ShowReportExport } from "@/components/settings/ShowReportExport";
import { createContext, useContext, useState, useCallback } from "react";
import { AutosaveStatus, ChipA, Field, Panel, SettingRow, SettingsHeader, TabsA, ToggleA, buttonA, inputA, linkA, primaryA, readOnlyA } from "@/components/settings/settings-a";
import {
  Building2,
  Users,
  Puzzle,
  SlidersHorizontal,
  Type,
  Bell,
  Webhook,
  AlertTriangle,
  Copy,
  Check,
  RefreshCw,
  MessageSquare,
  Clock,
  UserPlus,
  ChevronRight,
  ArrowLeft,
  Tv,
  CreditCard,
  Gamepad2,


  Network,
  Info,
  Search,
  Crown,
  ChevronDown,
  MoreHorizontal,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { IntegrationCard } from "@/components/settings/IntegrationCard";
import { SettingSaveNotice, settingLabel } from "@/components/settings/SettingSaveNotice";
import type { SettingChange } from "@/lib/setting-writes";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useSettingAutosave } from "@/components/settings/useSettingAutosave";
import { KioskSection } from "@/components/settings/KioskSection";
import { CompanionSection } from "@/components/settings/CompanionSection";
import { useDisplayLink } from "@/hooks/useDisplayLink";
import { CsvImportSection } from "@/components/settings/CsvImportSection";
import {
  getManageableOrgSettings,
  updateOrgSetting,
  updateOrgCredential,
  updateRundownPinProtection,
  getRecentWebhookEvents,
  setCloudEnabled,
  type WebhookEventLogItem,
} from "@/lib/settings";
import { getRundownPinRequirement } from "@/lib/rbac";
import { getOrgMembers, removeMember, updateMemberRole } from "@/lib/session";
import { getKioskTeams, type AdminTeam } from "@/lib/kiosk-admin";
import { ASSIGNABLE_ROLES } from "@/lib/permissions";
import { useConfirmedWrite } from "@/hooks/useConfirmedWrite";
import { ConfirmedWriteNotice } from "@/components/layout/ConfirmedWriteNotice";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { TeamsTab } from "@/components/settings/TeamsTab";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  getOrgBilling,
} from "@/lib/billing";
import { BillingSection } from "@/components/settings/BillingSection";
import { ClearChatHistory } from "@/components/settings/ClearChatHistory";
import { testChatConnection } from "@/lib/chat-proxy";
import { testProPresenterConnection } from "@/lib/rundown";
import { testOntimeConnection } from "@/lib/ontime";
import { DeleteOrganization } from "@/components/settings/DeleteOrganization";
import { ResetSavedGraphics } from "@/components/settings/ResetSavedGraphics";
import { hasAnyPermission, hasPermission, isAdminTier } from "@/lib/app-permissions";
import { ROLE_META } from "@/lib/permissions";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
// ─── Route ──────────────────────────────────────────────────

export const Route = createFileRoute("/$slug/settings")({
  pendingComponent: () => <PageSkeleton />,
  validateSearch: (search: Record<string, unknown>): { section?: SectionId } => ({
    section: parseSectionId(search.section),
  }),
  loader: async ({ context }) => {
    // The organization layout verifies membership; feature settings keep their own permissions.
    const canReadMembers = hasPermission(context.role, "settings:members");
    const canReadBilling = hasPermission(context.role, "settings:billing");
    const [settings, members, billing, rundownPin] = await Promise.all([
      getManageableOrgSettings({ data: { orgId: context.orgId } }),
      canReadMembers ? getOrgMembers({ data: { orgId: context.orgId } }) : Promise.resolve([]),
      canReadBilling
        ? getOrgBilling({ data: { orgId: context.orgId } })
        : Promise.resolve(null),
      canReadMembers
        ? getRundownPinRequirement({ data: { orgId: context.orgId } })
        : Promise.resolve({ enabled: false }),
    ]);
    return {
      settings,
      members,
      billing,
      orgId: context.orgId,
      slug: context.slug,
      org: context.org,
      role: context.role,
      rundownPinEnabled: rundownPin.enabled,
    };
  },
  component: SettingsPage,
});

// ─── Types ──────────────────────────────────────────────────

type SectionId =
  | "workspace"
  | "organization"
  | "team"
  | "people"
  | "billing"
  | "integrations"
  | "production"
  | "lowerthirds"
  | "kiosk"
  | "companion"
  | "notifications"
  | "api"
  | "bridge"
  | "danger";

function parseSectionId(value: unknown): SectionId | undefined {
  switch (value) {
    case "workspace":
    case "organization":
    case "team":
    case "people":
    case "billing":
    case "integrations":
    case "production":
    case "lowerthirds":
    case "kiosk":
    case "companion":
    case "notifications":
    case "api":
    case "bridge":
    case "danger":
      return value;
    default:
      return undefined;
  }
}

type NavGroup = "Organization" | "Production" | "Connections" | "Personal" | "Danger";
interface NavItem {
  id: SectionId;
  label: string;
  icon: React.ElementType;
  group: NavGroup;
  /** Reachable by link but not listed (Import People lives in the invite flow). */
  hidden?: boolean;
}

/** Four groups, Danger Zone last behind a divider (Doop "Settings — IA & nav"). */
const NAV_ITEMS: NavItem[] = [
  { id: "workspace", label: "Workspace", icon: Building2, group: "Organization" },
  { id: "organization", label: "Organization", icon: Building2, group: "Organization" },
  { id: "team", label: "Team & Roles", icon: Users, group: "Organization" },
  { id: "people", label: "Import People", icon: UserPlus, group: "Organization", hidden: true },
  { id: "billing", label: "Billing", icon: CreditCard, group: "Organization" },
  { id: "production", label: "Production Defaults", icon: SlidersHorizontal, group: "Production" },
  { id: "lowerthirds", label: "Lower Thirds", icon: Type, group: "Production" },
  { id: "kiosk", label: "Kiosk Displays", icon: Tv, group: "Production" },
  { id: "integrations", label: "Integrations", icon: Puzzle, group: "Connections" },
  { id: "bridge", label: "Venue Bridge", icon: Network, group: "Connections" },
  { id: "companion", label: "Companion / Stream Deck", icon: Gamepad2, group: "Connections" },
  { id: "api", label: "API & Webhooks", icon: Webhook, group: "Connections" },
  { id: "notifications", label: "Notifications", icon: Bell, group: "Personal" },
  { id: "danger", label: "Danger Zone", icon: AlertTriangle, group: "Danger" },
];
const NAV_GROUPS: NavGroup[] = ["Organization", "Production", "Connections", "Personal", "Danger"];

/** Lets each section header show the shared autosave status. */
const SaveStatusContext = createContext<{ saving: boolean }>({ saving: false });

// ─── Main Component ─────────────────────────────────────────

function SettingsPage() {
  const loaderData = Route.useLoaderData();
  return (
    <OrganizationSettingsPage key={loaderData.orgId} loaderData={loaderData} />
  );
}

function OrganizationSettingsPage({
  loaderData,
}: {
  loaderData: ReturnType<typeof Route.useLoaderData>;
}) {
  const { settings, members, billing, orgId, slug, org, role, rundownPinEnabled } = loaderData;
  const { user } = Route.useRouteContext();
  const [confidenceLayoutValue, setConfidenceLayoutValue] = useState<string | undefined>(settings[CONFIDENCE_LAYOUT_KEY]);
  const [confidenceDirty, setConfidenceDirty] = useState(false);
  const [invitationDirty, setInvitationDirty] = useState(false);
  const { section } = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const settingsReturnTo = useSettingsReturnTo();
  const goBack = () => void router.navigate({ href: settingsReturnTo ?? `/${slug}/show` });
  const backLabel = settingsReturnTo ? "Back to previous page" : "Back to Show Flow";
  const persistSetting = useCallback(
    (change: SettingChange, signal: AbortSignal) =>
      updateOrgSetting({ data: { orgId, ...change }, signal }),
    [orgId],
  );
  const { getSetting, editSetting, saveSetting, retrySetting, resolveConflict, saveState, hasUnsavedChanges, acceptSavedSetting } = useSettingAutosave({
    initialSettings: settings,
    persist: persistSetting,
  });

  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => invitationDirty || confidenceDirty || (hasUnsavedChanges && current.pathname !== next.pathname),
    enableBeforeUnload: hasUnsavedChanges || confidenceDirty || invitationDirty, withResolver: true,
  });

  const saveCredential = useCallback(async (key: string, change: CredentialChange) => {
    const result = await updateOrgCredential({ data: { orgId, key, change } });
    acceptSavedSetting(result.key, result.value);
  }, [orgId, acceptSavedSetting]);

  const canManageMembers = hasPermission(role, "settings:members");
  const canViewBilling = hasPermission(role, "settings:billing");
  const canViewIntegrations = hasPermission(role, "settings:integrations");
  const canViewOrganization = hasPermission(role, "settings:organization");
  const canViewProduction = hasPermission(role, "settings:production_defaults");
  const canViewLowerThirds = hasPermission(role, "settings:lowerthird_config");
  const canViewNotifications = hasPermission(role, "settings:notifications");
  const canViewApi = hasAnyPermission(role, ["settings:api_keys", "settings:webhooks"]);
  const canViewDanger = hasAnyPermission(role, ["settings:danger_zone", "org:delete"]);

  // Filter nav items based on permissions
  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (item.id === "workspace") return true;
    if (item.id === "organization") return canViewOrganization;
    if (item.id === "team") return canManageMembers;
    if (item.id === "people") return canManageMembers;
    if (item.id === "billing") return canViewBilling;
    if (item.id === "integrations") return canViewIntegrations;
    if (item.id === "production") return canViewProduction;
    if (item.id === "lowerthirds") return canViewLowerThirds;
    if (item.id === "kiosk") return canManageMembers;
    if (item.id === "companion") return hasPermission(role, "settings:api_keys");
    if (item.id === "notifications") return canViewNotifications;
    if (item.id === "api") return canViewApi;
    if (item.id === "bridge") return canViewApi || canViewIntegrations;
    if (item.id === "danger") return canViewDanger;
    return false;
  });

  const resolvedSection = section && visibleNavItems.some((item) => item.id === section)
    ? section
    : (visibleNavItems.find((item) => !item.hidden)?.id ?? "organization");
  const listedNavItems = visibleNavItems.filter((item) => !item.hidden);
  const activeNavItem = visibleNavItems.find((item) => item.id === resolvedSection);

  const openBilling = useCallback(() => {
    void navigate({ search: { section: "billing" } });
  }, [navigate]);

  const sectionProps = {
    orgId,
    slug,
    role,
    org,
    getSetting,
    editSetting,
    saveSetting,
    saveCredential,
    members,
    openBilling,
    rundownPinEnabled,
  };

  const navButton = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = resolvedSection === item.id;
    const danger = item.group === "Danger";
    return (
      <button
        type="button"
        key={item.id}
        onClick={() => void navigate({ search: { section: item.id } })}
        aria-current={isActive ? "page" : undefined}
        className={`flex min-h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors max-lg:min-h-11 ${
          isActive
            ? danger ? "bg-[var(--sa-danger)]/10 font-medium text-[var(--sa-danger)]" : "bg-fire-500/10 font-medium text-fire-400"
            : danger ? "text-[var(--sa-danger)] hover:bg-[var(--sa-danger)]/10" : "text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text"
        }`}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        <span>{item.label}</span>
      </button>
    );
  };

  return (
    <div className="schedule-a flex h-full min-h-0 flex-col overflow-hidden bg-board-bg lg:flex-row">
      <aside className="hidden w-[248px] shrink-0 border-r border-[var(--sa-border)] lg:flex lg:min-h-0 lg:flex-col">
        <div className="shrink-0 px-4 pb-3 pt-5">
          <button type="button" onClick={goBack} className="flex min-h-8 items-center gap-2 rounded-lg px-1 text-[13px] text-[var(--sa-ink-2)] transition-colors hover:text-board-text">
            <ArrowLeft className="size-3.5" />
            <span>{backLabel}</span>
          </button>
          <div className="mt-5 px-1">
            <h1 className="text-[17px] font-semibold text-board-text">Settings</h1>
            <p className="mt-0.5 truncate text-xs text-[var(--sa-ink-3)]">{org.name}</p>
          </div>
        </div>
        <nav aria-label="Settings sections" className="modern-scrollbar min-h-0 flex-1 overflow-y-auto border-t border-[var(--sa-border)] px-3 pb-4 pt-2">
          {NAV_GROUPS.map((group) => {
            const items = listedNavItems.filter((item) => item.group === group);
            if (!items.length) return null;
            return group === "Danger"
              ? <div key={group} className="mt-3 border-t border-[var(--sa-border)] pt-3">{items.map(navButton)}</div>
              : <div key={group} className="mt-3 first:mt-1">
                  <p className="px-2.5 pb-1.5 pt-1 text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)]">{group}</p>
                  <div className="flex flex-col gap-0.5">{items.map(navButton)}</div>
                </div>;
          })}
        </nav>
      </aside>

      <div className="shrink-0 border-b border-[var(--sa-border)] px-4 py-3 lg:hidden">
        <button type="button" onClick={goBack} className="flex min-h-11 items-center gap-2 text-[13px] text-[var(--sa-ink-2)] transition-colors hover:text-board-text">
          <ArrowLeft className="size-4" />
          {backLabel}
        </button>
        <Select
          value={resolvedSection}
          onValueChange={(value) => {
            const item = visibleNavItems.find((candidate) => candidate.id === value);
            if (item) void navigate({ search: { section: item.id } });
          }}
        >
          <SelectTrigger aria-label="Settings section" className="mt-2 h-12 w-full border-[var(--sa-border-strong)] bg-[var(--sa-surface)] px-4 text-board-text">
            <SelectValue placeholder="Choose a settings section">{activeNavItem?.label}</SelectValue>
          </SelectTrigger>
          <SelectContent className="schedule-a border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text">
            {NAV_GROUPS.map((group) => {
              const items = listedNavItems.filter((item) => item.group === group);
              if (!items.length) return null;
              return (
                <SelectGroup key={group}>
                  {group !== "Danger" ? <p className="px-2 pb-1 pt-2 text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)]">{group}</p> : <div className="my-1 border-t border-[var(--sa-border)]" />}
                  {items.map((item) => {
                    const Icon = item.icon;
                    return <SelectItem key={item.id} value={item.id}><Icon />{item.label}</SelectItem>;
                  })}
                </SelectGroup>
              );
            })}
          </SelectContent>
        </Select>
      </div>

      <div className="modern-scrollbar min-h-0 flex-1 overflow-y-auto">
        <div className="safe-area-bottom w-full max-w-[760px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
          {saveState.kind === "error" ? <div className="mb-5"><SettingSaveNotice state={saveState} retry={retrySetting} resolveConflict={resolveConflict} /></div> : null}
          <SaveStatusContext.Provider value={{ saving: saveState.kind === "saving" }}>
            {resolvedSection === "workspace" && (
              <WorkspaceSettings
                userId={user.id}
                orgId={orgId}
                canResumeSetup={role === "owner"}
                canManage={canViewOrganization && (role === "owner" || role === "admin")}
              />
            )}
            {resolvedSection === "organization" && <OrganizationSection {...sectionProps} />}
            {resolvedSection === "team" && <TeamSection {...sectionProps} onInvitationDirty={setInvitationDirty} />}
            {resolvedSection === "people" && <CsvImportSection orgId={orgId} openBilling={openBilling} />}
            {resolvedSection === "billing" && (
              <div><SectionHeader title="Billing" description="Plan and payment for this organization." /><BillingSection orgId={orgId} billing={billing} /></div>
            )}
            {resolvedSection === "integrations" && <IntegrationsSection {...sectionProps} />}
            {resolvedSection === "production" && (
              <ProductionSection {...sectionProps} confidenceLayoutValue={confidenceLayoutValue} onConfidenceLayoutApplied={value => { setConfidenceLayoutValue(value); if (value !== undefined) acceptSavedSetting(CONFIDENCE_LAYOUT_KEY, value); }} onConfidenceDirtyChange={setConfidenceDirty} />
            )}
            {resolvedSection === "lowerthirds" && <LowerThirdsSection {...sectionProps} />}
            {resolvedSection === "kiosk" && <KioskSection orgId={orgId} slug={slug} userId={user.id} members={members} />}
            {resolvedSection === "companion" && <CompanionSection orgId={orgId} slug={slug} />}
            {resolvedSection === "notifications" && <NotificationsSection {...sectionProps} />}
            {resolvedSection === "api" && <ApiSection {...sectionProps} />}
            {resolvedSection === "bridge" && <BridgeSection {...sectionProps} />}
            {resolvedSection === "danger" && <DangerSection {...sectionProps} router={router} />}
          </SaveStatusContext.Provider>
        </div>
      </div>
      <Dialog open={blocker.status === "blocked"} onOpenChange={open => { if (!open) blocker.reset?.(); }}>
        <DialogContent className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text"><DialogHeader><DialogTitle>Leave Settings?</DialogTitle><DialogDescription>Leaving discards your unsaved settings.</DialogDescription></DialogHeader><DialogFooter><Button className="min-h-11" variant="outline" onClick={() => blocker.reset?.()}>Stay</Button><Button className="min-h-11" onClick={() => blocker.proceed?.()}>Leave Settings</Button></DialogFooter></DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Shared types / helpers ─────────────────────────────────

interface SectionProps {
  orgId: string;
  slug: string;
  role: string;
  org: {
    id: string;
    name: string;
    slug: string;
    logo: string | null;
    createdAt: Date;
    metadata: string | null;
    cloud_enabled: boolean;
  };
  getSetting: (key: string, fallback?: string) => string;
  editSetting: (key: string, value: string) => void;
  saveSetting: (key: SettingChange["key"], value: string) => Promise<boolean>;
  saveCredential: (key: string, change: CredentialChange) => Promise<void>;
  members: Array<{
    id: string;
    role: string;
    createdAt: Date;
    managementRevision?: number;
    user: { id: string; name: string; email: string; image: string | null };
  }>;
  openBilling: () => void;
  rundownPinEnabled: boolean;
}

function SectionHeader({
  title,
  description,
  autosave = false,
  action,
}: {
  title: string;
  description: string;
  /** Show the shared "Saved automatically" status on the right. */
  autosave?: boolean;
  action?: React.ReactNode;
}) {
  const { saving } = useContext(SaveStatusContext);
  return <SettingsHeader title={title} description={description} status={autosave ? <AutosaveStatus saving={saving} /> : undefined} action={action} />;
}

/** A design-A panel whose children are setting rows. */
function SettingsGroup({
  title,
  description,
  children,
  badge,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  children: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <Panel title={title} description={description} badge={badge}>
      <div className="flex flex-col">{children}</div>
    </Panel>
  );
}

function FieldGroup({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return <Field label={label} hint={description}>{children}</Field>;
}

function SettingInput({
  settingKey,
  placeholder,
  getSetting,
  editSetting,
  saveSetting,
  type = "text",
}: {
  settingKey: SettingChange["key"];
  placeholder?: string;
  getSetting: SectionProps["getSetting"];
  saveSetting: SectionProps["saveSetting"];
  editSetting: SectionProps["editSetting"];
  type?: string;
}) {
  const value = getSetting(settingKey);
  return (
    <input
      type={type}
      value={value}
      aria-label={settingLabel(settingKey)}
      onChange={(e) => editSetting(settingKey, e.target.value)}
      onBlur={() => saveSetting(settingKey, value)}
      placeholder={placeholder}
      className={inputA}
    />
  );
}

function SettingToggle({
  settingKey,
  label,
  getSetting,
  saveSetting,
  warning,
  defaultEnabled = false,
  description,
}: {
  settingKey: SettingChange["key"];
  label: string;
  getSetting: SectionProps["getSetting"];
  saveSetting: SectionProps["saveSetting"];
  warning?: string;
  defaultEnabled?: boolean;
  description?: string;
  row?: boolean;
}) {
  const savedValue = getSetting(settingKey);
  const enabled = savedValue === "true" || (savedValue === "" && defaultEnabled);
  return (
    <SettingRow
      title={label}
      description={description}
      warning={warning && enabled ? (
        <p className="mt-1 flex items-start gap-1.5 text-xs leading-[1.5] text-[var(--sa-warn)]">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {warning}
        </p>
      ) : null}
      control={<ToggleA checked={enabled} label={label} tone={warning ? "warn" : "ok"} onChange={(next) => void saveSetting(settingKey, next ? "true" : "false")} />}
    />
  );
}

function SettingSelect({
  settingKey,
  options,
  getSetting,
  saveSetting,
}: {
  settingKey: SettingChange["key"];
  options: { value: string; label: string }[];
  getSetting: SectionProps["getSetting"];
  saveSetting: SectionProps["saveSetting"];
}) {
  const value = getSetting(settingKey, options[0]?.value);
  return (
    <select
      value={value}
      aria-label={settingLabel(settingKey)}
      onChange={(e) => void saveSetting(settingKey, e.target.value)}
      className={inputA}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

// ─── ORGANIZATION ───────────────────────────────────────────

function OrganizationSection({
  org,
  orgId,
  role,
  getSetting,
  saveSetting,
  rundownPinEnabled,
}: SectionProps) {
  const canManageRundownPin = hasPermission(role, "settings:members");
  return (
    <div>
      <SectionHeader autosave title="Organization" description={`Name, address and protections for ${org.name}.`} />
      <div className="flex flex-col gap-5">
        <Panel title="General">
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <Field label="Organization name" hint={<>Contact <a href="mailto:support@showpilot.tech" className="text-board-text underline decoration-[var(--sa-border-strong)] underline-offset-2">support@showpilot.tech</a> to change your organization name.</>}>
              <div className={readOnlyA}>{org.name}</div>
            </Field>
            <Field label="Slug">
              <div className={`${readOnlyA} font-mono`}>/{org.slug}</div>
            </Field>
            <Field label="Timezone">
              <TimezoneSetting value={getSetting("org-timezone")} onChange={value => void saveSetting("org-timezone", value)} />
            </Field>
            <Field label="Created" hint="Date in UTC.">
              <div className={readOnlyA}>{new Date(org.createdAt).toLocaleDateString("en-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</div>
            </Field>
          </div>
        </Panel>

        {canManageRundownPin ? <RundownPinSettings orgId={orgId} initiallyEnabled={rundownPinEnabled} /> : null}

        <Panel title="Data export" description="Safe to run any time.">
          <ShowReportExport key={org.id} orgId={org.id} slug={org.slug} />
        </Panel>
      </div>
    </div>
  );
}

function RundownPinSettings({
  orgId,
  initiallyEnabled,
}: {
  orgId: string;
  initiallyEnabled: boolean;
}) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmingDisable, setConfirmingDisable] = useState(false);
  const [message, setMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const savePin = async () => {
    setMessage(null);
    if (!/^\d{4,8}$/u.test(pin)) {
      setMessage({ kind: "error", text: "Use 4 to 8 digits." });
      return;
    }
    if (pin !== confirmation) {
      setMessage({ kind: "error", text: "The PIN entries do not match." });
      return;
    }

    setSaving(true);
    try {
      await updateRundownPinProtection({
        data: { orgId, action: "set", pin },
      });
      setEnabled(true);
      setPin("");
      setConfirmation("");
      setMessage({
        kind: "success",
        text: initiallyEnabled || enabled ? "Rundown PIN changed." : "Rundown PIN enabled.",
      });
    } catch (error) {
      setMessage({
        kind: "error",
        text: error instanceof Error ? error.message : "Could not save the rundown PIN.",
      });
    } finally {
      setSaving(false);
    }
  };

  const disablePin = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await updateRundownPinProtection({ data: { orgId, action: "disable" } });
      setEnabled(false);
      setConfirmingDisable(false);
      setPin("");
      setConfirmation("");
      setMessage({ kind: "success", text: "Rundown PIN disabled." });
    } catch (error) {
      setMessage({
        kind: "error",
        text: error instanceof Error ? error.message : "Could not disable the rundown PIN.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Rundown protection">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[16rem]">
            <p className="text-[13px] font-semibold text-board-text">Technical Manager PIN</p>
            <p className="mt-0.5 text-xs leading-[1.5] text-[var(--sa-ink-2)]">
              The organization PIN unlocks rundown editing and live controls for Technical Managers. Owners, administrators, and directors are not prompted. The existing PIN is never displayed; enter a new one to {enabled ? "replace it" : "turn protection on"}.
            </p>
          </div>
          <ChipA tone={enabled ? "ok" : "muted"}>{enabled ? "Enabled" : "Disabled"}</ChipA>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FieldGroup label={enabled ? "New PIN" : "PIN"}>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/gu, "").slice(0, 8))}
              aria-label={enabled ? "New PIN" : "PIN"}
              placeholder="4 to 8 digits"
              className={inputA}
            />
          </FieldGroup>
          <FieldGroup label="Confirm PIN">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value.replace(/\D/gu, "").slice(0, 8))}
              aria-label="Confirm PIN"
              placeholder="Repeat PIN"
              className={inputA}
            />
          </FieldGroup>
        </div>

        {message ? (
          <p
            role={message.kind === "error" ? "alert" : "status"}
            className={`text-xs ${message.kind === "error" ? "text-[var(--sa-danger)]" : "text-[var(--sa-ok)]"}`}
          >
            {message.text}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void savePin()}
            disabled={saving || !pin || !confirmation}
            className="inline-flex h-8 items-center justify-center rounded-lg bg-fire-500 px-3 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11"
           aria-label={saving ? "Saving..." : enabled ? "Change PIN" : "Enable PIN"}>
            {saving ? <QuietActivity label="Saving..." /> : enabled ? "Change PIN" : "Enable PIN"}
          </button>

          {enabled && !confirmingDisable ? (
            <button
              type="button"
              onClick={() => {
                setMessage(null);
                setConfirmingDisable(true);
              }}
              disabled={saving}
              className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-danger)]/10 hover:text-[var(--sa-danger)] max-lg:h-11"
            >
              Disable PIN
            </button>
          ) : null}
        </div>

        {enabled && confirmingDisable ? (
          <div className="rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/[0.06] p-3.5">
            <p className="text-[13px] text-board-text">Technical Managers will return to their assigned permissions. The PIN will no longer grant editing or live controls.</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void disablePin()}
                disabled={saving}
                className="inline-flex h-8 items-center rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/10 px-3 text-[13px] font-semibold text-[var(--sa-danger)] disabled:opacity-40 max-lg:h-11"
              >
                {saving ? "Disabling..." : "Confirm disable"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDisable(false)}
                disabled={saving}
                className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text max-lg:h-11"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

// ─── TEAM & ROLES ───────────────────────────────────────────

type TeamTab = "members" | "invitations" | "teams";

function TeamSection({ members: initialMembers, orgId, org, openBilling, onInvitationDirty }: SectionProps & { onInvitationDirty: (dirty: boolean) => void }) {
  const { user } = Route.useRouteContext();
  const [tab, setTab] = useState<TeamTab>("members");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const readMembers = useCallback((signal: AbortSignal) => getOrgMembers({ data: { orgId }, signal }), [orgId]);
  const membersRead = useOperatorRead({ key: orgId, initialValue: initialMembers, read: readMembers, errorMessage: "Members could not be refreshed. Last confirmed list is shown." });
  const readTeams = useCallback((signal: AbortSignal) => getKioskTeams({ data: { orgId }, signal }), [orgId]);
  const teamsRead = useOperatorRead<AdminTeam[] | null>({ key: orgId, initialValue: null, read: readTeams, errorMessage: "Teams could not be loaded." });
  const members = membersRead.value;
  return (
    <div>
      <SectionHeader title="Team & Roles" description={`People in ${org.name}, their role and their teams.`}
        action={<button type="button" onClick={() => setDrawerOpen(true)} className={tab === "invitations" ? buttonA : primaryA}><UserPlus className="size-3.5" />Invite people</button>} />
      <TabsA<TeamTab> label="Team & Roles" value={tab} onChange={setTab} tabs={[{ id: "members", label: "Members" }, { id: "invitations", label: "Invitations" }, { id: "teams", label: "Teams" }]} />
      {tab === "members" ? <MembersTab orgId={orgId} viewerId={user.id} membersRead={membersRead} members={members} teams={teamsRead.value ?? []} /> : null}
      <div hidden={tab !== "invitations"}>
        <SettingsTeamInvitations orgId={orgId} onDirtyChange={onInvitationDirty} drawerOpen={drawerOpen} onDrawerOpenChange={setDrawerOpen}
          importPanel={<CsvImportSection orgId={orgId} openBilling={openBilling} embedded />} />
      </div>
      {tab === "teams" ? <TeamsTab orgId={orgId} userId={user.id} members={members} /> : null}
    </div>
  );
}

function initialsOf(name: string | null | undefined) {
  return (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

function MembersTab({ orgId, viewerId, membersRead, members, teams }: {
  orgId: string;
  viewerId: string;
  membersRead: ReturnType<typeof useOperatorRead<SectionProps["members"]>>;
  members: SectionProps["members"];
  teams: AdminTeam[];
}) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const writes = useConfirmedWrite(orgId);
  const locked = writes.state.status !== "idle" || !!membersRead.error;
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const finish = async (_result: unknown, signal: AbortSignal) => {
    const refreshed = await membersRead.refresh();
    signal.throwIfAborted();
    if (!refreshed) throw new Error("The change saved, but the member list could not be refreshed. Retry refresh.");
  };
  const teamLine = (userId: string) => {
    const mine = teams.flatMap((team) => team.members.filter((member) => member.userId === userId).map((member) => member.role === "lead" ? `${team.name} · Lead` : team.name));
    return mine.length ? mine.join(", ") : "No team";
  };
  const changeRole = (member: SectionProps["members"][number], role: string) => {
    if (locked || member.role === role) return;
    void writes.start({
      label: `Change role for ${member.user.name}`,
      write: (requestId, signal) => updateMemberRole({ data: { orgId, memberId: member.id, role, expectedRevision: member.managementRevision, requestId }, signal }),
      apply: () => membersRead.invalidate(),
      finish,
    });
  };
  const remove = async (member: SectionProps["members"][number]) => {
    if (locked || !(await confirm({
      title: "Remove member?",
      description: `Remove ${member.user.name} (${member.user.email}) from this organization? They will lose access to its data.`,
      confirmLabel: "Remove member",
    }))) return;
    void writes.start({
      label: `Remove ${member.user.name}`,
      write: (requestId, signal) => removeMember({ data: { orgId, memberIdOrEmail: member.id, expectedRevision: member.managementRevision, requestId }, signal }),
      apply: () => membersRead.invalidate(),
      finish,
    });
  };
  const needle = query.trim().toLowerCase();
  const visible = members.filter((member) => (roleFilter === "all" || member.role === roleFilter) && (!needle || `${member.user.name} ${member.user.email}`.toLowerCase().includes(needle)));
  const roleLabel = (role: string) => ROLE_META[role as keyof typeof ROLE_META]?.label ?? role;
  return (
    <div className="flex flex-col gap-4">
      {ConfirmDialogEl}
      <ConfirmedWriteNotice collectionLabel="team" state={writes.state} retry={() => void writes.retry()} review={() => void membersRead.refresh().then((ok) => { if (ok) writes.discard(); })} reviewing={membersRead.refreshing} />
      <ReadFailureNotice error={membersRead.error} refreshing={membersRead.refreshing} retry={membersRead.retry} label="Retry members" />
      <div className="flex flex-wrap gap-2">
        <label className="flex h-10 min-w-0 flex-1 basis-[16rem] items-center gap-2 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 max-lg:h-11">
          <Search aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)]" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search people" placeholder="Search people" className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--sa-ink-3)]" />
        </label>
        <select aria-label="Filter by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className={`${inputA.replace("w-full ", "")} w-auto shrink-0`}>
          <option value="all">All roles</option>
          {["owner", ...ASSIGNABLE_ROLES].map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
        </select>
      </div>
      <div className="overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] border-b border-[var(--sa-border)] px-4 py-2.5 text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)] sm:grid-cols-[minmax(0,1fr)_220px_40px]">
          <span className="pl-11">Person</span><span className="max-sm:hidden">Role</span>
        </div>
        {visible.length === 0 ? <p className="px-4 py-6 text-center text-[13px] text-[var(--sa-ink-2)]">{members.length ? "No one matches. Change the search or role." : "No members yet."}</p> : null}
        <ul>
          {visible.map((member) => {
            const owner = member.role === "owner", self = member.user.id === viewerId;
            return (
              <li key={member.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-[var(--sa-border)] px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_220px_40px]">
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-3)] text-xs font-semibold text-board-text">{initialsOf(member.user.name)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-board-text">{member.user.name}</p>
                    <p className="truncate text-xs text-[var(--sa-ink-2)]">{teamLine(member.user.id)}</p>
                  </div>
                </div>
                <div className="max-sm:col-start-1 max-sm:row-start-2 max-sm:pl-11">
                  {owner || self ? (
                    <span className="inline-flex h-8 items-center gap-1.5 px-1 text-[13px] text-[var(--sa-ink-2)]">{owner ? <Crown aria-hidden="true" className="h-3.5 w-3.5" /> : null}{roleLabel(member.role)}{self && !owner ? <span className="text-xs text-[var(--sa-ink-3)]">(you)</span> : null}</span>
                  ) : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" disabled={locked} aria-label={`Role for ${member.user.name}: ${roleLabel(member.role)}`} className={`${buttonA} bg-transparent`}>{roleLabel(member.role)}<ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)]" /></button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="schedule-a w-[340px] max-w-[calc(100vw-2rem)] p-1.5">
                        {ASSIGNABLE_ROLES.map((role) => (
                          <DropdownMenuItem key={role} onSelect={() => changeRole(member, role)} className="items-start gap-3 rounded-lg px-2.5 py-2">
                            <span className="min-w-0 flex-1">
                              <span className="block text-[13px] font-semibold text-board-text">{ROLE_META[role].label}</span>
                              <span className="block text-xs leading-[1.45] text-[var(--sa-ink-2)]">{ROLE_META[role].description}</span>
                            </span>
                            {member.role === role ? <Check aria-hidden="true" className="mt-0.5 h-4 w-4 text-board-text" /> : null}
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="flex items-center gap-1.5 text-xs font-normal text-[var(--sa-ink-3)]"><Info aria-hidden="true" className="h-3.5 w-3.5" />Changes apply right away.</DropdownMenuLabel>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                <div className="flex justify-end">
                  {owner || self ? null : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" disabled={locked} aria-label={`Actions for ${member.user.name}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11"><MoreHorizontal className="h-4 w-4" /></button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="schedule-a min-w-[220px]">
                        <DropdownMenuLabel className="truncate text-xs font-normal text-[var(--sa-ink-2)]">{member.user.email}</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => void remove(member)}>Remove from organization</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

// ─── BILLING ────────────────────────────────────────────────

// ─── INTEGRATIONS ───────────────────────────────────────────

function IntegrationsSection({ orgId, getSetting, editSetting, saveSetting, saveCredential }: SectionProps) {
  const { user } = Route.useRouteContext();
  const chatAdapter = getSetting("chat-adapter", "native");
  const rundownAdapter = getSetting("rundown-adapter", "native");

  return (
    <div>
      <SectionHeader
        title="Integrations"
        description={"Connect external tools to ShowPilot's shared services"}
      />
      <MovedNote section="bridge" label="Open Venue Bridge">
        <span className="font-semibold text-board-text">Approved Bridge destinations moved to Venue Bridge.</span> Venue devices (OBS, ATEM, ProPresenter ports…) are approved in one place now.
      </MovedNote>

      {/* Invite form */}
      <div className="mb-8">
        <p className="text-[10px] font-medium uppercase tracking-widest text-board-muted/50 mb-3">
          Chat gateway
        </p>
        <p className="text-xs text-board-muted mb-4">
          ShowPilot Chat is always available. External gateway:{" "}
          <span className="text-board-text font-medium capitalize">
            {chatAdapter === "native" ? "None" : chatAdapter}
          </span>
        </p>
        <div className="space-y-3">
          {/* Canonical ShowPilot chat with no external mirror */}
          <div
            className={`rounded-xl border p-4 transition-all cursor-pointer ${
              chatAdapter === "native"
                ? "bg-board-card border-fire-500/25 ring-1 ring-fire-500/20"
                : "bg-board-card border-board-border hover:border-board-muted/30"
            }`}
            onClick={() => saveSetting("chat-adapter", "native")}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-fire-500/15 border border-fire-500/25 flex items-center justify-center">
                <MessageSquare className="w-4 h-4 text-fire-500" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-board-text">
                  No external gateway
                </h3>
                <p className="text-xs text-board-muted">
                  Keep the shared ShowPilot conversation on mobile, web, and Desktop
                  without mirroring it to another platform.
                </p>
              </div>
              {chatAdapter === "native" && (
                <Check className="w-4 h-4 text-fire-500" />
              )}
            </div>
          </div>

          {/* Slack */}
          <IntegrationCard
            name="Slack"
            icon={<MessageSquare className="w-4 h-4" />}
            description="Sync one Slack channel with ShowPilot on every client"
            connected={chatAdapter === "slack"}
            onConnect={() => saveSetting("chat-adapter", "slack")}
            onDisconnect={() => saveSetting("chat-adapter", "native")}
            onTest={() => testChatConnection({ data: { orgId, platform: "slack" } })}
          >
            <div className="space-y-2">
              <FieldGroup label="Bot Token">
                <CredentialSettingInput
                  label="Slack bot token"
                  configured={Boolean(getSetting("slack-token"))}
                  save={change => saveCredential("slack-token", change)}
                  placeholder="xoxb-..."
                />
              </FieldGroup>
              <FieldGroup label="Channel ID">
                <SettingInput
                  settingKey="slack-channel"
                  placeholder="C01234ABCDE"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
              <FieldGroup
                label="Signing Secret"
                description="Required for live inbound messages and complete Slack thread sync. Add the event URL below to your Slack app's Event Subscriptions."
              >
                <CredentialSettingInput
                  label="Slack signing secret"
                  configured={Boolean(getSetting("slack-signing-secret"))}
                  save={change => saveCredential("slack-signing-secret", change)}
                  placeholder="Slack app signing secret"
                />
              </FieldGroup>
              <div className="rounded-lg border border-board-border bg-board-bg/60 px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-wider text-board-muted">Slack event URL</p>
                <code className="mt-1 block break-all text-[11px] text-board-text">https://showpilot.tech/api/integrations/slack/events/{orgId}</code>
                <p className="mt-1 text-[10px] leading-4 text-board-muted">Subscribe to the <code>message.channels</code> event. Use <code>message.groups</code> instead for a private channel.</p>
              </div>
            </div>
          </IntegrationCard>

          {/* Mattermost */}
          <IntegrationCard
            name="Mattermost"
            icon={<MessageSquare className="w-4 h-4" />}
            description="Sync one Mattermost channel with ShowPilot on every client"
            connected={chatAdapter === "mattermost"}
            onConnect={() => saveSetting("chat-adapter", "mattermost")}
            onDisconnect={() => saveSetting("chat-adapter", "native")}
            onTest={() => testChatConnection({ data: { orgId, platform: "mattermost" } })}
          >
            <div className="space-y-2">
              <FieldGroup label="Server URL">
                <SettingInput
                  settingKey="mattermost-url"
                  placeholder="https://mattermost.example.com"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
              <FieldGroup label="Bot Token">
                <CredentialSettingInput
                  label="Mattermost token"
                  configured={Boolean(getSetting("mattermost-token"))}
                  save={change => saveCredential("mattermost-token", change)}
                  placeholder="Bot token"
                />
              </FieldGroup>
              <FieldGroup label="Channel ID">
                <SettingInput
                  settingKey="mattermost-channel"
                  placeholder="Channel ID"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
            </div>
          </IntegrationCard>

          {/* Microsoft Teams */}
          <IntegrationCard
            name="Microsoft Teams"
            icon={<MessageSquare className="w-4 h-4" />}
            description="Send messages to a Teams channel via webhook (send only)"
            connected={chatAdapter === "teams"}
            onConnect={() => saveSetting("chat-adapter", "teams")}
            onDisconnect={() => saveSetting("chat-adapter", "native")}
            onTest={() => testChatConnection({ data: { orgId, platform: "teams" } })}
          >
            <div className="space-y-2">
              <FieldGroup label="Webhook URL">
                <CredentialSettingInput
                  label="Teams webhook URL"
                  configured={Boolean(getSetting("teams-webhook-url"))}
                  save={change => saveCredential("teams-webhook-url", change)}
                  placeholder="https://outlook.office.com/webhook/..."
                />
              </FieldGroup>
              <p className="text-[10px] text-board-muted/60 mt-1">
                Teams webhook is send-only. Messages sent from Teams will not
                appear in ShowPilot.
              </p>
            </div>
          </IntegrationCard>

          {/* Discord */}
          <IntegrationCard
            name="Discord"
            icon={<MessageSquare className="w-4 h-4" />}
            description="Sync one Discord channel with ShowPilot on every client"
            connected={chatAdapter === "discord"}
            onConnect={() => saveSetting("chat-adapter", "discord")}
            onDisconnect={() => saveSetting("chat-adapter", "native")}
            onTest={() => testChatConnection({ data: { orgId, platform: "discord" } })}
          >
            <div className="space-y-2">
              <FieldGroup label="Bot Token">
                <CredentialSettingInput
                  label="Discord bot token"
                  configured={Boolean(getSetting("discord-bot-token"))}
                  save={change => saveCredential("discord-bot-token", change)}
                  placeholder="Bot token"
                />
              </FieldGroup>
              <FieldGroup label="Channel ID">
                <SettingInput
                  settingKey="discord-channel-id"
                  placeholder="Channel ID"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
            </div>
          </IntegrationCard>
        </div>
      </div>

      {/* Invite form */}
      <div className="mb-8">
        <p className="text-[10px] font-medium uppercase tracking-widest text-board-muted/50 mb-3">
          Rundown & Timer Integration
        </p>
        <p className="text-xs text-board-muted mb-4">
          Current:{" "}
          <span className="text-board-text font-medium capitalize">
            {rundownAdapter === "native" ? "ShowPilot Native" : rundownAdapter}
          </span>
        </p>
        <div className="space-y-3">
          {/* Native option */}
          <div
            className={`rounded-xl border p-4 transition-all cursor-pointer ${
              rundownAdapter === "native"
                ? "bg-board-card border-fire-500/25 ring-1 ring-fire-500/20"
                : "bg-board-card border-board-border hover:border-board-muted/30"
            }`}
            onClick={() => saveSetting("rundown-adapter", "native")}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-fire-500/15 border border-fire-500/25 flex items-center justify-center">
                <Clock className="w-4 h-4 text-fire-500" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-board-text">
                  ShowPilot Native Rundown
                </h3>
                <p className="text-xs text-board-muted">
                  Built-in runsheet builder with timers, drag-and-drop, and
                  multi-operator sync
                </p>
              </div>
              {rundownAdapter === "native" && (
                <Check className="w-4 h-4 text-fire-500" />
              )}
            </div>
          </div>

          {/* OnTime */}
          <IntegrationCard
            name="OnTime"
            icon={<Clock className="w-4 h-4" />}
            description="Connect to OnTime for professional broadcast rundowns and timers"
            connected={rundownAdapter === "ontime"}
            onConnect={() => saveSetting("rundown-adapter", "ontime")}
            onDisconnect={() => saveSetting("rundown-adapter", "native")}
            onTest={async () => {
              const result = await testOntimeConnection({ data: { orgId } });
              if (!result.ok) throw new Error(result.error || "Connection failed");
            }}
          >
            <div className="space-y-3">
              <FieldGroup label="OnTime Server URL">
                <SettingInput
                  settingKey="ontime-url"
                  placeholder="http://localhost:4001"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
              <SettingToggle
                settingKey="ontime-sync-rundown"
                label="Sync rundown from OnTime"
                getSetting={getSetting}
                saveSetting={saveSetting}
              />
              <SettingToggle
                settingKey="ontime-send-commands"
                label="Allow SP to send commands to OnTime"
                getSetting={getSetting}
                saveSetting={saveSetting}
              />
            </div>
          </IntegrationCard>

          {/* ProPresenter */}
          <IntegrationCard
            name="ProPresenter"
            icon={<SlidersHorizontal className="w-4 h-4" />}
            description="Use the venue Bridge to connect ProPresenter and share its live slide feed."
            testLabel="Apply & test"
            connected={rundownAdapter === "propresenter"}
            onConnect={() => saveSetting("rundown-adapter", "propresenter")}
            onDisconnect={() => saveSetting("rundown-adapter", "native")}
            onTest={async () => {
              const host = getSetting("propresenter-host").trim();
              if (!host) throw new Error("Set ProPresenter host first");
              const saved = await Promise.all([
                saveSetting("propresenter-host", host),
                saveSetting("propresenter-port", getSetting("propresenter-port") || "50001"),
                saveSetting("propresenter-api-port", getSetting("propresenter-api-port") || "1025"),
              ]);
              if (saved.some(confirmed => !confirmed)) throw new Error("Settings were not confirmed. Resolve the save notice before testing ProPresenter.");
              const result = await testProPresenterConnection({ data: { orgId } });
              if (!result.ok) throw new Error(result.error || "Connection failed");
            }}
          >
            <div className="space-y-3">
              <FieldGroup label="ProPresenter Host">
                <SettingInput
                  settingKey="propresenter-host"
                  placeholder="192.168.1.100"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
              <FieldGroup label="Port">
                <SettingInput
                  settingKey="propresenter-port"
                  placeholder="50001"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
              </FieldGroup>
              <FieldGroup label="API Port (Remote Control)">
                <SettingInput
                  settingKey="propresenter-api-port"
                  placeholder="1025"
                  getSetting={getSetting}
                  saveSetting={saveSetting}
                  editSetting={editSetting}
                />
                <p className="text-[9px] text-board-muted/40 mt-1">
                  Found in PP Preferences → Network → "Network Port". Different from Stage Display port.
                </p>
              </FieldGroup>
              <FieldGroup label="Stage Display Password">
                <CredentialSettingInput
                  label="ProPresenter password"
                  configured={Boolean(getSetting("propresenter-password"))}
                  save={change => saveCredential("propresenter-password", change)}
                  placeholder="(leave blank if none)"
                />
                <p className="text-xs text-board-muted mt-2">Save your changes, then choose Apply &amp; test to update the venue connection. Changing the password or ports reconnects ProPresenter.</p>
              </FieldGroup>
              <SettingToggle
                settingKey="propresenter-pull-order"
                label="Pull service order from ProPresenter"
                getSetting={getSetting}
                saveSetting={saveSetting}
              />
              <SettingToggle
                settingKey="propresenter-send-cues"
                label="Allow SP to send cues to ProPresenter"
                getSetting={getSetting}
                saveSetting={saveSetting}
                warning="This gives ShowPilot control over your ProPresenter. Only enable if your TD is aware."
              />
              <div className="mt-3 pt-3 border-t border-board-border">
                <p className="text-[10px] font-medium text-board-muted/60 uppercase tracking-widest mb-2">Venue Bridge</p>
                <div className="px-3 py-2.5 rounded-lg bg-amber-500/5 border border-amber-500/10 mb-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-400 mb-1">Connect from the venue computer</p>
                  <p className="text-xs text-board-muted">
                    Run <strong className="text-board-text">ShowPilot Desktop or Bridge</strong> on the same network as ProPresenter and approve its Stage Display and API ports in Settings → API. The venue computer authenticates privately and shares the slide feed with your operators.
                  </p>
                </div>
                <p className="text-[10px] font-medium text-board-muted/60 uppercase tracking-widest mb-2">Stage Display</p>
                <p className="text-xs text-board-muted/50 mb-2">
                  Stream live lyrics and scripture from ProPresenter to stage kiosk displays.
                  Show or hide the shared output here or from Rundown.
                </p>
                <ProPresenterOutputControl orgId={orgId} userId={user.id} surface="settings" enabled />
                <div className="mt-3">
                  <FieldGroup label="Default lyrics output" description="Used when loading a song cue map into Timecode.">
                    <SettingSelect
                      settingKey="lyrics-output"
                      options={[
                        { value: "both", label: "Native display + ProPresenter" },
                        { value: "native", label: "Native display only" },
                        { value: "propresenter", label: "ProPresenter only" },
                      ]}
                      getSetting={getSetting}
                      saveSetting={saveSetting}
                    />
                  </FieldGroup>
                </div>
              </div>
            </div>
          </IntegrationCard>

          {rundownAdapter === "planning-center" ? (
            <div className="rounded-xl border border-board-border bg-board-card p-4">
              <p className="text-sm text-board-text">Planning Center is unavailable. Switch to ShowPilot to manage your rundown here.</p>
              <button
                onClick={() => saveSetting("rundown-adapter", "native")}
                className="mt-3 rounded-lg bg-fire-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-fire-600"
              >
                Use ShowPilot rundown
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ─── PRODUCTION DEFAULTS ────────────────────────────────────

function ProductionSection({ orgId, slug, getSetting, editSetting, saveSetting, confidenceLayoutValue, onConfidenceLayoutApplied, onConfidenceDirtyChange }: SectionProps & { confidenceLayoutValue: string | undefined; onConfidenceLayoutApplied: (value: string | undefined) => void; onConfidenceDirtyChange: (dirty: boolean) => void }) {
  return (
    <div>
      <SectionHeader
        title="Production Defaults"
        description="Default settings for rundowns, timers, and displays"
      />
      <div className="space-y-5">
        <FieldGroup
          label="Default crew call lead (minutes)"
          description="Used only when a show does not have its own crew call time."
        >
          <SettingInput
            settingKey="default-call-lead-minutes"
            placeholder="90"
            getSetting={getSetting}
            saveSetting={saveSetting}
            type="number"
                  editSetting={editSetting}
                />
        </FieldGroup>

        <FieldGroup label="Default Countdown Duration (minutes)">
          <SettingInput
            settingKey="default-countdown-minutes"
            placeholder="5"
            getSetting={getSetting}
            saveSetting={saveSetting}
            type="number"
                  editSetting={editSetting}
                />
        </FieldGroup>

        <FieldGroup label="Default Timer Mode">
          <SettingSelect
            settingKey="default-timer-mode"
            getSetting={getSetting}
            saveSetting={saveSetting}
            options={[
              { value: "countdown", label: "Countdown" },
              { value: "countup", label: "Count Up" },
              { value: "clock", label: "Time of Day" },
            ]}
          />
        </FieldGroup>

        <FieldGroup label="Clock Display Format">
          <SettingSelect
            settingKey="clock-format"
            getSetting={getSetting}
            saveSetting={saveSetting}
            options={[
              { value: "12hr", label: "12-hour (2:30 PM)" },
              { value: "24hr", label: "24-hour (14:30)" },
            ]}
          />
        </FieldGroup>

        <FieldGroup label="Timezone Display">
          <SettingSelect
            settingKey="timezone-display"
            getSetting={getSetting}
            saveSetting={saveSetting}
            options={[
              { value: "local", label: "Local timezone" },
              { value: "org", label: "Organization timezone" },
              { value: "utc", label: "UTC" },
            ]}
          />
        </FieldGroup>

        <FieldGroup label="Overtime Behavior">
          <SettingSelect
            settingKey="overtime-behavior"
            getSetting={getSetting}
            saveSetting={saveSetting}
            options={[
              { value: "flash", label: "Flash red on overtime" },
              { value: "countup", label: "Continue counting up (red)" },
              { value: "stop", label: "Stop at zero" },
            ]}
          />
        </FieldGroup>
      </div>
      <ConfidenceSection orgId={orgId} slug={slug} initialValue={confidenceLayoutValue} onApplied={onConfidenceLayoutApplied} onDirtyChange={onConfidenceDirtyChange} />
    </div>
  );
}

// ─── LOWER THIRDS ───────────────────────────────────────────

// Org-wide feature flag (organization.cloud_enabled). Owner/admin only.
// Optimistic switch; reverts on failure. When off, lowerthird:* routes show
// the explainer page instead of bouncing to /board (see SHOWPILOT-FIXES-SPEC
// Task A). Crew roles see a read-only state.
function CloudLowerThirdsToggle({
  orgId,
  role,
  initialEnabled,
}: {
  orgId: string;
  role: string;
  initialEnabled: boolean;
}) {
  const router = useRouter();
  const canManage = isAdminTier(role);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    if (!canManage || saving) return;
    const next = !enabled;
    setEnabled(next); // optimistic
    setSaving(true);
    setError(null);
    try {
      await setCloudEnabled({ data: { orgId, enabled: next } });
      // Refresh route context so guards everywhere see the new flag.
      router.invalidate();
    } catch {
      setEnabled(!next); // revert
      setError("Couldn't update — try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-board-border bg-board-card/50 p-4">
      <div className="flex items-start gap-3">
        <button
          type="button"
          disabled={!canManage || saving}
          onClick={toggle}
          aria-pressed={enabled}
          aria-label="Cloud lower thirds"
          className={`relative mt-0.5 shrink-0 w-9 h-5 rounded-full transition-colors ${
            enabled ? "bg-fire-500" : "bg-board-border"
          } ${canManage ? "cursor-pointer" : "opacity-50 cursor-not-allowed"}`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
              enabled ? "translate-x-4" : ""
            }`}
          />
        </button>
        <div className="min-w-0">
          <p className="text-sm font-medium text-board-text">Cloud lower thirds</p>
          <p className="mt-0.5 text-xs text-board-muted">
            Enables browser-triggered lower thirds and the Template Studio.
          </p>
          {!canManage && (
            <p className="mt-1 text-[10px] text-board-muted/60">
              Only an owner or admin can change this.
            </p>
          )}
          {error && <p className="mt-1 text-[10px] text-red-400">{plainFailure(error)}</p>}
        </div>
      </div>
    </div>
  );
}

function LowerThirdsSection({ orgId, slug, role, org, getSetting, editSetting, saveSetting }: SectionProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const overlayLink = useDisplayLink(slug, "overlay");

  return (
    <div>
      <SectionHeader
        title="Lower Thirds"
        description="Default styles, animation, and overlay configuration"
      />
      <div className="space-y-5">
        <CloudLowerThirdsToggle
          orgId={orgId}
          role={role}
          initialEnabled={org.cloud_enabled}
        />

        <FieldGroup label="Default Style">
          <SettingSelect
            settingKey="l3-default-style"
            getSetting={getSetting}
            saveSetting={saveSetting}
            options={[
              { value: "default", label: "Default - Dark bar, lower-left" },
              { value: "minimal", label: "Minimal - Name only, thin accent" },
              {
                value: "scripture",
                label: "Scripture - Centered, larger text",
              },
            ]}
          />
        </FieldGroup>

        <FieldGroup label="Animation Speed">
          <SettingSelect
            settingKey="l3-animation-speed"
            getSetting={getSetting}
            saveSetting={saveSetting}
            options={[
              { value: "fast", label: "Fast (150ms)" },
              { value: "normal", label: "Normal (250ms)" },
              { value: "slow", label: "Slow (400ms)" },
            ]}
          />
        </FieldGroup>

        <SettingToggle
          settingKey="l3-auto-clear"
          label="Auto-clear lower thirds"
          getSetting={getSetting}
          saveSetting={saveSetting}
        />

        {getSetting("l3-auto-clear") === "true" && (
          <FieldGroup label="Auto-clear Duration (seconds)">
            <SettingInput
              settingKey="l3-auto-clear-duration"
              placeholder="10"
              getSetting={getSetting}
              saveSetting={saveSetting}
              type="number"
                  editSetting={editSetting}
                />
          </FieldGroup>
        )}

        {/* Overlay URL */}
        <div className="rounded-xl border border-board-border bg-board-card/50 p-4">
          <p className="text-[10px] font-medium uppercase tracking-widest text-board-muted/50 mb-3">
            Overlay URL for OBS / vMix
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-4">
            <code className="flex-1 text-xs text-board-muted bg-board-bg px-3 py-2 rounded-lg break-all sm:truncate overflow-x-auto">
              {overlayLink.url || (overlayLink.pending ? <QuietActivity label="Creating display link…" /> : "Display link unavailable")}
            </code>
            <button
              type="button"
              disabled={!overlayLink.url}
              onClick={() => {
                void overlayLink.copy().then((copied) => {
                  if (copied) { setCopiedUrl(true); setTimeout(() => setCopiedUrl(false), 2000); }
                });
              }}
              aria-label={copiedUrl ? "Overlay URL copied" : "Copy overlay URL"}
              title={copiedUrl ? "Overlay URL copied" : "Copy overlay URL"}
              className="min-h-11 min-w-11 p-2 rounded-lg text-board-muted hover:text-board-text hover:bg-board-border/50 transition-colors"
            >
              {copiedUrl ? (
                <Check className="w-4 h-4 text-green-400" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* QR Code */}
          <div className="flex flex-col sm:flex-row items-start gap-4">
            <div className="p-2 bg-white rounded-lg">
              {overlayLink.url && <QRCodeSVG value={overlayLink.url} size={96} />}
            </div>
            <div className="text-xs text-board-muted space-y-2">
              <p>Paste this link into OBS/vMix for clean output, or scan the QR code to open that display on another device. The monitor view adds connection status and Retry. This link expires in 8 hours.</p>
              {overlayLink.error && <p role="alert" className="text-red-300">{plainFailure((overlayLink.error) ?? "")}</p>}
              <button type="button" disabled={overlayLink.pending} onClick={overlayLink.refresh} className="min-h-11 underline">Create a fresh link</button>
              {overlayLink.errorAt !== null && null}
              {overlayLink.monitorUrl && <a href={overlayLink.monitorUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center px-3 text-sm text-fire-500 underline outline-none focus-visible:ring-2 focus-visible:ring-fire-500">Open overlay monitor</a>}
              <p className="font-medium text-board-text">Setup Instructions</p>
              <details className="group">
                <summary className="cursor-pointer hover:text-board-text flex items-center gap-1">
                  <ChevronRight className="w-3 h-3 group-open:rotate-90 transition-transform" />
                  OBS Browser Source
                </summary>
                <ol className="mt-1 ml-4 space-y-0.5 text-[10px] list-decimal">
                  <li>In OBS, add a new Browser Source</li>
                  <li>Paste the overlay URL above</li>
                  <li>Set width to 1920, height to 1080</li>
                  <li>Check "Shutdown source when not visible"</li>
                </ol>
              </details>
              <details className="group">
                <summary className="cursor-pointer hover:text-board-text flex items-center gap-1">
                  <ChevronRight className="w-3 h-3 group-open:rotate-90 transition-transform" />
                  vMix Browser Input
                </summary>
                <ol className="mt-1 ml-4 space-y-0.5 text-[10px] list-decimal">
                  <li>In vMix, add a Web Browser input</li>
                  <li>Paste the overlay URL above</li>
                  <li>Set resolution to 1920x1080</li>
                </ol>
              </details>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── NOTIFICATIONS ──────────────────────────────────────────

function NotificationsSection({ orgId, slug, getSetting, saveSetting }: SectionProps) {
  const { user } = Route.useRouteContext();
  return (
    <div>
      <SectionHeader autosave title="Notifications" description="Choose which device alerts can interrupt you. Everything still lands in your inbox." />
      <div className="flex flex-col gap-5">
        <Panel title="Your notification categories">
          <NotificationPreferences orgId={orgId} userId={user.id} />
        </Panel>

        <SettingsGroup title="Delivery">
          <SettingRow title="Personal inbox" description="All categories always appear in the ShowPilot inbox." control={<ChipA>Always on</ChipA>} />
          <SettingRow title="Device notifications" description="Each category can send a push or Desktop alert when device permission is enabled." control={<ChipA>Member choice</ChipA>} />
          <SettingRow title="Assignment email" description="Send or resend a crew member's assignment email from Schedule when the roster is ready."
            control={<a href={`/${slug}/schedule`} className={linkA}>From Schedule <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" /></a>} />
        </SettingsGroup>

        <SettingsGroup title="Organization policy" description="Applies to everyone in this workspace. Personal choices still apply to every enabled category."
          badge={<span className="inline-flex items-center gap-1.5 text-xs text-[var(--sa-ink-2)]"><Users aria-hidden="true" className="h-3.5 w-3.5" />Admins only</span>}>
          <SettingToggle settingKey="notify-app-chat" label="Allow chat notifications" description="Permit personal alerts for direct messages, mentions, invitations, and reactions." defaultEnabled getSetting={getSetting} saveSetting={saveSetting} />
        </SettingsGroup>
      </div>
    </div>
  );
}

// ─── API & WEBHOOKS ─────────────────────────────────────────

function ApiSection({ orgId, getSetting, saveCredential }: SectionProps) {
  const readEvents = useCallback((signal: AbortSignal) => getRecentWebhookEvents({ data: { orgId }, signal }), [orgId]);
  const eventsRead = useOperatorRead<WebhookEventLogItem[] | null>({
    key: orgId, initialValue: null, read: readEvents,
    errorMessage: "Could not read recent webhook events. Any displayed events are the last confirmed result.",
  });
  const webhookEvents = eventsRead.value ?? [];
  const isLoadingEvents = eventsRead.value === null && !eventsRead.error;

  return (
    <div>
      <SectionHeader
        title="API & Webhooks"
        description="Manage API keys and webhook endpoints for external integrations"
      />
      <div className="space-y-5">
        <MovedNote section="bridge" label="Open Venue Bridge">
          <span className="font-semibold text-board-text">Bridge installations and approved destinations moved to Venue Bridge.</span> Active/standby is a venue concern, so it has its own page.
        </MovedNote>

        {/* Webhook URL */}
        <FieldGroup
          label="Webhook URL"
          description="Incoming webhook endpoint for external triggers"
        >
          <CredentialSettingInput
                  label="Webhook URL"
                  configured={Boolean(getSetting("webhook-url"))}
                  save={change => saveCredential("webhook-url", change)}
                  placeholder="https://your-server.com/webhook"
                />
        </FieldGroup>

        {/* Recent webhook delivery history */}
        <div className="rounded-xl border border-board-border bg-board-card/50 p-4">
          <p className="text-[10px] font-medium uppercase tracking-widest text-board-muted/50 mb-3">
            Recent Webhook Events
          </p>
          <ReadFailureNotice error={eventsRead.error} refreshing={eventsRead.refreshing} retry={eventsRead.retry} label="Retry webhook events" />
          {isLoadingEvents ? (
            <div className="flex items-center justify-center gap-2 text-xs text-board-muted py-6">
              <RefreshCw className="w-3 h-3 animate-spin" />
              <QuietActivity label="Loading events..." />
            </div>
          ) : eventsRead.value === null ? null : webhookEvents.length === 0 ? (
            <div className="text-center py-6">
              <Webhook className="w-8 h-8 text-board-muted/30 mx-auto mb-2" />
              <p className="text-xs text-board-muted">No recent events</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {webhookEvents.map((event) => {
                const statusClass =
                  event.status === "success"
                    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/25"
                    : event.status === "error"
                      ? "bg-red-500/15 text-red-400 border-red-500/25"
                      : event.status === "warning"
                        ? "bg-amber-500/15 text-amber-400 border-amber-500/25"
                        : "bg-blue-500/15 text-blue-400 border-blue-500/25";

                return (
                  <div
                    key={event.id}
                    className="rounded-lg border border-board-border bg-board-bg p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <p className="font-medium text-board-text break-words">
                        {event.source} • {event.type}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-medium uppercase tracking-wider ${statusClass}`}
                      >
                        {event.status}
                      </span>
                    </div>

                    <p className="text-[10px] text-board-muted">
                      {event.direction} · {new Date(event.timestamp).toLocaleString()}
                    </p>

                    <p className="text-board-text mt-1 break-words">{event.details}</p>

                    {event.payloadSummary && (
                      <p className="text-[10px] text-board-muted mt-1 font-mono break-all">
                        {event.payloadSummary}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── DANGER ZONE ────────────────────────────────────────────

function DangerSection({
  org,
  role,
}: SectionProps & { router: ReturnType<typeof useRouter> }) {
  const { user } = Route.useRouteContext();
  const canClear = hasPermission(role, "settings:danger_zone");
  return (
    <div>
      <SectionHeader title="Danger Zone" description="Actions here can't be undone. Each one asks you to confirm first." />
      <div className="flex flex-col gap-5">
        {canClear ? (
          <Panel title="Clear content" description="Admins and directors. Each asks before it runs.">
            <div className="flex flex-col gap-3">
              <ResetSavedGraphics orgId={org.id} orgName={org.name} userId={user.id} />
              <ClearChatHistory orgId={org.id} orgName={org.name} userId={user.id} />
            </div>
          </Panel>
        ) : null}
        <MovedNote section="organization" label="Data export" icon={Info}>
          Looking for <span className="font-semibold text-board-text">Export show data</span>? Exporting is safe, so it moved to Organization.
        </MovedNote>
        <DeleteOrganization orgId={org.id} orgName={org.name} userId={user.id}
          onDeleted={() => { window.location.href = "/org-deleted"; }} />
      </div>
    </div>
  );
}

/** A one-line pointer to where something now lives. */
function MovedNote({ section, label, icon: Icon = Network, children }: { section: SectionId; label: string; icon?: React.ElementType; children: React.ReactNode }) {
  const navigate = Route.useNavigate();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3 [&:not(:last-child)]:mb-5">
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sa-ink-3)]" strokeWidth={1.75} />
      <p className="min-w-0 flex-1 basis-[16rem] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">{children}</p>
      <button type="button" onClick={() => void navigate({ search: { section } })} className={linkA}>{label} <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" /></button>
    </div>
  );
}

// ─── VENUE BRIDGE ───────────────────────────────────────────

function BridgeSection({ orgId, slug, role }: SectionProps) {
  return (
    <div>
      <SectionHeader title="Venue Bridge" description="The computer at your venue that talks to your equipment. Only the active Bridge controls venue devices." />
      <div className="flex flex-col gap-5">
        <DesktopShowSetup orgId={orgId} slug={slug} />
        {hasPermission(role, "settings:api_keys") ? <BridgeInstallationSettings orgId={orgId} /> : null}
        {hasAnyPermission(role, ["settings:api_keys", "settings:integrations"]) ? <BridgeTargetSettings orgId={orgId} /> : null}
      </div>
    </div>
  );
}
