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

---

## Formato JSON Aceito pelo Aplicativo

Na aba **Importar**, o aplicativo aceita uma **lista JSON (`[...]`)** contendo objetos com os seguintes campos:

| Campo | Obrigatório | Tipo | Descrição |
| :--- | :---: | :--- | :--- |
| `materia` | Sim | `string` | Nome da disciplina (ex.: `"Direito Penal"`). |
| `assunto` | Sim | `string` | Tópico dentro da matéria (ex.: `"Aplicação da Lei Penal"`). |
| `tipo` | Sim | `"cloze"` ou `"qa"` | `"cloze"` para omissão de palavras (`{{...}}`) ou `"qa"` para pergunta e resposta. |
| `frente` | Sim | `string` | Texto da frente. No tipo `"cloze"`, marque os trechos ocultos entre chaves duplas `{{...}}`. |
| `verso` | Sim | `string` | Explicação, resumo ou pegadinha de prova (no tipo `"cloze"`) ou resposta completa (no tipo `"qa"`). |
| `artigo` | Não | `string` ou `null` | Referência legal (ex.: `"Art. 2º, parágrafo único, CP"`). |

### Exemplo de JSON válido

```json
[
  {
    "materia": "Direito Penal",
    "assunto": "Aplicação da Lei Penal",
    "tipo": "cloze",
    "frente": "A lei posterior, que de qualquer modo favorecer o agente, {{aplica-se aos fatos anteriores}}, ainda que decididos por sentença condenatória transitada em julgado.",
    "verso": "Retroatividade da lei penal mais benéfica (novatio legis in mellius). Alcança inclusive fatos com trânsito em julgado.",
    "artigo": "Art. 2º, parágrafo único, CP"
  },
  {
    "materia": "Direito Processual Penal",
    "assunto": "Inquérito Policial - Características",
    "tipo": "qa",
    "frente": "A autoridade policial pode mandar arquivar os autos de inquérito policial?",
    "verso": "Não. A autoridade policial NÃO poderá mandar arquivar autos de inquérito (princípio da indisponibilidade).",
    "artigo": "Art. 17, CPP"
  }
]
```

---

## Prompt Pronto para Gerar Flashcards com IA

Copie o prompt abaixo, cole no ChatGPT, Gemini ou Claude e substitua o final pelo trecho de lei, aula ou resumo que você quer transformar em flashcards:

```text
Atue como um especialista em concursos públicos brasileiros e crie flashcards de alta retenção a partir do conteúdo que vou enviar abaixo.

REGRAS OBRIGATÓRIAS DE SAÍDA:
1. Responda APENAS com um JSON válido (uma lista `[...]`), sem explicações antes ou depois e sem comentários.
2. Cada objeto da lista deve conter exatamente as chaves:
   - "materia": nome da disciplina (texto obrigatório)
   - "assunto": tema específico do bloco de artigos (texto obrigatório, padronizado para agrupar bem)
   - "tipo": use "cloze" (preferencial para lei seca) ou "qa" (para conceitos, exceções e pegadinhas)
   - "frente": no tipo "cloze", use a redação fiel da lei ocultando termos-chave (prazos, exceções, verbos críticos, frações, competências) entre chaves duplas {{assim}}; no tipo "qa", faça uma pergunta direta de prova
   - "verso": no tipo "cloze", explique a regra/pegadinha de banca de forma objetiva; no tipo "qa", dê a resposta direta e completa
   - "artigo": dispositivo legal exato (ex.: "Art. 10, caput, CPP") ou null se não houver
3. Evite lacunas longas demais no "cloze"; prefira ocultar termos cirúrgicos que as bancas costumam trocar.
4. Use aspas duplas corretamente em todo o JSON (nunca use aspas duplas sem escape dentro dos textos).

FORMATO EXATO ESPERADO:
[
  {
    "materia": "Direito Processual Penal",
    "assunto": "Inquérito Policial - Prazos",
    "tipo": "cloze",
    "frente": "O inquérito deverá terminar no prazo de {{10 dias}}, se o indiciado tiver sido preso em flagrante, ou estiver preso preventivamente, ou no prazo de {{30 dias}}, quando estiver solto.",
    "verso": "Regra geral do CPP. Cuidado com leis especiais (ex.: Lei de Drogas: 30 dias preso / 90 dias solto).",
    "artigo": "Art. 10, caput, CPP"
  }
]

CONTEÚDO PARA TRANSFORMAR EM FLASHCARDS:
[COLE AQUI OS ARTIGOS DE LEI OU SEU RESUMO]
```
