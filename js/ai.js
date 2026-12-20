/* ==========================================================================
   ai.js — Optional static-only Google Gemini API client (Bring Your Own Key)
   Runs 100% in the browser for GitHub Pages compatibility.
   API keys are stored ONLY in the user's own localStorage (never hardcoded,
   never included in JSON backups, never sent to any third-party server).
   ========================================================================== */

(function (global) {
  'use strict';

  var STORAGE_KEY = 'epp_gemini_config_v1';
  var DEFAULT_MODEL = 'gemini-2.5-flash';
  var AVAILABLE_MODELS = [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Recommended)' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    { id: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' }
  ];

  var API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

  function getConfig() {
    var S = global.PlannerStorage;
    if (!S || !S.isAvailable()) {
      return { apiKey: '', model: DEFAULT_MODEL };
    }
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return { apiKey: '', model: DEFAULT_MODEL };
      }
      var parsed = JSON.parse(raw);
      var model = AVAILABLE_MODELS.some(function (m) { return m.id === parsed.model; })
        ? parsed.model
        : DEFAULT_MODEL;
      return {
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
        model: model
      };
    } catch (error) {
      return { apiKey: '', model: DEFAULT_MODEL };
    }
  }

  function saveConfig(partial) {
    var S = global.PlannerStorage;
    if (!S || !S.isAvailable()) {
      return { ok: false, error: 'Browser LocalStorage is unavailable.' };
    }
    var current = getConfig();
    var apiKey = partial && typeof partial.apiKey === 'string'
      ? partial.apiKey.trim()
      : current.apiKey;
    var model = partial && AVAILABLE_MODELS.some(function (m) { return m.id === partial.model; })
      ? partial.model
      : current.model;

    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        apiKey: apiKey,
        model: model
      }));
      return { ok: true, config: { apiKey: apiKey, model: model } };
    } catch (error) {
      return { ok: false, error: 'Could not save Gemini settings to LocalStorage.' };
    }
  }

  function clearConfig() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      // Ignore storage errors
    }
    return { ok: true };
  }

  function isConfigured() {
    return getConfig().apiKey.length > 0;
  }

  /**
   * Build a concise read-only text summary of the user's current study plan
   * so Gemini can give grounded, personalised answers.
   */
  function buildStudyContext() {
    var U = global.PlannerUtils;
    var P = global.PlannerCore;
    var state = P.getState();
    var stats = P.getStats();

    var lines = [
      'Today: ' + U.getTodayISO(),
      'Student name: ' + (state.settings.userName || 'Student'),
      'Daily available study hours: ' + state.settings.dailyAvailableHours,
      'Overall progress: ' + stats.completedTopics + '/' + stats.totalTopics + ' topics (' + stats.overallPercentage + '%)',
      'Study streak: ' + stats.streakDays + ' day(s)'
    ];

    if (stats.upcomingExams.length > 0) {
      lines.push('\nUpcoming Exams:');
      stats.upcomingExams.slice(0, 6).forEach(function (exam) {
        lines.push('- ' + exam.name + ' on ' + exam.date + ' (' + U.formatCountdownLabel(exam.daysRemaining) + ')');
      });
    } else {
      lines.push('\nUpcoming Exams: None added yet.');
    }

    if (state.subjects.length > 0) {
      lines.push('\nSubjects & Incomplete Topics:');
      state.subjects.slice(0, 8).forEach(function (sub) {
        var incomplete = [];
        sub.modules.forEach(function (mod) {
          mod.topics.forEach(function (top) {
            if (!top.completed) {
              incomplete.push(
                top.name + ' [' + top.priority + ', diff ' + top.difficulty + '/5, ' + top.durationMinutes + 'm]'
              );
            }
          });
        });
        lines.push(
          '- ' + sub.name + ' (diff ' + sub.difficulty + '/5, confidence ' + sub.confidence + '/5): ' +
          (incomplete.length > 0 ? incomplete.slice(0, 10).join('; ') : 'All topics completed')
        );
      });
    } else {
      lines.push('\nSubjects: None added yet.');
    }

    if (state.timetable && state.timetable.generatedAt) {
      lines.push(
        '\nCurrent Timetable: ' + state.timetable.days.length + ' day(s) scheduled, ' +
        U.formatDuration(state.timetable.scheduledStudyMinutes) + ' planned, ' +
        state.timetable.unscheduledTopics.length + ' unscheduled topic(s).'
      );
      if (state.timetable.unscheduledTopics.length > 0) {
        var overflowNames = state.timetable.unscheduledTopics.slice(0, 6).map(function (t) {
          return t.topicName + ' (' + t.remainingMinutes + 'm)';
        });
        lines.push('Unscheduled topics: ' + overflowNames.join(', '));
      }
    }

    return lines.join('\n');
  }

  /**
   * Call the Gemini REST API directly from the browser using the user's key.
   */
  function generateContent(contents, systemInstruction) {
    var cfg = getConfig();
    if (!cfg.apiKey) {
      return Promise.resolve({
        ok: false,
        error: 'No Gemini API key configured. Add your key in Settings → Google Gemini AI.'
      });
    }

    var url = API_BASE + encodeURIComponent(cfg.model) + ':generateContent?key=' + encodeURIComponent(cfg.apiKey);
    var body = {
      contents: contents,
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: 1024
      }
    };

    if (systemInstruction) {
      body.systemInstruction = {
        parts: [{ text: systemInstruction }]
      };
    }

    return global.fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (!response.ok) {
            var apiMsg = data && data.error && data.error.message ? data.error.message : '';
            if (response.status === 400 || response.status === 403) {
              return {
                ok: false,
                error: 'Invalid or unauthorised Gemini API key. Check your key in Settings.' + (apiMsg ? ' (' + apiMsg + ')' : '')
              };
            }
            if (response.status === 429) {
              return {
                ok: false,
                error: 'Gemini API rate limit reached. Please wait a moment and try again.'
              };
            }
            return {
              ok: false,
              error: apiMsg || ('Gemini API request failed (HTTP ' + response.status + ').')
            };
          }

          var candidate = data && Array.isArray(data.candidates) && data.candidates[0];
          var parts = candidate && candidate.content && Array.isArray(candidate.content.parts)
            ? candidate.content.parts
            : [];
          var text = parts.map(function (p) { return p.text || ''; }).join('').trim();

          if (!text) {
            return {
              ok: false,
              error: 'Gemini returned an empty response. Try rephrasing your prompt.'
            };
          }

          return { ok: true, text: text, model: cfg.model };
        });
      })
      .catch(function () {
        return {
          ok: false,
          error: 'Network error: could not reach the Google Gemini API. Check your internet connection.'
        };
      });
  }

  function askAssistant(question, history) {
    var trimmed = String(question || '').trim();
    if (!trimmed) {
      return Promise.resolve({ ok: false, error: 'Please enter a question.' });
    }

    var systemPrompt =
      'You are a concise, practical, encouraging exam preparation study assistant inside a student\'s Exam Preparation Planner app.\n' +
      'Use ONLY the study context below when referring to the student\'s exams, subjects, topics, or schedule. Do not invent exams or grades.\n' +
      'Format responses cleanly with short paragraphs and bullet points.\n\n' +
      'STUDENT STUDY CONTEXT:\n' + buildStudyContext();

    var contents = [];
    if (Array.isArray(history)) {
      history.slice(-8).forEach(function (msg) {
        if (msg && (msg.role === 'user' || msg.role === 'model') && msg.text) {
          contents.push({
            role: msg.role,
            parts: [{ text: String(msg.text) }]
          });
        }
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: trimmed }]
    });

    return generateContent(contents, systemPrompt);
  }

  function explainTopic(topicInfo) {
    var subjectName = topicInfo.subjectName || 'this subject';
    var moduleName = topicInfo.moduleName || '';
    var topicName = topicInfo.topicName || 'this topic';
    var difficulty = topicInfo.difficulty || 3;
    var notes = topicInfo.notes ? ('\nStudent notes: ' + topicInfo.notes) : '';

    var prompt =
      'Explain the exam topic "' + topicName + '" from "' + subjectName + '"' +
      (moduleName ? ' (module: ' + moduleName + ')' : '') +
      ' at a clear student-friendly level (topic difficulty: ' + difficulty + '/5).' + notes + '\n\n' +
      'Include:\n' +
      '1. Simple explanation (2–4 sentences)\n' +
      '2. 3–4 key exam takeaways or formulas\n' +
      '3. 2 short practice questions (without giving away the answers immediately)';

    return generateContent(
      [{ role: 'user', parts: [{ text: prompt }] }],
      'You are a clear, concise tutor helping a student revise efficiently for an upcoming exam.'
    );
  }

  function getTimetableAdvice() {
    var prompt =
      'Review my current exam preparation status and timetable. Give me:\n' +
      '1. Top 3 highest-priority focus areas right now\n' +
      '2. Practical advice for handling my tightest deadline or any unscheduled topics\n' +
      '3. One concrete revision strategy for today\n' +
      'Keep it crisp and actionable (under 220 words).';

    return generateContent(
      [{ role: 'user', parts: [{ text: prompt }] }],
      'You are a pragmatic academic coach reviewing a student\'s real study planner data.\n\n' + buildStudyContext()
    );
  }

  function testConnection() {
    return generateContent(
      [{ role: 'user', parts: [{ text: 'Reply with exactly: Connection successful.' }] }],
      'Respond briefly.'
    );
  }

  /**
   * Convert plain markdown returned by Gemini into safe, sanitized HTML.
   * Always escapes raw HTML first to prevent XSS.
   */
  function renderSafeMarkdown(rawText) {
    var U = global.PlannerUtils;
    var escaped = U.escapeHtml(String(rawText || ''));
    var lines = escaped.split(/\r?\n/);
    var html = [];
    var inList = false;

    function formatInline(text) {
      return text
        .replace(/`([^`]+)`/g, '<code class="ai-inline-code">$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    }

    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed) {
        if (inList) {
          html.push('</ul>');
          inList = false;
        }
        return;
      }

      var bulletMatch = trimmed.match(/^[-*]\s+(.*)$/) || trimmed.match(/^\d+\.\s+(.*)$/);
      if (bulletMatch) {
        if (!inList) {
          html.push('<ul class="ai-md-list">');
          inList = true;
        }
        html.push('<li>' + formatInline(bulletMatch[1]) + '</li>');
        return;
      }

      if (inList) {
        html.push('</ul>');
        inList = false;
      }

      var headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
      if (headingMatch) {
        html.push('<h4 class="ai-md-heading">' + formatInline(headingMatch[1]) + '</h4>');
        return;
      }

      html.push('<p class="ai-md-para">' + formatInline(trimmed) + '</p>');
    });

    if (inList) {
      html.push('</ul>');
    }

    return html.join('');
  }

  global.PlannerAI = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_MODEL: DEFAULT_MODEL,
    AVAILABLE_MODELS: AVAILABLE_MODELS,
    getConfig: getConfig,
    saveConfig: saveConfig,
    clearConfig: clearConfig,
    isConfigured: isConfigured,
    buildStudyContext: buildStudyContext,
    askAssistant: askAssistant,
    explainTopic: explainTopic,
    getTimetableAdvice: getTimetableAdvice,
    testConnection: testConnection,
    renderSafeMarkdown: renderSafeMarkdown
  };
})(window);
