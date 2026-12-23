import type { Product } from '../data/mockData';
import { activeSeasonalTheme } from './campaign';
import { displayPriceOf } from './pricing';
import {
  COLORS,
  FORMAT_SIZES,
  MARGIN,
  SANS,
  SERIF,
  drawCover,
  ensureFontsLoaded,
  finalPriceOf,
  loadImage,
  setSpacing,
  siteHost,
  wrapText,
} from './shareArt';
import type { ShareArtFormat } from './shareArt';

export interface PromoArtOptions {
  format: ShareArtFormat;
  /** 1 a 4 peças para a colagem, na ordem escolhida */
  products: Product[];
  title: string;
  subtitle: string;
  showPrices: boolean;
}

export const MAX_PROMO_PRODUCTS = 4;

const CTA_BACKGROUND = '#2b3437';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Divide a área da colagem conforme a quantidade de fotos (1, 2, 3 ou 4). */
const collageRects = (area: Rect, count: number, gap: number): Rect[] => {
  const { x, y, w, h } = area;
  const halfW = (w - gap) / 2;
  const halfH = (h - gap) / 2;
  switch (count) {
    case 1:
      return [area];
    case 2:
      return [
        { x, y, w: halfW, h },
        { x: x + halfW + gap, y, w: halfW, h },
      ];
    case 3:
      return [
        { x, y, w: halfW, h },
        { x: x + halfW + gap, y, w: halfW, h: halfH },
        { x: x + halfW + gap, y: y + halfH + gap, w: halfW, h: halfH },
      ];
    default:
      return [
        { x, y, w: halfW, h: halfH },
        { x: x + halfW + gap, y, w: halfW, h: halfH },
        { x, y: y + halfH + gap, w: halfW, h: halfH },
        { x: x + halfW + gap, y: y + halfH + gap, w: halfW, h: halfH },
      ];
  }
};

const priceLabelOf = (product: Product): string => {
  const { price, isFrom } = displayPriceOf(product);
  const final = finalPriceOf(price, product.discountPercent);
  return isFrom ? `a partir de ${final}` : final;
};

/** Etiqueta de preço no canto inferior esquerdo de cada foto. */
const drawPriceTag = (ctx: CanvasRenderingContext2D, label: string, rect: Rect, size: number): void => {
  ctx.font = `500 ${size}px ${SANS}`;
  setSpacing(ctx, 0);
  const padX = size * 0.6;
  const tagH = size * 1.8;
  const tagW = Math.min(ctx.measureText(label).width + padX * 2, rect.w - 24);
  const tagX = rect.x + 12;
  const tagY = rect.y + rect.h - tagH - 12;

  ctx.fillStyle = 'rgba(248, 249, 250, 0.92)';
  ctx.beginPath();
  ctx.roundRect(tagX, tagY, tagW, tagH, tagH / 2);
  ctx.fill();

  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, tagX + padX, tagY + tagH / 2, tagW - padX * 2);
  ctx.textBaseline = 'top';
};

/**
 * Arte de divulgação da loja: marca, título, colagem de até 4 peças e o
 * endereço do site em destaque — para levar gente ao site pelo Instagram/WhatsApp.
 */
