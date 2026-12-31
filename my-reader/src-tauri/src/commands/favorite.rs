use crate::error::AppError;
use crate::services::favorite_book_service::FavoriteBookService;

my_reader_bindings::shared_api!(desktop favorite);

my_reader_bindings::desktop_service! {
    "services/favorite_book_service.rs";
    FavoriteBookService;
    context library;
    push add_favorite_book = add_favorite_book_for_library;
    push remove_favorite_book = remove_favorite_book_for_library;
}
