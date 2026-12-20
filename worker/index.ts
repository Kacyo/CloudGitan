interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  GITHUB_CONTROL_OWNER: string
  GITHUB_CONTROL_REPO: string
  GITHUB_CONTROL_BRANCH: string
  APP_ORIGIN: string
  GITHUB_CONTROL_TOKEN: string
  SESSION_SECRET: string
  TOKEN_ENCRYPTION_SECRET: string
  REPOSITORY_SOFT_LIMIT_GB: string
  MAX_FILE_BYTES: string
}

type Role = 'admin' | 'member'

interface Account {
  user: {
    id: number
    login: string
    name: string | null
    avatarUrl: string
    role: Role
    createdAt: string
  }
  encryptedToken: string
  repositories: StorageRepository[]
  files: DriveFile[]
  folders: string[]
  shareLinks?: ShareLink[]
  repositoryShares?: RepositoryShare[]
  sharedRepositories?: SharedRepositoryMount[]
}

interface ShareLink {
  id: string
  fileId: string
  tokenHash: string
  createdAt: string
  expiresAt: string | null
}

interface StorageRepository {
  id: string
  owner: string
  name: string
  branch: string
  capacityBytes: number
  private: boolean
  addedAt: string
}

type RepositorySharePermission = 'read' | 'write'

interface RepositoryShare {
  id: string
  repositoryIds?: string[]
  repositoryId?: string
  codeHash: string
  permission: RepositorySharePermission
  createdAt: string
  expiresAt: string
  recipientIds: number[]
}

interface SharedRepositoryMount {
  ownerId: number
  repositoryId: string
  shareId: string
  linkedAt: string
}

interface SharedRepositoryAccess {
  ownerId: number
  ownerAccount: Account
  repository: StorageRepository
  share: RepositoryShare
}

interface DriveFile {
  id: string
  name: string
  path: string
  repoId: string
  sizeBytes: number
  contentType: string
  folder: string
  starred: boolean
  sha: string
  modifiedAt: string
  sharedByUserId?: number
  sharedByLogin?: string
  sharedAccess?: RepositorySharePermission
}

interface StoredJson<T> {
  value: T
  sha: string
}

interface BootstrapRecord {
  adminId: number
  createdAt: string
}

interface ForumConfig {
  enabled: boolean
  repositoryMode: 'control' | 'separate'
  owner: string
  name: string
  branch: string
  announcement?: ForumAnnouncement | null
}

interface ForumPost {
  id: string
  authorId: number
  authorLogin: string
  authorName: string
  authorAvatarUrl: string
  title: string
  content: string
  createdAt: string
  isPinned?: boolean
  reactions?: Record<string, ForumReaction>
  replies?: ForumReply[]
}

type ForumReaction = 'like' | 'dislike'

interface ForumPostResponse extends Omit<ForumPost, 'reactions' | 'isPinned' | 'replies'> {
  isPinned: boolean
  replies: ForumReply[]
  likeCount: number
  dislikeCount: number
  myReaction: ForumReaction | null
}

interface ForumReply {
  id: string
  authorId: number
  authorLogin: string
  authorName: string
  authorAvatarUrl: string
  content: string
  createdAt: string
}

interface ForumReport {
  id: string
  postId: string
  postTitle: string
  reporterId: number
  reporterLogin: string
  reason: string
  createdAt: string
}

interface ForumAnnouncement {
  title: string
  content: string
  updatedAt: string
  updatedBy: string
}

interface ForumData {
  posts: ForumPost[]
  reports: ForumReport[]
  announcement: ForumAnnouncement | null
}

interface StoredForumData extends StoredJson<ForumData> {
  repoOwner: string
  repoName: string
  branch: string
  token: string
}

class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const API_ROOT = 'https://api.github.com'
const ACCOUNT_PATH = (id: number) => `accounts/${id}.json`
const BOOTSTRAP_PATH = 'system/bootstrap.json'
const FORUM_CONFIG_PATH = 'system/forum-config.json'
const FORUM_DATA_PATH = 'forum/data.json'
const MAX_UPLOAD_FALLBACK = 100 * 1024 * 1024
const DEFAULT_REPOSITORY_LIMIT_GB = 50
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14
const textEncoder = new TextEncoder()

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('Content-Type', 'application/json; charset=utf-8')
  responseHeaders.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(data), { status, headers: responseHeaders })
}

function fail(status: number, message: string): never {
  throw new ApiError(status, message)
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)))
  }
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s/g, ''))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

function encodeJson(value: unknown): string {
  return base64(textEncoder.encode(JSON.stringify(value, null, 2)))
}

function decodeJson<T>(value: string): T {
  return JSON.parse(new TextDecoder().decode(fromBase64(value))) as T
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

function cookieMap(request: Request): Map<string, string> {
  return new Map(
    (request.headers.get('Cookie') ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf('=')
        return [part.slice(0, separator), part.slice(separator + 1)]
      }),
  )
}

function cookie(name: string, value: string, request: Request, maxAge: number, path = '/'): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', textEncoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

function toBase64Url(bytes: Uint8Array): string {
  return base64(bytes).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function fromBase64Url(value: string): Uint8Array {
  const base64Value = value.replace(/-/g, '+').replace(/_/g, '/')
  return fromBase64(base64Value + '='.repeat((4 - base64Value.length % 4) % 4))
}

async function signSession(userId: number, env: Env): Promise<string> {
  const payload = toBase64Url(textEncoder.encode(JSON.stringify({ userId, exp: Date.now() + SESSION_TTL_SECONDS * 1000 })))
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET), arrayBuffer(textEncoder.encode(payload)))
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`
}

async function verifySession(token: string | undefined, env: Env): Promise<number | null> {
  if (!token) return null
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra) return null
  const valid = await crypto.subtle.verify(
    'HMAC',
    await hmacKey(env.SESSION_SECRET),
    arrayBuffer(fromBase64Url(signature)),
    arrayBuffer(textEncoder.encode(payload)),
  )
  if (!valid) return null
  const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as { userId: number; exp: number }
  return Number.isInteger(claims.userId) && claims.exp > Date.now() ? claims.userId : null
}

async function encryptToken(token: string, env: Env): Promise<string> {
  const keyBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', arrayBuffer(textEncoder.encode(env.TOKEN_ENCRYPTION_SECRET))))
  const key = await crypto.subtle.importKey('raw', arrayBuffer(keyBytes), 'AES-GCM', false, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: arrayBuffer(iv) }, key, arrayBuffer(textEncoder.encode(token)))
  return `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(encrypted))}`
}

async function decryptToken(value: string, env: Env): Promise<string> {
  const [encodedIv, encodedData] = value.split('.')
  if (!encodedIv || !encodedData) fail(500, '账户令牌数据无效，请重新授权 GitHub。')
  const keyBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', arrayBuffer(textEncoder.encode(env.TOKEN_ENCRYPTION_SECRET))))
  const key = await crypto.subtle.importKey('raw', arrayBuffer(keyBytes), 'AES-GCM', false, ['decrypt'])
  try {
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: arrayBuffer(fromBase64Url(encodedIv)) }, key, arrayBuffer(fromBase64Url(encodedData)))
    return new TextDecoder().decode(decrypted)
  } catch {
    fail(500, '无法解密 GitHub 授权，请检查 TOKEN_ENCRYPTION_SECRET 是否与部署时一致。')
  }
}

async function githubFetch(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  headers.set('Accept', headers.get('Accept') ?? 'application/vnd.github+json')
  headers.set('X-GitHub-Api-Version', '2022-11-28')
  headers.set('User-Agent', 'CloudGitan')
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(`${API_ROOT}${path}`, { ...init, headers })
    if (response.ok) return response
    if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt < 2) {
      await response.body?.cancel()
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
      continue
    }
    return response
  }
  throw new ApiError(502, 'GitHub API 请求失败，请稍后重试。')
}

async function githubRequest(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  const response = await githubFetch(token, path, init)
  if (response.ok) return response
  const raw = await response.text()
  let message = `GitHub API 请求失败（${response.status}）`
  try {
    const result = JSON.parse(raw) as { message?: string }
    if (result.message) message = result.message
  } catch {
    // Keep the status-based message for non-JSON GitHub responses.
  }
  console.error('GitHub API request failed', response.status, path, raw.slice(0, 500))
  if (response.status === 401) throw new ApiError(401, 'GitHub 授权已失效，请退出登录后重新授权。')
  throw new ApiError(response.status === 404 ? 404 : 502, message)
}

function controlUrl(env: Env, path: string, branch = env.GITHUB_CONTROL_BRANCH): string {
  const owner = encodeURIComponent(env.GITHUB_CONTROL_OWNER)
  const repo = encodeURIComponent(env.GITHUB_CONTROL_REPO)
  return `/repos/${owner}/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`
}

async function readControlJson<T>(env: Env, path: string): Promise<StoredJson<T> | null> {
  const response = await fetch(`${API_ROOT}${controlUrl(env, path)}`, {
    headers: {
      Authorization: `Bearer ${env.GITHUB_CONTROL_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'CloudGitan',
    },
  })
  if (response.status === 404) return null
  if (!response.ok) {
    const body = await response.text()
    console.error('Control repository read failed', response.status, body.slice(0, 500))
    fail(502, '无法读取 CloudGitan 控制仓库，请检查仓库配置和令牌权限。')
  }
  const result = await response.json() as { content: string; sha: string }
  return { value: decodeJson<T>(result.content), sha: result.sha }
}

