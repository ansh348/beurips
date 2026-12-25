# BeurIPS — academic conference management

An implementation of the CS 353 (Fall 2026) Group 15 Design Report: researchers propose and run
conferences, submit papers, bid, review, rebut, discuss and decide, and the system keeps a
reviewer track record that decides who can sit on future committees.

It follows Section 5 of the report:

| Layer | What |
|---|---|
| Database | MySQL 8: the tables of Section 2, the views, triggers and named CHECK constraints of Section 4 (`db/`) |
| API | ASP.NET Core 8 Web API in C#, **raw parameterised SQL** through MySqlConnector, no ORM (`server/BeurIPS.Api`) |
| Security | bcrypt password hashes, JWT sessions, a role check on every request (administrator, chair, area chair, reviewer, author) |
| UI | React + TypeScript single-page app (`web/`), built into the API's `wwwroot`, so one process serves everything. It follows OpenReview's layout, URLs and wording (see below) |
| Data | a mock-data script with 14 users and 5 conferences in every phase (`db/04_seed.sql`) |

## Running it

You need the **.NET 8 SDK**, **Node 18+** and **MySQL 8**.

```powershell
# 1. A database on port 3307 — either a private MySQL instance kept in .mysql/ (uses the installed MySQL 8 binaries):
.\scripts\db-local.ps1            # start it   (.\scripts\db-local.ps1 -Stop to stop it)
.\scripts\db-reset.ps1            # create the schema, views, triggers and demo data
#    ...or Docker, which loads db/*.sql by itself on first start:
docker compose up -d

# 2. The web app, built into the API's wwwroot
cd web; npm install; npm run build; cd ..

# 3. The API, which also serves the app
cd server\BeurIPS.Api; dotnet run --launch-profile http
```

Open <http://localhost:5080>. For frontend work, `npm run dev` in `web/` serves the app with hot
reload on <http://localhost:5173> and forwards `/api` to the running API.

To use a different MySQL server, change `ConnectionStrings:Default` in
`server/BeurIPS.Api/appsettings.json`, and set `BEURIPS_DB_HOST`, `BEURIPS_DB_PORT`, `BEURIPS_DB_USER`,
`BEURIPS_DB_PASSWORD` for `db-reset.ps1`. The demo dates are relative to the moment you load the seed,
so `db-reset.ps1` also brings the deadlines back to the present.

An existing database gets new views and triggers from `.\scripts\db-upgrade.ps1`, which keeps its data.

### Demo accounts

Every password is `beurips123`, and the login page lets you log in with one click.

| Account | Role in the demo |
|---|---|
| admin@beurips.dev | administrator |
| elif@beurips.dev | program chair of BeurIPS 2026, BeurIPS 2027 and BilDB 2027 |
| lena@beurips.dev | area chair (BilDB 2027, BeurIPS 2026) |
| ayse@beurips.dev | reviewer and area chair, with a pending invitation |
| can@beurips.dev | reviewer (a Top Reviewer), area chair of BeurIPS 2027 |
| sofia@beurips.dev | author, with papers in every phase |
| zeynep@beurips.dev | reviewer; proposed TurkHCI 2027, still waiting for approval |
| omar@beurips.dev | reviewer, author, chair of IMLD 2027 |

The five conferences: **BeurIPS 2026** (program published, decisions out), **BilDB 2027** (reviewing),
**BeurIPS 2027** and **IMLD 2027** (open for submissions), **TurkHCI 2027** (proposed, waiting for an
administrator).

## Pages: laid out like OpenReview

Teachers and TAs already know OpenReview, so the app uses its layout, colours, URLs and wording. It keeps
its own name and is not affiliated with OpenReview.

