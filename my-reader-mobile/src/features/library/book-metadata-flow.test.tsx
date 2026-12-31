import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native"
import { router } from "expo-router"
import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import BookDetailScreen from "./book-detail-screen"
import EditBookMetadataScreen from "./edit-book-metadata-screen"

const mockLibrary = { id: "library", libraryType: "myreader" }
const mockLibraries = [mockLibrary]
const mockBook = { id: "42", title: "A Book", authors: ["Author"] }
const mockRead = jest.fn()
const mockSave = jest.fn()
const mockFavorite = jest.fn()
let mockFocus: () => void

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    canGoBack: jest.fn(),
    back: jest.fn(),
    dismiss: jest.fn(),
  },
  Stack: { Screen: () => null },
  useSegments: () => ["library-book"],
  useLocalSearchParams: () => ({ id: "42" }),
  useFocusEffect: (handler: () => void) => {
    mockFocus = handler
  },
}))
jest.mock("expo-router/react-navigation", () => ({ useHeaderHeight: () => 60 }))
jest.mock("@/src/i18n/error-message", () => ({ errorMessage: String }))
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
jest.mock("@/src/design/tokens", () => ({
  useThemePalette: () => ({}),
  useTheme: () => ({ palette: {}, colorScheme: "light" }),
  getThemePalette: () => ({}),
}))
jest.mock("@/src/components", () => {
  const { TextInput, View, Text } = require("react-native")
  return {
    FormTextField: TextInput,
    Screen: View,
    EmptyState: ({ title }: { title: string }) => <Text>{title}</Text>,
  }
})
jest.mock("@/src/components/error-boundary", () => ({
  ErrorBoundary: require("react-native").View,
}))
jest.mock("@/src/features/reader/reader-open-transition", () => ({}))
jest.mock("./components/books/book-detail", () => {
  const { Text } = require("react-native")
  return {
    getDetailColors: () => ({}),
    BookDetailContent: ({
      detail,
      selectedFormat,
    }: {
      detail?: typeof mockBook
      selectedFormat: string
    }) => (
      <Text>
        {detail?.title} {selectedFormat}
      </Text>
    ),
  }
})
jest.mock("@/src/navigation/hooks/use-screen-header", () => {
  const { Button, View } = require("react-native")
  return {
    useScreenHeader: ({
      right,
    }: {
      right?: Array<{ label: string; onPress: () => void }>
    }) => ({
      options: {},
      toolbar: (
        <View>
          {right?.map(({ label, onPress }) => (
            <Button key={label} title={label} onPress={onPress} />
          ))}
        </View>
      ),
    }),
  }
})
jest.mock("@/src/store/app-store", () => ({
  useAppStore: (select: (state: object) => unknown) =>
    select({
      activeLibraryId: "library",
      libraries: mockLibraries,
      dataSources: [],
    }),
}))
jest.mock("./hooks/useLibraryQuery", () => ({
  useBooks: () => ({ data: [mockBook] }),
}))
jest.mock("@/src/domain/library/hooks/use-book-reading-format", () => ({
  useBookReadingFormat: () => ({ selectedFormatById: { "42": "PDF" } }),
}))
jest.mock("@/src/domain/library/hooks/use-favorite-books", () => ({
  useFavoriteBooks: () => ({
    isFavorite: () => false,
    toggleFavorite: mockFavorite,
  }),
}))
jest.mock("@/src/domain/library/catalog", () => ({
  readBookDetailFromMetadata: (...args: unknown[]) => mockRead(...args),
}))
jest.mock("@/src/domain/library/hooks/library-actions", () => ({
  updateManagedBookMetadata: (...args: unknown[]) => mockSave(...args),
}))
jest.mock("@/src/constants/alert-with-status-bar", () => ({
  showAlertWithStatusBarRestore: jest.fn(),
  showErrorAlert: jest.fn(),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockLibrary.libraryType = "myreader"
  mockRead.mockResolvedValue({
    ...mockBook,
    tags: ["old"],
    comment: "Summary",
    series: "Series",
    seriesIndex: 3,
    publisher: "Press",
    preferredFormat: "EPUB",
  })
})

it("loads details for the active library, preserves preferred format and reloads once after editing", async () => {
  render(<BookDetailScreen />)
  expect(await screen.findByText("A Book PDF")).toBeTruthy()
  expect(mockRead).toHaveBeenCalledWith(mockLibrary, 42)
  fireEvent.press(screen.getByText("bookDetail.favorite"))
  expect(mockFavorite).toHaveBeenCalledWith("42")
  fireEvent.press(screen.getByText("bookEdit.title"))
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/library-book/edit",
    params: { id: "42" },
  })
  mockRead.mockResolvedValueOnce({ ...mockBook, title: "Updated" })
  act(() => mockFocus())
  expect(await screen.findByText("Updated PDF")).toBeTruthy()
  act(() => mockFocus())
  expect(mockRead).toHaveBeenCalledTimes(2)
})

it("keeps Calibre metadata read-only even when the editor is opened directly", async () => {
  mockLibrary.libraryType = "calibre"
  const detail = render(<BookDetailScreen />)
  expect(await screen.findByText("A Book PDF")).toBeTruthy()
  expect(screen.queryByText("bookEdit.title")).toBeNull()
  detail.unmount()
  render(<EditBookMetadataScreen />)
  expect(screen.getByText("bookEdit.unavailable.title")).toBeTruthy()
  expect(mockRead).toHaveBeenCalledTimes(1)
})

it.each([
  true,
  false,
])("validates and normalizes metadata before returning to the caller (stack: %s)", async (canGoBack) => {
  jest.mocked(router.canGoBack).mockReturnValue(canGoBack)
  render(<EditBookMetadataScreen />)
  expect(await screen.findByDisplayValue("Summary")).toBeTruthy()
  const edit = (field: string, value: string) =>
    fireEvent.changeText(screen.getByTestId("book-edit-" + field), value)
  const save = () => fireEvent.press(screen.getByText("bookEdit.save"))
  edit("series-index", "-1")
  save()
  expect(mockSave).not.toHaveBeenCalled()
  edit("series-index", " 2.5 ")
  edit("authors", " , ")
  save()
  expect(showAlertWithStatusBarRestore).toHaveBeenCalled()
  expect(mockSave).not.toHaveBeenCalled()
  edit("title", " Updated  ")
  edit("authors", "One， Two, ")
  edit("tags", "tag 1\ntag 2")
  save()
  await waitFor(() =>
    expect(canGoBack ? router.back : router.dismiss).toHaveBeenCalledTimes(1),
  )
  expect(mockSave).toHaveBeenCalledWith(mockLibrary, {
    bookId: 42,
    title: "Updated",
    authors: ["One", "Two"],
    tags: ["tag 1", "tag 2"],
    comment: "Summary",
    series: "Series",
    seriesIndex: 2.5,
    publisher: "Press",
  })
})
