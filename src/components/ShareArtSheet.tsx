import React, { useEffect, useState } from 'react';
import { X, Share2, Download, Copy, Check, Send } from 'lucide-react';
import type { Product } from '../data/mockData';
import { buildShareCaption, renderProductArt, shareArtFileName } from '../lib/shareArt';
import type { ShareArtFormat } from '../lib/shareArt';
import { publishInstagramStory } from '../lib/instagram';

interface ShareArtSheetProps {
  product: Product;
  categoryLabel: string;
  /** Conta do Instagram conectada no painel: libera a publicação direta do Story */
  instagramConnected: boolean;
  onClose: () => void;
}

type PublishState = 'idle' | 'confirming' | 'publishing' | 'published';

interface RenderedArt {
  key: string;
  file?: File;
  previewUrl?: string;
  error?: string;
}

const FORMAT_OPTIONS: { id: ShareArtFormat; label: string }[] = [
  { id: 'story', label: 'Story 9:16' },
  { id: 'feed', label: 'Feed 4:5' },
];

const canShareFile = (file: File): boolean =>
  typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

export const ShareArtSheet: React.FC<ShareArtSheetProps> = ({ product, categoryLabel, instagramConnected, onClose }) => {
  const [format, setFormat] = useState<ShareArtFormat>('story');
  const [art, setArt] = useState<RenderedArt | null>(null);
  const [captionCopied, setCaptionCopied] = useState(false);
  const [actionError, setActionError] = useState('');
  const [publishState, setPublishState] = useState<PublishState>('idle');

  const renderKey = `${product.id}:${format}`;
  const isRendering = art?.key !== renderKey;
  const caption = buildShareCaption(product);

  useEffect(() => {
    let cancelled = false;
    let previewUrl: string | undefined;

    renderProductArt(product, categoryLabel, format)
      .then(blob => {
        if (cancelled) return;
        previewUrl = URL.createObjectURL(blob);
        const file = new File([blob], shareArtFileName(product, format), { type: 'image/jpeg' });
        setArt({ key: renderKey, file, previewUrl });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('[ShareArtSheet] falha ao gerar a arte', error);
        setArt({ key: renderKey, error: error instanceof Error ? error.message : 'Não foi possível gerar a arte' });
      });

    return () => {
      cancelled = true;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [product, categoryLabel, format, renderKey]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const copyCaption = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(caption);
      setCaptionCopied(true);
      return true;
    } catch {
      return false;
    }
  };

  const downloadArt = (file: File): void => {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleShare = async (): Promise<void> => {
    const file = art?.file;
    if (!file) return;
    setActionError('');

    // Copia a legenda antes de abrir o menu: o Instagram descarta texto enviado junto da imagem.
    void copyCaption();

    if (!canShareFile(file)) {
      downloadArt(file);
      return;
    }

    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('[ShareArtSheet] falha ao compartilhar', error);
      setActionError('Não foi possível abrir o compartilhamento. Baixe a imagem e poste pelo app.');
    }
  };

  // Primeiro toque pede confirmação; o segundo publica (o Story vai ao ar na hora).
  const handlePublishStory = async (): Promise<void> => {
    const file = art?.file;
    if (!file) return;
    if (publishState === 'idle') {
      setPublishState('confirming');
      return;
    }
    if (publishState !== 'confirming') return;

    setActionError('');
    setPublishState('publishing');
    try {
      await publishInstagramStory(file);
      setPublishState('published');
    } catch (error) {
      console.error('[ShareArtSheet] falha ao publicar o Story', error);
      setActionError(error instanceof Error ? error.message : 'Não foi possível publicar o Story');
      setPublishState('idle');
    }
  };

  const shareSupported = art?.file ? canShareFile(art.file) : false;
  const canPublishStory = instagramConnected && format === 'story';
  const publishLabel = {
    idle: 'Publicar Story agora',
    confirming: 'Toque de novo para confirmar',
    publishing: 'Publicando...',
    published: 'Story publicado',
  }[publishState];

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[#101418]/28 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Divulgar ${product.name}`}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[95dvh] w-full max-w-lg flex-col rounded-t-2xl bg-surface-bright shadow-2xl sm:inset-y-6 sm:bottom-auto sm:my-auto sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b hairline px-5 py-3">
          <div className="min-w-0">
            <p className="font-label text-[0.55rem] uppercase tracking-[0.25em] text-outline">Divulgar no Instagram</p>
            <p className="truncate font-headline text-base">{product.name}</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} className="interactive-icon h-10 w-10 shrink-0 rounded-full text-on-surface-variant active:bg-primary/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-surface-container p-1">
            {FORMAT_OPTIONS.map(option => (
              <button
                key={option.id}
                type="button"
                aria-pressed={format === option.id}
                onClick={() => { setFormat(option.id); setPublishState('idle'); }}
                className={`rounded-full py-2 font-label text-[0.6rem] uppercase tracking-[0.2em] transition-colors ${
                  format === option.id ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div
            className={`mx-auto flex items-center justify-center overflow-hidden rounded-md bg-surface-container ${
              format === 'story' ? 'aspect-[9/16] max-h-[52dvh]' : 'aspect-[4/5] max-h-[46dvh]'
            }`}
          >
            {isRendering ? (
              <p className="animate-pulse font-label text-[0.6rem] uppercase tracking-[0.3em] text-on-surface-variant">Gerando arte</p>
            ) : art?.error ? (
              <p className="px-6 text-center font-body text-sm text-error">{art.error}</p>
            ) : (
              <img src={art?.previewUrl} alt={`Arte de divulgação de ${product.name}`} className="h-full w-full object-contain" />
            )}
          </div>

          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant">Legenda</span>
              <button
                type="button"
                onClick={() => void copyCaption()}
                className="flex items-center gap-1.5 font-label text-[0.6rem] uppercase tracking-[0.2em] text-primary"
              >
                {captionCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {captionCopied ? 'Copiada' : 'Copiar'}
              </button>
            </div>
            <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md bg-surface-container-low p-3 font-body text-xs font-light text-on-surface-variant">
              {caption}
            </pre>
          </div>

          {actionError && <p className="mt-3 font-body text-sm text-error">{actionError}</p>}
        </div>

        {canPublishStory && (
          <div className="border-t hairline px-5 pt-3">
            <button
              type="button"
              disabled={!art?.file || isRendering || publishState === 'publishing' || publishState === 'published'}
              onClick={() => void handlePublishStory()}
              className={`flex h-12 w-full items-center justify-center gap-2 rounded-full font-label text-[0.65rem] uppercase tracking-[0.2em] transition-colors disabled:opacity-60 ${
                publishState === 'confirming' ? 'bg-error text-white' : 'bg-on-surface text-surface-bright'
              }`}
            >
              {publishState === 'published' ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              {publishLabel}
            </button>
          </div>
        )}

        <div className="flex gap-2 border-t hairline px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={!art?.file || isRendering}
            onClick={() => art?.file && downloadArt(art.file)}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full border hairline font-label text-[0.65rem] uppercase tracking-[0.2em] disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            Baixar
          </button>
          {shareSupported && (
            <button
              type="button"
              disabled={isRendering}
              onClick={() => void handleShare()}
              className="flex h-12 flex-[1.4] items-center justify-center gap-2 rounded-full bg-primary font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-primary disabled:opacity-40"
            >
              <Share2 className="h-4 w-4" />
              Compartilhar
            </button>
          )}
        </div>
      </div>
    </>
  );
};
