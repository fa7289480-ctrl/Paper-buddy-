import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  RotateCcw,
  Square,
  X,
  ChevronDown,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  PenTool,
  BookOpen,
  Code2,
  Lightbulb,
  FilePlus2,
  ListChecks,
  KeyRound,
  ShieldCheck,
  BookMarked,
  History,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { containsUrdu } from '../utils/textUtils.ts';
import {
  AI_TOOLS,
  SUGGESTED_PROMPTS,
  formatBytes,
  formatTime,
  type ChatMessage,
  type Conversation,
  type ModelDescriptor,
  type UploadedFileMeta,
} from '../types.ts';

interface PendingAttachment {
  id: string;
  file?: UploadedFileMeta;
  name: string;
  progress: number;
  error?: string;
}

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  models: ModelDescriptor[];
  selectedModel: string;
  activeToolId: string;
  isStreaming: boolean;
  loadingMessages: boolean;
  sendOnEnter: boolean;
  fontSize: 'compact' | 'default' | 'comfortable';
  draftPrompt: string;
  pendingAttachments: PendingAttachment[];
  onDraftChange: (v: string) => void;
  onModelChange: (modelId: string) => void;
  onClearTool: () => void;
  onSend: () => void;
  onStop: () => void;
  onRegenerate: (assistantMessageId: string) => void;
  onEditMessage: (messageId: string, content: string) => void;
  onBranchFrom: (messageId: string) => void;
  onUploadFiles: (files: FileList) => void;
  onRemoveAttachment: (id: string) => void;
  onOpenImageStudio: () => void;
  onSelectSuggestedPrompt: (prompt: string, toolId: string, action: 'chat' | 'upload' | 'images') => void;
  onNotify: (msg: string, tone: 'success' | 'error' | 'info') => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onTogglePinConversation: (id: string, pinned: boolean) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
}

