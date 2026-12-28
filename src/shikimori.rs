use serde_json::{Value, json};
use std::time::Duration;
use std::time::Instant;
use tokio::sync::Mutex;

static NEXT: Mutex<Option<Instant>> = Mutex::const_new(None);

fn valid(ids: &str) -> bool {
    ids.len() <= 500
        && ids.split(',').count() <= 50
        && ids.split(',').all(|id| {
            id.bytes().all(|b| b.is_ascii_digit()) && id.parse::<u32>().is_ok_and(|n| n > 0)
        })
}

pub async fn titles(ids: &str, cast: bool) -> Result<Value, String> {
    if !valid(ids) || (cast && ids.contains(',')) {
        return Err("Некорректный список тайтлов.".into());
    }
    let mut next = NEXT.lock().await;
    if let Some(deadline) = *next {
        if deadline > Instant::now() + Duration::from_secs(2) {
            return Ok(json!([]));
        }
        tokio::time::sleep_until(deadline.into()).await;
    }
    let failure = "Нет ответа от Shikimori.";
    static CLIENT: std::sync::OnceLock<Result<reqwest::Client, reqwest::Error>> =
        std::sync::OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!(
                    "Kadr/",
                    env!("CARGO_PKG_VERSION"),
                    " (github.com/mepurik/kadr)"
                ))
                .https_only(true)
                .timeout(Duration::from_secs(4))
                .build()
        })
        .as_ref()
        .map_err(|_| failure)?;
    let query = if cast {
        r#"query Cast($ids:String!){animes(ids:$ids,limit:1){id characterRoles{rolesEn character{russian name poster{originalUrl}}}}}"#
    } else {
        r#"query Cards($ids:String!){animes(ids:$ids,limit:50){id url russian score poster{originalUrl} genres{russian} scoresStats{count} description screenshots{originalUrl} nextEpisodeAt}}"#
    };
    let result = async {
        let body = client
            .post("https://shikimori.io/api/graphql")
            .json(&json!({"query":query,"variables":{"ids":ids}}))
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json::<Value>()
            .await
            .ok()?;
        body.pointer("/data/animes")
            .filter(|v| v.is_array())
            .cloned()
    }
    .await;
    *next = Some(
        Instant::now()
            + if result.is_some() {
                Duration::from_millis(700)
            } else {
                Duration::from_secs(90)
            },
    );
    result.ok_or_else(|| failure.into())
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_bounded_id_lists() {
        assert!(super::valid("20,21"));
        for bad in ["", "0", "2,,3", "1,abc", "-9", &"1,".repeat(51)] {
            assert!(!super::valid(bad));
        }
    }
}
