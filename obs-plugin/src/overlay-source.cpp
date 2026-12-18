/*
 * "Draft List" source: what goes on stream.
 *
 * A thin wrapper around OBS's own Browser Source (obs-browser), created as a
 * private child and pointed at the local server's overlay view. Users add
 * "Draft List" from the + menu instead of configuring a browser source by hand.
 *
 * The marquee is the one thing drawn here and not by that page. A browser
 * source hands OBS finished pictures on its own clock, and now and then one
 * arrives a moment late: OBS shows the previous picture twice, then skips
 * ahead. For most of the page nobody can tell, but steady scrolling shows it
 * as a stutter. So a second, small private browser renders ONE still copy of
 * the marquee text (?view=marquee), and this source tiles that picture across
 * the frame and slides it a whole number of pixels on every OBS frame. The
 * movement happens inside OBS's own frame, so there is no hand-off to miss.
 */
#include "overlay-source.hpp"
#include "server.hpp"

#include <obs-module.h>
#include <plugin-support.h>

#include <graphics/vec4.h>

#include <algorithm>
#include <cmath>
#include <string>

namespace draftlist {

namespace {

struct overlay {
	obs_source_t *self = nullptr;
	obs_source_t *browser = nullptr;
	uint32_t width = 1080;
	uint32_t height = 1920;

