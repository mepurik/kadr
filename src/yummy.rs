use crate::catalog::{Details, Genre, Page, Scheduled, Skips, Title, Video};
use reqwest::Client;
use scraper::{Html, Selector};
use serde::Deserialize;
use std::time::Duration;
use url::Url;

pub const ORIGIN: &str = "https://old.yummy-ani.me";
const SEARCH_PAGE: usize = 24;

pub struct Yummy {
    client: Client,
    origin: Url,
}

impl Yummy {
    pub fn new() -> Result<Self, reqwest::Error> {
        let client = Client::builder()
            .https_only(true)
            .timeout(Duration::from_secs(12))
            .user_agent("Kadr/0.1 (desktop catalog reader)")
            .build()?;
        Ok(Self {
            client,
            origin: Url::parse(ORIGIN).expect("YummyAnime origin"),
        })
    }

    pub async fn lookup(&self, ids: &str) -> Result<Vec<Title>, String> {
        if ids.len() > 500
            || ids.split(',').count() > 50
            || !ids
                .split(',')
                .all(|s| s.parse::<u32>().is_ok_and(|n| n > 0))
        {
            return Err("Неизвестный список тайтлов.".into());
        }
        let rows: Vec<RemoteTitle> = self
            .get("/api/anime", &[("ids", ids), ("limit", "50")])
            .await?;
        Ok(rows.iter().map(|t| self.title(t)).collect())
    }

    pub async fn collection(
        &self,
        page: u32,
        collection: &str,
        genre: Option<u32>,
    ) -> Result<Page, String> {
        let offset = ((page - 1) * 40).to_string();
        let mut args = vec![
            ("offset", offset.as_str()),
            ("limit", "41"),
            ("sort_forward", "0"),
        ];
        match collection {
            "ongoing" => args.push(("status", "1")),
            "soon" => args.push(("status", "2")),
            "new" => {
                args.push(("status", "1"));
                args.push(("sort", "year"));
            }
            _ => {}
        }
        if collection != "new" {
            args.push(("sort", "views"));
        }
        let genre = genre.map(|id| id.to_string());
        if let Some(id) = &genre {
            args.push(("genres", id));
        }
        let rows: Vec<RemoteTitle> = self.get("/api/anime", &args).await?;
        Ok(Page {
            next: rows.len() > 40,
            titles: rows.iter().take(40).map(|t| self.title(t)).collect(),
        })
    }

    pub async fn catalog(&self, page: u32, genre: Option<&str>) -> Result<Page, String> {
        let path = genre.map_or_else(
            || "/catalog".into(),
            |genre| format!("/catalog/category/{genre}"),
        );
        let html = self
            .client
            .get(self.origin.join(&path).expect("catalog path"))
            .query(&[("page", page)])
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(network_error)?
            .text()
            .await
            .map_err(network_error)?;

        let document = Html::parse_document(&html);
        let link = selector(".anime-title[href]");
        let poster = selector("img[src]");
        let kind = selector(".anime-column-info > div:not(.icons-row)");
        let rating = selector(".main-rating");
        if document.select(&selector("h1")).next().is_none() {
            return Err("YummyAnime вернул страницу без каталога.".into());
        }

        let titles = document
            .select(&selector(".anime-column[data-anime-id]"))
            .filter_map(|card| {
                let link = card.select(&link).next()?;
                let slug = link.attr("href")?.strip_prefix("/catalog/item/")?;
                if !valid_slug(slug) {
                    return None;
                }

                Some(Title {
                    slug: slug.into(),
                    shiki: None,
                    video_id: None,
                    tags: vec![],
                    votes: 0,
                    state: None,
                    season: None,
                    name: node_text(link),
                    poster: card
                        .select(&poster)
                        .next()
                        .and_then(|image| self.https(image.attr("src")?)),
                    kind: card.select(&kind).next().map(node_text),
                    year: None,
                    rating: card
                        .select(&rating)
                        .next()
                        .and_then(|element| node_text(element).parse::<f64>().ok())
                        .filter(|r| *r > 0.0),
                })
            })
            .collect();
        let next = document
            .select(&selector(".pagination a[rel=next]"))
            .next()
            .is_some();
        Ok(Page { titles, next })
    }

