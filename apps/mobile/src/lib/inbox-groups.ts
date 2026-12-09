export type InboxTone = "danger" | "warn" | "ok" | "neutral";
export type InboxKind = "assignment" | "duty" | "incident" | "mention" | "notes" | "device" | "info";

interface NotificationLike {
  id: string;
  type: string;
  severity: string;
  createdAt: string;
  readAt: string | null;
}

/** Severity decides the icon tile: critical/high → danger, warning/medium → warn, resolved → ok. */
export function inboxTone(notification: Pick<NotificationLike, "type" | "severity">): InboxTone {
  if (notification.type === "incident-resolved") return "ok";
  if (notification.severity === "critical" || notification.severity === "high") return "danger";
  if (notification.severity === "warning" || notification.severity === "medium") return "warn";
  return "neutral";
}

/** What the notification is about, for its icon. */
export function inboxKind(type: string): InboxKind {
  if (type === "assignment" || type.startsWith("assignment")) return "assignment";
  if (type.startsWith("duty")) return "duty";
  if (type.startsWith("incident")) return "incident";
  if (type.startsWith("chat") || type.includes("mention") || type.includes("reaction")) return "mention";
  if (type.includes("notes") || type.includes("report")) return "notes";
  if (type.includes("device") || type === "command" || type === "technical-control") return "device";
  return "info";
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Today and Earlier, newest first within each, keeping the order the server sent. */
export function groupInbox<T extends NotificationLike>(notifications: T[], now = new Date()) {
  const today = startOfDay(now);
  const groups: { key: "today" | "earlier"; title: string; items: T[] }[] = [
    { key: "today", title: "TODAY", items: [] },
    { key: "earlier", title: "EARLIER", items: [] },
  ];
  for (const notification of notifications) {
    const created = new Date(notification.createdAt).getTime();
    (created >= today ? groups[0] : groups[1]).items.push(notification);
  }
  return groups.filter((group) => group.items.length > 0);
}

/** "10:12 AM" today, "Yesterday", a weekday within the week, then a short date. */
export function inboxTime(createdAt: string, now = new Date()) {
  const date = new Date(createdAt);
  if (Number.isNaN(date.valueOf())) return "";
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days <= 0) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return date.toLocaleDateString([], { weekday: "short" });
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}
