const labels = {
  opening: "Пропустить опенинг",
  ending: "Пропустить эндинг",
};

export function skipRanges(skips, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  return Object.entries(labels).flatMap(([kind, label]) => {
    const { time, length } = skips?.[kind] ?? {};
    if (!Number.isFinite(time) || !Number.isFinite(length) || time < 0 || length <= 0) return [];
    const end = Math.min(time + length, duration);
    return end > time ? [{ kind, label, start: time, end }] : [];
  });
}

export function skipAt(ranges, seconds, skipped) {
  return ranges.find(range => seconds >= range.start && seconds < range.end && !skipped?.has(range.kind));
}
