import type { RelayPPSlide } from "@/lib/rundown-relay-payload";
import type { NativeTimerState, RundownItem } from "@/types/rundown";

export type RundownDisplayItem = Pick<
  RundownItem,
  "id" | "title" | "type" | "duration" | "status" | "sortOrder" | "hardStop"
>;

export interface RundownDisplaySlide extends RelayPPSlide {
  updatedAt: number;
}

export interface RundownDisplayState {
  serviceDate?: string | null;
  /** Read-only show metadata for the pre-show countdown; neither is secret. */
  serviceName?: string;
  scheduledStartTime?: string | null;
  showId?: string | null;
  initialized?: boolean;
  revision?: number;
  items: RundownDisplayItem[];
  timer: NativeTimerState;
  ppSlide?: RundownDisplaySlide | null;
  stageMessage?: string;
}

interface DisplaySource {
  items: RundownItem[];
  serviceName?: string;
  scheduledStartTime?: string | null;
  meta?: { name?: string; scheduledStartTime?: string | null };
  timer: Omit<NativeTimerState, "serverTime"> & { serverTime?: number };
  serviceDate?: string | null;
  showId?: string | null;
  initialized?: boolean;
  revision?: number;
  ppSlide?: RundownDisplaySlide | null;
  stageMessage?: string;
}

/** The only rundown fields approved for an authorized read-only display. */
export function projectRundownDisplayState(source: DisplaySource): RundownDisplayState {
  return {
    ...(source.serviceDate === undefined ? {} : { serviceDate: source.serviceDate }),
    ...(source.showId === undefined ? {} : { showId: source.showId }),
    ...((source.serviceName ?? source.meta?.name) === undefined ? {} : { serviceName: source.serviceName ?? source.meta?.name }),
    ...((source.scheduledStartTime ?? source.meta?.scheduledStartTime) === undefined
      ? {}
      : { scheduledStartTime: source.scheduledStartTime ?? source.meta?.scheduledStartTime ?? null }),
    ...(source.initialized === undefined ? {} : { initialized: source.initialized }),
    ...(source.revision === undefined ? {} : { revision: source.revision }),
    items: source.items.map(({ id, title, type, duration, status, sortOrder, hardStop }) => ({
      id,
      title,
      type,
      duration,
      status,
      sortOrder,
      hardStop,
    })),
    timer: { ...source.timer, serverTime: Date.now() },
    ...(source.ppSlide === undefined ? {} : { ppSlide: source.ppSlide }),
    ...(source.stageMessage === undefined ? {} : { stageMessage: source.stageMessage }),
  };
}
