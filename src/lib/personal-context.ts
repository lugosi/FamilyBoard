/**
 * Slack continuity (Layer A.5): hidden `.context/<SlackUserId>/` wiki folders.
 * The speaker's own folder takes silent create/edit writes (no Approve) when the turn has no
 * attachments or outside content. Lives in the shared family wiki repo.
 */

import { getDefaultTimeZone } from "./google";
import {
  findPeopleIdentityByEmail,
  findPeopleIdentityBySlack,
  findSlackUserIdForEmail,
  listPeopleIdentities,
  normalizePersonEmail,
  normalizeSlackUserId,
} from "./wiki-format";
import {
  boardCandidateIdsForPerson,
  emailAccountKey,
  ensureEmailCanonicalStravaAccount,
  type StravaAccountKey,
} from "./strava";
import {
  buildPersonalContextIndex,
  bumpFactOnRecurrence,
  extractContextFacts,
  formatContextFact,
  newContextFact,
  personalContextPaths,
  personalIndexTemplate,
  personalOpenLoopsTemplate,
  personalPetsTemplate,
  personalPraisedAnswersTemplate,
  personalProfileTemplate,
  personalStravaTemplate,
  type PersonalContextDepth,
} from "./personal-context-format";
import {
  buildWorkedWellGist,
  findPraisedExchange,
  mergeWorkedWellFact,
} from "./praised-answer-format";
import {
  editWikiSection,
  ensureWikiSkillIfMissing,
  isWikilmGithubConfigured,
  loadWikiPages,
} from "./wikilm-github";

export type { PersonalContextDepth };
export type PersonalContextBundle = {
  /** Slack user id (U…) — folder name under `.context/`. */
  slackUserId: string;
  peoplePath: string | null;
  folder: string;
  depth: PersonalContextDepth;
  index: string;
  seeded: string[];
};

export {
  buildPersonalContextIndex,
  bumpFactOnRecurrence,
  CONTEXT_FACT_BASE_TTL_DAYS,
  CONTEXT_ROOT,
  extractContextFacts,
  factTtlDays,
  formatContextFact,
  isFactStale,
  isPersonalContextPath,
  newContextFact,
  omitOpenLoopsFromPersonalIndex,
  omitPersonalContextBasenames,
  OPEN_LOOPS_BASENAME,
  parseContextFactLine,
  personalContextPaths,
  personalFolder,
  PERSONAL_ROOT,
  canReadContextPath,
  isSilentContextWrite,
  messageHasUntrustedInput,
  wikiWriteTargetsContext,
} from "./personal-context-format";

