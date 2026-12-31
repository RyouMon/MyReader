use crate::models::ReaderAnnotationDto;
use my_reader_core::models::ReaderAnnotation;

pub struct AnnotationService;

fn annotation_dto(library_id: &str, annotation: ReaderAnnotation) -> ReaderAnnotationDto {
    ReaderAnnotationDto {
        library_id: library_id.to_owned(),
        annotation,
    }
}

my_reader_bindings::shared_api!(service annotation);
