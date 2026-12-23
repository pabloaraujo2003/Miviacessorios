import React, { useEffect, useMemo, useState } from 'react';
import { Share2, Download, Copy, Check, Link2, Send, Search } from 'lucide-react';
import type { Product } from '../data/mockData';
import type { ShareArtFormat } from '../lib/shareArt';
import {
  DEFAULT_PROMO_SUBTITLE,
  MAX_PROMO_PRODUCTS,
  buildPromoCaption,
  defaultPromoTitle,
  renderPromoArt,
} from '../lib/promoArt';
import { publishInstagramStory } from '../lib/instagram';
import { optimizedImageUrl } from '../lib/images';

interface PromoPostBuilderProps {
  /** Peças publicadas (sem rascunhos), mais recentes primeiro */
  products: Product[];
  instagramConnected: boolean;
}

interface RenderedPromo {
  key: string;
  file?: File;
  previewUrl?: string;
  error?: string;
}

type PublishState = 'idle' | 'confirming' | 'publishing' | 'published';

const INPUT_CLASS = 'w-full bg-surface border hairline px-4 py-3 text-base focus:border-primary focus:outline-none transition-colors';
const LABEL_CLASS = 'block font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant mb-2';
const PICKER_LIMIT = 48;
const RENDER_DEBOUNCE_MS = 400;

const FORMAT_OPTIONS: { id: ShareArtFormat; label: string }[] = [
  { id: 'story', label: 'Story / Status 9:16' },
  { id: 'feed', label: 'Feed 4:5' },
];

const normalize = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Monta um post de divulgação da loja (colagem de até 4 peças + endereço do
 * site) e compartilha com a legenda contendo o link.
 */
