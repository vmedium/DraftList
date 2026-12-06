#pragma once

namespace draftlist {

// Adds the "Draft List" dock (the control view, in OBS's built-in browser)
// and a Tools menu item that opens the controls in the default web browser.
// Call from obs_module_post_load (UI thread, main window exists).
void create_dock();

} // namespace draftlist
