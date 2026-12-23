/**
 * Publicação de Stories no Instagram pelo painel /admin.
 *
 *   GET  /api/instagram                                  → conta conectada (sem o token)
 *   POST /api/instagram { action: 'connect', accessToken, igUserId? } → valida e salva o token
 *   POST /api/instagram { action: 'publish-story', imageUrl } → publica o Story
 *
 * Toda chamada exige o JWT do Supabase de um admin (Authorization: Bearer).
 * O token do Instagram fica na tabela instagram_credentials, lida pelas RPCs
 * get/save_instagram_credentials — que recusam quem não é admin — então a
 * função não precisa da service role key. Arquivo autocontido de propósito:
 * a Vercel compila cada arquivo de /api separadamente.
 *
 * Aceita os dois tipos de token que a Meta gera:
 *  - IGAA… (API com login do Instagram): graph.instagram.com, vale 60 dias e é renovado aqui;
 *  - EAA…  (login unificado / Facebook Login for Business, token de usuário do sistema):
 *    graph.facebook.com, não expira. Esse token não expõe a conta via /me, então o
 *    ID da conta do Instagram é informado no painel junto com o token.
 */

const GRAPH_VERSION = process.env.IG_GRAPH_VERSION || 'v27.0';
// Token IGAA de longa duração vale 60 dias; renovar com folga mantém ele vivo enquanto houver uso.
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const CONTAINER_POLL_ATTEMPTS = 15;
const CONTAINER_POLL_INTERVAL_MS = 1500;

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

interface Credentials {
  access_token: string;
  ig_user_id: string;
  username: string | null;
  refreshed_at: string;
}

class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

const isFacebookToken = (accessToken: string): boolean => accessToken.startsWith('EAA');

const graphUrl = (accessToken: string): string =>
  `https://graph.${isFacebookToken(accessToken) ? 'facebook' : 'instagram'}.com/${GRAPH_VERSION}`;

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

const callRpc = async <T>(jwt: string, name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });

  if (response.status === 401 || response.status === 403) {
    throw new HttpError(403, 'Apenas administradores podem usar o Instagram');
  }
  if (!response.ok) {
    console.error(`[instagram] rpc ${name} falhou`, response.status, await response.text());
    throw new HttpError(502, 'Erro ao acessar o banco de dados');
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
};

const loadCredentials = async (jwt: string): Promise<Credentials | null> => {
  const rows = await callRpc<Credentials[]>(jwt, 'get_instagram_credentials');
  return rows[0] ?? null;
};

const saveCredentials = (jwt: string, accessToken: string, igUserId: string, username: string | null): Promise<void> =>
  callRpc(jwt, 'save_instagram_credentials', {
    p_access_token: accessToken,
    p_ig_user_id: igUserId,
    p_username: username,
  });

interface GraphError {
  error?: { message?: string; code?: number; error_user_msg?: string };
}

const graphRequest = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, init);
  const data = (await response.json().catch(() => ({}))) as T & GraphError;

  if (!response.ok || data.error) {
    const message = data.error?.error_user_msg || data.error?.message || `HTTP ${response.status}`;
    console.error('[instagram] erro da Graph API', response.status, data.error);
    // 190 = token inválido/expirado
    if (data.error?.code === 190) {
      throw new HttpError(401, 'O token do Instagram expirou ou é inválido. Conecte a conta de novo no painel.');
    }
    throw new HttpError(502, `Instagram: ${message}`);
  }
  return data;
};

const graphGet = <T>(accessToken: string, path: string, params: Record<string, string> = {}): Promise<T> =>
  graphRequest<T>(`${graphUrl(accessToken)}/${path}?${new URLSearchParams({ ...params, access_token: accessToken })}`);

