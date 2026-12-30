use crate::yummy::{Yummy, valid_slug};
use serde::Serialize;
use wry::http::{Request, Response};

const POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https:; frame-src https:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

pub async fn serve(
    request: Request<Vec<u8>>,
    provider: &Yummy,
    rooms: &crate::watch::Rooms,
    desktop: &tao::event_loop::EventLoopProxy<crate::mini_player::Command>,
    updater: &std::sync::Arc<crate::update::Updater>,
) -> Response<Vec<u8>> {
    if request.uri().host() == Some("localhost") && request.uri().path() == "/api/palette" {
        if !local_post(&request, "application/octet-stream") {
            return error(403, "Этот маршрут доступен из окна «Кадра».");
        }
        return data(Ok(crate::palette::Palette::from_rgba(request.body())));
    }
    if request.uri().host() == Some("localhost") && request.uri().path() == "/api/watch" {
        return watch_request(request, rooms).await;
    }
    if request.uri().host() == Some("localhost") && request.uri().path() == "/api/mini-player" {
        return mini_request(request, desktop);
    }
    if request.uri().host() == Some("localhost") && request.uri().path() == "/api/update" {
        return update_request(request, updater).await;
    }
    if request.uri().host() != Some("localhost") || request.method() != "GET" {
        return error(404, "Страница не найдена.");
    }
    let path = request.uri().path();
    let query = url::form_urlencoded::parse(request.uri().query().unwrap_or("").as_bytes())
        .collect::<std::collections::HashMap<_, _>>();
    let page = query
        .get("page")
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(1)
        .clamp(1, 2000);

    match path {
        "/" => asset(
            "text/html; charset=utf-8",
            include_bytes!("../ui/index.html"),
        ),
        "/kadr-logo.svg" => asset("image/svg+xml", include_bytes!("../assets/kadr-logo.svg")),
        "/geometry.svg" => asset("image/svg+xml", include_bytes!("../assets/geometry.svg")),
        "/palette.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/palette.js"),
        ),
        "/palette-editor.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/palette-editor.js"),
        ),
        "/appearance.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/appearance.js"),
        ),
        "/wallpaper.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/wallpaper.js"),
        ),
        "/home-layout.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/home-layout.js"),
        ),
        "/card-actions.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/card-actions.js"),
        ),
        "/resume.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/resume.js"),
        ),
        "/polish.css" => asset(
            "text/css; charset=utf-8",
            include_bytes!("../ui/polish.css"),
        ),
        "/waves.svg" => asset("image/svg+xml", include_bytes!("../assets/waves.svg")),
        "/sakura.svg" => asset("image/svg+xml", include_bytes!("../assets/sakura.svg")),
        "/stars.svg" => asset("image/svg+xml", include_bytes!("../assets/stars.svg")),
        "/style.css" => asset("text/css; charset=utf-8", include_bytes!("../ui/style.css")),
        "/app.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/app.js"),
        ),
        "/player.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/player.js"),
        ),
        "/view.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/view.js"),
        ),
        "/title.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/title.js"),
        ),
        "/library.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/library.js"),
        ),
        "/embedded-playback.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/embedded-playback.js"),
        ),
        "/personalization.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/personalization.js"),
        ),
        "/watch-room.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/watch-room.js"),
        ),
        "/upscale.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/upscale.js"),
        ),
        "/transport.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/transport.js"),
        ),
        "/skip-ranges.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/skip-ranges.js"),
        ),
        "/mini-window.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/mini-window.js"),
        ),
        "/mini-bindings.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/mini-bindings.js"),
        ),
        "/updates.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/updates.js"),
        ),
        "/cinema.css" => asset(
            "text/css; charset=utf-8",
            include_bytes!("../ui/cinema.css"),
        ),
        "/cinema.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/cinema.js"),
        ),
        "/discovery.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/discovery.js"),
        ),
        "/filters.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/filters.js"),
        ),
        "/metadata.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/metadata.js"),
        ),
        "/shelf.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/shelf.js"),
        ),
        "/api/lookup" => data(
            provider
                .lookup(query.get("ids").map_or("", |s| s.as_ref()))
                .await,
        ),
        "/api/shiki" => data(
            crate::shikimori::titles(
                query.get("ids").map_or("", |s| s.as_ref()),
                query.contains_key("cast"),
            )
            .await,
        ),
        "/api/collection" => data(
            provider
                .collection(
                    page,
                    query.get("list").map_or("", |s| s.as_ref()),
                    query.get("genre").and_then(|s| s.parse().ok()),
                )
                .await,
        ),
        "/api/catalog" => {
            let genre = query
                .get("genre")
                .map(|value| value.as_ref())
                .filter(|value| !value.is_empty());
            if genre.is_some_and(|name| !valid_slug(name)) {
                return error(400, "Неизвестный жанр.");
            }
            data(provider.catalog(page, genre).await)
        }
        "/search.js" => asset(
            "text/javascript; charset=utf-8",
            include_bytes!("../ui/search.js"),
        ),
        "/api/search" => {
            let term = query.get("q").map_or("", |value| value.trim());
            if term.is_empty() || term.chars().count() > 160 {
                return error(400, "Введите от 1 до 160 символов.");
            }
            let preview = query.get("preview").is_some_and(|value| value == "1");
            data(provider.search(term, page, preview).await)
        }
        "/api/genres" => data(provider.genres().await),
        "/api/schedule" => data(provider.schedule().await),
        path if path.starts_with("/api/title/") => {
            let slug = &path["/api/title/".len()..];
            if !valid_slug(slug) {
                return error(400, "Неверная ссылка на тайтл.");
            }
            data(provider.details(slug).await)
        }
        path if path.starts_with("/api/videos/") => {
            let Ok(id) = path["/api/videos/".len()..].parse() else {
                return error(400, "Неверный идентификатор тайтла.");
            };
            data(provider.videos(id).await)
        }
        _ => error(404, "Страница не найдена."),
    }
}

