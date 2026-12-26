//! The pictures of the visual rows, kept by their content. No Slint types.

/// What happens to the model of the rows, at an index of the model as it is
/// after the changes before this one. `Set` and `Insert` take the new row of
/// that index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    Set(usize),
    Insert(usize),
    Remove(usize),
}

pub fn model_ops<K: PartialEq>(_old: &[K], _new: &[K]) -> Vec<Op> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_changed_row_is_set() {
        assert_eq!(model_ops(&["a", "b", "c"], &["a", "B", "c"]), [Op::Set(1)]);
    }

    #[test]
    fn an_inserted_row_leaves_the_others_in_their_model_rows() {
        assert_eq!(
            model_ops(&["a", "b", "c"], &["a", "x", "b", "c"]),
            [Op::Insert(1)]
        );
    }

    #[test]
    fn a_removed_row_is_removed_from_the_model() {
        assert_eq!(model_ops(&["a", "b", "c"], &["a", "c"]), [Op::Remove(1)]);
    }

    #[test]
    fn a_row_that_wraps_and_pushes_the_last_one_out_keeps_the_rows_between() {
        assert_eq!(
            model_ops(&["a", "r", "c", "z"], &["a", "r1", "r2", "c"]),
            [Op::Set(1), Op::Insert(2), Op::Remove(4)]
        );
    }

    #[test]
    fn scrolling_by_one_row_takes_one_new_row() {
        assert_eq!(
            model_ops(&["a", "b", "c"], &["b", "c", "d"]),
            [Op::Remove(0), Op::Insert(2)]
        );
    }
}
