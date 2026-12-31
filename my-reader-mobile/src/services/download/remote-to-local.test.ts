import { createDownloadTask } from "@kesha-antonov/react-native-background-downloader"
import { deleteFileAtUri, ensureParentDirectoryForFile } from "../fs/file-io"
import type { RemoteBackend } from "../remote/backend"
import { downloadRemoteToLocalUri } from "./remote-to-local"

jest.mock("expo-file-system", () => ({
  File: class {
    exists = true
  },
}))
jest.mock("../fs/file-io", () => ({
  deleteFileAtUri: jest.fn(),
  ensureParentDirectoryForFile: jest.fn(),
  fileHasNonEmptyBytes: () => false,
}))
jest.mock("@kesha-antonov/react-native-background-downloader", () => ({
  createDownloadTask: jest.fn(),
}))

it.each([
  "before I/O",
  "empty file cleanup",
  "directory creation",
  "signed URL",
])("does not start a native writer when removal interrupts %s", async (stage) => {
  jest.clearAllMocks()
  let active = stage !== "before I/O"
  const deleted = new Error("library removed")
  jest.mocked(deleteFileAtUri).mockImplementation(async () => {
    if (stage === "empty file cleanup") active = false
  })
  jest.mocked(ensureParentDirectoryForFile).mockImplementation(async () => {
    if (stage === "directory creation") active = false
  })
  const getDownloadRequest = jest.fn(async () => {
    if (stage === "signed URL") active = false
    return { url: "https://example.invalid/file" }
  })
  await expect(
    downloadRemoteToLocalUri(
      { getDownloadRequest } as unknown as RemoteBackend,
      "book.epub",
      "file:///libraries/one/book.epub",
      undefined,
      {
        assertActive() {
          if (!active) throw deleted
        },
      },
    ),
  ).rejects.toBe(deleted)
  if (stage === "before I/O") expect(deleteFileAtUri).not.toHaveBeenCalled()
  if (stage === "before I/O" || stage === "empty file cleanup") {
    expect(ensureParentDirectoryForFile).not.toHaveBeenCalled()
  }
  expect(getDownloadRequest).toHaveBeenCalledTimes(
    stage === "signed URL" ? 1 : 0,
  )
  expect(createDownloadTask).not.toHaveBeenCalled()
})
