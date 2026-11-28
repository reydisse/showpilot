import { safeSignupPlan } from "@/lib/auth-navigation";
import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { lazy, Suspense, useEffect, useState } from "react";
import { Check, ExternalLink, FlaskConical, LoaderCircle } from "lucide-react";
import {
  createCheckoutSession,
  createPortalSession,
  type OrgBillingInfo,
} from "@/lib/billing";
import { getStripePublishableKey, resolveCheckoutUiMode } from "@/lib/checkout";
import { subscriptionGrantsPaidAccess } from "@/lib/plan-limits";
const loadEmbeddedCheckoutModal = () => import("./EmbeddedCheckoutModal");
const EmbeddedCheckoutModal = lazy(loadEmbeddedCheckoutModal);

const PLAN_CARDS: Array<{
  plan: "starter" | "pro" | "founding";
  name: string;
  price: number;
  tagline: string;
  features: string[];
}> = [
  {
    plan: "starter",
    name: "Starter",
    price: 39,
    tagline: "For small teams running weekly shows",
    features: [
      "25 team members",
      "10 devices",
      "50 shows",
      "Integrations",
      "Kiosk displays",
    ],
  },
  {
    plan: "pro",
    name: "Pro",
    price: 79,
    tagline: "Full production power, no ceilings",
    features: [
      "100 team members",
      "Unlimited devices",
      "Unlimited shows",
      "Integrations",
      "Kiosk displays",
    ],
  },
  {
    plan: "founding",
    name: "Founding",
    price: 25,
    tagline: "Everything in Pro, locked in for early teams",
    features: ["All Pro features", "$25/mo locked in", "Founding member badge"],
  },
];

function billingBannerFromUrl(): "success" | "cancelled" | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("billing");
  return value === "success" || value === "cancelled" ? value : null;
}

