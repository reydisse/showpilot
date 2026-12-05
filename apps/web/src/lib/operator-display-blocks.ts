import type { DisplayChatKind } from "./display-chat-events";

// What admins let onto operator screens (Settings › Production Defaults).
// Each block is one on/off setting today. When admins arrange their own looks,
// the same ids become the pieces they place, so new content is one more entry here.
// Stage screens never show these blocks; the server never sends them chat at all.

export type OperatorDisplayBlockId = "chat-alerts" | "chat-cues";

export interface OperatorDisplayBlock {
  id: OperatorDisplayBlockId;
  settingKey: string;
  label: string;
  help: string;
  defaultOn: boolean;
  /** Chat messages of this type are delivered to operator screens while the block is on. */
  chatKind?: DisplayChatKind;
}

export const OPERATOR_DISPLAY_BLOCKS: readonly OperatorDisplayBlock[] = [
  {
    id: "chat-alerts",
    settingKey: "operator-display-chat-alerts",
    label: "Chat alerts",
    help: "Alerts from the production chat show at the top of operator screens for 60 seconds.",
    defaultOn: true,
    chatKind: "alert",
  },
  {
    id: "chat-cues",
    settingKey: "operator-display-chat-cues",
    label: "Chat cues",
    help: "Cues from the production chat and timecode automations show for 30 seconds.",
    defaultOn: true,
    chatKind: "cue",
  },
];

export const OPERATOR_DISPLAY_SETTING_KEYS = OPERATOR_DISPLAY_BLOCKS.map((block) => block.settingKey);

export type OperatorDisplayBlocks = Record<OperatorDisplayBlockId, boolean>;

/** A block is on unless an admin turned it off ("false"). */
export function operatorDisplayBlocks(settings: Readonly<Record<string, string | undefined>>): OperatorDisplayBlocks {
  return Object.fromEntries(OPERATOR_DISPLAY_BLOCKS.map((block) => {
    const value = settings[block.settingKey];
    return [block.id, value === undefined ? block.defaultOn : value === "true"];
  })) as OperatorDisplayBlocks;
}

export function operatorDisplayChatKinds(blocks: OperatorDisplayBlocks): DisplayChatKind[] {
  return OPERATOR_DISPLAY_BLOCKS.flatMap((block) => (block.chatKind && blocks[block.id] ? [block.chatKind] : []));
}
