import { Lock } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ensureDisplaySession } from "@/lib/display-access";
import type { DisplaySurface } from "@/lib/display-access.server";

/** Operators see lateness; stage screens (kiosk tokens) never do. */
export type DisplayAudience = "operator" | "stage";
const DisplayAudienceContext = createContext<DisplayAudience>("stage");
export function useDisplayAudience(): DisplayAudience {
  return useContext(DisplayAudienceContext);
}

type DisplayState =
  | { status: "checking" | "denied" | "not-found" }
  | { status: "authorized"; audience: DisplayAudience }
  | { status: "error"; occurredAt: number };
interface AccessRequest {
  controller: AbortController;
  deadline?: ReturnType<typeof setTimeout>;
}

export function DisplayAccessGate(props: {
  orgSlug: string;
  surface: DisplaySurface;
  children: ReactNode;
}) {
  if (!props.orgSlug.length || props.orgSlug.length > 128)
    return <MissingDisplay />;
  return (
    <DisplaySession key={`${props.orgSlug}:${props.surface}`} {...props} />
  );
}

function DisplaySession({
  orgSlug,
  surface,
  children,
}: {
  orgSlug: string;
  surface: DisplaySurface;
  children: ReactNode;
}) {
  const [state, setState] = useState<DisplayState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let pending: AccessRequest | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let expiresAt = 0;
    const url = new URL(window.location.href);
    let token =
      url.searchParams.get("displayPass") ??
      url.searchParams.get("kioskToken") ??
      undefined;
    setState({ status: "checking" });
    const clearExpiry = () => {
      clearTimeout(expiryTimer);
      expiryTimer = undefined;
    };
    const check = async () => {
      if (!active || pending) return;
      const request: AccessRequest = { controller: new AbortController() };
      pending = request;
      try {
        const result = await Promise.race([
          ensureDisplaySession({
            data: { orgSlug, surface, token },
            signal: request.controller.signal,
          }),
          new Promise<never>((_resolve, reject) => {
            request.deadline = setTimeout(() => {
              request.controller.abort();
              reject(new Error("Display access confirmation timed out"));
            }, 8_000);
          }),
        ]);
        if (!active || pending !== request) return;
        if (!result.authorized && result.reason === "not-found") {
          expiresAt = 0;
          clearExpiry();
          clearInterval(interval);
          setState({ status: "not-found" });
          return;
        }
        if (
          !result.authorized ||
          !Number.isFinite(result.expiresAt) ||
          result.expiresAt <= Date.now()
        ) {
          expiresAt = 0;
          clearExpiry();
          setState({ status: "denied" });
          return;
        }
        expiresAt = result.expiresAt;
        clearExpiry();
        // A stalled renewal must not extend access to the next poll or response.
        expiryTimer = setTimeout(() => {
          if (!active) return;
          setState({ status: "error", occurredAt: Date.now() });
          void check();
        }, expiresAt - Date.now());
        setState({ status: "authorized", audience: result.audience });
        if (token) {
          token = undefined;
          url.searchParams.delete("displayPass");
          url.searchParams.delete("kioskToken");
          window.history.replaceState(window.history.state, "", url);
        }
      } catch {
        // Keep a confirmed display mounted through temporary renewal failures,
        // but never beyond the last confirmed pass's actual expiry.
        if (active && pending === request && Date.now() >= expiresAt)
          setState({ status: "error", occurredAt: Date.now() });
      } finally {
        clearTimeout(request.deadline);
        if (pending === request) pending = undefined;
      }
    };
    const interval = setInterval(() => {
      void check();
    }, 30_000);
    void check();
    return () => {
      active = false;
      clearInterval(interval);
      clearExpiry();
      const request = pending;
      pending = undefined;
      clearTimeout(request?.deadline);
      request?.controller.abort();
    };
  }, [orgSlug, surface, attempt]);
  if (state.status === "authorized")
    return <DisplayAudienceContext.Provider value={state.audience ?? "stage"}>{children}</DisplayAudienceContext.Provider>;
  if (state.status === "not-found")
    return <MissingDisplay retry={() => setAttempt((value) => value + 1)} />;
  if (state.status === "checking")
    return <DisplayNotice><CalmDots /><p role="status" className="text-[clamp(15px,1.4vmin,22px)] text-[#a8a8b3]">Checking display access…</p></DisplayNotice>;
  return (
    <DisplayNotice>
      <LockMark />
      <div role="alert" className="space-y-1.5">
        <h1 className="text-[clamp(20px,2.2vmin,34px)] font-semibold text-[#f4f4f5]">
          {state.status === "denied" ? "This display needs a valid link." : "This display could not be opened."}
        </h1>
        {state.status !== "error" ? (
          <p className="text-[clamp(14px,1.4vmin,22px)] text-[#a8a8b3]">Sign in or ask an operator for a new display link.</p>
        ) : (
          <p className="text-[clamp(14px,1.4vmin,22px)] text-[#a8a8b3]">
            Last checked{" "}
            <time className="font-semibold tabular-nums text-[#f4f4f5]" dateTime={new Date(state.occurredAt).toISOString()}>
              {new Date(state.occurredAt).toLocaleTimeString()}
            </time>
          </p>
        )}
      </div>
      <TryAgain onClick={() => setAttempt((value) => value + 1)} />
    </DisplayNotice>
  );
}

function DisplayNotice({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#0b0b0c] p-6 text-center text-[#f4f4f5] antialiased">
      <div className="flex max-w-lg flex-col items-center gap-5">{children}</div>
    </main>
  );
}

/** Three still dots: calm, no spinner. */
export function CalmDots() {
  return (
    <span aria-hidden="true" className="flex gap-1.5">
      {[0, 1, 2].map((dot) => <span key={dot} className="h-1.5 w-1.5 rounded-full bg-[#8e8e98]" />)}
    </span>
  );
}

function LockMark() {
  return (
    <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1a1a1d] text-[#a8a8b3]">
      <Lock className="h-4 w-4" strokeWidth={1.75} />
    </span>
  );
}

function TryAgain({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="min-h-11 rounded-lg bg-[#ffc21a] px-5 text-sm font-semibold text-[#1a1300] outline-none hover:bg-[#ffcd45] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b0c]"
      onClick={onClick}
    >
      Try again
    </button>
  );
}

function MissingDisplay({ retry }: { retry?: () => void }) {
  return (
    <DisplayNotice>
      <LockMark />
      <div role="alert" className="space-y-1.5">
        <h1 className="text-[clamp(20px,2.2vmin,34px)] font-semibold">Organization not found</h1>
        <p className="text-[clamp(14px,1.4vmin,22px)] text-[#a8a8b3]">
          Check the display address or ask your team for a new link.
        </p>
      </div>
      {retry && <TryAgain onClick={retry} />}
      <a
        className="flex min-h-11 items-center justify-center rounded px-3 text-sm text-[#a8a8b3] underline outline-none hover:text-[#f4f4f5] focus-visible:ring-2 focus-visible:ring-white"
        href="/"
      >
        Go to ShowPilot
      </a>
    </DisplayNotice>
  );
}
