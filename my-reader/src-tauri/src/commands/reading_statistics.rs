use crate::error::AppError;
use crate::services::reading_statistics_service::ReadingStatisticsService;
use my_reader_core::models::ReadingStatistics;

my_reader_bindings::desktop_service! {
    "services/reading_statistics_service.rs";
    ReadingStatisticsService;
    context library;
    push add_reading_session_interval = add_session_interval_for_library;
    get_reading_statistics = get_reading_statistics_for_library;
}