export const renderPromoArt = async ({ format, products, title, subtitle, showPrices }: PromoArtOptions): Promise<Blob> => {
  const { width, height } = FORMAT_SIZES[format];
  const isStory = format === 'story';
  const picked = products.slice(0, MAX_PROMO_PRODUCTS);
  const [images] = await Promise.all([Promise.all(picked.map(p => loadImage(p.imageUrl))), ensureFontsLoaded()]);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível neste navegador');

  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const contentWidth = width - MARGIN * 2;
  let y = isStory ? 110 : 64;

  // Marca + selo do tema
  ctx.font = `300 44px ${SERIF}`;
  setSpacing(ctx, 18);
  ctx.fillStyle = COLORS.text;
  ctx.fillText('MIVI', width / 2 + 9, y);
  y += 60;

  const theme = activeSeasonalTheme();
  if (theme) {
    ctx.font = `italic 400 ${isStory ? 30 : 26}px ${SERIF}`;
    setSpacing(ctx, 1);
    ctx.fillStyle = theme.id === 'natal' ? '#7a1f2b' : '#a8843f';
    ctx.fillText(`✦ ${theme.artTag} ✦`, width / 2, y);
    y += isStory ? 52 : 42;
  }

  // Título e subtítulo
  y += isStory ? 40 : 18;
  const titleSize = isStory ? 84 : 66;
  ctx.font = `300 ${titleSize}px ${SERIF}`;
  setSpacing(ctx, 0);
  ctx.fillStyle = COLORS.text;
  for (const line of wrapText(ctx, title.trim() || 'Novidades na Mivi', contentWidth, 2)) {
    ctx.fillText(line, width / 2, y);
    y += titleSize * 1.15;
  }

  if (subtitle.trim()) {
    y += 10;
    const subtitleSize = isStory ? 36 : 30;
    ctx.font = `300 ${subtitleSize}px ${SANS}`;
    ctx.fillStyle = COLORS.muted;
    for (const line of wrapText(ctx, subtitle.trim(), contentWidth, 2)) {
      ctx.fillText(line, width / 2, y);
      y += subtitleSize * 1.4;
    }
  }

  // Bloco do link (rodapé) — reservado antes para a colagem ocupar o resto
  const ctaHeight = isStory ? 210 : 160;
  const ctaBottomMargin = isStory ? 150 : 64;
  const ctaY = height - ctaBottomMargin - ctaHeight;
  const gap = isStory ? 56 : 40;

  const collageArea: Rect = { x: MARGIN, y: y + gap, w: contentWidth, h: ctaY - gap - (y + gap) };
  const rects = collageRects(collageArea, picked.length, 16);
  picked.forEach((product, index) => {
    const rect = rects[index];
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 6);
    ctx.clip();
    ctx.fillStyle = product.dominantColor || COLORS.photoFallback;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    drawCover(ctx, images[index], rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    if (showPrices) {
      drawPriceTag(ctx, priceLabelOf(product), rect, picked.length === 1 ? (isStory ? 40 : 34) : (isStory ? 30 : 26));
    }
  });

  // Destaque com o endereço do site
  ctx.fillStyle = CTA_BACKGROUND;
  ctx.beginPath();
  ctx.roundRect(MARGIN, ctaY, contentWidth, ctaHeight, ctaHeight / 2);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `500 ${isStory ? 24 : 20}px ${SANS}`;
  setSpacing(ctx, 6);
  ctx.fillStyle = 'rgba(248, 249, 250, 0.7)';
  ctx.fillText('COMPRE PELO SITE', width / 2, ctaY + ctaHeight * 0.24);
  ctx.font = `400 ${isStory ? 58 : 46}px ${SERIF}`;
  setSpacing(ctx, 1);
  ctx.fillStyle = COLORS.background;
  ctx.fillText(siteHost(), width / 2, ctaY + ctaHeight * 0.46, contentWidth - 80);

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Não foi possível gerar a imagem');
  return blob;
};

/** Sugestão de título conforme o tema da época. */
export const defaultPromoTitle = (): string => {
  const theme = activeSeasonalTheme();
  if (theme?.id === 'natal') return 'Presentes de Natal que brilham';
  if (theme?.id === 'reveillon') return 'Brilhe na virada';
  return 'Novidades na Mivi';
};

export const DEFAULT_PROMO_SUBTITLE = 'Escolha a sua e peça direto pelo site';

export const buildPromoCaption = (title: string, subtitle: string): string => {
  const siteUrl = `https://${window.location.host}`;
  return [
    title.trim() || 'Novidades na Mivi',
    ...(subtitle.trim() ? [subtitle.trim()] : []),
    '',
    `Veja todas as peças e faça seu pedido: ${siteUrl}`,
    '',
    '#mivi #miviacessorios #joias #acessorios',
  ].join('\n');
};
