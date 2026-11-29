/**
 * Sahaya Vaani — Voice Manager (Zero-Key Browser Web Speech API)
 * Supports Telugu (te-IN), Hindi (hi-IN), and Indian English (en-IN)
 * with 2.5-second pause tolerance, digit-by-digit readback,
 * noise detection, and immediate barge-in interruption.
 */
(function (global) {
  const LANG_MAP = {
    te: "te-IN",
    hi: "hi-IN",
    en: "en-IN"
  };

  const PAUSE_TOLERANCE_MS = 2500;
  const LOW_CONFIDENCE_THRESHOLD = 0.52;

  const SpeechRecognitionAPI =
    global.SpeechRecognition || global.webkitSpeechRecognition || null;

  let recognition = null;
  let isListening = false;
  let silenceTimer = null;
  let accumulatedTranscript = "";
  let lastSpoken = { text: "", lang: "te", slowDigits: false };

  function isSpeechRecognitionSupported() {
    return Boolean(SpeechRecognitionAPI);
  }

  function isSpeechSynthesisSupported() {
    return "speechSynthesis" in global;
  }

  function formatDigitsSlowly(text) {
    // Space out 3+ digit numbers slightly so TTS reads amounts/consumer IDs clearly
    return String(text).replace(/\b(\d{3,})\b/g, (match) => match.split("").join(" "));
  }

  function pickVoice(langCode) {
    if (!isSpeechSynthesisSupported()) return null;
    const voices = global.speechSynthesis.getVoices() || [];
    const target = LANG_MAP[langCode] || "en-IN";
    const prefix = target.split("-")[0];

    return (
      voices.find((v) => v.lang && v.lang.toLowerCase() === target.toLowerCase()) ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix)) ||
      voices.find((v) => v.lang && v.lang.toLowerCase().includes("en-in")) ||
      voices[0] ||
      null
    );
  }

  function stopSpeaking() {
    if (isSpeechSynthesisSupported()) {
      global.speechSynthesis.cancel();
    }
  }

  function speak(text, lang = "te", options = {}) {
    if (!text) return;
    const { slowDigits = false, onStart, onEnd } = options;

    stopSpeaking();
    lastSpoken = { text, lang, slowDigits };

    if (!isSpeechSynthesisSupported()) {
      if (onStart) onStart();
      if (onEnd) setTimeout(onEnd, 400);
      return;
    }

    const spokenText = slowDigits ? formatDigitsSlowly(text) : text;
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = LANG_MAP[lang] || "te-IN";
    utterance.rate = slowDigits ? 0.86 : 0.96;
    utterance.pitch = 1.0;

    const chosenVoice = pickVoice(lang);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }

    utterance.onstart = () => {
      if (onStart) onStart();
    };
    utterance.onend = () => {
      if (onEnd) onEnd();
    };
    utterance.onerror = () => {
      if (onEnd) onEnd();
    };

    global.speechSynthesis.speak(utterance);
  }

  function replayLast(callbacks = {}) {
    if (lastSpoken.text) {
      speak(lastSpoken.text, lastSpoken.lang, {
        slowDigits: lastSpoken.slowDigits,
        ...callbacks
      });
    }
  }

  function stopListening() {
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (recognition && isListening) {
      try {
        recognition.stop();
      } catch (_) {
        // Ignore stop errors if already ended
      }
    }
    isListening = false;
  }

  function startListening({
    lang = "te",
    onStart,
    onInterim,
    onFinal,
    onNoiseOrError,
    onEnd
  }) {
    // Immediate barge-in: stop assistant audio the moment citizen taps mic
    stopSpeaking();

    if (!isSpeechRecognitionSupported()) {
      if (onNoiseOrError) {
        onNoiseOrError(
          "unsupported",
          "Live browser speech recognition is unavailable here. Use Chrome or the Voice Input Fallback below."
        );
      }
      return false;
    }

    if (isListening) {
      stopListening();
      return false;
    }

    recognition = new SpeechRecognitionAPI();
    recognition.lang = LANG_MAP[lang] || "te-IN";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 2;

    accumulatedTranscript = "";
    let bestConfidence = 1.0;
    let settled = false;

    const finalizeCapture = () => {
      if (settled) return;
      settled = true;
      stopListening();

      const cleaned = accumulatedTranscript.trim();
      if (!cleaned) {
        if (onNoiseOrError) onNoiseOrError("no-speech", "No clear speech detected.");
        return;
      }

      if (bestConfidence > 0 && bestConfidence < LOW_CONFIDENCE_THRESHOLD) {
        if (onNoiseOrError) onNoiseOrError("low-confidence", cleaned);
        return;
      }

      if (onFinal) onFinal(cleaned, bestConfidence);
    };

    const resetSilenceTimer = () => {
      if (silenceTimer) clearTimeout(silenceTimer);
      silenceTimer = setTimeout(finalizeCapture, PAUSE_TOLERANCE_MS);
    };

    recognition.onstart = () => {
      isListening = true;
      if (onStart) onStart();
      // Give user up to 6 seconds to begin speaking before timing out
      silenceTimer = setTimeout(finalizeCapture, 6000);
    };

    recognition.onresult = (event) => {
      let interim = "";
      let finals = "";

      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const alt = result[0];
        if (result.isFinal) {
          finals += alt.transcript + " ";
          if (typeof alt.confidence === "number" && alt.confidence > 0) {
            bestConfidence = Math.min(bestConfidence, alt.confidence);
          }
        } else {
          interim += alt.transcript;
        }
      }

      accumulatedTranscript = (finals + interim).trim();
      if (onInterim) onInterim(accumulatedTranscript);

      // 2.5-second pause tolerance after every spoken fragment
      resetSilenceTimer();
    };

    recognition.onerror = (event) => {
      if (settled) return;
      settled = true;
      stopListening();
      if (onNoiseOrError) {
        onNoiseOrError(event.error || "audio-error", event.message || "");
      }
    };

    recognition.onend = () => {
      isListening = false;
      if (!settled && accumulatedTranscript.trim()) {
        finalizeCapture();
      }
      if (onEnd) onEnd();
    };

    try {
      recognition.start();
      return true;
    } catch (err) {
      isListening = false;
      if (onNoiseOrError) onNoiseOrError("start-failed", err.message);
      return false;
    }
  }

  // Pre-warm voices list on Chrome / Android
  if (isSpeechSynthesisSupported() && global.speechSynthesis.onvoiceschanged !== undefined) {
    global.speechSynthesis.onvoiceschanged = () => {
      global.speechSynthesis.getVoices();
    };
  }

  global.SahayaVoice = {
    isSpeechRecognitionSupported,
    isSpeechSynthesisSupported,
    speak,
    stopSpeaking,
    replayLast,
    startListening,
    stopListening,
    formatDigitsSlowly
  };
})(window);
