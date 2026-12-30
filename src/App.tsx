import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  PanelLeftOpen,
  Share2,
  Sun,
  Moon,
  LogOut,
  Settings,
  Check,
  Copy,
  X,
  WifiOff,
  ChevronDown,
  Plus,
} from 'lucide-react';
import { AuthView } from './components/AuthView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';
import { ToastContainer, type ToastItem } from './components/Toast.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
const ChatWorkspace = lazy(() => import('./components/ChatWorkspace.tsx').then((m) => ({ default: m.ChatWorkspace })));
const ImageStudio = lazy(() => import('./components/ImageStudio.tsx').then((m) => ({ default: m.ImageStudio })));
const FileAnalysisView = lazy(() => import('./components/FileAnalysisView.tsx').then((m) => ({ default: m.FileAnalysisView })));
const AIToolsView = lazy(() => import('./components/AIToolsView.tsx').then((m) => ({ default: m.AIToolsView })));
const SettingsView = lazy(() => import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView })));
const HelpView = lazy(() => import('./components/HelpView.tsx').then((m) => ({ default: m.HelpView })));
const SharedView = lazy(() => import('./components/SharedView.tsx').then((m) => ({ default: m.SharedView })));
const DashboardView = lazy(() => import('./pages/DashboardView.tsx').then((m) => ({ default: m.DashboardView })));
const PaperGeneratorView = lazy(() => import('./pages/PaperGeneratorView.tsx').then((m) => ({ default: m.PaperGeneratorView })));
const PaperEditorView = lazy(() => import('./pages/PaperEditorView.tsx').then((m) => ({ default: m.PaperEditorView })));
const MyPapersView = lazy(() => import('./pages/MyPapersView.tsx').then((m) => ({ default: m.MyPapersView })));
const BookLibraryView = lazy(() => import('./pages/BookLibraryView.tsx').then((m) => ({ default: m.BookLibraryView })));
const KnowledgeBaseView = lazy(() => import('./pages/KnowledgeBaseView.tsx').then((m) => ({ default: m.KnowledgeBaseView })));
const QuestionBankView = lazy(() => import('./pages/QuestionBankView.tsx').then((m) => ({ default: m.QuestionBankView })));
const TemplatesView = lazy(() => import('./pages/TemplatesView.tsx').then((m) => ({ default: m.TemplatesView })));
const AnswerKeyView = lazy(() => import('./pages/AnswerKeyView.tsx').then((m) => ({ default: m.AnswerKeyView })));
const QualityCheckerView = lazy(() => import('./pages/QualityCheckerView.tsx').then((m) => ({ default: m.QualityCheckerView })));
import {
  deletePaperById,
  deleteQuestionBankItem,
  duplicatePaperById,
  loadActivityLog,
  loadQuestionBank,
  loadSavedPapers,
  loadSchoolSettings,
  savePaper,
  saveQuestionBankItem,
  saveSchoolSettings,
} from './services/paperStorage.ts';
import { PAPER_TEMPLATES, QUESTION_TYPE_LABELS } from './data/educationData.ts';
import { apiFetch, consumeSsePost, setSessionToken, uploadFileWithProgress } from './lib/api.ts';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';
import type {
  AIToolItem,
  AppView,
  ChatMessage,
  Conversation,
  ModelDescriptor,
  SafeUser,
  UploadedFileMeta,
  UserSettings,
} from './types.ts';
import type {
  ActivityItem,
  ExamPaper,
  PaperGeneratorConfig,
  PaperSection,
  QuestionBankItem,
  QuestionType,
  SchoolSettings,
} from './types/paper.ts';

interface PendingAttachment {
  id: string;
  file?: UploadedFileMeta;
  name: string;
  progress: number;
  error?: string;
}

const VIEW_PATHS: Record<AppView, string> = {
  dashboard: '/dashboard',
  my_papers: '/my-papers',
  library: '/library',
  knowledge_base: '/knowledge-base',
  question_bank: '/question-bank',
  templates: '/templates',
  tools: '/tools',
  explore: '/explore',
  chat: '/',
  files: '/document-analysis',
  images: '/image-studio',
  paper_generator: '/create-paper',
  paper_editor: '/editor',
  answer_key: '/answer-key',
  quality_checker: '/quality-checker',
  settings: '/settings',
  help: '/help',
};

const PATH_TO_VIEW = new Map<string, AppView>(
  Object.entries(VIEW_PATHS).map(([view, path]) => [path, view as AppView]),
);

