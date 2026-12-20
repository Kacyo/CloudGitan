import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent, type FormEvent, type ReactNode } from 'react'
import { Button, Card, Dropdown, Input, Label, ListBox, Modal, ProgressBar, Select } from '@heroui/react'
import {
  Archive,
  ArrowDown,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleX,
  Clock3,
  Cloud,
  Copy,
  KeyRound,
  Download,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Flag,
  Folder,
  FolderPlus,
  GitBranch,
  HardDrive,
  LayoutGrid,
  ListTodo,
  LoaderCircle,
  ListFilter,
  LogOut,
  Megaphone,
  MessageSquare,
  Pin,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  ThumbsDown,
  ThumbsUp,
  Upload,
  Users,
  X,
} from 'lucide-react'
import {
  addRepository as apiAddRepository,
  adminUsers,
  ApiError,
  createRepositoryShare,
  createFolder as apiCreateFolder,
  createForumPost,
  createForumReply,
  createShare,
  deleteForumPost,
  deleteForumReport,
  deleteForumReply,
  deleteFile,
  downloadUrl,
  getForum,
  getForumConfig,
  getForumMembers,
  getDrive,
  getRepositoryShares,
  getShares,
  logout,
  moveFile,
  removeFolder,
  removeRepository,
  redeemSharedRepository,
  revokeRepositoryShare,
  revokeShare,
  reportForumPost,
  setForumPostPinned,
  setForumPostReaction,
  toggleStar,
  unlinkSharedRepository,
  updateForumAnnouncement,
  updateForumConfig,
  updateUserRole,
  uploadFile,
  type AdminUser,
  type CloudUser,
  type DriveFile,
  type DriveSnapshot,
  type ForumConfig,
  type ForumMember,
  type ForumPost,
  type ForumReaction,
  type ForumReply,
  type ForumReport,
  type ForumSnapshot,
  type RepositoryShare,
  type ShareLink,
  type SharedRepositoryPermission,
  type StorageRepository,
  type UserRole,
} from './api'
import './App.css'

type FileKind = 'document' | 'spreadsheet' | 'image' | 'archive'
type UploadTaskStatus = 'queued' | 'uploading' | 'saving' | 'completed' | 'failed'

interface UploadTask {
  id: number
  name: string
  size: number
  progress: number
  status: UploadTaskStatus
  error?: string
}

const navigation = [
  { label: '全部文件', icon: LayoutGrid },
  { label: '最近使用', icon: Archive },
  { label: '已加星标', icon: Star },
]

const ui = {
  iconButton: 'h-9 w-9 p-0',
  badge: 'inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600',
  input: 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900',
  muted: 'text-sm text-slate-500',
}

const MAX_FILE_UPLOAD_BYTES = 100 * 1024 * 1024

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`
}

function fileKind(file: DriveFile): FileKind {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (['jpg', 'jpeg', 'png', 'svg', 'webp', 'gif', 'avif'].includes(extension)) return 'image'
  if (['xls', 'xlsx', 'csv', 'ods'].includes(extension)) return 'spreadsheet'
  if (['zip', 'rar', '7z', 'gz', 'tar'].includes(extension)) return 'archive'
  return 'document'
}

function relativeTime(value: string) {
  const date = new Date(value)
  const elapsed = Math.max(0, Date.now() - date.getTime())
  if (elapsed < 60_000) return '刚刚'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} 小时前`
  if (elapsed < 604_800_000) return `${Math.floor(elapsed / 86_400_000)} 天前`
  return date.toLocaleDateString('zh-CN')
}

function FileIcon({ file }: { file: DriveFile }) {
  const kind = fileKind(file)
  const Icon = kind === 'spreadsheet' ? FileSpreadsheet : kind === 'image' ? FileImage : kind === 'archive' ? Archive : FileText
  return <Icon size={19} strokeWidth={1.8} />
}

