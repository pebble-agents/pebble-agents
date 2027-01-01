/** The teams on the website, by what somebody wants done. Names must match the catalog: crews.test.ts checks. */
export interface Crew {
  slug: string;
  name: string;
  /** Something you might really send them. */
  ask: string;
  team: [name: string, does: string][];
}

export const CREWS: Crew[] = [
  {
    slug: "content-studio",
    name: "Content Studio",
    ask: "Turn my rough notes into Friday's newsletter.",
    team: [
      ["Muse", "finds the angle"],
      ["Sleuth", "checks the facts"],
      ["Ink", "writes the draft"],
      ["Quill", "cuts the fluff"],
      ["Beacon", "gets it found"],
    ],
  },
  {
    slug: "dev-crew",
    name: "Dev Crew",
    ask: "Login breaks on Safari. Find out why and fix it.",
    team: [
      ["Arch", "plans the change"],
      ["Bolt", "builds it"],
      ["Hawk", "reviews it"],
      ["Probe", "tries to break it"],
    ],
  },
  {
    slug: "personal-assistant",
    name: "Personal Assistant",
    ask: "Every weekday at 7, tell me what today looks like.",
    team: [["Clover", "keeps your day in order"]],
  },
  {
    slug: "study-room",
    name: "Study Room",
    ask: "Explain photosynthesis, then quiz me on it.",
    team: [
      ["Tutor", "explains at your level"],
      ["Quiz", "makes you practise"],
      ["Notes", "writes the flashcards"],
    ],
  },
  {
    slug: "data-lab",
    name: "Data Lab",
    ask: "Here's a year of orders. What changed in March?",
    team: [
      ["Vega", "frames the question"],
      ["Sift", "cleans the data"],
      ["Lens", "draws the chart"],
    ],
  },
  {
    slug: "job-hunt",
    name: "Job Hunt",
    ask: "Help me get ready for Tuesday's interview.",
    team: [
      ["Coach", "runs the search"],
      ["Seeker", "finds the roles"],
      ["Folio", "tailors your résumé"],
      ["Mock", "plays the interviewer"],
    ],
  },
  {
    slug: "creator-studio",
    name: "Creator Studio",
    ask: "Give me three video ideas my channel hasn't done.",
    team: [
      ["Spark", "picks the idea"],
      ["Trend", "reads the room"],
      ["Reel", "writes the script"],
      ["Frame", "designs the thumbnail"],
      ["Clip", "cuts it into Shorts"],
    ],
  },
  {
    slug: "sales-desk",
    name: "Sales Desk",
    ask: "Research this company before my call at 3.",
    team: [
      ["Pitch", "plans the approach"],
      ["Prospect", "does the homework"],
      ["Closer", "writes the follow-up"],
    ],
  },
];
