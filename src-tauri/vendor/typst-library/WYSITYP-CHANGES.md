# Changes in this copy

This is `typst-library` 0.15.1 as released on crates.io (Typst commit
`9dfd3a08500b7896045f907433cf7b4b02434fad`), under the Apache License 2.0 (see `LICENSE`, which the
released crate does not carry). WYSITyp uses it through `[patch.crates-io]` (spec 0027, D24).

One source file is changed, `src/model/figure.rs`: the search of a figure's body for the element
that gives the figure its kind is memoized with `comemo`. Without that, a `figure` with no `kind`
around a large drawing is searched again on every compile. What the search finds is the same.

Drop the copy once a Typst release has a fix.
