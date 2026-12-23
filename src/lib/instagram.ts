import { supabase } from './supabase';

export interface InstagramStatus {
  connected: boolean;
  username?: string | null;
  refreshedAt?: string;
}

// Pasta dentro do bucket público; a função em api/instagram.ts só aceita artes daqui.
const SHARE_ART_FOLDER = 'share-art';

const callInstagramApi = async <T>(init?: RequestInit): Promise<T> => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Entre de novo no painel.');
  }

  const response = await fetch('/api/instagram', {
    ...init,
    headers: {
      ...init?.headers,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) {
    throw new Error(body?.error || 'Não foi possível falar com o servidor do Instagram');
  }
  return body;
};

export const fetchInstagramStatus = (): Promise<InstagramStatus> => callInstagramApi<InstagramStatus>();

/** Token EAA… (login unificado da Meta) exige o ID da conta do Instagram; IGAA… não. */
export const needsInstagramUserId = (accessToken: string): boolean => accessToken.trim().startsWith('EAA');

export const connectInstagram = (accessToken: string, igUserId: string): Promise<InstagramStatus> =>
  callInstagramApi<InstagramStatus>({
    method: 'POST',
    body: JSON.stringify({ action: 'connect', accessToken, igUserId }),
  });

/**
 * Sobe a arte para o bucket público (o Instagram precisa baixar de uma URL),
 * publica o Story pela API e apaga o arquivo em seguida — depois de publicado
 * o Instagram guarda a própria cópia.
 */
export const publishInstagramStory = async (art: Blob): Promise<void> => {
  const path = `${SHARE_ART_FOLDER}/${crypto.randomUUID()}.jpg`;
  const bucket = supabase.storage.from('product-images');

  const { error: uploadError } = await bucket.upload(path, art, { contentType: 'image/jpeg' });
  if (uploadError) {
    throw new Error('Não foi possível enviar a arte para publicação');
  }

  try {
    const { data } = bucket.getPublicUrl(path);
    await callInstagramApi({
      method: 'POST',
      body: JSON.stringify({ action: 'publish-story', imageUrl: data.publicUrl }),
    });
  } finally {
    void bucket.remove([path]);
  }
};
