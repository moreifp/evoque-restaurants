# Evoque Restaurants — regras para trabalhar neste repositório

- Português do Brasil em tudo (código, telas, commits, explicações).
- Feito só com o Claude. O projeto saiu do Lovable em out/2026.
- Telas: poucos cliques, pouco texto, ícones grandes, navegação óbvia. Não mudar o visual sem o Fausto pedir.
- Nunca gravar chave, senha ou token no código nem no git. O front usa só chaves publicáveis (`.env` local, fora do git — modelo em `.env.example`; no Cloudflare, nas variáveis de build); as secretas ficam nos secrets do Supabase.
- Toda mudança numa branch nova + PR; merge na `main` quando o Fausto mandar. Ele testa no iPhone e no Mac.

## Onde roda
- **App:** https://restaurantes.evoque.global — é o único endereço do app. O GitHub Pages (`moreifp.github.io/evoque-restaurants`) e o link antigo do Lovable **não** são o app.
- **Front:** Cloudflare Workers: SPA estática de `dist/` + `worker/index.ts` (só a rota `/api/nfce`) — `wrangler.jsonc`. O Workers Builds está ligado ao GitHub: **todo merge na `main` publica sozinho** (~2 min). Para forçar um build, basta um commit novo na `main`.
- **Variáveis de build no Cloudflare** (Settings → Builds → Variables and secrets): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`. Sem elas o app abre o logo e fica em tela branca.
- **Banco, auth, storage e edge functions:** Supabase próprio do Fausto, projeto `evoque-restaurants` (`qmbmifmqnkkiwlshcjzm`), pasta `supabase/`.
- **Edge functions** (`supabase/functions/`): IA (Anthropic) para nota do restaurante, rótulo de vinho, recibo e cardápio; áudio (ElevenLabs); mapas (Google Places); backup no Google Drive; compartilhamento por token; integração com o Evoque Viagens (`embed-exchange`, `my-trips`).
- **Admin:** função `admin-dashboard`, liberada por lista de e-mails dentro da própria função.
- **Secrets das functions:** `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ELEVENLABS_API_KEY`, `GOOGLE_PLACES_API_KEY`, `GOOGLE_DRIVE_*`, `RESEND_API_KEY`, `EVOQUE_VIAGENS_*`, `CRON_SECRET`.

## Lista de restaurantes (`RestaurantGrid`)
- Em "Culinary Experience" e na aba Restaurantes cada restaurante tem uma **lixeira** (`canDelete`) com confirmação "Apagar {nome}?". Apaga como a tela do restaurante: limpa o inbox de originais, apaga a entrada e tira da lista na hora.

## Tela do restaurante (`src/pages/RestaurantDetail.tsx`)
- **Editar** abre `/dining/:id/edit` = `AddRestaurant` (o mesmo formulário do cadastro) carregado com o restaurante (`loadEntryForEdit`, flag `editing` no rascunho: não grava no aparelho nem vai para a fila). Salvar grava no mesmo registro e volta para a ficha.
- O formulário de edição antigo (Lovable: Companhia, Tags, Links de redes sociais) foi tirado em 06/11/2026 e está guardado em `arquivo/RestaurantDetail-edicao-antiga.tsx.txt` (fora do build), caso volte a ser útil.
- Seções **Lugar, Comida, Cardápio, Vinho, Amigos, Vídeos e Recibo** são recolhíveis (setinha), começam fechadas e mostram a quantidade de fotos. Estado em `openSections`.
- A **tradução do cardápio** de cada foto também é recolhível (abre sozinha ao editar).
- No fim da tela, botão grande **Compartilhar** → folha `src/components/share/ShareSheet.tsx`.

## Compartilhar (`ShareSheet.tsx`, `src/lib/sharePack.ts`, `src/lib/pdfText.ts`)
- Folha com nome e endereço, 6 bolinhas (Lugar, Cardápio, Comida, Vinho, Amigos, Recibo) que **começam desmarcadas**; bolinha sem foto fica apagada. Embaixo, botões **PDF** e **WhatsApp**, sempre ativos: **nada marcado = vai tudo que tem foto** (antes os botões ficavam cinza e "não funcionavam").
- **Toque esfriado (19/11/2026):** montar o PDF / baixar fotos leva segundos e, dentro do Viagens (iframe), o iPhone recusa `navigator.share` e `window.open` sem toque recente — os botões pareciam mortos. Agora tenta na hora (`tryNativeShare`, `tryOpen`); se recusar, a folha troca os botões por um botão grande **"Pronto · tocar para enviar"**, que chama a folha dentro do novo toque (`shareInGesture`). WhatsApp no computador usa `wa.me` (o `whatsapp://` não sai de dentro do iframe).
- **Rodinha (14/12/2026):** a rodinha do botão gira só enquanto o PDF/as fotos são preparados (o PDF do Leggero monta em 0,2 s). Antes ficava girando enquanto a folha de compartilhar do aparelho estivesse aberta — no Chrome do Mac parecia travado. **PDF no computador** agora abre direto numa aba nova (`tryOpen`), sem a folha do Mac; no iPhone continua a folha nativa.
- **WhatsApp no iPhone/Android:** `navigator.share` com as fotos + texto (nome, endereço, data, nota) → folha nativa → WhatsApp → um ou mais contatos.
- **WhatsApp no iPhone com muitas fotos (14/12/2026):** mais de 6 fotos escolhidas (`MAX_FOTOS_SOLTAS`) → em vez das fotos soltas vai o texto + **um link só** para o PDF (mesmo caminho do computador: `makePdf` + `uploadSharePdf`), pela folha nativa. Até 6 fotos continua mandando as fotos.
- **WhatsApp no computador:** a folha do Mac não lista o WhatsApp para arquivos. Então gera o PDF, sobe para `restaurant-photos/<uid>/compartilhados/<aleatório>/` e abre `whatsapp://send` com o texto e **um link só** (cai no WhatsApp Web se o app não abrir). Um link por foto não serve: o WhatsApp só mostra a prévia do primeiro.
- **PDF:** A4 com cabeçalho, fotos por seção (duas por linha) e, se o Cardápio estiver marcado e houver tradução, um **anexo no fim** com a tradução formatada, link "Ver tradução do cardápio »" na seção e índice lateral. Gerado no aparelho com `jspdf`.
- As fontes padrão do PDF só têm o alfabeto latino: `pdfSafe` tira emojis; a nota sai como "4/5" (a estrela não existe na fonte).

