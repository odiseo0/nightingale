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
