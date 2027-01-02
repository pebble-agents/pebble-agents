import { useEffect, useMemo, useRef, useState } from "react";
import type { Conversation } from "@/types/domain";
import { Icon } from "@/components/Icon";
import { BOT_NAME } from "@/lib/shared/bots";
import { Button, Modal } from "@/components/ui";
import { chatDrafts } from "@/lib/ui/chatDrafts";
import { relativeTime } from "@/lib/shared/format";

const PAGE = 40;

/** Past chats and unsent drafts of one agent or pack, searchable by title, sender and text. */
export function ChatHistory({
  owner,
  conversations,
  thread,
  onOpen,
  onClose,
}: {
  /** Whose drafts to list; see chatDrafts. */
  owner: string;
  conversations: Conversation[];
  /** The chat on screen: a conversation id, a draft id, or "" for a new chat. */
  thread: string;
  onOpen: (thread: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus(), []);

  const query = search.trim().toLowerCase();
  const matches = useMemo(
    () =>
      query
        ? conversations.filter(
            (c) =>
              c.title.toLowerCase().includes(query) ||
              c.origin?.from.toLowerCase().includes(query) ||
              c.messages.some((m) => m.content.toLowerCase().includes(query)),
          )
        : conversations,
    [query, conversations],
  );
  const unsent = Array.from(chatDrafts(owner) ?? []).filter(
    ([id, text]) => (!id || id.startsWith("draft:")) && text.toLowerCase().includes(query),
  );

  return (
    <Modal open title="Chat history" onClose={onClose} width={540}>
      <div className="relative">
        <Icon
          name="search"
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
        />
        <input
          ref={searchRef}
          aria-label="Search conversation history"
          className="input pl-9"
          placeholder="Search titles and messages…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(PAGE);
          }}
        />
      </div>
      <div className="mt-3 max-h-[52vh] space-y-1 overflow-y-auto">
        {unsent.map(([id, text]) => (
          <button
            key={id}
            onClick={() => onOpen(id)}
            aria-current={id === thread ? true : undefined}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-surface-2 aria-current:bg-brand/10"
          >
            <Icon name="edit" size={16} className="shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1 truncate">{text}</span>
            <span className="text-xs text-brand">Draft</span>
          </button>
        ))}
        {matches.slice(0, limit).map((c) => (
          <button
            key={c.id}
            aria-current={c.id === thread ? true : undefined}
            onClick={() => onOpen(c.id)}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2 aria-current:bg-brand/10"
          >
            <Icon name={c.origin ? "phone" : "message"} size={16} className="shrink-0 text-ink-3" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{c.title || "New chat"}</div>
              <div className="mt-0.5 truncate text-xs text-ink-3">
                {c.origin && BOT_NAME[c.origin.kind] + " · " + c.origin.from + " · "}
                {relativeTime(c.updatedAt)}
              </div>
            </div>
            {chatDrafts(owner)?.has(c.id) && <span className="text-xs text-brand">Draft</span>}
            {c.id === thread && <Icon name="check" className="shrink-0 text-brand" size={16} />}
          </button>
        ))}
        {matches.length > limit && (
          <Button className="w-full" variant="ghost" onClick={() => setLimit((n) => n + PAGE)}>
            Show more chats
          </Button>
        )}
        {!matches.length && !unsent.length && (
          <div role="status" className="py-8 text-center text-sm text-ink-3">
            {query ? (
              <>
                <p>No chats found</p>
                <Button
                  variant="ghost"
                  className="mt-1 text-brand"
                  onClick={() => {
                    setSearch("");
                    searchRef.current?.focus();
                  }}
                >
                  Clear search
                </Button>
              </>
            ) : (
              "Your conversations will appear here."
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