async function writeControlJson<T>(env: Env, path: string, value: T, sha?: string): Promise<Response> {
  const endpoint = `/repos/${encodeURIComponent(env.GITHUB_CONTROL_OWNER)}/${encodeURIComponent(env.GITHUB_CONTROL_REPO)}/contents/${encodePath(path)}`
  const response = await fetch(`${API_ROOT}${endpoint}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${env.GITHUB_CONTROL_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'CloudGitan',
    },
    body: JSON.stringify({
      message: `CloudGitan: update ${path}`,
      content: encodeJson(value),
      branch: env.GITHUB_CONTROL_BRANCH,
      ...(sha ? { sha } : {}),
    }),
  })
  return response
}

async function ensureBootstrap(env: Env, userId: number): Promise<number> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const existing = await readControlJson<BootstrapRecord>(env, BOOTSTRAP_PATH)
    if (existing) return existing.value.adminId
    const created: BootstrapRecord = { adminId: userId, createdAt: new Date().toISOString() }
    const response = await writeControlJson(env, BOOTSTRAP_PATH, created)
    if (response.ok) return userId
    if (response.status !== 409 && response.status !== 422) {
      const body = await response.text()
      console.error('Bootstrap creation failed', response.status, body.slice(0, 500))
      fail(502, '无法初始化管理员账户，请检查控制仓库写入权限。')
    }
  }
  const existing = await readControlJson<BootstrapRecord>(env, BOOTSTRAP_PATH)
  if (existing) return existing.value.adminId
  fail(503, '管理员账户正在初始化，请稍后重试。')
}

async function mutateAccount(env: Env, userId: number, update: (account: Account | null) => Account): Promise<Account> {
  const path = ACCOUNT_PATH(userId)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const stored = await readControlJson<Account>(env, path)
    const account = update(stored?.value ?? null)
    const response = await writeControlJson(env, path, account, stored?.sha)
    if (response.ok) return account
    if (response.status !== 409 && response.status !== 422) {
      const body = await response.text()
      console.error('Account update failed', response.status, body.slice(0, 500))
      fail(502, '无法保存账户数据，请稍后重试。')
    }
  }
  fail(409, '账户数据正在被其他请求更新，请重试。')
}

async function loadAccount(env: Env, userId: number): Promise<Account> {
  const stored = await readControlJson<Account>(env, ACCOUNT_PATH(userId))
  if (!stored) fail(401, '账户不存在，请重新使用 GitHub 登录。')
  return stored.value
}

async function getGithubToken(account: Account, env: Env): Promise<string> {
  return decryptToken(account.encryptedToken, env)
}

function emptyForumData(): ForumData {
  return { posts: [], reports: [], announcement: null }
}

function repositoryShareIds(share: RepositoryShare): string[] {
  return share.repositoryIds ?? (share.repositoryId ? [share.repositoryId] : [])
}

function forumPostResponse(post: ForumPost, userId: number): ForumPostResponse {
  const { reactions, ...visiblePost } = post
  const votes = Object.values(reactions ?? {})
  const myReaction = reactions?.[String(userId)]
  return {
    ...visiblePost,
    isPinned: post.isPinned ?? false,
    replies: post.replies ?? [],
    likeCount: votes.filter((reaction) => reaction === 'like').length,
    dislikeCount: votes.filter((reaction) => reaction === 'dislike').length,
    myReaction: myReaction === 'like' || myReaction === 'dislike' ? myReaction : null,
  }
}

async function loadForumConfig(env: Env): Promise<StoredJson<ForumConfig>> {
  const stored = await readControlJson<ForumConfig>(env, FORUM_CONFIG_PATH)
  return stored ?? {
    value: {
      enabled: false,
      repositoryMode: 'control',
      owner: env.GITHUB_CONTROL_OWNER,
      name: env.GITHUB_CONTROL_REPO,
      branch: env.GITHUB_CONTROL_BRANCH,
    },
    sha: '',
  }
}

async function forumRepositoryToken(env: Env, config: ForumConfig): Promise<string> {
  if (config.repositoryMode === 'control') return env.GITHUB_CONTROL_TOKEN
  const bootstrap = await readControlJson<BootstrapRecord>(env, BOOTSTRAP_PATH)
  if (!bootstrap) fail(503, '论坛管理员尚未初始化。')
  const adminAccount = await loadAccount(env, bootstrap.value.adminId)
  if (adminAccount.user.role !== 'admin') fail(500, '论坛管理员账户配置无效。')
  return getGithubToken(adminAccount, env)
}

async function readForumData(env: Env, config: ForumConfig): Promise<StoredForumData> {
  const token = await forumRepositoryToken(env, config)
  const owner = config.repositoryMode === 'control' ? env.GITHUB_CONTROL_OWNER : config.owner
  const name = config.repositoryMode === 'control' ? env.GITHUB_CONTROL_REPO : config.name
  const branch = config.repositoryMode === 'control' ? env.GITHUB_CONTROL_BRANCH : config.branch
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodePath(FORUM_DATA_PATH)}?ref=${encodeURIComponent(branch)}`
  const response = await githubFetch(token, path)
  if (response.status === 404) {
    return { value: emptyForumData(), sha: '', repoOwner: owner, repoName: name, branch, token }
  }
  if (!response.ok) {
    const raw = await response.text()
    let message = `GitHub 论坛数据读取失败（${response.status}）`
    try {
      const result = JSON.parse(raw) as { message?: string }
      if (result.message) message = result.message
    } catch {
      // Keep the status-based message for non-JSON GitHub responses.
    }
    console.error('Forum data read failed', response.status, owner, name, raw.slice(0, 500))
    if (response.status === 401) fail(401, '论坛仓库授权已失效，请管理员重新登录 GitHub。')
    fail(502, message)
  }
  const result = await response.json() as { content?: string; sha?: string }
  if (!result.content || !result.sha) fail(502, '论坛仓库返回的数据不完整。')
  return {
    value: decodeJson<ForumData>(result.content),
    sha: result.sha,
    repoOwner: owner,
    repoName: name,
    branch,
    token,
  }
}

async function writeForumData(stored: StoredForumData, value: ForumData): Promise<Response> {
  const endpoint = `/repos/${encodeURIComponent(stored.repoOwner)}/${encodeURIComponent(stored.repoName)}/contents/${encodePath(FORUM_DATA_PATH)}`
  return githubFetch(stored.token, endpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'CloudGitan: update forum data',
      content: encodeJson(value),
      branch: stored.branch,
      ...(stored.sha ? { sha: stored.sha } : {}),
    }),
  })
}

async function mutateForumData(env: Env, config: ForumConfig, update: (data: ForumData) => ForumData): Promise<ForumData> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const stored = await readForumData(env, config)
    const data = update(stored.value)
    const response = await writeForumData(stored, data)
    if (response.ok) return data
    const raw = await response.text()
    if (response.status === 409 || response.status === 422) continue
    console.error('Forum data write failed', response.status, stored.repoOwner, stored.repoName, raw.slice(0, 500))
    if (response.status === 401) fail(401, '论坛仓库授权已失效，请管理员重新登录 GitHub。')
    let message = `GitHub 论坛数据保存失败（${response.status}）`
    try {
      const result = JSON.parse(raw) as { message?: string }
      if (result.message) message = result.message
    } catch {
      // Keep the status-based message for non-JSON GitHub responses.
    }
    fail(502, message)
  }
  fail(409, '论坛数据正被其他请求更新，请重试。')
}

