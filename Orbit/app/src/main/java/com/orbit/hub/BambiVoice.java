package com.orbit.hub;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Bambi's voice and ears inside Park Universe: the same "BambiNative" bridge the Bambi app has (Android's own text-to-speech
 * and speech recognition; a WebView has neither). It works only while Bambi's page is on the screen, and leaving the page,
 * or the app, turns the microphone off. appVersion is left out on purpose: Bambi's own "update me" check must not run here.
 */
class BambiVoice {
    static final int REQ_MIC = 59;
    private static final String PAGE = "https://" + MainActivity.HOST + MainActivity.PREFIX + "apps/mine.html?a=bambi";
    private static final int[] BEEPS = {AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_SYSTEM, AudioManager.STREAM_MUSIC};

    private final Activity act;
    private final WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private boolean ttsReady;
    private boolean ttsFailed;
    private final ArrayList<Runnable> waiting = new ArrayList<>();   // said before the voice was ready
    private int pending;
    private int seq;
    private SpeechRecognizer rec;
    private boolean recBusy;
    private boolean muted;
    private boolean awake;
    private int gen;
    private long lastRms;
    private String askedLang = "en-US";

    BambiVoice(Activity a, WebView w) { act = a; web = w; }

    boolean onPage() { String u = web.getUrl(); return u != null && u.startsWith(PAGE); }

    private void emit(String type, String data) {
        final String js = "window.__bambiNative&&window.__bambiNative(" + JSONObject.quote(type) + "," + JSONObject.quote(data) + ")";
        ui.post(() -> { if (onPage()) web.evaluateJavascript(js, null); });
    }

    /** Runs on the screen's thread, and only while Bambi's page is showing. */
    private void run(Runnable r) { ui.post(() -> { if (onPage()) r.run(); }); }

