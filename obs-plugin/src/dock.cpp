#include "dock.hpp"
#include "server.hpp"

#include <obs-module.h>
#include <obs-frontend-api.h>
#include <plugin-support.h>

#include "vendor/browser-panel.hpp"

#include <QApplication>
#include <QClipboard>
#include <QDesktopServices>
#include <QDockWidget>
#include <QEvent>
#include <QLabel>
#include <QPushButton>
#include <QTimer>
#include <QUrl>
#include <QVBoxLayout>
#include <QWidget>

#include <chrono>
#include <future>
#include <memory>

namespace draftlist {

namespace {

QCef *g_cef = nullptr;
QCefWidget *g_browser = nullptr;

// Close the embedded browser before OBS tears down CEF at exit.
void on_frontend_event(enum obs_frontend_event event, void *)
{
	if (event == OBS_FRONTEND_EVENT_EXIT && g_browser) {
		g_browser->closeBrowser();
		g_browser = nullptr;
	}
}

// Same as OBS's own browser docks (frontend/docks/BrowserDock.cpp): when the
// dock is closed, close the browser; QCefWidget recreates it by itself on its
// next show. Without this the reopened dock is blank on macOS.
class DockCloseFilter : public QObject {
public:
	using QObject::QObject;

protected:
	bool eventFilter(QObject *obj, QEvent *event) override
	{
		if (event->type() == QEvent::Close && g_browser && obs_browser_qcef_version() >= 2)
			g_browser->closeBrowser();
		return QObject::eventFilter(obj, event);
	}
};

void open_in_browser(void *)
{
	QDesktopServices::openUrl(QUrl(QString::fromStdString(server_url("control"))));
}

// Shown in the dock when OBS's browser panel is unavailable.
void add_fallback(QVBoxLayout *layout, const char *why)
{
	auto *label = new QLabel(QString::fromUtf8(why));
	label->setWordWrap(true);
	auto *btn = new QPushButton(QString::fromUtf8(obs_module_text("DraftList.OpenInBrowser")));
	QObject::connect(btn, &QPushButton::clicked, [] { open_in_browser(nullptr); });
	layout->addWidget(label);
	layout->addWidget(btn);
	layout->addStretch(1);
}

// CEF starts asynchronously; poll (without blocking the UI thread) until it is
// ready, then put the browser into the dock's container.
void attach_browser_when_ready(QWidget *container, QVBoxLayout *layout, int tries)
{
	if (!g_cef->initialized()) {
		if (tries > 600) { // ~60 s
			add_fallback(layout, obs_module_text("DraftList.BrowserFailed"));
			return;
		}
		QTimer::singleShot(100, container, [=] { attach_browser_when_ready(container, layout, tries + 1); });
		return;
	}
	QCefWidget *browser = g_cef->create_widget(container, server_url("control"));
	if (!browser) {
		add_fallback(layout, obs_module_text("DraftList.BrowserFailed"));
		return;
	}
	layout->addWidget(browser);
	g_browser = browser;

	// The QDockWidget OBS wrapped our container in.
	for (QWidget *w = container->parentWidget(); w; w = w->parentWidget()) {
		if (auto *dock = qobject_cast<QDockWidget *>(w)) {
			dock->setAttribute(Qt::WA_NativeWindow);
			dock->installEventFilter(new DockCloseFilter(dock));
			break;
		}
	}
}

} // namespace

void create_dock()
{
	// Container exists right away so OBS can restore the dock's saved
	// position/visibility; the browser is inserted once CEF is ready.
	auto *container = new QWidget();
	container->setMinimumSize(280, 300);
	auto *layout = new QVBoxLayout(container);
	layout->setContentsMargins(0, 0, 0, 0);

	if (!obs_frontend_add_dock_by_id("draftlist_dock", obs_module_text("DraftList.Dock"), container)) {
		obs_log(LOG_WARNING, "could not add dock");
		delete container;
	} else if (server_port() == 0) {
		add_fallback(layout, obs_module_text("DraftList.ServerFailed"));
	} else {
		g_cef = obs_browser_init_panel();
		if (!g_cef) {
			add_fallback(layout, obs_module_text("DraftList.NoBrowser"));
		} else {
			g_cef->init_browser();
			attach_browser_when_ready(container, layout, 0);
		}
	}

	// Pages ask the server to open e.g. the packing list in the real browser;
	// hop to the UI thread to do it.
	server_set_open_handler([](const std::string &url) {
		QString q = QString::fromStdString(url);
		QMetaObject::invokeMethod(qApp, [q] { QDesktopServices::openUrl(QUrl(q)); }, Qt::QueuedConnection);
	});
	// Clipboard for the dock page (see server.hpp). Qt's clipboard belongs to
	// the UI thread; wait briefly for it so a busy or closing UI can't hang
	// the request.
	server_set_clipboard_handlers(
		[](std::string &out) {
			auto p = std::make_shared<std::promise<std::string>>();
			auto f = p->get_future();
			QMetaObject::invokeMethod(
				qApp, [p] { p->set_value(QGuiApplication::clipboard()->text().toStdString()); },
				Qt::QueuedConnection);
			if (f.wait_for(std::chrono::milliseconds(1500)) != std::future_status::ready)
				return false;
			out = f.get();
			return true;
		},
		[](const std::string &text) {
			QString q = QString::fromUtf8(text.data(), (int)text.size());
			QMetaObject::invokeMethod(qApp, [q] { QGuiApplication::clipboard()->setText(q); },
						  Qt::QueuedConnection);
		});
	obs_frontend_add_event_callback(on_frontend_event, nullptr);
	obs_frontend_add_tools_menu_item(obs_module_text("DraftList.ToolsOpen"), open_in_browser, nullptr);
}

} // namespace draftlist
