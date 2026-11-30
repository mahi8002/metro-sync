# NYC Transit Hub Pro (Metro Sync) — Product Requirements Document (PRD v2.1.1)

**Document Version:** 2.1.1  
**Status:** In Progress / Pre-Launch  
**Last Updated:** November 29, 2026  
**Target Delivery Date:** December 1, 2026  

### What changed in v2.1.1

* **Hosting moves from Netlify to Google Cloud Platform (GCP).** The app now includes an Express backend (route planner and live MTA proxy) that Netlify static hosting cannot run. See §5.1.
* Added a **Status** column to the feature table (§4) and a progress snapshot (§6) reflecting work merged through PR #7.
* Recorded features delivered since v2.1.0: server-side route planning, live service alerts, step-free routing, Eco score, achievements, the Metro Sync brand, and the slimmer header with a quick language picker.
* Corrected statements that no longer hold: the app now has a backend server, sign-in is still a local demo, and offline mode is not yet built.

---

## 1. Executive Summary & Problem Framing

Navigating the New York City subway system poses severe friction for commuters during subterranean connectivity loss (river tubes, deep stations) and for mobility-impaired riders facing broken accessibility infrastructure. **NYC Transit Hub Pro**, branded **Metro Sync**, is a lightweight, mobile-first web application for New York riders that provides full-network route planning, real-time GTFS alerts, elevator outage monitoring, and a local route assistant. Offline (PWA) support is planned (§3, §6).

The platform targets $0/month hosting within strict student engineering limits (2 hours/week per member). It uses a small Node.js service on GCP free-tier serverless hosting instead of dedicated servers.

Metro Sync is a class project at NYU and is not affiliated with or endorsed by the MTA. This disclaimer is shown in the app footer in all six languages.

---

## 2. Product Goals & Key Results (OKRs)

* **Instant Subterranean Access:** Achieve continuous offline availability in subway tunnels with route lookup latency under 50 milliseconds. *(Not yet met: the app needs a connection today. See §6.)*
* **Accessibility Transparency:** Provide 100% visibility into elevator/escalator outages with explicit timestamp indicators to prevent riders with wheelchairs/strollers from stranding. *(Met: live outages with ETAs, plus a step-free routing filter.)*
* **Zero-Budget Architecture:** Maintain $0/month operational costs using GCP serverless hosting (Cloud Run free tier), Firebase free-tier auth/database, and client-side rule execution.
* **Engineering Excellence:** Deliver MVP by Final Launch (Dec 1) while establishing scalable architecture, React state design, CI validation, and responsive WCAG 2.1 AA UI patterns.

---

## 3. "What-If" Contingency Strategy: Offline Assistant Feature Fallback

To ensure risk-free execution during tight sprint deadlines and live presentations, the team has formally incorporated a modular **"What-If" Feature Architecture & Rapid De-scoping Protocol** into the product specification.

### 3.1 Problem Scenario & Risk Mitigation
While the offline-first assistant engine provides high value for subterranean riders, unforeseen edge cases during underground testing or Service Worker cache initialization could threaten demo stability or sprint delivery.

**Current status (Nov 29):** The assistant UI and local query engine exist, but the app is not yet offline-capable (no Service Worker; libraries load from CDNs). The assistant's delay answer currently returns sample text, not live alerts. If either issue risks the Dec 1 demo, apply the protocol below.

### 3.2 Technical Modularity & De-coupling Design
* **Independent State Isolation:** The Subterranean Assistant is implemented as a standalone React state machine (`isAssistantOpen`, `assistantMessages`, `runOfflineAssistantQuery`). It operates with zero tight coupling to core mapping (Leaflet canvas), origin/destination search, route polyline highlighting, or MTA line badging components.
* **Rapid Removal Protocol (< 2 Minutes):** If offline caching encounters instability prior to presentation or launch, the feature can be cleanly disabled without breaking core routing or triggering runtime exceptions.

#### 2-Step Scoping Instructions:
1. **UI Layer:** Comment out the floating trigger button component and drawer JSX overlay in `App()`.
2. **State Layer:** Remove network event listeners (`window.addEventListener('offline')`) and helper query functions. Core map, line badges, and saved favorites remain 100% functional.

---

