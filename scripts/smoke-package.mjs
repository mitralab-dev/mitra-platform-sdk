import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';

const consumerDirectory = mkdtempSync(join(tmpdir(), 'mitra-platform-sdk-smoke-'));
const typeScriptCompiler = join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');
const coreTarball = process.env.MITRA_SDK_CORE_TARBALL;
const npmCli = process.env.npm_execpath
  ?? join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');

if (!existsSync(npmCli)) {
  throw new Error('npm CLI was not found; run this smoke test through an npm script');
}

function npm(args, options = {}) {
  return execFileSync(process.execPath, [npmCli, ...args], options);
}
// The pinned legacy dependency currently exposes 66 public types. A surface
// change must add an equally deprecated identity alias before this can pass.
const legacyTypeAliasPattern =
  /\/\*\* @deprecated Legacy compatibility type\. \*\/\s+type (\w+) = LegacyTypes\.\1;/g;

for (const declarationFile of ['index.d.ts', 'index.d.cts']) {
  const declarations = readFileSync(join(process.cwd(), 'dist', declarationFile), 'utf8');
  const deprecatedLegacyTypes = [...declarations.matchAll(legacyTypeAliasPattern)];
  if (deprecatedLegacyTypes.length !== 66) {
    throw new Error(
      `${declarationFile} exposes ${deprecatedLegacyTypes.length} deprecated legacy types; expected 66`
    );
  }
}

// The new surface, plus the deprecated mitra-interactions-sdk surface the
// package re-exports so legacy applications can swap the dependency.
const expectedExports = JSON.stringify(
  [
    'FileTransferError',
    'MitraApiError',
    'createClient',
    'callIntegrationMitra',
    'configureSdkMitra',
    'createMitraInstance',
    'createRecordMitra',
    'createRecordsBatchMitra',
    'deleteRecordMitra',
    'exchangeSsoCodeMitra',
    'executePublicServerFunctionAsyncMitra',
    'executePublicServerFunctionMitra',
    'executeServerFunctionAsyncMitra',
    'executeServerFunctionMitra',
    'getAgentTaskMitra',
    'getConfig',
    'getPublicServerFunctionExecutionMitra',
    'getRecordMitra',
    'listIntegrationsMitra',
    'listRecordsMitra',
    'loginMitra',
    'loginWithGoogleMitra',
    'loginWithMicrosoftMitra',
    'manageAgentChatMitra',
    'manageAgentCredentialMitra',
    'patchRecordMitra',
    'refreshTokenSilently',
    'resolveProjectId',
    'stopServerFunctionExecutionMitra',
    'updateRecordMitra',
  ].sort()
);

// Each build of the package must throw the FileTransferError it exports, or an app's instanceof
// check fails in one of them. Storage refuses the bytes, so the upload ends in a send failure.
const refusedUploadCheck = `globalThis.fetch = async (url, init) => {
  if (url === "https://api.example.com/data-manager/api/v1/files") {
    return new Response(JSON.stringify({ fileId: "file-id", uploadUrl: "https://storage.example.com/file-id?X-Amz-Signature=signature", uploadMethod: "PUT", uploadHeaders: { "content-type": "text/plain" }, expiresAt: "2026-11-14T12:05:00Z" }), { status: 201 })
  }
  if (url.startsWith("https://storage.example.com/")) return new Response("", { status: 403 })
  if (url === "https://api.example.com/data-manager/api/v1/files/file-id" && init.method === "DELETE") return new Response(null, { status: 204 })
  throw new Error("Unexpected request")
}
client.files.upload(new Blob(["x"], { type: "text/plain" }), { kind: "TEMPORARY", visibility: "PRIVATE", name: "notes.txt" }).then(
  () => { throw new Error("files.upload resolved although storage refused the bytes") },
  (error) => { if (!(error instanceof sdk.FileTransferError) || error.step !== "send") throw new Error("files.upload did not reject with the exported FileTransferError") }
)`;

