import { useEffect, useState } from "react";
import {
  applyDisplayChatFrame,
  parseDisplayChatFrame,
  tickDisplayChatRows,
  type DisplayChatRow,
} from "@/lib/display-chat-events";

const TICK_MS = 250;

/**
 * Chat cues and alerts for an operator screen. Read-only: the server checks the
 * display pass and Production Defaults, and never connects a stage screen.
 * While reconnecting, rows stay on screen with their clear timers paused.
 */
export function useDisplayChatEvents(orgSlug: string, enabled: boolean, lookId: string | null = null): { rows: DisplayChatRow[]; connected: boolean } {
  const [rows, setRows] = useState<DisplayChatRow[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setRows([]);
      setConnected(false);
      return;
    }
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnect: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const query = lookId ? `?look=${encodeURIComponent(lookId)}` : "";
      const current = new WebSocket(`${protocol}://${window.location.host}/api/chat/${encodeURIComponent(orgSlug)}/display-ws${query}`);
      socket = current;
      current.onmessage = (event) => {
        if (disposed || socket !== current) return;
        const frame = parseDisplayChatFrame(event.data);
        if (!frame) return;
        if (frame.type === "display-hydrate") {
          attempts = 0;
          setConnected(true);
        }
        setRows((previous) => applyDisplayChatFrame(previous, frame));
      };
      current.onclose = () => {
        if (disposed || socket !== current) return;
        setConnected(false);
        const delay = Math.min(1_000 * 2 ** attempts, 30_000);
        attempts = Math.min(attempts + 1, 6);
        reconnect = setTimeout(connect, delay);
      };
    };
    connect();
    return () => {
      disposed = true;
      if (reconnect) clearTimeout(reconnect);
      socket?.close();
      setConnected(false);
    };
  }, [orgSlug, enabled, lookId]);

  useEffect(() => {
    if (rows.length === 0) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsed = now - last;
      last = now;
      setRows((previous) => tickDisplayChatRows(previous, elapsed, connected));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [rows.length > 0, connected]); // eslint-disable-line react-hooks/exhaustive-deps

  return { rows, connected };
}
