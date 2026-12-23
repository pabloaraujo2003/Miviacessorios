import type { Product } from '../data/mockData';
import { optimizedImageUrl } from './images';
import { displayPriceOf, formatPrice, getDiscountedValue, hasDiscount } from './pricing';
import { activeSeasonalTheme } from './campaign';

export type ShareArtFormat = 'story' | 'feed';

// Helpers de desenho exportados também para a arte de divulgação da loja (promoArt.ts).
export const FORMAT_SIZES: Record<ShareArtFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  feed: { width: 1080, height: 1350 },
};

// Mesma paleta do tailwind.config (surface-bright, on-surface, outline...).
export const COLORS = {
  background: '#f8f9fa',
  text: '#2b3437',
  muted: '#586064',
  subtle: '#737c7f',
  hairline: '#d1dce0',
  sale: '#dc2626',
  photoFallback: '#eaeff1',
};

export const SERIF = '"Noto Serif", Georgia, serif';
export const SANS = 'Inter, system-ui, sans-serif';

export const MARGIN = 90;
// Produtos com muitas opções ficam ilegíveis na arte; o resto vai só na legenda.
const MAX_BUNDLE_LINES: Record<ShareArtFormat, number> = { story: 5, feed: 3 };

export const ensureFontsLoaded = async (): Promise<void> => {
  await Promise.all([
    document.fonts.load(`300 64px ${SERIF}`),
    document.fonts.load(`italic 400 40px ${SERIF}`),
    document.fonts.load(`300 40px ${SANS}`),
    document.fonts.load(`500 40px ${SANS}`),
  ]);
};

/**
 * Em produção passa pelo otimizador da Vercel (mesma origem, sem CORS e já
 * redimensionada). Em dev usa a URL original — o bucket público do Supabase
 * responde com CORS liberado, o que mantém o canvas exportável.
 */
export const loadImage = (url: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Não foi possível carregar a foto do produto'));
  img.src = optimizedImageUrl(url, 1080, 90);
});

export const setSpacing = (ctx: CanvasRenderingContext2D, px: number): void => {
  // letterSpacing ainda não existe em todos os navegadores; sem ele o texto só fica sem espaçamento.
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = `${px}px`;
  }
};

export const wrapText = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] => {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  if (lines.length <= maxLines) return lines;

  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1);
  }
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
};

