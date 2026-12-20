/* ==========================================================================
   utils.js — Shared helper functions for Exam Preparation Planner
   Uses a classic global namespace so index.html works via file:// and GitHub Pages.
   ========================================================================== */

(function (global) {
  'use strict';

  var SUBJECT_COLORS = [
    '#4f46e5', // Indigo
    '#0ea5e9', // Sky
    '#10b981', // Emerald
    '#f59e0b', // Amber
    '#ef4444', // Rose/Red
    '#8b5cf6', // Violet
    '#ec4899', // Pink
    '#14b8a6'  // Teal
  ];

  var PRIORITY_LABELS = {
    high: 'High',
    medium: 'Medium',
    low: 'Low'
  };

  var DIFFICULTY_LABELS = {
    1: 'Very Easy',
    2: 'Easy',
    3: 'Moderate',
    4: 'Hard',
    5: 'Very Hard'
  };

  var CONFIDENCE_LABELS = {
    1: 'Very Low',
    2: 'Low',
    3: 'Moderate',
    4: 'Good',
    5: 'High'
  };

  function qs(selector, scope) {
    return (scope || document).querySelector(selector);
  }

  function qsa(selector, scope) {
    return Array.from((scope || document).querySelectorAll(selector));
  }

  function generateId(prefix) {
    var safePrefix = prefix || 'item';
    var randomPart = Math.random().toString(36).slice(2, 8);
    return safePrefix + '_' + Date.now().toString(36) + '_' + randomPart;
  }

  function escapeHtml(value) {
    var text = String(value == null ? '' : value);
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cloneDeep(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function clampNumber(value, min, max, fallback) {
    var num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, num));
  }

  /* ------------------------------------------------------------------------
     Date & Time Helpers (Local timezone safe — avoids UTC off-by-one bugs)
     ------------------------------------------------------------------------ */

  function pad2(num) {
    return String(num).padStart(2, '0');
  }

  function toISODate(date) {
    var d = date instanceof Date ? date : new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function getTodayISO() {
    return toISODate(new Date());
  }

  function parseISODate(isoString) {
    if (typeof isoString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoString.trim())) {
      return null;
    }
    var parts = isoString.trim().split('-').map(Number);
    var date = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
    if (
      date.getFullYear() !== parts[0] ||
      date.getMonth() !== parts[1] - 1 ||
      date.getDate() !== parts[2]
    ) {
      return null;
    }
    return date;
  }

  function isValidISODate(isoString) {
    return parseISODate(isoString) !== null;
  }

  function addDaysISO(isoString, days) {
    var date = parseISODate(isoString) || parseISODate(getTodayISO());
    date.setDate(date.getDate() + Number(days || 0));
    return toISODate(date);
  }

  function diffDaysFromToday(isoString) {
    var target = parseISODate(isoString);
    if (!target) {
      return null;
    }
    var today = parseISODate(getTodayISO());
    var msPerDay = 86400000;
    return Math.round((target.getTime() - today.getTime()) / msPerDay);
  }

  function formatReadableDate(dateOrIso) {
    var targetDate = null;
    if (typeof dateOrIso === 'string') {
      targetDate = parseISODate(dateOrIso);
    } else if (dateOrIso instanceof Date) {
      targetDate = dateOrIso;
    }
    if (!targetDate) {
      targetDate = new Date();
    }
    return targetDate.toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function formatShortDate(isoString) {
    var date = parseISODate(isoString);
    if (!date) {
      return 'Invalid date';
    }
    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
  }

  function formatCompactDate(isoString) {
    var date = parseISODate(isoString);
    if (!date) {
      return 'Invalid date';
    }
    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  function formatDuration(minutes) {
    var total = Math.max(0, Math.round(Number(minutes) || 0));
    if (total === 0) {
      return '0m';
    }
    var hrs = Math.floor(total / 60);
    var mins = total % 60;
    if (hrs === 0) {
      return mins + 'm';
    }
    if (mins === 0) {
      return hrs + 'h';
    }
    return hrs + 'h ' + mins + 'm';
  }

  function formatClockTime(timeStr) {
    if (typeof timeStr !== 'string' || !/^\d{2}:\d{2}$/.test(timeStr)) {
      return '09:00';
    }
    return timeStr;
  }

  function timeToMinutes(timeStr) {
    var safe = formatClockTime(timeStr);
    var parts = safe.split(':').map(Number);
    return (parts[0] * 60) + parts[1];
  }

  function minutesToTime(totalMinutes) {
    var wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    var hrs = Math.floor(wrapped / 60);
    var mins = wrapped % 60;
    return pad2(hrs) + ':' + pad2(mins);
  }

  function formatCountdownLabel(daysRemaining) {
    if (daysRemaining === null || !Number.isFinite(daysRemaining)) {
      return 'No date';
    }
    if (daysRemaining < 0) {
      var past = Math.abs(daysRemaining);
      return past === 1 ? 'Passed 1 day ago' : 'Passed ' + past + ' days ago';
    }
    if (daysRemaining === 0) {
      return 'Today';
    }
    if (daysRemaining === 1) {
      return 'Tomorrow';
    }
    return daysRemaining + ' days left';
  }

  function getGreeting() {
    var hour = new Date().getHours();
    if (hour < 12) {
      return 'Good morning';
    }
    if (hour < 17) {
      return 'Good afternoon';
    }
    return 'Good evening';
  }

  function sanitizeColor(color) {
    if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
      return color.trim().toLowerCase();
    }
    return SUBJECT_COLORS[0];
  }

  function formatTimerMMSS(totalSeconds) {
    var clamped = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
    var mins = Math.floor(clamped / 60);
    var secs = clamped % 60;
    return pad2(mins) + ':' + pad2(secs);
  }

  global.PlannerUtils = {
    SUBJECT_COLORS: SUBJECT_COLORS,
    PRIORITY_LABELS: PRIORITY_LABELS,
    DIFFICULTY_LABELS: DIFFICULTY_LABELS,
    CONFIDENCE_LABELS: CONFIDENCE_LABELS,
    qs: qs,
    qsa: qsa,
    generateId: generateId,
    escapeHtml: escapeHtml,
    cloneDeep: cloneDeep,
    clampNumber: clampNumber,
    toISODate: toISODate,
    getTodayISO: getTodayISO,
    parseISODate: parseISODate,
    isValidISODate: isValidISODate,
    addDaysISO: addDaysISO,
    diffDaysFromToday: diffDaysFromToday,
    formatReadableDate: formatReadableDate,
    formatShortDate: formatShortDate,
    formatCompactDate: formatCompactDate,
    formatDuration: formatDuration,
    formatClockTime: formatClockTime,
    timeToMinutes: timeToMinutes,
    minutesToTime: minutesToTime,
    formatCountdownLabel: formatCountdownLabel,
    getGreeting: getGreeting,
    sanitizeColor: sanitizeColor,
    formatTimerMMSS: formatTimerMMSS
  };
})(window);