const graphPost = <T>(accessToken: string, path: string, params: Record<string, string>): Promise<T> =>
  graphRequest<T>(`${graphUrl(accessToken)}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, access_token: accessToken }),
  });

/** Confirma que o token acessa a conta e devolve o ID usado para publicar + o @. */
const fetchAccount = async (accessToken: string, igUserId: string): Promise<{ igUserId: string; username: string | null }> => {
  if (isFacebookToken(accessToken)) {
    if (!/^\d+$/.test(igUserId)) {
      throw new HttpError(400, 'Informe o ID da conta do Instagram (só números) que aparece no painel da Meta');
    }
    const account = await graphGet<{ id: string; username?: string }>(accessToken, igUserId, { fields: 'id,username' });
    return { igUserId: account.id, username: account.username ?? null };
  }
  const account = await graphGet<{ user_id?: string; id: string; username?: string }>(accessToken, 'me', { fields: 'user_id,username' });
  return { igUserId: account.user_id || account.id, username: account.username ?? null };
};

/** Renova token IGAA com mais de 7 dias; falha na renovação não impede a publicação. */
const refreshIfStale = async (jwt: string, credentials: Credentials): Promise<string> => {
  if (
    isFacebookToken(credentials.access_token) ||
    Date.now() - new Date(credentials.refreshed_at).getTime() < REFRESH_AFTER_MS
  ) {
    return credentials.access_token;
  }
  try {
    const { access_token } = await graphRequest<{ access_token: string }>(
      `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({
        grant_type: 'ig_refresh_token',
        access_token: credentials.access_token,
      })}`,
    );
    await saveCredentials(jwt, access_token, credentials.ig_user_id, credentials.username);
    return access_token;
  } catch (error) {
    console.error('[instagram] não foi possível renovar o token', error);
    return credentials.access_token;
  }
};

const handleStatus = async (jwt: string): Promise<Response> => {
  const credentials = await loadCredentials(jwt);
  if (!credentials) {
    return json({ connected: false });
  }
  return json({ connected: true, username: credentials.username, refreshedAt: credentials.refreshed_at });
};

const handleConnect = async (jwt: string, accessToken: unknown, igUserId: unknown): Promise<Response> => {
  if (typeof accessToken !== 'string' || accessToken.trim().length < 20) {
    throw new HttpError(400, 'Cole o token de acesso gerado no painel da Meta');
  }
  const token = accessToken.trim();
  const account = await fetchAccount(token, typeof igUserId === 'string' ? igUserId.trim() : '');
  await saveCredentials(jwt, token, account.igUserId, account.username);
  return json({ connected: true, username: account.username });
};

const handlePublishStory = async (jwt: string, imageUrl: unknown): Promise<Response> => {
  // Só aceita artes enviadas pelo próprio painel, nunca uma URL qualquer.
  const allowedPrefix = `${supabaseUrl}/storage/v1/object/public/product-images/share-art/`;
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith(allowedPrefix)) {
    throw new HttpError(400, 'Imagem inválida');
  }

  const credentials = await loadCredentials(jwt);
  if (!credentials) {
    throw new HttpError(409, 'Conecte a conta do Instagram no painel antes de publicar');
  }
  const accessToken = await refreshIfStale(jwt, credentials);

  const container = await graphPost<{ id: string }>(accessToken, `${credentials.ig_user_id}/media`, {
    image_url: imageUrl,
    media_type: 'STORIES',
  });

  // O Instagram baixa e processa a imagem de forma assíncrona; só dá para publicar quando terminar.
  for (let attempt = 0; attempt < CONTAINER_POLL_ATTEMPTS; attempt++) {
    const { status_code } = await graphGet<{ status_code?: string }>(accessToken, container.id, { fields: 'status_code' });
    if (status_code === 'FINISHED') break;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') {
      throw new HttpError(502, 'O Instagram não conseguiu processar a imagem');
    }
    if (attempt === CONTAINER_POLL_ATTEMPTS - 1) {
      throw new HttpError(504, 'O Instagram demorou demais para processar a imagem. Tente de novo.');
    }
    await sleep(CONTAINER_POLL_INTERVAL_MS);
  }

  const published = await graphPost<{ id: string }>(accessToken, `${credentials.ig_user_id}/media_publish`, {
    creation_id: container.id,
  });
  return json({ published: true, mediaId: published.id });
};

const withErrors = async (request: Request, handler: (jwt: string) => Promise<Response>): Promise<Response> => {
  try {
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new HttpError(500, 'Supabase não configurado no servidor');
    }
    const jwt = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!jwt) {
      throw new HttpError(401, 'Faça login como administrador');
    }
    return await handler(jwt);
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message }, error.status);
    }
    console.error('[instagram] erro inesperado', error);
    return json({ error: 'Erro inesperado ao falar com o Instagram' }, 500);
  }
};

export function GET(request: Request): Promise<Response> {
  return withErrors(request, handleStatus);
}

export function POST(request: Request): Promise<Response> {
  return withErrors(request, async jwt => {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      accessToken?: unknown;
      igUserId?: unknown;
      imageUrl?: unknown;
    };
    switch (body.action) {
      case 'connect':
        return handleConnect(jwt, body.accessToken, body.igUserId);
      case 'publish-story':
        return handlePublishStory(jwt, body.imageUrl);
      default:
        throw new HttpError(400, 'Ação desconhecida');
    }
  });
}