async function updateForumConfig(env: Env, userId: number, body: {
  enabled?: boolean
  repositoryMode?: string
  owner?: string
  name?: string
}): Promise<ForumConfig> {
  if (typeof body.enabled !== 'boolean') fail(400, '请指定是否开启论坛。')
  if (body.repositoryMode !== 'control' && body.repositoryMode !== 'separate') fail(400, '无效的论坛仓库模式。')
  const account = await loadAccount(env, userId)
  let config: ForumConfig
  if (body.repositoryMode === 'control') {
    config = {
      enabled: body.enabled,
      repositoryMode: 'control',
      owner: env.GITHUB_CONTROL_OWNER,
      name: env.GITHUB_CONTROL_REPO,
      branch: env.GITHUB_CONTROL_BRANCH,
    }
  } else if (!body.enabled) {
    const owner = body.owner?.trim()
    const name = body.name?.trim()
    if (!owner || !name || !/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(name)) {
      fail(400, '请填写有效的论坛仓库所有者和名称。')
    }
    config = { enabled: false, repositoryMode: 'separate', owner, name, branch: '' }
  } else {
    const owner = body.owner?.trim()
    const name = body.name?.trim()
    if (!owner || !name || !/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(name)) {
      fail(400, '请填写有效的论坛仓库所有者和名称。')
    }
    const repository = await githubRepo(await getGithubToken(account, env), owner, name)
    if (!repository.private) fail(400, '论坛仓库必须为私有仓库。')
    if (!repository.permissions?.push) fail(403, '管理员没有论坛仓库的写入权限。')
    if (!repository.default_branch) fail(400, '请先初始化论坛仓库并创建默认分支。')
    config = {
      enabled: body.enabled,
      repositoryMode: 'separate',
      owner,
      name,
      branch: repository.default_branch,
    }
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const stored = await readControlJson<ForumConfig>(env, FORUM_CONFIG_PATH)
    const nextConfig = { ...config, announcement: stored?.value.announcement ?? null }
    const response = await writeControlJson(env, FORUM_CONFIG_PATH, nextConfig, stored?.sha)
    if (response.ok) return nextConfig
    const raw = await response.text()
    if (response.status === 409 || response.status === 422) continue
    console.error('Forum config write failed', response.status, raw.slice(0, 500))
    fail(502, '无法保存论坛配置，请检查控制仓库写入权限。')
  }
  fail(409, '论坛配置正被其他请求更新，请重试。')
}

function getUsage(account: Account, repoId: string): number {
  return account.files.reduce((sum, file) => sum + (file.repoId === repoId ? file.sizeBytes : 0), 0)
}

function randomState(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(24)))
}

function newShareToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
}

async function hashShareToken(token: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', arrayBuffer(textEncoder.encode(token)))
  return toBase64Url(new Uint8Array(hash))
}

function sameSecret(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return difference === 0
}

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.codePointAt(0) ?? 0
    return code < 32 || code === 127
  })
}

function requireConfiguration(env: Env): void {
  const missing = [
    ['GITHUB_CLIENT_ID', env.GITHUB_CLIENT_ID],
    ['GITHUB_CLIENT_SECRET', env.GITHUB_CLIENT_SECRET],
    ['GITHUB_CONTROL_OWNER', env.GITHUB_CONTROL_OWNER],
    ['GITHUB_CONTROL_REPO', env.GITHUB_CONTROL_REPO],
    ['GITHUB_CONTROL_TOKEN', env.GITHUB_CONTROL_TOKEN],
    ['SESSION_SECRET', env.SESSION_SECRET],
    ['TOKEN_ENCRYPTION_SECRET', env.TOKEN_ENCRYPTION_SECRET],
  ].filter(([, value]) => !value).map(([name]) => name)
  if (missing.length) fail(503, `CloudGitan 尚未配置：${missing.join(', ')}`)
}

async function startLogin(request: Request, env: Env): Promise<Response> {
  requireConfiguration(env)
  const state = randomState()
  const callbackUrl = new URL(request.url)
  const appOrigin = env.APP_ORIGIN || callbackUrl.origin
  let allowedOrigin: string
  try {
    allowedOrigin = new URL(appOrigin).origin
  } catch {
    fail(500, 'APP_ORIGIN 配置无效。')
  }
  if (allowedOrigin !== appOrigin.replace(/\/$/, '')) fail(500, 'APP_ORIGIN 只能配置为站点根域名。')
  const redirect = new URL('https://github.com/login/oauth/authorize')
  redirect.searchParams.set('client_id', env.GITHUB_CLIENT_ID)
  redirect.searchParams.set('redirect_uri', `${callbackUrl.origin}/api/auth/callback`)
  redirect.searchParams.set('scope', 'read:user repo')
  redirect.searchParams.set('state', state)
  return new Response(null, {
    status: 302,
    headers: {
      Location: redirect.toString(),
      'Set-Cookie': cookie('cg_oauth_state', `${state}.${toBase64Url(textEncoder.encode(allowedOrigin))}`, request, 600, '/api/auth/callback'),
      'Cache-Control': 'no-store',
    },
  })
}

async function finishLogin(request: Request, env: Env): Promise<Response> {
  requireConfiguration(env)
  const url = new URL(request.url)
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const expectedState = cookieMap(request).get('cg_oauth_state')
  const [storedState, encodedAppOrigin] = expectedState?.split('.') ?? []
  if (!state || !storedState || !encodedAppOrigin || state !== storedState) fail(400, 'GitHub 登录验证失败，请重新开始登录。')
  const appOrigin = new TextDecoder().decode(fromBase64Url(encodedAppOrigin))
  const configuredOrigin = env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : url.origin
  if (appOrigin !== configuredOrigin) fail(400, '登录返回地址与当前 CloudGitan 配置不匹配。')
  if (!code) fail(400, url.searchParams.get('error_description') ?? 'GitHub 未返回授权码。')

  const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code }),
  })
  if (!tokenResponse.ok) fail(502, '无法完成 GitHub 授权，请稍后重试。')
  const tokenResult = await tokenResponse.json() as { access_token?: string; error_description?: string }
  if (!tokenResult.access_token) fail(401, tokenResult.error_description ?? 'GitHub 授权失败。')

  const githubResponse = await githubRequest(tokenResult.access_token, '/user')
  const profile = await githubResponse.json() as { id: number; login: string; name: string | null; avatar_url: string }
  if (!Number.isInteger(profile.id) || !profile.login) fail(502, 'GitHub 返回的账户信息不完整。')
  const adminId = await ensureBootstrap(env, profile.id)
  const encryptedToken = await encryptToken(tokenResult.access_token, env)
  const createdAt = new Date().toISOString()
  await mutateAccount(env, profile.id, (existing) => ({
    user: {
      id: profile.id,
      login: profile.login,
      name: profile.name,
      avatarUrl: profile.avatar_url,
      role: profile.id === adminId ? 'admin' : existing?.user.role ?? 'member',
      createdAt: existing?.user.createdAt ?? createdAt,
    },
    encryptedToken,
    repositories: existing?.repositories ?? [],
    files: existing?.files ?? [],
    folders: existing?.folders ?? [],
    shareLinks: existing?.shareLinks ?? [],
  }))

  const session = await signSession(profile.id, env)
  const headers = new Headers({
    Location: `${appOrigin}/`,
    'Cache-Control': 'no-store',
  })
  headers.append('Set-Cookie', cookie('cg_session', session, request, SESSION_TTL_SECONDS))
  headers.append('Set-Cookie', cookie('cg_oauth_state', '', request, 0, '/api/auth/callback'))
  return new Response(null, { status: 302, headers })
}

async function sessionUserId(request: Request, env: Env): Promise<number> {
  const id = await verifySession(cookieMap(request).get('cg_session'), env)
  if (!id) fail(401, '请先使用 GitHub 登录。')
  return id
}

function safeFilename(name: string): string {
  const filename = name.split(/[\\/]/).pop()?.normalize('NFC').trim() ?? ''
  if (!filename || filename === '.' || filename === '..' || hasControlCharacters(filename) || filename.length > 255) {
    fail(400, '文件名无效。')
  }
  return filename
}

function safeFolder(name: string): string {
  const folder = name.trim().normalize('NFC')
  if (!folder || folder.length > 100 || folder === '.' || folder === '..' || /[\\/]/.test(folder) || hasControlCharacters(folder)) {
    fail(400, '文件夹名称无效。')
  }
  return folder
}

