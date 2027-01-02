package xyz.exe.evaboard.kiosk;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Eva wallboard kiosk — a single full-screen WebView pinned to the board URL.
 *
 * Why this exists: Silk (and WallPanel delegating to Silk) keeps freezing or
 * dropping back to the Amazon home screen. This app owns crash recovery instead:
 * it reloads on network/render errors and rebuilds the WebView when its renderer
 * is killed, so the board comes back on its own. See wallboard/ECHO-SHOW-15.md.
 *
 * The board is served at BOARD_URL (strings.xml) and enrolled once by loading
 * ENROLL_URL (the ?key=<BOARD_TOKEN> URL), which sets a 10-year cookie and
 * redirects to /. After first enrollment, set START_URL back to BOARD_URL.
 */
public class MainActivity extends Activity {

    private FrameLayout root;
    private WebView web;
    private final Handler handler = new Handler(Looper.getMainLooper());

    // Backoff for reload-on-error, so a persistent outage doesn't hot-loop.
    private long reloadDelayMs = 3_000L;
    private static final long RELOAD_DELAY_MAX_MS = 60_000L;
    private Runnable pendingReload;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        root = new FrameLayout(this);
        setContentView(root);

        web = newWebView();
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        web.loadUrl(getString(R.string.start_url));
    }

    private WebView newWebView() {
        WebView wv = new WebView(this);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // The board plays alarm/chime audio on a timer, not on a tap.
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setBuiltInZoomControls(false);
        s.setSupportZoom(false);

        // Persist the enrollment cookie across restarts.
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(wv, true);

        wv.setWebViewClient(new WebViewClient() {
            // Keep every navigation inside this WebView — never hand off to a browser.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                // A good load resets the backoff.
                reloadDelayMs = 3_000L;
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Only react to main-frame failures, not a single missing asset.
                if (request != null && request.isForMainFrame()) {
                    scheduleReload();
                }
            }

            // When the renderer dies (the "freeze" case), the old WebView is dead.
            // Returning true keeps the app alive; we swap in a fresh WebView.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view == web) {
                    rebuildWebView();
                }
                return true;
            }
        });

        return wv;
    }

    private void scheduleReload() {
        if (pendingReload != null) handler.removeCallbacks(pendingReload);
        pendingReload = () -> {
            if (web != null) web.loadUrl(getString(R.string.start_url));
        };
        handler.postDelayed(pendingReload, reloadDelayMs);
        reloadDelayMs = Math.min(reloadDelayMs * 2, RELOAD_DELAY_MAX_MS);
    }

    private void rebuildWebView() {
        if (pendingReload != null) handler.removeCallbacks(pendingReload);
        WebView dead = web;
        if (dead != null) {
            root.removeView(dead);
            dead.destroy();
        }
        web = newWebView();
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        web.loadUrl(getString(R.string.start_url));
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersive();
    }

    private void enterImmersive() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (pendingReload != null) handler.removeCallbacks(pendingReload);
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
