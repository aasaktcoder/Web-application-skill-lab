# Exam Preparation Planner

A complete, local-first, responsive **Exam Preparation Planner** built strictly with **HTML5**, **CSS3**, and **Vanilla JavaScript** — zero frameworks, zero backend services, zero external APIs, and full **GitHub Pages** compatibility.

## Features

- **Dashboard**: Personalised greeting, current date, live exam countdowns, subject/topic/completion KPIs, overall syllabus progress bar, today's study schedule with daily goal meter, upcoming sessions, and quick navigation.
- **Subject Management**: Add, edit, and delete subjects with custom colours, difficulty (1–5), personal confidence (1–5), and optional exam dates. Organise each subject into **modules** and **topics** with duration, difficulty, priority (`High` / `Medium` / `Low`), notes, and completion toggles.
- **Examination Management**: Add, edit, and delete examinations, link them to subjects, see accurate days remaining, and clearly distinguish passed exams.
- **Smart Timetable Generator** (deterministic, local JavaScript algorithm):
  - Prioritises topics transparently using:
    `Priority score = Topic priority + Topic difficulty + Subject difficulty + Low confidence gap + Exam urgency`.
  - Balances subjects across the day so no single subject dominates unnecessarily.
  - Splits long topics cleanly into parts (e.g., `Part 1/2`, `Part 2/2`).
  - Inserts breaks according to your break duration and interval **without exceeding daily available hours**.
  - Schedules spaced recap and final revision days based on your chosen revision reserve.
  - Preserves already completed sessions when regenerating.
  - Never silently drops overflow topics — displays all unscheduled topics with remaining time and reason.
  - Handles edge cases gracefully: 30 / 7 / 3 / 1 / 0 days remaining, past exam dates, no subjects, and all topics completed.
- **Timetable Management**: Navigate across generated days, mark sessions completed, edit or delete individual sessions, regenerate anytime, and monitor daily study/break totals.
- **Progress Analytics**: Subject-wise progress cards, overall syllabus effort breakdown, completed vs. scheduled sessions, real **study streaks**, and a 7-day study activity bar chart built with pure CSS/HTML.
- **Study Timer**: Drift-free Focus & Break timer calculated from `Date.now()` timestamps (accurate even in background tabs), with Start, Pause, Resume, Reset, circular SVG progress ring, Web Audio chime, optional browser notifications, and automatic study-log recording.
- **Settings & Persistence**: Light and dark themes (auto-detects system preference), study defaults, automatic `localStorage` saving with corrupted-data recovery, **JSON export/import**, and reset-all-data with confirmation.
- **Optional Google Gemini AI Assistant (Static BYOK)**: Bring your own Gemini API key in **Settings → Google Gemini AI** to unlock:
  - Context-aware **AI Assistant** chat (uses your live exams, subjects, incomplete topics, and timetable).
  - One-click **Explain** button on any topic inside **Subjects** for explanations, key takeaways, and practice questions.
  - **AI Study Tips** in **Timetable** for qualitative strategy advice (never overwrites your deterministic schedule).
  - 100% browser-only and GitHub Pages compatible — keys are stored strictly in `localStorage` (`epp_gemini_config_v1`), never hardcoded, and excluded from JSON backups.

## Project Structure

```text
exam-preparation-planner/
├── index.html          # App shell, 7 views, reusable modal & toast container
├── css/
│   └── style.css       # Light/dark design tokens, responsive layout & components
├── js/
│   ├── utils.js        # DOM, date/time, escaping, validation & formatting helpers
│   ├── storage.js      # LocalStorage persistence, normalization, export & import
│   ├── planner.js      # State management, CRUD, analytics & timetable algorithm
│   ├── timer.js        # Timestamp-based focus/break timer & completion audio
│   ├── ai.js           # Optional browser-only Google Gemini API client (BYOK)
│   └── app.js          # UI renderer, modals, event delegation & view routing
├── assets/
│   └── images/         # Reserved for static images
└── README.md
```

## Running Locally

1. **Direct Browser Launch (Zero Setup)**
   - Double-click `index.html` inside `exam-preparation-planner/`.
   - Works directly over `file://` with no build step or server required.
2. **Optional Static Preview (VS Code Live Server)**
   - Open the folder in VS Code, right-click `index.html`, and select **Open with Live Server**.

## Deploying to GitHub Pages

### 1. Initialise Git and push to GitHub

```bash
cd "path/to/exam-preparation-planner"
git init
git add .
git commit -m "Complete Exam Preparation Planner"
git branch -M main
git remote add origin https://github.com/<your-username>/exam-preparation-planner.git
git push -u origin main
```

### 2. Enable GitHub Pages

1. Open your repository on GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. After ~1 minute, your live app will be available at:
   `https://<your-username>.github.io/exam-preparation-planner/`

## Known Limitations

- **Browser-local storage**: Data is saved in your browser's `localStorage` on the current device/browser. Use **Settings → Export JSON** to back up or transfer data between devices.
- **Browser Notifications**: Some browsers restrict desktop notifications on `file://` URLs; they work reliably on `http://localhost` and HTTPS (including GitHub Pages).
- **Audio chime**: Modern browsers require a user interaction on the page before Web Audio chimes can play.
- **120-day scheduling horizon**: For very distant exam dates (>120 days), the timetable schedules the next 120 days starting today for readability and performance.
- **Static-only Gemini API key**: Because there is no backend server, only enter your own Gemini API key on your own trusted device. Do not hardcode an API key into the repository.
