use std::time::SystemTime;

// Domain rules receive time through this port instead of reading the system clock
// directly (Master Plan §11.3).
pub trait Clock {
    fn now(&self) -> SystemTime;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> SystemTime {
        SystemTime::now()
    }
}

pub fn canonical_interval(starts: jiff::Timestamp, ends: jiff::Timestamp) -> (String, String) {
    if starts.subsec_nanosecond() == 0 && ends.subsec_nanosecond() == 0 {
        (starts.to_string(), ends.to_string())
    } else {
        let fmt = |ts: jiff::Timestamp| {
            let dt = ts.to_zoned(jiff::tz::TimeZone::UTC);
            format!(
                "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:09}Z",
                dt.year(),
                dt.month(),
                dt.day(),
                dt.hour(),
                dt.minute(),
                dt.second(),
                dt.subsec_nanosecond()
            )
        };
        (fmt(starts), fmt(ends))
    }
}

/// Converts a UTC/offset `jiff::Timestamp` to a civil `chrono::NaiveDate` in the
/// provided IANA timezone (falling back to UTC only when unknown/unset).
pub fn civil_date_in_tz(ts: jiff::Timestamp, time_zone: Option<&str>) -> chrono::NaiveDate {
    let tz = time_zone
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|name| jiff::tz::TimeZone::get(name).ok())
        .unwrap_or(jiff::tz::TimeZone::UTC);
    let zoned = ts.to_zoned(tz);
    chrono::NaiveDate::from_ymd_opt(zoned.year() as i32, zoned.month() as u32, zoned.day() as u32)
        .unwrap_or_else(|| chrono::Utc::now().date_naive())
}

/// Parses either a bare `YYYY-MM-DD` civil date or an RFC3339 timestamp and projects
/// it into the account's IANA timezone civil date (AUD-13).
pub fn civil_date_from_rfc3339_in_tz(
    raw: &str,
    time_zone: Option<&str>,
) -> Option<chrono::NaiveDate> {
    let trimmed = raw.trim();
    if trimmed.len() == 10 && let Ok(date) = chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return Some(date);
    }
    if let Ok(ts) = trimmed.parse::<jiff::Timestamp>() {
        return Some(civil_date_in_tz(ts, time_zone));
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed)
        && let Ok(ts) = jiff::Timestamp::from_second(dt.timestamp())
    {
        return Some(civil_date_in_tz(ts, time_zone));
    }
    trimmed
        .get(..10)
        .and_then(|prefix| chrono::NaiveDate::parse_from_str(prefix, "%Y-%m-%d").ok())
}

/// Returns today's civil date in the account's IANA timezone (AUD-12 / AUD-13 / AUD-36).
pub fn civil_today_in_tz(time_zone: Option<&str>) -> chrono::NaiveDate {
    civil_date_in_tz(jiff::Timestamp::now(), time_zone)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct FixedClock(SystemTime);

    impl Clock for FixedClock {
        fn now(&self) -> SystemTime {
            self.0
        }
    }

    #[test]
    fn port_returns_injected_time() {
        let instant = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_800_000_000);
        let clock = FixedClock(instant);

        assert_eq!(clock.now(), instant);
    }

    #[test]
    fn system_clock_reports_real_time() {
        let before = SystemTime::now();

        assert!(SystemClock.now() >= before);
    }
}
