import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;

public class LibraryServer {
    private static final String DB_URL = required("DB_URL");
    private static final String DB_USER = required("DB_USER");
    private static final String DB_PASSWORD = required("DB_PASSWORD");
    private static final int PORT = Integer.parseInt(System.getenv().getOrDefault("PORT", "8080"));
    private static final Map<String, String> FILES = Map.of(
        "/", "index.html", "/index.html", "index.html", "/styles.css", "styles.css", "/app.js", "app.js");

    public static void main(String[] args) throws IOException {
        DriverManager.setLoginTimeout(5);
        HttpServer server = HttpServer.create(new InetSocketAddress(PORT), 0);
        server.createContext("/", LibraryServer::handle);
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.start();
        System.out.println("Campus library listening on " + PORT);
    }

    private static void handle(HttpExchange request) throws IOException {
        try (request) {
            try {
                String route = request.getRequestURI().getPath();
                String method = request.getRequestMethod();
                if (method.equals("GET") && FILES.containsKey(route)) {
                    String file = FILES.get(route);
                    String type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html";
                    send(request, 200, type, Files.readString(Path.of("public", file)));
                } else if (method.equals("GET") && route.equals("/api/state")) {
                    send(request, 200, "application/json", state());
                } else if (method.equals("GET") && route.equals("/api/health")) {
                    try (Connection db = connect(); PreparedStatement query = db.prepareStatement("SELECT count(*) FROM library.copy");
                         ResultSet rows = query.executeQuery()) {
                        rows.next();
                        send(request, 200, "application/json", "{\"database\":\"openGauss\",\"copies\":" + rows.getInt(1) + "}");
                    }
                } else if (method.equals("POST") && (route.equals("/api/borrow") || route.equals("/api/return"))) {
                    Map<String, String> form = form(request);
                    boolean borrow = route.endsWith("borrow");
                    if (borrow) borrow(id(form, "copyId"), id(form, "readerId"));
                    else returnCopy(id(form, "loanId"));
                    message(request, 200, "message", borrow ? "借阅登记成功" : "归还成功");
                } else {
                    message(request, 404, "error", "页面或接口不存在");
                }
            } catch (RequestException e) {
                message(request, e.status, "error", e.getMessage());
            } catch (SQLException e) {
                String sqlState = e.getSQLState();
                if ("23505".equals(sqlState)) message(request, 409, "error", "该副本已借出，请刷新馆藏后重试");
                else if ("23503".equals(sqlState)) message(request, 400, "error", "副本或读者不存在");
                else {
                    System.err.println("Database operation failed. SQLSTATE=" + sqlState);
                    message(request, 503, "error", "数据库暂不可用，请稍后重试");
                }
            } catch (IllegalArgumentException e) {
                message(request, 400, "error", "提交的数据格式不正确");
            }
        }
    }