## QR code no cardápio e no recibo (`src/lib/qrLink.ts`, função `read-qr-link`, `worker/index.ts`)
- Não há botão novo: a foto de **Cardápio** ou **Recibo** é examinada por dois leitores: **ZXing** (`zxing-wasm`, WebAssembly servido pelo app — `zxing_reader.wasm?url`, carregado só na 1ª foto; 1600/1000 px, `tryHarder`/`tryInvert`/`tryRotate`) e, de reserva, `jsqr` (1000/800/1400/600 px, `inversionAttempts: "attemptBoth"`). Achou link web → lê o link; senão, ou se o link falhar, lê a foto como antes. Durante a leitura pelo link a tela mostra "QR code encontrado · lendo o cardápio do link (até 1 min)" — um PDF de 6 páginas leva ~50 s.
- Pontos que usam: `draftEngine.runAi` (cadastro), `UnifiedMediaUpload` (edição: recibo e "Traduzir") e `RestaurantDetail.handleTranslateMenu`. Sempre por `translateMenuSmart` / `processReceiptSmart`.
- **Cardápio:** `read-qr-link` abre página web (texto + segue até 2 links de PDF/Drive), PDF, imagem, arquivo ou **pasta pública do Google Drive** (`embeddedfolderview`) e Google Docs; traduz com o mesmo formato do `translate-menu`. O link fica na legenda (`caption`) da foto e aparece o selo "Lido pelo QR code · Abrir original". Cardápios que só montam com JavaScript (apps de cardápio digital) não abrem → cai na foto.
- **Recibo (NFC-e):** a Sefaz-SP **bloqueia servidores de nuvem** — testado em 02/11/2026: Amazon (funções e banco do Supabase) **e também o Cloudflare** (`/api/nfce` recebe a página "Request Rejected"). Só abre no aparelho da pessoa (exige `|` como `%7C` e User-Agent de navegador). Hoje, com NFC-e, o recibo cai na leitura da foto. `/api/nfce` (Worker, só domínios de Sefaz) ficou no app: pode servir para outros estados. Ideia em aberto: favorito do Safari "Enviar ao Evoque" que manda o texto da nota do próprio celular. CPF/nome do consumidor sempre retirados antes da IA.
- Segurança do `read-qr-link`: exige login, recusa endereços internos/privados, confere cada redirecionamento, limite de 20 MB e 20 s.

