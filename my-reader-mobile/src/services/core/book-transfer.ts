import {
  bookTransferReadTaskProgress,
  bookTransferReleaseTask,
  bookTransferRunPendingUploads,
  type BookUploadTaskProgress,
  type RemoteCredential,
} from "my-reader-core"
import type { Library } from "@my-reader/tools/types/library"

import { coreSyncError } from "./sync-error"
import { librarySidecarRootUri } from "@/src/services/fs/library-paths"
import { toNativeFilesystemPath } from "@/src/services/fs/path"
import { libraryAccess } from "./library-access"

let nextTaskSequence = 0

function createBookUploadTaskId(libraryId: string): string {
  nextTaskSequence += 1
  return `book-upload:${libraryId}:${Date.now()}:${nextTaskSequence}`
}

export async function runPendingBookUploads(input: {
  library: Library
  libraryRootUri: string
  credential?: RemoteCredential
  onProgress?: (progress: BookUploadTaskProgress) => void
}) {
  const taskId = createBookUploadTaskId(input.library.id)
  const publishProgress = () => {
    const progress = bookTransferReadTaskProgress(taskId)
    if (progress) input.onProgress?.(progress)
  }
  const upload = bookTransferRunPendingUploads(
    taskId,
    libraryAccess(input.library, input.libraryRootUri, input.credential),
    toNativeFilesystemPath(librarySidecarRootUri(input.library)),
  )
  const progressTimer = setInterval(publishProgress, 100)
  try {
    const completed = await upload
    publishProgress()
    return completed
  } catch (error) {
    throw coreSyncError(error)
  } finally {
    clearInterval(progressTimer)
    bookTransferReleaseTask(taskId)
  }
}

export type { BookUploadTaskProgress }