const PROMPT_ICONS: Record<string, React.ReactNode> = {
  ai_paper_generator: <FilePlus2 className="h-4 w-4 text-[#080925] dark:text-white" />,
  mcq_generator: <ListChecks className="h-4 w-4 text-[#080925] dark:text-white" />,
  chapter_test_tool: <BookMarked className="h-4 w-4 text-[#080925] dark:text-white" />,
  short_q_generator: <PenTool className="h-4 w-4 text-[#080925] dark:text-white" />,
  quality_checker_tool: <ShieldCheck className="h-4 w-4 text-[#080925] dark:text-white" />,
  answer_key_tool: <KeyRound className="h-4 w-4 text-[#080925] dark:text-white" />,
  writer: <PenTool className="h-4 w-4 text-[#080925] dark:text-white" />,
  study_assistant: <BookOpen className="h-4 w-4 text-[#080925] dark:text-white" />,
  pdf_analyzer: <FileText className="h-4 w-4 text-[#080925] dark:text-white" />,
  image_gen: <ImageIcon className="h-4 w-4 text-[#080925] dark:text-white" />,
  code_assistant: <Code2 className="h-4 w-4 text-[#080925] dark:text-white" />,
  brainstorm: <Lightbulb className="h-4 w-4 text-[#080925] dark:text-white" />,
};

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  messages,
  models,
  selectedModel,
  activeToolId,
  isStreaming,
  loadingMessages,
  sendOnEnter,
  fontSize,
  draftPrompt,
  pendingAttachments,
  onDraftChange,
  onModelChange,
  onClearTool,
  onSend,
  onStop,
  onRegenerate,
  onEditMessage,
  onBranchFrom,
  onUploadFiles,
  onRemoveAttachment,
  onOpenImageStudio,
  onSelectSuggestedPrompt,
  onNotify,
  conversations,
  activeConversationId,
  searchQuery,
  onSearchChange,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onTogglePinConversation,
  onDeleteConversation,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameConvTitle, setRenameConvTitle] = useState('');
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const pinnedConversations = conversations.filter((c) => c.pinned);
  const recentConversations = conversations.filter((c) => !c.pinned);

  const startRenameConv = (c: Conversation) => {
    setRenamingConvId(c.id);
    setRenameConvTitle(c.title);
  };

  const commitRenameConv = async () => {
    if (!renamingConvId) return;
    const trimmed = renameConvTitle.trim();
    const id = renamingConvId;
    setRenamingConvId(null);
    if (trimmed) await onRenameConversation(id, trimmed);
  };

  const textModels = models.filter((m) => m.category === 'text');
  const activeModel = textModels.find((m) => m.id === selectedModel) || textModels[0];
  const activeTool = activeToolId !== 'chat' ? AI_TOOLS.find((t) => t.id === activeToolId) : undefined;

  const fontClass =
    fontSize === 'compact' ? 'text-[14px]' : fontSize === 'comfortable' ? 'text-[16px]' : 'text-[15px]';

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draftPrompt]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom < 200 || isStreaming) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, isStreaming]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 180);
  };

  const scrollToBottom = () => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify('Clipboard access denied.', 'error');
    }
  };

  const toggleVoiceInput = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      onNotify('Voice input is not supported in this browser.', 'info');
      return;
    }
    const recognition = new SpeechRec();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    recognition.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const transcript = last?.[0]?.transcript;
      if (transcript) {
        onDraftChange(draftPrompt ? `${draftPrompt.trim()} ${transcript}` : transcript);
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
      onNotify('Could not capture audio. Check microphone permissions.', 'error');
    };
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const canSend =
    !isStreaming &&
    (draftPrompt.trim().length > 0 || pendingAttachments.some((p) => p.file && !p.error));

  const draftIsUrdu = containsUrdu(draftPrompt);

  const renderComposer = (centered: boolean) => (
    <div className={`w-full ${centered ? 'max-w-[760px]' : 'max-w-[820px]'} mx-auto`}>
      {activeTool && (
        <div className="mb-2 flex items-center justify-between rounded-lg border border-[#080925]/15 bg-white px-3.5 py-2 text-xs text-[#080925] dark:border-white/15 dark:bg-[#10132C] dark:text-white">
          <span>
            Mode: <strong>{activeTool.name}</strong> · {activeTool.capability}
          </span>
          <button
            type="button"
            onClick={onClearTool}
            className="rounded p-1 hover:bg-[#080925]/8 dark:hover:bg-white/10"
            aria-label="Exit tool mode"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="rounded-xl border border-[#080925]/15 bg-white shadow-sm focus-within:border-[#080925] dark:border-white/15 dark:bg-[#10132C] dark:focus-within:border-white transition-colors">
        {pendingAttachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pt-3.5">
            {pendingAttachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 rounded-lg border border-[#080925]/12 bg-[#F8F8FA] px-3 py-1.5 text-xs dark:border-white/12 dark:bg-[#080925]"
              >
                {att.file?.kind === 'csv' || att.file?.kind === 'xlsx' ? (
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#080925] dark:text-white" />
                ) : att.file?.kind === 'image' ? (
                  <ImageIcon className="h-3.5 w-3.5 text-[#080925] dark:text-white" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-[#080925] dark:text-white" />
                )}
                <span className="max-w-[160px] truncate font-medium text-[#080925] dark:text-white">{att.name}</span>
                {att.error ? (
                  <span className="text-[#991B1B] dark:text-[#FCA5A5]">Failed</span>
                ) : att.progress < 100 ? (
                  <span className="font-mono tabular-nums text-[#080925] dark:text-white">{att.progress}%</span>
                ) : att.file ? (
                  <span className="font-mono tabular-nums text-[#282828]/65 dark:text-white/55">
                    {formatBytes(att.file.sizeBytes)}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="rounded p-0.5 text-[#282828]/60 hover:text-[#991B1B] dark:text-white/55 dark:hover:text-[#FCA5A5]"
                  aria-label="Remove attachment"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <label htmlFor="chat-composer-input" className="sr-only">
          Draft message
        </label>
        <textarea
          id="chat-composer-input"
          ref={textareaRef}
          rows={centered ? 2 : 1}
          dir={draftIsUrdu ? 'rtl' : 'ltr'}
          value={draftPrompt}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (sendOnEnter && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (canSend) onSend();
            }
          }}
          placeholder={
            activeTool
              ? `Ask ${activeTool.name}...`
              : 'Describe the exam paper, MCQs, chapter test, or question you want to draft (English or Urdu)...'
          }
          className={`w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-relaxed text-[#080925] placeholder:text-[#282828]/50 focus:outline-none dark:text-white dark:placeholder:text-white/45 ${
            draftIsUrdu ? 'font-urdu text-right' : ''
          }`}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.md,.json,.docx,.csv,.xlsx,.png,.jpg,.jpeg,.webp,.gif"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#282828]/75 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
              title="Attach PDF, DOCX, XLSX, CSV, TXT, or image"
              aria-label="Attach file"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenImageStudio}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#282828]/75 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
              title="Open Diagram Studio"
              aria-label="Open Diagram Studio"
            >
              <ImageIcon className="h-4 w-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setModelMenuOpen((o) => !o)}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:text-white dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
              >
                {activeModel?.shortLabel || 'Helium'}
                <ChevronDown className="h-3.5 w-3.5 opacity-60" />
              </button>
              {modelMenuOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setModelMenuOpen(false)} />
                  <div className="absolute bottom-full left-0 z-30 mb-2 w-72 rounded-xl border border-[#080925]/12 bg-white p-1.5 shadow-lg dark:border-white/12 dark:bg-[#10132C]">
                    {textModels.map((m) => {
                      const selected = m.id === selectedModel;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onModelChange(m.id);
                            setModelMenuOpen(false);
                          }}
                          className={`w-full rounded-lg px-3 py-2 text-left transition-colors ${
                            selected
                              ? 'bg-[#080925] text-white dark:bg-white dark:text-[#080925]'
                              : 'hover:bg-[#080925]/6 text-[#282828] dark:text-white/85 dark:hover:bg-white/10'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">{m.label}</span>
                            {selected && <Check className="h-3.5 w-3.5" />}
                          </div>
                          <p
                            className={`mt-0.5 text-[11px] leading-snug ${
                              selected ? 'text-white/80 dark:text-[#080925]/75' : 'text-[#282828]/65 dark:text-white/60'
                            }`}
                          >
                            {m.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                isListening
                  ? 'bg-[#991B1B] text-white'
                  : 'text-[#282828]/75 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/75 dark:hover:bg-white/10 dark:hover:text-white'
              }`}
              title={isListening ? 'Stop voice input' : 'Voice input'}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#080925] text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] dark:hover:bg-white/90 transition-colors"
                title="Stop generating"
                aria-label="Stop generating"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!canSend}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#080925] text-white hover:bg-[#171B45] disabled:opacity-35 dark:bg-white dark:text-[#080925] dark:hover:bg-white/90 transition-colors"
                title="Send message"
                aria-label="Send message"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-[#282828]/60 dark:text-white/50">
        AI drafts may contain errors. Review syllabus alignment and answers before printing.
      </p>
    </div>
  );

  const renderConvRow = (c: Conversation) => {
    const isActive = activeConversationId === c.id;
    const isRenaming = renamingConvId === c.id;

    return (
      <div
        key={c.id}
        className={`group flex min-h-[38px] items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
          isActive
            ? 'bg-[#080925]/10 text-[#080925] font-semibold dark:bg-white/14 dark:text-white'
            : 'text-[#282828] hover:bg-[#080925]/5 dark:text-white/80 dark:hover:bg-white/8'
        }`}
      >
        <MessageSquare
          className={`h-3.5 w-3.5 shrink-0 ${
            isActive ? 'text-[#080925] dark:text-white' : 'text-[#282828]/55 dark:text-white/50'
          }`}
        />

        {isRenaming ? (
          <div className="flex flex-1 items-center gap-1 min-w-0">
            <input
              type="text"
              value={renameConvTitle}
              autoFocus
              aria-label="Conversation title"
              onChange={(e) => setRenameConvTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitRenameConv();
                if (e.key === 'Escape') setRenamingConvId(null);
              }}
              className="w-full min-w-0 rounded border border-[#080925] bg-white px-1.5 py-0.5 text-xs text-[#080925] focus:outline-none dark:border-white dark:bg-[#080925] dark:text-white"
            />
            <button
              type="button"
              onClick={() => void commitRenameConv()}
              className="rounded p-1 text-[#080925] hover:bg-[#080925]/10 dark:text-white"
              aria-label="Save title"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRenamingConvId(null)}
              className="rounded p-1 text-[#282828]/65 hover:bg-[#080925]/10 dark:text-white/65"
              aria-label="Cancel rename"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                onSelectConversation(c.id);
                if (window.innerWidth < 1024) setHistoryOpen(false);
              }}
              className="flex-1 truncate text-left text-[13px]"
              title={c.title}
            >
              {c.title}
            </button>
            <div className="flex shrink-0 items-center gap-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={() => void onTogglePinConversation(c.id, !c.pinned)}
                className="flex h-7 w-7 items-center justify-center rounded text-[#282828]/65 hover:bg-[#080925]/10 hover:text-[#080925] dark:text-white/60 dark:hover:bg-white/12 dark:hover:text-white"
                title={c.pinned ? 'Unpin conversation' : 'Pin conversation'}
                aria-label={c.pinned ? 'Unpin conversation' : 'Pin conversation'}
              >
                {c.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => startRenameConv(c)}
                className="flex h-7 w-7 items-center justify-center rounded text-[#282828]/65 hover:bg-[#080925]/10 hover:text-[#080925] dark:text-white/60 dark:hover:bg-white/12 dark:hover:text-white"
                title="Rename conversation"
                aria-label="Rename conversation"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => void onDeleteConversation(c.id)}
                className="flex h-7 w-7 items-center justify-center rounded text-[#282828]/65 hover:bg-[#991B1B]/10 hover:text-[#991B1B] dark:text-white/60 dark:hover:text-[#FCA5A5]"
                title="Delete conversation"
                aria-label="Delete conversation"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderAssistantToolbar = () => (
    <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#080925]/8 bg-white/80 px-4 py-2 dark:border-white/8 dark:bg-[#0C0F2A]/80 sm:px-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setHistoryOpen((o) => !o)}
          aria-expanded={historyOpen}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            historyOpen
              ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
              : 'border-[#080925]/15 bg-[#F8F8FA] text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:bg-white/6 dark:text-white dark:hover:bg-white/12'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Conversations
          {conversations.length > 0 && (
            <span className="ml-0.5 font-mono text-[11px] opacity-75">{conversations.length}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (window.innerWidth < 1024) setHistoryOpen(false);
          }}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#080925]/15 bg-white px-2.5 py-1.5 text-xs font-medium text-[#080925] hover:bg-[#080925]/6 dark:border-white/15 dark:bg-[#10132C] dark:text-white dark:hover:bg-white/10 transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </button>
      </div>
    </div>
  );

  const renderHistoryDrawer = () => {
    if (!historyOpen) return null;
    return (
      <>
        <div
          className="fixed inset-0 z-20 bg-[#080925]/35 lg:hidden"
          onClick={() => setHistoryOpen(false)}
          aria-hidden="true"
        />
        <aside
          aria-label="Conversation history"
          className="absolute inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] flex-col border-r border-[#080925]/10 bg-white shadow-xl lg:static lg:z-auto lg:shadow-none dark:border-white/10 dark:bg-[#0C0F2A]"
        >
          <div className="flex items-center justify-between border-b border-[#080925]/8 px-3.5 py-2.5 dark:border-white/8">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#282828]/70 dark:text-white/65">
              Recent Chats
            </span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#282828]/65 hover:bg-[#080925]/6 hover:text-[#080925] dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white"
              aria-label="Close conversation history"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="p-3 pb-2 space-y-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onNewChat();
                if (window.innerWidth < 1024) setHistoryOpen(false);
              }}
              className="w-full min-h-[36px] flex items-center justify-center gap-1.5 rounded-lg bg-[#080925] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] dark:hover:bg-white/90 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              New Chat
            </button>

            <div className="relative">
              <label htmlFor="assistant-chat-search" className="sr-only">
                Search chats
              </label>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#282828]/50 dark:text-white/45" />
              <input
                id="assistant-chat-search"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search chats"
                className="w-full min-h-[34px] rounded-lg border border-[#080925]/12 bg-[#F8F8FA] py-1.5 pl-8 pr-2.5 text-xs text-[#080925] placeholder:text-[#282828]/50 focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/12 dark:bg-[#080925] dark:text-white dark:placeholder:text-white/45 dark:focus:border-white"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-4">
            {pinnedConversations.length > 0 && (
              <div>
                <p className="mb-1 px-2 text-[10.5px] font-semibold uppercase tracking-wide text-[#282828]/55 dark:text-white/50">
                  Pinned
                </p>
                <div className="space-y-0.5">{pinnedConversations.map(renderConvRow)}</div>
              </div>
            )}

            <div>
              <p className="mb-1 px-2 text-[10.5px] font-semibold uppercase tracking-wide text-[#282828]/55 dark:text-white/50">
                Recent
              </p>
              {recentConversations.length === 0 && pinnedConversations.length === 0 ? (
                <p className="px-2 py-2 text-xs text-[#282828]/60 dark:text-white/55">
                  {searchQuery ? 'No matching chats.' : 'Start a conversation to save history here.'}
                </p>
              ) : (
                <div className="space-y-0.5">{recentConversations.map(renderConvRow)}</div>
              )}
            </div>
          </div>
        </aside>
      </>
    );
  };

  if (!loadingMessages && messages.length === 0) {
    return (
      <div className="relative flex h-full overflow-hidden">
        {renderHistoryDrawer()}
        <div className="flex min-w-0 flex-1 flex-col">
          {renderAssistantToolbar()}
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:px-6">
            <div className="w-full max-w-[760px] flex flex-col items-center text-center">
              <div className="mb-4">
                <BrandLogo variant="mark" size={60} />
              </div>
              <h1
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#080925] dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                What paper shall we draft?
              </h1>
              <p className="mt-2 text-sm sm:text-base text-[#282828]/75 dark:text-white/65">
                Draft MCQs, short questions, Urdu items, and marking schemes for your classes.
              </p>

              <div className="mt-6 w-full">{renderComposer(true)}</div>

              <div className="mt-6 grid w-full grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-left">
                {SUGGESTED_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => onSelectSuggestedPrompt(item.prompt, item.toolId, item.action)}
                    className="group rounded-xl border border-[#080925]/10 bg-white p-3.5 hover:border-[#080925]/35 hover:bg-[#F8F8FA] dark:border-white/10 dark:bg-[#10132C] dark:hover:border-white/30 dark:hover:bg-[#161A3D] transition-all"
                  >
                    <div className="flex items-center gap-2">
                      {PROMPT_ICONS[item.toolId]}
                      <span className="text-sm font-semibold text-[#080925] dark:text-white">{item.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#282828]/70 dark:text-white/60">{item.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full overflow-hidden">
      {renderHistoryDrawer()}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {renderAssistantToolbar()}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-6 sm:px-6"
      >
        <div className="mx-auto max-w-[820px] space-y-6">
          {loadingMessages ? (
            <div className="space-y-4 py-8">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex gap-3 animate-pulse">
                  <div className="h-8 w-8 rounded-full bg-[#080925]/10 dark:bg-white/10" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-1/3 rounded bg-[#080925]/10 dark:bg-white/10" />
                    <div className="h-4 w-3/4 rounded bg-[#080925]/10 dark:bg-white/10" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isEditing = editingId === msg.id;
              const isUrdu = containsUrdu(msg.content);

              if (isUser) {
                return (
                  <div key={msg.id} className="group flex flex-col items-end">
                    <div
                      dir={isUrdu ? 'rtl' : 'ltr'}
                      lang={isUrdu ? 'ur' : 'en'}
                      className={`max-w-[88%] sm:max-w-[78%] rounded-xl bg-[#080925] px-4 py-3 text-white dark:bg-white dark:text-[#080925] ${
                        isUrdu ? 'font-urdu text-right' : ''
                      }`}
                    >
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {msg.attachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-xs text-white dark:bg-[#080925]/10 dark:text-[#080925]"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span className="max-w-[180px] truncate">{att.originalName}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {isEditing ? (
                        <div className="space-y-2 min-w-[240px] sm:min-w-[360px]">
                          <textarea
                            rows={3}
                            value={editingText}
                            autoFocus
                            onChange={(e) => setEditingText(e.target.value)}
                            className="w-full rounded-lg bg-white/15 px-3 py-2 text-sm text-white placeholder:text-white/60 focus:outline-none focus:ring-2 focus:ring-white/40 dark:bg-[#080925]/10 dark:text-[#080925]"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="min-h-[32px] rounded-lg bg-white/15 px-3 py-1 text-xs font-medium hover:bg-white/25 dark:bg-[#080925]/10"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const trimmed = editingText.trim();
                                setEditingId(null);
                                if (trimmed) onEditMessage(msg.id, trimmed);
                              }}
                              className="min-h-[32px] rounded-lg bg-white px-3 py-1 text-xs font-semibold text-[#080925] hover:bg-white/90 dark:bg-[#080925] dark:text-white"
                            >
                              Save &amp; Resend
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className={`whitespace-pre-wrap leading-relaxed ${fontClass}`}>{msg.content}</p>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#282828]/55 dark:text-white/50">
                        <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="rounded p-1 hover:bg-[#080925]/6 hover:text-[#080925] dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                          title="Copy message"
                          aria-label="Copy message"
                        >
                          {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        </button>
                        {!isStreaming && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(msg.id);
                              setEditingText(msg.content);
                            }}
                            className="rounded p-1 hover:bg-[#080925]/6 hover:text-[#080925] dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                            title="Edit message"
                            aria-label="Edit message"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <div key={msg.id} className="group flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    <BrandLogo variant="avatar" size={30} animate={Boolean(msg.streaming && !msg.content)} />
                  </div>
                  <div className="min-w-0 flex-1">
                    {msg.error ? (
                      <div className="rounded-xl border border-[#991B1B]/25 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#FCA5A5]/30 dark:bg-[#991B1B]/20 dark:text-[#FECACA]">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                          <div className="flex-1">
                            <p>{msg.error}</p>
                            <button
                              type="button"
                              onClick={() => onRegenerate(msg.id)}
                              className="mt-2 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#991B1B]/30 bg-white px-3 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] dark:bg-transparent dark:text-[#FECACA]"
                            >
                              <RotateCcw className="h-3 w-3" /> Retry
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : msg.streaming && !msg.content ? (
                      <div className="flex items-center gap-2 py-2 text-sm text-[#282828]/75 dark:text-white/70">
                        <Loader2 className="h-4 w-4 animate-spin text-[#080925] dark:text-white" />
                        <span>Drafting response...</span>
                      </div>
                    ) : (
                      <div className={`text-[#080925] dark:text-[#F8F8FA] ${fontClass}`}>
                        <MarkdownRenderer content={msg.content} />
                      </div>
                    )}

                    {!msg.streaming && !msg.error && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#282828]/55 dark:text-white/50">
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-2 py-1 hover:bg-[#080925]/6 hover:text-[#080925] dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                          title="Copy response"
                        >
                          {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedId === msg.id ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRegenerate(msg.id)}
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-2 py-1 hover:bg-[#080925]/6 hover:text-[#080925] dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                          title="Regenerate response"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Regenerate
                        </button>
                        <button
                          type="button"
                          onClick={() => onBranchFrom(msg.id)}
                          className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-2 py-1 hover:bg-[#080925]/6 hover:text-[#080925] dark:hover:bg-white/10 dark:hover:text-white transition-colors"
                          title="Branch conversation from here"
                        >
                          <GitBranch className="h-3 w-3" />
                          Branch
                        </button>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                        {msg.tokensOut ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {(msg.tokensIn ?? 0) + msg.tokensOut} tok{msg.tokensEstimated ? ' est.' : ''}
                            </span>
                          </>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-[148px] left-1/2 -translate-x-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-[#080925]/15 bg-white text-[#080925] shadow-md hover:bg-[#F8F8FA] dark:border-white/15 dark:bg-[#10132C] dark:text-white transition-colors"
          aria-label="Scroll to bottom"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}

      <div className="shrink-0 border-t border-[#080925]/8 bg-[#F8F8FA] dark:border-white/8 dark:bg-[#080925] px-4 pb-4 pt-3 sm:px-6">
        {renderComposer(false)}
      </div>
      </div>
    </div>
  );
};
