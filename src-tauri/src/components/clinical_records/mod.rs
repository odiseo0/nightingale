pub mod adapters;
pub mod application;
pub mod domain;
mod stage_one;
mod stage_two;
pub use stage_one::{NewAllergy, NewCondition, ReviewInput, SexAtBirthInput};
pub use stage_two::{
    EncounterLink, HistoryPage, HistoryReference, LastVisit, NewAntecedent, NewEncounter,
    NewImmunization, NewMeasurement, NewNote,
};
