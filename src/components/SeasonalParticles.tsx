import React from 'react';
import type { SeasonalThemeId } from '../lib/campaign';

interface SeasonalParticlesProps {
  theme: SeasonalThemeId;
}

const PARTICLE_COUNT = 18;

// Posições/tempos determinísticos (sem Math.random no render): espalhados por
// multiplicadores primos para não formar padrão visível.
const particles = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  top: (i * 53 + 7) % 100,
  size: 3 + ((i * 7) % 5),
  delay: -((i * 1.7) % 12),
  duration: 9 + ((i * 3) % 7),
  drift: ((i % 5) - 2) * 14,
}));

/**
 * Decoração sazonal leve sobre o carrossel do topo: neve no Natal, brilhos
 * dourados no Réveillon. Só enfeite (aria-hidden, sem cliques) e some com
 * prefers-reduced-motion.
 */
export const SeasonalParticles: React.FC<SeasonalParticlesProps> = ({ theme }) => (
  <div aria-hidden="true" className="seasonal-particles pointer-events-none absolute inset-0 z-10 overflow-hidden">
    {particles.map((p, i) =>
      theme === 'natal' ? (
        <span
          key={i}
          className="snowflake"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            ['--drift' as string]: `${p.drift}px`,
          }}
        />
      ) : (
        <span
          key={i}
          className="sparkle"
          style={{
            left: `${p.left}%`,
            top: `${p.top}%`,
            width: p.size * 2.4,
            height: p.size * 2.4,
            animationDelay: `${p.delay / 3}s`,
            animationDuration: `${p.duration / 3}s`,
          }}
        />
      ),
    )}
  </div>
);
