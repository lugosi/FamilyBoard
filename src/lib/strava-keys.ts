/**
 * Pure Strava account-key helpers (no I/O) for Node unit tests and strava.ts.
 */

export type StravaAccountKey = `slack:${string}` | `board:${string}` | `email:${string}`;

export type StravaStoredAccount = {
  accountKey: StravaAccountKey;
  displayName: string;
  athleteId?: number;
  athleteName?: string;
  refresh_token: string;
  access_token?: string;
  expires_at?: number;
  scope?: string;
  updatedAt: number;
};

export type StravaAccountStore = {
  accounts: Record<string, StravaStoredAccount>;
  aliases?: Record<string, string>;
};

function normalizePersonEmail(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const email = raw.trim().toLowerCase().replace(/^mailto:/i, "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function normalizeBoardMemberId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function boardAccountKey(memberId: string): StravaAccountKey {
  const id = normalizeBoardMemberId(memberId);
  if (!id) throw new Error("member_required");
  return `board:${id}`;
}

export function slackAccountKey(slackUserId: string): StravaAccountKey {
  // Match wiki `slack: U…` normalization so aliases hit the stored key.
  const id = slackUserId.trim().toUpperCase().replace(/^<@/, "").replace(/>$/, "");
  if (!id || !/^U[A-Z0-9]+$/.test(id)) throw new Error("slack_user_required");
  return `slack:${id}`;
}

/** Find an account/alias key that matches ignoring slack-id case. */
export function findStoreKeyIgnoreCase(
  keys: Iterable<string>,
  want: string,
): string | null {
  const target = want.trim().toLowerCase();
  if (!target) return null;
  for (const key of keys) {
    if (key.toLowerCase() === target) return key;
  }
  return null;
}

/** Canonical web Strava key from a Google Sign-In email. */
export function emailAccountKey(email: string): StravaAccountKey {
  const normalized = normalizePersonEmail(email);
  if (!normalized) throw new Error("email_required");
  return `email:${normalized}`;
}

/**
 * Likely legacy `board:` slugs for a person (email local-part, people title, path basename).
 * Used only to find existing tokens — never invents new OAuth links.
 */
export function boardCandidateIdsForPerson(input: {
  email: string;
  title?: string | null;
  peoplePath?: string | null;
}): string[] {
  const out: string[] = [];
  const email = normalizePersonEmail(input.email);
  if (email) {
    const local = email.split("@")[0] || "";
    const id = normalizeBoardMemberId(local);
    if (id) out.push(id);
  }
  if (input.title) {
    const id = normalizeBoardMemberId(input.title);
    if (id) out.push(id);
  }
  if (input.peoplePath) {
    const base = input.peoplePath.split("/").pop()?.replace(/\.md$/i, "") ?? "";
    const id = normalizeBoardMemberId(base);
    if (id) out.push(id);
  }
  return [...new Set(out)];
}

export function parseAccountKey(raw: string | null | undefined): StravaAccountKey | null {
  if (!raw || typeof raw !== "string") return null;
  const v = raw.trim();
  if (v.startsWith("slack:") && v.length > 6) {
    try {
      return slackAccountKey(v.slice(6));
    } catch {
      return null;
    }
  }
  if (v.startsWith("board:") && v.length > 6) {
    const id = normalizeBoardMemberId(v.slice(6));
    return id ? (`board:${id}` as StravaAccountKey) : null;
  }
  if (v.startsWith("email:") && v.length > 6) {
    const email = normalizePersonEmail(v.slice(6));
    return email ? (`email:${email}` as StravaAccountKey) : null;
  }
  const email = normalizePersonEmail(v);
  if (email) return `email:${email}` as StravaAccountKey;
  return null;
}

export function followAliases(
  store: StravaAccountStore,
  accountKey: string,
): StravaAccountKey {
  let cur = accountKey;
  const seen = new Set<string>();
  while (store.aliases?.[cur] && !seen.has(cur)) {
    seen.add(cur);
    cur = store.aliases[cur]!;
  }
  return cur as StravaAccountKey;
}

/**
 * Make `email:<google>` the primary key when legacy slack:/board: tokens exist.
 * Mutates `store` in place; returns which secondary keys were migrated.
 */
export function applyEmailCanonicalMigration(
  store: StravaAccountStore,
  input: {
    email: string;
    displayName?: string;
    slackUserId?: string | null;
    boardCandidates?: string[];
  },
): { accountKey: StravaAccountKey; migratedFrom: StravaAccountKey[]; linked: boolean } {
  const emailKey = emailAccountKey(input.email);
  const migratedFrom: StravaAccountKey[] = [];
  store.aliases = store.aliases ?? {};

  const candidates: StravaAccountKey[] = [];
  if (input.slackUserId?.trim()) {
    try {
      candidates.push(slackAccountKey(input.slackUserId));
    } catch {
      /* ignore */
    }
  }
  for (const id of input.boardCandidates ?? []) {
    try {
      candidates.push(boardAccountKey(id));
    } catch {
      /* ignore */
    }
  }

  // Legacy stores may have kept Slack's original casing; remap onto the
  // normalized candidate so followAliases / migrate still find the tokens.
  const knownKeys = [
    ...Object.keys(store.accounts),
    ...Object.keys(store.aliases ?? {}),
  ];
  for (const cand of [...candidates]) {
    const existing = findStoreKeyIgnoreCase(knownKeys, cand);
    if (existing && existing !== cand) {
      if (store.accounts[existing] && !store.accounts[cand]) {
        store.accounts[cand] = {
          ...store.accounts[existing]!,
          accountKey: cand,
        };
        delete store.accounts[existing];
      }
      if (store.aliases?.[existing]) {
        store.aliases[cand] = store.aliases[existing]!;
        delete store.aliases[existing];
      }
      if (existing.startsWith("slack:") && cand.startsWith("slack:")) {
        store.aliases = store.aliases ?? {};
        store.aliases[existing] = cand;
      }
    }
  }

  const emailPrimary = followAliases(store, emailKey);
  let primary = emailPrimary;
  let account = store.accounts[emailPrimary] ?? null;

  if (!account) {
    for (const cand of candidates) {
      const candPrimary = followAliases(store, cand);
      const hitKey =
        store.accounts[candPrimary]
          ? candPrimary
          : findStoreKeyIgnoreCase(Object.keys(store.accounts), candPrimary);
      const hit = hitKey ? store.accounts[hitKey] : null;
      if (!hit || !hitKey) continue;
      store.accounts[emailKey] = {
        ...hit,
        accountKey: emailKey,
        displayName: input.displayName?.trim() || hit.displayName,
        updatedAt: Date.now(),
      };
      if (hitKey !== emailKey) delete store.accounts[hitKey];
      if (candPrimary !== emailKey) {
        store.aliases[candPrimary] = emailKey;
        migratedFrom.push(candPrimary);
      }
      if (hitKey !== candPrimary && hitKey !== emailKey) {
        store.aliases[hitKey] = emailKey;
        if (!migratedFrom.includes(hitKey as StravaAccountKey)) {
          migratedFrom.push(hitKey as StravaAccountKey);
        }
      }
      if (cand !== candPrimary && cand !== emailKey) {
        store.aliases[cand] = emailKey;
        if (!migratedFrom.includes(cand)) migratedFrom.push(cand);
      }
      primary = emailKey;
      account = store.accounts[emailKey]!;
      break;
    }
  }

  if (account) {
    for (const cand of candidates) {
      const candPrimary = followAliases(store, cand);
      if (candPrimary === primary || candPrimary === emailKey) {
        if (cand !== emailKey) store.aliases[cand] = emailKey;
        continue;
      }
      if (store.accounts[candPrimary]) {
        delete store.accounts[candPrimary];
        migratedFrom.push(candPrimary);
      }
      store.aliases[cand] = emailKey;
      if (candPrimary !== cand) store.aliases[candPrimary] = emailKey;
    }
    if (primary !== emailKey && store.accounts[primary]) {
      store.accounts[emailKey] = {
        ...store.accounts[primary]!,
        accountKey: emailKey,
        displayName: input.displayName?.trim() || store.accounts[primary]!.displayName,
        updatedAt: Date.now(),
      };
      delete store.accounts[primary];
      store.aliases[primary] = emailKey;
      migratedFrom.push(primary);
    }
  }

  delete store.aliases[emailKey];
  if (Object.keys(store.aliases).length === 0) delete store.aliases;

  const linked = Boolean(
    store.accounts[followAliases(store, emailKey)]?.refresh_token,
  );
  return { accountKey: emailKey, migratedFrom, linked };
}
