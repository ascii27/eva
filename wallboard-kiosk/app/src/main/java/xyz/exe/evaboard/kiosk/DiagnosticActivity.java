package xyz.exe.evaboard.kiosk;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Date;
import java.util.Locale;

/**
 * First LAT build: does a LAT app on the 1st-gen Echo Show 15 get touch at all?
 *
 * Developers report that it gets none, and shows an on-screen remote instead. So
 * this screen counts taps in a native button and in a WebView, logs every input
 * event as it arrives, and counts how often the Echo takes the screen away. It
 * loads nothing from the network.
 *
 * Events are read in the dispatch* methods, before any view can consume them.
 */
public class DiagnosticActivity extends Activity {

    private static final String TAG = "EvaDiag";
    private static final int LOG_LINES = 60;
    private static final long MOVE_LOG_EVERY_MS = 250L;

    // Static, so they survive the activity being destroyed while the process lives.
    private static long launchedAt;
    private static int pauses, resumes, creates;
    private static int downs, moves, ups, cancels, generics, keyDowns;
    private static int touchTaps, pointerTaps, remoteClicks;
    private static final ArrayDeque<String> LINES = new ArrayDeque<>();

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final SimpleDateFormat clock = new SimpleDateFormat("HH:mm:ss.SSS", Locale.US);

