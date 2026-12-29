use std::{
    collections::{hash_map::Entry, HashMap},
    sync::{Arc, LazyLock, Mutex, MutexGuard},
};

type Entries<T> = HashMap<String, Arc<T>>;

/// Native observers keep their own handle. Releasing an ID only detaches it
/// from JS, so late callbacks cannot mutate the next task with that ID.
pub(crate) struct TaskRegistry<T>(LazyLock<Mutex<Entries<T>>>);

impl<T> TaskRegistry<T> {
    pub const fn new() -> Self {
        Self(LazyLock::new(Default::default))
    }

    fn entries(&self) -> MutexGuard<'_, Entries<T>> {
        self.0.lock().unwrap_or_else(|error| error.into_inner())
    }

    pub fn register(&self, id: String, state: T) -> Option<Arc<T>> {
        match self.entries().entry(id) {
            Entry::Vacant(entry) => Some(entry.insert(Arc::new(state)).clone()),
            Entry::Occupied(_) => None,
        }
    }

    pub fn get(&self, id: &str) -> Option<Arc<T>> {
        self.entries().get(id).cloned()
    }

    pub fn remove(&self, id: &str) -> Option<Arc<T>> {
        self.entries().remove(id)
    }
}