function ForumTextarea({
  value,
  onChange,
  members,
  label,
  placeholder,
  rows,
  maxLength,
}: {
  value: string
  onChange: (value: string) => void
  members: ForumMember[]
  label: string
  placeholder: string
  rows: number
  maxLength: number
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null)
  const suggestions = mentionQuery
    ? members.filter((member) => `${member.login} ${member.name ?? ''}`.toLowerCase().includes(mentionQuery.query.toLowerCase())).slice(0, 5)
    : []

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value
    const cursor = event.currentTarget.selectionStart
    const beforeCursor = nextValue.slice(0, cursor)
    const atIndex = beforeCursor.lastIndexOf('@')
    if (atIndex >= 0 && (atIndex === 0 || !/[A-Za-z0-9_-]/.test(beforeCursor[atIndex - 1]))) {
      const query = beforeCursor.slice(atIndex + 1)
      setMentionQuery(/^[A-Za-z0-9-]*$/.test(query) ? { start: atIndex, query } : null)
    } else {
      setMentionQuery(null)
    }
    onChange(nextValue)
  }

  const insertMention = (member: ForumMember) => {
    const input = inputRef.current
    if (!mentionQuery || !input) return
    const end = input.selectionStart
    const insertion = `@${member.login} `
    const nextValue = `${value.slice(0, mentionQuery.start)}${insertion}${value.slice(end)}`
    const cursor = mentionQuery.start + insertion.length
    onChange(nextValue)
    setMentionQuery(null)
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(cursor, cursor)
    })
  }

  return (
    <div className="forum-mention-field">
      <textarea
        ref={inputRef}
        className="forum-textarea"
        aria-label={label}
        required
        maxLength={maxLength}
        rows={rows}
        value={value}
        onChange={handleChange}
        onBlur={() => window.setTimeout(() => setMentionQuery(null), 120)}
        placeholder={placeholder}
      />
      {suggestions.length > 0 && (
        <div className="forum-mention-suggestions" role="listbox" aria-label="提及用户">
          {suggestions.map((member) => (
            <button
              className="forum-mention-option"
              key={member.id}
              type="button"
              role="option"
              aria-selected="false"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertMention(member)}
            >
              <span className="forum-mention-avatar">{member.avatarUrl ? <img src={member.avatarUrl} alt="" /> : member.login[0]?.toUpperCase()}</span>
              <span><strong>{member.name || member.login}</strong><small>@{member.login}</small></span>
              {member.role === 'admin' && <span className="forum-admin-badge">管理员</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function renderForumContent(content: string): ReactNode[] {
  const parts: ReactNode[] = []
  const pattern = /(^|[\s([{])@([A-Za-z0-9-]+)/g
  let lastIndex = 0
  for (const match of content.matchAll(pattern)) {
    const matchStart = match.index ?? 0
    const mentionStart = matchStart + match[1].length
    if (mentionStart > lastIndex) parts.push(content.slice(lastIndex, mentionStart))
    const login = match[2]
    parts.push(<a className="forum-mention-link" href={`https://github.com/${encodeURIComponent(login)}`} key={`${mentionStart}-${login}`} rel="noreferrer" target="_blank">@{login}</a>)
    lastIndex = mentionStart + login.length + 1
  }
  if (lastIndex < content.length) parts.push(content.slice(lastIndex))
  return parts
}

function App() {
  const [user, setUser] = useState<CloudUser | null>(null)
  const [files, setFiles] = useState<DriveFile[]>([])
  const [folders, setFolders] = useState<string[]>([])
  const [repositories, setRepositories] = useState<StorageRepository[]>([])
  const [usedBytes, setUsedBytes] = useState(0)
  const [capacityBytes, setCapacityBytes] = useState(0)
  const [remainingBytes, setRemainingBytes] = useState(0)
  const [authStatus, setAuthStatus] = useState<'loading' | 'signed-out' | 'ready' | 'error'>('loading')
  const [pageError, setPageError] = useState('')
  const [activeNav, setActiveNav] = useState('全部文件')
  const [activeFolder, setActiveFolder] = useState('全部文件')
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<'repository' | 'folder' | 'users' | 'settings' | 'share' | 'repository-share' | 'repository-link' | 'forum-admin' | 'forum-compose' | null>(null)
  const [capacityAlertDismissed, setCapacityAlertDismissed] = useState(false)
  const [toast, setToast] = useState('')
  const [repoName, setRepoName] = useState('')
  const [repoOwner, setRepoOwner] = useState('')
  const [repoCapacity, setRepoCapacity] = useState(50)
  const [folderName, setFolderName] = useState('')
  const [pending, setPending] = useState(false)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [sortByName, setSortByName] = useState(false)
  const [shareTarget, setShareTarget] = useState<DriveFile | null>(null)
  const [shares, setShares] = useState<ShareLink[]>([])
  const [shareUrl, setShareUrl] = useState('')
  const [shareExpiryDays, setShareExpiryDays] = useState<number | null>(7)
  const [shareRepository, setShareRepository] = useState<StorageRepository | null>(null)
  const [repositoryShareLinks, setRepositoryShareLinks] = useState<RepositoryShare[]>([])
  const [repositoryShareCode, setRepositoryShareCode] = useState('')
  const [repositorySharePermission, setRepositorySharePermission] = useState<SharedRepositoryPermission>('read')
  const [selectedShareRepositoryIds, setSelectedShareRepositoryIds] = useState<string[]>([])
  const [redeemCode, setRedeemCode] = useState('')
  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([])
  const [uploadTasksCollapsed, setUploadTasksCollapsed] = useState(false)
  const [forum, setForum] = useState<ForumSnapshot>({ enabled: false, posts: [], reports: [], announcement: null })
  const [forumMembers, setForumMembers] = useState<ForumMember[]>([])
  const [reactingPostIds, setReactingPostIds] = useState<string[]>([])
  const [forumError, setForumError] = useState('')
  const [forumConfig, setForumConfig] = useState<ForumConfig>({ enabled: false, repositoryMode: 'control', owner: '', name: '', branch: '' })
  const [forumPostTitle, setForumPostTitle] = useState('')
  const [forumPostContent, setForumPostContent] = useState('')
  const [replyingToPostId, setReplyingToPostId] = useState<string | null>(null)
  const [forumReplyContent, setForumReplyContent] = useState('')
  const [announcementTitle, setAnnouncementTitle] = useState('')
  const [announcementContent, setAnnouncementContent] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const uploadRepositoryId = useRef<string | undefined>(undefined)
  const uploadTaskId = useRef(0)

  const displayName = user?.name || user?.login || 'GitHub 用户'
  const avatarInitial = (user?.login?.[0] ?? 'G').toUpperCase()
  const capacityGb = capacityBytes / 1024 ** 3
  const remainingGb = remainingBytes / 1024 ** 3
  const needsRepository = repositories.length > 0 && remainingBytes <= 5 * 1024 ** 3
  const hasOwnedRepository = repositories.some((repository) => repository.sharedByUserId === undefined)

  const applySnapshot = useCallback((snapshot: DriveSnapshot) => {
    setUser(snapshot.user)
    setRepositories(snapshot.repositories)
    setFiles(snapshot.files)
    setFolders(snapshot.folders)
    setUsedBytes(snapshot.usedBytes)
    setCapacityBytes(snapshot.capacityBytes)
    setRemainingBytes(snapshot.remainingBytes)
    setAuthStatus('ready')
    setPageError('')
  }, [])

  const refreshDrive = useCallback(async () => {
    applySnapshot(await getDrive())
  }, [applySnapshot])

  useEffect(() => {
    let active = true
    getDrive().then((snapshot) => {
      if (active) applySnapshot(snapshot)
    }).catch((error: unknown) => {
      if (!active) return
      if (error instanceof ApiError && error.status === 401) {
        setPageError(error.message)
        setAuthStatus('signed-out')
        return
      }
      setPageError(error instanceof Error ? error.message : '无法连接 CloudGitan 服务。')
      setAuthStatus('error')
    })
    return () => { active = false }
  }, [applySnapshot])

  useEffect(() => {
    if (authStatus !== 'ready') return
    getForum().then((snapshot) => {
      setForum(snapshot)
      if (!snapshot.enabled) {
        setForumMembers([])
        setForumError('')
        return
      }
      getForumMembers().then(({ members }) => {
        setForumMembers(members)
        setForumError('')
      }).catch((error: unknown) => {
        setForumError(error instanceof Error ? error.message : '无法读取论坛成员。')
      })
    }).catch((error: unknown) => {
      setForumError(error instanceof Error ? error.message : '无法读取论坛内容。')
    })
  }, [authStatus])

  const visibleFiles = useMemo(() => {
    let result = files
    if (activeNav === '已加星标') result = result.filter((file) => file.starred)
    if (activeNav === '最近使用') result = result.slice().sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
    if (activeFolder !== '全部文件' && !navigation.some((item) => item.label === activeFolder)) {
      result = result.filter((file) => file.folder === activeFolder)
    }
    if (search.trim()) result = result.filter((file) => file.name.toLowerCase().includes(search.trim().toLowerCase()))
    return result.slice().sort((a, b) => sortByName ? a.name.localeCompare(b.name) : b.modifiedAt.localeCompare(a.modifiedAt))
  }, [activeFolder, activeNav, files, search, sortByName])

  const notify = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2800)
  }

  const selectNavigation = (label: string) => {
    setActiveNav(label)
    setActiveFolder(label)
  }

  const refreshForum = async () => {
    try {
      const snapshot = await getForum()
      setForum(snapshot)
      if (snapshot.enabled) {
        const { members } = await getForumMembers()
        setForumMembers(members)
      } else {
        setForumMembers([])
      }
      setForumError('')
    } catch (error) {
      setForumError(error instanceof Error ? error.message : '无法读取论坛内容。')
    }
  }

  const openForumAdmin = async () => {
    setPending(true)
    try {
      const configResult = await getForumConfig()
      setForumConfig(configResult.config)
      setAnnouncementTitle(configResult.config.announcement?.title ?? '')
      setAnnouncementContent(configResult.config.announcement?.content ?? '')
      try {
        const forumResult = await getForum()
        setForum(forumResult)
        setForumError('')
      } catch (error) {
        setForumError(error instanceof Error ? error.message : '无法读取论坛内容。')
      }
      setModal('forum-admin')
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法读取论坛设置。')
    } finally {
      setPending(false)
    }
  }

  const saveForumConfig = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPending(true)
    try {
      const result = await updateForumConfig({
        enabled: forumConfig.enabled,
        repositoryMode: forumConfig.repositoryMode,
        owner: forumConfig.owner,
        name: forumConfig.name,
      })
      setForumConfig(result.config)
      await refreshForum()
      if (!result.config.enabled && activeNav === '论坛') {
        setActiveNav('全部文件')
        setActiveFolder('全部文件')
      }
      notify(result.config.enabled ? '论坛设置已保存' : '实验性论坛已关闭')
    } catch (error) {
      notify(error instanceof Error ? error.message : '保存论坛设置失败。')
    } finally {
      setPending(false)
    }
  }

  const publishAnnouncement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPending(true)
    try {
      const result = await updateForumAnnouncement({ title: announcementTitle, content: announcementContent })
      setForum((current) => ({ ...current, announcement: result.announcement }))
      notify('公告已发布')
    } catch (error) {
      notify(error instanceof Error ? error.message : '发布公告失败。')
    } finally {
      setPending(false)
    }
  }

  const clearAnnouncement = async () => {
    setPending(true)
    try {
      await updateForumAnnouncement({ clear: true })
      setForum((current) => ({ ...current, announcement: null }))
      setAnnouncementTitle('')
      setAnnouncementContent('')
      notify('公告已撤下')
    } catch (error) {
      notify(error instanceof Error ? error.message : '撤下公告失败。')
    } finally {
      setPending(false)
    }
  }

  const submitForumPost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPending(true)
    try {
      await createForumPost(forumPostTitle, forumPostContent)
      setForumPostTitle('')
      setForumPostContent('')
      setModal(null)
      await refreshForum()
      notify('帖子已发布')
    } catch (error) {
      notify(error instanceof Error ? error.message : '发布帖子失败。')
    } finally {
      setPending(false)
    }
  }

  const submitForumReply = async (event: FormEvent<HTMLFormElement>, postId: string) => {
    event.preventDefault()
    setPending(true)
    try {
      const { reply } = await createForumReply(postId, forumReplyContent)
      setForum((current) => ({
        ...current,
        posts: current.posts.map((post) => post.id === postId
          ? { ...post, replies: [...post.replies, reply] }
          : post),
      }))
      setForumReplyContent('')
      setReplyingToPostId(null)
      notify('回复已发布')
    } catch (error) {
      notify(error instanceof Error ? error.message : '发布回复失败。')
    } finally {
      setPending(false)
    }
  }

  const removeForumReply = async (postId: string, reply: ForumReply) => {
    if (!window.confirm('删除这条回复？')) return
    try {
      await deleteForumReply(postId, reply.id)
      setForum((current) => ({
        ...current,
        posts: current.posts.map((post) => post.id === postId
          ? { ...post, replies: post.replies.filter((item) => item.id !== reply.id) }
          : post),
      }))
      notify('回复已删除')
    } catch (error) {
      notify(error instanceof Error ? error.message : '删除回复失败。')
    }
  }

  const reportPost = async (post: ForumPost) => {
    const reason = window.prompt(`举报帖子“${post.title}”的原因：`)
    if (!reason?.trim()) return
    try {
      await reportForumPost(post.id, reason.trim())
      await refreshForum()
      notify('举报已提交，管理员会尽快处理')
    } catch (error) {
      notify(error instanceof Error ? error.message : '提交举报失败。')
    }
  }

  const removeForumPost = async (post: ForumPost) => {
    if (!window.confirm(`删除帖子“${post.title}”？相关举报也会一并移除。`)) return
    try {
      await deleteForumPost(post.id)
      await refreshForum()
      notify('帖子已删除')
    } catch (error) {
      notify(error instanceof Error ? error.message : '删除帖子失败。')
    }
  }

  const toggleForumPostPin = async (post: ForumPost) => {
    try {
      const { post: updatedPost } = await setForumPostPinned(post.id, !post.isPinned)
      setForum((current) => ({
        ...current,
        posts: current.posts
          .map((item) => item.id === updatedPost.id ? updatedPost : item)
          .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.createdAt.localeCompare(a.createdAt)),
      }))
      notify(updatedPost.isPinned ? '帖子已置顶' : '已取消置顶')
    } catch (error) {
      notify(error instanceof Error ? error.message : '更新置顶状态失败。')
    }
  }

  const reactToForumPost = async (post: ForumPost, reaction: ForumReaction | null) => {
    if (reactingPostIds.includes(post.id)) return
    setReactingPostIds((current) => [...current, post.id])
    try {
      const { post: updatedPost } = await setForumPostReaction(post.id, reaction)
      setForum((current) => ({
        ...current,
        posts: current.posts.map((item) => item.id === updatedPost.id ? updatedPost : item),
      }))
    } catch (error) {
      notify(error instanceof Error ? error.message : '提交投票失败。')
    } finally {
      setReactingPostIds((current) => current.filter((id) => id !== post.id))
    }
  }

  const dismissForumReport = async (report: ForumReport) => {
    try {
      await deleteForumReport(report.id)
      await refreshForum()
      notify('举报已处理')
    } catch (error) {
      notify(error instanceof Error ? error.message : '处理举报失败。')
    }
  }

  const isForumAdmin = (memberId: number) => user?.id === memberId
    ? user.role === 'admin'
    : forumMembers.some((member) => member.id === memberId && member.role === 'admin')

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    if (!selected.length) return
    const tasks = selected.map((file) => ({
      id: ++uploadTaskId.current,
      name: file.name,
      size: file.size,
      progress: 0,
      status: 'queued' as const,
    }))
    const folder = activeFolder === '全部文件' || navigation.some((item) => item.label === activeFolder) ? '我的文件' : activeFolder
    setUploadTasks((current) => [...tasks, ...current])
    setUploadTasksCollapsed(false)
    setPending(true)
    let uploaded = 0
    let failed = 0
    try {
      for (const [index, file] of selected.entries()) {
        const taskId = tasks[index].id
        if (file.size === 0) {
          failed += 1
          setUploadTasks((current) => current.map((task) => task.id === taskId
            ? { ...task, status: 'failed', error: '不能上传空文件。' }
            : task))
          continue
        }
        if (file.size > MAX_FILE_UPLOAD_BYTES) {
          failed += 1
          setUploadTasks((current) => current.map((task) => task.id === taskId
            ? { ...task, status: 'failed', error: '单文件上限为 100 MiB。超过 100 MiB 请使用 Git LFS。' }
            : task))
          continue
        }
        setUploadTasks((current) => current.map((task) => task.id === taskId ? { ...task, status: 'uploading' } : task))
        try {
          await uploadFile(file, folder, uploadRepositoryId.current, (progress) => {
            setUploadTasks((current) => current.map((task) => task.id === taskId
              ? { ...task, progress: Math.min(95, Math.floor(progress * 95)), status: progress >= 1 ? 'saving' : 'uploading' }
              : task))
          })
          uploaded += 1
          setUploadTasks((current) => current.map((task) => task.id === taskId
            ? { ...task, progress: 100, status: 'completed', error: undefined }
            : task))
        } catch (error) {
          failed += 1
          setUploadTasks((current) => current.map((task) => task.id === taskId
            ? { ...task, status: 'failed', error: error instanceof Error ? error.message : '上传失败，请稍后重试。' }
            : task))
          if (error instanceof ApiError && error.status === 401) {
            await signOut()
          }
        }
      }
      if (uploaded > 0) {
        try {
          await refreshDrive()
        } catch (error) {
          notify(error instanceof Error ? `上传完成，但刷新文件列表失败：${error.message}` : '上传完成，但刷新文件列表失败。')
          return
        }
      }
      if (failed > 0) notify(`上传完成：${uploaded} 个成功，${failed} 个失败`)
      else notify(`已将 ${uploaded} 个文件上传到 GitHub`)
    } finally {
      setPending(false)
      uploadRepositoryId.current = undefined
      event.target.value = ''
    }
  }

  const addRepository = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPending(true)
    try {
      await apiAddRepository(repoOwner, repoName, repoCapacity)
      await refreshDrive()
      setRepoName('')
      setRepoOwner('')
      setModal(null)
      notify('GitHub 私有仓库已连接')
    } catch (error) {
      notify(error instanceof Error ? error.message : '连接仓库失败。')
    } finally {
      setPending(false)
    }
  }

  const createFolder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!folderName.trim()) return
    setPending(true)
    try {
      await apiCreateFolder(folderName)
      await refreshDrive()
      setActiveFolder(folderName.trim())
      setActiveNav('全部文件')
      setFolderName('')
      setModal(null)
      notify('文件夹已创建')
    } catch (error) {
      notify(error instanceof Error ? error.message : '创建文件夹失败。')
    } finally {
      setPending(false)
    }
  }

  const showFile = (file: DriveFile) => {
    window.location.assign(downloadUrl(file.id))
  }

  const progress = capacityBytes ? Math.min((usedBytes / capacityBytes) * 100, 100) : 0

  const runFileAction = async (action: () => Promise<unknown>, message: string) => {
    setPending(true)
    try {
      await action()
      await refreshDrive()
      notify(message)
    } catch (error) {
      notify(error instanceof Error ? error.message : '操作失败。')
    } finally {
      setPending(false)
    }
  }

  const signOut = async () => {
    try {
      await logout()
      setUser(null)
      setAuthStatus('signed-out')
    } catch (error) {
      notify(error instanceof Error ? error.message : '退出登录失败。')
    }
  }

  const loadAdminUsers = async () => {
    try {
      const result = await adminUsers()
      setUsers(result.users)
      setModal('users')
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法读取账户列表。')
    }
  }

  const changeUserRole = async (target: AdminUser, role: UserRole) => {
    setPending(true)
    try {
      await updateUserRole(target.id, role)
      setUsers((current) => current.map((item) => item.id === target.id ? { ...item, role } : item))
      notify(`已更新 @${target.login} 的账户角色`)
    } catch (error) {
      notify(error instanceof Error ? error.message : '更新账户角色失败。')
    } finally {
      setPending(false)
    }
  }

  const deleteFolderByName = async (name: string) => {
    if (!window.confirm(`删除空文件夹“${name}”？`)) return
    try {
      await removeFolder(name)
      await refreshDrive()
      if (activeFolder === name) {
        setActiveFolder('全部文件')
        setActiveNav('全部文件')
      }
      notify('文件夹已删除')
    } catch (error) {
      notify(error instanceof Error ? error.message : '删除文件夹失败。')
    }
  }

  const deleteRepositoryById = async (repository: StorageRepository) => {
    if (repository.sharedByUserId !== undefined) {
      const ownerId = repository.sharedByUserId
      const shareId = repository.shareId
      if (!shareId || !window.confirm(`取消链接 ${repository.owner}/${repository.name}？`)) return
      await runFileAction(() => unlinkSharedRepository(ownerId, repository.id, shareId), '已取消共享仓库链接')
      return
    }
    if (!window.confirm(`断开仓库 ${repository.owner}/${repository.name}？仓库中的文件必须先删除或迁移。`)) return
    await runFileAction(() => removeRepository(repository.id), '仓库已断开')
  }

  const openRepositoryShareDialog = async (repository: StorageRepository) => {
    setShareRepository(repository)
    setRepositoryShareCode('')
    setRepositorySharePermission('read')
    setSelectedShareRepositoryIds([repository.id])
    setModal('repository-share')
    setPending(true)
    try {
      setRepositoryShareLinks((await getRepositoryShares(repository.id)).shares)
    } catch (error) {
      setModal(null)
      notify(error instanceof Error ? error.message : '无法读取仓库共享设置。')
    } finally {
      setPending(false)
    }
  }

  const createRepositoryShareCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!shareRepository) return
    setPending(true)
    try {
      const result = await createRepositoryShare(shareRepository.id, selectedShareRepositoryIds, repositorySharePermission)
      setRepositoryShareCode(result.code)
      setRepositoryShareLinks(result.shares)
      try {
        await navigator.clipboard.writeText(result.code)
        notify('分享码已生成并复制')
      } catch {
        notify('分享码已生成，请复制下方代码')
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '生成分享码失败。')
    } finally {
      setPending(false)
    }
  }

  const revokeRepositoryShareCode = async (share: RepositoryShare) => {
    if (!shareRepository || !window.confirm('撤销此共享？已链接的朋友也会立即失去访问权限。')) return
    setPending(true)
    try {
      const result = await revokeRepositoryShare(shareRepository.id, share.id)
      setRepositoryShareLinks(result.shares)
      setRepositoryShareCode('')
      notify('仓库共享已撤销')
    } catch (error) {
      notify(error instanceof Error ? error.message : '撤销共享失败。')
    } finally {
      setPending(false)
    }
  }

  const redeemRepositoryShareCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPending(true)
    try {
      applySnapshot(await redeemSharedRepository(redeemCode))
      setRedeemCode('')
      setModal(null)
      notify('共享仓库已链接')
    } catch (error) {
      notify(error instanceof Error ? error.message : '链接共享仓库失败。')
    } finally {
      setPending(false)
    }
  }

  const deleteDriveFile = async (file: DriveFile) => {
    if (!window.confirm(`永久删除“${file.name}”？此操作会同时从 GitHub 仓库删除文件。`)) return
    await runFileAction(() => deleteFile(file.id), '文件已从 GitHub 删除')
  }

  const moveDriveFile = async (file: DriveFile) => {
    const target = window.prompt(`将“${file.name}”移动到哪个文件夹？\n${folders.join('、')}`, file.folder)
    if (!target || target === file.folder) return
    await runFileAction(() => moveFile(file.id, target), '文件夹位置已更新')
  }

  const openShareDialog = async (file: DriveFile) => {
    setShareTarget(file)
    setShareUrl('')
    setShares([])
    setShareExpiryDays(7)
    setModal('share')
    setPending(true)
    try {
      setShares((await getShares(file.id)).shares)
    } catch (error) {
      setModal(null)
      notify(error instanceof Error ? error.message : '无法读取分享链接。')
    } finally {
      setPending(false)
    }
  }

  const makeShareLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!shareTarget) return
    setPending(true)
    try {
      const result = await createShare(shareTarget.id, shareExpiryDays)
      setShareUrl(result.url)
      setShares(result.shares)
      try {
        await navigator.clipboard.writeText(result.url)
        notify('分享链接已生成并复制')
      } catch {
        notify('分享链接已生成，请在下方手动复制')
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '创建分享链接失败。')
    } finally {
      setPending(false)
    }
  }

  const copyShareLink = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      notify('分享链接已复制')
    } catch {
      notify('无法访问剪贴板，请手动选择并复制链接')
    }
  }

  const revokeShareLink = async (share: ShareLink) => {
    if (!shareTarget) return
    setPending(true)
    try {
      const result = await revokeShare(shareTarget.id, share.id)
      setShares(result.shares)
      notify('分享链接已撤销')
    } catch (error) {
      notify(error instanceof Error ? error.message : '撤销分享链接失败。')
    } finally {
      setPending(false)
    }
  }

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInput.current?.focus()
      }
    }
    window.addEventListener('keydown', handleSearchShortcut)
    return () => window.removeEventListener('keydown', handleSearchShortcut)
  }, [])

  if (authStatus === 'loading') {
    return <div className="auth-screen bg-slate-50"><Card className="auth-card p-8"><span className="brand-mark grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-white"><Cloud size={21} /></span><h1 className="mt-4 text-xl font-semibold text-slate-900">正在连接 CloudGitan</h1><p className={`${ui.muted} mt-2`}>正在验证 GitHub 授权并读取文件索引…</p></Card></div>
  }

  if (authStatus === 'signed-out' || authStatus === 'error') {
    return (
      <div className="auth-screen bg-slate-50">
        <Card className="auth-card p-8">
          <span className="brand-mark auth-brand grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-white"><Cloud size={21} /></span>
          <div className="brand-line text-xl font-semibold text-slate-900">cloud<span className="text-blue-600">gitan</span><small className="ml-2 rounded-full bg-blue-50 px-2 py-1 text-[10px] font-semibold tracking-wide text-blue-700">BETA</small></div>
          <h1 className="mt-5 text-2xl font-semibold text-slate-900">{authStatus === 'signed-out' ? pageError.includes('GitHub 授权已失效') ? 'GitHub 授权已过期' : '你的文件，由你掌控' : '无法连接 CloudGitan'}</h1>
          <p className={`${ui.muted} mt-2`}>{authStatus === 'signed-out' ? pageError || '使用 GitHub 安全登录。你的第一个账户将成为管理员，之后的账户默认为成员。' : pageError}</p>
          {authStatus === 'error' && <Button variant="ghost" className="auth-retry" type="button" onPress={() => { setAuthStatus('loading'); refreshDrive().catch((error: unknown) => { setPageError(error instanceof Error ? error.message : '服务连接失败。'); setAuthStatus('error') }) }}>重试连接</Button>}
          <a className="auth-login inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-slate-700" href="/api/auth/login"><GitBranch size={18} />使用 GitHub 登录</a>
          <div className="auth-security text-xs text-slate-500"><ShieldCheck size={15} />授权仅由 Cloudflare Worker 安全处理</div>
        </Card>
        <span className="auth-footer text-xs text-slate-500">CloudGitan · Cloudflare Workers + GitHub 私有仓库</span>
      </div>
    )
  }

  return (
    <div className="app-shell bg-slate-50 text-slate-700">
      <aside className="sidebar border-r border-slate-200 bg-white">
        <a className="brand" href="#" aria-label="CloudGitan 首页" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-white"><Cloud size={21} strokeWidth={2.2} /></span>
          <span className="font-semibold text-slate-900">cloud<span className="text-blue-600">gitan</span></span>
          <span className="brand-beta rounded-full bg-blue-50 px-2 py-1 text-[10px] font-semibold tracking-wide text-blue-700">BETA</span>
        </a>

        <Button variant="outline" className="workspace-switch" type="button" onPress={() => setModal('settings')}>
          {user?.avatarUrl ? <img className="workspace-avatar rounded-full avatar-image" src={user.avatarUrl} alt="" /> : <span className="workspace-avatar rounded-full bg-slate-100 font-semibold text-slate-600">{avatarInitial}</span>}
          <span className="workspace-copy text-left"><strong className="text-sm text-slate-800">{displayName}</strong><small className="text-xs text-slate-500">GitHub 个人空间</small></span>
          <ChevronDown size={16} />
        </Button>

        <Button variant="primary" className="upload-button" type="button" isDisabled={pending || !hasOwnedRepository} onPress={() => { uploadRepositoryId.current = undefined; fileInput.current?.click() }}>
          <Upload size={17} /><span>上传文件</span><Plus size={16} className="upload-plus" />
        </Button>
        <input ref={fileInput} className="sr-only" type="file" multiple title="每个文件最大 100 MiB" onChange={handleUpload} />

        <div className="nav-section-label text-xs font-semibold uppercase tracking-wide text-slate-400">工作空间</div>
        <nav className="main-nav" aria-label="主导航">
          {navigation.map(({ label, icon: Icon }) => (
            <Button key={label} type="button" variant={activeNav === label ? 'secondary' : 'ghost'} className="nav-item" onPress={() => selectNavigation(label)}>
              <Icon size={17} strokeWidth={1.8} /> <span>{label}</span>
              {label === '已加星标' && <span className={`${ui.badge} nav-count`}>{files.filter((file) => file.starred).length}</span>}
            </Button>
          ))}
          {forum.enabled && (
            <Button type="button" variant={activeNav === '论坛' ? 'secondary' : 'ghost'} className="nav-item" onPress={() => { setActiveNav('论坛'); setActiveFolder('论坛'); void refreshForum() }}>
              <MessageSquare size={17} strokeWidth={1.8} /><span>实验性论坛</span>
            </Button>
          )}
        </nav>

        <div className="sidebar-divider" />
        <div className="folder-heading">
          <span className="nav-section-label text-xs font-semibold uppercase tracking-wide text-slate-400">我的文件夹</span>
          <Button variant="ghost" isIconOnly className={ui.iconButton} type="button" aria-label="创建文件夹" onPress={() => setModal('folder')}><Plus size={16} /></Button>
        </div>
        <nav className="folder-nav" aria-label="文件夹">
          {folders.map((folder, index) => (
            <div className="folder-nav-row" key={folder}>
              <Button className="nav-item" variant={activeFolder === folder ? 'secondary' : 'ghost'} type="button" onPress={() => { setActiveFolder(folder); setActiveNav('全部文件') }}>
                <Folder size={16} strokeWidth={1.8} className={`folder-icon folder-${index % 3}`} /><span>{folder}</span>
              </Button>
              <Button variant="ghost" isIconOnly className={`${ui.iconButton} folder-more`} type="button" aria-label={`删除文件夹 ${folder}`} onPress={() => deleteFolderByName(folder)}><MoreHorizontal size={16} /></Button>
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-storage">
            <div className="storage-heading text-sm font-medium text-slate-700"><HardDrive size={16} /><span>存储空间</span><Button variant="ghost" isIconOnly className={ui.iconButton} type="button" aria-label="存储空间详情" onPress={() => notify(`还剩 ${remainingGb.toFixed(1)} GB 可用`)}><ArrowUpRight size={14} /></Button></div>
            <ProgressBar aria-label="总存储使用情况" className="storage-track" value={progress}><ProgressBar.Track className="h-1.5 overflow-hidden rounded-full bg-slate-100"><ProgressBar.Fill className="rounded-full bg-slate-900 transition-[width]" /></ProgressBar.Track></ProgressBar>
            <div className="storage-caption text-xs text-slate-500"><span>{formatBytes(usedBytes)} 已使用</span><span>{capacityGb} GB</span></div>
          </div>
          <Button variant="ghost" className="nav-item settings-link" type="button" onPress={() => setModal('settings')}><Settings size={17} />设置</Button>
          <div className="profile-row">
            {user?.avatarUrl ? <img className="profile-avatar rounded-full avatar-image" src={user.avatarUrl} alt="" /> : <span className="profile-avatar rounded-full bg-slate-100 font-semibold text-slate-600">{avatarInitial}</span>}
            <span className="profile-copy"><strong className="text-sm text-slate-800">{displayName}</strong><small className="text-xs text-slate-500">{user?.role === 'admin' ? '管理员' : '成员'}</small></span>
            <Button variant="ghost" isIconOnly className={ui.iconButton} type="button" aria-label="退出登录" onPress={signOut}><LogOut size={17} /></Button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar border-b border-slate-200 bg-white/90 backdrop-blur">
          <div className="breadcrumb text-sm"><span className="text-slate-500">我的空间</span><ChevronRight size={15} className="text-slate-400" /><strong className="text-slate-800">{activeFolder}</strong></div>
          <div className="topbar-actions">
            <label className="search-box rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500">
              <Search size={17} />
              <Input className="search-input bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" ref={searchInput} aria-label="搜索文件" value={search} onChange={(event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value)} placeholder="搜索文件..." />
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-400">⌘ K</kbd>
            </label>
            <Button variant="ghost" isIconOnly className={`${ui.iconButton} icon-button notification-button`} type="button" aria-label="存储通知" onPress={() => needsRepository ? setCapacityAlertDismissed(false) : notify(`还剩 ${remainingGb.toFixed(1)} GB 可用`)}><Bell size={18} />{needsRepository && <i />}</Button>
            <Button variant="ghost" isIconOnly className="top-avatar avatar-button overflow-hidden rounded-full p-0" type="button" aria-label="账户设置" onPress={() => setModal('settings')}>{user?.avatarUrl ? <img className="h-full w-full object-cover" src={user.avatarUrl} alt="" /> : <span className="grid h-full w-full place-items-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">{avatarInitial}</span>}</Button>
          </div>
        </header>

        <div className="content">
          {activeNav === '论坛' ? (
            <section className="forum-page">
              <div className="welcome-row">
                <div>
                  <div className="eyebrow text-xs font-medium uppercase tracking-wide text-blue-700"><span className="eyebrow-dot" />CloudGitan · 实验性功能</div>
                  <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">社区论坛</h1>
                  <p className="welcome-subtitle mt-1 text-sm text-slate-500">交流想法与使用经验，请友善发言。</p>
                </div>
                <Button variant="outline" type="button" onPress={() => void refreshForum()}>刷新</Button>
              </div>
              {forumError && <Card className="mb-4 border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{forumError}</Card>}
              {forum.announcement && (
                <Card className="forum-announcement mb-4 border border-blue-200 bg-blue-50 p-4">
                  <div className="flex items-center gap-2 text-blue-800"><Megaphone size={18} /><strong>{forum.announcement.title}</strong></div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-blue-900">{forum.announcement.content}</p>
                  <small className="mt-2 block text-xs text-blue-700">管理员公告 · {relativeTime(forum.announcement.updatedAt)}</small>
                </Card>
              )}
              <Button
                className="forum-compose-fab"
                variant="primary"
                type="button"
                onPress={() => {
                  setForumPostTitle('')
                  setForumPostContent('')
                  setModal('forum-compose')
                }}
              >
                <Plus size={18} />发布新帖子
              </Button>
              {user?.role === 'admin' && forum.reports.length > 0 && (
                <Card className="forum-reports mb-5 p-4">
                  <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900"><Flag size={17} />待处理举报 · {forum.reports.length}</h2>
                  <div className="grid gap-2">
                    {forum.reports.map((report) => (
                      <article className="forum-report rounded-lg border border-amber-200 bg-amber-50 p-3" key={report.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-sm text-slate-800">{report.postTitle}</strong>
                          <Button variant="ghost" type="button" onPress={() => dismissForumReport(report)}>标记已处理</Button>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{report.reason}</p>
                        <small className="mt-1 block text-xs text-slate-500">举报人 @{report.reporterLogin} · {relativeTime(report.createdAt)}</small>
                      </article>
                    ))}
                  </div>
                </Card>
              )}
              <div className="forum-post-list">
                {forum.posts.map((post) => (
                  <Card className="forum-post p-4" key={post.id}>
                    <div className="forum-post-author">
                      {post.authorAvatarUrl
                        ? <img src={post.authorAvatarUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
                        : <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">{post.authorLogin[0]?.toUpperCase()}</span>}
                      <div className="min-w-0 flex-1">
                        <strong className="forum-author-name text-sm text-slate-800">{post.authorName}{isForumAdmin(post.authorId) && <span className="forum-admin-badge">管理员</span>}</strong>
                        <small className="text-xs text-slate-500">@{post.authorLogin} · {relativeTime(post.createdAt)}</small>
                      </div>
                      {user?.role === 'admin'
                        ? <div className="flex items-center gap-1">
                          <Button variant="ghost" type="button" onPress={() => void toggleForumPostPin(post)}><Pin size={15} />{post.isPinned ? '取消置顶' : '置顶'}</Button>
                          <Button variant="ghost" type="button" onPress={() => void removeForumPost(post)}><Trash2 size={15} />删除</Button>
                        </div>
                        : <Button variant="ghost" type="button" onPress={() => void reportPost(post)}><Flag size={15} />举报</Button>}
                    </div>
                    <h3 className="mt-3 flex items-center gap-2 text-base font-semibold text-slate-900">{post.isPinned && <span className="forum-pinned-badge"><Pin size={13} />置顶</span>}{post.title}</h3>
                    <p className="forum-post-content mt-2 whitespace-pre-wrap text-sm text-slate-700">{renderForumContent(post.content)}</p>
                    <div className="forum-reaction-controls" aria-label="帖子投票">
                      <Button
                        className={`forum-reaction-button${post.myReaction === 'like' ? ' is-selected' : ''}`}
                        variant="ghost"
                        type="button"
                        aria-label={`点赞，当前 ${post.likeCount}`}
                        aria-pressed={post.myReaction === 'like'}
                        isDisabled={reactingPostIds.includes(post.id)}
                        onPress={() => void reactToForumPost(post, post.myReaction === 'like' ? null : 'like')}
                      >
                        <ThumbsUp size={16} /><span>赞</span><span>{post.likeCount}</span>
                      </Button>
                      <Button
                        className={`forum-reaction-button${post.myReaction === 'dislike' ? ' is-selected' : ''}`}
                        variant="ghost"
                        type="button"
                        aria-label={`踩，当前 ${post.dislikeCount}`}
                        aria-pressed={post.myReaction === 'dislike'}
                        isDisabled={reactingPostIds.includes(post.id)}
                        onPress={() => void reactToForumPost(post, post.myReaction === 'dislike' ? null : 'dislike')}
                      >
                        <ThumbsDown size={16} /><span>踩</span><span>{post.dislikeCount}</span>
                      </Button>
                    </div>
                    <div className="forum-replies">
                      <div className="forum-replies-heading">
                        <span className="text-xs font-medium text-slate-500">{post.replies.length} 条回复</span>
                        <Button
                          variant="ghost"
                          type="button"
                          onPress={() => {
                            setReplyingToPostId((current) => current === post.id ? null : post.id)
                            setForumReplyContent('')
                          }}
                        >
                          <MessageSquare size={15} />回复
                        </Button>
                      </div>
                      {post.replies.map((reply) => (
                        <article className="forum-reply" key={reply.id}>
                          {reply.authorAvatarUrl
                            ? <img src={reply.authorAvatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
                            : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{reply.authorLogin[0]?.toUpperCase()}</span>}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <strong className="forum-author-name text-xs text-slate-800">{reply.authorName}{isForumAdmin(reply.authorId) && <span className="forum-admin-badge">管理员</span>}</strong>
                              <small className="text-xs text-slate-500">@{reply.authorLogin} · {relativeTime(reply.createdAt)}</small>
                            </div>
                            <p className="forum-post-content mt-1 whitespace-pre-wrap text-sm text-slate-700">{renderForumContent(reply.content)}</p>
                          </div>
                          {user?.role === 'admin' && <Button variant="ghost" isIconOnly className={ui.iconButton} type="button" aria-label="删除回复" onPress={() => void removeForumReply(post.id, reply)}><Trash2 size={14} /></Button>}
                        </article>
                      ))}
                      {replyingToPostId === post.id && (
                        <form className="forum-reply-form" onSubmit={(event) => void submitForumReply(event, post.id)}>
                          <ForumTextarea
                            label={`回复帖子 ${post.title}`}
                            placeholder="写下你的回复... 输入 @ 可提及用户"
                            rows={3}
                            maxLength={5000}
                            value={forumReplyContent}
                            onChange={setForumReplyContent}
                            members={forumMembers}
                          />
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" type="button" onPress={() => setReplyingToPostId(null)}>取消</Button>
                            <Button variant="primary" type="submit" isDisabled={pending || !forumReplyContent.trim()}>发布回复</Button>
                          </div>
                        </form>
                      )}
                    </div>
                  </Card>
                ))}
                {forum.posts.length === 0 && <Card className="forum-empty p-8 text-center text-sm text-slate-500">还没有帖子，来发布第一篇吧。</Card>}
              </div>
            </section>
          ) : (
            <>
          {forum.announcement && (
            <Card className="forum-announcement mb-4 border border-blue-200 bg-blue-50 p-4">
              <div className="flex items-center gap-2 text-blue-800"><Megaphone size={18} /><strong>{forum.announcement.title}</strong></div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-blue-900">{forum.announcement.content}</p>
              <small className="mt-2 block text-xs text-blue-700">管理员公告 · {relativeTime(forum.announcement.updatedAt)}</small>
            </Card>
          )}
          <section className="welcome-row">
            <div>
              <div className="eyebrow text-xs font-medium uppercase tracking-wide text-blue-700"><span className="eyebrow-dot" />CloudGitan · {user?.role === 'admin' ? '管理员空间' : '个人空间'}</div>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">欢迎回来，{displayName} <span className="wave text-blue-500">✦</span></h1>
              <p className="welcome-subtitle mt-1 text-sm text-slate-500">文件由你的 GitHub 仓库保存，账户信息加密后保存在控制仓库。</p>
            </div>
            <div className="welcome-actions">
              <Button variant="secondary" type="button" onPress={() => setModal('folder')}><FolderPlus size={17} />新建文件夹</Button>
              <Button variant="primary" type="button" isDisabled={pending || !hasOwnedRepository} onPress={() => { uploadRepositoryId.current = undefined; fileInput.current?.click() }}><Upload size={17} />上传文件</Button>
            </div>
          </section>

          {needsRepository && !capacityAlertDismissed && (
            <section className="capacity-alert rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900" aria-live="polite">
              <div className="alert-icon grid place-items-center rounded-lg bg-amber-100 p-2 text-amber-700" title="建议保持至少 5 GB 可用空间"><HardDrive size={19} /></div>
              <div className="alert-copy">
                <strong>存储空间即将不足</strong>
                <span>目前还剩 <b>{remainingGb.toFixed(1)} GB</b>。添加一个 GitHub 仓库，继续安心存储你的文件。</span>
              </div>
              <Button type="button" variant="secondary" className="alert-action" onPress={() => setModal('repository')}>添加仓库 <ArrowUpRight size={15} /></Button>
              <Button variant="ghost" isIconOnly className={`${ui.iconButton} alert-close`} type="button" aria-label="关闭提醒" onPress={() => setCapacityAlertDismissed(true)}><X size={17} /></Button>
            </section>
          )}

          <section className="summary-grid" aria-label="空间概览">
            <Card className="summary-card storage-summary p-4">
              <div className="summary-top"><span className="summary-icon rounded-lg bg-blue-50 text-blue-700"><HardDrive size={18} /></span><span className="summary-label text-sm font-medium text-slate-500">总存储空间</span><Button variant="ghost" isIconOnly className={ui.iconButton} type="button" aria-label="连接存储仓库" onPress={() => setModal('repository')}><MoreHorizontal size={18} /></Button></div>
              <div className="summary-value text-2xl font-semibold tracking-tight text-slate-950">{formatBytes(usedBytes)} <span className="text-sm font-normal text-slate-500">已用</span></div>
              <div className="summary-foot"><ProgressBar aria-label="总存储使用情况" className="mini-track" value={progress}><ProgressBar.Track className="h-1.5 overflow-hidden rounded-full bg-slate-100"><ProgressBar.Fill className="rounded-full bg-blue-600 transition-[width]" /></ProgressBar.Track></ProgressBar><span className="text-xs text-slate-500">{formatBytes(capacityBytes)} 软配额</span></div>
            </Card>
            <Card className="summary-card p-4">
              <div className="summary-top"><span className="summary-icon rounded-lg bg-violet-50 text-violet-700"><File size={18} /></span><span className="summary-label text-sm font-medium text-slate-500">文件总数</span></div>
              <div className="summary-value text-2xl font-semibold tracking-tight text-slate-950">{String(files.length).padStart(3, '0')} <span className="text-sm font-normal text-slate-500">个</span></div>
              <div className="summary-foot text-xs text-slate-500"><span>文件元数据与账户信息同步到控制仓库</span></div>
            </Card>
            <Card className="summary-card p-4">
              <div className="summary-top"><span className="summary-icon rounded-lg bg-emerald-50 text-emerald-700"><GitBranch size={18} /></span><span className="summary-label text-sm font-medium text-slate-500">已连接仓库</span><span className="repo-status rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">运行正常</span></div>
              <div className="summary-value text-2xl font-semibold tracking-tight text-slate-950">{String(repositories.length).padStart(2, '0')} <span className="text-sm font-normal text-slate-500">个仓库</span></div>
              <div className="summary-foot text-xs text-slate-500"><span>首位账户为管理员 · {user?.role === 'admin' ? '管理员' : '成员'}</span><ShieldCheck size={14} className="secure-icon" /></div>
            </Card>
          </section>

          <section className="repositories-section">
            <div className="section-heading">
              <div><h2 className="text-base font-semibold text-slate-900">存储仓库</h2><p className="mt-1 text-sm text-slate-500">你的文件分布在这些 GitHub 仓库中</p></div>
              <div className="repository-heading-actions">
                <Button variant="outline" type="button" onPress={() => { setRedeemCode(''); setModal('repository-link') }}><KeyRound size={15} />输入分享码</Button>
                <Button variant="ghost" className="text-button" type="button" onPress={() => setModal('repository')}><Plus size={16} />添加仓库</Button>
              </div>
            </div>
            <div className="repository-grid">
              {repositories.map((repository) => {
                const repoProgress = repository.capacityBytes ? Math.min((repository.usedBytes / repository.capacityBytes) * 100, 100) : 0
                return (
                  <Card className="repository-card p-4" key={repository.id}>
                    <div className="repo-card-top">
                      <span className="repo-mark rounded-lg bg-slate-100 text-slate-600"><GitBranch size={19} /></span>
                      <div className="repo-card-actions">
                        {repository.sharedByUserId !== undefined
                          ? <Button type="button" variant="ghost" isIconOnly className={ui.iconButton} aria-label={`取消链接 ${repository.name}`} onPress={() => void deleteRepositoryById(repository)}><X size={16} /></Button>
                          : <>
                            <Button type="button" variant="ghost" isIconOnly className={ui.iconButton} aria-label={`共享 ${repository.name}`} onPress={() => void openRepositoryShareDialog(repository)}><Share2 size={16} /></Button>
                            <Button type="button" variant="ghost" isIconOnly className={`${ui.iconButton} repo-menu`} aria-label={`断开 ${repository.name}`} onPress={() => void deleteRepositoryById(repository)}><Trash2 size={16} /></Button>
                          </>}
                      </div>
                    </div>
                    <div className="repo-name font-medium text-slate-900">{repository.name}</div>
                    <div className="repo-owner text-sm text-slate-500">
                      {repository.owner} <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">私有</span>
                      {repository.sharedByUserId !== undefined && <span className="repo-shared-label">{repository.sharedAccess === 'write' ? '读写' : '只读'} · @{repository.sharedByLogin}</span>}
                    </div>
                    <div className="repo-progress-label text-xs text-slate-500"><span>已使用 {formatBytes(repository.usedBytes)}</span><span>{formatBytes(repository.capacityBytes)} 软配额</span></div>
                    <ProgressBar aria-label={`${repository.name} 使用量`} className="repo-progress" value={repoProgress} color={repoProgress > 70 ? 'warning' : 'accent'}><ProgressBar.Track className="h-1.5 overflow-hidden rounded-full bg-slate-100"><ProgressBar.Fill className="rounded-full transition-[width]" /></ProgressBar.Track></ProgressBar>
                    {repository.sharedByUserId !== undefined && repository.sharedAccess === 'write' && (
                      <Button
                        className="repo-upload-button"
                        type="button"
                        variant="outline"
                        isDisabled={pending}
                        onPress={() => {
                          uploadRepositoryId.current = repository.id
                          fileInput.current?.click()
                        }}
                      >
                        <Upload size={14} />上传到此仓库
                      </Button>
                    )}
                  </Card>
                )
              })}
              <Button variant="outline" className="add-repository-card" type="button" onPress={() => setModal('repository')}>
                <span className="add-repo-icon rounded-full bg-blue-50 text-blue-700"><Plus size={20} /></span>
                <strong className="text-sm font-medium text-slate-800">连接新仓库</strong>
                <span className="text-xs text-slate-500">扩展你的云端存储空间</span>
              </Button>
            </div>
          </section>

          <section className="files-section">
            <div className="section-heading files-heading">
              <div><h2 className="text-base font-semibold text-slate-900">{activeFolder === '全部文件' ? '最近文件' : activeFolder}</h2><p className="mt-1 text-sm text-slate-500">{search ? `搜索“${search}”的结果` : '快速访问你最近编辑的文件'}</p></div>
              <div className="file-actions">
                <Button variant="outline" className="filter-button" type="button" onPress={() => selectNavigation(activeNav === '已加星标' ? '全部文件' : '已加星标')}><ListFilter size={16} />{activeNav === '已加星标' ? '清除筛选' : '筛选星标'}</Button>
                <Button variant="outline" className="sort-button" type="button" onPress={() => setSortByName((current) => !current)}><ArrowDown size={14} />{sortByName ? '按名称' : '最近修改'}</Button>
              </div>
            </div>
            <Card className="file-table-wrap">
              <table className="file-table text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500"><tr><th>名称</th><th>所在文件夹</th><th>存储仓库</th><th>文件大小</th><th>修改时间</th><th aria-label="操作" /></tr></thead>
                <tbody>
                  {visibleFiles.map((file) => (
                    <tr className="cursor-pointer border-b border-slate-100 transition hover:bg-slate-50" key={file.id} onClick={(event) => {
                      if (event.target instanceof Element && event.target.closest('[data-file-menu]')) return
                      showFile(file)
                    }}>
                      <td><div className="file-name-cell"><span className="file-type-icon rounded-lg bg-blue-50 text-blue-700"><FileIcon file={file} /></span><span className="file-name font-medium text-slate-800">{file.name}</span>{file.starred && <Star size={13} className="starred-icon text-amber-500" fill="currentColor" />}</div></td>
                      <td><span className="folder-cell text-slate-600"><Folder size={15} className="text-slate-400" />{file.folder}</span></td>
                      <td><span className="repo-cell text-slate-600"><GitBranch size={14} className="text-slate-400" />{repositories.find((repo) => repo.id === file.repoId)?.name ?? '已断开'}{file.sharedByLogin && <small className="file-shared-note">来自 @{file.sharedByLogin}</small>}</span></td>
                      <td className="size-cell text-slate-500">{formatBytes(file.sizeBytes)}</td>
                      <td className="modified-cell text-slate-500">{relativeTime(file.modifiedAt)}</td>
                      <td>
                        <div className="file-menu-anchor" data-file-menu>
                          <Dropdown>
                            <Button variant="ghost" isIconOnly className={`${ui.iconButton} row-menu`} type="button" aria-label={`${file.name} 操作`}><MoreHorizontal size={17} /></Button>
                            <Dropdown.Popover>
                              <Dropdown.Menu aria-label={`${file.name} 文件操作`} onAction={(key) => {
                                switch (String(key)) {
                                  case 'download': showFile(file); break
                                  case 'share': void openShareDialog(file); break
                                  case 'star': void runFileAction(() => toggleStar(file.id), file.starred ? '已取消星标' : '已添加星标'); break
                                  case 'move': void moveDriveFile(file); break
                                  case 'delete': void deleteDriveFile(file); break
                                }
                              }}>
                                <Dropdown.Item id="download" textValue="下载"><Download size={14} /><Label>下载</Label></Dropdown.Item>
                                {!file.sharedByUserId && <Dropdown.Item id="share" textValue="生成分享链接"><Share2 size={14} /><Label>生成分享链接</Label></Dropdown.Item>}
                                {(!file.sharedByUserId || file.sharedAccess === 'write') && <>
                                  <Dropdown.Item id="star" textValue={file.starred ? '取消星标' : '添加星标'}><Star size={14} /><Label>{file.starred ? '取消星标' : '添加星标'}</Label></Dropdown.Item>
                                  <Dropdown.Item id="move" textValue="移动到文件夹"><FolderPlus size={14} /><Label>移动到文件夹</Label></Dropdown.Item>
                                  <Dropdown.Item id="delete" textValue="删除文件" variant="danger"><Trash2 size={14} /><Label>删除文件</Label></Dropdown.Item>
                                </>}
                              </Dropdown.Menu>
                            </Dropdown.Popover>
                          </Dropdown>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {visibleFiles.length === 0 && (
                    <tr><td colSpan={6} className="empty-files text-sm text-slate-500">
                      <Search size={20} className="text-slate-400" /><span>{files.length === 0 ? '还没有文件' : '没有找到匹配的文件'}</span>
                      {files.length === 0
                        ? !hasOwnedRepository
                          ? repositories.length === 0
                            ? <Button variant="ghost" type="button" onPress={() => setModal('repository')}>先连接仓库</Button>
                            : <span>读写共享仓库可从仓库卡片上传文件</span>
                          : <Button variant="ghost" type="button" onPress={() => { uploadRepositoryId.current = undefined; fileInput.current?.click() }}>上传第一个文件</Button>
                        : <Button variant="ghost" type="button" onPress={() => setSearch('')}>清除搜索</Button>}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </Card>
            <Button variant="ghost" className="view-all-button" type="button" onPress={() => { setActiveFolder('全部文件'); setActiveNav('全部文件'); setSearch('') }}>查看全部文件 <ChevronRight size={15} /></Button>
          </section>

          <footer className="page-footer text-xs text-slate-500"><span><span className="footer-dot" />所有系统运行正常</span><span>由 Cloudflare 与 GitHub 提供支持 <Cloud size={14} /></span></footer>
            </>
          )}
        </div>
      </main>

      <Modal.Backdrop
        className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-sm"
        isOpen={Boolean(modal)}
        onOpenChange={(isOpen) => { if (!isOpen) setModal(null) }}
      >
        <Modal.Container className="grid place-items-center overflow-y-auto p-4">
          <Modal.Dialog className="modal relative rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <Modal.CloseTrigger className="absolute right-3 top-3" aria-label="关闭" />
            {modal === 'repository' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><GitBranch size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">连接 GitHub 仓库</Modal.Heading>
                  <p className={ui.muted}>添加一个你拥有访问权限的私有仓库，扩展 CloudGitan 的存储空间。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <form onSubmit={addRepository}>
                    <label className="text-sm font-medium text-slate-700">仓库所有者<Input className={ui.input} required value={repoOwner} onChange={(event: ChangeEvent<HTMLInputElement>) => setRepoOwner(event.target.value)} placeholder="例如：octocat" /></label>
                    <label className="text-sm font-medium text-slate-700">仓库名称<Input className={ui.input} required value={repoName} onChange={(event: ChangeEvent<HTMLInputElement>) => setRepoName(event.target.value)} placeholder="例如：my-cloud-drive" /></label>
                    <label className="text-sm font-medium text-slate-700">CloudGitan 软配额（GB）<Input className={ui.input} type="number" min="1" max="1000" required value={repoCapacity} onChange={(event: ChangeEvent<HTMLInputElement>) => setRepoCapacity(Number(event.target.value))} /></label>
                    <div className="modal-note rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-900"><ShieldCheck size={15} />仓库需为私有仓库，连接后文件仍由你掌控。</div>
                    <Button variant="primary" className="modal-submit" type="submit" isDisabled={pending}>{pending ? '正在验证仓库…' : <><GitBranch size={16} />连接仓库</>}</Button>
                  </form>
                </Modal.Body>
              </>
            ) : modal === 'repository-share' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><Share2 size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">共享仓库</Modal.Heading>
                  <p className={ui.muted}>{shareRepository?.owner}/{shareRepository?.name} · 分享码 24 小时内有效；好友链接后将持续可用，直到你撤销共享。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <form onSubmit={createRepositoryShareCode}>
                    <Select
                      value={repositorySharePermission}
                      onChange={(value) => {
                        if (value === 'read' || value === 'write') setRepositorySharePermission(value)
                      }}
                    >
                      <Label>好友权限</Label>
                      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="read" textValue="只读">只读（浏览和下载）</ListBox.Item>
                          <ListBox.Item id="write" textValue="读写">读写（可上传、移动和删除文件）</ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                    <fieldset className="repository-share-picker">
                      <legend className="text-sm font-medium text-slate-700">选择共享仓库（最多 20 个）</legend>
                      {repositories.filter((repository) => repository.sharedByUserId === undefined).map((repository) => (
                        <label className="repository-share-option" key={repository.id}>
                          <input
                            type="checkbox"
                            checked={selectedShareRepositoryIds.includes(repository.id)}
                            disabled={pending || repository.id === shareRepository?.id || (
                              !selectedShareRepositoryIds.includes(repository.id) && selectedShareRepositoryIds.length >= 20
                            )}
                            onChange={(event) => setSelectedShareRepositoryIds((current) => event.target.checked
                              ? [...current, repository.id]
                              : current.filter((id) => id !== repository.id))}
                          />
                          <span><strong>{repository.name}</strong><small>{repository.owner}/{repository.name}</small></span>
                        </label>
                      ))}
                    </fieldset>
                    <Button variant="primary" className="modal-submit" type="submit" isDisabled={pending || selectedShareRepositoryIds.length === 0}>
                      {pending ? '正在生成…' : <><KeyRound size={16} />生成 1 天有效分享码</>}
                    </Button>
                  </form>
                  {repositoryShareCode && (
                    <div className="share-generated">
                      <label className="text-sm font-medium text-slate-700" htmlFor="repository-share-code">分享码（仅显示一次）</label>
                      <div className="share-link-row">
                        <Input className={ui.input} id="repository-share-code" readOnly value={repositoryShareCode} onFocus={(event: FocusEvent<HTMLInputElement>) => event.currentTarget.select()} />
                        <Button variant="outline" isIconOnly className={ui.iconButton} type="button" aria-label="复制分享码" onPress={() => void navigator.clipboard.writeText(repositoryShareCode).then(() => notify('分享码已复制')).catch(() => notify('无法访问剪贴板，请手动复制'))}><Copy size={15} /></Button>
                      </div>
                    </div>
                  )}
                  <div className="share-list">
                    <strong className="text-sm font-medium text-slate-800">共享记录 · {repositoryShareLinks.length}</strong>
                    {repositoryShareLinks.map((share) => (
                      <div className="share-list-item rounded-lg border border-slate-200" key={share.id}>
                        <span className="text-sm text-slate-600">
                          {share.repositoryNames.join('、')} · {share.permission === 'write' ? '读写' : '只读'} · {share.recipientCount} 位好友使用过 · 分享码
                          {new Date(share.expiresAt).toLocaleString('zh-CN')} 过期
                        </span>
                        <Button variant="ghost" type="button" isDisabled={pending} onPress={() => void revokeRepositoryShareCode(share)}>撤销</Button>
                      </div>
                    ))}
                    {repositoryShareLinks.length === 0 && <span className="share-empty text-sm text-slate-500">尚无共享记录</span>}
                  </div>
                </Modal.Body>
              </>
            ) : modal === 'repository-link' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><KeyRound size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">链接共享仓库</Modal.Heading>
                  <p className={ui.muted}>输入好友发给你的分享码。码有效期为 1 天，链接后仓库会保留在你的空间，直到主人撤销。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <form onSubmit={redeemRepositoryShareCode}>
                    <label className="text-sm font-medium text-slate-700">分享码<Input className={ui.input} autoFocus required value={redeemCode} onChange={(event: ChangeEvent<HTMLInputElement>) => setRedeemCode(event.target.value)} placeholder="CG-账户编号-分享密钥" /></label>
                    <Button variant="primary" className="modal-submit" type="submit" isDisabled={pending || !redeemCode.trim()}>
                      {pending ? '正在链接…' : <><GitBranch size={16} />链接仓库</>}
                    </Button>
                  </form>
                </Modal.Body>
              </>
            ) : modal === 'folder' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><FolderPlus size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">新建文件夹</Modal.Heading>
                  <p className={ui.muted}>为你的文件创建一个新的文件夹。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <form onSubmit={createFolder}>
                    <label className="text-sm font-medium text-slate-700">文件夹名称<Input className={ui.input} autoFocus required value={folderName} onChange={(event: ChangeEvent<HTMLInputElement>) => setFolderName(event.target.value)} placeholder="例如：灵感收集" /></label>
                    <Button variant="primary" className="modal-submit" type="submit" isDisabled={pending}>{pending ? '正在创建…' : <><Check size={16} />创建文件夹</>}</Button>
                  </form>
                </Modal.Body>
              </>
            ) : modal === 'share' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><Share2 size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">分享文件</Modal.Heading>
                  <p className="share-file-name text-sm font-medium text-slate-700">{shareTarget?.name}</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <div className="share-warning mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><span className="share-warning-dot" />任何拿到链接的人都可以免登录下载此文件。</div>
                  <form onSubmit={makeShareLink}>
                    <Select
                      className="share-expiry-select"
                      value={shareExpiryDays === null ? 'never' : String(shareExpiryDays)}
                      onChange={(value) => {
                        if (typeof value === 'string') setShareExpiryDays(value === 'never' ? null : Number(value))
                      }}
                    >
                      <Label>链接有效期</Label>
                      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="1" textValue="1 天">1 天</ListBox.Item>
                          <ListBox.Item id="7" textValue="7 天（推荐）">7 天（推荐）</ListBox.Item>
                          <ListBox.Item id="30" textValue="30 天">30 天</ListBox.Item>
                          <ListBox.Item id="never" textValue="永久有效">永久有效</ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                    <Button variant="primary" className="modal-submit" type="submit" isDisabled={pending}>{pending ? '处理中…' : <><Share2 size={16} />生成并复制链接</>}</Button>
                  </form>
                  {shareUrl && <div className="share-generated">
                    <label className="text-sm font-medium text-slate-700" htmlFor="share-link-input">分享链接（令牌仅显示这一次）</label>
                    <div className="share-link-row"><Input className={ui.input} id="share-link-input" readOnly value={shareUrl} onFocus={(event: FocusEvent<HTMLInputElement>) => event.currentTarget.select()} /><Button variant="outline" isIconOnly className={ui.iconButton} type="button" aria-label="复制分享链接" onPress={copyShareLink}><Copy size={15} /></Button></div>
                  </div>}
                  <div className="share-list">
                    <strong className="text-sm font-medium text-slate-800">有效链接 · {shares.length}</strong>
                    {shares.map((share) => (
                      <div className="share-list-item rounded-lg border border-slate-200" key={share.id}>
                        <span className="text-sm text-slate-600">{share.expiresAt ? `${new Date(share.expiresAt).toLocaleDateString('zh-CN')} 过期` : '永久有效'}</span>
                        <Button variant="ghost" type="button" isDisabled={pending} onPress={() => revokeShareLink(share)}>撤销</Button>
                      </div>
                    ))}
                    {shares.length === 0 && <span className="share-empty text-sm text-slate-500">还没有有效的分享链接</span>}
                  </div>
                </Modal.Body>
              </>
            ) : modal === 'users' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><Users size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">账户与权限</Modal.Heading>
                  <p className={ui.muted}>首个 CloudGitan 账户为管理员；管理员可以管理后续 GitHub 账户的角色。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <div className="admin-users-list">
                    {users.map((account) => (
                      <Card className="admin-user-row p-3" key={account.id}>
                        {account.avatarUrl ? <img className="h-8 w-8 rounded-full object-cover" src={account.avatarUrl} alt="" /> : <span className="admin-user-initial rounded-full bg-slate-100 font-semibold text-slate-600">{account.login[0]?.toUpperCase()}</span>}
                        <div><strong className="text-sm text-slate-800">{account.name || account.login}</strong><small className="text-xs text-slate-500">@{account.login} · {account.files} 个文件</small></div>
                        <Select
                          className="admin-user-role max-w-32"
                          aria-label={`${account.login} 的角色`}
                          value={account.role}
                          isDisabled={pending}
                          onChange={(value) => {
                            if (value === 'member' || value === 'admin') void changeUserRole(account, value)
                          }}
                        >
                          <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                          <Select.Popover>
                            <ListBox>
                              <ListBox.Item id="member" textValue="成员">成员</ListBox.Item>
                              <ListBox.Item id="admin" textValue="管理员">管理员</ListBox.Item>
                            </ListBox>
                          </Select.Popover>
                        </Select>
                      </Card>
                    ))}
                    {users.length === 0 && <div className="admin-empty text-sm text-slate-500">尚无账户记录</div>}
                  </div>
                </Modal.Body>
              </>
            ) : modal === 'forum-compose' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><MessageSquare size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">发布新帖子</Modal.Heading>
                  <p className={ui.muted}>分享想法、提问或交流使用经验。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <form className="forum-form" onSubmit={submitForumPost}>
                    <Input aria-label="帖子标题" required maxLength={120} value={forumPostTitle} onChange={(event: ChangeEvent<HTMLInputElement>) => setForumPostTitle(event.target.value)} placeholder="标题" />
                    <ForumTextarea
                      label="帖子内容"
                      placeholder="写下你想分享的内容... 输入 @ 可提及用户"
                      rows={7}
                      maxLength={15000}
                      value={forumPostContent}
                      onChange={setForumPostContent}
                      members={forumMembers}
                    />
                    <Button variant="primary" type="submit" isDisabled={pending || !forumPostTitle.trim() || !forumPostContent.trim()}>{pending ? '正在发布…' : '发布帖子'}</Button>
                  </form>
                </Modal.Body>
              </>
            ) : modal === 'forum-admin' ? (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><MessageSquare size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">实验性论坛管理</Modal.Heading>
                  <p className={ui.muted}>设置论坛仓库与公告。公告仅管理员可发布，所有论坛用户均可查看。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <form className="forum-form" onSubmit={saveForumConfig}>
                    <Button type="button" variant={forumConfig.enabled ? 'primary' : 'outline'} onPress={() => setForumConfig((current) => ({ ...current, enabled: !current.enabled }))}>
                      {forumConfig.enabled ? '论坛已开启 · 点击关闭' : '论坛已关闭 · 点击开启'}
                    </Button>
                    <Select
                      value={forumConfig.repositoryMode}
                      onChange={(value) => {
                        if (value === 'control' || value === 'separate') setForumConfig((current) => ({ ...current, repositoryMode: value }))
                      }}
                    >
                      <Label>论坛数据仓库</Label>
                      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="control" textValue="与控制仓库共享">与控制仓库共享</ListBox.Item>
                          <ListBox.Item id="separate" textValue="连接独立私有仓库">连接独立私有仓库</ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                    {forumConfig.repositoryMode === 'separate' && (
                      <>
                        <Input aria-label="论坛仓库所有者" required value={forumConfig.owner} onChange={(event: ChangeEvent<HTMLInputElement>) => setForumConfig((current) => ({ ...current, owner: event.target.value }))} placeholder="GitHub 所有者" />
                        <Input aria-label="论坛仓库名称" required value={forumConfig.name} onChange={(event: ChangeEvent<HTMLInputElement>) => setForumConfig((current) => ({ ...current, name: event.target.value }))} placeholder="私有仓库名称" />
                        <p className="text-xs text-slate-500">仓库必须为管理员可写的私有仓库。帖子和举报由论坛管理员授权写入。</p>
                      </>
                    )}
                    <Button variant="primary" type="submit" isDisabled={pending}>{pending ? '正在保存…' : '保存论坛设置'}</Button>
                  </form>
                  <div className="my-5 border-t border-slate-200" />
                  <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><Megaphone size={16} />管理员公告</h3>
                  <p className="text-xs text-slate-500">公告会显示在网盘首页，即使论坛关闭也可发布。</p>
                  <form className="forum-form" onSubmit={publishAnnouncement}>
                    <Input aria-label="公告标题" required maxLength={120} value={announcementTitle} onChange={(event: ChangeEvent<HTMLInputElement>) => setAnnouncementTitle(event.target.value)} placeholder="公告标题" />
                    <textarea className="forum-textarea" aria-label="公告内容" required maxLength={5000} rows={4} value={announcementContent} onChange={(event) => setAnnouncementContent(event.target.value)} placeholder="公告内容..." />
                    <div className="flex flex-wrap justify-end gap-2">
                      {forum.announcement && <Button variant="ghost" type="button" isDisabled={pending} onPress={() => void clearAnnouncement()}>撤下公告</Button>}
                      <Button variant="primary" type="submit" isDisabled={pending}>{pending ? '正在保存…' : '发布公告'}</Button>
                    </div>
                  </form>
                </Modal.Body>
              </>
            ) : (
              <>
                <Modal.Header className="mb-4">
                  <Modal.Icon className="modal-icon rounded-xl bg-blue-50 text-blue-700"><Settings size={22} /></Modal.Icon>
                  <Modal.Heading className="text-lg font-semibold text-slate-950">账户设置</Modal.Heading>
                  <p className={ui.muted}>GitHub 授权与 CloudGitan 账户信息。</p>
                </Modal.Header>
                <Modal.Body className="p-0">
                  <Card className="settings-account">
                    {user?.avatarUrl ? <img className="rounded-full object-cover" src={user.avatarUrl} alt="" /> : <span className="rounded-full bg-slate-100 font-semibold text-slate-600">{avatarInitial}</span>}
                    <div><strong className="text-sm text-slate-800">{displayName}</strong><small className="text-xs text-slate-500">@{user?.login} · {user?.role === 'admin' ? '管理员' : '成员'}</small></div>
                  </Card>
                  <div className="settings-actions">
                    {user?.role === 'admin' && <Button variant="secondary" type="button" onPress={loadAdminUsers}><Users size={16} />管理账户</Button>}
                    {user?.role === 'admin' && <Button variant="secondary" type="button" onPress={() => void openForumAdmin()}><MessageSquare size={16} />论坛管理</Button>}
                    <Button variant="danger" type="button" onPress={signOut}><LogOut size={16} />退出 GitHub 登录</Button>
                  </div>
                  <div className="modal-note rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-900"><ShieldCheck size={15} />令牌使用 AES-GCM 加密后保存在私有控制仓库中。</div>
                </Modal.Body>
              </>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
      {uploadTasks.length > 0 && (
        <Card className={`upload-tasks ${uploadTasksCollapsed ? 'collapsed' : ''}`} aria-label="上传任务" aria-live="polite">
          <div className="upload-tasks-header border-b border-slate-200 bg-white px-3">
            <div className="upload-tasks-title text-sm text-slate-800"><ListTodo size={17} /><strong>上传任务</strong><span className={ui.badge}>{uploadTasks.length}</span></div>
            <div className="upload-tasks-actions">
              {uploadTasks.some((task) => task.status === 'completed' || task.status === 'failed') && (
                <Button className="text-xs" variant="ghost" type="button" onPress={() => setUploadTasks((current) => current.filter((task) => task.status === 'queued' || task.status === 'uploading' || task.status === 'saving'))}>清除已完成</Button>
              )}
              <Button className={ui.iconButton} variant="ghost" isIconOnly type="button" aria-label={uploadTasksCollapsed ? '展开上传任务' : '收起上传任务'} onPress={() => setUploadTasksCollapsed((current) => !current)}>
                {uploadTasksCollapsed ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
              </Button>
            </div>
          </div>
          {!uploadTasksCollapsed && (
            <div className="upload-task-list">
              {uploadTasks.map((task) => (
                <article className="upload-task border-b border-slate-100" key={task.id}>
                  <div className="upload-task-main">
                    <span className={`upload-task-status rounded-full p-1 ${task.status === 'failed' ? 'bg-red-50 text-red-600' : task.status === 'completed' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`} aria-hidden="true">
                      {task.status === 'queued' && <Clock3 size={16} />}
                      {task.status === 'uploading' && <LoaderCircle className="animate-spin" size={16} />}
                      {task.status === 'saving' && <LoaderCircle className="animate-spin" size={16} />}
                      {task.status === 'completed' && <CircleCheck size={16} />}
                      {task.status === 'failed' && <CircleX size={16} />}
                    </span>
                    <span className="upload-task-copy"><strong className="text-sm text-slate-800" title={task.name}>{task.name}</strong><small className="text-xs text-slate-500">{formatBytes(task.size)} · {task.status === 'queued' ? '等待上传' : task.status === 'uploading' ? '正在上传' : task.status === 'saving' ? '正在保存到 GitHub' : task.status === 'completed' ? '上传完成' : '上传失败'}</small></span>
                    <span className="upload-task-progress text-xs font-medium text-slate-500">{task.progress}%</span>
                  </div>
                  <ProgressBar aria-label={`${task.name} 上传进度`} className="upload-task-track" value={task.progress} color={task.status === 'completed' ? 'success' : task.status === 'failed' ? 'danger' : 'accent'}><ProgressBar.Track className="h-1.5 overflow-hidden rounded-full bg-slate-100"><ProgressBar.Fill className="rounded-full transition-[width]" /></ProgressBar.Track></ProgressBar>
                  {task.error && <p className="upload-task-error rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{task.error}</p>}
                </article>
              ))}
            </div>
          )}
        </Card>
      )}
      {toast && <div className="toast-message flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-3 text-sm text-emerald-800 shadow-lg" role="status"><Check size={16} />{toast}</div>}
    </div>
  )
}

export default App
