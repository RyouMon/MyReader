use super::tts_service::{TtsVoiceRefDto, VoiceArchetypeDto};
use my_reader_core::models as core;
use serde::{Deserialize, Serialize};
use specta::Type;
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CharacterSourceDto {
    pub title: String,
    pub url: String,
}
impl From<core::CharacterSource> for CharacterSourceDto {
    fn from(value: core::CharacterSource) -> Self {
        Self {
            title: value.title,
            url: value.url,
        }
    }
}
impl From<CharacterSourceDto> for core::CharacterSource {
    fn from(value: CharacterSourceDto) -> Self {
        Self {
            title: value.title,
            url: value.url,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookCharacterDto {
    pub id: String,
    pub name: String,
    pub nicknames: Vec<String>,
    pub description: String,
    #[serde(default)]
    #[specta(optional)]
    pub archetype: Option<VoiceArchetypeDto>,
    pub voice: Option<TtsVoiceRefDto>,
    pub instructions: String,
    pub source: Option<CharacterSourceDto>,
}
impl From<core::BookCharacter> for BookCharacterDto {
    fn from(value: core::BookCharacter) -> Self {
        Self {
            id: value.id,
            name: value.name,
            nicknames: value.nicknames,
            description: value.description,
            archetype: value.archetype.map(Into::into),
            voice: value.voice.map(Into::into),
            instructions: value.instructions,
            source: value.source.map(Into::into),
        }
    }
}
impl From<BookCharacterDto> for core::BookCharacter {
    fn from(value: BookCharacterDto) -> Self {
        Self {
            id: value.id,
            name: value.name,
            nicknames: value.nicknames,
            description: value.description,
            archetype: value.archetype.map(Into::into),
            voice: value.voice.map(Into::into),
            instructions: value.instructions,
            source: value.source.map(Into::into),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BookNarrationSettingsDto {
    pub book_id: i64,
    pub scope_id: String,
    pub scope_name: Option<String>,
    pub merge_sources: Vec<NarrationMergeSourceDto>,
    pub enabled: bool,
    pub revision: u32,
    pub identity_revision: u32,
    pub characters: Vec<BookCharacterDto>,
}
impl From<core::BookNarrationSettings> for BookNarrationSettingsDto {
    fn from(value: core::BookNarrationSettings) -> Self {
        Self {
            book_id: value.book_id,
            scope_id: value.scope_id,
            scope_name: value.scope_name,
            merge_sources: value.merge_sources.into_iter().map(Into::into).collect(),
            enabled: value.enabled,
            revision: value.revision,
            identity_revision: value.identity_revision,
            characters: value.characters.into_iter().map(Into::into).collect(),
        }
    }
}
impl From<BookNarrationSettingsDto> for core::BookNarrationSettings {
    fn from(value: BookNarrationSettingsDto) -> Self {
        Self {
            book_id: value.book_id,
            scope_id: value.scope_id,
            scope_name: value.scope_name,
            merge_sources: value.merge_sources.into_iter().map(Into::into).collect(),
            enabled: value.enabled,
            revision: value.revision,
            identity_revision: value.identity_revision,
            characters: value.characters.into_iter().map(Into::into).collect(),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationRequestDto {
    pub book_id: i64,
    pub content_version: String,
    pub source_key: String,
    pub position: f64,
    pub text: String,
    pub before: String,
    pub after: String,
}
impl From<core::NarrationRequest> for NarrationRequestDto {
    fn from(value: core::NarrationRequest) -> Self {
        Self {
            book_id: value.book_id,
            content_version: value.content_version,
            source_key: value.source_key,
            position: value.position,
            text: value.text,
            before: value.before,
            after: value.after,
        }
    }
}
impl From<NarrationRequestDto> for core::NarrationRequest {
    fn from(value: NarrationRequestDto) -> Self {
        Self {
            book_id: value.book_id,
            content_version: value.content_version,
            source_key: value.source_key,
            position: value.position,
            text: value.text,
            before: value.before,
            after: value.after,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CharacterImportRequestDto {
    pub book_id: i64,
    pub title: String,
    pub authors: Vec<String>,
    pub language: String,
}
impl From<core::CharacterImportRequest> for CharacterImportRequestDto {
    fn from(value: core::CharacterImportRequest) -> Self {
        Self {
            book_id: value.book_id,
            title: value.title,
            authors: value.authors,
            language: value.language,
        }
    }
}
impl From<CharacterImportRequestDto> for core::CharacterImportRequest {
    fn from(value: CharacterImportRequestDto) -> Self {
        Self {
            book_id: value.book_id,
            title: value.title,
            authors: value.authors,
            language: value.language,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CharacterImportCandidateDto {
    pub name: String,
    pub nicknames: Vec<String>,
    pub description: String,
    pub source: CharacterSourceDto,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CharacterPassageDto {
    pub title: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CharacterDraftInputDto {
    Book { passages: Vec<CharacterPassageDto> },
    Encyclopedia { source: CharacterSourceDto },
    Prompt { prompt: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CharacterDraftRequestDto {
    pub book: CharacterImportRequestDto,
    pub input: CharacterDraftInputDto,
}

impl From<CharacterDraftRequestDto> for core::CharacterDraftRequest {
    fn from(value: CharacterDraftRequestDto) -> Self {
        Self {
            book: value.book.into(),
            input: match value.input {
                CharacterDraftInputDto::Book { passages } => core::CharacterDraftInput::Book {
                    passages: passages
                        .into_iter()
                        .map(|p| core::CharacterPassage {
                            title: p.title,
                            text: p.text,
                        })
                        .collect(),
                },
                CharacterDraftInputDto::Encyclopedia { source } => {
                    core::CharacterDraftInput::Encyclopedia {
                        source: source.into(),
                    }
                }
                CharacterDraftInputDto::Prompt { prompt } => {
                    core::CharacterDraftInput::Prompt { prompt }
                }
            },
        }
    }
}
impl From<core::CharacterImportCandidate> for CharacterImportCandidateDto {
    fn from(value: core::CharacterImportCandidate) -> Self {
        Self {
            name: value.name,
            nicknames: value.nicknames,
            description: value.description,
            source: value.source.into(),
        }
    }
}
impl From<CharacterImportCandidateDto> for core::CharacterImportCandidate {
    fn from(value: CharacterImportCandidateDto) -> Self {
        Self {
            name: value.name,
            nicknames: value.nicknames,
            description: value.description,
            source: value.source.into(),
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationSpeechDto {
    pub text: String,
    pub start_utf16: u32,
    pub end_utf16: u32,
    pub voice: TtsVoiceRefDto,
    pub instructions: String,
}
impl From<core::NarrationSpeech> for NarrationSpeechDto {
    fn from(value: core::NarrationSpeech) -> Self {
        Self {
            text: value.text,
            start_utf16: value.start_utf16,
            end_utf16: value.end_utf16,
            voice: value.voice.into(),
            instructions: value.instructions,
        }
    }
}
impl From<NarrationSpeechDto> for core::NarrationSpeech {
    fn from(value: NarrationSpeechDto) -> Self {
        Self {
            text: value.text,
            start_utf16: value.start_utf16,
            end_utf16: value.end_utf16,
            voice: value.voice.into(),
            instructions: value.instructions,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationPlanEntryDto {
    pub id: String,
    pub source_key: String,
    pub position: f64,
    pub character_id: String,
    pub character_name: String,
    pub speech: NarrationSpeechDto,
}
impl From<core::NarrationPlanEntry> for NarrationPlanEntryDto {
    fn from(value: core::NarrationPlanEntry) -> Self {
        Self {
            id: value.id,
            source_key: value.source_key,
            position: value.position,
            character_id: value.character_id,
            character_name: value.character_name,
            speech: value.speech.into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationMergeSourceDto {
    pub scope_id: String,
    pub title: String,
    pub characters: Vec<BookCharacterDto>,
}
impl From<core::NarrationMergeSource> for NarrationMergeSourceDto {
    fn from(value: core::NarrationMergeSource) -> Self {
        Self {
            scope_id: value.scope_id,
            title: value.title,
            characters: value.characters.into_iter().map(Into::into).collect(),
        }
    }
}
impl From<NarrationMergeSourceDto> for core::NarrationMergeSource {
    fn from(value: NarrationMergeSourceDto) -> Self {
        Self {
            scope_id: value.scope_id,
            title: value.title,
            characters: value.characters.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationMergeChoiceDto {
    pub character_id: String,
    pub target_character_id: Option<String>,
    pub prefer_incoming: bool,
}
impl From<core::NarrationMergeChoice> for NarrationMergeChoiceDto {
    fn from(value: core::NarrationMergeChoice) -> Self {
        Self {
            character_id: value.character_id,
            target_character_id: value.target_character_id,
            prefer_incoming: value.prefer_incoming,
        }
    }
}
impl From<NarrationMergeChoiceDto> for core::NarrationMergeChoice {
    fn from(value: NarrationMergeChoiceDto) -> Self {
        Self {
            character_id: value.character_id,
            target_character_id: value.target_character_id,
            prefer_incoming: value.prefer_incoming,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationMergePlanDto {
    pub scope_id: String,
    pub source_scope_id: String,
    pub revision: u32,
    pub choices: Vec<NarrationMergeChoiceDto>,
}
impl From<core::NarrationMergePlan> for NarrationMergePlanDto {
    fn from(value: core::NarrationMergePlan) -> Self {
        Self {
            scope_id: value.scope_id,
            source_scope_id: value.source_scope_id,
            revision: value.revision,
            choices: value.choices.into_iter().map(Into::into).collect(),
        }
    }
}
impl From<NarrationMergePlanDto> for core::NarrationMergePlan {
    fn from(value: NarrationMergePlanDto) -> Self {
        Self {
            scope_id: value.scope_id,
            source_scope_id: value.source_scope_id,
            revision: value.revision,
            choices: value.choices.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum NarrationCastTargetDto {
    Archetype {
        archetype: VoiceArchetypeDto,
    },
    Voice {
        voice: TtsVoiceRefDto,
        label: String,
        #[serde(default)]
        #[specta(optional)]
        gender: Option<String>,
    },
}

impl From<NarrationCastTargetDto> for core::NarrationCastTarget {
    fn from(value: NarrationCastTargetDto) -> Self {
        match value {
            NarrationCastTargetDto::Archetype { archetype } => Self::Archetype {
                archetype: archetype.into(),
            },
            NarrationCastTargetDto::Voice {
                voice,
                label,
                gender,
            } => Self::Voice {
                voice: voice.into(),
                label,
                gender,
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NarrationAutoCastRequestDto {
    pub book_id: i64,
    #[serde(default)]
    pub language: String,
    pub targets: Vec<NarrationCastTargetDto>,
}

impl From<NarrationAutoCastRequestDto> for core::NarrationAutoCastRequest {
    fn from(value: NarrationAutoCastRequestDto) -> Self {
        Self {
            book_id: value.book_id,
            language: value.language,
            targets: value.targets.into_iter().map(Into::into).collect(),
        }
    }
}
