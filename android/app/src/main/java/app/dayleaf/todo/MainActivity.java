package app.dayleaf.todo;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.io.IOException;
import java.util.HashMap;

public final class MainActivity extends Activity {
    private static final int PICK_IMAGE = 11;
    private static final String HOME = "https://appassets.androidplatform.net/index.html";
    private WebView web;
    private Bridge bridge;
    private ValueCallback<Uri[]> pendingImage;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.paper));
        setContentView(web);
        fitWindow();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new LocalContent());
        web.setWebChromeClient(new ImagePicker());
        bridge = new Bridge(web);
        web.addJavascriptInterface(bridge, "DayleafAndroid");
        web.loadUrl(HOME);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        back();
    }

    private void back() {
        web.evaluateJavascript("""
                (() => {
                  const dialog = [...document.querySelectorAll('dialog[open]')].pop();
                  if (dialog) {
                    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
                    return true;
                  }
                  return !window.dispatchEvent(new Event('dayleaf-back', { cancelable: true }));
                })()
                """, handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    private void fitWindow() {
        if (Build.VERSION.SDK_INT < 30) return;
        getWindow().setDecorFitsSystemWindows(false);
        getWindow().getDecorView().setOnApplyWindowInsetsListener((view, insets) -> {
            Insets safe = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    // Only immutable files from the APK may use the bridge. The web UI cannot
    // request the network directly, load an iframe, or navigate to other pages.
    private final class LocalContent extends WebViewClient {
        private String mimeType(String extension) {
            return switch (extension) {
                case "html" -> "text/html";
                case "js" -> "text/javascript";
                case "css" -> "text/css";
                case "woff", "woff2", "ttf" -> "font/" + extension;
                case "svg" -> "image/svg+xml";
                case "png", "webp" -> "image/" + extension;
                case "jpg" -> "image/jpeg";
                case "json" -> "application/json";
                case "ico" -> "image/x-icon";
                default -> null;
            };
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.isForMainFrame() || !HOME.equals(request.getUrl().toString());
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            view.evaluateJavascript("!!(window.structuredClone && crypto.randomUUID)", supported -> {
                if ("false".equals(supported) && !isFinishing() && !isDestroyed()) {
                    new AlertDialog.Builder(MainActivity.this)
                            .setMessage(R.string.outdated_webview)
                            .setPositiveButton(android.R.string.ok, (dialog, which) -> finish())
                            .setCancelable(false)
                            .show();
                }
            });
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if ("https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getAuthority())
                    && "GET".equals(request.getMethod()) && path != null && path.startsWith("/")
                    && !path.contains("..") && !path.contains("\\")
                    && (!request.isForMainFrame() || path.equals("/index.html"))) {
                String type = mimeType(path.substring(path.lastIndexOf('.') + 1));
                if (type != null) {
                    try {
                        String policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                                + "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; "
                                + "frame-src 'none'; form-action 'none'; base-uri 'none'";
                        HashMap<String, String> headers = new HashMap<>();
                        headers.put("Content-Security-Policy", policy);
                        headers.put("Cache-Control", "no-store");
                        return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                                200, "OK", headers,
                                getAssets().open(path.substring(1)));
                    } catch (IOException ignored) { }
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
        }
    }

    private final class ImagePicker extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            finishPicker(null);
            pendingImage = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*");
            try {
                startActivityForResult(intent, PICK_IMAGE);
            } catch (ActivityNotFoundException e) {
                finishPicker(null);
                Toast.makeText(MainActivity.this, R.string.picker_failed, Toast.LENGTH_SHORT).show();
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request != PICK_IMAGE) return;
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        finishPicker(uri != null && "content".equals(uri.getScheme()) ? new Uri[] { uri } : null);
    }

    private void finishPicker(Uri[] uris) {
        if (pendingImage != null) pendingImage.onReceiveValue(uris);
        pendingImage = null;
    }

    @Override
    protected void onDestroy() {
        finishPicker(null);
        bridge.close();
        web.removeJavascriptInterface("DayleafAndroid");
        web.destroy();
        super.onDestroy();
    }
}
