import { useCallback, useEffect, useState } from 'react'
import { DownloadIcon, FileIcon, FolderIcon, HistoryIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { AccessNotice } from './WebCrmParts'
import { useCrmBrowserProfile } from './crm-profile-store'

const BASE = '/orca-crm/files'

type Project = { id: string; name: string }
type Folder = Project & { parentId: string | null }
type CrmFile = Project & { groupId: string | null }
type Contents = { folders: Folder[]; files: CrmFile[] }
type Version = { number: number; name: string; createdAt: string }
type Read<T> =
  | { kind: 'loading' | 'signed_out' | 'forbidden' | 'unavailable' }
  | { kind: 'ready'; data: T }

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(BASE + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal
  })
  if (!response.ok) {
    throw response
  }
  return response.json() as Promise<T>
}

async function readProjects(signal: AbortSignal): Promise<Project[]> {
  const projects: Project[] = []
  let offset: number | null = 0
  while (offset !== null) {
    const page: { projects: Project[]; nextOffset: number | null } = await read(
      `/projects?offset=${offset}`,
      signal
    )
    projects.push(...page.projects)
    offset = page.nextOffset
  }
  return projects
}

function errorKind(error: unknown): 'signed_out' | 'forbidden' | 'unavailable' {
  if (error instanceof Response) {
    if (error.status === 401) {
      return 'signed_out'
    }
    if (error.status === 403 || error.status === 404) {
      return 'forbidden'
    }
  }
  return 'unavailable'
}

function useRead<T>(key: string, loader: (signal: AbortSignal) => Promise<T>): Read<T> {
  const [result, setResult] = useState<{ key: string; read: Read<T> }>()
  useEffect(() => {
    const controller = new AbortController()
    void loader(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setResult({ key, read: { kind: 'ready', data } })
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key, read: { kind: errorKind(error) } })
        }
      }
    )
    return () => controller.abort()
  }, [key, loader])
  return result?.key === key ? result.read : { kind: 'loading' }
}

function ReadState({ kind }: { kind: Exclude<Read<unknown>['kind'], 'ready'> }): React.JSX.Element {
  const t = useTranslate()
  return kind === 'loading' ? (
    <p role="status" className="text-sm text-muted-foreground">
      {t('web.crm.files.loading', 'Loading CRM files…')}
    </p>
  ) : (
    <AccessNotice kind={kind} />
  )
}

export function WebCrmFiles(): React.JSX.Element {
  const profile = useCrmBrowserProfile()
  return profile ? <ProjectPicker key={profile.epoch} /> : <AccessNotice kind="signed_out" />
}

function ProjectPicker(): React.JSX.Element {
  const t = useTranslate()
  const projects = useRead('projects', readProjects)
  const [project, setProject] = useState('')
  if (projects.kind !== 'ready') {
    return <ReadState kind={projects.kind} />
  }
  const selected = projects.data.find((item) => item.id === project) ?? projects.data[0]
  if (!selected) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('web.crm.files.noProjects', 'No accessible CRM projects.')}
      </p>
    )
  }
  return (
    <>
      <Select value={selected.id} onValueChange={setProject}>
        <SelectTrigger
          aria-label={t('web.crm.files.project', 'CRM project')}
          className="w-full max-w-sm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {projects.data.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ProjectContents key={selected.id} project={selected} />
    </>
  )
}

function ProjectContents({ project }: { project: Project }): React.JSX.Element {
  const t = useTranslate()
  const loader = useStableFileRead<Contents>('/children', project.id)
  const contents = useRead(project.id, loader)
  const [path, setPath] = useState<Folder[]>([])
  const [versions, setVersions] = useState<CrmFile | null>(null)
  if (contents.kind !== 'ready') {
    return <ReadState kind={contents.kind} />
  }
  const current = path.at(-1)?.id ?? null
  const folders = contents.data.folders.filter((folder) => folder.parentId === current)
  const files = contents.data.files.filter((file) => file.groupId === current)
  return (
    <>
      <nav
        aria-label={t('web.crm.files.path', 'File path')}
        className="flex flex-wrap items-center gap-1"
      >
        {[project, ...path].map((item, index) => (
          <Button
            key={item.id}
            variant="ghost"
            size="sm"
            className="max-w-full"
            aria-current={index === path.length ? 'page' : undefined}
            onClick={() => setPath(path.slice(0, index))}
          >
            <span className="truncate">{item.name}</span>
          </Button>
        ))}
      </nav>
      {folders.length || files.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {folders.map((folder) => (
            <li key={folder.id} className="p-2">
              <Button
                variant="ghost"
                className="w-full min-w-0 justify-start"
                onClick={() => setPath([...path, folder])}
              >
                <FolderIcon aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{folder.name}</span>
              </Button>
            </li>
          ))}
          {files.map((file) => (
            <li
              key={file.id}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <FileIcon aria-hidden className="size-4 shrink-0" />
                <span className="break-all">{file.name}</span>
              </span>
              <span className="flex flex-wrap items-center gap-1">
                <Button asChild variant="ghost" size="sm">
                  <a download href={BASE + filePath('/download', project.id, file.id)}>
                    <DownloadIcon aria-hidden className="size-4" />
                    {t('web.crm.files.download', 'Download')}
                  </a>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setVersions(file)}>
                  <HistoryIcon aria-hidden className="size-4" />
                  {t('web.crm.files.versions', 'Versions')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('web.crm.files.empty', 'This folder is empty.')}
        </p>
      )}
      <Dialog open={versions !== null} onOpenChange={(open) => !open && setVersions(null)}>
        {versions ? (
          <DialogContent scrollable className="max-w-[calc(100%-2rem)] sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="break-all">
                {t('web.crm.files.versionTitle', 'Versions of {{name}}', { name: versions.name })}
              </DialogTitle>
            </DialogHeader>
            <FileVersions key={versions.id} project={project.id} file={versions.id} />
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  )
}

function filePath(action: string, project: string, id?: string): string {
  return `${action}?${new URLSearchParams(id ? { project, id } : { project })}`
}

function useStableFileRead<T>(action: string, project: string, id?: string) {
  return useCallback(
    (signal: AbortSignal) => read<T>(filePath(action, project, id), signal),
    [action, project, id]
  )
}

function FileVersions({ project, file }: { project: string; file: string }): React.JSX.Element {
  const t = useTranslate()
  const loader = useStableFileRead<{ versions: Version[] }>('/versions', project, file)
  const result = useRead(file, loader)
  if (result.kind !== 'ready') {
    return <ReadState kind={result.kind} />
  }
  return result.data.versions.length ? (
    <ul className="space-y-2 text-sm">
      {result.data.versions.map((version) => (
        <li key={version.number} className="break-all">
          {t('web.crm.files.versionNumber', 'Version {{number}}', { number: version.number })}
          {' · '}
          {version.name}
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted-foreground">
      {t('web.crm.files.noVersions', 'No versions were recorded.')}
    </p>
  )
}
