// Generated from UniFFI function signatures. Run pnpm core:generate-bindings.
import * as core from "../index";
export function appConfigInitialize(input: {
  configPath: Parameters<typeof core.appConfigInitialize>[0];
  initialConfig?: Parameters<typeof core.appConfigInitialize>[1];
}) {
  return core.appConfigInitialize(input.configPath, input.initialConfig);
}
export function appConfigWriteMobile(input: {
  configPath: Parameters<typeof core.appConfigWriteMobile>[0];
  preferences: Parameters<typeof core.appConfigWriteMobile>[1];
  mobileJson?: Parameters<typeof core.appConfigWriteMobile>[2];
}) {
  return core.appConfigWriteMobile(
    input.configPath,
    input.preferences,
    input.mobileJson,
  );
}
export function appUpdateCheck(input: {
  manual: Parameters<typeof core.appUpdateCheck>[0];
  nowMs: Parameters<typeof core.appUpdateCheck>[1];
}) {
  return core.appUpdateCheck(input.manual, input.nowMs);
}
export function appUpdateInitialize(input: {
  directory: Parameters<typeof core.appUpdateInitialize>[0];
  currentVersion: Parameters<typeof core.appUpdateInitialize>[1];
}) {
  return core.appUpdateInitialize(input.directory, input.currentVersion);
}
export function appUpdateSetPreferences(input: {
  autoCheck: Parameters<typeof core.appUpdateSetPreferences>[0];
  autoDownload: Parameters<typeof core.appUpdateSetPreferences>[1];
}) {
  return core.appUpdateSetPreferences(input.autoCheck, input.autoDownload);
}
export function bookTransferRunPendingUploads(input: {
  taskId: Parameters<typeof core.bookTransferRunPendingUploads>[0];
  access: Parameters<typeof core.bookTransferRunPendingUploads>[1];
  sidecarRootPath: Parameters<typeof core.bookTransferRunPendingUploads>[2];
}) {
  return core.bookTransferRunPendingUploads(
    input.taskId,
    input.access,
    input.sidecarRootPath,
  );
}
export function catalogDeleteLocalBook(input: {
  context: Parameters<typeof core.catalogDeleteLocalBook>[0];
  bookId: Parameters<typeof core.catalogDeleteLocalBook>[1];
  recordedAtMs: Parameters<typeof core.catalogDeleteLocalBook>[2];
}) {
  return core.catalogDeleteLocalBook(
    input.context,
    input.bookId,
    input.recordedAtMs,
  );
}
export function catalogGetBookDetail(input: {
  libraryRootPath: Parameters<typeof core.catalogGetBookDetail>[0];
  bookId: Parameters<typeof core.catalogGetBookDetail>[1];
}) {
  return core.catalogGetBookDetail(input.libraryRootPath, input.bookId);
}
export function catalogGetBookFormat(input: {
  libraryRootPath: Parameters<typeof core.catalogGetBookFormat>[0];
  bookId: Parameters<typeof core.catalogGetBookFormat>[1];
  format: Parameters<typeof core.catalogGetBookFormat>[2];
}) {
  return core.catalogGetBookFormat(
    input.libraryRootPath,
    input.bookId,
    input.format,
  );
}
export function catalogGetLibraryBookDetail(input: {
  context: Parameters<typeof core.catalogGetLibraryBookDetail>[0];
  bookId: Parameters<typeof core.catalogGetLibraryBookDetail>[1];
}) {
  return core.catalogGetLibraryBookDetail(input.context, input.bookId);
}
export function catalogGetLibraryBookFormat(input: {
  context: Parameters<typeof core.catalogGetLibraryBookFormat>[0];
  bookId: Parameters<typeof core.catalogGetLibraryBookFormat>[1];
  format: Parameters<typeof core.catalogGetLibraryBookFormat>[2];
}) {
  return core.catalogGetLibraryBookFormat(
    input.context,
    input.bookId,
    input.format,
  );
}
export function catalogGetMyreaderBookContent(input: {
  sidecarRootPath: Parameters<typeof core.catalogGetMyreaderBookContent>[0];
  contentRootPath: Parameters<typeof core.catalogGetMyreaderBookContent>[1];
  bookId: Parameters<typeof core.catalogGetMyreaderBookContent>[2];
  format: Parameters<typeof core.catalogGetMyreaderBookContent>[3];
}) {
  return core.catalogGetMyreaderBookContent(
    input.sidecarRootPath,
    input.contentRootPath,
    input.bookId,
    input.format,
  );
}
export function catalogImportLocalBook(input: {
  context: Parameters<typeof core.catalogImportLocalBook>[0];
  request: Parameters<typeof core.catalogImportLocalBook>[1];
}) {
  return core.catalogImportLocalBook(input.context, input.request);
}
export function catalogListBookFormats(input: {
  libraryRootPath: Parameters<typeof core.catalogListBookFormats>[0];
  bookId: Parameters<typeof core.catalogListBookFormats>[1];
}) {
  return core.catalogListBookFormats(input.libraryRootPath, input.bookId);
}
export function catalogListBooksPage(input: {
  libraryRootPath: Parameters<typeof core.catalogListBooksPage>[0];
  offset: Parameters<typeof core.catalogListBooksPage>[1];
  limit: Parameters<typeof core.catalogListBooksPage>[2];
  sortBy?: Parameters<typeof core.catalogListBooksPage>[3];
  search?: Parameters<typeof core.catalogListBooksPage>[4];
}) {
  return core.catalogListBooksPage(
    input.libraryRootPath,
    input.offset,
    input.limit,
    input.sortBy,
    input.search,
  );
}
export function catalogListBooksPageByLastRead(input: {
  libraryRootPath: Parameters<typeof core.catalogListBooksPageByLastRead>[0];
  sidecarRootPath: Parameters<typeof core.catalogListBooksPageByLastRead>[1];
  offset: Parameters<typeof core.catalogListBooksPageByLastRead>[2];
  limit: Parameters<typeof core.catalogListBooksPageByLastRead>[3];
  search?: Parameters<typeof core.catalogListBooksPageByLastRead>[4];
}) {
  return core.catalogListBooksPageByLastRead(
    input.libraryRootPath,
    input.sidecarRootPath,
    input.offset,
    input.limit,
    input.search,
  );
}
export function catalogListLibraryBookFormats(input: {
  context: Parameters<typeof core.catalogListLibraryBookFormats>[0];
  bookId: Parameters<typeof core.catalogListLibraryBookFormats>[1];
}) {
  return core.catalogListLibraryBookFormats(input.context, input.bookId);
}
export function catalogListLibraryBooksPage(input: {
  context: Parameters<typeof core.catalogListLibraryBooksPage>[0];
  offset: Parameters<typeof core.catalogListLibraryBooksPage>[1];
  limit: Parameters<typeof core.catalogListLibraryBooksPage>[2];
  sortBy?: Parameters<typeof core.catalogListLibraryBooksPage>[3];
  search?: Parameters<typeof core.catalogListLibraryBooksPage>[4];
}) {
  return core.catalogListLibraryBooksPage(
    input.context,
    input.offset,
    input.limit,
    input.sortBy,
    input.search,
  );
}
export function catalogListLibraryBooksPageByLastRead(input: {
  context: Parameters<typeof core.catalogListLibraryBooksPageByLastRead>[0];
  offset: Parameters<typeof core.catalogListLibraryBooksPageByLastRead>[1];
  limit: Parameters<typeof core.catalogListLibraryBooksPageByLastRead>[2];
  search?: Parameters<typeof core.catalogListLibraryBooksPageByLastRead>[3];
}) {
  return core.catalogListLibraryBooksPageByLastRead(
    input.context,
    input.offset,
    input.limit,
    input.search,
  );
}
export function catalogListLibrarySeriesBooks(input: {
  context: Parameters<typeof core.catalogListLibrarySeriesBooks>[0];
  seriesName: Parameters<typeof core.catalogListLibrarySeriesBooks>[1];
  excludeBookId?: Parameters<typeof core.catalogListLibrarySeriesBooks>[2];
}) {
  return core.catalogListLibrarySeriesBooks(
    input.context,
    input.seriesName,
    input.excludeBookId,
  );
}
export function catalogListSeriesBooks(input: {
  libraryRootPath: Parameters<typeof core.catalogListSeriesBooks>[0];
  seriesName: Parameters<typeof core.catalogListSeriesBooks>[1];
  excludeBookId?: Parameters<typeof core.catalogListSeriesBooks>[2];
}) {
  return core.catalogListSeriesBooks(
    input.libraryRootPath,
    input.seriesName,
    input.excludeBookId,
  );
}
export function catalogQueryBooks(input: {
  context: Parameters<typeof core.catalogQueryBooks>[0];
  request: Parameters<typeof core.catalogQueryBooks>[1];
}) {
  return core.catalogQueryBooks(input.context, input.request);
}
export function catalogStageRemoteBookImport(input: {
  context: Parameters<typeof core.catalogStageRemoteBookImport>[0];
  request: Parameters<typeof core.catalogStageRemoteBookImport>[1];
}) {
  return core.catalogStageRemoteBookImport(input.context, input.request);
}
export function catalogUpdateLocalBookMetadata(input: {
  context: Parameters<typeof core.catalogUpdateLocalBookMetadata>[0];
  request: Parameters<typeof core.catalogUpdateLocalBookMetadata>[1];
}) {
  return core.catalogUpdateLocalBookMetadata(input.context, input.request);
}
export function contentDeleteCoverThumbnailCache(input: {
  sidecarRootPath: Parameters<typeof core.contentDeleteCoverThumbnailCache>[0];
  bookId: Parameters<typeof core.contentDeleteCoverThumbnailCache>[1];
  thumbnailVersion: Parameters<typeof core.contentDeleteCoverThumbnailCache>[2];
  widthPx: Parameters<typeof core.contentDeleteCoverThumbnailCache>[3];
  heightPx: Parameters<typeof core.contentDeleteCoverThumbnailCache>[4];
}) {
  return core.contentDeleteCoverThumbnailCache(
    input.sidecarRootPath,
    input.bookId,
    input.thumbnailVersion,
    input.widthPx,
    input.heightPx,
  );
}
export function contentDeleteFileState(input: {
  sidecarRootPath: Parameters<typeof core.contentDeleteFileState>[0];
  path: Parameters<typeof core.contentDeleteFileState>[1];
}) {
  return core.contentDeleteFileState(input.sidecarRootPath, input.path);
}
export function contentFinalizeDownloadedFile(input: {
  sidecarRootPath: Parameters<typeof core.contentFinalizeDownloadedFile>[0];
  relativePath: Parameters<typeof core.contentFinalizeDownloadedFile>[1];
  localPath: Parameters<typeof core.contentFinalizeDownloadedFile>[2];
}) {
  return core.contentFinalizeDownloadedFile(
    input.sidecarRootPath,
    input.relativePath,
    input.localPath,
  );
}
export function contentFinalizeVerifiedDownloadedFile(input: {
  sidecarRootPath: Parameters<
    typeof core.contentFinalizeVerifiedDownloadedFile
  >[0];
  relativePath: Parameters<
    typeof core.contentFinalizeVerifiedDownloadedFile
  >[1];
  localPath: Parameters<typeof core.contentFinalizeVerifiedDownloadedFile>[2];
  expectedSize: Parameters<
    typeof core.contentFinalizeVerifiedDownloadedFile
  >[3];
  expectedSha256: Parameters<
    typeof core.contentFinalizeVerifiedDownloadedFile
  >[4];
}) {
  return core.contentFinalizeVerifiedDownloadedFile(
    input.sidecarRootPath,
    input.relativePath,
    input.localPath,
    input.expectedSize,
    input.expectedSha256,
  );
}
export function contentGetFileState(input: {
  sidecarRootPath: Parameters<typeof core.contentGetFileState>[0];
  path: Parameters<typeof core.contentGetFileState>[1];
}) {
  return core.contentGetFileState(input.sidecarRootPath, input.path);
}
export function contentInstallVerifiedDownloadedFile(input: {
  sidecarRootPath: Parameters<
    typeof core.contentInstallVerifiedDownloadedFile
  >[0];
  relativePath: Parameters<typeof core.contentInstallVerifiedDownloadedFile>[1];
  partialPath: Parameters<typeof core.contentInstallVerifiedDownloadedFile>[2];
  finalPath: Parameters<typeof core.contentInstallVerifiedDownloadedFile>[3];
  expectedSize: Parameters<typeof core.contentInstallVerifiedDownloadedFile>[4];
  expectedSha256: Parameters<
    typeof core.contentInstallVerifiedDownloadedFile
  >[5];
}) {
  return core.contentInstallVerifiedDownloadedFile(
    input.sidecarRootPath,
    input.relativePath,
    input.partialPath,
    input.finalPath,
    input.expectedSize,
    input.expectedSha256,
  );
}
export function contentListCoverThumbnailCache(input: {
  sidecarRootPath: Parameters<typeof core.contentListCoverThumbnailCache>[0];
  thumbnailVersion: Parameters<typeof core.contentListCoverThumbnailCache>[1];
  widthPx: Parameters<typeof core.contentListCoverThumbnailCache>[2];
  heightPx: Parameters<typeof core.contentListCoverThumbnailCache>[3];
}) {
  return core.contentListCoverThumbnailCache(
    input.sidecarRootPath,
    input.thumbnailVersion,
    input.widthPx,
    input.heightPx,
  );
}
export function contentListReadingFormats(input: {
  sidecarRootPath: Parameters<typeof core.contentListReadingFormats>[0];
  libraryRootPath: Parameters<typeof core.contentListReadingFormats>[1];
}) {
  return core.contentListReadingFormats(
    input.sidecarRootPath,
    input.libraryRootPath,
  );
}
export function contentMarkFileRemoteOnly(input: {
  sidecarRootPath: Parameters<typeof core.contentMarkFileRemoteOnly>[0];
  relativePath: Parameters<typeof core.contentMarkFileRemoteOnly>[1];
}) {
  return core.contentMarkFileRemoteOnly(
    input.sidecarRootPath,
    input.relativePath,
  );
}
export function contentMarkFileSourceMissing(input: {
  sidecarRootPath: Parameters<typeof core.contentMarkFileSourceMissing>[0];
  relativePath: Parameters<typeof core.contentMarkFileSourceMissing>[1];
}) {
  return core.contentMarkFileSourceMissing(
    input.sidecarRootPath,
    input.relativePath,
  );
}
export function contentSetReadingFormat(input: {
  sidecarRootPath: Parameters<typeof core.contentSetReadingFormat>[0];
  libraryRootPath: Parameters<typeof core.contentSetReadingFormat>[1];
  bookId: Parameters<typeof core.contentSetReadingFormat>[2];
  format?: Parameters<typeof core.contentSetReadingFormat>[3];
}) {
  return core.contentSetReadingFormat(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
  );
}
export function contentUpsertCoverThumbnailCache(input: {
  sidecarRootPath: Parameters<typeof core.contentUpsertCoverThumbnailCache>[0];
  patch: Parameters<typeof core.contentUpsertCoverThumbnailCache>[1];
}) {
  return core.contentUpsertCoverThumbnailCache(
    input.sidecarRootPath,
    input.patch,
  );
}
export function contentUpsertFileState(input: {
  sidecarRootPath: Parameters<typeof core.contentUpsertFileState>[0];
  path: Parameters<typeof core.contentUpsertFileState>[1];
  update: Parameters<typeof core.contentUpsertFileState>[2];
}) {
  return core.contentUpsertFileState(
    input.sidecarRootPath,
    input.path,
    input.update,
  );
}
export function dataSourceCreateDirectory(input: {
  configPath: Parameters<typeof core.dataSourceCreateDirectory>[0];
  dataSourceId: Parameters<typeof core.dataSourceCreateDirectory>[1];
  parentPath: Parameters<typeof core.dataSourceCreateDirectory>[2];
  name: Parameters<typeof core.dataSourceCreateDirectory>[3];
  credential: Parameters<typeof core.dataSourceCreateDirectory>[4];
}) {
  return core.dataSourceCreateDirectory(
    input.configPath,
    input.dataSourceId,
    input.parentPath,
    input.name,
    input.credential,
  );
}
export function dataSourceListDirectories(input: {
  configPath: Parameters<typeof core.dataSourceListDirectories>[0];
  dataSourceId: Parameters<typeof core.dataSourceListDirectories>[1];
  path: Parameters<typeof core.dataSourceListDirectories>[2];
  credential: Parameters<typeof core.dataSourceListDirectories>[3];
}) {
  return core.dataSourceListDirectories(
    input.configPath,
    input.dataSourceId,
    input.path,
    input.credential,
  );
}
export function dataSourcePrepareForUpsert(input: {
  configPath: Parameters<typeof core.dataSourcePrepareForUpsert>[0];
  source: Parameters<typeof core.dataSourcePrepareForUpsert>[1];
}) {
  return core.dataSourcePrepareForUpsert(input.configPath, input.source);
}
export function dataSourceRemove(input: {
  configPath: Parameters<typeof core.dataSourceRemove>[0];
  dataSourceId: Parameters<typeof core.dataSourceRemove>[1];
}) {
  return core.dataSourceRemove(input.configPath, input.dataSourceId);
}
export function dataSourceTestConnection(input: {
  source: Parameters<typeof core.dataSourceTestConnection>[0];
  credential: Parameters<typeof core.dataSourceTestConnection>[1];
}) {
  return core.dataSourceTestConnection(input.source, input.credential);
}
export function dataSourceUpsert(input: {
  configPath: Parameters<typeof core.dataSourceUpsert>[0];
  source: Parameters<typeof core.dataSourceUpsert>[1];
}) {
  return core.dataSourceUpsert(input.configPath, input.source);
}
export function downloadEnqueue(input: {
  id: Parameters<typeof core.downloadEnqueue>[0];
  libraryId: Parameters<typeof core.downloadEnqueue>[1];
  bookId?: Parameters<typeof core.downloadEnqueue>[2];
  format?: Parameters<typeof core.downloadEnqueue>[3];
  relativePath: Parameters<typeof core.downloadEnqueue>[4];
  label: Parameters<typeof core.downloadEnqueue>[5];
}) {
  return core.downloadEnqueue(
    input.id,
    input.libraryId,
    input.bookId,
    input.format,
    input.relativePath,
    input.label,
  );
}
export function downloadFail(input: {
  taskId: Parameters<typeof core.downloadFail>[0];
  error: Parameters<typeof core.downloadFail>[1];
}) {
  return core.downloadFail(input.taskId, input.error);
}
export function downloadFindActive(input: {
  libraryId: Parameters<typeof core.downloadFindActive>[0];
  relativePath: Parameters<typeof core.downloadFindActive>[1];
}) {
  return core.downloadFindActive(input.libraryId, input.relativePath);
}
export function downloadReportProgress(input: {
  taskId: Parameters<typeof core.downloadReportProgress>[0];
  received: Parameters<typeof core.downloadReportProgress>[1];
  total: Parameters<typeof core.downloadReportProgress>[2];
}) {
  return core.downloadReportProgress(input.taskId, input.received, input.total);
}
export function libraryAddLocal(input: {
  configPath: Parameters<typeof core.libraryAddLocal>[0];
  request: Parameters<typeof core.libraryAddLocal>[1];
}) {
  return core.libraryAddLocal(input.configPath, input.request);
}
export function libraryAddRemote(input: {
  configPath: Parameters<typeof core.libraryAddRemote>[0];
  request: Parameters<typeof core.libraryAddRemote>[1];
  credential: Parameters<typeof core.libraryAddRemote>[2];
}) {
  return core.libraryAddRemote(
    input.configPath,
    input.request,
    input.credential,
  );
}
export function libraryCreateLocalMyreader(input: {
  configPath: Parameters<typeof core.libraryCreateLocalMyreader>[0];
  request: Parameters<typeof core.libraryCreateLocalMyreader>[1];
  recordedAtMs: Parameters<typeof core.libraryCreateLocalMyreader>[2];
}) {
  return core.libraryCreateLocalMyreader(
    input.configPath,
    input.request,
    input.recordedAtMs,
  );
}
export function libraryCreateManagedLocalMyreader(input: {
  configPath: Parameters<typeof core.libraryCreateManagedLocalMyreader>[0];
  request: Parameters<typeof core.libraryCreateManagedLocalMyreader>[1];
  recordedAtMs: Parameters<typeof core.libraryCreateManagedLocalMyreader>[2];
}) {
  return core.libraryCreateManagedLocalMyreader(
    input.configPath,
    input.request,
    input.recordedAtMs,
  );
}
export function libraryCreateRemoteMyreader(input: {
  configPath: Parameters<typeof core.libraryCreateRemoteMyreader>[0];
  request: Parameters<typeof core.libraryCreateRemoteMyreader>[1];
  credential: Parameters<typeof core.libraryCreateRemoteMyreader>[2];
  recordedAtMs: Parameters<typeof core.libraryCreateRemoteMyreader>[3];
}) {
  return core.libraryCreateRemoteMyreader(
    input.configPath,
    input.request,
    input.credential,
    input.recordedAtMs,
  );
}
export function libraryOpenLocalMyreader(input: {
  configPath: Parameters<typeof core.libraryOpenLocalMyreader>[0];
  request: Parameters<typeof core.libraryOpenLocalMyreader>[1];
  recordedAtMs: Parameters<typeof core.libraryOpenLocalMyreader>[2];
}) {
  return core.libraryOpenLocalMyreader(
    input.configPath,
    input.request,
    input.recordedAtMs,
  );
}
export function libraryOpenRemoteMyreader(input: {
  configPath: Parameters<typeof core.libraryOpenRemoteMyreader>[0];
  request: Parameters<typeof core.libraryOpenRemoteMyreader>[1];
  credential: Parameters<typeof core.libraryOpenRemoteMyreader>[2];
  recordedAtMs: Parameters<typeof core.libraryOpenRemoteMyreader>[3];
}) {
  return core.libraryOpenRemoteMyreader(
    input.configPath,
    input.request,
    input.credential,
    input.recordedAtMs,
  );
}
export function libraryRefreshRemote(input: {
  configPath: Parameters<typeof core.libraryRefreshRemote>[0];
  libraryId: Parameters<typeof core.libraryRefreshRemote>[1];
  localRootPath: Parameters<typeof core.libraryRefreshRemote>[2];
  credential: Parameters<typeof core.libraryRefreshRemote>[3];
}) {
  return core.libraryRefreshRemote(
    input.configPath,
    input.libraryId,
    input.localRootPath,
    input.credential,
  );
}
export function libraryRemove(input: {
  configPath: Parameters<typeof core.libraryRemove>[0];
  libraryId: Parameters<typeof core.libraryRemove>[1];
}) {
  return core.libraryRemove(input.configPath, input.libraryId);
}
export function librarySwitch(input: {
  configPath: Parameters<typeof core.librarySwitch>[0];
  libraryId: Parameters<typeof core.librarySwitch>[1];
}) {
  return core.librarySwitch(input.configPath, input.libraryId);
}
export function llmListModels(input: {
  profile: Parameters<typeof core.llmListModels>[0];
  credential?: Parameters<typeof core.llmListModels>[1];
}) {
  return core.llmListModels(input.profile, input.credential);
}
export function llmProbe(input: {
  profile: Parameters<typeof core.llmProbe>[0];
  credential?: Parameters<typeof core.llmProbe>[1];
}) {
  return core.llmProbe(input.profile, input.credential);
}
export function llmRemoveProfile(input: {
  configPath: Parameters<typeof core.llmRemoveProfile>[0];
  profileId: Parameters<typeof core.llmRemoveProfile>[1];
}) {
  return core.llmRemoveProfile(input.configPath, input.profileId);
}
export function llmSaveProvider(input: {
  configPath: Parameters<typeof core.llmSaveProvider>[0];
  provider: Parameters<typeof core.llmSaveProvider>[1];
}) {
  return core.llmSaveProvider(input.configPath, input.provider);
}
export function llmSelectProfile(input: {
  configPath: Parameters<typeof core.llmSelectProfile>[0];
  profileId?: Parameters<typeof core.llmSelectProfile>[1];
}) {
  return core.llmSelectProfile(input.configPath, input.profileId);
}
export function llmUpsertProfile(input: {
  configPath: Parameters<typeof core.llmUpsertProfile>[0];
  profile: Parameters<typeof core.llmUpsertProfile>[1];
}) {
  return core.llmUpsertProfile(input.configPath, input.profile);
}
export function narrationAnalyzeBatch(input: {
  root: Parameters<typeof core.narrationAnalyzeBatch>[0];
  configPath: Parameters<typeof core.narrationAnalyzeBatch>[1];
  requests: Parameters<typeof core.narrationAnalyzeBatch>[2];
  credential?: Parameters<typeof core.narrationAnalyzeBatch>[3];
  progress: Parameters<typeof core.narrationAnalyzeBatch>[4];
}) {
  return core.narrationAnalyzeBatch(
    input.root,
    input.configPath,
    input.requests,
    input.credential,
    input.progress,
  );
}
export function narrationAutoCastCharacters(input: {
  root: Parameters<typeof core.narrationAutoCastCharacters>[0];
  configPath: Parameters<typeof core.narrationAutoCastCharacters>[1];
  request: Parameters<typeof core.narrationAutoCastCharacters>[2];
  credential?: Parameters<typeof core.narrationAutoCastCharacters>[3];
  progress: Parameters<typeof core.narrationAutoCastCharacters>[4];
}) {
  return core.narrationAutoCastCharacters(
    input.root,
    input.configPath,
    input.request,
    input.credential,
    input.progress,
  );
}
export function narrationCancel(input: {
  root: Parameters<typeof core.narrationCancel>[0];
  bookId: Parameters<typeof core.narrationCancel>[1];
}) {
  return core.narrationCancel(input.root, input.bookId);
}
export function narrationClearReadingPlan(input: {
  root: Parameters<typeof core.narrationClearReadingPlan>[0];
  bookId: Parameters<typeof core.narrationClearReadingPlan>[1];
  contentVersion: Parameters<typeof core.narrationClearReadingPlan>[2];
  ids: Parameters<typeof core.narrationClearReadingPlan>[3];
}) {
  return core.narrationClearReadingPlan(
    input.root,
    input.bookId,
    input.contentVersion,
    input.ids,
  );
}
export function narrationDraftCharacters(input: {
  root: Parameters<typeof core.narrationDraftCharacters>[0];
  configPath: Parameters<typeof core.narrationDraftCharacters>[1];
  book: Parameters<typeof core.narrationDraftCharacters>[2];
  input: Parameters<typeof core.narrationDraftCharacters>[3];
  credential?: Parameters<typeof core.narrationDraftCharacters>[4];
  progress: Parameters<typeof core.narrationDraftCharacters>[5];
}) {
  return core.narrationDraftCharacters(
    input.root,
    input.configPath,
    input.book,
    input.input,
    input.credential,
    input.progress,
  );
}
export function narrationGetSettings(input: {
  root: Parameters<typeof core.narrationGetSettings>[0];
  bookId: Parameters<typeof core.narrationGetSettings>[1];
}) {
  return core.narrationGetSettings(input.root, input.bookId);
}
export function narrationImport(input: {
  root: Parameters<typeof core.narrationImport>[0];
  configPath: Parameters<typeof core.narrationImport>[1];
  request: Parameters<typeof core.narrationImport>[2];
  credential?: Parameters<typeof core.narrationImport>[3];
}) {
  return core.narrationImport(
    input.root,
    input.configPath,
    input.request,
    input.credential,
  );
}
export function narrationMergeSettings(input: {
  root: Parameters<typeof core.narrationMergeSettings>[0];
  bookId: Parameters<typeof core.narrationMergeSettings>[1];
  plan: Parameters<typeof core.narrationMergeSettings>[2];
}) {
  return core.narrationMergeSettings(input.root, input.bookId, input.plan);
}
export function narrationPrepare(input: {
  root: Parameters<typeof core.narrationPrepare>[0];
  configPath: Parameters<typeof core.narrationPrepare>[1];
  request: Parameters<typeof core.narrationPrepare>[2];
  defaultVoice: Parameters<typeof core.narrationPrepare>[3];
  credential?: Parameters<typeof core.narrationPrepare>[4];
}) {
  return core.narrationPrepare(
    input.root,
    input.configPath,
    input.request,
    input.defaultVoice,
    input.credential,
  );
}
export function narrationPreviewMerge(input: {
  root: Parameters<typeof core.narrationPreviewMerge>[0];
  configPath: Parameters<typeof core.narrationPreviewMerge>[1];
  bookId: Parameters<typeof core.narrationPreviewMerge>[2];
  automatic: Parameters<typeof core.narrationPreviewMerge>[3];
  credential?: Parameters<typeof core.narrationPreviewMerge>[4];
}) {
  return core.narrationPreviewMerge(
    input.root,
    input.configPath,
    input.bookId,
    input.automatic,
    input.credential,
  );
}
export function narrationReadingPlan(input: {
  root: Parameters<typeof core.narrationReadingPlan>[0];
  configPath: Parameters<typeof core.narrationReadingPlan>[1];
  bookId: Parameters<typeof core.narrationReadingPlan>[2];
  contentVersion: Parameters<typeof core.narrationReadingPlan>[3];
  defaultVoice: Parameters<typeof core.narrationReadingPlan>[4];
}) {
  return core.narrationReadingPlan(
    input.root,
    input.configPath,
    input.bookId,
    input.contentVersion,
    input.defaultVoice,
  );
}
export function narrationReassignReadingPlanEntry(input: {
  root: Parameters<typeof core.narrationReassignReadingPlanEntry>[0];
  bookId: Parameters<typeof core.narrationReassignReadingPlanEntry>[1];
  contentVersion: Parameters<typeof core.narrationReassignReadingPlanEntry>[2];
  entryId: Parameters<typeof core.narrationReassignReadingPlanEntry>[3];
  characterId: Parameters<typeof core.narrationReassignReadingPlanEntry>[4];
}) {
  return core.narrationReassignReadingPlanEntry(
    input.root,
    input.bookId,
    input.contentVersion,
    input.entryId,
    input.characterId,
  );
}
export function narrationResolveSettings(input: {
  root: Parameters<typeof core.narrationResolveSettings>[0];
  contentRoot: Parameters<typeof core.narrationResolveSettings>[1];
  libraryType: Parameters<typeof core.narrationResolveSettings>[2];
  bookId: Parameters<typeof core.narrationResolveSettings>[3];
  configPath: Parameters<typeof core.narrationResolveSettings>[4];
}) {
  return core.narrationResolveSettings(
    input.root,
    input.contentRoot,
    input.libraryType,
    input.bookId,
    input.configPath,
  );
}
export function narrationSaveSettings(input: {
  root: Parameters<typeof core.narrationSaveSettings>[0];
  settings: Parameters<typeof core.narrationSaveSettings>[1];
}) {
  return core.narrationSaveSettings(input.root, input.settings);
}
export function narrationSearchSources(input: {
  root: Parameters<typeof core.narrationSearchSources>[0];
  request: Parameters<typeof core.narrationSearchSources>[1];
}) {
  return core.narrationSearchSources(input.root, input.request);
}
export function publicationPrepare(input: {
  sourcePath: Parameters<typeof core.publicationPrepare>[0];
  format: Parameters<typeof core.publicationPrepare>[1];
  cacheRoot: Parameters<typeof core.publicationPrepare>[2];
}) {
  return core.publicationPrepare(
    input.sourcePath,
    input.format,
    input.cacheRoot,
  );
}
export function readingAddAnnotation(input: {
  sidecarRootPath: Parameters<typeof core.readingAddAnnotation>[0];
  libraryRootPath: Parameters<typeof core.readingAddAnnotation>[1];
  bookId: Parameters<typeof core.readingAddAnnotation>[2];
  format: Parameters<typeof core.readingAddAnnotation>[3];
  locator: Parameters<typeof core.readingAddAnnotation>[4];
  color: Parameters<typeof core.readingAddAnnotation>[5];
  note?: Parameters<typeof core.readingAddAnnotation>[6];
  recordedAtMs: Parameters<typeof core.readingAddAnnotation>[7];
}) {
  return core.readingAddAnnotation(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.locator,
    input.color,
    input.note,
    input.recordedAtMs,
  );
}
export function readingAddBookmark(input: {
  sidecarRootPath: Parameters<typeof core.readingAddBookmark>[0];
  libraryRootPath: Parameters<typeof core.readingAddBookmark>[1];
  bookId: Parameters<typeof core.readingAddBookmark>[2];
  format: Parameters<typeof core.readingAddBookmark>[3];
  locatorKey: Parameters<typeof core.readingAddBookmark>[4];
  locator: Parameters<typeof core.readingAddBookmark>[5];
  recordedAtMs: Parameters<typeof core.readingAddBookmark>[6];
}) {
  return core.readingAddBookmark(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.locatorKey,
    input.locator,
    input.recordedAtMs,
  );
}
export function readingAddSessionInterval(input: {
  sidecarRootPath: Parameters<typeof core.readingAddSessionInterval>[0];
  libraryRootPath: Parameters<typeof core.readingAddSessionInterval>[1];
  id: Parameters<typeof core.readingAddSessionInterval>[2];
  bookId: Parameters<typeof core.readingAddSessionInterval>[3];
  format: Parameters<typeof core.readingAddSessionInterval>[4];
  localDay: Parameters<typeof core.readingAddSessionInterval>[5];
  startedAtMs: Parameters<typeof core.readingAddSessionInterval>[6];
  durationSeconds: Parameters<typeof core.readingAddSessionInterval>[7];
  recordedAtMs: Parameters<typeof core.readingAddSessionInterval>[8];
}) {
  return core.readingAddSessionInterval(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.id,
    input.bookId,
    input.format,
    input.localDay,
    input.startedAtMs,
    input.durationSeconds,
    input.recordedAtMs,
  );
}
export function readingGetPosition(input: {
  sidecarRootPath: Parameters<typeof core.readingGetPosition>[0];
  bookId: Parameters<typeof core.readingGetPosition>[1];
  format: Parameters<typeof core.readingGetPosition>[2];
}) {
  return core.readingGetPosition(
    input.sidecarRootPath,
    input.bookId,
    input.format,
  );
}
export function readingGetStatistics(input: {
  sidecarRootPath: Parameters<typeof core.readingGetStatistics>[0];
  libraryRootPath: Parameters<typeof core.readingGetStatistics>[1];
  startDay: Parameters<typeof core.readingGetStatistics>[2];
  endDay: Parameters<typeof core.readingGetStatistics>[3];
}) {
  return core.readingGetStatistics(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.startDay,
    input.endDay,
  );
}
export function readingListAnnotations(input: {
  sidecarRootPath: Parameters<typeof core.readingListAnnotations>[0];
  bookId: Parameters<typeof core.readingListAnnotations>[1];
  format: Parameters<typeof core.readingListAnnotations>[2];
}) {
  return core.readingListAnnotations(
    input.sidecarRootPath,
    input.bookId,
    input.format,
  );
}
export function readingListBookmarks(input: {
  sidecarRootPath: Parameters<typeof core.readingListBookmarks>[0];
  bookId: Parameters<typeof core.readingListBookmarks>[1];
  format: Parameters<typeof core.readingListBookmarks>[2];
}) {
  return core.readingListBookmarks(
    input.sidecarRootPath,
    input.bookId,
    input.format,
  );
}
export function readingListPositionCandidates(input: {
  sidecarRootPath: Parameters<typeof core.readingListPositionCandidates>[0];
  libraryRootPath: Parameters<typeof core.readingListPositionCandidates>[1];
  bookId: Parameters<typeof core.readingListPositionCandidates>[2];
  format: Parameters<typeof core.readingListPositionCandidates>[3];
  nowMs: Parameters<typeof core.readingListPositionCandidates>[4];
}) {
  return core.readingListPositionCandidates(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.nowMs,
  );
}
export function readingRemoveAnnotation(input: {
  sidecarRootPath: Parameters<typeof core.readingRemoveAnnotation>[0];
  libraryRootPath: Parameters<typeof core.readingRemoveAnnotation>[1];
  bookId: Parameters<typeof core.readingRemoveAnnotation>[2];
  format: Parameters<typeof core.readingRemoveAnnotation>[3];
  id: Parameters<typeof core.readingRemoveAnnotation>[4];
  recordedAtMs: Parameters<typeof core.readingRemoveAnnotation>[5];
}) {
  return core.readingRemoveAnnotation(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.id,
    input.recordedAtMs,
  );
}
export function readingRemoveBookmark(input: {
  sidecarRootPath: Parameters<typeof core.readingRemoveBookmark>[0];
  libraryRootPath: Parameters<typeof core.readingRemoveBookmark>[1];
  bookId: Parameters<typeof core.readingRemoveBookmark>[2];
  format: Parameters<typeof core.readingRemoveBookmark>[3];
  locatorKey: Parameters<typeof core.readingRemoveBookmark>[4];
  recordedAtMs: Parameters<typeof core.readingRemoveBookmark>[5];
}) {
  return core.readingRemoveBookmark(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.locatorKey,
    input.recordedAtMs,
  );
}
export function readingSetFavoriteBook(input: {
  sidecarRootPath: Parameters<typeof core.readingSetFavoriteBook>[0];
  libraryRootPath: Parameters<typeof core.readingSetFavoriteBook>[1];
  bookId: Parameters<typeof core.readingSetFavoriteBook>[2];
  isFavorite: Parameters<typeof core.readingSetFavoriteBook>[3];
  recordedAtMs: Parameters<typeof core.readingSetFavoriteBook>[4];
}) {
  return core.readingSetFavoriteBook(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.isFavorite,
    input.recordedAtMs,
  );
}
export function readingSetPosition(input: {
  sidecarRootPath: Parameters<typeof core.readingSetPosition>[0];
  libraryRootPath: Parameters<typeof core.readingSetPosition>[1];
  bookId: Parameters<typeof core.readingSetPosition>[2];
  format: Parameters<typeof core.readingSetPosition>[3];
  locator: Parameters<typeof core.readingSetPosition>[4];
  displayProgression?: Parameters<typeof core.readingSetPosition>[5];
  recordedAtMs: Parameters<typeof core.readingSetPosition>[6];
}) {
  return core.readingSetPosition(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.locator,
    input.displayProgression,
    input.recordedAtMs,
  );
}
export function readingUpdateAnnotation(input: {
  sidecarRootPath: Parameters<typeof core.readingUpdateAnnotation>[0];
  libraryRootPath: Parameters<typeof core.readingUpdateAnnotation>[1];
  bookId: Parameters<typeof core.readingUpdateAnnotation>[2];
  format: Parameters<typeof core.readingUpdateAnnotation>[3];
  id: Parameters<typeof core.readingUpdateAnnotation>[4];
  color: Parameters<typeof core.readingUpdateAnnotation>[5];
  note?: Parameters<typeof core.readingUpdateAnnotation>[6];
  recordedAtMs: Parameters<typeof core.readingUpdateAnnotation>[7];
}) {
  return core.readingUpdateAnnotation(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.bookId,
    input.format,
    input.id,
    input.color,
    input.note,
    input.recordedAtMs,
  );
}
export function storageDelete(input: {
  access: Parameters<typeof core.storageDelete>[0];
  path: Parameters<typeof core.storageDelete>[1];
}) {
  return core.storageDelete(input.access, input.path);
}
export function storageDownloadRequest(input: {
  access: Parameters<typeof core.storageDownloadRequest>[0];
  path: Parameters<typeof core.storageDownloadRequest>[1];
}) {
  return core.storageDownloadRequest(input.access, input.path);
}
export function storageList(input: {
  access: Parameters<typeof core.storageList>[0];
  path: Parameters<typeof core.storageList>[1];
}) {
  return core.storageList(input.access, input.path);
}
export function storageRead(input: {
  access: Parameters<typeof core.storageRead>[0];
  path: Parameters<typeof core.storageRead>[1];
}) {
  return core.storageRead(input.access, input.path);
}
export function storageScopeRemoteRoot(input: {
  base?: Parameters<typeof core.storageScopeRemoteRoot>[0];
  library: Parameters<typeof core.storageScopeRemoteRoot>[1];
}) {
  return core.storageScopeRemoteRoot(input.base, input.library);
}
export function storageStat(input: {
  access: Parameters<typeof core.storageStat>[0];
  path: Parameters<typeof core.storageStat>[1];
}) {
  return core.storageStat(input.access, input.path);
}
export function storageWrite(input: {
  access: Parameters<typeof core.storageWrite>[0];
  path: Parameters<typeof core.storageWrite>[1];
  bytes: Parameters<typeof core.storageWrite>[2];
}) {
  return core.storageWrite(input.access, input.path, input.bytes);
}
export function syncBegin(input: {
  coordinatorId: Parameters<typeof core.syncBegin>[0];
  libraryId: Parameters<typeof core.syncBegin>[1];
  generation: Parameters<typeof core.syncBegin>[2];
}) {
  return core.syncBegin(input.coordinatorId, input.libraryId, input.generation);
}
export function syncComplete(input: {
  coordinatorId: Parameters<typeof core.syncComplete>[0];
  libraryId: Parameters<typeof core.syncComplete>[1];
  nowMs: Parameters<typeof core.syncComplete>[2];
}) {
  return core.syncComplete(input.coordinatorId, input.libraryId, input.nowMs);
}
export function syncEffectiveExecution(input: {
  coordinatorId: Parameters<typeof core.syncEffectiveExecution>[0];
  sidecarRootPath: Parameters<typeof core.syncEffectiveExecution>[1];
  execution: Parameters<typeof core.syncEffectiveExecution>[2];
  nowMs: Parameters<typeof core.syncEffectiveExecution>[3];
}) {
  return core.syncEffectiveExecution(
    input.coordinatorId,
    input.sidecarRootPath,
    input.execution,
    input.nowMs,
  );
}
export function syncFail(input: {
  coordinatorId: Parameters<typeof core.syncFail>[0];
  sidecarRootPath: Parameters<typeof core.syncFail>[1];
  execution: Parameters<typeof core.syncFail>[2];
  failureKind: Parameters<typeof core.syncFail>[3];
  reason: Parameters<typeof core.syncFail>[4];
  nowMs: Parameters<typeof core.syncFail>[5];
  randomFraction: Parameters<typeof core.syncFail>[6];
}) {
  return core.syncFail(
    input.coordinatorId,
    input.sidecarRootPath,
    input.execution,
    input.failureKind,
    input.reason,
    input.nowMs,
    input.randomFraction,
  );
}
export function syncFlush(input: {
  coordinatorId: Parameters<typeof core.syncFlush>[0];
  libraryId: Parameters<typeof core.syncFlush>[1];
  reason: Parameters<typeof core.syncFlush>[2];
  nowMs: Parameters<typeof core.syncFlush>[3];
}) {
  return core.syncFlush(
    input.coordinatorId,
    input.libraryId,
    input.reason,
    input.nowMs,
  );
}
export function syncRecover(input: {
  coordinatorId: Parameters<typeof core.syncRecover>[0];
  sidecarRootPath: Parameters<typeof core.syncRecover>[1];
  libraryId: Parameters<typeof core.syncRecover>[2];
  nowMs: Parameters<typeof core.syncRecover>[3];
}) {
  return core.syncRecover(
    input.coordinatorId,
    input.sidecarRootPath,
    input.libraryId,
    input.nowMs,
  );
}
export function syncRequest(input: {
  coordinatorId: Parameters<typeof core.syncRequest>[0];
  libraryId: Parameters<typeof core.syncRequest>[1];
  mode: Parameters<typeof core.syncRequest>[2];
  reason: Parameters<typeof core.syncRequest>[3];
  timing: Parameters<typeof core.syncRequest>[4];
  nowMs: Parameters<typeof core.syncRequest>[5];
}) {
  return core.syncRequest(
    input.coordinatorId,
    input.libraryId,
    input.mode,
    input.reason,
    input.timing,
    input.nowMs,
  );
}
export function syncRequestContextualPull(input: {
  coordinatorId: Parameters<typeof core.syncRequestContextualPull>[0];
  sidecarRootPath: Parameters<typeof core.syncRequestContextualPull>[1];
  libraryId: Parameters<typeof core.syncRequestContextualPull>[2];
  reason: Parameters<typeof core.syncRequestContextualPull>[3];
  nowMs: Parameters<typeof core.syncRequestContextualPull>[4];
}) {
  return core.syncRequestContextualPull(
    input.coordinatorId,
    input.sidecarRootPath,
    input.libraryId,
    input.reason,
    input.nowMs,
  );
}
export function syncResume(input: {
  coordinatorId: Parameters<typeof core.syncResume>[0];
  libraryId: Parameters<typeof core.syncResume>[1];
  nowMs: Parameters<typeof core.syncResume>[2];
}) {
  return core.syncResume(input.coordinatorId, input.libraryId, input.nowMs);
}
export function syncRunLibrary(input: {
  taskId: Parameters<typeof core.syncRunLibrary>[0];
  access: Parameters<typeof core.syncRunLibrary>[1];
  sidecarRootPath: Parameters<typeof core.syncRunLibrary>[2];
  nowMs: Parameters<typeof core.syncRunLibrary>[3];
  scope: Parameters<typeof core.syncRunLibrary>[4];
  forceCalibre: Parameters<typeof core.syncRunLibrary>[5];
  mode: Parameters<typeof core.syncRunLibrary>[6];
}) {
  return core.syncRunLibrary(
    input.taskId,
    input.access,
    input.sidecarRootPath,
    input.nowMs,
    input.scope,
    input.forceCalibre,
    input.mode,
  );
}
export function syncSafetySweepDelayMs(input: {
  coordinatorId: Parameters<typeof core.syncSafetySweepDelayMs>[0];
  randomFraction: Parameters<typeof core.syncSafetySweepDelayMs>[1];
}) {
  return core.syncSafetySweepDelayMs(input.coordinatorId, input.randomFraction);
}
export function syncSetLibraryOnline(input: {
  coordinatorId: Parameters<typeof core.syncSetLibraryOnline>[0];
  libraryId: Parameters<typeof core.syncSetLibraryOnline>[1];
  online: Parameters<typeof core.syncSetLibraryOnline>[2];
  nowMs: Parameters<typeof core.syncSetLibraryOnline>[3];
}) {
  return core.syncSetLibraryOnline(
    input.coordinatorId,
    input.libraryId,
    input.online,
    input.nowMs,
  );
}
export function ttsChangeUsage(input: {
  configPath: Parameters<typeof core.ttsChangeUsage>[0];
  providerId: Parameters<typeof core.ttsChangeUsage>[1];
  models: Parameters<typeof core.ttsChangeUsage>[2];
}) {
  return core.ttsChangeUsage(input.configPath, input.providerId, input.models);
}
export function ttsDiscoverModels(input: {
  profile: Parameters<typeof core.ttsDiscoverModels>[0];
  credential?: Parameters<typeof core.ttsDiscoverModels>[1];
}) {
  return core.ttsDiscoverModels(input.profile, input.credential);
}
export function ttsDiscoverQwenVoices(input: {
  endpoint: Parameters<typeof core.ttsDiscoverQwenVoices>[0];
  model: Parameters<typeof core.ttsDiscoverQwenVoices>[1];
  credential?: Parameters<typeof core.ttsDiscoverQwenVoices>[2];
}) {
  return core.ttsDiscoverQwenVoices(
    input.endpoint,
    input.model,
    input.credential,
  );
}
export function ttsDiscoverVoices(input: {
  profile: Parameters<typeof core.ttsDiscoverVoices>[0];
  credential?: Parameters<typeof core.ttsDiscoverVoices>[1];
}) {
  return core.ttsDiscoverVoices(input.profile, input.credential);
}
export function ttsListVoices(input: {
  configPath: Parameters<typeof core.ttsListVoices>[0];
  profileId: Parameters<typeof core.ttsListVoices>[1];
  credential?: Parameters<typeof core.ttsListVoices>[2];
}) {
  return core.ttsListVoices(
    input.configPath,
    input.profileId,
    input.credential,
  );
}
export function ttsPreviewProvider(input: {
  profile: Parameters<typeof core.ttsPreviewProvider>[0];
  cacheDirectory: Parameters<typeof core.ttsPreviewProvider>[1];
  text: Parameters<typeof core.ttsPreviewProvider>[2];
  voiceId: Parameters<typeof core.ttsPreviewProvider>[3];
  credential?: Parameters<typeof core.ttsPreviewProvider>[4];
}) {
  return core.ttsPreviewProvider(
    input.profile,
    input.cacheDirectory,
    input.text,
    input.voiceId,
    input.credential,
  );
}
export function ttsProbeProvider(input: {
  configPath: Parameters<typeof core.ttsProbeProvider>[0];
  profileId: Parameters<typeof core.ttsProbeProvider>[1];
  credential?: Parameters<typeof core.ttsProbeProvider>[2];
}) {
  return core.ttsProbeProvider(
    input.configPath,
    input.profileId,
    input.credential,
  );
}
export function ttsProviderCapabilities(input: {
  configPath: Parameters<typeof core.ttsProviderCapabilities>[0];
  profileId: Parameters<typeof core.ttsProviderCapabilities>[1];
}) {
  return core.ttsProviderCapabilities(input.configPath, input.profileId);
}
export function ttsQwenModels(input: {
  endpoint: Parameters<typeof core.ttsQwenModels>[0];
  credential?: Parameters<typeof core.ttsQwenModels>[1];
}) {
  return core.ttsQwenModels(input.endpoint, input.credential);
}
export function ttsRemoveProfile(input: {
  configPath: Parameters<typeof core.ttsRemoveProfile>[0];
  profileId: Parameters<typeof core.ttsRemoveProfile>[1];
}) {
  return core.ttsRemoveProfile(input.configPath, input.profileId);
}
export function ttsSaveProvider(input: {
  configPath: Parameters<typeof core.ttsSaveProvider>[0];
  provider: Parameters<typeof core.ttsSaveProvider>[1];
}) {
  return core.ttsSaveProvider(input.configPath, input.provider);
}
export function ttsSetArchetypeVoice(input: {
  configPath: Parameters<typeof core.ttsSetArchetypeVoice>[0];
  archetype: Parameters<typeof core.ttsSetArchetypeVoice>[1];
  voice?: Parameters<typeof core.ttsSetArchetypeVoice>[2];
}) {
  return core.ttsSetArchetypeVoice(
    input.configPath,
    input.archetype,
    input.voice,
  );
}
export function ttsSetDefaultEngine(input: {
  configPath: Parameters<typeof core.ttsSetDefaultEngine>[0];
  engine: Parameters<typeof core.ttsSetDefaultEngine>[1];
}) {
  return core.ttsSetDefaultEngine(input.configPath, input.engine);
}
export function ttsSetPlayback(input: {
  configPath: Parameters<typeof core.ttsSetPlayback>[0];
  playback: Parameters<typeof core.ttsSetPlayback>[1];
}) {
  return core.ttsSetPlayback(input.configPath, input.playback);
}
export function ttsSetVoice(input: {
  configPath: Parameters<typeof core.ttsSetVoice>[0];
  language: Parameters<typeof core.ttsSetVoice>[1];
  voice?: Parameters<typeof core.ttsSetVoice>[2];
}) {
  return core.ttsSetVoice(input.configPath, input.language, input.voice);
}
export function ttsSynthesize(input: {
  configPath: Parameters<typeof core.ttsSynthesize>[0];
  cacheDirectory: Parameters<typeof core.ttsSynthesize>[1];
  request: Parameters<typeof core.ttsSynthesize>[2];
  credential?: Parameters<typeof core.ttsSynthesize>[3];
}) {
  return core.ttsSynthesize(
    input.configPath,
    input.cacheDirectory,
    input.request,
    input.credential,
  );
}
export function ttsTestProvider(input: {
  profile: Parameters<typeof core.ttsTestProvider>[0];
  text: Parameters<typeof core.ttsTestProvider>[1];
  voiceId: Parameters<typeof core.ttsTestProvider>[2];
  credential?: Parameters<typeof core.ttsTestProvider>[3];
}) {
  return core.ttsTestProvider(
    input.profile,
    input.text,
    input.voiceId,
    input.credential,
  );
}
export function ttsUpsertProfile(input: {
  configPath: Parameters<typeof core.ttsUpsertProfile>[0];
  profile: Parameters<typeof core.ttsUpsertProfile>[1];
}) {
  return core.ttsUpsertProfile(input.configPath, input.profile);
}
