// node --test scripts/agent-topic-focus.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  acknowledgmentToolError,
  isPureAcknowledgment,
  offTopicWikiWriteError,
  TOPIC_FOCUS_RULES,
  unsavedWikiWriteNotice,
} from "../src/lib/agent-topic-focus.ts";

const KART_TEXT =
  "- Race 2 Kart #67 32.958s at Culver City · created: 2026-11-20 · updated: 2026-11-20 · weight: 2";

const GTA_MESSAGE =
  "lugosi: In GTA the hotel only lets me manual save, and I think autosave overwrote my save before the hotel. What do I do?";

const thread = (latest) => [
  { role: "user", content: "lugosi: Log k1 kart #67 at 32.958 seconds, Culver City race 2" },
  { role: "assistant", content: "Logged." },
  { role: "user", content: latest },
];

test("rules say the latest message is the only task and the server rejects off-topic writes", () => {
  const blob = TOPIC_FOCUS_RULES.join("\n");
  assert.match(blob, /latest user message is the only task/);
  assert.match(blob, /new subject/);
  assert.match(blob, /server rejects a write/);
  assert.match(blob, /acknowledgment/i);
  assert.match(blob, /Cool/);
});

const kinstretchThread = (latest) => [
  { role: "user", content: "Is there kinstretch tonight?" },
  {
    role: "model",
    content: "Yes, Kinstretch at TRIFIT LA 5:30–6:15 pm Yoga Studio, Jimmy Guerrero",
  },
  { role: "user", content: latest },
];

test("Cool / Thanks after Kinstretch are pure acknowledgments", () => {
  for (const latest of ["Cool", "Cool!", "Thanks", "thanks!", "Got it", "Nice 👍", "👍"]) {
    assert.equal(isPureAcknowledgment(kinstretchThread(latest)), true, latest);
  }
});

test("Yes / OK stay confirmations, not pure acknowledgments", () => {
  for (const latest of ["yes", "ok", "okay", "sure", "sounds good", "go ahead"]) {
    assert.equal(isPureAcknowledgment(kinstretchThread(latest)), false, latest);
  }
});

test("Cool blocks calendar and wiki tools so brunch cannot revive", () => {
  const messages = kinstretchThread("Cool");
  assert.match(acknowledgmentToolError(messages, "find_events") ?? "", /acknowledgment/i);
  assert.match(acknowledgmentToolError(messages, "create_event") ?? "", /acknowledgment/i);
  assert.match(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/open-loops.md",
      section: "Active",
      text: "- Brunch with Benji and Mitsuka Sunday",
      mode: "append",
    }) ?? "",
    /acknowledgment/i,
  );
});

test("a real question still allows calendar tools", () => {
  assert.equal(
    acknowledgmentToolError(kinstretchThread("Is there kinstretch tonight?"), "find_events"),
    undefined,
  );
});

test("GTA message cannot write K1 kart text to wiki or .context", () => {
  const messages = thread(GTA_MESSAGE);
  assert.match(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: "notes/k1-speed-race-results.md",
      section: "Results",
      text: KART_TEXT,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
  assert.match(
    offTopicWikiWriteError(messages, "create_wiki_page", {
      category: "notes",
      title: "K1 speed race results",
      summary: "Kart race laps",
      body: `## Results\n${KART_TEXT}`,
    }) ?? "",
    /Blocked/,
  );
  assert.match(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/afternoon-delight.md",
      section: "Facts",
      text: KART_TEXT,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
});

test("GTA message can append a note about the hotel script and autosave to open-loops", () => {
  const messages = thread(GTA_MESSAGE);
  assert.equal(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/open-loops.md",
      section: "Active",
      text: "- GTA hotel script: manual save only, autosave hotel problem",
      mode: "append",
    }),
    undefined,
  );
});

const FACT_SUFFIX = " · created: 2026-11-28 · updated: 2026-11-28 · weight: 2";

