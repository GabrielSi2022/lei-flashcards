import { escapeHtml, renderClozeHtml, renderPlainTextHtml } from './cloze.js';
import {
  deleteCard,
  getAllCards,
  getAllHistory,
  getDistinctMaterias,
  getReviewedTodayCount,
  getSmartStudyQueue,
  getSubjectGroups,
  getTopWeakTopics,
  getTopicStats,
  getWeakPointsQueue,
  insertCard,
  insertCardsBatch,
  openDatabase,
  recordReviewAndUpdateCard,
  resetAccuracyStats,
  resetCardProgress,
  restoreBackup,
  searchCards,
  updateCard,
} from './db.js';
import {
  JsonImportError,
  SAMPLE_IMPORT_JSON,
  buildBackupJson,
  parseBackupJson,
  parseCardsForImport,
} from './json-io.js';
import { evaluateCard, previewIntervals } from './sm2.js';

// ============================================================
// Estado global da aplicação
// ============================================================
const state = {
  cards: [],
  history: [],
  activeTab: 'estudar',
  selectedMateria: null, // null = Todas
  searchQuery: '',
  openTopic: null, // { materia, assunto } | null
  session: null, // { title, subtitle, queue, totalCards, completedCards, isRevealed, isSaving, requeuedIds, gradeCounts }
  editor: {
    editingCard: null,
    tipo: 'cloze',
    onSaved: null,
  },
  resetModal: {
    scope: 'all', // 'all' | 'materia' | 'assunto'
    materia: null,
    assunto: null,
  },
  pendingRestore: null, // { payload, rawJson }
  confirmCallback: null,
  toastTimer: null,
};

// ============================================================
// Helpers DOM & Formatação
// ============================================================
const $ = (id) => document.getElementById(id);

function showToast(message, durationMs = 2800) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.hidden = true;
  }, durationMs);
}

function getRateBadgeHtml(percentualErro, hasReviews) {
  if (!hasReviews) {
    return '<span class="rate-badge rate-new"><span class="dot dot-muted"></span>Novo</span>';
  }
  const acerto = Math.max(0, 100 - percentualErro);
  let cls = 'rate-green';
  let dot = 'dot-green';
  if (percentualErro > 30) {
    cls = 'rate-red';
    dot = 'dot-red';
  } else if (percentualErro >= 15) {
    cls = 'rate-yellow';
    dot = 'dot-yellow';
  }
  return `<span class="rate-badge ${cls}"><span class="dot ${dot}"></span>${Math.round(acerto)}% acerto</span>`;
}

function getErrorBadgeHtml(percentualErro, hasReviews) {
  if (!hasReviews) {
    return '<span class="rate-badge rate-new"><span class="dot dot-muted"></span>Novo</span>';
  }
  let cls = 'rate-green';
  let dot = 'dot-green';
  if (percentualErro > 30) {
    cls = 'rate-red';
    dot = 'dot-red';
  } else if (percentualErro >= 15) {
    cls = 'rate-yellow';
    dot = 'dot-yellow';
  }
  return `<span class="rate-badge ${cls}"><span class="dot ${dot}"></span>${Math.round(percentualErro)}% erro</span>`;
}

