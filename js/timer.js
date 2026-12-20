/* ==========================================================================
   timer.js — Accurate timestamp-based Study & Break Timer
   Uses Date.now() deltas instead of relying on repeated setInterval ticks,
   so timing stays accurate even when the browser tab is throttled.
   ========================================================================== */

(function (global) {
  'use strict';

  var status = 'idle'; // 'idle' | 'running' | 'paused' | 'completed'
  var mode = 'focus';  // 'focus' | 'break'
  var totalSeconds = 50 * 60;
  var remainingMs = 50 * 60 * 1000;
  var endTimestamp = null;
  var rafTickId = null;
  var listeners = {
    tick: null,
    complete: null
  };

  function emitTick() {
    if (typeof listeners.tick === 'function') {
      listeners.tick(getSnapshot());
    }
  }

  function clearTicker() {
    if (rafTickId !== null) {
      global.clearInterval(rafTickId);
      rafTickId = null;
    }
  }

  function playChime() {
    try {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      var ctx = new AudioCtx();
      var notes = [523.25, 659.25, 783.99]; // C5, E5, G5
      notes.forEach(function (freq, index) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        var startAt = ctx.currentTime + index * 0.18;
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.14, startAt + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(startAt + 0.38);
      });
    } catch (error) {
      // Audio playback may be blocked until user interaction
    }
  }

  function showBrowserNotification(completedMode, minutes) {
    try {
      if (!('Notification' in global) || global.Notification.permission !== 'granted') {
        return;
      }
      var title = completedMode === 'focus' ? 'Study Session Complete!' : 'Break Complete!';
      var body = completedMode === 'focus'
        ? 'Great focus! You completed ' + minutes + ' minute(s). Time for a break.'
        : 'Break finished. Ready to start your next study session?';
      new global.Notification(title, { body: body });
    } catch (error) {
      // Ignore notification errors in restricted contexts
    }
  }

  function updateFromClock() {
    if (status !== 'running' || endTimestamp === null) {
      return;
    }
    var now = Date.now();
    remainingMs = Math.max(0, endTimestamp - now);
    if (remainingMs <= 0) {
      clearTicker();
      status = 'completed';
      endTimestamp = null;
      var completedMinutes = Math.max(1, Math.round(totalSeconds / 60));
      playChime();
      showBrowserNotification(mode, completedMinutes);
      emitTick();
      if (typeof listeners.complete === 'function') {
        listeners.complete({
          mode: mode,
          minutes: completedMinutes,
          completedAt: new Date().toISOString()
        });
      }
      return;
    }
    emitTick();
  }

  function configure(options) {
    var opts = options || {};
    listeners.tick = typeof opts.onTick === 'function' ? opts.onTick : listeners.tick;
    listeners.complete = typeof opts.onComplete === 'function' ? opts.onComplete : listeners.complete;
  }

  function setDuration(minutes, newMode) {
    clearTicker();
    if (newMode === 'focus' || newMode === 'break') {
      mode = newMode;
    }
    var clampedMins = global.PlannerUtils.clampNumber(minutes, 1, 180, mode === 'focus' ? 50 : 10);
    totalSeconds = Math.round(clampedMins * 60);
    remainingMs = totalSeconds * 1000;
    endTimestamp = null;
    status = 'idle';
    emitTick();
  }

  function start() {
    if (status === 'running') {
      return;
    }
    if (status === 'completed' || remainingMs <= 0) {
      remainingMs = totalSeconds * 1000;
    }
    endTimestamp = Date.now() + remainingMs;
    status = 'running';
    clearTicker();
    // Poll frequently for smooth visual updates, while computing from Date.now()
    rafTickId = global.setInterval(updateFromClock, 250);
    emitTick();
  }

  function pause() {
    if (status !== 'running') {
      return;
    }
    remainingMs = Math.max(0, endTimestamp - Date.now());
    endTimestamp = null;
    status = 'paused';
    clearTicker();
    emitTick();
  }

  function resume() {
    if (status !== 'paused') {
      return;
    }
    endTimestamp = Date.now() + remainingMs;
    status = 'running';
    clearTicker();
    rafTickId = global.setInterval(updateFromClock, 250);
    emitTick();
  }

  function reset() {
    clearTicker();
    endTimestamp = null;
    remainingMs = totalSeconds * 1000;
    status = 'idle';
    emitTick();
  }

  function getSnapshot() {
    var remainingSeconds = Math.ceil(remainingMs / 1000);
    var elapsedSeconds = Math.max(0, totalSeconds - remainingSeconds);
    var progressPct = totalSeconds > 0
      ? Math.min(100, Math.round(((totalSeconds * 1000 - remainingMs) / (totalSeconds * 1000)) * 100))
      : 0;

    return {
      status: status,
      mode: mode,
      totalSeconds: totalSeconds,
      remainingSeconds: remainingSeconds,
      elapsedSeconds: elapsedSeconds,
      progressPct: progressPct
    };
  }

  function requestNotificationPermission() {
    if (!('Notification' in global)) {
      return Promise.resolve('unsupported');
    }
    if (global.Notification.permission === 'granted' || global.Notification.permission === 'denied') {
      return Promise.resolve(global.Notification.permission);
    }
    return global.Notification.requestPermission().catch(function () {
      return 'denied';
    });
  }

  global.PlannerTimer = {
    configure: configure,
    setDuration: setDuration,
    start: start,
    pause: pause,
    resume: resume,
    reset: reset,
    getSnapshot: getSnapshot,
    requestNotificationPermission: requestNotificationPermission
  };
})(window);