function lookupFile(account: Account, id: string): DriveFile {
  const file = account.files.find((candidate) => candidate.id === id)
  if (!file) fail(404, '文件不存在。')
  return file
}

function activeShareLinks(account: Account, fileId: string): ShareLink[] {
  return (account.shareLinks ?? []).filter((share) =>
    share.fileId === fileId && (share.expiresAt === null || Date.parse(share.expiresAt) > Date.now()),
  )
}

async function githubRepo(token: string, owner: string, name: string): Promise<{
  private: boolean
  default_branch: string
  permissions?: { push?: boolean; admin?: boolean }
}> {
  const response = await githubRequest(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
  return response.json() as Promise<{
    private: boolean
    default_branch: string
    permissions?: { push?: boolean; admin?: boolean }
  }>
}

async function addRepository(request: Request, env: Env, userId: number, account: Account): Promise<Response> {
  const body = await request.json() as { owner?: string; name?: string; capacityGb?: number }
  const owner = body.owner?.trim()
  const name = body.name?.trim()
  if (!owner || !name || !/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(name)) {
    fail(400, '请填写有效的 GitHub 仓库所有者和名称。')
  }
  if (account.repositories.some((repo) => repo.owner.toLowerCase() === owner.toLowerCase() && repo.name.toLowerCase() === name.toLowerCase())) {
    fail(409, '该仓库已经连接。')
  }
  const token = await getGithubToken(account, env)
  const repository = await githubRepo(token, owner, name)
  if (!repository.private) fail(400, '出于隐私保护，CloudGitan 只允许连接私有仓库。')
  if (!repository.permissions?.push) fail(403, '当前 GitHub 账户没有此仓库的写入权限。')
  if (!repository.default_branch) fail(400, '请先在 GitHub 中初始化仓库并创建默认分支。')
  const requestedCapacity = Number(body.capacityGb ?? env.REPOSITORY_SOFT_LIMIT_GB ?? DEFAULT_REPOSITORY_LIMIT_GB)
  if (!Number.isFinite(requestedCapacity) || requestedCapacity < 1 || requestedCapacity > 1000) {
    fail(400, '仓库容量上限需在 1 到 1000 GB 之间。')
  }
  const newRepository: StorageRepository = {
    id: crypto.randomUUID(),
    owner,
    name,
    branch: repository.default_branch,
    capacityBytes: Math.round(requestedCapacity * 1024 ** 3),
    private: repository.private,
    addedAt: new Date().toISOString(),
  }
  const updated = await mutateAccount(env, userId, (current) => {
    if (!current) fail(401, '账户数据不存在。')
    if (current.repositories.some((repo) => repo.owner.toLowerCase() === owner.toLowerCase() && repo.name.toLowerCase() === name.toLowerCase())) {
      fail(409, '该仓库已经连接。')
    }
    return { ...current, repositories: [...current.repositories, newRepository] }
  })
  return json({ repositories: repositorySummary(updated) }, 201)
}

function repositorySummary(account: Account) {
  return account.repositories.map((repo) => {
    const usedBytes = getUsage(account, repo.id)
    return { ...repo, usedBytes, remainingBytes: Math.max(0, repo.capacityBytes - usedBytes) }
  })
}

function accountSummary(account: Account) {
  const repositories = repositorySummary(account)
  const usedBytes = account.files.reduce((sum, file) => sum + file.sizeBytes, 0)
  const capacityBytes = repositories.reduce((sum, repo) => sum + repo.capacityBytes, 0)
  return {
    user: account.user,
    repositories,
    files: account.files.slice().sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)),
    folders: account.folders,
    usedBytes,
    capacityBytes,
    remainingBytes: Math.max(0, capacityBytes - usedBytes),
  }
}

async function linkedRepositoryAccesses(
  env: Env,
  account: Account,
  userId: number,
): Promise<SharedRepositoryAccess[]> {
  const resolved = await Promise.all((account.sharedRepositories ?? []).map(async (mount) => {
    if (mount.ownerId === userId) return null
    const storedOwner = await readControlJson<Account>(env, ACCOUNT_PATH(mount.ownerId))
    if (!storedOwner) return null
    const ownerAccount = storedOwner.value
    const share = (ownerAccount.repositoryShares ?? []).find((item) =>
      item.id === mount.shareId &&
      repositoryShareIds(item).includes(mount.repositoryId) &&
      item.recipientIds.includes(userId),
    )
    const repository = ownerAccount.repositories.find((item) => item.id === mount.repositoryId)
    if (!share || !repository) return null
    return { ownerId: mount.ownerId, ownerAccount, repository, share }
  }))
  return resolved.filter((item): item is SharedRepositoryAccess => item !== null)
}

async function driveSummary(env: Env, account: Account, userId: number) {
  const own = accountSummary(account)
  const sharedAccesses = await linkedRepositoryAccesses(env, account, userId)
  const sharedRepositories = sharedAccesses.map(({ ownerId, ownerAccount, repository, share }) => ({
    ...repository,
    usedBytes: getUsage(ownerAccount, repository.id),
    remainingBytes: Math.max(0, repository.capacityBytes - getUsage(ownerAccount, repository.id)),
    sharedByUserId: ownerId,
    sharedByLogin: ownerAccount.user.login,
    sharedAccess: share.permission,
    shareId: share.id,
  }))
  const sharedFiles = sharedAccesses.flatMap(({ ownerId, ownerAccount, repository, share }) =>
    ownerAccount.files
      .filter((file) => file.repoId === repository.id)
      .map((file) => ({
        ...file,
        sharedByUserId: ownerId,
        sharedByLogin: ownerAccount.user.login,
        sharedAccess: share.permission,
      })),
  )
  return {
    ...own,
    repositories: [...own.repositories, ...sharedRepositories],
    files: [...own.files, ...sharedFiles].sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)),
    folders: Array.from(new Set([
      ...own.folders,
      ...sharedAccesses.flatMap(({ ownerAccount }) => ownerAccount.folders),
    ])),
  }
}

async function accessibleFile(
  env: Env,
  account: Account,
  userId: number,
  fileId: string,
): Promise<{ file: DriveFile; ownerId: number; ownerAccount: Account; repository: StorageRepository; permission: RepositorySharePermission | null }> {
  const ownFile = account.files.find((item) => item.id === fileId)
  if (ownFile) {
    const repository = account.repositories.find((item) => item.id === ownFile.repoId)
    if (!repository) fail(404, '文件所在仓库未连接。')
    return { file: ownFile, ownerId: userId, ownerAccount: account, repository, permission: null }
  }
  for (const access of await linkedRepositoryAccesses(env, account, userId)) {
    const file = access.ownerAccount.files.find((item) => item.id === fileId && item.repoId === access.repository.id)
    if (file) {
      return {
        file,
        ownerId: access.ownerId,
        ownerAccount: access.ownerAccount,
        repository: access.repository,
        permission: access.share.permission,
      }
    }
  }
  fail(404, '文件不存在或共享已撤销。')
}