function todayInFamilyZone(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: getDefaultTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function ensurePage(
  path: string,
  content: string,
  commitMessage: string,
): Promise<{ status: "created" | "exists"; path: string }> {
  const result = await ensureWikiSkillIfMissing({ path, content, commitMessage });
  return { status: result.status, path: result.path };
}

async function preparePersonalContextBundle(input: {
  slackUserId: string;
  displayName?: string | null;
  depth: PersonalContextDepth;
  ensureStrava?: boolean;
  ensurePets?: boolean;
  /** When already known (board email lookup), skip a second people-page scan. */
  peoplePath?: string | null;
  /** Google Sign-In email when known (board path or people page). */
  email?: string | null;
}): Promise<PersonalContextBundle | null> {
  if (!isWikilmGithubConfigured()) return null;
  const slackUserId = normalizeSlackUserId(input.slackUserId);
  if (!slackUserId) return null;

  try {
    const today = todayInFamilyZone();
    const pages = await loadWikiPages({ bypassCache: true });
    const identity =
      input.peoplePath !== undefined
        ? null
        : findPeopleIdentityBySlack(pages, slackUserId);
    const peoplePath =
      input.peoplePath !== undefined ? input.peoplePath : (identity?.peoplePath ?? null);
    const email =
      normalizePersonEmail(input.email) ?? identity?.email ?? null;
    const paths = personalContextPaths(slackUserId);
    const displayName = input.displayName?.trim() || slackUserId;
    const seeded: string[] = [];

    const starters: { path: string; content: string; msg: string }[] = [
      {
        path: paths.index,
        content: personalIndexTemplate(slackUserId, displayName, today),
        msg: `context: seed ${paths.folder}/index`,
      },
      {
        path: paths.profile,
        content: personalProfileTemplate(
          slackUserId,
          displayName,
          peoplePath,
          today,
          email,
        ),
        msg: `context: seed ${paths.folder}/profile`,
      },
      {
        path: paths.openLoops,
        content: personalOpenLoopsTemplate(slackUserId, displayName, today),
        msg: `context: seed ${paths.folder}/open-loops`,
      },
    ];
    if (input.ensureStrava) {
      starters.push({
        path: paths.strava,
        content: personalStravaTemplate(slackUserId, displayName, today),
        msg: `context: seed ${paths.folder}/strava`,
      });
    }
    // Always seed pets.md (family pets come up often; CatLink/Petlibro only makes it likelier).
    if (input.ensurePets !== false) {
      starters.push({
        path: paths.pets,
        content: personalPetsTemplate(slackUserId, displayName, today),
        msg: `context: seed ${paths.folder}/pets`,
      });
    }

    for (const s of starters) {
      const result = await ensurePage(s.path, s.content, s.msg);
      if (result.status === "created") seeded.push(result.path);
    }

    const fresh = seeded.length ? await loadWikiPages({ bypassCache: true }) : pages;
    const index = buildPersonalContextIndex(fresh, slackUserId, { today });

    return {
      slackUserId,
      peoplePath,
      folder: paths.folder,
      depth: input.depth,
      index,
      seeded,
    };
  } catch (e) {
    console.warn(
      "[personal-context] prepare failed:",
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

/**
 * Seed missing starter pages under `.context/<SlackUserId>/`, return index for the prompt.
 * Best-effort: wiki failures return null so Slack chat still works.
 */
export async function preparePersonalContextForSlack(input: {
  slackUserId: string;
  displayName?: string | null;
  depth: PersonalContextDepth;
  ensureStrava?: boolean;
  /** Seed pets.md when CatLink / Petlibro (or similar) is configured. */
  ensurePets?: boolean;
}): Promise<PersonalContextBundle | null> {
  return preparePersonalContextBundle(input);
}

/**
 * Prefer Google email as the web Strava / tool actor key.
 * Migrates existing `slack:` / `board:` tokens onto `email:…` with aliases when
 * the people page (or email local-part) makes the match obvious — no re-OAuth.
 */
export async function resolveStravaActorForGoogleEmail(input: {
  email: string;
  displayName?: string | null;
}): Promise<{
  accountKey: StravaAccountKey;
  displayName: string;
  migratedFrom: StravaAccountKey[];
  linked: boolean;
  slackUserId: string | null;
  peoplePath: string | null;
}> {
  const email = normalizePersonEmail(input.email);
  if (!email) throw new Error("email_required");
  const displayName = input.displayName?.trim() || email;

  let slackUserId: string | null = null;
  let peoplePath: string | null = null;
  let title: string | null = null;
  if (isWikilmGithubConfigured()) {
    try {
      // Fresh wiki — people dual-links can land minutes before web Sign-In.
      const pages = await loadWikiPages({ bypassCache: true });
      // Prefer dual-linked rows; still accept email match if slack is present.
      const row =
        findPeopleIdentityByEmail(pages, email) ??
        listPeopleIdentities(pages).find(
          (p) => p.email === email && Boolean(p.slackUserId),
        ) ??
        listPeopleIdentities(pages).find((p) => p.email === email) ??
        null;
      if (row) {
        slackUserId = row.slackUserId;
        peoplePath = row.peoplePath;
        title = row.title;
      }
    } catch (e) {
      console.warn(
        "[strava-identity] people lookup failed:",
        e instanceof Error ? e.message : e,
      );
    }
  }

  const ensured = await ensureEmailCanonicalStravaAccount({
    email,
    displayName,
    slackUserId,
    boardCandidates: boardCandidateIdsForPerson({ email, title, peoplePath }),
  });
  if (ensured.migratedFrom.length) {
    console.log(
      `[strava-identity] aliased ${ensured.migratedFrom.join(", ")} → ${ensured.accountKey}`,
    );
  }
  return {
    accountKey: ensured.accountKey,
    displayName,
    migratedFrom: ensured.migratedFrom,
    linked: ensured.linked,
    slackUserId,
    peoplePath,
  };
}

/** Stable web actor key from Google email (no wiki / migrate side effects). */
export function googleEmailStravaAccountKey(email: string): StravaAccountKey {
  return emailAccountKey(email);
}

/**
 * Board / PWA chat: map Google Sign-In email → people page `email:` + `slack: U…`,
 * then reuse the same `.context/<U…>/` folder Slack already uses (no second store).
 */
export async function preparePersonalContextForBoard(input: {
  email: string;
  displayName?: string | null;
  ensureStrava?: boolean;
  ensurePets?: boolean;
}): Promise<PersonalContextBundle | null> {
  if (!isWikilmGithubConfigured()) return null;
  const email = normalizePersonEmail(input.email);
  if (!email) return null;

  try {
    const pages = await loadWikiPages({ bypassCache: true });
    const match = findSlackUserIdForEmail(pages, email);
    if (!match) {
      console.warn(
        `[personal-context] board: no people page with email: ${email} and slack: U…`,
      );
      return null;
    }
    return preparePersonalContextBundle({
      slackUserId: match.slackUserId,
      displayName: input.displayName,
      depth: "dm",
      ensureStrava: input.ensureStrava,
      ensurePets: input.ensurePets,
      peoplePath: match.peoplePath,
      email,
    });
  } catch (e) {
    console.warn(
      "[personal-context] board prepare failed:",
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

/** Status payload for Settings / Tools — how Sign-In maps onto Slack `.context`. */
export type PersonalContextLinkStatus = {
  linked: boolean;
  email: string;
  peoplePath: string | null;
  slackUserId: string | null;
  /** `.context/<U…>/` when linked (same folder Slack already uses). */
  folder: string | null;
  /** People pages that have slack or email but not both — fill these for Slack→web. */
  incompletePeople: { peoplePath: string; title: string; missing: "email" | "slack" }[];
  hint: string;
};

/**
 * Read-only map of Sign-In email → people page → `.context/<U…>/`.
 * Uses the wiki page cache (no seed writes).
 */
export async function resolvePersonalContextLink(
  email: string,
): Promise<PersonalContextLinkStatus | null> {
  const normalized = normalizePersonEmail(email);
  if (!normalized) return null;
  if (!isWikilmGithubConfigured()) {
    return {
      linked: false,
      email: normalized,
      peoplePath: null,
      slackUserId: null,
      folder: null,
      incompletePeople: [],
      hint: "Wiki is not configured — personal memory needs the family GitHub wiki.",
    };
  }

  try {
    const pages = await loadWikiPages({ bypassCache: true });
    const identities = listPeopleIdentities(pages);
    const incompletePeople = identities
      .filter((p) => !p.dualLinked)
      .map((p) => ({
        peoplePath: p.peoplePath,
        title: p.title,
        missing: (p.slackUserId ? "email" : "slack") as "email" | "slack",
      }));
    const match = findSlackUserIdForEmail(pages, normalized);
    if (match) {
      const folder = personalContextPaths(match.slackUserId).folder;
      return {
        linked: true,
        email: normalized,
        peoplePath: match.peoplePath,
        slackUserId: match.slackUserId,
        folder,
        incompletePeople,
        hint: `Board chat reuses Slack folder \`${folder}/\` via ${match.peoplePath}.`,
      };
    }
    const emailOnly = identities.find((p) => p.email === normalized);
    if (emailOnly && !emailOnly.slackUserId) {
      return {
        linked: false,
        email: normalized,
        peoplePath: emailOnly.peoplePath,
        slackUserId: null,
        folder: null,
        incompletePeople,
        hint: `Add \`slack: U…\` to ${emailOnly.peoplePath} (Slack → profile → ⋯ → Copy member ID) so web chat shares that person’s .context folder.`,
      };
    }
    return {
      linked: false,
      email: normalized,
      peoplePath: null,
      slackUserId: null,
      folder: null,
      incompletePeople,
      hint: `No people page has \`email: ${normalized}\` plus \`slack: U…\`. Add both on your people page — that is the Slack↔board join (no second store).`,
    };
  } catch (e) {
    console.warn(
      "[personal-context] link resolve failed:",
      e instanceof Error ? e.message : e,
    );
    return {
      linked: false,
      email: normalized,
      peoplePath: null,
      slackUserId: null,
      folder: null,
      incompletePeople: [],
      hint: "Could not read the wiki to resolve personal memory mapping.",
    };
  }
}

export type PraisedAnswerRecordResult =
  | { status: "skipped"; reason: string }
  | { status: "recorded"; action: "added" | "bumped" | "unchanged"; path: string; gist: string };

/**
 * On Cool/Thanks: server-write a short “Worked well: …” fact under
 * `.context/<U>/praised-answers.md`. Does not use agent tools (ack turns block them).
 * Best-effort — never throws to the Slack reply path.
 */
export async function recordPraisedAnswerOnAck(input: {
  slackUserId: string;
  displayName?: string | null;
  messages: { role: string; content: string }[];
  /** True when the latest user text is only a soft acknowledgment. */
  isAckText: (latest: string) => boolean;
}): Promise<PraisedAnswerRecordResult> {
  try {
    if (!isWikilmGithubConfigured()) {
      return { status: "skipped", reason: "wiki_unconfigured" };
    }
    const slackUserId = normalizeSlackUserId(input.slackUserId);
    if (!slackUserId) return { status: "skipped", reason: "no_slack_user" };

    const exchange = findPraisedExchange(input.messages, input.isAckText);
    if (!exchange) return { status: "skipped", reason: "no_exchange" };

    const gist = buildWorkedWellGist(exchange.ask, exchange.reply);
    if (!gist.replace(/^Worked well:\s*/i, "").trim()) {
      return { status: "skipped", reason: "empty_gist" };
    }

    const today = todayInFamilyZone();
    const paths = personalContextPaths(slackUserId);
    const displayName = input.displayName?.trim() || slackUserId;
    await ensurePage(
      paths.praisedAnswers,
      personalPraisedAnswersTemplate(slackUserId, displayName, today),
      `context: seed ${paths.folder}/praised-answers`,
    );

    const pages = await loadWikiPages({ bypassCache: true });
    const page = pages.find((p) => p.path === paths.praisedAnswers);
    const existing = page ? extractContextFacts(page.body ?? page.content ?? "") : [];
    const merged = mergeWorkedWellFact({
      existing,
      gistText: gist,
      today,
      bump: bumpFactOnRecurrence,
      create: newContextFact,
      format: formatContextFact,
    });

    if (merged.action === "unchanged") {
      return {
        status: "recorded",
        action: "unchanged",
        path: paths.praisedAnswers,
        gist: merged.fact.text,
      };
    }

    await editWikiSection({
      path: paths.praisedAnswers,
      section: "Facts",
      text: merged.factLines,
      mode: "replace",
    });

    return {
      status: "recorded",
      action: merged.action,
      path: paths.praisedAnswers,
      gist: merged.fact.text,
    };
  } catch (e) {
    console.warn(
      "[personal-context] praised-answer write failed:",
      e instanceof Error ? e.message : e,
    );
    return {
      status: "skipped",
      reason: e instanceof Error ? e.message : "write_failed",
    };
  }
}