## Nota fiscal pelo favorito "Enviar ao Evoque" (`src/lib/nfceSend.ts`, `NotaRecebida.tsx`, função `receive-nfce`)
- Como a Sefaz só abre a nota no celular da pessoa, quem lê a página é um **favorito do Safari** (bookmarklet com a chave pessoal): tira linhas de CPF e abre `/nota#k=<chave>&u=<link>&t=<texto>`.
- `/nota` (rota pública, sem login) apaga o `#` da barra, manda para `receive-nfce` (sem JWT; a chave identifica a pessoa; 20 notas/hora), que lê os itens com Haiku e grava em `pending_receipts`.
- O app pega a nota com `usePendingNota` (ao abrir a tela, ao voltar ao app e a cada 8 s): no **cadastro**, vira o Recibo do rascunho (imagem "recibo digital" gerada em canvas + itens, sem IA de novo); no **restaurante salvo**, só se a visita é de hoje/ontem, substitui o recibo. Notas valem 3 h. Depois de usada: `status = 'used'`.
- Tabelas: `nfce_send_keys` (uma chave por pessoa; trocar a chave em Conta invalida o favorito antigo) e `pending_receipts`.
- Configuração: Conta → "Nota fiscal pelo QR" (`NotaFavoritoCard`): copiar código + 3 passos. No cadastro, recibo com QR de NFC-e não lido mostra "Abrir nota" (`NfceHint`).

## Cardápio e Recibo: "Foto" ou "QR code" (cadastro)
- No cadastro (`AddRestaurant`), tocar em **Cardápio** ou **Recibo** abre a escolha **Foto** (câmera de sempre) | **QR code** (`QrScanner`: câmera ao vivo, lê sozinho com `readQrFromImageData` — ZXing + jsQR — e fecha).
- **Cardápio por QR:** o quadro da câmera vira a foto (com `qrUrl` já preenchido) e o app traduz pelo link.
- **Recibo por QR de NFC-e:** abre a folha "Nota fiscal encontrada" com o botão **Abrir nota no Safari** (o iPhone exige o toque; `window.open` depois de leitura assíncrona é bloqueado). Na nota, o favorito "Enviar ao Evoque" faz o resto. QR de recibo com link comum: igual ao cardápio.

## Nota fiscal pelo atalho do iPhone (caminho principal desde 02/11/2026)
- O favorito do Safari não funciona bem no app instalado na tela de início: o iPhone abre a nota numa janela interna sem favoritos (`x-safari-https://` não resolveu).
- Solução em uso: atalho **"Enviar ao Evoque"** no app Atalhos do Fausto: escaneia o QR → "Obter conteúdo do URL" (GET, `User-Agent` de Safari do iPhone; a Sefaz aceita porque sai do celular) → rich text a partir do HTML → texto → POST JSON `{k, u, t}` para `…/functions/v1/receive-nfce` → notificação. Testado: notas chegam e entram no Recibo em ~20 s.
- No cadastro, **Recibo** no iPhone mostra **Foto** | **Nota fiscal**; "Nota fiscal" abre `shortcuts://run-shortcut?name=Enviar%20ao%20Evoque` (o nome do atalho precisa ser exatamente esse). Fora do iPhone continua o leitor de QR.

