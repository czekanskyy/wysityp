//! Median, 95th percentile and maximum, as the latency report of spec 0027
//! takes them.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Spread {
    pub median: f64,
    pub p95: f64,
    pub max: f64,
}

/// Nearest rank: the value at position `ceil(part * count)`, counted from 1.
pub fn spread(values: &[f64]) -> Spread {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let rank = |part: f64| {
        let at = (sorted.len() as f64 * part).ceil() as usize;
        sorted.get(at.max(1) - 1).copied().unwrap_or(0.0)
    };
    Spread {
        median: rank(0.5),
        p95: rank(0.95),
        max: rank(1.0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentiles_are_nearest_rank() {
        // 1 to 30 out of order: rank 15 and rank ceil(28.5) = 29.
        let values: Vec<f64> = (1..=30).rev().map(f64::from).collect();
        assert_eq!(
            spread(&values),
            Spread {
                median: 15.0,
                p95: 29.0,
                max: 30.0
            }
        );
    }

    #[test]
    fn one_value_is_every_percentile_and_none_is_zero() {
        assert_eq!(spread(&[7.0]).median, 7.0);
        assert_eq!(spread(&[7.0]).p95, 7.0);
        assert_eq!(spread(&[]).max, 0.0);
    }
}