## 4. Detailed Feature Specifications & MoSCoW Prioritization

Status key: ✅ Done · 🟡 Partial · ⬜ Not started

| Priority | Feature Module | Status (Nov 29) | Technical Requirements | Acceptance Criteria (Given-When-Then) |
| :--- | :--- | :--- | :--- | :--- |
| **MUST HAVE** | Offline-First Subterranean Assistant (with "What-If" Toggle) | 🟡 Assistant UI and local query engine done; offline caching not started; delay answer uses sample text | Client-side pattern-matching query engine running locally inside React state machine. Cross-references cached station, alert, and venue data without network overhead. Completely de-coupled for instant feature toggle. | **Given** the rider is underground with zero internet,<br>**When** they click a quick chip or type "Is route accessible?",<br>**Then** the assistant returns elevator availability in < 50ms. |
| **MUST HAVE** | Full-Network Route Planning | ✅ Done | Server-side Dijkstra over 496 GTFS parent stations with direction-specific platforms, GTFS transfer walking times, and weekday/Saturday/Sunday graphs. Returns the fastest route plus alternatives (each skips one line of the fastest route). Lines with active delay alerts are deprioritized. | **Given** an origin and destination,<br>**When** the rider selects them,<br>**Then** route cards show time, transfers, lines, and steps, ordered by travel time. |
| **MUST HAVE** | Interactive Transit Map & Polyline Highlighter | ✅ Done | Leaflet rendering on dark basemaps. Route polylines follow GTFS track shapes in official MTA line colors (`#EE352E`, `#00933C`, `#0039A6`, `#FCCC0A`), with a "Show all lines" network view. | **Given** an origin and destination are selected,<br>**When** the route updates,<br>**Then** the map draws a color-coded route polyline and auto-fits bounds. |
| **MUST HAVE** | Official MTA Line Badging & Wayfinding UI | ✅ Done | MTA trunk line colors (e.g., 8th Ave `#0039A6`, Broadway `#FCCC0A` with dark text, Lexington `#00933C`). Circle badges for local routes, rotated diamond badges for express services. Plain route wording: "Fastest" / "Same time" / "+N min" / "Fewer transfers"; steps such as "Take the 2 train · 11 stops" and "Get off at …". | **Given** route options or station cards are displayed,<br>**When** subway line bullets render,<br>**Then** they match official MTA color/contrast guidelines with screen-reader `aria-label` tags. |
| **MUST HAVE** | Live Service Data | ✅ Done | Backend proxy for eight MTA GTFS-Realtime subway feeds, service alerts, and elevator/escalator outages, with in-memory caching (15 s trains, 60 s accessibility). | **Given** the app is online,<br>**When** the rider views a route,<br>**Then** live trains, line alerts, and outages appear with update timestamps. |
| **MUST HAVE** | Authentication & Authorization System | 🟡 Local demo only (browser storage). Firebase sign-in work is in progress on the unmerged `sign_in` branch. | Firebase Auth integration supporting email/password rider accounts. | **Given** a user inputs credentials,<br>**When** they sign in,<br>**Then** their account authenticates securely via Firebase and syncs rider status. |
| **MUST HAVE** | User Login UI & Account Views | ✅ Done | Sign-in, registration, and password-reset forms in a modal, with name/email/password validation and remember-me. | **Given** an unauthenticated rider,<br>**When** navigating to Sign In or Sign Up,<br>**Then** clean modal or view forms render for user input. |
| **MUST HAVE** | Rider Preferences Page | ✅ Done (stored in browser) | Interactive page capturing accessibility settings, outage notifications, and language preferences. Six interface languages (English, Spanish, Simplified Chinese, Traditional Chinese, Russian, Haitian Creole), with a quick language picker in the header. | **Given** an authenticated or guest rider,<br>**When** they update preferences on the settings page,<br>**Then** preferences persist and adapt app routing behavior. |
| **SHOULD HAVE** | Saved Favorite Routes & Custom Renaming | ✅ Done (stored in browser); Firestore sync not started | Local persistence via `localStorage`, moving to Firebase Firestore. Inline editing for custom commute nicknames (e.g., "Daily Work Commute"). | **Given** a saved route in the Favorites tab,<br>**When** the user clicks edit and inputs a new name,<br>**Then** the route name updates across all views immediately. |
| **SHOULD HAVE** | WCAG 2.1 AA High-Contrast Mode | ✅ Done | Pure CSS black/yellow color system toggle (icon button in the header) for outdoor direct sunlight and low-vision accessibility. | **Given** the user toggles High Contrast Mode,<br>**When** the UI renders,<br>**Then** contrast ratios exceed 7:1 across text and navigation controls. |
| **SHOULD HAVE** | Step-Free Routing | ✅ Done | "Step-free routes only" filter using MTA station accessibility data and current elevator outages. | **Given** the rider enables the filter,<br>**When** routes load,<br>**Then** only routes whose boarding and alighting platforms are step-free are shown, or a clear "no step-free route" message. |
| **COULD HAVE** | Eco Score & Ride Achievements | ✅ Done (replaces the flat 1.8 kg/ride "Log Trip" estimate) | Per-trip carbon estimate versus a car ride, using GTFS track distances and OSRM road distances, shown as a 0–100 Eco score. Never changes route order. Six local ride badges for journeys, unique stations, and first saved route. Wording follows `docs/ECO-SCORE-WRITING.md`. | **Given** a rider starts and ends a trip,<br>**When** they confirm arrival,<br>**Then** the trip's estimated carbon saving and badge progress update with a confirmation message. |
| **COULD HAVE** | Places Near Destination | 🟡 Hardcoded sample list; stations without an entry show Times Square venues | Short list of nearby places for the destination station. | **Given** a destination,<br>**When** routes load,<br>**Then** nearby places for that station appear. |
| **WON'T HAVE** | Server-Side Cloud LLM Chat API | — | Heavy generative AI endpoints (e.g., OpenAI/Cloud Run LLM workers) are excluded from MVP due to network loss in tunnels and API cost bounds. | Excluded from MVP scope. |