    pub async fn search(&self, query: &str, page: u32, preview: bool) -> Result<Page, String> {
        let size = if preview { 6 } else { SEARCH_PAGE };
        let limit = (size + usize::from(!preview)).to_string();
        let offset = (if preview {
            0
        } else {
            (page as usize - 1) * size
        })
        .to_string();
        let mut results: Vec<RemoteTitle> = self
            .get(
                "/api/search",
                &[("q", query), ("limit", &limit), ("offset", &offset)],
            )
            .await?;
        let next = results.len() > size;
        results.truncate(size);
        Ok(Page {
            titles: results.iter().map(|t| self.title(t)).collect(),
            next,
        })
    }

    pub async fn genres(&self) -> Result<Vec<Genre>, String> {
        let response: RemoteGenres = self.get("/api/anime/genres", &[]).await?;
        Ok(response
            .genres
            .into_iter()
            .filter(|g| valid_slug(&g.href))
            .map(|g| Genre {
                id: Some(g.value),
                slug: g.href,
                name: g.title,
            })
            .collect())
    }

    pub async fn schedule(&self) -> Result<Vec<Scheduled>, String> {
        let response: Vec<RemoteTitle> = self.get("/api/anime/schedule", &[]).await?;
        Ok(response
            .into_iter()
            .map(|entry| Scheduled {
                previous: entry.episodes.as_ref().and_then(|e| e.prev_date),
                aired: entry.episodes.as_ref().and_then(|e| e.aired),
                next_date: entry
                    .episodes
                    .as_ref()
                    .and_then(|e| e.next_date)
                    .filter(|time| *time > 0),
                title: self.title(&entry),
            })
            .collect())
    }

    pub async fn details(&self, slug: &str) -> Result<Details, String> {
        let entry: RemoteTitle = self.get(&format!("/api/anime/{slug}"), &[]).await?;
        let id = entry
            .anime_id
            .ok_or("В карточке отсутствует идентификатор тайтла.")?;
        let related = entry
            .viewing_order
            .iter()
            .filter(|t| t.anime_url != entry.anime_url)
            .map(|t| self.title(t))
            .collect();
        let title = self.title(&entry);
        Ok(Details {
            id,
            description: entry.description.unwrap_or_default(),
            status: entry.anime_status.map(|s| s.title),
            frames: entry
                .random_screenshots
                .iter()
                .filter_map(|s| self.https(&s.sizes.full))
                .collect(),
            background: entry
                .random_screenshots
                .into_iter()
                .find_map(|s| self.https(&s.sizes.full)),
            genres: entry
                .genres
                .into_iter()
                .filter(|g| valid_slug(&g.alias))
                .map(|g| Genre {
                    id: g.id,
                    slug: g.alias,
                    name: g.title,
                })
                .collect(),
            related,
            episode_count: entry.episodes.and_then(|e| e.count),
            title,
        })
    }

    pub async fn videos(&self, id: u64) -> Result<Vec<Video>, String> {
        let response: Vec<RemoteVideo> = self.get(&format!("/api/anime/{id}/videos"), &[]).await?;
        Ok(response
            .into_iter()
            .filter_map(|video| {
                let url = self.https(video.iframe_url.as_deref()?)?;
                let episode = video.number.trim();
                if episode.is_empty() {
                    return None;
                }

                Some(Video {
                    id: video.video_id,
                    episode: episode.into(),
                    dubbing: video
                        .data
                        .dubbing
                        .filter(|name| !name.trim().is_empty())
                        .unwrap_or_else(|| "Без названия".into()),
                    provider: video.data.player.trim_start_matches("Плеер ").into(),
                    url,
                    skips: video.skips,
                })
            })
            .collect())
    }

