// node --test scripts/agent-skills-used.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createSkillsUsedCollector,
  isSkillReadAction,
} from "../src/lib/agent-skills-used.ts";

test("collects wiki skill from successful read_wiki_page", () => {
  const c = createSkillsUsedCollector();
  c.noteTool(
    "read_wiki_page",
    { path: "skills/soccer-schedule.md", title: "Soccer schedule to calendar" },
    true,
  );
  c.noteTool("read_wiki_page", { path: "people/maya.md", title: "Maya" }, true);
  c.noteTool(
    "read_wiki_page",
    { path: "skills/soccer-schedule.md", title: "Soccer schedule to calendar" },
    true,
  );
  assert.deepEqual(c.list(), [
    { path: "skills/soccer-schedule.md", title: "Soccer schedule to calendar" },
  ]);
});

test("maps built-in skill tools and prefers prior wiki read title", () => {
  const c = createSkillsUsedCollector();
  c.noteTool("house_dashboard", { summary: "ok" }, true);
  c.noteTool(
    "read_wiki_page",
    { path: "skills/strava-training.md", title: "Strava (wiki override)" },
    true,
  );
  c.noteTool("strava_training_summary", { byWeek: [] }, true);
  c.noteTool("petlibro_consumption", {}, false);
  assert.deepEqual(c.list(), [
    { path: "skills/house-dashboard.md", title: "House dashboard" },
    { path: "skills/strava-training.md", title: "Strava (wiki override)" },
  ]);
});

test("shopping add_todo records shopping-lists skill", () => {
  const c = createSkillsUsedCollector();
  c.noteTool("add_todo", { todo: { title: "Socks" }, shopping: true }, true);
  c.noteTool("add_todo", { todo: { title: "Milk" }, shopping: false }, true);
  assert.deepEqual(c.list(), [
    { path: "skills/shopping-lists.md", title: "Shopping lists" },
  ]);
});

test("isSkillReadAction hides Used skill action chips", () => {
  const skills = [{ path: "skills/house-dashboard.md", title: "House dashboard" }];
  assert.equal(
    isSkillReadAction({ tool: "read_wiki_page", label: "Used skill “House dashboard”" }, skills),
    true,
  );
  assert.equal(
    isSkillReadAction({ tool: "house_dashboard", label: "House overview" }, skills),
    false,
  );
});