---

## 5. Technical Architecture & Technology Stack

* **Frontend:** Single-page React 18 app (`Metro Sync_v2.1.1.html`) with Tailwind CSS, in-browser Babel JSX, Leaflet.js, and Lucide Icons, loaded from CDNs.
* **Backend:** Node.js 22 + Express (`nyc-transit-backend/`). It serves the frontend and the `/api/v1` API from the same origin: route planning, stations, map shapes, live trains, alerts, and accessibility. Responses are cached in memory.
* **Data Sources:** MTA static GTFS (stops, transfers, routes, shapes), MTA GTFS-Realtime feeds, MTA elevator/escalator outage feed, and OSRM road distances for the Eco score.
* **Authentication & Database:** Firebase Auth & Firebase Firestore (planned; the current app uses browser storage).
* **Hosting & Deployment:** Google Cloud Platform. See §5.1.
* **CI:** GitHub Actions runs frontend JSX validation, server syntax checks, and backend tests on every pull request.
* **MTA Visual Standards:** Official trunk line colors, local vs. express badge shapes, and high-contrast typography per MTA wayfinding specs.
* **Persistence & Caching:** `localStorage` today for preferences, favorites, achievements, and session. Planned: Service Worker Cache API for static assets, IndexedDB for station data and last-known live data, and Firestore for account data.
* **Storage Quota:** Total client footprint capped strictly at < 15 MB to ensure instant loading on low-tier mobile devices and legacy subterranean network handoffs.

### 5.1 Deployment on Google Cloud Platform

| Item | Plan |
| :--- | :--- |
| **Service** | **Cloud Run (proposed):** one container runs the Express server, which serves both the frontend and the API. |
| **Region** | `us-east4` (Northern Virginia), the closest region to New York riders. |
| **Configuration** | Cloud Run sets `PORT`, which the server already reads. On a non-local hostname the frontend calls the API on the same origin, so no frontend change is needed. |
| **Secrets** | Firebase and any service credentials go in Secret Manager or Cloud Run environment variables, never in the repository. |
| **Build & Release** | Container image built with Cloud Build (or GitHub Actions) and stored in Artifact Registry. Deploy after CI passes on `main`. |
| **Cost** | Within the Cloud Run free tier at class-project traffic, with scale-to-zero. Set a billing budget alert. |
| **Firebase** | Lives in the same Google Cloud project as the Cloud Run service. |

