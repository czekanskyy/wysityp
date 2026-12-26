//! The pictures of the visual rows, kept by their content. No Slint types.

use std::collections::HashMap;
use std::hash::Hash;

use cosmic_text::CacheKey;

/// A glyph of a row picture: which, where its origin is and in what colour.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Glyph {
    pub key: CacheKey,
    pub x: i32,
    pub y: i32,
    pub colour: [u8; 3],
}

/// A wave under `from..to`, with its top at `y`.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Wave {
    pub from: i32,
    pub to: i32,
    pub y: i32,
    pub colour: [u8; 3],
}

/// All that the picture of one visual row shows: the line number is among its
/// glyphs. Equal rows look the same and share a picture.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct Row {
    pub glyphs: Vec<Glyph>,
    pub waves: Vec<Wave>,
}

/// What happens to the model of the rows, at an index of the model as it is
/// after the changes before this one. `Set` and `Insert` take the new row of
/// that index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    Set(usize),
    Insert(usize),
    Remove(usize),
}

/// Turn the old rows into the new ones so that as many as can stay where they
/// are in the model: Slint keeps the upload of a picture only there. The rows
/// that stay are the longest common subsequence.
pub fn model_ops<K: PartialEq>(old: &[K], new: &[K]) -> Vec<Op> {
    let width = new.len() + 1;
    // `common[i * width + j]` is that length for `old[i..]` and `new[j..]`.
    let mut common = vec![0u32; (old.len() + 1) * width];
    for i in (0..old.len()).rev() {
        for j in (0..new.len()).rev() {
            common[i * width + j] = if old[i] == new[j] {
                common[(i + 1) * width + j + 1] + 1
            } else {
                common[(i + 1) * width + j].max(common[i * width + j + 1])
            };
        }
    }
    let mut ops = Vec::new();
    // `at` is the index in the model, which is also the index in `new`.
    let (mut i, mut j, mut at) = (0, 0, 0);
    while i < old.len() || j < new.len() {
        if i < old.len() && j < new.len() && old[i] == new[j] {
            (i, j, at) = (i + 1, j + 1, at + 1);
            continue;
        }
        // The rows up to the next pair that stays.
        let (from_old, from_new) = (i, j);
        while (i < old.len() || j < new.len())
            && !(i < old.len() && j < new.len() && old[i] == new[j])
        {
            if j == new.len()
                || (i < old.len() && common[(i + 1) * width + j] >= common[i * width + j + 1])
            {
                i += 1;
            } else {
                j += 1;
            }
        }
        let (gone, come) = (i - from_old, j - from_new);
        for _ in 0..gone.min(come) {
            ops.push(Op::Set(at));
            at += 1;
        }
        for _ in come..gone {
            ops.push(Op::Remove(at));
        }
        for _ in gone..come {
            ops.push(Op::Insert(at));
            at += 1;
        }
    }
    ops
}

/// A row on screen.
pub struct Held<P> {
    pub row: Row,
    pub top: i32,
    pub picture: P,
}

/// Bring the rows held to the new ones. Only a row that looks like none held
/// is drawn. Answers with the changes of the model, where a row that only
/// moved is set again with the same picture.
pub fn update<P: Clone>(
    held: &mut Vec<Held<P>>,
    rows: Vec<(Row, i32)>,
    mut draw: impl FnMut(&Row) -> P,
) -> Vec<Op> {
    let old: Vec<&Row> = held.iter().map(|held| &held.row).collect();
    let new: Vec<&Row> = rows.iter().map(|(row, _)| row).collect();
    let mut ops = model_ops(&old, &new);
    let mut pictures: HashMap<&Row, P> = held
        .iter()
        .map(|held| (&held.row, held.picture.clone()))
        .collect();
    let next: Vec<Held<P>> = rows
        .iter()
        .map(|(row, top)| Held {
            row: row.clone(),
            top: *top,
            picture: pictures.entry(row).or_insert_with(|| draw(row)).clone(),
        })
        .collect();
    drop(pictures);
    // Which old row each model row that stays held, to see whether it moved.
    let mut tops: Vec<Option<i32>> = held.iter().map(|held| Some(held.top)).collect();
    for op in &ops {
        match *op {
            Op::Set(at) => tops[at] = None,
            Op::Insert(at) => tops.insert(at, None),
            Op::Remove(at) => {
                tops.remove(at);
            }
        }
    }
    for (at, (before, now)) in tops.iter().zip(&next).enumerate() {
        if before.is_some_and(|top| top != now.top) {
            ops.push(Op::Set(at));
        }
    }
    *held = next;
    ops
}

/// Put a premultiplied pixel over another one.
pub fn over(target: &mut [u8], source: [u8; 4]) {
    let left = 255 - u32::from(source[3]);
    for (below, above) in target.iter_mut().zip(source) {
        let value = u32::from(above) + (u32::from(*below) * left + 127) / 255;
        *below = value.min(255) as u8;
    }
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
    fn a_picture_is_drawn_only_for_a_row_that_looks_new_and_a_moved_one_is_set_again() {
        let row = |x| Row {
            waves: vec![Wave {
                from: x,
                to: x + 1,
                y: 0,
                colour: [0, 0, 0],
            }],
            ..Row::default()
        };
        let mut held: Vec<Held<i32>> = Vec::new();
        let draw = |row: &Row| row.waves[0].from;
        let first = update(&mut held, vec![(row(1), 0), (row(2), 20)], draw);
        assert_eq!(first, [Op::Insert(0), Op::Insert(1)]);
        let mut drawn = Vec::new();
        // A row comes in between, and the last one moves down.
        let rows = vec![(row(1), 0), (row(3), 20), (row(2), 40)];
        let ops = update(&mut held, rows, |row| {
            drawn.push(row.waves[0].from);
            row.waves[0].from
        });
        assert_eq!(ops, [Op::Insert(1), Op::Set(2)]);
        assert_eq!(drawn, [3]);
        assert_eq!((held[2].picture, held[2].top), (2, 40));
    }

    #[test]
    fn a_half_transparent_pixel_is_blended_over_what_is_below() {
        // Premultiplied: half of the blue below shows through half of red.
        let mut below = [0, 0, 255, 255];
        over(&mut below, [128, 0, 0, 128]);
        assert_eq!(below, [128, 0, 127, 255]);
        let mut clear = [0, 0, 0, 0];
        over(&mut clear, [10, 20, 30, 40]);
        assert_eq!(clear, [10, 20, 30, 40]);
    }

    #[test]
    fn scrolling_by_one_row_takes_one_new_row() {
        assert_eq!(
            model_ops(&["a", "b", "c"], &["b", "c", "d"]),
            [Op::Remove(0), Op::Insert(2)]
        );
    }
}
