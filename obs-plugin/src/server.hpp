/*
 * Draft List local server.
 *
 * Serves the web UI (bundled in the plugin's data/web folder) and one shared
 * document over HTTP on 127.0.0.1, so the OBS source (overlay view) and the
 * OBS dock (control view) always show the same list.
 *
 * API (keep in sync with tools/devserver.py and js/sync.js):
 *   GET  /api/state   -> {"app":"draftlist","rev":N,"clientId":..,"settings":..,"state":..}
 *   PUT  /api/state   <- {"clientId":..,"settings":..,"state":..}  -> {"ok":true,"rev":N}
 *   GET  /api/events  -> text/event-stream, full document per change
 */
#pragma once

#include <cstdint>
#include <functional>
#include <string>

namespace draftlist {

// Start serving; returns false if no port could be bound. Safe to call once.
bool server_start(const std::string &web_dir, const std::string &state_file);
void server_stop();

// Called (on a server thread) with a URL of ours to open in the system browser.
void server_set_open_handler(std::function<void(const std::string &)> handler);

// The system clipboard, for the dock: Cmd/Ctrl+C/V don't reach a browser dock
// in OBS, so the page asks the plugin instead. Both are called on a server
// thread; `get` returns false if the clipboard could not be read.
void server_set_clipboard_handlers(std::function<bool(std::string &)> get,
				   std::function<void(const std::string &)> set);

// The marquee strip as its page last reported it (POST /api/marquee): the
// size of one copy of the text, where the row goes, and its speed.
struct marquee_info {
	bool on = false;
	uint32_t w = 0;     // width of one copy, px
	uint32_t h = 0;     // row height, px
	uint32_t top = 0;   // distance from the top of the frame, px
	uint32_t speed = 0; // px per second
};
marquee_info server_marquee_info();

// Port actually bound (0 if not running).
int server_port();

// e.g. "http://127.0.0.1:4777/?view=overlay"
std::string server_url(const char *view);

} // namespace draftlist
