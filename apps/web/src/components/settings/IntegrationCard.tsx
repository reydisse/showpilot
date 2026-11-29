import { plainFailure } from "@showpilot/shared/ui-feedback";
import { useState } from "react";
import {
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  Plug,
  Unplug,
  FlaskConical,
} from "lucide-react";
import { ChevronDown } from "lucide-react";

type ConnectionStatus = "connected" | "disconnected" | "error";

interface IntegrationCardProps {
  name: string;
  icon: React.ReactNode;
  description: string;
  connected: boolean;
  status?: ConnectionStatus;
  onConnect: () => void | boolean | Promise<void | boolean>;
  onDisconnect: () => void | boolean | Promise<void | boolean>;
  onTest?: () => Promise<{ ok: boolean; error?: string } | void>;
  testLabel?: string;
  disabled?: boolean;
  children?: React.ReactNode;
}

const STATUS_CONFIG: Record<
  ConnectionStatus,
  { label: string; icon: React.ElementType; color: string }
> = {
  connected: {
    label: "Connected",
    icon: CheckCircle,
    color: "text-green-400 bg-green-500/10 border-green-500/20",
  },
  disconnected: {
    label: "Disconnected",
    icon: XCircle,
    color: "text-board-muted bg-board-bg border-board-border",
  },
  error: {
    label: "Error",
    icon: AlertCircle,
    color: "text-red-400 bg-red-500/10 border-red-500/20",
  },
};

export function IntegrationCard({
  name,
  icon,
  description,
  connected,
  status = connected ? "connected" : "disconnected",
  onConnect,
  onDisconnect,
  onTest,
  testLabel = "Test",
  disabled = false,
  children,
}: IntegrationCardProps) {
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [testResult, setTestResult] = useState<"success" | "error" | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const statusConfig = STATUS_CONFIG[status];
  const StatusIcon = statusConfig.icon;

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await onConnect();
    } catch (error) {
      setTestError(error instanceof Error ? error.message : "Could not connect.");
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setConnecting(true);
    try {
      await onDisconnect();
    } catch (error) {
      setTestError(error instanceof Error ? error.message : "Could not disconnect.");
    } finally {
      setConnecting(false);
    }
  };

  const handleTest = async () => {
    if (!onTest) return;
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const result = await onTest();
      if (result && typeof result === "object" && "ok" in result) {
        setTestResult(result.ok ? "success" : "error");
        if (!result.ok && result.error) setTestError(result.error);
      } else {
        setTestResult("success");
      }
    } catch (err) {
      setTestResult("error");
      setTestError(err instanceof Error ? err.message : "Connection failed");
    } finally {
      setTesting(false);
      setTimeout(() => { setTestResult(null); setTestError(null); }, 5000);
    }
  };

  const [expanded, setExpanded] = useState(connected);
  const open = expanded || (connected && Boolean(children));
  const failed = status === "error" || testResult === "error";
  const chip = failed
    ? <span className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--sa-danger)]/40 px-2 text-xs font-medium text-[var(--sa-danger)]"><XCircle aria-hidden="true" className="h-3 w-3" />Error</span>
    : connected
      ? <span className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--sa-ok)]/40 px-2 text-xs font-medium text-[var(--sa-ok)]"><CheckCircle aria-hidden="true" className="h-3 w-3" />{statusConfig.label}</span>
      : <span className="inline-flex h-6 items-center rounded-full border border-[var(--sa-border-strong)] px-2 text-xs font-medium text-[var(--sa-ink-2)]">Not connected</span>;
  void StatusIcon;
  return (
    <div className={`border-b border-[var(--sa-border)] last:border-b-0 ${connected ? "bg-[var(--sa-surface-2)]/50" : ""}`}>
      <div className="flex items-center gap-3 px-4 py-3.5">
        <button
          type="button"
          role="radio"
          aria-checked={connected}
          aria-label={connected ? `${name} selected` : `Connect ${name}`}
          disabled={connected || disabled || connecting}
          onClick={() => void handleConnect()}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:cursor-default max-lg:h-11 max-lg:w-11"
        >
          <span aria-hidden="true" className={`flex h-4 w-4 items-center justify-center rounded-full ${connected ? "bg-board-text" : "shadow-[inset_0_0_0_1.5px_var(--sa-border-strong)]"}`}>
            {connecting ? <Loader2 className="h-3 w-3 animate-spin text-board-bg" /> : connected ? <span className="h-1.5 w-1.5 rounded-full bg-board-bg" /> : null}
          </span>
        </button>
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-semibold text-board-text">{name}</h3>
          <p className="text-xs leading-[1.5] text-[var(--sa-ink-2)]">{description}</p>
          {testError ? <p className="mt-0.5 break-words text-xs text-[var(--sa-danger)]">Last test: {plainFailure(testError)}</p> : null}
        </div>
        {chip}
        {failed && onTest ? (
          <button type="button" onClick={() => void handleTest()} disabled={testing} className="inline-flex h-8 items-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text disabled:opacity-40 max-lg:h-11">{testing ? "Testing…" : "Retry test"}</button>
        ) : null}
        {children ? (
          <button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} ${name} settings`} onClick={() => setExpanded(!open)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text max-lg:h-11 max-lg:w-11">
            <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        ) : null}
      </div>
      {open && children ? (
        <div className="border-t border-[var(--sa-border)] px-4 pb-4 pt-4 sm:pl-[104px]">
          {children}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {connected ? (
              <>
                {onTest ? (
                  <button type="button" onClick={() => void handleTest()} title={testLabel} disabled={testing}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-fire-500 px-3 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11">
                    {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : testResult === "success" ? <CheckCircle className="h-3.5 w-3.5" /> : testResult === "error" ? <XCircle className="h-3.5 w-3.5" /> : <FlaskConical className="h-3.5 w-3.5" />}
                    {testResult === "success" ? "Connected" : testResult === "error" ? "Failed" : testLabel}
                  </button>
                ) : null}
                <button type="button" onClick={() => void handleDisconnect()} aria-label={`Disconnect ${name}`} disabled={connecting}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-danger)]/10 hover:text-[var(--sa-danger)] disabled:opacity-40 max-lg:h-11">
                  {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />}Disconnect
                </button>
              </>
            ) : (
              <button type="button" onClick={() => void handleConnect()} disabled={disabled || connecting}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-fire-500 px-3 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11">
                {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}Use {name}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
