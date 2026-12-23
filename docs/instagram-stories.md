# Publicar Stories pelo painel /admin

O botão de divulgar de cada peça gera a arte no navegador. Com a conta conectada,
"Publicar Story agora" sobe a arte para `product-images/share-art/`, chama
`api/instagram.ts` (Vercel Function), que publica pela API do Instagram, e apaga
o arquivo em seguida.

## Configuração (uma vez)

1. **Banco:** rode no SQL Editor do Supabase a seção
   `7. Instagram` do `supabase_schema.sql` (tabela `instagram_credentials` e as
   funções `get_/save_instagram_credentials`).
2. **Conta:** o Instagram da loja precisa ser Profissional (Comercial ou Criador
   de conteúdo). Não precisa de Página do Facebook.
3. **App na Meta:** em <https://developers.facebook.com/apps> crie um app do tipo
   "Empresa" e adicione o produto **Instagram** → "API setup with Instagram login".
4. Em "Generate access tokens", adicione a conta da loja (ela vira testadora do
   app; aceite o convite em Instagram → Configurações → Apps e sites) e clique em
   **Generate token**. O token gerado ali já é de longa duração (60 dias). Garanta
   as permissões `instagram_business_basic` e `instagram_business_content_publish`.
5. **Painel:** em /admin → seção "Instagram", cole o token e toque em Conectar.

O app pode ficar em modo de desenvolvimento: como só publica na conta da própria
loja (que tem papel no app), não precisa de App Review.

## Funcionamento

- O token fica na tabela `instagram_credentials` (RLS sem policies). A função lê
  e grava pelas RPCs `SECURITY DEFINER`, que recusam quem não é admin — por isso
  a Vercel Function usa só a anon key + o JWT do admin, sem service role key.
- Dois tipos de token:
  - `EAA…` (login unificado, token de usuário do sistema): usa `graph.facebook.com`
    e não expira. No painel, informe também o ID da conta do Instagram (número
    que aparece abaixo do @ na etapa "Gerar tokens de acesso").
  - `IGAA…` (API com login do Instagram): usa `graph.instagram.com`. A cada
    publicação, se o token tiver mais de 7 dias, ele é renovado; se ninguém
    publicar por 60 dias ele expira e é preciso colar outro em "Trocar token".
- Versão da Graph API: `v27.0`, ou a da env `IG_GRAPH_VERSION` na Vercel.
- `/api` não existe no `vite dev`; para testar localmente use `vercel dev` ou um
  preview deploy.

## Limitações da API

- Story publicado pela API não aceita figurinha de link, enquete etc.
- Limite de publicações por conta a cada 24h (Stories contam).
