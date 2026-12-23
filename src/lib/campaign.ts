import type { Product } from '../data/mockData';
import { hasDiscount } from './pricing';

/**
 * Black Friday: ligada por datas fixas (horário de Brasília). Para mudar o
 * período, edite aqui e faça deploy. Só entram os produtos com desconto
 * cadastrado no Admin ("discountPercent").
 */
export const BLACK_FRIDAY = {
  start: new Date('2026-11-16T00:00:00-03:00'),
  end: new Date('2026-11-30T23:59:59-03:00'),
};

// Em dev, ?bf=1 na URL força a campanha para pré-visualizar antes das datas
const isForcedInDev = (): boolean =>
  import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('bf') === '1';

export const isBlackFridayActive = (now: Date = new Date()): boolean =>
  isForcedInDev() || (now >= BLACK_FRIDAY.start && now <= BLACK_FRIDAY.end);

// "30/11", no fuso de Brasília
export const blackFridayEndLabel = BLACK_FRIDAY.end.toLocaleDateString('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

export const BLACK_FRIDAY_CATEGORY = 'blackfriday';

// Em promoção = tem desconto e não está esgotado
export const isOnSale = (product: Product): boolean =>
  hasDiscount(product.discountPercent) && product.stock !== 0;

export const maxDiscountOf = (products: Product[]): number | null => {
  const discounts = products.filter(isOnSale).map(p => p.discountPercent as number);
  return discounts.length > 0 ? Math.max(...discounts) : null;
};

// Produtos em promoção primeiro; a ordem original (mais recentes) é mantida em cada grupo
export const onSaleFirst = (products: Product[]): Product[] => [
  ...products.filter(isOnSale),
  ...products.filter(p => !isOnSale(p)),
];

/**
 * Temas sazonais (decoração, sem desconto): ligados por datas fixas no
 * horário de Brasília. Fora dos intervalos o site fica com o visual normal.
 * A Black Friday tem prioridade na faixa do header se as datas se cruzarem.
 */
export type SeasonalThemeId = 'natal' | 'reveillon';

export interface SeasonalTheme {
  id: SeasonalThemeId;
  start: Date;
  end: Date;
  /** Texto da faixa acima do header */
  strip: string;
  /** Primeira linha da mensagem do WhatsApp */
  whatsappHeader: string;
  /** Selo na arte de Story/Status gerada no admin */
  artTag: string;
}

export const SEASONAL_THEMES: SeasonalTheme[] = [
  {
    id: 'natal',
    start: new Date('2026-12-01T00:00:00-03:00'),
    end: new Date('2026-12-25T23:59:59-03:00'),
    strip: 'Feliz Natal · Presentes que brilham',
    whatsappHeader: '🎄 *Pedido de Natal*',
    artTag: 'Edição de Natal',
  },
  {
    id: 'reveillon',
    start: new Date('2026-12-26T00:00:00-03:00'),
    end: new Date('2027-01-01T23:59:59-03:00'),
    strip: 'Brilhe na virada · Feliz 2027',
    whatsappHeader: '🥂 *Pedido de Réveillon*',
    artTag: 'Réveillon 2027',
  },
];

// Em dev, ?tema=natal ou ?tema=reveillon força o tema para pré-visualizar
const forcedThemeInDev = (): SeasonalThemeId | null => {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('tema');
  return value === 'natal' || value === 'reveillon' ? value : null;
};

export const activeSeasonalTheme = (now: Date = new Date()): SeasonalTheme | null => {
  const forced = forcedThemeInDev();
  if (forced) return SEASONAL_THEMES.find(theme => theme.id === forced) ?? null;
  return SEASONAL_THEMES.find(theme => now >= theme.start && now <= theme.end) ?? null;
};
