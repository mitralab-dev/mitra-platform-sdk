# Changelog

All notable changes to this project are documented in this file.

## 1.10.1

With `@mitralab.io/sdk-core@0.3.17` (#236).

- The session's `send` and `sendAndWait` take `sealed?: boolean`, the sealed turn: the box runs
  that turn as text from outside the chat, with only the Mitra MCP (no writes, network or web
  search), and the next turn without it is normal again. It goes only to a box that announces
  sealed turns; otherwise, and without the box channel, the message is refused with
  `AgentTaskTurnError` and `code: "SEALED_TURN_UNSUPPORTED"`. `agentTasks.sendInput`, which goes to
  the Copilot, refuses a message with `sealed`. Nothing changes for an app that does not pass it.
  Details in the sdk-core CHANGELOG, section 0.3.17.

## 1.10.0

Stable release of the 1.10.0-beta line, with `@mitralab.io/sdk-core@0.3.16`. An app on 1.9.2 gets
everything in the two beta sections below. Both additions are optional: an app that does not use
them signs in and chats as before.

- Includes the sign-in by redirect through a customer SAML identity connection (1.10.0-beta.0,
  #201/#199). It only runs when the connection's `protocol` is `"SAML"`.
- Includes `workspaceId` in `agentTasks`, the workspace whose included AI pays for the chat
  (1.10.0-beta.1, #232/#233).

## 1.10.0-beta.1

With `@mitralab.io/sdk-core@0.3.16`.

- `agentTasks.create`, `agentTasks.session` and the session's `send` and `sendAndWait` take
  `workspaceId?: string | number`, the workspace whose included AI pays for the chat: a UUID for a
  workspace of the new Mitra, a positive integer for one of the old Mitra. The Copilot binds the
  chat to it and refuses a person who is not a developer of that workspace. A T3 chat names its
  workspace at creation. Without it, the person's own rule applies, as before. Details in the
  sdk-core CHANGELOG, section 0.3.16.

## 1.10.0-beta.0

Sign-in by redirect through a customer SAML identity connection, where IAM, not the browser,
talks to the customer's identity provider.

- `auth.signInWithIdentityConnection(slug, { mode: 'redirect' })` reads `protocol` from the
  connection. `"SAML"` sends the page to IAM's
  `/api/v1/auth/identity-connections/{slug}/saml/login` with `appId`, `returnTo` (the same redirect
  URI as the OIDC flow, with the same checks), `state`, `codeChallenge` (S256) and `language`; the
  pending request in `sessionStorage` carries `protocol: 'SAML'` and no token endpoint or client
  id. `"OIDC_ASSERTION"`, or no `protocol` at all, keeps the existing flow; any other value is
  refused before anything is stored.
- On the way back, a SAML request skips the provider token endpoint and `/login`, and redeems the
  IAM code at `/exchange` with `{ appId, code, codeVerifier }` in a single request. The checks
  before it (pending request, matching `state`, `error`, `code`) and the tab-scoped session are the
  same as the OIDC flow.
- The OIDC flow sends the same requests and bodies as before, and a pending request stored without
  `protocol` is still completed as OIDC.

## 1.9.2

With `@mitralab.io/sdk-core@0.3.15`.

- Fixed: a chat never sent a message while `navigator.onLine` stayed `false` with the network up
  (Chrome on Mac after a VPN toggle): the SDK held every message until an `online` event that
  never came, and a reload did not help. The browser's offline flag no longer stops a send: the
  message always goes out at once and, only when the network does not answer, waits and tries
  again.

### Behavior changes

- `send` returns the message id also while the browser says it is offline, instead of
  `undefined`.
- A step before the message leaves (channel, history read) whose request got no response
  tries again after 2, 5, 10, 20 and 40 s, and at once on the `online` event; before, those steps
  failed the message at once. With the browser saying online it gives up after those five waits;
  with it saying offline it keeps trying every 40 s while its session is open, instead of waiting
  only for the `online` event.
- The message's `POST /inputs` is no longer retried. Before, one that got no response tried again
  up to 5 times, or, with the browser saying offline, waited for the `online` event. A try that
  reached the server and lost its response would write the message twice, since the Copilot does
  not dedupe by `clientMessageId`: the failed message is reported (`error`, and `sendAndWait`
  rejects) and must be sent again. The `inputSent` frame on `raw` is gone, since
  nothing is retried for it to report. Task creation is not retried either.
- `inputUnsent` always carries `retryInMs`, and `attempt` starts at 1: the `attempt: 0` frame with
  `The browser is offline.` is gone. `waitingForOnline` now only says the browser says offline.
- The Copilot stream opens with the token in hand when its refresh fails but keeps the session
  (network, IAM down), as REST requests do, instead of failing with `A fresh authenticated app
  session is required`: offline past the token's lifetime the message kept failing there. With
  no session it still fails that way.

## 1.9.1

With `@mitralab.io/sdk-core@0.3.14` (#228).

- A subagent still running whose spawn row is older than the page a reopen loads (F5 in a long
  turn) shows its card again in `history`, with the box's state, ahead of the oldest row, when the
  box sends `opening` (mitralab-dev/mitra-sandbox#906); the row `loadOlder` brings takes its place,
  with no second card.
- The turn hook event that the server delivers to the app's Server Function (`AgentTurnEvent`
  from `@mitralab.io/sdk-core`, not re-exported here) gains the optional `wakeId`, and its ended
  event the optional `backgroundAfter`. The session's `turnEnd` is unchanged.

### Behavior changes

- `steerQueueItem`, `removeQueueItem`, `editQueueItem` and `resumeQueue` called while a turn runs
  and its channel reconnects wait for the channel and go out on it, in the order they were called,
  and only in that same turn, instead of failing at once with "the box channel is not connected
  right now". A reconnect that gives up or a turn that ends during the wait leaves that error.
- The direct channel's redial emits `channelConnected` only once the new wire takes input.
- A tool call heard live whose row a later `loadOlder` brings keeps the subagent state the session
  heard when the Copilot had not recorded it yet, instead of the row's older one.

## 1.9.0

Stable release of the 1.9.0-beta line, with `@mitralab.io/sdk-core@0.3.13`. An app on 1.8.7 gets
everything below and in the beta sections.

- `signOut()` also removes the refresh token that the deprecated `mitra-interactions-sdk` keeps in
  `localStorage` (`mitra-session`), which stayed there after the sign-out. The sign-out of a tab
  session leaves it, as it does the shared session.
- Includes the sign-in through an identity connection, inside the host system's iframe
  (1.9.0-beta.0, #189/#190) and by redirect with PKCE (1.9.0-beta.1, #197/#198), and the single
  sign-in screen `signInWithAuthPage()` (1.9.0-beta.2, #203/#204). All of them are optional: an app
  that does not call them signs in as before.
- Includes `client.files` (1.9.0-beta.2, #200/#205) and, from sdk-core 0.3.11 to 0.3.13, the turn
  state, the chat's own instructions and the `GOOGLE` provider (1.9.0-beta.3 and 1.9.0-beta.4).
- Behavior changes for an app that uses `agentTasks` sessions, from 1.9.0-beta.4 and
  1.9.0-beta.5: a running turn's live channel reconnects on every drop; a session opened by
  `taskId` goes `idle` only after the box's `stateSent`; `history` keeps the subagent's rows and
  the page counts only the chat's own rows (`count=root`).

## 1.9.0-beta.5

The queue with the session's open, the live channel that reconnects on every drop and the
subagent's rows back in `history`, from `@mitralab.io/sdk-core@0.3.13` (mitra-core-sdk#164 and
#158).

- Depend on `@mitralab.io/sdk-core@0.3.13`. `session({ taskId })` on the box channel goes `idle`
  only after the box's `stateSent`, with `queue` and `subagents` filled; until then the session
  holds its events and lets them out in order, and a box that never sends it is waited for 2 s.
  On a reopen, `queue` is set from `stateSent`.
- Behavior change: a running turn's live channel reconnects on every drop, with the box's replay,
  instead of once per turn. The error "Agent live channel disconnected after one recovery." is gone.
- Behavior change: `history` keeps the subagent's rows again, as before 1.9.0-beta.4; the page
  counts only the chat's own rows (`count=root`); a Copilot without `count` still counts every row. `loadSubagent` and the `thread` and
  `parentToolId` options of `listMessages` stay.
- `agentTasks.listMessages` takes `count: "root"`.
- The offline hold of this SDK is unchanged: its `inputUnsent` and `inputSent` frames are not held
  by the session's open. The details are in the Core changelog for 0.3.13.

## 1.9.0-beta.4

The `GOOGLE` provider and the chat resilience for the Crew, from `@mitralab.io/sdk-core@0.3.12`
(mitra-core-sdk#161 and #158).

- `client.agentCredentials` accepts `GOOGLE` for `saveApiKey`, `remove` and `usage` (a Gemini API
  key) and for `startOAuth` and `exchangeOAuth` (a Google account), where the Copilot has them on.
  `exchangeOAuth` may answer `connected: false` while the code is verified: the same call again
  only asks. Device authorization stays `OPENAI` only.
- Depend on `@mitralab.io/sdk-core@0.3.12`. Behavior change: the session's `history` holds only
  the chat's own thread. A subagent's rows no longer enter it and a card reads them with the new
  `session.loadSubagent(toolId, { limit?, before? })`; the tool call that spawned the subagent
  stays in `history`. `agentTasks.listMessages` takes `thread: "root"` and `parentToolId`; `send`
  and `sendAndWait` take `clientMessageId`; `session({ taskId, reopen: true })` replaces a session
  in `error`; the session emits `delivery` for a message that has not reached the server in 20 s.
  `delivery` counts only a message that reached the Core: while the browser is offline this SDK
  holds the message before it and reports it with `inputUnsent` on `raw` instead.
- A message held offline for a session that `reopen` closes is dropped and its `sendAndWait`
  rejects, as when the app closes the session, instead of going later to the closed session.
  The details are in the Core changelog for 0.3.12.
- New exported type: `AgentSubagentHistory`.

## 1.9.0-beta.3

The turn state and the chat's own instructions, from `@mitralab.io/sdk-core@0.3.11`
(mitra-copilot#585 and #589).

- Depend on `@mitralab.io/sdk-core@0.3.11`. `client.agentTasks` now has `turnStates(ids)`, which
  reads where the turn of several chats stands in one call (an id that is not a UUID is left out
  before the request), and `setInstructions(id, instructions | null)`. `get` answers `turn` for a
  chat on an agent box; `create` takes `instructions` and `folderKey`, and the task carries them
  back. The session emits `contextCompacted`, and `turnEnd` and `sendAndWait` carry
  `compactions`, always set and empty when the box sent none. The details are in the Core
  changelog for 0.3.11.
- New exported types: `AgentTaskTurn`, `AgentTaskLastTurn`, `AgentTaskTurnStateEntry` and
  `AgentTurnCompaction`.

## 1.9.0-beta.2

App files through `client.files`, and a single sign-in screen with every method the app has.

- Depend on `@mitralab.io/sdk-core@0.3.10` for its `files` module, exposed as `client.files`: app
  files kept by the Data Manager under `/data-manager/api/v1/files`. `upload(fileOrBlob, options)`
  requests the upload, sends the bytes to the signed link and confirms, resolving only with the
  `READY` file; `requestUpload` and `confirmUpload` are the steps on their own. `get`, `getUrl`,
  `getUrls` (1 to 100 ids), `download` and `delete` complete the module.
- The API calls go through the Data Manager client of this SDK, with the session token,
  `X-App-Id`, the renewal before the request and the global `onError`. The bytes go to the signed
  link through the global `fetch`, without `Authorization`, `X-App-Id` or any other header this SDK
  adds: the link is the credential, and storage gets only the headers the API signed it with.
- An API refusal rejects with `MitraApiError`. A failure after the upload request rejects with the
  Core `FileTransferError` (`step` `send`, `confirm` or `download`), now exported by this package,
  and never carries the link; a failed send deletes the pending file first. A `signal` stops the
  transfer with storage and the call rejects with `signal.reason` (`AbortError`, or `TimeoutError`
  from `AbortSignal.timeout`). The transfer with storage does not reach `onError`.
- New exported types: `FilesModule`, `FileUploadOptions`, `FileDownloadOptions`, `FileMetadata`,
  `FileKind`, `FileVisibility`, `FileStatus`, `FileCreator`, `FileUpload`, `FileUploadInput`,
  `FileReadUrl`, `FileReadUrlItem`, `FileReadUrlOptions`, `FileReadUrls` and `FileTransferStep`.
- `auth.signInWithAuthPage({ mode? })` opens the Mitra sign-in page, in a popup or by redirect, on
  a choice screen with the methods the app has: Google and Microsoft always, password and e-mail
  code when the app has them on. The person chooses there, and the SDK exchanges the code through
  the route of the chosen method. It is optional: an app that does not call it stays the same. In
  `redirect` mode, and for the tab opened by the e-mail link, call
  `auth.completeAuthPageSignInRedirect()` at startup; it returns `null` when the URL is not its
  own. The pending request stays in `localStorage` for 10 minutes under
  `mitra_all_redirect_{appId}`: the single-use state and the page address, never a token. An answer
  from the page without the chosen method is refused, and the code is not exchanged.

## 1.9.0-beta.1

Sign-in through an identity connection by redirect, for an app opened directly in the browser,
outside a host system iframe (a "Sign in with Sankhya Pass" button).

- `auth.signInWithIdentityConnection(slug, { mode: 'redirect', redirectUri?, language? })` reads
  the connection (`GET /api/v1/auth/identity-connections/{slug}`), which now carries
  `authorizationEndpoint`, `tokenEndpoint` and `clientId`, and sends the page to the provider with
  Authorization Code and PKCE (S256). A connection without those fields is refused before anything
  is stored. The pending request (`state` prefixed `connection.{slug}.`, `code_verifier`, redirect
  URI, token endpoint) is kept in `sessionStorage` under `mitra_identity_connection_redirect_{appId}`.
  The redirect URI defaults to the current origin and path, without query or fragment; a
  `redirectUri` outside the app origin, not http(s), or with a query or a fragment is refused
  before any request (RFC 6749 3.1.2).
- `auth.completeIdentityConnectionRedirect()` reads `code` and `state` from the query, not the
  fragment, so it never collides with the bridge completion. It returns `null`, without a request
  and without touching the URL, when `state` does not start with `connection.`. From there on the
  pending request is spent, the callback parameters leave the URL before anything can fail, and a
  state that matches no pending request in the tab is refused without a request. The code is
  redeemed at the provider's token endpoint saved at start, the provider's access token is sent to
  `POST /api/v1/auth/identity-connections/{slug}/login` and the returned exchange code is redeemed
  at `/exchange`, as the bridge flow does. The token endpoint call gives up after 15 seconds, and
  its error message masks the code and the verifier. The provider's id token and refresh token are never kept.
  The session is tab-scoped, like the bridge one, and a failure with a sign-in pending in the tab
  drops the in-memory session while keeping it stored; a callback with nothing pending, such as a
  forged link, is refused and leaves the session alone.
- `init()` calls it in a browser right after the bridge completion; a failure rejects `init()`.
- New exported type: `IdentityConnectionSignInOptions`.

## 1.9.0-beta.0

Sign-in through an identity connection, starting with Sankhya Pass, for an app opened inside the
host system's iframe.

- `auth.completeIdentityConnectionSignInRedirect()` reads `codeMitra`, `stateMitra` and
  `connectionMitra` from the fragment the platform bridge page (`sankhya-auth.html`) leaves on the
  app's origin, and redeems the single-use code at
  `POST /api/v1/auth/identity-connections/{slug}/exchange` with `{ appId, code }`. The response is
  read like every other exchange, `allTokens` included. Tokens never travel in the URL or by
  `postMessage`.
- It returns `null`, without a request and without touching the URL, when the fragment has no
  `connectionMitra` or its `stateMitra` does not start with `connection.`, so the other completions
  still read their own fragment. From there on the fragment belongs to this flow and is removed
  before anything can fail. It rejects in a top-level tab (the bridge only runs in an iframe), for
  a connection slug outside `[a-z0-9-]{1,64}`, for an `errorMitra` (with a fixed message that names
  the error only when it matches `[a-z_]{1,64}`, since any embedding page can write it), for a
  missing code and when IAM refuses the code (`401 INVALID_EXCHANGE_CODE`). It also reads the
  connection (`GET /api/v1/auth/identity-connections/{slug}`) and rejects, without redeeming the
  code, unless every page in the chain embedding the app (`location.ancestorOrigins`) is one of its
  `allowedOrigins`; a page of someone else could otherwise embed the app, directly or around an
  allowed host, with a code of another account and sign the visitor in as it. A browser that does
  not expose `ancestorOrigins` is refused the same way: the requirement is the API, which Chromium
  and WebKit expose and Firefox exposes from version 148.
- `init()` calls it in a browser after reading the app info, so an app that already calls
  `await mitra.init()` opens signed in with no change. A refused code rejects `init()`; the
  fragment is already gone, so a reload does not repeat the failure. Without the fragment `init()`
  makes no extra request. A call to `init()` while another one runs now waits for it instead of
  reading the app info a second time, so a double boot (React `StrictMode`) redeems the code once.
- A session from an identity connection is kept in `sessionStorage` under `mitra_auth_{appId}`
  instead of `localStorage`, and lives only as long as its tab: two accounts of the host system
  (two Sankhya demo bases) open in one browser no longer hand each other's session to the next
  reload. On startup the tab's session wins over the shared one, which is left in place for the
  other tabs of the app; a broken tab session is dropped alone and the shared one is restored.
  `signOut()` in that tab ends only the tab session. Another sign-in or `setSession()` in the same
  tab goes back to `localStorage` and removes the tab copy; after `setToken()` the session always
  goes to `localStorage`, and the tab copy is removed even with `setToken(token, false)`. The
  refresh token of the tab session is dropped by `setToken()` as well, so it never reaches the
  shared storage or the legacy SDK with the hand-set token. A renewal keeps the session where it
  is.
- When the identity connection sign-in fails, the session the client restored at startup is
  dropped from memory and stays stored where it was (`localStorage`, or `sessionStorage` for a tab
  session), so the iframe does not stay signed in as someone else after a refused Sankhya Pass
  login. `init()` still rejects. An exchange that returns a token of another app leaves the shared
  session stored as well.
- The deprecated `mitra-interactions-sdk` exports get only the access token of a tab session.
  Its refresh token is not handed over, because the legacy SDK writes every refresh token it
  receives to `localStorage` (`mitra-session`), where it would outlive the tab. So in a tab session
  the legacy exports do not renew on their own, and this SDK renews only before one of its own
  requests, in `ensureFreshSession()` or in `refreshSession()`, with no timer. An app that uses
  only the legacy exports gets `401` once the access token expires, unless it makes a call through
  this SDK or calls `refreshSession()`; the renewed token then reaches the legacy SDK at once.

## 1.8.7

- Depend on `@mitralab.io/sdk-core@0.3.9`: a history reread while a turn runs no longer drops the
  older pages already read nor brings a live piece back to an older version, and a send the server
  refuses with its own sentence emits `error` with that sentence alone on both paths
  (mitra-core-sdk#145). Calling `loadHistory` again now merges into `history` when the new page
  reaches it, instead of resetting it.
- Pin `@mitralab.io/sdk-core` to `0.3.8` for typed `aiProviders.get()` and its public response types.
  The Core release removes administrative app email methods and app login fields from its own
  contracts. Platform does not expose those administrative contracts; its browser authentication,
  `emailLoginEnabled` and `passwordLoginEnabled` keep their existing Platform contracts.

## 1.8.6

- Depend on `@mitralab.io/sdk-core@0.3.7`: the turn's step list from T3 (Claude tasks and todos,
  Codex plan) arrives live as the `plan` event and stays in `history` as a `plan` item, in the
  same position after a reload. Older copilots and boxes without the list keep working, the item
  just does not show.
  The new `plan` item has `steps` and no `text`: code that switches over every item kind, or
  assumes every item has `text`, needs a `plan` branch.

## 1.8.5

- Depend on `@mitralab.io/sdk-core@0.3.6`: a session that loads the history while a turn runs, with
  a page that starts after that turn's question, no longer shows the question again at the end of
  `history`, nor twice after `loadOlder`.

## 1.8.4

- Depend on `@mitralab.io/sdk-core@0.3.5`: a second tab that sends a message to the queue of a chat
  whose turn runs now sees that turn end, and the `sendAndWait` of the queued message resolves only
  with its own turn; `FunctionVersion.code` accepts `null` when the Functions API redacts source.

## 1.8.3

- Depend on `@mitralab.io/sdk-core@0.3.4`: the `notification` history item carries `source`,
  `outcome`, `summary` and `detail` on top, as the live `notification` event does, with `payload`
  kept; and a redial the box opens with its state no longer leaves the session `streaming` with no
  `delta` and no `turnEnd`.

## 1.8.2

- Depend on `@mitralab.io/sdk-core@0.3.3`: background work that ended reaches the agent session as
  a `notification` event and a `notification` history item (`AgentTimelineItem` gains that member,
  with `payload` and no `text`), tool events and items carry the tool's `title`, and the README
  says a `send` without `mode` goes into the running turn.
- `NativeAgentTimelineItem` gains `kind: "notification"`, whose `payload` replaces `text`: code that
  handles the known kinds and reads `item.text` in a catch-all branch has to handle it (TypeScript
  says where). A patch release, as the 0.3.x core is: the runtime changes nothing for an app that
  does not receive the item, and the item only comes once the box and the Copilot that send it are
  live, after this release (mitra-core-sdk 0.3.3 CHANGELOG).

## 1.8.1

- Depend on `@mitralab.io/sdk-core@0.3.2`: a message still pending when the agent session closes
  is handed to the Copilot by REST with its `mode` instead of being dropped, and `sendAndWait`
  rejects instead of hanging; `providerUsage` readings carry `provider` when the box sends it.

## 1.8.0

Stable release of the 1.8.0-beta line, with `@mitralab.io/sdk-core@0.3.1`.

- Includes the password sign-in of 1.8.0-beta.0 (#171/#172) and 1.8.0-beta.1 (#173/#174), both
  detailed below: `signInWithPassword()`, `signUpWithPassword()`, `changePassword()` and
  `requestPasswordReset()` on the Mitra auth page, `signOut()` ending an exclusive app session on
  the server, `mitra.passwordLoginEnabled`, and the app's own form with
  `signInWithPasswordForm()`, `startPasswordSignUp()`, `completePasswordSignUp()`,
  `changePasswordForm()`, `readPasswordResetToken()` and `confirmPasswordReset()`.
- Depend on `@mitralab.io/sdk-core@0.3.1`. Both additions need the Copilot with
  mitra-copilot#549.
- `agentCredentials.providers(agentId?, options?)`: the providers the next turn can run on, in one
  call to the Copilot's `GET /api/v1/models/providers`, each with `provider`, `providerName`,
  `models` and `usage` (null on an API key, a custom provider, before a turn reported a window and
  when the Copilot could not read it). Export `AgentReadyProvider`.
- `agentTasks.session(...).loadOlder()` reads the page before the oldest row `history` holds and
  puts it before `history`; `hasOlder` says whether the last page read had more. Both come from the
  core session, which the offline gate passes through.

## 1.8.0-beta.1

Password login from the app's own form, for apps whose owner turns that mode on (the Mitra auth
page stays the default and the recommended one).

- `auth.signInWithPasswordForm({ email, password })` posts to `/auth/password/login` with
  `appId` and `origin: location.origin`, redeems the exchange code at `/auth/magic-link/exchange`
  and stores the session like the popup does. No popup is opened.
- `auth.startPasswordSignUp({ email, language })` asks for the code at `/auth/password/signup` and
  returns `{ receipt, resendAfterSeconds }`; `auth.completePasswordSignUp({ receipt, code, password })`
  verifies it at `/auth/password/signup/verify` and signs the person in.
- `auth.changePasswordForm({ currentPassword, newPassword })` sends `PUT /auth/password` with the
  access token of this session (`currentPassword` may be left out only for an account without a
  password). The request goes on a client that does not refresh and retry on `401`, so a wrong
  current password is tried once. IAM ends every session of the account, so the SDK signs in again
  with the address of this session and the new password. When that sign-in fails, the call rejects
  with `PASSWORD_CHANGED_SIGN_IN_AGAIN` and the local session is cleared, unless another session
  replaced it meanwhile.
- `auth.readPasswordResetToken()` returns the `resetToken` of the reset link that lands on
  `/reset-password` and removes the fragment from the URL; `auth.confirmPasswordReset({ token,
  newPassword })` posts it to `/auth/password/reset/confirm`.
- A `403 PASSWORD_FORM_NOT_ENABLED` from IAM in `signInWithPasswordForm()`,
  `completePasswordSignUp()`, `changePasswordForm()` or `confirmPasswordReset()` keeps its status
  and code and gets a message saying to turn on the "form in the app itself" mode in the app or to
  use the Mitra auth page methods. `startPasswordSignUp()` carries no password and IAM takes it in
  either mode.
- Nothing changes in the existing methods: `signInWithPassword()`, `signUpWithPassword()`,
  `changePassword()`, `requestPasswordReset()`, the email code, SSO, `signOut()` and the HTTP
  client send the same requests and fail with the same messages. Only the JSDoc of
  `requestPasswordReset()` changes: where its link opens now depends on the app's mode.
- The JSDoc of each form method opens with the warning that the password goes through the app's
  code, and the README documents both modes. The JSDoc of the deprecated `signIn` and `signUp` also
  points to the form methods; their error stays the same.
- Export `PasswordChange`, `PasswordResetConfirmation`, `PasswordSignUpCompletion`,
  `PasswordSignUpRequest` and `PasswordSignUpRequestResult`.

## 1.8.0-beta.0

Sign-in by email and password for apps whose accounts are their own (exclusive login mode).

- `auth.signInWithPassword()`, `auth.signUpWithPassword()` and `auth.changePassword()` open the
  Mitra auth page (`sdk-auth.html`) in a popup with `provider=password` and `view=login`, `signup`
  or `change`. The password is typed only there and never passes through the app's code. The page
  hands back the same single-use exchange code as the email sign-in, redeemed at
  `/auth/magic-link/exchange`. Popup only: there is no redirect mode for these methods.
- `changePassword()` needs a session. The page asks for it with a `mitra-auth-session-request`
  message, and the SDK answers `mitra-auth-session` with the access token through `postMessage`
  to the auth page origin, never in the URL. IAM ends every session of the account when the
  password changes, so the page signs in again and the new session replaces the current one. When
  the change goes through but that sign-in fails, the call rejects with
  `PASSWORD_CHANGED_SIGN_IN_AGAIN` and the local session is cleared.
- `auth.requestPasswordReset(email, { language })` asks IAM to email a reset link and returns
  `{ resendAfterSeconds }`, neutral about whether the address has an account. The link opens the
  Mitra auth page, where the new password is typed, so there is no `confirmPasswordReset`. Asking
  too often answers `RATE_LIMITED` (per address) or `RATE_LIMIT_EXCEEDED` (per network).
- `auth.signOut()` also ends the session on the server when it belongs to an exclusive app
  account: it sends the refresh token to `POST /auth/logout` with `keepalive`, ignores the answer,
  and clears the local state right away, as before. A shared app session, or one without a
  refresh token, is only cleared locally.
- `mitra.passwordLoginEnabled`, read from the app info by `init()`, `false` when the server omits it.
- `signIn` and `signUp` with a password stay deprecated and now point to the new methods.
- Export `PasswordResetOptions` and `PasswordResetRequestResult`.

## 1.7.0

Stable release of the 1.7.0-beta line, with `@mitralab.io/sdk-core@0.3.0`.

- Depend on `@mitralab.io/sdk-core@0.3.0`, the agent session that follows T3. A message sent while
  a reply runs no longer waits in a local queue of the SDK: it goes to the box at once, with no mode
  by default, and T3 decides, steering it into the running turn or queueing it.
  `send(prompt, { mode: "queue" | "steer" })` asks on purpose. `session.history` is the live
  conversation in the box's order (asked with `kinds=all`), with a tool's call and result as two
  items, as in 0.2.13, the question as the person wrote it, and T3's approvals and mid-turn
  questions where they came. `queue` mirrors T3's queue, with `steerQueueItem`, `resumeQueue` and
  `backgroundTasks`. The history keeps the 0.2.13 format; against an old box the new functions show
  nothing.
- `agentTasks.session(...).send` returns the id of the message the core sends (its
  `clientMessageId`); a prompt held while the browser is offline returns `undefined`.
- Includes `auth.allTokens.backoffice` and `auth.ensureFreshBackofficeToken()` from 1.7.0-beta.0.

## 1.7.0-beta.0

- `auth.allTokens` gains a fourth family, `backoffice`: the access token of the person's own
  backoffice grant (`accessToken`, `tokenType`, `expiresIn`), for an app that reaches the backoffice
  of the Mitra brand with the access they already have there. It is `null` unless IAM enabled the
  app for this token and the person is staff with a backoffice grant, and a malformed part reads as
  `null` without failing the login, as the other families already do.
- It is the only family without a `refreshToken`: the backoffice refresh is accepted only on an
  internal IAM route. IAM mints a new one on every app refresh instead, so on a refresh the field
  follows the `platform` rule and is replaced by what IAM sent, `null` included. A `null` there is
  how a grant the person lost, or an app taken out of the flag, arrives.
- `auth.ensureFreshBackofficeToken()` answers that token, refreshing the app session first when it
  is within 60 seconds of expiring, and `null` when this session has none. The backoffice access
  lives one hour while the app session lives far longer, so reading the field directly would hand
  out a dead token from the second hour on. The refresh is shared with every other caller, and a
  transient failure answers the token in hand instead of dropping it. A login by another person
  landing during the refresh answers `null`, never their token.
- An `allTokens` carrying only `backoffice` is no longer read as empty.
- A session stored by 1.6.0 or earlier carries no `backoffice` key, so it reads as `null` until the
  next app refresh. An app that needs the token right after the upgrade can call
  `auth.refreshSession()` once.
- Export `BackofficeToken`.

## 1.6.0

- Depend on `@mitralab.io/sdk-core@0.2.13`: `AgentTurnUsage` gains `contextTokens`, the tokens
  occupying the chat's context window at the end of the turn (subagents excluded), and
  `contextWindow`, the model's window size. Both show live in `turnEnd` and `sendAndWait` and in
  the `agent` item of the history, and are absent when the box does not report them.

## 1.5.0

Stable release of the 1.5.0-beta line, already on the `beta` tag.

- `auth.allTokens` for apps enabled server-side, as in 1.5.0-beta.0.
- Depend on `@mitralab.io/sdk-core@0.2.12`, the stable release of the 0.2.12-beta.1 surface: a
  `cancel()` pressed before the agent turn starts waits for the box to admit the prompt and goes out
  right after it.

## 1.5.0-beta.1

- Depend on `@mitralab.io/sdk-core@0.2.12-beta.1`: a `cancel()` pressed before the agent turn starts
  waits for the box to admit the prompt and goes out right after it, instead of being dropped while
  the answer kept coming. `cancelled` is only emitted once the stop was delivered, and a stop pressed
  for a prompt the box refuses never goes out, so it cannot stop a later turn.

## 1.5.0-beta.0

- Expose `auth.allTokens` for apps enabled server-side, with the three families IAM returns at
  login: `platform` and `b2bToken` session pairs and the `mitraSpace` token. It is `null` for every
  other app, and a malformed part reads as `null` without failing the login.
- Persist the field with the session. An app refresh replaces `platform` and keeps `mitraSpace` and
  `b2bToken` from login, and a refresh without the field clears it; a new login, `setSession`,
  `setToken` or a legacy login resets it, the legacy SDK's silent refresh keeps it, and `signOut()`
  clears it.
- Export `AllTokens`, `PlatformSessionTokens` and `MitraSpaceToken`, with `readonly` fields; the
  instances the SDK returns are frozen.
- Keep the field on the legacy SDK's silent refresh only when the renewed token has the same `sub`
  as the current one; a late refresh for another person, or a token without a readable `sub`,
  resets it.

## 1.4.1

Stable release of the 1.4.1-beta.0 line, already on the `beta` tag. It pins
`@mitralab.io/sdk-core` to `0.2.11`, the stable release of the `0.2.11-beta.0` surface this line
already followed. No code change since 1.4.1-beta.0; the entry below describes what moves from
1.4.0.

## 1.4.1-beta.0

- Depend on `@mitralab.io/sdk-core@0.2.11-beta.0`: the Agent message that closed a turn carries
  `usage` (`AgentTurnUsage`) from the Copilot history, `loadHistory` keeps it on that `agent` item,
  and `turnEnd` and `sendAndWait` carry the turn's `usage` from `stepFinish`.
- Export `AgentTurnUsage` and `AgentTurnUsageRequest`.

## 1.4.0

Stable release of the 1.4.0-beta.0 line, already on the `beta` tag. It pins
`@mitralab.io/sdk-core` to `0.2.10`, the stable release of the `0.2.10-beta.0` surface this line
already followed. No code change since 1.4.0-beta.0; the entry below describes what moves from
1.3.0.

## 1.4.0-beta.0

- `agentCredentials.usage("ANTHROPIC" | "OPENAI", { scope })` reads the last subscription reading
  a chat on that credential reported, with no chat open: `{ harness, observedAt, status, windows:
  [{ kind, usedPercent, resetsAt, windowSeconds }] }`, or `null` while none has. The session emits
  the same reading as `providerUsage` during a turn on the box.
- Depend on `@mitralab.io/sdk-core@0.2.10-beta.0` and export `CredentialUsage`,
  `CredentialUsageWindow` and `AgentProviderUsage`.

## 1.3.0

Stable release of the 1.3.0-beta.0 line, already on the `beta` tag. It pins
`@mitralab.io/sdk-core` to `0.2.9`, the stable release of the `0.2.9-beta.1` surface this line
already followed. No code change since 1.3.0-beta.0; the entry below describes what moves from
1.2.0.

## 1.3.0-beta.0

- The direct channel to the chat's box now comes from `@mitralab.io/sdk-core@0.2.9-beta.1`. This
  package passes it the API URL and keeps only the Copilot WebSocket and SSE streams a chat falls
  back to, and the offline outbox for what is sent over REST. The browser behavior is the same:
  same host rule, redial with replay, `channelDeclined`, `channelReconnecting` and
  `channelConnected` events, and message and interrupt on the box.
- Only a business agent's chat (one with an `agentId`) is born on the box (`runtime: "T3"`) and
  asks for the channel. Any other chat is created without `runtime` and stays on the Copilot
  stream, since the Copilot refuses T3 outside an agent chat.
- `transport: "http"` changes meaning: it now reaches the box over its HTTP routes (POST to send,
  SSE to read) instead of the Copilot SSE, which becomes its fallback, and an agent chat created
  with it is also born on the box. This is why the minor version moves.
- A message sent on the box counts as sent only when the box starts the admitted turn; the session
  emits `accepted` then. A box that confirms nothing within 35 seconds fails the send, and a box
  refusal rejects with the box's `error_code` and message.
- `channelDeclined` is emitted for every fallback, with the reasons `unavailable`, `body`, `host`,
  `websocket` and `http_unsupported`.
- The channel request is not reported to the client's global `onError`, and
  `agentTasks.channel(taskId)` is not part of the public surface: its answer carries the box grant.
- `inputUnsent`, `inputSent` and the `INPUT_UNSENT` error reach the session's `raw` and `error`
  listeners on a chat served by the box too, and a listener that throws no longer stops the outbox
  nor the session's `close()`.

## 1.2.0

Stable release of the 1.1.4-beta.0 to 1.2.0-beta.6 line. Everything below is already on the
`beta` tag; this entry consolidates it for the person moving from 1.1.3.

- On the direct channel the message and the interrupt go over the box socket, as the client
  frames the box already reads, instead of `POST /copilot/api/v1/tasks/{id}/inputs`. REST stays
  for a chat with no box socket, for a socket not open at the moment of the send, and for every
  approval answer. The channel the Copilot offers is followed when its `wss:` address is on the
  API host or on a fleet box host (`<port>-<box>.e2b.app` or
  `<port>-<box>.e2b-<fleet>.mitralab.ai`), and a refused offer emits a `raw` event of type
  `channelDeclined` before the chat follows the Copilot socket.
- The eight `agentCredentials` methods take a trailing `{ scope: "ACCOUNT" }`, and
  `session({ create: true })` and `agentTasks.create()` accept `scope: "ACCOUNT"` in the create
  body, so the credential and the chat resolve against the person's own account instead of the
  app. Without `scope` nothing changes on the wire.
- `agentCredentials` exposes the person's custom providers: `listCustomProviders(options?)`,
  `createCustomProvider(input, options?)` and `deleteCustomProvider(id, options?)`, passthroughs
  to `/api/v1/credentials/custom-providers`. `NativeAgentModel` carries `providerName`, null on
  built-in models. A custom provider is chosen by sending the `agentType` that the
  `agentCredentials.listModels()` row returns: there is no `model` field on chat creation or on
  the message send. A chat created over the `auto` or `websocket` transport keeps being born on
  the T3 box with `runtime: "T3"`, as in 1.1.3.
- Sign-in by email: `signInWithEmail()` through the platform auth page, and
  `requestEmailCode({ email, language? })` with `verifyEmailCode({ receipt, code })` for an
  application that renders its own address and code fields. Both are completed by
  `completeEmailSignInRedirect()` at startup, the link in the message lands on the application's
  own origin as `#emailToken=<token>`, and `mitra.emailLoginEnabled` says whether the app is inside
  the platform's rollout. `MitraApiError.retryAfterSeconds` reads `Retry-After` on a `429`.
- Depend on `@mitralab.io/sdk-core@0.2.8`, the stable release of the 0.2.8-beta.0 surface this
  package already followed.

## 1.2.0-beta.6

- Follow the box channel the Copilot offers when its `wss:` address is on a fleet box host
  (`<port>-<box>.e2b.app` or `<port>-<box>.e2b-<fleet>.mitralab.ai`, the allowlist the gateway
  trusts on `/__ide`), and not only when it is on the API host. The same-host rule assumed the
  proxy mode; alpha runs the sandbox in direct mode, so every chat there was silently falling back
  to the Copilot socket and none reached the T3 box.
- Say when an offer is refused: a 200 whose channel the SDK will not follow, because of its host
  or an unreadable body, emits a `raw` event of type `channelDeclined` (payload
  `reason: "host" | "body"`, `host`) before the chat follows the Copilot socket. A refusal by
  status and a request the network lost stay silent, as before.

## 1.2.0-beta.5

- Drop the `model` field 1.2.0-beta.3 accepted on `session({ create: true })`, `agentTasks.create()`
  and `session.send()` (with `sendAndWait()` and the queued sends). A chat is created and a message
  is sent with `agentType` and `reasoningEffort` only, as before 1.2.0-beta.3: nothing else is
  documented or tested in the create body, in the message frame on the box socket or in the
  `POST /inputs` body. A custom provider is chosen by sending the `agentType` that the
  `agentCredentials.listModels()` row returns. The optional `model` also leaves the option types
  this package re-exports from Core: the pin moves to `@mitralab.io/sdk-core@0.2.8-beta.0`, which
  drops it from task creation and the message send; the person's custom providers from
  1.2.0-beta.4 (`listCustomProviders`, `createCustomProvider`, `deleteCustomProvider`) are
  unchanged.

## 1.2.0-beta.4

- `agentCredentials` exposes the person's custom providers: `listCustomProviders(options?)`,
  `createCustomProvider(input, options?)` and `deleteCustomProvider(id, options?)`, plain
  passthroughs to `/api/v1/credentials/custom-providers` with the same trailing `{ scope: "ACCOUNT" }`
  the other credential calls take. The Copilot requires `scope: "ACCOUNT"` on an app token. No
  provider guard applies and the provider unions are unchanged. `AgentConnectionCustomProvider`
  and `AgentConnectionCustomProviderInput` are re-exported from the package index.
- Depend on `@mitralab.io/sdk-core@0.2.7-beta.0`, which adds the three methods to the credential
  module.

## 1.2.0-beta.3

- `session({ create: true })`, `agentTasks.create()` and `session.send()` (with `sendAndWait()`
  and the queued sends) accept `model`, the catalog model id `listModels()` returns,
  `custom/<providerId>/<model>` for a provider the person added by API. It is passed through
  unchanged: in the create body, in the message frame on the box socket and in the `POST /inputs`
  body. The Copilot requires it when `agentType` is `CUSTOM_AI`. Without `model` nothing changes
  on the wire.
- `NativeAgentModel` carries `providerName`, the name the person chose for a custom provider,
  null on built-in models, and `AgentTask` carries the `model` the chat was created with.
- Depend on `@mitralab.io/sdk-core@0.2.6-beta.0`, which carries `model` through the create
  request and the message and adds custom providers to the connection module this package does
  not expose.

## 1.2.0-beta.2

- Add `requestEmailCode({ email, language? })` and `verifyEmailCode({ receipt, code })`: sign-in by
  email with no platform screen at all. The application renders its own address and code fields,
  IAM sends a message branded as the app, and the verification returns the single-use exchange
  code the SDK redeems for the same app session SSO produces.
- Land the link that message carries on the application's own origin, as `#emailToken=<token>`,
  completed by the same `completeEmailSignInRedirect()` at startup. The link is inspected before it
  is consumed and spent only when IAM reports the origin the page is on and the one-time state of
  the request pending in this browser, so another browser, another device, or a scanner opening
  links on the way to a mailbox consumes nothing and leaves the link valid for whoever asked.
- Keep the pending headless request under the same `mitra_email_redirect_{appId}` key the auth page
  flow uses, with the same 10 minutes and the same contents: the one-time state and the app origin,
  never a token. It is written once IAM accepts the request, so a resend IAM refuses, a rate limit
  being the everyday case, leaves the message already in the mailbox completable by its link.
- Take only `emailToken` out of the URL when the link lands, leaving the rest of the fragment
  exactly as it was found, so an application that routes on it keeps its route.
- Send `brand` and `language` with the request: the brand comes from the app info `init()` reads,
  and asking before `init()` fails with `INVALID_CONFIGURATION` instead of branding a message at
  random. The language is the caller's, then the browser's, then `pt-BR`.
- Add `MitraApiError.retryAfterSeconds`, read from `Retry-After`, so a `429` says how long to wait
  instead of leaving the application to guess. It is `null` when the response carries no delay,
  including when CORS keeps the header from reaching the browser. The field is the last constructor
  parameter and optional, so existing construction is unchanged.
- Keep `signInWithEmail()`, the platform page popup and redirect, working exactly as before, along
  with the `#codeMitra` completion and the Google and Microsoft flows.

## 1.1.5-beta.0

- The eight `agentCredentials` methods take a trailing `{ scope: "ACCOUNT" }`, sent as the
  `scope=ACCOUNT` query parameter, and `session({ create: true })` and `agentTasks.create()`
  accept `scope: "ACCOUNT"` in the create body, so the credential and the chat resolve against
  the person's own account instead of the app. Without `scope` nothing changes on the wire. The
  Copilot honors `ACCOUNT` only for apps listed by flag and answers
  `ACCOUNT_CREDENTIAL_NOT_ALLOWED` otherwise.
- Depend on `@mitralab.io/sdk-core@0.2.5-beta.0`, which carries the `scope` option through the
  credential calls and into the create request and exports `AgentCredentialScope` and
  `AgentCredentialOptions`.

## 1.1.4-beta.0

- On the direct channel the message and the interrupt are written on the box socket, as the
  client frames the box already reads, instead of `POST /copilot/api/v1/tasks/{id}/inputs`. The
  box asks the Copilot for admission itself and answers on the same socket, so the Copilot's host
  socket buffer no longer bounds the message: the only limit is the box channel's own. REST stays
  for a chat with no box socket, for a socket not open at the moment of the send, a redial in
  progress included, and for every approval answer. A frame written on a socket that closes
  before the box acknowledges it is not resent over REST, since the box may have admitted the
  turn already; the redial's replay recovers it.

## 1.1.3

- A chat created through `session({ create: true })` over the `auto` or `websocket` transport is
  born on the T3 box: the create request carries `runtime: "T3"`. A chat created with
  `transport: "http"` stays on the runner, and an explicit `runtime` is forwarded as given.
- The box channel is asked for once. The Copilot now holds the channel request while the box
  boots, so the 2 s polling on a 202 answer is gone; a 202 from an older Copilot means the chat
  follows the Copilot socket.
- Depend on `@mitralab.io/sdk-core@0.2.4`, which carries the `runtime` session option into the
  create request, exports `AgentTaskRuntime`, and sends a prompt whose task already exists even
  when the session was closed inside its `taskCreated` handler.

## 1.2.0-beta.1

- Add `signInWithEmail()`: the platform auth page collects the address and the one-time code, and
  the single-use exchange code it returns is redeemed at IAM's `/auth/magic-link/exchange` for the
  same app session Google and Microsoft SSO already produce.
- Add `completeEmailSignInRedirect()`, which finishes both the mobile redirect and the tab opened
  by the link in the message.
- Keep the pending email request, the one-time state and the auth page URL and never a token, in
  `localStorage` for 10 minutes, so the tab opened by the link in the message finishes the flow
  through the same state check the redirect uses. Writing it is best effort for a popup and
  required for a redirect.
- Consume a fragment of the flow's own provider even when it cannot be completed, so a rejected or
  expired redirect is reported once instead of on every reload. A fragment of another flow stays
  untouched, and a pending request is still dropped only when it expires.
- Name the flow in the one-time state (`google.<random>`, `microsoft.<random>`, `email.<random>`),
  which the auth page echoes verbatim, so every `complete*SignInRedirect()` recognizes its own
  fragment: a fragment from another method returns `null` untouched, whatever this browser has
  pending, and an application that offers all three can call all three at startup in any order. A
  fragment that names this flow without matching its pending request is rejected as forged.
- Generalize the auth page handshake into `AuthPageFlow`, parameterized by provider, exchange
  route, and where the pending request lives, instead of a second copy for email.
- Upgrading mid-flow: a redirect started by an earlier version stored a state without the provider
  name, so the completion after the upgrade returns `null` and the person signs in again. Nothing
  is lost beyond that one attempt, and only for redirects in flight during the upgrade.
- Give each provider its own popup window name.
- Point the deprecated `signIn` and `signUp` failures at `signInWithEmail()`.
- Add `mitra.emailLoginEnabled`, read from `/info` during `init()` next to `allowSignup`, so an
  application only offers "sign in with email" when this app is inside the platform's rollout.
  A Code Studio older than the field answers without it, and any value that is not a boolean is
  read as `false`, so `init()` keeps working and an app that cannot prove it is enabled stops
  offering the option.

## 1.1.2

- Move the `@mitralab.io/sdk-core` pin from `0.2.1` to `0.2.2`: same surface, published with the
  contract corpus that consumers pin, so every SDK released that day sits on the same core.

## 1.1.1

- Depend on `@mitralab.io/sdk-core@0.2.1`, which replays `textChunk` and late deltas after an
  interrupted turn.
- Serve the Agent chat from the T3 box over the direct channel when the Copilot offers it.
- Treat a half-open Agent session channel as a disconnect instead of a live one.

## 1.1.0-beta.2

`1.1.0-beta.1` was published from `main` before this change landed, so it still depends on Core `0.2.0-beta.0`; use `1.1.0-beta.2`.

- Depend on `@mitralab.io/sdk-core@0.2.0-beta.1`, which reads back integration configs with a
  null `templateId` (configs born from an inline definition). The browser adapter still only
  lists and executes integration configs; authoring stays in the studio SDK and the MCP.

## 1.1.0-beta.0

- Complete native Function sync, async, polling, cancellation, and anonymous public execution.
- Expose browser-safe Agent Tasks, restricted Agent Credentials, and model discovery through Core 0.2 contracts.
- Compose the Core-owned Agent task session manager with Platform WebSocket and HTTP/SSE adapters.
- Add native anonymous polling for executions created by the public async Function route.
- Keep business-Agent administration out of the browser adapter according to the app-role permission matrix.
- Expose app-scoped integration config listing and execution by alias from Core 0.2.
- Document the missing producer contract for native record selection by `jdbcConnectionConfigId` instead of inventing a browser-side translation.
- Document that entity `update` already implements the producer's partial PUT semantics, so no duplicate PATCH method is needed.
- Derive Function execution, integration proxy input, and custom query result types directly from Core without narrowing nullable or producer-returned fields.
- Preserve the complete Data Manager record envelope and execute Custom Queries with only
  producer parameters, without a caller-selected Data Source or an `init()` precondition.

- Refresh app sessions proactively through IAM before authenticated native requests, with a 30-second JWT expiry heuristic and one shared refresh flight.
- Preserve sessions on transient refresh failures, clear them on definitive IAM client failures, and retain the one-time reactive `401` retry.
- Rotate both tokens without fetching the current user or notifying public auth-state listeners, while keeping the legacy bridge synchronized.
- Reject decodable access and refresh tokens whose app scope is missing or differs from the configured app while keeping opaque tokens server-authoritative.
- Fence refresh responses by session generation so late success or failure cannot undo sign-out or overwrite a newer login or bridged session.
- Bind reactive `401` handling to the token used by the rejected request so an old response cannot refresh or clear a replacement session.
- Redact values under sensitive credential field names from recursive API error details.
- Preserve the retained session when `auth.me()` reaches `401` after transient proactive and reactive refresh failures.
- Add native Google SSO through popup and redirect flows with direct IAM code exchange.
- Validate Google SSO origin, popup source, one-time state, cancellation, timeout, and token response shape.
- Require redirect errors to bind to the stored state before exposing or consuming them.
- Keep Google options limited to popup or redirect mode; account creation and locale remain producer concerns.
- Leave legacy-only `returnTo` and `title` on the deprecated aliases because the old runtime did not implement them as native Google controls.
- Preserve the email/password methods already public in Platform SDK 1.0.9 without presenting them as the new template flow.
- Route deprecated calls and legacy authentication through `${apiUrl}/legacy`.
- Apply the native auth page URL precedence to the deprecated SSO bridge.
- Propagate native sign-in, refresh, token changes, and sign-out to the legacy SDK session.
- Re-export the deprecated `mitra-interactions-sdk` surface from the package entrypoint.
- Mark every legacy type alias as deprecated in generated declarations.
- Share one session between this SDK and the legacy SDK in both directions.
- Make the SonarCloud job wait for the Quality Gate result.
- Align the public package metadata and ESM, CommonJS, and TypeScript artifacts.
- Add package shape checks and public tarball smoke coverage.
- Correct public imports and required configuration in documentation examples.
- Add the MIT license.

## 1.0.8

- Share environment-neutral API contracts through `@mitralab.io/sdk-core`.
- Preserve the Platform SDK 1.x browser authentication and entity facade.
- Validate redirects, API errors, sensitive-value redaction, and package consumers.
