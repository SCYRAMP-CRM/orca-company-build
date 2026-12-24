import type { AppState } from '@/store/types'
import { GOLDEN_NOW } from './sidebar-list-golden-factories.test-fixture'

const SERVER_WORKTREE_ID = 'api::/w/api-y'

/** A desktop terminal in a server workspace: the PTY is the server's, which reports it. */
export function parityServerTerminalState(): Partial<AppState> {
  return {
    tabsByWorktree: {
      [SERVER_WORKTREE_ID]: [
        {
          id: 'tab-server',
          ptyId: 'pty-server',
          worktreeId: SERVER_WORKTREE_ID,
          title: 'Terminal 1',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: GOLDEN_NOW
        }
      ]
    },
    ptyIdsByTabId: { 'tab-server': ['pty-server'] }
  }
}

/** A desktop browser tab in a server workspace: the server never sees it. */
export function parityServerBrowserTabState(): Partial<AppState> {
  return {
    browserTabsByWorktree: {
      [SERVER_WORKTREE_ID]: [
        {
          id: 'browser-server',
          worktreeId: SERVER_WORKTREE_ID,
          url: 'about:blank',
          title: '',
          loading: false,
          faviconUrl: null,
          canGoBack: false,
          canGoForward: false,
          loadError: null,
          createdAt: GOLDEN_NOW
        }
      ]
    }
  }
}
