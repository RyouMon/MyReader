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

my_reader_bindings::desktop_library! {
    "services/reading.rs";
    my_reader_core::api::reading::ReadingService;
    impl ProgressService;
    project ReadingPosition => ReadingProgressDto, progress_dto;
    get_reading_progress_for_library = get_reading_position;
    list_reading_progress_for_library = list_reading_positions;
    set_reading_progress_for_library = set_reading_position;
    list_reading_position_candidates_for_library = list_reading_position_candidates;
}
