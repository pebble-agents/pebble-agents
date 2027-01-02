import type { ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { BOT_NAME } from "@/lib/shared/bots";
import type { Conversation } from "@/types/domain";

/** Who the chat is with, and the way to a new or an earlier one. */
export function ChatHeader({
  title,
  heading,
  origin,
  actions,
  historyOpen,
  onNew,
  onHistory,
}: {
  title: string;
  heading?: ReactNode;
  origin?: Conversation["origin"];
  actions?: ReactNode;
  historyOpen: boolean;
  onNew: () => void;
  onHistory: () => void;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4" data-tauri-drag-region>
      {heading ?? <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h1>}
      {origin && (
        <span className="hidden truncate text-xs text-ink-3 sm:block">
          {BOT_NAME[origin.kind]} · {origin.from}
        </span>
      )}
      <div className="flex shrink-0 items-center">
        <button className="btn-icon" aria-label="New chat" title={`New chat with ${title}`} onClick={onNew}>
          <Icon name="plus" size={18} />
        </button>
        <button
          className="btn-icon"
          aria-label="History"
          title={`Past chats with ${title}`}
          aria-haspopup="dialog"
          aria-expanded={historyOpen}
          onClick={onHistory}
        >
          <Icon name="clock" size={17} />
        </button>
        {actions}
      </div>
    </header>
  );
}
