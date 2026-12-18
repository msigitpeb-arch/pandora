import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

type UiEventStubKeys =
  | 'onStateChanged'
  | 'onOpenSettings'
  | 'consumePendingOpenSettings'
  | 'onOpenMainView'
  | 'consumePendingOpenMainView'
  | 'onQuitAndStopAllSessions'
  | 'consumePendingQuitAndStopAllSessions'
  | 'onOpenSkillShare'
  | 'consumePendingSkillShare'
  | 'onOpenPluginInstallLink'
  | 'consumePendingPluginInstallLink'
  | 'onOpenMarkdownFiles'
  | 'consumePendingMarkdownFileOpens'
  | 'onOpenSetupGuide'
  | 'onOpenFeatureTour'
  | 'onOpenCrashReport'
  | 'onToggleLeftSidebar'
  | 'onToggleRightSidebar'
  | 'onToggleWorktreePalette'
  | 'onToggleFloatingTerminal'
  | 'onTerminalShortcutCaptured'
  | 'onToggleQuickOpen'
  | 'onToggleQuickCommandsMenu'
  | 'onOpenNewWorkspace'
  | 'onOpenWorkspaceBoard'
  | 'onOpenTasks'
  | 'onToggleAgentDashboard'
  | 'onJumpToWorktreeIndex'
  | 'onJumpToTabIndex'
  | 'onWorktreeHistoryNavigate'
  | 'onRequestTabCreate'
  | 'browserTabRequestsReady'
  | 'onRequestRemoteCliBrowserScope'
  | 'onRequestTabSetProfile'
  | 'onRequestTabClose'
  | 'onBrowserPageTabShortcut'
  | 'onToggleProjectsCollapse'
  | 'onFocusBrowserAddressBar'
  | 'onShowBrowserHistory'
  | 'onFindInBrowserPage'
  | 'onReloadBrowserPage'
  | 'onBrowserHistoryNavigate'
  | 'onBrowserPagePointerDown'
  | 'onZoomBrowserPage'
  | 'onScrollBrowserPage'
  | 'onHardReloadBrowserPage'
  | 'onCloseActiveTab'
  | 'onSelectFloatingIndex'
  | 'onSwitchRecentTab'
  | 'onCtrlTabKeyDown'
  | 'onCtrlTabKeyUp'
  | 'onToggleStatusBar'
  | 'onMoveActiveTabToNewWindow'
  | 'onDictationKeyDown'
  | 'onExportPdfRequested'
  | 'onAppMenuPaste'
  | 'onAppMenuSelectionAction'
  | 'onEditableContextPaste'
  | 'onActivateWorktree'
  | 'onCreateTerminal'
  | 'onRequestTerminalCreate'
  | 'onRequestTerminalTabMount'
  | 'onPublishAgentLaunchTab'
  | 'onAgentLaunchPaneVerdict'
  | 'onLaunchRecipe'
  | 'onRevealTerminalPane'
  | 'onApplyAgentPaneActivity'
  | 'onSplitTerminal'
  | 'onRenameTerminal'
  | 'onSetPaneTitle'
  | 'onFocusTerminal'
  | 'onFocusEditorTab'
  | 'onCloseSessionTab'
  | 'onSessionTabCloseRequest'
  | 'onMoveSessionTab'
  | 'onTerminalPaneMoveToNewTabRequest'
  | 'onOpenFileFromMobile'
  | 'onRevealEditorTabFromRuntime'
  | 'onOpenDiffFromMobile'
  | 'onCloseTerminal'
  | 'onTerminalTabCloseRequest'
  | 'onWorkspaceSleep'
  | 'onProjectMovePause'
  | 'onTerminalZoom'
  | 'onSystemResumed'
  | 'onAgentSessionUploadRemoved'
  | 'onRichMarkdownContextCommand'
  | 'onFullscreenChanged'
  | 'onSleepingMailChanged'
  | 'onOpenMobilePairing'
  | 'consumePendingOpenMobilePairing'
  | 'onResumeSleepingAgents'
  | 'requestSleepingMailSnapshot'
  | 'notifySleepingMailAvailability'
  | 'replySleepingAgentWake'
  | 'onStartupDraftNotPasted'
  | 'onHistorySwipe'
  | 'setHistorySwipeAvailability'
  | 'onBotLinkPending'
  | 'consumePendingBotLink'
  | 'onWindowActiveChanged'
  | 'isWindowActive'
  | 'onWindowWillMove'
  | 'notifyWindowRevealed'
  | 'syncWindowChrome'
  | 'setMarkdownEditorFocused'
  | 'setRichMarkdownContextMenuTarget'
  | 'markPlainTextContextMenuTarget'
  | 'setTerminalInputFocused'
  | 'setFloatingFocus'
  | 'setShortcutRecorderFocused'
  | 'setSandboxedFrameFocused'

