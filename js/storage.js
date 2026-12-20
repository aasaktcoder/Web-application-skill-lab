/* ==========================================================================
   storage.js — LocalStorage persistence wrapper, migration, export & import
   Safely reads and writes user preferences and planner state without throwing.
   ========================================================================== */

(function (global) {
  'use strict';

  var STORAGE_KEYS = {
    THEME: 'epp_theme_v1',
    PLANNER_DATA: 'epp_planner_data_v1'
  };

  var CURRENT_VERSION = 2;

  function createDefaultSettings() {
    return {
      userName: '',
      dailyAvailableHours: 4,
      startTime: '09:00',
      breakMinutes: 10,
      breakEveryMinutes: 50,
      includeRevision: true,
      revisionReserveRatio: 0.2,
      maxSessionMinutes: 90,
      defaultTimerMinutes: 50,
      defaultBreakMinutes: 10
    };
  }

  function createEmptyTimetable() {
    return {
      generatedAt: null,
      targetDate: null,
      dailyHours: 4,
      startTime: '09:00',
      breakMinutes: 10,
      breakEveryMinutes: 50,
      includeRevision: true,
      revisionReserveRatio: 0.2,
      includedSubjectIds: [],
      preparationDays: 0,
      totalEstimatedMinutes: 0,
      scheduledStudyMinutes: 0,
      days: [],
      unscheduledTopics: [],
      warnings: []
    };
  }

  function createDefaultData() {
    return {
      version: CURRENT_VERSION,
      settings: createDefaultSettings(),
      subjects: [],
      exams: [],
      timetable: createEmptyTimetable(),
      studyLog: []
    };
  }

  function normalizeTopic(raw) {
    var U = global.PlannerUtils;
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var name = String(raw.name || '').trim();
    if (!name) {
      return null;
    }
    var priority = raw.priority === 'high' || raw.priority === 'low' ? raw.priority : 'medium';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : U.generateId('top'),
      name: name,
      difficulty: U.clampNumber(raw.difficulty, 1, 5, 3),
      durationMinutes: Math.round(U.clampNumber(raw.durationMinutes, 10, 480, 45)),
      priority: priority,
      completed: Boolean(raw.completed),
      completedAt: raw.completed && typeof raw.completedAt === 'string' ? raw.completedAt : null,
      notes: typeof raw.notes === 'string' ? raw.notes.trim() : ''
    };
  }

  function normalizeModule(raw) {
    var U = global.PlannerUtils;
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var name = String(raw.name || '').trim();
    if (!name) {
      return null;
    }
    var topics = Array.isArray(raw.topics)
      ? raw.topics.map(normalizeTopic).filter(Boolean)
      : [];
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : U.generateId('mod'),
      name: name,
      topics: topics
    };
  }

  function normalizeSubject(raw, index) {
    var U = global.PlannerUtils;
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var name = String(raw.name || '').trim();
    if (!name) {
      return null;
    }
    var modules = Array.isArray(raw.modules)
      ? raw.modules.map(normalizeModule).filter(Boolean)
      : [];
    var fallbackColor = U.SUBJECT_COLORS[index % U.SUBJECT_COLORS.length];
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : U.generateId('sub'),
      name: name,
      color: raw.color ? U.sanitizeColor(raw.color) : fallbackColor,
      difficulty: U.clampNumber(raw.difficulty, 1, 5, 3),
      confidence: U.clampNumber(raw.confidence, 1, 5, 3),
      examDate: U.isValidISODate(raw.examDate) ? raw.examDate : '',
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      modules: modules
    };
  }

  function normalizeExam(raw) {
    var U = global.PlannerUtils;
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var name = String(raw.name || '').trim();
    if (!name || !U.isValidISODate(raw.date)) {
      return null;
    }
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : U.generateId('exam'),
      name: name,
      date: raw.date,
      subjectId: typeof raw.subjectId === 'string' ? raw.subjectId : '',
      notes: typeof raw.notes === 'string' ? raw.notes.trim() : ''
    };
  }

  function normalizeSettings(raw, legacyDailyGoalHours) {
    var U = global.PlannerUtils;
    var defaults = createDefaultSettings();
    var src = raw && typeof raw === 'object' ? raw : {};
    var dailyHours = src.dailyAvailableHours != null
      ? src.dailyAvailableHours
      : (legacyDailyGoalHours > 0 ? legacyDailyGoalHours : defaults.dailyAvailableHours);

    return {
      userName: typeof src.userName === 'string' ? src.userName.trim().slice(0, 60) : '',
      dailyAvailableHours: U.clampNumber(dailyHours, 0.5, 16, defaults.dailyAvailableHours),
      startTime: U.formatClockTime(src.startTime || defaults.startTime),
      breakMinutes: Math.round(U.clampNumber(src.breakMinutes, 0, 60, defaults.breakMinutes)),
      breakEveryMinutes: Math.round(U.clampNumber(src.breakEveryMinutes, 20, 180, defaults.breakEveryMinutes)),
      includeRevision: src.includeRevision !== false,
      revisionReserveRatio: U.clampNumber(src.revisionReserveRatio, 0, 0.4, defaults.revisionReserveRatio),
      maxSessionMinutes: Math.round(U.clampNumber(src.maxSessionMinutes, 30, 180, defaults.maxSessionMinutes)),
      defaultTimerMinutes: Math.round(U.clampNumber(src.defaultTimerMinutes, 5, 180, defaults.defaultTimerMinutes)),
      defaultBreakMinutes: Math.round(U.clampNumber(src.defaultBreakMinutes, 1, 60, defaults.defaultBreakMinutes))
    };
  }

  function normalizeSession(raw) {
    var U = global.PlannerUtils;
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var type = raw.type === 'revision' || raw.type === 'break' ? raw.type : 'study';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : U.generateId('ses'),
      type: type,
      title: String(raw.title || (type === 'break' ? 'Break' : 'Study Session')).trim(),
      subjectId: typeof raw.subjectId === 'string' ? raw.subjectId : '',
      subjectName: typeof raw.subjectName === 'string' ? raw.subjectName : '',
      subjectColor: raw.subjectColor ? U.sanitizeColor(raw.subjectColor) : '#64748b',
      moduleId: typeof raw.moduleId === 'string' ? raw.moduleId : '',
      moduleName: typeof raw.moduleName === 'string' ? raw.moduleName : '',
      topicId: typeof raw.topicId === 'string' ? raw.topicId : '',
      date: U.isValidISODate(raw.date) ? raw.date : U.getTodayISO(),
      startTime: U.formatClockTime(raw.startTime || '09:00'),
      endTime: U.formatClockTime(raw.endTime || '10:00'),
      durationMinutes: Math.round(U.clampNumber(raw.durationMinutes, 5, 480, 45)),
      priority: raw.priority === 'high' || raw.priority === 'low' ? raw.priority : 'medium',
      difficulty: U.clampNumber(raw.difficulty, 1, 5, 3),
      partLabel: typeof raw.partLabel === 'string' ? raw.partLabel : '',
      completed: Boolean(raw.completed),
      completedAt: raw.completed && typeof raw.completedAt === 'string' ? raw.completedAt : null,
      notes: typeof raw.notes === 'string' ? raw.notes : ''
    };
  }

  function normalizeTimetable(raw) {
    var U = global.PlannerUtils;
    var empty = createEmptyTimetable();
    if (!raw || typeof raw !== 'object') {
      return empty;
    }
    var days = Array.isArray(raw.days)
      ? raw.days.map(function (day) {
          if (!day || !U.isValidISODate(day.date)) {
            return null;
          }
          var sessions = Array.isArray(day.sessions)
            ? day.sessions.map(normalizeSession).filter(Boolean)
            : [];
          return {
            date: day.date,
            isFinalRevision: Boolean(day.isFinalRevision),
            totalMinutes: Math.max(0, Math.round(Number(day.totalMinutes) || 0)),
            studyMinutes: Math.max(0, Math.round(Number(day.studyMinutes) || 0)),
            breakMinutes: Math.max(0, Math.round(Number(day.breakMinutes) || 0)),
            sessions: sessions
          };
        }).filter(Boolean)
      : [];

    var unscheduled = Array.isArray(raw.unscheduledTopics)
      ? raw.unscheduledTopics.filter(function (item) {
          return item && typeof item === 'object' && item.topicName;
        })
      : [];

    var warnings = Array.isArray(raw.warnings)
      ? raw.warnings.map(String)
      : [];

    return {
      generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : null,
      targetDate: U.isValidISODate(raw.targetDate) ? raw.targetDate : null,
      dailyHours: U.clampNumber(raw.dailyHours, 0.5, 16, 4),
      startTime: U.formatClockTime(raw.startTime || '09:00'),
      breakMinutes: Math.round(U.clampNumber(raw.breakMinutes, 0, 60, 10)),
      breakEveryMinutes: Math.round(U.clampNumber(raw.breakEveryMinutes, 20, 180, 50)),
      includeRevision: raw.includeRevision !== false,
      revisionReserveRatio: U.clampNumber(raw.revisionReserveRatio, 0, 0.4, 0.2),
      includedSubjectIds: Array.isArray(raw.includedSubjectIds) ? raw.includedSubjectIds.map(String) : [],
      preparationDays: Math.max(0, Math.round(Number(raw.preparationDays) || 0)),
      totalEstimatedMinutes: Math.max(0, Math.round(Number(raw.totalEstimatedMinutes) || 0)),
      scheduledStudyMinutes: Math.max(0, Math.round(Number(raw.scheduledStudyMinutes) || 0)),
      days: days,
      unscheduledTopics: unscheduled,
      warnings: warnings
    };
  }

  function normalizeStudyLog(raw) {
    var U = global.PlannerUtils;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.map(function (entry) {
      if (!entry || typeof entry !== 'object' || !U.isValidISODate(entry.date)) {
        return null;
      }
      return {
        id: typeof entry.id === 'string' && entry.id ? entry.id : U.generateId('log'),
        date: entry.date,
        minutes: Math.max(1, Math.round(Number(entry.minutes) || 0)),
        type: entry.type === 'timer' ? 'timer' : 'session',
        subjectId: typeof entry.subjectId === 'string' ? entry.subjectId : '',
        title: String(entry.title || 'Study Session').trim(),
        completedAt: typeof entry.completedAt === 'string' ? entry.completedAt : new Date().toISOString()
      };
    }).filter(Boolean);
  }

  function normalizeData(raw) {
    if (!raw || typeof raw !== 'object') {
      return createDefaultData();
    }
    return {
      version: CURRENT_VERSION,
      settings: normalizeSettings(raw.settings, raw.dailyGoalHours),
      subjects: Array.isArray(raw.subjects)
        ? raw.subjects.map(normalizeSubject).filter(Boolean)
        : [],
      exams: Array.isArray(raw.exams)
        ? raw.exams.map(normalizeExam).filter(Boolean)
        : [],
      timetable: normalizeTimetable(raw.timetable),
      studyLog: normalizeStudyLog(raw.studyLog)
    };
  }

  function isAvailable() {
    try {
      var testKey = '__epp_storage_test__';
      global.localStorage.setItem(testKey, '1');
      global.localStorage.removeItem(testKey);
      return true;
    } catch (error) {
      return false;
    }
  }

  function getTheme() {
    if (!isAvailable()) {
      return null;
    }
    var savedTheme = global.localStorage.getItem(STORAGE_KEYS.THEME);
    return savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : null;
  }

  function saveTheme(theme) {
    if (!isAvailable()) {
      return false;
    }
    try {
      global.localStorage.setItem(STORAGE_KEYS.THEME, theme);
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadPlannerData() {
    if (!isAvailable()) {
      return { data: createDefaultData(), corrupted: false };
    }
    try {
      var raw = global.localStorage.getItem(STORAGE_KEYS.PLANNER_DATA);
      if (!raw) {
        return { data: createDefaultData(), corrupted: false };
      }
      var parsed = JSON.parse(raw);
      return { data: normalizeData(parsed), corrupted: false };
    } catch (error) {
      return { data: createDefaultData(), corrupted: true };
    }
  }

  function savePlannerData(data) {
    if (!isAvailable()) {
      return false;
    }
    try {
      var normalized = normalizeData(data);
      global.localStorage.setItem(STORAGE_KEYS.PLANNER_DATA, JSON.stringify(normalized));
      return true;
    } catch (error) {
      return false;
    }
  }

  function clearPlannerData() {
    if (!isAvailable()) {
      return;
    }
    try {
      global.localStorage.removeItem(STORAGE_KEYS.PLANNER_DATA);
    } catch (error) {
      // Ignore storage removal errors
    }
  }

  function exportAsJSON(data) {
    return JSON.stringify(
      {
        app: 'Exam Preparation Planner',
        exportedAt: new Date().toISOString(),
        data: normalizeData(data)
      },
      null,
      2
    );
  }

  function parseImportedJSON(jsonText) {
    try {
      var parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'Invalid JSON structure.' };
      }
      var payload = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      if (!Array.isArray(payload.subjects) && !Array.isArray(payload.exams) && !payload.settings) {
        return { ok: false, error: 'This file does not look like an Exam Preparation Planner backup.' };
      }
      return { ok: true, data: normalizeData(payload) };
    } catch (error) {
      return { ok: false, error: 'Could not parse JSON file. Please check the file contents.' };
    }
  }

  global.PlannerStorage = {
    STORAGE_KEYS: STORAGE_KEYS,
    CURRENT_VERSION: CURRENT_VERSION,
    createDefaultSettings: createDefaultSettings,
    createEmptyTimetable: createEmptyTimetable,
    createDefaultData: createDefaultData,
    normalizeData: normalizeData,
    isAvailable: isAvailable,
    getTheme: getTheme,
    saveTheme: saveTheme,
    loadPlannerData: loadPlannerData,
    savePlannerData: savePlannerData,
    clearPlannerData: clearPlannerData,
    exportAsJSON: exportAsJSON,
    parseImportedJSON: parseImportedJSON
  };
})(window);
