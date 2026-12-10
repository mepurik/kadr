use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Playback {
    pub slug: String,
    pub episode: String,
    pub dubbing: String,
    pub video_id: u64,
    pub seconds: f64,
    pub playing: bool,
    pub rate: f64,
}

impl Playback {
    pub fn valid(&self) -> bool {
        crate::yummy::valid_slug(&self.slug)
            && !self.episode.is_empty()
            && self.episode.len() <= 100
            && !self.dubbing.is_empty()
            && self.dubbing.len() <= 180
            && self.video_id > 0
            && (0.0..=86_400.0).contains(&self.seconds)
            && (0.25..=2.0).contains(&self.rate)
    }
}

pub struct Clock {
    playback: Playback,
    updated: Instant,
}

impl Clock {
    pub fn new(playback: Playback) -> Self {
        Self {
            playback,
            updated: Instant::now(),
        }
    }

    pub fn snapshot(&self) -> Playback {
        let mut state = self.playback.clone();
        if state.playing {
            let elapsed = self
                .updated
                .elapsed()
                .min(Duration::from_secs(3))
                .as_secs_f64();
            state.seconds = (state.seconds + elapsed * state.rate).min(86_400.0);
        }
        state
    }
}
