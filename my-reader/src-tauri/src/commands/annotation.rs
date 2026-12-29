use crate::models::ReaderAnnotationDto;
use crate::services::annotation_service::AnnotationService;

my_reader_bindings::desktop_service! {
    "services/annotation_service.rs";
    AnnotationService;
    context library;
    list_reader_annotations = list_for_library;
    push add_reader_annotation = add_for_library;
    push update_reader_annotation = update_for_library;
    push delete_reader_annotation = delete_for_library;
}
