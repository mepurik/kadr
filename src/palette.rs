use serde::Serialize;

const MAX_PIXELS: usize = 24 * 24;

#[derive(Debug, PartialEq, Serialize)]
pub struct Palette {
    canvas: String,
    surface: String,
    raised: String,
    line: String,
    text: String,
    muted: String,
    accent: String,
    ink: String,
}

impl Palette {
    // YAM's automatic palette uses narrow ranges for dark surfaces and a
    // wider one for the highlight, keeping foreground contrast predictable.
    fn from_tint(tint: [u8; 3]) -> Self {
        let shade = |floor: u16, spread: u16| {
            let [r, g, b] = tint.map(|v| floor + u16::from(v) * spread / 255);
            format!("#{r:02x}{g:02x}{b:02x}")
        };
        Self {
            canvas: shade(14, 10),
            surface: shade(25, 16),
            raised: shade(45, 16),
            line: shade(60, 24),
            text: shade(237, 11),
            muted: shade(196, 15),
            accent: shade(186, 69),
            ink: shade(14, 0),
        }
    }

    pub fn from_rgba(bytes: &[u8]) -> Option<Self> {
        let (pixels, remainder) = bytes.as_chunks::<4>();
        if pixels.is_empty() || pixels.len() > MAX_PIXELS || !remainder.is_empty() {
            return None;
        }
        let mut total = 0_u64;
        let mut average = [0_u64; 3];
        let mut hue = [0_u64; 3];
        for pixel in pixels {
            let alpha = u64::from(pixel[3]);
            if alpha == 0 {
                continue;
            }
            total += alpha;
            let low = pixel[0].min(pixel[1]).min(pixel[2]);
            let high = pixel[0].max(pixel[1]).max(pixel[2]);
            for i in 0..3 {
                average[i] += alpha * u64::from(pixel[i]);
                if high >= 24 && low <= 225 {
                    hue[i] += alpha * u64::from(high - low) * u64::from(pixel[i] - low);
                }
            }
        }
        if total == 0 {
            return None;
        }
        let base = *hue.iter().min()?;
        let range = *hue.iter().max()? - base;
        let tint = if range > total {
            hue.map(|v| ((v - base) * 255 / range) as u8)
        } else {
            average.map(|v| (v / total) as u8)
        };
        Some(Self::from_tint(tint))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neutral_and_transparent_pixels_do_not_drown_out_the_accent() {
        let mut sample = [255; MAX_PIXELS * 4];
        sample[..8].copy_from_slice(&[0, 0, 255, 0, 200, 100, 0, 255]);
        let colors = Palette::from_rgba(&sample).unwrap();
        assert_eq!(colors, Palette::from_tint([255, 127, 0]));
        assert_eq!(colors.accent, "#ffdcba");
        assert_eq!(colors.surface, "#292019");
    }

    #[test]
    fn grey_images_use_alpha_weighted_luminance() {
        assert_eq!(
            Palette::from_rgba(&[0, 0, 0, 85, 200, 200, 200, 255]),
            Some(Palette::from_tint([150; 3]))
        );
        assert_eq!(
            Palette::from_rgba(&[10, 0, 0, 255]),
            Some(Palette::from_tint([10, 0, 0]))
        );
    }

    #[test]
    fn rejects_empty_transparent_or_invalid_samples() {
        for bytes in [
            &[][..],
            &[1, 2, 3],
            &[255, 10, 10, 0],
            &[127; MAX_PIXELS * 4 + 4],
        ] {
            assert_eq!(Palette::from_rgba(bytes), None);
        }
    }

    #[test]
    fn readable_for_dark_light_and_saturated_photos() {
        fn luminance(hex: &str) -> f64 {
            [0.2126, 0.7152, 0.0722]
                .into_iter()
                .enumerate()
                .map(|(i, w)| {
                    let start = 1 + 2 * i;
                    let c =
                        f64::from(u8::from_str_radix(&hex[start..start + 2], 16).unwrap()) / 255.;
                    w * if c <= 0.04045 {
                        c / 12.92
                    } else {
                        ((c + 0.055) / 1.055).powf(2.4)
                    }
                })
                .sum()
        }
        for r in [0, 127, 255] {
            for g in [0, 127, 255] {
                for b in [0, 127, 255] {
                    let p = Palette::from_tint([r, g, b]);
                    for (light, dark) in [
                        (&p.text, &p.raised),
                        (&p.muted, &p.surface),
                        (&p.accent, &p.ink),
                    ] {
                        assert!((luminance(light) + 0.05) / (luminance(dark) + 0.05) >= 4.5);
                    }
                }
            }
        }
    }
}
