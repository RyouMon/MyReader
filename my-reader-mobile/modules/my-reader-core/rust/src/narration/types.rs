use super::NarrationVoice;
use crate::CoreFfiError;
pub use core::{CharacterImportCandidate, CharacterSource, NarrationMergePlan};
use my_reader_core::models as core;
#[derive(Debug, Clone, uniffi::Record)]
pub struct BookCharacter {
    pub id: String,
    pub name: String,
    pub nicknames: Vec<String>,
    pub description: String,
    pub archetype: Option<String>,
    pub voice: Option<NarrationVoice>,
    pub instructions: String,
    pub source: Option<CharacterSource>,
}
impl From<core::BookCharacter> for BookCharacter {
    fn from(value: core::BookCharacter) -> Self {
        Self {
            id: value.id,
            name: value.name,
            nicknames: value.nicknames,
            description: value.description,
            archetype: value.archetype.map(|value| value.as_str().into()),
            voice: value.voice.map(Into::into),
            instructions: value.instructions,
            source: value.source,
        }
    }
}
impl TryFrom<BookCharacter> for core::BookCharacter {
    type Error = CoreFfiError;
    fn try_from(value: BookCharacter) -> Result<Self, Self::Error> {
        Ok(Self {
            id: value.id,
            name: value.name,
            nicknames: value.nicknames,
            description: value.description,
            archetype: value
                .archetype
                .as_deref()
                .map(str::trim)
                .filter(|raw| !raw.is_empty())
                .map(|raw| {
                    core::VoiceArchetype::parse(raw)
                        .ok_or_else(|| CoreFfiError::Config("NARRATION_CHARACTER_INVALID".into()))
                })
                .transpose()?,
            voice: value.voice.map(TryInto::try_into).transpose()?,
            instructions: value.instructions,
            source: value.source,
        })
    }
}

my_reader_bindings::mobile_records! {
    "models/narration.rs";
    map TtsVoiceRef => NarrationVoice;
    both BookNarrationSettings;
    both NarrationRequest;
    both CharacterImportRequest;
    both NarrationSpeech;
    output NarrationPlanEntry;
    both NarrationMergeSource;
    input NarrationAutoCastRequest;
}

#[derive(Debug, Clone, uniffi::Enum)]
pub enum NarrationCastTarget {
    Archetype {
        archetype: String,
    },
    Voice {
        voice: NarrationVoice,
        label: String,
        gender: Option<String>,
    },
}

impl TryFrom<NarrationCastTarget> for core::NarrationCastTarget {
    type Error = CoreFfiError;
    fn try_from(value: NarrationCastTarget) -> Result<Self, Self::Error> {
        Ok(match value {
            NarrationCastTarget::Archetype { archetype } => Self::Archetype {
                archetype: core::VoiceArchetype::parse(&archetype)
                    .ok_or_else(|| CoreFfiError::Config("NARRATION_REQUEST_INVALID".into()))?,
            },
            NarrationCastTarget::Voice {
                voice,
                label,
                gender,
            } => Self::Voice {
                voice: voice.try_into()?,
                label,
                gender,
            },
        })
    }
}
