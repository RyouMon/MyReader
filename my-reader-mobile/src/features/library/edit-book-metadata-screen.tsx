import { errorMessage } from "@/src/i18n/error-message"
import { libraryTypeOf, type Library } from "@my-reader/tools/types/library"
import { router, Stack, useLocalSearchParams } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { EmptyState, FormTextField, Screen } from "@/src/components"
import {
  showAlertWithStatusBarRestore,
  showErrorAlert,
} from "@/src/constants/alert-with-status-bar"
import { useThemePalette } from "@/src/design/tokens"
import { readBookDetailFromMetadata } from "@/src/domain/library/catalog"
import { updateManagedBookMetadata } from "@/src/domain/library/hooks/library-actions"
import type { BookItem } from "@/src/domain/types"
import { useBooks } from "@/src/features/library/hooks/useLibraryQuery"
import { useScreenHeader } from "@/src/navigation/hooks/use-screen-header"
import { createSaveAction } from "@/src/navigation/toolbar-action-helpers"
import { useAppStore } from "@/src/store/app-store"
import { View } from "@/tw"

function parseCommaList(value: string): string[] {
  return value
    .split(/[,，\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

export default function EditBookMetadataScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  const activeLibraryId = useAppStore((state) => state.activeLibraryId)
  const libraries = useAppStore((state) => state.libraries)
  const library = useMemo(
    () =>
      libraries.find((candidate) => candidate.id === activeLibraryId) ?? null,
    [activeLibraryId, libraries],
  )
  const { data: books = [] } = useBooks(activeLibraryId)
  const book = books.find((candidate) => candidate.id === id) ?? null

  if (!library || libraryTypeOf(library) !== "myreader" || !book) {
    return <UnavailableEditBookScreen />
  }

  return <EditBookMetadataForm book={book} library={library} />
}

function UnavailableEditBookScreen() {
  const { t } = useTranslation()
  const { options, toolbar } = useScreenHeader({
    title: t("bookEdit.title"),
    close: {},
  })

  return (
    <>
      <Stack.Screen options={options} />
      {toolbar}
      <Screen>
        <EmptyState
          title={t("bookEdit.unavailable.title")}
          detail={t("bookEdit.unavailable.detail")}
          icon={{ ios: "exclamationmark.triangle.fill", android: "warning" }}
        />
      </Screen>
    </>
  )
}

function EditBookMetadataForm({
  book,
  library,
}: {
  book: BookItem
  library: Library
}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const [title, setTitle] = useState(book.title)
  const [authors, setAuthors] = useState(
    (book.authors ?? [book.author]).filter(Boolean).join(", "),
  )
  const [comment, setComment] = useState("")
  const [tags, setTags] = useState("")
  const [series, setSeries] = useState("")
  const [seriesIndex, setSeriesIndex] = useState("")
  const [publisher, setPublisher] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const bookId = Number(book.id)
    if (!Number.isFinite(bookId) || bookId <= 0) return
    let active = true
    void readBookDetailFromMetadata(library, bookId)
      .then((detail) => {
        if (!active || !detail) return
        setComment(detail.comment ?? "")
        setTags(detail.tags.join(", "))
        setSeries(detail.series ?? "")
        setSeriesIndex(
          typeof detail.seriesIndex === "number" &&
            Number.isFinite(detail.seriesIndex)
            ? String(detail.seriesIndex)
            : "",
        )
        setPublisher(detail.publisher ?? "")
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [book.id, library])

  const normalizedTitle = title.trim()
  const normalizedAuthors = parseCommaList(authors)
  const normalizedSeries = series.trim()
  const trimmedSeriesIndex = seriesIndex.trim()
  const parsedSeriesIndex =
    normalizedSeries && trimmedSeriesIndex ? Number(trimmedSeriesIndex) : null
  const seriesIndexInvalid =
    parsedSeriesIndex !== null &&
    (!Number.isFinite(parsedSeriesIndex) || parsedSeriesIndex < 0)
  const titleError =
    submitted && !normalizedTitle ? t("bookEdit.incomplete.detail") : undefined
  const authorsError =
    submitted && normalizedAuthors.length === 0
      ? t("bookEdit.incomplete.detail")
      : undefined

  async function handleSave() {
    setSubmitted(true)
    const bookId = Number(book.id)
    if (!Number.isFinite(bookId) || bookId <= 0 || seriesIndexInvalid) {
      return
    }
    if (!normalizedTitle || normalizedAuthors.length === 0) {
      showAlertWithStatusBarRestore(
        t("bookEdit.incomplete.title"),
        t("bookEdit.incomplete.detail"),
      )
      return
    }

    setSaving(true)
    try {
      await updateManagedBookMetadata(library, {
        bookId,
        title: normalizedTitle,
        authors: normalizedAuthors,
        comment,
        tags: parseCommaList(tags),
        series: normalizedSeries,
        seriesIndex: parsedSeriesIndex ?? undefined,
        publisher,
      })
      if (router.canGoBack()) {
        router.back()
      } else {
        router.dismiss()
      }
    } catch (error) {
      showErrorAlert(t("bookEdit.saveFailed"), errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const { options, toolbar } = useScreenHeader({
    title: t("bookEdit.title"),
    close: {},
    right: [
      createSaveAction({
        label: saving ? t("bookEdit.saving") : t("bookEdit.save"),
        loading: saving,
        color: palette.primary,
        onPress: () => void handleSave(),
      }),
    ],
  })

  return (
    <>
      <Stack.Screen options={options} />
      {toolbar}
      <Screen maxWidth={600}>
        <View className="gap-3">
          <FormTextField
            label={t("bookEdit.bookTitle")}
            required
            testID="book-edit-title"
            accessibilityLabel={t("bookEdit.bookTitle")}
            value={title}
            onChangeText={setTitle}
            placeholder={t("bookEdit.bookTitle")}
            error={titleError}
          />
          <FormTextField
            label={t("bookEdit.authors")}
            required
            testID="book-edit-authors"
            accessibilityLabel={t("bookEdit.authors")}
            value={authors}
            onChangeText={setAuthors}
            placeholder={t("bookEdit.authorsPlaceholder")}
            autoCorrect={false}
            error={authorsError}
          />
          <FormTextField
            label={t("bookDetail.synopsisLabel")}
            testID="book-edit-synopsis"
            accessibilityLabel={t("bookDetail.synopsisLabel")}
            value={comment}
            onChangeText={setComment}
            multiline
            numberOfLines={4}
          />
          <FormTextField
            label={t("bookDetail.tagsLabel")}
            testID="book-edit-tags"
            accessibilityLabel={t("bookDetail.tagsLabel")}
            value={tags}
            onChangeText={setTags}
            placeholder={t("bookDetail.tagsPlaceholder")}
            autoCorrect={false}
          />
          <FormTextField
            label={t("bookDetail.seriesLabel")}
            testID="book-edit-series"
            accessibilityLabel={t("bookDetail.seriesLabel")}
            value={series}
            onChangeText={setSeries}
            autoCorrect={false}
          />
          <FormTextField
            label={t("bookDetail.seriesIndexLabel")}
            testID="book-edit-series-index"
            accessibilityLabel={t("bookDetail.seriesIndexLabel")}
            value={seriesIndex}
            onChangeText={setSeriesIndex}
            keyboardType="decimal-pad"
            editable={!saving && normalizedSeries.length > 0}
          />
          <FormTextField
            label={t("bookDetail.publisherLabel")}
            testID="book-edit-publisher"
            accessibilityLabel={t("bookDetail.publisherLabel")}
            value={publisher}
            onChangeText={setPublisher}
            autoCorrect={false}
          />
        </View>
      </Screen>
    </>
  )
}
