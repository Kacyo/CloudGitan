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

export async function uploadFile(file: File, folder: string, repositoryId?: string): Promise<DriveFile> {
  const body = new FormData()
  body.set('file', file)
  body.set('folder', folder)
  if (repositoryId) body.set('repositoryId', repositoryId)
  const result = await request<{ file: DriveFile }>('/api/files', { method: 'POST', body })
  return result.file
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