function parseRouteFromLocation(): { view: AppView; convId: string | null } {
  if (typeof window === 'undefined') return { view: 'chat', convId: null };
  const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const view =
    cleanPath === '/ai-assistant' ? 'chat' : PATH_TO_VIEW.get(cleanPath) || 'chat';
  const params = new URLSearchParams(window.location.search);
  return { view, convId: view === 'chat' ? params.get('c') : null };
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [sharedToken, setSharedToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });

  const [user, setUser] = useState<SafeUser | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [selectedModel, setSelectedModel] = useState('gemini-helium');
  const [themePreference, setThemePreference] = useState<'light' | 'dark' | 'system'>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('pb_theme')) {
      const saved = window.localStorage.getItem('pb_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    }
    return 'light';
  });

  const [activeView, setActiveViewState] = useState<AppView>(() => parseRouteFromLocation().view);
  const [pendingEditorNavigation, setPendingEditorNavigation] = useState<AppView | null>(null);
  const [pendingEditorLogout, setPendingEditorLogout] = useState(false);
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    () => parseRouteFromLocation().convId,
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeToolId, setActiveToolId] = useState('chat');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [headerModelOpen, setHeaderModelOpen] = useState(false);
  const [shareModal, setShareModal] = useState<{ url: string; token: string; convId: string } | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  // Educational Paper Buddy workspace state (localStorage persisted)
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings>(() => loadSchoolSettings());
  const [savedPapers, setSavedPapers] = useState<ExamPaper[]>([]);
  const [questionBank, setQuestionBank] = useState<QuestionBankItem[]>([]);
  const [activityLog, setActivityLog] = useState<ActivityItem[]>([]);
  const [activePaper, setActivePaper] = useState<ExamPaper | null>(null);
  const [generatorPrefill, setGeneratorPrefill] = useState<Partial<PaperGeneratorConfig> | null>(null);
  const [generatorKey, setGeneratorKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const conversationLoadRef = useRef<AbortController | null>(null);
  const editorDirtyRef = useRef(false);
  const lastSavedEditorPaperRef = useRef<ExamPaper | null>(null);
  const pauseEditorAutosaveRef = useRef<() => void>(() => {});
  const resumeEditorAutosaveRef = useRef<() => void>(() => {});

  const setActiveView = (nextView: AppView) => {
    if (activeViewRef.current === 'paper_editor' && nextView !== 'paper_editor' && editorDirtyRef.current) {
      pauseEditorAutosaveRef.current();
      setPendingEditorNavigation(nextView);
      setPendingEditorLogout(false);
      return;
    }
    setPendingEditorNavigation(null);
    setPendingEditorLogout(false);
    setActiveViewState(nextView);
  };

  const refreshPaperActivity = useCallback(() => {
    setActivityLog(loadActivityLog(user?.id));
  }, [user?.id]);

  useEffect(() => {
    if (!user) {
      setSchoolSettings(loadSchoolSettings());
      setSavedPapers([]);
      setQuestionBank([]);
      setActivityLog([]);
      setActivePaper(null);
      return;
    }
    const papers = loadSavedPapers(user.id);
    setSchoolSettings(loadSchoolSettings(user.id));
    setSavedPapers(papers);
    setQuestionBank(loadQuestionBank(user.id));
    setActivityLog(loadActivityLog(user.id));
    setActivePaper(papers[0] ?? null);
  }, [user?.id]);

  const handleEditorDirtyChange = useCallback(
    (
      dirty: boolean,
      savedPaper?: ExamPaper,
      autosaveControls?: { pause: () => void; resume: () => void },
    ) => {
      editorDirtyRef.current = dirty;
      if (savedPaper) lastSavedEditorPaperRef.current = savedPaper;
      if (autosaveControls) {
        pauseEditorAutosaveRef.current = autosaveControls.pause;
        resumeEditorAutosaveRef.current = autosaveControls.resume;
      }
    },
    [],
  );

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Load model catalog
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/models', { signal: controller.signal })
      .then((res) => res.json())
      .then((data: { models?: ModelDescriptor[]; defaultTextModel?: string }) => {
        if (Array.isArray(data.models)) setModels(data.models);
        if (data.defaultTextModel) setSelectedModel(data.defaultTextModel);
      })
      .catch((error: unknown) => {
        if (!isAbortError(error)) console.error('Could not load available models.', error);
      });
    return () => controller.abort();
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        themePreference === 'dark' ||
        (themePreference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    try {
      window.localStorage.setItem('pb_theme', themePreference);
    } catch {
      // ignore storage errors
    }
    if (themePreference === 'system') {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
  }, [themePreference]);

  const loadConversations = useCallback(
    async (query?: string, signal?: AbortSignal) => {
      if (!user) return;
      try {
        const qs = query ? `?q=${encodeURIComponent(query)}` : '';
        const res = await apiFetch<{ conversations: Conversation[] }>(`/api/conversations${qs}`, { signal });
        setConversations(res.conversations);
      } catch (error) {
        if (!signal?.aborted && !isAbortError(error)) {
          console.error('Could not load conversations.', error);
        }
      }
    },
    [user],
  );

  // Refresh conversation list on user sign-in or search change
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadConversations(searchQuery, controller.signal);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [user, searchQuery, loadConversations]);

  // Keep browser URL and Back/Forward history in sync with active view
  useEffect(() => {
    if (sharedToken) return;
    const onPopState = () => {
      const next = parseRouteFromLocation();
      setActiveView(next.view);
      setActiveConversationId(next.convId);
      if (!next.convId) setMessages([]);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [sharedToken]);

  useEffect(() => {
    if (!user || activeView !== 'chat' || !activeConversationId || loadingMessages || isStreaming) return;
    if (messages.some((m) => m.conversationId === activeConversationId)) return;
    const controller = new AbortController();
    setLoadingMessages(true);
    apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/api/conversations/${activeConversationId}`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setMessages(res.messages);
        setSelectedModel(res.conversation.model || settings?.defaultModel || 'gemini-helium');
        setActiveToolId(res.conversation.toolId || 'chat');
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) setActiveConversationId(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingMessages(false);
      });
    return () => controller.abort();
  }, [user, activeView, activeConversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (sharedToken || !user) return;
    const targetPath = VIEW_PATHS[activeView] || '/';
    const targetSearch =
      activeView === 'chat' && activeConversationId
        ? `?c=${encodeURIComponent(activeConversationId)}`
        : '';
    const nextUrl = `${targetPath}${targetSearch}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.pushState({ view: activeView, convId: activeConversationId }, '', nextUrl);
    }
  }, [activeView, activeConversationId, user, sharedToken]);

  const handleAuthenticated = (authUser: SafeUser, authSettings: UserSettings) => {
    setUser(authUser);
    setSettings(authSettings);
    setSelectedModel(authSettings.defaultModel || 'gemini-helium');
    setThemePreference(authSettings.theme || 'light');
    const route = parseRouteFromLocation();
    setActiveView(route.view);
    if (route.convId) {
      setActiveConversationId(route.convId);
    }
  };

  const handleLogout = async () => {
    if (activeViewRef.current === 'paper_editor' && editorDirtyRef.current) {
      pauseEditorAutosaveRef.current();
      setPendingEditorNavigation('dashboard');
      setPendingEditorLogout(true);
      return;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    conversationLoadRef.current?.abort();
    conversationLoadRef.current = null;
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setSessionToken(null);
    setUser(null);
    setSettings(null);
    setConversations([]);
    setMessages([]);
    setSavedPapers([]);
    setQuestionBank([]);
    setActivityLog([]);
    setActivePaper(null);
    setSchoolSettings(loadSchoolSettings());
    setActiveViewState('chat');
    setActiveConversationId(null);
    setPendingAttachments([]);
    setDraftPrompt('');
    setProfileMenuOpen(false);
    setMobileDrawerOpen(false);
    window.history.replaceState({}, '', '/');
  };

  const handleSelectConversation = async (id: string) => {
    abortRef.current?.abort();
    abortRef.current = null;
    conversationLoadRef.current?.abort();
    const controller = new AbortController();
    conversationLoadRef.current = controller;
    setIsStreaming(false);
    setActiveView('chat');
    setActiveConversationId(id);
    setLoadingMessages(true);
    try {
      const res = await apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/conversations/${id}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setMessages(res.messages);
      setSelectedModel(res.conversation.model || settings?.defaultModel || 'gemini-helium');
      setActiveToolId(res.conversation.toolId || 'chat');
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error)) {
        notify('Failed to load conversation.', 'error');
      }
    } finally {
      if (conversationLoadRef.current === controller) {
        conversationLoadRef.current = null;
        setLoadingMessages(false);
      }
    }
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    conversationLoadRef.current?.abort();
    conversationLoadRef.current = null;
    setIsStreaming(false);
    setActiveView('chat');
    setActiveConversationId(null);
    setMessages([]);
    setActiveToolId('chat');
    setDraftPrompt('');
    setPendingAttachments([]);
  };

  const handleRenameConversation = async (id: string, title: string) => {
    try {
      const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)));
      notify('Conversation renamed.', 'success');
    } catch {
      notify('Failed to rename conversation.', 'error');
    }
  };

  const handleTogglePin = async (id: string, pinned: boolean) => {
    try {
      await apiFetch(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned }),
      });
      await loadConversations(searchQuery);
    } catch {
      notify('Could not update pin state.', 'error');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        handleNewChat();
      }
      notify('Conversation deleted.', 'success');
    } catch {
      notify('Failed to delete conversation.', 'error');
    }
  };

  const handleUploadFiles = async (fileList: FileList) => {
    const items = Array.from(fileList).slice(0, 6);
    for (const file of items) {
      const tempId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setPendingAttachments((prev) => [...prev, { id: tempId, name: file.name, progress: 0 }]);
      try {
        const res = await uploadFileWithProgress<{ file: UploadedFileMeta }>(file, (pct) => {
          setPendingAttachments((prev) =>
            prev.map((p) => (p.id === tempId ? { ...p, progress: pct } : p)),
          );
        });
        setPendingAttachments((prev) =>
          prev.map((p) => (p.id === tempId ? { ...p, file: res.file, progress: 100 } : p)),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        setPendingAttachments((prev) =>
          prev.map((p) => (p.id === tempId ? { ...p, error: msg } : p)),
        );
        notify(msg, 'error');
      }
    }
  };

  const streamAssistantTurn = async (
    endpoint: string,
    payload: Record<string, unknown>,
    tempAssistantId: string,
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);

    try {
      await consumeSsePost(endpoint, payload, controller.signal, {
        onMeta: (meta) => {
          setActiveConversationId(meta.conversationId);
        },
        onDelta: (delta) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === tempAssistantId ? { ...m, content: m.content + delta } : m)),
          );
        },
        onDone: (done) => {
          const finalMsg = done.message as ChatMessage | undefined;
          if (finalMsg) {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...finalMsg, streaming: false } : m)),
            );
          }
          void loadConversations(searchQuery);
        },
        onError: (errData) => {
          const savedErr = errData.message as ChatMessage | undefined;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId
                ? savedErr
                  ? { ...savedErr, streaming: false }
                  : { ...m, error: errData.error, streaming: false }
                : m,
            ),
          );
          notify(errData.error, 'error');
          void loadConversations(searchQuery);
        },
      });
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempAssistantId ? { ...m, streaming: false } : m)),
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Streaming failed.';
        setMessages((prev) =>
          prev.map((m) => (m.id === tempAssistantId ? { ...m, error: msg, streaming: false } : m)),
        );
        notify(msg, 'error');
      }
    } finally {
      if (abortRef.current === controller) {
        setIsStreaming(false);
        abortRef.current = null;
      }
    }
  };

  const handleSend = async (overridePrompt?: string, overrideToolId?: string) => {
    const text = (overridePrompt !== undefined ? overridePrompt : draftPrompt).trim();
    const readyFiles = pendingAttachments
      .filter((a) => a.file && !a.error)
      .map((a) => a.file!);
    if ((!text && readyFiles.length === 0) || isStreaming || !user) return;

    const now = new Date().toISOString();
    const tempUserId = `u_${Date.now()}`;
    const tempAssistantId = `a_${Date.now()}`;
    const toolToUse = overrideToolId || activeToolId;

    const optimisticUser: ChatMessage = {
      id: tempUserId,
      conversationId: activeConversationId || 'pending',
      userId: user.id,
      role: 'user',
      content: text || `Analyze ${readyFiles.map((f) => f.originalName).join(', ')}`,
      model: selectedModel,
      toolId: toolToUse,
      attachments: readyFiles.map((f) => ({
        id: f.id,
        originalName: f.originalName,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        kind: f.kind,
      })),
      createdAt: now,
      updatedAt: now,
    };

    const optimisticAssistant: ChatMessage = {
      id: tempAssistantId,
      conversationId: activeConversationId || 'pending',
      userId: user.id,
      role: 'assistant',
      content: '',
      model: selectedModel,
      toolId: toolToUse,
      createdAt: now,
      updatedAt: now,
      streaming: true,
    };

    setDraftPrompt('');
    setPendingAttachments([]);
    setMessages((prev) => [...prev, optimisticUser, optimisticAssistant]);

    await streamAssistantTurn(
      '/api/chat/stream',
      {
        conversationId: activeConversationId || undefined,
        message: optimisticUser.content,
        model: selectedModel,
        toolId: toolToUse,
        fileIds: readyFiles.map((f) => f.id),
      },
      tempAssistantId,
    );
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (!activeConversationId || !user || isStreaming) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx === -1) return;
    const tempAssistantId = `regen_${Date.now()}`;
    const now = new Date().toISOString();
    setMessages((prev) => [
      ...prev.slice(0, idx),
      {
        id: tempAssistantId,
        conversationId: activeConversationId,
        userId: user.id,
        role: 'assistant',
        content: '',
        model: selectedModel,
        createdAt: now,
        updatedAt: now,
        streaming: true,
      },
    ]);
    await streamAssistantTurn(
      '/api/chat/regenerate',
      {
        conversationId: activeConversationId,
        assistantMessageId,
        model: selectedModel,
      },
      tempAssistantId,
    );
  };

  const handleEditMessage = async (messageId: string, content: string) => {
    if (!activeConversationId || !user || isStreaming) return;
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;
    const tempAssistantId = `edit_${Date.now()}`;
    const now = new Date().toISOString();
    const updatedUser: ChatMessage = { ...messages[idx], content };
    setMessages((prev) => [
      ...prev.slice(0, idx),
      updatedUser,
      {
        id: tempAssistantId,
        conversationId: activeConversationId,
        userId: user.id,
        role: 'assistant',
        content: '',
        model: selectedModel,
        createdAt: now,
        updatedAt: now,
        streaming: true,
      },
    ]);
    await streamAssistantTurn(
      '/api/chat/edit',
      {
        conversationId: activeConversationId,
        messageId,
        content,
        model: selectedModel,
      },
      tempAssistantId,
    );
  };

  const handleBranchFrom = async (messageId: string) => {
    if (!activeConversationId) return;
    try {
      const res = await apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/conversations/${activeConversationId}/branch`,
        {
          method: 'POST',
          body: JSON.stringify({ messageId }),
        },
      );
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveConversationId(res.conversation.id);
      setMessages(res.messages);
      notify('Branched into a new conversation.', 'success');
    } catch {
      notify('Failed to branch conversation.', 'error');
    }
  };

  const handleShareCurrent = async () => {
    if (!activeConversationId) return;
    try {
      const res = await apiFetch<{ shareToken: string }>(
        `/api/conversations/${activeConversationId}/share`,
        { method: 'POST' },
      );
      const url = `${window.location.origin}/?share=${encodeURIComponent(res.shareToken)}`;
      setShareModal({ url, token: res.shareToken, convId: activeConversationId });
      setCopiedShare(false);
    } catch {
      notify('Could not create share link.', 'error');
    }
  };

  const handleQuickToggleTheme = () => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    const nextTheme = isCurrentlyDark ? 'light' : 'dark';
    setThemePreference(nextTheme);
    if (user && settings) {
      setSettings({ ...settings, theme: nextTheme });
      void apiFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ theme: nextTheme }),
      }).catch(() => {});
    }
  };

  const openGeneratorWith = (prefill: Partial<PaperGeneratorConfig> | null) => {
    setGeneratorPrefill(prefill);
    setGeneratorKey((k) => k + 1);
    setActiveView('paper_generator');
  };

  const handleSavePaperRecord = useCallback(
    (paper: ExamPaper): boolean => {
      try {
        const next = savePaper(paper, user?.id);
        setSavedPapers(next);
        setActivePaper(paper);
        refreshPaperActivity();
        return true;
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not save paper changes.', 'error');
        return false;
      }
    },
    [notify, refreshPaperActivity],
  );

  const resolveEditorNavigation = (action: 'save' | 'discard') => {
    if (!pendingEditorNavigation) return;
    if (action === 'save' && activePaper && !handleSavePaperRecord(activePaper)) return;
    if (action === 'discard' && lastSavedEditorPaperRef.current) {
      setActivePaper(lastSavedEditorPaperRef.current);
    }
    editorDirtyRef.current = false;
    const destination = pendingEditorNavigation;
    const shouldLogout = pendingEditorLogout;
    setPendingEditorNavigation(null);
    setPendingEditorLogout(false);
    if (shouldLogout) {
      void handleLogout();
      return;
    }
    setActiveViewState(destination);
  };

  const handleDuplicatePaperRecord = (id: string) => {
    const { papers, copy } = duplicatePaperById(id, user?.id);
    setSavedPapers(papers);
    if (copy) {
      setActivePaper(copy);
      notify('Paper duplicated.', 'success');
    }
    refreshPaperActivity();
  };

  const handleDeletePaperRecord = (id: string) => {
    const next = deletePaperById(id, user?.id);
    setSavedPapers(next);
    if (activePaper?.id === id) {
      setActivePaper(next[0] ?? null);
    }
    refreshPaperActivity();
    notify('Paper deleted.', 'info');
  };

  const handleSaveQuestionItem = (item: QuestionBankItem) => {
    setQuestionBank(saveQuestionBankItem(item, user?.id));
    refreshPaperActivity();
  };

  const handleDeleteQuestionItem = (id: string) => {
    setQuestionBank(deleteQuestionBankItem(id, user?.id));
  };

  const handleAddQuestionsToPaper = (items: QuestionBankItem[]) => {
    if (items.length === 0) return;
    let basePaper = activePaper;
    if (!basePaper) {
      const now = new Date().toISOString();
      basePaper = {
        id: `paper_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        title: `${items[0].className} ${items[0].subject} — Custom Paper`,
        schoolName: schoolSettings.schoolName,
        schoolTagline: schoolSettings.schoolTagline,
        schoolLogoDataUrl: schoolSettings.schoolLogoDataUrl,
        examTitle: 'Custom Classroom Assessment',
        paperType: 'Chapter Test',
        className: items[0].className,
        subject: items[0].subject,
        board: items[0].board,
        medium: schoolSettings.defaultMedium,
        chapters: Array.from(new Set(items.map((i) => i.chapter))),
        pagesRange: '',
        duration: schoolSettings.defaultDuration,
        difficulty: 'Mixed',
        date: new Date().toISOString().slice(0, 10),
        includeStudentInfo: schoolSettings.includeStudentInfo,
        sections: [],
        createdAt: now,
        updatedAt: now,
      };
    }

    const updatedSections: PaperSection[] = structuredClone(basePaper.sections);
    items.forEach((item) => {
      let target = updatedSections.find((s) => s.type === item.type);
      if (!target) {
        target = {
          id: `sec_${item.type}_${Date.now()}_${Math.random().toString(36).slice(2, 4)}`,
          title: `Part-${updatedSections.length + 1} (${QUESTION_TYPE_LABELS[item.type]})`,
          instructions: 'Attempt all questions carefully.',
          type: item.type,
          questions: [],
        };
        updatedSections.push(target);
      }
      target.questions.push({
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: item.type,
        text: item.text,
        options: item.options ? [...item.options] : undefined,
        correctAnswer: item.correctAnswer,
        answerNotes: item.answerNotes,
        markingPoints: item.markingPoints ? [...item.markingPoints] : undefined,
        chapter: item.chapter,
        difficulty: item.difficulty,
        marks: item.marks,
      });
    });

    const updated: ExamPaper = { ...basePaper, sections: updatedSections };
    if (!handleSavePaperRecord(updated)) return;
    setActiveView('paper_editor');
    notify(`Added ${items.length} question(s) to "${updated.title}".`, 'success');
  };

  const handleSchoolSettingsUpdate = (next: SchoolSettings) => {
    setSchoolSettings(next);
    saveSchoolSettings(next, user?.id);
  };

  const handleLaunchTool = (tool: AIToolItem) => {
    if (tool.targetView === 'paper_generator') {
      const baseTypes: Record<QuestionType, { enabled: boolean; count: number; marksEach: number }> = {
        mcq: { enabled: false, count: 10, marksEach: 1 },
        short: { enabled: false, count: 6, marksEach: 2 },
        long: { enabled: false, count: 2, marksEach: 8 },
        fill_blank: { enabled: false, count: 5, marksEach: 1 },
        true_false: { enabled: false, count: 5, marksEach: 1 },
        numerical: { enabled: false, count: 2, marksEach: 5 },
      };

      if (tool.preset === 'mcq_only') {
        openGeneratorWith({
          examTitle: 'MCQ Objective Test',
          paperType: 'Practice Paper',
          questionTypes: { ...baseTypes, mcq: { enabled: true, count: 20, marksEach: 1 } },
        });
      } else if (tool.preset === 'short_only') {
        openGeneratorWith({
          examTitle: 'Short Questions Assessment',
          paperType: 'Chapter Test',
          questionTypes: { ...baseTypes, short: { enabled: true, count: 10, marksEach: 2 } },
        });
      } else if (tool.preset === 'long_only') {
        openGeneratorWith({
          examTitle: 'Long Questions Test',
          paperType: 'Practice Paper',
          questionTypes: { ...baseTypes, long: { enabled: true, count: 4, marksEach: 8 } },
        });
      } else if (tool.preset === 'chapter_test') {
        const chTpl = PAPER_TEMPLATES.find((t) => t.id === 'tpl_chapter');
        openGeneratorWith({
          examTitle: 'Chapter Test',
          paperType: 'Chapter Test',
          duration: chTpl?.duration ?? '45 Mins',
          questionTypes: chTpl ? structuredClone(chTpl.questionTypes) : baseTypes,
        });
      } else {
        openGeneratorWith(null);
      }
      return;
    }

    if (tool.targetView === 'paper_editor' || tool.targetView === 'answer_key' || tool.targetView === 'quality_checker') {
      if (!activePaper && savedPapers.length === 0) {
        notify('Create or generate a paper first.', 'info');
        openGeneratorWith(null);
        return;
      }
      if (!activePaper && savedPapers.length > 0) {
        setActivePaper(savedPapers[0]);
      }
      setActiveView(tool.targetView);
      return;
    }

    setActiveView(tool.targetView);
  };

  const handleAnalyzeFileInChat = (file: UploadedFileMeta, starterPrompt: string) => {
    handleNewChat();
    setPendingAttachments([{ id: file.id, file, name: file.originalName, progress: 100 }]);
    if (file.kind === 'pdf') setActiveToolId('pdf_analyzer');
    setDraftPrompt(starterPrompt);
  };

  // Shared link read-only viewer
  if (sharedToken) {
    return (
      <Suspense fallback={<div className="p-6 text-sm" role="status" aria-live="polite">Loading shared conversation…</div>}>
        <SharedView
          token={sharedToken}
          onBackToApp={() => {
            window.history.replaceState({}, '', '/');
            setSharedToken(null);
          }}
        />
      </Suspense>
    );
  }

  // Auth screen when signed out
  if (!user || !settings) {
    return (
      <>
        <AuthView onAuthenticated={handleAuthenticated} onNotify={notify} />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const textModels = models.filter((m) => m.category === 'text');
  const currentModelObj = textModels.find((m) => m.id === selectedModel) || textModels[0];

  const headerTitles: Record<AppView, string> = {
    dashboard: 'Dashboard',
    chat: activeConv?.title || 'AI Assistant',
    paper_generator: 'Create New Paper',
    paper_editor: 'Paper Editor',
    my_papers: 'My Papers',
    library: 'Book Library',
    knowledge_base: 'Knowledge Base',
    question_bank: 'Question Bank',
    answer_key: 'Answer Key & Marking Scheme',
    quality_checker: 'Paper Quality Checker',
    templates: 'Paper Templates',
    tools: 'Paper Tools',
    images: 'Image Studio',
    files: 'Document Analysis',
    explore: 'Paper Tools',
    settings: 'Settings',
    help: 'Help & Support',
  };
  const headerTitle = headerTitles[activeView] || 'Paper Buddy';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-white text-black dark:bg-black dark:text-white">
      <Sidebar
        user={user}
        activeView={activeView}
        isOpen={sidebarOpen}
        mobileOpen={mobileDrawerOpen}
        onToggleDesktop={() => setSidebarOpen((open) => !open)}
        onCloseMobile={() => setMobileDrawerOpen(false)}
        onCreatePaper={() => openGeneratorWith(null)}
        onNavigate={(v) => setActiveView(v)}
        onLogout={() => void handleLogout()}
      />

      <div className="flex min-w-0 flex-1 flex-col h-full">
        {/* Top Navigation Bar */}
        <header className="no-print relative z-30 shrink-0 h-[calc(3.5rem+env(safe-area-inset-top))] md:h-14 border-b border-black/10 bg-white dark:border-white/10 dark:bg-black">
          {/* Minimal mobile header: menu, official brand mark/wordmark, and settings. */}
          <div className="md:hidden relative flex h-full box-border items-center justify-between px-3 pt-[env(safe-area-inset-top)]">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl text-black transition-colors hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
              aria-label="Open navigation menu"
            >
              <span className="h-0.5 w-5 rounded-full bg-current" />
              <span className="h-0.5 w-5 rounded-full bg-current" />
            </button>

            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-lg"
              aria-label="Go to Paper Buddy dashboard"
            >
              <BrandLogo variant="mark" size={27} />
              <span className="whitespace-nowrap font-display text-[11px] font-bold tracking-[0.12em] text-black dark:text-white">
                PAPER BUDDY
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('settings')}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-black transition-colors hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
              aria-label="Open settings"
              title="Settings"
            >
              <Settings className="h-5 w-5" />
            </button>
          </div>

          <div className="hidden md:flex h-full items-center justify-between gap-3 px-3 sm:px-5">
            <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setMobileDrawerOpen(true)}
                          className="md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-black hover:bg-black/5 hover:text-black dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                          aria-label="Open navigation menu"
                        >
                          <PanelLeftOpen className="h-4.5 w-4.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveView('dashboard')}
                          className="md:hidden shrink-0 rounded-lg"
                          aria-label="Go to Dashboard"
                        >
                          <BrandLogo variant="mark" size={28} />
                        </button>
                        <span className="truncate font-display text-sm sm:text-[15px] font-semibold text-black dark:text-white">
                          {headerTitle}
                        </span>
                      </div>
            
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {/* Scoped model selector — only shown inside AI Paper Chat */}
                        {activeView === 'chat' && (
                          <div className="relative hidden sm:block">
                            <button
                              type="button"
                              onClick={() => setHeaderModelOpen((o) => !o)}
                              className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs font-medium text-black hover:border-black/40 dark:border-white/15 dark:bg-black dark:text-white transition-colors whitespace-nowrap shrink-0"
                            >
                              {currentModelObj?.shortLabel || 'Helium'}
                              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                            </button>
                            {headerModelOpen && (
                              <>
                                <div className="fixed inset-0 z-20" onClick={() => setHeaderModelOpen(false)} />
                                <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-black/12 bg-white p-1.5 shadow-lg dark:border-white/12 dark:bg-black">
                                  {textModels.map((m) => (
                                    <button
                                      key={m.id}
                                      type="button"
                                      onClick={() => {
                                        setSelectedModel(m.id);
                                        setHeaderModelOpen(false);
                                      }}
                                      className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                                        m.id === selectedModel
                                          ? 'bg-black text-white dark:bg-white dark:text-black'
                                          : 'hover:bg-black/5 text-black dark:text-white/85 dark:hover:bg-white/10'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold">{m.label}</span>
                                        {m.id === selectedModel && <Check className="h-3.5 w-3.5" />}
                                      </div>
                                      <p
                                        className={`mt-0.5 text-[11px] ${
                                          m.id === selectedModel ? 'text-white/80 dark:text-black/75' : 'text-black/65 dark:text-white/60'
                                        }`}
                                      >
                                        {m.description}
                                      </p>
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        )}
            
                        {activeView === 'chat' && activeConversationId && (
                          <button
                            type="button"
                            onClick={() => void handleShareCurrent()}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-black/15 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white dark:hover:bg-white/10 whitespace-nowrap shrink-0"
                            title="Share conversation"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span className="hidden md:inline">Share</span>
                          </button>
                        )}
            
                        {/* Mobile primary action: Create New Paper */}
                        <button
                          type="button"
                          onClick={() => openGeneratorWith(null)}
                          className={`${activeView === 'chat' ? 'hidden' : 'flex sm:hidden'} h-9 w-9 items-center justify-center rounded-lg bg-black text-white hover:bg-black/5 dark:bg-white dark:text-black`}
                          aria-label="Create new paper"
                          title="Create new paper"
                        >
                          <Plus className="h-4.5 w-4.5" />
                        </button>
            
                        <button
                          type="button"
                          onClick={handleQuickToggleTheme}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-black hover:bg-black/5 dark:text-white/80 dark:hover:bg-white/10 transition-colors"
                          aria-label="Toggle color theme"
                          title="Toggle light/dark mode"
                        >
                          <Sun className="h-4 w-4 hidden dark:block" />
                          <Moon className="h-4 w-4 block dark:hidden" />
                        </button>
            
                        {/* User profile menu */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setProfileMenuOpen((o) => !o)}
                            className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-xs font-semibold text-white hover:bg-black/5 dark:bg-white dark:text-black transition-colors"
                            aria-label="Account menu"
                          >
                            {user.name.slice(0, 1).toUpperCase()}
                          </button>
                          {profileMenuOpen && (
                            <>
                              <div className="fixed inset-0 z-20" onClick={() => setProfileMenuOpen(false)} />
                              <div className="absolute right-0 top-full z-30 mt-2 w-56 rounded-xl border border-black/12 bg-white p-1.5 shadow-lg dark:border-white/12 dark:bg-black">
                                <div className="border-b border-black/10 px-3 py-2 dark:border-white/10">
                                  <p className="truncate text-xs font-semibold text-black dark:text-white">{user.name}</p>
                                  <p className="truncate text-[11px] text-black/65 dark:text-white/55">{user.email}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProfileMenuOpen(false);
                                    setActiveView('settings');
                                  }}
                                  className="mt-1 flex min-h-[36px] w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-black hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
                                >
                                  <Settings className="h-3.5 w-3.5" /> Settings
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleLogout()}
                                  className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-black hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
                                >
                                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
          </div>
        </header>

        {/* Main View Canvas */}
        <main className="print-reset min-h-0 flex-1 overflow-hidden">
          <ErrorBoundary resetKey={activeView}>
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center p-6 text-sm text-[#282828]/70 dark:text-white/65" role="status" aria-live="polite">
                Loading workspace…
              </div>
            }
          >
          {activeView === 'dashboard' && (
            <DashboardView
              schoolSettings={schoolSettings}
              savedPapers={savedPapers}
              questionBank={questionBank}
              activityLog={activityLog}
              onNavigate={(v) => setActiveView(v)}
              onCreatePaper={() => openGeneratorWith(null)}
              onOpenPaper={(p) => {
                setActivePaper(p);
                setActiveView('paper_editor');
              }}
              onOpenAnswerKey={(p) => {
                setActivePaper(p);
                setActiveView('answer_key');
              }}
            />
          )}

          {activeView === 'paper_generator' && (
            <PaperGeneratorView
              key={generatorKey}
              schoolSettings={schoolSettings}
              initialConfig={generatorPrefill}
              onPaperGenerated={(paper, openEditor = true) => {
                if (!handleSavePaperRecord(paper)) return;
                if (openEditor) setActiveView('paper_editor');
              }}
              onOpenAnswerKey={(paper) => {
                if (!handleSavePaperRecord(paper)) return;
                setActiveView('answer_key');
              }}
              onOpenQualityChecker={(paper) => {
                if (!handleSavePaperRecord(paper)) return;
                setActiveView('quality_checker');
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'paper_editor' && activePaper && (
            <PaperEditorView
              paper={activePaper}
              onChangePaper={setActivePaper}
              onSavePaper={handleSavePaperRecord}
              onBackToMyPapers={() => setActiveView('my_papers')}
              onOpenAnswerKey={() => setActiveView('answer_key')}
              onOpenQualityChecker={() => setActiveView('quality_checker')}
              onNotify={notify}
              onDirtyChange={handleEditorDirtyChange}
            />
          )}

          {activeView === 'paper_editor' && !activePaper && (
            <MyPapersView
              papers={savedPapers}
              onCreateNew={() => openGeneratorWith(null)}
              onEditPaper={(p) => {
                setActivePaper(p);
                setActiveView('paper_editor');
              }}
              onOpenAnswerKey={(p) => {
                setActivePaper(p);
                setActiveView('answer_key');
              }}
              onOpenQualityChecker={(p) => {
                setActivePaper(p);
                setActiveView('quality_checker');
              }}
              onDuplicatePaper={handleDuplicatePaperRecord}
              onDeletePaper={handleDeletePaperRecord}
              onNotify={notify}
            />
          )}

          {activeView === 'my_papers' && (
            <MyPapersView
              papers={savedPapers}
              onCreateNew={() => openGeneratorWith(null)}
              onEditPaper={(p) => {
                setActivePaper(p);
                setActiveView('paper_editor');
              }}
              onOpenAnswerKey={(p) => {
                setActivePaper(p);
                setActiveView('answer_key');
              }}
              onOpenQualityChecker={(p) => {
                setActivePaper(p);
                setActiveView('quality_checker');
              }}
              onDuplicatePaper={handleDuplicatePaperRecord}
              onDeletePaper={handleDeletePaperRecord}
              onNotify={notify}
            />
          )}

          {activeView === 'library' && (
            <BookLibraryView
              onGenerateFromBook={(cfg) => openGeneratorWith(cfg)}
              onNotify={notify}
            />
          )}

          {activeView === 'knowledge_base' && (
            <KnowledgeBaseView
              onGenerateFromBook={(cfg) => openGeneratorWith(cfg)}
              onNotify={notify}
            />
          )}

          {activeView === 'question_bank' && (
            <QuestionBankView
              questions={questionBank}
              activePaperTitle={activePaper?.title}
              onSaveQuestion={handleSaveQuestionItem}
              onDeleteQuestion={handleDeleteQuestionItem}
              onAddSelectedToPaper={handleAddQuestionsToPaper}
              onNotify={notify}
            />
          )}

          {activeView === 'templates' && (
            <TemplatesView onUseTemplate={(cfg) => openGeneratorWith(cfg)} />
          )}

          {activeView === 'answer_key' && (activePaper || savedPapers[0] ? (
            <AnswerKeyView
              papers={savedPapers.length > 0 ? savedPapers : [activePaper!]}
              activePaper={activePaper || savedPapers[0]}
              onSelectPaper={setActivePaper}
              onUpdatePaper={setActivePaper}
              onSavePaper={handleSavePaperRecord}
              onOpenEditor={() => setActiveView('paper_editor')}
              onOpenQualityChecker={() => setActiveView('quality_checker')}
              onNotify={notify}
            />
          ) : (
            <MyPapersView
              papers={savedPapers}
              onCreateNew={() => openGeneratorWith(null)}
              onEditPaper={(p) => {
                setActivePaper(p);
                setActiveView('paper_editor');
              }}
              onOpenAnswerKey={(p) => {
                setActivePaper(p);
                setActiveView('answer_key');
              }}
              onOpenQualityChecker={(p) => {
                setActivePaper(p);
                setActiveView('quality_checker');
              }}
              onDuplicatePaper={handleDuplicatePaperRecord}
              onDeletePaper={handleDeletePaperRecord}
              onNotify={notify}
            />
          ))}

          {activeView === 'quality_checker' && (activePaper || savedPapers[0] ? (
            <QualityCheckerView
              papers={savedPapers.length > 0 ? savedPapers : [activePaper!]}
              activePaper={activePaper || savedPapers[0]}
              onSelectPaper={setActivePaper}
              onOpenEditor={() => setActiveView('paper_editor')}
              onOpenAnswerKey={() => setActiveView('answer_key')}
            />
          ) : (
            <MyPapersView
              papers={savedPapers}
              onCreateNew={() => openGeneratorWith(null)}
              onEditPaper={(p) => {
                setActivePaper(p);
                setActiveView('paper_editor');
              }}
              onOpenAnswerKey={(p) => {
                setActivePaper(p);
                setActiveView('answer_key');
              }}
              onOpenQualityChecker={(p) => {
                setActivePaper(p);
                setActiveView('quality_checker');
              }}
              onDuplicatePaper={handleDuplicatePaperRecord}
              onDeletePaper={handleDeletePaperRecord}
              onNotify={notify}
            />
          ))}

          {activeView === 'chat' && (
            <ChatWorkspace
              messages={messages}
              models={models}
              selectedModel={selectedModel}
              activeToolId={activeToolId}
              isStreaming={isStreaming}
              loadingMessages={loadingMessages}
              sendOnEnter={settings.sendOnEnter}
              fontSize={settings.fontSize}
              draftPrompt={draftPrompt}
              pendingAttachments={pendingAttachments}
              onDraftChange={setDraftPrompt}
              onModelChange={setSelectedModel}
              onClearTool={() => setActiveToolId('chat')}
              onSend={() => void handleSend()}
              onStop={handleStop}
              onRegenerate={(id) => void handleRegenerate(id)}
              onEditMessage={(id, c) => void handleEditMessage(id, c)}
              onBranchFrom={(id) => void handleBranchFrom(id)}
              onUploadFiles={(fl) => void handleUploadFiles(fl)}
              onRemoveAttachment={(id) =>
                setPendingAttachments((prev) => prev.filter((p) => p.id !== id))
              }
              onOpenImageStudio={() => setActiveView('images')}
              onSelectSuggestedPrompt={(prompt, toolId, action) => {
                if (action === 'images') {
                  setActiveView('images');
                } else {
                  setActiveToolId(toolId);
                  setDraftPrompt(prompt);
                }
              }}
              onNotify={notify}
              conversations={conversations}
              activeConversationId={activeConversationId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onNewChat={handleNewChat}
              onSelectConversation={(id) => void handleSelectConversation(id)}
              onRenameConversation={handleRenameConversation}
              onTogglePinConversation={handleTogglePin}
              onDeleteConversation={handleDeleteConversation}
            />
          )}

          {activeView === 'images' && <ImageStudio onNotify={notify} />}

          {activeView === 'files' && (
            <FileAnalysisView onAnalyzeInChat={handleAnalyzeFileInChat} onNotify={notify} />
          )}

          {(activeView === 'tools' || activeView === 'explore') && (
            <AIToolsView mode={activeView} onLaunchTool={handleLaunchTool} />
          )}

          {activeView === 'settings' && (
            <SettingsView
              user={user}
              settings={settings}
              schoolSettings={schoolSettings}
              models={models}
              onUserUpdated={setUser}
              onSettingsUpdated={(s) => {
                setSettings(s);
                setThemePreference(s.theme);
                setSelectedModel(s.defaultModel);
              }}
              onSchoolSettingsUpdated={handleSchoolSettingsUpdate}
              onClearedHistory={() => {
                setConversations([]);
                handleNewChat();
              }}
              onAccountDeleted={() => {
                void handleLogout();
                notify('Your account has been permanently deleted.', 'info');
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'help' && <HelpView />}
          </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Share modal */}
      {pendingEditorNavigation && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="unsaved-editor-title"
          aria-describedby="unsaved-editor-description"
        >
          <div className="w-full max-w-md rounded-xl border border-black/12 bg-white p-6 shadow-xl dark:border-white/12 dark:bg-black">
            <h2 id="unsaved-editor-title" className="font-display text-lg font-semibold text-black dark:text-white">
              Unsaved paper changes
            </h2>
            <p id="unsaved-editor-description" className="mt-2 text-sm text-black/75 dark:text-white/65">
              Save your latest edits before leaving, discard them, or continue editing.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => resolveEditorNavigation('discard')}
                className="min-h-[40px] rounded-lg border border-black/15 px-4 py-2 text-sm font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
              >
                Discard changes
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingEditorNavigation(null);
                  setPendingEditorLogout(false);
                  resumeEditorAutosaveRef.current();
                }}
                className="min-h-[40px] rounded-lg border border-black/15 px-4 py-2 text-sm font-medium text-black hover:bg-black/5 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
              >
                Continue editing
              </button>
              <button
                type="button"
                onClick={() => resolveEditorNavigation('save')}
                className="min-h-[40px] rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-black/5 dark:bg-white dark:text-black"
              >
                Save and leave
              </button>
            </div>
          </div>
        </div>
      )}

      {shareModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-black/12 bg-white p-6 shadow-xl dark:border-white/12 dark:bg-black">
            <div className="flex items-center justify-between">
              <h2 id="share-modal-title" className="font-display text-lg font-semibold text-black dark:text-white">
                Share conversation
              </h2>
              <button
                type="button"
                onClick={() => setShareModal(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-black/70 hover:bg-black/5 hover:text-black dark:text-white/65 dark:hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-black/75 dark:text-white/65">
              Anyone with this link can view a read-only snapshot of this conversation.
            </p>
            <div className="mt-4 flex items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label="Share link URL"
                value={shareModal.url}
                className="flex-1 min-h-[38px] rounded-lg border border-black/15 bg-white px-3 py-2 text-xs font-mono text-black dark:border-white/15 dark:bg-black dark:text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareModal.url);
                    setCopiedShare(true);
                    notify('Share link copied.', 'success');
                  } catch {
                    notify('Could not copy link.', 'error');
                  }
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-black/5 dark:bg-white dark:text-black whitespace-nowrap"
              >
                {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedShare ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="mt-4 flex justify-between items-center pt-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(`/api/conversations/${shareModal.convId}/share`, { method: 'DELETE' });
                    setShareModal(null);
                    notify('Share link revoked.', 'info');
                  } catch {
                    notify('Failed to revoke link.', 'error');
                  }
                }}
                className="text-xs font-medium text-black hover:underline dark:text-white"
              >
                Revoke link
              </button>
              <button
                type="button"
                onClick={() => setShareModal(null)}
                className="text-xs font-medium text-black/80 hover:text-black dark:text-white/75 dark:hover:text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline indicator */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-[80] flex items-center gap-2 rounded-xl bg-black px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="h-3.5 w-3.5" />
          You are offline. Cached views are still available.
        </div>
      )}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
