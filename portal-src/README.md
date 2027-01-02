# Team portal (bluepanthers.in/portal/)

A login page where the team sees where we are on contract manufacturing, raw materials and
plant equipment. It reads the tracker Google Sheets by itself: edit a sheet, and the portal
shows the change at the next refresh (GitHub can take several hours; a push or "Run workflow" on the Actions page does it at once). Nobody needs to publish anything for that.

The repository is public, so everything committed here is either generic code or encrypted.

## How it works
- `portal/index.html` is the page. It holds no data.
- `portal/keys.json` holds the logins: the team key, locked once per person with their password.
- `portal/data.json` holds the status, encrypted so only the team key opens it.
- `.github/workflows/portal-refresh.yml` asks GitHub to run it every 5 minutes (GitHub runs
  scheduled jobs less often when it is busy; "Run workflow" on the Actions tab runs it at once). It signs in to Google with
  read-only access (keyless, through Workload Identity Federation), runs `refresh.mjs` to read
  the sheets and rebuild `data.json`, and when something changed commits it and asks Render to
  deploy. It never needs a password.
- Sheet ids live in the `PORTAL_SHEETS` repository secret: `{"cm": "...", "rm": "...", "eq": "...", "hlt": "...", "fda": "..."}` (`fda` is optional: without it the revenue vertical is simply hidden).
  Renaming a sheet or moving it to another folder is fine; ids do not change. If a sheet is
  replaced by a new file, update the secret and share the new file (view only) with the
  service account the workflow uses.

## Logins
Who has a login is listed in `portal-src/members.json` (on your computer only, never committed):
`[{"name": "Jainendra", "email": "..."}]`. Then, in the website folder:

| To | Run |
|---|---|
| Set up logins the first time, or add people | `node portal-src/setup-logins.mjs` |
| Give someone a new password | `node portal-src/setup-logins.mjs --reset their@email` |
| Remove someone | delete their line in members.json, then `node portal-src/setup-logins.mjs` |

Passwords are typed in the terminal (hidden) or made for you and shown once; send each person
theirs privately. Then commit and push `portal/keys.json`. Removing someone makes a new team key,
so everyone left types a password again (their current one is fine) and removed logins stop
working once the refresh runs.

## Customer portal (bluepanthers.in/customer/)
A separate page for a customer, with its own key, logins and data file. A customer login cannot open the
team's data: `customer/data.json` never contains it.

- **What it shows**: Home, Meetings, Weekly updates (Tuesday to Monday, past weeks included), Raw materials and Contract
  manufacturing. Only the raw material and contract manufacturer trackers are read; the cost tabs and all other trackers are not.
- **The history** comes from the tab `Portal log` in each of the two trackers, one line per event, with the columns
  `Date | Company | Material | Type | Update | Link`. Company and Material are spelled as in the main tab.
  Types: Enquiry sent, Follow-up sent, Reply received, Quote received, Trial quote received (a price for a trial only), COA received, Sample, Meeting, Agreement, Trial, Milestone,
  Closed, Not reached, Planned (still to come), Week summary (one or two sentences, dated any day of that week),
  Quotation sheet and COA folder (their address goes in Link). A line without a known type or a date is left out, and the Action log says how many.
  Link takes only Google Drive or Docs addresses.
