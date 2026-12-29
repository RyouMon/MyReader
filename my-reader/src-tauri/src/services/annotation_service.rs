use crate::models::ReaderAnnotationDto;
use my_reader_core::models::ReaderAnnotation;

pub struct AnnotationService;

fn annotation_dto(library_id: &str, annotation: ReaderAnnotation) -> ReaderAnnotationDto {
    ReaderAnnotationDto {
        library_id: library_id.to_owned(),
        annotation,
    }
}

my_reader_bindings::desktop_library! {
    "services/reading.rs";
    my_reader_core::api::reading::ReadingService;
    impl AnnotationService;
    project ReaderAnnotation => ReaderAnnotationDto, annotation_dto;
    list_for_library = list_reader_annotations;
    add_for_library = add_reader_annotation;
    update_for_library = update_reader_annotation;
    delete_for_library = remove_reader_annotation;
}