    private SharedPreferences prefs;
    private TextView info, totals, log;
    private Button tap;
    private WebView web;
    private String deviceFacts;
    private int lastSource;
    private boolean lastWasKey;
    private long lastMoveLog;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            drawInfo();
            handler.postDelayed(this, 1_000L);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.diagnostic);
        info = findViewById(R.id.info);
        totals = findViewById(R.id.totals);
        log = findViewById(R.id.log);
        tap = findViewById(R.id.tap);

        // Kept on disk too: if the Echo kills the process, the next launch says so.
        prefs = getSharedPreferences("diagnostic", MODE_PRIVATE);
        if (launchedAt == 0) {
            launchedAt = SystemClock.elapsedRealtime();
            bump("launches");
        }
        creates++;

        tap.setOnClickListener(v -> {
            if (lastWasKey) remoteClicks++;
            else if (isTouch(lastSource)) touchTaps++;
            else pointerTaps++;
            drawCounts();
        });

        addWebView();
        deviceFacts = deviceFacts();
        line("onCreate #" + creates);
        drawInfo();
        drawCounts();
        tap.requestFocus();
    }

    // --- input -------------------------------------------------------------

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        lastSource = e.getSource();
        lastWasKey = false;
        int action = e.getActionMasked();
        boolean show = true;
        switch (action) {
            case MotionEvent.ACTION_DOWN:
            case MotionEvent.ACTION_POINTER_DOWN:
                downs++;
                break;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_POINTER_UP:
                ups++;
                break;
            case MotionEvent.ACTION_CANCEL:
                cancels++;
                break;
            case MotionEvent.ACTION_MOVE:
                moves++;
                show = moveDue();
                break;
        }
        if (show) line("TOUCH " + describe(e));
        drawCounts();
        return super.dispatchTouchEvent(e);
    }

    /** Hover, mouse and joystick: how an on-screen remote might drive a pointer. */
    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        generics++;
        if (e.getActionMasked() != MotionEvent.ACTION_HOVER_MOVE || moveDue()) {
            line("MOTION " + describe(e));
        }
        drawCounts();
        return super.dispatchGenericMotionEvent(e);
    }

    @Override
    public boolean dispatchTrackballEvent(MotionEvent e) {
        generics++;
        line("TRACKBALL " + describe(e));
        drawCounts();
        return super.dispatchTrackballEvent(e);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        lastSource = e.getSource();
        lastWasKey = true;
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
        if (down) keyDowns++;
        line("KEY " + (down ? "DOWN " : "UP ") + KeyEvent.keyCodeToString(e.getKeyCode())
                + (e.getRepeatCount() > 0 ? " x" + e.getRepeatCount() : "")
                + " scan=" + e.getScanCode() + from(e.getSource(), e.getDevice()));
        drawCounts();
        // Back is logged, not obeyed: leaving would hide the log it just wrote.
        if (e.getKeyCode() == KeyEvent.KEYCODE_BACK) return true;
        return super.dispatchKeyEvent(e);
    }

    private boolean moveDue() {
        long now = SystemClock.uptimeMillis();
        if (now - lastMoveLog < MOVE_LOG_EVERY_MS) return false;
        lastMoveLog = now;
        return true;
    }

    private static boolean isTouch(int source) {
        return (source & InputDevice.SOURCE_TOUCHSCREEN) == InputDevice.SOURCE_TOUCHSCREEN;
    }

    private static String describe(MotionEvent e) {
        return MotionEvent.actionToString(e.getAction()).replace("ACTION_", "")
                + " " + Math.round(e.getX()) + "," + Math.round(e.getY())
                + " fingers=" + e.getPointerCount() + from(e.getSource(), e.getDevice());
    }

    private static String from(int source, InputDevice device) {
        String kind;
        if (isTouch(source)) kind = "touchscreen";
        else if ((source & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE) kind = "mouse";
        else if ((source & InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD) kind = "dpad";
        else if ((source & InputDevice.SOURCE_KEYBOARD) == InputDevice.SOURCE_KEYBOARD) kind = "keyboard";
        else kind = "0x" + Integer.toHexString(source);
        return " [" + kind + ", " + (device == null ? "no device" : device.getName()) + "]";
    }

    // --- lifecycle ---------------------------------------------------------

    @Override
    protected void onResume() {
        super.onResume();
        resumes++;
        bump("resumes");
        line("onResume #" + resumes);
        if (web != null) web.onResume();
        handler.removeCallbacks(tick);
        handler.post(tick);
    }

    @Override
    protected void onPause() {
        super.onPause();
        pauses++;
        bump("pauses");
        line("onPause #" + pauses);
        prefs.edit().putLong("lastPause", System.currentTimeMillis()).apply();
        if (web != null) web.onPause();
        handler.removeCallbacks(tick);
    }

    /** Another screen opened over this one. Home does it, but so does the Echo by itself. */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        line("onUserLeaveHint (another screen opened)");
    }

    @Override
    protected void onStop() {
        super.onStop();
        line("onStop (no longer visible)");
    }

    @Override
    protected void onDestroy() {
        line("onDestroy");
        handler.removeCallbacks(tick);
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        line("window focus " + (hasFocus ? "gained" : "lost"));
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    // --- WebView -----------------------------------------------------------

    private void addWebView() {
        FrameLayout slot = findViewById(R.id.web_slot);
        slot.removeAllViews();
        try {
            web = new WebView(this);
        } catch (RuntimeException e) {
            // No usable WebView on the device. The rest of the screen still answers.
            web = null;
            line("WebView failed to start: " + e);
            return;
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                line("WebView renderer gone, crashed=" + detail.didCrash());
                slot.removeView(view);
                view.destroy();
                addWebView();
                return true;
            }
        });
        slot.addView(web);
        web.loadUrl("file:///android_asset/diagnostic.html");
    }

    // --- drawing -----------------------------------------------------------

    private String deviceFacts() {
        PackageManager pm = getPackageManager();
        String app;
        try {
            PackageInfo p = pm.getPackageInfo(getPackageName(), 0);
            app = p.versionName + " (" + p.getLongVersionCode() + ")";
        } catch (PackageManager.NameNotFoundException e) {
            app = "unknown";
        }
        PackageInfo wv = WebView.getCurrentWebViewPackage();
        StringBuilder inputs = new StringBuilder();
        for (int id : InputDevice.getDeviceIds()) {
            InputDevice d = InputDevice.getDevice(id);
            if (d == null) continue;
            if (inputs.length() > 0) inputs.append(", ");
            inputs.append(d.getName());
            if (isTouch(d.getSources())) inputs.append(" (TOUCH)");
        }
        return "App       " + app
                + "\nBuild     " + Build.FINGERPRINT + "  API " + Build.VERSION.SDK_INT
                + "\nWebView   " + (wv == null ? "none" : wv.packageName + " " + wv.versionName)
                + "\nFeatures  touchscreen=" + pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)
                + " leanback=" + pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
                + "\nInputs    " + inputs;
    }

    private void drawInfo() {
        long s = (SystemClock.elapsedRealtime() - launchedAt) / 1_000L;
        long last = prefs.getLong("lastPause", 0);
        info.setText(deviceFacts
                + String.format(Locale.US, "\n\nRunning   %d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
                + "\nPaused    " + pauses + "   Resumed " + resumes + "   Created " + creates
                + "\nAll time  " + prefs.getInt("launches", 0) + " launches, "
                + prefs.getInt("pauses", 0) + " pauses, " + prefs.getInt("resumes", 0) + " resumes"
                + "\nLast left " + (last == 0 ? "never" : new SimpleDateFormat("MMM d HH:mm:ss", Locale.US).format(new Date(last))));
    }

    private void drawCounts() {
        tap.setText("NATIVE button: " + touchTaps + " taps\n"
                + remoteClicks + " remote clicks · " + pointerTaps + " pointer");
        totals.setText("TOUCH down " + downs + "  move " + moves + "  up " + ups + "  cancel " + cancels
                + "\nKEYS " + keyDowns + "   OTHER MOTION " + generics);
    }

    private void line(String text) {
        Log.i(TAG, text);
        LINES.addFirst(clock.format(new Date()) + "  " + text);
        while (LINES.size() > LOG_LINES) LINES.removeLast();
        StringBuilder all = new StringBuilder();
        for (String l : LINES) all.append(l).append('\n');
        log.setText(all);
    }

    private void bump(String key) {
        prefs.edit().putInt(key, prefs.getInt(key, 0) + 1).apply();
    }
}
