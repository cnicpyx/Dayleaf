package app.dayleaf.todo;

import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import static org.junit.Assert.*;

public class NativeIoTest {
    @Rule public TemporaryFolder directory = new TemporaryFolder();
    private final Dav dav = new Dav();
    private final MockWebServer server = new MockWebServer();
    private String url;

    @Before public void start() throws IOException {
        server.start();
        url = server.url("/").toString();
    }

    @After public void stop() throws IOException {
        server.close();
        dav.cancel();
    }

    @Test public void imagePaths() throws Exception {
        File root = directory.getRoot();
        String file = "07149a3b-115e-44cb-bbc3-c6f06dc30448.png";
        String path = "图片 2026/笔记/" + file;
        assertEquals(new File(root, path), Store.imageFile(root, path));
        for (String invalid : new String[] {
                file, "/" + file, "../" + file, "assets/../" + file,
                "assets//" + file, "assets/" + file + ".json", "assets\\/" + file, "data.json"
        }) {
            assertThrows(invalid, IOException.class, () -> Store.imageFile(root, invalid));
        }
    }

    @Test public void davWritesUtf8WithCredentialsAndCondition() throws Exception {
        String expected = "Basic " + Base64.getEncoder().encodeToString("用户:密码".getBytes(StandardCharsets.UTF_8));
        String data = "{\"name\":\"写一页笔记\"}";
        server.enqueue(new MockResponse().setResponseCode(201).setHeader("ETag", "\"v2\"").setBody(data));
        JSONObject request = new JSONObject()
                .put("url", url + "todos").put("method", "PUT")
                .put("username", "用户").put("password", "密码").put("body", data)
                .put("headers", new JSONObject().put("If-Match", "\"v1\"")
                        .put("Content-Type", "application/json; charset=utf-8"));
        JSONObject result = dav.perform(request);
        RecordedRequest recorded = server.takeRequest();
        assertEquals("PUT", recorded.getMethod());
        assertEquals(expected, recorded.getHeader("Authorization"));
        assertEquals("\"v1\"", recorded.getHeader("If-Match"));
        assertEquals("application/json; charset=utf-8", recorded.getHeader("Content-Type"));
        assertEquals(data, recorded.getBody().readUtf8());
        assertEquals(201, result.getInt("status"));
        assertEquals("\"v2\"", result.getString("etag"));
        assertEquals(data, result.getString("body"));
    }

    @Test public void davStopsAtRedirect() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", "/login"));
        server.enqueue(new MockResponse().setResponseCode(200));
        JSONObject result = dav.perform(new JSONObject().put("url", url + "login").put("method", "GET"));
        assertEquals(302, result.getInt("status"));
        assertEquals(1, server.getRequestCount());
        assertTrue(result.isNull("etag"));
    }

    @Test public void davRejectsInvalidRequests() {
        assertThrows(IOException.class, () -> dav.perform(new JSONObject().put("url", url).put("method", "DELETE")));
        assertThrows(IOException.class, () -> dav.perform(new JSONObject().put("url", "file:///data.json").put("method", "GET")));
    }

    @Test public void davRejectsOversizedResponse() {
        server.enqueue(new MockResponse().setHeader("Content-Length", 16 * 1024 * 1024 + 1));
        IOException error = assertThrows(IOException.class,
                () -> dav.perform(new JSONObject().put("url", url + "huge").put("method", "GET")));
        assertTrue(error.getMessage().contains("16 MiB"));
    }
}