test("fact metadata suffix does not count as topic", () => {
  const messages = thread(GTA_MESSAGE);
  assert.equal(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/open-loops.md",
      section: "Active",
      text: `- GTA hotel script broke before a manual save${FACT_SUFFIX}`,
      mode: "append",
    }),
    undefined,
  );
  assert.match(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/open-loops.md",
      section: "Active",
      text: `- Race 2 Kart #67 32.958s at Culver City${FACT_SUFFIX}`,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
});

test("afternoon delight mission rejects kart laps but allows its own note", () => {
  const messages = thread("lugosi: Doing afternoon delight mission now");
  assert.match(
    offTopicWikiWriteError(messages, "create_wiki_page", {
      category: ".context/U123",
      title: "afternoon-delight",
      summary: "Mission notes",
      body: `## Facts\n${KART_TEXT}`,
    }) ?? "",
    /Blocked/,
  );
  assert.equal(
    offTopicWikiWriteError(messages, "create_wiki_page", {
      category: ".context/U123",
      title: "afternoon-delight",
      summary: "Mission",
      body: "## Facts\nStarted the afternoon delight mission.",
    }),
    undefined,
  );
});

test("k1 kart log allows its own note", () => {
  const messages = [{ role: "user", content: "lugosi: Log k1 kart #9 at 34.376 seconds" }];
  assert.equal(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: "notes/k1.md",
      section: "Results",
      text: "Kart #9: 34.376s best lap.",
      mode: "append",
    }),
    undefined,
  );
});

test("short follow-up allows the kart text", () => {
  const messages = thread("lugosi: yes, save that");
  assert.equal(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: "notes/k1-speed-race-results.md",
      section: "Results",
      text: KART_TEXT,
      mode: "append",
    }),
    undefined,
  );
});

