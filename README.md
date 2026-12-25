# VIT Find — Privacy-First Campus Lost & Found Portal (VIT Pune)

**VIT Find** is a full-stack web application built for students of **Vishwakarma Institute of Technology (VIT), Pune** to recover lost items on campus while preventing fake claims.

Unlike traditional lost-and-found portals that display a public feed of items (where anyone can falsely claim someone else's belongings), **VIT Find has zero public listings**. Every report stays strictly private to the student who submitted it. Only when the AI matching engine pairs a **Lost** report and a **Found** report with a confidence score **strictly greater than 85%** are the two verified students notified via role-based emails and connected inside a private handoff chat.

- **Live URL (Custom):** https://vitfind-campus.cloud.run
- **Live URL (Default):** https://vit-pune-lost-found-456148252837.asia-southeast1.run.app
- **Health Check:** `/api/health`

---

## Key Features

- **College-Only Google Sign-In:** Restricts access to verified Google accounts matching `firstname.prn@vit.edu` (≤ 120 characters). Enforced across the frontend, backend middleware, and Firestore security rules.
- **Zero Public Feed:** There is no browse or search page for other students' reports. Students can only view their own submitted reports, matches where they are the paired Owner or Finder, and their own alerts.
- **Hidden Anti-Fake-Claim Detail:** Every report captures a **Private Identifying Mark** (e.g., scratch, sticker, engraving, initials). It is used internally by the AI matcher but **never leaked** to the counterpart's match summary.
- **AI Matching Engine (`score > 85%`):** Automatically compares every new report against open opposite-type reports from other students using 7 weighted signals plus hard anti-fake-claim guardrails. Supports optional Gemini semantic scoring via `GEMINI_API_KEY`.
- **Role-Based Email Alerts:** Sends separate tailored emails via Gmail SMTP (`nodemailer`) to the **Owner** (*"Match found for your lost item"*) and the **Finder** (*"Owner matched for the item you found"*), with instant in-portal alerts delivered as a fallback when SMTP credentials are not yet configured.
- **Private Handoff Chat & Resolution:** Unlocks a real-time chat strictly between the matched Owner and Finder, displays the verified `@vit.edu` email with copy/`mailto:` actions, supports **dual confirmation** (*Confirm Returned* by both students) to close the case, and lets either student click **Not My Item** to dismiss a false match and reopen both reports.

---

## System Architecture

```mermaid
flowchart TD
    A["Student Browser (React + Vite SPA)"] -->|"Google Sign-In (firstname.prn@vit.edu)"| B["Firebase Authentication"]
    A -->|"HTTPS + Firebase ID Token"| C["Node.js / Express API (Cloud Run)"]
    A -.->|"Scoped Real-Time Reads (onSnapshot)"| D["Firestore Enterprise (vit-find-db)"]

    C -->|"1. Verify ID Token & @vit.edu Regex"| B
    C -->|"2. Server-Only Writes (Admin SDK)"| D
    C -->|"3. Compare Opposite Open Reports"| E["AI Matching Engine (lib/aiMatcher.js)"]
    E -->|"Optional Upgrade (if GEMINI_API_KEY set)"| F["Gemini 2.0 Flash API"]
    E -->|"Strict Gate: score > 85%"| G["Create Private Match + Notifications"]
    G -->|"4. Role-Based Emails (Owner vs Finder)"| H["Gmail SMTP (smtp.gmail.com:465)"]
```

### Security Boundary Design
1. **Frontend (Untrusted Client):** Uses the Firebase Web SDK **only** for Google Sign-In and strictly scoped real-time read listeners (`onSnapshot`), gated inside `onAuthStateChanged`.
2. **Backend (Trusted Authority):** All writes (`users`, `reports`, `matches`, `messages`, `notifications`) happen exclusively through `server.js` using the **Firebase Admin SDK** after verifying the caller's signed Firebase ID token, `email_verified == true`, and `firstname.prn@vit.edu` format.
3. **Database Rules (`firestore.rules`):** Denies **100% of direct client writes** (`allow create, update, delete: if false;`) and enforces per-user/per-participant isolation on every read path. Audited independently with a score of **4/5** (zero critical, major, or moderate findings).

---

## Anti-Fake-Claim Design & AI Matching Logic

Fake claims are blocked through **five layered defenses**:

1. **Verified Identity:** Only verified `firstname.prn@vit.edu` Google accounts can sign in or submit reports. No anonymous or personal Gmail access.
2. **Zero Public Visibility:** Bad actors cannot browse lost/found reports to guess items or fish for details.
3. **Hidden Identifying Clue (`uniqueMark`):** `buildPublicSummary()` in `server.js` strips `uniqueMark` before storing match summaries, so neither party can read the other's hidden detail from the app before verifying in person.
4. **Strict `> 85%` Threshold:** Exact `85.0%` is **rejected** (`Number(score) > 85`).
5. **Dual Return Confirmation:** Both Owner and Finder must confirm item return before reports move to `resolved`. Either student can dismiss a false positive to reopen both reports for future matching.

### Weighted Matching Formula (`lib/aiMatcher.js`)

The built-in matcher normalizes case/punctuation, ignores stop words, maps campus/product synonyms (e.g., `earbuds ↔ airdopes ↔ tws`, `specs ↔ glasses`, `dark ↔ black`), and applies Dice-bigram fuzzy spelling matching:

| Signal | Weight | What It Compares |
| --- | :---: | --- |
| **Title & Description** | **24%** | Blended token F1 + recall across item title and description |
| **Category** | **20%** | Exact category match, compatible pairs (e.g., ID Card ↔ Wallet), or `Other` |
| **Private Identifying Detail (`uniqueMark`)** | **18%** | Overlap against the hidden identifying clue |
| **Brand / Model** | **14%** | Exact/fuzzy brand match (also cross-checked against title/description) |
| **Primary Color** | **12%** | Normalized color tokens and synonym groups |
| **Campus Zone Proximity** | **7%** | Exact VIT Pune spot match or adjacent campus zone cluster (Bibwewadi / Kondhwa) |
| **Date Timeline** | **5%** | Rewards found dates on or shortly after the lost date |

### Hard Anti-Fake-Claim Guardrails (Enforced Last)

After computing the weighted score (and applying an authenticity confidence boost to `88%` only when category, color, brand, secret detail, content, and timeline all agree), three hard caps are **always** enforced last so no boost can bypass them:

| Condition | Maximum Allowed Score | Outcome |
| --- | :---: | --- |
| Incompatible categories (e.g., Phone vs. Wallet) | **42%** | Blocked |
| Impossible timeline (found > 3 days **before** lost) | **60%** | Blocked |
| Strongly mismatched colors (e.g., Blue vs. Brown) | **76%** | Blocked |

---

## Database Schema (Firestore Enterprise)

Defined in [`firebase-blueprint.json`](firebase-blueprint.json) and enforced in [`firestore.rules`](firestore.rules) on database `vit-find-db`:

| Collection | Readable By | Writable By | Purpose |
| --- | --- | --- | --- |
| `/users/{userId}` | Self only (`get`) | Server only | Verified student profile (`uid`, `email`, `prn`, `displayName`) |
| `/reports/{reportId}` | `ownerId` only | Server only | Private lost/found reports including hidden `uniqueMark` |
| `/matches/{matchId}` | `lostOwnerId` or `finderId` only, `score > 85`, `status` in `['active', 'resolved']` | Server only | Server-generated matches (summaries exclude `uniqueMark`) |
| `/matches/{matchId}/messages/{messageId}` | Verified parent match participant only | Server only | Private handoff chat messages between the matched pair |
| `/notifications/{notificationId}` | `recipientId` only | Server only | Role-based match alerts (`owner` or `finder`) |

**Key Composite Indexes:**
- `matches`: `(lostOwnerId ASC, status ASC, score ASC)`
- `matches`: `(finderId ASC, status ASC, score ASC)`
- `reports`: `(type ASC, status ASC)`

*(Note: Dismissed matches are immediately revoked from read access by both security rules and client queries.)*

---

## REST API Reference (`server.js`)

All `/api/*` routes (except `/api/health`) require `Authorization: Bearer <Firebase_ID_Token>` from a verified `firstname.prn@vit.edu` account.

| Method & Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns service status, match threshold (`85`), and `emailConfigured` flag |
| `POST /api/auth/sync` | VIT Student | Upserts the student's verified profile and returns SMTP configuration status |
| `POST /api/reports` | VIT Student | Validates & stores a private lost/found report, runs AI matching (`> 85%`), creates alerts, and sends role-based emails |
| `POST /api/reports/:reportId/scan` | Report Owner | Re-runs AI matching on an existing open/matched report |
| `DELETE /api/reports/:reportId` | Report Owner | Deletes an unmatched/unresolved private report |
| `POST /api/matches/:matchId/messages` | Matched Pair | Sends a private handoff message (`score > 85`, non-dismissed) |
| `POST /api/matches/:matchId/resolve` | Matched Pair | Records caller's return confirmation; resolves match and both reports once both confirm |
| `POST /api/matches/:matchId/dismiss` | Matched Pair | Dismisses a false match and reopens both reports for future AI matching |
| `POST /api/notifications/:notifId/read` | Recipient | Marks a private notification as read |

---

## Role-Based Email System (No Custom Domain Required)

- **Account Creation Emails Needed: `0`** — Because students sign in via **Google Sign-In**, Google already verifies their `@vit.edu` email address. There are no signup, OTP, or verification email quotas consumed (free up to 50,000 monthly active users).
- **Match Alert Emails (`lib/mailer.js`):** Uses **Nodemailer** over `smtp.gmail.com` (port `465`, SSL/TLS) with a dedicated free Gmail account and a 16-digit **Google App Password** (up to **500 recipients/day** = ~250 matched pairs/day—no access to `vit.edu` DNS/SMTP required).
- **Safe Fallback:** When `GMAIL_USER` / `GMAIL_APP_PASSWORD` are not configured, matches never fail—role-based alerts are still delivered immediately inside the student's **Alerts** tab and logged cleanly on the server.
- **Security Note:** Never commit `.env` files, hardcode App Passwords, or paste secrets into chat. On paid/standard Google Cloud projects, store `GMAIL_USER` and `GMAIL_APP_PASSWORD` in **Secret Manager** and mount them via `--set-secrets`.

---

## Project Structure

```text
.
├── server.js                      # Express API, Admin SDK auth, matching orchestration, SPA host
├── lib/
│   ├── validation.js              # firstname.prn@vit.edu regex, payload validation, threshold (85)
│   ├── aiMatcher.js               # Hybrid AI matching engine (built-in semantic + optional Gemini)
│   └── mailer.js                  # Role-based Gmail SMTP email sender (Owner vs. Finder)
├── src/
│   ├── main.jsx                   # React 19 entry point
│   ├── App.jsx                    # Auth gate, strictly scoped Firestore listeners, dashboard tabs
│   ├── firebase.js                # Firebase Web SDK setup & structured error logging
│   ├── api.js                     # Authenticated fetch wrapper attaching Firebase ID tokens
│   ├── styles.css                 # Responsive design system (desktop & mobile)
│   └── components/
│       ├── LoginView.jsx          # Split-panel sign-in page with anti-fake-claim overview
│       ├── ReportForm.jsx         # Private Lost & Found submission forms with hidden uniqueMark
│       └── MatchDetailModal.jsx   # Match score breakdown, verified partner email, private chat
├── firestore.rules                # Audited least-privilege Firestore security rules (score: 4/5)
├── firebase-blueprint.json        # Documented entity schemas & collection paths
├── firebase-applet-config.json    # Firebase Web App & named database config (non-secret client keys)
├── vite.config.js                 # Vite build config & local /api proxy
├── package.json                   # Dependencies and npm scripts
└── .env.example                   # Template for local Gmail SMTP & optional Gemini API key
```

---

## Local Setup & Commands

### Prerequisites
- Node.js 22+ (or Bun for faster installs)
- A Firebase/Google Cloud project with Google Sign-In and Firestore enabled (already provisioned in `firebase-applet-config.json` as `symmetric-unison-rtpdm` / `vit-find-db`)

### 1. Install Dependencies
```bash
npm install
# or: bun install
```

### 2. Configure Optional Environment Variables
Copy `.env.example` to `.env` for local testing:
```bash
cp .env.example .env
```
Fill in:
- `GMAIL_USER` — your dedicated Gmail address
- `GMAIL_APP_PASSWORD` — 16-digit Google App Password (requires 2-Step Verification)
- `GEMINI_API_KEY` — *(optional)* enables Gemini 2.0 Flash semantic scoring on candidate pairs scoring ≥ 50%

### 3. Build, Check & Run
```bash
# Verify backend syntax
npm run check

# Build production frontend bundle into dist/
npm run build

# Start Express server (loads dist/ + /api/* on http://localhost:8080)
npm start
```

> **Note:** For local development with hot reload, run `npm start` in one terminal and `npm run dev` (Vite proxy on port `5173`) in another. Always open `http://localhost` (not `127.0.0.1`) for Google Sign-In.

---

## Cloud Deployment Summary

- **Platform:** Google Cloud Run (`asia-southeast1`, service `vit-pune-lost-found`)
- **Runtime:** `nodejs22` (`--no-build --run-upload`, serving prebuilt `dist/` and `server.js`)
- **Database:** Named Firestore Enterprise database (`vit-find-db`, region `asia-southeast1`)
- **Authorized Sign-In Domains:** `vitfind-campus.cloud.run`, `vit-pune-lost-found-456148252837.asia-southeast1.run.app`, `vit-pune-lost-found-mcnbml7duq-as.a.run.app`, and `localhost`
- **Security Rules Deployment:** Released via `gcloud alpha firebase security-rules release "cloud.firestore/vit-find-db" --source=firestore.rules`

---

## Verification & Test Summary

- **Email Validation (10/10 Passed):** Accepts `rahul.12310456@vit.edu`, `Sneha.2211099@vit.edu`, `tejas.abc123@vit.edu`; rejects `@gmail.com`, `@vit.ac.in`, missing PRN, extra dots, empty strings, and >120-character emails.
- **Strict `> 85%` Threshold:** `84.9%` blocked, `85.0%` blocked, `85.1%` matched, `96.0%` matched.
- **Formatting & Phrasing Tests:**
  - Uppercase/lowercase & punctuation variation: **98.7%** (Match)
  - Synonyms & minor typos: **88.9%** (Match)
  - `"the company of the product is boat"` vs. `"company is boat"`: **96.7%** with matching metadata / **89.4%** even without brand field (Match)
- **Anti-Fake-Claim Guardrail Tests (0 Failures):**
  - Exact matching item: **98.9%** (Match)
  - Wrong brand & secret mark: **69.5%** (Blocked)
  - Incompatible category (Phone vs. Wallet): **42%** (Blocked)
  - Mismatched color (Blue vs. Brown): **76%** (Blocked)
  - Impossible timeline (found 10 days before lost): **60%** (Blocked — caught and fixed during QA by ordering hard caps after the confidence boost)
- **Live Browser & API QA:** Verified HTTPS HTTP 200 load on desktop (1280×800) and mobile (390×844), zero horizontal overflow, clean copy, and `/api/health` returning `{"ok":true,"service":"vit-pune-lost-found","threshold":85,"emailConfigured":false}`.

---

## Quick Viva / Presentation Q&A

**Q1. How does your website stop fake claims?**  
A: There is **no public list** of lost or found items. Students sign in with verified `firstname.prn@vit.edu` Google accounts, submit a hidden identifying detail, and only get paired if the AI score is **strictly above 85%**. Even after matching, the hidden detail stays concealed from the counterpart summary so ownership can be verified in person during campus handoff.

**Q2. Why did you choose `score > 85%` instead of `>= 50%` or exact text match?**  
A: Exact text matching fails if two students write slightly different wording (e.g., `"the company of the product is boat"` vs. `"company is boat"`). A low threshold like 50% causes false positives and leaks student emails. Strictly `> 85%` balances phrasing flexibility with high anti-fake-claim precision.

**Q3. Can one student hack the browser console to read someone else's report?**  
A: No. Even if someone modifies frontend code, **Firestore Security Rules** independently verify `email_verified == true`, the `firstname.prn@vit.edu` regex, `ownerId == request.auth.uid` on reports, and participant identity + `score > 85` + non-dismissed status on matches. All client writes are denied completely.

**Q4. Why didn't you need a college custom SMTP server to create accounts?**  
A: Using **Google Sign-In** means Google already verifies each student's `firstname.prn@vit.edu` account—so **zero emails** are needed for account creation. Match alerts only send 2 emails per high-confidence match, easily fitting inside a free dedicated Gmail App Password quota (500 recipients/day).

**Q5. What happens if the AI makes a mistake and pairs the wrong two items?**  
A: Either student can click **Not My Item** in the private match modal. The backend immediately marks the match `dismissed` (which revokes read access to counterpart contact info and messages in real time) and reopens both reports so they can match with the true item later.

**Q6. What are the planned future enhancements?**  
A: Enabling live Gmail SMTP via Secret Manager for automatic inbox delivery, enabling Gemini API (`GEMINI_API_KEY`) for deeper paraphrase and Unicode font understanding, optional admin analytics for campus security desks (aggregated counts only, preserving privacy), and automated photo similarity checks.

---

## Campus Safety Note

When a match crosses 85%, students are encouraged to meet in busy, well-lit public spots on campus (such as the **Bibwewadi Central Library Desk** or **Main Gate Security Desk**) and confirm the private identifying mark in person before handing over any item.
