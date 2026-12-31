use std::{
    collections::{hash_map::Entry, HashMap},
    sync::{Arc, LazyLock, Mutex, MutexGuard},
};

use crate::CoreFfiError;

/// Observers cannot return errors. Hide an invalid snapshot from polling and
/// propagate the first conversion error when the owning task completes.
pub(crate) struct TaskSnapshot<T>(Mutex<Option<Result<T, CoreFfiError>>>);

impl<T: Clone> TaskSnapshot<T> {
    pub fn new(initial: Option<T>) -> Self {
        Self(Mutex::new(initial.map(Ok)))
    }

    fn lock(&self) -> MutexGuard<'_, Option<Result<T, CoreFfiError>>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn publish(&self, value: Result<T, CoreFfiError>) {
        let mut state = self.lock();
        if !matches!(*state, Some(Err(_))) {
            *state = Some(value);
        }
    }

    pub fn read(&self) -> Option<T> {
        self.lock().as_ref()?.as_ref().ok().cloned()
    }

    pub fn update(&self, change: impl FnOnce(&mut T)) {
        if let Some(Ok(value)) = self.lock().as_mut() {
            change(value);
        }
    }

    pub fn check(&self) -> Result<(), CoreFfiError> {
        if let Some(Err(error)) = self.lock().take_if(|state| state.is_err()) {
            return Err(error);
        }
        Ok(())
    }
}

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
