/* ==========================================================================
   app.js — Full UI controller for Exam Preparation Planner
   Connects all views, modals, validation, theme switching, timer, and storage.
   ========================================================================== */

(function (global) {
  'use strict';

  var U = global.PlannerUtils;
  var S = global.PlannerStorage;
  var P = global.PlannerCore;
  var T = global.PlannerTimer;
  var AI = global.PlannerAI;

  var VIEW_TITLES = {
    dashboard: 'Dashboard',
    subjects: 'Subjects & Syllabus',
    exams: 'Examinations',
    timetable: 'Smart Timetable',
    progress: 'Progress Analytics',
    timer: 'Study Timer',
    ai: 'AI Assistant',
    settings: 'Settings'
  };

  var uiState = {
    activeView: 'dashboard',
    selectedDayDate: null,
    generatorOpen: true,
    expandedSubjects: {},
    timerSubjectId: '',
    timerFocusMinutes: 50,
    timerBreakMinutes: 10,
    aiMessages: [],
    aiLoading: false
  };

  /* ------------------------------------------------------------------------
     Toasts & Modal System
     ------------------------------------------------------------------------ */

  function showToast(message, type) {
    var container = U.qs('#toast-container');
    if (!container) {
      return;
    }
    var toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' is-' + type : '');
    toast.textContent = message;
    container.appendChild(toast);
    global.setTimeout(function () {
      toast.remove();
    }, 3400);
  }

  function openModal(title, bodyHtml, onMount) {
    var backdrop = U.qs('#app-modal-backdrop');
    var titleEl = U.qs('#modal-title');
    var bodyEl = U.qs('#modal-body');
    if (!backdrop || !titleEl || !bodyEl) {
      return;
    }
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    backdrop.hidden = false;
    if (typeof onMount === 'function') {
      onMount(bodyEl);
    }
    var firstInput = bodyEl.querySelector('input, select, textarea, button');
    if (firstInput) {
      firstInput.focus();
    }
  }

  function closeModal() {
    var backdrop = U.qs('#app-modal-backdrop');
    var bodyEl = U.qs('#modal-body');
    if (backdrop) {
      backdrop.hidden = true;
    }
    if (bodyEl) {
      bodyEl.innerHTML = '';
    }
  }

  function openConfirmModal(title, message, confirmLabel, onConfirm) {
    var html =
      '<div class="form-stack">' +
      '<p style="font-size:0.9rem;color:var(--text-secondary);">' + U.escapeHtml(message) + '</p>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>' +
      '<button type="button" class="btn btn-danger" data-modal-confirm>' + U.escapeHtml(confirmLabel || 'Confirm') + '</button>' +
      '</div>' +
      '</div>';

    openModal(title, html, function (container) {
      container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      container.querySelector('[data-modal-confirm]').addEventListener('click', function () {
        closeModal();
        onConfirm();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Theme & Sidebar Navigation
     ------------------------------------------------------------------------ */

  function applyTheme(theme) {
    var isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');

    var toggleBtn = U.qs('#theme-toggle-btn');
    var sunIcon = U.qs('#theme-icon-sun');
    var moonIcon = U.qs('#theme-icon-moon');
    var labelText = U.qs('#theme-label-text');

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(isDark));
    }
    if (sunIcon && moonIcon) {
      sunIcon.hidden = isDark;
      moonIcon.hidden = !isDark;
    }
    if (labelText) {
      labelText.textContent = isDark ? 'Light mode' : 'Dark mode';
    }
  }

  function initTheme() {
    var saved = S.getTheme();
    if (saved) {
      applyTheme(saved);
      return;
    }
    var prefersDark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
  }

  function handleThemeToggle() {
    var current = document.documentElement.getAttribute('data-theme');
    var next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    S.saveTheme(next);
    if (uiState.activeView === 'settings') {
      renderSettings();
    }
  }

  function setSidebarOpen(shouldOpen) {
    var sidebar = U.qs('#app-sidebar');
    var backdrop = U.qs('#sidebar-backdrop');
    var openBtn = U.qs('#sidebar-open-btn');
    if (!sidebar || !backdrop) {
      return;
    }
    sidebar.classList.toggle('is-open', shouldOpen);
    backdrop.hidden = !shouldOpen;
    if (openBtn) {
      openBtn.setAttribute('aria-expanded', String(shouldOpen));
    }
  }

  function navigateTo(viewKey) {
    var validView = VIEW_TITLES[viewKey] ? viewKey : 'dashboard';
    uiState.activeView = validView;

    U.qsa('.nav-item').forEach(function (item) {
      var isMatch = item.getAttribute('data-nav') === validView;
      item.classList.toggle('is-active', isMatch);
      if (isMatch) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });

    U.qsa('.view-section').forEach(function (sec) {
      var isMatch = sec.getAttribute('data-view') === validView;
      sec.hidden = !isMatch;
      sec.classList.toggle('is-active', isMatch);
    });

    var titleEl = U.qs('#view-title');
    if (titleEl) {
      titleEl.textContent = VIEW_TITLES[validView];
    }

    if (global.location.hash !== '#' + validView) {
      try {
        global.history.replaceState(null, '', '#' + validView);
      } catch (err) {
        // Ignore history restrictions on certain file:// setups
      }
    }

    setSidebarOpen(false);
    renderActiveView();
  }

  /* ------------------------------------------------------------------------
     Shared Chrome Updates (Header, Sidebar Counts, Storage Status)
     ------------------------------------------------------------------------ */

  function updateChrome() {
    var stats = P.getStats();
    var dateEl = U.qs('#current-date');
    var storageBadge = U.qs('#storage-status-badge');
    var subjectsCount = U.qs('#nav-count-subjects');
    var examsCount = U.qs('#nav-count-exams');
    var streakText = U.qs('#sidebar-streak-text');
    var storageNote = U.qs('#sidebar-storage-note');
    var aiNavStatus = U.qs('#nav-ai-status');

    if (aiNavStatus && AI) {
      var configured = AI.isConfigured();
      aiNavStatus.textContent = configured ? 'On' : 'Off';
      aiNavStatus.className = 'nav-count' + (configured ? ' badge-success' : '');
    }

    if (dateEl) {
      dateEl.textContent = U.formatReadableDate(new Date());
    }
    var storageReady = S.isAvailable();
    if (storageBadge) {
      storageBadge.textContent = storageReady ? 'Auto-save: Ready' : 'Storage: Unavailable';
      storageBadge.className = 'badge ' + (storageReady ? 'badge-success' : 'badge-warning');
    }
    if (storageNote) {
      storageNote.textContent = storageReady ? 'Auto-saved locally' : 'LocalStorage blocked';
    }
    if (subjectsCount) {
      subjectsCount.textContent = String(stats.totalSubjects);
    }
    if (examsCount) {
      examsCount.textContent = String(stats.upcomingExams.length);
    }
    if (streakText) {
      streakText.textContent = stats.streakDays === 1
        ? '1 day streak'
        : stats.streakDays + ' day streak';
    }
  }

  function renderAll() {
    updateChrome();
    renderActiveView();
  }

  function renderActiveView() {
    switch (uiState.activeView) {
      case 'dashboard':
        renderDashboard();
        break;
      case 'subjects':
        renderSubjects();
        break;
      case 'exams':
        renderExams();
        break;
      case 'timetable':
        renderTimetable();
        break;
      case 'progress':
        renderProgress();
        break;
      case 'timer':
        renderTimerView();
        break;
      case 'ai':
        renderAIView();
        break;
      case 'settings':
        renderSettings();
        break;
      default:
        renderDashboard();
    }
  }

  function checkSvg() {
    return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
  }

  function priorityBadgeClass(priority) {
    if (priority === 'high') return 'badge-danger';
    if (priority === 'low') return 'badge-neutral';
    return 'badge-warning';
  }

  /* ------------------------------------------------------------------------
     VIEW 1: DASHBOARD
     ------------------------------------------------------------------------ */

  function renderDashboard() {
    var root = U.qs('#dashboard-root');
    if (!root) return;

    var state = P.getState();
    var stats = P.getStats();
    var greetingName = state.settings.userName ? ', ' + state.settings.userName : '';
    var nextExamText = stats.nextExam
      ? stats.nextExam.name + ' is ' + U.formatCountdownLabel(stats.nextExam.daysRemaining).toLowerCase() + '.'
      : 'Add your upcoming exam dates and subjects to generate your personalised study schedule.';

    var upcomingExamsHtml = stats.upcomingExams.length === 0
      ? '<div class="empty-state empty-state-compact">' +
          '<p class="empty-title">No upcoming exams</p>' +
          '<p class="empty-text">Add an exam date to start tracking live countdowns.</p>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-dash-action="add-exam">+ Add Examination</button>' +
        '</div>'
      : '<div class="compact-list">' +
          stats.upcomingExams.slice(0, 4).map(function (exam) {
            var badgeCls = exam.daysRemaining <= 1 ? 'badge-danger' : (exam.daysRemaining <= 7 ? 'badge-warning' : 'badge-accent');
            return '<div class="compact-list-item">' +
              '<div class="compact-item-left">' +
                '<span class="subject-dot" style="background-color:' + U.escapeHtml(exam.subjectColor) + '"></span>' +
                '<div>' +
                  '<p class="compact-item-title">' + U.escapeHtml(exam.name) + '</p>' +
                  '<p class="compact-item-sub">' + U.escapeHtml(U.formatCompactDate(exam.date)) + (exam.subjectName ? ' · ' + U.escapeHtml(exam.subjectName) : '') + '</p>' +
                '</div>' +
              '</div>' +
              '<span class="badge ' + badgeCls + '">' + U.escapeHtml(U.formatCountdownLabel(exam.daysRemaining)) + '</span>' +
            '</div>';
          }).join('') +
        '</div>';

    var todayStudyItems = stats.todaySessions;
    var todayHtml = todayStudyItems.length === 0
      ? '<div class="empty-state empty-state-compact">' +
          '<p class="empty-title">No sessions scheduled for today</p>' +
          '<p class="empty-text">Generate a smart timetable to populate today&rsquo;s prioritised study plan.</p>' +
          '<button type="button" class="btn btn-primary btn-sm" data-go-view="timetable">Open Timetable Generator</button>' +
        '</div>'
      : '<div class="sessions-list">' +
          todayStudyItems.map(function (ses) {
            if (ses.type === 'break') {
              return '<div class="session-card is-break">' +
                '<div class="session-left">' +
                  '<span class="session-time-col">' + U.escapeHtml(ses.startTime + ' – ' + ses.endTime) + '</span>' +
                  '<div class="session-content"><p class="session-title">' + U.escapeHtml(ses.title) + ' (' + ses.durationMinutes + 'm)</p></div>' +
                '</div>' +
              '</div>';
            }
            return '<div class="session-card' + (ses.completed ? ' is-completed' : '') + '" style="--session-color:' + U.escapeHtml(ses.subjectColor) + '">' +
              '<div class="session-left">' +
                '<button type="button" class="check-btn' + (ses.completed ? ' is-checked' : '') + '" data-toggle-session="' + U.escapeHtml(ses.id) + '" aria-label="Mark session complete">' +
                  (ses.completed ? checkSvg() : '') +
                '</button>' +
                '<span class="session-time-col">' + U.escapeHtml(ses.startTime + ' – ' + ses.endTime) + '</span>' +
                '<div class="session-content">' +
                  '<p class="session-title">' + U.escapeHtml(ses.title) + '</p>' +
                  '<div class="session-meta">' +
                    '<span class="badge badge-neutral">' + U.escapeHtml(ses.subjectName || 'Study') + '</span>' +
                    '<span class="badge ' + (ses.type === 'revision' ? 'badge-info' : 'badge-accent') + '">' + (ses.type === 'revision' ? 'Revision' : 'Study') + '</span>' +
                    '<span class="badge badge-neutral">' + U.escapeHtml(U.formatDuration(ses.durationMinutes)) + '</span>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>';

    var upcomingSessionsHtml = stats.upcomingSessions.length === 0
      ? '<p class="form-hint">No upcoming sessions beyond today yet.</p>'
      : '<div class="compact-list">' +
          stats.upcomingSessions.slice(0, 5).map(function (ses) {
            return '<div class="compact-list-item">' +
              '<div class="compact-item-left">' +
                '<span class="subject-dot" style="background-color:' + U.escapeHtml(ses.subjectColor) + '"></span>' +
                '<div>' +
                  '<p class="compact-item-title">' + U.escapeHtml(ses.title) + '</p>' +
                  '<p class="compact-item-sub">' + U.escapeHtml(U.formatShortDate(ses.date)) + ' · ' + U.escapeHtml(ses.startTime) + ' (' + U.formatDuration(ses.durationMinutes) + ')</p>' +
                '</div>' +
              '</div>' +
              '<span class="badge ' + (ses.type === 'revision' ? 'badge-info' : 'badge-neutral') + '">' + (ses.type === 'revision' ? 'Rev' : 'Study') + '</span>' +
            '</div>';
          }).join('') +
        '</div>';

    var subjectMiniCards = stats.subjectProgress.length === 0
      ? '<p class="form-hint">Add subjects to see per-subject progress here.</p>'
      : '<div class="subject-progress-grid">' +
          stats.subjectProgress.slice(0, 6).map(function (sub) {
            return '<div class="subject-progress-card">' +
              '<div class="progress-meta-row">' +
                '<span style="display:inline-flex;align-items:center;gap:0.45rem;font-weight:600;color:var(--text-primary);">' +
                  '<span class="subject-dot" style="background-color:' + U.escapeHtml(sub.color) + '"></span>' +
                  U.escapeHtml(sub.name) +
                '</span>' +
                '<span>' + sub.percentage + '%</span>' +
              '</div>' +
              '<div class="progress-track"><div class="progress-fill" style="width:' + sub.percentage + '%;background-color:' + U.escapeHtml(sub.color) + '"></div></div>' +
              '<span class="form-hint">' + sub.completedTopics + '/' + sub.totalTopics + ' topics completed</span>' +
            '</div>';
          }).join('') +
        '</div>';

    root.innerHTML =
      '<div class="form-stack" style="gap:1.15rem;">' +
        '<section class="hero-card">' +
          '<div class="hero-content">' +
            '<span class="badge badge-accent">' + U.escapeHtml(U.getGreeting() + greetingName) + '</span>' +
            '<h2 class="hero-title">Exam Preparation Overview</h2>' +
            '<p class="hero-description">' + U.escapeHtml(nextExamText) + '</p>' +
          '</div>' +
          '<div class="hero-actions">' +
            '<button type="button" class="btn btn-secondary" data-dash-action="add-subject">+ Add Subject</button>' +
            '<button type="button" class="btn btn-primary" data-go-view="timetable">Generate Timetable</button>' +
          '</div>' +
        '</section>' +

        '<section class="stats-grid" aria-label="Key study metrics">' +
          '<article class="stat-card">' +
            '<div class="stat-header"><span class="stat-label">Subjects</span><span class="badge badge-neutral">' + stats.totalModules + ' modules</span></div>' +
            '<p class="stat-value">' + stats.totalSubjects + '</p>' +
            '<p class="stat-hint">' + (stats.totalSubjects === 1 ? '1 active subject' : stats.totalSubjects + ' active subjects') + '</p>' +
          '</article>' +
          '<article class="stat-card">' +
            '<div class="stat-header"><span class="stat-label">Topics Completed</span><span class="badge badge-neutral">' + stats.remainingTopics + ' left</span></div>' +
            '<p class="stat-value">' + stats.completedTopics + ' / ' + stats.totalTopics + '</p>' +
            '<p class="stat-hint">Across all syllabus modules</p>' +
          '</article>' +
          '<article class="stat-card">' +
            '<div class="stat-header"><span class="stat-label">Syllabus Progress</span><span class="badge badge-accent">Live</span></div>' +
            '<p class="stat-value">' + stats.overallPercentage + '%</p>' +
            '<div class="progress-track"><div class="progress-fill" style="width:' + stats.overallPercentage + '%"></div></div>' +
          '</article>' +
          '<article class="stat-card">' +
            '<div class="stat-header"><span class="stat-label">Next Exam</span><span class="badge ' + (stats.nextExam ? (stats.nextExam.daysRemaining <= 3 ? 'badge-danger' : 'badge-warning') : 'badge-neutral') + '">' + (stats.nextExam ? 'Countdown' : 'None') + '</span></div>' +
            '<p class="stat-value">' + (stats.nextExam ? (stats.nextExam.daysRemaining === 0 ? 'Today' : stats.nextExam.daysRemaining + 'd') : '—') + '</p>' +
            '<p class="stat-hint">' + U.escapeHtml(stats.nextExam ? stats.nextExam.name : 'No upcoming exam set') + '</p>' +
          '</article>' +
        '</section>' +

        '<section class="dashboard-grid">' +
          '<div class="panel-card">' +
            '<div class="panel-header">' +
              '<h3 class="panel-title">Today&rsquo;s Study Schedule</h3>' +
              '<span class="badge badge-neutral">' + U.formatDuration(stats.totalStudiedToday) + ' / ' + U.formatDuration(stats.dailyGoalMinutes) + ' goal</span>' +
            '</div>' +
            '<div class="progress-track progress-track-lg"><div class="progress-fill" style="width:' + stats.dailyProgressPct + '%"></div></div>' +
            todayHtml +
          '</div>' +
          '<div class="form-stack">' +
            '<div class="panel-card">' +
              '<div class="panel-header">' +
                '<h3 class="panel-title">Upcoming Examinations</h3>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-go-view="exams">Manage</button>' +
              '</div>' +
              upcomingExamsHtml +
            '</div>' +
            '<div class="panel-card">' +
              '<div class="panel-header">' +
                '<h3 class="panel-title">Upcoming Sessions</h3>' +
                '<button type="button" class="btn btn-ghost btn-sm" data-go-view="timetable">View All</button>' +
              '</div>' +
              upcomingSessionsHtml +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="panel-card">' +
          '<div class="panel-header">' +
            '<h3 class="panel-title">Subject Progress</h3>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-go-view="subjects">Manage Subjects</button>' +
          '</div>' +
          subjectMiniCards +
        '</section>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     VIEW 2: SUBJECTS, MODULES & TOPICS
     ------------------------------------------------------------------------ */

  function renderSubjects() {
    var root = U.qs('#subjects-root');
    if (!root) return;

    var state = P.getState();
    if (state.subjects.length === 0) {
      root.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg></div>' +
          '<p class="empty-title">No subjects added yet</p>' +
          '<p class="empty-text">Create your first subject, add modules, and list topics with estimated study times so the smart timetable can schedule them automatically.</p>' +
          '<button type="button" class="btn btn-primary" data-action="open-add-subject">+ Add Your First Subject</button>' +
        '</div>';
      return;
    }

    root.innerHTML = '<div class="subjects-list">' + state.subjects.map(function (sub) {
      var isExpanded = uiState.expandedSubjects[sub.id] !== false;
      var totalTopics = 0;
      var completedTopics = 0;
      var totalMins = 0;
      sub.modules.forEach(function (m) {
        m.topics.forEach(function (t) {
          totalTopics += 1;
          totalMins += t.durationMinutes;
          if (t.completed) completedTopics += 1;
        });
      });
      var pct = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
      var examDays = sub.examDate ? U.diffDaysFromToday(sub.examDate) : null;

      var modulesHtml = sub.modules.length === 0
        ? '<p class="form-hint">No modules yet. Click &ldquo;+ Module&rdquo; to break this subject into chapters or units.</p>'
        : sub.modules.map(function (mod) {
            var topicsHtml = mod.topics.length === 0
              ? '<p class="module-empty-msg">No topics in this module yet.</p>'
              : '<div class="topics-list">' + mod.topics.map(function (top) {
                  return '<div class="topic-row' + (top.completed ? ' is-completed' : '') + '">' +
                    '<div class="topic-main">' +
                      '<button type="button" class="check-btn' + (top.completed ? ' is-checked' : '') + '" data-action="toggle-topic" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '" data-topic-id="' + U.escapeHtml(top.id) + '" aria-label="Mark topic completed">' +
                        (top.completed ? checkSvg() : '') +
                      '</button>' +
                      '<div class="topic-info">' +
                        '<p class="topic-name">' + U.escapeHtml(top.name) + '</p>' +
                        '<div class="topic-badges">' +
                          '<span class="badge ' + priorityBadgeClass(top.priority) + '">' + U.escapeHtml(U.PRIORITY_LABELS[top.priority]) + '</span>' +
                          '<span class="badge badge-neutral">Diff ' + top.difficulty + '/5</span>' +
                          '<span class="badge badge-neutral">' + U.escapeHtml(U.formatDuration(top.durationMinutes)) + '</span>' +
                        '</div>' +
                        (top.notes ? '<p class="topic-note">' + U.escapeHtml(top.notes) + '</p>' : '') +
                      '</div>' +
                    '</div>' +
                    '<div class="topic-actions">' +
                      '<button type="button" class="btn btn-ghost btn-xs" data-action="explain-topic" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '" data-topic-id="' + U.escapeHtml(top.id) + '">Explain</button>' +
                      '<button type="button" class="btn btn-ghost btn-xs" data-action="edit-topic" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '" data-topic-id="' + U.escapeHtml(top.id) + '">Edit</button>' +
                      '<button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-topic" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '" data-topic-id="' + U.escapeHtml(top.id) + '">Delete</button>' +
                    '</div>' +
                  '</div>';
                }).join('') + '</div>';

            return '<div class="module-box">' +
              '<div class="module-header">' +
                '<div class="module-title-wrap">' +
                  '<span class="module-title">' + U.escapeHtml(mod.name) + '</span>' +
                  '<span class="badge badge-neutral">' + mod.topics.length + ' topics</span>' +
                '</div>' +
                '<div class="module-actions">' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="add-topic" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '">+ Topic</button>' +
                  '<button type="button" class="btn btn-ghost btn-xs" data-action="edit-module" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '">Rename</button>' +
                  '<button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-module" data-subject-id="' + U.escapeHtml(sub.id) + '" data-module-id="' + U.escapeHtml(mod.id) + '">Delete</button>' +
                '</div>' +
              '</div>' +
              topicsHtml +
            '</div>';
          }).join('');

      return '<article class="subject-card" style="--subject-color:' + U.escapeHtml(sub.color) + '">' +
        '<div class="subject-card-header">' +
          '<div class="subject-title-group">' +
            '<div class="subject-name-row">' +
              '<span class="subject-dot" style="background-color:' + U.escapeHtml(sub.color) + '"></span>' +
              '<h3 class="subject-name">' + U.escapeHtml(sub.name) + '</h3>' +
              (sub.examDate ? '<span class="badge ' + (examDays !== null && examDays < 0 ? 'badge-neutral' : (examDays <= 3 ? 'badge-danger' : 'badge-accent')) + '">' + U.escapeHtml(U.formatCountdownLabel(examDays)) + '</span>' : '') +
            '</div>' +
            '<div class="subject-meta-row">' +
              '<span class="badge badge-neutral">Difficulty: ' + sub.difficulty + '/5</span>' +
              '<span class="badge badge-neutral">Confidence: ' + sub.confidence + '/5</span>' +
              '<span class="badge badge-neutral">' + U.escapeHtml(U.formatDuration(totalMins)) + ' total</span>' +
            '</div>' +
            '<div class="subject-progress-inline">' +
              '<div class="progress-meta-row"><span>Syllabus</span><span>' + completedTopics + '/' + totalTopics + ' (' + pct + '%)</span></div>' +
              '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%;background-color:' + U.escapeHtml(sub.color) + '"></div></div>' +
            '</div>' +
          '</div>' +
          '<div class="subject-actions">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="add-module" data-subject-id="' + U.escapeHtml(sub.id) + '">+ Module</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="edit-subject" data-subject-id="' + U.escapeHtml(sub.id) + '">Edit</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-subject" data-subject-id="' + U.escapeHtml(sub.id) + '">Delete</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-expand" data-subject-id="' + U.escapeHtml(sub.id) + '">' + (isExpanded ? 'Collapse' : 'Expand') + '</button>' +
          '</div>' +
        '</div>' +
        (isExpanded ? '<div class="subject-body">' + modulesHtml + '</div>' : '') +
      '</article>';
    }).join('') + '</div>';
  }

  function colorPickerHtml(selectedColor) {
    var safeSelected = U.sanitizeColor(selectedColor);
    return '<div class="color-picker-row">' +
      U.SUBJECT_COLORS.map(function (hex) {
        return '<label class="color-swatch" title="' + hex + '">' +
          '<input type="radio" name="color" value="' + hex + '"' + (safeSelected === hex ? ' checked' : '') + '>' +
          '<span class="color-swatch-dot" style="background-color:' + hex + '"></span>' +
        '</label>';
      }).join('') +
    '</div>';
  }

  function openSubjectModal(existing) {
    var isEdit = Boolean(existing);
    var defaultColor = isEdit ? existing.color : U.SUBJECT_COLORS[P.getState().subjects.length % U.SUBJECT_COLORS.length];

    var html =
      '<form id="subject-modal-form" class="form-stack" novalidate>' +
        '<div class="form-field">' +
          '<label for="sub-name">Subject Name *</label>' +
          '<input type="text" id="sub-name" name="name" maxlength="80" value="' + U.escapeHtml(isEdit ? existing.name : '') + '" placeholder="e.g., Data Structures & Algorithms" required>' +
        '</div>' +
        '<div class="form-field">' +
          '<span class="field-label-text">Subject Colour</span>' +
          colorPickerHtml(defaultColor) +
        '</div>' +
        '<div class="form-grid form-grid-2">' +
          '<div class="form-field">' +
            '<label for="sub-difficulty">Difficulty (1–5)</label>' +
            '<select id="sub-difficulty" name="difficulty">' +
              [1, 2, 3, 4, 5].map(function (n) {
                var sel = (isEdit ? existing.difficulty : 3) === n ? ' selected' : '';
                return '<option value="' + n + '"' + sel + '>' + n + ' — ' + U.DIFFICULTY_LABELS[n] + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<div class="form-field">' +
            '<label for="sub-confidence">Personal Confidence (1–5)</label>' +
            '<select id="sub-confidence" name="confidence">' +
              [1, 2, 3, 4, 5].map(function (n) {
                var sel = (isEdit ? existing.confidence : 3) === n ? ' selected' : '';
                return '<option value="' + n + '"' + sel + '>' + n + ' — ' + U.CONFIDENCE_LABELS[n] + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="form-field">' +
          '<label for="sub-exam-date">Examination Date (optional)</label>' +
          '<input type="date" id="sub-exam-date" name="examDate" value="' + U.escapeHtml(isEdit ? existing.examDate : '') + '">' +
        '</div>' +
        '<p class="form-error" id="subject-modal-error" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Save Changes' : 'Add Subject') + '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Subject' : 'Add Subject', html, function (container) {
      container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      var form = container.querySelector('#subject-modal-form');
      var errEl = container.querySelector('#subject-modal-error');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(form);
        var payload = {
          name: fd.get('name'),
          color: fd.get('color') || defaultColor,
          difficulty: Number(fd.get('difficulty')),
          confidence: Number(fd.get('confidence')),
          examDate: fd.get('examDate') || ''
        };
        var res = isEdit ? P.updateSubject(existing.id, payload) : P.addSubject(payload);
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.hidden = false;
          return;
        }
        closeModal();
        showToast(isEdit ? 'Subject updated.' : 'Subject added.', 'success');
        renderAll();
      });
    });
  }

  function openModuleModal(subjectId, existing) {
    var isEdit = Boolean(existing);
    var html =
      '<form id="module-modal-form" class="form-stack" novalidate>' +
        '<div class="form-field">' +
          '<label for="mod-name">Module / Chapter Name *</label>' +
          '<input type="text" id="mod-name" name="name" maxlength="100" value="' + U.escapeHtml(isEdit ? existing.name : '') + '" placeholder="e.g., Unit 2: Trees & Graphs" required>' +
        '</div>' +
        '<p class="form-error" id="module-modal-error" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Save Name' : 'Add Module') + '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Rename Module' : 'Add Module', html, function (container) {
      container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      var form = container.querySelector('#module-modal-form');
      var errEl = container.querySelector('#module-modal-error');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = new FormData(form).get('name');
        var res = isEdit ? P.updateModule(subjectId, existing.id, name) : P.addModule(subjectId, name);
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.hidden = false;
          return;
        }
        closeModal();
        showToast(isEdit ? 'Module renamed.' : 'Module added.', 'success');
        renderAll();
      });
    });
  }

  function openTopicModal(subjectId, moduleId, existing) {
    var isEdit = Boolean(existing);
    var html =
      '<form id="topic-modal-form" class="form-stack" novalidate>' +
        '<div class="form-field">' +
          '<label for="top-name">Topic Name *</label>' +
          '<input type="text" id="top-name" name="name" maxlength="120" value="' + U.escapeHtml(isEdit ? existing.name : '') + '" placeholder="e.g., Binary Search Tree Operations" required>' +
        '</div>' +
        '<div class="form-grid form-grid-3">' +
          '<div class="form-field">' +
            '<label for="top-duration">Duration (mins) *</label>' +
            '<input type="number" id="top-duration" name="durationMinutes" min="10" max="480" step="5" value="' + (isEdit ? existing.durationMinutes : 45) + '" required>' +
          '</div>' +
          '<div class="form-field">' +
            '<label for="top-difficulty">Difficulty</label>' +
            '<select id="top-difficulty" name="difficulty">' +
              [1, 2, 3, 4, 5].map(function (n) {
                var sel = (isEdit ? existing.difficulty : 3) === n ? ' selected' : '';
                return '<option value="' + n + '"' + sel + '>' + n + ' (' + U.DIFFICULTY_LABELS[n] + ')</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<div class="form-field">' +
            '<label for="top-priority">Priority</label>' +
            '<select id="top-priority" name="priority">' +
              ['high', 'medium', 'low'].map(function (p) {
                var sel = (isEdit ? existing.priority : 'medium') === p ? ' selected' : '';
                return '<option value="' + p + '"' + sel + '>' + U.PRIORITY_LABELS[p] + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="form-field">' +
          '<label for="top-notes">Notes (optional)</label>' +
          '<textarea id="top-notes" name="notes" placeholder="Key formulas, textbook pages, or practice questions...">' + U.escapeHtml(isEdit ? existing.notes : '') + '</textarea>' +
        '</div>' +
        (isEdit
          ? '<label class="checkbox-label"><input type="checkbox" name="completed"' + (existing.completed ? ' checked' : '') + '><span>Mark topic as completed</span></label>'
          : '') +
        '<p class="form-error" id="topic-modal-error" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Save Topic' : 'Add Topic') + '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Topic' : 'Add Topic', html, function (container) {
      container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      var form = container.querySelector('#topic-modal-form');
      var errEl = container.querySelector('#topic-modal-error');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(form);
        var payload = {
          name: fd.get('name'),
          durationMinutes: Number(fd.get('durationMinutes')),
          difficulty: Number(fd.get('difficulty')),
          priority: fd.get('priority'),
          notes: fd.get('notes'),
          completed: isEdit ? fd.get('completed') === 'on' : false
        };
        var res = isEdit
          ? P.updateTopic(subjectId, moduleId, existing.id, payload)
          : P.addTopic(subjectId, moduleId, payload);
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.hidden = false;
          return;
        }
        closeModal();
        showToast(isEdit ? 'Topic updated.' : 'Topic added.', 'success');
        renderAll();
      });
    });
  }

  /* ------------------------------------------------------------------------
     VIEW 3: EXAMINATIONS
     ------------------------------------------------------------------------ */

  function renderExams() {
    var root = U.qs('#exams-root');
    if (!root) return;

    var exams = P.getSortedExams();
    if (exams.length === 0) {
      root.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg></div>' +
          '<p class="empty-title">No examinations scheduled</p>' +
          '<p class="empty-text">Add your exam dates to unlock accurate countdowns and automatic urgency weighting in the timetable generator.</p>' +
          '<button type="button" class="btn btn-primary" data-action="open-add-exam">+ Add Examination</button>' +
        '</div>';
      return;
    }

    root.innerHTML = '<div class="exams-grid">' + exams.map(function (exam) {
      var badgeCls = exam.isPast
        ? 'badge-neutral'
        : (exam.daysRemaining <= 1 ? 'badge-danger' : (exam.daysRemaining <= 7 ? 'badge-warning' : 'badge-success'));
      var statusLabel = exam.isPast ? 'Passed' : (exam.daysRemaining === 0 ? 'Exam Today' : 'Upcoming');

      return '<article class="exam-card' + (exam.isPast ? ' is-past' : '') + '" style="--exam-color:' + U.escapeHtml(exam.subjectColor) + '">' +
        '<div class="exam-card-top">' +
          '<div>' +
            '<h3 class="exam-name">' + U.escapeHtml(exam.name) + '</h3>' +
            '<p class="exam-date-text">' + U.escapeHtml(U.formatReadableDate(exam.date)) + '</p>' +
          '</div>' +
          '<span class="badge ' + badgeCls + '">' + statusLabel + '</span>' +
        '</div>' +
        '<p class="exam-countdown-value">' + U.escapeHtml(U.formatCountdownLabel(exam.daysRemaining)) + '</p>' +
        (exam.subjectName ? '<span class="badge badge-neutral" style="align-self:flex-start;"><span class="subject-dot" style="background-color:' + U.escapeHtml(exam.subjectColor) + '"></span>' + U.escapeHtml(exam.subjectName) + '</span>' : '') +
        (exam.notes ? '<p class="topic-note">' + U.escapeHtml(exam.notes) + '</p>' : '') +
        '<div class="exam-card-footer">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="plan-for-exam" data-exam-date="' + U.escapeHtml(exam.date) + '" ' + (exam.isPast ? 'disabled' : '') + '>Plan for this Exam</button>' +
          '<div>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="edit-exam" data-exam-id="' + U.escapeHtml(exam.id) + '">Edit</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-exam" data-exam-id="' + U.escapeHtml(exam.id) + '">Delete</button>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }

  function openExamModal(existing) {
    var isEdit = Boolean(existing);
    var subjects = P.getState().subjects;
    var defaultDate = isEdit ? existing.date : U.addDaysISO(U.getTodayISO(), 7);

    var html =
      '<form id="exam-modal-form" class="form-stack" novalidate>' +
        '<div class="form-field">' +
          '<label for="exam-name">Examination Name *</label>' +
          '<input type="text" id="exam-name" name="name" maxlength="100" value="' + U.escapeHtml(isEdit ? existing.name : '') + '" placeholder="e.g., Operating Systems Mid-Sem" required>' +
        '</div>' +
        '<div class="form-grid form-grid-2">' +
          '<div class="form-field">' +
            '<label for="exam-date">Examination Date *</label>' +
            '<input type="date" id="exam-date" name="date" value="' + U.escapeHtml(defaultDate) + '" required>' +
          '</div>' +
          '<div class="form-field">' +
            '<label for="exam-subject">Linked Subject (optional)</label>' +
            '<select id="exam-subject" name="subjectId">' +
              '<option value="">None</option>' +
              subjects.map(function (s) {
                var sel = isEdit && existing.subjectId === s.id ? ' selected' : '';
                return '<option value="' + U.escapeHtml(s.id) + '"' + sel + '>' + U.escapeHtml(s.name) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="form-field">' +
          '<label for="exam-notes">Notes (optional)</label>' +
          '<textarea id="exam-notes" name="notes" placeholder="Room number, syllabus scope, exam duration...">' + U.escapeHtml(isEdit ? existing.notes : '') + '</textarea>' +
        '</div>' +
        '<p class="form-error" id="exam-modal-error" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Save Exam' : 'Add Examination') + '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Examination' : 'Add Examination', html, function (container) {
      container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      var form = container.querySelector('#exam-modal-form');
      var errEl = container.querySelector('#exam-modal-error');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(form);
        var payload = {
          name: fd.get('name'),
          date: fd.get('date'),
          subjectId: fd.get('subjectId'),
          notes: fd.get('notes')
        };
        var res = isEdit ? P.updateExam(existing.id, payload) : P.addExam(payload);
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.hidden = false;
          return;
        }
        closeModal();
        showToast(isEdit ? 'Examination updated.' : 'Examination added.', 'success');
        renderAll();
      });
    });
  }

  /* ------------------------------------------------------------------------
     VIEW 4: SMART TIMETABLE GENERATOR
     ------------------------------------------------------------------------ */

  function populateGeneratorForm() {
    var state = P.getState();
    var tt = state.timetable;
    var s = state.settings;

    var panel = U.qs('#timetable-generator-panel');
    if (panel) {
      panel.hidden = !uiState.generatorOpen;
    }

    var targetInput = U.qs('#gen-target-date');
    var hoursInput = U.qs('#gen-daily-hours');
    var startInput = U.qs('#gen-start-time');
    var breakMinsInput = U.qs('#gen-break-mins');
    var breakEveryInput = U.qs('#gen-break-every');
    var revRatioSelect = U.qs('#gen-revision-ratio');
    var includeRevCheck = U.qs('#gen-include-revision');
    var subjectsList = U.qs('#gen-subjects-list');

    if (targetInput && !targetInput.value) {
      var upcoming = P.getSortedExams().filter(function (e) { return !e.isPast; });
      targetInput.value = tt.targetDate || (upcoming.length > 0 ? upcoming[upcoming.length - 1].date : U.addDaysISO(U.getTodayISO(), 7));
    }
    if (hoursInput) hoursInput.value = s.dailyAvailableHours;
    if (startInput) startInput.value = s.startTime;
    if (breakMinsInput) breakMinsInput.value = s.breakMinutes;
    if (breakEveryInput) breakEveryInput.value = s.breakEveryMinutes;
    if (revRatioSelect) revRatioSelect.value = String(s.revisionReserveRatio);
    if (includeRevCheck) includeRevCheck.checked = s.includeRevision;

    if (subjectsList) {
      if (state.subjects.length === 0) {
        subjectsList.innerHTML = '<span class="form-hint">No subjects added yet. Add subjects in the Subjects tab first.</span>';
      } else {
        var included = tt.includedSubjectIds && tt.includedSubjectIds.length > 0
          ? tt.includedSubjectIds
          : state.subjects.map(function (sub) { return sub.id; });
        subjectsList.innerHTML = state.subjects.map(function (sub) {
          var isChecked = included.indexOf(sub.id) !== -1;
          return '<label class="checkbox-chip">' +
            '<input type="checkbox" name="subjectIds" value="' + U.escapeHtml(sub.id) + '"' + (isChecked ? ' checked' : '') + '>' +
            '<span class="subject-dot" style="background-color:' + U.escapeHtml(sub.color) + '"></span>' +
            '<span>' + U.escapeHtml(sub.name) + '</span>' +
          '</label>';
        }).join('');
      }
    }
  }

  function renderTimetable() {
    populateGeneratorForm();
    var root = U.qs('#timetable-root');
    if (!root) return;

    var state = P.getState();
    var tt = state.timetable;

    if (!tt.generatedAt) {
      root.innerHTML =
        '<div class="empty-state">' +
          '<p class="empty-title">No timetable generated yet</p>' +
          '<p class="empty-text">Configure your exam date, daily hours, and subjects above, then click &ldquo;Generate Smart Timetable&rdquo;.</p>' +
        '</div>';
      return;
    }

    var warningsHtml = tt.warnings.length > 0
      ? '<div class="warnings-stack">' +
          tt.warnings.map(function (w) {
            return '<div class="alert-banner alert-warning"><span>' + U.escapeHtml(w) + '</span></div>';
          }).join('') +
        '</div>'
      : '';

    var summaryHtml =
      '<div class="timetable-summary-bar">' +
        '<div class="mini-stat"><span class="mini-stat-label">Preparation Days</span><span class="mini-stat-value">' + tt.preparationDays + '</span></div>' +
        '<div class="mini-stat"><span class="mini-stat-label">Syllabus Remaining</span><span class="mini-stat-value">' + U.formatDuration(tt.totalEstimatedMinutes) + '</span></div>' +
        '<div class="mini-stat"><span class="mini-stat-label">Scheduled Study</span><span class="mini-stat-value">' + U.formatDuration(tt.scheduledStudyMinutes) + '</span></div>' +
        '<div class="mini-stat"><span class="mini-stat-label">Unscheduled Topics</span><span class="mini-stat-value" style="color:' + (tt.unscheduledTopics.length > 0 ? 'var(--danger-text)' : 'inherit') + '">' + tt.unscheduledTopics.length + '</span></div>' +
      '</div>';

    var daysHtml = '';
    if (tt.days.length === 0) {
      daysHtml =
        '<div class="panel-card"><div class="empty-state empty-state-compact">' +
          '<p class="empty-title">No study days scheduled</p>' +
          '<p class="empty-text">Check the notice above to adjust your exam date, subjects, or available hours.</p>' +
        '</div></div>';
    } else {
      var activeDay = tt.days.find(function (d) { return d.date === uiState.selectedDayDate; }) || tt.days[0];
      uiState.selectedDayDate = activeDay.date;
      var todayISO = U.getTodayISO();

      var dayTabs = '<div class="day-tabs" role="tablist" aria-label="Schedule days">' +
        tt.days.map(function (day, idx) {
          var isSel = day.date === activeDay.date;
          var label = day.date === todayISO ? 'Today' : ('Day ' + (idx + 1));
          return '<button type="button" role="tab" aria-selected="' + isSel + '" class="day-tab' + (isSel ? ' is-active' : '') + '" data-action="select-day" data-date="' + U.escapeHtml(day.date) + '">' +
            '<span class="day-tab-title">' + label + (day.isFinalRevision ? ' · Rev' : '') + '</span>' +
            '<span class="day-tab-sub">' + U.escapeHtml(U.formatShortDate(day.date)) + ' · ' + U.formatDuration(day.studyMinutes) + '</span>' +
          '</button>';
        }).join('') +
      '</div>';

      var daySessionsHtml = activeDay.sessions.map(function (ses) {
        if (ses.type === 'break') {
          return '<div class="session-card is-break">' +
            '<div class="session-left">' +
              '<span class="session-time-col">' + U.escapeHtml(ses.startTime + ' – ' + ses.endTime) + '</span>' +
              '<div class="session-content">' +
                '<p class="session-title">' + U.escapeHtml(ses.title) + '</p>' +
                '<span class="form-hint">' + ses.durationMinutes + ' min · ' + U.escapeHtml(ses.notes || 'Rest and recharge') + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="session-actions">' +
              '<button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-session" data-session-id="' + U.escapeHtml(ses.id) + '">Remove</button>' +
            '</div>' +
          '</div>';
        }
        return '<div class="session-card' + (ses.completed ? ' is-completed' : '') + '" style="--session-color:' + U.escapeHtml(ses.subjectColor) + '">' +
          '<div class="session-left">' +
            '<button type="button" class="check-btn' + (ses.completed ? ' is-checked' : '') + '" data-toggle-session="' + U.escapeHtml(ses.id) + '" aria-label="Toggle session completion">' +
              (ses.completed ? checkSvg() : '') +
            '</button>' +
            '<span class="session-time-col">' + U.escapeHtml(ses.startTime + ' – ' + ses.endTime) + '</span>' +
            '<div class="session-content">' +
              '<p class="session-title">' + U.escapeHtml(ses.title) + (ses.partLabel ? ' <span class="badge badge-neutral">' + U.escapeHtml(ses.partLabel) + '</span>' : '') + '</p>' +
              '<div class="session-meta">' +
                '<span class="badge badge-neutral">' + U.escapeHtml(ses.subjectName || 'Study') + '</span>' +
                (ses.moduleName ? '<span class="badge badge-neutral">' + U.escapeHtml(ses.moduleName) + '</span>' : '') +
                '<span class="badge ' + (ses.type === 'revision' ? 'badge-info' : 'badge-accent') + '">' + (ses.type === 'revision' ? 'Revision' : 'Study') + '</span>' +
                '<span class="badge ' + priorityBadgeClass(ses.priority) + '">' + U.escapeHtml(U.PRIORITY_LABELS[ses.priority]) + '</span>' +
                '<span class="badge badge-neutral">' + U.formatDuration(ses.durationMinutes) + '</span>' +
              '</div>' +
              (ses.notes ? '<p class="topic-note">' + U.escapeHtml(ses.notes) + '</p>' : '') +
            '</div>' +
          '</div>' +
          '<div class="session-actions">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="edit-session" data-session-id="' + U.escapeHtml(ses.id) + '">Edit</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-session" data-session-id="' + U.escapeHtml(ses.id) + '">Delete</button>' +
          '</div>' +
        '</div>';
      }).join('');

      daysHtml = dayTabs +
        '<div class="panel-card">' +
          '<div class="panel-header">' +
            '<div>' +
              '<h3 class="panel-title">' + U.escapeHtml(U.formatReadableDate(activeDay.date)) + (activeDay.isFinalRevision ? ' <span class="badge badge-info">Final Revision Day</span>' : '') + '</h3>' +
              '<p class="form-hint">Study: ' + U.formatDuration(activeDay.studyMinutes) + ' · Breaks: ' + U.formatDuration(activeDay.breakMinutes) + ' · Total: ' + U.formatDuration(activeDay.totalMinutes) + ' (limit: ' + U.formatDuration(tt.dailyHours * 60) + ')</p>' +
            '</div>' +
          '</div>' +
          '<div class="sessions-list">' + daySessionsHtml + '</div>' +
        '</div>';
    }

    var unscheduledHtml = tt.unscheduledTopics.length === 0
      ? ''
      : '<div class="panel-card unscheduled-card">' +
          '<div class="panel-header">' +
            '<h3 class="panel-title">Unscheduled Topics (' + tt.unscheduledTopics.length + ')</h3>' +
            '<span class="badge badge-danger">Needs more time</span>' +
          '</div>' +
          '<p class="form-hint" style="color:var(--warning-text);">These topics were NOT discarded. Increase daily study hours, extend the target date, or lower revision reserve to fit them in.</p>' +
          '<div class="compact-list">' +
            tt.unscheduledTopics.map(function (t) {
              return '<div class="unscheduled-item">' +
                '<div class="compact-item-left">' +
                  '<span class="subject-dot" style="background-color:' + U.escapeHtml(t.subjectColor) + '"></span>' +
                  '<div>' +
                    '<p class="compact-item-title">' + U.escapeHtml(t.topicName) + '</p>' +
                    '<p class="compact-item-sub">' + U.escapeHtml(t.subjectName + ' · ' + t.moduleName + ' · ' + t.reason) + '</p>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;gap:0.35rem;flex-shrink:0;">' +
                  '<span class="badge ' + priorityBadgeClass(t.priority) + '">' + U.escapeHtml(U.PRIORITY_LABELS[t.priority]) + '</span>' +
                  '<span class="badge badge-neutral">' + U.formatDuration(t.remainingMinutes) + '</span>' +
                '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>';

    root.innerHTML = '<div class="form-stack">' + warningsHtml + summaryHtml + daysHtml + unscheduledHtml + '</div>';
  }

  function handleGenerateSubmit(event) {
    if (event) event.preventDefault();
    var form = U.qs('#timetable-form');
    var errEl = U.qs('#gen-form-error');
    if (!form) return;

    var fd = new FormData(form);
    var targetDate = String(fd.get('targetDate') || '').trim();
    var dailyHours = Number(fd.get('dailyHours'));
    var startTime = String(fd.get('startTime') || '09:00');
    var breakMinutes = Number(fd.get('breakMinutes'));
    var breakEveryMinutes = Number(fd.get('breakEveryMinutes'));
    var revisionReserveRatio = Number(fd.get('revisionReserveRatio'));
    var includeRevision = fd.get('includeRevision') === 'on';
    var preserveCompleted = fd.get('preserveCompleted') === 'on';
    var includedSubjectIds = fd.getAll('subjectIds');

    if (!U.isValidISODate(targetDate)) {
      if (errEl) { errEl.textContent = 'Please select a valid target examination date.'; errEl.hidden = false; }
      return;
    }
    if (!Number.isFinite(dailyHours) || dailyHours < 0.5 || dailyHours > 16) {
      if (errEl) { errEl.textContent = 'Daily study hours must be between 0.5 and 16.'; errEl.hidden = false; }
      return;
    }
    if (!Number.isFinite(breakMinutes) || breakMinutes < 0 || breakMinutes > 60) {
      if (errEl) { errEl.textContent = 'Break duration must be between 0 and 60 minutes.'; errEl.hidden = false; }
      return;
    }
    if (errEl) errEl.hidden = true;

    var result = P.generateTimetable({
      targetDate: targetDate,
      dailyHours: dailyHours,
      startTime: startTime,
      breakMinutes: breakMinutes,
      breakEveryMinutes: breakEveryMinutes,
      includeRevision: includeRevision,
      revisionReserveRatio: revisionReserveRatio,
      preserveCompleted: preserveCompleted,
      includedSubjectIds: includedSubjectIds
    });

    uiState.selectedDayDate = result.days.length > 0 ? result.days[0].date : null;
    showToast(
      result.days.length > 0
        ? 'Smart timetable generated across ' + result.days.length + ' day(s).'
        : 'Timetable updated — review warnings below.',
      result.days.length > 0 ? 'success' : ''
    );
    renderAll();
  }

  function openSessionEditModal(session) {
    var html =
      '<form id="session-modal-form" class="form-stack" novalidate>' +
        '<div class="form-field">' +
          '<label for="ses-title">Session Title *</label>' +
          '<input type="text" id="ses-title" name="title" value="' + U.escapeHtml(session.title) + '" required>' +
        '</div>' +
        '<div class="form-grid form-grid-3">' +
          '<div class="form-field">' +
            '<label for="ses-start">Start Time</label>' +
            '<input type="time" id="ses-start" name="startTime" value="' + U.escapeHtml(session.startTime) + '" required>' +
          '</div>' +
          '<div class="form-field">' +
            '<label for="ses-dur">Duration (mins)</label>' +
            '<input type="number" id="ses-dur" name="durationMinutes" min="5" max="480" value="' + session.durationMinutes + '" required>' +
          '</div>' +
          '<div class="form-field">' +
            '<label for="ses-type">Type</label>' +
            '<select id="ses-type" name="type">' +
              '<option value="study"' + (session.type === 'study' ? ' selected' : '') + '>Study</option>' +
              '<option value="revision"' + (session.type === 'revision' ? ' selected' : '') + '>Revision</option>' +
              '<option value="break"' + (session.type === 'break' ? ' selected' : '') + '>Break</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="form-field">' +
          '<label for="ses-notes">Notes</label>' +
          '<textarea id="ses-notes" name="notes">' + U.escapeHtml(session.notes || '') + '</textarea>' +
        '</div>' +
        '<p class="form-error" id="session-modal-error" hidden></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Save Session</button>' +
        '</div>' +
      '</form>';

    openModal('Edit Study Session', html, function (container) {
      container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
      var form = container.querySelector('#session-modal-form');
      var errEl = container.querySelector('#session-modal-error');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(form);
        var res = P.updateSession(session.id, {
          title: fd.get('title'),
          startTime: fd.get('startTime'),
          durationMinutes: Number(fd.get('durationMinutes')),
          type: fd.get('type'),
          notes: fd.get('notes')
        });
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.hidden = false;
          return;
        }
        closeModal();
        showToast('Session updated.', 'success');
        renderAll();
      });
    });
  }

  /* ------------------------------------------------------------------------
     VIEW 5: PROGRESS ANALYTICS
     ------------------------------------------------------------------------ */

  function renderProgress() {
    var root = U.qs('#progress-root');
    if (!root) return;

    var stats = P.getStats();
    var maxBarMins = Math.max(60, Math.max.apply(null, stats.last7Days.map(function (d) { return d.minutes; })));

    var chartHtml = '<div class="chart-bars">' +
      stats.last7Days.map(function (day) {
        var heightPct = Math.round((day.minutes / maxBarMins) * 100);
        return '<div class="chart-bar-col">' +
          '<span class="chart-bar-value">' + (day.minutes > 0 ? U.formatDuration(day.minutes) : '0') + '</span>' +
          '<div class="chart-bar-track"><div class="chart-bar-fill" style="height:' + heightPct + '%"></div></div>' +
          '<span class="chart-bar-label">' + U.escapeHtml(day.label) + '</span>' +
        '</div>';
      }).join('') +
    '</div>';

    var subjectsHtml = stats.subjectProgress.length === 0
      ? '<div class="empty-state empty-state-compact"><p class="empty-title">No subjects yet</p><p class="empty-text">Add subjects and topics to track subject-wise completion percentages.</p></div>'
      : '<div class="subject-progress-grid">' +
          stats.subjectProgress.map(function (sub) {
            return '<div class="subject-progress-card">' +
              '<div class="progress-meta-row">' +
                '<span style="display:inline-flex;align-items:center;gap:0.45rem;font-weight:700;color:var(--text-primary);">' +
                  '<span class="subject-dot" style="background-color:' + U.escapeHtml(sub.color) + '"></span>' +
                  U.escapeHtml(sub.name) +
                '</span>' +
                '<span class="badge badge-neutral">' + sub.percentage + '%</span>' +
              '</div>' +
              '<div class="progress-track"><div class="progress-fill" style="width:' + sub.percentage + '%;background-color:' + U.escapeHtml(sub.color) + '"></div></div>' +
              '<p class="form-hint">' + sub.completedTopics + ' completed · ' + sub.remainingTopics + ' remaining (' + U.formatDuration(sub.remainingMinutes) + ' left)</p>' +
            '</div>';
          }).join('') +
        '</div>';

    root.innerHTML =
      '<div class="form-stack" style="gap:1.15rem;">' +
        '<div class="stats-grid">' +
          '<div class="stat-card"><span class="stat-label">Overall Completion</span><p class="stat-value">' + stats.overallPercentage + '%</p><span class="stat-hint">' + stats.completedTopics + ' of ' + stats.totalTopics + ' topics</span></div>' +
          '<div class="stat-card"><span class="stat-label">Study Streak</span><p class="stat-value">' + stats.streakDays + 'd</p><span class="stat-hint">Consecutive days with logged work</span></div>' +
          '<div class="stat-card"><span class="stat-label">Sessions Completed</span><p class="stat-value">' + stats.completedSessions + ' / ' + stats.totalScheduledSessions + '</p><span class="stat-hint">In current generated timetable</span></div>' +
          '<div class="stat-card"><span class="stat-label">Today&rsquo;s Study Time</span><p class="stat-value">' + U.formatDuration(stats.totalStudiedToday) + '</p><span class="stat-hint">' + stats.dailyProgressPct + '% of ' + U.formatDuration(stats.dailyGoalMinutes) + ' goal</span></div>' +
        '</div>' +

        '<div class="two-col-grid">' +
          '<div class="panel-card">' +
            '<div class="panel-header"><h3 class="panel-title">Last 7 Days Activity</h3><span class="badge badge-neutral">Real study logs</span></div>' +
            chartHtml +
          '</div>' +
          '<div class="panel-card">' +
            '<div class="panel-header"><h3 class="panel-title">Overall Syllabus Breakdown</h3></div>' +
            '<div class="progress-meta-row"><span>Completed Time</span><strong>' + U.formatDuration(stats.completedSyllabusMinutes) + '</strong></div>' +
            '<div class="progress-track progress-track-lg"><div class="progress-fill" style="width:' + stats.overallPercentage + '%"></div></div>' +
            '<div class="progress-meta-row"><span>Remaining Time</span><strong>' + U.formatDuration(stats.remainingSyllabusMinutes) + '</strong></div>' +
            '<div class="progress-meta-row"><span>Total Syllabus Effort</span><strong>' + U.formatDuration(stats.totalSyllabusMinutes) + '</strong></div>' +
          '</div>' +
        '</div>' +

        '<div class="panel-card">' +
          '<div class="panel-header"><h3 class="panel-title">Subject-Wise Progress</h3></div>' +
          subjectsHtml +
        '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     VIEW 6: STUDY TIMER
     ------------------------------------------------------------------------ */

  var RING_CIRCUMFERENCE = 2 * Math.PI * 98;

  function renderTimerView() {
    var root = U.qs('#timer-root');
    if (!root) return;

    var state = P.getState();
    var snap = T.getSnapshot();
    var timerLogs = state.studyLog.filter(function (l) { return l.type === 'timer'; }).slice(-6).reverse();

    var offset = RING_CIRCUMFERENCE * (1 - snap.progressPct / 100);
    var statusLabel = snap.status === 'running'
      ? (snap.mode === 'focus' ? 'Focusing' : 'On Break')
      : snap.status;

    var controlsHtml = '';
    if (snap.status === 'idle' || snap.status === 'completed') {
      controlsHtml = '<button type="button" class="btn btn-primary" data-timer-action="start">Start ' + (snap.mode === 'focus' ? 'Focus' : 'Break') + '</button>';
    } else if (snap.status === 'running') {
      controlsHtml = '<button type="button" class="btn btn-secondary" data-timer-action="pause">Pause</button>';
    } else if (snap.status === 'paused') {
      controlsHtml = '<button type="button" class="btn btn-primary" data-timer-action="resume">Resume</button>';
    }
    controlsHtml += '<button type="button" class="btn btn-ghost" data-timer-action="reset">Reset</button>';

    var logsHtml = timerLogs.length === 0
      ? '<p class="form-hint">Completed focus sessions are recorded here automatically and count toward your daily study progress and streak.</p>'
      : '<div class="compact-list">' +
          timerLogs.map(function (entry) {
            return '<div class="compact-list-item">' +
              '<div><p class="compact-item-title">' + U.escapeHtml(entry.title) + '</p><p class="compact-item-sub">' + U.escapeHtml(U.formatShortDate(entry.date)) + '</p></div>' +
              '<span class="badge badge-success">' + entry.minutes + 'm</span>' +
            '</div>';
          }).join('') +
        '</div>';

    root.innerHTML =
      '<div class="timer-layout">' +
        '<div class="panel-card timer-card">' +
          '<div class="timer-mode-switch">' +
            '<button type="button" class="timer-mode-btn' + (snap.mode === 'focus' ? ' is-active' : '') + '" data-timer-mode="focus">Focus</button>' +
            '<button type="button" class="timer-mode-btn' + (snap.mode === 'break' ? ' is-active' : '') + '" data-timer-mode="break">Break</button>' +
          '</div>' +

          '<div class="timer-ring-wrap">' +
            '<svg class="timer-ring-svg" viewBox="0 0 224 224" aria-hidden="true">' +
              '<circle class="timer-ring-bg" cx="112" cy="112" r="98"></circle>' +
              '<circle id="timer-ring-arc" class="timer-ring-progress' + (snap.mode === 'break' ? ' is-break' : '') + '" cx="112" cy="112" r="98" stroke-dasharray="' + RING_CIRCUMFERENCE + '" stroke-dashoffset="' + offset + '"></circle>' +
            '</svg>' +
            '<div class="timer-display-center">' +
              '<span id="timer-clock-display" class="timer-clock">' + U.formatTimerMMSS(snap.remainingSeconds) + '</span>' +
              '<span id="timer-status-display" class="timer-status-text">' + U.escapeHtml(statusLabel) + '</span>' +
            '</div>' +
          '</div>' +

          '<div class="timer-controls" id="timer-controls-box">' + controlsHtml + '</div>' +
        '</div>' +

        '<div class="form-stack">' +
          '<div class="panel-card">' +
            '<h3 class="panel-title">Timer Settings</h3>' +
            '<div class="form-grid form-grid-2">' +
              '<div class="form-field">' +
                '<label for="timer-focus-mins">Focus (mins)</label>' +
                '<input type="number" id="timer-focus-mins" min="1" max="180" value="' + uiState.timerFocusMinutes + '">' +
              '</div>' +
              '<div class="form-field">' +
                '<label for="timer-break-mins">Break (mins)</label>' +
                '<input type="number" id="timer-break-mins" min="1" max="60" value="' + uiState.timerBreakMinutes + '">' +
              '</div>' +
            '</div>' +
            '<div class="form-field">' +
              '<label for="timer-subject-select">Tag Subject (optional)</label>' +
              '<select id="timer-subject-select">' +
                '<option value="">General Study</option>' +
                state.subjects.map(function (s) {
                  var sel = uiState.timerSubjectId === s.id ? ' selected' : '';
                  return '<option value="' + U.escapeHtml(s.id) + '"' + sel + '>' + U.escapeHtml(s.name) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-timer-action="apply-durations">Apply Durations</button>' +
          '</div>' +
          '<div class="panel-card">' +
            '<h3 class="panel-title">Recent Focus Sessions</h3>' +
            logsHtml +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function updateTimerDisplayOnly(snap) {
    var dot = U.qs('#nav-timer-indicator');
    if (dot) dot.hidden = snap.status !== 'running';

    if (uiState.activeView !== 'timer') return;
    var clockEl = U.qs('#timer-clock-display');
    var statusEl = U.qs('#timer-status-display');
    var arcEl = U.qs('#timer-ring-arc');
    if (clockEl) clockEl.textContent = U.formatTimerMMSS(snap.remainingSeconds);
    if (statusEl) {
      statusEl.textContent = snap.status === 'running'
        ? (snap.mode === 'focus' ? 'Focusing' : 'On Break')
        : snap.status;
    }
    if (arcEl) {
      var offset = RING_CIRCUMFERENCE * (1 - snap.progressPct / 100);
      arcEl.setAttribute('stroke-dashoffset', String(offset));
    }
  }

  /* ------------------------------------------------------------------------
     VIEW 7: AI STUDY ASSISTANT (Optional Static Gemini BYOK)
     ------------------------------------------------------------------------ */

  function renderAIView() {
    var root = U.qs('#ai-root');
    if (!root || !AI) return;

    if (!AI.isConfigured()) {
      root.innerHTML =
        '<div class="panel-card">' +
          '<div class="empty-state">' +
            '<div class="empty-icon">' +
              '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3Z"></path>' +
              '</svg>' +
            '</div>' +
            '<p class="empty-title">Connect your own Google Gemini API key</p>' +
            '<p class="empty-text">This app stays 100% static and GitHub Pages compatible. Add your personal Gemini API key in Settings to chat with a context-aware study assistant, explain topics, and get study strategy tips. Your key is stored only in this browser&rsquo;s LocalStorage.</p>' +
            '<button type="button" class="btn btn-primary" data-go-view="settings">Open Settings to Add Key</button>' +
          '</div>' +
        '</div>';
      return;
    }

    var cfg = AI.getConfig();
    var messagesHtml = uiState.aiMessages.length === 0
      ? '<div class="empty-state empty-state-compact">' +
          '<p class="empty-title">Ready to help you study</p>' +
          '<p class="empty-text">Ask about your upcoming exams, tricky topics, active recall strategies, or click a quick prompt below.</p>' +
        '</div>'
      : uiState.aiMessages.map(function (msg) {
          var isUser = msg.role === 'user';
          return '<div class="ai-message ' + (isUser ? 'is-user' : 'is-model') + '">' +
            '<div class="ai-message-meta">' + (isUser ? 'You' : 'Gemini · ' + U.escapeHtml(cfg.model)) + '</div>' +
            (isUser ? '<p class="ai-md-para">' + U.escapeHtml(msg.text) + '</p>' : AI.renderSafeMarkdown(msg.text)) +
          '</div>';
        }).join('');

    if (uiState.aiLoading) {
      messagesHtml += '<div class="ai-message is-model is-loading">Thinking using your study context...</div>';
    }

    root.innerHTML =
      '<div class="panel-card ai-chat-card">' +
        '<div class="panel-header">' +
          '<div class="ai-prompts-row">' +
            '<button type="button" class="ai-prompt-chip" data-ai-prompt="What should I focus on first today based on my upcoming exams and incomplete topics?">What should I study today?</button>' +
            '<button type="button" class="ai-prompt-chip" data-ai-prompt="Give me 3 high-yield active recall techniques tailored to my hardest subjects.">Active recall tips</button>' +
            '<button type="button" class="ai-prompt-chip" data-ai-prompt="Quiz me with 3 short exam questions based on my incomplete topics.">Quick quiz</button>' +
          '</div>' +
          '<span class="badge badge-success">' + U.escapeHtml(cfg.model) + '</span>' +
        '</div>' +
        '<div class="ai-messages" id="ai-messages-box">' + messagesHtml + '</div>' +
        '<form id="ai-chat-form" class="ai-composer">' +
          '<textarea id="ai-question-input" placeholder="Ask a study question, request a summary, or ask for revision advice..." rows="2" ' + (uiState.aiLoading ? 'disabled' : '') + '></textarea>' +
          '<button type="submit" class="btn btn-primary" ' + (uiState.aiLoading ? 'disabled' : '') + '>' + (uiState.aiLoading ? 'Sending...' : 'Send') + '</button>' +
        '</form>' +
        '<p class="form-hint">Using your local Gemini key stored in this browser. Responses are generated by Google Gemini and may occasionally contain errors — verify important formulas against your syllabus.</p>' +
      '</div>';

    var messagesBox = U.qs('#ai-messages-box');
    if (messagesBox) {
      messagesBox.scrollTop = messagesBox.scrollHeight;
    }

    var form = U.qs('#ai-chat-form');
    var input = U.qs('#ai-question-input');
    if (form && input) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        sendAIQuestion(input.value);
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendAIQuestion(input.value);
        }
      });
    }
  }

  function sendAIQuestion(rawText) {
    if (!AI || uiState.aiLoading) return;
    var text = String(rawText || '').trim();
    if (!text) return;

    var historySnapshot = uiState.aiMessages.slice();
    uiState.aiMessages.push({ role: 'user', text: text });
    uiState.aiLoading = true;
    renderAIView();

    AI.askAssistant(text, historySnapshot).then(function (res) {
      uiState.aiLoading = false;
      if (!res.ok) {
        uiState.aiMessages.push({ role: 'model', text: '**Error:** ' + res.error });
        showToast(res.error, 'error');
      } else {
        uiState.aiMessages.push({ role: 'model', text: res.text });
      }
      if (uiState.activeView === 'ai') {
        renderAIView();
      }
    });
  }

  function openExplainTopicModal(subject, mod, topic) {
    if (!AI || !AI.isConfigured()) {
      openConfirmModal(
        'Gemini API Key Required',
        'To get AI-generated explanations and practice questions for "' + topic.name + '", add your own Google Gemini API key in Settings. Your key stays strictly in your browser.',
        'Open Settings',
        function () { navigateTo('settings'); }
      );
      return;
    }

    openModal(
      'Explain: ' + topic.name,
      '<div id="ai-explain-body" class="form-stack"><p class="form-hint">Generating explanation with Google Gemini...</p></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-modal-cancel>Close</button></div>',
      function (container) {
        container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        var bodyEl = container.querySelector('#ai-explain-body');
        AI.explainTopic({
          subjectName: subject.name,
          moduleName: mod.name,
          topicName: topic.name,
          difficulty: topic.difficulty,
          notes: topic.notes
        }).then(function (res) {
          if (!bodyEl) return;
          if (!res.ok) {
            bodyEl.innerHTML = '<div class="alert-banner alert-danger"><span>' + U.escapeHtml(res.error) + '</span></div>';
            return;
          }
          bodyEl.innerHTML =
            '<div class="ai-message is-model" style="max-width:100%;">' +
              AI.renderSafeMarkdown(res.text) +
            '</div>' +
            '<p class="form-hint">Generated by ' + U.escapeHtml(res.model) + ' using your local API key.</p>';
        });
      }
    );
  }

  function openTimetableAITipsModal() {
    if (!AI || !AI.isConfigured()) {
      openConfirmModal(
        'Gemini API Key Required',
        'Add your own Google Gemini API key in Settings to get personalised study strategy tips for your timetable. Your key is stored only in this browser.',
        'Open Settings',
        function () { navigateTo('settings'); }
      );
      return;
    }

    openModal(
      'AI Study Strategy Tips',
      '<div id="ai-tips-body" class="form-stack"><p class="form-hint">Reviewing your exams, syllabus, and current timetable with Gemini...</p></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-modal-cancel>Close</button></div>',
      function (container) {
        container.querySelector('[data-modal-cancel]').addEventListener('click', closeModal);
        var bodyEl = container.querySelector('#ai-tips-body');
        AI.getTimetableAdvice().then(function (res) {
          if (!bodyEl) return;
          if (!res.ok) {
            bodyEl.innerHTML = '<div class="alert-banner alert-danger"><span>' + U.escapeHtml(res.error) + '</span></div>';
            return;
          }
          bodyEl.innerHTML =
            '<div class="ai-message is-model" style="max-width:100%;">' +
              AI.renderSafeMarkdown(res.text) +
            '</div>' +
            '<p class="form-hint">Advice only — your deterministic timetable was not modified.</p>';
        });
      }
    );
  }

  /* ------------------------------------------------------------------------
     VIEW 8: SETTINGS & BACKUP
     ------------------------------------------------------------------------ */

  function renderSettings() {
    var root = U.qs('#settings-root');
    if (!root) return;

    var s = P.getState().settings;
    var currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
    var aiCfg = AI ? AI.getConfig() : { apiKey: '', model: 'gemini-2.5-flash' };
    var aiModelOptions = AI
      ? AI.AVAILABLE_MODELS.map(function (m) {
          return '<option value="' + U.escapeHtml(m.id) + '"' + (aiCfg.model === m.id ? ' selected' : '') + '>' + U.escapeHtml(m.label) + '</option>';
        }).join('')
      : '';

    root.innerHTML =
      '<div class="two-col-grid">' +
        '<div class="panel-card">' +
          '<h3 class="panel-title">Study Preferences</h3>' +
          '<form id="settings-form" class="form-stack" novalidate>' +
            '<div class="form-field">' +
              '<label for="set-username">Your Name (for dashboard greeting)</label>' +
              '<input type="text" id="set-username" name="userName" maxlength="60" value="' + U.escapeHtml(s.userName) + '" placeholder="e.g., Alex">' +
            '</div>' +
            '<div class="form-grid form-grid-2">' +
              '<div class="form-field">' +
                '<label for="set-daily-hours">Daily Study Hours</label>' +
                '<input type="number" id="set-daily-hours" name="dailyAvailableHours" min="0.5" max="16" step="0.5" value="' + s.dailyAvailableHours + '" required>' +
              '</div>' +
              '<div class="form-field">' +
                '<label for="set-start-time">Preferred Start Time</label>' +
                '<input type="time" id="set-start-time" name="startTime" value="' + U.escapeHtml(s.startTime) + '" required>' +
              '</div>' +
              '<div class="form-field">' +
                '<label for="set-break-mins">Break Duration (mins)</label>' +
                '<input type="number" id="set-break-mins" name="breakMinutes" min="0" max="60" step="5" value="' + s.breakMinutes + '" required>' +
              '</div>' +
              '<div class="form-field">' +
                '<label for="set-rev-ratio">Revision Reserve</label>' +
                '<select id="set-rev-ratio" name="revisionReserveRatio">' +
                  '<option value="0"' + (s.revisionReserveRatio === 0 ? ' selected' : '') + '>None (0%)</option>' +
                  '<option value="0.1"' + (s.revisionReserveRatio === 0.1 ? ' selected' : '') + '>Light (10%)</option>' +
                  '<option value="0.2"' + (s.revisionReserveRatio === 0.2 ? ' selected' : '') + '>Balanced (20%)</option>' +
                  '<option value="0.3"' + (s.revisionReserveRatio === 0.3 ? ' selected' : '') + '>Heavy (30%)</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<label class="checkbox-label">' +
              '<input type="checkbox" name="includeRevision"' + (s.includeRevision ? ' checked' : '') + '>' +
              '<span>Include revision sessions when generating timetables</span>' +
            '</label>' +
            '<div class="form-actions-row">' +
              '<span class="form-hint">Changes apply automatically to future timetables.</span>' +
              '<button type="submit" class="btn btn-primary">Save Preferences</button>' +
            '</div>' +
          '</form>' +
        '</div>' +

        '<div class="form-stack">' +
          '<div class="panel-card">' +
            '<h3 class="panel-title">Appearance &amp; Data Management</h3>' +
            '<div class="settings-action-row">' +
              '<div><p class="settings-action-title">Theme</p><p class="settings-action-desc">Currently using ' + U.escapeHtml(currentTheme) + ' mode.</p></div>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="settings-theme-btn">Switch to ' + (currentTheme === 'dark' ? 'Light' : 'Dark') + '</button>' +
            '</div>' +
            '<div class="settings-action-row">' +
              '<div><p class="settings-action-title">Export Data (JSON)</p><p class="settings-action-desc">Download a full backup of your subjects, exams, timetable, and progress.</p></div>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="export-data-btn">Export JSON</button>' +
            '</div>' +
            '<div class="settings-action-row">' +
              '<div><p class="settings-action-title">Import Data (JSON)</p><p class="settings-action-desc">Restore from a previously exported planner backup file.</p></div>' +
              '<label class="btn btn-secondary btn-sm" style="cursor:pointer;">Import JSON<input type="file" accept="application/json,.json" id="import-data-input" class="file-input-hidden"></label>' +
            '</div>' +
            '<div class="settings-action-row">' +
              '<div><p class="settings-action-title">Reset All Data</p><p class="settings-action-desc">Permanently delete all local subjects, exams, timetables, and logs.</p></div>' +
              '<button type="button" class="btn btn-danger btn-sm" id="reset-data-btn">Reset Data</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="panel-card settings-full-span">' +
          '<div class="panel-header">' +
            '<div>' +
              '<h3 class="panel-title">Google Gemini AI (Optional · Bring Your Own Key)</h3>' +
              '<p class="form-hint">Stored strictly in this browser&rsquo;s LocalStorage. Never hardcoded and never included in JSON backups.</p>' +
            '</div>' +
            '<span class="badge ' + (aiCfg.apiKey ? 'badge-success' : 'badge-neutral') + '">' + (aiCfg.apiKey ? 'Configured' : 'Not set') + '</span>' +
          '</div>' +
          '<form id="gemini-settings-form" class="form-stack" novalidate>' +
            '<div class="form-grid form-grid-2">' +
              '<div class="form-field">' +
                '<label for="gemini-api-key">Gemini API Key</label>' +
                '<div class="input-with-toggle">' +
                  '<input type="password" id="gemini-api-key" name="apiKey" autocomplete="off" value="' + U.escapeHtml(aiCfg.apiKey) + '" placeholder="AIza...">' +
                  '<button type="button" class="btn btn-secondary btn-sm" id="gemini-toggle-key-btn">Show</button>' +
                '</div>' +
              '</div>' +
              '<div class="form-field">' +
                '<label for="gemini-model-select">Model</label>' +
                '<select id="gemini-model-select" name="model">' + aiModelOptions + '</select>' +
              '</div>' +
            '</div>' +
            '<div class="alert-banner alert-info">' +
              '<span>Static-only security note: Only enter your personal API key on your own trusted device. Because there is no backend server, the browser sends requests directly to Google Gemini using this key.</span>' +
            '</div>' +
            '<p class="form-error" id="gemini-settings-error" hidden></p>' +
            '<div class="form-actions-row">' +
              '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-secondary btn-sm" id="gemini-test-btn">Test Key</button>' +
                '<button type="button" class="btn btn-danger-ghost btn-sm" id="gemini-clear-btn">Clear Key</button>' +
              '</div>' +
              '<button type="submit" class="btn btn-primary">Save Gemini Settings</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</div>';

    var form = U.qs('#settings-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(form);
        P.updateSettings({
          userName: fd.get('userName'),
          dailyAvailableHours: Number(fd.get('dailyAvailableHours')),
          startTime: fd.get('startTime'),
          breakMinutes: Number(fd.get('breakMinutes')),
          revisionReserveRatio: Number(fd.get('revisionReserveRatio')),
          includeRevision: fd.get('includeRevision') === 'on'
        });
        showToast('Preferences saved.', 'success');
        updateChrome();
      });
    }

    var themeBtn = U.qs('#settings-theme-btn');
    if (themeBtn) themeBtn.addEventListener('click', handleThemeToggle);

    var exportBtn = U.qs('#export-data-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var json = S.exportAsJSON(P.getState());
        var blob = new Blob([json], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'exam-preparation-planner-backup-' + U.getTodayISO() + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Backup JSON exported.', 'success');
      });
    }

    var importInput = U.qs('#import-data-input');
    if (importInput) {
      importInput.addEventListener('change', function () {
        var file = importInput.files && importInput.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var res = S.parseImportedJSON(String(reader.result || ''));
          if (!res.ok) {
            showToast(res.error, 'error');
            return;
          }
          P.replaceState(res.data);
          uiState.selectedDayDate = null;
          showToast('Data imported successfully.', 'success');
          renderAll();
        };
        reader.onerror = function () {
          showToast('Failed to read the selected file.', 'error');
        };
        reader.readAsText(file);
        importInput.value = '';
      });
    }

    var resetBtn = U.qs('#reset-data-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        openConfirmModal(
          'Reset All Application Data',
          'This will permanently remove all subjects, modules, topics, exams, timetables, and study logs from this browser. Consider exporting a JSON backup first.',
          'Yes, Reset Everything',
          function () {
            P.resetAllData();
            uiState.selectedDayDate = null;
            showToast('All planner data has been reset.', 'success');
            renderAll();
          }
        );
      });
    }

    var geminiForm = U.qs('#gemini-settings-form');
    var geminiKeyInput = U.qs('#gemini-api-key');
    var geminiToggleBtn = U.qs('#gemini-toggle-key-btn');
    var geminiTestBtn = U.qs('#gemini-test-btn');
    var geminiClearBtn = U.qs('#gemini-clear-btn');
    var geminiErrEl = U.qs('#gemini-settings-error');

    if (geminiToggleBtn && geminiKeyInput) {
      geminiToggleBtn.addEventListener('click', function () {
        var isHidden = geminiKeyInput.type === 'password';
        geminiKeyInput.type = isHidden ? 'text' : 'password';
        geminiToggleBtn.textContent = isHidden ? 'Hide' : 'Show';
      });
    }

    if (geminiForm && AI) {
      geminiForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(geminiForm);
        var res = AI.saveConfig({
          apiKey: String(fd.get('apiKey') || ''),
          model: String(fd.get('model') || AI.DEFAULT_MODEL)
        });
        if (!res.ok) {
          if (geminiErrEl) { geminiErrEl.textContent = res.error; geminiErrEl.hidden = false; }
          return;
        }
        if (geminiErrEl) geminiErrEl.hidden = true;
        showToast(res.config.apiKey ? 'Gemini settings saved locally.' : 'Gemini key cleared.', 'success');
        updateChrome();
        renderSettings();
      });
    }

    if (geminiTestBtn && AI && geminiKeyInput) {
      geminiTestBtn.addEventListener('click', function () {
        var modelSel = U.qs('#gemini-model-select');
        AI.saveConfig({
          apiKey: geminiKeyInput.value.trim(),
          model: modelSel ? modelSel.value : AI.DEFAULT_MODEL
        });
        if (!AI.isConfigured()) {
          showToast('Enter a Gemini API key first.', 'error');
          return;
        }
        geminiTestBtn.disabled = true;
        geminiTestBtn.textContent = 'Testing...';
        AI.testConnection().then(function (res) {
          geminiTestBtn.disabled = false;
          geminiTestBtn.textContent = 'Test Key';
          if (!res.ok) {
            if (geminiErrEl) { geminiErrEl.textContent = res.error; geminiErrEl.hidden = false; }
            showToast('Gemini test failed.', 'error');
          } else {
            if (geminiErrEl) geminiErrEl.hidden = true;
            showToast('Gemini API connected successfully!', 'success');
            updateChrome();
            renderSettings();
          }
        });
      });
    }

    if (geminiClearBtn && AI) {
      geminiClearBtn.addEventListener('click', function () {
        AI.clearConfig();
        uiState.aiMessages = [];
        showToast('Gemini API key removed from this browser.', 'success');
        updateChrome();
        renderSettings();
      });
    }
  }

  /* ------------------------------------------------------------------------
     Global Event Delegation
     ------------------------------------------------------------------------ */

  function handleDocumentClick(event) {
    var target = event.target;

    // Navigation shortcuts inside views
    var goViewEl = target.closest('[data-go-view]');
    if (goViewEl) {
      navigateTo(goViewEl.getAttribute('data-go-view'));
      return;
    }

    var dashActEl = target.closest('[data-dash-action]');
    if (dashActEl) {
      var dashAct = dashActEl.getAttribute('data-dash-action');
      if (dashAct === 'add-subject') openSubjectModal(null);
      if (dashAct === 'add-exam') openExamModal(null);
      return;
    }

    // Session completion checkbox
    var toggleSesEl = target.closest('[data-toggle-session]');
    if (toggleSesEl) {
      var sesId = toggleSesEl.getAttribute('data-toggle-session');
      var res = P.toggleSessionCompletion(sesId);
      if (res.ok) {
        showToast(res.completed ? 'Session completed!' : 'Session marked incomplete.', res.completed ? 'success' : '');
        renderAll();
      }
      return;
    }

    // Timer controls
    var timerModeEl = target.closest('[data-timer-mode]');
    if (timerModeEl) {
      var mode = timerModeEl.getAttribute('data-timer-mode');
      T.setDuration(mode === 'focus' ? uiState.timerFocusMinutes : uiState.timerBreakMinutes, mode);
      renderTimerView();
      return;
    }

    var timerActEl = target.closest('[data-timer-action]');
    if (timerActEl) {
      var tAct = timerActEl.getAttribute('data-timer-action');
      if (tAct === 'start') T.start();
      if (tAct === 'pause') T.pause();
      if (tAct === 'resume') T.resume();
      if (tAct === 'reset') T.reset();
      if (tAct === 'apply-durations') {
        var fInput = U.qs('#timer-focus-mins');
        var bInput = U.qs('#timer-break-mins');
        var sSelect = U.qs('#timer-subject-select');
        uiState.timerFocusMinutes = Math.round(U.clampNumber(fInput ? fInput.value : 50, 1, 180, 50));
        uiState.timerBreakMinutes = Math.round(U.clampNumber(bInput ? bInput.value : 10, 1, 60, 10));
        uiState.timerSubjectId = sSelect ? sSelect.value : '';
        var snapNow = T.getSnapshot();
        T.setDuration(snapNow.mode === 'focus' ? uiState.timerFocusMinutes : uiState.timerBreakMinutes, snapNow.mode);
        showToast('Timer durations updated.', 'success');
      }
      renderTimerView();
      return;
    }

    // Quick AI prompts
    var aiPromptEl = target.closest('[data-ai-prompt]');
    if (aiPromptEl) {
      sendAIQuestion(aiPromptEl.getAttribute('data-ai-prompt'));
      return;
    }

    // Main delegated actions
    var actionEl = target.closest('[data-action]');
    if (!actionEl) return;
    var action = actionEl.getAttribute('data-action');
    var subId = actionEl.getAttribute('data-subject-id');
    var modId = actionEl.getAttribute('data-module-id');
    var topId = actionEl.getAttribute('data-topic-id');
    var state = P.getState();

    if (action === 'open-add-subject') {
      openSubjectModal(null);
    } else if (action === 'edit-subject') {
      var subToEdit = state.subjects.find(function (s) { return s.id === subId; });
      if (subToEdit) openSubjectModal(subToEdit);
    } else if (action === 'delete-subject') {
      var subToDel = state.subjects.find(function (s) { return s.id === subId; });
      if (subToDel) {
        openConfirmModal('Delete Subject', 'Delete "' + subToDel.name + '" and all its modules and topics?', 'Delete', function () {
          P.deleteSubject(subId);
          showToast('Subject deleted.', 'success');
          renderAll();
        });
      }
    } else if (action === 'toggle-expand') {
      uiState.expandedSubjects[subId] = uiState.expandedSubjects[subId] === false;
      renderSubjects();
    } else if (action === 'add-module') {
      openModuleModal(subId, null);
    } else if (action === 'edit-module') {
      var sForMod = state.subjects.find(function (s) { return s.id === subId; });
      var mToEdit = sForMod && sForMod.modules.find(function (m) { return m.id === modId; });
      if (mToEdit) openModuleModal(subId, mToEdit);
    } else if (action === 'delete-module') {
      openConfirmModal('Delete Module', 'Remove this module and all topics inside it?', 'Delete', function () {
        P.deleteModule(subId, modId);
        showToast('Module deleted.', 'success');
        renderAll();
      });
    } else if (action === 'add-topic') {
      openTopicModal(subId, modId, null);
    } else if (action === 'explain-topic') {
      var sForExp = state.subjects.find(function (s) { return s.id === subId; });
      var mForExp = sForExp && sForExp.modules.find(function (m) { return m.id === modId; });
      var tForExp = mForExp && mForExp.topics.find(function (t) { return t.id === topId; });
      if (sForExp && mForExp && tForExp) openExplainTopicModal(sForExp, mForExp, tForExp);
    } else if (action === 'edit-topic') {
      var sForTop = state.subjects.find(function (s) { return s.id === subId; });
      var mForTop = sForTop && sForTop.modules.find(function (m) { return m.id === modId; });
      var tToEdit = mForTop && mForTop.topics.find(function (t) { return t.id === topId; });
      if (tToEdit) openTopicModal(subId, modId, tToEdit);
    } else if (action === 'delete-topic') {
      openConfirmModal('Delete Topic', 'Delete this topic from the module?', 'Delete', function () {
        P.deleteTopic(subId, modId, topId);
        showToast('Topic deleted.', 'success');
        renderAll();
      });
    } else if (action === 'toggle-topic') {
      var topRes = P.toggleTopicCompletion(subId, modId, topId);
      if (topRes.ok) {
        renderAll();
      }
    } else if (action === 'open-add-exam') {
      openExamModal(null);
    } else if (action === 'edit-exam') {
      var exToEdit = state.exams.find(function (e) { return e.id === actionEl.getAttribute('data-exam-id'); });
      if (exToEdit) openExamModal(exToEdit);
    } else if (action === 'delete-exam') {
      var exId = actionEl.getAttribute('data-exam-id');
      openConfirmModal('Delete Examination', 'Remove this examination countdown?', 'Delete', function () {
        P.deleteExam(exId);
        showToast('Examination deleted.', 'success');
        renderAll();
      });
    } else if (action === 'plan-for-exam') {
      var targetDate = actionEl.getAttribute('data-exam-date');
      uiState.generatorOpen = true;
      navigateTo('timetable');
      var dateInput = U.qs('#gen-target-date');
      if (dateInput && targetDate) {
        dateInput.value = targetDate;
      }
    } else if (action === 'select-day') {
      uiState.selectedDayDate = actionEl.getAttribute('data-date');
      renderTimetable();
    } else if (action === 'edit-session') {
      var editSesId = actionEl.getAttribute('data-session-id');
      var found = null;
      state.timetable.days.forEach(function (d) {
        d.sessions.forEach(function (s) {
          if (s.id === editSesId) found = s;
        });
      });
      if (found) openSessionEditModal(found);
    } else if (action === 'delete-session') {
      var delSesId = actionEl.getAttribute('data-session-id');
      P.deleteSession(delSesId);
      showToast('Session removed from timetable.');
      renderAll();
    }
  }

  function bindStaticEvents() {
    var themeBtn = U.qs('#theme-toggle-btn');
    if (themeBtn) themeBtn.addEventListener('click', handleThemeToggle);

    var openBtn = U.qs('#sidebar-open-btn');
    var closeBtn = U.qs('#sidebar-close-btn');
    var backdrop = U.qs('#sidebar-backdrop');
    if (openBtn) openBtn.addEventListener('click', function () { setSidebarOpen(true); });
    if (closeBtn) closeBtn.addEventListener('click', function () { setSidebarOpen(false); });
    if (backdrop) backdrop.addEventListener('click', function () { setSidebarOpen(false); });

    U.qsa('.nav-item').forEach(function (item) {
      item.addEventListener('click', function () {
        navigateTo(item.getAttribute('data-nav'));
      });
    });

    var brandLink = U.qs('[data-nav-link="dashboard"]');
    if (brandLink) {
      brandLink.addEventListener('click', function (e) {
        e.preventDefault();
        navigateTo('dashboard');
      });
    }

    var topbarAddSub = U.qs('#topbar-add-subject-btn');
    if (topbarAddSub) topbarAddSub.addEventListener('click', function () { openSubjectModal(null); });

    var topbarGen = U.qs('#topbar-generate-btn');
    if (topbarGen) {
      topbarGen.addEventListener('click', function () {
        uiState.generatorOpen = true;
        navigateTo('timetable');
      });
    }

    var addSubBtn = U.qs('#add-subject-btn');
    if (addSubBtn) addSubBtn.addEventListener('click', function () { openSubjectModal(null); });

    var addExamBtn = U.qs('#add-exam-btn');
    if (addExamBtn) addExamBtn.addEventListener('click', function () { openExamModal(null); });

    var toggleGenBtn = U.qs('#toggle-generator-config-btn');
    if (toggleGenBtn) {
      toggleGenBtn.addEventListener('click', function () {
        uiState.generatorOpen = !uiState.generatorOpen;
        var panel = U.qs('#timetable-generator-panel');
        if (panel) panel.hidden = !uiState.generatorOpen;
        toggleGenBtn.textContent = uiState.generatorOpen ? 'Hide Config' : 'Configure Plan';
      });
    }

    var quickRegenBtn = U.qs('#quick-regenerate-btn');
    if (quickRegenBtn) {
      quickRegenBtn.addEventListener('click', function () {
        handleGenerateSubmit(null);
      });
    }

    var timetableAiTipsBtn = U.qs('#timetable-ai-tips-btn');
    if (timetableAiTipsBtn) {
      timetableAiTipsBtn.addEventListener('click', openTimetableAITipsModal);
    }

    var aiTipsQuickBtn = U.qs('#ai-tips-quick-btn');
    if (aiTipsQuickBtn) {
      aiTipsQuickBtn.addEventListener('click', function () {
        if (!AI || !AI.isConfigured()) {
          navigateTo('settings');
          showToast('Add your Gemini API key in Settings first.');
          return;
        }
        sendAIQuestion('Review my exams, syllabus, and current timetable. Give me your top 3 study priorities and one concrete revision strategy for today.');
      });
    }

    var aiClearChatBtn = U.qs('#ai-clear-chat-btn');
    if (aiClearChatBtn) {
      aiClearChatBtn.addEventListener('click', function () {
        uiState.aiMessages = [];
        renderAIView();
        showToast('Chat cleared.');
      });
    }

    var genForm = U.qs('#timetable-form');
    if (genForm) genForm.addEventListener('submit', handleGenerateSubmit);

    var notifyBtn = U.qs('#timer-notify-btn');
    if (notifyBtn) {
      notifyBtn.addEventListener('click', function () {
        T.requestNotificationPermission().then(function (perm) {
          if (perm === 'granted') showToast('Browser notifications enabled.', 'success');
          else if (perm === 'denied') showToast('Notifications blocked by browser settings.', 'error');
          else showToast('Notifications not supported in this browser.');
        });
      });
    }

    var dismissWarnBtn = U.qs('#dismiss-storage-warning-btn');
    if (dismissWarnBtn) {
      dismissWarnBtn.addEventListener('click', function () {
        var b = U.qs('#storage-warning-banner');
        if (b) b.hidden = true;
      });
    }

    var modalCloseBtn = U.qs('#modal-close-btn');
    var modalBackdrop = U.qs('#app-modal-backdrop');
    if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeModal);
    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', function (e) {
        if (e.target === modalBackdrop) closeModal();
      });
    }

    document.addEventListener('click', handleDocumentClick);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        var mb = U.qs('#app-modal-backdrop');
        if (mb && !mb.hidden) {
          closeModal();
        } else {
          setSidebarOpen(false);
        }
      }
    });
  }

  function init() {
    P.init();
    var settings = P.getState().settings;
    uiState.timerFocusMinutes = settings.defaultTimerMinutes || 50;
    uiState.timerBreakMinutes = settings.defaultBreakMinutes || 10;

    T.configure({
      onTick: updateTimerDisplayOnly,
      onComplete: function (info) {
        if (info.mode === 'focus') {
          var sub = P.getState().subjects.find(function (s) { return s.id === uiState.timerSubjectId; });
          P.recordStudyLog({
            date: U.getTodayISO(),
            minutes: info.minutes,
            type: 'timer',
            subjectId: uiState.timerSubjectId || '',
            title: sub ? 'Focus: ' + sub.name : 'Focus Session'
          });
          showToast('Focus session complete (' + info.minutes + 'm) — logged to progress!', 'success');
        } else {
          showToast('Break complete! Ready for your next focus session.', 'success');
        }
        updateChrome();
        if (uiState.activeView === 'timer') renderTimerView();
        if (uiState.activeView === 'dashboard') renderDashboard();
        if (uiState.activeView === 'progress') renderProgress();
      }
    });
    T.setDuration(uiState.timerFocusMinutes, 'focus');

    initTheme();
    bindStaticEvents();

    if (P.wasStorageCorrupted()) {
      var warnBanner = U.qs('#storage-warning-banner');
      if (warnBanner) warnBanner.hidden = false;
    }

    var hashView = (global.location.hash || '').replace('#', '').trim();
    navigateTo(VIEW_TITLES[hashView] ? hashView : 'dashboard');
    updateChrome();
  }

  document.addEventListener('DOMContentLoaded', init);

  global.PlannerApp = {
    init: init,
    navigateTo: navigateTo
  };
})(window);
