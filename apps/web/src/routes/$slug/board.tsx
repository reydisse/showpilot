import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/components/workspace/WorkspaceProvider";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BoardSkeleton } from "@/components/ui/Skeleton";
import { useMemo, useState, useEffect, useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import {
  Flame,
  ListMusic,
  Maximize,
  Minimize,
  UserPlus,
  Radio,
  LayoutDashboard,
  ArrowRight,
} from "lucide-react";
import { getCrewMembers } from "@/lib/data";
import { getClockFormat, getOrgSettings } from "@/lib/settings";
import { formatTime, type ClockFormat } from "@/lib/utils";
import { useDisplayFullscreen } from "@/hooks/useDisplayFullscreen";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";

const MEMBERS_PER_PAGE = 8;
type Member = Awaited<ReturnType<typeof getCrewMembers>>[number];

export const Route = createFileRoute("/$slug/board")({
  pendingComponent: () => <BoardSkeleton />,
  loader: async ({ context, abortController }) => {
    const signal = abortController.signal;
    const { withPermission } = await import("@/lib/route-permissions");
    await withPermission(
      context.role,
      "showboard:view",
      context.slug,
      context.orgId,
    );
    signal.throwIfAborted();
    const [members, clockFormat, settings] = await Promise.all([
      getCrewMembers({ data: { orgId: context.orgId }, signal }),
      getClockFormat({ data: { orgId: context.orgId }, signal }),
      getOrgSettings({ data: { orgId: context.orgId }, signal }),
    ]);
    return {
      members,
      slug: context.slug,
      orgId: context.orgId,
      clockFormat,
      timeZone: settings["org-timezone"] || "UTC",
      initialNow: Date.now(),
    };
  },
  component: ShowBoardPage,
});

// ─── Clock Hook ──────────────────────────────────────────────

function useClock(initialNow: number) {
  const [time, setTime] = useState(() => new Date(initialNow));
  useEffect(() => {
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);
  return time;
}

// ─── Board Header ────────────────────────────────────────────

function BoardHeader({
  clockFormat,
  initialNow,
  timeZone,
}: {
  clockFormat: ClockFormat;
  initialNow: number;
  timeZone: string;
}) {
  const time = useClock(initialNow);

  const formattedTime = formatTime(time, clockFormat, timeZone);

  const formattedDate = time.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  });

  return (
    <header className="flex items-center justify-between gap-3 px-4 sm:px-5 xl:px-6 py-4 xl:py-5 shrink-0">
      <div className="flex shrink-0 items-center gap-4">
        <div className="hidden sm:flex w-11 h-11 rounded-xl bg-gradient-to-br from-fire-500/20 to-fire-800/10 border border-fire-500/20 items-center justify-center">
          <Flame className="w-6 h-6 text-fire-500" />
        </div>
        <div>
          <h1 className="text-xl sm:text-3xl font-bold font-[family-name:var(--font-display)] tracking-tight whitespace-nowrap">
            <span className="text-fire-500">ShowPilot</span>
          </h1>
          <p className="text-board-muted text-xs sm:text-sm tracking-widest uppercase">
            Crew status
          </p>
        </div>
      </div>
      <div className="min-w-0 text-right">
        <p className="text-2xl sm:text-3xl font-bold font-[family-name:var(--font-display)] text-board-text tabular-nums whitespace-nowrap">
          {formattedTime}
        </p>
        <p className="text-xs sm:text-sm text-board-muted">
          {formattedDate}
        </p>
      </div>
    </header>
  );
}

// ─── Member Card ─────────────────────────────────────────────

