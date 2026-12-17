package com.lppl.tyhovdoma;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;

@CapacitorPlugin(
    name = "CompanionSpeech",
    permissions = @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
)
public class CompanionSpeechPlugin extends Plugin {
    private static final String MICROPHONE = "microphone";
    private static final long LISTEN_TIMEOUT_MS = 18_000L;
    private static final long TTS_INIT_TIMEOUT_MS = 8_000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private PluginCall permissionCall;
    private SpeechRecognizer recognizer;
    private Runnable recognitionTimeout;
    private boolean destroyed;

    private TextToSpeech tts;
    private boolean ttsReady;
    private long engineGeneration;
    private Runnable engineTimeout;
    private PluginCall speechWaitingForEngine;
    private String utteranceId;
    private String speechRequestId;
    private long utteranceSequence;

    @PluginMethod
    public void availability(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            boolean onDevice = hasOnDeviceRecognizer();
            JSObject result = new JSObject();
            result.put("available", onDevice || SpeechRecognizer.isRecognitionAvailable(getContext()));
            result.put("onDevice", onDevice);
            call.resolve(result);
        });
    }

    private boolean hasOnDeviceRecognizer() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    @PluginMethod
    public void start(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (destroyed || permissionCall != null || recognizer != null) {
                call.reject("Recognition is busy.", "busy");
                return;
            }
            if (!hasOnDeviceRecognizer() && !SpeechRecognizer.isRecognitionAvailable(getContext())) {
                call.reject("No Android speech recognition service is available.", "service-not-allowed");
                return;
            }
            if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) {
                listen(call);
            } else {
                permissionCall = call;
                requestPermissionForAlias(MICROPHONE, call, "microphonePermission");
            }
        });
    }

    @PermissionCallback
    private void microphonePermission(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (permissionCall != call || destroyed) return;
            permissionCall = null;
            if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) {
                listen(call);
            } else {
                call.reject("Microphone permission was not granted.", "not-allowed");
            }
        });
    }

    private Locale localeFor(PluginCall call) {
        String tag = call.getString("lang", "");
        Locale locale = Locale.forLanguageTag(tag);
        switch (locale.getLanguage()) {
            case "uk": return Locale.forLanguageTag("uk-UA");
            case "pl": return Locale.forLanguageTag("pl-PL");
            case "en": return locale.getCountry().isEmpty() ? Locale.US : locale;
            default: return Locale.US;
        }
    }

    private void listen(PluginCall call) {
        try {
            // Prefer a strictly on-device service. If absent, Android's system service may
            // use the network even with EXTRA_PREFER_OFFLINE; the application sends no audio.
            boolean onDevice = hasOnDeviceRecognizer();
            SpeechRecognizer active = onDevice
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                : SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer = active;
            active.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onEvent(int eventType, Bundle params) {}

                @Override
                public void onError(int error) {
                    if (recognizer == active) endRecognition(false, recognitionError(error));
                }

                @Override
                public void onResults(Bundle results) {
                    if (recognizer != active) return;
                    ArrayList<String> alternatives = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = alternatives == null || alternatives.isEmpty() ? "" : alternatives.get(0);
                    if (text == null || text.trim().isEmpty()) {
                        endRecognition(false, "no-speech");
                        return;
                    }
                    JSObject data = new JSObject();
                    data.put("transcript", text);
                    notifyListeners("result", data);
                    endRecognition(false, null);
                }
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeFor(call).toLanguageTag())
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            active.startListening(intent);
            recognitionTimeout = () -> {
                if (recognizer == active) endRecognition(true, "no-speech");
            };
            main.postDelayed(recognitionTimeout, LISTEN_TIMEOUT_MS);
            call.resolve();
        } catch (RuntimeException error) {
            destroyRecognizer(true);
            call.reject("Android could not start recognition.", error instanceof SecurityException ? "not-allowed" : "service-not-allowed");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (recognizer != null) {
                try { recognizer.stopListening(); }
                catch (RuntimeException e) { endRecognition(true, "audio-capture"); }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            cancelPermission();
            if (recognizer != null) endRecognition(true, null);
            call.resolve();
        });
    }

    private void cancelPermission() {
        if (permissionCall == null) return;
        PluginCall cancelledCall = permissionCall;
        permissionCall = null;
        cancelledCall.reject("Recognition cancelled.", "aborted");
    }

    private void endRecognition(boolean cancel, String error) {
        destroyRecognizer(cancel);
        if (error != null) {
            JSObject data = new JSObject();
            data.put("error", error);
            notifyListeners("error", data);
        }
        notifyListeners("end", new JSObject());
    }

    private void destroyRecognizer(boolean cancel) {
        if (recognitionTimeout != null) main.removeCallbacks(recognitionTimeout);
        recognitionTimeout = null;
        SpeechRecognizer active = recognizer;
        recognizer = null; // Ignore results arriving after cancellation.
        if (active == null) return;
        if (cancel) {
            try { active.cancel(); }
            catch (RuntimeException ignored) {}
        }
        active.destroy();
    }

    private String recognitionError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO: return "audio-capture";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "not-allowed";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: return "language-not-supported";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED: return "network";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "no-speech";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
            case SpeechRecognizer.ERROR_TOO_MANY_REQUESTS: return "busy";
            default: return "service-not-allowed";
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength()) {
            call.reject("Speech text is missing or too long.", "invalid-text");
            return;
        }
        getBridge().executeOnMainThread(() -> {
            if (destroyed) {
                call.reject("Speech stopped.", "aborted");
                return;
            }
            stopSpeech(true);
            if (ttsReady) {
                play(call);
                return;
            }
            speechWaitingForEngine = call;
            if (tts == null) {
                long generation = ++engineGeneration;
                engineTimeout = () -> engineReady(generation, TextToSpeech.ERROR);
                main.postDelayed(engineTimeout, TTS_INIT_TIMEOUT_MS);
                try { tts = new TextToSpeech(getContext(), status -> main.post(() -> engineReady(generation, status))); }
                catch (RuntimeException e) { engineReady(generation, TextToSpeech.ERROR); }
            }
        });
    }

    private void engineReady(long generation, int status) {
        if (destroyed || generation != engineGeneration) return;
        engineGeneration++;
        if (engineTimeout != null) main.removeCallbacks(engineTimeout);
        engineTimeout = null;
        PluginCall pending = speechWaitingForEngine;
        speechWaitingForEngine = null;
        if (status != TextToSpeech.SUCCESS) {
            if (tts != null) tts.shutdown();
            tts = null;
            if (pending != null) pending.reject("No Android speech synthesis engine is available.", "service-not-allowed");
            return;
        }
        ttsReady = true;
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { main.post(() -> speechEvent(id, "speechStart", null)); }
            @Override public void onDone(String id) { main.post(() -> finishSpeech(id, null)); }
            @Override public void onError(String id) { main.post(() -> finishSpeech(id, "synthesis-failed")); }
            @Override public void onStop(String id, boolean interrupted) { main.post(() -> finishSpeech(id, null)); }
        });
        if (pending != null) play(pending);
    }

    private void play(PluginCall call) {
        Locale locale = localeFor(call);
        try {
            if (tts.setLanguage(locale) < TextToSpeech.LANG_AVAILABLE) {
                call.reject("No Android voice for the selected language.", "language-not-supported");
                return;
            }
            Set<Voice> voices = tts.getVoices();
            Voice preferred = null;
            if (voices != null) for (Voice voice : voices) {
                if (!voice.getLocale().getLanguage().equals(locale.getLanguage()) || voice.isNetworkConnectionRequired() ||
                    (voice.getFeatures() != null && voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) continue;
                if (preferred == null || voice.getLocale().equals(locale)) preferred = voice;
                if (voice.getLocale().equals(locale)) break;
            }
            if (preferred != null) tts.setVoice(preferred);
            tts.setSpeechRate(Math.max(0.65F, Math.min(1.5F, call.getFloat("rate", 1.0F))));
            utteranceId = "companion-" + ++utteranceSequence;
            speechRequestId = call.getString("requestId", utteranceId);
            Bundle voiceParams = new Bundle();
            voiceParams.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.max(0F, Math.min(1F, call.getFloat("volume", 1.0F))));
            int queued = tts.speak(call.getString("text"), TextToSpeech.QUEUE_FLUSH, voiceParams, utteranceId);
            if (queued != TextToSpeech.SUCCESS) throw new IllegalStateException("TTS queue unavailable");
            call.resolve();
        } catch (RuntimeException e) {
            stopSpeech(false);
            call.reject("Android could not start speech output.", "synthesis-failed");
        }
    }

    private void speechEvent(String id, String event, String error) {
        if (!id.equals(utteranceId)) return;
        JSObject data = new JSObject();
        data.put("requestId", speechRequestId);
        if (error != null) data.put("error", error);
        notifyListeners(event, data);
    }

    private void finishSpeech(String id, String error) {
        if (!id.equals(utteranceId)) return;
        speechEvent(id, error == null ? "speechEnd" : "speechError", error);
        utteranceId = null;
        speechRequestId = null;
    }

    private void stopSpeech(boolean sendEnd) {
        if (speechWaitingForEngine != null) {
            speechWaitingForEngine.reject("Speech cancelled.", "aborted");
            speechWaitingForEngine = null;
        }
        if (utteranceId != null) {
            if (sendEnd) finishSpeech(utteranceId, null);
            else { utteranceId = null; speechRequestId = null; }
            if (tts != null) tts.stop();
        }
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            stopSpeech(true);
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        if (recognizer != null) endRecognition(true, null);
        stopSpeech(true);
    }

    @Override
    protected void handleOnStop() {
        cancelPermission();
        super.handleOnStop();
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        if (engineTimeout != null) main.removeCallbacks(engineTimeout);
        engineTimeout = null;
        cancelPermission();
        destroyRecognizer(true);
        stopSpeech(false);
        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
        super.handleOnDestroy();
    }
}
