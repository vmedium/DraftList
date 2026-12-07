// httplib first: on Windows it must include winsock2.h before anything
// pulls in windows.h.
#define CPPHTTPLIB_THREAD_POOL_COUNT 16
#include "vendor/httplib.h"

#include "server.hpp"

#include <obs-module.h>
#include <util/platform.h>
#include <plugin-support.h>

#include <atomic>
#include <cstring>
#include <chrono>
#include <condition_variable>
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

// Full document as sent to clients. Caller holds g_mu.
std::string doc_json_locked()
{
	std::string out = "{\"app\":\"draftlist\",\"rev\":" + std::to_string(g_rev);
	if (g_body.size() > 2) {
		// g_body is a JSON object: splice its members in after ours.
		out += ",";
		out.append(g_body, 1, std::string::npos);
	} else {
		out += ",\"clientId\":null,\"settings\":null,\"state\":null}";
	}
	return out;
}

void load_state_file()
{
	char *text = os_quick_read_utf8_file(g_state_file.c_str());
	if (!text)
		return;
	obs_data_t *data = obs_data_create_from_json(text);
	if (data) {
		// The file holds the full document; keep everything after "rev".
		g_rev = obs_data_get_int(data, "rev");
		const char *body = strstr(text, "\"clientId\"");
		if (body)
			g_body = std::string("{") + body;
		obs_data_release(data);
	}
	bfree(text);
}

void save_state_file_locked()
{
	std::string doc = doc_json_locked();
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
	// Validate: must parse as a JSON object.
	obs_data_t *data = obs_data_create_from_json(req.body.c_str());
	size_t start = req.body.find_first_not_of(" \t\r\n");
	if (!data || start == std::string::npos || req.body[start] != '{') {
		if (data)
			obs_data_release(data);
		res.status = 400;
		res.set_content("{\"ok\":false}", "application/json");
		return;
	}
	obs_data_release(data);

	long long rev;
	{
		std::lock_guard<std::mutex> lk(g_mu);
		g_body = req.body.substr(start);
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
				*seen = g_rev;
				msg = "retry: 1000\n\n";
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
		std::lock_guard<std::mutex> lk(g_mu);
		load_state_file();
	}

	g_server = std::make_unique<httplib::Server>();
	auto &svr = *g_server;
	svr.set_payload_max_length(MAX_BODY);
	svr.set_keep_alive_timeout(30);

	svr.Get("/api/state", [](const httplib::Request &, httplib::Response &res) {
		std::lock_guard<std::mutex> lk(g_mu);
		res.set_header("Cache-Control", "no-store");
		res.set_content(doc_json_locked(), "application/json");
	});
	svr.Put("/api/state", handle_put);
	svr.Get("/api/events", handle_events);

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
	g_stopping = true;
	g_cv.notify_all();
	g_server->stop();
	if (g_thread.joinable())
		g_thread.join();
	g_server.reset();
	g_port = 0;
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