function MemberCard({ member }: { member: Member }) {
  const initials = member.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);

  return (
    <div
      className={`flex flex-col items-center justify-center p-3 md:p-6 rounded-xl md:rounded-2xl transition-all duration-700 bg-board-card border ${
        member.isOnline
          ? "border-fire-500/30 animate-ember-glow"
          : "border-board-border opacity-50"
      }`}
    >
      <div className="relative w-[70px] h-[70px] md:w-[110px] md:h-[110px]">
        {member.photoUrl ? (
          <img
            src={member.photoUrl}
            alt={member.name}
            className="w-full h-full rounded-full object-cover"
          />
        ) : (
          <div className="w-full h-full rounded-full bg-board-border flex items-center justify-center text-xl sm:text-2xl font-bold text-board-muted font-[family-name:var(--font-display)]">
            {initials}
          </div>
        )}
        <span
          className={`absolute bottom-1 right-1 h-4 w-4 rounded-full border-[2px] border-board-card ${
            member.isOnline ? "bg-green-500 animate-pulse-glow" : "bg-gray-600"
          }`}
        />
      </div>

      <h3 className="mt-1.5 sm:mt-2 xl:mt-2.5 w-full break-words text-sm sm:text-base xl:text-lg font-semibold font-[family-name:var(--font-display)] text-board-text text-center leading-tight">
        {member.name}
      </h3>
      <p className="mt-0.5 text-[11px] sm:text-xs text-board-muted text-center break-words">
        {member.role}
      </p>
      <p className="mt-2 text-xs text-board-text text-center">
        {member.isOnline ? "Checked in" : "Not checked in"}
      </p>
    </div>
  );
}

// ─── Member Grid ─────────────────────────────────────────────

function MemberGrid({ members }: { members: Member[] }) {
  return (
    <div className="w-full my-auto shrink-0 flex justify-center px-4 sm:px-6 py-2">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5 w-full max-w-[1600px]">
        {members.map((member) => (
          <MemberCard key={member.id} member={member} />
        ))}
      </div>
    </div>
  );
}

// ─── Carousel ────────────────────────────────────────────────

const carouselVariants = {
  enter: { opacity: 0, x: 60 },
  center: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -60 },
};

