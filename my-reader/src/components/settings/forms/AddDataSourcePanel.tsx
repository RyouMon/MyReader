import { errorMessageKey } from "@my-reader/i18n/desktop"
import { errorMessage } from "@/lib/error-presentation"
import type {
  DataSource,
  DataSourceDropbox,
  DataSourceGdrive,
  DataSourceS3,
  DataSourceWebdav,
} from "@my-reader/tools/types/data-source"
import { useForm } from "@tanstack/react-form"
import { isTauri } from "@tauri-apps/api/core"
import { Cable, Loader2, LogIn } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import { StatusNotice } from "@/components/common/StatusNotice"
import { DropboxIcon } from "@/components/common/DropboxIcon"
import { GoogleDriveIcon } from "@/components/common/GoogleDriveIcon"
import { SaveButton } from "@/components/common/SaveButton"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { FieldGroup } from "@/components/ui/field"
import { FormTextField } from "@/components/common/FormTextField"
import { FormScrollArea } from "@/components/common/FormScrollArea"
import {
  type CreateDataSourceInput,
  useDataSourceMutations,
} from "@/hooks/queries/useDataSourcesQuery"
import { cn } from "@/lib/utils"
import { OnedriveDataSourceForm } from "./OnedriveDataSourceForm"

export type CreatableDataSourceType =
  | "webdav"
  | "onedrive"
  | "gdrive"
  | "dropbox"
  | "s3"

interface AddDataSourceFormProps {
  type: CreatableDataSourceType
  initialSource?: DataSource | null
  onCreateDataSource: (input: CreateDataSourceInput) => Promise<DataSource>
  onCreated?: (dataSource: DataSource) => void
  fillAvailableHeight?: boolean
}

