# Noticebook

[Open the document planner](https://aayushpoudel877-collab.github.io/patchatlas/)

Paste a notice, inspect the sentence behind each proposed date, edit the calendar title and date, then select the entries to export as an all-day iCalendar file. All processing happens in the browser.

The first release handles pasted text with explicit Gregorian dates in ISO or English month formats. Time-of-day scheduling, document uploads, Bikram Sambat conversion and relative deadlines are future work. Calendar entries need human review, especially where a notice mentions historical dates.

## Development

Serve the site with `python -m http.server 8000 --directory site`. Run `node --test tests/planner.test.cjs`. The publishing workflow tests the date parser and calendar output before deploying the static site.

## Product direction

The next milestones are document import with source-page citations, support for Nepali notices and calendars, then a household review queue that tracks revised deadlines. Evaluate extraction against consented, annotated notices before expanding automatic suggestions. The current release uses deterministic extraction.