const truncateToWidth = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result.trimEnd()}…`;
};

/** Desenha a imagem cobrindo o retângulo (equivalente a object-fit: cover). */
export const drawCover = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number): void => {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = (img.naturalHeight - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
};

export const siteHost = (): string => window.location.host.replace(/^www\./, '');

/** Preço já com o desconto do produto aplicado, no mesmo formato da vitrine. */
export const finalPriceOf = (price: string, discountPercent?: number | null): string => (
  hasDiscount(discountPercent) ? formatPrice(getDiscountedValue(price, discountPercent)) : price
);

interface TextBlock {
  height: number;
  draw: (top: number) => void;
}

const buildTextBlock = (
  ctx: CanvasRenderingContext2D,
  product: Product,
  categoryLabel: string,
  format: ShareArtFormat,
  width: number,
): TextBlock => {
  const contentWidth = width - MARGIN * 2;
  const isStory = format === 'story';
  const nameSize = isStory ? 64 : 54;
  const nameLineHeight = nameSize * 1.2;
  const priceSize = isStory ? 72 : 60;
  const bundleSize = isStory ? 34 : 30;
  const bundleLineHeight = bundleSize * 1.7;

  ctx.font = `300 ${nameSize}px ${SERIF}`;
  setSpacing(ctx, 0);
  const nameLines = wrapText(ctx, product.name, contentWidth, 2);

  const { price: basePrice, isFrom } = displayPriceOf(product);
  const onSale = hasDiscount(product.discountPercent);
  const originalSize = isStory ? 36 : 32;
  const fromSize = isStory ? 32 : 28;

  const bundleItems = product.isBundle ? product.bundledProducts ?? [] : [];
  const maxBundle = MAX_BUNDLE_LINES[format];
  const visibleBundle = bundleItems.length > maxBundle ? bundleItems.slice(0, maxBundle - 1) : bundleItems;
  const hiddenCount = bundleItems.length - visibleBundle.length;
  const bundleLineCount = visibleBundle.length + (hiddenCount > 0 ? 1 : 0);

  const categoryHeight = 28 + 28;
  const nameHeight = nameLines.length * nameLineHeight;
  const bundleHeight = bundleLineCount > 0 ? 36 + bundleLineCount * bundleLineHeight + 16 : 0;
  const priceHeight = 28 + (isFrom ? fromSize + 14 : 0) + (onSale ? originalSize + 14 : 0) + priceSize;
  const height = categoryHeight + nameHeight + bundleHeight + priceHeight;

  const draw = (top: number): void => {
    let y = top;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    ctx.font = `500 24px ${SANS}`;
    setSpacing(ctx, 7);
    ctx.fillStyle = COLORS.subtle;
    ctx.fillText(categoryLabel.toUpperCase(), width / 2, y);
    y += categoryHeight;

    ctx.font = `300 ${nameSize}px ${SERIF}`;
    setSpacing(ctx, 0);
    ctx.fillStyle = COLORS.text;
    for (const line of nameLines) {
      ctx.fillText(line, width / 2, y);
      y += nameLineHeight;
    }

    if (bundleLineCount > 0) {
      y += 36;
      ctx.strokeStyle = COLORS.hairline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGIN, y - 18);
      ctx.lineTo(width - MARGIN, y - 18);
      ctx.stroke();

      ctx.font = `300 ${bundleSize}px ${SANS}`;
      ctx.fillStyle = COLORS.muted;
      for (const item of visibleBundle) {
        const itemPrice = finalPriceOf(item.price, product.discountPercent);
        ctx.textAlign = 'right';
        ctx.fillText(itemPrice, width - MARGIN, y + 14);
        const priceWidth = ctx.measureText(itemPrice).width;
        ctx.textAlign = 'left';
        ctx.fillText(truncateToWidth(ctx, item.name, contentWidth - priceWidth - 40), MARGIN, y + 14);
        y += bundleLineHeight;
      }
      if (hiddenCount > 0) {
        ctx.textAlign = 'left';
        ctx.fillText(`+ ${hiddenCount} ${hiddenCount === 1 ? 'opção' : 'opções'}`, MARGIN, y + 14);
        y += bundleLineHeight;
      }
      y += 16;
      ctx.beginPath();
      ctx.moveTo(MARGIN, y);
      ctx.lineTo(width - MARGIN, y);
      ctx.stroke();
      ctx.textAlign = 'center';
    }

    y += 28;
    if (isFrom) {
      ctx.font = `italic 400 ${fromSize}px ${SERIF}`;
      setSpacing(ctx, 0);
      ctx.fillStyle = COLORS.muted;
      ctx.fillText('a partir de', width / 2, y);
      y += fromSize + 14;
    }

    if (onSale) {
      // "R$ 289,00  -30%": preço original riscado em vermelho, como no PriceTag da loja.
      const badge = `-${product.discountPercent}%`;
      ctx.font = `500 ${originalSize}px ${SANS}`;
      setSpacing(ctx, 0);
      const originalWidth = ctx.measureText(basePrice).width;
      const badgeWidth = ctx.measureText(badge).width + 28;
      const left = (width - (originalWidth + 20 + badgeWidth)) / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = COLORS.sale;
      ctx.fillText(basePrice, left, y);
      ctx.fillRect(left, y + originalSize * 0.5, originalWidth, 3);

      const badgeLeft = left + originalWidth + 20;
      ctx.fillRect(badgeLeft, y - 6, badgeWidth, originalSize + 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(badge, badgeLeft + 14, y);
      ctx.textAlign = 'center';
      y += originalSize + 14;
    }

    ctx.font = `${onSale ? 500 : 300} ${priceSize}px ${SANS}`;
    setSpacing(ctx, 1);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(finalPriceOf(basePrice, product.discountPercent), width / 2, y);
  };

  return { height, draw };
};

/**
 * Monta a arte de divulgação do produto (foto + nome + preço com desconto, e
 * as opções quando houver) em JPEG, nos tamanhos de Story ou Feed do Instagram.
 * A foto ocupa todo o espaço que sobra depois do texto.
 */
export const renderProductArt = async (product: Product, categoryLabel: string, format: ShareArtFormat): Promise<Blob> => {
  const { width, height } = FORMAT_SIZES[format];
  const [img] = await Promise.all([loadImage(product.imageUrl), ensureFontsLoaded()]);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas indisponível neste navegador');
  }

  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, width, height);

  const isStory = format === 'story';
  const headerTop = isStory ? 110 : 70;
  const headerHeight = 56;
  const footerHeight = isStory ? 150 : 110;
  const gap = isStory ? 64 : 44;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `300 44px ${SERIF}`;
  setSpacing(ctx, 18);
  ctx.fillStyle = COLORS.text;
  ctx.fillText('MIVI', width / 2 + 9, headerTop);

  // Selo do tema sazonal (ex.: "Edição de Natal") logo abaixo da marca
  const seasonalTheme = activeSeasonalTheme();
  const tagHeight = seasonalTheme ? (isStory ? 52 : 40) : 0;
  if (seasonalTheme) {
    ctx.font = `italic 400 ${isStory ? 30 : 26}px ${SERIF}`;
    setSpacing(ctx, 1);
    ctx.fillStyle = seasonalTheme.id === 'natal' ? '#7a1f2b' : '#a8843f';
    ctx.fillText(`✦ ${seasonalTheme.artTag} ✦`, width / 2, headerTop + headerHeight + (isStory ? 8 : 2));
  }

  const text = buildTextBlock(ctx, product, categoryLabel, format, width);
  const photoTop = headerTop + headerHeight + tagHeight + gap;
  const photoHeight = height - footerHeight - gap - text.height - gap - photoTop;
  const photoWidth = width - MARGIN * 2;

  ctx.fillStyle = product.dominantColor || COLORS.photoFallback;
  ctx.fillRect(MARGIN, photoTop, photoWidth, photoHeight);
  drawCover(ctx, img, MARGIN, photoTop, photoWidth, photoHeight);

  text.draw(photoTop + photoHeight + gap);

  const footerY = height - footerHeight + (isStory ? 30 : 20);
  ctx.textAlign = 'center';
  ctx.font = `italic 400 34px ${SERIF}`;
  setSpacing(ctx, 0);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText('Peça pelo site', width / 2, footerY);
  ctx.font = `500 24px ${SANS}`;
  setSpacing(ctx, 6);
  ctx.fillStyle = COLORS.subtle;
  ctx.fillText(siteHost().toUpperCase(), width / 2, footerY + 56);

  const blob = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, 'image/jpeg', 0.92);
  });
  if (!blob) {
    throw new Error('Não foi possível gerar a imagem');
  }
  return blob;
};

/** Legenda pronta para colar no Instagram (o app ignora texto enviado junto com a imagem). */
export const buildShareCaption = (product: Product): string => {
  const { price: basePrice, isFrom } = displayPriceOf(product);
  const finalPrice = finalPriceOf(basePrice, product.discountPercent);
  const fromPrefix = isFrom ? 'A partir de ' : '';
  const priceLine = hasDiscount(product.discountPercent)
    ? `${fromPrefix}${finalPrice} (${product.discountPercent}% off, de ${basePrice})`
    : `${fromPrefix}${finalPrice}`;
  const lines = [product.name, priceLine];

  const bundleItems = product.isBundle ? product.bundledProducts ?? [] : [];
  if (bundleItems.length > 0) {
    lines.push('', 'Opções:');
    for (const item of bundleItems) {
      lines.push(`• ${item.name} — ${finalPriceOf(item.price, product.discountPercent)}`);
    }
  }

  if (product.features.length > 0) {
    lines.push('', product.features.join(' · '));
  }

  lines.push('', `Peça pelo site: ${siteHost()}`, '', '#mivi #miviacessorios #joias #acessorios');
  return lines.join('\n');
};

export const shareArtFileName = (product: Product, format: ShareArtFormat): string => {
  const slug = product.name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `mivi-${slug || product.id}-${format}.jpg`;
};
