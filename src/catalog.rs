use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct Title {
    pub slug: String,
    pub shiki: Option<u64>,
    pub video_id: Option<u64>,
    pub tags: Vec<String>,
    pub votes: u64,
    pub state: Option<String>,
    pub season: Option<u8>,
    pub name: String,
    pub poster: Option<String>,
    pub kind: Option<String>,
    pub year: Option<u16>,
    pub rating: Option<f64>,
}

#[derive(Serialize)]
pub struct Page {
    pub titles: Vec<Title>,
    pub next: bool,
}

#[derive(Serialize)]
pub struct Genre {
    pub id: Option<u32>,
    pub slug: String,
    pub name: String,
}

#[derive(Serialize)]
pub struct Details {
    pub id: u64,
    pub title: Title,
    pub description: String,
    pub status: Option<String>,
    pub background: Option<String>,
    pub frames: Vec<String>,
    pub genres: Vec<Genre>,
    pub related: Vec<Title>,
    pub episode_count: Option<u32>,
}

#[derive(Serialize)]
pub struct Scheduled {
    pub title: Title,
    pub previous: Option<i64>,
    pub aired: Option<u32>,
    pub next_date: Option<i64>,
}

#[derive(Serialize)]
pub struct Video {
    pub id: u64,
    pub episode: String,
    pub dubbing: String,
    pub provider: String,
    pub url: String,
    pub skips: Option<Skips>,
}

#[derive(serde::Deserialize, Serialize)]
pub struct Skips {
    pub opening: Option<Skip>,
    pub ending: Option<Skip>,
}

#[derive(serde::Deserialize, Serialize)]
pub struct Skip {
    pub time: f64,
    pub length: f64,
}