export const PromoPostBuilder: React.FC<PromoPostBuilderProps> = ({ products, instagramConnected }) => {
  const [format, setFormat] = useState<ShareArtFormat>('story');
  const [title, setTitle] = useState(defaultPromoTitle);
  const [subtitle, setSubtitle] = useState(DEFAULT_PROMO_SUBTITLE);
  const [showPrices, setShowPrices] = useState(true);
  // Até a pessoa mexer na seleção, usa as peças mais recentes em estoque
  const [pickedIds, setPickedIds] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [rendered, setRendered] = useState<RenderedPromo | null>(null);
  const [copied, setCopied] = useState<'link' | 'caption' | null>(null);
  const [actionError, setActionError] = useState('');
  const [publishState, setPublishState] = useState<PublishState>('idle');

  const shareable = useMemo(() => products.filter(p => p.imageUrl), [products]);
  const defaultIds = useMemo(
    () => shareable.filter(p => p.stock !== 0).slice(0, MAX_PROMO_PRODUCTS).map(p => p.id),
    [shareable],
  );
  const selectedIds = pickedIds ?? defaultIds;
  const selectedProducts = useMemo(() => {
    const byId = new Map(shareable.map(p => [p.id, p]));
    return selectedIds.map(id => byId.get(id)).filter((p): p is Product => Boolean(p));
  }, [shareable, selectedIds]);

  const renderKey = JSON.stringify([format, selectedIds, title, subtitle, showPrices]);
  const isRendering = selectedProducts.length > 0 && rendered?.key !== renderKey;
  const caption = buildPromoCaption(title, subtitle);
  const siteUrl = `https://${window.location.host}`;

  useEffect(() => {
    if (selectedProducts.length === 0) return;
    let cancelled = false;
    let previewUrl: string | undefined;

    const timer = window.setTimeout(() => {
      renderPromoArt({ format, products: selectedProducts, title, subtitle, showPrices })
        .then(blob => {
          if (cancelled) return;
          previewUrl = URL.createObjectURL(blob);
          const file = new File([blob], `mivi-divulgacao-${format}.jpg`, { type: 'image/jpeg' });
          setRendered({ key: renderKey, file, previewUrl });
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          console.error('[PromoPostBuilder] falha ao gerar a arte', error);
          setRendered({ key: renderKey, error: error instanceof Error ? error.message : 'Não foi possível gerar a arte' });
        });
    }, RENDER_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [format, selectedProducts, title, subtitle, showPrices, renderKey]);

  const pickerProducts = useMemo(() => {
    const term = normalize(search.trim());
    const matches = term ? shareable.filter(p => normalize(p.name).includes(term)) : shareable;
    return matches.slice(0, PICKER_LIMIT);
  }, [shareable, search]);

  const toggleProduct = (id: string): void => {
    const current = selectedIds;
    if (current.includes(id)) {
      setPickedIds(current.filter(item => item !== id));
    } else if (current.length < MAX_PROMO_PRODUCTS) {
      setPickedIds([...current, id]);
    }
    setPublishState('idle');
  };

  const copy = async (text: string, kind: 'link' | 'caption'): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setActionError('Não foi possível copiar. Toque e segure no texto para copiar.');
    }
  };

  const file = !isRendering ? rendered?.file : undefined;
  const canShareFile = Boolean(file) && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file as File] });

  const handleShare = async (): Promise<void> => {
    if (!file) return;
    setActionError('');
    // O Instagram descarta o texto enviado junto; a legenda fica copiada para colar.
    void copy(caption, 'caption');
    const withText = { files: [file], text: caption };
    try {
      await navigator.share(navigator.canShare(withText) ? withText : { files: [file] });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('[PromoPostBuilder] falha ao compartilhar', error);
      setActionError('Não foi possível abrir o compartilhamento.');
    }
  };

  const handleDownload = (): void => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePublishStory = async (): Promise<void> => {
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
      setActionError(error instanceof Error ? error.message : 'Não foi possível publicar o Story');
      setPublishState('idle');
    }
  };

  const resetPublish = (): void => setPublishState('idle');

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-1 rounded-full bg-surface-container p-1">
        {FORMAT_OPTIONS.map(option => (
          <button
            key={option.id}
            type="button"
            aria-pressed={format === option.id}
            onClick={() => { setFormat(option.id); resetPublish(); }}
            className={`rounded-full py-2.5 font-label text-[0.6rem] uppercase tracking-[0.2em] transition-colors ${
              format === option.id ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div
        className={`mx-auto flex items-center justify-center overflow-hidden rounded-md bg-surface-container ${
          format === 'story' ? 'aspect-[9/16] max-h-[60dvh]' : 'aspect-[4/5] max-h-[55dvh]'
        }`}
      >
        {selectedProducts.length === 0 ? (
          <p className="px-6 text-center font-body text-sm text-on-surface-variant">Escolha ao menos uma peça abaixo</p>
        ) : isRendering ? (
          <p className="animate-pulse font-label text-[0.6rem] uppercase tracking-[0.3em] text-on-surface-variant">Gerando arte</p>
        ) : rendered?.error ? (
          <p className="px-6 text-center font-body text-sm text-error">{rendered.error}</p>
        ) : (
          <img src={rendered?.previewUrl} alt="Prévia do post de divulgação" className="h-full w-full object-contain" />
        )}
      </div>

      <div className="space-y-2">
        {instagramConnected && format === 'story' && (
          <button
            type="button"
            disabled={!file || publishState === 'publishing' || publishState === 'published'}
            onClick={() => void handlePublishStory()}
            className={`flex h-12 w-full items-center justify-center gap-2 rounded-full font-label text-[0.65rem] uppercase tracking-[0.2em] transition-colors disabled:opacity-60 ${
              publishState === 'confirming' ? 'bg-error text-white' : 'bg-on-surface text-surface-bright'
            }`}
          >
            {publishState === 'published' ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {{
              idle: 'Publicar Story agora',
              confirming: 'Toque de novo para confirmar',
              publishing: 'Publicando...',
              published: 'Story publicado',
            }[publishState]}
          </button>
        )}
        {canShareFile ? (
          <button
            type="button"
            onClick={() => void handleShare()}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-primary"
          >
            <Share2 className="h-4 w-4" />
            Compartilhar post
          </button>
        ) : (
          <button
            type="button"
            disabled={!file}
            onClick={handleDownload}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-primary disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            Baixar imagem
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void copy(siteUrl, 'link')}
            className="flex h-11 items-center justify-center gap-2 rounded-full border hairline font-label text-[0.6rem] uppercase tracking-[0.2em]"
          >
            {copied === 'link' ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
            {copied === 'link' ? 'Link copiado' : 'Copiar link'}
          </button>
          <button
            type="button"
            onClick={() => void copy(caption, 'caption')}
            className="flex h-11 items-center justify-center gap-2 rounded-full border hairline font-label text-[0.6rem] uppercase tracking-[0.2em]"
          >
            {copied === 'caption' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied === 'caption' ? 'Copiada' : 'Copiar legenda'}
          </button>
        </div>
        {actionError && <p className="font-body text-sm text-error">{actionError}</p>}
        {instagramConnected && format === 'story' && (
          <p className="font-body text-xs text-on-surface-variant">
            Story publicado pela API não aceita figurinha de link; o endereço do site já vai na arte.
          </p>
        )}
      </div>

      <div className="space-y-4 border hairline bg-surface-container-lowest p-5">
        <div>
          <label className={LABEL_CLASS} htmlFor="promo-title">Título</label>
          <input
            id="promo-title"
            value={title}
            maxLength={60}
            onChange={e => { setTitle(e.target.value); resetPublish(); }}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className={LABEL_CLASS} htmlFor="promo-subtitle">Subtítulo</label>
          <input
            id="promo-subtitle"
            value={subtitle}
            maxLength={80}
            onChange={e => { setSubtitle(e.target.value); resetPublish(); }}
            className={INPUT_CLASS}
          />
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-3 py-1">
          <span className="font-body text-sm">Mostrar preços nas fotos</span>
          <input
            type="checkbox"
            checked={showPrices}
            onChange={e => { setShowPrices(e.target.checked); resetPublish(); }}
            className="h-5 w-5 accent-primary"
          />
        </label>
      </div>

      <div>
        <div className="mb-3 flex items-baseline justify-between">
          <span className={`${LABEL_CLASS} mb-0`}>Peças no post</span>
          <span className="font-body text-xs tabular-nums text-on-surface-variant">
            {selectedIds.length} de {MAX_PROMO_PRODUCTS}
          </span>
        </div>
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-outline" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar peça pelo nome"
            className={`${INPUT_CLASS} pl-9`}
            aria-label="Buscar peça"
          />
        </div>
        <ul className="grid grid-cols-4 gap-2">
          {pickerProducts.map(product => {
            const order = selectedIds.indexOf(product.id) + 1;
            const isFull = selectedIds.length >= MAX_PROMO_PRODUCTS;
            return (
              <li key={product.id}>
                <button
                  type="button"
                  aria-pressed={order > 0}
                  aria-label={order > 0 ? `Tirar ${product.name} do post` : `Incluir ${product.name} no post`}
                  disabled={order === 0 && isFull}
                  onClick={() => toggleProduct(product.id)}
                  className={`relative block aspect-[4/5] w-full overflow-hidden rounded-sm disabled:opacity-40 ${
                    order > 0 ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
                  }`}
                  style={{ backgroundColor: product.dominantColor }}
                >
                  <img src={optimizedImageUrl(product.imageUrl, 160)} alt="" loading="lazy" className="h-full w-full object-cover" />
                  {order > 0 && (
                    <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary font-body text-[0.6rem] tabular-nums text-on-primary">
                      {order}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {pickerProducts.length === 0 && (
          <p className="py-6 text-center font-body text-sm text-on-surface-variant">Nenhuma peça encontrada</p>
        )}
      </div>
    </div>
  );
};
