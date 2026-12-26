//! Not Tauri. `src-tauri/src/page_pixels.rs` is included unchanged in the
//! prototype and names these three items for its command answer. This crate
//! has only them, so the prototype does not build the whole of Tauri.

pub type Result<T> = std::result::Result<T, std::convert::Infallible>;

pub mod ipc {
    pub enum InvokeResponseBody {
        Raw(Vec<u8>),
    }

    pub trait IpcResponse {
        fn body(self) -> crate::Result<InvokeResponseBody>;
    }
}
