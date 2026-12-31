pub use crate::services::narration::NarrationService;

#[cfg(feature = "mobile-bindings")]
pub use mobile::NarrationVoice;

#[cfg(feature = "mobile-bindings")]
mod mobile {
    use crate::{models::TtsVoiceRef, CoreError};

    // Speech and reading-plan results keep their flat voice record. Input
    // methods accept the record itself so validation returns a typed error.
    uniffi::custom_type!(TtsVoiceRef, NarrationVoice);

    #[derive(Debug, Clone, uniffi::Record)]
    pub struct NarrationVoice {
        pub engine: String,
        pub profile_id: Option<String>,
        pub voice_id: String,
    }

    impl TryFrom<NarrationVoice> for TtsVoiceRef {
        type Error = CoreError;
        fn try_from(value: NarrationVoice) -> Result<Self, Self::Error> {
            match value.engine.as_str() {
                "system" => Ok(Self::System {
                    voice_id: value.voice_id,
                }),
                "provider" => Ok(Self::Provider {
                    profile_id: value
                        .profile_id
                        .ok_or_else(|| CoreError::Config("TTS_PROFILE_REQUIRED".into()))?,
                    voice_id: value.voice_id,
                }),
                _ => Err(CoreError::Config("TTS_ENGINE_INVALID".into())),
            }
        }
    }
    impl From<TtsVoiceRef> for NarrationVoice {
        fn from(value: TtsVoiceRef) -> Self {
            match value {
                TtsVoiceRef::System { voice_id } => Self {
                    engine: "system".into(),
                    profile_id: None,
                    voice_id,
                },
                TtsVoiceRef::Provider {
                    profile_id,
                    voice_id,
                } => Self {
                    engine: "provider".into(),
                    profile_id: Some(profile_id),
                    voice_id,
                },
            }
        }
    }
}