test("a question about a new subject still blocks the kart text", () => {
  const messages = thread("I don't have a manual save before the hotel. What should I do?");
  assert.match(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: "notes/k1-speed-race-results.md",
      section: "Results",
      text: KART_TEXT,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
});

test("create_event is not gated by the wiki topic check on a real subject", () => {
  assert.equal(
    offTopicWikiWriteError(thread(GTA_MESSAGE), "create_event", {
      title: "Kart race",
      start: "2026-11-29T10:00",
    }),
    undefined,
  );
  assert.equal(acknowledgmentToolError(thread(GTA_MESSAGE), "create_event"), undefined);
});

test("agent.ts wires topic focus, acknowledgment blocking, and drops the always-write-back wording", () => {
  const agent = readFileSync(new URL("../src/lib/agent.ts", import.meta.url), "utf8");
  assert.match(agent, /TOPIC_FOCUS_RULES/);
  assert.match(agent, /offTopicWikiWriteError/);
  assert.match(agent, /acknowledgmentToolError/);
  assert.match(agent, /isPureAcknowledgment/);
  assert.match(agent, /acknowledgmentTurn/);
  assert.doesNotMatch(agent, /Skipping write-back is a bug/);
  assert.doesNotMatch(agent, /MUST have called a silent/);
});

const bikeThread = (latest) => [
  { role: "user", content: "Caroline: I'm looking at tires for my gravel bike, a Lauf Seigla" },
  { role: "model", content: "The Seigla clears up to 45mm. Want road-ish or loose gravel tires?" },
  { role: "user", content: "Caroline: Pirelli Cinturato Gravel M in 40mm sounds right" },
  { role: "model", content: "Good pick for mixed gravel." },
  { role: "user", content: latest },
];

const BIKE_FACT = "- Gravel bike: Lauf Seigla, considering Pirelli Cinturato Gravel M 40mm tires";

test("vague 'Update wiki' after a bike thread does not block the bike notes", () => {
  for (const latest of ["Caroline: Update wiki", "Update wiki", "Caroline: save it to my profile", "Caroline: update the wiki please"]) {
    const messages = bikeThread(latest);
    assert.equal(
      offTopicWikiWriteError(messages, "edit_wiki_section", {
        path: ".context/U123/profile.md",
        section: "Facts",
        text: BIKE_FACT,
        mode: "append",
      }),
      undefined,
      latest,
    );
    assert.equal(
      offTopicWikiWriteError(messages, "create_wiki_page", {
        category: ".context/U123",
        title: "gravel-bike",
        summary: "Gravel bike and tires",
        body: `## Facts\n${BIKE_FACT}`,
      }),
      undefined,
      latest,
    );
  }
});

test("vague follow-up still blocks a write about something else entirely", () => {
  assert.match(
    offTopicWikiWriteError(bikeThread("Caroline: Update wiki"), "edit_wiki_section", {
      path: "notes/k1-speed-race-results.md",
      section: "Results",
      text: KART_TEXT,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
});

test("vague follow-up uses the last substantive user message even beyond the recent window", () => {
  const filler = Array.from({ length: 5 }, (_, i) => [
    { role: "user", content: "ok" },
    { role: "model", content: `Noted ${i}.` },
  ]).flat();
  const messages = [
    { role: "user", content: "Caroline: Lauf Seigla gravel bike tire clearance?" },
    ...filler,
    { role: "user", content: "Caroline: Update wiki" },
  ];
  assert.equal(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/profile.md",
      section: "Facts",
      text: "- Rides a Lauf Seigla gravel bike",
      mode: "append",
    }),
    undefined,
  );
});

test("a non-vague new subject after the bike thread still blocks bike notes", () => {
  assert.match(
    offTopicWikiWriteError(bikeThread("Caroline: What time does the farmers market open on Sunday?"), "edit_wiki_section", {
      path: ".context/U123/profile.md",
      section: "Facts",
      text: BIKE_FACT,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
});

test("a longer note about the tires just discussed is allowed", () => {
  const messages = [
    { role: "user", content: "lugosi: Log k1 kart #67 at 32.958 seconds, Culver City race 2" },
    { role: "model", content: "Logged." },
    {
      role: "user",
      content:
        "lugosi: Would 47mm Vittoria Terreno or Mezcal be better in sand than my 45mm Pirellis?",
    },
  ];
  const note = [
    "- Considering 47mm Vittoria Terreno or Mezcal instead of 45mm Pirellis for sand.",
    "Wider footprint floats on loose sand and lower PSI avoids rim strikes,",
    "which should give better stability and traction through sandy corners.",
    FACT_SUFFIX,
  ].join(" ");
  assert.equal(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U0CFFEQ7HKM/open-loops.md",
      section: "Active",
      text: note,
      mode: "append",
    }),
    undefined,
  );
});

test("naming one word from the new subject does not smuggle the old topic back", () => {
  const messages = thread(GTA_MESSAGE);
  assert.match(
    offTopicWikiWriteError(messages, "edit_wiki_section", {
      path: ".context/U123/open-loops.md",
      section: "Active",
      text: `${KART_TEXT} hotel`,
      mode: "append",
    }) ?? "",
    /Blocked/,
  );
});

test("unsaved notice appears for blocked writes and clears when the same tool is retried", () => {
  const blocked = { tool: "edit_wiki_section", ok: false, label: "x blocked", target: ".context/U1/profile.md" };
  assert.match(unsavedWikiWriteNotice([blocked]), /Not saved: edit wiki section \(\.context\/U1\/profile\.md\)/);
  assert.equal(unsavedWikiWriteNotice([blocked, { tool: "edit_wiki_section", ok: true, label: "ok" }]), "");
  assert.equal(unsavedWikiWriteNotice([{ tool: "find_events", ok: false, label: "no" }]), "");
  assert.equal(unsavedWikiWriteNotice([]), "");
  const two = unsavedWikiWriteNotice([blocked, { ...blocked, tool: "create_wiki_page", target: "gravel-bike" }]);
  assert.match(two, /edit wiki section.*create wiki page \(gravel-bike\)/);
});

test("agent.ts appends the unsaved-write notice to the reply", () => {
  const agent = readFileSync(new URL("../src/lib/agent.ts", import.meta.url), "utf8");
  assert.match(agent, /unsavedWikiWriteNotice\(actions\)/);
});