- **Other lines in the same tab**: `Open point` (Company and Material as in the main tab; shown in that company's details, and taken off
  when its type becomes `Open point closed`), `Assessment` (shown instead of our own remark on that company), `Requirement` (the
  customer's limits for a Material), `Contact` (Company = name, Update = role, Link = email address).
  `Exchange rate` (Date = date of the rate, Update = `₹1 = CA$0.01547; US$1 = CA$1.4347`): every price is then also shown in Canadian
  dollars, and US dollar quotes in rupees too. Add a newer line, or change this one, to update the rate; no commit needed.
  `Step`, `Customer action` and `Our action` are for the team only and are never published.
- **Meetings** come from the tab `Meetings` in the contract manufacturer tracker, one row per meeting the customer takes part in:
  `Date | Start (IST) | End (IST) | With | Topic | Join link | Status`. Times are India time; an end before the start is the next day.
  Status: Confirmed, To be confirmed or Cancelled. The page shows India time and the customer's own (`zone` in the config), and moves a
  meeting to the past list when it ends. Join links: Google Meet, Teams or Zoom only. Leave out meetings the customer is not part of.
- **Counts** have one definition, set in `portal-src/customer.mjs`: contacted = an enquiry reached the company, closed ones included;
  replied = they answered at least once; quoted = they gave a price.
- **Switches** in `portal-src/customer.config.json`, `true` or `false`; commit and push to apply:
  `showPrices` (prices and document links), `showNotes` (contacts, our assessment), `showWorkingNotes` (the raw notes from the tracker),
  `showTrackers` (links to the two trackers; the reader also needs access in Google Drive).
- **Notes held back**: a `Portal log` line of type `Hold words` lists words, separated by commas. A working note with one of
  them is not published until the line is changed. `node portal-src/refresh.mjs --fixture sheets-copy.json --held` lists those notes.
- **What the file may contain** is an allow-list in `portal-src/customer.mjs`. A check before every publish stops it if anything else appears.
- **Optional tracker columns** (add them to the Manufacturers or Suppliers tab if wanted): `Customer note`, one line shown to
  the customer as typed; `Customer view`, type `Hide` to keep a row out.
- **Logins**: list people in `portal-src/customer-members.json` (never committed), as `[{"name": "Full Name · Company", "email": "..."}]`.
  Run `node portal-src/setup-logins.mjs --customer`, then commit and push `customer/keys.json`. `--reset`, removing people and
  `--new-key` work as above. Old versions of `keys.json` and `data.json` stay in the public git history, so choose a strong password from the start:
  a later change does not protect data already published.
- **Another customer, same page and address**: each customer has its own key, and a login opens only that customer's data. The number of
  customers and their ids are public, so use a neutral id such as `c2`, never a name.
  1. Copy the two trackers for the new customer, empty the rows, and share them with the service account like the others.
  2. Add their ids to the `PORTAL_SHEETS` secret, for example `"c2_cm"` and `"c2_rm"`.
  3. In `customer.config.json` add `"others": [{"id": "c2", "cm": "c2_cm", "rm": "c2_rm", "showPrices": true, "showNotes": true,
     "zone": {"id": "America/Toronto", "name": "Toronto"}}]`.
  4. In `customer-members.json` add the person with `"customer": "c2"`, then run `node portal-src/setup-logins.mjs --customer c2`.
  5. Commit and push `customer/keys.json` and `portal-src/customer.config.json`.
- **Check what the customer would see**: `node portal-src/refresh.mjs --fixture sheets-copy.json --print-customer`
  (add `--customer c2` for another customer).

## What the page reads from each sheet
- Contract manufacturer tracker, tab Manufacturers: Tier (1 smaller toll dryers, 2 trials, 3 production-scale plants across India; shown production-scale first),
  Company, Location, Dryer capacity, Certifications, Stage, Next action, Due, Owner, Notes.
  Tab Dryer sizing gives the small-batch note.
- Raw material tracker, tab Suppliers: Material, Supplier, Location, Type, Certifications,
  Indicative price, Quoted price, Spec fit, Stage, Next action, Due, Owner, Notes.
  Tabs Spec limits and Requirement & cost give the spec table and cost lines.
- Equipment quotation tracker, tab Suppliers & RFQ: Pkg, Supplier, City, RFQ sent, Follow-up,
  Quote received, Price ex-GST, Phase 1 price, Status, Remarks. Tab Equipment List gives the budget.
  Due dates are worked out: the "reply by" date in Remarks, else 7 days after the last contact;
  drafts not yet sent are due now. Add a "Next follow-up" or "Next action" column to set them yourself.
- High level tracker, tabs Quotes in hand (equipment rows) and Key dates.
- FDA exporter outreach tracker (vertical 4, revenue), tab Exporters: Company, Product for U.S., Contact, Stage, Needs,
  Last contact, Next action, Due, Owner, Notes.

## Timesheet tab
- Read only: hours by week and daily entries, from the tabs `Timesheet` and `Weekly summary` of the timesheet. Rates, amounts and
  suggested hours are not published here.
- Its address is in the overview tracker, tab `Portal sources` (`Key | Link`, key `time`). Share the timesheet, view only, with the
  service account; until then the tab is hidden.

## Daily progress tab
- Emails sent, replies received and quotes per day are rebuilt on every refresh from dates already in
  the sheets: the RFQ sent / Follow-up / Quote received columns, and notes written as
  "27 Nov: follow-up sent", "27 Nov: offer received" or "Enquiry sent 25 Nov". Notes without a date
  are not counted, so keep writing the date first.
- The stage-by-date charts need one snapshot per day, which the sheets cannot give afterwards. Each
  refresh that finds a change saves today's stage counts to `portal/history.json`, encrypted for the
  team like `data.json`. Making a new team key (removing someone) leaves older snapshots unreadable;
  the charts then start again from that day.

Columns are found by their header names, so moving or adding columns is fine; renaming a header
or a tab above stops that part from showing.

## Test locally
`node portal-src/refresh.mjs --fixture sheets.json --print` builds the status from a saved copy of
the sheets without Google. Preview: `python3 -m http.server 8000`, open http://localhost:8000/portal/.