**Work needed before deploying:**
1. Add a `Dockerfile` for `nyc-transit-backend` (none exists yet).
2. Create the GCP project, enable Cloud Run, Artifact Registry, and Cloud Build, and set the billing budget alert.
3. Run a first deploy and smoke-test `/api/v1/health` and a route search on the Cloud Run URL.

**Deployment risks:**
* **Cold starts:** the server listens only after loading the route graph, so the first request after scale-to-zero is slow. Mitigation: warm the service before the demo, or set one minimum instance during the demo window (small cost).
* **Public OSRM demo server:** its usage policy is not meant for production traffic. If OSRM is unavailable, Eco scores show "unavailable". Plan a hosted or cached alternative after launch.
* **Local development on macOS:** AirPlay Receiver holds port 5000, the backend's local default. Developers can run with `PORT=5050` locally. This does not affect Cloud Run.

---

## 6. Flexible Team Workload & Sprint Schedule (MetroSync Plan)

To respect the limit of **2 hours/week per team member** (10 person-hours/week total across 5 roles), development uses flexible pacing without rigid intermediate target dates. The team syncs weekly on Saturdays to review progress.

### 6.1 Progress Snapshot (as of November 29, 2026)

**Delivered and merged to `main`:**
* Express backend with full-network route planning, weekday/Saturday/Sunday schedules, live trains, service alerts, and elevator outages.
* Step-free routing, Leaflet map with GTFS track shapes, and MTA line badges.
* Six interface languages, quick header language picker, and high-contrast mode.
* Local sign-in/registration UI, preferences, favorites with renaming, journeys, six achievements, and the Eco score.
* Metro Sync brand: a New York pizza-slice-and-subway-line logo, an NYU disclaimer footer, a one-row header, and plain-language route cards (PR #7).
* GitHub Actions CI.

**In progress:**
* Firebase sign-in (`sign_in` branch, not yet merged).

**Not started:**
* GCP deployment (§5.1), offline/PWA mode, Firestore sync, and real nearby-places data.

### 6.2 Schedule

| Milestone / Key Date | Core Focus & Feature Deliverables | Technical Stack & Notes |
| :--- | :--- | :--- |
| **Pre-Dec 1 Sprint Items** | **1. Login Pages:** ✅ UI done<br>**2. Authentication & Authorization:** 🟡 Firebase flow in progress<br>**3. User Preferences Page:** ✅ Done (browser storage) | • **Database:** Firebase<br>• **Deployment:** GCP |
| **Saturday, Nov 7** | **Team Sync Meeting:** Reviewed progress on Auth, Login UI, and Preferences page; aligned next task ownership | Completed |
| **Nov 29 – Nov 30** | **Launch Readiness:** Deploy to GCP Cloud Run, decide whether to merge Firebase sign-in or demo the local version, and apply the §3 "What-If" protocol if the assistant risks the demo | GCP Cloud Run first deploy and smoke test |
| **Dec 1, 2026** | **Final Launch & MVP Delivery:** Complete working application presentation and project post-mortem | GCP production deployment & live demo |
| **Post-Launch** | Offline/PWA mode (Service Worker, bundled assets, IndexedDB), Firestore sync for favorites, preferences, and achievements, real nearby places, and native-speaker review of translations | Backlog |

---

## 7. Architectural Rationale & System Design Principles

Every engineering choice in this product specification is governed by enterprise design principles:

1. **Defensive System Architecture (Feature Flags & Fallbacks):** Decoupling experimental features (like the Subterranean Offline Assistant) ensures system stability and guarantees zero downtime during critical deployments or live presentations.
2. **Client-Side State Machines:** Building a local, pattern-matching assistant minimizes server dependencies, eliminates API costs, and guarantees sub-50ms execution times inside underground dead zones.
3. **Accessibility & Brand Compliance:** Implementing official MTA trunk line visual hierarchy (circle vs. diamond badges) and WCAG 2.1 AA high-contrast standards ensures the application meets public transportation usability benchmarks.
4. **Cloud-Native Serverless Stack:** Running the Express service on GCP Cloud Run with Firebase Auth/Firestore in the same Google Cloud project provides zero-cost scale-to-zero hosting, managed TLS, automated deploys, and secure user management without managing servers.