async function uploadFile(request: Request, env: Env, userId: number, account: Account): Promise<Response> {
  const maxBytes = Number(env.MAX_FILE_BYTES) || MAX_UPLOAD_FALLBACK
  const contentLength = Number(request.headers.get('Content-Length') ?? 0)
  if (contentLength > maxBytes + 256 * 1024) fail(413, `单个文件最大支持 ${Math.floor(maxBytes / (1024 * 1024))} MiB。`)
  const form = await request.formData()
  const upload = form.get('file')
  if (!(upload instanceof File)) fail(400, '请选择要上传的文件。')
  const filename = safeFilename(upload.name)
  if (!upload.size) fail(400, '不能上传空文件。')
  if (upload.size > maxBytes) fail(413, `单个文件最大支持 ${Math.floor(maxBytes / (1024 * 1024))} MB。`)
  const folderValue = form.get('folder')
  const folder = folderValue ? safeFolder(String(folderValue)) : '我的文件'
  const requestedRepoId = form.get('repositoryId')?.toString()
  let storageAccount = account
  let storageOwnerId = userId
  let candidateRepositories = account.repositories
  let sharedAccess: SharedRepositoryAccess | undefined
  if (requestedRepoId && !account.repositories.some((repo) => repo.id === requestedRepoId)) {
    sharedAccess = (await linkedRepositoryAccesses(env, account, userId))
      .find((access) => access.repository.id === requestedRepoId)
    if (!sharedAccess) fail(404, '目标仓库不存在或共享已撤销。')
    if (sharedAccess.share.permission !== 'write') fail(403, '此共享仓库为只读权限。')
    storageAccount = sharedAccess.ownerAccount
    storageOwnerId = sharedAccess.ownerId
    candidateRepositories = [sharedAccess.repository]
  }
  const eligible = candidateRepositories
    .map((repo) => ({ repo, usedBytes: getUsage(storageAccount, repo.id) }))
    .filter(({ repo, usedBytes }) => (!requestedRepoId || repo.id === requestedRepoId) && repo.capacityBytes - usedBytes >= upload.size)
    .sort((a, b) => b.repo.capacityBytes - b.usedBytes - (a.repo.capacityBytes - a.usedBytes))
  const selected = eligible[0]?.repo
  if (!selected) {
    if (!candidateRepositories.length) fail(409, '请先连接一个 GitHub 私有仓库。')
    fail(413, '已连接仓库没有足够的 CloudGitan 配额空间，请添加仓库或选择其他仓库。')
  }

  const token = await getGithubToken(storageAccount, env)
  const id = crypto.randomUUID()
  const path = `cloudgitan/${storageOwnerId}/${id}/${filename}`
  const content = base64(new Uint8Array(await upload.arrayBuffer()))
  const endpoint = `/repos/${encodeURIComponent(selected.owner)}/${encodeURIComponent(selected.name)}/contents/${encodePath(path)}`
  const response = await githubRequest(token, endpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `CloudGitan: upload ${filename}`,
      content,
      branch: selected.branch,
    }),
  })
  const result = await response.json() as { content?: { sha?: string } }
  if (!result.content?.sha) fail(502, 'GitHub 未返回文件校验信息，无法完成上传。')
  const item: DriveFile = {
    id,
    name: filename,
    path,
    repoId: selected.id,
    sizeBytes: upload.size,
    contentType: upload.type || 'application/octet-stream',
    folder,
    starred: false,
    sha: result.content.sha,
    modifiedAt: new Date().toISOString(),
  }
  const updatedOwner = await mutateAccount(env, storageOwnerId, (current) => {
    if (!current) fail(401, '账户数据不存在。')
    if (current.files.some((file) => file.id === id)) return current
    return {
      ...current,
      folders: current.folders.includes(folder) ? current.folders : [...current.folders, folder],
      files: [item, ...current.files],
    }
  })
  const savedFile = updatedOwner.files.find((file) => file.id === id) ?? item
  return json({
    file: sharedAccess
      ? { ...savedFile, sharedByUserId: storageOwnerId, sharedByLogin: storageAccount.user.login, sharedAccess: sharedAccess.share.permission }
      : savedFile,
  }, 201)
}

