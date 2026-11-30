import test from "node:test";
import assert from "node:assert/strict";
import {
  pendingApprovalBlocks,
  slackMessageAfterApproval,
  slackPlainMessage,
} from "../src/lib/slack.ts";

test("pendingApprovalBlocks exposes Approve and Deny action buttons", () => {
  const blocks = pendingApprovalBlocks("pend_abc", "Create event: Dentist Tue 3pm");
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, "section");
  assert.match(String(blocks[0].text?.text ?? ""), /Review before writing/);
  assert.match(String(blocks[0].text?.text ?? ""), /Dentist Tue 3pm/);

  const actions = blocks[1];
  assert.equal(actions.type, "actions");
  assert.equal(actions.block_id, "pending_pend_abc");
  const elements = actions.elements;
  assert.ok(Array.isArray(elements));
  assert.equal(elements.length, 2);

  const [approve, deny] = elements;
  assert.equal(approve.type, "button");
  assert.equal(approve.action_id, "familyboard_approve");
  assert.equal(approve.style, "primary");
  assert.equal(approve.value, "pend_abc");
  assert.equal(approve.text?.text, "Approve");

  assert.equal(deny.type, "button");
  assert.equal(deny.action_id, "familyboard_deny");
  assert.equal(deny.style, "danger");
  assert.equal(deny.value, "pend_abc");
  assert.equal(deny.text?.text, "Deny");
});

test("approval update keeps the conversation and drops only the buttons", () => {
  const conversation = {
    type: "section",
    text: { type: "mrkdwn", text: "Math class is Tuesday at 8pm. I can add it." },
  };
  const review = pendingApprovalBlocks("pend_abc", "Create event: Math Tue 8pm");
  const updated = slackMessageAfterApproval({
    originalText: "Math class is Tuesday at 8pm. I can add it.",
    originalBlocks: [conversation, ...review],
    statusLine: "✅ *Approved* — changes applied.",
  });
  assert.equal(updated.blocks.some((block) => block.type === "actions"), false);
  assert.equal(updated.blocks[0], conversation);
  assert.match(String(updated.blocks.at(-1)?.text?.text ?? ""), /Approved/);
  assert.match(updated.text, /Math class is Tuesday at 8pm/);
  assert.match(updated.text, /Approved/);
});

test("approval update without blocks still keeps the original text", () => {
  const updated = slackMessageAfterApproval({
    originalText: "Here is the plan we talked about.",
    statusLine: "🚫 *Denied* — nothing was written.",
  });
  assert.equal(updated.blocks.length, 1);
  assert.match(String(updated.blocks[0].text?.text ?? ""), /Here is the plan we talked about/);
  assert.match(String(updated.blocks[0].text?.text ?? ""), /Denied/);
});

test("slackPlainMessage is a single section with no buttons", () => {
  const message = slackPlainMessage("Applying…");
  assert.equal(message.blocks.length, 1);
  assert.equal(message.blocks[0].type, "section");
  assert.match(message.text, /Applying/);
  assert.equal(message.blocks.some((block) => block.type === "actions"), false);
});

test("pendingApprovalBlocks escapes triple backticks in summary", () => {
  const blocks = pendingApprovalBlocks("x", "code ```oops``` here");
  assert.match(String(blocks[0].text?.text ?? ""), /'''oops'''/);
  assert.doesNotMatch(String(blocks[0].text?.text ?? ""), /```oops```/);
});
