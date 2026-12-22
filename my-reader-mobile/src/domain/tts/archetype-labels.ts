import type {
  VoiceArchetype,
  VoiceArchetypeAgeGroup,
} from "@my-reader/tools/narration-plan"
import type { TFunction } from "i18next"

export function archetypeLabel(
  archetype: VoiceArchetype,
  t: TFunction,
): string {
  switch (archetype) {
    case "childMale":
      return t("narration.archetypes.childMale")
    case "childFemale":
      return t("narration.archetypes.childFemale")
    case "youthMale":
      return t("narration.archetypes.youthMale")
    case "youthFemale":
      return t("narration.archetypes.youthFemale")
    case "adultMale":
      return t("narration.archetypes.adultMale")
    case "adultFemale":
      return t("narration.archetypes.adultFemale")
    case "elderMale":
      return t("narration.archetypes.elderMale")
    case "elderFemale":
      return t("narration.archetypes.elderFemale")
  }
}

export function archetypeAgeGroupLabel(
  ageGroup: VoiceArchetypeAgeGroup,
  t: TFunction,
): string {
  switch (ageGroup) {
    case "child":
      return t("narration.archetypeAgeGroups.child")
    case "youth":
      return t("narration.archetypeAgeGroups.youth")
    case "adult":
      return t("narration.archetypeAgeGroups.adult")
    case "elder":
      return t("narration.archetypeAgeGroups.elder")
  }
}
