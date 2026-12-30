#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ad_filter;
mod catalog;
mod mini_player;
mod palette;
mod protocol;
mod shikimori;
mod update;
mod watch;
mod yummy;

use std::path::PathBuf;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Icon, WindowBuilder},
};
use wry::{NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows};

const GPU_BRIDGE: &str = concat!(
    r"if (window !== window.parent && /^(?:[a-z0-9-]+\.)*kodikplayer\.com$/i.test(location.hostname)) {",
    include_str!("../ui/gpu-bridge.js"),
    "\n}"
);

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let events = EventLoopBuilder::<mini_player::Command>::with_user_event().build();
    let desktop = events.create_proxy();
    let fullscreen_events = desktop.clone();
    let icon = Icon::from_resource(101, None)?;
    let window = WindowBuilder::new()
        .with_window_icon(Some(icon.clone()))
        .with_taskbar_icon(Some(icon))
        .with_title("Кадр")
        .with_decorations(false)
        .with_inner_size(LogicalSize::new(1360, 900))
        .with_min_inner_size(LogicalSize::new(480, 540))
        .build(&events)?;

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    let handle = runtime.handle().clone();
    let source = std::sync::Arc::new(yummy::Yummy::new()?);
    let rooms = std::sync::Arc::new(watch::Rooms::default());
    let updater = update::Updater::new()?;
    updater.start(&handle);
    let mut profile = WebContext::new(
        std::env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join("Kadr").join("WebView")),
    );
    let view = WebViewBuilder::new_with_web_context(&mut profile)
        .with_https_scheme(true)
        .with_initialization_script_for_main_only(include_str!("../gpu/ad-slots.js"), false)
        .with_initialization_script_for_main_only(GPU_BRIDGE, false)
        .with_general_autofill_enabled(false)
        .with_background_color((16, 23, 24, 255))
        .with_asynchronous_custom_protocol("kadr".into(), move |_, request, responder| {
            let source = source.clone();
            let rooms = rooms.clone();
            let desktop = desktop.clone();
            let updater = updater.clone();
            handle.spawn(async move {
                responder
                    .respond(protocol::serve(request, &source, &rooms, &desktop, &updater).await);
            });
        })
        .with_navigation_handler(|url| {
            url == "https://kadr.localhost/" || url.starts_with("https://kadr.localhost/#")
        })
        .with_new_window_req_handler(|link, _| {
            if let Ok(url) = url::Url::parse(&link)
                && url.username().is_empty()
                && url.password().is_none()
                && ((url.origin().ascii_serialization() == yummy::ORIGIN
                    && url
                        .path()
                        .strip_prefix("/catalog/item/")
                        .is_some_and(yummy::valid_slug))
                    || (url.origin().ascii_serialization() == "https://shikimori.io"
                        && url
                            .path()
                            .strip_prefix("/animes/")
                            .is_some_and(yummy::valid_slug)))
            {
                std::process::Command::new("explorer.exe")
                    .arg(url.as_str())
                    .spawn()
                    .ok();
            }
            NewWindowResponse::Deny
        })
        .with_url("kadr://localhost/")
        .build(&window)?;
    ad_filter::install(&view)?;
    mini_player::install_web_fullscreen(&view, fullscreen_events)?;

    let mut mini = mini_player::MiniPlayer::default();
    events.run(move |event, _, control| {
        let _keep_alive = (&window, &view, &profile, &runtime);
        match event {
            Event::UserEvent(mini_player::Command::Close) => {
                *control = ControlFlow::Exit;
                return;
            }
            Event::UserEvent(command) => mini.command(command, &window, &view),
            Event::NewEvents(_) => mini.poll(&window, &view),
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                *control = ControlFlow::Exit;
                return;
            }
            _ => {}
        }
        *control = mini
            .deadline()
            .map_or(ControlFlow::Wait, ControlFlow::WaitUntil);
    })
}