	// Marquee (see the note at the top of this file).
	obs_source_t *marquee = nullptr;  // private browser: one still copy of the text
	gs_texrender_t *strip = nullptr;  // that copy as a texture, refreshed each frame
	marquee_info mq;                  // what the strip page last reported
	uint32_t mq_src_w = 0;            // size the marquee browser is set to
	uint32_t mq_src_h = 0;
	uint32_t offset = 0;              // how far the text has slid, 0 .. mq.w-1
};

const char *S_WIDTH = "width";
const char *S_HEIGHT = "height";

void apply_browser_settings(overlay *o)
{
	obs_data_t *bs = obs_data_create();
	// nativeMarquee=1: this source draws the marquee, so the page must not.
	obs_data_set_string(bs, "url", (server_url("overlay") + "&nativeMarquee=1").c_str());
	obs_data_set_bool(bs, "is_local_file", false);
	obs_data_set_int(bs, "width", o->width);
	obs_data_set_int(bs, "height", o->height);
	obs_data_set_bool(bs, "reroute_audio", false);
	obs_data_set_bool(bs, "shutdown", false);
	obs_data_set_bool(bs, "restart_when_active", false);
	obs_data_set_string(bs, "css", "body { background-color: rgba(0, 0, 0, 0); margin: 0; overflow: hidden; }");
	if (o->browser)
		obs_source_update(o->browser, bs);
	else
		o->browser = obs_source_create_private("browser_source", "Draft List (browser)", bs);
	obs_data_release(bs);
}

// The marquee's own browser, sized to exactly one copy of the text.
void apply_marquee_settings(overlay *o, uint32_t w, uint32_t h)
{
	obs_data_t *bs = obs_data_create();
	obs_data_set_string(bs, "url", server_url("marquee").c_str());
	obs_data_set_bool(bs, "is_local_file", false);
	obs_data_set_int(bs, "width", w);
	obs_data_set_int(bs, "height", h);
	obs_data_set_bool(bs, "reroute_audio", false);
	obs_data_set_bool(bs, "shutdown", false);
	obs_data_set_bool(bs, "restart_when_active", false);
	obs_data_set_string(bs, "css", "body { background-color: rgba(0, 0, 0, 0); margin: 0; overflow: hidden; }");
	if (o->marquee)
		obs_source_update(o->marquee, bs);
	else
		o->marquee = obs_source_create_private("browser_source", "Draft List (marquee)", bs);
	obs_data_release(bs);
	o->mq_src_w = w;
	o->mq_src_h = h;
}

const char *get_name(void *)
{
	return obs_module_text("DraftList.Source");
}

void *create(obs_data_t *settings, obs_source_t *source)
{
	auto *o = new overlay();
	o->self = source;
	o->width = (uint32_t)obs_data_get_int(settings, S_WIDTH);
	o->height = (uint32_t)obs_data_get_int(settings, S_HEIGHT);
	apply_browser_settings(o);
	if (!o->browser)
		obs_log(LOG_WARNING, "could not create browser source (is obs-browser available?)");
	apply_marquee_settings(o, 1080, 44); // resized once the strip page reports in
	return o;
}

void destroy(void *data)
{
	auto *o = static_cast<overlay *>(data);
	obs_source_release(o->browser);
	obs_source_release(o->marquee);
	if (o->strip) {
		obs_enter_graphics();
		gs_texrender_destroy(o->strip);
		obs_leave_graphics();
	}
	delete o;
}

void update(void *data, obs_data_t *settings)
{
	auto *o = static_cast<overlay *>(data);
	o->width = (uint32_t)obs_data_get_int(settings, S_WIDTH);
	o->height = (uint32_t)obs_data_get_int(settings, S_HEIGHT);
	apply_browser_settings(o);
}

void get_defaults(obs_data_t *settings)
{
	obs_data_set_default_int(settings, S_WIDTH, 1080);
	obs_data_set_default_int(settings, S_HEIGHT, 1920);
}

bool reload_clicked(obs_properties_t *, obs_property_t *, void *data)
{
	auto *o = static_cast<overlay *>(data);
	if (o->browser) {
		obs_properties_t *bp = obs_source_properties(o->browser);
		obs_property_t *p = obs_properties_get(bp, "refreshnocache");
		if (p)
			obs_property_button_clicked(p, o->browser);
		obs_properties_destroy(bp);
	}
	return false;
}

obs_properties_t *get_properties(void *)
{
	obs_properties_t *props = obs_properties_create();
	obs_properties_add_int(props, S_WIDTH, obs_module_text("DraftList.Width"), 100, 8192, 1);
	obs_properties_add_int(props, S_HEIGHT, obs_module_text("DraftList.Height"), 100, 8192, 1);
	obs_properties_add_button(props, "reload", obs_module_text("DraftList.Reload"), reload_clicked);
	std::string info = std::string(obs_module_text("DraftList.SourceInfo")) + "\n" + server_url("control");
	obs_properties_add_text(props, "info", info.c_str(), OBS_TEXT_INFO);
	return props;
}

uint32_t get_width(void *data)
{
	return static_cast<overlay *>(data)->width;
}

uint32_t get_height(void *data)
{
	return static_cast<overlay *>(data)->height;
}

// Once per OBS frame: pick up what the strip page reported and slide the text
// on by a whole number of pixels (the speed, rounded to whole pixels per
// frame at OBS's frame rate, like OBS's own scroll filter).
void video_tick(void *data, float)
{
	auto *o = static_cast<overlay *>(data);
	marquee_info m = server_marquee_info();
	if (m.on && m.w > 8192)
		m.on = false; // wider than a browser source can be
	if (m.on && o->marquee && (m.w != o->mq_src_w || m.h != o->mq_src_h))
		apply_marquee_settings(o, m.w, m.h);
	o->mq = m;
	if (!m.on) {
		o->offset = 0;
		return;
	}
	double fps = 30.0;
	obs_video_info ovi;
	if (obs_get_video_info(&ovi) && ovi.fps_den)
		fps = (double)ovi.fps_num / (double)ovi.fps_den;
	uint32_t step = (uint32_t)std::max(1.0, std::round((double)m.speed / fps));
	o->offset = (o->offset + step) % m.w;
}

// Draw the still copy of the text into a texture, then lay it across the
// frame as many times as it takes, starting `offset` pixels into the first.
void render_marquee(overlay *o)
{
	const marquee_info &m = o->mq;
	if (!o->marquee || !m.on || m.top >= o->height || !m.w || !m.h)
		return;
	if (!o->strip)
		o->strip = gs_texrender_create(GS_RGBA, GS_ZS_NONE);
	if (!o->strip)
		return;

	gs_texrender_reset(o->strip);
	if (gs_texrender_begin(o->strip, m.w, m.h)) {
		struct vec4 clear;
		vec4_zero(&clear);
		gs_clear(GS_CLEAR_COLOR, &clear, 0.0f, 0);
		gs_ortho(0.0f, (float)m.w, 0.0f, (float)m.h, -100.0f, 100.0f);
		obs_source_video_render(o->marquee);
		gs_texrender_end(o->strip);
	}
	gs_texture_t *tex = gs_texrender_get_texture(o->strip);
	if (!tex)
		return;

	// Same drawing set-up as the browser source itself: premultiplied alpha,
	// sRGB-aware, so the row's colors match the rest of the overlay.
	gs_effect_t *effect = obs_get_base_effect(OBS_EFFECT_DEFAULT);
	gs_eparam_t *image = gs_effect_get_param_by_name(effect, "image");
	const bool previous = gs_framebuffer_srgb_enabled();
	gs_enable_framebuffer_srgb(true);
	gs_blend_state_push();
	gs_blend_function(GS_BLEND_ONE, GS_BLEND_INVSRCALPHA);
	gs_effect_set_texture_srgb(image, tex);
	while (gs_effect_loop(effect, "Draw")) {
		uint32_t x = 0, sx = o->offset % m.w;
		while (x < o->width) {
			uint32_t cx = std::min(m.w - sx, o->width - x);
			gs_matrix_push();
			gs_matrix_translate3f((float)x, (float)m.top, 0.0f);
			gs_draw_sprite_subregion(tex, 0, sx, 0, cx, m.h);
			gs_matrix_pop();
			x += cx;
			sx = 0;
		}
	}
	gs_blend_state_pop();
	gs_enable_framebuffer_srgb(previous);
}

void video_render(void *data, gs_effect_t *)
{
	auto *o = static_cast<overlay *>(data);
	if (o->browser)
		obs_source_video_render(o->browser);
	render_marquee(o);
}

// Lets OBS show/activate the child browser together with this source, so the
// page keeps running and rendering while the source is visible.
void enum_sources(void *data, obs_source_enum_proc_t cb, void *param)
{
	auto *o = static_cast<overlay *>(data);
	if (o->browser)
		cb(o->self, o->browser, param);
	if (o->marquee)
		cb(o->self, o->marquee, param);
}

} // namespace

void register_overlay_source()
{
	obs_source_info info = {};
	info.id = "draftlist_overlay";
	info.type = OBS_SOURCE_TYPE_INPUT;
	info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_SRGB;
	info.icon_type = OBS_ICON_TYPE_BROWSER;
	info.get_name = get_name;
	info.create = create;
	info.destroy = destroy;
	info.update = update;
	info.get_defaults = get_defaults;
	info.get_properties = get_properties;
	info.get_width = get_width;
	info.get_height = get_height;
	info.video_tick = video_tick;
	info.video_render = video_render;
	info.enum_active_sources = enum_sources;
	info.enum_all_sources = enum_sources;
	obs_register_source(&info);
}

} // namespace draftlist