function Carousel({
  pages,
  currentPage,
}: {
  pages: Member[][];
  currentPage: number;
}) {
  return (
    <div className="relative w-full min-h-60 md:min-h-80 flex-1 overflow-hidden">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={currentPage}
          role="region"
          aria-label="Crew members"
          tabIndex={0}
          variants={carouselVariants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.6, ease: "easeInOut" }}
          className="absolute inset-0 flex flex-col overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fire-500"
        >
          <MemberGrid members={pages[currentPage] || []} />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

// ─── QR Code Panel ───────────────────────────────────────────

function QRCodePanel({ slug }: { slug: string }) {
  const workspaceTerms = useWorkspaceTerms();
  const [checkinUrl, setCheckinUrl] = useState("");

  useEffect(() => {
    setCheckinUrl(`${window.location.origin}/checkin/${slug}`);
  }, [slug]);

  if (!checkinUrl) return null;

  return (
    <a
      href={checkinUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-4 rounded-xl hover:opacity-80 transition-opacity cursor-pointer"
    >
      <div className="bg-white p-2.5 rounded-xl">
        <QRCodeSVG
          value={checkinUrl}
          size={90}
          level="M"
          bgColor="#ffffff"
          fgColor="#0a0a0a"
        />
      </div>
      <div>
        <p className="text-fire-500 font-[family-name:var(--font-display)] font-semibold text-base">
          {workspaceCopy("\n          Scan to Serve\n        ", workspaceTerms)}
        </p>
        <p className="text-board-muted text-xs mt-0.5">
          Open your camera and point at the code
        </p>
      </div>
    </a>
  );
}

// ─── Show Board Page ─────────────────────────────────────────

function ShowBoardPage() {
  const workspaceTerms = useWorkspaceTerms();
  const {
    members: initialMembers,
    slug,
    orgId,
    clockFormat,
    initialNow,
    timeZone,
  } = Route.useLoaderData();
  const readMembers = useCallback((signal: AbortSignal) => getCrewMembers({ data: { orgId }, signal }), [orgId]);
  const attendance = useOperatorRead({
    key: orgId,
    initialValue: initialMembers,
    read: readMembers,
    errorMessage: "Crew status could not refresh. Showing last confirmed attendance.",
    intervalMs: 3_000,
  });
  const members = attendance.value;
  const { isFullscreen, toggleFullscreen } = useDisplayFullscreen();
  const [currentPage, setCurrentPage] = useState(0);

  const sortedMembers = useMemo(() => {
    return [...members].sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [members]);

  const pages = useMemo(() => {
    const result: Member[][] = [];
    for (let i = 0; i < sortedMembers.length; i += MEMBERS_PER_PAGE) {
      result.push(sortedMembers.slice(i, i + MEMBERS_PER_PAGE));
    }
    return result.length > 0 ? result : [[]];
  }, [sortedMembers]);

  const totalPages = pages.length;

  // Auto-rotate carousel
  useEffect(() => {
    if (totalPages <= 1) return;
    const interval = setInterval(() => {
      setCurrentPage((p) => (p + 1) % totalPages);
    }, 8000);
    return () => clearInterval(interval);
  }, [totalPages]);

  // Reset if total pages shrinks
  useEffect(() => {
    if (currentPage >= totalPages) setCurrentPage(0);
  }, [currentPage, totalPages]);

  const onlineCount = members.filter((m) => m.isOnline).length;

  if (members.length === 0) {
    return (
      <div className="fixed inset-0 h-dvh w-full overflow-y-auto overscroll-none">
        <div className="min-h-full flex flex-col">
          <BoardHeader
            clockFormat={clockFormat}
            initialNow={initialNow}
            timeZone={timeZone}
          />
          <ReadFailureNotice error={attendance.error} refreshing={attendance.refreshing} retry={attendance.retry} label="Retry crew status" />
          <div className="flex-1 flex justify-center px-4 py-4">
            <div className="w-full max-w-lg my-auto animate-float-in">
              <div className="flex justify-center mb-8">
                <div className="relative">
                  <div className="absolute inset-0 rounded-3xl bg-fire-500/10 blur-2xl scale-150" />
                  <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-fire-500/20 to-fire-800/10 border border-fire-500/20 flex items-center justify-center">
                    <Flame className="w-9 h-9 text-fire-500/70" />
                  </div>
                  <div className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-fire-500/20 border border-fire-500/30" />
                  <div className="absolute -bottom-1 -left-3 w-3 h-3 rounded-full bg-fire-500/15 border border-fire-500/20" />
                </div>
              </div>
              <h2 className="text-center font-[family-name:var(--font-display)] text-2xl font-bold text-board-text mb-2">
                Crew status is ready
              </h2>
              <p className="text-center text-board-muted text-sm leading-relaxed max-w-sm mx-auto mb-10">
                {workspaceCopy(
                  "\n                Add your team members and they'll appear here in real time\n                as they check in for service.\n              ",
                  workspaceTerms,
                )}
              </p>
              <div className="flex justify-center mb-12">
                <Link
                  to="/$slug/settings"
                  params={{ slug }}
                  search={{ section: "team" }}
                  className="group flex items-center gap-2.5 px-6 py-3 rounded-xl font-[family-name:var(--font-display)] font-semibold text-black transition-all duration-200 hover:shadow-lg hover:shadow-fire-500/20 active:scale-[0.98]"
                  style={{
                    background:
                      "linear-gradient(135deg, #FFC107 0%, #FF8F00 100%)",
                  }}
                >
                  <UserPlus className="w-5 h-5" />
                  Add Team Members
                  <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    icon: UserPlus,
                    title: "Build your crew",
                    desc: "Add names, roles, and photos for everyone on the team",
                  },
                  {
                    icon: Radio,
                    title: "Live check-in",
                    desc: "Members scan a badge or tap in — status updates instantly",
                  },
                  {
                    icon: LayoutDashboard,
                    title: "See it all",
                    desc: "Full-screen display shows who is checked in right now",
                  },
                ].map((card) => (
                  <div
                    key={card.title}
                    className="rounded-xl border border-board-border/60 bg-board-card/50 p-4 text-center"
                  >
                    <div className="mx-auto mb-3 w-10 h-10 rounded-lg bg-fire-500/10 flex items-center justify-center">
                      <card.icon className="w-5 h-5 text-fire-500/70" />
                    </div>
                    <p className="text-sm font-medium text-board-text mb-1">
                      {card.title}
                    </p>
                    <p className="text-xs text-board-muted leading-relaxed">
                      {card.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <footer className="px-4 sm:px-6 py-3 md:py-4 flex flex-col md:flex-row items-center justify-between gap-3 border-t border-board-border shrink-0">
            <QRCodePanel slug={slug} />
            <div className="flex items-center gap-3 w-full md:w-auto justify-center md:justify-end">
              <Link
                to="/$slug/show"
                params={{ slug }}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-board-card border border-board-border hover:border-fire-500/50 transition-colors min-h-11 whitespace-nowrap"
              >
                <ListMusic className="w-4 h-4 text-fire-500" />
                <span className="text-xs sm:text-sm font-semibold text-board-text">
                  Show Flow
                </span>
              </Link>
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={
                  isFullscreen ? "Exit fullscreen" : "Enter fullscreen"
                }
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-board-card border border-board-border hover:border-fire-500/50 transition-colors cursor-pointer min-h-11 whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4 text-fire-500" />
                ) : (
                  <Maximize className="w-4 h-4 text-fire-500" />
                )}
                <span className="text-xs sm:text-sm font-semibold text-board-text">
                  {isFullscreen ? "Exit" : "Fullscreen"}
                </span>
              </button>
            </div>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 h-dvh w-full overflow-y-auto overscroll-none">
      <div className="min-h-full flex flex-col">
        {/* Board header with logo + clock */}
        <BoardHeader
          clockFormat={clockFormat}
          initialNow={initialNow}
          timeZone={timeZone}
        />
        <ReadFailureNotice error={attendance.error} refreshing={attendance.refreshing} retry={attendance.retry} label="Retry crew status" />
        {/* Status bar */}
        <div className="px-4 sm:px-5 xl:px-6 pb-3 flex flex-wrap items-center gap-4 xl:gap-6 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-green-500" />
            <span className="text-xs sm:text-sm text-board-muted whitespace-nowrap">
              <span className="text-board-text font-semibold">
                {onlineCount}
              </span>{" "}
              checked in
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-gray-600" />
            <span className="text-xs sm:text-sm text-board-muted whitespace-nowrap">
              <span className="text-board-text font-semibold">
                {members.length - onlineCount}
              </span>{" "}
              not checked in
            </span>
          </div>
          <div className="h-px flex-1 bg-board-border" />
        </div>

        {/* Carousel with framer-motion transitions */}
        <Carousel pages={pages} currentPage={currentPage} />

        {/* Footer: QR code + nav + page dots */}
        <footer className="px-4 sm:px-6 py-3 md:py-4 flex flex-col md:flex-row items-center justify-between gap-3 border-t border-board-border shrink-0">
          <QRCodePanel slug={slug} />

          <div className="flex items-center gap-3 md:gap-6 w-full md:w-auto justify-center md:justify-end">
            <div className="flex items-center gap-2">
              <Link
                to="/$slug/show"
                params={{ slug }}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-board-card border border-board-border hover:border-fire-500/50 transition-colors min-h-11 whitespace-nowrap"
              >
                <ListMusic className="w-4 h-4 text-fire-500" />
                <span className="text-xs sm:text-sm font-semibold text-board-text">
                  Show Flow
                </span>
              </Link>

              <button
                onClick={toggleFullscreen}
                aria-label={
                  isFullscreen ? "Exit fullscreen" : "Enter fullscreen"
                }
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-board-card border border-board-border hover:border-fire-500/50 transition-colors cursor-pointer min-h-11 whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4 text-fire-500" />
                ) : (
                  <Maximize className="w-4 h-4 text-fire-500" />
                )}
                <span className="text-xs sm:text-sm font-semibold text-board-text">
                  {isFullscreen ? "Exit" : "Fullscreen"}
                </span>
              </button>
            </div>

            {/* Page dots */}
            {totalPages > 1 && (
              <div className="flex items-center gap-3">
                {Array.from({ length: totalPages }).map((_, i) => (
                  <span
                    key={i}
                    className={`w-2.5 h-2.5 rounded-full transition-all duration-300 ${
                      i === currentPage
                        ? "bg-fire-500 scale-125"
                        : "bg-board-border"
                    }`}
                  />
                ))}
                <span className="text-[11px] xl:text-xs text-board-muted ml-1 whitespace-nowrap">
                  {currentPage + 1}/{totalPages}
                </span>
              </div>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