try {
  const packOutput = npm(
    ['pack', '--json', '--pack-destination', consumerDirectory],
    { encoding: 'utf8' }
  );
  const [{ filename, files }] = JSON.parse(packOutput);
  const packedFiles = new Set(files.map(({ path }) => path));
  for (const expectedFile of [
    'CHANGELOG.md',
    'LICENSE',
    'README.md',
    'dist/index.cjs',
    'dist/index.d.cts',
    'dist/index.d.ts',
    'dist/index.js',
    'package.json',
  ]) {
    if (!packedFiles.has(expectedFile)) {
      throw new Error(`Package is missing ${expectedFile}`);
    }
  }
  const tarball = join(consumerDirectory, filename);

  writeFileSync(
    join(consumerDirectory, 'package.json'),
    JSON.stringify({ name: 'platform-sdk-smoke-consumer', private: true, type: 'module' })
  );
  npm(
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...(coreTarball ? [coreTarball] : []),
      tarball,
    ],
    { cwd: consumerDirectory, stdio: 'inherit' }
  );

  writeFileSync(
    join(consumerDirectory, 'consumer.mts'),
    `import type { MitraConfig as InteractionsMitraConfig } from "mitra-interactions-sdk"
import {
  createClient,
  FileTransferError,
  MitraApiError,
  executeServerFunctionMitra,
  loginWithGoogleMitra,
  type AgentReadyProvider,
  type AgentSubagentHistory,
  type AgentTaskLastTurn,
  type AgentTaskTurn,
  type AgentTaskTurnStateEntry,
  type AgentTurnCompaction,
  type AiProviders,
  type AiProvidersModule,
  type IncludedAiQuota,
  type IncludedAiQuotaWindow,
  type ManagedAiProfile,
  type OpencodeAiProvider,
  type AllTokens,
  type BackofficeToken,
  type EmailCodeRequest,
  type EmailCodeRequestResult,
  type EmailCodeVerification,
  type EntityTable,
  type FileMetadata,
  type FileReadUrl,
  type FileReadUrls,
  type FilesModule,
  type FileTransferStep,
  type FileUploadOptions,
  type FunctionExecution,
  type GoogleSignInOptions,
  type NativeAgentTaskSession,
  type NativeAgentTimelineItem,
  type NativeAgentToolEvent,
  type LoginResponse,
  type MitraClient,
  type MitraConfig,
  type PasswordChange,
  type PasswordResetConfirmation,
  type PasswordResetOptions,
  type PasswordResetRequestResult,
  type PasswordSignUpCompletion,
  type PasswordSignUpRequest,
  type PasswordSignUpRequestResult,
  type ProxyInput,
  type QueryResult,
  type User,
} from "@mitralab.io/platform-sdk"

const client: MitraClient = createClient({ appId: "app", apiUrl: "https://api.example.com" })
const aiProviders: AiProvidersModule = client.aiProviders
const providers: Promise<AiProviders> = aiProviders.get()
void providers.then((response) => {
  const profile: ManagedAiProfile | null | undefined = response.managedAiProfile
  const quota: IncludedAiQuota | null = response.includedAiQuota
  const day: IncludedAiQuotaWindow | undefined = quota?.windows.day
  const opencode: OpencodeAiProvider = response.opencode
  void [profile, day, opencode]
})
// @ts-expect-error Provider discovery cannot replace the client module.
client.aiProviders = aiProviders
// @ts-expect-error Provider discovery has no preference write operation.
void client.aiProviders.setActiveEngine("IMMERSION")
// @ts-expect-error App identity comes from client configuration, not the read request.
void client.aiProviders.get({ appId: "another-app" })
const turnStates: Promise<AgentTaskTurnStateEntry[]> | undefined = client.agentTasks.turnStates?.(["00000000-0000-4000-8000-000000000001"])
void turnStates?.then(([entry]) => {
  const turn: AgentTaskTurn | null | undefined = entry?.turn
  const lastTurn: AgentTaskLastTurn | null | undefined = turn?.lastTurn
  void [lastTurn]
})
void client.agentTasks.setInstructions?.("00000000-0000-4000-8000-000000000001", null)
void client.agentTasks.listMessages("00000000-0000-4000-8000-000000000001", { thread: "root" })
void client.agentTasks.listMessages("00000000-0000-4000-8000-000000000001", { parentToolId: "tool-id" })
void client.agentTasks.listMessages("00000000-0000-4000-8000-000000000001", { count: "root" })
const compactionsOf = (result: { compactions?: AgentTurnCompaction[] }): AgentTurnCompaction[] => result.compactions ?? []
void compactionsOf
const files: FilesModule = client.files
const uploadOptions: FileUploadOptions = { kind: "PERMANENT", visibility: "PRIVATE", signal: AbortSignal.timeout(60_000) }
const uploaded: Promise<FileMetadata> = files.upload(new Blob(["hello"]), { ...uploadOptions, name: "notes.txt" })
void uploaded.catch((reason: unknown) => {
  if (reason instanceof FileTransferError) {
    const step: FileTransferStep = reason.step
    const cleanedUp: boolean = reason.cleanedUp
    void [step, cleanedUp, reason.fileId]
  }
})
const readUrl: Promise<FileReadUrl> = files.getUrl("file-id", { expiresInSeconds: 600 })
const readUrls: Promise<FileReadUrls> = files.getUrls(["file-id"])
const downloaded: Promise<Blob> = files.download("file-id", { signal: new AbortController().signal })
void [readUrl, readUrls, downloaded, files.get("file-id"), files.delete("file-id")]
// @ts-expect-error The files module cannot be replaced on the client.
client.files = files
// @ts-expect-error The kind is TEMPORARY or PERMANENT.
void files.upload(new Blob(["hello"]), { kind: "FOREVER", visibility: "PRIVATE", name: "notes.txt" })
const user: User = { id: "user", tenantId: "tenant", email: "user@example.com", name: null }
const query: QueryResult = { rows: [], affectedRows: null, durationMs: 0 }
const proxy: ProxyInput = { method: "GET", endpoint: "/", queryParams: { limit: "10" } }
const table: EntityTable = client.entities.getTable("Task")
const execution: FunctionExecution | undefined = undefined
const googleOptions: GoogleSignInOptions = { mode: "popup" }
// @ts-expect-error Google account creation is not a browser SDK option.
const unsupportedGoogleCreate: GoogleSignInOptions = { create: false }
const error = new MitraApiError("message", 400, "CODE", {})
const rateLimited = new MitraApiError("message", 429, "RATE_LIMITED", {}, 30)
const retryAfterSeconds: number | null = rateLimited.retryAfterSeconds
const emailCodeRequest: EmailCodeRequest = { email: user.email, language: "pt-BR" }
const emailCodeVerification: EmailCodeVerification = { receipt: "receipt", code: "123456" }
// @ts-expect-error The platform writes the message in Portuguese or English only.
const unsupportedEmailLanguage: EmailCodeRequest = { email: user.email, language: "es" }
const emailCodeRequested: Promise<EmailCodeRequestResult> =
  client.auth.requestEmailCode(emailCodeRequest)
const allTokens: AllTokens | null = client.auth.allTokens
const b2bAccessToken: string | undefined = allTokens?.b2bToken?.accessToken
// @ts-expect-error The extra login tokens are issued by IAM, never set by the application.
client.auth.allTokens = null
const loginTokens: AllTokens = { platform: null, mitraSpace: null, b2bToken: null, backoffice: null }
// @ts-expect-error The SDK hands out frozen tokens, so a renewed pair cannot be written back.
loginTokens.b2bToken = null
const backoffice: Promise<BackofficeToken | null> = client.auth.ensureFreshBackofficeToken()
// @ts-expect-error The backoffice token is renewed by the app refresh, so it has no refresh of its own.
const backofficeRefresh: string | undefined = allTokens?.backoffice?.refreshToken

void client.auth.currentUser
void client.auth.isAuthenticated
void client.auth.onAuthStateChange(() => undefined)
void client.auth.checkAuth()
void client.auth.ensureFreshSession()
void client.auth.ensureFreshSession(15_000)
void client.auth.ensureFreshBackofficeToken()
void client.auth.ensureFreshBackofficeToken(15_000)
void client.auth.signIn({ email: user.email, password: "password" })
void client.auth.signUp({ email: user.email, password: "password" })
void client.auth.signInWithGoogle(googleOptions)
void client.auth.completeGoogleSignInRedirect()
void client.auth.signInWithEmail({ mode: "popup" })
void client.auth.verifyEmailCode(emailCodeVerification)
void client.auth.completeEmailSignInRedirect()
const connectionUser: Promise<User | null> = client.auth.completeIdentityConnectionSignInRedirect()
const passwordUser: Promise<User> = client.auth.signInWithPassword()
void client.auth.signUpWithPassword()
void client.auth.changePassword()
const passwordResetOptions: PasswordResetOptions = { language: "en" }
const passwordResetRequested: Promise<PasswordResetRequestResult> =
  client.auth.requestPasswordReset(user.email, passwordResetOptions)
const passwordLoginEnabled: boolean = client.passwordLoginEnabled
// @ts-expect-error The popup takes no credentials: the password is typed on the Mitra auth page.
void client.auth.signInWithPassword({ email: user.email, password: "password" })
const formUser: Promise<User> = client.auth.signInWithPasswordForm({ email: user.email, password: "password" })
const passwordSignUpRequest: PasswordSignUpRequest = { email: user.email, language: "en" }
const passwordSignUpStarted: Promise<PasswordSignUpRequestResult> =
  client.auth.startPasswordSignUp(passwordSignUpRequest)
const passwordSignUpCompletion: PasswordSignUpCompletion = { receipt: "receipt", code: "123456", password: "password" }
void client.auth.completePasswordSignUp(passwordSignUpCompletion)
const firstPassword: PasswordChange = { newPassword: "password" }
void client.auth.changePasswordForm(firstPassword)
void client.auth.changePasswordForm({ currentPassword: "password", newPassword: "new-password" })
const resetToken: string | null = client.auth.readPasswordResetToken()
const resetConfirmation: PasswordResetConfirmation = { token: "token", newPassword: "password" }
const resetConfirmed: Promise<void> = client.auth.confirmPasswordReset(resetConfirmation)
client.auth.signOut()
client.auth.redirectToLogin()
void client.init()
void client.functions.execute("function-id")
void client.functions.executeAsync("function-id")
void client.functions.getExecution("execution-id")
void client.functions.cancelExecution("execution-id")
void client.publicFunctions.execute("public-function-id")
void client.publicFunctions.executeAsync("public-function-id")
void client.integration.executeByAlias("billing", { method: "GET", endpoint: "/invoices" })
void client.integration.list({ page: 0, size: 20 })
void client.agentCredentials.list()
void client.agentCredentials.listModels()
void client.agentCredentials.startOAuth("ANTHROPIC")
void client.agentCredentials.startDeviceAuthorization("OPENAI")
void client.agentCredentials.saveApiKey("GOOGLE", "secret")
void client.agentCredentials.startOAuth("GOOGLE")
// @ts-expect-error Session recovery is internal to Platform transports.
void client.auth.handleUnauthorized(null)
// @ts-expect-error Preview handoff is not part of the public template auth contract.
void client.auth.signInFromPreview()
// @ts-expect-error OpenAI OAuth is not a supported producer flow.
void client.agentCredentials.startOAuth("OPENAI")
const agentSession: NativeAgentTaskSession = client.agentTasks.session({ create: true, agentType: "CLAUDE" })
agentSession.send("hello")
const readyProviders: Promise<AgentReadyProvider[]> = client.agentCredentials.providers("agent-id", { scope: "ACCOUNT" })
const hasOlder: boolean = agentSession.hasOlder
const olderItems: Promise<readonly NativeAgentTimelineItem[]> = agentSession.loadOlder()
const subagentHistory: Promise<AgentSubagentHistory> = agentSession.loadSubagent("tool-id", { limit: 50 })
void subagentHistory.then((page) => { const before: string | undefined = page.before; void [page.items, page.hasOlder, before] })
const sentId: string | undefined = agentSession.send("again", { clientMessageId: "00000000-0000-4000-8000-000000000002" })
void sentId
agentSession.on("delivery", (delivery) => { const state: "delayed" | "sent" | "failed" = delivery.state; void [state, delivery.clientMessageId] })
const reopened: NativeAgentTaskSession = client.agentTasks.session({ taskId: "task-id", reopen: true })
void reopened
agentSession.on("notification", (notification) => { const outcome: string = notification.outcome; void outcome })
const notificationOf = (item: NativeAgentTimelineItem): Record<string, unknown> | undefined => (item.kind === "notification" ? item.payload : undefined)
const notificationSummaryOf = (item: NativeAgentTimelineItem): string | undefined => (item.kind === "notification" ? item.summary : undefined)
void notificationSummaryOf
const toolTitle = (tool: NativeAgentToolEvent): string | undefined => tool.title
void notificationOf
void toolTitle
agentSession.close()
const legacyConfig: MitraConfig = { baseURL: "https://api.example.com", projectId: "app" }
const interactionsConfig: InteractionsMitraConfig = legacyConfig
const structurallyIdenticalConfig: MitraConfig = interactionsConfig
const legacySession: Promise<LoginResponse> = loginWithGoogleMitra({ projectId: "app" })

void b2bAccessToken
void backoffice
void backofficeRefresh
void table
void query
void proxy
void execution
void unsupportedGoogleCreate
void error
void retryAfterSeconds
void unsupportedEmailLanguage
void emailCodeRequested
void passwordUser
void passwordResetRequested
void passwordLoginEnabled
void formUser
void connectionUser
void passwordSignUpStarted
void resetToken
void resetConfirmed
void readyProviders
void hasOlder
void olderItems
void legacyConfig
void interactionsConfig
void structurallyIdenticalConfig
void legacySession
void executeServerFunctionMitra
`
  );
  writeFileSync(
    join(consumerDirectory, 'consumer.cts'),
    `import sdk = require("@mitralab.io/platform-sdk")
const client: sdk.MitraClient = sdk.createClient({ appId: "app", apiUrl: "https://api.example.com" })
const aiProviders: sdk.AiProvidersModule = client.aiProviders
const providers: Promise<sdk.AiProviders> = aiProviders.get()
void providers.then((response) => {
  const profile: sdk.ManagedAiProfile | null | undefined = response.managedAiProfile
  const quota: sdk.IncludedAiQuota | null = response.includedAiQuota
  const day: sdk.IncludedAiQuotaWindow | undefined = quota?.windows.day
  const opencode: sdk.OpencodeAiProvider = response.opencode
  void [profile, day, opencode]
})
// @ts-expect-error Provider discovery has no preference write operation.
void client.aiProviders.setActiveEngine("IMMERSION")
const files: sdk.FilesModule = client.files
const uploaded: Promise<sdk.FileMetadata> = files.upload(new Blob(["hello"]), { kind: "TEMPORARY", visibility: "APP", name: "notes.txt" })
void uploaded.catch((reason: unknown) => (reason instanceof sdk.FileTransferError ? reason.step : undefined))
const turnStates: Promise<sdk.AgentTaskTurnStateEntry[]> | undefined = client.agentTasks.turnStates?.(["00000000-0000-4000-8000-000000000001"])
void turnStates?.then(([entry]) => {
  const turn: sdk.AgentTaskTurn | null | undefined = entry?.turn
  const lastTurn: sdk.AgentTaskLastTurn | null | undefined = turn?.lastTurn
  void [lastTurn]
})
const compactions: sdk.AgentTurnCompaction[] = []
void compactions
const user: sdk.User = { id: "user", tenantId: "tenant", email: "user@example.com", name: null }
const query: sdk.QueryResult = { rows: [], affectedRows: null, durationMs: 0 }
const proxy: sdk.ProxyInput = { method: "GET", endpoint: "/", queryParams: { limit: "10" } }
const error = new sdk.MitraApiError("message", 400, "CODE", {})
const emailCodeRequest: sdk.EmailCodeRequest = { email: user.email }
const googleOptions: sdk.GoogleSignInOptions = { mode: "redirect" }
// @ts-expect-error Google language is not a browser SDK option.
const unsupportedGoogleLanguage: sdk.GoogleSignInOptions = { language: "pt-BR" }
const legacyConfig: sdk.MitraConfig = { baseURL: "https://api.example.com", projectId: "app" }
void client.auth.signInWithGoogle(googleOptions)
void client.auth.completeGoogleSignInRedirect()
void client.auth.requestEmailCode(emailCodeRequest)
void client.auth.ensureFreshSession()
void client.publicFunctions.execute("public-function-id")
void client.integration.list()
const agentSession: sdk.NativeAgentTaskSession = client.agentTasks.session({ taskId: "task-id" })
const readyProviders: Promise<sdk.AgentReadyProvider[]> = client.agentCredentials.providers()
const hasOlder: boolean = agentSession.hasOlder
const olderItems: Promise<readonly sdk.NativeAgentTimelineItem[]> = agentSession.loadOlder()
const subagentHistory: Promise<sdk.AgentSubagentHistory> = agentSession.loadSubagent("tool-id")
void subagentHistory
agentSession.on("notification", (notification) => { const outcome: string = notification.outcome; void outcome })
const notificationOf = (item: sdk.NativeAgentTimelineItem): Record<string, unknown> | undefined => (item.kind === "notification" ? item.payload : undefined)
const notificationSummaryOf = (item: sdk.NativeAgentTimelineItem): string | undefined => (item.kind === "notification" ? item.summary : undefined)
void notificationSummaryOf
const toolTitle = (tool: sdk.NativeAgentToolEvent): string | undefined => tool.title
void notificationOf
void toolTitle
agentSession.close()
void readyProviders
void hasOlder
void olderItems
void client
void user
void query
void proxy
void error
void emailCodeRequest
void unsupportedGoogleLanguage
void legacyConfig
void sdk.executeServerFunctionMitra
`
  );
  execFileSync(
    process.execPath,
    [
      typeScriptCompiler,
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--target',
      'ES2022',
      '--module',
      'NodeNext',
      '--moduleResolution',
      'NodeNext',
      'consumer.mts',
      'consumer.cts',
    ],
    { cwd: consumerDirectory, stdio: 'inherit' }
  );
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `import * as sdk from "@mitralab.io/platform-sdk"; const keys = Object.keys(sdk).sort(); if (JSON.stringify(keys) !== ${JSON.stringify(expectedExports)}) process.exit(1)
globalThis.fetch = () => { throw new Error("Unexpected request") }
const client = sdk.createClient({ appId: "app", apiUrl: "https://api.example.com" })
if (typeof client.aiProviders?.get !== "function") throw new Error("aiProviders.get is missing from the installed package")
${refusedUploadCheck}
`,
    ],
    { cwd: consumerDirectory, stdio: 'inherit' }
  );
  execFileSync(
    process.execPath,
    [
      '--eval',
      `const sdk = require("@mitralab.io/platform-sdk"); const keys = Object.keys(sdk).sort(); if (JSON.stringify(keys) !== ${JSON.stringify(expectedExports)}) process.exit(1)
globalThis.fetch = () => { throw new Error("Unexpected request") }
const client = sdk.createClient({ appId: "app", apiUrl: "https://api.example.com" })
if (typeof client.aiProviders?.get !== "function") throw new Error("aiProviders.get is missing from the installed package")
${refusedUploadCheck}
`,
    ],
    { cwd: consumerDirectory, stdio: 'inherit' }
  );
} finally {
  rmSync(consumerDirectory, { recursive: true, force: true });
}