export function BillingSection({
  orgId,
  billing,
}: {
  orgId: string;
  billing: OrgBillingInfo | null;
}) {
  const [selectedPlan] = useState(() => typeof window === "undefined" ? undefined : safeSignupPlan(new URLSearchParams(window.location.search).get("plan")));
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("plan")) {
      url.searchParams.delete("plan");
      window.history.replaceState(window.history.state, "", url.toString());
    }
    if (selectedPlan) document.getElementById(`signup-plan-${selectedPlan}`)?.scrollIntoView?.({ block: "nearest" });
  }, [selectedPlan]);
  const [banner] = useState<"success" | "cancelled" | null>(
    billingBannerFromUrl,
  );
  const [interval, setInterval] = useState<"monthly" | "annual">("monthly");
  const [checkingOut, setCheckingOut] = useState<string | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [embeddedCheckout, setEmbeddedCheckout] = useState<{
    clientSecret: string;
    planName: string;
  } | null>(null);

  // Drop the ?billing= param so refreshes don't re-show the banner.
  useEffect(() => {
    if (banner) {
      const url = new URL(window.location.href);
      url.searchParams.delete("billing");
      window.history.replaceState({}, "", url);
    }
  }, [banner]);

  if (!billing) {
    return (
      <div>
        <p className="text-sm text-board-muted">
          Billing is only visible to owners and admins.
        </p>
      </div>
    );
  }

  const now = new Date();
  const trialEndsAt = billing.trialEndsAt
    ? new Date(billing.trialEndsAt)
    : null;
  const trialActive = trialEndsAt !== null && trialEndsAt > now;
  const trialDaysLeft = trialActive
    ? Math.max(
        1,
        Math.ceil((trialEndsAt.getTime() - now.getTime()) / 86_400_000),
      )
    : 0;
  const launchDate = billing.publicLaunchDate
    ? new Date(billing.publicLaunchDate)
    : null;
  const betaActive = billing.betaTester && (!launchDate || now < launchDate);

  // The stored subscription and temporary feature access answer different questions.
  const savedPlan =
    billing.plan === "pro"
      ? billing.foundingMember
        ? "founding"
        : "pro"
      : billing.plan === "starter"
        ? "starter"
        : "free";
  const currentPlan = subscriptionGrantsPaidAccess(billing.subscriptionStatus)
    ? savedPlan
    : "free";
  const planName = (plan: string) =>
    plan.charAt(0).toUpperCase() + plan.slice(1);

  const handleCheckout = async (plan: "starter" | "pro" | "founding") => {
    setCheckingOut(plan);
    setBillingError(null);
    try {
      // Embedded keeps payment on showpilot.tech; without the publishable
      // key the flow degrades to the original hosted redirect.
      const uiMode = resolveCheckoutUiMode(getStripePublishableKey());
      if (uiMode === "embedded") void loadEmbeddedCheckoutModal();
      const result = await createCheckoutSession({
        data: { orgId: orgId, plan, uiMode, interval },
      });
      if (result.mode === "embedded") {
        setEmbeddedCheckout({
          clientSecret: result.clientSecret,
          planName:
            plan === "founding"
              ? "Founding"
              : plan === "pro"
                ? "Pro"
                : "Starter",
        });
        setCheckingOut(null);
      } else {
        window.location.href = result.url;
      }
    } catch (err) {
      setBillingError(
        err instanceof Error ? err.message : "Failed to start checkout",
      );
      setCheckingOut(null);
    }
  };

  const handlePortal = async () => {
    setOpeningPortal(true);
    setBillingError(null);
    try {
      const { url } = await createPortalSession({ data: { orgId: orgId } });
      window.location.href = url;
    } catch (err) {
      setBillingError(
        err instanceof Error ? err.message : "Failed to open billing portal",
      );
      setOpeningPortal(false);
    }
  };

  const visibleCards = PLAN_CARDS.filter(
    (card) =>
      card.plan !== "founding" ||
      billing.foundingEligible ||
      currentPlan === "founding",
  );

  return (
    <div>
      {banner === "success" && (
        <div className="mb-5 px-4 py-3 rounded-xl border border-green-500/20 bg-green-500/10 flex items-center gap-2">
          <Check className="w-4 h-4 text-green-400 shrink-0" />
          <p className="text-sm text-green-400">
            Payment successful — your plan will update within a few seconds.
          </p>
        </div>
      )}
      {banner === "cancelled" && (
        <div className="mb-5 px-4 py-3 rounded-xl border border-board-border bg-board-card flex items-center gap-2">
          <p className="text-sm text-board-muted">
            Checkout cancelled — no changes were made.
          </p>
        </div>
      )}
      {billingError && (
        <div className="mb-5 px-4 py-3 rounded-xl border border-red-500/20 bg-red-500/10">
          <p className="text-sm text-red-400">{plainFailure(billingError)}</p>
        </div>
      )}

      <section aria-label="Current plan and access" className="schedule-a mb-7 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-5 py-5">
        <h2 className="mb-3 text-[15px] font-semibold text-board-text">Current plan</h2>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-[16rem]">
            <p className="sr-only">Current plan: {planName(currentPlan)}</p>
            <p aria-hidden="true" className="flex items-center gap-2 text-[20px] font-semibold text-board-text">{planName(currentPlan)}
              {billing.subscriptionStatus ? <span className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium capitalize ${billing.subscriptionStatus === "active" || billing.subscriptionStatus === "trialing" ? "border-[var(--sa-ok)]/40 text-[var(--sa-ok)]" : "border-[var(--sa-warn)]/40 text-[var(--sa-warn)]"}`}>{billing.subscriptionStatus === "active" || billing.subscriptionStatus === "trialing" ? <Check className="h-3 w-3" /> : null}{billing.subscriptionStatus.replaceAll("_", " ")}</span> : null}
            </p>
            <p className="mt-1 text-[13px] text-[var(--sa-ink-2)]">Features available now: {planName(billing.effectivePlan)}{billing.hasStripeCustomer ? " · Next invoice and payment method live in Stripe." : ""}</p>
            {betaActive ? (
              <p className="mt-1.5 text-[13px] text-[var(--sa-ok)]">Pro beta access is free until public launch.</p>
            ) : trialActive ? (
              <p className="mt-1.5 text-[13px] text-[var(--sa-ink-2)]">
                Pro trial access: {trialDaysLeft} day{trialDaysLeft !== 1 ? "s" : ""} left. After the trial, your{" "}{planName(currentPlan)} plan applies.
              </p>
            ) : null}
            {billing.subscriptionStatus && savedPlan !== currentPlan ? (
              <p className="mt-1.5 text-[13px] text-[var(--sa-warn)]">
                Subscription status:{" "}{billing.subscriptionStatus.replaceAll("_", " ")}. The saved {planName(savedPlan)} subscription is not providing paid access.
              </p>
            ) : null}
          </div>
          {billing.hasStripeCustomer && (
            <button onClick={handlePortal} disabled={openingPortal}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-fire-500 px-3.5 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11"
              aria-label={openingPortal ? "Opening..." : "Manage billing"}>
              <ExternalLink className="h-3.5 w-3.5" />
              {openingPortal ? <QuietActivity label="Opening..." /> : "Manage billing"}
            </button>
          )}
        </div>
      </section>

      {betaActive ? (
        <div className="schedule-a rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-5 py-5">
          <div className="mb-1 flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-[var(--sa-ink-3)]" />
            <p className="text-[15px] font-semibold text-board-text">Beta access</p>
          </div>
          {launchDate ? (
            <>
              <p className="mb-4 text-[13px] text-[var(--sa-ink-2)]">
                Your team has full Pro access free until public launch on{" "}
                <span className="font-medium text-board-text">{launchDate.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</span>
                . Your current plan is shown above; subscribing is a separate purchase.
              </p>
              {billing.foundingEligible && currentPlan !== "founding" && (
                <button onClick={() => handleCheckout("founding")} disabled={checkingOut !== null}
                  className="inline-flex h-9 items-center rounded-lg bg-fire-500 px-3.5 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11">
                  {checkingOut === "founding" ? "Redirecting..." : interval === "annual" ? "Subscribe to Founding — $250/year" : "Subscribe to Founding — $25/mo"}
                </button>
              )}
            </>
          ) : (
            <p className="text-[13px] text-[var(--sa-ink-2)]">Your team has full Pro access free until public launch. We&apos;ll let you know before anything changes.</p>
          )}
        </div>
      ) : (
        <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-board-text">Plans</h2>
          <div role="group" aria-label="Billing interval" className="inline-flex rounded-lg border border-[var(--sa-border-strong)] p-0.5">
            {(["monthly", "annual"] as const).map((value) => (
              <button key={value} aria-pressed={interval === value} disabled={checkingOut !== null} onClick={() => setInterval(value)}
                className={`inline-flex h-8 items-center rounded-md px-3 text-[13px] disabled:opacity-40 max-lg:h-11 ${interval === value ? "bg-[var(--sa-surface-3)] font-medium text-board-text" : "text-[var(--sa-ink-2)] hover:text-board-text"}`}>
                {value === "monthly" ? "Monthly" : "Annual — 2 months free"}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {visibleCards.map((card) => {
            const isCurrent = currentPlan === card.plan;
            return (
              <div key={card.plan} role="group" aria-label={`${card.name} plan`} id={`signup-plan-${card.plan}`} data-preselected={selectedPlan === card.plan || undefined}
                className={`schedule-a flex flex-col rounded-xl border bg-[var(--sa-surface)] p-4 ${selectedPlan === card.plan ? "ring-2 ring-fire-500" : ""} ${isCurrent ? "border-board-text/50" : "border-[var(--sa-border)]"}`}>
                {selectedPlan === card.plan && <p className="text-[13px] font-semibold text-fire-400">Selected for you</p>}
                <div className="mb-1 flex items-center justify-between gap-2">
                  <p className="text-[15px] font-semibold text-board-text">{card.name}</p>
                  {isCurrent ? <span className="inline-flex h-6 items-center rounded-full border border-[var(--sa-border-strong)] px-2 text-xs text-[var(--sa-ink-2)]">Current</span>
                    : card.plan === "founding" ? <span className="inline-flex h-6 items-center rounded-full border border-[var(--sa-border-strong)] px-2 text-xs text-[var(--sa-ink-2)]">Available offer</span> : null}
                </div>
                <p className="text-[26px] font-semibold tabular-nums text-board-text">
                  ${interval === "annual" ? card.price * 10 : card.price}
                  <span className="text-[13px] font-normal text-[var(--sa-ink-2)]">{interval === "annual" ? "/year — 2 months free" : "/mo"}</span>
                </p>
                <p className="mb-3 mt-1 text-[13px] text-[var(--sa-ink-2)]">{card.tagline}</p>
                <ul className="mb-4 flex-1 space-y-1.5">
                  {card.features.map((feature) => (
                    <li key={interval === "annual" && feature === "$25/mo locked in" ? "$250/year locked in" : feature} className="flex items-center gap-2 text-[13px] text-board-text">
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--sa-ok)]" />
                      {interval === "annual" && feature === "$25/mo locked in" ? "$250/year locked in" : feature}
                    </li>
                  ))}
                </ul>
                {isCurrent ? (
                  <button type="button" disabled className="inline-flex h-9 items-center justify-center rounded-lg text-[13px] font-medium text-[var(--sa-ink-3)]">Current plan</button>
                ) : (
                  <button onClick={() => handleCheckout(card.plan)} disabled={checkingOut !== null}
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] disabled:opacity-40 max-lg:h-11">
                    {checkingOut === card.plan ? "Redirecting..." : `Subscribe to ${card.name}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        </>
      )}

      <p className="mt-4 text-xs leading-[1.5] text-[var(--sa-ink-3)]">
        Prices are in USD. Subscriptions are handled securely by Stripe.
        Downgrades keep your data — limits apply to new items only.
      </p>

      {embeddedCheckout && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
              <div
                role="status"
                className="flex items-center gap-3 rounded-xl border border-board-border bg-board-card px-5 py-4 text-sm text-board-text shadow-2xl"
              >
                <LoaderCircle className="size-4 animate-spin text-fire-500" />
                Preparing secure checkout...
              </div>
            </div>
          }
        >
          <EmbeddedCheckoutModal
            clientSecret={embeddedCheckout.clientSecret}
            planName={embeddedCheckout.planName}
            onClose={() => setEmbeddedCheckout(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