## Câmera do app (`QuickCamera`): zoom, flash e leitura na hora (26/12/2026)
- A câmera é a do próprio app (`getUserMedia`), não a do iPhone: por isso dá para tirar várias fotos seguidas sem sair da tela.
- **Zoom 1× · 2× · 3×:** recorte do quadro (o visor amplia com `scale`, a foto sai recortada no centro). Não usa a lente tele.
- **0,5×:** troca para a lente ultra-angular traseira (`enumerateDevices`, rótulo com "ultra"); o botão só aparece se o aparelho informar essa lente. Trocar de lente religa a câmera. Não testado no iPhone do Fausto.
- O botão **Pronto** da câmera virou **Voltar** (fecha a câmera e volta à ficha do mesmo restaurante; não salva).
- **Flash:** luz contínua (`torch`), botão só aparece se o aparelho informar `getCapabilities().torch`. Não testado no iPhone do Fausto.
- **Leitura na hora:** a IA já rodava ao tirar a foto, mas o resultado ficava atrás da câmera (só se via depois do "Pronto"). Agora o visor mostra "Traduzindo cardápio…" / "Lendo recibo…" e depois o botão **"Cardápio traduzido · Ver"**, que abre a tradução/recibo por cima da câmera (`renderResult`), com **Voltar à câmera**. A miniatura na faixa ganha rodinha / ✓.
- Leitura que cai na fila (internet fraca) tenta de novo sozinha a cada 8 s (`temFila` em `AddRestaurant`), sem esperar o Salvar.

## Tradução do cardápio: "Só os pratos" | "Com explicação"
- `withoutExplanations` (`src/lib/menuText.ts`) tira as linhas "(...)" de explicação (inclusive em mais de uma linha) e notas `>`. Padrão: só os pratos, com fonte maior. Preferência no aparelho (`useMenuExplain`, localStorage). Vale no cadastro, no restaurante e na foto ampliada. O PDF do Compartilhar leva a tradução completa.

## Lições aprendidas
- **Fotos vazias (Ristorantino, 28/10/2026):** tiradas no módulo de restaurantes dentro do Evoque Viagens (iframe, `upload_origin = viagens`); Lugar/Comida só subiam ao salvar (2h20 depois) e o iPhone já tinha apagado o arquivo temporário → 3 arquivos de 0 byte no Storage e no Drive. Agora `handleCapture` copia os bytes na hora (`arrayBuffer`), dentro do Viagens a foto sobe na hora, e `ensureUploaded` recusa original vazio (`EMPTY_ORIGINAL`): o salvar continua sem ela e avisa quantas se perderam.
- **Safari e cache:** foto que a tela já mostrou em tamanho cheio (via `srcSet`, sem CORS) faz o `fetch` com CORS da mesma URL falhar no iPhone. `fetchAsFile` (`src/lib/saveToPhotos.ts`) baixa com parâmetro extra na URL e `cache: "no-store"`. Não remover.
- O iPhone exige o gesto do usuário para `navigator.share`: as fotos são pré-baixadas enquanto se escolhem as bolinhas.
- Falha ao baixar foto não pode ser silenciosa: o compartilhar avisa quantas ficaram de fora.

## Pontos de atenção
- `src/pages/RestaurantDetail.tsx` (~1.600 linhas) e `AddRestaurant.tsx` (~1.350) concentram quase tudo — mexer com cuidado e testar no iPhone.
- O lint tem ~12 avisos antigos (`any` sem tipo) herdados do Lovable em `RestaurantDetail.tsx`; não afetam o app. Mudanças novas não devem criar avisos novos.
- Não há testes automatizados ainda; `src/lib` e `src/utils` são os primeiros candidatos (`pdfText.ts` é puro e fácil de testar).
- Clone raso: se o `git` não enxergar a branch remota, `git config remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*" && git fetch`.

## Versões
- `final-2026-10-10` — antes do teste com dados reais.
- `final-2026-10-26` — compartilhar (PDF/WhatsApp no iPhone e no Mac), seções recolhíveis, tradução do cardápio no PDF, deploy automático pelo Cloudflare.