async function deleteGithubFile(token: string, repository: StorageRepository, file: DriveFile): Promise<void> {
  await githubRequest(token, `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/contents/${encodePath(file.path)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `CloudGitan: delete ${file.name}`,
      sha: file.sha,
      branch: repository.branch,
    }),
  })
}

async function servePublicShare(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') fail(405, '分享链接仅支持下载文件。')
  const parts = new URL(request.url).pathname.split('/')
  const userId = Number(parts[2])
  const shareId = parts[3]
  const token = parts[4]
  if (parts.length !== 5 || !Number.isSafeInteger(userId) || !shareId || !token) fail(404, '分享链接无效或已失效。')

  const stored = await readControlJson<Account>(env, ACCOUNT_PATH(userId))
  if (!stored) fail(404, '分享链接无效或已失效。')
  const tokenHash = await hashShareToken(token)
  const share = (stored.value.shareLinks ?? []).find((item) => item.id === shareId && sameSecret(item.tokenHash, tokenHash))
  if (!share || (share.expiresAt !== null && Date.parse(share.expiresAt) <= Date.now())) {
    fail(404, '分享链接无效或已过期。')
  }
  const file = stored.value.files.find((item) => item.id === share.fileId)
  if (!file) fail(404, '分享文件不存在或已删除。')
  const repository = stored.value.repositories.find((item) => item.id === file.repoId)
  if (!repository) fail(404, '分享文件所在仓库已断开。')
  const response = await githubRequest(
    await getGithubToken(stored.value, env),
    `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/contents/${encodePath(file.path)}?ref=${encodeURIComponent(repository.branch)}`,
    { headers: { Accept: 'application/vnd.github.raw' } },
  )
  const headers = new Headers({
    'Content-Type': file.contentType,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  })
  return new Response(request.method === 'HEAD' ? null : response.body, { status: 200, headers })
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method.toUpperCase()

  if (path === '/api/health' && method === 'GET') return json({ ok: true, service: 'CloudGitan' })
  if (path === '/api/auth/login' && method === 'GET') return startLogin(request, env)
  if (path === '/api/auth/callback' && method === 'GET') return finishLogin(request, env)
  if (path === '/api/auth/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('cg_session', '', request, 0) })
  }
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request)

  if (method !== 'GET' && request.headers.get('X-CloudGitan-Request') !== '1') {
    fail(403, '请求校验失败，请刷新页面后重试。')
  }

  const userId = await sessionUserId(request, env)
  let account = await loadAccount(env, userId)

  if (path === '/api/forum' && method === 'GET') {
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) return json({ enabled: false, posts: [], reports: [], announcement: config.announcement ?? null })
    const data = (await readForumData(env, config)).value
    return json({
      enabled: true,
      posts: data.posts
        .map((post) => forumPostResponse(post, userId))
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.createdAt.localeCompare(a.createdAt)),
      reports: account.user.role === 'admin' ? data.reports.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [],
      announcement: config.announcement ?? data.announcement,
    })
  }
  if (path === '/api/forum/members' && method === 'GET') {
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) return json({ members: [] })
    const response = await githubRequest(
      env.GITHUB_CONTROL_TOKEN,
      `/repos/${encodeURIComponent(env.GITHUB_CONTROL_OWNER)}/${encodeURIComponent(env.GITHUB_CONTROL_REPO)}/contents/accounts?ref=${encodeURIComponent(env.GITHUB_CONTROL_BRANCH)}`,
    )
    const entries = await response.json() as Array<{ name: string; type: string }>
    const members = await Promise.all(entries
      .filter((entry) => entry.type === 'file' && /^\d+\.json$/.test(entry.name))
      .map(async (entry) => {
        const id = Number(entry.name.slice(0, -5))
        const stored = await readControlJson<Account>(env, ACCOUNT_PATH(id))
        if (!stored) return null
        const { user } = stored.value
        return { id: user.id, login: user.login, name: user.name, avatarUrl: user.avatarUrl, role: user.role }
      }))
    return json({ members: members.filter((member) => member !== null) })
  }
  if (path === '/api/admin/forum/config' && method === 'GET') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以设置论坛。')
    return json({ config: (await loadForumConfig(env)).value })
  }
  if (path === '/api/admin/forum/config' && method === 'PUT') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以设置论坛。')
    const body = await request.json() as { enabled?: boolean; repositoryMode?: string; owner?: string; name?: string }
    return json({ config: await updateForumConfig(env, userId, body) })
  }
  if (path === '/api/admin/forum/announcement' && method === 'PUT') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以发布公告。')
    const body = await request.json() as { title?: string; content?: string; clear?: boolean }
    let announcement: ForumAnnouncement | null = null
    if (!body.clear) {
      const title = body.title?.trim()
      const content = body.content?.trim()
      if (!title || title.length > 120) fail(400, '公告标题需为 1 到 120 个字符。')
      if (!content || content.length > 5000) fail(400, '公告内容需为 1 到 5000 个字符。')
      announcement = { title, content, updatedAt: new Date().toISOString(), updatedBy: account.user.login }
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const stored = await readControlJson<ForumConfig>(env, FORUM_CONFIG_PATH)
      const current = stored?.value ?? (await loadForumConfig(env)).value
      const nextConfig = { ...current, announcement }
      const response = await writeControlJson(env, FORUM_CONFIG_PATH, nextConfig, stored?.sha)
      if (response.ok) return json({ announcement })
      const raw = await response.text()
      if (response.status === 409 || response.status === 422) continue
      console.error('Forum announcement update failed', response.status, raw.slice(0, 500))
      fail(502, '无法保存管理员公告，请检查控制仓库写入权限。')
    }
    fail(409, '论坛设置正被其他请求更新，请重试。')
  }
  if (path === '/api/forum/posts' && method === 'POST') {
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) fail(404, '实验性论坛尚未开启。')
    const body = await request.json() as { title?: string; content?: string }
    const title = body.title?.trim()
    const content = body.content?.trim()
    if (!title || title.length > 120) fail(400, '帖子标题需为 1 到 120 个字符。')
    if (!content || content.length > 15000) fail(400, '帖子内容需为 1 到 15000 个字符。')
    const post: ForumPost = {
      id: crypto.randomUUID(),
      authorId: account.user.id,
      authorLogin: account.user.login,
      authorName: account.user.name || account.user.login,
      authorAvatarUrl: account.user.avatarUrl,
      title,
      content,
      createdAt: new Date().toISOString(),
      isPinned: false,
      replies: [],
    }
    const data = await mutateForumData(env, config, (current) => {
      if (current.posts.length >= 1000) fail(409, '论坛帖子数量已达到上限。')
      return { ...current, posts: [post, ...current.posts] }
    })
    return json({
      post: forumPostResponse(post, userId),
      posts: data.posts.map((item) => forumPostResponse(item, userId)),
    }, 201)
  }
  const forumReactionMatch = path.match(/^\/api\/forum\/posts\/([^/]+)\/reaction$/)
  if (forumReactionMatch && method === 'PUT') {
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) fail(404, '实验性论坛尚未开启。')
    const body = await request.json() as { reaction?: unknown }
    if (body.reaction !== null && body.reaction !== 'like' && body.reaction !== 'dislike') {
      fail(400, '无效的投票类型。')
    }
    const reaction = body.reaction
    const postId = decodeURIComponent(forumReactionMatch[1])
    let updatedPost: ForumPost | undefined
    await mutateForumData(env, config, (current) => {
      const post = current.posts.find((item) => item.id === postId)
      if (!post) fail(404, '帖子不存在或已删除。')
      const reactions = { ...(post.reactions ?? {}) }
      if (reaction === null) {
        delete reactions[String(userId)]
      } else {
        reactions[String(userId)] = reaction
      }
      updatedPost = { ...post, reactions }
      return {
        ...current,
        posts: current.posts.map((item) => item.id === postId ? updatedPost ?? item : item),
      }
    })
    if (!updatedPost) fail(500, '无法更新投票。')
    return json({ post: forumPostResponse(updatedPost, userId) })
  }
  const forumReplyMatch = path.match(/^\/api\/forum\/posts\/([^/]+)\/replies$/)
  if (forumReplyMatch && method === 'POST') {
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) fail(404, '实验性论坛尚未开启。')
    const postId = decodeURIComponent(forumReplyMatch[1])
    const body = await request.json() as { content?: string }
    const content = body.content?.trim()
    if (!content || content.length > 5000) fail(400, '回复内容需为 1 到 5000 个字符。')
    const reply: ForumReply = {
      id: crypto.randomUUID(),
      authorId: account.user.id,
      authorLogin: account.user.login,
      authorName: account.user.name || account.user.login,
      authorAvatarUrl: account.user.avatarUrl,
      content,
      createdAt: new Date().toISOString(),
    }
    await mutateForumData(env, config, (current) => {
      const post = current.posts.find((item) => item.id === postId)
      if (!post) fail(404, '帖子不存在或已删除。')
      const totalReplies = current.posts.reduce((count, item) => count + (item.replies?.length ?? 0), 0)
      if ((post.replies?.length ?? 0) >= 200 || totalReplies >= 5000) fail(409, '回复数量已达到上限。')
      return {
        ...current,
        posts: current.posts.map((item) => item.id === postId
          ? { ...item, replies: [...(item.replies ?? []), reply] }
          : item),
      }
    })
    return json({ reply }, 201)
  }
  const forumReportMatch = path.match(/^\/api\/forum\/posts\/([^/]+)\/reports$/)
  if (forumReportMatch && method === 'POST') {
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) fail(404, '实验性论坛尚未开启。')
    const postId = decodeURIComponent(forumReportMatch[1])
    const body = await request.json() as { reason?: string }
    const reason = body.reason?.trim()
    if (!reason || reason.length > 1000) fail(400, '举报原因需为 1 到 1000 个字符。')
    await mutateForumData(env, config, (current) => {
      const post = current.posts.find((item) => item.id === postId)
      if (!post) fail(404, '帖子不存在或已删除。')
      if (current.reports.some((report) => report.postId === postId && report.reporterId === userId)) {
        fail(409, '你已举报过这篇帖子。')
      }
      if (current.reports.length >= 5000) fail(409, '待处理举报数量已达到上限。')
      return {
        ...current,
        reports: [...current.reports, {
          id: crypto.randomUUID(),
          postId,
          postTitle: post.title,
          reporterId: account.user.id,
          reporterLogin: account.user.login,
          reason,
          createdAt: new Date().toISOString(),
        }],
      }
    })
    return json({ reported: true }, 201)
  }
  const adminForumReplyMatch = path.match(/^\/api\/admin\/forum\/posts\/([^/]+)\/replies\/([^/]+)$/)
  if (adminForumReplyMatch && method === 'DELETE') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以删除回复。')
    const config = (await loadForumConfig(env)).value
    const postId = decodeURIComponent(adminForumReplyMatch[1])
    const replyId = decodeURIComponent(adminForumReplyMatch[2])
    await mutateForumData(env, config, (current) => ({
      ...current,
      posts: current.posts.map((post) => post.id === postId
        ? { ...post, replies: (post.replies ?? []).filter((reply) => reply.id !== replyId) }
        : post),
    }))
    return json({ ok: true })
  }
  const adminForumPinMatch = path.match(/^\/api\/admin\/forum\/posts\/([^/]+)\/pin$/)
  if (adminForumPinMatch && method === 'PATCH') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以置顶帖子。')
    const config = (await loadForumConfig(env)).value
    if (!config.enabled) fail(404, '实验性论坛尚未开启。')
    const body = await request.json() as { pinned?: boolean }
    if (typeof body.pinned !== 'boolean') fail(400, '请指定帖子置顶状态。')
    const postId = decodeURIComponent(adminForumPinMatch[1])
    let updatedPost: ForumPost | undefined
    await mutateForumData(env, config, (current) => {
      const post = current.posts.find((item) => item.id === postId)
      if (!post) fail(404, '帖子不存在或已删除。')
      updatedPost = { ...post, isPinned: body.pinned }
      return { ...current, posts: current.posts.map((item) => item.id === postId ? updatedPost ?? item : item) }
    })
    if (!updatedPost) fail(500, '无法更新帖子置顶状态。')
    return json({ post: forumPostResponse(updatedPost, userId) })
  }
  const adminForumPostMatch = path.match(/^\/api\/admin\/forum\/posts\/([^/]+)$/)
  if (adminForumPostMatch && method === 'DELETE') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以删除帖子。')
    const config = (await loadForumConfig(env)).value
    const postId = decodeURIComponent(adminForumPostMatch[1])
    const data = await mutateForumData(env, config, (current) => ({
      ...current,
      posts: current.posts.filter((post) => post.id !== postId),
      reports: current.reports.filter((report) => report.postId !== postId),
    }))
    return json({ posts: data.posts.map((post) => forumPostResponse(post, userId)), reports: data.reports })
  }
  const adminForumReportMatch = path.match(/^\/api\/admin\/forum\/reports\/([^/]+)$/)
  if (adminForumReportMatch && method === 'DELETE') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以处理举报。')
    const config = (await loadForumConfig(env)).value
    const reportId = decodeURIComponent(adminForumReportMatch[1])
    const data = await mutateForumData(env, config, (current) => ({
      ...current,
      reports: current.reports.filter((report) => report.id !== reportId),
    }))
    return json({ reports: data.reports })
  }

  if (path === '/api/me' && method === 'GET') {
    await githubRequest(await getGithubToken(account, env), '/user')
    return json(await driveSummary(env, account, userId))
  }
  if (path === '/api/repos' && method === 'GET') return json({ repositories: repositorySummary(account) })
  if (path === '/api/repos' && method === 'POST') return addRepository(request, env, userId, account)
  const repositorySharesMatch = path.match(/^\/api\/repos\/([^/]+)\/shares(?:\/([^/]+))?$/)
  if (repositorySharesMatch) {
    const repositoryId = decodeURIComponent(repositorySharesMatch[1])
    const repository = account.repositories.find((item) => item.id === repositoryId)
    if (!repository) fail(404, '只能共享自己连接的仓库。')
    if (!repositorySharesMatch[2] && method === 'GET') {
      return json({
        shares: (account.repositoryShares ?? [])
          .filter((share) => repositoryShareIds(share).includes(repositoryId))
          .map((share) => ({
            id: share.id,
            permission: share.permission,
            createdAt: share.createdAt,
            expiresAt: share.expiresAt,
            recipientCount: share.recipientIds.length,
            repositoryNames: repositoryShareIds(share)
              .map((id) => account.repositories.find((item) => item.id === id)?.name)
              .filter((name): name is string => Boolean(name)),
          })),
      })
    }
    if (!repositorySharesMatch[2] && method === 'POST') {
      const body = await request.json() as { permission?: unknown; repositoryIds?: unknown }
      if (body.permission !== 'read' && body.permission !== 'write') fail(400, '请选择只读或读写权限。')
      const repositoryIds = Array.isArray(body.repositoryIds) && body.repositoryIds.every((id) => typeof id === 'string')
        ? Array.from(new Set(body.repositoryIds))
        : [repositoryId]
      if (
        repositoryIds.length < 1 ||
        repositoryIds.length > 20 ||
        !repositoryIds.includes(repositoryId) ||
        repositoryIds.some((id) => !account.repositories.some((item) => item.id === id))
      ) fail(400, '请选择 1 到 20 个自己连接的仓库。')
      const token = newShareToken()
      const code = `CG-${userId}-${token}`
      const now = new Date()
      const share: RepositoryShare = {
        id: crypto.randomUUID(),
        repositoryIds,
        codeHash: await hashShareToken(code),
        permission: body.permission,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
        recipientIds: [],
      }
      const updated = await mutateAccount(env, userId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        if (repositoryIds.some((id) => !current.repositories.some((item) => item.id === id))) {
          fail(409, '仓库列表已变化，请刷新后重试。')
        }
        const activeShares = (current.repositoryShares ?? []).filter((item) => Date.parse(item.expiresAt) > Date.now())
        if (activeShares.length >= 50) fail(409, '当前最多保留 50 个未过期的分享码。')
        return { ...current, repositoryShares: [...(current.repositoryShares ?? []), share] }
      })
      return json({
        share: {
          id: share.id,
          permission: share.permission,
          createdAt: share.createdAt,
          expiresAt: share.expiresAt,
          recipientCount: 0,
          repositoryNames: repositoryIds
            .map((id) => account.repositories.find((item) => item.id === id)?.name)
            .filter((name): name is string => Boolean(name)),
        },
        code,
        shares: (updated.repositoryShares ?? [])
          .filter((item) => repositoryShareIds(item).includes(repositoryId))
          .map((item) => ({
            id: item.id,
            permission: item.permission,
            createdAt: item.createdAt,
            expiresAt: item.expiresAt,
            recipientCount: item.recipientIds.length,
            repositoryNames: repositoryShareIds(item)
              .map((id) => updated.repositories.find((repo) => repo.id === id)?.name)
              .filter((name): name is string => Boolean(name)),
          })),
      }, 201)
    }
    if (repositorySharesMatch[2] && method === 'DELETE') {
      const shareId = decodeURIComponent(repositorySharesMatch[2])
      account = await mutateAccount(env, userId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        return {
          ...current,
          repositoryShares: (current.repositoryShares ?? []).filter((share) =>
            !repositoryShareIds(share).includes(repositoryId) || share.id !== shareId,
          ),
        }
      })
      return json({
        ok: true,
        shares: (account.repositoryShares ?? [])
          .filter((item) => repositoryShareIds(item).includes(repositoryId))
          .map((item) => ({
            id: item.id,
            permission: item.permission,
            createdAt: item.createdAt,
            expiresAt: item.expiresAt,
            recipientCount: item.recipientIds.length,
            repositoryNames: repositoryShareIds(item)
              .map((id) => account.repositories.find((repo) => repo.id === id)?.name)
              .filter((name): name is string => Boolean(name)),
          })),
      })
    }
  }
  if (path === '/api/shared-repositories' && method === 'POST') {
    const body = await request.json() as { code?: string }
    const code = body.code?.trim() ?? ''
    const match = code.match(/^CG-(\d+)-([A-Za-z0-9_-]{32,})$/)
    if (!match) fail(400, '分享码格式无效。')
    const ownerId = Number(match[1])
    if (!Number.isSafeInteger(ownerId) || ownerId === userId) fail(400, '不能链接自己的分享仓库。')
    const storedOwner = await readControlJson<Account>(env, ACCOUNT_PATH(ownerId))
    const tokenHash = await hashShareToken(code)
    const share = storedOwner?.value.repositoryShares?.find((item) =>
      sameSecret(item.codeHash, tokenHash) && Date.parse(item.expiresAt) > Date.now(),
    )
    const repositoryIds = share
      ? repositoryShareIds(share).filter((id) => storedOwner?.value.repositories.some((repo) => repo.id === id))
      : []
    if (!storedOwner || !share || repositoryIds.length === 0) {
      fail(404, '分享码无效或已过期。')
    }
    await mutateAccount(env, ownerId, (current) => {
      if (!current) fail(404, '分享码无效或已过期。')
      const currentShare = (current.repositoryShares ?? []).find((item) => item.id === share.id)
      if (!currentShare || Date.parse(currentShare.expiresAt) <= Date.now()) fail(404, '分享码无效或已过期。')
      if (!repositoryShareIds(currentShare).some((id) => repositoryIds.includes(id))) fail(404, '分享码无效或已过期。')
      if (currentShare.recipientIds.includes(userId)) return current
      if (currentShare.recipientIds.length >= 100) fail(409, '此分享码已达到 100 位好友的链接上限。')
      return {
        ...current,
        repositoryShares: (current.repositoryShares ?? []).map((item) => item.id === share.id
          ? { ...item, recipientIds: [...item.recipientIds, userId] }
          : item),
      }
    })
    account = await mutateAccount(env, userId, (current) => {
      if (!current) fail(401, '账户数据不存在。')
      const currentMounts = current.sharedRepositories ?? []
      const desiredMounts = repositoryIds.map((repositoryId) => ({
        ownerId,
        repositoryId,
        shareId: share.id,
        linkedAt: new Date().toISOString(),
      }))
      if (repositoryIds.every((repositoryId) => currentMounts.some((mount) =>
        mount.ownerId === ownerId && mount.repositoryId === repositoryId && mount.shareId === share.id,
      ))) return current
      return {
        ...current,
        sharedRepositories: [
          ...currentMounts.filter((mount) =>
            mount.ownerId !== ownerId || !repositoryIds.includes(mount.repositoryId),
          ),
          ...desiredMounts,
        ],
      }
    })
    return json(await driveSummary(env, account, userId), 201)
  }
  const unlinkSharedRepositoryMatch = path.match(/^\/api\/shared-repositories\/(\d+)\/([^/]+)\/([^/]+)$/)
  if (unlinkSharedRepositoryMatch && method === 'DELETE') {
    const ownerId = Number(unlinkSharedRepositoryMatch[1])
    const repositoryId = decodeURIComponent(unlinkSharedRepositoryMatch[2])
    const shareId = decodeURIComponent(unlinkSharedRepositoryMatch[3])
    account = await mutateAccount(env, userId, (current) => {
      if (!current) fail(401, '账户数据不存在。')
      return {
        ...current,
        sharedRepositories: (current.sharedRepositories ?? []).filter((mount) =>
          mount.ownerId !== ownerId || mount.shareId !== shareId || mount.repositoryId !== repositoryId,
        ),
      }
    })
    return json(await driveSummary(env, account, userId))
  }
  if (path === '/api/files' && method === 'GET') {
    const query = url.searchParams.get('q')?.trim().toLowerCase()
    const folder = url.searchParams.get('folder')
    const starred = url.searchParams.get('starred') === 'true'
    const snapshot = await driveSummary(env, account, userId)
    const files = snapshot.files.filter((file) =>
      (!query || file.name.toLowerCase().includes(query)) &&
      (!folder || file.folder === folder) &&
      (!starred || file.starred),
    )
    return json({ files })
  }
  if (path === '/api/files' && method === 'POST') return uploadFile(request, env, userId, account)
  if (path === '/api/folders' && method === 'POST') {
    const body = await request.json() as { name?: string }
    const name = safeFolder(body.name ?? '')
    account = await mutateAccount(env, userId, (current) => {
      if (!current) fail(401, '账户数据不存在。')
      if (current.folders.includes(name)) fail(409, '该文件夹已经存在。')
      return { ...current, folders: [...current.folders, name] }
    })
    return json({ folders: account.folders }, 201)
  }
  if (path.startsWith('/api/folders/') && method === 'DELETE') {
    const name = safeFolder(decodeURIComponent(path.slice('/api/folders/'.length)))
    if (account.files.some((file) => file.folder === name)) fail(409, '文件夹内还有文件，请先移动或删除文件。')
    account = await mutateAccount(env, userId, (current) => {
      if (!current) fail(401, '账户数据不存在。')
      return { ...current, folders: current.folders.filter((folder) => folder !== name) }
    })
    return json({ folders: account.folders })
  }
  if (path.startsWith('/api/repos/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/repos/'.length))
    if (account.files.some((file) => file.repoId === id)) fail(409, '仓库中还有文件，请先删除或迁移文件。')
    account = await mutateAccount(env, userId, (current) => {
      if (!current) fail(401, '账户数据不存在。')
      return {
        ...current,
        repositories: current.repositories.filter((repo) => repo.id !== id),
        repositoryShares: (current.repositoryShares ?? []).flatMap((share) => {
          const repositoryIds = repositoryShareIds(share).filter((repositoryId) => repositoryId !== id)
          return repositoryIds.length ? [{ ...share, repositoryIds, repositoryId: undefined }] : []
        }),
      }
    })
    return json({ repositories: repositorySummary(account) })
  }
  const sharesMatch = path.match(/^\/api\/files\/([^/]+)\/shares(?:\/([^/]+))?$/)
  if (sharesMatch) {
    const fileId = decodeURIComponent(sharesMatch[1])
    lookupFile(account, fileId)
    if (!sharesMatch[2] && method === 'GET') {
      return json({
        shares: activeShareLinks(account, fileId).map(({ id, createdAt, expiresAt }) => ({ id, createdAt, expiresAt })),
      })
    }
    if (!sharesMatch[2] && method === 'POST') {
      const body = await request.json() as { expiresInDays?: number | null }
      const expiresInDays = body.expiresInDays === undefined ? 7 : body.expiresInDays
      if (expiresInDays !== null && expiresInDays !== 1 && expiresInDays !== 7 && expiresInDays !== 30) {
        fail(400, '分享链接有效期只能选择 1、7、30 天或永久有效。')
      }
      const now = new Date()
      const token = newShareToken()
      const share: ShareLink = {
        id: crypto.randomUUID(),
        fileId,
        tokenHash: await hashShareToken(token),
        createdAt: now.toISOString(),
        expiresAt: expiresInDays === null ? null : new Date(now.getTime() + expiresInDays * 86_400_000).toISOString(),
      }
      const updated = await mutateAccount(env, userId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        const existingShares = current.shareLinks ?? []
        const activeCount = activeShareLinks(current, fileId).length
        if (activeCount >= 20) fail(409, '此文件最多同时保留 20 个有效分享链接。')
        return {
          ...current,
          shareLinks: [...existingShares.filter((item) => item.expiresAt === null || Date.parse(item.expiresAt) > Date.now()), share],
        }
      })
      const shareUrl = new URL(`/s/${userId}/${share.id}/${token}`, url.origin).toString()
      return json({
        share: { id: share.id, createdAt: share.createdAt, expiresAt: share.expiresAt },
        url: shareUrl,
        shares: activeShareLinks(updated, fileId).map(({ id, createdAt, expiresAt }) => ({ id, createdAt, expiresAt })),
      }, 201)
    }
    if (sharesMatch[2] && method === 'DELETE') {
      const shareId = decodeURIComponent(sharesMatch[2])
      account = await mutateAccount(env, userId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        return {
          ...current,
          shareLinks: (current.shareLinks ?? []).filter((share) => share.fileId !== fileId || share.id !== shareId),
        }
      })
      return json({
        shares: activeShareLinks(account, fileId).map(({ id, createdAt, expiresAt }) => ({ id, createdAt, expiresAt })),
      })
    }
  }
  const fileMatch = path.match(/^\/api\/files\/([^/]+)(?:\/(content|star))?$/)
  if (fileMatch) {
    const fileId = decodeURIComponent(fileMatch[1])
    const action = fileMatch[2]
    const access = await accessibleFile(env, account, userId, fileId)
    const { file, ownerId, ownerAccount, repository, permission } = access
    if (action === 'content' && method === 'GET') {
      const token = await getGithubToken(ownerAccount, env)
      const response = await githubRequest(token, `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/contents/${encodePath(file.path)}?ref=${encodeURIComponent(repository.branch)}`, {
        headers: { Accept: 'application/vnd.github.raw' },
      })
      const headers = new Headers({
        'Content-Type': file.contentType,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      return new Response(response.body, { status: 200, headers })
    }
    if (action === 'star' && method === 'POST') {
      if (permission === 'read') fail(403, '此共享仓库为只读权限。')
      await mutateAccount(env, ownerId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        return { ...current, files: current.files.map((item) => item.id === fileId ? { ...item, starred: !item.starred } : item) }
      })
      return json({ files: (await driveSummary(env, await loadAccount(env, userId), userId)).files })
    }
    if (!action && method === 'PATCH') {
      if (permission === 'read') fail(403, '此共享仓库为只读权限。')
      const body = await request.json() as { folder?: string }
      const folder = safeFolder(body.folder ?? '')
      await mutateAccount(env, ownerId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        if (!current.folders.includes(folder)) fail(404, '目标文件夹不存在。')
        return {
          ...current,
          files: current.files.map((item) => item.id === fileId ? { ...item, folder, modifiedAt: new Date().toISOString() } : item),
        }
      })
      return json({ files: (await driveSummary(env, await loadAccount(env, userId), userId)).files })
    }
    if (!action && method === 'DELETE') {
      if (permission === 'read') fail(403, '此共享仓库为只读权限。')
      await deleteGithubFile(await getGithubToken(ownerAccount, env), repository, file)
      await mutateAccount(env, ownerId, (current) => {
        if (!current) fail(401, '账户数据不存在。')
        return {
          ...current,
          files: current.files.filter((item) => item.id !== fileId),
          shareLinks: (current.shareLinks ?? []).filter((share) => share.fileId !== fileId),
        }
      })
      return json({ files: (await driveSummary(env, await loadAccount(env, userId), userId)).files })
    }
  }

  if (path === '/api/admin/users' && method === 'GET') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以管理账户。')
    const response = await githubRequest(env.GITHUB_CONTROL_TOKEN, `/repos/${encodeURIComponent(env.GITHUB_CONTROL_OWNER)}/${encodeURIComponent(env.GITHUB_CONTROL_REPO)}/contents/accounts?ref=${encodeURIComponent(env.GITHUB_CONTROL_BRANCH)}`)
    const entries = await response.json() as Array<{ name: string; type: string }>
    const accounts = await Promise.all(entries.filter((entry) => entry.type === 'file' && entry.name.endsWith('.json')).map(async (entry) => {
      const id = Number(entry.name.slice(0, -5))
      const stored = await readControlJson<Account>(env, ACCOUNT_PATH(id))
      if (!stored) return null
      return { ...stored.value.user, repositories: stored.value.repositories.length, files: stored.value.files.length }
    }))
    return json({ users: accounts.filter(Boolean) })
  }
  const roleMatch = path.match(/^\/api\/admin\/users\/(\d+)$/)
  if (roleMatch && method === 'PATCH') {
    if (account.user.role !== 'admin') fail(403, '只有管理员可以管理账户。')
    const targetId = Number(roleMatch[1])
    const body = await request.json() as { role?: Role }
    if (body.role !== 'admin' && body.role !== 'member') fail(400, '无效的账户角色。')
    const bootstrap = await readControlJson<BootstrapRecord>(env, BOOTSTRAP_PATH)
    if (bootstrap?.value.adminId === targetId && body.role !== 'admin') fail(400, '首位管理员不能被降级。')
    const target = await mutateAccount(env, targetId, (current) => {
      if (!current) fail(404, '账户不存在。')
      return { ...current, user: { ...current.user, role: body.role! } }
    })
    return json({ user: target.user })
  }

  fail(404, '未找到此 API。')
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const path = new URL(request.url).pathname
      if (path.startsWith('/s/')) return await servePublicShare(request, env)
      if (path.startsWith('/api/')) return await api(request, env)
      return await env.ASSETS.fetch(request)
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status)
      console.error('Unhandled CloudGitan Worker error', error)
      return json({ error: '服务器处理请求时发生错误，请稍后重试。' }, 500)
    }
  },
}