    private static String state() throws SQLException {
        try (Connection db = connect()) {
            db.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);
            db.setAutoCommit(false);
            String copies = data(db, """
                SELECT c.id, b.title, b.author, NOT EXISTS (
                    SELECT 1 FROM library.loan l WHERE l.copy_id=c.id AND l.returned_at IS NULL
                ) AS available FROM library.copy c JOIN library.book b ON b.id=c.book_id ORDER BY c.id
                """, "id", "title", "author", "available");
            String readers = data(db, "SELECT id, name FROM library.reader ORDER BY id", "id", "name");
            String loans = data(db, """
                SELECT l.id, l.copy_id, b.title, r.name, l.borrowed_at::text, l.returned_at::text
                FROM library.loan l JOIN library.copy c ON c.id=l.copy_id
                JOIN library.book b ON b.id=c.book_id JOIN library.reader r ON r.id=l.reader_id
                ORDER BY l.returned_at IS NOT NULL, l.id DESC LIMIT 100
                """, "id", "copyId", "title", "readerName", "borrowedAt", "returnedAt");
            db.commit();
            return "{\"copies\":" + copies + ",\"readers\":" + readers + ",\"loans\":" + loans + "}";
        }
    }

    private static String data(Connection db, String sql, String... keys) throws SQLException {
        StringBuilder json = new StringBuilder("[");
        try (PreparedStatement query = db.prepareStatement(sql); ResultSet rows = query.executeQuery()) {
            while (rows.next()) {
                if (json.length() > 1) json.append(',');
                json.append('{');
                for (int i = 0; i < keys.length; i++) {
                    if (i > 0) json.append(',');
                    Object value = rows.getObject(i + 1);
                    json.append(quote(keys[i])).append(':');
                    if (value == null || value instanceof Number || value instanceof Boolean) json.append(value);
                    else json.append(quote(value.toString()));
                }
                json.append('}');
            }
        }
        return json.append(']').toString();
    }

    private static void borrow(int copyId, int readerId) throws SQLException {
        try (Connection db = connect(); PreparedStatement insert = db.prepareStatement(
                "INSERT INTO library.loan(copy_id, reader_id) VALUES (?, ?)")) {
            insert.setInt(1, copyId);
            insert.setInt(2, readerId);
            insert.executeUpdate();
        }
    }

    private static void returnCopy(int loanId) throws SQLException, RequestException {
        try (Connection db = connect(); PreparedStatement update = db.prepareStatement(
                "UPDATE library.loan SET returned_at=clock_timestamp() WHERE id=? AND returned_at IS NULL")) {
            update.setInt(1, loanId);
            if (update.executeUpdate() != 1) throw new RequestException(409, "该借阅已归还或不存在");
        }
    }

    private static Connection connect() throws SQLException {
        return DriverManager.getConnection(DB_URL, DB_USER, DB_PASSWORD);
    }

    private static Map<String, String> form(HttpExchange request) throws IOException, RequestException {
        String origin = request.getRequestHeaders().getFirst("Origin");
        String host = request.getRequestHeaders().getFirst("Host");
        if (origin != null && !origin.equals("http://" + host)) throw new RequestException(403, "请求来源无效");
        String type = request.getRequestHeaders().getFirst("Content-Type");
        if (type == null || !type.split(";", 2)[0].trim().equalsIgnoreCase("application/x-www-form-urlencoded")) {
            throw new RequestException(415, "请求格式无效");
        }
        byte[] bytes = request.getRequestBody().readNBytes(1025);
        if (bytes.length > 1024) throw new RequestException(413, "请求数据过长");
        Map<String, String> result = new HashMap<>();
        for (String field : new String(bytes, StandardCharsets.UTF_8).split("&")) {
            String[] pair = field.split("=", 2);
            if (pair.length == 2) result.put(decode(pair[0]), decode(pair[1]));
        }
        return result;
    }

    private static String decode(String value) {
        return URLDecoder.decode(value, StandardCharsets.UTF_8);
    }

    private static int id(Map<String, String> form, String name) {
        int id = Integer.parseInt(form.getOrDefault(name, ""));
        if (id < 1) throw new IllegalArgumentException("Invalid ID");
        return id;
    }

    private static String quote(String text) {
        StringBuilder json = new StringBuilder("\"");
        for (char ch : text.toCharArray()) {
            switch (ch) {
                case '"' -> json.append("\\\"");
                case '\\' -> json.append("\\\\");
                case '\n' -> json.append("\\n");
                case '\r' -> json.append("\\r");
                case '\t' -> json.append("\\t");
                default -> {
                    if (ch < 32) json.append(String.format("\\u%04x", (int) ch));
                    else json.append(ch);
                }
            }
        }
        return json.append('"').toString();
    }

    private static void message(HttpExchange request, int status, String field, String text) throws IOException {
        send(request, status, "application/json", "{" + quote(field) + ":" + quote(text) + "}");
    }

    private static void send(HttpExchange request, int status, String type, String text) throws IOException {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        request.getResponseHeaders().set("Content-Type", type + "; charset=utf-8");
        request.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        request.getResponseHeaders().set("Cache-Control", "no-store");
        request.sendResponseHeaders(status, bytes.length);
        request.getResponseBody().write(bytes);
    }

    private static String required(String name) {
        String value = System.getenv(name);
        if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
        return value;
    }

    private static final class RequestException extends Exception {
        private final int status;
        RequestException(int status, String text) { super(text); this.status = status; }
    }
}