fn asset(kind: &str, body: &[u8]) -> Response<Vec<u8>> {
    response(200, kind, body.to_vec())
}

fn data(value: Result<impl Serialize, String>) -> Response<Vec<u8>> {
    match value {
        Ok(value) => match serde_json::to_vec(&value) {
            Ok(bytes) => response(200, "application/json", bytes),
            Err(_) => error(500, "Ошибка обработки данных."),
        },
        Err(message) => error(502, &message),
    }
}

fn error(status: u16, message: &str) -> Response<Vec<u8>> {
    response(
        status,
        "application/json",
        serde_json::json!({ "message": message })
            .to_string()
            .into_bytes(),
    )
}

fn response(status: u16, kind: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Content-Type", kind)
        .header("Content-Security-Policy", POLICY)
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "strict-origin-when-cross-origin")
        .header("Cache-Control", "no-store")
        .body(body)
        .expect("static response headers")
}

async fn watch_request(
    request: Request<Vec<u8>>,
    rooms: &crate::watch::Rooms,
) -> Response<Vec<u8>> {
    if !local_json_post(&request) {
        return error(403, "Этот маршрут доступен из окна «Кадра».");
    }
    if request.body().len() > 4096 {
        return error(413, "Слишком большой запрос.");
    }
    match serde_json::from_slice(request.body()) {
        Ok(command) => match rooms.execute(command).await {
            Ok(state) => data(Ok(state)),
            Err(message) => error(400, &message),
        },
        Err(_) => error(400, "Неизвестная команда комнаты."),
    }
}

fn local_json_post(request: &Request<Vec<u8>>) -> bool {
    local_post(request, "application/json")
}

fn local_post(request: &Request<Vec<u8>>, content_type: &str) -> bool {
    let headers = request.headers();
    request.method() == "POST"
        && headers
            .get("origin")
            .is_some_and(|value| value == "https://kadr.localhost")
        && headers
            .get("content-type")
            .is_some_and(|value| value == content_type)
}

fn mini_request(
    request: Request<Vec<u8>>,
    desktop: &tao::event_loop::EventLoopProxy<crate::mini_player::Command>,
) -> Response<Vec<u8>> {
    if !local_json_post(&request) {
        return error(403, "Этот маршрут доступен из окна «Кадра».");
    }
    if request.body().len() > 1024 {
        return error(413, "Слишком большой запрос.");
    }
    let Ok(command) = serde_json::from_slice::<crate::mini_player::Command>(request.body()) else {
        return error(400, "Неизвестная команда мини-плеера.");
    };
    if !command.valid() {
        return error(
            400,
            "Для команд мини-плеера нужны разные клавиши и допустимые интервалы.",
        );
    }
    if desktop.send_event(command).is_err() {
        return error(503, "Окно приложения закрывается.");
    }
    data(Ok(true))
}

async fn update_request(
    request: Request<Vec<u8>>,
    updater: &std::sync::Arc<crate::update::Updater>,
) -> Response<Vec<u8>> {
    if !local_json_post(&request) {
        return error(403, "Этот маршрут доступен из окна «Кадра».");
    }
    if request.body().len() > 256 {
        return error(413, "Слишком большой запрос.");
    }
    match serde_json::from_slice(request.body()) {
        Ok(command) => data(Ok(updater.execute(command).await)),
        Err(_) => error(400, "Неизвестная команда обновления."),
    }
}
