package app.dayleaf.todo;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.net.Uri;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.TextView;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class PlatformTest {
    private static final String HOME = "https://appassets.androidplatform.net/index.html";
    private final Context context = RuntimeEnvironment.getApplication();
    private final Store store = new Store(context);

    private WebResourceRequest request(String uri, boolean main) {
        return new WebResourceRequest() {
            public Uri getUrl() { return Uri.parse(uri); }
            public boolean isForMainFrame() { return main; }
            public boolean isRedirect() { return false; }
            public boolean hasGesture() { return false; }
            public String getMethod() { return "GET"; }
            public Map<String, String> getRequestHeaders() { return Collections.emptyMap(); }
        };
    }

    @Test public void startupRestrictsWebViewToBundledAssets() throws Exception {
        try (var activity = Robolectric.buildActivity(MainActivity.class).setup()) {
            ViewGroup content = activity.get().findViewById(android.R.id.content);
            WebView web = (WebView) content.getChildAt(0);
            assertEquals(HOME, shadowOf(web).getLastLoadedUrl());
            assertFalse(web.getSettings().getAllowFileAccess());
            assertFalse(web.getSettings().getAllowContentAccess());
            var client = web.getWebViewClient();
            var page = client.shouldInterceptRequest(web, request(HOME, true));
            assertEquals(200, page.getStatusCode());
            assertEquals("text/html", page.getMimeType());
            assertTrue(page.getResponseHeaders().get("Content-Security-Policy").contains("frame-src 'none'"));
            assertTrue(new String(page.getData().readAllBytes(), StandardCharsets.UTF_8).contains("Dayleaf"));
            var remote = request("https://example.invalid/a.png", false);
            var local = request("file:///data/dayleaf.json", true);
            assertEquals(403, client.shouldInterceptRequest(web, remote).getStatusCode());
            assertEquals(403, client.shouldInterceptRequest(web, local).getStatusCode());
            assertTrue(client.shouldOverrideUrlLoading(web, request("https://example.invalid", true)));
        }
    }

    @Test public void bridgeReturnsEscapedDataAndNullSettings() throws Exception {
        try (var activity = Robolectric.buildActivity(MainActivity.class).setup()) {
            ViewGroup content = activity.get().findViewById(android.R.id.content);
            WebView web = (WebView) content.getChildAt(0);
            Bridge bridge = (Bridge) shadowOf(web).getJavascriptInterface("DayleafAndroid");
            String data = new JSONObject().put("title", "待办\"\u2028\n)").toString();
            store.save(data, "{}");
            bridge.postMessage("{\"id\":\"abc\",\"method\":\"read\",\"params\":{}}");
            String prefix = "window.dayleafReply(...";
            String script = null;
            for (int i = 0; i < 200; i++) {
                shadowOf(Looper.getMainLooper()).idle();
                script = shadowOf(web).getLastEvaluatedJavascript();
                if (script != null && script.startsWith(prefix)) break;
                Thread.sleep(10);
            }
            assertNotNull(script);
            JSONArray args = new JSONArray(script.substring(prefix.length(), script.length() - 1));
            assertEquals("abc", args.getString(0));
            assertEquals(data, args.getJSONObject(1).getString("data"));
            assertTrue(args.getJSONObject(1).isNull("settings"));
            assertTrue(args.isNull(2));
        }
    }

    @Test public void imageRoundtrip() throws Exception {
        assertTrue(store.load().isNull("data"));
        String image = "图片/07149a3b-115e-44cb-bbc3-c6f06dc30448.png";
        assertNull(store.loadImage(image));
        store.saveImage(image, "YWJj");
        assertEquals("YWJj", store.loadImage(image));
        store.saveImage(image, "Y2Jh");
        assertEquals("Y2Jh", store.loadImage(image));
        assertThrows(IOException.class, () -> store.saveImage(image, "a".repeat(8388609)));
    }

    @Test public void widgetClearsOldRowsWhenTasksAreCompleted() throws Exception {
        var manager = shadowOf(AppWidgetManager.getInstance(context));
        int id = manager.createWidget(TaskWidget.class, R.layout.widget);
        store.save("{}", """
                {"total":2,"tasks":[{"title":"整理笔记","starred":true},{"title":"浇水","due":"2000-01-02"}]}
                """);
        TaskWidget.refresh(context);
        View widget = manager.getViewFor(id);
        assertEquals("剩余 2 项", ((TextView) widget.findViewById(R.id.count)).getText());
        assertEquals("★  整理笔记", ((TextView) widget.findViewById(R.id.row1)).getText());
        assertEquals("○  逾期 1/2  浇水", ((TextView) widget.findViewById(R.id.row2)).getText());
        store.save("{}", "{\"total\":0,\"tasks\":[]}");
        TaskWidget.refresh(context);
        widget = manager.getViewFor(id);
        assertEquals(View.GONE, widget.findViewById(R.id.row2).getVisibility());
        assertEquals("暂无待办，轻点添加", ((TextView) widget.findViewById(R.id.row1)).getText());
    }
}
