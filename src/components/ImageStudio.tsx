import React, { useEffect, useState } from 'react';
import { Download, Image as ImageIcon, Loader2, Trash2, AlertCircle, Wand2 } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { apiFetch, fetchProtectedBlobUrl } from '../lib/api.ts';
import { formatRelativeDate, type GeneratedImageMeta } from '../types.ts';

interface ImageStudioProps {
  onNotify: (message: string, tone: 'success' | 'error' | 'info') => void;
}

const ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;
const STYLES = [
  { id: 'none', label: 'Natural' },
  { id: 'clean black and white textbook science diagram', label: 'Exam Diagram' },
  { id: 'clean flat vector illustration', label: 'Vector Art' },
  { id: 'minimalist editorial studio photography', label: 'Editorial Photo' },
  { id: 'labeled educational line drawing on white background', label: 'Line Drawing' },
  { id: 'isometric architectural 3D render', label: 'Isometric 3D' },
];

export const ImageStudio: React.FC<ImageStudioProps> = ({ onNotify }) => {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<string>('1:1');
  const [stylePreset, setStylePreset] = useState<string>('none');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [images, setImages] = useState<GeneratedImageMeta[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [activeImage, setActiveImage] = useState<{ meta: GeneratedImageMeta; url: string } | null>(null);

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await apiFetch<{ images: GeneratedImageMeta[] }>('/api/images');
      setImages(res.images);
      const urlEntries: Record<string, string> = {};
      await Promise.all(
        res.images.slice(0, 12).map(async (img) => {
          try {
            urlEntries[img.id] = await fetchProtectedBlobUrl(`/api/images/${img.id}/file`);
          } catch {
            // skip broken
          }
        }),
      );
      setBlobUrls((prev) => ({ ...prev, ...urlEntries }));
      if (res.images[0] && urlEntries[res.images[0].id]) {
        setActiveImage({ meta: res.images[0], url: urlEntries[res.images[0].id] });
      }
    } catch {
      onNotify('Could not load diagram history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || generating) return;
    setError('');
    setGenerating(true);
    try {
      const res = await apiFetch<{ image: GeneratedImageMeta; dataUrl: string }>('/api/images/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt.trim(), aspectRatio, stylePreset }),
      });
      setImages((prev) => [res.image, ...prev]);
      setBlobUrls((prev) => ({ ...prev, [res.image.id]: res.dataUrl }));
      setActiveImage({ meta: res.image, url: res.dataUrl });
      onNotify('Diagram generated and saved.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/images/${id}`, { method: 'DELETE' });
      setImages((prev) => prev.filter((i) => i.id !== id));
      if (activeImage?.meta.id === id) setActiveImage(null);
      onNotify('Image removed.', 'success');
    } catch {
      onNotify('Failed to delete image.', 'error');
    }
  };

  const handleDownload = (meta: GeneratedImageMeta, url: string) => {
    const a = document.createElement('a');
    a.href = url;
    const ext = meta.mimeType.includes('jpeg') ? 'jpg' : meta.mimeType.includes('webp') ? 'webp' : 'png';
    a.download = `paper-buddy-${meta.id}.${ext}`;
    a.click();
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6 pb-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#080925] dark:text-white">
            Diagram Studio
          </h1>
          <p className="mt-1 text-sm text-[#282828]/75 dark:text-white/65">
            Generate clean textbook illustrations and exam diagrams with Gemini Flash Image.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleGenerate}
            className="lg:col-span-5 rounded-xl border border-[#080925]/10 bg-white p-5 space-y-5 dark:border-white/10 dark:bg-[#10132C]"
          >
            <div>
              <label htmlFor="img-prompt" className="block text-xs font-semibold text-[#080925] dark:text-white mb-2">
                Diagram prompt
              </label>
              <textarea
                id="img-prompt"
                rows={4}
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Black-and-white textbook diagram of a simple electric circuit with battery, switch, and bulb..."
                className="w-full resize-none rounded-lg border border-[#080925]/15 bg-[#F8F8FA] p-3 text-sm text-[#080925] placeholder:text-[#282828]/50 focus:border-[#080925] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#080925] dark:text-white dark:placeholder:text-white/45"
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-[#080925] dark:text-white mb-2">Aspect ratio</p>
              <div className="grid grid-cols-4 gap-1.5">
                {ASPECT_RATIOS.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectRatio(ratio)}
                    className={`min-h-[36px] rounded-lg border py-1.5 text-xs font-mono tabular-nums transition-colors ${
                      aspectRatio === ratio
                        ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
                        : 'border-[#080925]/12 text-[#282828] hover:border-[#080925]/40 dark:border-white/12 dark:text-white/80'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#080925] dark:text-white mb-2">Style preset</p>
              <div className="grid grid-cols-2 gap-1.5">
                {STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStylePreset(st.id)}
                    className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium text-left transition-colors ${
                      stylePreset === st.id
                        ? 'border-[#080925] bg-[#080925] text-white dark:border-white dark:bg-white dark:text-[#080925]'
                        : 'border-[#080925]/12 text-[#282828] hover:border-[#080925]/35 dark:border-white/12 dark:text-white/80'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B] dark:border-[#FCA5A5]/30 dark:bg-[#991B1B]/20 dark:text-[#FECACA]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={generating || prompt.trim().length < 3}
              className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-lg bg-[#080925] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#171B45] disabled:opacity-50 dark:bg-white dark:text-[#080925] transition-colors"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  Generate Diagram
                </>
              )}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-[#080925]/10 bg-white p-5 dark:border-white/10 dark:bg-[#10132C] min-h-[380px] flex flex-col">
            {generating ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-4 py-16">
                <BrandLogo variant="avatar" size={56} animate />
                <p className="text-sm font-medium text-[#080925] dark:text-white">
                  Generating diagram with Gemini...
                </p>
                <p className="text-xs text-[#282828]/65 dark:text-white/55">Usually takes 5 to 15 seconds</p>
              </div>
            ) : activeImage ? (
              <div className="flex flex-col gap-4">
                <div className="overflow-hidden rounded-lg border border-[#080925]/10 bg-[#F8F8FA] dark:border-white/10 dark:bg-[#080925] flex items-center justify-center">
                  <img
                    src={activeImage.url}
                    alt={activeImage.meta.prompt}
                    referrerPolicy="no-referrer"
                    className="max-h-[480px] w-auto object-contain"
                  />
                </div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-[#080925] dark:text-white">{activeImage.meta.prompt}</p>
                    <p className="mt-1 text-xs text-[#282828]/60 dark:text-white/55 tabular-nums">
                      {activeImage.meta.aspectRatio} · {activeImage.meta.model} · {formatRelativeDate(activeImage.meta.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDownload(activeImage.meta, activeImage.url)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925] transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(activeImage.meta.id)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#080925]/15 text-[#991B1B] hover:bg-[#FEF2F2] dark:border-white/15 dark:text-[#FCA5A5] dark:hover:bg-[#991B1B]/20"
                      aria-label="Delete image"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-16">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white mb-4">
                  <ImageIcon className="h-6 w-6" />
                </div>
                <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
                  Canvas ready
                </h2>
                <p className="mt-1 max-w-sm text-sm text-[#282828]/70 dark:text-white/60">
                  Describe an illustration or science diagram to generate printable artwork.
                </p>
              </div>
            )}
          </div>
        </div>

        <section className="space-y-3 pt-2">
          <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
            Generation history
          </h2>
          {loadingHistory ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="aspect-square rounded-xl bg-[#080925]/8 dark:bg-white/8 animate-pulse" />
              ))}
            </div>
          ) : images.length === 0 ? (
            <p className="text-sm text-[#282828]/65 dark:text-white/55">
              No generated diagrams yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {images.map((img) => {
                const url = blobUrls[img.id];
                const isActive = activeImage?.meta.id === img.id;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => url && setActiveImage({ meta: img, url })}
                    className={`group overflow-hidden rounded-xl border text-left transition-all ${
                      isActive
                        ? 'border-[#080925] ring-2 ring-[#080925]/15 dark:border-white'
                        : 'border-[#080925]/10 hover:border-[#080925]/35 dark:border-white/10'
                    } bg-white dark:bg-[#10132C]`}
                  >
                    <div className="aspect-square bg-[#F8F8FA] dark:bg-[#080925] flex items-center justify-center overflow-hidden">
                      {url ? (
                        <img
                          src={url}
                          alt={img.prompt}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="h-6 w-6 text-[#282828]/35 dark:text-white/35" />
                      )}
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-medium text-[#080925] dark:text-white">{img.prompt}</p>
                      <p className="mt-0.5 text-[11px] text-[#282828]/60 dark:text-white/55 tabular-nums">
                        {img.aspectRatio} · {formatRelativeDate(img.createdAt)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
