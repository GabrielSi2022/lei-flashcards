# Lei Flashcards — Versão PWA (iOS, Android e Desktop)

Versão **PWA 100% offline-first** do aplicativo **Lei Flashcards**, pronta para publicação gratuita no **GitHub Pages** e instalação no **iPhone (Safari)**, **Android (Chrome)** e computador.

## Recursos

- **100% Offline-First (IndexedDB + Service Worker):** Todos os cards, revisões e histórico ficam salvos localmente no aparelho.
- **Dark Mode Nativo & Zona do Polegar:** Paleta `#121212` / `#1E1E1E` / `#2C2C2C` / `#F5F5F5`, botões de avaliação (`>= 58px`) fixos no rodapé e toque em qualquer área do card para virar.
- **Suporte a Cloze (`{{...}}`) e Pergunta & Resposta (`qa`).**
- **Algoritmo SM-2 + Fila Inteligente + Treinar Pontos Fracos:** Exatamente a mesma lógica do app Android (incluindo reinserção de cards errados no final da fila da sessão atual).
- **Resetar Porcentagens de Acerto (Novo!):** Zere o desempenho de forma **Geral**, por **Matéria** ou por **Assunto específico**, escolhendo entre:
  - *Apenas zerar porcentagens* (mantém a agenda de revisões do SM-2); ou
  - *Zerar porcentagens + reiniciar agenda SM-2* (volta os cards para estudo imediato).
- **Backup `.json` 100% compatível com o app Android:** Exporte no celular Android e restaure no iPhone (ou vice-versa) sem perder o progresso SM-2.

---

## Como Publicar Gratuitamente no GitHub Pages

1. Crie um repositório no GitHub (por exemplo, `lei-flashcards`).
2. Envie **todos os arquivos desta pasta** para a branch `main` (você pode usar `git push` ou clicar em **Add file → Upload files** direto pelo site do GitHub):
   ```bash
   cd lei_flashcards_pwa
   git init
   git add .
   git commit -m "Publicar Lei Flashcards PWA"
   git branch -M main
   git remote add origin https://github.com/SEU_USUARIO/lei-flashcards.git
   git push -u origin main
   ```
3. No GitHub, abra **Settings → Pages**:
   - Em **Source**, selecione **Deploy from a branch**.
   - Em **Branch**, escolha `main` e pasta `/ (root)` e clique em **Save**.
4. Em ~1 minuto seu link estará no ar em:
   `https://SEU_USUARIO.github.io/lei-flashcards/`

---

## Como Instalar no Celular

### No iPhone (iOS)
1. Abra o link do GitHub Pages no **Safari**.
2. Toque no botão **Compartilhar** (ícone de quadrado com seta para cima).
3. Toque em **Adicionar à Tela de Início** → **Adicionar**.
4. Abra pelo novo ícone na tela inicial (tela cheia e 100% offline).

### No Android
1. Abra o link no **Google Chrome**.
2. Toque no menu **`⋮` → Instalar aplicativo** (ou **Adicionar à tela inicial**).

> **Dica de segurança (iOS):** salve um backup clicando em **Importar → Exportar Backup Completo (.json)** no iCloud Drive periodicamente para proteger seu histórico contra limpezas manuais do Safari.