| URL | Page |
|---|---|
| `/` | Your Active Consoles, Active Venues, Open for Submissions, All Venues |
| `/group?id=3` | A venue's homepage: header, deadlines, the submission button, tabs Accept (Oral/Spotlight/Poster), Program, Venue Information, Your Consoles |
| `/group?id=3/Program_Chairs` | Program Chairs Console: Overview, Paper Status, Paper Assignments, Reviewer & Area Chair Status, Program, Venue Configuration |
| `/group?id=3/Area_Chairs` | Area Chair Console: assigned papers with review progress, meta-review and review-rating tasks |
| `/group?id=3/Reviewers` | Reviewer Console: assigned papers, your ratings, reviewer tasks |
| `/group?id=3/Authors` | Author Console: your submissions, reviews available, status |
| `/forum?id=7` | A paper's forum: the submission, then its replies as threaded notes (Official Review, Rebuttal, Official Comment, Meta Review, Decision, Review Rating), each showing its readers, with a filter bar and inline note editors |
| `/invitation?id=3/Reviewers/-/Bid` | Reviewer bidding, with tabs per bid level and conflict declarations |
| `/tasks` | Every pending task by venue, with due dates; committee invitations are accepted here |
| `/profile?id=4`, `/profile/edit` | Profile with the reviewing record (X15); names, links, expertise, publications, password |
| `/search?term=...` | Venues, published papers (and your own) and people |
| `/venues`, `/venue-request`, `/top-reviewers`, `/admin` | All venues with the A1 filters, Host a Venue, Top Reviewers (X16), Administrator Panel with the reports |
| `/proceedings` | Accepted papers and programs of the published conferences, open to guests |

The forum (`GET /papers/{id}/forum`, `Endpoints/ForumEndpoints.cs`) sends each person only the notes
their role may read. A reviewer sees the other reviews once their own is submitted. Authors see the
reviews from the rebuttal phase on, through the view `author_visible_review`, and never see the
discussion. Comments are signed by role, and names go only to the chairs. The decision stays hidden
until it is released.

## Live demo

**https://web-production-8fdba510.up.railway.app**, with the demo accounts above.

