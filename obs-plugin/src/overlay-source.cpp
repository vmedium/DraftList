/*
 * "Draft List" source: what goes on stream.
 *
 * A thin wrapper around OBS's own Browser Source (obs-browser), created as a
 * private child and pointed at the local server's overlay view. Users add
 * "Draft List" from the + menu instead of configuring a browser source by hand.
 */
#include "overlay-source.hpp"
#include "server.hpp"

#include <obs-module.h>
#include <plugin-support.h>

#include <string>

namespace draftlist {

namespace {

struct overlay {
	obs_source_t *self = nullptr;
	obs_source_t *browser = nullptr;
	uint32_t width = 1080;
	uint32_t height = 1920;
};

const char *S_WIDTH = "width";
const char *S_HEIGHT = "height";

void apply_browser_settings(overlay *o)
{
	obs_data_t *bs = obs_data_create();
	obs_data_set_string(bs, "url", server_url("overlay").c_str());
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
	return o;
}

void destroy(void *data)
{
	auto *o = static_cast<overlay *>(data);
	obs_source_release(o->browser);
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

void video_render(void *data, gs_effect_t *)
{
	auto *o = static_cast<overlay *>(data);
	if (o->browser)
		obs_source_video_render(o->browser);
}

// Lets OBS show/activate the child browser together with this source, so the
// page keeps running and rendering while the source is visible.
void enum_sources(void *data, obs_source_enum_proc_t cb, void *param)
{
	auto *o = static_cast<overlay *>(data);
	if (o->browser)
		cb(o->self, o->browser, param);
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
	info.video_render = video_render;
	info.enum_active_sources = enum_sources;
	info.enum_all_sources = enum_sources;
	obs_register_source(&info);
}

} // namespace draftlist
