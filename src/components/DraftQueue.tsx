import React, { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { Product } from '../data/mockData';
import { CATEGORIES } from '../data/mockData';
import { optimizedImageUrl } from '../lib/images';
import { parsePrice } from '../lib/pricing';

export interface DraftCompletion {
  name: string;
  category: string;
  price: string;
  /** null = estoque livre (não controlado) */
  stock: number | null;
}

interface DraftQueueProps {
  drafts: Product[];
  onPublish: (id: string, completion: DraftCompletion) => Promise<boolean>;
  onDelete: (id: string) => void;
}

interface DraftFields {
  name: string;
  category: string;
  price: string;
  stock: string;
}

const INPUT_CLASS = 'w-full bg-surface border hairline px-3 py-3 text-base focus:border-primary focus:outline-none transition-colors';
const LABEL_CLASS = 'block font-label text-[0.55rem] uppercase tracking-[0.25em] text-on-surface-variant mb-1.5';

const PRODUCT_CATEGORIES = CATEGORIES.filter(c => !['all', 'silver925', 'goldplated'].includes(c.id));

const withCurrencyPrefix = (value: string): string => `R$ ${value.replace(/R\$\s*/g, '').trimStart()}`;

const DraftCard: React.FC<{
  draft: Product;
  position: number;
  onPublish: DraftQueueProps['onPublish'];
  onDelete: DraftQueueProps['onDelete'];
}> = ({ draft, position, onPublish, onDelete }) => {
  const [fields, setFields] = useState<DraftFields>({
    name: draft.name,
    category: draft.category,
    price: draft.price || 'R$ ',
    stock: draft.stock != null ? String(draft.stock) : '',
  });
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');

  const update = (field: keyof DraftFields, value: string): void => {
    setFields(prev => ({ ...prev, [field]: field === 'price' ? withCurrencyPrefix(value) : value }));
    setError('');
  };

  const publish = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!fields.name.trim()) {
      setError('Dê um nome para a peça');
      return;
    }
    if (parsePrice(fields.price) <= 0) {
      setError('Informe o preço');
      return;
    }
    setPublishing(true);
    const ok = await onPublish(draft.id, {
      name: fields.name.trim(),
      category: fields.category,
      price: fields.price.trim(),
      stock: fields.stock.trim() === '' ? null : Math.max(0, Math.floor(Number(fields.stock)) || 0),
    });
    // Se publicou, o cartão sai da lista; só volta o botão em caso de erro.
    if (!ok) setPublishing(false);
  };

  return (
    <li className="border hairline bg-surface-container-lowest">
      <form onSubmit={e => void publish(e)} className="flex flex-col gap-4 p-4 sm:flex-row">
        <div className="relative shrink-0 sm:w-36">
          <img
            src={optimizedImageUrl(draft.imageUrl, 640)}
            alt={`Foto ${position}`}
            loading="lazy"
            className="h-56 w-full rounded-sm object-cover sm:aspect-[4/5] sm:h-auto"
            style={{ backgroundColor: draft.dominantColor }}
          />
          <span className="absolute left-2 top-2 rounded-full bg-on-surface/80 px-2 py-0.5 font-body text-[0.65rem] tabular-nums text-surface-bright">
            {position}
          </span>
        </div>

        <div className="flex-1 space-y-3">
          <div>
            <label className={LABEL_CLASS} htmlFor={`draft-name-${draft.id}`}>Nome</label>
            <input
              id={`draft-name-${draft.id}`}
              value={fields.name}
              onChange={e => update('name', e.target.value)}
              placeholder="Ex.: Anel Horizonte"
              autoCapitalize="sentences"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor={`draft-category-${draft.id}`}>Categoria</label>
            <select
              id={`draft-category-${draft.id}`}
              value={fields.category}
              onChange={e => update('category', e.target.value)}
              className={INPUT_CLASS}
            >
              {PRODUCT_CATEGORIES.map(c => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor={`draft-price-${draft.id}`}>Preço</label>
              <input
                id={`draft-price-${draft.id}`}
                value={fields.price}
                onChange={e => update('price', e.target.value)}
                inputMode="decimal"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor={`draft-stock-${draft.id}`}>Quantidade</label>
              <input
                id={`draft-stock-${draft.id}`}
                value={fields.stock}
                onChange={e => update('stock', e.target.value.replace(/\D/g, ''))}
                inputMode="numeric"
                placeholder="Livre"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {error && <p className="font-body text-sm text-error">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              aria-label={`Excluir foto ${position}`}
              onClick={() => onDelete(draft.id)}
              disabled={publishing}
              className="interactive-icon h-12 w-12 shrink-0 rounded-full border hairline text-on-surface-variant active:bg-error/10 active:text-error"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="submit"
              disabled={publishing}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-primary active:bg-primary-dim disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              {publishing ? 'Publicando...' : 'Publicar na loja'}
            </button>
          </div>
        </div>
      </form>
    </li>
  );
};

/** Fila de rascunhos do upload em lote: completa nome, categoria, preço e quantidade e publica. */
export const DraftQueue: React.FC<DraftQueueProps> = ({ drafts, onPublish, onDelete }) => {
  if (drafts.length === 0) {
    return (
      <div className="border-y hairline py-16 text-center">
        <p className="font-headline italic text-lg text-on-surface-variant">Nada para completar</p>
        <p className="mt-3 font-label text-[0.6rem] uppercase tracking-[0.25em] text-outline">
          Envie várias fotos em "Nova peça"
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-4">
      {drafts.map((draft, index) => (
        <DraftCard key={draft.id} draft={draft} position={index + 1} onPublish={onPublish} onDelete={onDelete} />
      ))}
    </ul>
  );
};