export function createTauriUiEventsStub(): Pick<PreloadApi['ui'], UiEventStubKeys> {
  const unsub = () => noopUnsubscribe
  const resolveNull = async () => null
  const resolveFalse = async () => false
  return {
    onStateChanged: unsub,
    onOpenSettings: unsub,
    consumePendingOpenSettings: resolveFalse,
    onOpenMainView: unsub,
    consumePendingOpenMainView: resolveNull,
    onQuitAndStopAllSessions: unsub,
    consumePendingQuitAndStopAllSessions: resolveFalse,
    onOpenSkillShare: unsub,
    consumePendingSkillShare: resolveNull,
    onOpenPluginInstallLink: unsub,
    consumePendingPluginInstallLink: resolveNull,
    onOpenMarkdownFiles: unsub,
    consumePendingMarkdownFileOpens: async () => [],
    onOpenSetupGuide: unsub,
    onOpenFeatureTour: unsub,
    onOpenCrashReport: unsub,
    onToggleLeftSidebar: unsub,
    onToggleRightSidebar: unsub,
    onToggleWorktreePalette: unsub,
    onToggleFloatingTerminal: unsub,
    onTerminalShortcutCaptured: unsub,
    onToggleQuickOpen: unsub,
    onToggleQuickCommandsMenu: unsub,
    onOpenNewWorkspace: unsub,
    onOpenWorkspaceBoard: unsub,
    onOpenTasks: unsub,
    onToggleAgentDashboard: unsub,
    onJumpToWorktreeIndex: unsub,
    onJumpToTabIndex: unsub,
    onWorktreeHistoryNavigate: unsub,
    onRequestTabCreate: unsub,
    browserTabRequestsReady: () => {},
    onRequestRemoteCliBrowserScope: unsub,
    onRequestTabSetProfile: unsub,
    onRequestTabClose: unsub,
    onBrowserPageTabShortcut: unsub,
    onToggleProjectsCollapse: unsub,
    onFocusBrowserAddressBar: unsub,
    onShowBrowserHistory: unsub,
    onFindInBrowserPage: unsub,
    onReloadBrowserPage: unsub,
    onBrowserHistoryNavigate: unsub,
    onBrowserPagePointerDown: unsub,
    onZoomBrowserPage: unsub,
    onScrollBrowserPage: unsub,
    onHardReloadBrowserPage: unsub,
    onCloseActiveTab: unsub,
    onSelectFloatingIndex: unsub,
    onSwitchRecentTab: unsub,
    onCtrlTabKeyDown: unsub,
    onCtrlTabKeyUp: unsub,
    onToggleStatusBar: unsub,
    onMoveActiveTabToNewWindow: unsub,
    onDictationKeyDown: unsub,
    onExportPdfRequested: unsub,
    onAppMenuPaste: unsub,
    onAppMenuSelectionAction: unsub,
    onEditableContextPaste: unsub,
    onActivateWorktree: unsub,
    onCreateTerminal: unsub,
    onRequestTerminalCreate: unsub,
    onRequestTerminalTabMount: unsub,
    onPublishAgentLaunchTab: unsub,
    onAgentLaunchPaneVerdict: unsub,
    onLaunchRecipe: unsub,
    onRevealTerminalPane: unsub,
    onApplyAgentPaneActivity: unsub,
    onSplitTerminal: unsub,
    onRenameTerminal: unsub,
    onSetPaneTitle: unsub,
    onFocusTerminal: unsub,
    onFocusEditorTab: unsub,
    onCloseSessionTab: unsub,
    onSessionTabCloseRequest: unsub,
    onMoveSessionTab: unsub,
    onTerminalPaneMoveToNewTabRequest: unsub,
    onOpenFileFromMobile: unsub,
    onRevealEditorTabFromRuntime: unsub,
    onOpenDiffFromMobile: unsub,
    onCloseTerminal: unsub,
    onTerminalTabCloseRequest: unsub,
    onWorkspaceSleep: unsub,
    onProjectMovePause: unsub,
    onTerminalZoom: unsub,
    onSystemResumed: unsub,
    onAgentSessionUploadRemoved: unsub,
    onRichMarkdownContextCommand: unsub,
    onFullscreenChanged: unsub,
    onSleepingMailChanged: unsub,
    onOpenMobilePairing: unsub,
    consumePendingOpenMobilePairing: resolveNull,
    onResumeSleepingAgents: unsub,
    requestSleepingMailSnapshot: () => {},
    notifySleepingMailAvailability: () => {},
    replySleepingAgentWake: () => {},
    onStartupDraftNotPasted: unsub,
    onHistorySwipe: unsub,
    setHistorySwipeAvailability: () => {},
    onBotLinkPending: unsub,
    consumePendingBotLink: resolveNull,
    onWindowActiveChanged: unsub,
    isWindowActive: async () => true,
    onWindowWillMove: unsub,
    notifyWindowRevealed: () => {},
    syncWindowChrome: () => {},
    setMarkdownEditorFocused: () => {},
    setRichMarkdownContextMenuTarget: () => {},
    markPlainTextContextMenuTarget: () => {},
    setTerminalInputFocused: () => {},
    setFloatingFocus: () => {},
    setShortcutRecorderFocused: () => {},
    setSandboxedFrameFocused: () => {}
  }
}
