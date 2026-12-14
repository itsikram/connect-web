import React, { useCallback, useState } from "react";
import { showErrorToast } from "../../utils/toastUtils";
import { refuseIfCallBusy } from "../../utils/callSession";
import { TextRow } from "./settingUi";

const VOICE_ERRORS = {
  "no-speech": "Nothing was heard. Please try again.",
  "audio-capture": "No microphone found. See Permissions in Settings.",
  "not-allowed": "The microphone is blocked. See Permissions in Settings.",
  network: "No connection for voice typing. Please try again.",
};
// Below this the browser itself is unsure, so the person is asked to check.
const SURE_CONFIDENCE = 0.6;

// Name in Bangla script, typed or spoken. Saved with the rest of the profile.
const BanglaNameField = ({ value, onChange }) => {
  const [isListening, setIsListening] = useState(false);
  const [checkSpelling, setCheckSpelling] = useState(false);

  const listen = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showErrorToast("This browser can't type by voice. Please type the name.");
      return;
    }
    // The call owns the microphone.
    if (refuseIfCallBusy()) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "bn-BD";
    recognition.interimResults = false;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      const best = event.results[event.results.length - 1]?.[0];
      const heard = best?.transcript?.trim();
      if (!heard) return;
      onChange(heard);
      setCheckSpelling((best.confidence || 0) < SURE_CONFIDENCE);
    };
    recognition.onerror = (event) => {
      if (event.error !== "aborted") {
        showErrorToast(VOICE_ERRORS[event.error] || "Voice typing didn't work. Please try again.");
      }
    };
    recognition.onend = () => setIsListening(false);

    setCheckSpelling(false);
    setIsListening(true);
    recognition.start();
  }, [onChange]);

  return (
    <>
      <TextRow
        id="banglaName"
        label="Name in Bangla"
        tip="Lets people who search in Bangla find you. Type it, or press the microphone and say your name."
        value={value || ""}
        onChange={(event) => {
          setCheckSpelling(false);
          onChange(event.target.value);
        }}
        placeholder="যেমন: রহিম আহমেদ"
        data-voice-input="false"
        dir="auto"
      >
        <button
          type="button"
          className={`set-icon-btn${isListening ? " listening" : ""}`}
          onClick={listen}
          disabled={isListening}
          aria-label={isListening ? "Listening" : "Say your name in Bangla"}
        >
          <i className="fas fa-microphone" aria-hidden="true"></i>
        </button>
      </TextRow>
      {isListening || checkSpelling ? (
        <p className="set-message" role="status">
          {isListening ? "Listening… say your name." : "Please check the spelling before you save."}
        </p>
      ) : null}
    </>
  );
};

export default BanglaNameField;