function formatDateShort(isoStr) {
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return 'Agora';
  if (dt.getTime() <= Date.now()) return 'Agora';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${dt.getFullYear()}`;
}

function formatFileStamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

// ============================================================
// Recarregamento & Renderização Geral
// ============================================================
async function reloadData() {
  const [cards, history] = await Promise.all([getAllCards(), getAllHistory()]);
  state.cards = cards;
  state.history = history;

  const materias = getDistinctMaterias(cards);
  if (state.selectedMateria && !materias.includes(state.selectedMateria)) {
    state.selectedMateria = null;
  }

  renderAll();
}

function renderAll() {
  renderDashboard();
  renderDecks();
  renderImportSummary();
  if (state.openTopic) {
    renderTopicView();
  }
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const titles = {
    estudar: 'Lei Flashcards',
    baralhos: 'Baralhos e Estatísticas',
    importar: 'Importar e Backup',
  };
  $('topBarTitle').textContent = titles[tabName] || 'Lei Flashcards';

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  if (tabName === 'baralhos') renderDecks();
  if (tabName === 'estudar') renderDashboard();
}

// ============================================================
// ABA 1: DASHBOARD DE ESTUDO
// ============================================================
function renderDashboard() {
  const now = new Date();
  const materias = getDistinctMaterias(state.cards);
  const dueQueue = getSmartStudyQueue(state.cards, state.selectedMateria, now);
  const weakQueue = getWeakPointsQueue(state.cards, state.selectedMateria);
  const topWeak = getTopWeakTopics(state.cards, state.selectedMateria, 3);
  const reviewedToday = getReviewedTodayCount(state.history, now);

  // Chips horizontais de matéria
  const chipsHtml = [
    `<button class="chip ${state.selectedMateria === null ? 'selected' : ''}" data-materia="" type="button">Todas</button>`,
    ...materias.map(
      (m) =>
        `<button class="chip ${state.selectedMateria === m ? 'selected' : ''}" data-materia="${escapeHtml(m)}" type="button">${escapeHtml(m)}</button>`
    ),
  ].join('');
  $('materiaChips').innerHTML = chipsHtml;

  // Hero card
  const dueCount = dueQueue.length;
  const newDueCount = dueQueue.filter((c) => (Number(c.total_revisoes) || 0) === 0).length;
  const revDueCount = dueCount - newDueCount;

  const filteredCards = state.selectedMateria
    ? state.cards.filter((c) => c.materia === state.selectedMateria)
    : state.cards;
  const sumRev = filteredCards.reduce((acc, c) => acc + (Number(c.total_revisoes) || 0), 0);
  const sumErr = filteredCards.reduce((acc, c) => acc + (Number(c.total_erros) || 0), 0);

  $('heroMateriaLabel').textContent = state.selectedMateria ?? 'Todas as Matérias';
  $('heroTodayPill').textContent = `Hoje: ${reviewedToday} rev.`;
  $('heroDueCount').textContent = String(dueCount);
  $('heroDueLabel').textContent = dueCount === 1 ? 'card pronto hoje' : 'cards prontos hoje';
  $('statNewDue').textContent = `${newDueCount} novos`;
  $('statRevDue').textContent = `${revDueCount} revisões`;
  $('statTotalDb').textContent = `${state.cards.length} no banco`;

  if (sumRev > 0) {
    const errPct = (sumErr / sumRev) * 100;
    const accPct = Math.max(0, 100 - errPct);
    $('statOverallAccuracyPill').hidden = false;
    $('statOverallAccuracy').textContent = `${Math.round(accPct)}% acerto`;
    const dot = $('statOverallDot');
    dot.className = `dot ${errPct > 30 ? 'dot-red' : errPct >= 15 ? 'dot-yellow' : 'dot-green'}`;
  } else {
    $('statOverallAccuracyPill').hidden = true;
  }

  const isEmptyDb = state.cards.length === 0;
  $('heroEmptyActions').hidden = !isEmptyDb;
  $('heroStudyActions').hidden = isEmptyDb;

  const btnSmart = $('btnStartSmart');
  btnSmart.disabled = dueCount === 0;
  btnSmart.textContent = dueCount > 0 ? 'Estudar Fila Inteligente' : 'Tudo em dia por hoje!';

  const btnWeak = $('btnStartWeak');
  btnWeak.disabled = weakQueue.length === 0;
  btnWeak.textContent = `Treinar Pontos Fracos (${weakQueue.length})`;

  // Atenção redobrada (Top 3)
  const weakList = $('weakTopicsList');
  if (topWeak.length === 0) {
    weakList.innerHTML = `
      <div class="card empty-state-card">
        ${
          state.cards.length === 0
            ? 'Assim que você começar a revisar, seus assuntos com mais erros aparecerão aqui.'
            : 'Nenhum erro registrado neste filtro até o momento. Excelente desempenho!'
        }
      </div>
    `;
  } else {
    weakList.innerHTML = topWeak
      .map(
        (t, idx) => `
          <button class="card weak-topic-item" data-open-materia="${escapeHtml(t.materia)}" data-open-assunto="${escapeHtml(t.assunto)}" type="button">
            <span class="rank-box">#${idx + 1}</span>
            <span class="topic-item-info">
              <span class="topic-item-title">${escapeHtml(t.assunto)}</span>
              <span class="topic-item-sub">${escapeHtml(t.materia)} • ${t.totalErros}/${t.totalRevisoes} erros (${Math.round(t.percentualAcerto)}% acerto)</span>
            </span>
            ${getErrorBadgeHtml(t.percentualErro, t.hasReviews)}
          </button>
        `
      )
      .join('');
  }
}

// ============================================================
// ABA 2: BARALHOS E ESTATÍSTICAS
// ============================================================
function renderDecks() {
  const container = $('decksContainer');
  const query = state.searchQuery.trim();
  $('btnClearSearch').hidden = !query;

  // Resumo geral de aproveitamento + botão Resetar %
  const totalRev = state.cards.reduce((s, c) => s + (Number(c.total_revisoes) || 0), 0);
  const totalErr = state.cards.reduce((s, c) => s + (Number(c.total_erros) || 0), 0);
  if (totalRev > 0) {
    const errPct = (totalErr / totalRev) * 100;
    const accPct = Math.max(0, 100 - errPct);
    $('decksOverallAccuracy').textContent = `${Math.round(accPct)}% acerto`;
    $('decksOverallAccuracy').className =
      errPct > 30 ? 'text-errei' : errPct >= 15 ? 'text-dificil' : 'text-bom';
    $('decksOverallDetails').textContent = `${totalRev - totalErr}/${totalRev} acertos • ${Math.round(errPct)}% erro`;
  } else {
    $('decksOverallAccuracy').textContent = 'Sem revisões';
    $('decksOverallAccuracy').className = '';
    $('decksOverallDetails').textContent = `${state.cards.length} card(s) cadastrados`;
  }
  $('btnOpenResetStats').disabled = state.cards.length === 0;

  if (query) {
    const matches = searchCards(state.cards, query);
    if (matches.length === 0) {
      container.innerHTML = `<div class="card empty-state-card">Nenhum card encontrado para "${escapeHtml(query)}".</div>`;
      return;
    }
    container.innerHTML = matches.map((c) => renderCardListItemHtml(c, true)).join('');
    return;
  }

  const groups = getSubjectGroups(state.cards);
  if (groups.length === 0) {
    container.innerHTML = `
      <div class="card empty-state-card">
        Nenhum baralho cadastrado ainda. Use a aba <strong>Importar</strong> ou toque no botão <strong>+</strong> acima para criar seu primeiro flashcard.
      </div>
    `;
    return;
  }

  const autoOpen = groups.length <= 3 ? ' open' : '';
  container.innerHTML = groups
    .map(
      (g) => `
        <details class="subject-group"${autoOpen}>
          <summary>
            <div class="subject-summary-left">
              <span class="subject-title">${escapeHtml(g.materia)}</span>
              <span class="subject-meta">${g.totalCards} cards • ${g.dueCards} para hoje • ${g.topics.length} assunto(s)</span>
            </div>
            ${getRateBadgeHtml(g.percentualErro, g.hasReviews)}
            <svg class="subject-chevron" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </summary>
          <div class="topic-list-inner">
            ${g.topics
              .map(
                (t) => `
                  <div class="topic-row">
                    <button class="topic-row-main" data-open-materia="${escapeHtml(t.materia)}" data-open-assunto="${escapeHtml(t.assunto)}" type="button">
                      <span class="topic-row-text">
                        <span class="topic-row-name">${escapeHtml(t.assunto)}</span>
                        <span class="topic-row-sub">${t.totalCards} cards • ${t.dueCards} vencidos${t.hasReviews ? ` • ${Math.round(t.percentualErro)}% erro` : ''}</span>
                      </span>
                      ${getRateBadgeHtml(t.percentualErro, t.hasReviews)}
                    </button>
                    <button
                      class="topic-reset-mini"
                      type="button"
                      title="Resetar porcentagens deste assunto"
                      aria-label="Resetar porcentagens de ${escapeHtml(t.assunto)}"
                      data-reset-materia="${escapeHtml(t.materia)}"
                      data-reset-assunto="${escapeHtml(t.assunto)}"
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                        <path d="M3 3v5h5" />
                      </svg>
                    </button>
                  </div>
                `
              )
              .join('')}
          </div>
        </details>
      `
    )
    .join('');
}

function renderCardListItemHtml(card, showLocation = false) {
  const rev = Number(card.total_revisoes) || 0;
  const err = Number(card.total_erros) || 0;
  const errPct = rev > 0 ? (err / rev) * 100 : 0;

  return `
    <div class="card card-list-item">
      <div class="card-list-top">
        <span class="type-tag">${card.tipo === 'cloze' ? 'CLOZE' : 'P&R'}</span>
        ${
          showLocation
            ? `<span class="artigo-inline">${escapeHtml(card.materia)} • ${escapeHtml(card.assunto)}</span>`
            : card.artigo
              ? `<span class="artigo-inline">${escapeHtml(card.artigo)}</span>`
              : '<span class="artigo-inline"></span>'
        }
        ${getRateBadgeHtml(errPct, rev > 0)}
      </div>
      <p class="card-preview-front">${escapeHtml(card.frente)}</p>
      <p class="card-preview-back">${escapeHtml(card.verso)}</p>
      ${
        showLocation && card.artigo
          ? `<div class="muted-small" style="color:var(--dificil);margin-bottom:8px;">${escapeHtml(card.artigo)}</div>`
          : ''
      }
      <div class="card-list-footer">
        <span class="card-sm2-meta">Próx: ${formatDateShort(card.proxima_revisao)} • Int: ${card.intervalo_dias ?? 0}d • EF: ${(Number(card.fator_facilidade) || 2.5).toFixed(2)}</span>
        <div class="card-item-actions">
          <button class="icon-btn" type="button" title="Editar" data-card-action="edit" data-card-id="${card.id}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button class="icon-btn text-dificil" type="button" title="Resetar SM-2 e estatísticas" data-card-action="reset" data-card-id="${card.id}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
          </button>
          <button class="icon-btn text-errei" type="button" title="Excluir" data-card-action="delete" data-card-id="${card.id}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </div>
      </div>
    </div>
  `;
}

// ============================================================
// TELA DE CARDS DO ASSUNTO
// ============================================================
function openTopicView(materia, assunto) {
  state.openTopic = { materia, assunto };
  $('topicView').hidden = false;
  renderTopicView();
}

function closeTopicView() {
  state.openTopic = null;
  $('topicView').hidden = true;
}

function renderTopicView() {
  if (!state.openTopic) return;
  const { materia, assunto } = state.openTopic;
  $('topicViewTitle').textContent = assunto;
  $('topicViewSubtitle').textContent = materia;

  const cards = state.cards
    .filter((c) => c.materia === materia && c.assunto === assunto)
    .sort((a, b) => (b.total_erros || 0) - (a.total_erros || 0) || (a.fator_facilidade || 2.5) - (b.fator_facilidade || 2.5));

  const totalRev = cards.reduce((s, c) => s + (Number(c.total_revisoes) || 0), 0);
  const totalErr = cards.reduce((s, c) => s + (Number(c.total_erros) || 0), 0);
  const errPct = totalRev > 0 ? (totalErr / totalRev) * 100 : 0;

  $('topicCardCount').textContent = `${cards.length} flashcard(s)`;
  $('topicRateBadgeWrap').innerHTML = getRateBadgeHtml(errPct, totalRev > 0);
  $('btnTopicStudy').disabled = cards.length === 0;

  const list = $('topicCardsList');
  if (cards.length === 0) {
    list.innerHTML = '<div class="card empty-state-card">Nenhum card restante neste assunto.</div>';
  } else {
    list.innerHTML = cards.map((c) => renderCardListItemHtml(c, false)).join('');
  }
}

// ============================================================
// SESSÃO DE ESTUDO (COM REGRA DE REINSERÇÃO E ZONA DO POLEGAR)
// ============================================================
function startStudySession(title, subtitle, cards) {
  if (!cards || cards.length === 0) {
    showToast('Nenhum card disponível para esta sessão.');
    return;
  }

  state.session = {
    title,
    subtitle,
    queue: cards.map((c) => ({ ...c })),
    totalCards: cards.length,
    completedCards: 0,
    isRevealed: false,
    isSaving: false,
    requeuedIds: new Set(),
    gradeCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
  };

  $('sessionView').hidden = false;
  renderSession();
}

function closeStudySession() {
  state.session = null;
  $('sessionView').hidden = true;
  reloadData();
}

function renderSession() {
  const s = state.session;
  if (!s) return;

  $('sessionTitle').textContent = s.title;

  if (s.queue.length === 0) {
    $('sessionCardActions').hidden = true;
    $('sessionActiveBody').hidden = true;
    $('sessionCompleteBody').hidden = false;
    $('sessionCounter').textContent = `${s.totalCards} / ${s.totalCards}`;
    $('sessionProgressFill').style.width = '100%';

    const totalEvals = Object.values(s.gradeCounts).reduce((a, b) => a + b, 0);
    const errors = s.gradeCounts[1] || 0;
    const accuracy = totalEvals === 0 ? 100 : Math.round(((totalEvals - errors) / totalEvals) * 100);

    $('sessionCompleteSummary').textContent = `Você finalizou ${s.completedCards} card(s) com ${accuracy}% de aproveitamento.`;
    $('sumErrei').textContent = String(s.gradeCounts[1]);
    $('sumDificil').textContent = String(s.gradeCounts[2]);
    $('sumBom').textContent = String(s.gradeCounts[3]);
    $('sumFacil').textContent = String(s.gradeCounts[4]);
    return;
  }

  const card = s.queue[0];
  const step = Math.min(s.totalCards, s.completedCards + 1);
  const pct = s.totalCards > 0 ? Math.min(100, (s.completedCards / s.totalCards) * 100) : 100;

  $('sessionCardActions').hidden = false;
  $('sessionActiveBody').hidden = false;
  $('sessionCompleteBody').hidden = true;
  $('sessionCounter').textContent = `${step} / ${s.totalCards} • ${s.subtitle}`;
  $('sessionProgressFill').style.width = `${pct}%`;

  const isRequeued = s.requeuedIds.has(card.id);
  const badges = [
    `<span class="meta-badge meta-materia">${escapeHtml(card.materia)}</span>`,
    `<span class="meta-badge meta-assunto">${escapeHtml(card.assunto)}</span>`,
  ];
  if (card.artigo) {
    badges.push(`<span class="meta-badge meta-artigo">§ ${escapeHtml(card.artigo)}</span>`);
  }
  if (isRequeued) {
    badges.push('<span class="meta-badge meta-requeue">↻ Reforço desta sessão</span>');
  }
  $('sessionBadges').innerHTML = badges.join('');

  const stage = $('flashcardStage');
  stage.classList.toggle('is-revealed', s.isRevealed);

  $('cardStateLabel').textContent =
    card.tipo === 'cloze'
      ? s.isRevealed
        ? 'LEI REVELADA'
        : 'COMPLETE A LACUNA'
      : s.isRevealed
        ? 'PERGUNTA E RESPOSTA'
        : 'PERGUNTA';

  $('cardFrontContent').innerHTML =
    card.tipo === 'cloze'
      ? renderClozeHtml(card.frente, s.isRevealed)
      : renderPlainTextHtml(card.frente);

  $('cardBackSection').hidden = !s.isRevealed;
  if (s.isRevealed) {
    $('cardBackKicker').textContent =
      card.tipo === 'cloze' ? 'EXPLICAÇÃO / PEGADINHA' : 'RESPOSTA';
    $('cardBackContent').innerHTML = renderPlainTextHtml(card.verso);
    $('cardArtigoBox').hidden = !card.artigo;
    if (card.artigo) {
      $('cardArtigoText').textContent = card.artigo;
    }
  }

  $('revealControlWrap').hidden = s.isRevealed;
  $('ratingControlsWrap').hidden = !s.isRevealed;

  if (s.isRevealed) {
    const previews = previewIntervals(card);
    $('intLabel1').textContent = previews[1];
    $('intLabel2').textContent = previews[2];
    $('intLabel3').textContent = previews[3];
    $('intLabel4').textContent = previews[4];
  }
}

function toggleSessionReveal() {
  const s = state.session;
  if (!s || s.isSaving || s.queue.length === 0) return;
  const sel = window.getSelection();
  if (sel && sel.toString().length > 0) return; // não vira se usuário estiver selecionando texto
  s.isRevealed = !s.isRevealed;
  renderSession();
}

async function rateCurrentSessionCard(nota) {
  const s = state.session;
  if (!s || s.isSaving || s.queue.length === 0) return;

  s.isSaving = true;
  try {
    const current = s.queue[0];
    const result = evaluateCard(current, nota);
    await recordReviewAndUpdateCard(result.updatedCard, result.historyEntry);

    s.gradeCounts[nota] = (s.gradeCounts[nota] || 0) + 1;
    s.queue.shift();

    if (result.reinsertInSession) {
      s.queue.push(result.updatedCard);
      s.requeuedIds.add(result.updatedCard.id);
      showToast('Card reinserido no final da fila para reforço hoje.', 2000);
    } else {
      s.completedCards += 1;
    }

    s.isRevealed = false;
    $('flashcardStage').scrollTop = 0;
    renderSession();
  } catch (err) {
    showToast(`Erro ao salvar revisão: ${err.message}`);
  } finally {
    if (state.session) state.session.isSaving = false;
  }
}

// ============================================================
// MODAL: CRIAR / EDITAR CARD
// ============================================================
function openCardEditor({ card = null, defaultMateria = '', defaultAssunto = '', onSaved = null } = {}) {
  state.editor.editingCard = card;
  state.editor.tipo = card ? card.tipo : 'cloze';
  state.editor.onSaved = onSaved;

  $('editorModalTitle').textContent = card ? 'Editar Flashcard' : 'Novo Flashcard';
  $('btnSaveEditor').textContent = card ? 'Salvar Alterações' : 'Criar Card';
  $('editMateria').value = card ? card.materia : defaultMateria;
  $('editAssunto').value = card ? card.assunto : defaultAssunto;
  $('editArtigo').value = card?.artigo ?? '';
  $('editFrente').value = card ? card.frente : '';
  $('editVerso').value = card ? card.verso : '';
  $('editorFormError').hidden = true;

  syncEditorTypeUi();
  $('cardEditorModal').hidden = false;
}

function closeCardEditor() {
  $('cardEditorModal').hidden = true;
}

function syncEditorTypeUi() {
  const isCloze = state.editor.tipo === 'cloze';
  document.querySelectorAll('#cardEditorModal .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.type === state.editor.tipo);
  });
  $('editFrenteLabel').textContent = isCloze
    ? 'Frente (use {{...}} para ocultar) *'
    : 'Pergunta (Frente) *';
  $('editVersoLabel').textContent = isCloze
    ? 'Verso (Explicação / Pegadinha) *'
    : 'Resposta (Verso) *';
  $('clozeHelperRow').hidden = !isCloze;
}

function wrapSelectedTextWithCloze() {
  const ta = $('editFrente');
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end);
  const replacement = selected ? `{{${selected}}}` : '{{termo}}';
  ta.value = ta.value.slice(0, start) + replacement + ta.value.slice(end);
  ta.focus();
  const cursor = start + replacement.length;
  ta.setSelectionRange(cursor, cursor);
}

async function handleEditorSubmit(event) {
  event.preventDefault();
  const materia = $('editMateria').value.trim();
  const assunto = $('editAssunto').value.trim();
  const artigo = $('editArtigo').value.trim() || null;
  const frente = $('editFrente').value.trim();
  const verso = $('editVerso').value.trim();
  const tipo = state.editor.tipo;
  const errEl = $('editorFormError');

  if (!materia || !assunto || !frente || !verso) {
    errEl.textContent = 'Preencha todos os campos obrigatórios (*).';
    errEl.hidden = false;
    return;
  }

  if (tipo === 'cloze' && !/\{\{[\s\S]+?\}\}/.test(frente)) {
    errEl.textContent = 'Cards Cloze devem conter ao menos um trecho {{oculto}}.';
    errEl.hidden = false;
    return;
  }

  errEl.hidden = true;

  let savedCard;
  if (state.editor.editingCard) {
    savedCard = {
      ...state.editor.editingCard,
      materia,
      assunto,
      artigo,
      tipo,
      frente,
      verso,
    };
    await updateCard(savedCard);
    showToast('Flashcard atualizado.');
  } else {
    savedCard = await insertCard({ materia, assunto, artigo, tipo, frente, verso });
    showToast('Flashcard criado e pronto para revisão.');
  }

  const cb = state.editor.onSaved;
  closeCardEditor();
  await reloadData();
  if (cb) cb(savedCard);
}

// ============================================================
// MODAL: RESETAR PORCENTAGENS DE ACERTO (GERAL / MATÉRIA / ASSUNTO)
// ============================================================
function openResetStatsModal({ scope = 'all', materia = null, assunto = null } = {}) {
  if (state.cards.length === 0) {
    showToast('Não há cards cadastrados para resetar.');
    return;
  }

  const materias = getDistinctMaterias(state.cards);
  const resolvedMateria = materia && materias.includes(materia) ? materia : materias[0];

  state.resetModal.scope = scope;
  state.resetModal.materia = resolvedMateria;
  state.resetModal.assunto = assunto;

  // Reseta modo padrão para "stats_only" (apenas zerar porcentagens)
  const defaultRadio = document.querySelector('input[name="resetMode"][value="stats_only"]');
  if (defaultRadio) defaultRadio.checked = true;

  populateResetModalSelects();
  syncResetModalUi();
  $('resetStatsModal').hidden = false;
}

function closeResetStatsModal() {
  $('resetStatsModal').hidden = true;
}

function populateResetModalSelects() {
  const materias = getDistinctMaterias(state.cards);
  const matSelect = $('resetMateriaSelect');
  matSelect.innerHTML = materias
    .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
    .join('');

  if (state.resetModal.materia && materias.includes(state.resetModal.materia)) {
    matSelect.value = state.resetModal.materia;
  } else if (materias.length > 0) {
    state.resetModal.materia = materias[0];
    matSelect.value = materias[0];
  }

  populateResetAssuntoSelect();
}

function populateResetAssuntoSelect() {
  const topics = getTopicStats(state.cards, state.resetModal.materia);
  const assSelect = $('resetAssuntoSelect');
  assSelect.innerHTML = topics
    .map((t) => {
      const label = t.hasReviews
        ? `${t.assunto} (${Math.round(t.percentualAcerto)}% acerto • ${t.totalCards} cards)`
        : `${t.assunto} (Novo • ${t.totalCards} cards)`;
      return `<option value="${escapeHtml(t.assunto)}">${escapeHtml(label)}</option>`;
    })
    .join('');

  const matching = topics.find((t) => t.assunto === state.resetModal.assunto);
  if (matching) {
    assSelect.value = matching.assunto;
  } else if (topics.length > 0) {
    state.resetModal.assunto = topics[0].assunto;
    assSelect.value = topics[0].assunto;
  } else {
    state.resetModal.assunto = null;
  }
}

function syncResetModalUi() {
  const { scope, materia, assunto } = state.resetModal;
  document.querySelectorAll('[data-reset-scope]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.resetScope === scope);
  });

  $('resetMateriaWrap').hidden = scope === 'all';
  $('resetAssuntoWrap').hidden = scope !== 'assunto';

  const targeted = state.cards.filter((c) => {
    if (scope === 'all') return true;
    if (scope === 'materia') return c.materia === materia;
    return c.materia === materia && c.assunto === assunto;
  });

  const sumRev = targeted.reduce((s, c) => s + (Number(c.total_revisoes) || 0), 0);
  const sumErr = targeted.reduce((s, c) => s + (Number(c.total_erros) || 0), 0);
  const accPct = sumRev > 0 ? Math.round(((sumRev - sumErr) / sumRev) * 100) : null;

  const targetDesc =
    scope === 'all'
      ? 'todos os baralhos (Geral)'
      : scope === 'materia'
        ? `a matéria "${materia}"`
        : `o assunto "${assunto}" (${materia})`;

  const currentStatsLine =
    accPct !== null
      ? `Desempenho atual: <strong>${accPct}% de acerto</strong> (${sumRev - sumErr}/${sumRev} revisões).`
      : 'Ainda não há revisões registradas neste escopo.';

  $('resetPreviewBox').innerHTML = `
    Escopo selecionado: <strong>${escapeHtml(targetDesc)}</strong> — <strong>${targeted.length} card(s)</strong>.<br>
    ${currentStatsLine}
  `;

  $('btnConfirmResetStats').disabled = targeted.length === 0;
}

async function confirmResetStats() {
  const modeInput = document.querySelector('input[name="resetMode"]:checked');
  const resetSm2 = modeInput ? modeInput.value === 'full_sm2' : false;
  const { scope, materia, assunto } = state.resetModal;

  const result = await resetAccuracyStats({
    scope,
    materia,
    assunto,
    resetSm2,
  });

  closeResetStatsModal();
  await reloadData();

  const label = resetSm2
    ? `Estatísticas e agenda SM-2 zeradas em ${result.affectedCards} card(s)!`
    : `Porcentagens de acerto zeradas em ${result.affectedCards} card(s)!`;
  showToast(label, 3200);
}

// ============================================================
// ABA 3: IMPORTAR E BACKUP (.JSON)
// ============================================================
function renderImportSummary() {
  $('backupDescription').textContent =
    `Salva todos os ${state.cards.length} card(s) com intervalo, repetições, fator de facilidade, próxima revisão, erros e histórico — 100% compatível com o app Android.`;
  $('btnExportBackup').disabled = state.cards.length === 0;
}

function showImportFeedback(message, isError = false) {
  const banner = $('importFeedbackBanner');
  $('importFeedbackText').textContent = message;
  banner.classList.toggle('is-error', isError);
  banner.hidden = false;
}

async function handleImportJsonText(rawJson, sourceLabel = '') {
  try {
    const cards = parseCardsForImport(rawJson);
    const count = await insertCardsBatch(cards);
    await reloadData();

    const suffix = sourceLabel ? ` (${sourceLabel})` : '';
    const msg =
      count === 1
        ? `1 card importado com sucesso${suffix}!`
        : `${count} cards importados com sucesso${suffix}!`;
    showImportFeedback(msg, false);
    showToast(msg);
    if (!sourceLabel) {
      $('jsonImportInput').value = '';
    }
  } catch (err) {
    const msg = err instanceof JsonImportError ? err.message : `Erro ao importar: ${err.message}`;
    showImportFeedback(msg, true);
  }
}

async function handleExportBackup() {
  try {
    const now = new Date();
    const content = buildBackupJson(state.cards, state.history, now);
    const fileName = `lei_flashcards_backup_${formatFileStamp(now)}.json`;
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });

    // Tenta Web Share API com arquivo (ótimo no iPhone/Android), com fallback para download direto
    let shared = false;
    if (typeof navigator.share === 'function' && typeof File !== 'undefined') {
      try {
        const file = new File([blob], fileName, { type: 'application/json' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'Backup Lei Flashcards',
            text: `Backup completo com ${state.cards.length} flashcard(s).`,
            files: [file],
          });
          shared = true;
        }
      } catch (shareErr) {
        if (shareErr && shareErr.name === 'AbortError') {
          return;
        }
      }
    }

    if (!shared) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    const msg = `Backup exportado com ${state.cards.length} card(s) e ${state.history.length} registro(s) de histórico.`;
    showImportFeedback(msg, false);
    showToast('Backup .json exportado!');
  } catch (err) {
    showImportFeedback(`Erro ao exportar backup: ${err.message}`, true);
  }
}

async function handleRestoreFileSelected(file) {
  try {
    const raw = await file.text();
    const payload = parseBackupJson(raw);
    state.pendingRestore = { payload };

    $('restoreModalText').textContent = `Encontrados ${payload.cards.length} card(s) e ${payload.history.length} registro(s) de revisão no backup. Como deseja restaurar?`;
    $('restoreModal').hidden = false;
  } catch (err) {
    const msg = err instanceof JsonImportError ? err.message : `Erro ao ler backup: ${err.message}`;
    showImportFeedback(msg, true);
  }
}

async function executeRestore(replaceExisting) {
  if (!state.pendingRestore) return;
  const { payload } = state.pendingRestore;
  state.pendingRestore = null;
  $('restoreModal').hidden = true;

  try {
    const restored = await restoreBackup({
      cards: payload.cards,
      history: payload.history,
      replaceExisting,
    });
    await reloadData();
    const msg = `Backup restaurado com sucesso: ${restored} card(s) carregado(s) com progresso SM-2!`;
    showImportFeedback(msg, false);
    showToast(msg);
  } catch (err) {
    showImportFeedback(`Erro ao restaurar backup: ${err.message}`, true);
  }
}

// ============================================================
// MODAL GENÉRICO DE CONFIRMAÇÃO
// ============================================================
function openConfirmDialog({ title, message, confirmText = 'Confirmar', onConfirm }) {
  $('confirmTitle').textContent = title;
  $('confirmMessage').textContent = message;
  $('btnConfirmOk').textContent = confirmText;
  state.confirmCallback = onConfirm;
  $('confirmModal').hidden = false;
}

function closeConfirmDialog() {
  state.confirmCallback = null;
  $('confirmModal').hidden = true;
}

// ============================================================
// AÇÕES EM CARDS INDIVIDUAIS (BUSCA / ASSUNTO)
// ============================================================
function handleCardItemAction(action, cardId) {
  const card = state.cards.find((c) => c.id === cardId);
  if (!card) return;

  if (action === 'edit') {
    openCardEditor({ card });
  } else if (action === 'reset') {
    openConfirmDialog({
      title: 'Resetar Card?',
      message:
        'O intervalo, repetições, fator de facilidade (2.5), erros e histórico deste card voltarão ao estado inicial.',
      confirmText: 'Resetar',
      onConfirm: async () => {
        await resetCardProgress(card.id, { resetSm2: true });
        await reloadData();
        showToast('Progresso SM-2 e estatísticas do card resetados.');
      },
    });
  } else if (action === 'delete') {
    openConfirmDialog({
      title: 'Excluir Flashcard?',
      message: 'Esta ação remove permanentemente o card e seu histórico de revisões.',
      confirmText: 'Excluir',
      onConfirm: async () => {
        await deleteCard(card.id);
        await reloadData();
        showToast('Flashcard excluído.');
      },
    });
  }
}

// ============================================================
// REGISTRO DE EVENTOS
// ============================================================
function bindEvents() {
  // Navegação inferior
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Top bar buttons
  $('btnNewCardTop').addEventListener('click', () => {
    openCardEditor({ defaultMateria: state.selectedMateria ?? '' });
  });
  $('btnResetStatsTop').addEventListener('click', () => {
    openResetStatsModal({
      scope: state.selectedMateria ? 'materia' : 'all',
      materia: state.selectedMateria,
    });
  });

  // Chips de matéria
  $('materiaChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.selectedMateria = chip.dataset.materia || null;
    renderDashboard();
  });

  // Ações do dashboard
  $('btnGoImport').addEventListener('click', () => switchTab('importar'));
  $('btnLoadSample').addEventListener('click', async () => {
    const cards = parseCardsForImport(SAMPLE_IMPORT_JSON);
    const count = await insertCardsBatch(cards);
    await reloadData();
    showToast(`${count} cards de exemplo carregados!`);
  });
  $('btnStartSmart').addEventListener('click', () => {
    const queue = getSmartStudyQueue(state.cards, state.selectedMateria);
    startStudySession('Fila Inteligente', state.selectedMateria ?? 'Todas as Matérias', queue);
  });
  $('btnStartWeak').addEventListener('click', () => {
    const queue = getWeakPointsQueue(state.cards, state.selectedMateria);
    startStudySession('Treinar Pontos Fracos', state.selectedMateria ?? 'Todas as Matérias', queue);
  });

  // Atenção redobrada -> abre assunto
  $('weakTopicsList').addEventListener('click', (e) => {
    const item = e.target.closest('[data-open-materia]');
    if (!item) return;
    openTopicView(item.dataset.openMateria, item.dataset.openAssunto);
  });

  // Busca em Baralhos
  $('searchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderDecks();
  });
  $('btnClearSearch').addEventListener('click', () => {
    state.searchQuery = '';
    $('searchInput').value = '';
    renderDecks();
  });
  $('btnOpenResetStats').addEventListener('click', () => {
    openResetStatsModal({ scope: 'all' });
  });

  // Delegação de cliques em Baralhos (abrir assunto, resetar assunto, ações em busca)
  $('decksContainer').addEventListener('click', (e) => {
    const resetBtn = e.target.closest('[data-reset-assunto]');
    if (resetBtn) {
      openResetStatsModal({
        scope: 'assunto',
        materia: resetBtn.dataset.resetMateria,
        assunto: resetBtn.dataset.resetAssunto,
      });
      return;
    }

    const openTopicBtn = e.target.closest('[data-open-materia]');
    if (openTopicBtn) {
      openTopicView(openTopicBtn.dataset.openMateria, openTopicBtn.dataset.openAssunto);
      return;
    }

    const actionBtn = e.target.closest('[data-card-action]');
    if (actionBtn) {
      handleCardItemAction(actionBtn.dataset.cardAction, Number(actionBtn.dataset.cardId));
    }
  });

  // Tela de cards do assunto
  $('btnTopicBack').addEventListener('click', closeTopicView);
  $('btnTopicAddCard').addEventListener('click', () => {
    if (!state.openTopic) return;
    openCardEditor({
      defaultMateria: state.openTopic.materia,
      defaultAssunto: state.openTopic.assunto,
    });
  });
  $('btnTopicResetStats').addEventListener('click', () => {
    if (!state.openTopic) return;
    openResetStatsModal({
      scope: 'assunto',
      materia: state.openTopic.materia,
      assunto: state.openTopic.assunto,
    });
  });
  $('btnTopicStudy').addEventListener('click', () => {
    if (!state.openTopic) return;
    const { materia, assunto } = state.openTopic;
    const cards = state.cards.filter((c) => c.materia === materia && c.assunto === assunto);
    startStudySession(assunto, materia, cards);
  });
  $('topicCardsList').addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-card-action]');
    if (!actionBtn) return;
    handleCardItemAction(actionBtn.dataset.cardAction, Number(actionBtn.dataset.cardId));
  });

  // Tela de sessão de estudo
  $('btnSessionClose').addEventListener('click', closeStudySession);
  $('btnSessionDone').addEventListener('click', closeStudySession);
  $('flashcardStage').addEventListener('click', toggleSessionReveal);
  $('btnShowAnswer').addEventListener('click', () => {
    if (!state.session || state.session.isRevealed) return;
    state.session.isRevealed = true;
    renderSession();
  });
  $('ratingControlsWrap').addEventListener('click', (e) => {
    const btn = e.target.closest('.rating-btn');
    if (!btn) return;
    rateCurrentSessionCard(Number(btn.dataset.nota));
  });
  $('btnSessionEdit').addEventListener('click', () => {
    const s = state.session;
    if (!s || s.queue.length === 0) return;
    openCardEditor({
      card: s.queue[0],
      onSaved: (updated) => {
        if (state.session && state.session.queue.length > 0) {
          state.session.queue[0] = updated;
          renderSession();
        }
      },
    });
  });
  $('btnSessionDelete').addEventListener('click', () => {
    const s = state.session;
    if (!s || s.queue.length === 0) return;
    const current = s.queue[0];
    openConfirmDialog({
      title: 'Excluir Flashcard?',
      message: 'Remove permanentemente este card e seu histórico de revisões.',
      confirmText: 'Excluir',
      onConfirm: async () => {
        await deleteCard(current.id);
        if (state.session) {
          state.session.queue = state.session.queue.filter((c) => c.id !== current.id);
          state.session.requeuedIds.delete(current.id);
          state.session.totalCards = Math.max(0, state.session.totalCards - 1);
          state.session.isRevealed = false;
          renderSession();
        }
        await reloadData();
        showToast('Flashcard excluído.');
      },
    });
  });

  // Atalhos de teclado durante a sessão (útil no computador/tablet)
  document.addEventListener('keydown', (e) => {
    const s = state.session;
    if (!s || $('sessionView').hidden) return;
    if (!$('cardEditorModal').hidden || !$('confirmModal').hidden) return;
    if (s.queue.length === 0) return;

    if (e.code === 'Space') {
      e.preventDefault();
      if (!s.isRevealed) {
        s.isRevealed = true;
        renderSession();
      }
    } else if (s.isRevealed && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      rateCurrentSessionCard(Number(e.key));
    }
  });

  // Editor de card
  document.querySelectorAll('#cardEditorModal .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editor.tipo = btn.dataset.type;
      syncEditorTypeUi();
    });
  });
  $('btnWrapCloze').addEventListener('click', wrapSelectedTextWithCloze);
  $('btnCancelEditor').addEventListener('click', closeCardEditor);
  $('cardEditorForm').addEventListener('submit', handleEditorSubmit);

  // Modal Resetar Porcentagens
  document.querySelectorAll('[data-reset-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.resetModal.scope = btn.dataset.resetScope;
      populateResetModalSelects();
      syncResetModalUi();
    });
  });
  $('resetMateriaSelect').addEventListener('change', (e) => {
    state.resetModal.materia = e.target.value;
    state.resetModal.assunto = null;
    populateResetAssuntoSelect();
    syncResetModalUi();
  });
  $('resetAssuntoSelect').addEventListener('change', (e) => {
    state.resetModal.assunto = e.target.value;
    syncResetModalUi();
  });
  $('btnCancelResetStats').addEventListener('click', closeResetStatsModal);
  $('btnConfirmResetStats').addEventListener('click', confirmResetStats);

  // Importar & Backup
  $('btnCloseFeedback').addEventListener('click', () => {
    $('importFeedbackBanner').hidden = true;
  });
  $('btnPasteJson').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        showToast('A área de transferência está vazia.');
        return;
      }
      $('jsonImportInput').value = text;
      $('importFeedbackBanner').hidden = true;
      showToast('JSON colado!');
    } catch {
      $('jsonImportInput').focus();
      showToast('Toque e segure no campo abaixo para colar (permissão do navegador).', 3200);
    }
  });
  $('btnClearJson').addEventListener('click', () => {
    $('jsonImportInput').value = '';
    $('importFeedbackBanner').hidden = true;
  });
  $('btnSampleJson').addEventListener('click', () => {
    $('jsonImportInput').value = SAMPLE_IMPORT_JSON;
    $('importFeedbackBanner').hidden = true;
  });
  $('btnImportJson').addEventListener('click', () => {
    handleImportJsonText($('jsonImportInput').value);
  });
  $('btnImportFile').addEventListener('click', () => {
    $('fileImportInput').value = '';
    $('fileImportInput').click();
  });
  $('fileImportInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await handleImportJsonText(text, file.name);
  });

  $('btnExportBackup').addEventListener('click', handleExportBackup);
  $('btnRestoreBackup').addEventListener('click', () => {
    $('fileRestoreInput').value = '';
    $('fileRestoreInput').click();
  });
  $('fileRestoreInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleRestoreFileSelected(file);
  });

  // Modal Restore
  $('btnRestoreMerge').addEventListener('click', () => executeRestore(false));
  $('btnRestoreReplace').addEventListener('click', () => executeRestore(true));
  $('btnRestoreCancel').addEventListener('click', () => {
    state.pendingRestore = null;
    $('restoreModal').hidden = true;
  });

  // Modal Confirmação
  $('btnConfirmCancel').addEventListener('click', closeConfirmDialog);
  $('btnConfirmOk').addEventListener('click', async () => {
    const cb = state.confirmCallback;
    closeConfirmDialog();
    if (cb) await cb();
  });

  // Fechar modais tocando no backdrop
  ['cardEditorModal', 'resetStatsModal', 'restoreModal', 'confirmModal'].forEach((id) => {
    $(id).addEventListener('click', (e) => {
      if (e.target.id === id) {
        $(id).hidden = true;
      }
    });
  });

  // Status online/offline
  const syncOnline = () => {
    $('offlineBadge').hidden = navigator.onLine;
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();
}

// ============================================================
// INICIALIZAÇÃO
// ============================================================
async function init() {
  try {
    bindEvents();
    await openDatabase();
    await reloadData();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  } catch (err) {
    console.error('Erro ao inicializar Lei Flashcards:', err);
    showToast(`Erro ao inicializar banco local: ${err.message}`, 5000);
  }
}

init();
