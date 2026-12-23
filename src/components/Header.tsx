import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Menu, ShoppingBag } from 'lucide-react';
import { useAppContext } from '../context/appContextValue';
import { activeSeasonalTheme, blackFridayEndLabel, isBlackFridayActive, maxDiscountOf } from '../lib/campaign';

/**
 * Gorro de Papai Noel "vestido" na primeira perna do M (só no tema de Natal).
 * Medidas em em, tiradas do glifo do Noto Serif: a haste fica em x≈0,16em e o
 * topo da letra em y≈0,355em do box do span. A faixa (centro em 20,38 no
 * viewBox) cobre a ponta da haste e o gorro gira em torno dela.
 */
const SantaHat: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 40 44"
    className="pointer-events-none absolute left-[-0.15em] top-[-0.2em] w-[0.62em] origin-[50%_86%] -rotate-[12deg]"
  >
    <path d="M8 35 C 9 22, 16 10, 26 9 C 34 8, 36 20, 33 35 Z" fill="#b3263a" />
    <path d="M26 9 C 17 6, 8 10, 4 20 C 10 17, 16 16, 22 18 Z" fill="#9e1f32" />
    {/* Pelúcia em creme com contorno: o branco puro sumia no fundo claro do header */}
    <rect x="6" y="34" width="28" height="8" rx="4" fill="#f3ede2" stroke="#a89f8f" strokeWidth="1.6" />
    <circle cx="4.5" cy="21" r="3.6" fill="#f3ede2" stroke="#a89f8f" strokeWidth="1.6" />
  </svg>
);

interface HeaderProps {
  className?: string;
}

export const Header: React.FC<HeaderProps> = ({ className = '' }) => {
  const { cart, products, toggleCart, toggleMenu } = useAppContext();
  const showBlackFriday = isBlackFridayActive();
  const maxDiscount = showBlackFriday ? maxDiscountOf(products) : null;
  // Faixa do tema sazonal (Natal, Réveillon) só quando não há Black Friday
  const seasonalTheme = showBlackFriday ? null : activeSeasonalTheme();
  const showStrip = showBlackFriday || seasonalTheme !== null;
  const headerRef = useRef<HTMLElement>(null);
  // Celular: ao rolar, o header encolhe numa cápsula flutuante (como a barra inferior)
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    const update = () => setIsCompact(window.scrollY > 24);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  // Expõe a altura do header fixo em --header-h (o filtro de categorias gruda logo abaixo)
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const update = () => document.documentElement.style.setProperty('--header-h', `${Math.round(header.getBoundingClientRect().bottom)}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  
  const cartItemCount = cart.reduce((total, item) => total + item.quantity, 0);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <header
        ref={headerRef}
        className={`fixed left-0 right-0 top-0 z-40 overflow-hidden backdrop-blur-md transition-[top,left,right,border-radius,background-color,box-shadow] duration-300 ${
          isCompact
            ? 'border-b hairline bg-[#f8f9fa]/95 dark:bg-[#1f1f1f]/95 max-md:left-3 max-md:right-3 max-md:top-[calc(0.5rem+env(safe-area-inset-top))] max-md:rounded-[999px] max-md:border max-md:border-black/[0.06] max-md:bg-[#f8f9fa]/55 max-md:shadow-[0_12px_40px_rgba(43,52,55,0.14)] max-md:backdrop-saturate-150 max-md:dark:border-white/10 max-md:dark:bg-[#1f1f1f]/55'
            : 'border-b hairline bg-[#f8f9fa]/95 dark:bg-[#1f1f1f]/95'
        } ${className}`}
      >
        {showBlackFriday && (
          <div className={`flex h-8 items-center justify-center overflow-hidden bg-[#0c0c0c] px-4 text-center font-label text-[0.6rem] uppercase tracking-[0.25em] text-white transition-[height] duration-300 ${isCompact ? 'max-md:h-0' : ''}`}>
            <span className="truncate">
              Black Friday
              {maxDiscount !== null && (
                <> · até <strong className="font-bold text-[#ff5a5f]">{maxDiscount}% OFF</strong></>
              )}
              {' '}· até {blackFridayEndLabel}
            </span>
          </div>
        )}
        {seasonalTheme && (
          <div
            className={`flex h-8 items-center justify-center overflow-hidden px-4 text-center font-label text-[0.6rem] uppercase tracking-[0.25em] transition-[height] duration-300 ${
              seasonalTheme.id === 'natal' ? 'bg-[#7a1f2b] text-[#f8f1e7]' : 'bg-[#111111] text-[#d4b26a]'
            } ${isCompact ? 'max-md:h-0' : ''}`}
          >
            <span className="truncate">
              <span aria-hidden="true" className="mr-2">✦</span>
              {seasonalTheme.strip}
              <span aria-hidden="true" className="ml-2">✦</span>
            </span>
          </div>
        )}
        <div className={`mx-auto flex w-full max-w-7xl items-center gap-3 px-4 py-4 transition-[padding] duration-300 sm:px-6 lg:px-8 ${isCompact ? 'max-md:px-1.5 max-md:py-0.5' : ''}`}>
          <button
            aria-label="Abrir menu"
            onClick={toggleMenu}
            className="mobile-tap-highlight touch-manipulation flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#5f5e5e] transition-[background-color,transform,color] duration-200 active:scale-95 active:bg-[#2b3437]/8 dark:text-[#eaeff1] dark:active:bg-white/10"
          >
            <Menu className="w-6 h-6 stroke-[1.5]" />
          </button>
          <h1
            onClick={scrollToTop}
            className="min-w-0 flex-1 cursor-pointer select-none whitespace-nowrap text-center leading-none text-[#2b3437] dark:text-[#f8f9fa] active:opacity-70 transition-opacity"
          >
            <span className="block font-headline text-base font-light tracking-[0.32em] sm:text-lg md:text-xl md:tracking-[0.4em]">
              <span className="relative inline-block">
                {seasonalTheme?.id === 'natal' && <SantaHat />}
                M
              </span>
              IVI
            </span>
            <span className={`mt-1 block font-label text-[0.5rem] uppercase tracking-[0.45em] text-outline sm:text-[0.55rem] ${isCompact ? 'max-md:hidden' : ''}`}>Acessórios</span>
          </h1>
          <button 
            aria-label="Abrir sacola"
            onClick={toggleCart}
            className="mobile-tap-highlight touch-manipulation relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#5f5e5e] transition-[background-color,transform,color] duration-200 active:scale-95 active:bg-[#2b3437]/8 dark:text-[#eaeff1] dark:active:bg-white/10"
          >
            <ShoppingBag className="w-6 h-6 stroke-[1.5]" />
            {cartItemCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-surface-container-highest text-on-surface text-[0.6rem] font-bold w-4 h-4 flex items-center justify-center rounded-full border border-background">
                {cartItemCount}
              </span>
            )}
          </button>
        </div>
      </header>
      {/* O header é fixed: o espaçador empurra o conteúdo pela altura da faixa */}
      {showStrip && <div aria-hidden="true" className="h-8" />}
    </>
  );
};