    // ---- speaking ----
    private void startTts() {
        if (tts != null) return;
        ttsFailed = false;
        tts = new TextToSpeech(act.getApplicationContext(), status -> ui.post(() -> {
            if (tts == null) return;
            ttsReady = status == TextToSpeech.SUCCESS;
            ttsFailed = !ttsReady;
            if (ttsReady) tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { emit("speak-start", ""); }
                @Override public void onDone(String id) { finished(); }
                @Override public void onError(String id) { finished(); }
            });
            ArrayList<Runnable> q = new ArrayList<>(waiting);
            waiting.clear();
            for (Runnable r : q) r.run();
        }));
    }

    private void finished() { ui.post(() -> { if (pending > 0 && --pending == 0) emit("speak-end", ""); }); }

    private void say(String text, String lang, int mode) {
        startTts();
        if (!ttsReady && !ttsFailed) { waiting.add(() -> say(text, lang, mode)); return; }
        recBusy = false;
        unmute();
        if (!ttsReady) { emit("speak-end", ""); return; }
        tts.setLanguage(Locale.forLanguageTag(lang));
        tts.setSpeechRate(1.08f);
        if (mode == TextToSpeech.QUEUE_FLUSH) pending = 0;
        pending++;
        if (tts.speak(text, mode, null, "bambi-" + (++seq)) != TextToSpeech.SUCCESS) finished();
    }

    // ---- listening ----
    private void listenNow(String lang) {
        if (!SpeechRecognizer.isRecognitionAvailable(act)) { unmute(); emit("error", "no-recognizer"); return; }
        if (rec == null) rec = SpeechRecognizer.createSpeechRecognizer(act);
        rec.cancel();
        rec.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle b) { recBusy = true; emit("ready", ""); }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float db) {
                long now = System.currentTimeMillis();
                if (now - lastRms > 70) { lastRms = now; emit("rms", String.valueOf(db)); }
            }
            @Override public void onBufferReceived(byte[] b) { }
            @Override public void onEndOfSpeech() { emit("end", ""); }
            @Override public void onError(int e) {
                recBusy = false;
                unmuteSoon();
                if (e == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || e == SpeechRecognizer.ERROR_CLIENT || e == SpeechRecognizer.ERROR_SERVER) dropRec();
                emit("error", e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "no-speech" : "code-" + e);
            }
            @Override public void onResults(Bundle b) { recBusy = false; unmuteSoon(); emit("result", first(b)); }
            @Override public void onPartialResults(Bundle b) { emit("partial", first(b)); }
            @Override public void onEvent(int t, Bundle b) { }
        });
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        // answer about 0.7 s after you stop talking instead of the usual 1.5 to 2 s
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 700L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 600L);
        try { rec.startListening(i); } catch (Exception e) { dropRec(); unmute(); emit("error", "no-recognizer"); }
    }

    private static String first(Bundle b) {
        ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0);
    }

    private void dropRec() { if (rec != null) { try { rec.destroy(); } catch (Exception ignored) { } rec = null; } }

    private boolean micOk() { return act.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED; }

    private void listenOrAsk(String lang) {
        askedLang = lang;
        if (tts != null) tts.stop();
        if (micOk()) { gen++; mute(); listenNow(lang); }
        else act.requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_MIC);
    }

    /** The answer to Android's "allow the microphone?" question. */
    void micAnswer() {
        if (!onPage()) return;
        if (micOk()) { gen++; mute(); listenNow(askedLang); } else emit("error", "mic-denied");
    }

    // The recognizer's start and stop beeps are silenced only while the mic listens
    private void mute() { if (!muted) { beeps(AudioManager.ADJUST_MUTE); muted = true; } }
    private void unmute() { if (muted) { beeps(AudioManager.ADJUST_UNMUTE); muted = false; } }
    private void beeps(int how) {
        AudioManager am = (AudioManager) act.getSystemService(Activity.AUDIO_SERVICE);
        if (am == null) return;
        for (int s : BEEPS) try { am.adjustStreamVolume(s, how, 0); } catch (Exception ignored) { }
    }
    private void unmuteSoon() { final int g = gen; ui.postDelayed(() -> { if (g == gen && !recBusy) unmute(); }, 450); }

    // ---- page and app life ----
    /** Another page is opening, or the app went to the background: mic off, voice off, beeps back, screen may sleep. */
    void quiet() {
        gen++;
        waiting.clear();
        pending = 0;
        if (tts != null) tts.stop();
        if (rec != null) try { rec.cancel(); } catch (Exception ignored) { }
        recBusy = false;
        unmute();
    }
    void left() { quiet(); dropRec(); awake(false); }
    void resumed() { if (onPage()) emit("resume", ""); }
    void destroy() { left(); if (tts != null) { tts.shutdown(); tts = null; ttsReady = false; } }

    private void awake(boolean on) {
        if (on == awake) return;
        awake = on;
        if (on) act.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** What Bambi's page calls (window.BambiNative). */
    class Bridge {
        @JavascriptInterface public boolean ready() { return true; }
        @JavascriptInterface public void speak(String text, String lang) { run(() -> say(text, lang, TextToSpeech.QUEUE_FLUSH)); }
        @JavascriptInterface public void speakAdd(String text, String lang) { run(() -> say(text, lang, TextToSpeech.QUEUE_ADD)); }
        @JavascriptInterface public void stop() { run(() -> { waiting.clear(); pending = 0; if (tts != null) tts.stop(); emit("speak-end", ""); }); }
        @JavascriptInterface public void listen(String lang) { run(() -> listenOrAsk(lang)); }
        @JavascriptInterface public void listenQuiet(String lang) { run(() -> listenOrAsk(lang)); }
        @JavascriptInterface public void stopListening() { run(() -> { if (rec != null) rec.cancel(); recBusy = false; unmuteSoon(); }); }
        @JavascriptInterface public void keepAwake(boolean on) { run(() -> awake(on)); }
    }
}
