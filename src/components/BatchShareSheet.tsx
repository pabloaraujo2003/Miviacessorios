import React, { useEffect, useState } from 'react';
import { X, Share2, Download, CircleAlert } from 'lucide-react';
import type { Product } from '../data/mockData';
import { renderProductArt, shareArtFileName } from '../lib/shareArt';
import type { ShareArtFormat } from '../lib/shareArt';

interface BatchShareSheetProps {
  /** Na ordem em que as imagens devem ser enviadas */
  products: Product[];
  categoryLabelOf: (categoryId: string) => string;
  onClose: () => void;
}

interface RenderedArt {
  productId: string;
  file: File;
  previewUrl: string;
}

interface RenderState {
  format: ShareArtFormat;
  arts: RenderedArt[];
  /** ids das peças cuja arte não foi gerada */
  failed: string[];
  done: boolean;
}

const FORMAT_OPTIONS: { id: ShareArtFormat; label: string }[] = [
  { id: 'story', label: 'Status / Story 9:16' },
  { id: 'feed', label: 'Feed 4:5' },
];

const canShareFiles = (files: File[]): boolean =>
  files.length > 0 && typeof navigator.canShare === 'function' && navigator.canShare({ files });

const downloadFile = (file: File): void => {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/**
 * Gera as artes de várias peças e envia todas de uma vez pelo menu de
 * compartilhamento do celular (WhatsApp → Meu status, grupos, Instagram...).
 * As artes são geradas antes: o navegador só abre o menu logo após um toque,
 * então o botão de compartilhar só aparece quando tudo está pronto.
 */
export const BatchShareSheet: React.FC<BatchShareSheetProps> = ({ products, categoryLabelOf, onClose }) => {
  const [format, setFormat] = useState<ShareArtFormat>('story');
  const [render, setRender] = useState<RenderState | null>(null);
  const [actionError, setActionError] = useState('');

  // Estado de uma troca de formato anterior ainda não reiniciado conta como "gerando do zero".
  const current = render?.format === format ? render : null;
  const arts = current?.arts ?? [];
  const failed = current?.failed ?? [];
  const isRendering = !current?.done;

  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];

    const renderAll = async (): Promise<void> => {
      const nextArts: RenderedArt[] = [];
      const nextFailed: string[] = [];
      // Uma por vez: canvas 1080x1920 em paralelo pesa demais em celular.
      for (const product of products) {
        if (cancelled) return;
        try {
          const blob = await renderProductArt(product, categoryLabelOf(product.category), format);
          if (cancelled) return;
          const previewUrl = URL.createObjectURL(blob);
          created.push(previewUrl);
          nextArts.push({
            productId: product.id,
            file: new File([blob], shareArtFileName(product, format), { type: 'image/jpeg' }),
            previewUrl,
          });
        } catch (error) {
          console.error('[BatchShareSheet] falha ao gerar a arte', product.id, error);
          nextFailed.push(product.id);
        }
        setRender({ format, arts: [...nextArts], failed: [...nextFailed], done: false });
      }
      if (!cancelled) setRender({ format, arts: nextArts, failed: nextFailed, done: true });
    };

    void renderAll();

    return () => {
      cancelled = true;
      created.forEach(url => URL.revokeObjectURL(url));
    };
  }, [products, categoryLabelOf, format]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const files = arts.map(art => art.file);
  const shareSupported = canShareFiles(files);

  const handleShare = async (): Promise<void> => {
    setActionError('');
    try {
      await navigator.share({ files });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('[BatchShareSheet] falha ao compartilhar', error);
      setActionError('Não foi possível abrir o compartilhamento. Tente com menos peças ou baixe as imagens.');
    }
  };

  const handleDownloadAll = (): void => {
    // Intervalo curto entre downloads: alguns navegadores bloqueiam vários de uma vez.
    files.forEach((file, index) => setTimeout(() => downloadFile(file), index * 300));
  };

  const artByProduct = new Map(arts.map(art => [art.productId, art]));

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[#101418]/28 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Compartilhar várias artes"
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-2xl bg-surface-bright shadow-2xl sm:inset-y-6 sm:bottom-auto sm:my-auto sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b hairline px-5 py-3">
          <div className="min-w-0">
            <p className="font-label text-[0.55rem] uppercase tracking-[0.25em] text-outline">WhatsApp e outros apps</p>
            <p className="truncate font-headline text-base" aria-live="polite">
              {isRendering
                ? `Gerando ${Math.min(arts.length + failed.length + 1, products.length)} de ${products.length}`
                : `${arts.length} ${arts.length === 1 ? 'arte pronta' : 'artes prontas'}`}
            </p>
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
                onClick={() => setFormat(option.id)}
                className={`rounded-full py-2 font-label text-[0.6rem] uppercase tracking-[0.2em] transition-colors ${
                  format === option.id ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <ol className="grid grid-cols-3 gap-2">
            {products.map(product => {
              const art = artByProduct.get(product.id);
              return (
                <li
                  key={product.id}
                  className={`overflow-hidden rounded-md bg-surface-container ${format === 'story' ? 'aspect-[9/16]' : 'aspect-[4/5]'}`}
                >
                  {art ? (
                    <img src={art.previewUrl} alt={`Arte de ${product.name}`} className="h-full w-full object-cover" />
                  ) : failed.includes(product.id) ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-error">
                      <CircleAlert className="h-4 w-4" />
                      <span className="text-[0.6rem]">Falhou</span>
                    </div>
                  ) : (
                    <div className="h-full w-full animate-pulse" />
                  )}
                </li>
              );
            })}
          </ol>

          {!isRendering && failed.length > 0 && (
            <p className="mt-3 font-body text-xs text-error">
              Não foi possível gerar: {products.filter(p => failed.includes(p.id)).map(p => p.name).join(', ')}. As demais podem ser enviadas normalmente.
            </p>
          )}
          {!isRendering && shareSupported && (
            <p className="mt-3 font-body text-xs text-on-surface-variant">
              No WhatsApp, escolha <strong>Meu status</strong> no topo da lista para postar todas em sequência.
            </p>
          )}
          {actionError && <p className="mt-3 font-body text-sm text-error">{actionError}</p>}
        </div>

        <div className="flex gap-2 border-t hairline px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {shareSupported || isRendering ? (
            <button
              type="button"
              disabled={isRendering || files.length === 0}
              onClick={() => void handleShare()}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-primary disabled:opacity-40"
            >
              <Share2 className="h-4 w-4" />
              {isRendering ? 'Gerando artes...' : `Compartilhar ${files.length}`}
            </button>
          ) : (
            <button
              type="button"
              disabled={files.length === 0}
              onClick={handleDownloadAll}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-primary disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              Baixar {files.length}
            </button>
          )}
        </div>
      </div>
    </>
  );
};
