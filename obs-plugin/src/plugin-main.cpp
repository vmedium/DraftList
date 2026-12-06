/*
Draft List for OBS
Copyright (C) 2026 vmedium

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License along
with this program. If not, see <https://www.gnu.org/licenses/>
*/

#include <obs-module.h>
#include <util/platform.h>
#include <plugin-support.h>

#include "dock.hpp"
#include "overlay-source.hpp"
#include "server.hpp"

#include <string>

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE(PLUGIN_NAME, "en-US")

MODULE_EXPORT const char *obs_module_description(void)
{
	return "Draft List: a live draft-order overlay for card breaks, controlled from an OBS dock.";
}

bool obs_module_load(void)
{
	// Web UI ships inside the plugin (data/web); the list is saved in
	// OBS's plugin config folder so it survives restarts.
	char *web = obs_module_file("web");
	char *cfg_dir = obs_module_config_path("");
	char *cfg = obs_module_config_path("draftlist.json");
	if (cfg_dir)
		os_mkdirs(cfg_dir);
	if (web && cfg)
		draftlist::server_start(web, cfg);
	else
		obs_log(LOG_ERROR, "missing web folder or config path");
	bfree(web);
	bfree(cfg_dir);
	bfree(cfg);

	draftlist::register_overlay_source();
	obs_log(LOG_INFO, "plugin loaded (version %s)", PLUGIN_VERSION);
	return true;
}

void obs_module_post_load(void)
{
	draftlist::create_dock();
}

void obs_module_unload(void)
{
	draftlist::server_stop();
	obs_log(LOG_INFO, "plugin unloaded");
}
