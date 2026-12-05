import { beforeEach, describe, expect, it, vi } from "vitest";
import { displayCookieName, DISPLAY_PASS_LIFETIME_MS } from "../display-access.server";
import { signToken } from "../kiosk-token";

// A kiosk screen with nobody signed in must keep working past 8 hours while its
// token is active, must stay a stage screen, and must still stop when revoked.
const mocks = vi.hoisted(() => ({
  permission: vi.fn(), cookie: vi.fn(), request: vi.fn(), lookup: vi.fn(), row: vi.fn(),
  secret: "kiosk-renewal-fixture",
}));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  let validate = (data: unknown) => data;
  const builder = {
    inputValidator: (validator: typeof validate) => { validate = validator; return builder; },
    handler: (handler: (input: { data: unknown }) => unknown) => async (input: { data: unknown }) => handler({ data: validate(input.data) }),
  }; return builder;
} }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: mocks.request, setCookie: mocks.cookie }));
vi.mock("cloudflare:workers", () => ({ env: {
  get KIOSK_SECRET() { return mocks.secret; },
  DB: { prepare: () => ({ bind: () => ({ first: mocks.lookup }) }) },
} }));
vi.mock("../org-access", () => ({ assertOrgPermission: mocks.permission }));
vi.mock("../scoped-token-store.server", async (original) => ({
  ...(await original<typeof import("../scoped-token-store.server")>()),
  findScopedToken: mocks.row,
}));
import { ensureDisplaySession } from "../display-access";

const cookieName = displayCookieName("org-1", "timer");
const withCookie = (token: string) => new Request("https://app.example/_serverFn/fixture", { headers: { cookie: `${cookieName}=${token}` } });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lookup.mockResolvedValue({ id: "org-1" });
  mocks.permission.mockRejectedValue(new Error("Unauthorized")); // nobody signed in on the screen
  mocks.row.mockResolvedValue({ id: "kiosk-1", orgId: "org-1", view: "timer", expiresAt: null, revokedAt: null });
  mocks.request.mockReturnValue(new Request("https://app.example/_serverFn/fixture"));
});

describe("kiosk screens left running", () => {
  it("re-saves the same kiosk token on every check, so the cookie outlives the first 8 hours", async () => {
    const start = 1_800_000_000_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    try {
      const token = await signToken({ orgId: "org-1", orgSlug: "venue", view: "timer", iat: Math.floor(start / 1000) }, mocks.secret);
      expect(await ensureDisplaySession({ data: { orgSlug: "venue", surface: "timer", token } }))
        .toEqual({ authorized: true, expiresAt: start + DISPLAY_PASS_LIFETIME_MS, audience: "stage" });

      // Later checks carry only the cookie (the address no longer has the token).
      for (const elapsed of [30_000, DISPLAY_PASS_LIFETIME_MS - 30_000, 2 * DISPLAY_PASS_LIFETIME_MS, 72 * 3_600_000]) {
        const now = start + elapsed;
        clock.mockReturnValue(now);
        mocks.request.mockReturnValue(withCookie(token));
        mocks.cookie.mockClear();
        const result = await ensureDisplaySession({ data: { orgSlug: "venue", surface: "timer" } });
        expect(result).toEqual({ authorized: true, expiresAt: now + DISPLAY_PASS_LIFETIME_MS, audience: "stage" });
        expect(mocks.cookie).toHaveBeenCalledOnce();
        const [name, value, options] = mocks.cookie.mock.calls[0] as [string, string, { maxAge: number; httpOnly: boolean }];
        expect(name).toBe(cookieName);
        // Same kiosk token, never a member pass, so the screen cannot become operator mode.
        expect(value).toBe(token);
        expect(options.httpOnly).toBe(true);
        expect(options.maxAge).toBe(DISPLAY_PASS_LIFETIME_MS / 1000);
      }
    } finally {
      clock.mockRestore();
    }
  });

  it("caps the cookie at the token's own expiry and stops once it is revoked", async () => {
    const now = Date.now();
    const token = await signToken({ orgId: "org-1", orgSlug: "venue", view: "timer", iat: Math.floor(now / 1000) }, mocks.secret);
    mocks.request.mockReturnValue(withCookie(token));
    mocks.row.mockResolvedValue({ id: "kiosk-1", orgId: "org-1", view: "timer", expiresAt: now + 60 * 60_000, revokedAt: null });
    const capped = await ensureDisplaySession({ data: { orgSlug: "venue", surface: "timer" } });
    expect(capped).toMatchObject({ authorized: true, audience: "stage", expiresAt: now + 60 * 60_000 });
    const maxAge = (mocks.cookie.mock.calls[0]?.[2] as { maxAge: number }).maxAge;
    expect(maxAge).toBeLessThanOrEqual(3_600);

    mocks.cookie.mockClear();
    mocks.row.mockResolvedValue({ id: "kiosk-1", orgId: "org-1", view: "timer", expiresAt: null, revokedAt: new Date(now).toISOString() });
    expect(await ensureDisplaySession({ data: { orgSlug: "venue", surface: "timer" } })).toEqual({ authorized: false, reason: "access-denied" });
    expect(mocks.cookie).not.toHaveBeenCalled();
  });

  it("does not extend a copied member link that arrives by cookie", async () => {
    const { issueDisplayPass } = await import("../display-access.server");
    const pass = await issueDisplayPass("org-1", "timer", mocks.secret, Date.now() - 60 * 60_000);
    mocks.request.mockReturnValue(withCookie(pass.token));
    expect(await ensureDisplaySession({ data: { orgSlug: "venue", surface: "timer" } }))
      .toEqual({ authorized: true, expiresAt: pass.authority.expiresAt, audience: "operator" });
    expect(mocks.cookie).not.toHaveBeenCalled();
  });
});
