/* ==========================================================================
   planner.js — Core planner state, CRUD operations, progress calculations,
                and the deterministic Smart Timetable Generator.
   ========================================================================== */

(function (global) {
  'use strict';

  var state = null;
  var lastLoadCorrupted = false;

  function init() {
    var result = global.PlannerStorage.loadPlannerData();
    state = result.data;
    lastLoadCorrupted = result.corrupted;
    return state;
  }

  function wasStorageCorrupted() {
    return lastLoadCorrupted;
  }

  function getState() {
    if (!state) {
      init();
    }
    return global.PlannerUtils.cloneDeep(state);
  }

  function persist() {
    if (!state) {
      init();
    }
    return global.PlannerStorage.savePlannerData(state);
  }

  function replaceState(newData) {
    state = global.PlannerStorage.normalizeData(newData);
    return persist();
  }

  function resetAllData() {
    state = global.PlannerStorage.createDefaultData();
    global.PlannerStorage.clearPlannerData();
    lastLoadCorrupted = false;
    return getState();
  }

  /* ------------------------------------------------------------------------
     Settings
     ------------------------------------------------------------------------ */

  function updateSettings(partial) {
    var U = global.PlannerUtils;
    var next = Object.assign({}, state.settings, partial || {});
    state.settings = {
      userName: String(next.userName || '').trim().slice(0, 60),
      dailyAvailableHours: U.clampNumber(next.dailyAvailableHours, 0.5, 16, 4),
      startTime: U.formatClockTime(next.startTime || '09:00'),
      breakMinutes: Math.round(U.clampNumber(next.breakMinutes, 0, 60, 10)),
      breakEveryMinutes: Math.round(U.clampNumber(next.breakEveryMinutes, 20, 180, 50)),
      includeRevision: next.includeRevision !== false,
      revisionReserveRatio: U.clampNumber(next.revisionReserveRatio, 0, 0.4, 0.2),
      maxSessionMinutes: Math.round(U.clampNumber(next.maxSessionMinutes, 30, 180, 90)),
      defaultTimerMinutes: Math.round(U.clampNumber(next.defaultTimerMinutes, 5, 180, 50)),
      defaultBreakMinutes: Math.round(U.clampNumber(next.defaultBreakMinutes, 1, 60, 10))
    };
    persist();
    return getState().settings;
  }

  /* ------------------------------------------------------------------------
     Subjects, Modules & Topics CRUD
     ------------------------------------------------------------------------ */

  function findSubjectIndex(subjectId) {
    return state.subjects.findIndex(function (s) {
      return s.id === subjectId;
    });
  }

  function addSubject(payload) {
    var U = global.PlannerUtils;
    var name = String(payload && payload.name || '').trim();
    if (!name) {
      return { ok: false, error: 'Subject name is required.' };
    }
    if (payload.examDate && !U.isValidISODate(payload.examDate)) {
      return { ok: false, error: 'Please enter a valid examination date.' };
    }
    var subject = {
      id: U.generateId('sub'),
      name: name,
      color: U.sanitizeColor(payload.color || U.SUBJECT_COLORS[state.subjects.length % U.SUBJECT_COLORS.length]),
      difficulty: U.clampNumber(payload.difficulty, 1, 5, 3),
      confidence: U.clampNumber(payload.confidence, 1, 5, 3),
      examDate: payload.examDate || '',
      createdAt: new Date().toISOString(),
      modules: []
    };
    state.subjects.push(subject);
    persist();
    return { ok: true, subject: U.cloneDeep(subject) };
  }

  function updateSubject(subjectId, payload) {
    var U = global.PlannerUtils;
    var idx = findSubjectIndex(subjectId);
    if (idx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var name = String(payload && payload.name || '').trim();
    if (!name) {
      return { ok: false, error: 'Subject name is required.' };
    }
    if (payload.examDate && !U.isValidISODate(payload.examDate)) {
      return { ok: false, error: 'Please enter a valid examination date.' };
    }
    var existing = state.subjects[idx];
    existing.name = name;
    existing.color = U.sanitizeColor(payload.color || existing.color);
    existing.difficulty = U.clampNumber(payload.difficulty, 1, 5, existing.difficulty);
    existing.confidence = U.clampNumber(payload.confidence, 1, 5, existing.confidence);
    existing.examDate = payload.examDate || '';
    persist();
    return { ok: true, subject: U.cloneDeep(existing) };
  }

  function deleteSubject(subjectId) {
    var idx = findSubjectIndex(subjectId);
    if (idx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    state.subjects.splice(idx, 1);
    // Unlink from exams and remove orphan non-completed timetable sessions
    state.exams.forEach(function (exam) {
      if (exam.subjectId === subjectId) {
        exam.subjectId = '';
      }
    });
    state.timetable.days.forEach(function (day) {
      day.sessions = day.sessions.filter(function (ses) {
        return ses.subjectId !== subjectId || ses.completed;
      });
      recalculateDayTotals(day);
    });
    state.timetable.days = state.timetable.days.filter(function (day) {
      return day.sessions.length > 0;
    });
    state.timetable.unscheduledTopics = state.timetable.unscheduledTopics.filter(function (t) {
      return t.subjectId !== subjectId;
    });
    persist();
    return { ok: true };
  }

  function addModule(subjectId, name) {
    var U = global.PlannerUtils;
    var idx = findSubjectIndex(subjectId);
    if (idx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var trimmed = String(name || '').trim();
    if (!trimmed) {
      return { ok: false, error: 'Module name is required.' };
    }
    var mod = {
      id: U.generateId('mod'),
      name: trimmed,
      topics: []
    };
    state.subjects[idx].modules.push(mod);
    persist();
    return { ok: true, module: U.cloneDeep(mod) };
  }

  function updateModule(subjectId, moduleId, name) {
    var idx = findSubjectIndex(subjectId);
    if (idx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var trimmed = String(name || '').trim();
    if (!trimmed) {
      return { ok: false, error: 'Module name is required.' };
    }
    var mod = state.subjects[idx].modules.find(function (m) {
      return m.id === moduleId;
    });
    if (!mod) {
      return { ok: false, error: 'Module not found.' };
    }
    mod.name = trimmed;
    persist();
    return { ok: true };
  }

  function deleteModule(subjectId, moduleId) {
    var idx = findSubjectIndex(subjectId);
    if (idx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var subject = state.subjects[idx];
    var mIdx = subject.modules.findIndex(function (m) {
      return m.id === moduleId;
    });
    if (mIdx === -1) {
      return { ok: false, error: 'Module not found.' };
    }
    subject.modules.splice(mIdx, 1);
    persist();
    return { ok: true };
  }

  function addTopic(subjectId, moduleId, payload) {
    var U = global.PlannerUtils;
    var sIdx = findSubjectIndex(subjectId);
    if (sIdx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var mod = state.subjects[sIdx].modules.find(function (m) {
      return m.id === moduleId;
    });
    if (!mod) {
      return { ok: false, error: 'Module not found.' };
    }
    var name = String(payload && payload.name || '').trim();
    if (!name) {
      return { ok: false, error: 'Topic name is required.' };
    }
    var duration = Number(payload.durationMinutes);
    if (!Number.isFinite(duration) || duration < 10 || duration > 480) {
      return { ok: false, error: 'Duration must be between 10 and 480 minutes.' };
    }
    var priority = payload.priority === 'high' || payload.priority === 'low' ? payload.priority : 'medium';
    var topic = {
      id: U.generateId('top'),
      name: name,
      difficulty: U.clampNumber(payload.difficulty, 1, 5, 3),
      durationMinutes: Math.round(duration),
      priority: priority,
      completed: Boolean(payload.completed),
      completedAt: payload.completed ? new Date().toISOString() : null,
      notes: String(payload.notes || '').trim()
    };
    mod.topics.push(topic);
    persist();
    return { ok: true, topic: U.cloneDeep(topic) };
  }

  function updateTopic(subjectId, moduleId, topicId, payload) {
    var U = global.PlannerUtils;
    var sIdx = findSubjectIndex(subjectId);
    if (sIdx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var mod = state.subjects[sIdx].modules.find(function (m) {
      return m.id === moduleId;
    });
    if (!mod) {
      return { ok: false, error: 'Module not found.' };
    }
    var topic = mod.topics.find(function (t) {
      return t.id === topicId;
    });
    if (!topic) {
      return { ok: false, error: 'Topic not found.' };
    }
    var name = String(payload && payload.name || '').trim();
    if (!name) {
      return { ok: false, error: 'Topic name is required.' };
    }
    var duration = Number(payload.durationMinutes);
    if (!Number.isFinite(duration) || duration < 10 || duration > 480) {
      return { ok: false, error: 'Duration must be between 10 and 480 minutes.' };
    }
    topic.name = name;
    topic.difficulty = U.clampNumber(payload.difficulty, 1, 5, topic.difficulty);
    topic.durationMinutes = Math.round(duration);
    topic.priority = payload.priority === 'high' || payload.priority === 'low' ? payload.priority : 'medium';
    topic.notes = String(payload.notes || '').trim();
    if (typeof payload.completed === 'boolean' && payload.completed !== topic.completed) {
      topic.completed = payload.completed;
      topic.completedAt = payload.completed ? new Date().toISOString() : null;
    }
    persist();
    return { ok: true, topic: U.cloneDeep(topic) };
  }

  function deleteTopic(subjectId, moduleId, topicId) {
    var sIdx = findSubjectIndex(subjectId);
    if (sIdx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var mod = state.subjects[sIdx].modules.find(function (m) {
      return m.id === moduleId;
    });
    if (!mod) {
      return { ok: false, error: 'Module not found.' };
    }
    var tIdx = mod.topics.findIndex(function (t) {
      return t.id === topicId;
    });
    if (tIdx === -1) {
      return { ok: false, error: 'Topic not found.' };
    }
    mod.topics.splice(tIdx, 1);
    persist();
    return { ok: true };
  }

  function toggleTopicCompletion(subjectId, moduleId, topicId) {
    var sIdx = findSubjectIndex(subjectId);
    if (sIdx === -1) {
      return { ok: false, error: 'Subject not found.' };
    }
    var mod = state.subjects[sIdx].modules.find(function (m) {
      return m.id === moduleId;
    });
    if (!mod) {
      return { ok: false, error: 'Module not found.' };
    }
    var topic = mod.topics.find(function (t) {
      return t.id === topicId;
    });
    if (!topic) {
      return { ok: false, error: 'Topic not found.' };
    }
    topic.completed = !topic.completed;
    topic.completedAt = topic.completed ? new Date().toISOString() : null;
    if (topic.completed) {
      recordStudyLog({
        date: global.PlannerUtils.getTodayISO(),
        minutes: topic.durationMinutes,
        type: 'session',
        subjectId: subjectId,
        title: 'Completed: ' + topic.name
      });
    }
    persist();
    return { ok: true, completed: topic.completed };
  }

  /* ------------------------------------------------------------------------
     Examinations CRUD
     ------------------------------------------------------------------------ */

  function addExam(payload) {
    var U = global.PlannerUtils;
    var name = String(payload && payload.name || '').trim();
    if (!name) {
      return { ok: false, error: 'Examination name is required.' };
    }
    if (!U.isValidISODate(payload.date)) {
      return { ok: false, error: 'Please select a valid examination date.' };
    }
    var exam = {
      id: U.generateId('exam'),
      name: name,
      date: payload.date,
      subjectId: payload.subjectId || '',
      notes: String(payload.notes || '').trim()
    };
    state.exams.push(exam);
    // Sync subject examDate if linked and currently empty
    if (exam.subjectId) {
      var sub = state.subjects.find(function (s) { return s.id === exam.subjectId; });
      if (sub && !sub.examDate) {
        sub.examDate = exam.date;
      }
    }
    persist();
    return { ok: true, exam: U.cloneDeep(exam) };
  }

  function updateExam(examId, payload) {
    var U = global.PlannerUtils;
    var exam = state.exams.find(function (e) { return e.id === examId; });
    if (!exam) {
      return { ok: false, error: 'Examination not found.' };
    }
    var name = String(payload && payload.name || '').trim();
    if (!name) {
      return { ok: false, error: 'Examination name is required.' };
    }
    if (!U.isValidISODate(payload.date)) {
      return { ok: false, error: 'Please select a valid examination date.' };
    }
    exam.name = name;
    exam.date = payload.date;
    exam.subjectId = payload.subjectId || '';
    exam.notes = String(payload.notes || '').trim();
    persist();
    return { ok: true, exam: U.cloneDeep(exam) };
  }

  function deleteExam(examId) {
    var idx = state.exams.findIndex(function (e) { return e.id === examId; });
    if (idx === -1) {
      return { ok: false, error: 'Examination not found.' };
    }
    state.exams.splice(idx, 1);
    persist();
    return { ok: true };
  }

  function getSortedExams() {
    var U = global.PlannerUtils;
    return state.exams.map(function (exam) {
      var daysRemaining = U.diffDaysFromToday(exam.date);
      var subject = state.subjects.find(function (s) { return s.id === exam.subjectId; });
      return Object.assign({}, exam, {
        daysRemaining: daysRemaining,
        isPast: daysRemaining !== null && daysRemaining < 0,
        subjectName: subject ? subject.name : '',
        subjectColor: subject ? subject.color : '#64748b'
      });
    }).sort(function (a, b) {
      // Upcoming/today first (ascending), past exams at the bottom (most recent first)
      if (a.isPast !== b.isPast) {
        return a.isPast ? 1 : -1;
      }
      return a.date.localeCompare(b.date);
    });
  }

  /* ------------------------------------------------------------------------
     Study Log (feeds streaks and daily study stats)
     ------------------------------------------------------------------------ */

  function recordStudyLog(entry) {
    var U = global.PlannerUtils;
    var mins = Math.max(1, Math.round(Number(entry.minutes) || 0));
    var logItem = {
      id: U.generateId('log'),
      date: U.isValidISODate(entry.date) ? entry.date : U.getTodayISO(),
      minutes: mins,
      type: entry.type === 'timer' ? 'timer' : 'session',
      subjectId: entry.subjectId || '',
      title: String(entry.title || 'Study Session').trim(),
      completedAt: new Date().toISOString()
    };
    state.studyLog.push(logItem);
    // Keep log reasonably bounded (last 500 entries)
    if (state.studyLog.length > 500) {
      state.studyLog = state.studyLog.slice(state.studyLog.length - 500);
    }
    persist();
    return logItem;
  }

  /* ------------------------------------------------------------------------
     Timetable Session Management
     ------------------------------------------------------------------------ */

  function recalculateDayTotals(day) {
    var studyMins = 0;
    var breakMins = 0;
    day.sessions.forEach(function (ses) {
      if (ses.type === 'break') {
        breakMins += ses.durationMinutes;
      } else {
        studyMins += ses.durationMinutes;
      }
    });
    day.studyMinutes = studyMins;
    day.breakMinutes = breakMins;
    day.totalMinutes = studyMins + breakMins;
  }

  function findSessionLocation(sessionId) {
    for (var i = 0; i < state.timetable.days.length; i += 1) {
      var day = state.timetable.days[i];
      for (var j = 0; j < day.sessions.length; j += 1) {
        if (day.sessions[j].id === sessionId) {
          return { dayIndex: i, sessionIndex: j, day: day, session: day.sessions[j] };
        }
      }
    }
    return null;
  }

  function toggleSessionCompletion(sessionId) {
    var loc = findSessionLocation(sessionId);
    if (!loc) {
      return { ok: false, error: 'Session not found.' };
    }
    var ses = loc.session;
    ses.completed = !ses.completed;
    ses.completedAt = ses.completed ? new Date().toISOString() : null;

    if (ses.completed && ses.type !== 'break') {
      recordStudyLog({
        date: global.PlannerUtils.getTodayISO(),
        minutes: ses.durationMinutes,
        type: 'session',
        subjectId: ses.subjectId,
        title: ses.title
      });
    }

    // If every study session tied to a topic is now completed, offer consistent topic status
    if (ses.completed && ses.type === 'study' && ses.topicId) {
      var allPartsDone = true;
      state.timetable.days.forEach(function (day) {
        day.sessions.forEach(function (s) {
          if (s.type === 'study' && s.topicId === ses.topicId && !s.completed) {
            allPartsDone = false;
          }
        });
      });
      if (allPartsDone) {
        var sub = state.subjects.find(function (s) { return s.id === ses.subjectId; });
        if (sub) {
          var mod = sub.modules.find(function (m) { return m.id === ses.moduleId; });
          if (mod) {
            var top = mod.topics.find(function (t) { return t.id === ses.topicId; });
            if (top && !top.completed) {
              top.completed = true;
              top.completedAt = new Date().toISOString();
            }
          }
        }
      }
    }

    persist();
    return { ok: true, completed: ses.completed };
  }

  function updateSession(sessionId, payload) {
    var U = global.PlannerUtils;
    var loc = findSessionLocation(sessionId);
    if (!loc) {
      return { ok: false, error: 'Session not found.' };
    }
    var ses = loc.session;
    var title = String(payload && payload.title || '').trim();
    if (!title) {
      return { ok: false, error: 'Session title is required.' };
    }
    var duration = Math.round(U.clampNumber(payload.durationMinutes, 5, 480, ses.durationMinutes));
    var startTime = U.formatClockTime(payload.startTime || ses.startTime);
    var endTime = U.minutesToTime(U.timeToMinutes(startTime) + duration);
    ses.title = title;
    ses.startTime = startTime;
    ses.endTime = endTime;
    ses.durationMinutes = duration;
    ses.type = payload.type === 'revision' || payload.type === 'break' ? payload.type : 'study';
    ses.notes = String(payload.notes || '').trim();

    // Sort sessions within the day by startTime
    loc.day.sessions.sort(function (a, b) {
      return U.timeToMinutes(a.startTime) - U.timeToMinutes(b.startTime);
    });
    recalculateDayTotals(loc.day);
    persist();
    return { ok: true };
  }

  function deleteSession(sessionId) {
    var loc = findSessionLocation(sessionId);
    if (!loc) {
      return { ok: false, error: 'Session not found.' };
    }
    loc.day.sessions.splice(loc.sessionIndex, 1);
    recalculateDayTotals(loc.day);
    if (loc.day.sessions.length === 0) {
      state.timetable.days.splice(loc.dayIndex, 1);
    }
    persist();
    return { ok: true };
  }

  /* ------------------------------------------------------------------------
     SMART TIMETABLE GENERATOR (Deterministic Priority + Balancing Algorithm)
     ------------------------------------------------------------------------ */

  /**
   * Computes a transparent priority score for a topic.
   * Higher score = scheduled earlier.
   * Factors:
   * - Topic priority: high (+45), medium (+22), low (+8)
   * - Topic difficulty (1–5): * 8 (max +40)
   * - Subject difficulty (1–5): * 4 (max +20)
   * - Subject low confidence (5 - confidence): * 7 (max +28)
   * - Urgency of linked exam date (closer exam = higher bonus, max +40)
   */
  function computeTopicPriorityScore(topic, subject, fallbackTargetDate) {
    var U = global.PlannerUtils;
    var priorityWeight = topic.priority === 'high' ? 45 : (topic.priority === 'medium' ? 22 : 8);
    var topicDiffWeight = U.clampNumber(topic.difficulty, 1, 5, 3) * 8;
    var subjectDiffWeight = U.clampNumber(subject.difficulty, 1, 5, 3) * 4;
    var confidenceGapWeight = (6 - U.clampNumber(subject.confidence, 1, 5, 3)) * 7;

    var examDate = subject.examDate || fallbackTargetDate;
    var urgencyBonus = 0;
    if (examDate && U.isValidISODate(examDate)) {
      var days = U.diffDaysFromToday(examDate);
      if (days !== null && days >= 0) {
        urgencyBonus = Math.max(0, Math.min(40, Math.round(40 - days)));
      } else if (days !== null && days < 0) {
        urgencyBonus = 40;
      }
    }

    return priorityWeight + topicDiffWeight + subjectDiffWeight + confidenceGapWeight + urgencyBonus;
  }

  /**
   * Picks the next topic index using a balanced score:
   * base priority score minus a mild penalty proportional to how many minutes
   * that subject has already been given today (prevents subject monotony).
   */
  function selectBalancedTopic(queue, subjectMinutesToday, lastSubjectId) {
    if (queue.length === 0) {
      return -1;
    }
    var bestIdx = 0;
    var bestEffective = -Infinity;

    for (var i = 0; i < queue.length; i += 1) {
      var item = queue[i];
      var todayMins = subjectMinutesToday[item.subjectId] || 0;
      var consecutivePenalty = (queue.length > 1 && item.subjectId === lastSubjectId) ? 14 : 0;
      var balancePenalty = (todayMins / 30) * 6;
      var effective = item.priorityScore - balancePenalty - consecutivePenalty;

      if (
        effective > bestEffective ||
        (effective === bestEffective && item.priorityScore > queue[bestIdx].priorityScore)
      ) {
        bestEffective = effective;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /**
   * Generates a deterministic study timetable from current state and options.
   * Preserves previously completed sessions if options.preserveCompleted !== false.
   */
  function generateTimetable(options) {
    var U = global.PlannerUtils;
    var opts = options || {};
    var warnings = [];

    var dailyHours = U.clampNumber(
      opts.dailyHours != null ? opts.dailyHours : state.settings.dailyAvailableHours,
      0.5,
      16,
      4
    );
    var dailyCapacityMinutes = Math.round(dailyHours * 60);
    var startTime = U.formatClockTime(opts.startTime || state.settings.startTime || '09:00');
    var startMinutesOfDay = U.timeToMinutes(startTime);
    var breakMinutes = Math.round(
      U.clampNumber(opts.breakMinutes != null ? opts.breakMinutes : state.settings.breakMinutes, 0, 60, 10)
    );
    var breakEveryMinutes = Math.round(
      U.clampNumber(
        opts.breakEveryMinutes != null ? opts.breakEveryMinutes : state.settings.breakEveryMinutes,
        20,
        180,
        50
      )
    );
    var maxSessionMinutes = Math.round(
      U.clampNumber(
        opts.maxSessionMinutes != null ? opts.maxSessionMinutes : state.settings.maxSessionMinutes,
        30,
        180,
        90
      )
    );
    var includeRevision = opts.includeRevision != null
      ? Boolean(opts.includeRevision)
      : state.settings.includeRevision;
    var revisionReserveRatio = includeRevision
      ? U.clampNumber(
          opts.revisionReserveRatio != null ? opts.revisionReserveRatio : state.settings.revisionReserveRatio,
          0,
          0.4,
          0.2
        )
      : 0;
    var preserveCompleted = opts.preserveCompleted !== false;

    // Determine target exam date
    var targetDate = opts.targetDate && U.isValidISODate(opts.targetDate) ? opts.targetDate : '';
    if (!targetDate) {
      var upcomingExams = getSortedExams().filter(function (e) { return !e.isPast; });
      if (upcomingExams.length > 0) {
        targetDate = upcomingExams[upcomingExams.length - 1].date;
      }
    }

    // Selected subjects
    var includedIds = Array.isArray(opts.includedSubjectIds) && opts.includedSubjectIds.length > 0
      ? opts.includedSubjectIds
      : state.subjects.map(function (s) { return s.id; });

    var includedSubjects = state.subjects.filter(function (s) {
      return includedIds.indexOf(s.id) !== -1;
    });

    // Save preferences back to settings
    state.settings.dailyAvailableHours = dailyHours;
    state.settings.startTime = startTime;
    state.settings.breakMinutes = breakMinutes;
    state.settings.breakEveryMinutes = breakEveryMinutes;
    state.settings.includeRevision = includeRevision;
    state.settings.revisionReserveRatio = revisionReserveRatio;

    // Gather preserved completed sessions (non-break)
    var completedSessionsByDate = {};
    var completedTopicMinutes = {};
    if (preserveCompleted && state.timetable && Array.isArray(state.timetable.days)) {
      state.timetable.days.forEach(function (day) {
        day.sessions.forEach(function (ses) {
          if (ses.completed && ses.type !== 'break') {
            if (!completedSessionsByDate[day.date]) {
              completedSessionsByDate[day.date] = [];
            }
            completedSessionsByDate[day.date].push(U.cloneDeep(ses));
            if (ses.type === 'study' && ses.topicId) {
              completedTopicMinutes[ses.topicId] =
                (completedTopicMinutes[ses.topicId] || 0) + ses.durationMinutes;
            }
          }
        });
      });
    }

    // Empty subject check
    if (includedSubjects.length === 0) {
      warnings.push('No subjects selected. Add a subject with modules and topics to generate a timetable.');
      state.timetable = {
        generatedAt: new Date().toISOString(),
        targetDate: targetDate || null,
        dailyHours: dailyHours,
        startTime: startTime,
        breakMinutes: breakMinutes,
        breakEveryMinutes: breakEveryMinutes,
        includeRevision: includeRevision,
        revisionReserveRatio: revisionReserveRatio,
        includedSubjectIds: includedIds,
        preparationDays: 0,
        totalEstimatedMinutes: 0,
        scheduledStudyMinutes: 0,
        days: [],
        unscheduledTopics: [],
        warnings: warnings
      };
      persist();
      return U.cloneDeep(state.timetable);
    }

    // Collect all incomplete topics
    var queue = [];
    var totalEstimatedMinutes = 0;

    includedSubjects.forEach(function (subject) {
      subject.modules.forEach(function (mod) {
        mod.topics.forEach(function (topic) {
          if (!topic.completed) {
            var alreadyDoneMins = completedTopicMinutes[topic.id] || 0;
            var remaining = Math.max(0, topic.durationMinutes - alreadyDoneMins);
            if (remaining > 0) {
              totalEstimatedMinutes += remaining;
              queue.push({
                topicId: topic.id,
                topicName: topic.name,
                subjectId: subject.id,
                subjectName: subject.name,
                subjectColor: subject.color,
                moduleId: mod.id,
                moduleName: mod.name,
                totalDuration: remaining,
                remainingMinutes: remaining,
                partsCreated: 0,
                priority: topic.priority,
                difficulty: topic.difficulty,
                notes: topic.notes || '',
                priorityScore: computeTopicPriorityScore(topic, subject, targetDate)
              });
            }
          }
        });
      });
    });

    // Deterministic tie-breaking sort
    queue.sort(function (a, b) {
      if (b.priorityScore !== a.priorityScore) {
        return b.priorityScore - a.priorityScore;
      }
      if (a.subjectName !== b.subjectName) {
        return a.subjectName.localeCompare(b.subjectName);
      }
      return a.topicName.localeCompare(b.topicName);
    });

    // Validate target date & preparation days
    if (!targetDate) {
      warnings.push('No examination date specified. Please choose a target exam date.');
      state.timetable = {
        generatedAt: new Date().toISOString(),
        targetDate: null,
        dailyHours: dailyHours,
        startTime: startTime,
        breakMinutes: breakMinutes,
        breakEveryMinutes: breakEveryMinutes,
        includeRevision: includeRevision,
        revisionReserveRatio: revisionReserveRatio,
        includedSubjectIds: includedIds,
        preparationDays: 0,
        totalEstimatedMinutes: totalEstimatedMinutes,
        scheduledStudyMinutes: 0,
        days: [],
        unscheduledTopics: queue.map(function (t) {
          return {
            topicId: t.topicId,
            topicName: t.topicName,
            subjectId: t.subjectId,
            subjectName: t.subjectName,
            subjectColor: t.subjectColor,
            moduleName: t.moduleName,
            remainingMinutes: t.remainingMinutes,
            priority: t.priority,
            difficulty: t.difficulty,
            reason: 'No target examination date provided'
          };
        }),
        warnings: warnings
      };
      persist();
      return U.cloneDeep(state.timetable);
    }

    var todayISO = U.getTodayISO();
    var prepDays = U.diffDaysFromToday(targetDate);

    // Zero or negative days remaining
    if (prepDays === null || prepDays <= 0) {
      warnings.push(
        prepDays === 0
          ? 'Your examination is today — zero full preparation days remain. All incomplete topics are listed below for rapid triage.'
          : 'The selected examination date has already passed (' + Math.abs(prepDays) + ' day(s) ago). Choose a future date to generate a study plan.'
      );
      state.timetable = {
        generatedAt: new Date().toISOString(),
        targetDate: targetDate,
        dailyHours: dailyHours,
        startTime: startTime,
        breakMinutes: breakMinutes,
        breakEveryMinutes: breakEveryMinutes,
        includeRevision: includeRevision,
        revisionReserveRatio: revisionReserveRatio,
        includedSubjectIds: includedIds,
        preparationDays: 0,
        totalEstimatedMinutes: totalEstimatedMinutes,
        scheduledStudyMinutes: 0,
        days: [],
        unscheduledTopics: queue.map(function (t) {
          return {
            topicId: t.topicId,
            topicName: t.topicName,
            subjectId: t.subjectId,
            subjectName: t.subjectName,
            subjectColor: t.subjectColor,
            moduleName: t.moduleName,
            remainingMinutes: t.remainingMinutes,
            priority: t.priority,
            difficulty: t.difficulty,
            reason: prepDays === 0 ? 'Zero preparation days remaining (exam is today)' : 'Examination date has passed'
          };
        }),
        warnings: warnings
      };
      persist();
      return U.cloneDeep(state.timetable);
    }

    // No incomplete topics
    if (queue.length === 0) {
      var preservedDays = Object.keys(completedSessionsByDate).sort().map(function (dateKey) {
        var dObj = {
          date: dateKey,
          isFinalRevision: false,
          totalMinutes: 0,
          studyMinutes: 0,
          breakMinutes: 0,
          sessions: completedSessionsByDate[dateKey]
        };
        recalculateDayTotals(dObj);
        return dObj;
      });
      warnings.push('All topics in the selected subjects are already completed. Great work!');
      state.timetable = {
        generatedAt: new Date().toISOString(),
        targetDate: targetDate,
        dailyHours: dailyHours,
        startTime: startTime,
        breakMinutes: breakMinutes,
        breakEveryMinutes: breakEveryMinutes,
        includeRevision: includeRevision,
        revisionReserveRatio: revisionReserveRatio,
        includedSubjectIds: includedIds,
        preparationDays: prepDays,
        totalEstimatedMinutes: 0,
        scheduledStudyMinutes: 0,
        days: preservedDays,
        unscheduledTopics: [],
        warnings: warnings
      };
      persist();
      return U.cloneDeep(state.timetable);
    }

    // Cap schedule horizon at 120 days for browser performance/readability
    var effectiveDays = Math.min(prepDays, 120);
    if (prepDays > 120) {
      warnings.push('Preparation window exceeds 120 days. Scheduling the next 120 days starting today.');
    }

    // Decide how many final days to reserve for revision
    var finalRevisionDays = 0;
    if (includeRevision && revisionReserveRatio > 0 && effectiveDays >= 2) {
      finalRevisionDays = Math.max(1, Math.floor(effectiveDays * revisionReserveRatio));
      if (finalRevisionDays >= effectiveDays) {
        finalRevisionDays = effectiveDays - 1;
      }
    }
    var studyPhaseDays = Math.max(1, effectiveDays - finalRevisionDays);

    var days = [];
    var totalScheduledStudyMinutes = 0;
    var scheduledSubjectCounts = {};
    var topicSessionsMap = {};

    for (var d = 0; d < effectiveDays; d += 1) {
      var dateISO = U.addDaysISO(todayISO, d);
      var isFinalRevDay = includeRevision && d >= studyPhaseDays;
      var daySessions = [];
      var usedMinutes = 0;
      var subjectMinutesToday = {};
      var continuousStudy = 0;
      var lastSubjectId = '';
      var cursorTime = startMinutesOfDay;

      // Keep completed sessions already recorded on this date
      if (completedSessionsByDate[dateISO]) {
        completedSessionsByDate[dateISO].forEach(function (ses) {
          daySessions.push(ses);
          usedMinutes += ses.durationMinutes;
          subjectMinutesToday[ses.subjectId] = (subjectMinutesToday[ses.subjectId] || 0) + ses.durationMinutes;
          var sesEnd = U.timeToMinutes(ses.endTime);
          if (sesEnd > cursorTime) {
            cursorTime = sesEnd;
          }
        });
      }

      // Helper to add a break if there is room inside daily capacity
      var maybeAddBreak = function () {
        if (breakMinutes <= 0 || continuousStudy < breakEveryMinutes) {
          return false;
        }
        if (usedMinutes + breakMinutes + 15 > dailyCapacityMinutes) {
          return false;
        }
        var bStart = U.minutesToTime(cursorTime);
        var bEnd = U.minutesToTime(cursorTime + breakMinutes);
        daySessions.push({
          id: U.generateId('ses'),
          type: 'break',
          title: 'Short Break',
          subjectId: '',
          subjectName: 'Break',
          subjectColor: '#64748b',
          moduleId: '',
          moduleName: '',
          topicId: '',
          date: dateISO,
          startTime: bStart,
          endTime: bEnd,
          durationMinutes: breakMinutes,
          priority: 'low',
          difficulty: 1,
          partLabel: '',
          completed: false,
          completedAt: null,
          notes: 'Hydrate, stretch, and rest your eyes.'
        });
        cursorTime += breakMinutes;
        usedMinutes += breakMinutes;
        continuousStudy = 0;
        return true;
      };

      // Reserve small daily revision slot on non-final days when prep >= 7 days
      var dailyRevisionReserve = 0;
      if (includeRevision && !isFinalRevDay && effectiveDays >= 7 && dailyCapacityMinutes >= 120) {
        dailyRevisionReserve = Math.min(30, Math.round(dailyCapacityMinutes * 0.12));
      }

      // Schedule new study topics
      while (queue.length > 0 && usedMinutes + 15 <= dailyCapacityMinutes - (isFinalRevDay ? 0 : dailyRevisionReserve)) {
        // On a final revision day, only spill over incomplete topics if queue is still non-empty
        // (so we never drop critical syllabus when time is tight)
        maybeAddBreak();
        var availableNow = dailyCapacityMinutes - usedMinutes - (isFinalRevDay ? 0 : dailyRevisionReserve);
        if (availableNow < 15) {
          break;
        }

        var nextIdx = selectBalancedTopic(queue, subjectMinutesToday, lastSubjectId);
        var item = queue[nextIdx];
        var chunk = Math.min(item.remainingMinutes, maxSessionMinutes, availableNow);

        // If leftover slice of the topic would be tiny (<15m), absorb it if possible or keep clean
        if (item.remainingMinutes - chunk > 0 && item.remainingMinutes - chunk < 15 && availableNow >= item.remainingMinutes) {
          chunk = item.remainingMinutes;
        }

        item.partsCreated += 1;
        var sesObj = {
          id: U.generateId('ses'),
          type: 'study',
          title: item.topicName,
          subjectId: item.subjectId,
          subjectName: item.subjectName,
          subjectColor: item.subjectColor,
          moduleId: item.moduleId,
          moduleName: item.moduleName,
          topicId: item.topicId,
          date: dateISO,
          startTime: U.minutesToTime(cursorTime),
          endTime: U.minutesToTime(cursorTime + chunk),
          durationMinutes: chunk,
          priority: item.priority,
          difficulty: item.difficulty,
          partLabel: item.totalDuration > chunk ? 'Part ' + item.partsCreated : '',
          completed: false,
          completedAt: null,
          notes: item.notes
        };

        daySessions.push(sesObj);
        if (!topicSessionsMap[item.topicId]) {
          topicSessionsMap[item.topicId] = [];
        }
        topicSessionsMap[item.topicId].push(sesObj);

        cursorTime += chunk;
        usedMinutes += chunk;
        continuousStudy += chunk;
        totalScheduledStudyMinutes += chunk;
        subjectMinutesToday[item.subjectId] = (subjectMinutesToday[item.subjectId] || 0) + chunk;
        scheduledSubjectCounts[item.subjectId] = (scheduledSubjectCounts[item.subjectId] || 0) + chunk;
        lastSubjectId = item.subjectId;

        item.remainingMinutes -= chunk;
        if (item.remainingMinutes <= 0) {
          queue.splice(nextIdx, 1);
        }
      }

      // Add revision sessions (daily recap OR final revision block)
      if (includeRevision && usedMinutes + 20 <= dailyCapacityMinutes) {
        var remainingCap = dailyCapacityMinutes - usedMinutes;
        if (isFinalRevDay) {
          // Distribute final revision across included subjects sorted by lowest confidence/highest difficulty
          var revSubjects = includedSubjects.slice().sort(function (a, b) {
            var scoreA = (6 - a.confidence) * 2 + a.difficulty;
            var scoreB = (6 - b.confidence) * 2 + b.difficulty;
            return scoreB - scoreA;
          });
          var revCursor = 0;
          while (remainingCap >= 25 && revSubjects.length > 0) {
            maybeAddBreak();
            remainingCap = dailyCapacityMinutes - usedMinutes;
            if (remainingCap < 25) {
              break;
            }
            var revSub = revSubjects[revCursor % revSubjects.length];
            var revDuration = Math.min(maxSessionMinutes, 60, remainingCap);
            daySessions.push({
              id: U.generateId('ses'),
              type: 'revision',
              title: 'Final Revision — ' + revSub.name,
              subjectId: revSub.id,
              subjectName: revSub.name,
              subjectColor: revSub.color,
              moduleId: '',
              moduleName: 'Full Syllabus Review',
              topicId: '',
              date: dateISO,
              startTime: U.minutesToTime(cursorTime),
              endTime: U.minutesToTime(cursorTime + revDuration),
              durationMinutes: revDuration,
              priority: 'high',
              difficulty: revSub.difficulty,
              partLabel: '',
              completed: false,
              completedAt: null,
              notes: 'Active recall, practice questions, and key formulas.'
            });
            cursorTime += revDuration;
            usedMinutes += revDuration;
            continuousStudy += revDuration;
            remainingCap = dailyCapacityMinutes - usedMinutes;
            revCursor += 1;
          }
        } else if (dailyRevisionReserve >= 20 && Object.keys(scheduledSubjectCounts).length > 0) {
          // Light spaced recap on earlier days
          maybeAddBreak();
          var recapDur = Math.min(dailyRevisionReserve, dailyCapacityMinutes - usedMinutes);
          if (recapDur >= 15) {
            var recapSubId = Object.keys(subjectMinutesToday)[0] || includedSubjects[0].id;
            var recapSub = state.subjects.find(function (s) { return s.id === recapSubId; }) || includedSubjects[0];
            daySessions.push({
              id: U.generateId('ses'),
              type: 'revision',
              title: 'Active Recall Recap — ' + recapSub.name,
              subjectId: recapSub.id,
              subjectName: recapSub.name,
              subjectColor: recapSub.color,
              moduleId: '',
              moduleName: 'Spaced Revision',
              topicId: '',
              date: dateISO,
              startTime: U.minutesToTime(cursorTime),
              endTime: U.minutesToTime(cursorTime + recapDur),
              durationMinutes: recapDur,
              priority: 'medium',
              difficulty: recapSub.difficulty,
              partLabel: '',
              completed: false,
              completedAt: null,
              notes: 'Quickly review key concepts learned today without notes.'
            });
            cursorTime += recapDur;
            usedMinutes += recapDur;
          }
        }
      }

      var dayObj = {
        date: dateISO,
        isFinalRevision: isFinalRevDay,
        totalMinutes: 0,
        studyMinutes: 0,
        breakMinutes: 0,
        sessions: daySessions
      };
      recalculateDayTotals(dayObj);
      if (dayObj.sessions.length > 0) {
        days.push(dayObj);
      }
    }

    // Refine split part labels (e.g. "Part 1/2")
    Object.keys(topicSessionsMap).forEach(function (tId) {
      var list = topicSessionsMap[tId];
      if (list.length > 1) {
        list.forEach(function (s, idx) {
          s.partLabel = 'Part ' + (idx + 1) + '/' + list.length;
        });
      } else if (list.length === 1) {
        list[0].partLabel = '';
      }
    });

    // Any remaining topics could not fit within available hours
    var unscheduledTopics = queue.map(function (t) {
      return {
        topicId: t.topicId,
        topicName: t.topicName,
        subjectId: t.subjectId,
        subjectName: t.subjectName,
        subjectColor: t.subjectColor,
        moduleName: t.moduleName,
        remainingMinutes: t.remainingMinutes,
        priority: t.priority,
        difficulty: t.difficulty,
        reason: 'Insufficient available study hours before exam date'
      };
    });

    if (unscheduledTopics.length > 0) {
      var unscheduledMins = unscheduledTopics.reduce(function (acc, item) {
        return acc + item.remainingMinutes;
      }, 0);
      warnings.push(
        unscheduledTopics.length + ' topic(s) (' + U.formatDuration(unscheduledMins) +
        ') could not fit into your available study hours. Increase daily hours, extend the exam date, or adjust revision reserve.'
      );
    }

    if (effectiveDays === 1) {
      warnings.push('Only 1 preparation day remaining — prioritised the highest-impact topics with realistic breaks.');
    } else if (effectiveDays <= 3) {
      warnings.push('Tight countdown (' + effectiveDays + ' days left) — focused on urgent, difficult, and low-confidence topics.');
    }

    state.timetable = {
      generatedAt: new Date().toISOString(),
      targetDate: targetDate,
      dailyHours: dailyHours,
      startTime: startTime,
      breakMinutes: breakMinutes,
      breakEveryMinutes: breakEveryMinutes,
      includeRevision: includeRevision,
      revisionReserveRatio: revisionReserveRatio,
      includedSubjectIds: includedIds,
      preparationDays: prepDays,
      totalEstimatedMinutes: totalEstimatedMinutes,
      scheduledStudyMinutes: totalScheduledStudyMinutes,
      days: days,
      unscheduledTopics: unscheduledTopics,
      warnings: warnings
    };

    persist();
    return U.cloneDeep(state.timetable);
  }

  /* ------------------------------------------------------------------------
     Real-Time Dashboard & Progress Analytics
     ------------------------------------------------------------------------ */

  function calculateStreakDays() {
    var U = global.PlannerUtils;
    var activeDates = {};

    state.studyLog.forEach(function (entry) {
      if (entry.date) {
        activeDates[entry.date] = true;
      }
    });

    state.timetable.days.forEach(function (day) {
      day.sessions.forEach(function (ses) {
        if (ses.completed && ses.type !== 'break') {
          activeDates[day.date] = true;
        }
      });
    });

    var todayISO = U.getTodayISO();
    var streak = 0;
    var cursor = activeDates[todayISO] ? todayISO : U.addDaysISO(todayISO, -1);

    while (activeDates[cursor]) {
      streak += 1;
      cursor = U.addDaysISO(cursor, -1);
      if (streak > 3650) {
        break;
      }
    }
    return streak;
  }

  function getStats() {
    var U = global.PlannerUtils;
    var todayISO = U.getTodayISO();

    var totalSubjects = state.subjects.length;
    var totalModules = 0;
    var totalTopics = 0;
    var completedTopics = 0;
    var totalSyllabusMinutes = 0;
    var completedSyllabusMinutes = 0;

    var subjectProgress = state.subjects.map(function (subject) {
      var subTopics = 0;
      var subCompleted = 0;
      var subMinutes = 0;
      var subCompletedMinutes = 0;
      totalModules += subject.modules.length;

      subject.modules.forEach(function (mod) {
        mod.topics.forEach(function (topic) {
          subTopics += 1;
          subMinutes += topic.durationMinutes;
          if (topic.completed) {
            subCompleted += 1;
            subCompletedMinutes += topic.durationMinutes;
          }
        });
      });

      totalTopics += subTopics;
      completedTopics += subCompleted;
      totalSyllabusMinutes += subMinutes;
      completedSyllabusMinutes += subCompletedMinutes;

      return {
        id: subject.id,
        name: subject.name,
        color: subject.color,
        difficulty: subject.difficulty,
        confidence: subject.confidence,
        examDate: subject.examDate,
        daysRemaining: subject.examDate ? U.diffDaysFromToday(subject.examDate) : null,
        modulesCount: subject.modules.length,
        totalTopics: subTopics,
        completedTopics: subCompleted,
        remainingTopics: subTopics - subCompleted,
        percentage: subTopics > 0 ? Math.round((subCompleted / subTopics) * 100) : 0,
        remainingMinutes: subMinutes - subCompletedMinutes
      };
    });

    var overallPercentage = totalTopics > 0
      ? Math.round((completedTopics / totalTopics) * 100)
      : 0;

    var totalScheduledSessions = 0;
    var completedSessions = 0;
    var todaySessions = [];
    var todayPlannedMinutes = 0;
    var todayCompletedMinutes = 0;
    var upcomingSessions = [];

    state.timetable.days.forEach(function (day) {
      day.sessions.forEach(function (ses) {
        if (ses.type !== 'break') {
          totalScheduledSessions += 1;
          if (ses.completed) {
            completedSessions += 1;
          }
        }
        if (day.date === todayISO) {
          todaySessions.push(ses);
          if (ses.type !== 'break') {
            todayPlannedMinutes += ses.durationMinutes;
            if (ses.completed) {
              todayCompletedMinutes += ses.durationMinutes;
            }
          }
        } else if (day.date > todayISO && ses.type !== 'break' && !ses.completed && upcomingSessions.length < 6) {
          upcomingSessions.push(ses);
        }
      });
    });

    // Also include timer logs completed today
    var todayTimerMinutes = state.studyLog
      .filter(function (entry) { return entry.date === todayISO && entry.type === 'timer'; })
      .reduce(function (sum, entry) { return sum + entry.minutes; }, 0);

    var dailyGoalMinutes = Math.round(state.settings.dailyAvailableHours * 60);
    var totalStudiedToday = todayCompletedMinutes + todayTimerMinutes;
    var dailyProgressPct = dailyGoalMinutes > 0
      ? Math.min(100, Math.round((totalStudiedToday / dailyGoalMinutes) * 100))
      : 0;

    // Last 7 days study minutes chart data
    var last7Days = [];
    for (var i = 6; i >= 0; i -= 1) {
      var dIso = U.addDaysISO(todayISO, -i);
      var mins = state.studyLog
        .filter(function (entry) { return entry.date === dIso; })
        .reduce(function (sum, entry) { return sum + entry.minutes; }, 0);
      var dt = U.parseISODate(dIso);
      last7Days.push({
        date: dIso,
        label: dt ? dt.toLocaleDateString(undefined, { weekday: 'short' }) : dIso,
        minutes: mins
      });
    }

    var sortedExams = getSortedExams();
    var upcomingExams = sortedExams.filter(function (e) { return !e.isPast; });
    var nextExam = upcomingExams.length > 0 ? upcomingExams[0] : null;

    return {
      totalSubjects: totalSubjects,
      totalModules: totalModules,
      totalTopics: totalTopics,
      completedTopics: completedTopics,
      remainingTopics: totalTopics - completedTopics,
      overallPercentage: overallPercentage,
      totalSyllabusMinutes: totalSyllabusMinutes,
      completedSyllabusMinutes: completedSyllabusMinutes,
      remainingSyllabusMinutes: totalSyllabusMinutes - completedSyllabusMinutes,
      subjectProgress: subjectProgress,
      totalScheduledSessions: totalScheduledSessions,
      completedSessions: completedSessions,
      todaySessions: todaySessions,
      todayPlannedMinutes: todayPlannedMinutes,
      todayCompletedMinutes: todayCompletedMinutes,
      todayTimerMinutes: todayTimerMinutes,
      totalStudiedToday: totalStudiedToday,
      dailyGoalMinutes: dailyGoalMinutes,
      dailyProgressPct: dailyProgressPct,
      upcomingSessions: upcomingSessions,
      streakDays: calculateStreakDays(),
      last7Days: last7Days,
      upcomingExams: upcomingExams,
      allExams: sortedExams,
      nextExam: nextExam,
      unscheduledCount: state.timetable.unscheduledTopics.length
    };
  }

  global.PlannerCore = {
    init: init,
    wasStorageCorrupted: wasStorageCorrupted,
    getState: getState,
    replaceState: replaceState,
    resetAllData: resetAllData,
    updateSettings: updateSettings,
    addSubject: addSubject,
    updateSubject: updateSubject,
    deleteSubject: deleteSubject,
    addModule: addModule,
    updateModule: updateModule,
    deleteModule: deleteModule,
    addTopic: addTopic,
    updateTopic: updateTopic,
    deleteTopic: deleteTopic,
    toggleTopicCompletion: toggleTopicCompletion,
    addExam: addExam,
    updateExam: updateExam,
    deleteExam: deleteExam,
    getSortedExams: getSortedExams,
    recordStudyLog: recordStudyLog,
    toggleSessionCompletion: toggleSessionCompletion,
    updateSession: updateSession,
    deleteSession: deleteSession,
    generateTimetable: generateTimetable,
    getStats: getStats
  };
})(window);
