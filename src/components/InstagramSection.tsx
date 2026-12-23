import React, { useState } from 'react';
import { Camera, Link2 } from 'lucide-react';
import { connectInstagram, needsInstagramUserId } from '../lib/instagram';
import type { InstagramStatus } from '../lib/instagram';

interface InstagramSectionProps {
  /** null enquanto carrega; `error` quando a API não respondeu (ex.: em `vite dev`, sem /api) */
  status: InstagramStatus | null;
  statusError: string;
  onStatusChange: (status: InstagramStatus) => void;
}

const INPUT_CLASS = 'w-full bg-surface border hairline px-4 py-3 text-base focus:border-primary focus:outline-none transition-colors';

export const InstagramSection: React.FC<InstagramSectionProps> = ({ status, statusError, onStatusChange }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [token, setToken] = useState('');
  const [igUserId, setIgUserId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const showForm = isEditing || (status !== null && !status.connected);
  const askUserId = needsInstagramUserId(token);

  const handleConnect = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const next = await connectInstagram(token, askUserId ? igUserId : '');
      onStatusChange(next);
      setToken('');
      setIgUserId('');
      setIsEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível conectar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="font-body text-sm font-light text-on-surface-variant">
        Com a conta conectada, o botão de divulgar de cada peça publica o Story direto no Instagram da loja.
      </p>

      {status === null && !statusError && (
        <p className="animate-pulse font-label text-[0.6rem] uppercase tracking-[0.3em] text-on-surface-variant">Verificando conexão</p>
      )}

      {statusError && <p className="font-body text-sm text-error">{statusError}</p>}

      {status?.connected && !isEditing && (
        <div className="flex flex-wrap items-center justify-between gap-3 border hairline px-4 py-3">
          <span className="flex items-center gap-2 font-body text-sm">
            <Camera className="h-4 w-4 text-primary" />
            Conectado{status.username ? ` como @${status.username}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="font-label text-[0.6rem] uppercase tracking-[0.2em] text-primary"
          >
            Trocar token
          </button>
        </div>
      )}

      {showForm && (
        <form onSubmit={e => void handleConnect(e)} className="space-y-3">
          <label className="block font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant" htmlFor="instagram-token">
            Token de acesso do Instagram
          </label>
          <input
            id="instagram-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={e => setToken(e.target.value)}
            placeholder="Cole aqui o token gerado no painel da Meta"
            className={INPUT_CLASS}
          />
          {askUserId && (
            <>
              <label className="block font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant" htmlFor="instagram-user-id">
                ID da conta do Instagram
              </label>
              <input
                id="instagram-user-id"
                inputMode="numeric"
                autoComplete="off"
                value={igUserId}
                onChange={e => setIgUserId(e.target.value.replace(/\D/g, ''))}
                placeholder="Número abaixo do @ na tela de tokens da Meta"
                className={INPUT_CLASS}
              />
            </>
          )}
          {error && <p className="font-body text-sm text-error">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving || token.trim().length === 0 || (askUserId && igUserId.length === 0)}
              className="interactive-surface inline-flex flex-1 items-center justify-center gap-2 bg-primary px-6 py-4 font-label text-xs uppercase tracking-[0.2em] text-on-primary active:bg-primary-dim disabled:opacity-40 sm:flex-none"
            >
              <Link2 className="h-4 w-4" />
              {saving ? 'Conectando...' : 'Conectar'}
            </button>
            {isEditing && (
              <button
                type="button"
                onClick={() => { setIsEditing(false); setError(''); setToken(''); setIgUserId(''); }}
                className="px-4 font-label text-[0.6rem] uppercase tracking-[0.2em] text-on-surface-variant"
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
