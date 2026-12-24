// httplib first: on Windows it must include winsock2.h before anything
// pulls in windows.h.
#define CPPHTTPLIB_THREAD_POOL_COUNT 16
#include "vendor/httplib.h"

#include "server.hpp"

#include <obs-module.h>
#include <util/platform.h>
#include <plugin-support.h>

#include <atomic>
#include <cctype>
#include <cstdlib>
#include <sys/stat.h>
#include <cstring>
#include <chrono>
#include <condition_variable>
#include <functional>
#include <memory>
#include <mutex>
#include <thread>

namespace draftlist {

namespace {

const char *HOST = "127.0.0.1";
const int FIRST_PORT = 4777;
const int LAST_PORT = 4790;
const size_t MAX_BODY = 8 * 1024 * 1024;

std::unique_ptr<httplib::Server> g_server;
std::thread g_thread;
std::atomic<int> g_port{0};
std::atomic<bool> g_stopping{false};

// The shared document. `g_body` is the last PUT body as sent by a client:
// {"clientId":..,"settings":..,"state":..}. It is stored verbatim (the web
// app owns the data model); the server only checks it is a JSON object.
std::mutex g_mu;
std::condition_variable g_cv;
long long g_rev = 0;
std::string g_body;
std::string g_state_file;
std::string g_breaks_dir;
std::string g_logos_dir;
std::string g_hype_dir;
const size_t MAX_LOGO = 1024 * 1024;
std::function<void(const std::string &)> g_open_handler;
std::mutex g_marquee_mu;
marquee_info g_marquee;
std::function<bool(std::string &)> g_clip_get;
std::function<void(const std::string &)> g_clip_set;
const size_t MAX_CLIP = 64 * 1024;

// True if `body` (a JSON object) has at least one member.
bool has_members(const std::string &body)
{
	size_t i = body.find_first_not_of(" \t", 1);
	return body.size() > 2 && i != std::string::npos && body[i] != '}';
}

// Full document as sent to clients. Caller holds g_mu.
std::string doc_json_locked()
{
	std::string out = "{\"app\":\"draftlist\",\"rev\":" + std::to_string(g_rev);
	if (has_members(g_body)) {
		// g_body is a JSON object: splice its members in after ours.
		out += ",";
		out.append(g_body, 1, std::string::npos);
	} else {
		out += ",\"clientId\":null,\"settings\":null,\"state\":null}";
	}
	return out;
}

// The number after "key": in a small flat JSON object, or `fallback`.
double json_number(const std::string &json, const char *key, double fallback)
{
	std::string needle = std::string("\"") + key + "\":";
	size_t at = json.find(needle);
	if (at == std::string::npos)
		return fallback;
	const char *start = json.c_str() + at + needle.size();
	char *end = nullptr;
	double v = strtod(start, &end);
	return end == start ? fallback : v;
}

// A JSON string literal (with quotes) for UTF-8 text.
std::string json_string(const std::string &s)
{
	std::string out = "\"";
	for (unsigned char c : s) {
		switch (c) {
		case '"':
			out += "\\\"";
			break;
		case '\\':
			out += "\\\\";
			break;
		case '\n':
			out += "\\n";
			break;
		case '\r':
			out += "\\r";
			break;
		case '\t':
			out += "\\t";
			break;
		default:
			if (c < 0x20) {
				char buf[8];
				snprintf(buf, sizeof(buf), "\\u%04x", c);
				out += buf;
			} else {
				out += (char)c;
			}
		}
	}
	return out + "\"";
}

// "image/png" etc. if the bytes start like a PNG, JPEG or WebP; else null.
const char *image_type(const std::string &b)
{
	if (b.size() > 12 && b.compare(0, 8, "\x89PNG\r\n\x1a\n", 8) == 0)
		return "image/png";
	if (b.size() > 12 && b.compare(0, 3, "\xff\xd8\xff", 3) == 0)
		return "image/jpeg";
	if (b.size() > 12 && b.compare(0, 4, "RIFF", 4) == 0 && b.compare(8, 4, "WEBP", 4) == 0)
		return "image/webp";
	return nullptr;
}

// Logo cache file names: lowercase letters, digits and dashes only.
bool logo_key_ok(const char *name)
{
	size_t n = strlen(name);
	if (n < 1 || n > 80)
		return false;
	for (size_t i = 0; i < n; i++)
		if (!(islower((unsigned char)name[i]) || isdigit((unsigned char)name[i]) || name[i] == '-'))
			return false;
	return true;
}

bool valid_object(const std::string &json)
{
	if (json.empty() || json[0] != '{')
		return false;
	obs_data_t *data = obs_data_create_from_json(json.c_str());
	if (!data)
		return false;
	obs_data_release(data);
	return true;
}

/*
 * Save file: {"app":"draftlist","rev":N,"body":<client body or null>}
 * Everything up to "body": is written by us, so it is parsed by position, and
 * the client's body is kept byte-for-byte. Files from 0.1.0 had the client's
 * members spliced in after "rev" instead ({"app":..,"rev":N,"clientId":..});
 * those still load.
 */
bool parse_state_text(const std::string &text, long long &rev, std::string &body)
{
	static const std::string head = "{\"app\":\"draftlist\",\"rev\":";
	if (text.compare(0, head.size(), head) != 0)
		return false;
	size_t i = head.size(), j = i;
	while (j < text.size() && isdigit((unsigned char)text[j]))
		j++;
	if (j == i || j >= text.size() || text[j] != ',')
		return false;
	rev = std::stoll(text.substr(i, j - i));
	std::string rest = text.substr(j + 1);
	static const std::string key = "\"body\":";
	if (rest.compare(0, key.size(), key) == 0) {
		size_t end = rest.find_last_of('}');
		if (end == std::string::npos || end <= key.size())
			return false;
		std::string b = rest.substr(key.size(), end - key.size());
		if (b == "null") {
			body.clear();
			return true;
		}
		if (!valid_object(b))
			return false;
		body = b;
		return true;
	}
	std::string b = "{" + rest; // 0.1.0 format
	if (!valid_object(b))
		return false;
	body = b;
	return true;
}

bool load_from(const std::string &path)
{
	char *text = os_quick_read_utf8_file(path.c_str());
	if (!text)
		return false;
	long long rev = 0;
	std::string body;
	bool ok = parse_state_text(text, rev, body);
	bfree(text);
	if (ok) {
		g_rev = rev;
		g_body = body;
	}
	return ok;
}

void load_state_file()
{
	if (load_from(g_state_file))
		return;
	// Missing or damaged: try the previous copy kept by the safe writer.
	if (load_from(g_state_file + ".bak"))
		obs_log(LOG_WARNING, "%s unreadable, loaded the backup copy", g_state_file.c_str());
}

void save_state_file_locked()
{
	std::string doc = "{\"app\":\"draftlist\",\"rev\":" + std::to_string(g_rev) + ",\"body\":" +
			  (has_members(g_body) ? g_body : std::string("null")) + "}";
	if (!os_quick_write_utf8_file_safe(g_state_file.c_str(), doc.c_str(), doc.size(), false, "tmp", "bak"))
		obs_log(LOG_WARNING, "could not save %s", g_state_file.c_str());
}

void handle_put(const httplib::Request &req, httplib::Response &res)
{
	if (req.body.empty() || req.body.size() > MAX_BODY) {
		res.status = 413;
		res.set_content("{\"ok\":false}", "application/json");
		return;
	}
	// Raw CR/LF can only be whitespace in valid JSON (inside strings they must
	// be escaped), so dropping them keeps the meaning and keeps each event on
	// one "data:" line.
	std::string body;
	body.reserve(req.body.size());
	for (char c : req.body)
		if (c != '\r' && c != '\n')
			body += c;
	size_t start = body.find_first_not_of(" \t");
	// A save must carry the list ("state" object); anything else would wipe it.
	bool ok = start != std::string::npos && body[start] == '{';
	if (ok) {
		obs_data_t *data = obs_data_create_from_json(body.c_str() + start);
		obs_data_t *st = data ? obs_data_get_obj(data, "state") : nullptr;
		ok = st != nullptr;
		obs_data_release(st);
		obs_data_release(data);
	}
	if (!ok) {
		res.status = 400;
		res.set_content("{\"ok\":false}", "application/json");
		return;
	}

	long long rev;
	{
		std::lock_guard<std::mutex> lk(g_mu);
		g_body = body.substr(start);
		rev = ++g_rev;
		save_state_file_locked();
	}
	g_cv.notify_all();
	res.set_content("{\"ok\":true,\"rev\":" + std::to_string(rev) + "}", "application/json");
}

void handle_events(const httplib::Request &, httplib::Response &res)
{
	res.set_header("Cache-Control", "no-store");
	auto seen = std::make_shared<long long>(-1);
	res.set_chunked_content_provider("text/event-stream", [seen](size_t, httplib::DataSink &sink) {
		std::string msg;
		{
			std::unique_lock<std::mutex> lk(g_mu);
			if (*seen < 0) {
				// Send the current document right away, so a change made
				// between the page's GET /api/state and this connection is
				// not missed (the page ignores a revision it already has).
				*seen = g_rev;
				msg = "retry: 1000\n\ndata: " + doc_json_locked() + "\n\n";
			} else {
				g_cv.wait_for(lk, std::chrono::seconds(15),
					      [&] { return g_rev != *seen || g_stopping.load(); });
				if (g_stopping.load()) {
					sink.done();
					return false;
				}
				if (g_rev != *seen) {
					*seen = g_rev;
					msg = "data: " + doc_json_locked() + "\n\n";
				} else {
					msg = ": ping\n\n"; // keep-alive
				}
			}
		}
		return sink.write(msg.data(), msg.size());
	});
}

} // namespace

bool server_start(const std::string &web_dir, const std::string &state_file)
{
	if (g_server)
		return g_port > 0;
	g_stopping = false;
	g_state_file = state_file;
	{
		size_t slash = state_file.find_last_of("/\\");
		std::string base = slash == std::string::npos ? std::string(".") : state_file.substr(0, slash);
		g_breaks_dir = base + "/breaks";
		g_logos_dir = base + "/logos";
		g_hype_dir = base + "/hype";
	}
	{
		std::lock_guard<std::mutex> lk(g_mu);
		load_state_file();
	}

	g_server = std::make_unique<httplib::Server>();
	auto &svr = *g_server;
	svr.set_payload_max_length(MAX_BODY);
	svr.set_keep_alive_timeout(30);

	// Only answer requests addressed to this computer by name/IP + our port.
	// Blocks DNS rebinding (a web page on another domain that resolves to
	// 127.0.0.1) from reading or replacing the list.
	svr.set_pre_routing_handler([](const httplib::Request &req, httplib::Response &res) {
		const std::string port = std::to_string(g_port.load());
		const std::string host = req.get_header_value("Host");
		bool host_ok = host == "127.0.0.1:" + port || host == "localhost:" + port;
		const std::string origin = req.get_header_value("Origin");
		bool origin_ok = origin.empty() || origin == "http://127.0.0.1:" + port ||
				 origin == "http://localhost:" + port;
		if (host_ok && origin_ok)
			return httplib::Server::HandlerResponse::Unhandled;
		res.status = 403;
		res.set_content("forbidden", "text/plain");
		return httplib::Server::HandlerResponse::Handled;
	});

	svr.Get("/api/state", [](const httplib::Request &, httplib::Response &res) {
		std::lock_guard<std::mutex> lk(g_mu);
		res.set_header("Cache-Control", "no-store");
		res.set_content(doc_json_locked(), "application/json");
	});
	svr.Put("/api/state", handle_put);
	svr.Get("/api/events", handle_events);

	// One file per archived break: <config>/breaks/<id>.json. The route
	// pattern is the id check (letters, digits, _ and - only).
	svr.Put(R"(/api/breaks/([A-Za-z0-9_-]{1,40}))", [](const httplib::Request &req, httplib::Response &res) {
		if (req.body.empty() || req.body.size() > MAX_BODY || !valid_object(req.body)) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		os_mkdirs(g_breaks_dir.c_str());
		std::string path = g_breaks_dir + "/" + req.matches[1].str() + ".json";
		bool ok = os_quick_write_utf8_file_safe(path.c_str(), req.body.c_str(), req.body.size(), false, "tmp",
							"bak");
		res.status = ok ? 200 : 500;
		res.set_content(ok ? "{\"ok\":true}" : "{\"ok\":false}", "application/json");
	});
	// Delete a saved break (and the backup copy written beside it).
	svr.Delete(R"(/api/breaks/([A-Za-z0-9_-]{1,40}))", [](const httplib::Request &req, httplib::Response &res) {
		std::string path = g_breaks_dir + "/" + req.matches[1].str() + ".json";
		bool existed = os_file_exists(path.c_str());
		bool ok = !existed || os_unlink(path.c_str()) == 0;
		os_unlink((path + ".bak").c_str());
		res.status = ok ? 200 : 500;
		res.set_content(ok ? "{\"ok\":true}" : "{\"ok\":false}", "application/json");
	});
	svr.Get(R"(/api/breaks/([A-Za-z0-9_-]{1,40}))", [](const httplib::Request &req, httplib::Response &res) {
		std::string path = g_breaks_dir + "/" + req.matches[1].str() + ".json";
		char *text = os_quick_read_utf8_file(path.c_str());
		if (!text) {
			res.status = 404;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		res.set_header("Cache-Control", "no-store");
		res.set_content(text, "application/json");
		bfree(text);
	});

	// Team logo cache: <config>/logos/<key>. The page downloads each logo
	// from where it is hosted, checks it is the real file, and stores it here
	// once; after that every view loads it from this computer.
	svr.Get("/api/logos", [](const httplib::Request &, httplib::Response &res) {
		std::string out = "{\"keys\":[";
		bool first = true;
		if (os_dir_t *dir = os_opendir(g_logos_dir.c_str())) {
			while (struct os_dirent *ent = os_readdir(dir)) {
				if (ent->directory || !logo_key_ok(ent->d_name))
					continue;
				out += (first ? "\"" : ",\"") + std::string(ent->d_name) + "\"";
				first = false;
			}
			os_closedir(dir);
		}
		res.set_header("Cache-Control", "no-store");
		res.set_content(out + "]}", "application/json");
	});
	svr.Put(R"(/api/logos/([a-z0-9-]{1,80}))", [](const httplib::Request &req, httplib::Response &res) {
		if (req.body.size() > MAX_LOGO || !image_type(req.body)) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		os_mkdirs(g_logos_dir.c_str());
		std::string path = g_logos_dir + "/" + req.matches[1].str();
		bool ok = os_quick_write_utf8_file_safe(path.c_str(), req.body.data(), req.body.size(), false, "tmp",
							nullptr);
		res.status = ok ? 200 : 500;
		res.set_content(ok ? "{\"ok\":true}" : "{\"ok\":false}", "application/json");
	});
	svr.Get(R"(/logos/([a-z0-9-]{1,80}))", [](const httplib::Request &req, httplib::Response &res) {
		std::string path = g_logos_dir + "/" + req.matches[1].str();
		int64_t size = os_get_file_size(path.c_str());
		char *data = size > 0 && (size_t)size <= MAX_LOGO ? os_quick_read_utf8_file(path.c_str()) : nullptr;
		std::string body = data ? std::string(data, (size_t)size) : std::string();
		if (data)
			bfree(data);
		const char *type = image_type(body);
		if (!type) {
			res.status = 404;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		res.set_header("Cache-Control", "public, max-age=31536000, immutable");
		res.set_header("X-Content-Type-Options", "nosniff");
		res.set_content(body, type);
	});

	// Hype pictures: <config>/hype/<key>. The host's own images for the
	// "hype a team" feature (a card to show beside the team): "default" for
	// any team, or a team's own key. They live with the host's data, never in
	// the plugin itself. Not cached hard, because the host can replace them.
	// The list, plus a "stamp" per picture (when it was last written and how
	// big it is). A page puts the stamp in the picture's address, so replacing
	// a picture gives it a new address and the old copy is never reused.
	svr.Get("/api/hype", [](const httplib::Request &, httplib::Response &res) {
		std::string keys = "[", stamps = "{";
		bool first = true;
		if (os_dir_t *dir = os_opendir(g_hype_dir.c_str())) {
			while (struct os_dirent *ent = os_readdir(dir)) {
				if (ent->directory || !logo_key_ok(ent->d_name))
					continue;
				std::string name = ent->d_name, path = g_hype_dir + "/" + name;
				struct stat st = {};
				long long mtime = os_stat(path.c_str(), &st) == 0 ? (long long)st.st_mtime : 0;
				std::string stamp = std::to_string(mtime) + "-" + std::to_string((long long)os_get_file_size(path.c_str()));
				keys += (first ? "\"" : ",\"") + name + "\"";
				stamps += (first ? "\"" : ",\"") + name + "\":\"" + stamp + "\"";
				first = false;
			}
			os_closedir(dir);
		}
		res.set_header("Cache-Control", "no-store");
		res.set_content("{\"keys\":" + keys + "],\"stamps\":" + stamps + "}}", "application/json");
	});
	svr.Put(R"(/api/hype/([a-z0-9-]{1,80}))", [](const httplib::Request &req, httplib::Response &res) {
		if (req.body.size() > MAX_BODY || !image_type(req.body)) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		os_mkdirs(g_hype_dir.c_str());
		std::string path = g_hype_dir + "/" + req.matches[1].str();
		bool ok = os_quick_write_utf8_file_safe(path.c_str(), req.body.data(), req.body.size(), false, "tmp",
							nullptr);
		res.status = ok ? 200 : 500;
		res.set_content(ok ? "{\"ok\":true}" : "{\"ok\":false}", "application/json");
	});
	svr.Delete(R"(/api/hype/([a-z0-9-]{1,80}))", [](const httplib::Request &req, httplib::Response &res) {
		std::string path = g_hype_dir + "/" + req.matches[1].str();
		bool ok = !os_file_exists(path.c_str()) || os_unlink(path.c_str()) == 0;
		res.status = ok ? 200 : 500;
		res.set_content(ok ? "{\"ok\":true}" : "{\"ok\":false}", "application/json");
	});
	svr.Get(R"(/hype/([a-z0-9-]{1,80}))", [](const httplib::Request &req, httplib::Response &res) {
		std::string path = g_hype_dir + "/" + req.matches[1].str();
		int64_t size = os_get_file_size(path.c_str());
		char *data = size > 0 && (size_t)size <= MAX_BODY ? os_quick_read_utf8_file(path.c_str()) : nullptr;
		std::string body = data ? std::string(data, (size_t)size) : std::string();
		if (data)
			bfree(data);
		const char *type = image_type(body);
		if (!type) {
			res.status = 404;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		res.set_header("Cache-Control", "no-cache");
		res.set_header("X-Content-Type-Options", "nosniff");
		res.set_content(body, type);
	});

	// The marquee strip page reports its size, position and speed here; the
	// overlay source reads them to scroll the strip itself.
	svr.Post("/api/marquee", [](const httplib::Request &req, httplib::Response &res) {
		if (req.body.size() > 1024 || !valid_object(req.body)) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		marquee_info m;
		double w = json_number(req.body, "w", 0), h = json_number(req.body, "h", 0);
		double top = json_number(req.body, "top", 0), speed = json_number(req.body, "speed", 0);
		m.on = json_number(req.body, "on", 0) > 0 && w >= 1 && w <= 16000 && h >= 1 && h <= 400 && top >= 0 &&
		       top <= 8192 && speed >= 1 && speed <= 2000;
		if (m.on) {
			m.w = (uint32_t)w;
			m.h = (uint32_t)h;
			m.top = (uint32_t)top;
			m.speed = (uint32_t)speed;
		}
		{
			std::lock_guard<std::mutex> lk(g_marquee_mu);
			g_marquee = m;
		}
		res.set_content("{\"ok\":true}", "application/json");
	});

	// Clipboard for the dock. POST plus a custom header: a page on another
	// site can't send that without a CORS preflight, which we never answer.
	svr.Post("/api/clipboard/read", [](const httplib::Request &req, httplib::Response &res) {
		std::string text;
		if (req.get_header_value("X-DraftList") != "1" || !g_clip_get || !g_clip_get(text)) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		if (text.size() > MAX_CLIP)
			text.resize(MAX_CLIP);
		res.set_header("Cache-Control", "no-store");
		res.set_content("{\"ok\":true,\"text\":" + json_string(text) + "}", "application/json");
	});
	svr.Post("/api/clipboard/write", [](const httplib::Request &req, httplib::Response &res) {
		if (req.get_header_value("X-DraftList") != "1" || !g_clip_set || req.body.size() > MAX_CLIP) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		g_clip_set(req.body);
		res.set_content("{\"ok\":true}", "application/json");
	});

	// Open one of our own pages in the system browser (the dock can't print).
	svr.Post("/api/open", [](const httplib::Request &req, httplib::Response &res) {
		std::string view = req.get_param_value("view"), id = req.get_param_value("break");
		bool id_ok = id.size() <= 40;
		for (char c : id)
			id_ok = id_ok && (isalnum((unsigned char)c) || c == '_' || c == '-');
		if ((view != "packing" && view != "control" && view != "pictures") || !id_ok || !g_open_handler) {
			res.status = 400;
			res.set_content("{\"ok\":false}", "application/json");
			return;
		}
		std::string url = server_url(view.c_str());
		if (!id.empty())
			url += "&break=" + id;
		g_open_handler(url);
		res.set_content("{\"ok\":true}", "application/json");
	});

	if (!svr.set_mount_point("/", web_dir))
		obs_log(LOG_WARNING, "web folder not found: %s", web_dir.c_str());
	svr.set_file_request_handler(
		[](const httplib::Request &, httplib::Response &res) { res.set_header("Cache-Control", "no-cache"); });

	int port = 0;
	for (int p = FIRST_PORT; p <= LAST_PORT && !port; p++) {
		if (svr.bind_to_port(HOST, p))
			port = p;
	}
	if (!port) {
		obs_log(LOG_ERROR, "could not bind any port %d-%d", FIRST_PORT, LAST_PORT);
		g_server.reset();
		return false;
	}
	g_port = port;
	g_thread = std::thread([] { g_server->listen_after_bind(); });
	obs_log(LOG_INFO, "serving %s on http://%s:%d", web_dir.c_str(), HOST, port);
	return true;
}

void server_stop()
{
	if (!g_server)
		return;
	{
		// Under the lock, so a stream thread between its check and its
		// wait cannot miss this wake-up.
		std::lock_guard<std::mutex> lk(g_mu);
		g_stopping = true;
	}
	g_cv.notify_all();
	g_server->stop();
	if (g_thread.joinable())
		g_thread.join();
	g_server.reset();
	g_port = 0;
}

void server_set_open_handler(std::function<void(const std::string &)> handler)
{
	g_open_handler = std::move(handler);
}

marquee_info server_marquee_info()
{
	std::lock_guard<std::mutex> lk(g_marquee_mu);
	return g_marquee;
}

void server_set_clipboard_handlers(std::function<bool(std::string &)> get,
				   std::function<void(const std::string &)> set)
{
	g_clip_get = std::move(get);
	g_clip_set = std::move(set);
}

int server_port()
{
	return g_port;
}

std::string server_url(const char *view)
{
	return std::string("http://") + HOST + ":" + std::to_string(g_port.load()) + "/?view=" + view;
}

} // namespace draftlist
