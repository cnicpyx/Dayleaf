package app.dayleaf.todo;

import android.content.Context;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class Bridge {
    // Queue writes across Activity recreation. A network timeout must never block
    // a local edit or an immediate read of a just-written image.
    private static final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newFixedThreadPool(2);
    private final Dav dav = new Dav();
    private final Store store;
    private final Context context;
    private final WebView web;
    private volatile boolean closed;

    Bridge(WebView view) {
        context = view.getContext().getApplicationContext();
        web = view;
        store = new Store(context);
    }

    @JavascriptInterface
    public void postMessage(String message) {
        if (closed) return;
        try {
            JSONObject request = new JSONObject(message);
            String id = request.getString("id");
            String method = request.getString("method");
            JSONObject params = request.getJSONObject("params");
            ExecutorService worker = "dav".equals(method) ? network : disk;
            worker.execute(() -> {
                try {
                    reply(id, invoke(method, params), null);
                } catch (Exception e) {
                    reply(id, null, e.getMessage() == null ? "无法完成操作" : e.getMessage());
                }
            });
        } catch (JSONException | java.util.concurrent.RejectedExecutionException ignored) {
            // An invalid envelope or a request from a destroyed Activity has no recipient.
        }
    }

    private Object invoke(String method, JSONObject params) throws Exception {
        switch (method) {
            case "read": return store.load();
            case "save":
                store.save(params.getString("data"), params.getString("widget"));
                TaskWidget.refresh(context);
                break;
            case "settings": store.saveSettings(params.getString("settings")); break;
            case "assetRead": return store.loadImage(params.getString("path"));
            case "assetWrite": store.saveImage(params.getString("path"), params.getString("base64")); break;
            case "dav": return dav.perform(params);
            default: throw new IllegalArgumentException("未知操作");
        }
        return true;
    }

    private void reply(String id, Object result, String error) {
        if (closed) return;
        String args = new JSONArray().put(id).put(result).put(error).toString()
                .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        web.post(() -> {
            if (!closed) web.evaluateJavascript("window.dayleafReply(..." + args + ")", null);
        });
    }

    void close() {
        closed = true;
        network.shutdownNow();
        dav.cancel();
    }
}
