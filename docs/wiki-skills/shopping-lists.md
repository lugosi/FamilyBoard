---
title: Shopping lists
summary: Named checklist lists (shopping, packing, trip prep) with optional Amazon links; local retail near Santa Monica CA
tags: [skill, shopping, packing, black-friday, amazon, local-retail]
---

# Shopping lists

## When to use

Someone asks to add items to a shopping, Black Friday, gift, wishlist, **packing**, or **trip bring-list**; wants an Amazon product/search link; or asks whether something is available **in-store near Santa Monica, CA** (West LA).

## Inputs

- Item name(s) (required for line items).
- Optional product URL the family already has (Amazon product page, store page, etc.).
- Optional target **list name** (e.g. `Shopping`, `Tahoe packing`) — family todos use `kind=list` with nested line items. Or a wiki page (e.g. `notes/black-friday.md`).
- Optional store preference for local checks (Target, Best Buy, Apple, Costco, Whole Foods, REI, …).

## Steps — add with Amazon offer

1. Only add when the user explicitly asks (never from casual mention). Prefer a **named checklist list** on the shared todos (`add_todo` with `shopping: true` and/or `list: "Shopping"` / `list: "Tahoe packing"`, optional `items[]` for bulk). Never create one top-level todo per grocery or packing item. If they named a wiki shopping page instead, `search_wiki` / `read_wiki_page` it and append a checklist line with `edit_wiki_section` (mode append).
2. Pass `url` when they already gave one. Prefer a specific product URL over a search URL.
3. If **no URL** was provided (shopping / gift / Black Friday):
   - Still add the line item on the list.
   - Offer an Amazon product search link. Prefer the `suggestedAmazonSearchUrl` / quick-action chips returned by `add_todo` when `shopping: true`. Otherwise build `https://www.amazon.com/s?k=<urlencoded item name>`.
   - If they accept, call `update_todo` with that `url` **and** `itemId` (list id + item id from the tool response), or rewrite a wiki line as `[Item name](url)`.
   - If they decline or say skip, leave the item without a link.
4. Never invent ASINs, prices, deal percentages, or stock counts.

## Steps — packing / trip prep

1. Use a named list (`list: "Tahoe packing"` or `kind: list` with `title` + `items[]`).
2. Check items off in the Todos UI with one tap (no Complete confirm per item). Completing the whole list still uses confirm.

## Steps — local retail near Santa Monica

1. When asked if something is available locally / nearby / in-store (Santa Monica, West LA, “near us”):
   - Call `search_web` with queries like `"<item> in stock near Santa Monica CA"` or `"<item> Target Santa Monica"` / Best Buy / Apple / Costco / etc.
2. Prefer `fetch_url` on concrete public store locator or product pages from those results. Do not invent page contents if fetch fails or is truncated.
3. Report: store name, neighborhood or rough distance when known, and whether stock looks **confirmed** vs **unclear**.
4. Offer Amazon **and** local options together when helpful.
5. Do not claim guaranteed shelf stock from a vague search snippet — say when it is uncertain and share the link so they can verify.

## Notes

- Home area for local checks: **Santa Monica, CA** (and nearby West LA).
- Checklist lists and item URLs live on `todos/list.md` (`kind=list` + nested `- [ ]` lines with `url=` in the HTML meta comment).
- The board seeds this file automatically when the wiki is configured (or via **Add skill to wiki** in AI Tools). Do not hand-copy unless you are editing offline.
- Prefer this wiki page when present; the board also injects a built-in copy of this skill.
