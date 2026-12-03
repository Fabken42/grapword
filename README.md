# GrepWord (アニメ字幕検索)

Ferramenta privada em **Next.js + MongoDB Atlas (512 MB Free) + NextAuth + Tailwind CSS** feita para criadores de conteúdo que ensinam japonês através de cenas de anime.

Envie arquivos de legenda em japonês (`.srt`, `.ass`, `.ssa`, `.vtt` ou `.zip` com temporadas inteiras) e busque qualquer palavra ou expressão para encontrar exatamente em qual **anime, episódio e minutagem** ela foi dita — com contexto antes/depois, filtro por animes específicos e salvamento de cenas para roteiros.

---

## Arquitetura do Banco de Dados

Veja a documentação completa com diagrama ER, cálculo de capacidade nos 512 MB e definição do índice Atlas Search (`lucene.japanese`) em:

- [docs/DATABASE_ARCHITECTURE.md](./docs/DATABASE_ARCHITECTURE.md)

---

## Como rodar localmente

1. **Instale as dependências:**
   ```bash
   npm install
   ```

2. **Configure as variáveis de ambiente:**
   Copie `.env.example` para `.env.local` e preencha:
   ```env
   MONGODB_URI="mongodb+srv://..."
   NEXTAUTH_URL="http://localhost:3000"
   NEXTAUTH_SECRET="gere-com-openssl-rand-base64-32"
   OWNER_EMAIL="seu-email@exemplo.com"
   OWNER_PASSWORD="sua-senha-forte"
   ATLAS_SEARCH_INDEX="japanese_search"
   ```

3. **Inicie o servidor de desenvolvimento:**
   ```bash
   npm run dev
   ```
   Acesse `http://localhost:3000`, faça login com seu `OWNER_EMAIL` e `OWNER_PASSWORD` e comece a subir suas legendas em **Animes & Upload**.

---

## Configurando a Busca Inteligente em Japonês (MongoDB Atlas Search)

O projeto funciona imediatamente mesmo antes de criar o índice (usando busca exata automática como fallback), mas para buscas em milissegundos que entendem conjugações japonesas (`食べる` → `食べた`, `食べない`, `食べて`):

1. No painel do **MongoDB Atlas**, abra **Atlas Search** → **Create Search Index** → **JSON Editor**.
2. Selecione a coleção `subtitle_lines` e nomeie o índice como `japanese_search`.
3. Cole o JSON disponível em [docs/DATABASE_ARCHITECTURE.md](./docs/DATABASE_ARCHITECTURE.md).

---

## Deploy na Vercel

1. Suba o repositório para o GitHub e importe na Vercel.
2. Adicione as mesmas variáveis de ambiente do `.env.example` nas configurações do projeto na Vercel (`NEXTAUTH_URL` deve apontar para o domínio da Vercel).
3. No MongoDB Atlas → **Network Access**, libere acesso (`0.0.0.0/0` ou IPs da Vercel) para que as serverless functions consigam se conectar.

---

## Scripts úteis

- `npm run dev` — servidor de desenvolvimento
- `npm run build` — build de produção
- `npm run test:parsers` — testa parsers `.srt`, `.ass`, `.vtt`, limpeza de furigana e detecção automática de episódio
