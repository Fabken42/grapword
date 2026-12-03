# Arquitetura de Banco de Dados — GrepWord

Este documento descreve a arquitetura do banco de dados **MongoDB Atlas (Free Tier M0 — 512 MB)** projetada especificamente para o **GrepWord**: indexação e busca ultrarrápida de legendas de anime em japonês para criação de vídeos no YouTube.

---

## 1. Visão Geral (Diagrama ER)

```mermaid
erDiagram
    ANIMES ||--o{ EPISODES : "possui"
    ANIMES ||--o{ SUBTITLE_LINES : "agrupa (desnormalizado)"
    EPISODES ||--o{ SUBTITLE_LINES : "contém"
    ANIMES ||--o{ BOOKMARKS : "referencia"
    EPISODES ||--o{ BOOKMARKS : "referencia"

    ANIMES {
        ObjectId _id PK
        string title "Ex: Jujutsu Kaisen"
        string japaneseTitle "Ex: 呪術廻戦"
        string slug UK
        string coverUrl
        string[] tags "Ex: shonen, ação"
        number episodeCount "Cache"
        number lineCount "Cache"
        date createdAt
        date updatedAt
    }

    EPISODES {
        ObjectId _id PK
        ObjectId animeId FK
        number season "0 = Filme/OVA, 1+ = Temporada"
        number episodeNumber
        string title
        string sourceFilename
        string format "srt | ass | ssa | vtt"
        number lineCount
        number durationMs
        date createdAt
        date updatedAt
    }

    SUBTITLE_LINES {
        ObjectId _id PK
        ObjectId a FK "animeId (chave curta p/ economia BSON)"
        ObjectId epId FK "episodeId"
        number s "season"
        number ep "episodeNumber"
        number i "índice sequencial da fala no episódio (0..N)"
        number st "startMs"
        number et "endMs"
        string t "texto japonês limpo"
    }

    BOOKMARKS {
        ObjectId _id PK
        ObjectId lineId
        ObjectId animeId FK
        ObjectId episodeId FK
        string animeTitle
        number season
        number episodeNumber
        number startMs
        number endMs
        string text
        string contextBefore
        string contextAfter
        string query "palavra buscada"
        string videoTag "ex: Vídeo やっぱり"
        string note
        date createdAt
    }
```

---

## 2. Por que essa modelagem? (Decisões de Engenharia)

### 2.1. Um documento por fala (`subtitle_lines`) com chaves curtas
Em vez de guardar todas as ~350 falas dentro de um único documento de episódio:
- **Granularidade exata no Atlas Search (`lucene.japanese`):** cada fala é indexada individualmente. Ao buscar `食べる`, o banco retorna exatamente as falas relevantes com `st` (minutagem inicial) e paginação direta no MongoDB, sem carregar episódios inteiros na memória.
- **Economia agressiva de espaço nos 512 MB:**
  - **Chaves BSON curtas** (`a`, `epId`, `s`, `ep`, `i`, `st`, `et`, `t`) economizam ~35% a 40% do tamanho de cada documento.
  - **`versionKey: false` e `timestamps: false`** em `subtitle_lines` removem `__v`, `createdAt` e `updatedAt` de centenas de milhares de falas (~20 MB economizados a cada 500 mil falas).
  - **Texto limpo no upload:** tags `.ass` (`{\pos(...)}`, `{\an8}`), HTML e marcações irrelevantes são removidas antes de salvar.
- **Busca de contexto instantânea (falas anteriores e posteriores):** o campo `i` (índice sequencial `0, 1, 2...`) com índice composto `{ epId: 1, i: 1 }` permite buscar `[i-1, i+1]` de todos os resultados da página em **uma única consulta** em lote.

### 2.2. Estimativa real de capacidade no MongoDB Atlas Free (512 MB)
Considerando episódios de ~23 minutos (~300 falas em japonês por episódio):

| Item | Tamanho aproximado por episódio |
| :--- | :--- |
| Documentos BSON (`subtitle_lines`) sem compressão | ~40 KB |
| Documentos em disco (compressão WiredTiger Snappy/Zstd) | ~18–22 KB |
| Índices B-Tree (`_id`, `{epId, i}`, `{a, s, ep}`) | ~22–30 KB |
| Metadados (`episodes` + `animes`) | < 1 KB |
| **Total estimado por episódio** | **~45–55 KB** |

Com margem de segurança (~420 MB utilizáveis de 512 MB):
- **Capacidade estimada:** **~7.500 a 9.000 episódios** (~620 a 750 temporadas de 12 episódios).
- O índice do **Atlas Search** roda no processo separado (`mongot`) e possui alocação própria no plano M0 (até 3 índices Search gratuitos).

---

## 3. Estratégia de Índices

### 3.1. Índices MongoDB (criados automaticamente via Mongoose)
- **`animes`**
  - `{ slug: 1 }` (único)
  - `{ title: 1 }`
- **`episodes`**
  - `{ animeId: 1, season: 1, episodeNumber: 1 }` (único — evita duplicar o mesmo episódio; permite sobrescrever ao re-enviar)
- **`subtitle_lines`**
  - `{ epId: 1, i: 1 }` (único — busca de contexto + deleção rápida por episódio)
  - `{ a: 1, s: 1, ep: 1 }` (filtro por animes selecionados + deleção rápida por anime)
- **`bookmarks`**
  - `{ videoTag: 1, createdAt: -1 }` (agrupamento por roteiro de vídeo do YouTube)

### 3.2. Índice MongoDB Atlas Search (`japanese_search`) — Recomendado!
O índice padrão `$text` do MongoDB **não entende japonês** (pois depende de espaços entre palavras). Com o **Atlas Search** (gratuito no M0) usando o analisador **`lucene.japanese` (Kuromoji)**:
- Busca por `食べる` encontra automaticamente conjugações como `食べた`, `食べない`, `食べて`, `食べます`.
- Permite filtrar por animes escolhidos (`a` = `objectId`) com latência de poucos milissegundos.

#### Como criar no painel do MongoDB Atlas:
1. Acesse seu cluster no MongoDB Atlas → aba **Atlas Search** → **Create Search Index**.
2. Escolha **JSON Editor**.
3. Selecione o banco de dados do projeto e a coleção **`subtitle_lines`**.
4. Nomeie o índice como **`japanese_search`**.
5. Cole a definição abaixo:

```json
{
  "mappings": {
    "dynamic": false,
    "fields": {
      "t": {
        "type": "string",
        "analyzer": "lucene.japanese",
        "searchAnalyzer": "lucene.japanese"
      },
      "a": {
        "type": "objectId"
      },
      "s": {
        "type": "number"
      },
      "ep": {
        "type": "number"
      }
    }
  }
}
```

### 3.3. Dois Modos de Busca na Aplicação
A API `/api/search` suporta ambos os modos:
1. **Modo Inteligente (`mode=smart`)**: usa o Atlas Search (`lucene.japanese`) para encontrar formas conjugadas e ordenar por relevância. Se o índice ainda não tiver sido criado no Atlas, faz **fallback automático** para o modo exato e exibe um aviso discreto na interface.
2. **Modo Exato (`mode=exact`)**: executa busca literal (`$regex` escapado, estilo `grep`), ideal para expressões parciais, partículas ou escritas específicas em kana (ex: `じゃないか`, `ってば`). Quando animes são selecionados no filtro, o índice `{ a: 1, s: 1, ep: 1 }` reduz drasticamente o escopo da varredura.
