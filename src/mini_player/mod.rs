mod cursor;
mod hotkeys;

use hotkeys::{Bindings, Hotkey, Hotkeys};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    window::{Fullscreen, ResizeDirection, Window},
};
use webview2_com::ContainsFullScreenElementChangedEventHandler;
use wry::{WebView, WebViewExtWindows};

const POLL_INTERVAL: Duration = Duration::from_millis(12);
const NORMAL_MIN: LogicalSize<u32> = LogicalSize::new(480, 540);
const MINI_MIN: LogicalSize<u32> = LogicalSize::new(320, 190);

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Command {
    Enter {
        bindings: Bindings,
        layout: Option<Layout>,
    },
    Fullscreen,
    #[serde(skip)]
    WebFullscreen(bool),
    Normal,
    Controls,
    Minimize,
    Maximize,
    Close,
    Drag,
    Resize,
}

impl Command {
    pub fn valid(&self) -> bool {
        match self {
            Self::Enter { bindings, .. } => bindings.valid(),
            _ => true,
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Layout {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

impl Layout {
    fn capture(window: &Window) -> Option<Self> {
        let position = window.outer_position().ok()?;
        let size = window.inner_size().to_logical::<u32>(window.scale_factor());
        Some(Self {
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
        })
    }

    fn apply(self, window: &Window) {
        let width = self.width.clamp(MINI_MIN.width, 760);
        let height = self.height.clamp(MINI_MIN.height, 535);
        window.set_inner_size(LogicalSize::new(width, height));
        if let Some(monitor) = window
            .current_monitor()
            .or_else(|| window.primary_monitor())
        {
            let origin = monitor.position();
            let screen = monitor.size();
            let pixels = LogicalSize::new(width, height).to_physical::<i32>(monitor.scale_factor());
            let right = origin.x + (screen.width as i32 - pixels.width).max(0);
            let bottom = origin.y + (screen.height as i32 - pixels.height).max(0);
            let default = self.x == i32::MAX;
            let x = if default {
                right.saturating_sub(24)
            } else {
                self.x
            };
            let y = if default { origin.y + 48 } else { self.y };
            window.set_outer_position(PhysicalPosition::new(
                x.clamp(origin.x, right),
                y.clamp(origin.y, bottom),
            ));
        }
    }
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            x: i32::MAX,
            y: 0,
            width: 430,
            height: 282,
        }
    }
}

struct NormalPlacement {
    position: Option<PhysicalPosition<i32>>,
    size: PhysicalSize<u32>,
    maximized: bool,
}

#[derive(Default)]
pub struct MiniPlayer {
    placement: Option<NormalPlacement>,
    hotkeys: Option<Hotkeys>,
    next_poll: Option<Instant>,
    native_fullscreen: bool,
    web_fullscreen: bool,
    fullscreen_pending: bool,
    locked: bool,
}

impl MiniPlayer {
    pub fn deadline(&self) -> Option<Instant> {
        self.next_poll
    }

    pub fn command(&mut self, command: Command, window: &Window, view: &WebView) {
        match command {
            Command::WebFullscreen(active) => self.web_fullscreen(active, window),
            Command::Enter { bindings, layout } if self.hotkeys.is_none() => {
                self.web_fullscreen(false, window);
                if self.native_fullscreen {
                    window.set_fullscreen(None);
                } else {
                    let maximized = window.is_maximized();
                    window.set_maximized(false);
                    self.placement = Some(NormalPlacement {
                        position: window.outer_position().ok(),
                        size: window.inner_size(),
                        maximized,
                    });
                }
                self.native_fullscreen = false;
                window.set_maximized(false);
                window.set_min_inner_size(Some(MINI_MIN));
                window.set_decorations(false);
                window.set_always_on_top(true);
                layout.unwrap_or_default().apply(window);
                self.hotkeys = Some(Hotkeys::new(bindings));
                self.next_poll = Some(Instant::now() + POLL_INTERVAL);
                self.state(view, "mini", None);
            }
            Command::Fullscreen if self.hotkeys.is_some() => {
                let layout = self.leave_mini(window);
                let monitor = window.current_monitor();
                window.set_fullscreen(Some(Fullscreen::Borderless(monitor)));
                window.set_always_on_top(true);
                self.native_fullscreen = true;
                self.state(view, "fullscreen", layout);
                window.set_focus();
            }
            Command::Normal if self.placement.is_some() => {
                let layout = if self.native_fullscreen {
                    window.set_fullscreen(None);
                    window.set_always_on_top(false);
                    self.native_fullscreen = false;
                    None
                } else {
                    self.leave_mini(window)
                };
                if let Some(original) = self.placement.take() {
                    window.set_decorations(false);
                    window.set_maximized(false);
                    window.set_inner_size(original.size);
                    if let Some(position) = original.position {
                        window.set_outer_position(position);
                    }
                    window.set_maximized(original.maximized);
                }
                self.state(view, "normal", layout);
            }
            Command::Controls if self.hotkeys.is_some() => {
                let locked = !self.locked;
                if cursor::set_locked(window, locked) {
                    self.locked = locked;
                    self.state(view, "mini", None);
                }
            }
            Command::Minimize => window.set_minimized(true),
            Command::Maximize if self.placement.is_none() && !self.web_fullscreen => {
                window.set_maximized(!window.is_maximized())
            }
            Command::Drag if !self.locked => {
                let _ = window.drag_window();
            }
            Command::Resize if !self.locked => {
                let _ = window.drag_resize_window(ResizeDirection::SouthEast);
            }
            _ => {}
        }
    }

    fn web_fullscreen(&mut self, active: bool, window: &Window) {
        if active && !self.web_fullscreen && !self.native_fullscreen && self.hotkeys.is_none() {
            window.set_fullscreen(Some(Fullscreen::Borderless(window.current_monitor())));
            self.web_fullscreen = true;
        } else if !active && std::mem::take(&mut self.web_fullscreen) {
            window.set_fullscreen(None);
        }
    }

    pub fn poll(&mut self, window: &Window, view: &WebView) {
        let now = Instant::now();
        if self.next_poll.is_none_or(|deadline| now < deadline) {
            return;
        }
        let Some(hotkeys) = self.hotkeys.as_mut() else {
            return;
        };
        if self.fullscreen_pending && !hotkeys.key_down(Hotkey::Fullscreen) {
            self.command(Command::Fullscreen, window, view);
            return;
        }
        let actions = hotkeys.poll(now);
        self.next_poll = Some(now + POLL_INTERVAL);
        for action in actions.into_iter().flatten() {
            match action {
                Hotkey::Fullscreen => {
                    // Keep the last key from entering the newly focused full-screen window.
                    self.fullscreen_pending = true;
                    break;
                }
                Hotkey::Pause => {
                    let _ =
                        view.evaluate_script("window.dispatchEvent(new Event('kadr-mini-pause'))");
                }
                Hotkey::Controls => self.command(Command::Controls, window, view),
            }
        }
    }

    fn leave_mini(&mut self, window: &Window) -> Option<Layout> {
        let layout = Layout::capture(window);
        self.hotkeys = None;
        self.next_poll = None;
        self.fullscreen_pending = false;
        if self.locked {
            let _ = window.set_ignore_cursor_events(false);
            window.set_focusable(true);
            self.locked = false;
        }
        window.set_always_on_top(false);
        window.set_min_inner_size(Some(NORMAL_MIN));
        layout
    }

    fn state(&self, view: &WebView, mode: &str, layout: Option<Layout>) {
        let state = serde_json::json!({ "mode": mode, "locked": self.locked, "layout": layout });
        let _ = view.evaluate_script(&format!(
            "window.dispatchEvent(new CustomEvent('kadr-mini-state', {{detail: {state}}}))"
        ));
    }
}

pub fn install_web_fullscreen(
    view: &WebView,
    desktop: tao::event_loop::EventLoopProxy<Command>,
) -> windows_core::Result<()> {
    // Registration and the event callback run on the WebView2 UI thread.
    unsafe {
        view.controller()
            .CoreWebView2()?
            .add_ContainsFullScreenElementChanged(
                &ContainsFullScreenElementChangedEventHandler::create(Box::new(
                    move |sender, _| {
                        if let Some(sender) = sender {
                            let mut active = Default::default();
                            sender.ContainsFullScreenElement(&mut active)?;
                            let _ = desktop.send_event(Command::WebFullscreen(active.as_bool()));
                        }
                        Ok(())
                    },
                )),
                &mut 0,
            )
    }
}
