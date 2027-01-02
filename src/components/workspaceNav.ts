export interface Destination {
  label: string;
  to: string;
  icon: string;
  also?: string[];
  keywords?: string;
}

/** A place on the rail. One with `pages` shows them as a list beside the content. */
export interface Section extends Destination {
  pages?: Destination[];
}

export const sections: Section[] = [
  { label: "Home", to: "/", icon: "home" },
  { label: "Chats", to: "/agents", icon: "message", keywords: "history conversations assistants" },
  {
    label: "Packs",
    to: "/gaps",
    icon: "grid",
    also: ["/workshop", "/architect"],
    keywords: "team manage edit import knowledge documents memory schedules routines activity runs",
  },
  { label: "Office", to: "/office", icon: "building", keywords: "team live floor watch working" },
  { label: "Explore", to: "/marketplace", icon: "compass", keywords: "assistant store discover add" },
  {
    label: "Settings",
    to: "/settings",
    icon: "settings",
    pages: [
      {
        label: "Connection",
        to: "/settings",
        icon: "plug",
        keywords: "settings provider subscription API key codex claude",
      },
      { label: "Models", to: "/settings?tab=models", icon: "layers", keywords: "ai library" },
      {
        label: "Phone access",
        to: "/remote",
        icon: "phone",
        keywords: "discord telegram slack bots remote approvals screenshots live",
      },
      { label: "Appearance", to: "/settings?tab=appearance", icon: "user", keywords: "profile name theme" },
      { label: "Your data", to: "/settings?tab=data", icon: "download", keywords: "backup export import restore" },
      { label: "Terminal", to: "/terminal", icon: "terminal" },
    ],
  },
];

/** Every page once, for search. */
export const destinations: Destination[] = sections.flatMap((s) => s.pages ?? [s]);

export const tools: Destination[] = [
  {
    label: "Create image",
    icon: "image",
    to: "/settings?tab=models&section=images",
    keywords: "images generate photo picture",
  },
  {
    label: "Create video",
    icon: "video",
    to: "/settings?tab=models&section=video",
    keywords: "videos generate movie clips",
  },
  {
    label: "Voice requests",
    icon: "mic",
    to: "/settings?tab=models&section=voice",
    keywords: "audio notes speech groq",
  },
  {
    label: "Local models",
    icon: "monitor",
    to: "/settings?tab=models&section=local",
    keywords: "download ollama benchmark performance ram cpu offline speed",
  },
  {
    label: "Cloud models",
    icon: "plug",
    to: "/settings?tab=models&section=cloud",
    keywords: "chat openrouter free ai model endpoint",
  },
];

export function isActive(item: Destination, path: string, search: string) {
  const [to, query] = item.to.split("?");
  if (to === "/settings")
    return path === to && new URLSearchParams(search).get("tab") === new URLSearchParams(query).get("tab");
  return [to, ...(item.also ?? [])].some((p) => path === p || path.startsWith(p + "/"));
}

export const isWithin = (section: Section, path: string, search: string) =>
  section.pages ? section.pages.some((p) => isActive(p, path, search)) : isActive(section, path, search);
