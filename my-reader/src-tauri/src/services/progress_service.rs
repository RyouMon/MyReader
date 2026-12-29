use crate::models::ReadingProgressDto;
pub use my_reader_core::models::ReadingPositionCandidate as ReadingPositionCandidateDto;
use my_reader_core::models::ReadingPositionCandidate;

pub struct ProgressService;

fn progress_dto(
    library_id: &str,
    value: my_reader_core::models::ReadingPosition,
) -> ReadingProgressDto {
    ReadingProgressDto {
        library_id: library_id.to_owned(),
        position: value,
    }
}

my_reader_bindings::shared_api!(service progress);