export function AddDataSourceForm({
  type,
  initialSource = null,
  onCreateDataSource,
  onCreated,
  fillAvailableHeight = false,
}: AddDataSourceFormProps) {
  const { t } = useTranslation()
  const { testConnection } = useDataSourceMutations()
  const [submitting, setSubmitting] = useState(false)
  const [testing, setTesting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [testFeedback, setTestFeedback] = useState<{
    tone: "success" | "error"
    message: string
  } | null>(null)

  function clearMessages() {
    setSubmitError(null)
    setTestFeedback(null)
  }

  async function handleSubmit(
    input: CreateDataSourceInput,
  ): Promise<DataSource> {
    setSubmitting(true)
    clearMessages()
    try {
      const dataSource = await onCreateDataSource(input)
      onCreated?.(dataSource)
      return dataSource
    } catch (error) {
      setSubmitError(errorMessage(error))
      throw error
    } finally {
      setSubmitting(false)
    }
  }

  const handleTestWebdavConnection = async (
    datasource: Parameters<typeof testConnection>[0],
  ) => {
    clearMessages()
    if (!isTauri()) {
      setTestFeedback({
        tone: "error",
        message: t("addDataSourceForm.testDesktopOnly"),
      })
      return
    }
    setTesting(true)
    try {
      const result = await testConnection(datasource)
      setTestFeedback({
        tone: result.ok ? "success" : "error",
        message: result.ok
          ? t("addDataSourceForm.testSuccess")
          : t(errorMessageKey(result.errorKind)),
      })
    } finally {
      setTesting(false)
    }
  }

  const handleSubmitOnedrive = async (data: {
    name: string
    rootPath?: string | null
    displayName?: string | null
    email?: string | null
    refreshToken?: string
  }) => {
    const existingOnedrive =
      initialSource?.type === "onedrive" ? initialSource : null
    await handleSubmit({
      type: "onedrive",
      id: existingOnedrive?.id ?? "",
      name: existingOnedrive?.name || data.name,
      enabled: existingOnedrive?.enabled ?? true,
      clientId: existingOnedrive?.clientId ?? "",
      tenantId: existingOnedrive?.tenantId ?? "consumers",
      rootPath: existingOnedrive?.rootPath ?? data.rootPath ?? null,
      hasRefreshToken: true,
      displayName: data.displayName ?? null,
      email: data.email ?? null,
      refreshToken: data.refreshToken ?? "",
    })
  }

  const webdavFeedback = (
    <DataSourceFeedback error={submitError} result={testFeedback} />
  )
  const inlineFeedback = fillAvailableHeight ? webdavFeedback : undefined

  return (
    <div
      className={cn(
        "flex flex-col gap-3",
        fillAvailableHeight && "h-full min-h-0",
      )}
    >
      <DataSourceTypeSwitch
        type={type}
        initialSource={initialSource}
        submitting={submitting}
        testing={testing}
        fillAvailableHeight={fillAvailableHeight}
        inlineFeedback={inlineFeedback}
        submitError={submitError}
        onSubmit={handleSubmit}
        onClearMessages={clearMessages}
        onTestConnection={handleTestWebdavConnection}
        onSubmitOnedrive={handleSubmitOnedrive}
      />

      {!fillAvailableHeight && (type === "webdav" || type === "s3")
        ? webdavFeedback
        : null}
    </div>
  )
}

function DataSourceTypeSwitch({
  type,
  initialSource,
  submitting,
  testing,
  fillAvailableHeight,
  inlineFeedback,
  submitError,
  onSubmit,
  onClearMessages,
  onTestConnection,
  onSubmitOnedrive,
}: {
  type: CreatableDataSourceType
  initialSource: DataSource | null
  submitting: boolean
  testing: boolean
  fillAvailableHeight: boolean
  inlineFeedback: ReactNode
  submitError: string | null
  onSubmit: (input: CreateDataSourceInput) => Promise<DataSource>
  onClearMessages: () => void
  onTestConnection: (
    datasource: Parameters<
      ReturnType<typeof useDataSourceMutations>["testConnection"]
    >[0],
  ) => Promise<void>
  onSubmitOnedrive: (data: {
    name: string
    rootPath?: string | null
    displayName?: string | null
    email?: string | null
    refreshToken?: string
  }) => Promise<void>
}) {
  if (type === "webdav") {
    return (
      <WebdavDataSourceForm
        initialSource={
          initialSource?.type === "webdav" ? initialSource : undefined
        }
        loading={submitting || testing}
        submitting={submitting}
        testing={testing}
        fillAvailableHeight={fillAvailableHeight}
        feedback={inlineFeedback}
        onSubmit={onSubmit}
        onClearMessages={onClearMessages}
        onTestConnection={onTestConnection}
      />
    )
  }
  if (type === "onedrive") {
    return (
      <OnedriveDataSourceForm
        loading={submitting}
        fillAvailableHeight={fillAvailableHeight}
        onSubmit={onSubmitOnedrive}
      />
    )
  }
  if (type === "s3") {
    return (
      <S3DataSourceForm
        initialSource={initialSource?.type === "s3" ? initialSource : undefined}
        loading={submitting}
        fillAvailableHeight={fillAvailableHeight}
        feedback={inlineFeedback}
        onSubmit={onSubmit}
      />
    )
  }
  return (
    <CloudDataSourceForm
      type={type}
      initialSource={
        initialSource?.type === "gdrive" || initialSource?.type === "dropbox"
          ? initialSource
          : undefined
      }
      loading={submitting}
      error={submitError}
      onSubmit={onSubmit}
    />
  )
}

function DataSourceFeedback({
  error,
  result,
}: {
  error: string | null
  result: { tone: "success" | "error"; message: string } | null
}) {
  return (
    <div className="flex flex-col gap-3">
      {error ? <StatusNotice tone="error">{error}</StatusNotice> : null}
      {result ? (
        <StatusNotice tone={result.tone}>{result.message}</StatusNotice>
      ) : null}
    </div>
  )
}

function CloudDataSourceForm({
  type,
  initialSource,
  loading,
  error,
  onSubmit,
}: {
  type: "gdrive" | "dropbox"
  initialSource?: DataSourceGdrive | DataSourceDropbox
  loading: boolean
  error: string | null
  onSubmit: (input: CreateDataSourceInput) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const providerName =
    type === "gdrive"
      ? t("addDataSourceForm.typeGdrive")
      : t("addDataSourceForm.typeDropbox")
  const ProviderIcon = type === "gdrive" ? GoogleDriveIcon : DropboxIcon
  const [rootFolderId, setRootFolderId] = useState(
    initialSource?.type === "gdrive" ? (initialSource.rootFolderId ?? "") : "",
  )
  const busy = loading

  const handleSubmit = () => {
    const input: CreateDataSourceInput =
      type === "gdrive"
        ? {
            id: initialSource?.id,
            type: "gdrive",
            rootFolderId: rootFolderId.trim() || null,
          }
        : {
            id: initialSource?.id,
            type: "dropbox",
          }
    void onSubmit(input).catch(() => undefined)
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) handleSubmit()
      }}
    >
      <Empty
        className="rounded-none border-0 p-6 md:p-8"
        role={busy ? "status" : undefined}
        aria-live={busy ? "polite" : undefined}
      >
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {busy ? <Loader2 className="animate-spin" /> : <ProviderIcon />}
          </EmptyMedia>
          <EmptyTitle>
            {busy ? t("addDataSourceForm.cloudAuthenticating") : providerName}
          </EmptyTitle>
        </EmptyHeader>
        {error ? (
          <EmptyContent>
            <StatusNotice tone="error">{error}</StatusNotice>
          </EmptyContent>
        ) : null}
      </Empty>
      {type === "gdrive" ? (
        <FieldGroup className="gap-4">
          <FormTextField
            value={rootFolderId}
            onChange={(event) => setRootFolderId(event.target.value)}
            label={t("addDataSourceForm.rootFolderIdLabel")}
            placeholder={t("addDataSourceForm.rootFolderIdPlaceholder")}
            disabled={busy}
          />
        </FieldGroup>
      ) : null}
      {!busy ? (
        <DialogFooter className="mt-4 shrink-0 border-t border-border pt-3">
          <Button type="submit">
            <LogIn data-icon="inline-start" />
            {t("addDataSourceForm.signInWithProvider", {
              provider: providerName,
            })}
          </Button>
        </DialogFooter>
      ) : null}
    </form>
  )
}

