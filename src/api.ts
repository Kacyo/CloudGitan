export type UserRole = 'admin' | 'member'

export interface CloudUser {
  id: number
  login: string
  name: string | null
  avatarUrl: string
  role: UserRole
  createdAt: string
}

export interface StorageRepository {
  id: string
  owner: string
  name: string
  branch: string
  capacityBytes: number
  usedBytes: number
  remainingBytes: number
  private: boolean
  addedAt: string
  sharedByUserId?: number
  sharedByLogin?: string
  sharedAccess?: SharedRepositoryPermission
  shareId?: string
}

export type SharedRepositoryPermission = 'read' | 'write'

export interface RepositoryShare {
  id: string
  permission: SharedRepositoryPermission
  createdAt: string
  expiresAt: string
  recipientCount: number
  repositoryNames: string[]
}

export interface DriveFile {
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
  sharedAccess?: SharedRepositoryPermission
}

export interface DriveSnapshot {
  user: CloudUser
  repositories: StorageRepository[]
  files: DriveFile[]
  folders: string[]
  usedBytes: number
  capacityBytes: number
  remainingBytes: number
}

export interface AdminUser extends CloudUser {
  repositories: number
  files: number
}

export interface ShareLink {
  id: string
  createdAt: string
  expiresAt: string | null
}

export interface ForumConfig {
  enabled: boolean
  repositoryMode: 'control' | 'separate'
  owner: string
  name: string
  branch: string
  announcement?: ForumAnnouncement | null
}

export interface ForumPost {
  id: string
  authorId: number
  authorLogin: string
  authorName: string
  authorAvatarUrl: string
  title: string
  content: string
  createdAt: string
  isPinned: boolean
  likeCount: number
  dislikeCount: number
  myReaction: ForumReaction | null
  replies: ForumReply[]
}

export type ForumReaction = 'like' | 'dislike'

export interface ForumMember {
  id: number
  login: string
  name: string | null
  avatarUrl: string
  role: UserRole
}

export interface ForumReply {
  id: string
  authorId: number
  authorLogin: string
  authorName: string
  authorAvatarUrl: string
  content: string
  createdAt: string
}

export interface ForumReport {
  id: string
  postId: string
  postTitle: string
  reporterId: number
  reporterLogin: string
  reason: string
  createdAt: string
}

export interface ForumAnnouncement {
  title: string
  content: string
  updatedAt: string
  updatedBy: string
}

export interface ForumSnapshot {
  enabled: boolean
  posts: ForumPost[]
  reports: ForumReport[]
  announcement: ForumAnnouncement | null
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const method = (init.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-CloudGitan-Request', '1')
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const response = await fetch(path, { ...init, headers, credentials: 'same-origin' })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new ApiError(body?.error ?? `请求失败（${response.status}）`, response.status)
  }
  return response.json() as Promise<T>
}

export function getDrive(): Promise<DriveSnapshot> {
  return request('/api/me')
}

export function addRepository(owner: string, name: string, capacityGb: number): Promise<{ repositories: StorageRepository[] }> {
  return request('/api/repos', {
    method: 'POST',
    body: JSON.stringify({ owner, name, capacityGb }),
  })
}

export function removeRepository(id: string): Promise<{ repositories: StorageRepository[] }> {
  return request(`/api/repos/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function getRepositoryShares(repositoryId: string): Promise<{ shares: RepositoryShare[] }> {
  return request(`/api/repos/${encodeURIComponent(repositoryId)}/shares`)
}

export function createRepositoryShare(
  repositoryId: string,
  repositoryIds: string[],
  permission: SharedRepositoryPermission,
): Promise<{ code: string; share: RepositoryShare; shares: RepositoryShare[] }> {
  return request(`/api/repos/${encodeURIComponent(repositoryId)}/shares`, {
    method: 'POST',
    body: JSON.stringify({ permission, repositoryIds }),
  })
}

export function revokeRepositoryShare(repositoryId: string, shareId: string): Promise<{ ok: boolean; shares: RepositoryShare[] }> {
  return request(`/api/repos/${encodeURIComponent(repositoryId)}/shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' })
}

export function redeemSharedRepository(code: string): Promise<DriveSnapshot> {
  return request('/api/shared-repositories', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
}

export function unlinkSharedRepository(ownerId: number, repositoryId: string, shareId: string): Promise<DriveSnapshot> {
  return request(`/api/shared-repositories/${ownerId}/${encodeURIComponent(repositoryId)}/${encodeURIComponent(shareId)}`, { method: 'DELETE' })
}

export function uploadFile(
  file: File,
  folder: string,
  repositoryId?: string,
  onProgress?: (progress: number) => void,
): Promise<DriveFile> {
  const body = new FormData()
  body.set('file', file)
  body.set('folder', folder)
  if (repositoryId) body.set('repositoryId', repositoryId)

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/files')
    xhr.withCredentials = true
    xhr.setRequestHeader('X-CloudGitan-Request', '1')
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    })
    xhr.upload.addEventListener('load', () => onProgress?.(1))
    xhr.addEventListener('load', () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let message = `请求失败（${xhr.status}）`
        if (xhr.status === 503) message = 'GitHub 保存服务暂时不可用，请稍后重试。'
        if (xhr.status === 413) message = '文件超过上传大小限制，请选择更小的文件。'
        try {
          const response = JSON.parse(xhr.responseText) as { error?: string }
          message = response.error ?? message
        } catch {
          // Keep the HTTP status message when the server response isn't JSON.
        }
        reject(new ApiError(message, xhr.status))
        return
      }

      try {
        const response = JSON.parse(xhr.responseText) as { file: DriveFile }
        resolve(response.file)
      } catch {
        reject(new Error('服务器返回了无法识别的上传结果。'))
      }
    })
    xhr.addEventListener('error', () => reject(new Error('网络连接失败，文件未能上传。')))
    xhr.addEventListener('abort', () => reject(new Error('文件上传已取消。')))
    xhr.send(body)
  })
}

