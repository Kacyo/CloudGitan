import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { KTTooltip } from '@keenthemes/ktui/components/tooltip'
import {
  Archive,
  ArrowDown,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  GitBranch,
  HardDrive,
  LayoutGrid,
  ListFilter,
  LogOut,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import {
  addRepository as apiAddRepository,
  adminUsers,
  ApiError,
  createFolder as apiCreateFolder,
  createShare,
  deleteFile,
  downloadUrl,
  getDrive,
  getShares,
  logout,
  moveFile,
  removeFolder,
  removeRepository,
  revokeShare,
  toggleStar,
  updateUserRole,
  uploadFile,
  type AdminUser,
  type CloudUser,
  type DriveFile,
  type DriveSnapshot,
  type ShareLink,
  type StorageRepository,
  type UserRole,
} from './api'
import './App.css'

type FileKind = 'document' | 'spreadsheet' | 'image' | 'archive'

const navigation = [
  { label: '全部文件', icon: LayoutGrid },
  { label: '最近使用', icon: Archive },
  { label: '已加星标', icon: Star },
]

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
  const [modal, setModal] = useState<'repository' | 'folder' | 'users' | 'settings' | 'share' | null>(null)
  const [capacityAlertDismissed, setCapacityAlertDismissed] = useState(false)
  const [toast, setToast] = useState('')
  const [repoName, setRepoName] = useState('')
  const [repoOwner, setRepoOwner] = useState('')
  const [repoCapacity, setRepoCapacity] = useState(50)
  const [folderName, setFolderName] = useState('')
  const [openFileMenu, setOpenFileMenu] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [sortByName, setSortByName] = useState(false)
  const [shareTarget, setShareTarget] = useState<DriveFile | null>(null)
  const [shares, setShares] = useState<ShareLink[]>([])
  const [shareUrl, setShareUrl] = useState('')
  const [shareExpiryDays, setShareExpiryDays] = useState<number | null>(7)
  const fileInput = useRef<HTMLInputElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const displayName = user?.name || user?.login || 'GitHub 用户'
  const avatarInitial = (user?.login?.[0] ?? 'G').toUpperCase()
  const usedGb = usedBytes / 1024 ** 3
  const capacityGb = capacityBytes / 1024 ** 3
  const remainingGb = remainingBytes / 1024 ** 3
  const needsRepository = repositories.length > 0 && remainingBytes <= 5 * 1024 ** 3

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
        setAuthStatus('signed-out')
        return
      }
      setPageError(error instanceof Error ? error.message : '无法连接 CloudGitan 服务。')
      setAuthStatus('error')
    })
    return () => { active = false }
  }, [applySnapshot])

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

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    if (!selected.length) return
    setPending(true)
    let uploaded = 0
    try {
      for (const file of selected) {
        await uploadFile(file, activeFolder === '全部文件' || navigation.some((item) => item.label === activeFolder) ? '我的文件' : activeFolder)
        uploaded += 1
      }
      await refreshDrive()
      notify(`已将 ${uploaded} 个文件上传到 GitHub`)
    } catch (error) {
      notify(error instanceof Error ? error.message : '上传失败，请稍后重试。')
      if (uploaded > 0) await refreshDrive()
    } finally {
      setPending(false)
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
    setOpenFileMenu(null)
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
    if (!window.confirm(`断开仓库 ${repository.owner}/${repository.name}？仓库中的文件必须先删除或迁移。`)) return
    await runFileAction(() => removeRepository(repository.id), '仓库已断开')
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
    if (authStatus === 'ready') KTTooltip.init()
  }, [authStatus])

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
    return <div className="auth-screen"><div className="auth-card"><span className="brand-mark"><Cloud size={21} /></span><h1>正在连接 CloudGitan</h1><p>正在读取你的加密账户与文件索引…</p></div></div>
  }

  if (authStatus === 'signed-out' || authStatus === 'error') {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <span className="brand-mark auth-brand"><Cloud size={21} /></span>
          <div className="brand-line">cloud<span>gitan</span><small>BETA</small></div>
          <h1>{authStatus === 'signed-out' ? '你的文件，由你掌控' : '无法连接 CloudGitan'}</h1>
          <p>{authStatus === 'signed-out' ? '使用 GitHub 安全登录。你的第一个账户将成为管理员，之后的账户默认为成员。' : pageError}</p>
          {authStatus === 'error' && <button className="auth-retry" type="button" onClick={() => { setAuthStatus('loading'); refreshDrive().catch((error: unknown) => { setPageError(error instanceof Error ? error.message : '服务连接失败。'); setAuthStatus('error') }) }}>重试连接</button>}
          <a className="button button-primary auth-login" href="/api/auth/login"><GitBranch size={18} />使用 GitHub 登录</a>
          <div className="auth-security"><ShieldCheck size={15} />授权仅由 Cloudflare Worker 安全处理</div>
        </div>
        <span className="auth-footer">CloudGitan · Cloudflare Workers + GitHub 私有仓库</span>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="CloudGitan 首页" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark"><Cloud size={21} strokeWidth={2.2} /></span>
          <span>cloud<span className="brand-light">gitan</span></span>
          <span className="brand-beta">BETA</span>
        </a>

        <button className="workspace-switch" type="button" onClick={() => setModal('settings')}>
          {user?.avatarUrl ? <img className="workspace-avatar avatar-image" src={user.avatarUrl} alt="" /> : <span className="workspace-avatar">{avatarInitial}</span>}
          <span className="workspace-copy"><strong>{displayName}</strong><small>GitHub 个人空间</small></span>
          <ChevronDown size={16} />
        </button>

        <button className="upload-button" type="button" disabled={pending || repositories.length === 0} onClick={() => fileInput.current?.click()}>
          <Upload size={17} /> 上传文件 <Plus size={16} className="upload-plus" />
        </button>
        <input ref={fileInput} className="visually-hidden" type="file" multiple onChange={handleUpload} />

        <div className="nav-section-label">工作空间</div>
        <nav className="main-nav" aria-label="主导航">
          {navigation.map(({ label, icon: Icon }) => (
            <button key={label} type="button" className={`nav-item ${activeNav === label ? 'active' : ''}`} onClick={() => selectNavigation(label)}>
              <Icon size={17} strokeWidth={1.8} /> <span>{label}</span>
              {label === '已加星标' && <span className="nav-count">{files.filter((file) => file.starred).length}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-divider" />
        <div className="folder-heading">
          <span className="nav-section-label">我的文件夹</span>
          <button type="button" aria-label="创建文件夹" onClick={() => setModal('folder')}><Plus size={16} /></button>
        </div>
        <nav className="folder-nav" aria-label="文件夹">
          {folders.map((folder, index) => (
            <div className="folder-nav-row" key={folder}>
              <button className={`nav-item ${activeFolder === folder ? 'active' : ''}`} type="button" onClick={() => { setActiveFolder(folder); setActiveNav('全部文件') }}>
                <Folder size={16} strokeWidth={1.8} className={`folder-icon folder-${index % 3}`} /><span>{folder}</span>
              </button>
              <button className="folder-more" type="button" aria-label={`删除文件夹 ${folder}`} onClick={() => deleteFolderByName(folder)}><MoreHorizontal size={16} /></button>
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-storage">
            <div className="storage-heading"><HardDrive size={16} /><span>存储空间</span><button type="button" aria-label="存储空间详情" onClick={() => notify(`还剩 ${remainingGb.toFixed(1)} GB 可用`)}><ArrowUpRight size={14} /></button></div>
            <div className="storage-track"><span style={{ width: `${progress}%` }} /></div>
            <div className="storage-caption"><span>{usedGb.toFixed(1)} GB 已使用</span><span>{capacityGb} GB</span></div>
          </div>
          <button className="nav-item settings-link" type="button" onClick={() => setModal('settings')}><Settings size={17} />设置</button>
          <div className="profile-row">
            {user?.avatarUrl ? <img className="profile-avatar avatar-image" src={user.avatarUrl} alt="" /> : <span className="profile-avatar">{avatarInitial}</span>}
            <span className="profile-copy"><strong>{displayName}</strong><small>{user?.role === 'admin' ? '管理员' : '成员'}</small></span>
            <button type="button" aria-label="退出登录" onClick={signOut}><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>我的空间</span><ChevronRight size={15} /><strong>{activeFolder}</strong></div>
          <div className="topbar-actions">
            <label className="search-box">
              <Search size={17} />
              <input ref={searchInput} aria-label="搜索文件" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索文件..." />
              <kbd>⌘ K</kbd>
            </label>
            <button className="icon-button notification-button" type="button" aria-label="存储通知" onClick={() => needsRepository ? setCapacityAlertDismissed(false) : notify(`还剩 ${remainingGb.toFixed(1)} GB 可用`)}><Bell size={18} />{needsRepository && <i />}</button>
            <button className="top-avatar avatar-button" type="button" aria-label="账户设置" onClick={() => setModal('settings')}>{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : avatarInitial}</button>
          </div>
        </header>

        <div className="content">
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" />CloudGitan · {user?.role === 'admin' ? '管理员空间' : '个人空间'}</div>
              <h1>欢迎回来，{displayName} <span className="wave">✦</span></h1>
              <p className="welcome-subtitle">文件由你的 GitHub 仓库保存，账户信息加密后保存在控制仓库。</p>
            </div>
            <div className="welcome-actions">
              <button className="button button-secondary" type="button" onClick={() => setModal('folder')}><FolderPlus size={17} />新建文件夹</button>
              <button className="button button-primary" type="button" disabled={pending || repositories.length === 0} onClick={() => fileInput.current?.click()}><Upload size={17} />上传文件</button>
            </div>
          </section>

          {needsRepository && !capacityAlertDismissed && (
            <section className="capacity-alert" aria-live="polite" data-kt-dismissible="true">
              <div className="alert-icon" data-kt-tooltip="true" data-kt-tooltip-content="建议保持至少 5 GB 可用空间"><HardDrive size={19} /></div>
              <div className="alert-copy">
                <strong>存储空间即将不足</strong>
                <span>目前还剩 <b>{remainingGb.toFixed(1)} GB</b>。添加一个 GitHub 仓库，继续安心存储你的文件。</span>
              </div>
              <button type="button" className="alert-action" onClick={() => setModal('repository')}>添加仓库 <ArrowUpRight size={15} /></button>
              <button type="button" className="alert-close" aria-label="关闭提醒" onClick={() => setCapacityAlertDismissed(true)}><X size={17} /></button>
            </section>
          )}

          <section className="summary-grid" aria-label="空间概览">
            <article className="summary-card storage-summary">
              <div className="summary-top"><span className="summary-icon storage-icon"><HardDrive size={18} /></span><span className="summary-label">总存储空间</span><button type="button" aria-label="连接存储仓库" onClick={() => setModal('repository')}><MoreHorizontal size={18} /></button></div>
              <div className="summary-value">{formatBytes(usedBytes)} <span>已用</span></div>
              <div className="summary-foot"><div className="mini-track"><i style={{ width: `${progress}%` }} /></div><span>{formatBytes(capacityBytes)} 软配额</span></div>
            </article>
            <article className="summary-card">
              <div className="summary-top"><span className="summary-icon files-icon"><File size={18} /></span><span className="summary-label">文件总数</span><span className="summary-trend"><ArrowUpRight size={13} /> 12%</span></div>
              <div className="summary-value">{String(files.length).padStart(3, '0')} <span>个</span></div>
              <div className="summary-foot"><span>文件元数据与账户信息同步到控制仓库</span></div>
            </article>
            <article className="summary-card">
              <div className="summary-top"><span className="summary-icon repo-icon"><GitBranch size={18} /></span><span className="summary-label">已连接仓库</span><span className="repo-status"><span />运行正常</span></div>
              <div className="summary-value">{String(repositories.length).padStart(2, '0')} <span>个仓库</span></div>
              <div className="summary-foot"><span>首位账户为管理员 · {user?.role === 'admin' ? '管理员' : '成员'}</span><ShieldCheck size={14} className="secure-icon" /></div>
            </article>
          </section>

          <section className="repositories-section">
            <div className="section-heading">
              <div><h2>存储仓库</h2><p>你的文件分布在这些 GitHub 仓库中</p></div>
              <button className="text-button" type="button" onClick={() => setModal('repository')}><Plus size={16} />添加仓库</button>
            </div>
            <div className="repository-grid">
              {repositories.map((repository) => {
                const repoProgress = repository.capacityBytes ? Math.min((repository.usedBytes / repository.capacityBytes) * 100, 100) : 0
                return (
                  <article className="repository-card" key={repository.id}>
                    <div className="repo-card-top">
                      <span className={`repo-mark ${repository.private ? 'violet' : 'orange'}`}><GitBranch size={19} /></span>
                      <button type="button" className="repo-menu" aria-label={`断开 ${repository.name}`} onClick={() => deleteRepositoryById(repository)}><Trash2 size={16} /></button>
                    </div>
                    <div className="repo-name">{repository.name}</div>
                    <div className="repo-owner"><span className="repo-owner-dot" />{repository.owner} <span className="repo-visibility">私有</span></div>
                    <div className="repo-progress-label"><span>已使用 {formatBytes(repository.usedBytes)}</span><span>{formatBytes(repository.capacityBytes)} 软配额</span></div>
                    <div className="repo-progress"><span className={repoProgress > 70 ? 'near-limit' : ''} style={{ width: `${repoProgress}%` }} /></div>
                  </article>
                )
              })}
              <button className="add-repository-card" type="button" onClick={() => setModal('repository')}>
                <span className="add-repo-icon"><Plus size={20} /></span>
                <strong>连接新仓库</strong>
                <span>扩展你的云端存储空间</span>
              </button>
            </div>
          </section>

          <section className="files-section">
            <div className="section-heading files-heading">
              <div><h2>{activeFolder === '全部文件' ? '最近文件' : activeFolder}</h2><p>{search ? `搜索“${search}”的结果` : '快速访问你最近编辑的文件'}</p></div>
              <div className="file-actions">
                <button className="filter-button" type="button" onClick={() => selectNavigation(activeNav === '已加星标' ? '全部文件' : '已加星标')}><ListFilter size={16} />{activeNav === '已加星标' ? '清除筛选' : '筛选星标'}</button>
                <button className="sort-button" type="button" onClick={() => setSortByName((current) => !current)}><ArrowDown size={14} />{sortByName ? '按名称' : '最近修改'}</button>
              </div>
            </div>
            <div className="file-table-wrap">
              <table className="file-table">
                <thead><tr><th>名称</th><th>所在文件夹</th><th>存储仓库</th><th>文件大小</th><th>修改时间</th><th aria-label="操作" /></tr></thead>
                <tbody>
                  {visibleFiles.map((file) => (
                    <tr key={file.id} onClick={() => showFile(file)}>
                      <td><div className="file-name-cell"><span className={`file-type-icon ${fileKind(file)}`}><FileIcon file={file} /></span><span className="file-name">{file.name}</span>{file.starred && <Star size={13} className="starred-icon" fill="currentColor" />}</div></td>
                      <td><span className="folder-cell"><Folder size={15} />{file.folder}</span></td>
                      <td><span className="repo-cell"><GitBranch size={14} />{repositories.find((repo) => repo.id === file.repoId)?.name ?? '已断开'}</span></td>
                      <td className="size-cell">{formatBytes(file.sizeBytes)}</td>
                      <td className="modified-cell">{relativeTime(file.modifiedAt)}</td>
                      <td>
                        <div className="file-menu-anchor">
                          <button className="row-menu" type="button" aria-label={`${file.name} 操作`} aria-expanded={openFileMenu === file.id} onClick={(event) => { event.stopPropagation(); setOpenFileMenu(openFileMenu === file.id ? null : file.id) }}><MoreHorizontal size={17} /></button>
                          {openFileMenu === file.id && (
                            <div className="file-action-menu" onClick={(event) => event.stopPropagation()}>
                              <button type="button" onClick={() => showFile(file)}><Download size={14} />下载</button>
                              <button type="button" onClick={() => openShareDialog(file)}><Share2 size={14} />生成分享链接</button>
                              <button type="button" onClick={() => runFileAction(() => toggleStar(file.id), file.starred ? '已取消星标' : '已添加星标')}><Star size={14} />{file.starred ? '取消星标' : '添加星标'}</button>
                              <button type="button" onClick={() => moveDriveFile(file)}><FolderPlus size={14} />移动到文件夹</button>
                              <button type="button" className="danger-action" onClick={() => deleteDriveFile(file)}><Trash2 size={14} />删除文件</button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {visibleFiles.length === 0 && (
                    <tr><td colSpan={6} className="empty-files">
                      <Search size={20} /><span>{files.length === 0 ? '还没有文件' : '没有找到匹配的文件'}</span>
                      {files.length === 0
                        ? repositories.length === 0
                          ? <button type="button" onClick={() => setModal('repository')}>先连接仓库</button>
                          : <button type="button" onClick={() => fileInput.current?.click()}>上传第一个文件</button>
                        : <button type="button" onClick={() => setSearch('')}>清除搜索</button>}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <button className="view-all-button" type="button" onClick={() => { setActiveFolder('全部文件'); setActiveNav('全部文件'); setSearch('') }}>查看全部文件 <ChevronRight size={15} /></button>
          </section>

          <footer className="page-footer"><span><span className="footer-dot" />所有系统运行正常</span><span>由 Cloudflare 与 GitHub 提供支持 <Cloud size={14} /></span></footer>
        </div>
      </main>

      {modal && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null) }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <button className="modal-close" type="button" aria-label="关闭" onClick={() => setModal(null)}><X size={18} /></button>
            {modal === 'repository' ? (
              <>
                <span className="modal-icon github-modal-icon"><GitBranch size={22} /></span>
                <h2 id="modal-title">连接 GitHub 仓库</h2>
                <p>添加一个你拥有访问权限的私有仓库，扩展 CloudGitan 的存储空间。</p>
                <form onSubmit={addRepository}>
                  <label>仓库所有者<input required value={repoOwner} onChange={(event) => setRepoOwner(event.target.value)} placeholder="例如：octocat" /></label>
                  <label>仓库名称<input required value={repoName} onChange={(event) => setRepoName(event.target.value)} placeholder="例如：my-cloud-drive" /></label>
                  <label>CloudGitan 软配额（GB）<input type="number" min="1" max="1000" required value={repoCapacity} onChange={(event) => setRepoCapacity(Number(event.target.value))} /></label>
                  <div className="modal-note"><ShieldCheck size={15} />仓库需为私有仓库，连接后文件仍由你掌控。</div>
                  <button className="button button-primary modal-submit" type="submit" disabled={pending}>{pending ? '正在验证仓库…' : <><GitBranch size={16} />连接仓库</>}</button>
                </form>
              </>
            ) : modal === 'folder' ? (
              <>
                <span className="modal-icon folder-modal-icon"><FolderPlus size={22} /></span>
                <h2 id="modal-title">新建文件夹</h2>
                <p>为你的文件创建一个新的文件夹。</p>
                <form onSubmit={createFolder}>
                  <label>文件夹名称<input autoFocus required value={folderName} onChange={(event) => setFolderName(event.target.value)} placeholder="例如：灵感收集" /></label>
                  <button className="button button-primary modal-submit" type="submit" disabled={pending}>{pending ? '正在创建…' : <><Check size={16} />创建文件夹</>}</button>
                </form>
              </>
            ) : modal === 'share' ? (
              <>
                <span className="modal-icon github-modal-icon"><Share2 size={22} /></span>
                <h2 id="modal-title">分享文件</h2>
                <p className="share-file-name">{shareTarget?.name}</p>
                <div className="share-warning"><span className="share-warning-dot" />任何拿到链接的人都可以免登录下载此文件。</div>
                <form onSubmit={makeShareLink}>
                  <label>链接有效期
                    <select className="share-expiry-select" value={shareExpiryDays ?? 'never'} onChange={(event) => setShareExpiryDays(event.target.value === 'never' ? null : Number(event.target.value))}>
                      <option value="1">1 天</option>
                      <option value="7">7 天（推荐）</option>
                      <option value="30">30 天</option>
                      <option value="never">永久有效</option>
                    </select>
                  </label>
                  <button className="button button-primary modal-submit" type="submit" disabled={pending}>{pending ? '处理中…' : <><Share2 size={16} />生成并复制链接</>}</button>
                </form>
                {shareUrl && <div className="share-generated">
                  <label htmlFor="share-link-input">分享链接（令牌仅显示这一次）</label>
                  <div className="share-link-row"><input id="share-link-input" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} /><button type="button" aria-label="复制分享链接" onClick={copyShareLink}><Copy size={15} /></button></div>
                </div>}
                <div className="share-list">
                  <strong>有效链接 · {shares.length}</strong>
                  {shares.map((share) => (
                    <div className="share-list-item" key={share.id}>
                      <span>{share.expiresAt ? `${new Date(share.expiresAt).toLocaleDateString('zh-CN')} 过期` : '永久有效'}</span>
                      <button type="button" disabled={pending} onClick={() => revokeShareLink(share)}>撤销</button>
                    </div>
                  ))}
                  {shares.length === 0 && <span className="share-empty">还没有有效的分享链接</span>}
                </div>
              </>
            ) : modal === 'users' ? (
              <>
                <span className="modal-icon folder-modal-icon"><Users size={22} /></span>
                <h2 id="modal-title">账户与权限</h2>
                <p>首个 CloudGitan 账户为管理员；管理员可以管理后续 GitHub 账户的角色。</p>
                <div className="admin-users-list">
                  {users.map((account) => (
                    <div className="admin-user-row" key={account.id}>
                      {account.avatarUrl ? <img src={account.avatarUrl} alt="" /> : <span className="admin-user-initial">{account.login[0]?.toUpperCase()}</span>}
                      <div><strong>{account.name || account.login}</strong><small>@{account.login} · {account.files} 个文件</small></div>
                      <select aria-label={`${account.login} 的角色`} value={account.role} disabled={pending} onChange={(event) => changeUserRole(account, event.target.value as UserRole)}>
                        <option value="member">成员</option>
                        <option value="admin">管理员</option>
                      </select>
                    </div>
                  ))}
                  {users.length === 0 && <div className="admin-empty">尚无账户记录</div>}
                </div>
              </>
            ) : (
              <>
                <span className="modal-icon github-modal-icon"><Settings size={22} /></span>
                <h2 id="modal-title">账户设置</h2>
                <p>GitHub 授权与 CloudGitan 账户信息。</p>
                <div className="settings-account">
                  {user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : <span>{avatarInitial}</span>}
                  <div><strong>{displayName}</strong><small>@{user?.login} · {user?.role === 'admin' ? '管理员' : '成员'}</small></div>
                </div>
                <div className="settings-actions">
                  {user?.role === 'admin' && <button className="button button-secondary" type="button" onClick={loadAdminUsers}><Users size={16} />管理账户</button>}
                  <button className="button button-secondary signout-button" type="button" onClick={signOut}><LogOut size={16} />退出 GitHub 登录</button>
                </div>
                <div className="modal-note"><ShieldCheck size={15} />令牌使用 AES-GCM 加密后保存在私有控制仓库中。</div>
              </>
            )}
          </section>
        </div>
      )}
      {toast && <div className="toast-message" role="status"><Check size={16} />{toast}</div>}
    </div>
  )
}

export default App