function S3DataSourceForm({
  initialSource,
  loading,
  fillAvailableHeight = false,
  feedback,
  onSubmit,
}: {
  initialSource?: DataSourceS3
  loading: boolean
  fillAvailableHeight?: boolean
  feedback?: ReactNode
  onSubmit: (input: CreateDataSourceInput) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const hasSavedCredentials = Boolean(initialSource?.hasCredentials)
  const [values, setValues] = useState({
    name: initialSource?.name ?? "S3",
    endpoint: initialSource?.endpoint ?? "",
    bucket: initialSource?.bucket ?? "",
    region: initialSource?.region ?? "",
    rootPath: initialSource?.rootPath ?? "",
    accessKeyId: "",
    secretAccessKey: "",
    sessionToken: "",
  })
  const [error, setError] = useState<string | null>(null)
  const field = (
    key: keyof typeof values,
    label: string,
    secret = false,
    required = false,
    placeholder?: string,
  ) => (
    <FormTextField
      type={secret ? "password" : "text"}
      value={values[key]}
      onChange={(event) =>
        setValues((current) => ({ ...current, [key]: event.target.value }))
      }
      label={label}
      placeholder={placeholder}
      required={required}
      disabled={loading}
    />
  )
  const fields = (
    <>
      <FieldGroup className="gap-4 pt-2">
        {field("name", t("addDataSourceForm.nameLabel"))}
        {field("endpoint", t("addDataSourceForm.s3EndpointLabel"), false, true)}
        {field("bucket", t("addDataSourceForm.s3BucketLabel"), false, true)}
        {field("region", t("addDataSourceForm.s3RegionLabel"), false, true)}
        {field("rootPath", t("addDataSourceForm.s3RootPathLabel"))}
        {field(
          "accessKeyId",
          t("addDataSourceForm.accessKeyIdLabel"),
          false,
          !hasSavedCredentials,
          hasSavedCredentials ? "••••••••" : undefined,
        )}
        {field(
          "secretAccessKey",
          t("addDataSourceForm.secretAccessKeyLabel"),
          true,
          !hasSavedCredentials,
          hasSavedCredentials ? "••••••••" : undefined,
        )}
        {field("sessionToken", t("addDataSourceForm.sessionTokenLabel"), true)}
      </FieldGroup>
      {error ? <StatusNotice tone="error">{error}</StatusNotice> : null}
      {feedback}
    </>
  )
  return (
    <form
      noValidate
      className={cn(
        "flex flex-col gap-4",
        fillAvailableHeight && "h-full min-h-0",
      )}
      onSubmit={(event) => {
        event.preventDefault()
        const required: Array<[keyof typeof values, string]> = [
          ["endpoint", "addDataSourceForm.validation.endpoint"],
          ["bucket", "addDataSourceForm.validation.bucket"],
          ["region", "addDataSourceForm.validation.region"],
          ...(hasSavedCredentials
            ? []
            : ([
                ["accessKeyId", "addDataSourceForm.validation.accessKeyId"],
                [
                  "secretAccessKey",
                  "addDataSourceForm.validation.secretAccessKey",
                ],
              ] as Array<[keyof typeof values, string]>)),
        ]
        const missing = required.find(([key]) => !values[key].trim())
        if (missing) {
          setError(t(missing[1] as "addDataSourceForm.validation.endpoint"))
          return
        }
        setError(null)
        void onSubmit({
          id: initialSource?.id ?? "",
          type: "s3",
          enabled: initialSource?.enabled ?? true,
          name: values.name.trim() || "S3",
          endpoint: values.endpoint.trim(),
          bucket: values.bucket.trim(),
          region: values.region.trim(),
          rootPath: values.rootPath.trim() || null,
          virtualHostStyle: initialSource?.virtualHostStyle ?? false,
          hasCredentials: true,
          accessKeyId: values.accessKeyId.trim(),
          secretAccessKey: values.secretAccessKey,
          sessionToken: values.sessionToken.trim() || undefined,
        }).catch(() => undefined)
      }}
    >
      {fillAvailableHeight ? (
        <FormScrollArea className="flex-1">{fields}</FormScrollArea>
      ) : (
        fields
      )}
      <DialogFooter
        className={cn(
          "mt-4",
          fillAvailableHeight && "mt-0 shrink-0 border-t border-border pt-3",
        )}
      >
        <SaveButton disabled={loading} saving={loading} />
      </DialogFooter>
    </form>
  )
}

interface WebdavDataSourceFormProps {
  initialSource?: DataSourceWebdav
  loading: boolean
  submitting: boolean
  testing: boolean
  fillAvailableHeight: boolean
  feedback?: ReactNode
  onSubmit: (
    datasource: DataSourceWebdav & { password?: string },
  ) => Promise<unknown>
  onClearMessages: () => void
  onTestConnection: (
    datasource: DataSourceWebdav & { password?: string },
  ) => Promise<void>
}

type WebdavFieldName = "endpoint" | "port" | "username" | "password"

function splitWebdavEndpoint(rawEndpoint: string): {
  endpoint: string
  port: string
} {
  try {
    const trimmed = rawEndpoint.trim()
    const parsed = new URL(trimmed)
    const port = parsed.port
    parsed.port = ""
    const serialized = parsed.toString()
    return {
      endpoint:
        parsed.pathname === "/" && !trimmed.endsWith("/")
          ? serialized.replace(/\/$/, "")
          : serialized,
      port,
    }
  } catch {
    return { endpoint: rawEndpoint, port: "" }
  }
}

function WebdavDataSourceForm({
  initialSource,
  loading,
  submitting,
  testing,
  fillAvailableHeight,
  feedback,
  onSubmit,
  onClearMessages,
  onTestConnection,
}: WebdavDataSourceFormProps) {
  const { t } = useTranslation()
  const hasSavedPassword = Boolean(initialSource?.hasPassword)
  const initialEndpoint = useMemo(
    () =>
      initialSource
        ? splitWebdavEndpoint(initialSource.endpoint)
        : { endpoint: "", port: "" },
    [initialSource],
  )

  const addWebdavSchema = useMemo(
    () =>
      z.object({
        type: z.literal("webdav"),
        endpoint: z.string().trim().url(t("addDataSourceForm.validation.url")),
        port: z
          .string()
          .trim()
          .regex(/^\d*$/, t("addDataSourceForm.validation.portNumber"))
          .refine(
            (value) =>
              value.length === 0 ||
              (Number(value) >= 1 && Number(value) <= 65535),
            t("addDataSourceForm.validation.portRange"),
          ),
        username: z
          .string()
          .trim()
          .min(1, t("addDataSourceForm.validation.username")),
        password: hasSavedPassword
          ? z.string()
          : z.string().min(1, t("addDataSourceForm.validation.password")),
      }),
    [hasSavedPassword, t],
  )

  function buildWebdavName(endpoint: string, port: string): string {
    const parsed = new URL(endpoint.trim())
    const resolvedPort =
      port.trim() ||
      parsed.port ||
      (parsed.protocol === "https:" ? "443" : "80")
    return `${parsed.protocol}//${parsed.hostname}:${resolvedPort}${parsed.pathname}`
  }

  function mergeEndpointWithPort(endpoint: string, port: string): string {
    if (!port.trim()) return endpoint.trim()
    const parsed = new URL(endpoint.trim())
    parsed.port = port.trim()
    return parsed.toString()
  }

  const [testValidationErrors, setTestValidationErrors] = useState<
    Partial<Record<WebdavFieldName, string>>
  >({})

  function clearTestValidationErrors() {
    setTestValidationErrors({})
  }

  function mergeFieldErrors(
    schemaError: string | undefined,
    formErrors?: Array<{ message?: string } | undefined>,
  ) {
    if (!schemaError) return formErrors
    return [...(formErrors ?? []), { message: schemaError }]
  }

  const webdavForm = useForm({
    defaultValues: {
      type: "webdav" as const,
      endpoint: initialEndpoint.endpoint,
      port: initialEndpoint.port,
      username: initialSource?.username ?? "",
      password: "",
    },
    validators: {
      onSubmit: addWebdavSchema,
    },
    onSubmit: async ({ value }) => {
      await onSubmit(buildWebdavDataSourceFromForm(value))
      clearTestValidationErrors()
      webdavForm.reset()
    },
  })

  function buildWebdavDataSourceFromForm(
    value: z.infer<typeof addWebdavSchema>,
  ): DataSourceWebdav & { password?: string } {
    const endpoint = mergeEndpointWithPort(value.endpoint, value.port)
    return {
      id: initialSource?.id ?? "",
      type: "webdav",
      name: buildWebdavName(value.endpoint, value.port),
      enabled: initialSource?.enabled ?? true,
      endpoint,
      username: value.username.trim(),
      password: value.password,
      hasPassword: hasSavedPassword || value.password.length > 0,
      rootPath: initialSource?.rootPath ?? null,
    }
  }

  function buildTestPayload(
    value: z.infer<typeof addWebdavSchema>,
  ): DataSourceWebdav & { password?: string } {
    return buildWebdavDataSourceFromForm(value)
  }

  async function handleTestConnection() {
    const parsed = addWebdavSchema.safeParse(webdavForm.state.values)
    if (!parsed.success) {
      const nextErrors: Partial<Record<WebdavFieldName, string>> = {}
      for (const issue of parsed.error.issues) {
        const fieldName = issue.path[0]
        if (
          fieldName !== "endpoint" &&
          fieldName !== "port" &&
          fieldName !== "username" &&
          fieldName !== "password"
        ) {
          continue
        }
        webdavForm.setFieldMeta(fieldName, (prev) => ({
          ...prev,
          isTouched: true,
        }))
        if (!nextErrors[fieldName]) {
          nextErrors[fieldName] = issue.message
        }
      }
      setTestValidationErrors(nextErrors)
      onClearMessages()
      return
    }
    clearTestValidationErrors()
    await onTestConnection(buildTestPayload(parsed.data))
  }

  return (
    <form
      className={cn(fillAvailableHeight && "flex h-full min-h-0 flex-col")}
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void webdavForm.handleSubmit()
      }}
    >
      <FormScrollArea
        data-slot="webdav-form-content"
        className={cn(fillAvailableHeight && "flex-1")}
      >
        <FieldGroup className="gap-4">
          <webdavForm.Field name="endpoint">
            {(field) => {
              const isInvalid =
                (field.state.meta.isTouched && !field.state.meta.isValid) ||
                Boolean(testValidationErrors.endpoint)
              return (
                <FormTextField
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => {
                    field.handleChange(event.target.value)
                    clearTestValidationErrors()
                    onClearMessages()
                  }}
                  placeholder={t("addDataSourceForm.endpointPlaceholder")}
                  disabled={loading}
                  label={t("addDataSourceForm.endpointLabel")}
                  error={isInvalid}
                  helperText={
                    isInvalid
                      ? (
                          mergeFieldErrors(
                            testValidationErrors.endpoint,
                            field.state.meta.errors,
                          ) ?? []
                        )
                          .map((error) => error?.message)
                          .filter(Boolean)
                          .join(" ")
                      : undefined
                  }
                />
              )
            }}
          </webdavForm.Field>
          <webdavForm.Field name="port">
            {(field) => {
              const isInvalid =
                (field.state.meta.isTouched && !field.state.meta.isValid) ||
                Boolean(testValidationErrors.port)
              return (
                <FormTextField
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => {
                    field.handleChange(event.target.value)
                    clearTestValidationErrors()
                    onClearMessages()
                  }}
                  placeholder={t("addDataSourceForm.portPlaceholder")}
                  disabled={loading}
                  label={t("addDataSourceForm.portLabel")}
                  error={isInvalid}
                  slotProps={{ htmlInput: { inputMode: "numeric" } }}
                  helperText={
                    isInvalid
                      ? (
                          mergeFieldErrors(
                            testValidationErrors.port,
                            field.state.meta.errors,
                          ) ?? []
                        )
                          .map((error) => error?.message)
                          .filter(Boolean)
                          .join(" ")
                      : undefined
                  }
                />
              )
            }}
          </webdavForm.Field>
          <webdavForm.Field name="username">
            {(field) => {
              const isInvalid =
                (field.state.meta.isTouched && !field.state.meta.isValid) ||
                Boolean(testValidationErrors.username)
              return (
                <FormTextField
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => {
                    field.handleChange(event.target.value)
                    clearTestValidationErrors()
                    onClearMessages()
                  }}
                  placeholder={t("addDataSourceForm.usernamePlaceholder")}
                  disabled={loading}
                  label={t("addDataSourceForm.usernameLabel")}
                  error={isInvalid}
                  helperText={
                    isInvalid
                      ? (
                          mergeFieldErrors(
                            testValidationErrors.username,
                            field.state.meta.errors,
                          ) ?? []
                        )
                          .map((error) => error?.message)
                          .filter(Boolean)
                          .join(" ")
                      : undefined
                  }
                />
              )
            }}
          </webdavForm.Field>
          <webdavForm.Field name="password">
            {(field) => {
              const isInvalid =
                (field.state.meta.isTouched && !field.state.meta.isValid) ||
                Boolean(testValidationErrors.password)
              return (
                <FormTextField
                  type="password"
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => {
                    field.handleChange(event.target.value)
                    clearTestValidationErrors()
                    onClearMessages()
                  }}
                  placeholder={
                    hasSavedPassword
                      ? "••••••••"
                      : t("addDataSourceForm.passwordPlaceholder")
                  }
                  disabled={loading}
                  label={t("addDataSourceForm.passwordLabel")}
                  error={isInvalid}
                  helperText={
                    isInvalid
                      ? (
                          mergeFieldErrors(
                            testValidationErrors.password,
                            field.state.meta.errors,
                          ) ?? []
                        )
                          .map((error) => error?.message)
                          .filter(Boolean)
                          .join(" ")
                      : undefined
                  }
                />
              )
            }}
          </webdavForm.Field>
        </FieldGroup>
        {feedback ? <div className="mt-3">{feedback}</div> : null}
      </FormScrollArea>
      <DialogFooter
        className={cn(
          "shrink-0 flex-row items-center justify-between border-t border-border pt-3 sm:justify-between",
          fillAvailableHeight ? "mt-4" : "mt-7",
        )}
      >
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void handleTestConnection()}
          disabled={loading || testing}
        >
          {testing ? (
            <Loader2 data-icon="inline-start" className="animate-spin" />
          ) : (
            <Cable data-icon="inline-start" />
          )}
          {testing
            ? t("addDataSourceForm.testing")
            : t("addDataSourceForm.testConnection")}
        </Button>
        <SaveButton disabled={loading} saving={submitting} />
      </DialogFooter>
    </form>
  )
}