export function createFolder(name: string): Promise<{ folders: string[] }> {
  return request('/api/folders', { method: 'POST', body: JSON.stringify({ name }) })
}

export function removeFolder(name: string): Promise<{ folders: string[] }> {
  return request(`/api/folders/${encodeURIComponent(name)}`, { method: 'DELETE' })
}

export function toggleStar(id: string): Promise<{ files: DriveFile[] }> {
  return request(`/api/files/${encodeURIComponent(id)}/star`, { method: 'POST' })
}

export function moveFile(id: string, folder: string): Promise<{ files: DriveFile[] }> {
  return request(`/api/files/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ folder }),
  })
}

export function deleteFile(id: string): Promise<{ files: DriveFile[] }> {
  return request(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function downloadUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/content`
}

export function getShares(fileId: string): Promise<{ shares: ShareLink[] }> {
  return request(`/api/files/${encodeURIComponent(fileId)}/shares`)
}

export function createShare(fileId: string, expiresInDays: number | null): Promise<{ share: ShareLink; url: string; shares: ShareLink[] }> {
  return request(`/api/files/${encodeURIComponent(fileId)}/shares`, {
    method: 'POST',
    body: JSON.stringify({ expiresInDays }),
  })
}

export function revokeShare(fileId: string, shareId: string): Promise<{ shares: ShareLink[] }> {
  return request(`/api/files/${encodeURIComponent(fileId)}/shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' })
}

export function logout(): Promise<{ ok: boolean }> {
  return request('/api/auth/logout', { method: 'POST' })
}

export function adminUsers(): Promise<{ users: AdminUser[] }> {
  return request('/api/admin/users')
}

export function updateUserRole(id: number, role: UserRole): Promise<{ user: CloudUser }> {
  return request(`/api/admin/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  })
}

export function getForum(): Promise<ForumSnapshot> {
  return request('/api/forum')
}

export function getForumMembers(): Promise<{ members: ForumMember[] }> {
  return request('/api/forum/members')
}

export function getForumConfig(): Promise<{ config: ForumConfig }> {
  return request('/api/admin/forum/config')
}

export function updateForumConfig(config: Pick<ForumConfig, 'enabled' | 'repositoryMode' | 'owner' | 'name'>): Promise<{ config: ForumConfig }> {
  return request('/api/admin/forum/config', {
    method: 'PUT',
    body: JSON.stringify(config),
  })
}

export function createForumPost(title: string, content: string): Promise<{ post: ForumPost; posts: ForumPost[] }> {
  return request('/api/forum/posts', {
    method: 'POST',
    body: JSON.stringify({ title, content }),
  })
}

export function createForumReply(postId: string, content: string): Promise<{ reply: ForumReply }> {
  return request(`/api/forum/posts/${encodeURIComponent(postId)}/replies`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  })
}

export function setForumPostReaction(postId: string, reaction: ForumReaction | null): Promise<{ post: ForumPost }> {
  return request(`/api/forum/posts/${encodeURIComponent(postId)}/reaction`, {
    method: 'PUT',
    body: JSON.stringify({ reaction }),
  })
}

export function setForumPostPinned(postId: string, pinned: boolean): Promise<{ post: ForumPost }> {
  return request(`/api/admin/forum/posts/${encodeURIComponent(postId)}/pin`, {
    method: 'PATCH',
    body: JSON.stringify({ pinned }),
  })
}

export function reportForumPost(postId: string, reason: string): Promise<{ reported: boolean }> {
  return request(`/api/forum/posts/${encodeURIComponent(postId)}/reports`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export function deleteForumPost(postId: string): Promise<{ posts: ForumPost[]; reports: ForumReport[] }> {
  return request(`/api/admin/forum/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' })
}

export function deleteForumReply(postId: string, replyId: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/forum/posts/${encodeURIComponent(postId)}/replies/${encodeURIComponent(replyId)}`, { method: 'DELETE' })
}

export function deleteForumReport(reportId: string): Promise<{ reports: ForumReport[] }> {
  return request(`/api/admin/forum/reports/${encodeURIComponent(reportId)}`, { method: 'DELETE' })
}

export function updateForumAnnouncement(value: { title?: string; content?: string; clear?: boolean }): Promise<{ announcement: ForumAnnouncement | null }> {
  return request('/api/admin/forum/announcement', {
    method: 'PUT',
    body: JSON.stringify(value),
  })
}
