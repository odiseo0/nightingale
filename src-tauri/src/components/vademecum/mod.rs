//! Online, read-only reader of the Venezuelan vademecum. This component owns
//! typed response models and the four contracted GET reads. It has no local
//! persistence, no Outbox/sync presence, no clinical effect and no UI.
pub mod adapters;
pub mod application;
pub mod domain;
