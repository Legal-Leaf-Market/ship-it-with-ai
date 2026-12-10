# Ship It With AI

**Built in the Midwest. Ship it with AI.**

Jake Kennedy's site for websites, booking tools and accounting workflows for small businesses, plus hands-on AI workshops, talks and one-on-one consulting.

- Live: Netlify, deployed automatically from `main`
- Site files: `public/`
- Booking requests: Netlify dashboard > Forms > `booking` (live books demo call requests land there too, with "Live books demo call" in "What do you need?")
- Rules for editing, including where the motto lives: see `CLAUDE.md`
- The internal sample playbook is gated at `/admin/<key>/playbook`; its source is outside `public/` and contains synthetic examples only.

The editorial library lives in `public/articles/index.html`. After editing its
embedded article data, run `node scripts/build-article-previews.mjs` to
regenerate the nine static article pages, then run `node scripts/check-site.mjs`.
The studio accepts `#slug` and `?article=slug` reader links. LinkedIn shares use
the corresponding `/articles/slug/` page so its crawler can read article-specific
Open Graph metadata; URL fragments are not sent to servers. Article topic links
carry `?topic=slug` into the projection dashboard and project brief, where the
matching context is shown and the brief gets a suggested starting point.
