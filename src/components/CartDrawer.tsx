import React, { useRef, useState } from 'react';
import { ShoppingBag, X, Plus, Trash2 } from 'lucide-react';
import { useAppContext } from '../context/appContextValue';
import { useAuth } from '../context/authContextValue';
import { STORE_WHATSAPP_NUMBER, hasStoreWhatsappNumber } from '../lib/storeContact';
import { optimizedImageUrl } from '../lib/images';
import { generateOrderCode, saveOrder } from '../lib/orders';
import { formatPrice, getDiscountedValue, hasDiscount, parsePrice } from '../lib/pricing';
import { activeSeasonalTheme, isBlackFridayActive } from '../lib/campaign';
import { PriceTag } from './PriceTag';

interface CartDrawerProps {
  className?: string;
}

const SWIPE_CLOSE_THRESHOLD = 80;

export const CartDrawer: React.FC<CartDrawerProps> = ({ className = '' }) => {
  const { cart, isCartOpen, toggleCart, closeCart, removeFromCart, addToCart } = useAppContext();

  const touchStartX = useRef<number | null>(null);
  const [dragX, setDragX] = useState(0);
  const { session, profile, getFreshSession } = useAuth();
  const [customerName, setCustomerName] = useState('');
  const [isNameEdited, setIsNameEdited] = useState(false);
  // Logado: usa o nome da conta até a pessoa digitar outro
  const displayedName = isNameEdited ? customerName : (profile?.name || customerName);
  const [nameError, setNameError] = useState(false);

  const finalPrice = (item: { price: string; discountPercent?: number | null }): string => (
    hasDiscount(item.discountPercent) ? formatPrice(getDiscountedValue(item.price, item.discountPercent)) : item.price
  );

  const total = cart.reduce((acc, item) => acc + (getDiscountedValue(item.price, item.discountPercent) * Math.max(1, item.quantity)), 0);
  const formattedTotal = formatPrice(total);
  const savings = cart.reduce((acc, item) => acc + ((parsePrice(item.price) - getDiscountedValue(item.price, item.discountPercent)) * Math.max(1, item.quantity)), 0);
  const formattedSavings = formatPrice(savings);

  const handleCheckout = (): void => {
    if (cart.length === 0) return;

    const trimmedName = displayedName.trim();
    if (!trimmedName) {
      setNameError(true);
      return;
    }

    if (!hasStoreWhatsappNumber) {
      window.alert('Configure o número da loja em VITE_STORE_WHATSAPP_NUMBER para finalizar pelo WhatsApp.');
      return;
    }

    const orderCode = generateOrderCode();
    const itemLines = cart.map(item => (
      hasDiscount(item.discountPercent)
        ? `• ${item.name} x${Math.max(1, item.quantity)} — ${finalPrice(item)} (${item.discountPercent}% off, de ${item.price})`
        : `• ${item.name} x${Math.max(1, item.quantity)} — ${item.price}`
    ));
    const isBlackFriday = isBlackFridayActive();
    const seasonalTheme = isBlackFriday ? null : activeSeasonalTheme();
    const message = [
      ...(isBlackFriday ? ['🖤 *Pedido Black Friday*', ''] : []),
      ...(seasonalTheme ? [seasonalTheme.whatsappHeader, ''] : []),
      `Oi! Sou ${trimmedName} e vim pelo site da Mivi. Quero fechar minha compra 💍`,
      '',
      `*Pedido ${orderCode}*`,
      ...itemLines,
      '',
      `*Total estimado:* ${formattedTotal}`,
      ...(isBlackFriday && savings > 0 ? [`*Você economizou:* ${formattedSavings}`] : []),
      '',
      'Quero confirmar valores, entrega e forma de pagamento.',
    ].join('\n');

    const whatsappUrl = `https://wa.me/${STORE_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');

    // Melhor esforço: registra o pedido para a dona conseguir consultar depois.
    // Não bloqueia a abertura do WhatsApp (que precisa ser síncrona ao clique).
    const orderPayload = {
      code: orderCode,
      customerName: trimmedName,
      items: cart.map(item => ({ name: item.name, quantity: Math.max(1, item.quantity), price: finalPrice(item) })),
      total: formattedTotal,
    };
    if (session) {
      // Token renovado: um access_token expirado faria o RLS recusar o vínculo
      void getFreshSession().then(fresh => saveOrder(
        orderPayload,
        fresh ? { userId: fresh.user.id, accessToken: fresh.access_token } : undefined,
      ));
    } else {
      void saveOrder(orderPayload);
    }
  };

  const handleTouchStart = (e: React.TouchEvent): void => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchMove = (e: React.TouchEvent): void => {
    if (touchStartX.current === null) return;
    const delta = e.touches[0].clientX - touchStartX.current;
    if (delta > 0) setDragX(delta);
  };

  const handleTouchEnd = (): void => {
    if (dragX > SWIPE_CLOSE_THRESHOLD) {
      closeCart();
    }
    setDragX(0);
    touchStartX.current = null;
  };

  if (!isCartOpen) return null;

  const drawerOpacity = dragX > 0 ? Math.max(0.1, 1 - dragX / 300) : 1;

  return (
    <>
      <div
        aria-hidden="true"
        className="fixed inset-0 z-50 bg-[#101418]/28 backdrop-blur-sm transition-opacity"
        style={{ opacity: drawerOpacity }}
        onClick={closeCart}
      />

      <aside
        aria-label="Sacola de compras"
        aria-modal="true"
        role="dialog"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: dragX > 0 ? `translateX(${dragX}px)` : undefined,
          transition: dragX > 0 ? 'none' : 'transform 0.3s ease-in-out',
        }}
        className={`fixed top-0 right-0 z-[60] flex h-full w-full max-w-md flex-col bg-surface-container-lowest px-6 pb-28 pt-[max(1.5rem,env(safe-area-inset-top))] shadow-2xl ${className}`}
      >
        <header className="flex justify-between items-center mb-8">
          <h2 className="font-headline text-2xl text-on-surface flex items-center gap-3">
            <ShoppingBag className="w-5 h-5 stroke-[1.5]" />
            Sua Sacola
          </h2>
          <button
            type="button"
            aria-label="Fechar sacola"
            onClick={toggleCart}
            className="interactive-icon h-11 w-11 rounded-full text-on-surface-variant active:bg-black/5 active:text-on-surface dark:active:bg-white/10"
          >
            <X className="w-6 h-6 stroke-[1.5]" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto no-scrollbar space-y-6">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center space-y-4 text-on-surface-variant opacity-70">
              <ShoppingBag className="w-12 h-12 stroke-1" />
              <p className="font-body font-light text-center">Sua sacola está vazia.</p>
            </div>
          ) : (
            cart.map(item => {
              const isAtStockLimit = item.stock != null && Math.max(1, item.quantity) >= item.stock;
              return (
              <div key={item.id} className="flex gap-4 p-4 bg-surface rounded-md">
                <img src={optimizedImageUrl(item.imageUrl, 160)} alt={item.name} loading="lazy" decoding="async" className="interactive-media h-24 w-20 rounded-sm object-cover" />
                <div className="flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-headline text-lg">{item.name}</h3>
                    <p className="font-label text-[0.65rem] tracking-wider text-outline uppercase">{(item.features ?? []).join(' • ')}</p>
                  </div>
                  <div className="flex justify-between items-end">
                    <PriceTag price={item.price} discountPercent={item.discountPercent} size="sm" />
                    <div className="flex items-center gap-3 bg-surface-container rounded-full px-2 py-1">
                      <button type="button" aria-label={`Remover ${item.name} da sacola`} onClick={() => removeFromCart(item.id)} className="interactive-icon h-9 w-9 rounded-full text-on-surface-variant active:bg-error/10 active:text-error">
                        <Trash2 className="w-4 h-4 stroke-[1.5]" />
                      </button>
                      <span className="font-body text-sm w-4 text-center">{Math.max(1, item.quantity)}</span>
                      <button type="button" aria-label={isAtStockLimit ? `Estoque máximo de ${item.name} atingido` : `Adicionar mais um ${item.name}`} disabled={isAtStockLimit} onClick={() => addToCart(item)} className="interactive-icon h-9 w-9 rounded-full text-on-surface-variant active:bg-primary/10 active:text-primary disabled:opacity-30 disabled:active:bg-transparent disabled:active:text-on-surface-variant">
                        <Plus className="w-4 h-4 stroke-[1.5]" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              );
            })
          )}
        </div>

        {cart.length > 0 && (
          <div className="pt-6 border-t border-surface-container mt-auto">
            {savings > 0 && (
              <div className="flex justify-between items-center mb-2">
                <span className="font-label text-[0.65rem] uppercase tracking-wider text-green-700 dark:text-green-400">Você economizou</span>
                <span className="font-body text-sm font-semibold text-green-700 dark:text-green-400">{formattedSavings}</span>
              </div>
            )}
            <div className="flex justify-between items-center mb-6">
              <span className="font-label text-sm uppercase tracking-wider text-on-surface-variant">Total Estimado</span>
              <span className="font-headline text-2xl text-on-surface">{formattedTotal}</span>
            </div>
            <div className="mb-4">
              <label htmlFor="cart-customer-name" className="font-label text-[0.65rem] uppercase tracking-wider text-on-surface-variant mb-2 block">
                Seu nome
              </label>
              <input
                id="cart-customer-name"
                type="text"
                autoComplete="name"
                value={displayedName}
                onChange={e => {
                  setCustomerName(e.target.value);
                  setIsNameEdited(true);
                  if (nameError) setNameError(false);
                }}
                placeholder="Como podemos te chamar?"
                className={`w-full bg-surface border px-4 py-3 text-base focus:outline-none transition-colors ${
                  nameError ? 'border-error focus:border-error' : 'hairline focus:border-primary'
                }`}
                aria-invalid={nameError}
                aria-describedby={nameError ? 'cart-customer-name-error' : undefined}
              />
              {nameError && (
                <p id="cart-customer-name-error" className="mt-2 font-label text-[0.65rem] text-error">
                  Informe seu nome para finalizar pelo WhatsApp.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleCheckout}
              className="interactive-surface w-full rounded-sm bg-primary py-4 font-label text-xs uppercase tracking-[0.2em] text-on-primary active:bg-primary-dim"
            >
              Finalizar Compra
            </button>
          </div>
        )}
      </aside>
    </>
  );
};
