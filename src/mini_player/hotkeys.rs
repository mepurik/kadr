use serde::Deserialize;
use std::time::{Duration, Instant};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;

#[derive(Clone, Copy, Deserialize)]
pub struct Binding {
    key: u8,
    taps: u8,
    interval: u16,
}

#[derive(Clone, Copy, Deserialize)]
pub struct Bindings {
    pub fullscreen: Binding,
    pub pause: Binding,
    pub controls: Binding,
}

impl Bindings {
    pub fn valid(self) -> bool {
        let [a, b, c] = [self.fullscreen, self.pause, self.controls];
        [a, b, c].into_iter().all(Binding::valid)
            && a.key != b.key
            && b.key != c.key
            && a.key != c.key
    }
}

impl Binding {
    fn valid(self) -> bool {
        matches!(self.key, 0x1b | 0x20 | 0x30..=0x39 | 0x41..=0x5a | 0x70..=0x7b)
            && (1..=4).contains(&self.taps)
            && (100..=1500).contains(&self.interval)
    }

    fn down(self) -> bool {
        // GetAsyncKeyState returns the current key state in the high bit.
        unsafe { GetAsyncKeyState(i32::from(self.key)) < 0 }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hotkey {
    Fullscreen,
    Pause,
    Controls,
}

pub struct Hotkeys {
    sequences: [(Hotkey, Sequence); 3],
}

impl Hotkeys {
    pub fn new(bindings: Bindings) -> Self {
        Self {
            sequences: [
                (Hotkey::Fullscreen, Sequence::new(bindings.fullscreen)),
                (Hotkey::Pause, Sequence::new(bindings.pause)),
                (Hotkey::Controls, Sequence::new(bindings.controls)),
            ],
        }
    }

    pub fn key_down(&self, action: Hotkey) -> bool {
        self.sequences
            .iter()
            .any(|(key, sequence)| *key == action && sequence.binding.down())
    }

    pub fn poll(&mut self, now: Instant) -> [Option<Hotkey>; 3] {
        self.sequences.each_mut().map(|(action, sequence)| {
            sequence
                .sample(sequence.binding.down(), now)
                .then_some(*action)
        })
    }
}

struct Sequence {
    binding: Binding,
    held: bool,
    last: Option<Instant>,
    count: u8,
}

impl Sequence {
    fn new(binding: Binding) -> Self {
        Self {
            binding,
            held: binding.down(),
            last: None,
            count: 0,
        }
    }

    fn sample(&mut self, held: bool, now: Instant) -> bool {
        let pressed = held && !self.held;
        self.held = held;
        if !pressed {
            return false;
        }
        let within_time = self.last.is_some_and(|last| {
            now.duration_since(last) <= Duration::from_millis(self.binding.interval.into())
        });
        self.count = if within_time { self.count + 1 } else { 1 };
        if self.count == self.binding.taps {
            self.last = None;
            self.count = 0;
            return true;
        }
        self.last = Some(now);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn double_escape_uses_inclusive_window_and_never_counts_a_hold() {
        let mut sequence = Sequence::new(Binding {
            key: 0x1b,
            taps: 2,
            interval: 500,
        });
        sequence.held = false;
        let start = Instant::now();
        assert!(!sequence.sample(true, start));
        assert!(!sequence.sample(true, start + Duration::from_millis(100)));
        assert!(!sequence.sample(false, start + Duration::from_millis(150)));
        assert!(sequence.sample(true, start + Duration::from_millis(500)));
        assert!(!sequence.sample(true, start + Duration::from_millis(501)));
    }

    #[test]
    fn triple_space_restarts_after_a_long_interval() {
        let mut sequence = Sequence::new(Binding {
            key: 0x20,
            taps: 3,
            interval: 400,
        });
        sequence.held = false;
        let start = Instant::now();
        let mut tap = |ms| {
            sequence.sample(false, start + Duration::from_millis(ms - 1));
            sequence.sample(true, start + Duration::from_millis(ms))
        };
        assert!(!tap(1));
        assert!(!tap(200));
        assert!(!tap(601));
        assert!(!tap(1001));
        assert!(tap(1380));
    }
}
