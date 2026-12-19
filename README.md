# Mitra Platform SDK

[![Quality Gate Status](https://sonar.mitralab.ai/api/project_badges/measure?project=mitra-platform-sdk&metric=alert_status&token=sqb_203da0d84eec5dab002ebc06d34d6ff798847314)](https://sonar.mitralab.ai/dashboard?id=mitra-platform-sdk)
[![Coverage](https://sonar.mitralab.ai/api/project_badges/measure?project=mitra-platform-sdk&metric=coverage&token=sqb_203da0d84eec5dab002ebc06d34d6ff798847314)](https://sonar.mitralab.ai/dashboard?id=mitra-platform-sdk)

SDK JavaScript e TypeScript para apps de browser feitos na Mitra: login da pessoa, dados do app, Server Functions, queries, integrações e chats de agente. Para código que roda dentro de uma Server Function, use [`@mitralab.io/functions-sdk`](https://www.npmjs.com/package/@mitralab.io/functions-sdk).

## Instalação

```bash
npm install @mitralab.io/platform-sdk
```

Roda no browser, com as APIs dele (`fetch`, `WebSocket`, `localStorage`). Para desenvolver, Node 18 ou mais novo. Publicado em ESM e CommonJS, com tipos.

## Início rápido

```typescript
import { createClient } from "@mitralab.io/platform-sdk"

export const mitra = createClient({
  appId: import.meta.env.VITE_MITRA_APP_ID,
  apiUrl: import.meta.env.VITE_MITRA_API_URL,
})

await mitra.init()

if (!mitra.auth.isAuthenticated) {
  await mitra.auth.signInWithGoogle({ mode: "popup" })
}

const { data: tasks } = await mitra.entities.Task.list({ sort: "-created_at", limit: 10 })
```

No app gerado pelo Code Studio, `VITE_MITRA_APP_ID` e `VITE_MITRA_API_URL` já vêm preenchidos no build.

## O que dá para fazer

- `auth`: login com Google (`signInWithGoogle`), Microsoft (`signInWithMicrosoft`), código por e-mail ou e-mail e senha (`signInWithPassword` no popup da Mitra, ou `signInWithPasswordForm` no formulário do próprio app), ou todos numa tela só (`signInWithAuthPage`), mais `currentUser`, `onAuthStateChange` e `signOut`.
- `entities.<Tabela>`: `list`, `filter`, `get`, `create`, `bulkCreate`, `update`, `delete` e `deleteMany` nas tabelas do app.
- `queries.execute(id, params)`: roda uma query salva no app.
- `functions`: `execute` espera o resultado da Server Function; `executeAsync` devolve a execução para acompanhar com `getExecution` ou parar com `cancelExecution`. `publicFunctions` chama as Functions publicadas como públicas, sem login.
- `integration.executeByAlias(alias, request)`: chama uma API externa configurada no app. A credencial do provedor fica na Mitra e não passa pelo browser.
- `agentTasks.session(...)`: chat com agente, com `send`, `sendAndWait`, `cancel` e eventos como `delta`, `turnEnd` e `error`.
  `send` devolve o id da mensagem, também com o browser dizendo offline: a mensagem sempre tenta sair. Sem resposta da rede nos passos antes da mensagem sair (canal, histórico), ela espera e tenta de novo depois de 2, 5, 10, 20 e 40 s, e na hora quando o browser dispara o evento `online`; com o browser dizendo online ela desiste depois dessas cinco esperas, e com ele dizendo offline esses passos seguem tentando a cada 40 s enquanto a sessão está aberta. O `POST /inputs` da mensagem não é repetido, porque uma tentativa que chegou ao servidor e perdeu a resposta gravaria a mensagem duas vezes, e a criação do chat também não: sem resposta, a mensagem falha e precisa ser mandada de novo. Ela sai uma vez só.
  `loadOlder()` traz a página anterior do histórico e põe antes de `history`; `hasOlder` diz se ainda há mais antiga.
  O evento `contextCompacted` avisa quando o provedor compacta a conversa, e `turnEnd` e `sendAndWait` trazem `compactions`, a lista das compactações do turno (vazia quando não houve).
  `history` traz a conversa do chat com as linhas dos subagentes, e a página conta só as linhas do próprio chat (num Copilot sem `count=root` ela conta todas, como antes); o card de um subagente também lê as dele com `loadSubagent(toolId, { limit?, before? })`. A sessão aberta por `taskId` só fica `idle` com `queue` e `subagents` já preenchidos, e o canal de um turno rodando reconecta a cada queda sem perder nem repetir texto. Depois do F5 num turno longo, o subagente que ainda roda volta a ter o card em `history` mesmo com a chamada dele fora da página carregada. Os comandos da fila (`steerQueueItem`, `removeQueueItem`, `editQueueItem` e `resumeQueue`) chamados enquanto o canal do turno religa esperam o canal e saem nele, só no mesmo turno. O evento de turno que o servidor entrega ao gancho do app (`AgentTurnEvent` da `@mitralab.io/sdk-core`) traz `wakeId` (o despertar que abriu o turno, `null` quando foi mensagem), e o de fim traz `backgroundAfter` (trabalhos em segundo plano ainda rodando); o `turnEnd` da sessão não muda. `send` e `sendAndWait` aceitam `clientMessageId`, e o evento `delivery` avisa a mensagem que demora a chegar ao servidor (`delayed`, depois `sent` ou `failed`); ela sai uma vez só quando a rede volta, então não mande de novo enquanto ela não falhar. Enquanto a mensagem espera a rede, o evento `raw` traz `inputUnsent` a cada falha (`attempt`, `reason`, `waitingForOnline`, que diz se o browser está dizendo offline, e `retryInMs`); fechar a sessão com a mensagem esperando emite `error` com `INPUT_UNSENT`, e ela não sai. `session({ taskId, reopen: true })` troca a sessão em `error` por uma nova; mensagem que a sessão antiga ainda esperava pela rede não sai e o `sendAndWait` dela rejeita. `create`, `session` e o `send`/`sendAndWait` aceitam `workspaceId` (UUID de workspace do Mitra novo, ou número inteiro positivo do Mitra antigo): a IA incluída desse workspace paga o chat, e o Copilot recusa quem não é dev dele. O chat do T3 informa o workspace na criação. Sem `workspaceId`, vale a regra da própria pessoa. `send` e `sendAndWait` aceitam `sealed: true`, o turno lacrado: a box roda aquele turno só com o MCP da Mitra, sem escrita, rede nem busca na web, e o turno seguinte sem a opção volta ao normal. Ele só vai para a box que anuncia turno lacrado; sem isso, ou sem o canal da box, a mensagem é recusada com `AgentTaskTurnError` de `code: "SEALED_TURN_UNSUPPORTED"`. O `sendInput`, que vai ao Copilot, recusa mensagem com `sealed`.
- `agentTasks.get(id)` traz `turn`, onde o turno do chat está (`RUNNING`, `QUEUED` ou `IDLE`) e como terminou o último, sem abrir sessão. `agentTasks.turnStates(ids)` faz o mesmo para vários chats numa chamada; id que não é UUID fica de fora.
- Instruções próprias do chat: `agentTasks.create({ ..., instructions, folderKey })` e `agentTasks.setInstructions(id, texto | null)`. Só aceita `setInstructions` o chat criado com instruções ou com `folderKey`; chats com a mesma `folderKey` dividem pasta e instruções. Detalhes no [README da sdk-core](https://github.com/mitralab-dev/mitra-core-sdk#readme) e no CHANGELOG dela, seção 0.3.11.
- `agentCredentials`: credenciais de provedor de IA e modelos disponíveis. `providers(agentId?)` devolve numa chamada só os provedores em que o próximo turno pode rodar, cada um com os modelos e a última leitura da assinatura. Os provedores aceitos são `ANTHROPIC`, `OPENAI` e `GOOGLE` (chave de API do Gemini e, com `startOAuth`/`exchangeOAuth`, conta Google, onde o Copilot liga).
- `aiProviders.get()`: consulta tipada de `GET /copilot/api/v1/ai-providers`, com o token da sessão e o `X-App-Id` do cliente. Retorna engine ativa, quota pessoal, provedores personalizados, conexão OpenCode e `managedAiProfile`. O módulo oferece somente leitura: não altera preferências, cria tarefas ou conecta provedores.
- `files`: arquivos do app, com `upload`, `get`, `getUrl`, `getUrls`, `download` e `delete`, mais os passos `requestUpload` e `confirmUpload` (ver [Arquivos do app](#arquivos-do-app)).

`managedAiProfile` é `null` quando inelegível e pode estar ausente em backends anteriores. Quando o Copilot oferece Immersion, o perfil traz `profile: "IMMERSION"`, `agentType: "IMMERSION"`, `selectionMode: "FORCED"`, `model: "immersion"` e `requiredScope: "ACCOUNT"`. A leitura preserva a engine ativa e a quota pessoal; não calcula elegibilidade com base nelas. Falhas, inclusive `404` de backend sem a rota, chegam como `MitraApiError`.

Os tipos `AiProviders`, `AiProvidersModule`, `ManagedAiProfile`, `IncludedAiQuota`, `IncludedAiQuotaWindow` e `OpencodeAiProvider` são exportados pelo pacote.

Login por código no e-mail, para quem monta a própria tela:

```typescript
const { receipt } = await mitra.auth.requestEmailCode({ email })
const user = await mitra.auth.verifyEmailCode({ receipt, code })
```

### Tela única de login

`signInWithAuthPage()` abre a página de login da Mitra numa tela de escolha, com os métodos que o app tem: Google e Microsoft sempre, e senha e código por e-mail quando estão ligados no app. A pessoa escolhe lá, e o SDK troca o código pela rota do método escolhido, como o método sozinho faria. É opcional: o app que não chama esse método continua igual. Chame direto do clique, antes de qualquer `await`, para o browser não bloquear o popup:

```typescript
const user = await mitra.auth.signInWithAuthPage()   // popup
await mitra.auth.signInWithAuthPage({ mode: "redirect" })

// no startup, para o modo redirect e para a aba aberta pelo link do e-mail
const redirectedUser = await mitra.auth.completeAuthPageSignInRedirect()
```

- Como a pessoa pode escolher o código por e-mail, o pedido pendente fica no `localStorage` por 10 minutos, na chave `mitra_all_redirect_{appId}`, como no `signInWithEmail()`: o state de uso único e o endereço da página, nunca um token. O popup também espera até 10 minutos.
- Se a pessoa terminar pelo link do e-mail em outra aba, o popup não recebe o resultado e a chamada termina por tempo esgotado; trate como popup cancelado.
- Uma resposta da página sem o método escolhido é recusada, e o código não é trocado.

### Login por e-mail e senha

Só em app com contas próprias (modo exclusivo) e quando `mitra.passwordLoginEnabled` for `true`. O dono do app escolhe um de dois modos, app a app.

**Tela da Mitra (recomendado).** A senha é digitada no popup da Mitra e não passa pelo código do app. Chame direto do clique, antes de qualquer `await`, para o browser não bloquear o popup:

```typescript
const user = await mitra.auth.signInWithPassword()   // ou signUpWithPassword()
await mitra.auth.changePassword()                     // com a pessoa logada
const { resendAfterSeconds } = await mitra.auth.requestPasswordReset(email)  // o link do e-mail abre a página da Mitra
```

**Formulário no próprio app.** O app desenha a própria tela e o SDK chama o IAM direto, sem popup. Só funciona com esse modo ligado no app: desligado, o IAM recusa com `PASSWORD_FORM_NOT_ENABLED` o login, a confirmação do cadastro, a troca e a confirmação do reset. O pedido do código de cadastro e o pedido do link de reset não levam senha e passam nos dois modos.

> A senha passa pelo código do app. Não guarde, não registre em log e não envie a senha a nenhum outro lugar além do método do SDK. O padrão mais seguro é `signInWithPassword()`, que usa a tela da Mitra.

```typescript
// login
const user = await mitra.auth.signInWithPasswordForm({ email, password })

// cadastro em dois passos: o código vai por e-mail, a senha vai junto do código
const { receipt } = await mitra.auth.startPasswordSignUp({ email })
const newUser = await mitra.auth.completePasswordSignUp({ receipt, code, password })

// troca, com a pessoa logada; o SDK entra de novo com a senha nova
await mitra.auth.changePasswordForm({ currentPassword, newPassword })
```

No reset, o link do e-mail abre `/reset-password` na origem do app, com o token no fragmento da URL. Crie essa rota no app, leia o token e confirme:

```typescript
await mitra.auth.requestPasswordReset(email)

// na rota /reset-password
const token = mitra.auth.readPasswordResetToken()   // tira o token da URL
if (token) await mitra.auth.confirmPasswordReset({ token, newPassword })
```

A troca e o reset encerram todas as sessões da conta. Depois do reset, a pessoa entra de novo com a senha nova.

### Login por conexão de identidade (Sankhya Pass)

Para app aberto dentro do iframe de outro sistema, como o SKW da Sankhya. O sistema hospedeiro abre a página de ponte da Mitra (`sankhya-auth.html`), que faz o login no IAM com o token dele e manda o iframe para a origem do app com um código de uso único no fragmento (`#codeMitra=...&stateMitra=connection.*&connectionMitra=sankhya-pass`). Nenhum token passa pela URL ou por `postMessage`.

O `await mitra.init()` troca esse código pela sessão sozinho, então o app abre logado sem código novo. Se a troca falhar, o `init()` rejeita; o fragmento já saiu da URL, e um reload não repete o erro. Fora desse fluxo, o `init()` não faz requisição a mais. Quem não chama `init()` usa `completeIdentityConnectionSignInRedirect()` no startup, que devolve `null` quando a URL não é dele.

O código só é aceito dentro de iframe e sob um sistema hospedeiro permitido: o SDK lê `location.ancestorOrigins` e confere toda a cadeia de páginas que embute o app contra os `allowedOrigins` da conexão (`GET /api/v1/auth/identity-connections/{slug}`). Aba de topo, qualquer origem da cadeia fora da lista ou browser que não expõe `ancestorOrigins` recusam o código sem trocá-lo. O requisito é a API, não a família do browser: Chromium e WebKit a expõem há anos, e o Firefox a partir da versão 148.

A sessão desse login fica no `sessionStorage`, na mesma chave `mitra_auth_{appId}`, e dura só enquanto a aba existe. É assim porque o sistema hospedeiro abre o app com a conta de cada base, e duas bases demo da Sankhya abertas no mesmo browser, dividindo o `localStorage`, trocavam a sessão e o alias uma da outra no reload, como já acontecia no legado.

- No startup, a sessão da aba vale antes da sessão compartilhada do `localStorage`. A sessão compartilhada não é apagada: ela é das outras abas do app, logadas do jeito normal. Se a aba não tem sessão própria, ela usa a compartilhada.
- `signOut()` numa aba assim encerra só a sessão da aba.
- Um login por outro método ou `setSession()` na mesma aba volta a gravar no `localStorage` e apaga a cópia da aba. Depois de `setToken()` o destino é sempre o `localStorage`, e a cópia da aba é apagada mesmo com `setToken(token, false)`.
- Se o login pela conexão for recusado, o `init()` rejeita e a sessão que o app tinha restaurado no startup deixa de valer naquela página, para o iframe não seguir logado com outra pessoa. Ela continua guardada onde estava: no `localStorage`, ou no `sessionStorage` se era uma sessão por aba.
- Os exports legados do `mitra-interactions-sdk` recebem dessa sessão só o access token. O refresh token não vai para eles, porque o SDK legado grava o refresh token no `localStorage` (`mitra-session`), onde ele sobreviveria à aba. Por isso, numa sessão por aba, os exports legados não renovam sozinhos, e o SDK novo também não renova em segundo plano: ele renova antes de uma requisição dele mesmo, em `ensureFreshSession()` ou em `refreshSession()`. Um app que só usa os exports legados recebe `401` quando o access token vence, a menos que faça uma chamada pelo SDK novo ou chame `refreshSession()`; o token renovado chega ao legado na hora.

#### Modo redirect, fora do iframe

Para um botão "Entrar com Sankhya Pass" num app aberto direto no browser, sem sistema hospedeiro. O SDK manda a página para o provedor de identidade da conexão (o Keycloak do Sankhya Pass), com Authorization Code e PKCE (Proof Key for Code Exchange, a prova que amarra o código a quem pediu), e o provedor devolve a pessoa ao app com um código na query.

```typescript
await mitra.auth.signInWithIdentityConnection("sankhya-pass", { mode: "redirect" })
```

- No retorno, o `await mitra.init()` completa o login sozinho. Quem não chama `init()` usa `completeIdentityConnectionRedirect()` no startup, que devolve `null` quando a query não é dele. Se o login falhar, o `init()` rejeita; a query já saiu da URL, e um reload não repete o erro.
- O app volta para a origem e o caminho atuais, sem query e sem fragmento, ou para o `redirectUri` passado nas opções, que precisa ser http ou https, estar na origem do app e não ter query nem fragmento (o SDK recusa antes de sair da página).
- O client público da conexão no provedor precisa de duas liberações para a origem do app: o redirect URI, para o provedor devolver a pessoa, e a origem em Web Origins (CORS, a regra que deixa o browser ler a resposta de outro domínio), porque o SDK troca o código no token endpoint direto do browser. Sem a segunda, essa troca falha com `TypeError` de rede. Peça à Mitra para liberar as duas.
- O pedido pendente (`state` e `code_verifier`) fica no `sessionStorage` da aba e vale uma vez. Retorno sem pedido pendente na aba, ou com `state` diferente, é recusado sem requisição. Sem pedido pendente, como num link forjado, a sessão que a página já tinha continua valendo.
- A troca no token endpoint espera até 15 segundos; passado isso, o login rejeita.
- O token do provedor serve só para o IAM validar quem é a pessoa e é descartado em seguida. O `id_token` e o `refresh_token` do provedor não são guardados.
- A sessão fica no `sessionStorage`, como no login pelo iframe, com as mesmas regras de sessão por aba descritas acima.
- Como não há iframe, não há requisito de `ancestorOrigins`: funciona em Chromium, WebKit e Firefox.

#### Conexão SAML

A mesma chamada serve para uma conexão SAML (Security Assertion Markup Language, o protocolo de SSO corporativo) de um cliente. O SDK descobre o protocolo pelo campo `protocol` da conexão (`GET /api/v1/auth/identity-connections/{slug}`): `"SAML"` segue este caminho; `"OIDC_ASSERTION"` ou a ausência do campo seguem o modo redirect descrito acima.

```typescript
await mitra.auth.signInWithIdentityConnection("customer-saml", { mode: "redirect" })
```

- Quem fala com o servidor de login do cliente é o IAM, não o browser. O SDK manda a página para `{apiUrl}/iam/api/v1/auth/identity-connections/{slug}/saml/login` com `appId`, `returnTo` (o mesmo redirect URI do modo redirect, com as mesmas regras), `state`, `codeChallenge` (S256 do `code_verifier`) e `language`.
- Na volta, o IAM devolve a pessoa a `returnTo` com um código de troca do IAM na query, ou com `error` quando o login foi recusado. O `init()` completa sozinho, como no modo redirect, e troca o código em `POST /api/v1/auth/identity-connections/{slug}/exchange` mandando junto o `codeVerifier`, que prova que foi esta aba que começou o login.
- Não há troca no token endpoint de um provedor, então não há liberação de Web Origins a pedir. O `returnTo` precisa estar numa das origens publicadas do app, as que o Code Studio informa para ele; a conexão não tem lista de redirect URI.
- O pedido pendente, as recusas sem requisição (sem pedido pendente ou com `state` diferente) e a sessão por aba seguem as mesmas regras do modo redirect.

Chat com agente:

```typescript
const chat = mitra.agentTasks.session({ taskId })
chat.on("delta", ({ delta, kind }) => {
  if (kind === "text") render(delta)
})
const { content } = await chat.sendAndWait("Resuma os pedidos de hoje")
chat.close()
```

### Arquivos do app

Os arquivos que a pessoa envia pelo app ficam no storage da Mitra, registrados pelo Data Manager. Os bytes não passam pela API: o browser manda e lê direto do storage por um link assinado, que vale poucos minutos, e a API só autoriza e registra. As chamadas à API levam o token da sessão e o `X-App-Id`; o envio e o download saem pelo `fetch` do browser sem eles, porque o link já é a credencial.

Envio a partir de um `<input type="file">`:

```typescript
// <input type="file" id="attachment"> e <button id="cancel">
const input = document.querySelector<HTMLInputElement>("#attachment")!
const cancel = document.querySelector<HTMLButtonElement>("#cancel")!

input.addEventListener("change", async () => {
  const picked = input.files?.[0]
  if (!picked) return

  const sending = new AbortController()
  cancel.onclick = () => sending.abort()
  try {
    const file = await mitra.files.upload(picked, {
      kind: "PERMANENT",
      visibility: "PRIVATE",
      signal: sending.signal,
    })
    await mitra.entities.Attachment.create({ fileId: file.id, name: file.name })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return
    throw error
  }
})
```

Quem lê o arquivo depende da visibilidade, não de quem tem o `fileId`: `PRIVATE` só quem enviou, `APP` qualquer pessoa do app, `RESTRICTED` quem enviou e quem a regra do app liberar, por uma Server Function que roda em nome de um usuário; a execução pública de uma Server Function não recebe o link.

Exibição pelo link de leitura:

```typescript
// <img id="preview">
const { url } = await mitra.files.getUrl(attachment.fileId)
document.querySelector<HTMLImageElement>("#preview")!.src = url
```

- `upload` pede o envio com o nome, o tipo e o tamanho do `File`, manda os bytes ao link com os headers que a API devolveu e confirma; só resolve com o arquivo `READY`. Um `Blob` que não é `File` precisa de `name` nas opções.
- `kind`: `TEMPORARY` vence 7 dias depois do pedido de envio, `PERMANENT` fica até ser apagado.
- Guarde o `id`, nunca o link: ele vence e autoriza sozinho quem o tiver. O link de `PRIVATE` e `RESTRICTED` vale 5 minutos e não se estende; o de `APP` aceita `expiresInSeconds` até 1 hora. Peça o link na hora de exibir, e peça outro quando uma imagem voltar a montar depois do prazo, pelo `expiresAt` ou no `onerror` do `<img>`. Para várias imagens, `getUrls(ids)` traz até 100 numa chamada. Aberto direto numa aba, o link baixa o arquivo com o nome original. `download(fileId)` devolve o conteúdo como `Blob`.
- Recusa da API chega como `MitraApiError`, como nas outras chamadas: `FILE_TOO_LARGE`, `FILE_QUOTA_REACHED` e `FILE_PENDING_LIMIT_REACHED` no pedido de envio, `NOT_FOUND` para arquivo que a pessoa não pode ler.
- Falha depois do pedido de envio chega como `FileTransferError`, com `step` (`send`, `confirm` ou `download`) e `fileId`, e nunca carrega o link. No `send`, o `upload` já apagou o arquivo pendente quando `cleanedUp` é `true`; com `false`, apague com `files.delete(fileId)`. No `confirm`, os bytes já estão no storage: confirme de novo com `files.confirmUpload(fileId)` ou apague. A exclusão que limpa um envio que falhou é uma chamada à plataforma como as outras, então a falha dela passa pelo `onError`; o erro do envio já traz `cleanedUp: false`.
- O `signal` interrompe só a transferência dos bytes, e a chamada rejeita com o `signal.reason`, como o `fetch`: `AbortError` no `abort()` do exemplo. Um envio cancelado no meio já tentou apagar o arquivo pendente, que vence sozinho em 24 horas se a exclusão falhar. Sem `signal`, o browser não dá prazo à transferência. Um prazo por `AbortSignal.timeout(ms)` rejeita com `TimeoutError`, mas conta desde a criação do sinal, pedido de envio incluído, e corta um envio legítimo de 25 MiB numa rede lenta: dimensione pelo tamanho do arquivo.

O comportamento completo, com as garantias sobre o link e os erros, está no [README do Core](https://github.com/mitralab-dev/mitra-core-sdk#arquivos-de-app), que este módulo usa sem mudar.

## Configuração

| Campo | Obrigatório | Uso |
|---|---|---|
| `appId` | sim | ID do app no Code Studio |
| `apiUrl` | sim | URL do API gateway da Mitra |
| `onError` | não | callback com o `MitraApiError` das falhas de `entities`, `queries`, `functions`, `integration`, `agentTasks`, `agentCredentials`, `aiProviders` e das chamadas de `files` à API, inclusive a exclusão que limpa um envio que falhou; `init()`, login, `publicFunctions`, a transferência de `files` com o storage e falha de rede não passam por ele e são tratados no `catch` de cada chamada |
| `authPageUrl` | não | URL da página de login da Mitra; sem ela, o SDK descobre sozinho |
| `apiKey` | não | chave padrão de `auth.signInWithApiKey()`; só em código de servidor, nunca no bundle do browser |

## Erros

Falhas de API lançam `MitraApiError`, com `status`, `code`, `details` e `retryAfterSeconds`. O SDK mascara o token da sessão, credenciais `Bearer` e campos com nome sensível, como `password` ou `apiKey`, em `details`. Texto livre fora disso, como `password=...` dentro de uma mensagem, passa como veio: não trate mensagem e detalhes como saneados antes de mandar para log.

| `status` ou `code` | Quando | O que fazer |
|---|---|---|
| `401` | a sessão acabou e não deu para renovar | leve a pessoa ao login de novo |
| `403` | a pessoa não tem acesso ao recurso | confira as permissões dela no app |
| `429`, `5xx` | limite de requisições ou falha no servidor | espere `retryAfterSeconds`, quando vier, e repita se a operação puder ser repetida |
| `INVALID_CONFIGURATION` | argumento inválido, ou `requestEmailCode()` antes de `init()` | corrija o argumento ou chame `init()` no startup |
| `UNSUPPORTED_AUTH_METHOD` | `signIn` ou `signUp` antigos | use `signInWithPassword()` ou `signUpWithPassword()`; no formulário próprio, `signInWithPasswordForm()` ou `startPasswordSignUp()` |
| `PASSWORD_FORM_NOT_ENABLED` | `403` em `signInWithPasswordForm()`, `completePasswordSignUp()`, `changePasswordForm()` ou `confirmPasswordReset()`, com o app no modo da tela da Mitra | ligue o modo "Formulário no próprio app" no login por senha do app, ou use os métodos da tela da Mitra (`signInWithPassword()`, `signUpWithPassword()`, `changePassword()`) |
| `INVALID_CREDENTIALS` | `401` de e-mail ou senha errados, conta bloqueada ou sem senha, todos com a mesma resposta; na troca, a senha atual errada | mostre uma mensagem só, sem dizer qual dado errou |
| `WEAK_PASSWORD` | a senha nova não passa na política; a mensagem diz a regra | mostre a mensagem e peça outra senha |
| `CURRENT_PASSWORD_REQUIRED` | `changePasswordForm()` sem a senha atual, numa conta que já tem senha | peça a senha atual |
| `PASSWORD_ALREADY_SET` | `completePasswordSignUp()` numa conta que já tem senha | leve a pessoa ao login ou ao reset |
| `SSO_ACCOUNT` | `changePasswordForm()`, `completePasswordSignUp()` ou `confirmPasswordReset()` numa conta que entra com Google ou Microsoft | leve a pessoa ao login pelo provedor dela |
| `RESET_TOKEN_USED`, `RESET_TOKEN_EXPIRED` | o link de reset já foi usado ou venceu; token desconhecido também chega como `RESET_TOKEN_EXPIRED` | peça um link novo com `requestPasswordReset()` |
| `PASSWORD_CHANGED_SIGN_IN_AGAIN` | `changePassword()` ou `changePasswordForm()` trocou a senha, mas o novo login falhou; a sessão local já foi limpa | leve a pessoa ao login com a senha nova |
| `RATE_LIMITED`, `RATE_LIMIT_EXCEEDED` | `requestPasswordReset()` ou `startPasswordSignUp()` pedido vezes demais para o mesmo endereço (`RATE_LIMITED`), ou rotas de senha chamadas vezes demais da mesma rede, nos métodos do formulário próprio também (`RATE_LIMIT_EXCEEDED`); no login, na confirmação do cadastro, na troca e na confirmação do reset do formulário próprio, `RATE_LIMIT_EXCEEDED` também sai quando o IAM está no limite de senhas em processamento | espere `retryAfterSeconds`, quando vier |
| `INVALID_CODE` | o código digitado não confere | peça para a pessoa conferir o código |
| `MAGIC_LINK_EXPIRED`, `MAGIC_LINK_USED`, `MAGIC_LINK_INVALID` | o link do e-mail venceu, já foi usado ou não vale | peça um código novo |
| `REDIRECT_NOT_ALLOWED` | o servidor respondeu com redirect | confira o `apiUrl` |
| `INVALID_RESPONSE` | resposta fora do formato esperado | atualize o SDK; se continuar, abra uma issue |

Falha de rede chega como o erro do próprio `fetch` (`TypeError`), sem passar por `onError`.

## Boas práticas

- Chame `await mitra.init()` no startup, antes de montar a tela de login: `allowSignup`, `emailLoginEnabled`, `passwordLoginEnabled` e o login por e-mail dependem dele.
- Com `mode: "redirect"`, chame no startup o `completeGoogleSignInRedirect()`, `completeMicrosoftSignInRedirect()`, `completeEmailSignInRedirect()` ou `completeAuthPageSignInRedirect()` do método que você usa. Cada um devolve `null` quando a URL não é dele. O link do e-mail completa o login no mesmo browser que pediu o código; em outro aparelho, a pessoa digita o código. O login por conexão de identidade (Sankhya Pass), pelo iframe ou por redirect, dispensa essa chamada: o `init()` já completa.
- A sessão fica no `localStorage` do domínio do app, na chave `mitra_auth_{appId}`, e é renovada sozinha antes de vencer. A do login por conexão de identidade fica no `sessionStorage` da aba, na mesma chave. `signOut()` limpa a sessão, inclusive o refresh token que o SDK legado guarda em `mitra-session`, e, em app com contas próprias, encerra a sessão no servidor: o refresh token deixa de renovar, e o access token já emitido vale até vencer.
- Alguns apps recebem tokens extras junto da sessão, em `auth.allTokens`, liberados app por app pela Mitra. O de backoffice é o mais sensível: ele carrega os acessos que a pessoa tem no backoffice da Mitra, vale uma hora e fica no mesmo storage da sessão, onde qualquer script do domínio do app consegue ler. Leia ele por `auth.ensureFreshBackofficeToken()`, que renova o token quando está perto de vencer e devolve `null` quando o app ou a pessoa não têm esse acesso. Use só contra o backoffice e não repasse para outro serviço.
- O SDK só repete uma requisição depois de renovar o token num `401`. Fora isso, quem decide repetir é o app.
- Nunca coloque API key em código que vai para o browser, nem passe uma em `createClient({ apiKey })` num app de browser: o bundle entrega a chave a quem abrir o app. O `signInWithApiKey()` recusa rodar no browser, mas isso não tira do bundle uma chave escrita nele. Para processo sem pessoa, como cron ou coletor, use `@mitralab.io/functions-sdk` com `createClientFromApiKey`.

## Migração do `mitra-interactions-sdk`

Os exports do SDK legado continuam neste pacote, marcados `@deprecated`, e dividem a sessão com o cliente novo. Troque a dependência, crie o cliente com `createClient` e substitua as chamadas aos poucos: o aviso de cada export diz o método novo. Não chame `configureSdkMitra` direto, porque o `createClient` já configura o legado.

## Desenvolvimento

```bash
npm ci
npm run check
```

O `check` roda lint, typecheck, testes, build e um smoke test do pacote. A publicação no npm sai do workflow Release.
