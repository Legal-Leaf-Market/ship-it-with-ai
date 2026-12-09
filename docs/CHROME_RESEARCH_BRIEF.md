# Research brief for Claude in Chrome: migration leads

**Who this is for:** Claude in Chrome, working in Jake's own browser.
**What it's for:** Jake calls these leads and partners from the internal lead playbook
(`/admin/<key>/playbook`). Find everything public that helps him start a conversation
about a QuickBooks migration, and give each lead a 1 to 5 star rating backed by evidence.
**What to hand back:** one results block per lead in the format at the bottom. Jake
pastes the whole thing into a coding session, which updates
`content/playbook/ship-playbook.html` and rebuilds it with `node scripts/build-playbook.mjs`.

## Who we are (so you know what's worth finding)

Ship It With AI, Jake Kennedy, Columbus, Indiana. Jake builds lightweight, verifiable
workflow tools and Chrome overlays that bridge the messy edge work during an accounting
or ERP migration: tie-out scripts, portals, consolidated reporting, historical cleanup.

- **Direct operating companies:** moving off QuickBooks onto NetSuite, Sage Intacct or a
  similar ERP, with a Controller, Senior Accountant or ERP implementer being hired.
- **Channel partners:** fractional CFOs, niche CAS practices, independent ERP migration
  consultants and staffing desks that need an on-call engineering bench.
- **Not a fit:** companies buying a full ERP package from us. We do the edge work only.

## Rules (read before you start)

1. **Research only. Contact nobody.** Do not send email, submit contact forms,
   message anyone, comment, apply to a job, sign up or buy anything. Jake makes every
   contact himself.
2. **Public pages only.** Don't log in anywhere, don't get around paywalls, and
   don't scrape a whole site. Read the pages a person would read.
3. **Cite everything.** Every fact gets the URL you read it on. If a page says it,
   quote the exact words. If you're inferring, say "inferred" and why.
4. **Never invent.** No guessed names, phone numbers, emails, dates or budgets. A
   blank with "not found" beats a plausible guess, because Jake will say it out
   loud on the phone.
5. **Check the post is still live.** Job posts expire. Report the posted date and
   whether the listing is still open.
6. **No em dashes in anything you write.** Use a comma, period, colon or parentheses.
7. **Time box:** about 15 minutes per lead. Go deeper on the 4 and 5 star leads.

## What to find for every lead

1. **The migration signal.** Which systems (from and to), which job post or page, and
   the exact wording about chart of accounts, opening balances, multi-entity,
   intercompany, job costing or audit prep.
2. **Who decides.** The CEO, CFO, Controller, Head of Finance, Operating Partner or
   practice lead: name and title as published, and their public LinkedIn page.
3. **Size and structure.** Revenue or headcount clues, number of legal entities,
   industry, location, funding or ownership (for example PE-backed).
4. **Who is already helping.** An implementation partner named in the post (for example
   NetSuite Professional Services), a staffing desk, or a fractional CFO.
5. **Front-end seams.** With the BuiltWith extension or Wappalyzer free tier, note
   disconnected e-commerce, booking or payment portals.
6. **Ways in.** The matching article on
   `https://shipitwithai.heartofcolumbus.shop/articles/` and the project brief link
   `https://shipitwithai.heartofcolumbus.shop/?topic=<slug>#project-brief`.
7. **The best opening line.** One specific, true sentence Jake can open the call with,
   taken from what you found.

## Star rating (1 to 5, with evidence)

- **5:** The migration is named in a live post and the buyer is a direct operator or a
  dedicated migration channel.
- **4:** A clear migration or implementation signal with a smaller or indirect fit.
- **3:** A plausible fit; the page suggests a need but names no migration.
- **2:** Real contact, no sign of need yet.
- **1:** Long shot.

Say which line of evidence earned the rating.

## Where to look

- Greenhouse, Lever, Ashby, Built In, Indeed and LinkedIn Jobs. Weekly Boolean searches:
  `"QuickBooks to NetSuite"`, `"QuickBooks" "Sage Intacct" "implementation"`,
  `"chart of accounts" "opening balances"`, `"Interim Controller" "multi-entity"`
- State business registries (for example Indiana INBiz) for new multi-LLC filings
- Google Maps: regional operators with 50+ reviews and 4.5+ stars
- Partner sites: fractional CFO firms, CAS practices, ERP migration consultants, staffing desks
- LinkedIn public pages for the named contacts (don't log in to see more)

## Results block (one per lead)

```
LEAD: <name as in the playbook>
STARS: <1 to 5>
WHY THIS RATING: <the evidence, with URLs>
SIGNAL: <systems, post URL, posted date, still open? yes/no, quoted wording>
DECISION-MAKER: <name, title, public LinkedIn URL, or "not found">
SIZE AND ENTITIES: <facts with URLs, or "not found">
ALREADY HELPING: <named partner or "none found">
FRONT-END SEAMS: <what BuiltWith or Wappalyzer showed, or "not checked">
MATCHING ASSET: <article URL and project brief link>
OPENING LINE: <one true sentence>
PHONE / EMAIL AS PUBLISHED: <or "not found">
```