    async fn get<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        args: &[(&str, &str)],
    ) -> Result<T, String> {
        let response = self
            .client
            .get(self.origin.join(path).expect("YummyAnime path"))
            .query(args)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(network_error)?;
        response
            .json::<Envelope<T>>()
            .await
            .map(|envelope| envelope.response)
            .map_err(network_error)
    }

    fn title(&self, title: &RemoteTitle) -> Title {
        Title {
            slug: title.anime_url.clone(),
            shiki: title
                .remote_ids
                .as_ref()
                .and_then(|ids| ids.shikimori_id)
                .filter(|id| *id > 0),
            video_id: title.anime_id,
            season: title.season,
            tags: title.genres.iter().map(|g| g.title.clone()).collect(),
            votes: match &title.rating {
                Some(RemoteRating::Average { counters, .. }) => *counters,
                _ => 0,
            },
            state: title.anime_status.as_ref().and_then(|s| s.alias.clone()),
            name: title.title.clone(),
            poster: title.poster.as_ref().and_then(|p| {
                [&p.medium, &p.big, &p.fullsize]
                    .into_iter()
                    .flatten()
                    .find_map(|src| self.https(src))
            }),
            kind: title.kind.as_ref().and_then(|kind| kind.name.clone()),
            year: title.year.filter(|year| *year != 0),
            rating: title
                .rating
                .as_ref()
                .map(|r| match r {
                    RemoteRating::Number(number) => *number,
                    RemoteRating::Average {
                        average,
                        shikimori_rating,
                        ..
                    } => shikimori_rating.filter(|v| *v > 0.0).unwrap_or(*average),
                })
                .filter(|r| *r > 0.0),
        }
    }

    fn https(&self, input: &str) -> Option<String> {
        let url = self.origin.join(input.trim()).ok()?;
        (url.scheme() == "https"
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none())
        .then(|| url.into())
    }
}

pub fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 200
        && slug
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

fn node_text(element: scraper::ElementRef<'_>) -> String {
    element.text().collect::<String>().trim().to_owned()
}

fn selector(value: &str) -> Selector {
    Selector::parse(value).expect("YummyAnime HTML selector")
}

fn network_error(error: reqwest::Error) -> String {
    match error.status() {
        Some(code) => format!("YummyAnime вернул ошибку HTTP {}.", code.as_u16()),
        None if error.is_timeout() => "YummyAnime не ответил вовремя. Повторите запрос.".into(),
        None if error.is_decode() => "YummyAnime вернул данные в неизвестном формате.".into(),
        None => "Не удалось подключиться к YummyAnime. Проверьте соединение.".into(),
    }
}

#[derive(Deserialize)]
struct Envelope<T> {
    response: T,
}

#[derive(Deserialize)]
struct RemoteIds {
    shikimori_id: Option<u64>,
}
#[derive(Deserialize)]
struct RemoteTitle {
    remote_ids: Option<RemoteIds>,
    season: Option<u8>,
    anime_id: Option<u64>,
    anime_url: String,
    title: String,
    poster: Option<RemotePoster>,
    #[serde(rename = "type")]
    kind: Option<RemoteKind>,
    year: Option<u16>,
    rating: Option<RemoteRating>,
    description: Option<String>,
    anime_status: Option<RemoteStatus>,
    episodes: Option<RemoteEpisodes>,
    #[serde(default)]
    genres: Vec<RemoteGenre>,
    #[serde(default)]
    viewing_order: Vec<RemoteTitle>,
    #[serde(default)]
    random_screenshots: Vec<RemoteScreenshot>,
}

#[derive(Deserialize)]
struct RemotePoster {
    medium: Option<String>,
    big: Option<String>,
    fullsize: Option<String>,
}

#[derive(Deserialize)]
struct RemoteKind {
    name: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RemoteRating {
    Number(f64),
    Average {
        average: f64,
        #[serde(default)]
        counters: u64,
        #[serde(default)]
        shikimori_rating: Option<f64>,
    },
}

#[derive(Deserialize)]
struct RemoteStatus {
    alias: Option<String>,
    title: String,
}

#[derive(Deserialize)]
struct RemoteEpisodes {
    prev_date: Option<i64>,
    count: Option<u32>,
    aired: Option<u32>,
    next_date: Option<i64>,
}

#[derive(Deserialize)]
struct RemoteGenre {
    id: Option<u32>,
    title: String,
    alias: String,
}

#[derive(Deserialize)]
struct RemoteGenres {
    genres: Vec<GenreEntry>,
}

#[derive(Deserialize)]
struct GenreEntry {
    value: u32,
    title: String,
    href: String,
}

#[derive(Deserialize)]
struct RemoteScreenshot {
    sizes: ScreenshotSizes,
}

#[derive(Deserialize)]
struct ScreenshotSizes {
    full: String,
}

#[derive(Deserialize)]
struct RemoteVideo {
    video_id: u64,
    number: String,
    iframe_url: Option<String>,
    skips: Option<Skips>,
    data: VideoData,
}

#[derive(Deserialize)]
struct VideoData {
    player: String,
    dubbing: Option<String>,
}
