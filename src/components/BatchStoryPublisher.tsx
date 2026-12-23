import React, { useEffect, useRef, useState } from 'react';
import { X, Send, Check, CircleAlert, Clock, LoaderCircle, RotateCcw } from 'lucide-react';
import type { Product } from '../data/mockData';
import { renderProductArt } from '../lib/shareArt';
import { publishInstagramStory } from '../lib/instagram';
import { optimizedImageUrl } from '../lib/images';

interface BatchStoryPublisherProps {
  /** Na ordem em que os Stories devem ir ao ar */
  products: Product[];
  categoryLabelOf: (categoryId: string) => string;
  onClose: () => void;
}

type ItemState = { status: 'pending' } | { status: 'publishing' } | { status: 'done' } | { status: 'error'; message: string };
type Phase = 'review' | 'confirming' | 'running' | 'finished';

const errorMessageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Não foi possível publicar';

/**
 * Publica vários Stories em sequência. A API do Instagram não tem envio em
 * lote: cada Story é publicado individualmente, um por vez para manter a
 * ordem. A arte do próximo é gerada enquanto o atual está sendo publicado.
 */
export const BatchStoryPublisher: React.FC<BatchStoryPublisherProps> = ({ products, categoryLabelOf, onClose }) => {
  const [phase, setPhase] = useState<Phase>('review');
  const [items, setItems] = useState<Record<string, ItemState>>(() =>
    Object.fromEntries(products.map(p => [p.id, { status: 'pending' } as ItemState])),
  );
  const stopRequestedRef = useRef(false);
  const [stopRequested, setStopRequested] = useState(false);

  const isRunning = phase === 'running';

  // Fechar a aba no meio interromperia a sequência.
  useEffect(() => {
    if (!isRunning) return;
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isRunning]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !isRunning) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRunning, onClose]);

  const setItem = (id: string, state: ItemState): void => {
    setItems(prev => ({ ...prev, [id]: state }));
  };

  const renderArt = (product: Product): Promise<Blob> => {
    const promise = renderProductArt(product, categoryLabelOf(product.category), 'story');
    // A arte é pré-gerada; o erro é tratado quando ela for usada.
    promise.catch(() => undefined);
    return promise;
  };

  const run = async (queue: Product[]): Promise<void> => {
    stopRequestedRef.current = false;
    setStopRequested(false);
    setPhase('running');

    let nextArt: Promise<Blob> | null = queue.length > 0 ? renderArt(queue[0]) : null;
    for (let index = 0; index < queue.length; index++) {
      if (stopRequestedRef.current) break;
      const product = queue[index];
      const art = nextArt as Promise<Blob>;
      nextArt = index + 1 < queue.length ? renderArt(queue[index + 1]) : null;

      setItem(product.id, { status: 'publishing' });
      try {
        await publishInstagramStory(await art);
        setItem(product.id, { status: 'done' });
      } catch (error) {
        console.error('[BatchStoryPublisher] falha ao publicar', product.id, error);
        setItem(product.id, { status: 'error', message: errorMessageOf(error) });
      }
    }

    setPhase('finished');
  };

  const handleStart = (): void => {
    if (phase === 'review') {
      setPhase('confirming');
      return;
    }
    if (phase === 'confirming') void run(products);
  };

  const requestStop = (): void => {
    stopRequestedRef.current = true;
    setStopRequested(true);
  };

  const values = products.map(p => items[p.id]);
  const doneCount = values.filter(s => s.status === 'done').length;
  const errorCount = values.filter(s => s.status === 'error').length;
  const pendingCount = values.filter(s => s.status === 'pending').length;
  const retryQueue = products.filter(p => items[p.id].status === 'error' || items[p.id].status === 'pending');

  const retry = (): void => {
    setItems(prev => {
      const next = { ...prev };
      for (const product of retryQueue) next[product.id] = { status: 'pending' };
      return next;
    });
    void run(retryQueue);
  };

  const statusIcon = (state: ItemState): React.ReactNode => {
    switch (state.status) {
      case 'publishing':
        return <LoaderCircle className="h-4 w-4 animate-spin text-primary" aria-label="Publicando" />;
      case 'done':
        return <Check className="h-4 w-4 text-primary" aria-label="Publicado" />;
      case 'error':
        return <CircleAlert className="h-4 w-4 text-error" aria-label="Erro" />;
      default:
        return <Clock className="h-4 w-4 text-outline-variant" aria-label="Na fila" />;
    }
  };

  const headline = {
    review: `${products.length} ${products.length === 1 ? 'Story' : 'Stories'} na fila`,
    confirming: `${products.length} ${products.length === 1 ? 'Story' : 'Stories'} na fila`,
    running: `Publicando ${Math.min(doneCount + errorCount + 1, products.length)} de ${products.length}`,
    finished: `${doneCount} de ${products.length} publicados`,
  }[phase];

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[#101418]/28 backdrop-blur-sm" onClick={isRunning ? undefined : onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Publicar Stories em sequência"
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-2xl bg-surface-bright shadow-2xl sm:inset-y-6 sm:bottom-auto sm:my-auto sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b hairline px-5 py-3">
          <div className="min-w-0">
            <p className="font-label text-[0.55rem] uppercase tracking-[0.25em] text-outline">Stories no Instagram</p>
            <p className="truncate font-headline text-base" aria-live="polite">{headline}</p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            disabled={isRunning}
            className="interactive-icon h-10 w-10 shrink-0 rounded-full text-on-surface-variant active:bg-primary/10 disabled:opacity-30"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isRunning && (
          <div className="h-1 bg-surface-container" aria-hidden="true">
            <div
              className="h-full bg-primary transition-[width] duration-500"
              style={{ width: `${((doneCount + errorCount) / products.length) * 100}%` }}
            />
          </div>
        )}

        <ol className="flex-1 divide-y divide-outline-variant/30 overflow-y-auto px-5">
          {products.map((product, index) => {
            const state = items[product.id];
            return (
              <li key={product.id} className="flex items-center gap-3 py-3">
                <span className="w-5 shrink-0 text-right font-body text-xs tabular-nums text-outline">{index + 1}</span>
                <img
                  src={optimizedImageUrl(product.imageUrl, 160)}
                  alt=""
                  loading="lazy"
                  className="h-12 w-9 shrink-0 rounded-sm object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-body text-sm">{product.name}</p>
                  {state.status === 'error' && <p className="mt-0.5 text-xs text-error">{state.message}</p>}
                </div>
                <span className="shrink-0">{statusIcon(state)}</span>
              </li>
            );
          })}
        </ol>

        <div className="space-y-2 border-t hairline px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {phase === 'finished' && (errorCount > 0 || pendingCount > 0) && (
            <p className="font-body text-xs text-on-surface-variant">
              {errorCount > 0 && `${errorCount} com erro. `}
              {pendingCount > 0 && `${pendingCount} não ${pendingCount === 1 ? 'foi publicado' : 'foram publicados'}.`}
            </p>
          )}

          {(phase === 'review' || phase === 'confirming') && (
            <button
              type="button"
              onClick={handleStart}
              className={`flex h-12 w-full items-center justify-center gap-2 rounded-full font-label text-[0.65rem] uppercase tracking-[0.2em] transition-colors ${
                phase === 'confirming' ? 'bg-error text-white' : 'bg-on-surface text-surface-bright'
              }`}
            >
              <Send className="h-4 w-4" />
              {phase === 'confirming'
                ? 'Toque de novo para publicar'
                : `Publicar ${products.length} ${products.length === 1 ? 'Story' : 'Stories'}`}
            </button>
          )}

          {isRunning && (
            <button
              type="button"
              onClick={requestStop}
              disabled={stopRequested}
              className="flex h-12 w-full items-center justify-center rounded-full border hairline font-label text-[0.65rem] uppercase tracking-[0.2em] disabled:opacity-50"
            >
              {stopRequested ? 'Parando após o atual...' : 'Parar após o atual'}
            </button>
          )}

          {phase === 'finished' && (
            <div className="flex gap-2">
              {retryQueue.length > 0 && (
                <button
                  type="button"
                  onClick={retry}
                  className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full border hairline font-label text-[0.65rem] uppercase tracking-[0.2em]"
                >
                  <RotateCcw className="h-4 w-4" />
                  Tentar {retryQueue.length} de novo
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex h-12 flex-1 items-center justify-center rounded-full bg-on-surface font-label text-[0.65rem] uppercase tracking-[0.2em] text-surface-bright"
              >
                Concluir
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