It runs on Railway as two services: `web` is the `Dockerfile` in this folder, which builds the React app
into the API and serves both, and `MySQL` is a MySQL 8 database. `web` reads two variables,
`ConnectionStrings__Default` (pointing at the MySQL service over Railway's private network) and
`Jwt__Key`. Uploaded PDFs go to a volume mounted at `/app/storage`.

To redeploy after a change: `railway up --service web`. The API adds new views and triggers to the
database when it starts (`Infrastructure/DbUpdate.cs`). If an existing one changed, run
`scripts/db-upgrade.ps1` against the MySQL service first. To reload the demo data, open a TCP proxy on
the MySQL service and run `db/*.sql` against it in order, as `scripts/db-reset.ps1` does locally.

## Testing

```powershell
node scripts/e2e.mjs        # the API must be running
```

It takes a new conference through every phase over HTTP: registration, proposal and approval,
committee invitations (the eligibility trigger), submission with a PDF, bidding, conflict detection,
assignment, reviews, the rebuttal, discussion, quality ratings, meta-review, decision, release,
camera-ready, the program and the track record. It runs **134 checks**, including the refusals: the
CHECK constraints, the triggers, double-blind anonymity, deadlines and permissions, and who may read
which note of a paper's forum in each phase. A second conference covers the decision rules, a chair with a
paper of their own, camera-ready removal, parallel sessions, the reports and guest access. It creates its own
users with unique names, so it can run again and again against the demo data; `db-reset.ps1` clears them.

## Where the report lives in the code

The footer has a switch, **Show the Design Report's query labels**, that marks each part of a page with
the query from Section 3 behind it (A2, B10, D3...), like the report's wireframes.

| Report | Code |
|---|---|
| 2 Tables | `db/01_schema.sql` |
| 4.1 Views: `reviewer_load`, `auto_conflict`, `author_visible_review`, `researcher_track_record` | `db/02_views.sql`, which adds `paper_score_summary`, `track_statistics`, `reviewer_workload` and `parallel_presentation` |
| 4.2 Triggers: `assigns_check`, `review_update_avg`, `invites_check_eligibility`, `invites_join_committee` | `db/03_triggers.sql`, which adds `paper_decision_check`, `conference_drop_unfinished` and `session_room_free` |
| 4.3 Constraints | named CHECKs in `db/01_schema.sql`; their messages in `Infrastructure/Errors.cs` |
| 3.1 REG-1…4, LOG-1…2 (registration, login) | `Endpoints/AccountEndpoints.cs` · `pages/Register.tsx`, `Login.tsx`, `Home.tsx` |
| ADM-1, conference approval, X5–X7 publication verification | `Endpoints/AdminEndpoints.cs` · `pages/Admin.tsx` |
| 3.2.1 A1–A4 browsing conferences | `Endpoints/ConferenceEndpoints.cs` · `pages/Conferences.tsx` (`/venues`), `Group.tsx` (venue page) |
| 3.2.2 B1–B16 submitting and managing papers (B5–B9 in one transaction) | `Endpoints/PaperEndpoints.cs` · `pages/SubmitPaper.tsx`, `Group.tsx` (Author Console), `Forum.tsx` (Revision, Withdrawal, Camera Ready) |
| 3.2.3 C1–C7 bidding and conflicts | `Endpoints/ReviewEndpoints.cs` · `pages/Invitation.tsx` |
| 3.2.4 D1–D6 assigning reviewers and area chairs | `Endpoints/ReviewEndpoints.cs` · `pages/ChairConsole.tsx` (Paper Assignments tab), `Forum.tsx` (Edit Paper Assignments) |
| 3.2.5 E1–E10 writing reviews | `Endpoints/ReviewEndpoints.cs` · `pages/Group.tsx` (Reviewer Console), `Forum.tsx` (Official Review editor) |
| 3.2.6 F1–F3 status, anonymous reviews, rebuttal | `Endpoints/ForumEndpoints.cs` · `pages/Forum.tsx` |
| 3.2.7 X1–X16 track record, invitations, quality ratings, Top Reviewers | `Endpoints/TrackRecordEndpoints.cs` · `pages/EditProfile.tsx`, `Tasks.tsx`, `Group.tsx` (Area Chair Console), `Forum.tsx` (Review Rating), `People.tsx`, `Profile.tsx`, `ChairConsole.tsx` (Reviewer & Area Chair Status tab) |
| Admin reports RPT-1…3 (functionality 3(b)) | `Endpoints/AdminEndpoints.cs` · `pages/Admin.tsx` (Reports tab) |
| Guest access to proceedings and programs (FR3) | `Endpoints/ProceedingsEndpoints.cs` · `pages/Proceedings.tsx` |
| Phases, sessions and the program | `Endpoints/ConferenceEndpoints.cs` · `pages/ChairConsole.tsx`, `Program.tsx` (venue Program tab) |

Server paths are under `server/BeurIPS.Api/`, page paths under `web/src/`.

### Choices the report left open

- **Phases.** A conference moves `setup → submission → bidding → reviewing → rebuttal → discussion →
  decision → camera_ready → program → completed`, one step at a time, when a chair advances it. Leaving
  setup needs an administrator's approval, at least one track and one review criterion; closing bidding
  runs C7 (the detected conflicts are saved); releasing the decisions needs every paper decided.
- **Decisions are hidden** from authors (F1) until the conference reaches `camera_ready`. The accepted-paper counts of
  profiles and venues follow the same rule. From then on authors also read the meta-review, without the area chair's name.
- **Decisions need every assigned review** (trigger `paper_decision_check`). A chair can wait, remove the reviewer
  who has not submitted, or add another one until the decisions are made. A late addition is due on the decision
  date, or after a week if that is later.
- **A chair's own paper** is handled by another chair: its author-chair sees it as an author does and cannot assign
  reviewers to it or decide on it.
- **Camera-ready**: when the chair publishes the program, accepted papers without a camera-ready version are removed
  (trigger `conference_drop_unfinished`). The console says how many are missing before the chair confirms.
- **Rooms**: trigger `session_room_free` refuses a session that overlaps another one in the same room, in any conference.
- **Parallel sessions**: the schema does not record who presents, so the warning covers every author of both papers.
- **Anonymous labels** (A, B, C...) take the next free letter, so a reviewer who is removed and assigned
  again gets a new one rather than reusing another reviewer's.
- **Reviews** can be revised after submission until the discussion ends, and the trigger keeps the
  paper's average up to date.
- **PDFs** are stored on disk under `server/BeurIPS.Api/storage/papers/{paper}/v{n}.pdf`. The demo papers
  have no files, so the API serves a generated placeholder PDF for them.
- **Database errors reach the user as sentences**: `SIGNAL` messages from the triggers pass through, and
  each named CHECK and unique key has a message of its own.
